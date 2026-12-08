// Deploys the screens to Vercel as a static site that talks to the Supabase function.
// Builds with API_BASE=supabase, adds SPA routing, and uploads the result as the Vercel project "hostelhub".
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";

const run = (cmd, env = {}) => {
  console.log(`\n> ${cmd}`);
  const r = spawnSync(cmd, { stdio: "inherit", shell: true, env: { ...process.env, ...env } });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

run("npx vite build", { API_BASE: "supabase" });
const out = ".deploy/hostelhub";
rmSync(".deploy", { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync("dist", out, { recursive: true });
writeFileSync(
  `${out}/vercel.json`,
  JSON.stringify(
    {
      rewrites: [{ source: "/((?!assets/).*)", destination: "/index.html" }],
      headers: [{ source: "/assets/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }],
    },
    null,
    2,
  ),
);
// Always deploy to an explicit team (VERCEL_SCOPE), never whatever account happens to be the default.
const scope = process.env.VERCEL_SCOPE;
if (!scope) {
  console.error("Set VERCEL_SCOPE to your Vercel team id (see: npx vercel teams ls).");
  process.exit(1);
}
run(`npx -y vercel@latest deploy "${out}" --prod --yes --scope ${scope}`);
