// Supabase Edge Function entry. Requests arrive as /hostelhub/api/...; the routes expect /api/...
import { app } from "./app";

declare const Deno: { serve: (handler: (req: Request) => Response | Promise<Response>) => void };

Deno.serve((req) => {
  const url = new URL(req.url);
  url.pathname = url.pathname.replace(/^\/hostelhub(?=\/|$)/, "") || "/";
  return app.fetch(new Request(url, req));
});
