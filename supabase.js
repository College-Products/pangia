/* Pangia | Supabase connection
 * Used only when PANGIA_CONFIG.USE_SUPABASE is true. Areas move here one at a time.
 * The publishable key is safe in the browser: row-level security decides what each person sees.
 */
(function () {
  'use strict';

  var CFG = window.PANGIA_CONFIG || {};
  var client = null;
  var schoolsCache = null;

  var ROLE_TO_DB = { 'Primary': 'primary', 'Secondary': 'secondary', 'Housing': 'housing', 'Billing': 'billing', 'Other': 'other' };
  var ROLE_FROM_DB = { primary: 'Primary', secondary: 'Secondary', housing: 'Housing', billing: 'Billing', other: 'Other' };
  var ROLE_ORDER = ['Primary', 'Secondary', 'Housing', 'Billing', 'Other'];

  function enabled() {
    return !!(CFG.USE_SUPABASE && CFG.SUPABASE_URL && CFG.SUPABASE_PUBLISHABLE_KEY && window.supabase);
  }

  function db() {
    if (!client) {
      client = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_PUBLISHABLE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, storageKey: 'pangia_sb', flowType: 'pkce', detectSessionInUrl: true }
      });
    }
    return client;
  }

  function fail(error, fallback) {
    var err = new Error(fallback || 'Pangia could not reach its database. Please try again.');
    err.detail = error && error.message;
    return err;
  }

  /* ---- Same name rules as normalize_ and namesMatch_ in Code.gs ---- */
  function norm(s) { return String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, ''); }
  function namesMatch(a, b) {
    var x = norm(a), y = norm(b);
    if (!x || !y) return false;
    return x === y || (x.length >= 4 && y.indexOf(x) !== -1) || (y.length >= 4 && x.indexOf(y) !== -1);
  }

  /* ---- Sign-in: reuse the Google login, with a nonce so the token can't be replayed ---- */
  function randomNonce() {
    var a = new Uint8Array(32);
    crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function sha256Hex(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    });
  }
  var rawNonce = null;
  /** Returns the hashed nonce to give Google Sign-In. */
  function googleNonce() {
    rawNonce = randomNonce();
    return sha256Hex(rawNonce);
  }

  function signIn(googleIdToken) {
    return db().auth.signInWithIdToken({ provider: 'google', token: googleIdToken, nonce: rawNonce || undefined })
      .then(function (res) {
        if (res.error) throw fail(res.error, 'Supabase sign-in failed. Check that Google sign-in is turned on in Supabase.');
        return res.data.session;
      });
  }

  /** Emails a one-time sign-in link. Says the same thing whether or not the email is on the team, so it can't be used to check who is. */
  function sendSignInLink(email) {
    var e = String(email || '').trim().toLowerCase();
    if (!/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(e)) return Promise.reject(new Error('Enter a valid email address.'));
    return db().auth.signInWithOtp({ email: e, options: { emailRedirectTo: location.origin + location.pathname } }).then(function (res) {
      if (!res.error) return true;
      if (res.error.status === 429) throw new Error('Too many links were requested. Wait a few minutes and try again.');
      if (res.error.status === 403 || /not set up/i.test(res.error.message || '')) return true;
      throw fail(res.error, 'The sign-in link could not be sent. Please try again.');
    });
  }

  // Fields School Admins (and Managers) can edit on the Registered Info tab. Same as REG_FIELDS in Code.gs.
  var REG_FIELDS = [
    { key: 'office', label: 'Office name', type: 'text', max: 200 },
    { key: 'contact', label: 'Primary contact', type: 'text', max: 120 },
    { key: 'title', label: 'Title', type: 'text', max: 120 },
    { key: 'email', label: 'Email', type: 'email', max: 200 },
    { key: 'phone', label: 'Phone', type: 'text', max: 40 },
    { key: 'address', label: 'Mailing address for print materials', type: 'text', max: 400 },
    { key: 'moveIn', label: 'Fall move-in', type: 'date', max: 10 },
    { key: 'moveOut', label: 'Spring move-out', type: 'date', max: 10 },
    { key: 'notes', label: 'Notes for College Products', type: 'text', max: 1500 }
  ];

  /**
   * Start-up data built from Supabase instead of Apps Script, for Google and email-link sign-ins.
   * Every role. Builds the same start data the Apps Script bootstrap sent, then the withDb steps fill it in.
   */
  function startFromDb(picture) {
    return Promise.all([
      rpc('my_access'),
      db().from('schools').select('id, name, hidden, cm_log_url, delivery_log_url, collection_log_url, cm_open_tasks, logo_path, accent').order('name'),
      db().auth.getUser(),
      db().from('app_links').select('name, url, icon, kind').order('sort')
    ]).then(function (r) {
      var email = (((r[2].data || {}).user) || {}).email || '';
      var a = r[0];
      if (!a) { var na = new Error('This email is not set up in Pangia.'); na.code = 'not_authorized'; na.email = email; throw na; }
      if (r[1].error) throw fail(r[1].error);
      schoolsCache = null;
      brandByKey = {};
      r[1].data.forEach(function (s) { if (s.logo_path || s.accent) brandByKey[norm(s.name)] = { logoPath: s.logo_path || null, accent: s.accent || null }; });
      var roleName = TEAM_ROLE_NAMES[a.role] || 'School Admin';
      var caps = a.caps || [];
      var has = function (c) { return a.role === 'manager' || caps.indexOf(c) !== -1; };
      // The directory: schools with a CM Log. Schools with only a contract are added from the contracts.
      // School Admins see their own school either way.
      var schools = r[1].data.filter(function (s) { return !s.hidden && (a.role === 'school_admin' || s.cm_log_url); }).map(function (s) {
        return { name: s.name, key: norm(s.name), cmLogUrl: s.cm_log_url || '', deliveryLogUrl: s.delivery_log_url || '', collectionLogUrl: s.collection_log_url || '',
          openTasks: s.cm_log_url ? s.cm_open_tasks : null, products: [], ordered: null, inStock: null, stockStatus: null, contract: null };
      });
      var links = r[3].error ? [] : r[3].data;
      var out = {
        user: { email: a.email || email, name: a.name || a.email || email, role: roleName, picture: picture || '', alsoCm: !!a.alsoCm, superAdmin: !!a.superAdmin },
        caps: caps,
        schools: schools,
        activity: [],
        contacts: [],
        contactRoles: CONTACT_ROLES,
        regFields: REG_FIELDS,
        builtAt: new Date().toISOString()
      };
      out.apps = links.filter(function (l) { return l.kind === 'app'; }).map(function (l) { return { name: l.name, url: l.url, icon: l.icon }; });
      if (a.role !== 'school_admin') out.todo = [];
      var dash = links.filter(function (l) { return l.kind === 'dashboard'; })[0];
      if (dash && a.role === 'manager') out.inventoryDashboardUrl = dash.url;
      if (has('map')) out.locations = [];
      if (has('storage')) out.storage = [];
      if (has('assets')) out.assetOptions = { categories: ASSET_CATEGORIES, audiences: ASSET_AUDIENCES, roles: Object.keys(TEAM_ROLE_KEYS).filter(function (k) { return k !== 'School Admin'; }) };
      return out;
    });
  }

  /* School logo and accent color. Logos live in the private school-logos bucket as <school id>-<timestamp>.<ext>. */
  var brandByKey = {};
  var logoUrlCache = {};
  var LOGO_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

  function brandFor(schoolName) { return brandByKey[norm(schoolName)] || null; }

  /** A short-lived link to a logo file (1 hour, reused for 50 minutes). */
  function logoUrl(path) {
    if (!path) return Promise.resolve('');
    var c = logoUrlCache[path];
    if (c && c.until > Date.now()) return Promise.resolve(c.url);
    return db().storage.from('school-logos').createSignedUrl(path, 3600).then(function (res) {
      if (res.error) throw fail(res.error);
      logoUrlCache[path] = { url: res.data.signedUrl, until: Date.now() + 50 * 60000 };
      return res.data.signedUrl;
    });
  }

  /** Managers: save a school's accent color, and upload or remove its logo. opts: { accent, file, removeLogo }. */
  function saveSchoolBrand(schoolName, opts) {
    return loadSchools().then(function (schools) {
      var id = schoolIdFor(schoolName, schools);
      if (!id) throw new Error('That school is not in Supabase yet.');
      var accent = opts.accent ? String(opts.accent).toUpperCase() : null;
      if (accent && !/^#[0-9A-F]{6}$/.test(accent)) throw new Error('Pick a color like #054D80.');
      var old = (brandFor(schoolName) || {}).logoPath || null;
      var step = Promise.resolve(opts.removeLogo ? null : old);
      if (opts.file) {
        var ext = LOGO_TYPES[opts.file.type];
        if (!ext) throw new Error('Use a PNG, JPG, WebP or SVG file.');
        if (opts.file.size > 1048576) throw new Error('Logos must be 1 MB or smaller.');
        var path = id + '-' + Date.now() + '.' + ext;
        step = db().storage.from('school-logos').upload(path, opts.file, { contentType: opts.file.type, upsert: false })
          .then(function (res) { if (res.error) throw fail(res.error); return path; });
      }
      return step.then(function (path) {
        return db().from('schools').update({ logo_path: path, accent: accent }).eq('id', id).then(function (res) {
          if (res.error) throw fail(res.error);
          brandByKey[norm(schoolName)] = { logoPath: path, accent: accent };
          if (old && old !== path) db().storage.from('school-logos').remove([old]).then(null, function () {});
          return brandByKey[norm(schoolName)];
        });
      });
    });
  }

  var CONTACT_ROLES = ['Primary', 'Secondary', 'Housing', 'Billing', 'Other'];
  var ASSET_CATEGORIES = ['Spec sheet', 'SOP', 'Marketing kit', 'Poster', 'Rack card', 'Email', 'Social', 'Logo', 'Presentation', 'Template', 'Training', 'Other'];
  var ASSET_AUDIENCES = ['B2B', 'B2C', 'Internal'];

  /** A school's profile: address, links, service, pricing and dorms. Fields follow profileFor_ in Code.gs. */
  function schoolProfile(schoolName, opts) {
    return loadSchools().then(function (schools) {
      var id = schoolIdFor(schoolName, schools);
      if (!id) return null;
      var jobs = [
        db().from('schools').select('attention, address_line1, address_line2, city, state, zip, website, housing_page, cp_listing_page, products_offered, service_details, service_requirements, school_regulations, code, partner_status, listing_notes, rack_card_in_stock, poster_in_stock, rack_card_shipped, poster_shipped').eq('id', id).maybeSingle(),
        db().from('school_dorms').select('name').eq('school_id', id).order('sort'),
        opts.pricing ? db().from('school_pricing').select('product, regular, early_bird, notes').eq('school_id', id).order('sort') : Promise.resolve({ data: null }),
        opts.manager ? db().from('school_flags').select('area, issue, action').eq('school_id', id).order('id') : Promise.resolve({ data: null })
      ];
      return Promise.all(jobs).then(function (r) {
        if (r[0].error) throw fail(r[0].error);
        var p = r[0].data || {};
        var out = { dorms: (r[1].data || []).map(function (d) { return d.name; }) };
        if (r[0].data) {
          out.address = { attention: p.attention || '', line1: p.address_line1 || '', line2: p.address_line2 || '', city: p.city || '', state: p.state || '', zip: p.zip || '' };
          out.website = p.website || '';
          out.housingUrl = p.housing_page || '';
          out.products = p.products_offered || '';
          out.service = p.service_details || '';
          if (!opts.schoolAdmin) {
            out.code = p.code || '';
            out.listingUrl = p.cp_listing_page || '';
            out.requirements = p.service_requirements || '';
            out.regulations = p.school_regulations || '';
            out.marketing = { rackStock: p.rack_card_in_stock || '', posterStock: p.poster_in_stock || '', rackShipped: p.rack_card_shipped || '', posterShipped: p.poster_shipped || '' };
          }
          if (opts.listing) { out.partnerStatus = p.partner_status || ''; out.listingNotes = p.listing_notes || ''; }
        }
        if (r[2].data) out.pricing = r[2].data.map(function (x) { return { product: x.product, regular: x.regular == null ? '' : Number(x.regular), earlyBird: x.early_bird == null ? '' : Number(x.early_bird), notes: x.notes || '' }; });
        if (r[3].data) out.flags = r[3].data;
        return out;
      });
    });
  }

  /** The finance lines of Home's to-do strip (todoFor_ in Code.gs). */
  function financeTodo(appNames) {
    var today = new Date(), ymd = function (d) { return d.toISOString().slice(0, 10); };
    var t0 = ymd(today), in14 = ymd(new Date(Date.now() + 14 * 86400000)), in30 = ymd(new Date(Date.now() + 30 * 86400000));
    return Promise.all([
      loadFinance(appNames),
      db().from('tax_states').select('state, registered, frequency, due_day'),
      db().from('tax_filings').select('state, period')
    ]).then(function (r) {
      var f = r[0], out = [];
      var add = function (tone, n, one, many, href) { if (n) out.push({ tone: tone, count: n, label: n === 1 ? one : many, href: href }); };
      add('warn', f.invoices.filter(function (i) { return i.status === 'Ready'; }).length, 'invoice ready to send from QuickBooks', 'invoices ready to send from QuickBooks', '#/finance?tab=invoices');
      add('bad', f.invoices.filter(function (i) { return i.status === 'In QuickBooks' && i.due && i.due < t0; }).length, 'invoice overdue', 'invoices overdue', '#/finance?tab=invoices');
      add('warn', f.due.length, 'lease invoice to prepare', 'lease invoices to prepare', '#/finance?tab=leases');
      var filings = r[2].data || [], fdue = 0;
      (r[1].data || []).filter(function (s) { return s.registered; }).forEach(function (s) {
        filingPeriods({ state: s.state, registered: true, frequency: s.frequency, dueDay: s.due_day }).forEach(function (p) {
          if (p.closed && !filings.some(function (x) { return x.state === s.state && x.period === p.period; }) && p.due <= in14) fdue++;
        });
      });
      add('bad', fdue, 'sales tax filing due or overdue', 'sales tax filings due or overdue', '#/finance?tab=tax');
      add('warn', f.exemptions.filter(function (e) { return e.status === 'Exempt' && e.expires && e.expires <= in30; }).length, 'exemption certificate expiring', 'exemption certificates expiring', '#/finance?tab=exemptions');
      return out;
    });
  }

  /** Everything the school portal shows for one school. The database limits it to the person's own schools. */
  function portalData(schoolName) {
    return loadSchools().then(function (schools) {
      var id = schoolIdFor(schoolName, schools);
      if (!id) throw new Error('That school was not found, or it is not assigned to you.');
      var mine = function (rows) { return (rows || []).filter(function (r) { return r.school_id === id; }); };
      var season = function (mode) {
        return rpc('season_board', { p_mode: mode }).then(function (rows) {
          var r = mine(rows)[0];
          return r ? { orders: Number(r.orders) || 0, done: Number(r.done) || 0, units: Number(r.units) || 0, unitsDone: Number(r.units_done) || 0, due: r.due || '', lastDone: r.last_done || '' } : null;
        });
      };
      return Promise.all([rpc('portal_school', { p_school: id }), season('delivery'), season('fall'), season('spring'), rpc('school_stock'), rpc('portal_details', { p_school: id }), rpc('college_contacts').then(null, function () { return []; }), rpc('portal_logs', { p_school: id }).then(null, function () { return null; }), rpc('program_offers', { p_school: id }).then(null, function () { return null; }), marketingRequests(id).then(null, function () { return []; })]).then(function (r) {
        var p = r[0] || {};
        var stock = mine(r[4]).filter(function (x) { return Number(x.ordered) > 0 || x.in_stock != null; })
          .map(function (x) { return { label: x.category, ordered: Number(x.ordered) || 0, inStock: x.in_stock == null ? null : Number(x.in_stock) }; })
          .sort(function (a, b) { return b.ordered - a.ordered || a.label.localeCompare(b.label); });
        var dt = r[5] || {};
        var rentals = (dt.rentals || []).map(function (o) {
          return { number: o.number, placed: o.placed, status: o.status, statusAt: o.statusAt || '', student: o.student || '', hall: o.hall || '', room: o.room || '', upgrades: o.upgrades || '', plan: o.plan || '',
            lines: (o.lines || []).map(function (l) { return { name: String(l.name || '').trim(), qty: Number(l.qty) || 0, term: l.term || '' }; }) };
        });
        return { contract: p.contract || null, invoices: p.invoices || [], kit: p.kit || [], season: { delivery: r[1], fall: r[2], spring: r[3] }, stock: stock,
          rentals: rentals, monthly: dt.monthly || { this: [], last: [] }, seasonStart: dt.seasonStart || '', campusManagers: dt.campusManagers || [], collegeContacts: r[6] || [], logs: r[7] || null, programs: r[8] || null, marketing: r[9] || [], schoolId: id };
      });
    });
  }

  /* ---- Programs: what a school has with us, and what else we offer ---- */

  function programsFor(schoolName) {
    return loadSchools().then(function (schools) {
      var id = schoolIdFor(schoolName, schools);
      return id ? rpc('program_offers', { p_school: id }).then(function (l) { return { schoolId: id, list: l || [] }; }) : { schoolId: null, list: [] };
    });
  }
  /** School Admins: "I'm interested". Returns the updated list. */
  function programInterest(schoolId, program) { return rpc('express_program_interest', { p_school: schoolId, p_program: program }); }
  /** Managers: active true or false, or null for the automatic check. Returns the updated list. */
  function setSchoolProgram(schoolId, program, active) { return rpc('set_school_program', { p_school: schoolId, p_program: program, p_active: active }); }

  /* ---- Logs in Pangia (phase 1: a copy of the Google Sheets, refreshed by Apps Script) ---- */

  // Every row of a query, 1,000 at a time (Supabase sends at most 1,000 per request).
  function allRows(build) {
    var out = [];
    function page(from) {
      return build().range(from, from + 999).then(function (res) {
        if (res.error) throw fail(res.error);
        out = out.concat(res.data || []);
        return (res.data || []).length === 1000 ? page(from + 1000) : out;
      });
    }
    return page(0);
  }

  /** One school's CM Log and Collection Log rows. Staff with the logs cap and Campus Managers. withPay adds Office Use (Super Admins). */
  function loadLogRows(schoolName, withPay) {
    return loadSchools().then(function (schools) {
      var id = schoolIdFor(schoolName, schools);
      if (!id) return { cm: [], collection: [], syncedAt: null };
      return Promise.all([
        allRows(function () {
          return db().from('cm_tasks').select('id, row_no, order_number, student_id, student_name, hall, room, phone, action_required, upgrades, services, priority, task_notes, date_added, status, completed_by, date_completed, notes' +
            (withPay ? ', cm_task_office(compensation_type, pay_per_job, hours_worked, date_paid, paid_by)' : '')).eq('school_id', id).order('row_no');
        }),
        allRows(function () {
          return db().from('collection_tasks').select('id, row_no, student_name, student_id, phone, hall, room, product, upgrades, services, run, status, collected_by, date_collected, notes').eq('school_id', id).order('row_no');
        }),
        db().from('log_syncs').select('kind, synced_at').eq('school_id', id),
        db().from('log_edits').select('id, kind, row_no, match, changes, status, message, created_by_name, updated_at').eq('school_id', id)
          .or('status.eq.pending,updated_at.gt.' + new Date(Date.now() - 7 * 86400000).toISOString()).order('created_at')
      ]).then(function (r) {
        var synced = (r[2].data || []).map(function (x) { return x.synced_at; }).sort().pop() || null;
        return {
          syncedAt: synced,
          edits: (r[3].data || []).map(logEditOf),
          cm: r[0].map(function (t) {
            var o = Array.isArray(t.cm_task_office) ? t.cm_task_office[0] : t.cm_task_office;
            return { id: t.id, rowNo: t.row_no, order: t.order_number || '', studentId: t.student_id || '', student: t.student_name || '', hall: t.hall || '', room: t.room || '', phone: t.phone || '',
              action: t.action_required || '', upgrades: t.upgrades || '', services: t.services || '', priority: t.priority || '', taskNotes: t.task_notes || '',
              added: t.date_added || '', status: t.status || '', completedBy: t.completed_by || '', completed: t.date_completed || '', notes: t.notes || '',
              pay: o ? { type: o.compensation_type || '', perJob: o.pay_per_job || '', hours: o.hours_worked || '', paid: o.date_paid || '', paidBy: o.paid_by || '' } : null };
          }),
          collection: r[1].map(function (c) {
            return { id: c.id, rowNo: c.row_no, student: c.student_name || '', studentId: c.student_id || '', phone: c.phone || '', hall: c.hall || '', room: c.room || '', product: c.product || '',
              upgrades: c.upgrades || '', services: c.services || '', run: c.run || '', status: c.status || '', collectedBy: c.collected_by || '', collected: c.date_collected || '', notes: c.notes || '' };
          })
        };
      });
    });
  }

  function logEditOf(e) {
    return { id: e.id, kind: e.kind, rowNo: e.row_no, match: e.match || {}, changes: e.changes || {}, status: e.status, message: e.message || '', by: e.created_by_name || '', at: e.updated_at };
  }

  /** Queues a change to one log row. Apps Script writes it into the Google Sheet. values: {status, by, date, notes}. Returns the edit, or null when nothing changed. */
  function queueLogEdit(kind, rowId, values) {
    return rpc('queue_log_edit', { p_kind: kind, p_id: rowId, p_values: values }).then(function (e) { return e ? logEditOf(e) : null; });
  }

  /** The last few marketing material requests for one school. */
  function marketingRequests(schoolId) {
    return db().from('marketing_requests').select('at, requested_by_name, rack_cards, posters, other_qty, other_item').eq('school_id', schoolId)
      .order('at', { ascending: false }).limit(5).then(function (res) {
        if (res.error) throw fail(res.error);
        return (res.data || []).map(function (m) { return { at: m.at, by: m.requested_by_name, rack: m.rack_cards, posters: m.posters, other: m.other_qty, item: m.other_item }; });
      });
  }
  function requestMarketing(schoolId, r) {
    return rpc('request_marketing', { p_school: schoolId, p_rack: r.rack, p_posters: r.posters, p_other: r.other, p_other_item: r.item, p_note: r.note });
  }

  /** One school's messages, oldest first. channel: 'school' (School Admins) or 'cm' (Campus Managers). */
  function loadThread(schoolName, channel) {
    return loadSchools().then(function (schools) {
      var id = schoolIdFor(schoolName, schools);
      if (!id) throw new Error('That school was not found, or it is not assigned to you.');
      return db().from('school_messages').select('id, at, side, author_name, body').eq('school_id', id).eq('channel', channel || 'school')
        .order('at', { ascending: true }).limit(500).then(function (res) {
          if (res.error) throw fail(res.error);
          return (res.data || []).map(function (m) { return { id: m.id, at: m.at, side: m.side, author: m.author_name, body: m.body }; });
        });
    });
  }

  function sendMessage(schoolName, body, channel) {
    return loadSchools().then(function (schools) {
      var id = schoolIdFor(schoolName, schools);
      if (!id) throw new Error('That school was not found, or it is not assigned to you.');
      return rpc('send_message', { p_school: id, p_body: body, p_channel: channel || 'school' });
    });
  }

  /** Every school with messages, latest first, with whether the school is waiting on a reply. */
  function loadThreads(appNames, channel) {
    return loadSchools().then(function (schools) {
      return db().from('school_messages').select('school_id, at, side, author_name, body').eq('channel', channel || 'school')
        .order('at', { ascending: false }).limit(2000).then(function (res) {
          if (res.error) throw fail(res.error);
          var seen = {}, out = [];
          (res.data || []).forEach(function (m) {
            var t = seen[m.school_id];
            if (!t) {
              var s = schools.list.filter(function (x) { return x.id === m.school_id; })[0];
              t = seen[m.school_id] = { school: s ? appName(s, appNames) : 'Unknown school', at: m.at, side: m.side, author: m.author_name, preview: m.body.slice(0, 140), count: 0 };
              out.push(t);
            }
            t.count++;
          });
          return out;
        });
    });
  }

  /** The email of the person signed in to Supabase, or '' if no one is. */
  function sessionEmail() {
    return db().auth.getSession().then(function (res) {
      var s = res.data && res.data.session;
      return s && s.user && s.user.email ? s.user.email.toLowerCase() : '';
    });
  }

  function hasSession() {
    return db().auth.getSession().then(function (res) { return !!(res.data && res.data.session); });
  }

  function signOut() {
    schoolsCache = null;
    return db().auth.signOut().catch(function () { /* ignore */ });
  }

  /* ---- Schools: map Supabase ids to the names the app uses ---- */
  function loadSchools() {
    if (schoolsCache) return Promise.resolve(schoolsCache);
    return Promise.all([
      db().from('schools').select('id, name, name_key'),
      db().from('school_aliases').select('alias_key, school_id')
    ]).then(function (r) {
      if (r[0].error) throw fail(r[0].error);
      var aliases = r[1].error ? [] : r[1].data;
      schoolsCache = { list: r[0].data, aliases: aliases };
      return schoolsCache;
    });
  }

  /** The app's name for a Supabase school (CM Log names can differ slightly). */
  function appName(school, appNames) {
    var exact = appNames.filter(function (n) { return norm(n) === school.name_key; })[0];
    if (exact) return exact;
    var close = appNames.filter(function (n) { return namesMatch(n, school.name); })[0];
    return close || school.name;
  }

  /** The Supabase school id for a name shown in the app. */
  function schoolIdFor(name, schools) {
    var key = norm(name);
    var hit = schools.list.filter(function (s) { return s.name_key === key; })[0];
    if (hit) return hit.id;
    var alias = schools.aliases.filter(function (a) { return a.alias_key === key; })[0];
    if (alias) return alias.school_id;
    var close = schools.list.filter(function (s) { return namesMatch(s.name, name); });
    return close.length === 1 ? close[0].id : null;
  }

  /* ---- Contacts ---- */
  function loadContacts(appNames, opts) {
    opts = opts || {};
    return loadSchools().then(function (schools) {
      var byId = {};
      schools.list.forEach(function (s) { byId[s.id] = appName(s, appNames || []); });
      var cols = 'id, school_id, role, name, title, email, phone, status, updated_at' + (opts.review ? ', contact_reviews(note)' : '');
      return db().from('contacts').select(cols).then(function (res) {
        if (res.error) throw fail(res.error);
        return res.data
          .filter(function (c) { return opts.edit || c.status === 'active'; })
          .map(function (c) {
            var o = {
              id: c.id, school: byId[c.school_id] || '', role: ROLE_FROM_DB[c.role] || 'Other',
              name: c.name || '', title: c.title || '', email: c.email || '', phone: c.phone || '',
              status: c.status === 'inactive' ? 'Inactive' : 'Active'
            };
            if (opts.review) {
              var rv = c.contact_reviews;
              o.review = (Array.isArray(rv) ? (rv[0] && rv[0].note) : (rv && rv.note)) || '';
            }
            if (opts.edit) { o.updatedAt = c.updated_at; o.updatedBy = ''; }
            return o;
          })
          .sort(function (a, b) {
            return a.school.localeCompare(b.school) || ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.name.localeCompare(b.name);
          });
      });
    });
  }

  /** Adds or updates a contact. Resolves to { changed: true|false }. */
  function saveContact(cp) {
    var next = {
      role: ROLE_TO_DB[cp.role] || 'other',
      name: String(cp.name || '').trim().slice(0, 120),
      title: String(cp.title || '').trim().slice(0, 160) || null,
      email: String(cp.email || '').trim().toLowerCase().slice(0, 200) || null,
      phone: String(cp.phone || '').trim().slice(0, 60) || null,
      status: cp.status === 'Inactive' ? 'inactive' : 'active'
    };
    return Promise.all([loadSchools(), db().auth.getUser()]).then(function (r) {
      var schoolId = schoolIdFor(cp.school, r[0]);
      if (!schoolId) throw new Error('That school is not in the Supabase directory yet.');
      next.school_id = schoolId;
      next.updated_by = r[1].data && r[1].data.user ? r[1].data.user.id : null;

      if (!cp.id) {
        return db().from('contacts').insert(next).then(function (res) {
          if (res.error) throw fail(res.error, 'The contact could not be added. Your role may not allow it.');
          return { changed: true };
        });
      }
      return db().from('contacts').select('school_id, role, name, title, email, phone, status').eq('id', cp.id).maybeSingle().then(function (cur) {
        if (cur.error) throw fail(cur.error);
        if (!cur.data) throw new Error('That contact was not found. Reload and try again.');
        var diff = ['school_id', 'role', 'name', 'title', 'email', 'phone', 'status'].some(function (k) { return (cur.data[k] || null) !== (next[k] || null); });
        var work = [];
        if (diff) {
          work.push(db().from('contacts').update(next).eq('id', cp.id).select('id').then(function (res) {
            if (res.error) throw fail(res.error, 'The contact could not be saved. Your role may not allow it.');
            if (!res.data || !res.data.length) throw new Error('The contact could not be saved. Your role may not allow it.');
          }));
        }
        if (cp.reviewed) {
          work.push(db().from('contact_reviews').delete().eq('contact_id', cp.id).select('contact_id').then(function (res) {
            if (res.error) throw fail(res.error, 'The review note could not be cleared.');
            if (res.data && res.data.length) diff = true;
          }));
        }
        return Promise.all(work).then(function () { return { changed: diff }; });
      });
    });
  }

  /* ---- Contracts ---- */
  var RENEWAL_WINDOW_DAYS = 90;

  // Same rules as contractStatus_ in Code.gs.
  function contractStatus(start, end) {
    if (!end) return null;
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var e = new Date(end + 'T00:00:00');
    var daysLeft = Math.round((e - today) / 86400000);
    if (start && today < new Date(start + 'T00:00:00')) return { status: 'Pending', daysLeft: daysLeft };
    if (today > e) return { status: 'Expired', daysLeft: daysLeft };
    return { status: daysLeft <= RENEWAL_WINDOW_DAYS ? 'Renewing soon' : 'Active', daysLeft: daysLeft };
  }

  function one(v) { return Array.isArray(v) ? v[0] : v; }

  /**
   * Every contract period and signed document the person may see, grouped by the app's school names.
   * Resolves to { periods: {name: [...]}, docs: {name: [...]}, current: {name: contract}, dbOnly: [names] }.
   */
  function loadContracts(appNames) {
    appNames = appNames || [];
    return loadSchools().then(function (schools) {
      var byId = {};
      schools.list.forEach(function (s) { byId[s.id] = appName(s, appNames); });
      return Promise.all([
        db().from('contracts').select('id, school_id, start_date, end_date, contract_type, contract_details(pdf_url, note)'),
        db().from('contract_documents').select('school_id, title, kind, doc_type, url, signed')
      ]).then(function (r) {
        if (r[0].error) throw fail(r[0].error);
        var out = { periods: {}, docs: {}, current: {}, dbOnly: [] };
        r[0].data.forEach(function (c) {
          var name = byId[c.school_id]; if (!name) return;
          var d = one(c.contract_details) || {};
          var st = contractStatus(c.start_date, c.end_date);
          var row = {
            id: c.id, row: c.id, start: c.start_date || '', end: c.end_date || '', type: c.contract_type || '',
            pdf: d.pdf_url || '', note: d.note || '', status: st ? st.status : 'Incomplete', daysLeft: st ? st.daysLeft : null
          };
          (out.periods[name] = out.periods[name] || []).push(row);
        });
        Object.keys(out.periods).forEach(function (name) {
          var list = out.periods[name].sort(function (a, b) { return String(b.end).localeCompare(String(a.end)); });
          // One record per school, like readContracts_: the current contract if there is one, otherwise the latest.
          var live = function (s) { return s === 'Active' || s === 'Renewing soon'; };
          var pick = null;
          list.forEach(function (c) {
            if (c.status === 'Incomplete') return;
            if (!pick) { pick = c; return; }
            if (live(c.status) && !live(pick.status)) { pick = c; return; }
            if (live(c.status) === live(pick.status) && c.end > pick.end) pick = c;
          });
          // Already renewed: a contract that follows on within a month counts as one continuous term.
          var next = pick && live(pick.status) ? list.filter(function (c) {
            return c.status === 'Pending' && c.end > pick.end && (new Date(c.start + 'T00:00:00') - new Date(pick.end + 'T00:00:00')) / 86400000 <= 31;
          }).sort(function (x, y) { return x.start.localeCompare(y.start); })[0] : null;
          if (next) pick = Object.assign({}, pick, { status: next.daysLeft <= RENEWAL_WINDOW_DAYS ? 'Renewing soon' : 'Active', end: next.end, daysLeft: next.daysLeft, renewed: next.start });
          if (pick) out.current[name] = { school: name, renewed: pick.renewed || '', status: pick.status, daysLeft: pick.daysLeft, start: pick.start, end: pick.end, pdf: pick.pdf, type: pick.type, note: pick.note };
          if (appNames.indexOf(name) === -1) out.dbOnly.push(name);
        });
        if (!r[1].error) {
          r[1].data.forEach(function (d) {
            var name = byId[d.school_id]; if (!name || !/^https:\/\//i.test(d.url || '')) return;
            (out.docs[name] = out.docs[name] || []).push({ title: d.title || '', kind: d.kind || '', type: d.doc_type || '', url: d.url, signed: !!d.signed });
          });
          Object.keys(out.docs).forEach(function (n) { out.docs[n].sort(function (a, b) { return b.title.localeCompare(a.title); }); });
        }
        return out;
      });
    });
  }

  function cleanContract(p) {
    var isDate = function (v) { return /^\d{4}-\d{2}-\d{2}$/.test(v || ''); };
    if (!isDate(p.start) || !isDate(p.end)) throw new Error('Start and end dates are required.');
    if (p.end < p.start) throw new Error('The end date must be after the start date.');
    var pdf = String(p.pdf || '').trim().slice(0, 500);
    if (pdf && !/^https:\/\//i.test(pdf)) throw new Error('The PDF link must start with https://');
    return { start_date: p.start, end_date: p.end, contract_type: p.type === 'Lease' ? 'Lease' : 'Rental', pdf_url: pdf || null };
  }

  function saveDetails(contractId, pdf, note) {
    return db().from('contract_details').upsert({ contract_id: contractId, pdf_url: pdf, note: note }).then(function (res) {
      if (res.error) throw fail(res.error, 'The PDF link or note could not be saved.');
    });
  }

  /** Managers only (the database enforces it). Creates the school too if it is new. */
  function addContract(p) {
    var c;
    try { c = cleanContract(p); } catch (e) { return Promise.reject(e); }
    var name = String(p.school || '').trim().slice(0, 200);
    if (name.length < 3) return Promise.reject(new Error('Enter the school name.'));
    return loadSchools().then(function (schools) {
      var id = schoolIdFor(name, schools);
      if (id) return id;
      return db().from('schools').insert({ name: name, name_key: norm(name), partner_status: 'Active' }).select('id').single().then(function (res) {
        if (res.error) throw fail(res.error, 'The new school could not be added. Only Managers can add schools.');
        schoolsCache = null;
        return res.data.id;
      });
    }).then(function (schoolId) {
      return db().from('contracts').insert({ school_id: schoolId, start_date: c.start_date, end_date: c.end_date, contract_type: c.contract_type }).select('id').single();
    }).then(function (res) {
      if (res.error) throw fail(res.error, 'The contract could not be saved. Only Managers can add contracts.');
      return saveDetails(res.data.id, c.pdf_url, 'Added in Pangia');
    });
  }

  /** Managers only. Resolves to { changed: true|false }. */
  function updateContract(p) {
    var c;
    try { c = cleanContract(p); } catch (e) { return Promise.reject(e); }
    var note = String(p.note || '').trim().slice(0, 300) || null;
    return db().from('contracts').select('start_date, end_date, contract_type, contract_details(pdf_url, note)').eq('id', p.id).maybeSingle().then(function (cur) {
      if (cur.error) throw fail(cur.error);
      if (!cur.data) throw new Error('That contract was not found. Reload and try again.');
      var d = one(cur.data.contract_details) || {};
      var datesChanged = cur.data.start_date !== c.start_date || cur.data.end_date !== c.end_date || cur.data.contract_type !== c.contract_type;
      var detailsChanged = (d.pdf_url || null) !== c.pdf_url || (d.note || null) !== note;
      var work = [];
      if (datesChanged) {
        work.push(db().from('contracts').update({ start_date: c.start_date, end_date: c.end_date, contract_type: c.contract_type }).eq('id', p.id).select('id').then(function (res) {
          if (res.error || !res.data || !res.data.length) throw fail(res.error, 'The contract could not be saved. Only Managers can edit contracts.');
        }));
      }
      if (detailsChanged) work.push(saveDetails(p.id, c.pdf_url, note));
      return Promise.all(work).then(function () { return { changed: datesChanged || detailsChanged }; });
    });
  }

  /* ---- Change history ---- */
  var HISTORY_LIMITS = { reg: 20, contract: 30, contact: 15, storage: 15 };

  /** History for one school, in the shape readHistory_ returns. Rows the person may not see are left out by the database. */
  function loadHistory(name, kinds) {
    kinds = kinds || ['contract', 'contact'];
    return loadSchools().then(function (schools) {
      var id = schoolIdFor(name, schools);
      if (!id) return {};
      return db().from('change_history')
        .select('id, at, kind, field_label, subject, old_value, new_value, actor_name, undone')
        .eq('school_id', id).in('kind', kinds).order('at', { ascending: false }).limit(200)
        .then(function (res) {
          if (res.error) throw fail(res.error);
          var out = {};
          kinds.forEach(function (k) { out[k] = []; });
          res.data.forEach(function (h) {
            var list = out[h.kind];
            if (!list || list.length >= HISTORY_LIMITS[h.kind]) return;
            list.push({
              id: h.id, at: h.at,
              field: h.field_label + ((h.kind === 'contact' || h.kind === 'storage') && h.subject ? ' for ' + h.subject : ''),
              oldValue: h.old_value || '', newValue: h.new_value || '', by: h.actor_name || '', undone: !!h.undone
            });
          });
          return out;
        });
    });
  }

  /* ---- Registered info (what the school keeps up to date) ---- */
  // App field keys (REG_FIELDS in Code.gs) to database columns.
  var REG_COLUMNS = {
    office: 'office_name', contact: 'primary_contact', title: 'title', email: 'email', phone: 'phone',
    address: 'mailing_address', moveIn: 'fall_move_in', moveOut: 'spring_move_out', notes: 'notes'
  };
  var REG_MAX = { office: 200, contact: 120, title: 120, email: 200, phone: 40, address: 400, moveIn: 10, moveOut: 10, notes: 1500 };

  function regFromRow(row) {
    if (!row) return null;
    var out = {};
    Object.keys(REG_COLUMNS).forEach(function (k) { out[k] = row[REG_COLUMNS[k]] == null ? '' : String(row[REG_COLUMNS[k]]); });
    out.updatedAt = row.updated_at || '';
    out.updatedBy = '';
    return out;
  }

  /** Resolves to { registered, history } for one school. */
  function loadRegistered(name) {
    return loadSchools().then(function (schools) {
      var id = schoolIdFor(name, schools);
      if (!id) return { registered: null, history: [] };
      return Promise.all([
        db().from('school_registered_info').select('*').eq('school_id', id).maybeSingle(),
        loadHistory(name, ['reg'])
      ]).then(function (r) {
        if (r[0].error) throw fail(r[0].error);
        return { registered: regFromRow(r[0].data), history: r[1].reg || [] };
      });
    });
  }

  /** Managers and that school's School Admins (the database enforces it). Resolves to { registered, history, changed }. */
  function saveRegistered(name, values) {
    var clean = {};
    try {
      Object.keys(REG_COLUMNS).forEach(function (k) {
        var v = String(values[k] == null ? '' : values[k]).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, REG_MAX[k]);
        if (v && k === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new Error('Please enter a valid email address.');
        if (v && (k === 'moveIn' || k === 'moveOut') && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error((k === 'moveIn' ? 'Fall move-in' : 'Spring move-out') + ' must be a date.');
        clean[k] = v;
      });
    } catch (e) { return Promise.reject(e); }

    return Promise.all([loadSchools(), loadRegistered(name), db().auth.getUser()]).then(function (r) {
      var id = schoolIdFor(name, r[0]);
      if (!id) throw new Error('That school is not in the Supabase directory yet.');
      var cur = r[1].registered || {};
      var changed = Object.keys(REG_COLUMNS).filter(function (k) { return (cur[k] || '') !== clean[k]; }).length;
      if (!changed) return { registered: r[1].registered, history: r[1].history, changed: 0 };
      var row = { school_id: id, updated_by: r[2].data && r[2].data.user ? r[2].data.user.id : null };
      Object.keys(REG_COLUMNS).forEach(function (k) { row[REG_COLUMNS[k]] = clean[k] || null; });
      return db().from('school_registered_info').upsert(row).select('school_id').then(function (res) {
        if (res.error || !res.data || !res.data.length) throw fail(res.error, 'You can only edit your own school.');
        return loadRegistered(name).then(function (fresh) { fresh.changed = changed; return fresh; });
      });
    });
  }

  /** Undoes one registered-info change. Resolves to { registered, history }. */
  function undoRegistered(historyId, name) {
    return db().rpc('undo_registered_change', { p_history_id: historyId }).then(function (res) {
      if (res.error) {
        var err = new Error(res.error.message || 'That change could not be undone.');
        throw err;
      }
      return loadRegistered(name);
    });
  }

  /* ---- Map pins: one per school program (the Locations tab) ---- */
  var PROGRAM_NAMES = { rental: 'Rental', lease: 'Lease', purchase: 'Purchase' };

  /** Resolves to the pins this person can see, named as the app names the schools. */
  function loadLocations(appNames) {
    appNames = appNames || [];
    return loadSchools().then(function (schools) {
      var byId = {};
      schools.list.forEach(function (s) { byId[s.id] = appName(s, appNames); });
      return db().from('school_programs')
        .select('school_id, program, address, city, state, zip, lat, lng')
        .not('lat', 'is', null).not('lng', 'is', null)
        .then(function (res) {
          if (res.error) throw fail(res.error);
          return res.data.filter(function (p) { return byId[p.school_id]; }).map(function (p) {
            return {
              school: byId[p.school_id], program: PROGRAM_NAMES[p.program] || p.program,
              address: p.address || '', city: p.city || '', state: p.state || '', zip: p.zip || '',
              lat: p.lat, lng: p.lng
            };
          });
        });
    });
  }

  /* ---- Storage locations (STORAGE_FIELDS in Code.gs) ---- */
  // App keys to columns. Rate lives in storage_costs, codes in storage_access: the database only returns them to roles that may see them.
  var ST_MAIN = { type: 'type', company: 'company', address: 'address', city: 'city', state: 'state', zip: 'zip', size: 'size',
    unit: 'unit', contact: 'contact', website: 'website', notes: 'notes', status: 'status' };
  var ST_COST = { rate: 'monthly_rate' };
  var ST_ACCESS = { gate: 'gate_code', padlock: 'padlock', accountEmail: 'account_email', accountLogin: 'account_login' };
  var ST_MAX = { type: 30, company: 160, address: 300, city: 80, state: 40, zip: 12, size: 80, rate: 20, unit: 80, gate: 60, padlock: 60,
    contact: 160, website: 300, accountEmail: 200, accountLogin: 200, notes: 1000, status: 10 };
  var ST_TYPES = ['Self storage', 'On campus', 'Semi parking', 'Yard', 'Warehouse', 'Other'];
  var ST_SELECT = 'id, school_id, lat, lng, updated_at, ' + Object.keys(ST_MAIN).map(function (k) { return ST_MAIN[k]; }).join(', ') +
    ', storage_costs(monthly_rate), storage_access(gate_code, padlock, account_email, account_login)';

  function one(x) { return Array.isArray(x) ? x[0] || null : x || null; }
  function str(v) { return v == null ? '' : String(v); }

  function storageFromRow(row, name) {
    var o = { id: row.id, school: name, status: row.status, lat: row.lat, lng: row.lng, updatedAt: row.updated_at || '' };
    Object.keys(ST_MAIN).forEach(function (k) { o[k] = str(row[ST_MAIN[k]]); });
    var cost = one(row.storage_costs), access = one(row.storage_access);
    // A key the role may not see is left out, like storageFor_ does.
    if (row.storage_costs !== undefined && rowsAllowed.cost) o.rate = cost ? str(cost.monthly_rate) : '';
    if (row.storage_access !== undefined && rowsAllowed.access) {
      Object.keys(ST_ACCESS).forEach(function (k) { o[k] = access ? str(access[ST_ACCESS[k]]) : ''; });
    }
    return o;
  }
  // Which side tables this person may read. Set by loadStorage from their caps.
  var rowsAllowed = { cost: false, access: false };

  /** Resolves to the storage locations this person can see. caps: the app's caps list (or 'all' for Managers). */
  function loadStorage(appNames, caps) {
    appNames = appNames || [];
    var all = caps === 'all';
    rowsAllowed = { cost: all || (caps || []).indexOf('storage.cost') !== -1, access: all || (caps || []).indexOf('storage.access') !== -1 };
    return loadSchools().then(function (schools) {
      var byId = {};
      schools.list.forEach(function (s) { byId[s.id] = appName(s, appNames); });
      return db().from('storage_locations').select(ST_SELECT).order('created_at').then(function (res) {
        if (res.error) throw fail(res.error);
        return res.data.filter(function (r) { return byId[r.school_id]; }).map(function (r) { return storageFromRow(r, byId[r.school_id]); });
      });
    });
  }

  function geocode(parts) {
    var address = parts.filter(Boolean).join(', ');
    if (address.length < 5) return Promise.resolve(null);
    return db().functions.invoke('geocode', { body: { address: address } }).then(function (r) {
      return r.data && typeof r.data.lat === 'number' ? r.data : null;
    }, function () { return null; });
  }

  /** On-Field and Managers. Resolves to { changed, storage } like apiSaveStorage_. */
  function saveStorage(sp, appNames, caps) {
    var next = {};
    Object.keys(ST_MAX).forEach(function (k) {
      next[k] = String(sp[k] == null ? '' : sp[k]).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, ST_MAX[k]);
    });
    if (ST_TYPES.indexOf(next.type) === -1) next.type = 'Other';
    next.status = next.status === 'Closed' ? 'Closed' : 'Active';
    if (!next.company && !next.address) return Promise.reject(new Error('Add the storage company or the address.'));
    if (next.website && !/^https:\/\//i.test(next.website)) {
      next.website = /^[a-z0-9.-]+\.[a-z]{2,}/i.test(next.website.replace(/^http:\/\//i, '')) ? 'https://' + next.website.replace(/^http:\/\//i, '') : '';
    }
    var id = String(sp.id || '').trim();

    return Promise.all([loadSchools(), db().auth.getUser(),
      id ? db().from('storage_locations').select(ST_SELECT).eq('id', id).maybeSingle() : Promise.resolve({ data: null })
    ]).then(function (r) {
      var schoolId = schoolIdFor(sp.school, r[0]);
      if (!schoolId) throw new Error('That school is not in the Supabase directory yet.');
      if (r[2].error) throw fail(r[2].error);
      if (id && !r[2].data) throw new Error('That storage location was not found. Reload and try again.');
      var cur = r[2].data ? storageFromRow(r[2].data, '') : null;
      var uid = r[1].data && r[1].data.user ? r[1].data.user.id : null;

      var changed = 0, geoNeeded = !cur;
      if (cur) {
        if (r[2].data.school_id !== schoolId) changed++;
        Object.keys(ST_MAX).forEach(function (k) {
          if (cur[k] === undefined || cur[k] === next[k]) return;
          changed++;
          if (['address', 'city', 'state', 'zip'].indexOf(k) !== -1) geoNeeded = true;
        });
        if (!changed) return { changed: 0 };
      }

      var row = { school_id: schoolId, updated_by: uid };
      Object.keys(ST_MAIN).forEach(function (k) { row[ST_MAIN[k]] = next[k] || (k === 'type' ? 'Other' : k === 'status' ? 'Active' : null); });
      return (geoNeeded ? geocode([next.address, next.city, next.state, next.zip]) : Promise.resolve(undefined)).then(function (ll) {
        if (ll !== undefined) { row.lat = ll ? ll.lat : null; row.lng = ll ? ll.lng : null; }
        var write = id
          ? db().from('storage_locations').update(row).eq('id', id).select('id')
          : db().from('storage_locations').insert(row).select('id');
        return write.then(function (res) {
          if (res.error || !res.data || !res.data.length) throw fail(res.error, 'Your role cannot add or edit storage locations.');
          var sid = res.data[0].id;
          var cost = { storage_id: sid }, access = { storage_id: sid };
          Object.keys(ST_COST).forEach(function (k) { cost[ST_COST[k]] = next[k] || null; });
          Object.keys(ST_ACCESS).forEach(function (k) { access[ST_ACCESS[k]] = next[k] || null; });
          var side = [];
          if (!cur || cur.rate !== next.rate) side.push(db().from('storage_costs').upsert(cost));
          var accessChanged = !cur || Object.keys(ST_ACCESS).some(function (k) { return cur[k] !== next[k]; });
          if (accessChanged) side.push(db().from('storage_access').upsert(access));
          return Promise.all(side).then(function (out) {
            out.forEach(function (o) { if (o.error) throw fail(o.error); });
            return { changed: cur ? changed : 1 };
          });
        });
      });
    }).then(function (res) {
      return loadStorage(appNames, caps).then(function (list) { res.storage = list; return res; });
    });
  }

  /* ---- Products (readProducts_ and apiSaveProduct_ in Code.gs) ---- */
  var PRODUCT_CATEGORIES = ['Combo', 'Fridge', 'Microwave', 'Loft', 'Bed', 'Safe', 'Parts', 'Other'];

  function loadProducts() {
    return db().from('products').select('id, name, category, aliases, active, notes').order('created_at').order('id').then(function (res) {
      if (res.error) throw fail(res.error);
      return res.data.map(function (p) {
        return { id: p.id, name: p.name, category: p.category, aliases: p.aliases || [], active: p.active, notes: p.notes || '' };
      });
    });
  }

  /** On-Field and Managers. Resolves to the full product list. */
  function saveProduct(payload) {
    var clean = function (v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001F]/g, ' ').trim().slice(0, max); };
    var name = clean(payload.name, 80);
    if (name.length < 2) return Promise.reject(new Error('Enter a product name.'));
    var row = {
      name: name, name_key: norm(name),
      category: PRODUCT_CATEGORIES.indexOf(payload.category) !== -1 ? payload.category : 'Other',
      aliases: clean(payload.aliases, 400).split(',').map(function (a) { return a.trim().toLowerCase(); })
        .filter(function (a, i, all) { return a && all.indexOf(a) === i; }),
      active: payload.active !== false
    };
    if (payload.notes !== undefined) row.notes = clean(payload.notes, 300) || null;
    var id = clean(payload.id, 64);
    return db().auth.getUser().then(function (u) {
      row.updated_by = u.data && u.data.user ? u.data.user.id : null;
      var write = id
        ? db().from('products').update(row).eq('id', id).select('id')
        : db().from('products').insert(Object.assign({ id: 'p-' + crypto.randomUUID().slice(0, 8) }, row)).select('id');
      return write;
    }).then(function (res) {
      if (res.error && res.error.code === '23505') throw new Error('A product with that name already exists.');
      if (res.error || !res.data || !res.data.length) throw fail(res.error, 'Your role cannot edit products.');
      return loadProducts();
    });
  }

  /* ---- Finance: lease billing, invoices, exemptions (apiFinance_ and friends in Code.gs) ---- */
  var BILL_FREQUENCIES = { 'Monthly': 1, 'Quarterly': 3, 'Per semester': 6, 'Annual': 12, 'One-time': 0 };
  var PAYMENT_TERMS = { 'Due on receipt': 0, 'Net 15': 15, 'Net 30': 30, 'Net 45': 45, 'Net 60': 60 };
  var INVOICE_STATUSES = ['Draft', 'Ready', 'In QuickBooks', 'Paid', 'Void'];
  var EXEMPT_STATUSES = ['Exempt', 'Requested', 'Not exempt'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function txt(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max); }
  function money(v) { var n = Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? Math.round(n * 100) / 100 : 0; }
  function isYmd(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
  function ymdOf(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function dateOf(s) { return isYmd(s) ? new Date(s + 'T00:00:00') : null; }
  function addMonths(d, n) {
    var x = new Date(d.getTime()), day = x.getDate();
    x.setDate(1); x.setMonth(x.getMonth() + n);
    x.setDate(Math.min(day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()));
    return x;
  }
  function periodLabel(freq, d) {
    if (freq === 'Monthly') return MONTHS[d.getMonth()] + ' ' + d.getFullYear();
    if (freq === 'Quarterly') return 'Quarter from ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
    if (freq === 'Per semester') return (d.getMonth() >= 5 ? 'Fall ' : 'Spring ') + d.getFullYear();
    if (freq === 'Annual') return d.getFullYear() + '-' + String(d.getFullYear() + 1).slice(2) + ' year';
    return 'One-time';
  }
  /** leaseDue_: lease invoices billed within 30 days or already past, not yet invoiced. */
  function leaseDue(terms, invoices) {
    var done = {};
    invoices.forEach(function (i) { if (i.termsId && i.status !== 'Void') done[i.termsId + '|' + i.period] = true; });
    var horizon = new Date(Date.now() + 30 * 86400000), out = [];
    terms.forEach(function (t) {
      var d = dateOf(t.firstBill), end = dateOf(t.end);
      if (!d || !t.amount) return;
      var step = BILL_FREQUENCIES[t.frequency];
      for (var n = 0; n < 240; n++) {
        if (d > horizon || (end && d > end)) break;
        var period = periodLabel(t.frequency, d);
        if (!done[t.id + '|' + period]) out.push({ termsId: t.id, school: t.school, period: period, billDate: ymdOf(d), amount: t.amount, frequency: t.frequency, late: d < new Date() });
        if (!step) break;
        d = addMonths(d, step);
      }
    });
    return out.sort(function (a, b) { return a.billDate.localeCompare(b.billDate); });
  }

  function invoiceFromRow(r, nameOf) {
    return {
      id: r.id, ref: r.ref, school: (r.school_id && nameOf[r.school_id]) || r.school_name, customer: r.customer || '', type: r.type, po: r.po || '',
      date: r.invoice_date || '', due: r.due_date || '', terms: r.terms, lines: r.lines || [], subtotal: Number(r.subtotal), taxable: r.taxable,
      taxRate: Number(r.tax_rate), tax: Number(r.tax), total: Number(r.total), status: r.status, qbNumber: r.qb_number || '',
      sentAt: r.sent_at || '', paidAt: r.paid_at || '', memo: r.memo || '', period: r.period || '', termsId: r.terms_id || '',
      createdAt: r.created_at || '', createdBy: r.created_by_name || '', updatedAt: r.updated_at || ''
    };
  }

  /** Resolves to the same shape as apiFinance_. */
  function loadFinance(appNames) {
    appNames = appNames || [];
    return loadSchools().then(function (schools) {
      var nameOf = {};
      schools.list.forEach(function (s) { nameOf[s.id] = appName(s, appNames); });
      return Promise.all([
        db().from('contracts').select('id, school_id, start_date, end_date, contract_type').eq('contract_type', 'Lease').not('start_date', 'is', null).not('end_date', 'is', null),
        db().from('billing_terms').select('*'),
        db().from('invoices').select('*'),
        db().from('billing_customers').select('*'),
        db().from('tax_exemptions').select('*')
      ]).then(function (r) {
        r.forEach(function (x) { if (x.error) throw fail(x.error); });
        var leaseById = {};
        var leases = r[0].data.map(function (c) {
          var st = contractStatus(c.start_date, c.end_date);
          var l = { key: c.id, school: nameOf[c.school_id] || '', start: c.start_date, end: c.end_date, status: st ? st.status : 'Incomplete' };
          leaseById[c.id] = l;
          return l;
        }).sort(function (a, b) { return String(b.end).localeCompare(String(a.end)); });
        var terms = r[1].data.map(function (t) {
          var l = leaseById[t.contract_id] || {};
          return { id: t.id, contractKey: t.contract_id, school: nameOf[t.school_id] || l.school || '', start: l.start || '', end: l.end || '', amount: Number(t.amount),
            frequency: t.frequency, firstBill: t.first_bill, terms: t.terms, item: t.item, po: t.po || '', memo: t.memo || '', updatedAt: t.updated_at };
        });
        var invoices = r[2].data.map(function (i) { return invoiceFromRow(i, nameOf); })
          .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || b.ref.localeCompare(a.ref); });
        var customers = r[3].data.map(function (c) {
          return { school: nameOf[c.school_id] || '', qbName: c.qb_name || '', billToName: c.bill_to_name || '', billToEmail: c.bill_to_email || '', terms: c.default_terms || '' };
        });
        var exemptions = r[4].data.map(function (e) {
          return { id: e.id, school: (e.school_id && nameOf[e.school_id]) || e.school_name, state: e.state || '', status: e.status, link: e.certificate_link || '',
            number: e.exemption_number || '', expires: e.expires || '', notes: e.notes || '', updatedAt: e.updated_at };
        });
        return {
          leases: leases, terms: terms, invoices: invoices, due: leaseDue(terms, invoices), customers: customers, exemptions: exemptions,
          options: { frequencies: Object.keys(BILL_FREQUENCIES), terms: Object.keys(PAYMENT_TERMS), statuses: INVOICE_STATUSES, exemptStatuses: EXEMPT_STATUSES }
        };
      });
    });
  }

  /** financeForSchool_: a school page's billing card. */
  function financeForSchool(name, appNames) {
    return loadFinance(appNames).then(function (f) {
      var k = norm(name);
      return {
        exemption: f.exemptions.filter(function (e) { return norm(e.school) === k; })[0] || null,
        invoices: f.invoices.filter(function (i) { return norm(i.school) === k; }).slice(0, 8),
        terms: f.terms.filter(function (t) { return norm(t.school) === k; })
      };
    });
  }

  function userId() { return db().auth.getUser().then(function (u) { return u.data && u.data.user ? u.data.user.id : null; }); }
  function check(res, fallback) {
    if (res.error) throw fail(res.error, fallback);
    return res;
  }

  /** apiSaveInvoice_. Finance and Managers (the database enforces it). */
  function saveInvoice(payload, appNames) {
    var lines = (Array.isArray(payload.lines) ? payload.lines : []).slice(0, 40).map(function (l) {
      return { item: txt(l.item, 80), description: txt(l.description, 300), qty: Math.max(0, Number(l.qty) || 0), rate: money(l.rate) };
    }).filter(function (l) { return (l.item || l.description) && l.qty > 0; });
    var school = txt(payload.school, 200);
    if (!school) return Promise.reject(new Error('Pick the school or customer.'));
    if (!lines.length) return Promise.reject(new Error('Add at least one line with a quantity.'));
    var id = txt(payload.id, 64);
    return Promise.all([loadSchools(), userId(), id ? db().from('invoices').select('*').eq('id', id).maybeSingle() : Promise.resolve({ data: null })]).then(function (r) {
      check(r[2]);
      var prev = r[2].data;
      if (id && !prev) throw new Error('That invoice was not found. Reload and try again.');
      var status = INVOICE_STATUSES.indexOf(payload.status) !== -1 ? payload.status : (prev ? prev.status : 'Draft');
      var terms = PAYMENT_TERMS.hasOwnProperty(payload.terms) ? payload.terms : 'Net 30';
      var date = isYmd(payload.date) ? payload.date : ymdOf(new Date());
      var row = {
        school_id: schoolIdFor(school, r[0]), school_name: school, customer: txt(payload.customer, 120) || school,
        type: ['Lease payment', 'Service'].indexOf(payload.type) !== -1 ? payload.type : 'Product sale', po: txt(payload.po, 60) || null,
        invoice_date: date, terms: terms, lines: lines, taxable: !!payload.taxable,
        tax_rate: Math.max(0, Math.min(30, Number(payload.taxRate) || 0)), status: status, qb_number: txt(payload.qbNumber, 40) || null,
        memo: txt(payload.memo, 500) || null,
        period: prev ? prev.period : (txt(payload.period, 60) || null), terms_id: prev ? prev.terms_id : (txt(payload.termsId, 64) || null),
        sent_at: prev ? prev.sent_at : null, paid_at: prev ? prev.paid_at : null
      };
      row.due_date = isYmd(payload.due) ? payload.due : ymdOf(new Date(dateOf(date).getTime() + PAYMENT_TERMS[terms] * 86400000));
      var today = ymdOf(new Date());
      if (status === 'In QuickBooks' && !row.sent_at) row.sent_at = today;
      if (status === 'Paid') { if (!row.paid_at) row.paid_at = today; if (!row.sent_at) row.sent_at = row.paid_at; }
      if (status !== 'Paid') row.paid_at = null;
      row.subtotal = Math.round(lines.reduce(function (a, l) { return a + l.qty * l.rate; }, 0) * 100) / 100;
      row.tax = row.taxable ? Math.round(row.subtotal * row.tax_rate) / 100 : 0;
      row.total = Math.round((row.subtotal + row.tax) * 100) / 100;
      var write;
      if (prev) write = db().from('invoices').update(row).eq('id', id).select('id');
      else {
        row.created_by = r[1];
        write = db().from('invoices').insert(row).select('id');
      }
      return write.then(function (res) {
        if (res.error && res.error.code === '23505') throw new Error('That lease invoice was already prepared.');
        if (res.error || !res.data || !res.data.length) throw fail(res.error, 'Only Managers and Finance can edit invoices.');
        return loadFinance(appNames);
      });
    });
  }

  /** apiPrepareLeaseInvoice_: turns a due lease period into a Draft invoice. */
  function prepareLeaseInvoice(payload, appNames) {
    return loadFinance(appNames).then(function (fin) {
      var due = fin.due.filter(function (d) { return d.termsId === payload.termsId && d.period === payload.period; })[0];
      if (!due) throw new Error('That lease invoice was already prepared, or is not due yet.');
      var t = fin.terms.filter(function (x) { return x.id === due.termsId; })[0];
      var cust = fin.customers.filter(function (c) { return norm(c.school) === norm(t.school); })[0] || {};
      var ex = fin.exemptions.filter(function (e) { return norm(e.school) === norm(t.school); })[0];
      return saveInvoice({
        school: t.school, customer: cust.qbName || t.school, type: 'Lease payment', po: t.po, date: due.billDate, terms: cust.terms || t.terms,
        lines: [{ item: t.item || 'Lease payment', description: t.school + ' lease, ' + due.period, qty: 1, rate: t.amount }],
        taxable: !!(ex && ex.status === 'Not exempt'), taxRate: 0, status: 'Draft', memo: t.memo, period: due.period, termsId: t.id
      }, appNames);
    });
  }

  /** apiSaveBillingTerms_. payload.contractKey is the Supabase contract id. */
  function saveBillingTerms(payload, appNames) {
    var amount = money(payload.amount);
    if (!(amount > 0)) return Promise.reject(new Error('Enter the amount billed each period.'));
    if (!isYmd(payload.firstBill)) return Promise.reject(new Error('Pick the first bill date.'));
    return Promise.all([db().from('contracts').select('id, school_id, contract_type').eq('id', payload.contractKey).maybeSingle(), userId()]).then(function (r) {
      check(r[0]);
      var c = r[0].data;
      if (!c || c.contract_type !== 'Lease') throw new Error('That lease contract was not found. Reload and try again.');
      return db().from('billing_terms').upsert({
        contract_id: c.id, school_id: c.school_id, amount: amount,
        frequency: BILL_FREQUENCIES.hasOwnProperty(payload.frequency) ? payload.frequency : 'Annual', first_bill: payload.firstBill,
        terms: PAYMENT_TERMS.hasOwnProperty(payload.terms) ? payload.terms : 'Net 30', item: txt(payload.item, 80) || 'Lease payment',
        po: txt(payload.po, 60) || null, memo: txt(payload.memo, 300) || null, updated_by: r[1]
      }, { onConflict: 'contract_id' }).select('id');
    }).then(function (res) {
      if (res.error || !res.data || !res.data.length) throw fail(res.error, 'Only Managers and Finance can set billing terms.');
      return loadFinance(appNames);
    });
  }

  /** apiSaveCustomer_: QuickBooks name and bill-to details for a school. */
  function saveCustomer(payload, appNames) {
    var school = txt(payload.school, 200);
    if (!school) return Promise.reject(new Error('Pick a school.'));
    var email = txt(payload.billToEmail, 200);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Promise.reject(new Error('Please enter a valid email address.'));
    return Promise.all([loadSchools(), userId()]).then(function (r) {
      var sid = schoolIdFor(school, r[0]);
      if (!sid) throw new Error('That school is not in the Supabase directory yet.');
      var row = { school_id: sid, qb_name: txt(payload.qbName, 120) || null, bill_to_email: email || null,
        default_terms: PAYMENT_TERMS.hasOwnProperty(payload.terms) ? payload.terms : null, updated_by: r[1] };
      // The lease billing form doesn't ask for the bill-to name, so keep the one on file.
      if (payload.billToName !== undefined) row.bill_to_name = txt(payload.billToName, 120) || null;
      return db().from('billing_customers').upsert(row).select('school_id');
    }).then(function (res) {
      if (res.error || !res.data || !res.data.length) throw fail(res.error, 'Only Managers and Finance can edit billing details.');
      return loadFinance(appNames);
    });
  }

  /** apiSaveExemption_: one certificate per school. */
  function saveExemption(payload, appNames) {
    var school = txt(payload.school, 200);
    if (!school) return Promise.reject(new Error('Pick a school.'));
    var link = txt(payload.link, 1500);
    if (link && !/^https:\/\//i.test(link)) return Promise.reject(new Error('The certificate link must start with https://'));
    return Promise.all([loadSchools(), userId()]).then(function (r) {
      var row = {
        school_id: schoolIdFor(school, r[0]), school_name: school, state: txt(payload.state, 40) || null,
        status: EXEMPT_STATUSES.indexOf(payload.status) !== -1 ? payload.status : 'Requested', certificate_link: link || null,
        exemption_number: txt(payload.number, 60) || null, expires: isYmd(payload.expires) ? payload.expires : null,
        notes: txt(payload.notes, 500) || null, updated_by: r[1]
      };
      var id = txt(payload.id, 64);
      if (id) return db().from('tax_exemptions').update(row).eq('id', id).select('id');
      // No id: update this school's certificate if there is one, like Code.gs.
      return db().from('tax_exemptions').select('id, school_name').then(function (all) {
        check(all);
        var hit = all.data.filter(function (e) { return e.school_name.toLowerCase() === school.toLowerCase() || norm(e.school_name) === norm(school); })[0];
        return hit ? db().from('tax_exemptions').update(row).eq('id', hit.id).select('id') : db().from('tax_exemptions').insert(row).select('id');
      });
    }).then(function (res) {
      if (res.error || !res.data || !res.data.length) throw fail(res.error, 'Only Managers and Finance can edit tax exemptions.');
      return loadFinance(appNames);
    });
  }

  /* ---- Sales tax, filings and year-end (apiSalesTax_, apiYearEnd_ in Code.gs) ---- */
  var STATE_NAMES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia',
    FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
    MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
    NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
    SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };

  function periodOf(ymd, kind) {
    var y = ymd.slice(0, 4), m = Number(ymd.slice(5, 7));
    if (kind === 'year') return y;
    if (kind === 'quarter') return y + '-Q' + Math.ceil(m / 3);
    return ymd.slice(0, 7);
  }
  function stateCode(raw) {
    var s = String(raw || '').trim();
    if (s.length === 2) return s.toUpperCase();
    return Object.keys(STATE_NAMES).filter(function (k) { return STATE_NAMES[k].toLowerCase() === s.toLowerCase(); })[0] || '';
  }
  /** filingPeriods_: the last few periods for a state, with due dates. */
  function filingPeriods(ts) {
    var kind = ts.frequency === 'Quarterly' ? 'quarter' : ts.frequency === 'Annual' ? 'year' : 'month';
    var now = new Date(), out = [];
    for (var back = 3; back >= 0; back--) {
      var start, end;
      if (kind === 'month') { start = new Date(now.getFullYear(), now.getMonth() - back, 1); end = new Date(start.getFullYear(), start.getMonth() + 1, 0); }
      else if (kind === 'quarter') { var q0 = Math.floor(now.getMonth() / 3) * 3; start = new Date(now.getFullYear(), q0 - back * 3, 1); end = new Date(start.getFullYear(), start.getMonth() + 3, 0); }
      else { start = new Date(now.getFullYear() - back, 0, 1); end = new Date(start.getFullYear(), 11, 31); }
      var lastDay = new Date(end.getFullYear(), end.getMonth() + 2, 0).getDate();
      var due = new Date(end.getFullYear(), end.getMonth() + 1, Math.min(ts.dueDay, lastDay));
      out.push({ period: periodOf(ymdOf(start), kind), start: ymdOf(start), end: ymdOf(end), due: ymdOf(due), closed: end < now });
    }
    return out;
  }
  function round2(o) { Object.keys(o).forEach(function (k) { if (typeof o[k] === 'number') o[k] = Math.round(o[k] * 100) / 100; }); return o; }
  function rpc(name, args) { return db().rpc(name, args || {}).then(function (r) { if (r.error) throw fail(r.error, r.error.message); return r.data; }); }

  function salesTax(payload) {
    var kind = ['month', 'quarter', 'year'].indexOf(payload.kind) !== -1 ? payload.kind : 'quarter';
    return Promise.all([
      rpc('finance_sales_by_period', { p_kind: kind }),
      db().from('invoices').select('school_id, school_name, invoice_date, status, taxable, subtotal, tax').in('status', ['In QuickBooks', 'Paid', 'Ready']),
      db().from('school_tax').select('school_id, state'),
      db().from('school_programs').select('school_id, state'),
      db().from('tax_exemptions').select('school_id, school_name, state'),
      db().from('tax_states').select('*'),
      db().from('tax_filings').select('*'),
      rpc('orders_sync_status')
    ]).then(function (r) {
      [1, 2, 3, 4, 5, 6].forEach(function (i) { if (r[i].error) throw fail(r[i].error); });
      var periods = {};
      var slot = function (per, st) {
        var p = periods[per] = periods[per] || {};
        return p[st] = p[st] || { state: st, orders: 0, gross: 0, taxable: 0, exempt: 0, tax: 0, refunds: 0, refundTax: 0, b2bTaxable: 0, b2bExempt: 0, b2bTax: 0, noTax: 0, noTaxGross: 0 };
      };
      r[0].forEach(function (x) {
        var s = slot(x.period, x.state);
        s.orders += Number(x.orders); s.gross += Number(x.gross); s.taxable += Number(x.taxable); s.exempt += Number(x.exempt); s.tax += Number(x.tax);
        s.refunds += Number(x.refunds); s.refundTax += Number(x.refund_tax); s.noTax += Number(x.no_tax); s.noTaxGross += Number(x.no_tax_gross);
      });
      // stateFromSchool_: the school's tax state, then its map location, then its exemption certificate.
      var taxState = {}, locState = {}, exState = {};
      r[2].data.forEach(function (t) { if (t.state) taxState[t.school_id] = t.state; });
      r[3].data.forEach(function (p) { if (p.state && !locState[p.school_id]) locState[p.school_id] = p.state; });
      r[4].data.forEach(function (e) { if (e.state) { exState[norm(e.school_name)] = e.state; if (e.school_id) exState[e.school_id] = e.state; } });
      r[1].data.forEach(function (i) {
        var st = stateCode((i.school_id && taxState[i.school_id]) || (i.school_id && exState[i.school_id]) || exState[norm(i.school_name)] || (i.school_id && locState[i.school_id])) || '??';
        var s = slot(periodOf(i.invoice_date, kind), st);
        if (i.taxable) { s.b2bTaxable += Number(i.subtotal); s.b2bTax += Number(i.tax); } else s.b2bExempt += Number(i.subtotal);
      });
      var byName = function (a, b) { return (STATE_NAMES[a] || 'zz' + a).localeCompare(STATE_NAMES[b] || 'zz' + b); };
      var list = Object.keys(periods).sort().reverse().map(function (per) {
        return { period: per, states: Object.keys(periods[per]).sort(byName).map(function (k) { return round2(periods[per][k]); }) };
      });
      var states = r[5].data.map(function (s) { return { state: s.state, registered: s.registered, frequency: s.frequency, dueDay: s.due_day, notes: s.notes || '' }; });
      var filings = r[6].data.map(function (f) {
        return { id: f.id, state: f.state, period: f.period, filedOn: f.filed_on, amount: Number(f.amount), confirmation: f.confirmation || '', notes: f.notes || '', by: f.filed_by_name || '' };
      });
      var calendar = states.filter(function (s) { return s.registered; }).map(function (s) {
        return { state: s.state, name: STATE_NAMES[s.state] || s.state, frequency: s.frequency, dueDay: s.dueDay, notes: s.notes,
          periods: filingPeriods(s).map(function (p) { p.filed = filings.filter(function (f) { return f.state === s.state && f.period === p.period; })[0] || null; return p; }) };
      });
      return { kind: kind, periods: list, calendar: calendar, taxStates: states, stateNames: STATE_NAMES, syncedAt: r[7].syncedAt || '', ordersOnFile: r[7].ordersOnFile || 0 };
    });
  }

  function saveTaxState(payload) {
    var st = String(payload.state || '').trim().toUpperCase();
    if (!STATE_NAMES[st]) return Promise.reject(new Error('Pick a state.'));
    var write = payload.remove
      ? db().from('tax_states').delete().eq('state', st).select('state')
      : db().from('tax_states').upsert({
        state: st, registered: payload.registered !== false,
        frequency: ['Monthly', 'Quarterly', 'Annual'].indexOf(payload.frequency) !== -1 ? payload.frequency : 'Monthly',
        due_day: Math.max(1, Math.min(31, Number(payload.dueDay) || 20)), notes: txt(payload.notes, 300) || null
      }).select('state');
    return write.then(function (res) {
      if (res.error) throw fail(res.error, 'Only Managers and Finance can edit tax states.');
      return salesTax({ kind: payload.kind });
    });
  }

  function logFiling(payload) {
    var st = String(payload.state || '').toUpperCase();
    if (!STATE_NAMES[st] || !payload.period) return Promise.reject(new Error('Pick the state and period.'));
    var write = payload.undo
      ? db().from('tax_filings').delete().eq('state', st).eq('period', String(payload.period)).select('id')
      : db().auth.getUser().then(function (u) {
        var user = u.data && u.data.user;
        var meta = (user && user.user_metadata) || {};
        return db().from('tax_filings').upsert({
          state: st, period: txt(payload.period, 20), filed_on: isYmd(payload.filedOn) ? payload.filedOn : ymdOf(new Date()),
          amount: money(payload.amount), confirmation: txt(payload.confirmation, 80) || null, notes: txt(payload.notes, 300) || null,
          filed_by: user ? user.id : null, filed_by_name: meta.full_name || meta.name || (user && user.email) || null
        }, { onConflict: 'state,period' }).select('id');
      });
    return write.then(function (res) {
      if (res.error) throw fail(res.error, 'Only Managers and Finance can log filings.');
      return salesTax({ kind: payload.kind });
    });
  }

  /** productGroup_ in Code.gs. */
  function productGroup(name) {
    var n = String(name || '').toLowerCase();
    var size = (n.match(/(\d+\.\d)/) || [])[1];
    if (/processing fee/.test(n)) return 'Processing fees';
    if (/transfer/.test(n)) return 'Transfer fees';
    if (/termination|late fee|damage|replacement/.test(n)) return 'Termination and damage fees';
    if (/extension/.test(n)) return 'Rental extensions';
    if (/^upgrade|shelf|ladder|rail/.test(n)) return 'Loft add-ons';
    if (/safe/.test(n)) return /quickkey|purchase|buy/.test(n) ? 'QuickKey Safe (sale)' : 'Safe rental';
    if (/loft/.test(n)) return 'Loft kit';
    if (/combo|microchill|combination/.test(n)) return (size ? size + ' ' : '') + 'Combo';
    if (/fridge|refrigerator|freezer/.test(n)) return (size ? size + ' ' : '') + 'Fridge';
    if (/shelf|ladder|rail/.test(n)) return 'Loft add-ons';
    if (/assembl|clean|deliver|service/.test(n)) return 'Services';
    return 'Other';
  }

  function yearEnd(payload, appNames) {
    var year = Number(payload.year) || new Date().getFullYear();
    return Promise.all([
      rpc('finance_year_lines', { p_year: year }),
      db().from('invoices').select('school_id, school_name, invoice_date, status, type, lines, subtotal, tax').in('status', ['In QuickBooks', 'Paid'])
        .gte('invoice_date', year + '-01-01').lte('invoice_date', year + '-12-31'),
      loadSchools(),
      rpc('orders_sync_status')
    ]).then(function (r) {
      if (r[1].error) throw fail(r[1].error);
      var nameOf = {};
      r[2].list.forEach(function (s) { nameOf[s.id] = appName(s, appNames || []); });
      var byProduct = {}, bySchool = {}, byMonth = {}, refunds = 0;
      var bump = function (map, key, fields) {
        var x = map[key] = map[key] || { key: key, b2c: 0, lease: 0, purchase: 0, qty: 0, tax: 0 };
        Object.keys(fields).forEach(function (f) { x[f] += fields[f]; });
      };
      r[0].forEach(function (x) {
        var f = { b2c: Number(x.net), tax: Number(x.tax) };
        if (x.dim === 'product') bump(byProduct, productGroup(x.key), { b2c: f.b2c, qty: Number(x.qty), tax: f.tax });
        else if (x.dim === 'school') bump(bySchool, (x.school_id && nameOf[x.school_id]) || x.key || 'Unknown school', f);
        else if (x.dim === 'month') bump(byMonth, x.key, f);
        else if (x.dim === 'refunds') refunds = Number(x.net);
      });
      r[1].data.forEach(function (i) {
        var f = i.type === 'Lease payment' ? 'lease' : 'purchase';
        (i.lines || []).forEach(function (l) {
          var o = {}; o[f] = l.qty * l.rate; o.qty = i.type === 'Lease payment' ? 0 : l.qty;
          bump(byProduct, i.type === 'Lease payment' ? 'Lease payments' : productGroup(l.item + ' ' + l.description), o);
        });
        var s = {}; s[f] = Number(i.subtotal); s.tax = Number(i.tax);
        bump(bySchool, (i.school_id && nameOf[i.school_id]) || i.school_name, s);
        bump(byMonth, i.invoice_date.slice(0, 7), s);
      });
      var finish = function (m) {
        return Object.keys(m).map(function (k) { return m[k]; }).map(function (x) {
          ['b2c', 'lease', 'purchase', 'tax'].forEach(function (f) { x[f] = Math.round(x[f] * 100) / 100; });
          x.total = Math.round((x.b2c + x.lease + x.purchase) * 100) / 100;
          return x;
        });
      };
      var products = finish(byProduct).sort(function (a, b) { return b.total - a.total; });
      var schools = finish(bySchool).sort(function (a, b) { return b.total - a.total; });
      var months = finish(byMonth).sort(function (a, b) { return a.key.localeCompare(b.key); });
      var sum = function (f) { return Math.round(products.reduce(function (a, x) { return a + x[f]; }, 0) * 100) / 100; };
      return { year: String(year), totals: { b2c: sum('b2c'), lease: sum('lease'), purchase: sum('purchase'), tax: sum('tax'), refunds: Math.round(refunds * 100) / 100 },
        products: products, schools: schools, months: months, syncedAt: r[3].syncedAt || '' };
    });
  }

  function syncSales() {
    return rpc('request_orders_sync').then(function (s) {
      return { done: false, total: s.ordersOnFile, message: 'Sales sync started. New orders show up within about 2 minutes.' };
    });
  }

  /* ---- Inventory: shipments log and stock by location (inventoryState_ in Code.gs) ---- */
  // Every stock number is worked out from the shipments log plus rental units out with students
  // (from the synced orders). A Count sets a location's number.
  var SHIPMENT_TYPES = ['Shipment', 'Pickup', 'Transfer', 'Received', 'Sale', 'Count', 'Write-off'];
  var PRODUCT_CATEGORIES = ['Combo', 'Fridge', 'Microwave', 'Loft', 'Bed', 'Safe', 'Parts', 'Other'];
  function schoolKey(name) {
    return String(name || '').replace(/&amp;/gi, '&').toLowerCase().replace(/univesity/g, 'university').replace(/\bsaint\b/g, 'st').replace(/&/g, ' ')
      .replace(/\b(and|at|the)\b/g, ' ').replace(/[^a-z0-9]/g, '');
  }

  function inventoryState(appNames) {
    appNames = appNames || [];
    return Promise.all([
      db().from('shipments').select('id, ship_date, type, product_id, qty, from_loc, to_loc, ref, notes, source, created_at, created_by_name'),
      rpc('inventory_rental_moves'),
      rpc('inventory_spots'),
      loadSchools(),
      db().from('school_programs').select('school_id, program'),
      loadProducts()
    ]).then(function (r) {
      if (r[0].error) throw fail(r[0].error, 'Your role cannot open Inventory.');
      var schools = r[3], nameOf = {};
      schools.list.forEach(function (s) { nameOf[s.id] = appName(s, appNames); });
      // One spelling per school, so a Count and a delivery at the same school add up in one place.
      var canon = {};
      var loc = function (raw) {
        var m = String(raw || '').match(/^(school|sold):(.+)$/);
        if (!m) return String(raw || '');
        var k = m[2];
        if (!(k in canon)) { var id = schoolIdFor(k, schools); canon[k] = id && nameOf[id] ? nameOf[id] : k.trim(); }
        return m[1] + ':' + canon[k];
      };
      var spots = {};
      r[2].forEach(function (s) { spots[s.id] = { id: s.id, company: s.label, type: s.type, status: s.status, school: nameOf[s.school_id] || '' }; });
      var shipments = r[0].data.map(function (s) {
        return { id: s.id, date: s.ship_date, type: s.type, product: s.product_id, qty: s.qty, from: loc(s.from_loc), to: loc(s.to_loc),
          ref: s.ref || '', notes: s.notes || '', source: s.source || '', createdAt: s.created_at || '', by: s.created_by_name || '' };
      });
      r[1].forEach(function (m, i) {
        var school = 'school:' + (nameOf[m.school_id] || m.school_id);
        var back = m.type === 'Pickup';
        shipments.push({ id: 'wc-' + (i + 1), date: m.day, type: m.type, product: m.product_id, qty: Number(m.qty),
          from: back ? school : m.home, to: back ? m.home : school, ref: 'Web orders',
          notes: back ? 'Rental pickups from WooCommerce (Returned)' : 'Rental deliveries from WooCommerce (Delivered)',
          source: 'WooCommerce', createdAt: '', by: 'Pangia sync' });
      });
      var calc = computeStock(shipments);
      var program = {};
      if (!r[4].error) r[4].data.forEach(function (p) { if (p.program && nameOf[p.school_id]) program[schoolKey(nameOf[p.school_id])] = PROGRAM_NAMES[p.program] || p.program; });
      var locs = {};
      Object.keys(spots).forEach(function (id) { if (spots[id].status === 'Active') locs['wh:' + id] = true; });
      Object.keys(calc.stock).forEach(function (l) { locs[l] = true; });
      var order = { warehouse: 0, school: 1, sold: 2 };
      var locations = Object.keys(locs).map(function (l) {
        var info = locInfo(l, spots);
        if (info.school) info.program = program[schoolKey(info.school)] || '';
        var items = calc.stock[l] || {};
        Object.keys(items).forEach(function (p) { if (!items[p]) delete items[p]; });
        var wh = l.indexOf('wh:') === 0 ? spots[l.slice(3)] : null;
        return Object.assign({ loc: l, items: items, total: Object.keys(items).reduce(function (a, p) { return a + items[p]; }, 0), last: calc.last[l] || null,
          storageId: l.indexOf('wh:') === 0 ? l.slice(3) : '', type: wh ? wh.type : '' }, info);
      }).sort(function (a, b) { return ((order[a.kind] || 0) - (order[b.kind] || 0)) || a.label.localeCompare(b.label); });
      return { products: r[5], shipments: shipments, locations: locations, spots: spots, nameOf: nameOf };
    });
  }

  function locInfo(l, spots) {
    var i = l.indexOf(':');
    var kind = i === -1 ? l : l.slice(0, i), ref = i === -1 ? '' : l.slice(i + 1);
    if (kind === 'wh') {
      var st = spots[ref];
      return { kind: 'warehouse', label: st ? st.company + (st.school ? ' (' + st.school + ')' : '') : 'Removed storage location', school: st ? st.school : '' };
    }
    if (kind === 'school') return { kind: 'school', label: ref, school: ref };
    if (kind === 'rentals') return { kind: 'pool', label: 'Rental stock (no storage set for the school)' };
    if (kind === 'sold') return { kind: 'sold', label: ref + ' (sold)', school: ref };
    if (kind === 'supplier') return { kind: 'supplier', label: 'Supplier' };
    if (kind === 'scrap') return { kind: 'scrap', label: 'Written off' };
    return { kind: 'other', label: l };
  }

  function computeStock(shipments) {
    var stock = {}, last = {};
    var tracked = function (l) { return /^(wh|school|sold):/.test(l); };
    var bump = function (l, p, q) { if (!tracked(l)) return; stock[l] = stock[l] || {}; stock[l][p] = (stock[l][p] || 0) + q; };
    shipments.slice().sort(function (a, b) { return a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt); }).forEach(function (s) {
      if (s.type === 'Count') { if (tracked(s.to)) { stock[s.to] = stock[s.to] || {}; stock[s.to][s.product] = s.qty; } }
      else { bump(s.from, s.product, -s.qty); bump(s.to, s.product, s.qty); }
      [s.from, s.to].forEach(function (l) { if (tracked(l) && (!last[l] || s.date >= last[l].date)) last[l] = { date: s.date, type: s.type, qty: s.qty, product: s.product }; });
    });
    return { stock: stock, last: last };
  }

  /** The Inventory page: products, stock by location and the latest 400 shipments. */
  function loadInventory(appNames) {
    return inventoryState(appNames).then(function (inv) {
      var list = inv.shipments.sort(function (a, b) { return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt); });
      return {
        products: inv.products, locations: inv.locations, shipmentCount: list.length,
        shipments: list.slice(0, 400).map(function (s) {
          return Object.assign(s, { fromLabel: locInfo(s.from, inv.spots).label, toLabel: locInfo(s.to, inv.spots).label });
        }),
        options: { types: SHIPMENT_TYPES, categories: PRODUCT_CATEGORIES }
      };
    });
  }

  /** inventoryForSchool_: units placed and sold at one school, and its latest moves. */
  function inventoryForSchool(name, appNames) {
    return inventoryState(appNames).then(function (inv) {
      var key = schoolKey(name);
      var mine = function (l) { var m = l.match(/^(school|sold):(.+)$/); return !!m && schoolKey(m[2]) === key; };
      var pname = {}; inv.products.forEach(function (p) { pname[p.id] = p.name; });
      var sum = function (kind) {
        var o = {};
        inv.locations.filter(function (l) { return l.kind === kind && schoolKey(l.school) === key; }).forEach(function (l) {
          Object.keys(l.items).forEach(function (p) { var n = pname[p] || p; o[n] = (o[n] || 0) + l.items[p]; });
        });
        return Object.keys(o).map(function (k) { return { product: k, qty: o[k] }; });
      };
      var moves = inv.shipments.filter(function (s) { return mine(s.from) || mine(s.to); }).sort(function (a, b) { return b.date.localeCompare(a.date); }).slice(0, 8).map(function (s) {
        return { date: s.date, type: s.type, product: pname[s.product] || s.product, qty: s.qty, from: locInfo(s.from, inv.spots).label, to: locInfo(s.to, inv.spots).label, ref: s.ref };
      });
      return { placed: sum('school'), sold: sum('sold'), moves: moves };
    });
  }

  function cleanLoc(v) {
    var s = txt(v, 240);
    if (/^(supplier|scrap)$/.test(s)) return s;
    var m = s.match(/^(wh|school|sold):(.+)$/);
    return m ? m[1] + ':' + m[2].trim() : '';
  }

  /** apiSaveShipment_. On-Field and Managers (the database enforces it). */
  function saveShipment(payload, appNames) {
    var id = txt(payload.id, 64);
    if (/^wc-/.test(id)) return Promise.reject(new Error('Rental moves come from web orders, so they can only change in WooCommerce.'));
    var write;
    if (payload.remove) {
      write = db().from('shipments').delete().eq('id', id).select('id');
    } else {
      var type = SHIPMENT_TYPES.indexOf(payload.type) !== -1 ? payload.type : 'Shipment';
      if (!payload.product) return Promise.reject(new Error('Pick a product.'));
      var qty = Math.round(Number(payload.qty));
      if (!isFinite(qty) || qty < 0 || (qty === 0 && type !== 'Count')) return Promise.reject(new Error('Enter a quantity.'));
      var from = type === 'Count' ? '' : cleanLoc(payload.from), to = cleanLoc(payload.to);
      if (!to) return Promise.reject(new Error(type === 'Count' ? 'Pick where you counted.' : 'Pick where the units went.'));
      if (type !== 'Count' && !from) return Promise.reject(new Error('Pick where the units came from.'));
      if (from && from === to) return Promise.reject(new Error('From and To are the same place.'));
      var row = { ship_date: isYmd(payload.date) ? payload.date : ymdOf(new Date()), type: type, product_id: String(payload.product), qty: qty,
        from_loc: from || null, to_loc: to, ref: txt(payload.ref, 80) || null, notes: txt(payload.notes, 400) || null };
      write = db().auth.getUser().then(function (u) {
        var user = u.data && u.data.user, meta = (user && user.user_metadata) || {};
        row.created_by_name = meta.full_name || meta.name || (user && user.email) || null;
        if (id) return db().from('shipments').update(row).eq('id', id).select('id');
        row.created_by = user ? user.id : null;
        return db().from('shipments').insert(row).select('id');
      });
    }
    return write.then(function (res) {
      if (res.error) throw fail(res.error, 'Your role cannot log shipments.');
      if (id && !res.data.length) throw new Error('That shipment was not found. Reload and try again.');
      return loadInventory(appNames);
    });
  }

  /* ---- Season board (apiSeason_ in Code.gs) ---- */
  function season(payload, appNames) {
    var m = new Date().getMonth();
    var mode = ['fall', 'spring'].indexOf(payload.mode) !== -1 ? payload.mode
      : payload.mode === 'collection' ? (m >= 9 || m <= 1 ? 'fall' : 'spring') : 'delivery';
    return Promise.all([rpc('season_board', { p_mode: mode }), rpc('season_days', { p_mode: mode }), loadSchools(), rpc('orders_sync_status').catch(function () { return {}; })]).then(function (r) {
      var nameOf = {};
      r[2].list.forEach(function (s) { nameOf[s.id] = appName(s, appNames || []); });
      var today = ymdOf(new Date());
      var rank = { Behind: 0, 'In progress': 1, 'Not started': 2, Done: 3 };
      var schools = r[0].map(function (x) {
        var s = { school: (x.school_id && nameOf[x.school_id]) || x.school_name || 'School not matched', orders: Number(x.orders), done: Number(x.done),
          units: Number(x.units), unitsDone: Number(x.units_done), lastDone: x.last_done || '', due: x.due || '' };
        s.remaining = s.orders - s.done;
        s.pct = s.orders ? Math.round(s.done / s.orders * 100) : 0;
        s.state = !s.remaining ? 'Done' : s.due && s.due < today ? 'Behind' : !s.done ? 'Not started' : 'In progress';
        return s;
      }).sort(function (a, b) { return (rank[a.state] - rank[b.state]) || b.remaining - a.remaining; });
      var daily = {};
      r[1].forEach(function (d) { daily[d.day] = Number(d.n); });
      var days = [];
      for (var t = Date.now() - 20 * 86400000; t <= Date.now(); t += 86400000) { var d = ymdOf(new Date(t)); days.push({ d: d, n: daily[d] || 0 }); }
      var sum = function (f) { return schools.reduce(function (a, s) { return a + s[f]; }, 0); };
      var now = new Date();
      return { mode: mode, since: ymdOf(new Date(now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1, 6, 1)), builtAt: now.toISOString(),
        syncedAt: r[3].syncedAt || '', days: days, schools: schools,
        totals: { orders: sum('orders'), done: sum('done'), units: sum('units'), unitsDone: sum('unitsDone'), behind: schools.filter(function (s) { return s.state === 'Behind'; }).length } };
    });
  }

  /* ---- Restock planner (buildRestock_ in Code.gs) ---- */
  /** matchProduct_: finds a product from free text like "3.2 CB". */
  function matchProduct(text, products) {
    var s = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9.\/ ]/g, ' ').replace(/\s+/g, ' ') + ' ';
    var best = null, bestLen = 0;
    products.forEach(function (p) {
      [p.name].concat(p.aliases || []).forEach(function (a) {
        var al = String(a).toLowerCase().trim();
        if (al && s.indexOf(' ' + al + ' ') !== -1 && al.length > bestLen) { best = p; bestLen = al.length; }
      });
    });
    return best;
  }

  /** snapSchools: the directory's schools with their rental stock by product (still from the Inventory Dashboard sheet). */
  function restock(appNames, snapSchools) {
    var now = new Date();
    var y = now.getMonth() >= 2 ? now.getFullYear() : now.getFullYear() - 1;
    return Promise.all([rpc('restock_units'), inventoryState(appNames)]).then(function (r) {
      var inv = r[1];
      var pname = {}; inv.products.forEach(function (p) { pname[p.id] = p.name; });
      var nameOf = inv.nameOf;
      var rows = {};
      var row = function (school, pid) {
        var k = schoolKey(school) + '|' + pid;
        return rows[k] = rows[k] || { school: school, product: pid, productName: pname[pid] || pid, atSchool: null, inStorage: 0,
          t: { last: { fall: 0, spring: 0, summer: 0, year: 0, sold: 0 }, now: { fall: 0, spring: 0, summer: 0, year: 0, sold: 0 } } };
      };
      r[0].forEach(function (x) {
        var which = x.season === y ? 'now' : x.season === y - 1 ? 'last' : '';
        if (!which) return;
        var b = row((x.school_id && nameOf[x.school_id]) || x.school_name, x.product_id).t[which];
        var q = Number(x.qty);
        if (x.purchase) b.sold += q;
        else if (x.term === 'Fall') b.fall += q;
        else if (x.term === 'Spring') b.spring += q;
        else if (x.term === 'Summer') b.summer += q;
        else b.year += q;
      });
      (snapSchools || []).forEach(function (s) {
        (s.products || []).forEach(function (pr) {
          var p = matchProduct(pr.label, inv.products);
          if (!p || pr.inStock == null) return;
          var x = row(s.name, p.id);
          x.atSchool = (x.atSchool || 0) + pr.inStock;
        });
      });
      inv.locations.filter(function (l) { return l.kind === 'warehouse' && l.school; }).forEach(function (l) {
        Object.keys(l.items).forEach(function (pid) { if (l.items[pid] > 0) row(l.school, pid).inStorage += l.items[pid]; });
      });
      var peak = function (b) { return Math.max(b.year + Math.max(b.fall, b.spring), b.summer); };
      var out = Object.keys(rows).map(function (k) {
        var x = rows[k], lastRent = peak(x.t.last), nowRent = peak(x.t.now);
        return { school: x.school, product: x.product, productName: x.productName, last: lastRent + x.t.last.sold, now: nowRent + x.t.now.sold,
          lastRent: lastRent, nowRent: nowRent, lastSold: x.t.last.sold, nowSold: x.t.now.sold,
          owned: Math.max(lastRent, nowRent), atSchool: x.atSchool, inStorage: x.inStorage };
      }).filter(function (x) { return x.last || x.now || x.atSchool || x.inStorage; });
      return { lastSeason: (y - 1) + '-' + String(y).slice(2), thisSeason: y + '-' + String(y + 1).slice(2), since: y + '-03-01', rows: out, builtAt: now.toISOString() };
    });
  }

  /* ---- Rental stock at each school (the Inventory Sync sheet's Sync tab, now read from WooCommerce) ---- */
  // stockStatus_ in Code.gs, fed the same status words the sheet wrote.
  function sheetStatus(inStock, ordered, tracked, hasStock) {
    if (!tracked) return { raw: 'Demand only', status: 'Check' };
    if (!hasStock) return { raw: 'No school match', status: 'Check' };
    if (inStock == null) return { raw: 'Not typically stocked', status: 'Check' };
    var coverage = ordered > 0 ? Math.round(inStock / ordered * 100) : 100;
    return coverage < 40 ? { raw: coverage < 15 ? 'Restock now' : 'Restock soon', status: 'Critical' } : { raw: 'OK', status: 'Healthy' };
  }

  /** Map of school name to { products, ordered, inStock, stockStatus }, like the snapshot's fields. */
  function schoolStock(appNames) {
    return Promise.all([rpc('school_stock'), loadSchools()]).then(function (r) {
      var nameOf = {};
      r[1].list.forEach(function (s) { nameOf[s.id] = appName(s, appNames || []); });
      var out = {};
      r[0].forEach(function (x) {
        var school = (x.school_id && nameOf[x.school_id]) || x.school_name;
        if (!school) return;
        // Loft Configuration is a setup service: the sheet never counted stock for it.
        var ordered = Number(x.ordered) || 0, inStock = x.in_stock == null || x.category === 'Loft Configuration' ? null : Number(x.in_stock);
        // Like the sheet: only products ordered this year get a row.
        if (!ordered) return;
        var st = sheetStatus(inStock, ordered, x.category !== 'Loft Configuration', x.has_stock);
        var e = out[school] = out[school] || { name: school, products: [], ordered: 0, inStock: 0 };
        e.products.push({ label: x.category, ordered: ordered, inStock: inStock, status: st.status, note: st.raw });
        e.ordered += ordered;
        if (inStock != null) e.inStock += inStock;
      });
      var order = ['Critical', 'Check', 'Low', 'Healthy'];
      Object.keys(out).forEach(function (k) {
        var e = out[k];
        e.products.sort(function (a, b) { return order.indexOf(a.status) - order.indexOf(b.status) || b.ordered - a.ordered; });
        e.stockStatus = order.filter(function (s) { return e.products.some(function (p) { return p.status === s; }); })[0] || null;
      });
      return out;
    });
  }

  /* ---- Home sparklines (readTrends_ and recordDailyStats_ in Code.gs) ---- */
  /** Last 31 days: the saved daily rows plus live web orders and revenue. Same fields as Apps Script. */
  function loadTrends() {
    var since = ymdOf(new Date(Date.now() - 31 * 86400000));
    return Promise.all([
      db().from('daily_stats').select('*').gte('day', since).order('day'),
      rpc('web_daily', { p_days: 31 })
    ]).then(function (r) {
      if (r[0].error) throw fail(r[0].error);
      var by = {};
      var row = function (d) { return by[d] = by[d] || { d: d, schools: null, health: null, critical: null, inStock: null, ordered: null, renewals: null, web: null, rev: null }; };
      r[0].data.forEach(function (x) {
        var t = row(x.day);
        t.schools = x.schools; t.health = x.avg_health; t.critical = x.critical;
        t.inStock = x.in_stock == null ? null : Number(x.in_stock); t.ordered = x.ordered == null ? null : Number(x.ordered); t.renewals = x.renewals;
      });
      r[1].forEach(function (x) { if (x.day >= since) { var t = row(x.day); t.web = Number(x.orders); t.rev = Number(x.revenue); } });
      return Object.keys(by).sort().map(function (k) { return by[k]; });
    });
  }

  /** Managers save today's row. The database refuses anyone else. */
  function saveDailyStats(s) {
    return db().from('daily_stats').upsert({ day: ymdOf(new Date()), schools: s.schools, avg_health: s.health, critical: s.critical,
      in_stock: s.inStock, ordered: s.ordered, renewals: s.renewals, updated_at: new Date().toISOString() }).then(function (res) {
      if (res.error) throw fail(res.error);
      return true;
    });
  }

  /* ---- Shelf and Ladder hand counts (the Manual Addon Stock tab) ---- */
  function loadAddonStock(appNames) {
    return Promise.all([db().from('addon_stock').select('school_id, shelf, ladder, updated_at'), loadSchools()]).then(function (r) {
      if (r[0].error) throw fail(r[0].error, 'Your role cannot open Inventory.');
      var nameOf = {};
      r[1].list.forEach(function (s) { nameOf[s.id] = appName(s, appNames || []); });
      return r[0].data.map(function (a) { return { school: nameOf[a.school_id] || '', shelf: a.shelf, ladder: a.ladder, updatedAt: a.updated_at }; })
        .filter(function (a) { return a.school; }).sort(function (a, b) { return a.school.localeCompare(b.school); });
    });
  }

  /** On-Field and Managers (the database enforces it). Blank means "not counted here". */
  function saveAddonStock(payload) {
    var count = function (v) {
      var s = String(v == null ? '' : v).trim();
      if (!s) return null;
      var n = Number(s);
      return isFinite(n) && n >= 0 && Math.round(n) === n ? n : NaN;
    };
    var shelf = count(payload.shelf), ladder = count(payload.ladder);
    if (isNaN(shelf) || isNaN(ladder)) return Promise.reject(new Error('Counts must be whole numbers, 0 or more.'));
    return loadSchools().then(function (schools) {
      var id = schoolIdFor(payload.school, schools);
      if (!id) throw new Error('Pick a school from the list.');
      return userId().then(function (uid) {
        return db().from('addon_stock').upsert({ school_id: id, shelf: shelf, ladder: ladder, updated_at: new Date().toISOString(), updated_by: uid }).select('school_id');
      });
    }).then(function (res) {
      if (res.error) throw fail(res.error, 'Only On-Field and Managers can change stock counts.');
      return true;
    });
  }

  /* ---- Asset Library (same rules as assetsFor_ and apiSaveAsset_ in Code.gs) ---- */
  var ASSET_ROLE_KEYS = { 'Customer Success': 'customer_success', 'Sales': 'sales', 'Finance': 'finance', 'On-Field': 'on_field', 'Campus Manager': 'campus_manager' };
  var ASSET_ROLE_NAMES = {};
  Object.keys(ASSET_ROLE_KEYS).forEach(function (k) { ASSET_ROLE_NAMES[ASSET_ROLE_KEYS[k]] = k; });
  var ASSET_COLS = 'id, title, category, audience, product, format, source, url, description, access, tags, status, added_at, added_by, updated_at';

  function assetFormat(url, title) {
    var m = String(title || '').match(/\.([a-z0-9]{2,5})$/i) || String(url || '').split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
    if (m) return m[1].toUpperCase();
    if (/docs\.google\.com\/document/.test(url)) return 'GDOC';
    if (/docs\.google\.com\/spreadsheets/.test(url)) return 'GSHEET';
    if (/docs\.google\.com\/presentation/.test(url)) return 'GSLIDES';
    if (/canva\.com/.test(url)) return 'CANVA';
    if (/drive\.google\.com\/drive\/folders/.test(url)) return 'FOLDER';
    return 'LINK';
  }
  function assetSource(url) {
    if (/sharepoint\.com|onedrive/i.test(url)) return 'SharePoint';
    if (/google\.com/i.test(url)) return 'Google Drive';
    if (/canva\.com/i.test(url)) return 'Canva';
    return 'Link';
  }

  /** The files this person may open. The database hides the rest. */
  function loadAssets() {
    return db().from('assets').select(ASSET_COLS).then(function (res) {
      if (res.error) throw fail(res.error, 'Your role cannot open the Asset Library.');
      return res.data.map(function (a) {
        return { id: a.id, title: a.title, category: a.category, audience: a.audience, product: a.product || '', format: a.format || '', source: a.source || '',
          url: a.url, description: a.description || '', access: (a.access || []).map(function (k) { return ASSET_ROLE_NAMES[k] || k; }), tags: a.tags || '',
          status: a.status, addedAt: a.added_at, addedBy: a.added_by || '', updatedAt: a.updated_at };
      }).sort(function (a, b) { return a.category.localeCompare(b.category) || a.title.localeCompare(b.title); });
    });
  }

  /** Managers only (the database enforces it). Resolves to { assets } like Code.gs. */
  function saveAsset(p) {
    var cut = function (v, n) { return String(v == null ? '' : v).trim().slice(0, n); };
    var row = { title: cut(p.title, 200), category: cut(p.category, 40) || 'Other', audience: cut(p.audience, 20) || 'Internal', product: cut(p.product, 120) || null,
      url: cut(p.url, 1500), description: cut(p.description, 600) || null, tags: cut(p.tags, 200) || null, status: p.status === 'Archived' ? 'Archived' : 'Active',
      access: (Array.isArray(p.access) ? p.access : []).map(function (r) { return ASSET_ROLE_KEYS[r]; }).filter(Boolean) };
    if (!row.title) return Promise.reject(new Error('Give the file a title.'));
    if (!/^https:\/\/[^\s"'<>]+$/i.test(row.url)) return Promise.reject(new Error('The link must start with https://'));
    row.format = assetFormat(row.url, row.title).slice(0, 12);
    row.source = assetSource(row.url);
    return userId().then(function (uid) {
      row.updated_at = new Date().toISOString();
      row.updated_by = uid;
      if (p.id) return db().from('assets').update(row).eq('id', p.id).select('id');
      return db().auth.getUser().then(function (u) {
        row.added_by = ((u.data || {}).user || {}).email || null;
        return db().from('assets').insert(row).select('id');
      });
    }).then(function (res) {
      if (res.error) throw fail(res.error, 'Only Managers can add or edit library files.');
      if (p.id && !res.data.length) throw new Error('That file was not found. Reload and try again.');
      return loadAssets().then(function (list) { return { assets: list }; });
    });
  }

  /* ---- New school onboarding checklist (same items and shapes as Code.gs) ---- */
  var OB_GROUPS = ['Contract and billing', 'Website and marketing', 'Operations', 'Stock'];
  var OB_ITEMS = [
    { id: 'contract', group: 0, label: 'Contract dates entered', auto: true },
    { id: 'pdf', group: 0, label: 'Signed contract PDF linked', auto: true },
    { id: 'billing', group: 0, label: 'Billing set up (lease billing terms, or students pay online)', auto: true },
    { id: 'tax', group: 0, label: 'Sales tax rate set for the school', auto: true },
    { id: 'exempt', group: 0, label: 'Tax exemption certificate on file, if the school is exempt' },
    { id: 'site', group: 1, label: 'School page live on collegeproducts.com' },
    { id: 'pricing', group: 1, label: 'Products and prices set on the school page' },
    { id: 'dates', group: 1, label: 'Move-in and move-out dates entered', auto: true },
    { id: 'klaviyo', group: 1, label: 'School dates added in Klaviyo' },
    { id: 'kit', group: 1, label: 'Marketing kit made', auto: true },
    { id: 'launch', group: 1, label: 'Launch emails and social posts sent to the school' },
    { id: 'contact', group: 2, label: 'Main school contact added', auto: true },
    { id: 'cm', group: 2, label: 'Campus Manager assigned in Users & Roles', auto: true },
    { id: 'storage', group: 2, label: 'Storage location set up', auto: true },
    { id: 'logs', group: 2, label: 'CM, delivery and collection logs created', auto: true },
    { id: 'plan', group: 3, label: 'Units planned for the first season' },
    { id: 'dash', group: 3, label: 'School added to the Inventory Dashboard', auto: true },
    { id: 'shipped', group: 3, label: 'First shipment to the school logged', auto: true },
    { id: 'count', group: 3, label: 'Opening count done at the school' }
  ];

  // logsOk(name): the log links still live in the Apps Script school list, so the app tells us.
  function obBuild(rows, auto, logsOk, name) {
    var start = rows.filter(function (r) { return r.item === '_start'; })[0] || null;
    var items = OB_ITEMS.map(function (it) {
      var m = rows.filter(function (r) { return r.item === it.id; })[0];
      var isAuto = !!(it.auto && (auto[it.id] || (it.id === 'logs' && logsOk && logsOk(name))));
      return { id: it.id, group: it.group, label: it.label, auto: isAuto, done: isAuto || !!(m && m.done),
        by: m && m.done && !isAuto ? m.done_by || '' : '', at: m && m.done && !isAuto ? m.done_at : '', note: m ? m.note || '' : '' };
    });
    return { started: !!start, startedAt: start ? start.done_at : '', startedBy: start ? start.done_by || '' : '', groups: OB_GROUPS, items: items,
      done: items.filter(function (i) { return i.done; }).length, total: items.length };
  }

  function obLoad(schoolId) {
    var q = db().from('onboarding_items').select('school_id, item, done, done_by, done_at, note');
    if (schoolId) q = q.eq('school_id', schoolId);
    return Promise.all([q, rpc('onboarding_auto', schoolId ? { p_school: schoolId } : {})]).then(function (r) {
      if (r[0].error) throw fail(r[0].error, 'Your role cannot open onboarding.');
      var rows = {}, auto = {};
      r[0].data.forEach(function (x) { (rows[x.school_id] = rows[x.school_id] || []).push(x); });
      (r[1] || []).forEach(function (x) { (auto[x.school_id] = auto[x.school_id] || {})[x.item] = x.done; });
      return { rows: rows, auto: auto };
    });
  }

  /** One school's checklist, like onboardingFor_. */
  function onboardingFor(name, appNames, logsOk) {
    return loadSchools().then(function (schools) {
      var id = schoolIdFor(name, schools);
      if (!id) return { started: false };
      return obLoad(id).then(function (d) { return obBuild(d.rows[id] || [], d.auto[id] || {}, logsOk, name); });
    });
  }

  /** The Onboarding page, like apiOnboarding_. */
  function onboardingList(appNames, logsOk) {
    return Promise.all([loadSchools(), obLoad(null)]).then(function (r) {
      var nameOf = {};
      r[0].list.forEach(function (s) { nameOf[s.id] = appName(s, appNames || []); });
      var list = Object.keys(r[1].rows).filter(function (id) {
        return nameOf[id] && r[1].rows[id].some(function (x) { return x.item === '_start'; });
      }).map(function (id) {
        var n = nameOf[id];
        var o = obBuild(r[1].rows[id], r[1].auto[id] || {}, logsOk, n);
        var groups = OB_GROUPS.map(function (g, gi) {
          var its = o.items.filter(function (i) { return i.group === gi; });
          return { name: g, done: its.filter(function (i) { return i.done; }).length, total: its.length };
        });
        return { school: n, startedAt: o.startedAt, startedBy: o.startedBy, done: o.done, total: o.total, groups: groups,
          next: (o.items.filter(function (i) { return !i.done; })[0] || {}).label || '' };
      }).sort(function (a, b) { return (a.done / a.total) - (b.done / b.total) || a.school.localeCompare(b.school); });
      return { schools: list, all: (appNames || []).slice() };
    });
  }

  /** Tick, untick, start or stop, like apiSaveOnboarding_. The database checks role and school. */
  function saveOnboarding(p, appNames, logsOk) {
    var item = String(p.item || '');
    if (item !== '_start' && !OB_ITEMS.some(function (i) { return i.id === item; })) return Promise.reject(new Error('Unknown checklist item.'));
    return Promise.all([loadSchools(), db().auth.getUser()]).then(function (r) {
      var id = schoolIdFor(p.school, r[0]);
      if (!id) throw new Error('That school was not found, or it is not assigned to you.');
      var u = (r[1].data || {}).user || {};
      var who = (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || u.email || 'Pangia';
      var op = p.remove && item === '_start'
        ? db().from('onboarding_items').delete().eq('school_id', id).select('item')
        : db().from('onboarding_items').upsert({ school_id: id, item: item, done: p.done !== false, done_by: who, done_at: new Date().toISOString(),
            note: String(p.note || '').trim().slice(0, 300) || null }).select('item');
      return op.then(function (res) {
        if (res.error) throw fail(res.error, 'Your role cannot change onboarding for this school.');
        if (!res.data.length) throw new Error('That school was not found, or it is not assigned to you.');
        return onboardingFor(p.school, appNames, logsOk);
      });
    });
  }

  /* ---- Activity timeline ---- */
  function loadActivity(appNames, school, limit) {
    return loadSchools().then(function (schools) {
      var q = db().from('activity').select('at, school_id, tag, text, actor').order('at', { ascending: false }).limit(limit || 40);
      if (school) {
        var id = schoolIdFor(school, schools);
        if (!id) return [];
        q = q.eq('school_id', id);
      }
      return q.then(function (res) {
        if (res.error) throw fail(res.error);
        var nameOf = {};
        schools.list.forEach(function (s) { nameOf[s.id] = appName(s, appNames || []); });
        return res.data.map(function (a) { return { at: a.at, school: a.school_id ? nameOf[a.school_id] || '' : '', tag: a.tag, text: a.text, actor: a.actor }; });
      });
    });
  }

  /** Adds a timeline row in the signed-in person's name. Never blocks the change it describes. */
  function logActivity(school, tag, text) {
    return loadSchools().then(function (schools) {
      var id = school ? schoolIdFor(school, schools) : null;
      return rpc('log_activity', { p_school: id, p_tag: tag, p_text: text });
    }).catch(function (err) { console.warn('Activity log failed', err.detail || err); });
  }

  /* ---- Log links and open CM tasks, sent from Apps Script every 15 minutes ---- */
  function loadSchoolLogs(appNames) {
    return Promise.all([
      db().from('schools').select('id, name, name_key, cm_log_url, delivery_log_url, collection_log_url, cm_open_tasks, logs_synced_at').not('logs_synced_at', 'is', null),
      loadSchools()
    ]).then(function (r) {
      if (r[0].error) throw fail(r[0].error);
      var out = {};
      r[0].data.forEach(function (s) {
        out[appName(s, appNames || [])] = { cmLogUrl: s.cm_log_url || '', deliveryLogUrl: s.delivery_log_url || '', collectionLogUrl: s.collection_log_url || '',
          openTasks: s.cm_open_tasks, syncedAt: s.logs_synced_at };
      });
      return out;
    });
  }

  /* ---- Users and Roles (Managers only; the database enforces it) ---- */
  var TEAM_ROLE_KEYS = { 'Manager': 'manager', 'Customer Success': 'customer_success', 'Sales': 'sales', 'Finance': 'finance',
    'On-Field': 'on_field', 'Campus Manager': 'campus_manager', 'School Admin': 'school_admin' };
  var TEAM_ROLE_NAMES = {};
  Object.keys(TEAM_ROLE_KEYS).forEach(function (k) { TEAM_ROLE_NAMES[TEAM_ROLE_KEYS[k]] = k; });

  function loadTeam(appNames) {
    return Promise.all([
      db().from('profiles').select('id, user_id, email, full_name, phone, portal_contact, portal_title, role, status, also_cm, super_admin, created_at, updated_at'),
      db().from('profile_schools').select('profile_id, school_id'),
      loadSchools(), userId()
    ]).then(function (r) {
      if (r[0].error) throw fail(r[0].error, 'Only Managers can open Users and Roles.');
      if (r[1].error) throw fail(r[1].error, 'Only Managers can open Users and Roles.');
      var nameOf = {};
      r[2].list.forEach(function (s) { nameOf[s.id] = appName(s, appNames || []); });
      var scope = {};
      r[1].data.forEach(function (x) { if (nameOf[x.school_id]) (scope[x.profile_id] = scope[x.profile_id] || []).push(nameOf[x.school_id]); });
      return r[0].data.map(function (p) {
        return { id: p.id, email: p.email, name: p.full_name || '', phone: p.phone || '', portalContact: !!p.portal_contact, portalTitle: p.portal_title || '', alsoCm: !!p.also_cm, superAdmin: p.role === 'manager' && !!p.super_admin, role: TEAM_ROLE_NAMES[p.role] || p.role, status: p.status === 'active' ? 'Active' : 'Inactive',
          schools: (scope[p.id] || []).sort(), signedIn: !!p.user_id, me: !!p.user_id && p.user_id === r[3], addedAt: p.created_at, updatedAt: p.updated_at };
      }).sort(function (a, b) { return (a.status === b.status ? 0 : a.status === 'Active' ? -1 : 1) || a.role.localeCompare(b.role) || (a.name || a.email).localeCompare(b.name || b.email); });
    });
  }

  /** Adds or changes one person. Email can't change once added: turn them off and add the new address. */
  function saveTeamMember(p, appNames) {
    var role = TEAM_ROLE_KEYS[p.role];
    if (!role) return Promise.reject(new Error('Pick a role.'));
    var name = String(p.name || '').trim().slice(0, 120);
    var phone = String(p.phone || '').trim().slice(0, 40);
    if (phone && !/^[0-9+()., x-]*$/i.test(phone)) return Promise.reject(new Error('Phone can only have numbers, spaces and + ( ) - .'));
    var email = String(p.email || '').trim().toLowerCase();
    if (!p.id && !/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(email)) return Promise.reject(new Error('Enter a valid email address.'));
    var scoped = role === 'campus_manager' || role === 'school_admin';
    var wanted = Array.isArray(p.schools) ? p.schools : [];
    if (scoped && !wanted.length) return Promise.reject(new Error('Pick at least one school for a ' + p.role + '.'));
    return Promise.all([loadSchools(), loadTeam(appNames)]).then(function (r) {
      var team = r[1];
      var me = team.filter(function (x) { return x.me; })[0];
      if (p.id && me && me.id === p.id && (role !== 'manager' || p.status === 'Inactive')) throw new Error('You cannot change your own role or turn yourself off.');
      if (!p.id && team.some(function (x) { return x.email.toLowerCase() === email; })) throw new Error('That email is already on the team. Edit that person instead.');
      var ids = [];
      for (var i = 0; i < wanted.length; i++) {
        var sid = schoolIdFor(wanted[i], r[0]);
        if (!sid) throw new Error('School not found: ' + wanted[i]);
        if (ids.indexOf(sid) === -1) ids.push(sid);
      }
      var row = { full_name: name || null, phone: phone, role: role, also_cm: role === 'school_admin' && !!p.alsoCm, status: p.status === 'Inactive' ? 'inactive' : 'active' };
      // Only sent when a Super Admin is editing; the database refuses it from anyone else.
      if (typeof p.superAdmin === 'boolean') {
        if (p.id && me && me.id === p.id && !p.superAdmin) throw new Error('You cannot remove your own Super Admin access.');
        row.super_admin = role === 'manager' && p.superAdmin;
      }
      var write = p.id ? db().from('profiles').update(row).eq('id', p.id).select('id, email')
        : db().from('profiles').insert(Object.assign({ email: email }, row)).select('id, email');
      return write.then(function (res) {
        if (res.error) throw fail(res.error, res.error.code === '23505' ? 'That email is already on the team.' : 'Only Managers can change Users and Roles.');
        if (!res.data.length) throw new Error('That person was not found. Reload and try again.');
        var pid = res.data[0].id;
        // Internal teams with no schools see every school, so the list is cleared for them unless schools were picked.
        return db().from('profile_schools').delete().eq('profile_id', pid).then(function (d) {
          if (d.error) throw fail(d.error, 'Only Managers can change Users and Roles.');
          if (!ids.length) return null;
          return db().from('profile_schools').insert(ids.map(function (id) { return { profile_id: pid, school_id: id }; })).then(function (ins) {
            if (ins.error) throw fail(ins.error, 'Only Managers can change Users and Roles.');
          });
        }).then(function () {
          return logActivity('', 'US', (p.id ? 'Team member updated: ' : 'Team member added: ') + (name || res.data[0].email) + ' (' + p.role + (row.super_admin ? ', Super Admin' : '') + (row.status === 'inactive' ? ', turned off' : '') + ')');
        }).then(function () { return loadTeam(appNames); });
      });
    });
  }

  var FINANCE_ACTIONS = { salesTax: salesTax, saveTaxState: saveTaxState, logFiling: logFiling, yearEnd: yearEnd, syncSales: syncSales, saveInvoice: saveInvoice, prepareLeaseInvoice: prepareLeaseInvoice, saveBillingTerms: saveBillingTerms, saveCustomer: saveCustomer, saveExemption: saveExemption };
  /** Runs a Finance action by its Apps Script name. Resolves to the full Finance data, like Code.gs. */
  function finance(action, payload, appNames) {
    if (action === 'finance') return loadFinance(appNames);
    if (!FINANCE_ACTIONS[action]) return Promise.reject(new Error('Unknown Finance action: ' + action));
    return FINANCE_ACTIONS[action](payload || {}, appNames);
  }

  /* App activity: events wait in a small queue and go up in batches, so the app never waits on them. */
  var trackQueue = [], trackTimer = null;
  function track(kind, name, detail, school) {
    if (!name) return;
    trackQueue.push({ at: new Date().toISOString(), kind: kind, name: String(name).slice(0, 60), detail: detail ? String(detail).slice(0, 120) : '', school: school || '' });
    if (trackQueue.length >= 25) flushTrack();
    else if (!trackTimer) trackTimer = setTimeout(flushTrack, 8000);
  }
  function flushTrack() {
    clearTimeout(trackTimer); trackTimer = null;
    if (!trackQueue.length) return;
    var batch = trackQueue.splice(0, 50);
    db().rpc('track_events', { p_events: batch }).then(function (r) { if (r.error) console.warn('Activity not saved', r.error.message); }, function () { /* offline: drop it */ });
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flushTrack(); });
  function loadActivity(days) { return rpc('app_activity', { p_days: days }); }
  /** Every pickup and CM task, without student details. Super Admins only (checked in the database). */
  function seasonRows(appNames) {
    return Promise.all([rpc('season_rows', {}), loadSchools()]).then(function (r) {
      var byId = {};
      r[1].list.forEach(function (s) { byId[s.id] = s; });
      Object.keys(r[0].schools).forEach(function (id) { if (byId[id]) r[0].schools[id].name = appName(byId[id], appNames || []); });
      return r[0];
    });
  }
  function loadPersonActivity(id, days) { return rpc('person_activity', { p_profile: id, p_days: days }); }

  window.PangiaDB = {
    track: track,
    loadActivity: loadActivity,
    seasonRows: seasonRows,
    loadPersonActivity: loadPersonActivity,
    loadLogRows: loadLogRows,
    programsFor: programsFor,
    programInterest: programInterest,
    setSchoolProgram: setSchoolProgram,
    queueLogEdit: queueLogEdit,
    brandFor: brandFor,
    logoUrl: logoUrl,
    saveSchoolBrand: saveSchoolBrand,
    loadInventory: loadInventory,
    schoolStock: schoolStock,
    loadTrends: loadTrends,
    saveDailyStats: saveDailyStats,
    loadAddonStock: loadAddonStock,
    loadAssets: loadAssets,
    saveAsset: saveAsset,
    onboardingFor: onboardingFor,
    onboardingList: onboardingList,
    saveOnboarding: saveOnboarding,
    loadActivity: loadActivity,
    seasonRows: seasonRows,
    loadTeam: loadTeam,
    loadSchoolLogs: loadSchoolLogs,
    sendSignInLink: sendSignInLink,
    startFromDb: startFromDb,
    sessionEmail: sessionEmail,
    portalData: portalData,
    schoolProfile: schoolProfile,
    financeTodo: financeTodo,
    loadThread: loadThread,
    requestMarketing: requestMarketing,
    marketingRequests: marketingRequests,
    sendMessage: sendMessage,
    loadThreads: loadThreads,
    saveTeamMember: saveTeamMember,
    logActivity: logActivity,
    saveAddonStock: saveAddonStock,
    season: season,
    restock: restock,
    inventoryForSchool: inventoryForSchool,
    saveShipment: saveShipment,
    finance: finance,
    financeForSchool: financeForSchool,
    loadProducts: loadProducts,
    saveProduct: saveProduct,
    loadStorage: loadStorage,
    saveStorage: saveStorage,
    loadLocations: loadLocations,
    loadRegistered: loadRegistered,
    saveRegistered: saveRegistered,
    undoRegistered: undoRegistered,
    loadHistory: loadHistory,
    enabled: enabled,
    googleNonce: googleNonce,
    signIn: signIn,
    hasSession: hasSession,
    signOut: signOut,
    loadContacts: loadContacts,
    saveContact: saveContact,
    loadContracts: loadContracts,
    addContract: addContract,
    updateContract: updateContract
  };
})();
