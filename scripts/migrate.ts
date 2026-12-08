// Creates or updates HostelHub's tables (only inside the `hostelhub` schema). Safe to run repeatedly.
process.loadEnvFile(".env");
const { migrate, pool } = await import("../server/db");
await migrate();
await pool.end();
console.log("hostelhub schema is up to date");
