// Turns a US street address into map coordinates, for storage locations (geocode_ in Code.gs).
// Uses the free US Census geocoder: no account or key needed. Only signed-in staff who can
// edit storage may call it, and it only receives the address being saved.

import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ error: "Not found" }, 404);

  // Check the caller as themselves, with their own sign-in, so the database rules decide.
  const auth = req.headers.get("Authorization") ?? "";
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const allowed = await db.rpc("can_edit_storage");
  if (allowed.error || allowed.data !== true) return reply({ error: "Your role cannot add or edit storage locations." }, 403);

  const body = await req.json().catch(() => ({}));
  const address = String(body?.address ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
  if (address.length < 5) return reply({ lat: null, lng: null });

  const url = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=" +
    encodeURIComponent(address);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return reply({ lat: null, lng: null });
    const data = await res.json();
    const hit = data?.result?.addressMatches?.[0]?.coordinates;
    if (!hit || typeof hit.x !== "number" || typeof hit.y !== "number") return reply({ lat: null, lng: null });
    return reply({ lat: hit.y, lng: hit.x });
  } catch {
    return reply({ lat: null, lng: null });
  }
});
