// Pulls new and changed WooCommerce orders into the orders and order_lines tables
// (syncSales in Code.gs). Called every 10 minutes by the database scheduler, and picks up
// where it left off, so it is safe to run any time.
//
// Secrets (set with `supabase secrets set`, never in this repo):
//   SYNC_ORDERS_SECRET   shared with the scheduler through Vault, so only it can call this
//   WOO_SITE_URL         for example https://collegeproducts.com
//   WOO_CONSUMER_KEY     a Read-only WooCommerce REST API key
//   WOO_CONSUMER_SECRET
//   ORDER_KEY_SECRET     makes customer_key, so emails are never stored
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from "npm:@supabase/supabase-js@2.120.0";

// Lessons from the Apps Script sync: page by id ascending (pages don't shift when an order is
// edited), save the next page to read, and stop reading well before the time limit.
const BUDGET_MS = 100_000;
const PER_PAGE = 100;
const DEFAULT_FROM = "2025-01-01";
const NON_SALE = ["pending", "failed", "cancelled", "trash", "checkout-draft", "draft", "auto-draft"];
const FIELDS = "id,number,status,date_paid,date_created,date_modified_gmt,billing,meta_data,line_items,fee_lines,shipping_total,discount_total,total_tax,total,refunds";

type Woo = Record<string, any>;
type Product = { id: string; name: string; aliases: string[] };
type State = { from?: string; since?: string; page?: number; runStart?: string; doneAt?: string };

const num = (v: unknown) => Number(v) || 0;
const round2 = (v: number) => Math.round(v * 100) / 100;

function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** schoolKey_ in Code.gs. */
function schoolKey(name: string): string {
  return String(name || "").replace(/&amp;/gi, "&").replace(/&#0?39;|&rsquo;/gi, "'").toLowerCase()
    .replace(/univesity/g, "university").replace(/\bsaint\b/g, "st").replace(/&/g, " ")
    .replace(/\b(and|at|the)\b/g, " ").replace(/[^a-z0-9]/g, "");
}
/** normalize_ in Code.gs, the form school_aliases uses. */
function norm(s: string): string {
  return String(s || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
}

/** matchProduct_ in Code.gs. */
function matchProduct(text: string, products: Product[]): string | null {
  const s = " " + String(text || "").toLowerCase().replace(/[^a-z0-9./ ]/g, " ").replace(/\s+/g, " ") + " ";
  let best: string | null = null, bestLen = 0;
  for (const p of products) {
    for (const a of [p.name, ...p.aliases]) {
      const al = String(a).toLowerCase().trim();
      if (al && s.includes(" " + al + " ") && al.length > bestLen) { best = p.id; bestLen = al.length; }
    }
  }
  return best;
}

/** rentalTerm_ in Code.gs. */
function rentalTerm(li: Woo): string | null {
  const m = (li.meta_data || []).find((x: Woo) => /^rental$/i.test(String(x.key)) || /term|rental period/i.test(String(x.key)));
  const v = String((m && (m.display_value || m.value)) || "").replace(/<[^>]*>/g, " ").toLowerCase();
  if (/purchase/.test(v)) return "Purchase";
  if (/fall/.test(v)) return "Fall";
  if (/spring/.test(v)) return "Spring";
  if (/summer/.test(v)) return "Summer";
  if (/academic|full year|school year|year/.test(v)) return "Academic year";
  return null;
}

const isTaxFee = (f: Woo) => /\btax\b/i.test(String(f.name || "")) && !/processing/i.test(String(f.name || ""));
const isProcessingFee = (f: Woo) => /processing fee/i.test(String(f.name || ""));

function billingSchool(o: Woo): string {
  const m = (o.meta_data || []).find((x: Woo) => /^_?billing_school_name$/i.test(String(x.key)));
  return m ? String(m.value || "").replace(/&amp;/gi, "&").trim() : "";
}

async function customerKey(email: string): Promise<string | null> {
  const e = String(email || "").trim().toLowerCase();
  const secret = Deno.env.get("ORDER_KEY_SECRET");
  if (!e || !secret) return null;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(e));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Shelf and Ladder upgrades chosen with a line. One option can hold both ("Shelf, Ladder"), and each one counts. */
function upgradeAddons(li: Woo): string[] | null {
  const out: string[] = [];
  for (const m of li.meta_data || []) {
    if (!/upgrade/i.test(String(m.key))) continue;
    const text = typeof m.value === "string" ? m.value : JSON.stringify(m.value);
    if (/ladder/i.test(text)) out.push("Ladder");
    if (/shelf/i.test(text)) out.push("Shelf");
  }
  return out.length ? out : null;
}

const decodeHtml = (s: string) => s.replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c)))
  .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&nbsp;/g, " ");

/** What was picked for an option, without the price: "Shelf (+$19.99), Ladder (+$34.99)" is "Shelf, Ladder". */
function chosen(li: Woo, key: RegExp): string {
  const out: string[] = [];
  for (const m of li.meta_data || []) {
    if (!key.test(String(m.key)) || typeof m.value !== "string") continue;
    const text = decodeHtml(m.value).replace(/<[^>]*>/g, " ").replace(/\(\s*\+[^)]*\)/g, "").replace(/\s*-\s*in\s*-\s*/gi, "-in-")
      .replace(/\s+,/g, ",").replace(/\s+/g, " ").trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out.join(", ").slice(0, 200);
}

/** Order details typed at checkout, such as hall and room. */
function detail(o: Woo, key: RegExp): string {
  const m = (o.meta_data || []).find((x: Woo) => key.test(String(x.key)) && String(x.value ?? "").trim());
  return m ? decodeHtml(String(m.value)).replace(/\s+/g, " ").trim().slice(0, 120) : "";
}

/** Rental seasons start on March 1. Student details are only kept for the current one. */
function seasonStart(): string {
  const now = new Date();
  return `${now.getUTCMonth() >= 2 ? now.getUTCFullYear() : now.getUTCFullYear() - 1}-03-01`;
}

/**
 * Each school's rental quantity per store product (the Inventory Sync sheet's stock numbers).
 * Read-only: Pangia never changes the store. A failure here never stops the order sync.
 */
async function syncStoreStock(db: ReturnType<typeof createClient>, schoolFor: (uni: string, name: string) => string | null) {
  const products: Woo[] = [];
  for (let page = 1; page <= 10; page++) {
    const r = await wooGet("products", { per_page: 100, page, status: "any", _fields: "id,name,sku,status,categories,meta_data" });
    products.push(...r.body);
    if (page >= r.pages || !r.body.length) break;
  }
  if (!products.length) return 0;
  // University names, for schools whose store id isn't in the directory yet.
  const site = String(Deno.env.get("WOO_SITE_URL") || "").replace(/\/+$/, "");
  const uniNames = new Map<string, string>();
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`${site}/wp-json/wp/v2/university?per_page=100&page=${page}&_fields=id,title`, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Pangia/1.0", Accept: "application/json" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) break;
    const batch = (await res.json()) as Woo[];
    if (!batch.length) break;
    for (const u of batch) uniNames.set(String(u.id), decodeHtml(String(u.title?.rendered || "")));
    if (batch.length < 100) break;
  }
  const now = new Date().toISOString();
  const productRows = products.map((p) => ({
    id: Number(p.id), name: decodeHtml(String(p.name || "")).slice(0, 200), sku: String(p.sku || ""), status: String(p.status || ""),
    categories: (p.categories || []).map((c: Woo) => decodeHtml(String(c.name || ""))), synced_at: now,
  }));
  const stockRows: Woo[] = [];
  for (const p of products) {
    const meta = (p.meta_data || []).find((m: Woo) => m.key === "_upm_university_data");
    let data: Woo = {};
    try { data = meta ? (typeof meta.value === "string" ? JSON.parse(meta.value) : meta.value) || {} : {}; } catch { data = {}; }
    for (const [uni, entry] of Object.entries(data)) {
      const name = uniNames.get(uni) || null;
      stockRows.push({ product_id: Number(p.id), university_id: uni, university_name: name,
        school_id: schoolFor(uni, name || ""), rental_qty: parseInt(String((entry as Woo)?.rental_qty || "0"), 10) || 0, synced_at: now });
    }
  }
  const up = await db.from("woo_products").upsert(productRows);
  if (up.error) throw up.error;
  const del = await db.from("woo_school_stock").delete().lt("synced_at", now);
  if (del.error) throw del.error;
  for (let i = 0; i < stockRows.length; i += 500) {
    const ins = await db.from("woo_school_stock").upsert(stockRows.slice(i, i + 500));
    if (ins.error) throw ins.error;
  }
  return stockRows.length;
}

async function wooGet(path: string, params: Record<string, string | number>) {
  const site = String(Deno.env.get("WOO_SITE_URL") || "").replace(/\/+$/, "");
  const key = Deno.env.get("WOO_CONSUMER_KEY"), secret = Deno.env.get("WOO_CONSUMER_SECRET");
  if (!site || !key || !secret) throw new Error("WooCommerce is not connected: WOO_SITE_URL, WOO_CONSUMER_KEY and WOO_CONSUMER_SECRET are not all set.");
  const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const res = await fetch(`${site}/wp-json/wc/v3/${path}?${q}`, {
    headers: { Authorization: "Basic " + btoa(`${key}:${secret}`), "User-Agent": "Pangia/1.0" },
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`WooCommerce ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return { body: (await res.json()) as Woo[], pages: Number(res.headers.get("x-wp-totalpages") || 1) };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Not found", { status: 404 });
  if (!sameSecret(req.headers.get("x-pangia-secret") ?? "", Deno.env.get("SYNC_ORDERS_SECRET") ?? "")) {
    return new Response("Not allowed", { status: 401 });
  }
  const started = Date.now();
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  try {
    const st = await db.rpc("sync_state_get", { p_name: "woo_orders" });
    if (st.error) throw st.error;
    const state = (st.data || {}) as State;
    const from = (state.from || DEFAULT_FROM).slice(0, 10);
    const since = state.since || `${from}T00:00:00`;
    let page = state.page || 1;
    const runStart = state.runStart || new Date().toISOString().slice(0, 19);

    // Lookups for matching schools and products.
    const [schoolsRes, aliasesRes, productsRes] = await Promise.all([
      db.from("schools").select("id, name, woo_university_id"),
      db.from("school_aliases").select("alias_key, school_id"),
      db.from("products").select("id, name, aliases, active"),
    ]);
    for (const r of [schoolsRes, aliasesRes, productsRes]) if (r.error) throw r.error;
    const byUni = new Map<string, { id: string; uni: string }>();
    const byName = new Map<string, { id: string; uni: string | null }>();
    for (const s of schoolsRes.data!) {
      if (s.woo_university_id) byUni.set(String(s.woo_university_id), { id: s.id, uni: String(s.woo_university_id) });
      byName.set(schoolKey(s.name), { id: s.id, uni: s.woo_university_id });
    }
    const uniOf = new Map<string, string | null>(schoolsRes.data!.map((s) => [s.id, s.woo_university_id]));
    const aliasByNorm = new Map<string, string>(aliasesRes.data!.map((a) => [a.alias_key, a.school_id]));
    const products = productsRes.data as Product[];

    const findSchool = (o: Woo): { schoolId: string | null; uni: string | null; billing: string } => {
      const billing = billingSchool(o);
      for (const li of o.line_items || []) {
        const m = (li.meta_data || []).find((x: Woo) => /^_?university[ _]?id$/i.test(String(x.key)));
        const uni = m ? String(m.value).trim() : "";
        if (uni) return { schoolId: byUni.get(uni)?.id ?? null, uni, billing };
      }
      const hit = byName.get(schoolKey(billing));
      if (hit) return { schoolId: hit.id, uni: hit.uni, billing };
      const alias = aliasByNorm.get(norm(billing));
      if (alias) return { schoolId: alias, uni: uniOf.get(alias) ?? null, billing };
      return { schoolId: null, uni: null, billing };
    };

    // School stock first: a couple of quick requests.
    let stock: number | string = 0;
    try {
      stock = await syncStoreStock(db, (uni, name) =>
        byUni.get(uni)?.id ?? byName.get(schoolKey(name))?.id ?? aliasByNorm.get(norm(name)) ?? null);
    } catch (e) {
      stock = "failed: " + (e instanceof Error ? e.message : (e as { message?: string })?.message || String(e)).slice(0, 120);
      console.error("store stock sync", stock);
    }

    let fetched = 0, removed = 0, done = false;
    while (Date.now() - started < BUDGET_MS) {
      const res = await wooGet("orders", {
        per_page: PER_PAGE, _fields: FIELDS, page, after: `${from}T00:00:00`, modified_after: since,
        orderby: "id", order: "asc", status: "any", dates_are_gmt: "true",
      });

      const keep: Woo[] = [], drop: number[] = [];
      for (const o of res.body) {
        const placed = String(o.date_paid || o.date_created || "").slice(0, 10);
        if (NON_SALE.includes(String(o.status)) || placed < from) drop.push(Number(o.id));
        else keep.push(o);
      }

      const orderRows: Woo[] = [], lineRows: Woo[] = [], peopleRows: Woo[] = [];
      for (const o of keep) {
        const placed = String(o.date_paid || o.date_created || "").slice(0, 10);
        const school = findSchool(o);
        const fees: Woo[] = o.fee_lines || [];
        const tax = fees.filter(isTaxFee).reduce((a, f) => a + num(f.total), 0) + num(o.total_tax);
        const processing = fees.filter(isProcessingFee).reduce((a, f) => a + num(f.total), 0);
        const otherFees = fees.filter((f) => !isTaxFee(f) && !isProcessingFee(f));
        const rateFee = fees.filter(isTaxFee).map((f) => (String(f.name).match(/([\d.]+)\s*%/) || [])[1]).find(Boolean);
        const itemsNet = (o.line_items || []).reduce((a: number, li: Woo) => a + num(li.total), 0);
        const other = otherFees.reduce((a, f) => a + num(f.total), 0);
        const taxable = tax > 0 ? itemsNet + other : 0;
        const share = (v: number) => (taxable > 0 ? round2(tax * v / taxable) : 0);
        const total = num(o.total);
        const refunded = (o.refunds || []).reduce((a: number, r: Woo) => a + Math.abs(num(r.total)), 0);

        orderRows.push({
          id: Number(o.id), number: String(o.number || o.id), placed_on: placed, status: String(o.status || ""),
          school_id: school.schoolId, woo_university_id: school.uni, billing_school: school.billing || null,
          items_net: round2(itemsNet), taxable_net: round2(taxable), shipping: round2(num(o.shipping_total)), other_fees: round2(other),
          processing_fee: round2(processing), discount: round2(num(o.discount_total)), tax: round2(tax),
          tax_rate: rateFee ? Number(rateFee) : null, total: round2(total), refunded: round2(refunded),
          refunded_tax: total > 0 ? round2(refunded * tax / total) : 0,
          status_changed_at: o.date_modified_gmt ? o.date_modified_gmt + "Z" : null,
          customer_key: await customerKey(o.billing?.email), synced_at: new Date().toISOString(),
        });

        if (placed >= seasonStart()) {
          peopleRows.push({ order_id: Number(o.id),
            student_name: `${o.billing?.first_name || ""} ${o.billing?.last_name || ""}`.replace(/\s+/g, " ").trim().slice(0, 120),
            hall: detail(o, /^_?billing_hall_name$/i), room: detail(o, /^_?billing_room_number$/i) });
        }

        let n = 0;
        for (const li of o.line_items || []) {
          const name = String(li.name || "").slice(0, 120);
          lineRows.push({ order_id: Number(o.id), line_no: ++n, name, product_id: matchProduct(name, products),
            qty: num(li.quantity), net: round2(num(li.total)), tax: share(num(li.total)), term: rentalTerm(li),
            woo_product_id: Number(li.product_id) || 0, addons: upgradeAddons(li),
            upgrades: chosen(li, /^upgrades?$/i), services: chosen(li, /^insurance$/i) });
        }
        for (const f of otherFees) {
          const v = num(f.total);
          lineRows.push({ order_id: Number(o.id), line_no: ++n,
            name: /^transfer/i.test(String(f.name)) ? "Transfer fee" : String(f.name || "Fee").slice(0, 120),
            product_id: null, qty: 1, net: round2(v), tax: share(v), term: null, upgrades: "", services: "" });
        }
        if (processing) {
          lineRows.push({ order_id: Number(o.id), line_no: ++n, name: "Processing fee", product_id: null, qty: 1, net: round2(processing), tax: 0, term: null, upgrades: "", services: "" });
        }
      }

      if (drop.length) {
        const d = await db.from("orders").delete().in("id", drop);
        if (d.error) throw d.error;
        removed += drop.length;
      }
      if (orderRows.length) {
        const up = await db.from("orders").upsert(orderRows);
        if (up.error) throw up.error;
        // Replace the lines, since an edited order can lose or gain lines.
        const del = await db.from("order_lines").delete().in("order_id", orderRows.map((r) => r.id));
        if (del.error) throw del.error;
        if (lineRows.length) {
          const ins = await db.from("order_lines").insert(lineRows);
          if (ins.error) throw ins.error;
        }
        if (peopleRows.length) {
          const who = await db.from("order_people").upsert(peopleRows);
          if (who.error) throw who.error;
        }
      }
      fetched += orderRows.length;

      if (page >= res.pages || res.body.length === 0) { done = true; break; }
      page++;
      // Saved after each page, so a cut-off run loses nothing.
      await db.rpc("sync_state_set", { p_name: "woo_orders", p_value: { from, since, page, runStart, doneAt: state.doneAt } });
    }

    let filled = 0;
    if (done) {
      const f = await db.rpc("fill_order_schools");
      if (!f.error) filled = f.data as number;
      await db.rpc("sync_state_set", { p_name: "woo_orders", p_value: { from, since: runStart, doneAt: new Date().toISOString() } });
    } else {
      await db.rpc("sync_state_set", { p_name: "woo_orders", p_value: { from, since, page, runStart, doneAt: state.doneAt } });
    }
    return Response.json({ done, fetched, removed, filled, stock, page: done ? null : page });
  } catch (e) {
    const msg = e instanceof Error ? e.message : (e as { message?: string })?.message || String(e);
    console.error("sync-orders failed:", msg);
    return Response.json({ error: msg.slice(0, 300) }, { status: 500 });
  }
});
