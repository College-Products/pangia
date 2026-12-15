# Pangia: project brief for Claude Code

Pangia is College Products' internal app, and it is becoming the relationship platform for everything we touch: schools, students, parents and our brand. The goal is an app so useful that removing it would do more harm than good, and one that makes life easy for school housing staff and their students.

College Products rents and sells MicroChill combo appliances, loft kits, safes and related products to students at 70+ partner universities. Some schools are rental programs (students order online). Others are lease programs (the school leases units and we invoice the school).

## Working rules (from Nihaal, the owner)

- **No em dashes anywhere** in UI copy, code comments shown to users, or docs. Use periods, commas or colons.
- **Short replies. One step at a time.** Give the exact clicks for every screen (menu, button, field). Nihaal will ask if he needs more.
- **Give options before changing copy.** Don't rewrite wording without offering choices first.
- **Never store SSNs or TINs**, in any table, log or file.
- **Never paste secrets** (API keys, service role keys, passwords) into chat, code or commits. Use environment variables and Supabase secrets.
- Student data is personal data. Store only what a feature needs, and lock it down with row-level security.
- Don't rename Pangia to "Pangea". The spelling is intentional.
- **Hidden private page:** a route that opens only with a secret word Nihaal knows. The Apps Script backend checks the word and returns the content. The word and the content must never appear in this repo (this copy of Code.gs has them blanked out, so never have Nihaal paste the whole repo Code.gs into the live project). **Decision (Dec 15, 2026): the Supabase version drops this page.** It is already off wherever Supabase is on. At the switch-over, delete its front-end code (noteWord, tryNote, renderNote and the sky styles) and the `note` action in Code.gs.

## Current system (as of Dec 2026)

**Front end:** GitHub Pages, repo `College-Products/pangia`, live at https://pangia.collegeproducts.com (HTTPS enforced).
- `index.html`, `app.js` (one vanilla JS file, no framework, hash routes like `#/school/<name>`), `styles.css`, `config.js` (`API_URL` = the Apps Script web app deployment).
- Dark and light themes, a command palette (Ctrl+K), Hitchhiker's Guide easter eggs (keep them).
- The front-end files live at the repo root, and GitHub Pages serves them from there. There is no separate `site/` copy.

**Backend:** Google Apps Script project "CP Pangia".
- `Code.gs` is in `apps-script/` in this repo. The one-time import files (ImportMaster, ImportContracts, ImportContractDocs, ImportLocations, ImportInvoicing, ImportAssets, ImportOldSales) are kept out on purpose: they hold contact details and business figures, and they've already been run.
- `doPost` takes a text/plain JSON body `{action, payload, idToken}` and verifies a Google ID token. A `handlers` map routes actions.
- Data lives in the Google Sheet **"Pangia - Data"**, with tabs for Schools snapshot, Registered Info, Contacts, Contracts, Billing Terms, Invoices, School Tax, Tax States, Tax Filing Log, Sales Orders, Sales Lines (with a Term column), Old Site Sales, Products, Shipments, Rental Moves, Daily Stats, Assets, Users & Roles, Onboarding, and others.
- Time triggers: `refreshSnapshot` (every 15 min) and `syncSales` (WooCommerce orders; every 10 min while backfilling, hourly after). `resetSalesSync` rebuilds the sales tabs from scratch.
- Sales sync lessons: page by order **id ascending** (not modified date), and save the *next* page number, not page + 1. Stop reading at 150 s so the write finishes inside the 6-minute limit. About 21,300 orders since Jan 2025.

**Roles and caps** (the backend's `capsFor_`):
- Roles: Manager (all), Customer Success, Sales, Finance, On-Field, Campus Manager, School Admin.
- Caps include `finance`, `inventory`, `inventory.edit` (On-Field and Manager), `onboarding` and `assets`.
- School Admin and Campus Manager are scoped to their own schools.

**Features already built:**
- Directory: schools, contacts, contracts, map, Asset Library (including B2B partner marketing kits).
- Home: Today strip, sparklines, auto refresh, mini map, Customize.
- Finance: invoices, sales tax by school, Iowa monthly filing, year-end summary.
- Inventory: stock by location, shipments log, rental stock by product, Restock planner, Products.
- Season board: deliveries, fall collection, spring collection.
- Onboarding checklist: 19 items in 4 groups, 12 of them ticked automatically.
- Logs: CM, Delivery and Collection.
- Sidebar Apps links: Collections app, CM Logs app, Website admin (Managers only).

**Business data notes:**
- Seasons run March to February, because spring orders for the fall count toward that fall.
- Rental units come back each year. The units a school needs = year-long rentals + the larger of fall-only or spring-only. "Purchase" items don't come back.
- Loft configurations are a setup service, not units to buy.
- The 2.6 fridge is now the 2.7 fridge. Both count as one product.
- Tax is stored as a fee line ("Tax (x%)"). Iowa is the registered state.

## Integrations (connect, don't replace)

- **WooCommerce** (collegeproducts.com, Cloudways): orders, statuses (including `delivered`, `returned`), rental term meta, My Account page. Source of truth for orders.
- **Klaviyo**: student email and SMS, school date properties (move-in, move-out, mid-semester).
- **HubSpot**: B2B sales pipeline for schools.
- **Microsoft 365 / OneDrive / SharePoint**: contract PDFs, marketing kits.
- Pangia becomes the hub. It reads from these and pushes changes back where it makes sense. It does not replace them.

## The plan: move to Supabase

Decision (Dec 10, 2026): move the data to **Supabase**. Build on the **Free plan**. Nihaal upgrades to Pro ($25/month) only when the full project is ready to launch. Free projects pause after 1 week of inactivity, so restore the project from the dashboard if needed.

**Switched over (Dec 15, 2026):** the live site runs on Supabase (`USE_SUPABASE: true` in config.js). The Google Sheet is no longer edited by Pangia and stays as a backup. Apps Script still runs the CM, Delivery and Collection log sync into Supabase. Still on the Free plan: upgrade to Pro before school partners get access.

**Why:** students and parents need fast, secure logins without Google accounts. We have 20,000+ orders a year. Each school must see only its own data, and Postgres row-level security enforces that.

### Architecture

- **Front end:** stays on GitHub Pages. It talks to Supabase through `supabase-js`, using the anon key and RLS. Never put the service role key in the browser.
- **Auth:** Supabase Auth. Staff and school users sign in with Google or an email link. Students and parents sign in with an email link or a password.
- **Database:** Postgres, with schema changes as migrations in `supabase/migrations` (use the Supabase CLI). Every table has RLS turned on.
- **Server jobs:** Supabase Edge Functions, plus scheduled runs (pg_cron), for the WooCommerce sync, Klaviyo and HubSpot pushes, and the inventory snapshot. During the switch, Apps Script can keep running and write into Supabase.
- **Files:** Supabase Storage (private buckets) for documents. Contract PDFs can stay on SharePoint and be stored as links.

### Data model (starting point)

- `schools`, `school_programs` (rental or lease), `contracts`, `billing_terms`, `school_tax`
- `contacts` (school staff), `profiles` (every signed-in user: role, linked school or student)
- `students`, `parents`, `student_parent`
- `orders`, `order_lines` (Woo id, term, product), `products`, `product_aliases`
- `locations` (warehouses and school storage), `shipments` (the stock ledger), `rental_moves`
- `invoices`, `tax_filings`
- `assets`, `onboarding_items`
- `messages` and `tickets` (school, student and parent conversations), `activity` (one timeline per school and per student)
- `daily_stats`

### RLS rules

- Internal staff: by role, matching today's caps.
- School staff: only rows for their school(s).
- Students: only their own orders, messages and tickets.
- Parents: only the students they're linked to.

### Build order

1. **Foundation:** Supabase project, schema, RLS, and a one-time import from "Pangia - Data". Switch the internal app to Supabase with feature parity, and keep the Sheets as backups and exports during the switch.
2. **School portal (first win):** housing staff log in and see their students, deliveries, pickups, rental stock, invoices, contracts and marketing kit. They can message our team, and they get reports and exports.
3. **Student and parent portal:** order status, delivery and pickup dates, returns, transfers and extensions (tie in with the WooCommerce My Account "Take Action" work), and support tickets.
4. **Brand side:** campaigns, reviews, social and the marketing calendar per school, connected to Klaviyo and HubSpot.
5. **Polish:** On-Field phone mode (big buttons, no scanning), notifications, and a 1099 tracker.

## Open items carried over

- Move-in and move-out dates are mostly empty. They're needed for the Season board's "Behind" tracking, and could come from the Klaviyo school dates sheet.
- Confirm the WooCommerce Delivered status slug is `delivered`.
- Clark Atlanta, Goucher and MSOE are lease schools that aren't in the directory yet.
- 6 contracts have PDFs but no dates. Finance needs to mark the old 2025 invoices Paid.
- Add the team in Users & Roles. Warehouse opening counts are still to be entered by On-Field.
- Restock planner: Utah and Texas A&M show a big gap between last season's units and on hand. Check whether those units are in storage.
