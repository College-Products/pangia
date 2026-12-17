// Hands log edits made in Pangia to Apps Script (applyLogEdits in Code.gs), which writes them into the Google Sheets,
// and records how each one went. The Sheets stay the master copy of the logs.
//
// Body: { action: "pending" }                                  returns { ok, edits: [...] }
//       { action: "results", results: [{ id, status, message }] }  status: applied | conflict | failed
//       { action: "access" }  returns { ok, schools: [{ name, keys, emails }], managed: [...] } for syncLogAccess (Sheet sharing)
//
// Secrets (set with `supabase secrets set`, never in this repo):
//   LOGS_SYNC_SECRET   the same secret sync-logs and sync-log-rows use, saved in Apps Script's Script Properties

import { createClient } from "npm:@supabase/supabase-js@2.120.0";

function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Not found", { status: 404 });
  if (!sameSecret(req.headers.get("x-pangia-secret") ?? "", Deno.env.get("LOGS_SYNC_SECRET") ?? "")) {
    return new Response("Not allowed", { status: 401 });
  }
  let body: { action?: unknown; results?: unknown };
  try { body = await req.json(); } catch { return json({ error: "Body must be JSON" }, 400); }

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  if (body.action === "pending") {
    const { data, error } = await db.rpc("pending_log_edits");
    if (error) return json({ error: "Could not read pending edits" }, 500);
    return json({ ok: true, edits: data ?? [] });
  }

  if (body.action === "access") {
    const { data, error } = await db.rpc("log_access_list");
    if (error) return json({ error: "Could not read the access list" }, 500);
    return json({ ok: true, ...(data ?? { schools: [], managed: [] }) });
  }

  if (body.action === "results") {
    const results = (Array.isArray(body.results) ? body.results : []).slice(0, 300)
      .map((r) => r as { id?: unknown; status?: unknown; message?: unknown })
      .filter((r) => UUID.test(String(r.id ?? "")) && ["applied", "conflict", "failed"].includes(String(r.status)))
      .map((r) => ({ id: String(r.id), status: String(r.status), message: String(r.message ?? "").slice(0, 500) }));
    if (!results.length) return json({ ok: true, updated: 0 });
    const { data, error } = await db.rpc("finish_log_edits", { p_results: results });
    if (error) return json({ error: "Could not save the results" }, 500);
    return json({ ok: true, updated: data ?? 0 });
  }

  return json({ error: "Unknown action" }, 400);
});
