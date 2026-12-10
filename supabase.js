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

  window.PangiaDB = {
    enabled: enabled,
    googleNonce: googleNonce,
    signIn: signIn,
    hasSession: hasSession,
    signOut: signOut,
    loadContacts: loadContacts,
    saveContact: saveContact
  };
})();
