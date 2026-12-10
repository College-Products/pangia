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
        auth: { persistSession: true, autoRefreshToken: true, storageKey: 'pangia_sb' }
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
          if (pick) out.current[name] = { school: name, status: pick.status, daysLeft: pick.daysLeft, start: pick.start, end: pick.end, pdf: pick.pdf, type: pick.type, note: pick.note };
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

  window.PangiaDB = {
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
