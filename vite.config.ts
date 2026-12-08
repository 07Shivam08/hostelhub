import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

export default defineConfig(({ mode }) => {
  // Only the public Supabase URL and publishable key reach the browser. Secrets stay on the server.
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    define: {
      __SUPABASE_URL__: JSON.stringify(env.SUPABASE_URL ?? ""),
      __SUPABASE_KEY__: JSON.stringify(env.SUPABASE_PUBLISHABLE_KEY ?? ""),
      // API_BASE=supabase points a build at the Supabase Edge Function; a full URL also works; empty = same address.
      // Supabase region the API should run in (the database's region). Only used with the Supabase function.
      __API_REGION__: JSON.stringify(env.API_REGION ?? "ap-northeast-1"),
      __API_BASE__: JSON.stringify(env.API_BASE === "supabase" ? `${env.SUPABASE_URL}/functions/v1/hostelhub` : env.API_BASE ?? ""),
    },
    server: {
      port: 5173,
      // Fail loudly instead of quietly moving to another port when 5173 is taken.
      strictPort: true,
      proxy: { "/api": "http://localhost:8787" },
    },
  };
});
