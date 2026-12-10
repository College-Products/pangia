// Emails Managers when a school's registered info changes (notifyManagers_ in Code.gs).
// Called every 5 minutes by the database scheduler (see the manager_alerts migration).
//
// Secrets (set with `supabase secrets set`, never in this repo):
//   NOTIFY_SECRET   shared with the scheduler through Vault, so only it can call this
//   RESEND_API_KEY  Resend API key for sending
//   NOTIFY_FROM     optional, defaults to "Pangia <pangia@collegeproducts.com>"
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const APP_URL = "https://pangia.collegeproducts.com";
// Wait a minute after a change, so one save with several fields becomes one email.
const SETTLE_MS = 60_000;

type Change = {
  id: string;
  at: string;
  school_id: string | null;
  school_name: string | null;
  field_label: string;
  actor_id: string | null;
  actor_name: string | null;
};

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sendEmail(to: string[], subject: string, html: string): Promise<void> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: Deno.env.get("NOTIFY_FROM") || "Pangia <pangia@collegeproducts.com>",
      to,
      subject,
      html,
    }),
  });
  if (!res.ok) throw new Error(`Resend replied ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Not found", { status: 404 });
  if (!sameSecret(req.headers.get("x-pangia-secret") ?? "", Deno.env.get("NOTIFY_SECRET") ?? "")) {
    return new Response("Not allowed", { status: 401 });
  }
  if (!Deno.env.get("RESEND_API_KEY")) return new Response("RESEND_API_KEY is not set", { status: 500 });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const managers = await db.from("profiles").select("email").eq("role", "manager").eq("status", "active");
  if (managers.error) return new Response(managers.error.message, { status: 500 });
  const to = (managers.data ?? []).map((m) => m.email).filter(Boolean);
  if (!to.length) return Response.json({ sent: 0, note: "No active Managers" });

  const body = await req.json().catch(() => ({}));
  if (body && body.test === true) {
    await sendEmail(to, "Pangia: email alerts are working",
      "<p>This is a test from Pangia. Managers will get an email like this when a school updates its registered info.</p>");
    return Response.json({ sent: 1, test: true });
  }

  const cutoff = new Date(Date.now() - SETTLE_MS).toISOString();
  const pending = await db.from("change_history")
    .select("id, at, school_id, school_name, field_label, actor_id, actor_name")
    .eq("kind", "reg").eq("source", "pangia").is("notified_at", null).lt("at", cutoff)
    .order("at", { ascending: true }).limit(500);
  if (pending.error) return new Response(pending.error.message, { status: 500 });

  // One email per school and person.
  const groups = new Map<string, Change[]>();
  for (const c of (pending.data ?? []) as Change[]) {
    const key = `${c.school_id ?? ""}|${c.actor_id ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }

  let sent = 0;
  const failures: string[] = [];
  for (const changes of groups.values()) {
    const school = changes[0].school_name || "A school";
    const who = changes[0].actor_name || "Someone";
    const labels = [...new Set(changes.map((c) => c.field_label))].join(", ");
    const link = `${APP_URL}/#/school/${encodeURIComponent(school)}`;
    const html =
      `<p><b>${escapeHtml(who)}</b> updated registered info for <b>${escapeHtml(school)}</b>.</p>` +
      `<p>Changed: ${escapeHtml(labels)}</p>` +
      `<p><a href="${escapeHtml(link)}">Open in Pangia</a></p>`;
    try {
      await sendEmail(to, `Pangia: ${school} registered info updated`, html);
      const ids = changes.map((c) => c.id);
      const mark = await db.from("change_history").update({ notified_at: new Date().toISOString() }).in("id", ids);
      if (mark.error) failures.push(mark.error.message);
      else sent++;
    } catch (e) {
      // Left unmarked, so the next run tries again.
      failures.push(String(e));
    }
  }

  return Response.json({ sent, failures }, { status: failures.length ? 502 : 200 });
});
