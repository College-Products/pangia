// Receives each school's CM, Delivery and Collection log links and its open CM task count
// from Apps Script (refreshSnapshot in Code.gs, every 15 minutes). The logs stay in Google Sheets.
//
// Secrets (set with `supabase secrets set`, never in this repo):
//   LOGS_SYNC_SECRET   also saved in Apps Script's Script Properties, so only Apps Script can call this
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from "npm:@supabase/supabase-js@2.120.0";

type Incoming = { name?: unknown; cm?: unknown; delivery?: unknown; collection?: unknown; openTasks?: unknown };

// Same as normalize_ in Code.gs and name_key in the schools table.
const keyOf = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");

// Only Google Sheets and Drive links are kept. Anything else is dropped.
function sheetUrl(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return /^https:\/\/(docs|drive)\.google\.com\/[^\s"'<>]{1,1400}$/.test(s) ? s : null;
}

function tasks(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n < 100000 ? n : null;
}

function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Not found", { status: 404 });
  if (!sameSecret(req.headers.get("x-pangia-secret") ?? "", Deno.env.get("LOGS_SYNC_SECRET") ?? "")) {
    return new Response("Not allowed", { status: 401 });
  }

  let body: { schools?: Incoming[] };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  const list = Array.isArray(body.schools) ? body.schools.slice(0, 500) : [];
  if (!list.length) return json({ error: "No schools sent" }, 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const [schools, aliases] = await Promise.all([
    db.from("schools").select("id, name_key"),
    db.from("school_aliases").select("alias_key, school_id"),
  ]);
  if (schools.error) return json({ error: schools.error.message }, 500);
  if (aliases.error) return json({ error: aliases.error.message }, 500);

  const idOf = new Map<string, string>();
  for (const s of schools.data) idOf.set(s.name_key, s.id);
  for (const a of aliases.data) if (!idOf.has(a.alias_key)) idOf.set(a.alias_key, a.school_id);

  const now = new Date().toISOString();
  const seen = new Set<string>();
  const unmatched: string[] = [];
  let updated = 0;
  for (const item of list) {
    const name = String(item.name ?? "").trim().slice(0, 200);
    const id = name ? idOf.get(keyOf(name)) : undefined;
    if (!id) {
      if (name) unmatched.push(name);
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const { error } = await db.from("schools").update({
      cm_log_url: sheetUrl(item.cm),
      delivery_log_url: sheetUrl(item.delivery),
      collection_log_url: sheetUrl(item.collection),
      cm_open_tasks: tasks(item.openTasks),
      logs_synced_at: now,
    }).eq("id", id);
    if (error) return json({ error: error.message, updated }, 500);
    updated++;
  }

  // A school whose logs left the Drive folders loses its links. Skipped if the list looks cut short.
  let cleared = 0;
  if (seen.size >= 20) {
    const { data, error } = await db.from("schools").update({
      cm_log_url: null, delivery_log_url: null, collection_log_url: null, cm_open_tasks: null, logs_synced_at: now,
    }).lt("logs_synced_at", now).select("id");
    if (error) return json({ error: error.message, updated }, 500);
    cleared = data.length;
  }

  return json({ updated, cleared, unmatched });
});
