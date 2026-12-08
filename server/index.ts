// HostelHub API on Node: local development (npm run dev) and Node hosts such as Render.
// The routes live in app.ts and also run as a Supabase Edge Function.
try {
  process.loadEnvFile?.(".env");
} catch {
  /* env comes from the host */
}

const { serve } = await import("@hono/node-server");
const { app, reconcileOrders } = await import("./app");
const { migrate } = await import("./db");
const { startScheduler } = await import("./hostels");
const { aiEnabled, aiProvider } = await import("./ai");
const rzp = await import("./razorpay");

/* ---------------- Web app (production: one server for API and screens) ---------------- */

const { existsSync, readFileSync } = await import("node:fs");
if (existsSync("dist/index.html")) {
  const { serveStatic } = await import("@hono/node-server/serve-static");
  const indexHtml = readFileSync("dist/index.html", "utf8");
  app.use("/assets/*", async (c, next) => {
    await next();
    if (c.res.ok) c.header("Cache-Control", "public, max-age=31536000, immutable");
  });
  app.use("*", serveStatic({ root: "./dist" }));
  // Any other page (e.g. /student/leave, /join/CODE) is the single-page app.
  app.get("*", (c) => (c.req.path.startsWith("/api/") ? c.json({ ok: false, error: "Not found." }, 404) : c.html(indexHtml)));
}

/* ---------------- Start ---------------- */

await migrate();
startScheduler();
if (rzp.razorpay) setInterval(() => void reconcileOrders().catch((e) => console.error("[pay]", e.message)), 60_000).unref();
const port = Number(process.env.PORT ?? process.env.API_PORT ?? 8787);
const server = serve({ fetch: app.fetch, port }, () => {
  console.log(`HostelHub API on http://localhost:${port} · database ready · AI ${aiEnabled ? `on: ${aiProvider}` : "off (built-in rules)"} · payments ${rzp.razorpay ? `Razorpay${rzp.razorpay.test ? " test mode" : " LIVE"}` : "off (UPI by UTR and cash only)"}`);
});
server.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EADDRINUSE") {
    console.error(`
Port ${port} is already in use, so the HostelHub API couldn't start. Another copy is probably running: close it (or end the node process), then run npm run dev again.
`);
    process.exit(1);
  }
  throw e;
});

export {};
