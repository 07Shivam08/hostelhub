// AI provider: Groq first (fast, free tier), Google Gemini second. Both speak the OpenAI chat API.
// Every call asks for JSON that matches a schema and is checked with zod; anything else returns null,
// and the app falls back to its built-in rules.
import { z } from "zod";
import { env } from "./env";

interface Provider {
  name: string;
  url: string;
  key: string;
  model: string;
  extra?: Record<string, unknown>;
}

const providers: Provider[] = [];
const groqKey = env("GROQ_API_KEY");
const geminiKey = env("GEMINI_API_KEY");
if (groqKey) providers.push({ name: "Groq", url: "https://api.groq.com/openai/v1/chat/completions", key: groqKey, model: env("GROQ_MODEL") || "openai/gpt-oss-120b", extra: { reasoning_effort: "low" } });
if (geminiKey) providers.push({ name: "Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", key: geminiKey, model: env("GEMINI_MODEL") || "gemini-2.5-flash" });

export const aiEnabled = providers.length > 0;
export const aiProvider = providers[0] ? `${providers[0].name} (${providers[0].model})` : null;

/** zod → strict JSON schema: every property required, no extra keys. */
function strictSchema(schema: z.ZodType) {
  const js = z.toJSONSchema(schema) as Record<string, unknown>;
  delete js.$schema;
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    if (n.type === "object" && n.properties) {
      n.additionalProperties = false;
      n.required = Object.keys(n.properties as object);
      Object.values(n.properties as object).forEach(walk);
    }
    if (n.items) walk(n.items);
  };
  walk(js);
  return js;
}

export async function structured<T extends z.ZodType>(name: string, schema: T, system: string, user: string): Promise<z.infer<T> | null> {
  for (const p of providers) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const res = await fetch(p.url, {
        method: "POST",
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${p.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: p.model,
          temperature: 0.2,
          max_tokens: 1500,
          ...p.extra,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          response_format: { type: "json_schema", json_schema: { name, strict: true, schema: strictSchema(schema) } },
        }),
      });
      if (!res.ok) {
        console.warn(`[ai] ${p.name} ${res.status}: ${(await res.text()).slice(0, 200)}`);
        continue;
      }
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const text = json.choices?.[0]?.message?.content ?? "";
      const parsed = schema.safeParse(JSON.parse(text));
      if (parsed.success) return parsed.data;
      console.warn(`[ai] ${p.name} returned JSON that didn't match ${name}`);
    } catch (e) {
      console.warn(`[ai] ${p.name} failed:`, (e as Error).name === "AbortError" ? "timeout" : (e as Error).message);
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/** Calls per hostel per day, kept in memory. Managers set the limit in Settings. */
const usage = new Map<string, { day: string; n: number }>();
export function aiCallsToday(hostelId: string) {
  const day = new Date().toISOString().slice(0, 10);
  const u = usage.get(hostelId);
  return u && u.day === day ? u.n : 0;
}
export function takeAiCall(hostelId: string, budget: number) {
  const day = new Date().toISOString().slice(0, 10);
  const u = usage.get(hostelId);
  const n = u && u.day === day ? u.n : 0;
  if (n >= budget) return false;
  usage.set(hostelId, { day, n: n + 1 });
  return true;
}
