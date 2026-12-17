// Receives one school's CM Log or Collection Log rows from Apps Script (syncLogRows in Code.gs)
// and replaces that school's copy in Supabase. The Google Sheets are still where edits happen.
//
// Body: { kind: "cm" | "collection", school: "<name>", fileId: "<Drive id>", headers: string[], rows: string[][], firstRow: number }
// Cells are sent as shown in the Sheet (display values). Columns are matched by header name.
//
// Secrets (set with `supabase secrets set`, never in this repo):
//   LOGS_SYNC_SECRET   the same secret sync-logs uses, saved in Apps Script's Script Properties

import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const keyOf = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");

// Header name (keyOf) to field. A header that starts with one of these keys also matches.
const CM_FIELDS: Record<string, string> = {
  studentid: "studentId", studentname: "studentName", hall: "hall", room: "room", phone: "phone",
  actionrequired: "action", upgrades: "upgrades", servicespurchased: "services", priority: "priority", tasknotes: "taskNotes",
  dateadded: "dateAdded", status: "status", completedby: "completedBy", datecompleted: "dateCompleted", notes: "notes",
  compensationtype: "compType", payperjob: "payPerJob", hoursworked: "hours", datepaid: "datePaid", paidby: "paidBy",
  key: "key", ordernum: "order", order: "order",
};
// Where the CM Log keeps its hidden columns when they have no header (COL in the CM Log Automation project).
const CM_FALLBACK: Record<string, number> = { key: 20, order: 21 };
const CM_DATES = new Set(["dateAdded", "dateCompleted", "datePaid"]);

const COLLECTION_FIELDS: Record<string, string> = {
  srno: "srNo", studentname: "studentName", studentid: "studentId", phone: "phone", hall: "hall", room: "room",
  product: "product", upgrades: "upgrades", services: "services", run: "run", status: "status",
  collectedby: "collectedBy", datecollect: "dateCollected", notes: "notes",
};
const COLLECTION_DATES = new Set(["dateCollected"]);

function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// "2026-09-16", "9/16/2026" or "09/16/26" to "2026-09-16". Anything else is left empty.
function toDate(v: string): string | null {
  const s = v.trim();
  let y: number, m: number, d: number;
  let x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (x) { y = +x[1]; m = +x[2]; d = +x[3]; }
  else if ((x = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/))) { m = +x[1]; d = +x[2]; y = +x[3]; if (y < 100) y += 2000; }
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || y < 2000 || y > 2100) return null;
  return dt.toISOString().slice(0, 10);
}

function columnMap(headers: string[], fields: Record<string, string>): Map<string, number> {
  const out = new Map<string, number>();
  const keys = Object.keys(fields).sort((a, b) => b.length - a.length);
  headers.forEach((h, i) => {
    const k = keyOf(String(h ?? ""));
    if (!k) return;
    const hit = keys.find((f) => k === f || k.startsWith(f));
    if (hit && !out.has(fields[hit])) out.set(fields[hit], i);
  });
  return out;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Not found", { status: 404 });
  if (!sameSecret(req.headers.get("x-pangia-secret") ?? "", Deno.env.get("LOGS_SYNC_SECRET") ?? "")) {
    return new Response("Not allowed", { status: 401 });
  }
  let body: { kind?: unknown; school?: unknown; fileId?: unknown; headers?: unknown; rows?: unknown; firstRow?: unknown };
  try { body = await req.json(); } catch { return json({ error: "Body must be JSON" }, 400); }

  const kind = body.kind === "cm" || body.kind === "collection" ? body.kind : null;
  const school = String(body.school ?? "").trim().slice(0, 200);
  const fileId = String(body.fileId ?? "").trim();
  if (!kind || !school || !/^[A-Za-z0-9_-]{10,100}$/.test(fileId)) return json({ error: "kind, school and fileId are required" }, 400);
  const headers = Array.isArray(body.headers) ? body.headers.slice(0, 60).map((h) => String(h ?? "")) : [];
  const rows = Array.isArray(body.rows) ? body.rows.slice(0, 8000) : [];
  const firstRow = Number.isInteger(body.firstRow) ? Number(body.firstRow) : 2;

  const fields = kind === "cm" ? CM_FIELDS : COLLECTION_FIELDS;
  const dates = kind === "cm" ? CM_DATES : COLLECTION_DATES;
  const cols = columnMap(headers, fields);
  if (kind === "cm") for (const [f, i] of Object.entries(CM_FALLBACK)) if (!cols.has(f)) cols.set(f, i);
  const must = kind === "cm" ? ["studentName", "action", "status"] : ["studentName", "status"];
  const missing = must.filter((f) => !cols.has(f));
  if (missing.length) return json({ error: "Missing columns: " + missing.join(", ") }, 400);

  const out: Record<string, string | number | null>[] = [];
  rows.forEach((raw, i) => {
    if (!Array.isArray(raw)) return;
    const rec: Record<string, string | number | null> = { row: firstRow + i };
    let any = false;
    for (const [f, c] of cols) {
      const v = String(raw[c] ?? "").trim().slice(0, 2000);
      if (dates.has(f)) rec[f] = v ? toDate(v) : null;
      else rec[f] = v || null;
    }
    const who = rec.studentName || rec.studentId || rec.action || rec.product;
    if (who) any = true;
    if (any) out.push(rec);
  });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const [schools, aliases] = await Promise.all([
    db.from("schools").select("id, name_key"),
    db.from("school_aliases").select("alias_key, school_id"),
  ]);
  if (schools.error) return json({ error: schools.error.message }, 500);
  if (aliases.error) return json({ error: aliases.error.message }, 500);
  const k = keyOf(school);
  const id = schools.data.find((s) => s.name_key === k)?.id ?? aliases.data.find((a) => a.alias_key === k)?.school_id;
  if (!id) return json({ ok: false, unmatched: school });

  const { data, error } = await db.rpc("replace_log_rows", { p_school: id, p_kind: kind, p_file: fileId, p_rows: out });
  if (error) return json({ error: error.message }, 500);
  return json({ ok: true, school, kind, rows: data });
});
