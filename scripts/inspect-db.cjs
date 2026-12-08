process.loadEnvFile(".env");
const { Client } = require("pg");
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await c.connect();
  await c.query("begin read only");
  const q = async (label, sql) => { const r = await c.query(sql); console.log("\n## " + label); console.table(r.rows); };
  await q("tables by schema", `select table_schema, count(*)::int n, string_agg(table_name, ', ' order by table_name) names from information_schema.tables where table_schema not in ('pg_catalog','information_schema') and table_schema not like 'pg_%' group by 1 order by 1`);
  await q("triggers on auth.users", `select tgname, pg_get_triggerdef(t.oid) def from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='auth' and c.relname='users' and not t.tgisinternal`);
  await q("auth users", `select count(*)::int users from auth.users`);
  await q("hh_ / hostelhub collisions", `select table_schema, table_name from information_schema.tables where table_name like 'hh\_%' or table_schema='hostelhub'`);
  await q("schemas", `select nspname from pg_namespace where nspname not like 'pg_%' and nspname <> 'information_schema' order by 1`);
  await c.query("rollback"); await c.end();
  const r = await fetch(process.env.SUPABASE_URL + "/auth/v1/settings", { headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY } });
  const s = await r.json();
  console.log("\n## auth settings", { mailer_autoconfirm: s.mailer_autoconfirm, disable_signup: s.disable_signup, email: s.external?.email, google: s.external?.google });
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
