// Loads a hostel cold from Postgres (fresh process, empty cache) and prints what came back.
process.loadEnvFile(".env");
const { getHostel } = await import("../server/hostels");
const { pool } = await import("../server/db");
const e = await getHostel(process.argv[2]);
if (!e) throw new Error("not found");
const d = e.db;
console.log({ version: e.version, hostel: d.settings.hostelName, users: d.users.length, students: d.students.length, rooms: d.rooms.length, beds: d.beds.length, occupied: d.beds.filter((b) => b.status === "occupied").length, complaints: d.complaints.map((c) => `${c.code}:${c.status}`), leaves: d.leaves.map((l) => l.status), payments: d.payments.map((p) => p.status), ledger: d.ledger.length, auditNewestFirst: d.audit.slice(0, 3).map((a) => a.action), counters: d.counters });
await pool.end();
