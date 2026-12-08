// Time-zone aware helpers. The server runs in UTC; the hostel lives in its own zone (default Asia/Kolkata),
// so "this month", "visiting hours" and "today" are always computed in the hostel's zone.

export const DEFAULT_TZ = "Asia/Kolkata";

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    fmtCache.set(tz, f);
  }
  return f;
}

export interface ZonedParts {
  y: number;
  m: number; // 1-12
  d: number;
  hh: number;
  mm: number;
}

export function zonedParts(ts: number, tz = DEFAULT_TZ): ZonedParts {
  const p = Object.fromEntries(partsFmt(tz).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour % 24, mm: +p.minute };
}

/** Offset of the zone from UTC at a moment, in ms. */
function offsetAt(ts: number, tz: string) {
  const p = zonedParts(ts, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm);
  return asUtc - Math.floor(ts / 60_000) * 60_000;
}

/** Wall-clock time in the zone → epoch ms. */
export function zonedTime(y: number, m: number, d: number, hh = 0, mm = 0, tz = DEFAULT_TZ) {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  return guess - offsetAt(guess - offsetAt(guess, tz), tz);
}

export function daysInMonth(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** "2026-12" for the month containing ts, in the zone. */
export function periodOf(ts: number, tz = DEFAULT_TZ) {
  const p = zonedParts(ts, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}`;
}

/** "2026-12-08" for the day containing ts, in the zone. */
export function dayKey(ts: number, tz = DEFAULT_TZ) {
  const p = zonedParts(ts, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** Today at "HH:MM" in the zone, as epoch ms. */
export function todayAt(ts: number, hhmm: string, tz = DEFAULT_TZ) {
  const p = zonedParts(ts, tz);
  const [h, m] = hhmm.split(":").map(Number);
  return zonedTime(p.y, p.m, p.d, h, m, tz);
}

export function clockText(ts: number, tz = DEFAULT_TZ) {
  return new Date(ts).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: tz });
}

export function dayTimeText(ts: number, tz = DEFAULT_TZ) {
  return new Date(ts).toLocaleString("en-IN", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: tz });
}
