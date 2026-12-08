// Reads settings on Node (process.env) and on Supabase Edge Functions (Deno.env).
// HH_ prefixed names win, so HostelHub's secrets never collide with another app's in a shared Supabase project.
const g = globalThis as unknown as { Deno?: { env: { get(k: string): string | undefined } }; process?: { env: Record<string, string | undefined> } };

function read(k: string) {
  try {
    return g.Deno?.env.get(k) ?? g.process?.env?.[k];
  } catch {
    return undefined;
  }
}

export function env(name: string): string | undefined {
  return read(`HH_${name}`) || read(name) || undefined;
}
