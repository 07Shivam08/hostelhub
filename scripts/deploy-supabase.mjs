// Deploys HostelHub's API to Supabase: stores the HH_ secrets (from .env) and deploys the `hostelhub` Edge Function.
// Run it yourself in a terminal: npm run deploy:supabase
// The Supabase CLI asks you to confirm each change to the project.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.loadEnvFile(".env");
const ref = new URL(process.env.SUPABASE_URL).hostname.split(".")[0];
const run = (cmd) => {
  console.log(`\n> ${cmd}`);
  const r = spawnSync(cmd, { stdio: "inherit", shell: true });
  if (r.status !== 0) {
    console.error(`\nStopped: that step failed (exit ${r.status}). Nothing after it ran.`);
    process.exit(r.status ?? 1);
  }
};

console.log(`Deploying HostelHub to Supabase project ${ref}`);
console.log("It adds only: Edge Function 'hostelhub' and secrets HH_GROQ_API_KEY, HH_GEMINI_API_KEY (if set), HH_RAZORPAY_KEY_ID, HH_RAZORPAY_KEY_SECRET.");

// 1. Bundle the API.
run("node scripts/build-edge.mjs");

// 2. Secrets: written to a private temp file, sent to Supabase, deleted.
const dir = mkdtempSync(join(tmpdir(), "hh-"));
const file = join(dir, "secrets.env");
const lines = ["GROQ_API_KEY", "GEMINI_API_KEY", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"].filter((k) => process.env[k]).map((k) => `HH_${k}=${process.env[k]}`);
writeFileSync(file, lines.join("\n") + "\n", { mode: 0o600 });
try {
  run(`npx supabase secrets set --remote=${ref} --env-file "${file}"`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// 3. The function (it checks sign-in itself; some routes are public, like the parent approval page).
run(`npx supabase functions deploy hostelhub --remote=${ref} --no-verify-jwt --use-api`);

console.log(`\nDone. API: ${process.env.SUPABASE_URL}/functions/v1/hostelhub/api/health`);
