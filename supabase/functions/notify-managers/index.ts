// Emails Managers when a school's registered info changes (notifyManagers_ in Code.gs),
// emails new messages to the other side of the conversation,
// emails Managers when a school asks for more marketing material,
// and emails Super Admins (only) 60 and 30 days before a contract ends.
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

  const msg = await notifyMessages(db, cutoff);
  failures.push(...msg.failures);

  const mk = await notifyMarketing(db, to);
  failures.push(...mk.failures);

  const ct = await notifyContracts(db);
  failures.push(...ct.failures);

  return Response.json({ sent, messages: msg.sent, marketing: mk.sent, contracts: ct.sent, failures }, { status: failures.length ? 502 : 200 });
});

// Marketing material requests: one email per request, to every active Manager.
// deno-lint-ignore no-explicit-any
async function notifyMarketing(db: any, to: string[]): Promise<{ sent: number; failures: string[] }> {
  const failures: string[] = [];
  const pending = await db.from("marketing_requests")
    .select("id, school_id, requested_by_name, rack_cards, posters, other_qty, other_item, note, schools(name)")
    .is("notified_at", null).order("at", { ascending: true }).limit(100);
  if (pending.error) return { sent: 0, failures: [pending.error.message] };
  let sent = 0;
  for (const r of pending.data ?? []) {
    const school = r.schools?.name || "A school";
    const items = [["Rack cards", r.rack_cards], ["Posters", r.posters], [`Other: ${r.other_item}`, r.other_qty]].filter((x) => Number(x[1]) > 0);
    const html =
      `<p><b>${escapeHtml(r.requested_by_name || "A School Admin")}</b> at <b>${escapeHtml(school)}</b> asked for more marketing material.</p>` +
      `<ul>${items.map((x) => `<li>${escapeHtml(String(x[0]))}: <b>${Number(x[1])}</b></li>`).join("")}</ul>` +
      (r.note ? `<p style="white-space:pre-wrap">Note: ${escapeHtml(r.note)}</p>` : "") +
      `<p><a href="${escapeHtml(`${APP_URL}/#/school/${encodeURIComponent(school)}`)}">Open the school in Pangia</a></p>`;
    try {
      await sendEmail(to, `Pangia: ${school} needs marketing material`, html);
      const mark = await db.from("marketing_requests").update({ notified_at: new Date().toISOString() }).eq("id", r.id);
      if (mark.error) failures.push(mark.error.message);
      else sent++;
    } catch (e) {
      failures.push(String(e));
    }
  }
  return { sent, failures };
}

// Contract renewal reminders: internal, to active Super Admins only. Never to schools or Campus Managers.
// deno-lint-ignore no-explicit-any
async function notifyContracts(db: any): Promise<{ sent: number; failures: string[] }> {
  const failures: string[] = [];
  const due = await db.rpc("contract_reminders_due");
  if (due.error) return { sent: 0, failures: [due.error.message] };
  if (!(due.data ?? []).length) return { sent: 0, failures };
  const admins = await db.from("profiles").select("email").eq("role", "manager").eq("super_admin", true).eq("status", "active");
  if (admins.error) return { sent: 0, failures: [admins.error.message] };
  const to = ((admins.data ?? []) as { email: string | null }[]).map((p) => p.email).filter(Boolean) as string[];
  if (!to.length) return { sent: 0, failures: ["Contract reminders are due, but there are no active Super Admins"] };
  let sent = 0;
  for (const c of due.data) {
    const ends = new Date(`${c.end_date}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
    const left = `${c.days_left} day${c.days_left === 1 ? "" : "s"}`;
    // Saved before sending, so a failed save can never repeat the email every 5 minutes.
    const mark = await db.from("contract_reminders").insert({ contract_id: c.contract_id, end_date: c.end_date, days: c.days });
    if (mark.error) { failures.push(mark.error.message); continue; }
    try {
      await sendEmail(to, `Pangia: ${c.school} contract ends in ${left}`,
        `<p>The contract with <b>${escapeHtml(c.school)}</b> ends on <b>${escapeHtml(ends)}</b> (${left} from today).</p>` +
        `<p><a href="${escapeHtml(`${APP_URL}/#/school/${encodeURIComponent(c.school)}`)}">Open in Pangia</a></p>`);
      sent++;
    } catch (e) {
      failures.push(String(e));
      // Not sent: clear the mark so the next run tries again.
      const undo = await db.from("contract_reminders").delete().eq("contract_id", c.contract_id).eq("end_date", c.end_date).eq("days", c.days);
      if (undo.error) failures.push(undo.error.message);
      continue;
    }
    const log = await db.from("activity").insert({ school_id: c.school_id, tag: "CT", text: `${c.days}-day renewal reminder emailed` });
    if (log.error) failures.push(log.error.message);
  }
  return { sent, failures };
}

type Message = { id: number; school_id: string; channel: "school" | "cm"; side: "school" | "team"; author_name: string; body: string };
type Person = { id: string; email: string | null; role: string };

// School messages: a school's message goes to our team, and our reply goes to that school's School Admins.
// Campus Managers have their own conversation (channel 'cm'), which only goes between them and Managers.
// One email per school, conversation and side, for messages not sent yet.
// deno-lint-ignore no-explicit-any
async function notifyMessages(db: any, cutoff: string): Promise<{ sent: number; failures: string[] }> {
  const failures: string[] = [];
  const pending = await db.from("school_messages").select("id, school_id, channel, side, author_name, body")
    .is("notified_at", null).lt("at", cutoff).order("at", { ascending: true }).limit(500);
  if (pending.error) return { sent: 0, failures: [pending.error.message] };
  const rows = (pending.data ?? []) as Message[];
  if (!rows.length) return { sent: 0, failures };

  const schoolIds = [...new Set(rows.map((m) => m.school_id))];
  const [schools, people, links] = await Promise.all([
    db.from("schools").select("id, name").in("id", schoolIds),
    db.from("profiles").select("id, email, role").eq("status", "active").in("role", ["manager", "customer_success", "school_admin", "campus_manager"]),
    db.from("profile_schools").select("profile_id, school_id"),
  ]);
  for (const r of [schools, people, links]) if (r.error) return { sent: 0, failures: [r.error.message] };
  const nameOf = new Map<string, string>((schools.data ?? []).map((s: { id: string; name: string }) => [s.id, s.name]));
  const scope = new Map<string, Set<string>>();
  for (const l of (links.data ?? []) as { profile_id: string; school_id: string }[]) {
    scope.set(l.profile_id, (scope.get(l.profile_id) ?? new Set<string>()).add(l.school_id));
  }

  const recipients = (school: string, toSide: "school" | "team", channel: string): string[] =>
    ((people.data ?? []) as Person[]).filter((p) => {
      if (!p.email) return false;
      const mine = scope.get(p.id);
      if (toSide === "school") return p.role === (channel === "cm" ? "campus_manager" : "school_admin") && !!mine?.has(school);
      if (p.role === "manager") return true;
      return channel !== "cm" && p.role === "customer_success" && (!mine || mine.has(school));
    }).map((p) => p.email as string);

  const groups = new Map<string, Message[]>();
  for (const m of rows) {
    const key = `${m.school_id}|${m.channel}|${m.side}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }

  let sent = 0;
  for (const list of groups.values()) {
    const schoolId = list[0].school_id;
    const school = nameOf.get(schoolId) || "A school";
    const toSide = list[0].side === "school" ? "team" : "school";
    const to = recipients(schoolId, toSide, list[0].channel);
    const cm = list[0].channel === "cm";
    try {
      if (to.length) {
        const link = toSide === "team" ? `${APP_URL}/#/messages/${encodeURIComponent(school)}${cm ? "?with=cm" : ""}` : cm ? `${APP_URL}/#/messages/${encodeURIComponent(school)}` : `${APP_URL}/`;
        const items = list.map((m) =>
          `<p style="margin:0 0 4px"><b>${escapeHtml(m.author_name || "Someone")}</b></p>` +
          `<p style="margin:0 0 16px;white-space:pre-wrap">${escapeHtml(m.body)}</p>`).join("");
        const subject = toSide === "team" ? `Pangia: new message from ${cm ? "the Campus Manager at " : ""}${school}` : "Pangia: College Products replied to your message";
        const intro = toSide === "team"
          ? `<p>New message from ${cm ? "the Campus Manager at " : ""}<b>${escapeHtml(school)}</b>:</p>`
          : `<p>College Products replied to your message for <b>${escapeHtml(school)}</b>:</p>`;
        // Each person gets their own email, so school staff never see each other's addresses.
        for (const addr of to) await sendEmail([addr], subject, intro + items + `<p><a href="${escapeHtml(link)}">Reply in Pangia</a></p>`);
        sent++;
      }
      // Marked even with no one to email, so old messages never pile up.
      const mark = await db.from("school_messages").update({ notified_at: new Date().toISOString() }).in("id", list.map((m) => m.id));
      if (mark.error) failures.push(mark.error.message);
    } catch (e) {
      failures.push(String(e));
    }
  }
  return { sent, failures };
}
