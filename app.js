/* Pangia | College Products */
(function () {
  'use strict';

  var CFG = window.PANGIA_CONFIG || {};
  var state = {
    token: null,
    data: null,
    schoolCache: {},
    filter: 'all',
    search: '',
    logSearch: '',
    contactFilter: 'all',
    contactSearch: '',
    contactSchool: '',
    modal: false,
    map: null,
    mapObj: null,
    assets: null,
    fin: null,
    finTab: null,
    finStatus: 'Open',
    exFilter: 'all',
    inv: null,
    invTab: 'stock',
    invKind: 'all',
    invQ: '',
    invType: 'All',
    invLogQ: '',
    tax: null,
    taxKind: 'quarter',
    taxPeriod: '',
    ye: null,
    yeYear: null,
    palette: { open: false, query: '', index: 0, items: [] }
  };

  /* ---------------------------------------------------------------- */
  /* Utilities                                                        */
  /* ---------------------------------------------------------------- */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeUrl(u) { return /^https:\/\//i.test(String(u || '')) ? String(u) : ''; }
  function fmtNum(n) { return n == null ? '' : Number(n).toLocaleString('en-US'); }
  function toDate(iso) {
    if (!iso) return null;
    var d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + 'T00:00:00') : new Date(iso);
    return isNaN(d.getTime()) ? null : d;
  }
  function fmtDate(iso, opts) {
    var d = toDate(iso);
    return d ? d.toLocaleDateString('en-US', opts || { month: 'short', day: 'numeric', year: 'numeric' }) : '';
  }
  function relTime(iso) {
    var d = toDate(iso);
    if (!d) return '';
    var s = Math.round((Date.now() - d.getTime()) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) { var h = Math.round(s / 3600); return h + (h === 1 ? ' hour ago' : ' hours ago'); }
    if (s < 172800) return 'Yesterday';
    if (s < 604800) return Math.round(s / 86400) + ' days ago';
    return fmtDate(iso, { month: 'short', day: 'numeric' });
  }
  function initials(name) {
    var words = String(name || '').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(function (w) {
      return w && /^[A-Z0-9]/.test(w) && ['University', 'College', 'Of', 'The', 'And'].indexOf(w) === -1;
    });
    if (!words.length) words = String(name || '?').split(/\s+/);
    return words.slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase();
  }
  function firstName(name) { return String(name || '').split(/[\s@]/)[0]; }
  function schoolHref(name) { return '#/school/' + encodeURIComponent(name); }
  function role() { return state.data ? state.data.user.role : ''; }
  function isManager() { return role() === 'Manager'; }
  // Managers and Customer Success answer school messages (Supabase only).
  function canMessage() { return useDb() && (role() === 'Manager' || role() === 'Customer Success' || role() === 'Campus Manager'); }
  // Campus Managers and School Admins work in the apps and in Pangia, so they get no links to the Google Sheets.
  function noSheets() { return role() === 'Campus Manager' || role() === 'School Admin'; }
  function appFor(type) { var re = type === 'collection' ? /collection/i : type === 'cm' ? /cm log/i : null; return re ? (state.data.apps || []).filter(function (x) { return re.test(x.name) && safeUrl(x.url); })[0] || null : null; }
  function appTiles() {
    var list = (state.data.apps || []).filter(function (x) { return safeUrl(x.url); });
    return list.length ? '<div class="tiles">' + list.map(function (x) { return '<a class="tile" href="' + esc(safeUrl(x.url)) + '" target="_blank" rel="noopener"><div class="row" style="justify-content:space-between"><span class="ic">' + icon(x.icon || 'ext', 20) + '</span>' + icon('ext', 16) + '</div><b>' + esc(x.name) + '</b></a>'; }).join('') + '</div>' : '';
  }
  var TEAM_ROLES = ['Customer Success', 'Sales', 'Finance', 'On-Field'];
  function isTeam() { return TEAM_ROLES.indexOf(role()) !== -1; }
  function can(cap) {
    if (isManager()) return true;
    var caps = (state.data && state.data.caps) || [];
    return caps.indexOf(cap) !== -1;
  }
  function norm(s) { return String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, ''); }

  /* ---------------------------------------------------------------- */
  /* Icons                                                            */
  /* ---------------------------------------------------------------- */

  var PATHS = {
    home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9z',
    school: 'M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M3 21h18M8 8h3M8 12h3M8 16h3',
    layers: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5',
    file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5zM14 3v5h5M9 13h6M9 17h6',
    cm: 'M9 3h6v3H9zM7 4.5H5V21h14V4.5h-2M8 11h8M8 15h5',
    delivery: 'M2 6h12v10H2zM14 10h4l3 3v3h-7M6.5 19.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.5 19.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    collection: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3',
    sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
    moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
    refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
    logout: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3',
    chev: 'M9 6l6 6-6 6',
    ext: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
    link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    check: 'M5 12l5 5L20 7',
    clip: 'M9 3h6v3H9zM8 4.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V5.5a1 1 0 0 0-1-1h-2M9 14l2 2 4-4',
    alert: 'M12 3l10 18H2L12 3zM12 10v4M12 17.5v.5',
    spark: 'M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1',
    lock: 'M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3',
    plus: 'M12 5v14M5 12h14',
    user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    pencil: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z',
    users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
    phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z',
    pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
    x: 'M6 6l12 12M18 6L6 18',
    map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
    box: 'M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8',
    key: 'M15 7a4 4 0 1 1-3.5 6L4 20.5 3.5 18 5 16.5 6.5 18 8 16.5 6.5 15l4.9-4.9A4 4 0 0 1 15 7zM16 8h.01',
    dir: 'M12 2l8 8-8 8-8-8 8-8zM9 11h4V9l3 3-3 3v-2H10v2',
    library: 'M4 4h4v16H4zM10 4h4v16h-4zM16.5 4.6l3.8-1 3.7 15.5-3.8.9z',
    dollar: 'M12 2v20M17 6.5C16 5 14.3 4.5 12 4.5c-3 0-4.5 1.6-4.5 3.5 0 4.6 9.5 2.6 9.5 7.6 0 2-1.8 3.9-5 3.9-2.6 0-4.3-.8-5.3-2.4'
  };
  function icon(name, size, stroke) {
    return '<svg class="i" width="' + (size || 18) + '" height="' + (size || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (stroke || 1.8) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + PATHS[name] + '"></path></svg>';
  }
  function logo(size, light) {
    var s = size || 34;
    var bg = light ? '#FFFFFF' : '#054D80';
    var fg = light ? '#054D80' : '#FFFFFF';
    var line = ' fill="none" stroke="' + fg + '" stroke-linecap="round" stroke-linejoin="round"';
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 34 34" aria-hidden="true">' +
      '<rect width="34" height="34" rx="10" fill="' + bg + '"></rect>' +
      '<path d="M26.83 10.12A12 12 0 1 1 20.11 5.41"' + line + ' stroke-width="1.6"></path>' +
      '<circle cx="23.88" cy="7.17" r="2.2" fill="#80BC41"></circle>' +
      '<g transform="translate(17 16.4) scale(.82) translate(-17.25 -16.65)">' +
      '<path d="M14.7 11.2 9.6 18.7h6.6M14.7 11.2v10.9"' + line + ' stroke-width="2.56"></path>' +
      '<path d="M18.6 14.1a3 3 0 0 1 6 0c0 2.9-6 4.9-6 8h6.3"' + line + ' stroke-width="2.56"></path></g>' +
      '<path d="M11.4 24.3c1.9.8 3.8.8 5.6 0s3.8-.8 5.6 0" fill="none" stroke="#80BC41" stroke-width="1.9" stroke-linecap="round"></path></svg>';
  }


  function ring(score, size) {
    var sz = size || 44;
    var has = typeof score === 'number';
    var col = !has ? 'var(--track)' : score >= 80 ? 'var(--ring-good)' : score >= 50 ? 'var(--ring-warn)' : 'var(--ring-bad)';
    var dash = has ? (score / 100 * 100.5).toFixed(1) : 0;
    var fs = Math.round(sz * 0.29);
    return '<div class="ring" style="width:' + sz + 'px;height:' + sz + 'px" role="img" aria-label="Health score ' + (has ? score : 'unknown') + ' of 100">' +
      '<svg width="' + sz + '" height="' + sz + '" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16" fill="none" stroke="var(--track)" stroke-width="4"></circle>' +
      '<circle cx="20" cy="20" r="16" fill="none" stroke="' + col + '" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + dash + ' 101" transform="rotate(-90 20 20)"></circle></svg>' +
      '<span style="font-size:' + fs + 'px">' + (has ? score : '-') + '</span></div>';
  }

  /* ---------------------------------------------------------------- */
  /* Status helpers                                                   */
  /* ---------------------------------------------------------------- */

  var STOCK_CLASS = { Healthy: 'b-good', Low: 'b-warn', Critical: 'b-bad', Check: 'b-mute' };
  var STOCK_BAR = { Healthy: 'var(--ring-good)', Low: 'var(--ring-warn)', Critical: 'var(--ring-bad)', Check: 'var(--border-strong)' };
  var CONTRACT_CLASS = { 'Active': 'b-good', 'Renewing soon': 'b-warn', 'Pending': 'b-info', 'Expired': 'b-mute' };

  function contractBadge(c) {
    if (!c) return '<span class="badge b-mute">No contract on file</span>';
    var label = c.status === 'Renewing soon' ? 'Renews in ' + c.daysLeft + ' days' : c.status;
    return '<span class="badge ' + (CONTRACT_CLASS[c.status] || 'b-mute') + '">' + esc(label) + '</span>';
  }
  function contractNote(c) {
    if (!c) return '';
    if (c.status === 'Expired') return 'Ended ' + fmtDate(c.end, { month: 'short', year: 'numeric' });
    if (c.status === 'Pending') return 'Starts ' + fmtDate(c.start, { month: 'short', year: 'numeric' });
    return 'Ends ' + fmtDate(c.end, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function coverage(inStock, ordered) {
    if (inStock == null) return 0;
    if (!ordered) return 1;
    return Math.max(0, Math.min(inStock / ordered, 1));
  }
  function covBar(inStock, ordered, status, big) {
    var r = coverage(inStock, ordered);
    var w = r > 0 ? Math.max(r * 100, 3) : 0;
    return '<div class="track' + (big ? ' lg' : '') + '" aria-hidden="true"><div style="width:' + w.toFixed(0) + '%;background:' + (STOCK_BAR[status] || STOCK_BAR.Check) + '"></div></div>';
  }
  function reasonFor(s) {
    var bits = [];
    if (s.ordered != null && (s.stockStatus === 'Critical' || s.stockStatus === 'Low')) bits.push(fmtNum(s.inStock) + ' of ' + fmtNum(s.ordered) + ' ordered in stock');
    if (s.stockStatus === 'Check') bits.push('Stock count needs a check');
    if (s.contract && s.contract.status === 'Renewing soon') bits.push('Renewal in ' + s.contract.daysLeft + ' days');
    if (s.contract && s.contract.status === 'Expired') bits.push('Contract expired');
    if (!s.contract) bits.push('No contract on file');
    if (s.openTasks) bits.push(s.openTasks + ' open CM task' + (s.openTasks === 1 ? '' : 's'));
    return bits.slice(0, 2).join('. ') + (bits.length ? '.' : 'Looking good.');
  }

  /* ---------------------------------------------------------------- */
  /* Season mode                                                      */
  /* ---------------------------------------------------------------- */

  function season(d) {
    var m = d.getMonth();
    if (m === 7) return { label: 'Delivery season', title: 'Move-in deliveries are underway', body: 'Keep the Delivery Logs moving and watch stock coverage closely.', log: 'delivery' };
    if (m === 4) return { label: 'Spring collection', title: 'Spring collection is underway', body: 'This is the big pickup of the year. Keep the Collection Logs moving.', log: 'collection' };
    if (m === 11) return { label: 'Fall collection', title: 'Fall collection is underway', body: 'Fall rentals are being picked up. Keep the Collection Logs moving and lock in renewals.', log: 'collection' };
    if (m === 9 || m === 10) return { label: 'Off season', title: 'Off season, with fall collection ahead', body: 'Fall pickups start in December. Get Collection Logs ready, lock in renewals and restock before spring orders open.', log: 'collection' };
    if (m === 0) return { label: 'Off season', title: 'Spring term is starting', body: 'A quiet stretch: lock in renewals and restock before spring orders open.', log: 'cm' };
    if (m === 5 || m === 6) return { label: 'Pre-season', title: 'Get ready for move-in', body: 'Restock low schools and check contracts before deliveries start in August.', log: 'delivery' };
    if (m === 8) return { label: 'Fall term', title: 'Campuses are settled in', body: 'Stay on top of CM tasks while the fall term gets going.', log: 'cm' };
    return { label: 'Spring term', title: 'Keep campuses running smoothly', body: 'Stay on top of CM tasks and line up renewals before the spring collection in May.', log: 'cm' };
  }
  var LOG_NAMES = { cm: 'CM Log', delivery: 'Delivery Log', collection: 'Collection Log' };
  var LOG_FIELD = { cm: 'cmLogUrl', delivery: 'deliveryLogUrl', collection: 'collectionLogUrl' };

  function monthStrip(now) {
    var names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var off = [9, 10, 11, 0];
    var cells = names.map(function (n, i) {
      var dot = i === 7 ? '#80BC41' : (i === 4 || i === 11) ? '#F2B544' : 'transparent';
      var cls = 'month' + (off.indexOf(i) !== -1 ? ' off' : '') + (i === now.getMonth() ? ' now' : '');
      return '<button type="button" class="' + cls + (state.monthOpen === i ? ' open' : '') + '" data-month="' + i + '" aria-expanded="' + (state.monthOpen === i) + '"><div class="bar"><i class="dot" style="background:' + dot + '"></i></div><span>' + n + '</span></button>';
    }).join('');
    return '<div class="months"><div class="month-row" role="group" aria-label="Season calendar, today is in ' + names[now.getMonth()] + '. Pick a month for details.">' + cells + '</div>' +
      (state.monthOpen != null ? monthDetail(state.monthOpen) : '') +
      '<div class="legend"><span><i style="width:10px;height:10px;border-radius:3px;background:rgba(255,255,255,.28)"></i>Off season</span>' +
      '<span><i style="width:8px;height:8px;border-radius:50%;background:#80BC41"></i>Delivery</span>' +
      '<span><i style="width:8px;height:8px;border-radius:50%;background:#F2B544"></i>Collection</span>' +
      '<span><i style="width:10px;height:10px;border-radius:3px;border:2px solid #fff"></i>Today</span></div></div>';
  }

  /* ---------------------------------------------------------------- */
  /* Theme & toast                                                    */
  /* ---------------------------------------------------------------- */

  function isDark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
  function toggleTheme() {
    var dark = !isDark();
    if (dark) document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem('pangia_theme', dark ? 'dark' : 'light'); } catch (e) { /* private mode */ }
    var btn = $('[data-action="theme"]');
    if (btn) { btn.innerHTML = icon(dark ? 'sun' : 'moon'); btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode'); }
    if (state.mapObj) setMapTiles();
    themeJoke(dark);
  }

  var TO_LIGHT = ['Flashbang out! Shield your eyes.', 'AAH, MY EYES. Light mode activated.', 'Sunglasses recommended beyond this point.', 'You chose violence. Light mode is on.'];
  var TO_DARK = ['Ahh, so much better.', 'Welcome back to the dark side.', 'Your retinas thank you.'];
  var lastJoke = -1;
  function themeJoke(dark) {
    var list = dark ? TO_DARK : TO_LIGHT;
    var i = Math.floor(Math.random() * list.length);
    if (i === lastJoke) i = (i + 1) % list.length;
    lastJoke = i;
    if (!dark && !calmMotion()) {
      var f = document.createElement('div');
      f.className = 'flashbang';
      f.setAttribute('aria-hidden', 'true');
      document.body.appendChild(f);
      setTimeout(function () { f.remove(); }, 900);
    }
    toast(list[i]);
  }
  function toast(msg, isErr) {
    var root = $('#toast-root');
    var el = document.createElement('div');
    el.className = 'toast' + (isErr ? ' err' : '');
    // Hitchhiker's easter egg: every error ends calmly.
    el.textContent = isErr && !/don't panic/i.test(msg) ? String(msg).replace(/\s*$/, '') + " Don't Panic." : msg;
    root.appendChild(el);
    setTimeout(function () { el.remove(); }, isErr ? 6000 : 3200);
  }

  /* ---------------------------------------------------------------- */
  /* API & auth                                                       */
  /* ---------------------------------------------------------------- */

  function api(action, payload) {
    return fetch(CFG.API_URL, {
      method: 'POST',
      body: JSON.stringify({ action: action, idToken: state.token, payload: payload || {} })
    }).then(function (res) {
      if (!res.ok) throw new Error('Pangia could not be reached. Please try again.');
      return res.json().catch(function () {
        throw new Error('Pangia got an unexpected reply. Check that the Apps Script is deployed with access set to "Anyone".');
      });
    }).then(function (json) {
      if (json.ok) return json.data;
      var err = new Error(json.message || 'Something went wrong.');
      err.code = json.error;
      err.email = json.email;
      if (json.error === 'auth_expired') sessionExpired();
      throw err;
    });
  }

  function tokenValid(t) {
    try {
      var p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return p.exp * 1000 > Date.now() + 60000;
    } catch (e) { return false; }
  }

  function waitForGsi(cb, tries) {
    if (window.google && google.accounts && google.accounts.id) return cb();
    if ((tries || 0) > 100) return;
    setTimeout(function () { waitForGsi(cb, (tries || 0) + 1); }, 100);
  }

  // Supabase is switched on in config.js (USE_SUPABASE). Areas move over one at a time.
  function useDb() { return !!(window.PangiaDB && window.PangiaDB.enabled()); }

  var gsiReady = false;
  function initGsi() {
    if (useDb()) { PangiaDB.googleNonce().then(initGsiWith, function () { initGsiWith(null); }); return; }
    initGsiWith(null);
  }

  function initGsiWith(nonce) {
    var opts = {
      client_id: CFG.CLIENT_ID,
      callback: onCredential,
      auto_select: true,
      cancel_on_tap_outside: false,
      itp_support: true
    };
    if (nonce) opts.nonce = nonce;
    google.accounts.id.initialize(opts);
    gsiReady = true;
    if (!state.token) showGsiButton(true);
  }

  function showGsiButton(prompt) {
    if (!gsiReady) return;
    var holder = $('#gsi-btn');
    if (holder) {
      holder.innerHTML = '';
      google.accounts.id.renderButton(holder, { theme: isDark() ? 'filled_black' : 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 320 });
    }
    if (prompt) google.accounts.id.prompt();
  }

  function onCredential(resp) {
    if (!resp || !resp.credential) return;
    state.token = resp.credential;
    try { sessionStorage.setItem('pangia_token', resp.credential); } catch (e) { /* ignore */ }
    if (useDb()) {
      showSplash();
      PangiaDB.signIn(resp.credential).then(boot, function (err) { renderError(err.message); });
      return;
    }
    boot();
  }

  function sessionExpired() {
    state.token = null;
    try { sessionStorage.removeItem('pangia_token'); } catch (e) { /* ignore */ }
    renderSignIn('Your session timed out. Sign in again to keep going.');
  }

  function signOut() {
    state.token = null;
    state.data = null;
    state.schoolCache = {};
    try { sessionStorage.removeItem('pangia_token'); } catch (e) { /* ignore */ }
    if (gsiReady) google.accounts.id.disableAutoSelect();
    if (useDb()) PangiaDB.signOut();
    closePalette();
    renderSignIn();
    toast('So long, and thanks for all the fish.');
    dolphinLeap();
  }

  // A Babel fish swims past the search box when someone searches in Spanish.
  var babelShown = 0;
  function babelFish(q) {
    if (calmMotion() || Date.now() - babelShown < 20000) return;
    if (!/[\u00f1\u00bf\u00a1]|\b(hola|escuela|universidad|buscar|d[o\u00f3]nde|gracias|contrato|almac[e\u00e9]n)\b/i.test(q)) return;
    var box = $('.palette');
    if (!box) return;
    babelShown = Date.now();
    var f = document.createElement('div');
    f.className = 'babel';
    f.setAttribute('aria-hidden', 'true');
    f.title = 'Babel fish';
    f.innerHTML = '<svg width="30" height="16" viewBox="0 0 30 16"><path d="M2 8c4-6 12-7 18-3l6-4-1 7 1 7-6-4C14 15 6 14 2 8z" fill="#F5C542"/><circle cx="7" cy="7" r="1.1" fill="#054D80"/><path d="M12 5c1 2 1 4 0 6" stroke="#E0A42A" stroke-width="1" fill="none"/></svg>';
    box.appendChild(f);
    toast('A Babel fish swam by. Pangia still only speaks English, sorry.');
    setTimeout(function () { f.remove(); }, 2600);
  }

  function viewLost() {
    return '<section class="lost"><div class="petunias" aria-hidden="true"><svg width="120" height="120" viewBox="0 0 120 120">' +
      '<path d="M34 70h52l-6 30a6 6 0 0 1-6 5H46a6 6 0 0 1-6-5z" fill="#C8723C"/><rect x="30" y="64" width="60" height="9" rx="3" fill="#A85A2C"/>' +
      '<path d="M60 64V44M48 64l-6-14M72 64l6-14" stroke="#5FA02E" stroke-width="3" stroke-linecap="round"/>' +
      '<g fill="#B05CC8"><circle cx="60" cy="38" r="8"/><circle cx="40" cy="46" r="7"/><circle cx="80" cy="46" r="7"/></g>' +
      '<g fill="#F5E6FA"><circle cx="60" cy="38" r="2.6"/><circle cx="40" cy="46" r="2.3"/><circle cx="80" cy="46" r="2.3"/></g></svg></div>' +
      '<h1 class="h1" style="margin:0">Oh no, not again.</h1><p class="sub" style="margin:0">This page doesn\'t exist. The link may be old or mistyped.</p>' +
      '<a class="btn primary" href="#/">Back to home</a></section>';
  }

  function calmMotion() { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

  // A tiny dolphin leaps across the bottom of the screen once.
  function dolphinLeap() {
    if (calmMotion()) return;
    var d = document.createElement('div');
    d.className = 'dolphin';
    d.setAttribute('aria-hidden', 'true');
    d.innerHTML = '<svg width="46" height="30" viewBox="0 0 46 30"><path d="M3 20c6-9 16-13 27-11 4 1 8 3 10 6l4-1-2 4c-2 3-6 4-10 4-3 0-5-1-7-1l-3 5-1-5c-6-1-12-1-18-1z" fill="#1F6FB5"/><path d="M19 9l4-6 2 7z" fill="#1F6FB5"/><circle cx="36.5" cy="14.5" r="1.1" fill="#fff"/><path d="M8 21c7 1 14 2 22 1" stroke="#9CC9EE" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg>';
    document.body.appendChild(d);
    setTimeout(function () { d.remove(); }, 3200);
  }

  // A few tiny stars burst out around an element.
  function starBurst(el) {
    if (calmMotion() || !el) return;
    var r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    for (var i = 0; i < 8; i++) {
      var s = document.createElement('span');
      var a = i / 8 * Math.PI * 2 + Math.random() * .4, dist = 26 + Math.random() * 18;
      s.className = 'star42';
      s.setAttribute('aria-hidden', 'true');
      s.textContent = i % 3 ? '\u2726' : '\u2727';
      s.style.left = cx + 'px'; s.style.top = cy + 'px';
      s.style.setProperty('--dx', Math.cos(a) * dist + 'px'); s.style.setProperty('--dy', Math.sin(a) * dist + 'px');
      s.style.color = i % 2 ? '#80BC41' : '#F5C542';
      document.body.appendChild(s);
      (function (n) { setTimeout(function () { n.remove(); }, 1000); })(s);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Splash screen                                                    */
  /* ---------------------------------------------------------------- */

  var SPLASH_HTML = '<div class="splash" id="splash" role="status" aria-live="polite"><svg class="splash-mark" width="84" height="84" viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="10" fill="#054D80"/><path class="sp-ring" pathLength="100" d="M26.83 10.12A12 12 0 1 1 20.11 5.41" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><g class="sp-digits" fill="none" stroke="#fff" stroke-width="2.56" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(17 16.4) scale(.82) translate(-17.25 -16.65)"><path d="M14.7 11.2 9.6 18.7h6.6M14.7 11.2v10.9"/><path d="M18.6 14.1a3 3 0 0 1 6 0c0 2.9-6 4.9-6 8h6.3"/></g></g><path class="sp-wave" pathLength="100" d="M11.4 24.3c1.9.8 3.8.8 5.6 0s3.8-.8 5.6 0" fill="none" stroke="#80BC41" stroke-width="1.9" stroke-linecap="round"/><g class="sp-orbit"><circle cx="23.88" cy="7.17" r="2.2" fill="#80BC41"/></g></svg><div class="splash-name"><b>Pangia</b><small>by College Products</small></div><div class="splash-bar" aria-hidden="true"><i></i></div><div class="splash-msg" id="splash-msg">Waking up Pangia</div></div>';
  var SPLASH_MSGS = ['Waking up Pangia', 'Loading your schools', 'Checking stock and contracts', 'Finding the answer to everything'];
  var splashShownAt = Date.now();
  var splashTimer = null;

  function showSplash() {
    var el = $('#splash');
    if (!el) {
      document.body.insertAdjacentHTML('beforeend', SPLASH_HTML);
      el = $('#splash');
      splashShownAt = Date.now();
    }
    el.classList.remove('out');
    // 1 in 42 loads ends on a different line.
    if (Math.random() < 1 / 42) SPLASH_MSGS[SPLASH_MSGS.length - 1] = 'Computing the answer. ETA 7.5 million years';
    var i = 0;
    clearInterval(splashTimer);
    splashTimer = setInterval(function () {
      var msg = $('#splash-msg');
      if (!msg) return clearInterval(splashTimer);
      i = Math.min(i + 1, SPLASH_MSGS.length - 1);
      msg.classList.add('swap');
      setTimeout(function () { msg.textContent = SPLASH_MSGS[i]; msg.classList.remove('swap'); }, 180);
      if (i === SPLASH_MSGS.length - 1) clearInterval(splashTimer);
    }, 1400);
  }

  function hideSplash() {
    var el = $('#splash');
    if (!el || el.classList.contains('out')) return;
    var wait = Math.max(0, 1100 - (Date.now() - splashShownAt));
    setTimeout(function () {
      clearInterval(splashTimer);
      el.classList.add('out');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 450);
    }, wait);
  }

  function boot() {
    if (useDb()) return bootFromDb();
    showSplash();
    api('bootstrap').then(withDb).then(function (d) {
      state.data = d;
      state.schoolCache = {};
      renderRoute();
    }).catch(function (err) {
      if (err.code === 'not_authorized') renderNoAccess(err.email);
      else if (err.code !== 'auth_expired') renderError(err.message);
    });
  }

  // What the Google sign-in token says about the person, or {} without one.
  function tokenClaims() {
    try { return state.token ? JSON.parse(decodeURIComponent(escape(atob(state.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))) : {}; } catch (e) { return {}; }
  }

  // Start-up data: from Supabase when it's on, else from Apps Script.
  function startData(action) {
    if (!useDb()) return api(action || 'bootstrap').then(withDb);
    return PangiaDB.startFromDb(tokenClaims().picture || '').then(withDb);
  }

  // Signs out of Google and Supabase without the goodbye toast.
  function signOutQuiet() {
    state.token = null;
    state.data = null;
    state.schoolCache = {};
    try { sessionStorage.removeItem('pangia_token'); } catch (e) { /* ignore */ }
    if (gsiReady) google.accounts.id.disableAutoSelect();
    PangiaDB.signOut();
  }

  // Supabase start, for a Google sign-in or an email link. No Apps Script call.
  function bootFromDb() {
    showSplash();
    try { if (/[?&]code=/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* ignore */ }
    var check = Promise.resolve();
    if (state.token) {
      // The Google sign-in and the database sign-in must be the same person.
      check = PangiaDB.sessionEmail().then(function (em) {
        if (em && em === String(tokenClaims().email || '').toLowerCase()) return;
        var mm = new Error('mismatch'); mm.code = 'session_mismatch'; throw mm;
      });
    }
    check.then(function () { return startData(); }).then(function (d) {
      state.data = d;
      state.schoolCache = {};
      renderRoute();
    }).catch(function (err) {
      if (err.code === 'session_mismatch') { signOutQuiet(); renderSignIn('You were signed in as two different people. Please sign in again.'); }
      else if (err.code === 'not_authorized') { signOutQuiet(); renderNoAccess(err.email); }
      else renderError(err.message);
    });
  }

  // Everything that comes from Supabase when it is switched on, layered over the Apps Script data.
  function withDb(data) {
    return withDbContacts(data).then(withDbContracts).then(withDbRegistered).then(withDbLocations).then(withDbStorage).then(withDbLogs).then(withDbStock).then(withDbTrends).then(withDbAssets).then(withDbActivity).then(withDbTodo);
  }

  // Contacts come from Supabase when it is switched on. If that fails, the Apps Script list stays.
  function withDbContacts(data) {
    if (!useDb()) return Promise.resolve(data);
    var caps = data.caps || [];
    var mgr = data.user && data.user.role === 'Manager';
    var names = (data.schools || []).map(function (s) { return s.name; });
    return PangiaDB.loadContacts(names, { edit: mgr || caps.indexOf('contacts.edit') !== -1, review: mgr || caps.indexOf('contacts.review') !== -1 })
      .then(function (list) { data.contacts = list; return data; }, function (err) {
        console.warn('Supabase contacts failed', err.detail || err);
        toast('Contacts could not load from Supabase, so these are from Google Sheets.', true);
        return data;
      });
  }

  // Same scoring as health_() in Code.gs: contract 40 + stock coverage 40 + open CM tasks 20.
  function healthOf(s) {
    var cs = s.contract ? s.contract.status : null;
    var cp = cs === 'Active' ? 40 : cs === 'Renewing soon' ? 28 : cs === 'Pending' ? 24 : cs === 'Expired' ? 0 : 20;
    var sp = 20;
    if (s.ordered && s.inStock != null) sp = Math.round(Math.min(s.inStock / s.ordered, 1) * 40);
    else if (s.ordered === 0 && s.inStock != null) sp = 40;
    var tp = Math.max(0, 20 - (s.openTasks || 0) * 3);
    return { score: cp + sp + tp, contract: cp, stock: sp, tasks: tp };
  }

  // Contracts come from Supabase when it is switched on. School Admins don't see contracts.
  function withDbContracts(data) {
    if (!useDb() || !data || !data.user || data.user.role === 'School Admin') return Promise.resolve(data);
    data.schools = (data.schools || []).filter(function (s) { return !s.fromDb; });
    var names = data.schools.map(function (s) { return s.name; });
    var mgr = data.user.role === 'Manager';
    var caps = data.caps || [];
    var has = function (c) { return mgr || caps.indexOf(c) !== -1; };
    function shape(c) {
      if (!c) return null;
      var o = { status: c.status, daysLeft: c.daysLeft, end: c.end, type: c.type };
      if (has('contract.dates')) { o.start = c.start; o.renewed = c.renewed || ''; }
      if (has('contract.docs')) { o.pdf = c.pdf; o.note = c.note; }
      if (mgr) o.school = c.school;
      return o;
    }
    return PangiaDB.loadContracts(names).then(function (ct) {
      data.schools.forEach(function (s) {
        s.contract = shape(ct.current[s.name]);
        if (s.health) s.health = healthOf(s);
      });
      // Schools with a contract in Supabase but not in the Apps Script directory yet (for example a new lease).
      if (data.user.role !== 'Campus Manager') {
        ct.dbOnly.forEach(function (name) {
          if (!ct.current[name]) return;
          var s = { name: name, key: norm(name), contractOnly: true, fromDb: true, cmLogUrl: '', deliveryLogUrl: '', collectionLogUrl: '',
            openTasks: null, products: [], ordered: null, inStock: null, stockStatus: null, contract: shape(ct.current[name]) };
          s.health = healthOf(s);
          data.schools.push(s);
        });
        data.schools.sort(function (a, b) { return a.name.localeCompare(b.name); });
      }
      state.dbContracts = ct;
      return data;
    }, function (err) {
      console.warn('Supabase contracts failed', err.detail || err);
      toast('Contracts could not load from Supabase, so these are from Google Sheets.', true);
      return data;
    });
  }

  // A School Admin's home shows their school's registered info and its history.
  function withDbRegistered(data) {
    if (!useDb() || !data || !data.user || data.user.role !== 'School Admin' || !data.schools || !data.schools[0]) return Promise.resolve(data);
    return PangiaDB.loadRegistered(data.schools[0].name).then(function (r) {
      data.registered = r.registered;
      data.history = r.history;
      return data;
    }, function (err) {
      console.warn('Supabase registered info failed', err.detail || err);
      toast('Registered info could not load from Supabase, so this is from Google Sheets.', true);
      return data;
    });
  }

  // Map pins come from Supabase. The database only returns schools this person can see.
  function withDbLocations(data) {
    if (!useDb() || !data || !data.locations) return Promise.resolve(data);
    var names = (data.schools || []).filter(function (s) { return !s.fromDb; }).map(function (s) { return s.name; });
    var inPangia = {};
    names.forEach(function (n) { inPangia[norm(n)] = true; });
    (data.locations || []).forEach(function (l) { if (l.inPangia) inPangia[norm(l.school)] = true; });
    return PangiaDB.loadLocations(names).then(function (locs) {
      data.locations = locs.map(function (l) { l.inPangia = !!inPangia[norm(l.school)]; return l; });
      return data;
    }, function (err) {
      console.warn('Supabase locations failed', err.detail || err);
      toast('Map pins could not load from Supabase, so these are from Google Sheets.', true);
      return data;
    });
  }

  // Storage locations come from Supabase. The database leaves out rates and codes a role may not see.
  function dbStorageCaps() { return isManager() ? 'all' : (state.data && state.data.caps) || []; }
  function dbAppNames() { return ((state.data && state.data.schools) || []).filter(function (s) { return !s.fromDb; }).map(function (s) { return s.name; }); }
  function withDbStorage(data) {
    if (!useDb() || !data || !data.storage) return Promise.resolve(data);
    var names = (data.schools || []).filter(function (s) { return !s.fromDb; }).map(function (s) { return s.name; });
    var caps = data.user && data.user.role === 'Manager' ? 'all' : data.caps || [];
    return PangiaDB.loadStorage(names, caps).then(function (list) {
      data.storage = list;
      return data;
    }, function (err) {
      console.warn('Supabase storage failed', err.detail || err);
      toast('Storage could not load from Supabase, so this is from Google Sheets.', true);
      return data;
    });
  }

  // Log links and open CM tasks, sent to Supabase by Apps Script every 15 minutes. The logs stay in Google Sheets.
  // Until the first sync arrives, the Apps Script values stay.
  function withDbLogs(data) {
    if (!useDb() || !data || !data.schools) return Promise.resolve(data);
    return PangiaDB.loadSchoolLogs(data.schools.map(function (s) { return s.name; })).then(function (map) {
      var byKey = {};
      Object.keys(map).forEach(function (k) { byKey[schoolKey(k)] = map[k]; });
      data.schools.forEach(function (s) {
        var e = byKey[schoolKey(s.name)];
        if (!e) return;
        s.cmLogUrl = e.cmLogUrl;
        s.deliveryLogUrl = e.deliveryLogUrl;
        s.collectionLogUrl = e.collectionLogUrl;
        s.openTasks = e.cmLogUrl ? e.openTasks : null;
        s.health = healthOf(s);
      });
      return data;
    }, function (err) {
      console.warn('Supabase log links failed', err.detail || err);
      return data;
    });
  }

  // Rental stock at each school (ordered and in stock per product), read from WooCommerce by Supabase.
  // Every role but School Admin. The database limits rows to schools the person can see.
  function withDbStock(data) {
    if (!useDb() || !data || !data.schools) return Promise.resolve(data);
    var mayRead = data.user && data.user.role !== 'School Admin';
    if (!mayRead) return Promise.resolve(data);
    return PangiaDB.schoolStock(data.schools.map(function (s) { return s.name; })).then(function (map) {
      var byKey = {};
      Object.keys(map).forEach(function (k) { byKey[schoolKey(k)] = map[k]; });
      data.schools.forEach(function (s) {
        var e = byKey[schoolKey(s.name)];
        s.products = e ? e.products : [];
        s.ordered = e ? e.ordered : null;
        s.inStock = e ? e.inStock : null;
        s.stockStatus = e ? e.stockStatus : null;
        // Health uses the new stock. Open CM tasks still come from the CM Log files.
        s.health = healthOf(s);
      });
      refreshCriticalTodo(data);
      return data;
    }, function (err) {
      console.warn('Supabase school stock failed', err.detail || err);
      return data;
    });
  }

  // The to-do strip's "critical stock" line, counted from the Supabase stock.
  function refreshCriticalTodo(data) {
    if (!data.todo) return;
    var crit = data.schools.filter(function (s) { return s.stockStatus === 'Critical'; }).length;
    var i = data.todo.findIndex(function (t) { return t.href === '#/inventory?tab=rental'; });
    if (i === -1) {
      if (!crit) return;
      data.todo.push({ tone: 'bad', count: crit, label: '', href: '#/inventory?tab=rental' });
      i = data.todo.length - 1;
    }
    if (!crit) { data.todo.splice(i, 1); return; }
    data.todo[i].count = crit;
    data.todo[i].label = crit === 1 ? 'school at critical stock' : 'schools at critical stock';
  }

  // Home's to-do strip, built from Supabase (todoFor_ in Code.gs). Each part that fails is just left out.
  function withDbTodo(data) {
    if (!useDb() || !data || !data.todo || !data.user) return Promise.resolve(data);
    var mgr = data.user.role === 'Manager', caps = data.caps || [];
    var has = function (c) { return mgr || caps.indexOf(c) !== -1; };
    var t = [];
    var add = function (tone, n, one, many, href) { if (n) t.push({ tone: tone, count: n, label: n === 1 ? one : many, href: href }); };
    if (has('contract.dates')) {
      add('bad', data.schools.filter(function (s) { return s.contract && s.contract.daysLeft != null && s.contract.daysLeft <= 30 && s.contract.daysLeft >= 0; }).length,
        'contract ends within 30 days', 'contracts end within 30 days', '#/contracts');
    }
    if (has('logs') || has('inventory')) add('bad', data.schools.filter(function (s) { return s.stockStatus === 'Critical'; }).length, 'school at critical stock', 'schools at critical stock', '#/inventory?tab=rental');
    if (has('contacts.review')) add('warn', (data.contacts || []).filter(function (c) { return c.review && c.status === 'Active'; }).length, 'contact to review', 'contacts to review', '#/contacts?filter=review');
    var names = data.schools.filter(function (s) { return !s.fromDb; }).map(function (s) { return s.name; });
    var work = [];
    var fin = [], wh = [];
    if (has('finance')) work.push(PangiaDB.financeTodo(names).then(function (x) { fin = x; }, function (err) { console.warn('Finance to-do failed', err.detail || err); }));
    if (has('inventory.edit')) {
      work.push(PangiaDB.loadInventory(names).then(function (v) {
        var n = v.locations.filter(function (l) { return l.kind === 'warehouse' && !l.last; }).length;
        if (n) wh.push({ tone: 'mute', count: n, label: n === 1 ? 'warehouse without a starting count' : 'warehouses without a starting count', href: '#/inventory' });
      }, function (err) { console.warn('Inventory to-do failed', err.detail || err); }));
    }
    return Promise.all(work).then(function () { data.todo = t.concat(fin, wh); return data; });
  }

  // Home sparklines from Supabase. When a Manager opens Pangia, today's row is saved first.
  function withDbTrends(data) {
    if (!useDb() || !data || !data.user) return Promise.resolve(data);
    var mgr = data.user.role === 'Manager';
    if (!mgr && (data.caps || []).indexOf('directory') === -1) return Promise.resolve(data);
    var save = Promise.resolve();
    if (mgr) {
      var s = data.schools || [];
      var scored = s.filter(function (x) { return x.health; });
      save = PangiaDB.saveDailyStats({
        schools: s.length,
        health: scored.length ? Math.round(scored.reduce(function (a, x) { return a + x.health.score; }, 0) / scored.length) : null,
        critical: s.filter(function (x) { return x.stockStatus === 'Critical'; }).length,
        inStock: s.reduce(function (a, x) { return a + (x.inStock || 0); }, 0),
        ordered: s.reduce(function (a, x) { return a + (x.ordered || 0); }, 0),
        renewals: s.filter(function (x) { return x.contract && x.contract.status === 'Renewing soon'; }).length
      }).catch(function (err) { console.warn('Daily stats save failed', err.detail || err); });
    }
    return save.then(function () { return PangiaDB.loadTrends(); }).then(function (t) {
      data.trends = t;
      return data;
    }, function (err) {
      console.warn('Supabase trends failed', err.detail || err);
      return data;
    });
  }

  // Home's activity feed from Supabase. The database only returns rows this person may see.
  function withDbActivity(data) {
    if (!useDb() || !data || !data.user) return Promise.resolve(data);
    return PangiaDB.loadActivity(dbAppNames(), null, 12).then(function (list) { data.activity = list; return data; }, function (err) {
      console.warn('Supabase activity failed', err.detail || err);
      return data;
    });
  }

  // The log links still come from the Apps Script school list, so the onboarding "logs" tick reads them here.
  function obLogsOk(name) {
    var s = ((state.data || {}).schools || []).filter(function (x) { return norm(x.name) === norm(name); })[0];
    return !!(s && s[LOG_FIELD.cm] && s[LOG_FIELD.delivery] && s[LOG_FIELD.collection]);
  }

  // Asset Library files from Supabase, for roles that can open it.
  function withDbAssets(data) {
    if (!useDb() || !data || !data.user) return Promise.resolve(data);
    if (data.user.role !== 'Manager' && (data.caps || []).indexOf('assets') === -1) return Promise.resolve(data);
    return PangiaDB.loadAssets().then(function (list) { data.assets = list; return data; }, function (err) {
      console.warn('Supabase assets failed', err.detail || err);
      return data;
    });
  }

  // Puts the Supabase contract records into a school page's data.
  function applyDbSchool(name, res) {
    var s = (state.data.schools || []).filter(function (x) { return x.name === name; })[0];
    if (s && res.school) { res.school.contract = s.contract; if (s.health) res.school.health = s.health; }
    if (state.dbContracts && can('contract.docs')) {
      res.contracts = state.dbContracts.periods[name] || [];
      res.docs = state.dbContracts.docs[name] || [];
      res.contractHistory = [];
    }
  }

  /* ---------------------------------------------------------------- */
  /* Full-screen states                                               */
  /* ---------------------------------------------------------------- */

  function renderSignIn(note) {
    $('#app').innerHTML =
      '<div class="signin">' +
      '<section class="left" aria-label="About Pangia">' +
      '<div class="row" style="gap:12px">' + logo(40, true) + '<span style="font-family:var(--display);font-weight:800;font-size:24px">Pangia</span></div>' +
      '<div style="display:flex;flex-direction:column;gap:20px;max-width:520px">' +
      '<span class="season-tag">College Products · internal</span>' +
      '<h1>One for all.</h1>' +
      '<p>Fewer "hey, do you have that sheet?" messages.</p></div>' +
      '<div class="roles"><span><i></i>Managers</span><span><i></i>Campus Managers</span><span><i></i>School Admins</span></div>' +
      '</section>' +
      '<section class="right" aria-label="Sign in"><div class="signcard">' +
      '<div style="display:flex;flex-direction:column;gap:8px"><h2>Sign in to Pangia</h2>' +
      '<p class="sub">Use the Google account College Products has on file for you. We\'ll open the right view for your role.</p></div>' +
      (note ? '<div class="badge b-warn" style="white-space:normal;justify-content:center">' + esc(note) + '</div>' : '') +
      '<div id="gsi-btn"><span class="small muted">Loading Google Sign-In...</span></div>' +
      (useDb() ? '<form class="form" id="link-form" novalidate style="gap:8px"><div class="field"><label for="link-email">School staff: get a sign-in link by email</label>' +
        '<input id="link-email" name="email" type="email" autocomplete="email" maxlength="200" placeholder="you@school.edu"></div>' +
        '<button type="submit" class="btn">' + icon('mail', 16, 2) + 'Email me a link</button></form>' : '') +
      '<div class="note">' + icon('lock') + '<span>You\'ll only see the schools assigned to you. School Admins can update their school\'s registered information.</span></div>' +
      '</div></section></div>';
    showGsiButton(true);
    hideSplash();
  }

  function renderLoading() {
    $('#app').innerHTML = '<div class="shell"><aside class="side"><a class="brand" href="#/">' + logo() + '<span><b>Pangia</b><small>by College Products</small></span></a>' +
      '<div class="skel" style="height:260px"></div></aside><div class="main"><div class="view">' +
      '<div class="skel" style="height:60px;max-width:420px"></div><div class="skel" style="height:190px"></div>' +
      '<div class="kpis"><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div></div>' +
      '<div class="skel" style="height:320px"></div></div></div></div>';
  }

  function renderNoAccess(email) {
    $('#app').innerHTML = '<div class="center"><div class="statecard">' + logo(48) +
      '<h1 class="h1">You don\'t have access yet</h1>' +
      '<p class="sub">This Google account isn\'t set up in Pangia. Ask your College Products contact to add it.</p>' +
      (email ? '<code>' + esc(email) + '</code>' : '') +
      '<button type="button" class="btn" data-action="signout">' + icon('logout') + 'Use a different account</button></div></div>';
    hideSplash();
  }

  function renderError(msg) {
    $('#app').innerHTML = '<div class="center"><div class="statecard">' + logo(48) +
      '<h1 class="h1">Pangia couldn\'t load</h1><p class="sub">' + esc(msg) + '</p>' +
      '<div class="row" style="justify-content:center"><button type="button" class="btn primary" data-action="retry">Try again</button>' +
      '<button type="button" class="btn" data-action="signout">Sign out</button></div></div></div>';
    hideSplash();
  }

  function renderSetupNeeded() {
    $('#app').innerHTML = '<div class="center"><div class="statecard">' + logo(48) +
      '<h1 class="h1">Almost ready</h1><p class="sub">Add the Apps Script web app URL to <b>config.js</b> to connect Pangia.</p></div></div>';
    hideSplash();
  }

  /* ---------------------------------------------------------------- */
  /* Shell                                                            */
  /* ---------------------------------------------------------------- */

  function navLink(href, ico, label, active, extra) {
    return '<a href="' + href + '"' + (active ? ' class="active" aria-current="page"' : '') + '>' + icon(ico) + '<span class="grow">' + esc(label) + '</span>' + (extra || '') + '</a>';
  }
  function extLink(url, ico, label) {
    var u = safeUrl(url);
    if (!u) return '<a href="#" aria-disabled="true" style="opacity:.5" data-action="no-log">' + icon(ico) + '<span class="grow">' + esc(label) + '</span></a>';
    return '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + icon(ico) + '<span class="grow">' + esc(label) + '</span>' + icon('ext', 14) + '</a>';
  }

  function renderShell(route, inner) {
    var d = state.data;
    var u = d.user;
    var r = route.name;
    var nav = '';
    var invLink = (can('inventory') ? navLink('#/inventory', 'layers', 'Inventory', r === 'inventory') : '') + (isSuperAdmin() ? navLink('#/season', 'spark', 'Season board', r === 'season') : '');
    var logNav = '<span class="nav-label">Logs</span>' +
      navLink('#/logs/cm', 'cm', 'CM Logs', route.type === 'cm', u.role === 'Campus Manager' && d.schools.reduce(function (a, s) { return a + (s.openTasks || 0); }, 0) ? '<span class="count">' + d.schools.reduce(function (a, s) { return a + (s.openTasks || 0); }, 0) + '</span>' : '') +
      navLink('#/logs/delivery', 'delivery', 'Delivery Logs', route.type === 'delivery') +
      navLink('#/logs/collection', 'collection', 'Collection Logs', route.type === 'collection');
    var appNav = (d.apps || []).length ? '<span class="nav-label">Apps</span>' + d.apps.map(function (a) { return extLink(a.url, a.icon || 'ext', a.name); }).join('') : '';
    if (u.role === 'Manager' || isTeam()) {
      var renewCount = d.schools.filter(function (s) { return s.contract && s.contract.status === 'Renewing soon'; }).length;
      var reviewCount = can('contacts.review') ? (d.contacts || []).filter(function (ct) { return ct.review && ct.status === 'Active'; }).length : 0;
      nav = navLink('#/', 'home', 'Home', r === 'home') +
        '<span class="nav-label">Directory</span>' +
        navLink('#/schools', 'school', 'Schools', r === 'schools' || r === 'school') +
        (canMessage() ? navLink('#/messages', 'mail', 'Messages', r === 'messages') : '') +
        (can('onboarding') ? navLink('#/onboarding', 'clip', 'Onboarding', r === 'onboarding') : '') +
        (can('contacts') ? navLink('#/contacts', 'users', 'Contacts', r === 'contacts', reviewCount ? '<span class="count">' + reviewCount + '</span>' : '') : '') +
        (can('contract.docs') ? navLink('#/contracts', 'file', 'Contracts', r === 'contracts', renewCount ? '<span class="count">' + renewCount + '</span>' : '') : '') +
        (can('map') ? navLink('#/map', 'map', 'Map', r === 'map') : '') +
        (can('assets') ? navLink('#/assets', 'library', 'Asset Library', r === 'assets') : '') +
        invLink +
        (can('finance') ? '<span class="nav-label">Finance</span>' + navLink('#/finance', 'dollar', 'Invoices and tax', r === 'finance') : '') +
        (can('logs') ? logNav : '') + appNav +
        (useDb() && u.role === 'Manager' ? '<span class="nav-label">Admin</span>' + navLink('#/users-roles', 'users', 'Users and Roles', r === 'team') + (isSuperAdmin() ? navLink('#/activity', 'spark', 'App activity', r === 'activity') : '') : '');
    } else if (u.role === 'Campus Manager') {
      var openCm = d.schools.reduce(function (n, s) { return n + (s.openTasks || 0); }, 0);
      nav = (cmHomeOn() ? navLink('#/', 'home', 'Home', r === 'home') +
          navLink('#/tasks', 'clip', 'Tasks', r === 'tasks', '<span class="count" data-cm-count="tasks" title="Open CM tasks" hidden></span>') +
          navLink('#/pickups', 'collection', 'Pickups', r === 'pickups') +
          navLink('#/messages', 'mail', 'Messages', r === 'messages', '<span class="count" data-cm-count="messages" title="New reply" hidden></span>') +
          (cmSchool() ? navLink(schoolHref(cmSchool()), 'school', 'School details', r === 'school') : '')
        : navLink('#/', 'school', 'My schools', r === 'home' || r === 'school', openCm ? '<span class="count" title="Open CM tasks">' + openCm + '</span>' : '') +
          (canMessage() ? navLink('#/messages', 'mail', 'Messages', r === 'messages') : '')) +
        (can('contacts') ? navLink('#/contacts', 'users', 'Contacts', r === 'contacts') : '') +
        (can('map') ? navLink('#/map', 'map', 'Map', r === 'map') : '') +
        (can('assets') ? navLink('#/assets', 'library', 'Asset Library', r === 'assets') : '') +
        appNav;
    } else {
      nav = navLink('#/', 'pencil', 'My school', r === 'home') +
        appNav;
    }

    var pic = safeUrl(u.picture);
    var scopeNote = u.role === 'Manager' ? 'Manager' : u.role + (d.schools.length > 1 ? ' · ' + d.schools.length + ' schools' : '');
    var dark = isDark();

    $('#app').innerHTML =
      '<div class="shell' + (cmHomeOn() ? ' cm-shell' : '') + '">' + (cmHomeOn() ? cmTop() : '') +
      '<aside class="side"><a class="brand" href="#/">' + logo() + '<span><b>Pangia' + towel() + '</b><small>by College Products</small></span></a>' +
      '<nav class="nav" aria-label="Main">' + nav + '</nav>' +
      '<div class="me"><div class="avatar">' + (pic ? '<img src="' + esc(pic) + '" alt="" referrerpolicy="no-referrer">' : esc(initials(u.name))) + '</div>' +
      '<div class="who"><b>' + esc(u.name) + '</b><span>' + esc(scopeNote) + '</span></div>' +
      '<button type="button" class="iconbtn" style="width:36px;height:36px;border:0" data-action="signout" aria-label="Sign out">' + icon('logout', 16) + '</button></div>' +
      '</aside>' +
      '<div class="main">' +
      '<div class="topbar">' +
      '<button type="button" class="searchbtn" data-action="palette">' + icon('search') + '<span>Search schools, people, products, logs</span><kbd>Ctrl K</kbd></button>' +
      '<div class="top-actions">' +
      (u.role === 'Manager' ? '<button type="button" class="iconbtn" data-action="refresh" aria-label="Refresh the directory" title="Refresh the directory">' + icon('refresh') + '</button>' : '') +
      '<button type="button" class="iconbtn" data-action="theme" aria-label="' + (dark ? 'Switch to light mode' : 'Switch to dark mode') + '">' + icon(dark ? 'sun' : 'moon') + '</button>' +
      '</div></div>' +
      '<main class="view" id="view">' + inner + '</main>' +
      '</div>' + (cmHomeOn() ? cmBar(r) : '') + '</div>';
  }

  /* ---------------------------------------------------------------- */
  /* Router                                                           */
  /* ---------------------------------------------------------------- */

  function parseRoute() {
    var h = location.hash.replace(/^#\/?/, '');
    var qIndex = h.indexOf('?');
    var query = {};
    if (qIndex !== -1) {
      h.slice(qIndex + 1).split('&').forEach(function (kv) {
        var p = kv.split('=');
        if (p[0]) query[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
      });
      h = h.slice(0, qIndex);
    }
    var parts = h.split('/');
    if (parts[0] && ['school', 'logs', 'schools', 'contracts', 'contacts', 'map', 'assets', 'finance', 'inventory', 'season', 'onboarding', 'users-roles', 'messages', 'activity', 'tasks', 'pickups', 'more'].indexOf(parts[0]) === -1) return { name: 'lost', query: query };
    if (parts[0] === 'school' && parts[1]) return { name: 'school', school: decodeURIComponent(parts.slice(1).join('/')), query: query };
    if (parts[0] === 'logs' && LOG_NAMES[parts[1]] && !noSheets()) return { name: 'logs', type: parts[1], query: query };
    if (parts[0] === 'schools' && can('directory')) return { name: 'schools', query: query };
    if (parts[0] === 'contracts' && can('contract.docs')) return { name: 'contracts', query: query };
    if (parts[0] === 'contacts' && can('contacts')) return { name: 'contacts', query: query };
    if (parts[0] === 'map' && can('map')) return { name: 'map', query: query };
    if (parts[0] === 'assets' && can('assets')) return { name: 'assets', query: query };
    if (parts[0] === 'finance' && can('finance')) return { name: 'finance', query: query };
    if (parts[0] === 'inventory' && can('inventory')) return { name: 'inventory', query: query };
    if (parts[0] === 'onboarding' && can('onboarding')) return { name: 'onboarding', query: query };
    if (parts[0] === 'users-roles' && useDb() && isManager()) return { name: 'team', query: query };
    if (parts[0] === 'activity' && useDb() && isSuperAdmin()) return { name: 'activity', query: query };
    if (parts[0] === 'messages' && canMessage()) return { name: 'messages', school: parts[1] ? decodeURIComponent(parts.slice(1).join('/')) : '', query: query };
    if (cmHomeOn() && ['tasks', 'pickups', 'more'].indexOf(parts[0]) !== -1) return { name: parts[0], query: query };
    if (parts[0] === 'season' && isSuperAdmin()) return { name: 'season', query: query };
    return { name: 'home', query: query };
  }

  function renderRoute(isRefresh) {
    if (!state.data) return;
    closePalette();
    closeModal();
    destroyMap();
    if (state.homeMap) { try { state.homeMap.remove(); } catch (e) { /* gone */ } state.homeMap = null; }
    var route = parseRoute();
    var r = role();
    var html;
    if (route.name === 'school' && r !== 'School Admin') html = viewSchoolShell(route.school);
    else if (route.name === 'schools') html = viewSchools();
    else if (route.name === 'contracts') html = viewContracts();
    else if (route.name === 'contacts') {
      if (route.query.school != null) { state.contactSchool = route.query.school; state.contactFilter = 'all'; }
      if (route.query.filter) state.contactFilter = route.query.filter;
      html = viewContacts();
    }
    else if (route.name === 'logs' && can('logs')) html = viewLogs(route.type);
    else if (route.name === 'map') html = viewMap(route.query);
    else if (route.name === 'assets') html = viewAssets(route.query);
    else if (route.name === 'finance') html = viewFinance(route.query);
    else if (route.name === 'inventory') html = viewInventory(route.query);
    else if (route.name === 'lost') html = viewLost();
    else if (route.name === 'season') html = viewSeason(route.query);
    else if (route.name === 'onboarding') html = viewOnboarding();
    else if (route.name === 'team') html = viewTeam();
    else if (route.name === 'activity') html = viewActivity();
    else if (route.name === 'messages') html = viewMessages(route.school, msgChannel(route));
    else if (r === 'Manager') html = viewManagerHome();
    else if (isTeam()) html = viewTeamHome();
    else if (cmHomeOn()) html = viewCm(route.name);
    else if (r === 'Campus Manager') html = viewCampusHome();
    else html = viewAdminHome();
    renderShell(route, html);
    hideSplash();
    window.scrollTo(0, 0);
    if (route.name === 'home' && (r === 'Manager' || isTeam())) {
      if (r === 'Manager') initHomeMap();
      if (!isRefresh) countUp($('#app'));
      startAutoRefresh();
    }
    if (useDb()) { applySchoolTheme(); fillLogos(); }
    if (route.name === 'school' && r !== 'School Admin') loadSchool(route.school);
    if (route.name === 'map') initMap(route.query);
    // "Add contract" links from a school open the form once, with that school filled in.
    if (route.name === 'contracts' && route.query.school != null && isManager()) { history.replaceState(null, '', '#/contracts'); openContractModal(route.query.school); }
    if (route.name === 'season') { loadSeason(); startSeasonRefresh(); }
    if (route.name === 'onboarding') loadOnboarding();
    if (route.name === 'team') loadTeamPage();
    if (route.name === 'activity') loadActivityPage();
    if (route.name === 'messages') loadMessagesPage(route.school, msgChannel(route));
    if (route.name === 'home' && r === 'School Admin' && useDb()) loadPortal();
    if (cmHomeOn()) loadCm();
    trackView(route);
    maybeWelcome();
    if (route.name === 'inventory') loadInventory(true).then(paintInventory).catch(function (err) { if (err.code !== 'auth_expired') { var b = $('#inv-body'); if (b) b.innerHTML = '<div class="empty">' + esc(err.message) + '</div>'; } });
    if (route.name === 'finance') loadFinance(true).then(paintFinance).catch(function (err) { if (err.code !== 'auth_expired') { var b = $('#fin-body'); if (b) b.innerHTML = '<div class="empty">' + esc(err.message) + '</div>'; } });
  }


  /* ---------------------------------------------------------------- */
  /* First visit: a welcome screen, then a short guided tour          */
  /* ---------------------------------------------------------------- */

  function welcomeKey() { return 'pangia_welcomed_' + (state.data ? state.data.user.email : ''); }

  // Shown once per person on this browser, over the first page while it loads behind it.
  function maybeWelcome() {
    if (state.welcomeChecked || !state.data) return;
    state.welcomeChecked = true;
    var seen = false;
    try { seen = !!localStorage.getItem(welcomeKey()); } catch (e) { seen = true; }
    if (!seen) showWelcome();
  }

  // The school's name in its own color, lightened until it reads clearly on the welcome screen's dark blue.
  function schoolGlow(name) {
    var b = schoolBrand(name), c = b && b.accent && readableAccent(b.accent);
    if (!c) return '<b class="welcome-school">' + esc(name) + '</b>';
    for (var i = 0; i < 40 && contrastOf(c, '#072B48') < 5; i++) c = shadeHex(c, 1.08);
    return '<b class="welcome-school" style="--glow:' + c + '">' + esc(name) + '</b>';
  }

  function welcomeLine() {
    var r = role(), s = state.data.schools[0];
    if (r === 'School Admin') return 'It\'s a pleasure to be working with you' + (s ? ' and everyone at ' + schoolGlow(s.name) : '') + '. Everything about your partnership with College Products now lives in one place.';
    if (r === 'Campus Manager') return 'It\'s a pleasure to have you on the team. Your schools, tasks and pickups now live in one place.';
    return 'It\'s a pleasure to be building this with you. Every school, contract and order now lives in one place.';
  }

  function showWelcome() {
    if ($('#welcome')) return;
    var name = firstName(state.data.user.name);
    document.body.insertAdjacentHTML('beforeend',
      '<div class="welcome" id="welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-h">' +
      '<div class="welcome-in">' +
      '<svg class="welcome-mark" width="64" height="64" viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="10" fill="#054D80"/><path d="M26.83 10.12A12 12 0 1 1 20.11 5.41" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><circle cx="23.88" cy="7.17" r="2.2" fill="#80BC41"/><g transform="translate(17 16.4) scale(.82) translate(-17.25 -16.65)" fill="none" stroke="#fff" stroke-width="2.56" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 11.2 9.6 18.7h6.6M14.7 11.2v10.9"/><path d="M18.6 14.1a3 3 0 0 1 6 0c0 2.9-6 4.9-6 8h6.3"/></g><path d="M11.4 24.3c1.9.8 3.8.8 5.6 0s3.8-.8 5.6 0" fill="none" stroke="#80BC41" stroke-width="1.9" stroke-linecap="round"/></svg>' +
      (name ? '<span class="welcome-hi">Hi ' + esc(name) + ',</span>' : '') +
      '<h1 id="welcome-h" class="welcome-h">Welcome to Pangia.</h1>' +
      '<p class="welcome-p">' + welcomeLine() + '</p>' +
      '<button type="button" class="btn primary welcome-go" data-action="welcome-enter">Enter Pangia' + icon('chev', 16, 2.2) + '</button>' +
      '</div></div>');
    setTimeout(function () { var b = $('.welcome-go'); if (b) b.focus({ preventScroll: true }); }, 1900);
  }

  function enterPangia() {
    var w = $('#welcome');
    try { localStorage.setItem(welcomeKey(), String(Date.now())); } catch (e) { /* private mode */ }
    if (!w) return startTour();
    w.classList.add('out');
    setTimeout(function () { if (w.parentNode) w.parentNode.removeChild(w); startTour(); }, 650);
  }

  // Tour stops for each role. A stop with a tab opens that portal tab first. card: ring the whole card around a heading.
  // Stops whose target isn't on the page (or whose tab is hidden) are left out, so the count is always right.
  function tourSteps() {
    var r = role();
    var steps = [];
    if (r === 'School Admin') {
      var tabs = Array.prototype.filter.call(document.querySelectorAll('.ptab'), function (b) { return !b.hidden; }).length;
      steps.push({ tab: 'overview', el: '.ptabs', title: 'Your school, in ' + tabs + ' tabs', body: 'We\'ll open each one so you can see what\'s inside. You can also click any tab yourself at any time.' });
      steps.push({ tab: 'overview', el: '#ptp-overview .kpis', title: 'Overview: your numbers', body: 'Active rentals, open Campus Manager tasks, pickups and your next key date. Click any number to jump straight to its details.' });
      steps.push({ tab: 'overview', el: '#pt-trend', card: true, title: 'Rentals over time', body: 'This season\'s orders month by month, next to last season\'s, so you can see how this year compares.' });
      steps.push({ tab: 'season', el: '#pt-season', card: true, title: 'Deliveries and pickups', body: 'How move-in deliveries and pickups are going, with your Campus Manager\'s tasks and the pickup list below.' });
      steps.push({ tab: 'programs', el: '#ptp-programs .card', title: 'Programs', body: 'What your school runs with us, and what else we offer. Click Learn more on any program, or I\'m interested and we\'ll reach out.' });
      steps.push({ tab: 'invoices', el: '#pt-inv', card: true, title: 'Invoices', body: 'Every invoice we\'ve sent, with what\'s paid and what\'s due.' });
      steps.push({ tab: 'messages', el: '#ptp-messages #msg-h', card: true, title: 'Messages', body: 'Write to our team here any time. We get an email and reply right in this thread.' });
      steps.push({ tab: 'info', el: '#ptp-info #reg-h', card: true, title: 'School info', body: 'Your move-in and move-out dates, address and contacts. We use them to plan deliveries and print materials, so please keep them current.' });
    } else if (r === 'Campus Manager') {
      steps.push({ el: '.side .nav', title: 'Everything is in the sidebar', body: 'Your tasks, pickups, messages and apps are all one click away.' });
      steps.push({ el: '.cm-bar', title: 'Everything is at the bottom', body: 'Your tasks, pickups and messages are one tap away. Your apps and school details are under More.' });
      steps.push({ el: '.nav a[href*="cm-app"]', title: 'CM Logs app', body: 'Your tasks, on your phone or computer. You can also see and update them on your school\'s page here.' });
      steps.push({ el: '.nav a[href*="collections-app"]', title: 'Collections app', body: 'Mark each pickup here as you collect it.' });
      steps.push({ el: '.nav a[href="#/messages"]', title: 'Messages', body: 'Write to the managers any time. They get an email and reply here.' });
    } else {
      steps.push({ el: '.side .nav', title: 'Everything is in the sidebar', body: 'Schools, messages, contracts, inventory and finance, grouped the way you work.' });
      steps.push({ el: '.todo', title: 'What needs you today', body: 'Contracts ending, stock running low, invoices overdue. Click any item to open it.' });
      steps.push({ el: '.kpis', title: 'The business at a glance', body: 'Each number shows its trend over the last few weeks.' });
    }
    steps.push({ el: '.searchbtn', title: 'Find anything', body: 'Press Ctrl K to search for any school, person, product or log. To see this tour again, type "tour" there.' });
    steps.push({ el: '[data-action="theme"]', title: 'Light or dark', body: 'Pick the look you like. Pangia remembers it.' });
    return steps.filter(function (s) {
      if (s.tab) { var b = document.getElementById('ptt-' + s.tab); if (!b || b.hidden) return false; return !!document.querySelector(s.el); }
      var t = document.querySelector(s.el);
      return t && t.getClientRects().length;
    });
  }

  function tourTarget(s) {
    var t = s && document.querySelector(s.el);
    return t && s.card ? (t.closest('.card') || t) : t;
  }

  function startTour() {
    closePalette();
    closeModal();
    var steps = tourSteps();
    if (!steps.length) return;
    state.tour = { steps: steps, i: 0, back: document.activeElement };
    if (!$('#tour')) {
      document.body.insertAdjacentHTML('beforeend', '<div class="tour-ring" id="tour-ring" aria-hidden="true"></div>' +
        '<div class="tour" id="tour" role="dialog" aria-modal="false" aria-labelledby="tour-h" aria-describedby="tour-b"></div>');
      window.addEventListener('resize', placeTour);
      window.addEventListener('scroll', placeTour, true);
    }
    paintTour();
  }

  function paintTour() {
    var t = state.tour, box = $('#tour');
    if (!t || !box) return;
    var s = t.steps[t.i], last = t.i === t.steps.length - 1;
    if (s.tab) portalTab(s.tab);
    var dots = t.steps.map(function (x, i) { return '<i class="' + (i === t.i ? 'on' : i < t.i ? 'done' : '') + '"></i>'; }).join('');
    box.innerHTML = '<div class="tour-top"><span class="tour-step">Step ' + (t.i + 1) + ' of ' + t.steps.length + '</span><span class="tour-dots" aria-hidden="true">' + dots + '</span></div>' +
      '<h2 id="tour-h">' + esc(s.title) + '</h2><p id="tour-b">' + esc(s.body) + '</p>' +
      '<div class="tour-foot"><button type="button" class="tour-skip" data-action="tour-end">' + (last ? 'Close' : 'Skip tour') + '</button><div class="row" style="gap:6px">' +
      (t.i ? '<button type="button" class="btn sm" data-action="tour-back">Back</button>' : '') +
      '<button type="button" class="btn sm primary" data-action="' + (last ? 'tour-end' : 'tour-next') + '">' + (last ? 'Start using Pangia' : 'Next') + '</button></div></div>';
    box.classList.remove('moving'); void box.offsetWidth; box.classList.add('moving');
    var target = tourTarget(s);
    if (target) {
      var tall = target.getBoundingClientRect().height > window.innerHeight * 0.55;
      target.scrollIntoView({ block: tall ? 'start' : 'center', behavior: 'auto' });
    }
    placeTour();
    var go = box.querySelector('.btn.primary');
    if (go) go.focus({ preventScroll: true });
  }

  // Rings the target and sets the card beside it: below, above, right or left, whichever fits. Tall targets keep the card in view.
  function placeTour() {
    var t = state.tour, box = $('#tour'), ring = $('#tour-ring');
    if (!t || !box || !ring) return;
    var target = tourTarget(t.steps[t.i]);
    if (!target) return;
    var r = target.getBoundingClientRect(), pad = 6, vw = window.innerWidth, vh = window.innerHeight;
    ring.style.left = (r.left - pad) + 'px'; ring.style.top = (r.top - pad) + 'px';
    ring.style.width = (r.width + pad * 2) + 'px'; ring.style.height = (r.height + pad * 2) + 'px';
    var bw = box.offsetWidth, bh = box.offsetHeight, gap = 16, m = 16, x, y;
    if (r.bottom + gap + bh < vh - m) { y = r.bottom + gap; x = r.left; }
    else if (r.top - gap - bh > m) { y = r.top - gap - bh; x = r.left; }
    else if (r.right + gap + bw < vw - m) { x = r.right + gap; y = r.top; }
    else if (r.left - gap - bw > m) { x = r.left - gap - bw; y = r.top; }
    else { x = r.right - bw - 24; y = vh - bh - 24; }
    x = Math.max(m, Math.min(x, vw - bw - m));
    y = Math.max(m, Math.min(y, vh - bh - m));
    box.style.left = x + 'px'; box.style.top = y + 'px';
  }

  function tourMove(d) {
    var t = state.tour;
    if (!t) return;
    t.i = Math.max(0, Math.min(t.steps.length - 1, t.i + d));
    paintTour();
  }

  function endTour() {
    var t = state.tour;
    state.tour = null;
    if (role() === 'School Admin' && document.getElementById('ptt-overview')) portalTab('overview');
    ['#tour', '#tour-ring'].forEach(function (sel) { var el = $(sel); if (el) el.parentNode.removeChild(el); });
    window.removeEventListener('resize', placeTour);
    window.removeEventListener('scroll', placeTour, true);
    if (t && t.back && t.back.focus && document.contains(t.back)) t.back.focus({ preventScroll: true });
  }

  /* ---------------------------------------------------------------- */
  /* App activity: what gets recorded (page and action names only)    */
  /* ---------------------------------------------------------------- */

  var TRACK_SKIP = ['cm-open', 'cm-by', 'act-days', 'act-person', 'palette-bg', 'modal-bg', 'tour-next', 'tour-back', 'close-modal', 'portal-tab', 'welcome-enter', 'tour-end'];
  function trackEv(kind, name, detail, school) {
    if (!useDb() || !window.PangiaDB || !PangiaDB.track) return;
    try { PangiaDB.track(kind, name, detail, school); } catch (e) { /* never block the app */ }
  }
  function trackSchool(route) {
    if (role() === 'School Admin') return (state.data.schools[0] || {}).name || '';
    return route && route.school ? route.school : '';
  }
  function trackView(route) {
    var name = route.name === 'logs' ? 'logs:' + route.type : route.name === 'home' && role() === 'School Admin' ? 'portal' : route.name;
    if (name === state.lastView && route.school === state.lastViewSchool) return;
    state.lastView = name; state.lastViewSchool = route.school;
    var first = false;
    try { first = !sessionStorage.getItem('pangia_seen'); sessionStorage.setItem('pangia_seen', '1'); } catch (e) { /* private mode */ }
    if (first) trackEv('signin', 'signin', '', trackSchool(route));
    trackEv('view', name, '', trackSchool(route));
  }

  /* ---------------------------------------------------------------- */
  /* App activity (Super Admins): who uses Pangia, and for what       */
  /* ---------------------------------------------------------------- */

  function isSuperAdmin() { return !!(state.data && state.data.user.superAdmin && role() === 'Manager'); }

  var ACT_PAGES = { home: 'Home', schools: 'Schools', school: 'A school page', contracts: 'Contracts', contacts: 'Contacts', map: 'Map', assets: 'Asset Library',
    finance: 'Invoices and tax', inventory: 'Inventory', season: 'Season board', onboarding: 'Onboarding', team: 'Users and Roles', messages: 'Messages', tasks: 'Campus Manager tasks', pickups: 'Campus Manager pickups', more: 'Campus Manager menu',
    activity: 'App activity', lost: 'A missing page', 'logs:cm': 'CM Logs', 'logs:delivery': 'Delivery Logs', 'logs:collection': 'Collection Logs',
    portal: 'School portal', 'portal:overview': 'Portal: Overview', 'portal:season': 'Portal: Deliveries and pickups', 'portal:programs': 'Portal: Programs',
    'portal:invoices': 'Portal: Invoices', 'portal:messages': 'Portal: Messages', 'portal:info': 'Portal: School info' };
  var ACT_DOES = { signin: 'Signed in', theme: 'Changed light or dark mode', signout: 'Signed out', tour: 'Took the tour', palette: 'Opened search', refresh: 'Refreshed the directory',
    'portal-jump': 'Clicked a portal number', 'program-interest': 'Said they\'re interested in a program', 'program-more': 'Read about a program', 'rentals-csv': 'Downloaded the rentals list',
    'cm-tick': 'Marked a task done or reopened it', 'cm-note': 'Saved a task note', 'edit-log': 'Opened a log row', 'copy-emails': 'Copied emails', 'copy-link': 'Copied a link', copy: 'Copied a value', 'customize-home': 'Customized Home', 'home-save': 'Saved Home layout',
    'new-invoice': 'Started an invoice', 'edit-invoice': 'Opened an invoice', 'inv-status': 'Changed an invoice status', 'prepare-lease': 'Prepared lease invoices', 'export-qb': 'Exported to QuickBooks',
    'export-tax': 'Exported tax', 'export-ye': 'Exported year-end', 'export-restock': 'Exported the restock plan', 'export-ship': 'Exported shipments', 'file-period': 'Filed a tax period', unfile: 'Undid a tax filing',
    'log-shipment': 'Logged a shipment', 'edit-shipment': 'Opened a shipment', 'del-shipment': 'Deleted a shipment', 'add-contact': 'Started a contact', 'edit-contact': 'Opened a contact',
    'add-person': 'Started adding a person', 'edit-person': 'Opened a person', 'add-asset': 'Started a library file', 'edit-asset': 'Opened a library file', 'ob-start': 'Started onboarding', 'ob-stop': 'Stopped onboarding',
    'sync-sales': 'Synced sales', undo: 'Undid a change', 'edit-terms': 'Opened billing terms', 'add-product': 'Started a product', 'edit-product': 'Opened a product', 'add-storage': 'Started a storage location',
    'edit-storage': 'Opened a storage location', 'month-close': 'Closed a month',
    'save:msg-form': 'Sent a message', 'save:reg-form': 'Saved school info', 'save:contact-modal-form': 'Saved a contact', 'save:person-form': 'Saved a person', 'save:invoice-form': 'Saved an invoice',
    'save:log-edit-form': 'Saved a log change', 'save:contract-form': 'Saved a contract', 'save:contract-edit': 'Saved contract dates', 'save:shipment-form': 'Saved a shipment', 'save:product-form': 'Saved a product',
    'save:asset-modal-form': 'Saved a library file', 'save:brand-form': 'Saved a logo or color', 'save:terms-form': 'Saved billing terms', 'save:filing-form': 'Saved a tax filing', 'save:storage-modal-form': 'Saved a storage location',
    'save:addon-form': 'Saved add-on counts', 'save:exemption-form': 'Saved a tax exemption', 'save:link-form': 'Saved an app link' };
  var ACT_ROLES = { manager: 'Manager', customer_success: 'Customer Success', sales: 'Sales', finance: 'Finance', on_field: 'On-Field', campus_manager: 'Campus Manager', school_admin: 'School Admin' };
  var ACT_PERIODS = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days']];

  function actPage(n) { return ACT_PAGES[n] || String(n || '').replace(/^portal:/, 'Portal: ').replace(/[-_:]/g, ' '); }
  function actDo(n) { if (ACT_DOES[n]) return ACT_DOES[n]; var s = String(n || '').replace(/^save:/, 'Saved ').replace(/-form$/, '').replace(/[-_]/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); }
  function actRole(r) { return ACT_ROLES[r] || r || ''; }
  function actLine(e) {
    if (e.kind === 'signin') return 'signed in';
    if (e.kind === 'view') return 'opened <b>' + esc(actPage(e.what)) + '</b>';
    var t = actDo(e.what);
    return esc(t.charAt(0).toLowerCase() + t.slice(1));
  }

  function viewActivity() {
    var days = state.actDays || 7;
    return '<header class="pagehead"><div class="titles"><h1 class="h1">App activity</h1><p class="sub">Who is using Pangia, and what they use it for. Only Super Admins see this page.</p></div>' +
      '<div class="segbar" role="group" aria-label="Period">' + ACT_PERIODS.map(function (p) {
        return '<button type="button" class="seg" data-action="act-days" data-days="' + p[0] + '" aria-pressed="' + (days === p[0]) + '">' + p[1] + '</button>';
      }).join('') + '</div></header>' +
      '<div id="act-body"><div class="kpis"><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div></div>' +
      '<div class="skel" style="height:360px;margin-top:16px"></div></div>';
  }

  function loadActivityPage() {
    var days = state.actDays || 7;
    return PangiaDB.loadActivity(days).then(function (a) { state.act = a; state.actFor = days; paintActivity(); }, function (err) {
      var b = $('#act-body'); if (b) b.innerHTML = '<div class="empty">' + esc(err.message) + '</div>';
    });
  }

  function actBars(list, label, max) {
    if (!list.length) return '<div class="empty">Nothing yet in this period.</div>';
    var top = Math.max.apply(null, list.map(function (x) { return x.n; }).concat([1]));
    return '<ol class="act-bars">' + list.slice(0, max || 8).map(function (x) {
      return '<li><span class="act-bar-name">' + esc(label(x.name)) + '</span><span class="act-bar-track"><i style="width:' + Math.max(3, Math.round(x.n / top * 100)) + '%"></i></span>' +
        '<span class="act-bar-n">' + fmtNum(x.n) + '<small>' + x.people + (x.people === 1 ? ' person' : ' people') + '</small></span></li>';
    }).join('') + '</ol>';
  }

  // Monday to Sunday, 6 am to 11 pm Eastern. Darker cells mean busier hours.
  function actHeat(hours) {
    var grid = {}, top = 1;
    hours.forEach(function (h) { grid[h.dow + ':' + h.hour] = h.n; top = Math.max(top, h.n); });
    var days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    var hrs = []; for (var h = 6; h <= 23; h++) hrs.push(h);
    var lab = function (h) { return h === 12 ? '12p' : h > 12 ? (h - 12) + 'p' : h + 'a'; };
    var busiest = null;
    hours.forEach(function (x) { if (!busiest || x.n > busiest.n) busiest = x; });
    return '<div class="act-heat" role="img" aria-label="Activity by day and hour' + (busiest ? '. Busiest: ' + days[busiest.dow - 1] + ' at ' + lab(busiest.hour) : '') + '">' +
      '<span></span>' + hrs.map(function (h) { return '<span class="act-heat-h">' + (h % 3 === 0 ? lab(h) : '') + '</span>'; }).join('') +
      days.map(function (d, i) {
        return '<span class="act-heat-d">' + d + '</span>' + hrs.map(function (h) {
          var n = grid[(i + 1) + ':' + h] || 0;
          return '<i style="--a:' + (n ? (0.15 + 0.85 * n / top).toFixed(2) : 0) + '" title="' + d + ' ' + lab(h) + ': ' + n + (n === 1 ? ' event' : ' events') + '"></i>';
        }).join('');
      }).join('') + '</div>' +
      (busiest ? '<p class="small muted" style="margin-top:10px">Busiest hour: <b>' + days[busiest.dow - 1] + ' around ' + lab(busiest.hour) + '</b> (Eastern).</p>' : '');
  }

  function actDaily(daily, days) {
    if (days <= 1 || !daily.length) return '';
    var map = {}; daily.forEach(function (d) { map[d.day] = d; });
    var out = [], top = 1;
    for (var i = days - 1; i >= 0; i--) {
      var dt = new Date(Date.now() - i * 86400000);
      var key = dt.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
      var v = map[key] || { people: 0, events: 0 };
      top = Math.max(top, v.people);
      out.push({ key: key, d: dt, people: v.people, events: v.events });
    }
    return '<section class="card"><div class="card-head"><h2>People active each day</h2><span class="hint">Eastern time</span></div>' +
      '<div class="act-daily" style="--n:' + out.length + '">' + out.map(function (x) {
        return '<span title="' + esc(fmtDate(x.key, { weekday: 'short', month: 'short', day: 'numeric' })) + ': ' + x.people + (x.people === 1 ? ' person' : ' people') + ', ' + x.events + ' events"><i style="height:' + (x.people ? Math.max(6, Math.round(x.people / top * 100)) : 2) + '%"></i></span>';
      }).join('') + '</div>' +
      '<div class="act-daily-axis small muted"><span>' + esc(fmtDate(out[0].key, { month: 'short', day: 'numeric' })) + '</span><span>Today</span></div></section>';
  }

  function paintActivity() {
    var b = $('#act-body'), a = state.act;
    if (!b || !a || parseRoute().name !== 'activity') return;
    var days = state.actFor || 7, t = a.totals || {};
    var period = days <= 1 ? 'today' : 'in the last ' + days + ' days';
    var kpi = function (label, value, note) { return '<div class="kpi"><span class="label">' + esc(label) + '</span><span class="value">' + fmtNum(value || 0) + '</span><span class="small muted">' + esc(note) + '</span></div>'; };
    var html = '<section class="kpis" aria-label="Summary">' +
      kpi('People active', t.people, 'used Pangia ' + period) + kpi('Pages opened', t.views, 'across every page and tab') +
      kpi('Things done', t.actions, 'saves, edits, messages and exports') + kpi('School staff active', t.schoolPeople, 'School Admins and Campus Managers') + '</section>';

    // Who's using it
    var people = a.people || [];
    var maxDays = Math.max(1, Math.min(days, 30));
    var rows = people.map(function (p) {
      var mostly = [p.topPage ? actPage(p.topPage) : '', p.topAction ? actDo(p.topAction) : ''].filter(Boolean);
      return '<tr class="clickrow" data-action="act-person" data-f-role="' + esc(actRole(p.role)) + '" data-id="' + esc(p.id) + '" tabindex="0">' +
        '<td><div class="row" style="gap:10px;flex-wrap:nowrap"><span class="avatar">' + esc(initials(p.name)) + '</span><div><b>' + esc(p.name) + '</b><div class="small muted">' + esc(actRole(p.role)) + (p.schools ? ' · ' + esc(p.schools.length > 40 ? p.schools.slice(0, 40) + '...' : p.schools) : '') + '</div></div></div></td>' +
        '<td class="small" style="white-space:nowrap">' + esc(relTime(p.last)) + '</td>' +
        (days > 1 ? '<td style="white-space:nowrap"><span class="act-days" title="Active ' + p.days + ' of ' + maxDays + ' days"><i style="width:' + Math.round(Math.min(1, p.days / maxDays) * 100) + '%"></i></span><span class="small muted"> ' + p.days + (p.days === 1 ? ' day' : ' days') + '</span></td>' : '') +
        '<td class="num">' + fmtNum(p.views) + '</td><td class="num">' + fmtNum(p.actions) + '</td>' +
        '<td class="small">' + (mostly.length ? esc(mostly.join(', ')) : '<span class="muted">Just looking</span>') + '</td></tr>';
    }).join('');
    html += '<section class="tablecard" aria-labelledby="act-who-h" style="margin-top:20px"><div class="card-head" style="padding:18px 20px 0"><h2 id="act-who-h">Who\'s using Pangia</h2><span class="hint">Click anyone to see what they did</span></div>' +
      '<div class="scroll"><table data-tf="activity" data-tf-cols="Role@role"><thead><tr><th>Person</th><th>Last seen</th>' + (days > 1 ? '<th>Active days</th>' : '') + '<th class="num">Pages</th><th class="num">Actions</th><th>Mostly</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6"><div class="empty">No one has used Pangia ' + esc(period) + ' yet. Activity is recorded from Dec 21, 2026.</div></td></tr>') + '</tbody></table></div></section>';

    html += '<div class="grid-2" style="margin-top:16px">' + actDaily(a.daily || [], days) +
      '<section class="card"><div class="card-head"><h2>By role</h2></div>' + actBars((a.roles || []).map(function (r) { return { name: r.role, n: r.events, people: r.people }; }), actRole) + '</section>' +
      '<section class="card"><div class="card-head"><h2>Most opened pages</h2></div>' + actBars(a.pages || [], actPage) + '</section>' +
      '<section class="card"><div class="card-head"><h2>What people do most</h2></div>' + actBars(a.actions || [], actDo) + '</section>' +
      '<section class="card"><div class="card-head"><h2>When people use it</h2><span class="hint">Eastern time</span></div>' + actHeat(a.hours || []) + '</section>' +
      '<section class="card"><div class="card-head"><h2>Schools with the most activity</h2></div>' + actBars((a.schools || []).map(function (s) { return { name: s.name, n: s.events, people: s.people }; }), function (n) { return n; }) + '</section>' +
      '</div>';

    // Gone quiet and the live feed
    var quiet = a.quiet || [];
    html += '<div class="grid-2" style="margin-top:16px">' +
      '<section class="card"><div class="card-head"><h2>Gone quiet</h2><span class="hint">No activity in 14 days</span></div>' +
      (quiet.length ? '<ul class="act-quiet">' + quiet.slice(0, 30).map(function (q) {
        return '<li><span class="avatar">' + esc(initials(q.name)) + '</span><div><b>' + esc(q.name) + '</b><div class="small muted">' + esc(actRole(q.role)) + (q.schools ? ' · ' + esc(q.schools.length > 40 ? q.schools.slice(0, 40) + '...' : q.schools) : '') + '</div></div>' +
          '<span class="badge sm ' + (q.last ? 'b-warn' : 'b-mute') + '">' + (q.last ? 'Last seen ' + esc(relTime(q.last)) : q.signedUp ? 'No activity yet' : 'Never signed in') + '</span></li>';
      }).join('') + '</ul>' + (quiet.length > 30 ? '<p class="small muted">And ' + (quiet.length - 30) + ' more.</p>' : '') : '<div class="empty">Everyone has been active in the last 14 days.</div>') + '</section>' +
      '<section class="card"><div class="card-head"><h2>Live feed</h2><span class="hint">The latest 60</span></div>' +
      ((a.feed || []).length ? '<ol class="act-feed">' + a.feed.map(function (e) {
        return '<li><span class="act-dot k-' + esc(e.kind) + '"></span><div><b>' + esc(e.name) + '</b> ' + actLine(e) + (e.school ? ' <span class="muted">at ' + esc(e.school) + '</span>' : '') +
          '<div class="small muted">' + esc(relTime(e.at)) + ' · ' + esc(actRole(e.role)) + '</div></div></li>';
      }).join('') + '</ol>' : '<div class="empty">Nothing yet in this period.</div>') + '</section></div>';
    b.innerHTML = html;
  }

  function openPersonActivity(id) {
    var p = ((state.act || {}).people || []).filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var days = state.actFor || 7;
    closePalette();
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal act-modal" role="dialog" aria-modal="true" aria-labelledby="ap-h">' +
      '<div class="card-head"><div class="row" style="gap:12px;flex-wrap:nowrap"><span class="avatar" style="width:42px;height:42px;font-size:14px">' + esc(initials(p.name)) + '</span><div><h2 id="ap-h" style="font-size:19px">' + esc(p.name) + '</h2>' +
      '<div class="small muted">' + esc(actRole(p.role)) + (p.schools ? ' · ' + esc(p.schools) : '') + '</div></div></div>' +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<div class="act-mini"><div><b>' + esc(relTime(p.last)) + '</b><span>Last seen</span></div><div><b>' + p.days + '</b><span>' + (p.days === 1 ? 'Day' : 'Days') + ' active</span></div><div><b>' + fmtNum(p.views) + '</b><span>Pages opened</span></div><div><b>' + fmtNum(p.actions) + '</b><span>Things done</span></div></div>' +
      '<div id="ap-body"><div class="skel" style="height:240px"></div></div></div></div>';
    PangiaDB.loadPersonActivity(id, days).then(function (d) {
      var box = $('#ap-body'); if (!box) return;
      var simple = function (list, label) { return actBars(list.map(function (x) { return { name: x.name, n: x.n, people: 1 }; }), label, 6).replace(/<small>1 person<\/small>/g, ''); };
      var lastDay = '';
      box.innerHTML = '<div class="grid-2" style="gap:14px"><div><h3 class="act-sub">Pages they open</h3>' + simple(d.pages || [], actPage) + '</div><div><h3 class="act-sub">What they do</h3>' + simple(d.actions || [], actDo) + '</div></div>' +
        '<h3 class="act-sub" style="margin-top:18px">Timeline</h3>' +
        ((d.feed || []).length ? '<ol class="act-feed act-timeline">' + d.feed.map(function (e) {
          var day = fmtDate(e.at, { weekday: 'long', month: 'short', day: 'numeric' });
          var headr = day !== lastDay ? '<li class="act-day">' + esc(day) + '</li>' : '';
          lastDay = day;
          return headr + '<li><span class="act-dot k-' + esc(e.kind) + '"></span><div>' + actLine(e).replace(/^./, function (c) { return c.toUpperCase(); }) + (e.school ? ' <span class="muted">at ' + esc(e.school) + '</span>' : '') +
            '<div class="small muted">' + esc(toDate(e.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })) + '</div></div></li>';
        }).join('') + '</ol>' : '<div class="empty">Nothing recorded yet.</div>');
    }, function (err) { var box = $('#ap-body'); if (box) box.innerHTML = '<div class="empty">' + esc(err.message) + '</div>'; });
  }
  /* ---------------------------------------------------------------- */
  /* Shared view pieces                                               */
  /* ---------------------------------------------------------------- */

  function isTowelDay() { var n = new Date(); return n.getMonth() === 4 && n.getDate() === 25; }
  function towel() {
    return isTowelDay() ? '<span class="towel" title="Happy Towel Day. Do you know where your towel is?" aria-label="Towel Day"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" fill="#80BC41"/><path d="M2 6h12M2 10h12" stroke="#fff" stroke-width="1"/></svg></span>' : '';
  }

  function greeting() {
    if (isTowelDay()) return 'Happy Towel Day';
    var h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }
  function today() { return new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); }

  function activityList(items, withSchool) {
    if (!items || !items.length) return '<div class="empty">No activity yet. Contract changes, renewal reminders and registered info updates show up here.</div>';
    return items.map(function (a) {
      return '<div class="act"><span class="tag">' + esc(a.tag || 'P') + '</span><div class="t">' +
        '<span>' + (withSchool && a.school ? '<b style="font-weight:600">' + esc(a.school) + '</b> <span class="muted">· ' + esc(a.text) + '</span>' : esc(a.text)) + '</span>' +
        '<small>' + esc(a.actor) + ' · ' + esc(relTime(a.at)) + '</small></div></div>';
    }).join('');
  }

  function logTiles(s, withNotes) {
    return '<div class="tiles">' + ['cm', 'delivery', 'collection'].map(function (t) {
      var u = safeUrl(s[LOG_FIELD[t]]);
      var note = t === 'cm' && s.openTasks != null ? (s.openTasks ? s.openTasks + ' open task' + (s.openTasks === 1 ? '' : 's') : 'No open tasks') : (u ? 'Open in Google Sheets' : t === 'cm' && s.contractOnly ? 'No CM Log for this school' : 'Not connected yet');
      var inner = '<div class="row" style="justify-content:space-between"><span class="ic">' + icon(t, 20) + '</span>' + (u ? icon('ext', 16) : '') + '</div>' +
        '<div style="display:flex;flex-direction:column;gap:4px"><b>' + LOG_NAMES[t] + '</b>' + (withNotes !== false ? '<small>' + esc(note) + '</small>' : '') + '</div>';
      return u ? '<a class="tile" href="' + esc(u) + '" target="_blank" rel="noopener">' + inner + '</a>' : '<div class="tile off">' + inner + '</div>';
    }).join('') + '</div>';
  }

  function seasonHero(isCompact) {
    var s = season(new Date());
    var action = '<a class="btn light" href="#/logs/' + s.log + '">Open ' + LOG_NAMES[s.log] + 's</a>';
    if (isCompact) {
      var app = noSheets() ? appFor(s.log) : null;
      return '<section class="banner" aria-labelledby="season-h"><span class="ic">' + icon(s.log, 22, 2) + '</span>' +
        '<div class="copy"><small>Season mode · ' + esc(s.label) + '</small><h2 id="season-h">' + esc(s.title) + '</h2><p>' + esc(noSheets() && s.log === 'collection' ? s.body.replace(/Keep the Collection Logs moving( and lock in renewals)?\./, 'Mark each pickup in the Collections app.').replace(/Get Collection Logs ready.*$/, 'Check your pickup list in the Collections app.') : s.body) + '</p></div>' +
        (noSheets() ? (app ? '<a class="btn" href="' + esc(safeUrl(app.url)) + '" target="_blank" rel="noopener">Open ' + esc(app.name) + icon('ext', 15, 2) + '</a>' : '')
          : '<a class="btn" href="#/logs/' + s.log + '">Open ' + LOG_NAMES[s.log] + 's</a>') + '</section>';
    }
    var renew = state.data.schools.filter(function (x) { return x.contract && x.contract.status === 'Renewing soon'; }).length;
    return '<section class="hero" aria-labelledby="season-h"><div class="copy">' +
      '<span class="season-tag">' + icon('spark', 14, 2.2) + 'Season mode · ' + esc(s.label) + '</span>' +
      '<h2 id="season-h">' + esc(s.title) + '</h2><p>' + esc(s.body) + '</p>' +
      '<div class="row" style="margin-top:4px">' + action + (isManager() && renew ? '<a class="btn ghost" href="#/contracts">Review ' + renew + ' renewal' + (renew === 1 ? '' : 's') + '</a>' : '') + '</div></div>' +
      monthStrip(new Date()) + '</section>';
  }

  /* ---------------------------------------------------------------- */
  /* Manager home                                                     */
  /* ---------------------------------------------------------------- */

  function viewManagerHome() {
    var d = state.data;
    var schools = d.schools;
    var scored = schools.filter(function (s) { return s.health; });
    var avg = scored.length ? Math.round(scored.reduce(function (a, s) { return a + s.health.score; }, 0) / scored.length) : null;
    var renewals = schools.filter(function (s) { return s.contract && s.contract.status === 'Renewing soon'; })
      .sort(function (a, b) { return a.contract.daysLeft - b.contract.daysLeft; });
    var critical = schools.filter(function (s) { return s.stockStatus === 'Critical'; }).length;
    var noContract = schools.filter(function (s) { return !s.contract; }).length;
    var attention = scored.slice().sort(function (a, b) { return a.health.score - b.health.score; }).slice(0, 5);

    var web7 = (d.trends || []).slice(-7).reduce(function (a, r) { return a + (r.web || 0); }, 0);
    var kpis = [
      { key: 'schools', label: 'Partner schools', value: schools.length, note: noContract ? noContract + ' without a contract on file' : 'All contracts on file', cls: noContract ? 'b-mute' : 'b-good', trend: sparkline('schools') },
      { key: 'health', label: 'Average health score', value: avg == null ? '-' : avg, note: avg == null ? 'No data yet' : avg >= 80 ? 'Healthy' : avg >= 50 ? 'Some schools need attention' : 'Needs attention', cls: avg == null ? 'b-mute' : avg >= 80 ? 'b-good' : avg >= 50 ? 'b-warn' : 'b-bad', trend: sparkline('health') },
      { key: 'renewals', label: 'Renewals in 90 days', value: renewals.length, note: renewals.length ? 'Next in ' + renewals[0].contract.daysLeft + ' days' : 'Nothing due', cls: renewals.length ? 'b-warn' : 'b-good', trend: sparkline('renewals', true) },
      { key: 'critical', label: 'Critical stock', value: critical, note: critical ? 'Schools to restock' : 'No critical schools', cls: critical ? 'b-bad' : 'b-good', trend: sparkline('critical', true) }
    ];
    if ((d.trends || []).some(function (r) { return r.web != null; })) kpis.push({ key: 'web', label: 'Web orders, last 7 days', value: web7, note: 'From WooCommerce', cls: 'b-mute', trend: sparkline('web') });

    var cards = {
      todo: todoStrip(),
      kpis: '<section class="kpis" aria-label="Summary">' + kpis.map(function (k) {
        var num = typeof k.value === 'number';
        return '<div class="kpi"><span class="label">' + esc(k.label) + '</span><span class="value"' + (num ? ' data-count="' + k.value + '" data-key="' + k.key + '"' : '') + '>' + esc(num ? fmtNum(k.value) : k.value) + '</span><span class="badge ' + k.cls + '" style="align-self:flex-start">' + esc(k.note) + '</span>' + k.trend + '</div>';
      }).join('') + '</section>',
      attention: '<section class="card" aria-labelledby="att-h"><div class="card-head"><div style="display:flex;flex-direction:column;gap:4px"><h2 id="att-h">Schools needing attention</h2><span class="hint">Lowest health scores first</span></div><a href="#/schools">See all</a></div>' +
        (attention.length ? attention.map(function (s) {
          return '<a class="rowlink" href="' + schoolHref(s.name) + '">' + ring(s.health.score) + '<span class="t"><b>' + esc(s.name) + '</b><span>' + esc(reasonFor(s)) + '</span></span>' + icon('chev', 16) + '</a>';
        }).join('') : '<div class="empty">No schools found yet.</div>') + '</section>',
      renewals: '<section class="card" aria-labelledby="ren-h"><div class="card-head"><div style="display:flex;flex-direction:column;gap:4px"><h2 id="ren-h">Renewals, next 90 days</h2><span class="hint">Reminders go out 60 and 30 days before the end date</span></div></div>' +
        (renewals.length ? renewals.slice(0, 4).map(function (s) {
          var end = toDate(s.contract.end);
          var dl = s.contract.daysLeft;
          var r60 = new Date(end.getTime() - 60 * 86400000);
          var r30 = new Date(end.getTime() - 30 * 86400000);
          var note = dl <= 30 ? '30-day reminder sent' : dl <= 60 ? '60-day reminder sent, next on ' + fmtDate(r30.toISOString(), { month: 'short', day: 'numeric' }) : '60-day reminder goes out ' + fmtDate(r60.toISOString(), { month: 'short', day: 'numeric' });
          return '<a class="renewal" href="' + schoolHref(s.name) + '"><span class="cal"><small>' + esc(fmtDate(s.contract.end, { month: 'short' })) + '</small><b>' + end.getDate() + '</b></span>' +
            '<span class="t" style="flex:1;min-width:0;display:flex;flex-direction:column;gap:3px"><b style="font-size:14px">' + esc(s.name) + '</b><span class="small muted">' + esc(note) + '</span></span>' +
            '<span class="badge ' + (dl <= 30 ? 'b-bad' : 'b-warn') + '">' + dl + ' days</span></a>';
        }).join('') : '<div class="empty">No contracts end in the next 90 days.</div>') + '</section>',
      map: homeMapCard(),
      activity: '<section class="card" aria-labelledby="act-h" style="gap:4px"><div class="card-head" style="margin-bottom:10px"><h2 id="act-h">Activity</h2><span class="live"><i></i>Live</span></div>' +
        activityList(d.activity, true) + '</section>'
    };
    var prefs = homePrefs();
    var wide = { todo: true, kpis: true };
    var html = '', grid = '';
    prefs.order.forEach(function (k) {
      if (prefs.hidden.indexOf(k) !== -1 || !cards[k]) return;
      if (wide[k]) { if (grid) { html += '<div class="homegrid">' + grid + '</div>'; grid = ''; } html += cards[k]; }
      else grid += cards[k];
    });
    if (grid) html += '<div class="homegrid">' + grid + '</div>';

    return '<header class="pagehead"><div class="titles"><span class="eyebrow">' + esc(today()) + '</span>' +
      '<h1 class="h1">' + greeting() + ', ' + esc(firstName(d.user.name)) + '</h1></div>' +
      '<div class="row" style="gap:12px"><span class="small muted" id="home-updated">Directory refreshed ' + esc(relTime(d.builtAt)) + '</span>' +
      '<button type="button" class="btn sm" data-action="customize-home">' + icon('pencil', 14, 2) + 'Customize</button></div></header>' +
      seasonHero(false) + html;
  }

  /* ---------------------------------------------------------------- */
  /* Schools directory (Manager)                                      */
  /* ---------------------------------------------------------------- */

  var FILTERS = [
    { key: 'all', label: 'All schools', test: function () { return true; } },
    { key: 'attention', label: 'Needs attention', test: function (s) { return s.health && s.health.score < 50; } },
    { key: 'renewing', label: 'Renewing soon', test: function (s) { return s.contract && s.contract.status === 'Renewing soon'; } },
    { key: 'critical', label: 'Critical stock', test: function (s) { return s.stockStatus === 'Critical'; } },
    { key: 'nocontract', label: 'No contract', test: function (s) { return !s.contract; } },
    { key: 'lease', label: 'Leases', test: function (s) { return s.contract && s.contract.type === 'Lease'; } },
    { key: 'confirm', label: 'To confirm', test: function (s) { return s.contract && /blank|not signed|no start/i.test(s.contract.note || ''); } }
  ];

  function filteredSchools() {
    var f = FILTERS.filter(function (x) { return x.key === state.filter; })[0] || FILTERS[0];
    var q = state.search.trim().toLowerCase();
    return state.data.schools.filter(function (s) {
      if (!f.test(s)) return false;
      if (!q) return true;
      return (s.name + ' ' + s.products.map(function (p) { return p.label; }).join(' ')).toLowerCase().indexOf(q) !== -1;
    });
  }

  function schoolRows() {
    var list = filteredSchools();
    if (!list.length) return '<tr><td colspan="7"><div class="empty">No schools match. Space is big. Really big.</div></td></tr>';
    return list.map(function (s) {
      var prods = s.products.length ? s.products.map(function (p) { return '<span class="chip">' + esc(p.label) + '</span>'; }).join('') : '<span class="small muted">Not in inventory</span>';
      var cov = s.ordered != null ?
        '<div class="cov"><div class="top"><span><strong>' + fmtNum(s.inStock) + '</strong> <span class="muted">/ ' + fmtNum(s.ordered) + ' ordered</span></span>' +
        (s.stockStatus ? '<span class="badge ' + STOCK_CLASS[s.stockStatus] + '" style="padding:2px 8px;font-size:11px">' + esc(s.stockStatus) + '</span>' : '') + '</div>' +
        covBar(s.inStock, s.ordered, s.stockStatus) + '</div>' : '<span class="small muted">No stock data</span>';
      var logs = '<div class="logicons">' + ['cm', 'delivery', 'collection'].map(function (t) {
        var u = safeUrl(s[LOG_FIELD[t]]);
        return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener" aria-label="' + LOG_NAMES[t] + ' for ' + esc(s.name) + '" title="' + LOG_NAMES[t] + '">' + icon(t) + '</a>' :
          '<span title="' + LOG_NAMES[t] + ' not connected" aria-label="' + LOG_NAMES[t] + ' not connected">' + icon(t) + '</span>';
      }).join('') + '</div>';
      return '<tr><td><div class="namecell">' + ring(s.health ? s.health.score : null, 42) + '<div style="display:flex;flex-direction:column;gap:2px"><a href="' + schoolHref(s.name) + '">' + esc(s.name) + '</a><span class="small muted">Health ' + (s.health ? s.health.score : '-') + ' of 100</span></div></div></td>' +
        '<td><div class="chips">' + prods + '</div></td><td>' + cov + '</td>' +
        '<td><div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start">' + contractBadge(s.contract) + '<span class="small muted">' + esc(contractNote(s.contract)) + '</span></div></td>' +
        '<td style="font-weight:600">' + (s.openTasks == null ? '<span class="small muted" style="font-weight:400">No CM Log</span>' : s.openTasks) + '</td><td>' + logs + '</td>' +
        '<td style="text-align:right"><a class="iconbtn" style="border:0;width:36px;height:36px" href="' + schoolHref(s.name) + '" aria-label="Open ' + esc(s.name) + '">' + icon('chev') + '</a></td></tr>';
    }).join('');
  }

  function viewSchools() {
    var d = state.data;
    var pills = FILTERS.map(function (f) {
      var n = d.schools.filter(f.test).length;
      return '<button type="button" class="pill" data-filter="' + f.key + '" aria-pressed="' + (state.filter === f.key) + '">' + esc(f.label) + ' · ' + n + '</button>';
    }).join('');
    return '<header class="pagehead"><div class="titles"><h1 class="h1">Schools</h1><p class="sub">Health, stock coverage and contract status for every partner school.</p></div>' +
      '<div class="field" style="width:280px;max-width:100%"><label for="school-search" class="sr-only">Filter schools</label>' +
      '<input id="school-search" type="search" placeholder="Filter by school or product" value="' + esc(state.search) + '" autocomplete="off"></div></header>' +
      '<div class="row" role="group" aria-label="Quick filters">' + pills + '</div>' +
      '<section class="tablecard" aria-label="School directory"><div class="scroll"><table data-tf="schools" data-tf-cols="Products,Contract" data-tf-q="0">' +
      '<thead><tr><th scope="col">School</th><th scope="col">Products</th><th scope="col">Stock coverage</th><th scope="col">Contract</th><th scope="col">Open CM tasks</th><th scope="col">Logs</th><th scope="col"><span class="sr-only">Open</span></th></tr></thead>' +
      '<tbody id="school-rows">' + schoolRows() + '</tbody></table></div>' +
      '<div class="tfoot"><span>Health score = contract (40) + stock coverage (40) + open CM tasks (20)</span><span>Refreshed ' + esc(relTime(d.builtAt)) + '</span></div></section>';
  }

  /* ---------------------------------------------------------------- */
  /* School detail (Manager, Campus Manager)                          */
  /* ---------------------------------------------------------------- */

  /* ---------------------------------------------------------------- */
  /* School logo and accent color                                     */
  /* ---------------------------------------------------------------- */

  function schoolBrand(name) { return useDb() && window.PangiaDB ? PangiaDB.brandFor(name) : null; }

  // The school's mark: initials now, swapped for the logo by fillLogos() once its link is ready.
  function brandMark(name) {
    return '<div class="bigmark" aria-hidden="true" data-logo-school="' + esc(name) + '">' + esc(initials(name)) + '</div>';
  }

  function fillLogos() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-logo-school]'), function (el) {
      var b = schoolBrand(el.getAttribute('data-logo-school'));
      if (!b || !b.logoPath) return;
      PangiaDB.logoUrl(b.logoPath).then(function (url) {
        if (!url || !el.isConnected) return;
        var img = document.createElement('img');
        img.alt = '';
        img.src = url;
        img.onload = function () { el.textContent = ''; el.appendChild(img); el.classList.add('has-logo'); };
      }, function (err) { console.warn('Logo failed', err.detail || err); });
    });
  }

  function hexRgb(h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
  function rgbHex(c) { return '#' + c.map(function (v) { return ('0' + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2); }).join('').toUpperCase(); }
  function lumOf(h) {
    var c = hexRgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrastOf(a, b) { var x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function shadeHex(h, f) { return rgbHex(hexRgb(h).map(function (v) { return v * f; })); }
  // Moves a color toward white by f (0 to 1). Used for the school's lighter second shade.
  function tintHex(h, f) { return rgbHex(hexRgb(h).map(function (v) { return v + (255 - v) * f; })); }
  // Darkens a color until white text on it is easy to read (4.5:1).
  function readableAccent(h) {
    for (var i = 0; i < 40; i++) { if (contrastOf(h, '#FFFFFF') >= 4.5) return h; h = shadeHex(h, 0.92); }
    return null;
  }

  function hexHsl(h) {
    var c = hexRgb(h).map(function (v) { return v / 255; });
    var max = Math.max(c[0], c[1], c[2]), min = Math.min(c[0], c[1], c[2]), l = (max + min) / 2, d = max - min, hue = 0, s = 0;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      hue = max === c[0] ? ((c[1] - c[2]) / d) % 6 : max === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
      hue = (hue * 60 + 360) % 360;
    }
    return [hue, s, l];
  }
  function hslHex(hue, s, l) {
    var a = s * Math.min(l, 1 - l);
    var f = function (n) { var k = (n + hue / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
    return rgbHex([f(0), f(8), f(4)]);
  }
  // Pangia's own shade, moved to the school's hue. Lightness stays, so text contrast stays the same.
  function retint(base, hue) { var x = hexHsl(base); return hslHex(hue, x[1], x[2]); }
  var TINT_LIGHT = { '--bg': '#F4F7FA', '--surface2': '#F4F7FA', '--hover': '#F1F5F9', '--border': '#E3E9F0', '--border-strong': '#D5DEE8',
    '--nav': '#3E5166', '--muted': '#5A6B7E', '--chip': '#EEF4FA', '--track': '#EEF2F6', '--info-bg': '#EEF4FA', '--mute-bg': '#EEF1F4' };
  var TINT_DARK = { '--bg': '#0B1622', '--surface': '#111F2E', '--surface2': '#172839', '--hover': '#1A2E42', '--border': '#22364A', '--border-strong': '#2C4560',
    '--nav': '#C3D0DD', '--muted': '#93A4B7', '--chip': '#16324B', '--chip-ink': '#9CCBF2', '--link': '#9CCBF2', '--track': '#22364A', '--hero': '#0F3557',
    '--info-bg': '#16324B', '--info': '#9CCBF2', '--mute-bg': '#1C2D3F' };
  function tintVars(map, hue) { return Object.keys(map).map(function (k) { return k + ':' + (hue === null ? map[k] : retint(map[k], hue)); }).join(';'); }

  // School Admins see their school's color through the portal: buttons, links, charts and a tinted background.
  // Everyone else keeps Pangia blue.
  function applySchoolTheme() {
    var tag = document.getElementById('school-theme');
    var s = role() === 'School Admin' && state.data && state.data.schools[0];
    var b = s && schoolBrand(s.name);
    var acc = b && b.accent && readableAccent(b.accent);
    if (!acc) { if (tag) tag.remove(); return; }
    // Dark mode: lighten until it stands out on the dark background (3:1) while white text still reads on it (4.5:1).
    var dark = acc;
    for (var i = 0; i < 30 && contrastOf(dark, '#111F2E') < 3; i++) dark = shadeHex(dark, 1.08);
    if (contrastOf(dark, '#111F2E') < 3 || contrastOf(dark, '#FFFFFF') < 4.5) dark = '#276AA6';
    // Gray or black school colors have no hue to tint with, so the background stays as it is.
    var hsl = hexHsl(b.accent);
    var tint = hsl[1] >= 0.15;
    var css = ':root{--accent:' + acc + ';--accent2:' + tintHex(acc, 0.45) + ';--accent-hover:' + shadeHex(acc, 0.85) + ';--brand:' + acc + ';--link:' + acc + ';--chip-ink:' + acc + ';--info:' + acc + ';--hero:' + acc +
      (tint ? ';' + tintVars(TINT_LIGHT, hsl[0]) : '') + '}.bigmark:not(.has-logo){background:' + acc + '}' +
      '[data-theme="dark"]{--accent:' + dark + ';--accent2:' + tintHex(dark, 0.45) + ';--accent-hover:' + shadeHex(dark, 1.1) + ';--brand:' + dark +
      ';' + tintVars(TINT_DARK, tint ? hsl[0] : null) + '}[data-theme="dark"] .bigmark:not(.has-logo){background:' + dark + '}';
    if (!tag) { tag = document.createElement('style'); tag.id = 'school-theme'; document.head.appendChild(tag); }
    tag.textContent = css;
  }

  function brandCard(name) {
    var b = schoolBrand(name) || {};
    var acc = b.accent || '';
    return '<section class="card" aria-labelledby="brand-h"><div class="card-head"><h2 id="brand-h">Logo and color</h2><span class="hint">Shown to this school\'s staff</span></div>' +
      '<form id="brand-form" data-school="' + esc(name) + '" style="display:flex;flex-direction:column;gap:12px">' +
      '<div class="field"><label for="br-logo">Logo</label><input id="br-logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml"></div>' +
      '<p class="small muted" style="margin:0">' + (b.logoPath ? 'A logo is on file. Pick a new file to replace it.' : 'No logo yet. PNG, JPG, WebP or SVG, up to 1 MB.') + '</p>' +
      (b.logoPath ? '<label class="row" style="gap:8px"><input type="checkbox" name="removeLogo"> Remove the logo</label>' : '') +
      '<div class="field"><label for="br-accent">Accent color</label><div class="row" style="gap:8px">' +
      '<input id="br-pick" type="color" aria-label="Pick a color" value="' + esc(acc || '#054D80') + '" style="width:48px;height:36px;padding:2px">' +
      '<input id="br-accent" name="accent" maxlength="7" autocomplete="off" placeholder="#054D80" value="' + esc(acc) + '" style="width:120px"></div></div>' +
      '<p class="small muted" style="margin:0">Leave the color blank to use Pangia blue. Colors too light for white text are darkened automatically.</p>' +
      '<button type="submit" class="btn primary" style="align-self:flex-start">Save</button></form></section>';
  }

  function saveBrand(form) {
    var name = form.getAttribute('data-school');
    var el = form.elements;
    var accent = el.accent.value.trim();
    if (accent && !/^#?[0-9a-fA-F]{6}$/.test(accent)) { toast('Type the color like #054D80, or leave it blank.', true); return; }
    if (accent && accent.charAt(0) !== '#') accent = '#' + accent;
    var btn = form.querySelector('[type="submit"]');
    btn.disabled = true; btn.textContent = 'Saving...';
    PangiaDB.saveSchoolBrand(name, { accent: accent, file: el.logo.files[0] || null, removeLogo: !!(el.removeLogo && el.removeLogo.checked) })
      .then(function () {
        toast('Logo and color saved');
        var card = form.closest('section');
        if (card) card.outerHTML = brandCard(name);
        fillLogos();
      }, function (err) {
        toast(err.message || 'Could not save the logo and color.', true);
        btn.disabled = false; btn.textContent = 'Save';
      });
  }

  function viewSchoolShell(name) {
    var s = state.data.schools.filter(function (x) { return x.name === name; })[0];
    if (!s) return '<div class="empty">That school was not found, or it isn\'t assigned to you. <a href="#/">Go home</a></div>';
    var back = can('directory') ? '<a href="#/schools">Schools</a>' : '<a href="#/">My schools</a>';
    var pin = can('map') && (state.data.locations || []).some(function (l) { return norm(l.school) === norm(s.name); });
    var chips = contractBadge(s.contract) + (s.contract && s.contract.type ? '<span class="badge b-mute">' + esc(s.contract.type) + '</span>' : '') +
      (s.contractOnly ? '<span class="badge b-mute">No CM Log</span>' : '') +
      s.products.map(function (p) { return '<span class="badge b-info">' + esc(p.label) + '</span>'; }).join('');
    var cmApp = noSheets() ? appFor('cm') : null, cm = noSheets() ? (cmApp ? safeUrl(cmApp.url) : '') : safeUrl(s.cmLogUrl);
    return '<nav class="crumbs" aria-label="Breadcrumb">' + back + icon('chev', 14, 2) + '<span aria-current="page" style="color:var(--ink);font-weight:500">' + esc(s.name) + '</span></nav>' +
      '<header class="schoolhead"><div class="who">' + brandMark(s.name) +
      '<div style="display:flex;flex-direction:column;gap:8px"><h1 class="h1">' + esc(s.name) + '</h1><div class="row" style="gap:8px">' + chips + '</div></div></div>' +
      '<div class="row"><button type="button" class="btn" data-action="copy-link">' + icon('link', 16, 2) + 'Copy link</button>' +
      (pin ? '<a class="btn" href="#/map?school=' + encodeURIComponent(s.name) + '">' + icon('map', 16, 2) + 'Show on map</a>' : '') +
      (isManager() ? '<a class="btn" href="#/contracts?school=' + encodeURIComponent(s.name) + '">' + icon('plus', 16, 2) + 'Add contract</a>' : '') +
      (cm ? '<a class="btn primary" href="' + esc(cm) + '" target="_blank" rel="noopener">' + (cmApp ? 'Open ' + esc(cmApp.name) : 'Open CM Log') + icon('ext', 16, 2) + '</a>' : '') + '</div></header>' +
      '<div id="school-body"><div class="grid"><div class="skel" style="height:240px"></div><div class="skel" style="height:240px"></div><div class="skel" style="height:240px"></div></div></div>';
  }

  // A school page's starting data: from Apps Script, or with Supabase on, built here (apiSchool_ in Code.gs).
  function schoolBase(name) {
    if (!useDb()) return api('school', { name: name });
    var s = ((state.data && state.data.schools) || []).filter(function (x) { return x.name === name; })[0];
    if (!s) return Promise.reject(new Error('That school was not found, or it is not assigned to you.'));
    var res = { school: Object.assign({}, s), activity: [] };
    var warn = function (what) { return function (err) { console.warn('Supabase ' + what + ' failed', err.detail || err); }; };
    var work = [PangiaDB.schoolProfile(name, { pricing: can('pricing'), manager: isManager(), schoolAdmin: role() === 'School Admin', listing: can('listing') })
      .then(function (p) { res.profile = p; }, warn('profile'))];
    if (can('map')) res.location = (state.data.locations || []).filter(function (l) { return norm(l.school) === norm(name); })[0] || null;
    if (isManager()) {
      work.push(PangiaDB.loadTeam(dbAppNames()).then(function (list) {
        res.people = list.filter(function (p) { return p.status === 'Active' && p.role !== 'Manager' && p.schools.some(function (sc) { return norm(sc) === norm(name); }); })
          .map(function (p) { return { name: p.name || p.email, email: p.email, role: p.role }; });
      }, warn('people')));
    }
    return Promise.all(work).then(function () { return res; });
  }

  function loadSchool(name) {
    var cached = state.schoolCache[name];
    if (cached) { paintSchool(name, cached); }
    schoolBase(name).then(function (res) {
      if (!useDb() || !state.data) return res;
      res.contacts = (state.data.contacts || []).filter(function (ct) { return norm(ct.school) === norm(name); });
      if (res.contactHistory) res.contactHistory = [];
      applyDbSchool(name, res);
      // Contract, contact, storage and registered info history come from Supabase.
      var work = [];
      var kinds = [];
      if (can('contract.docs')) kinds.push('contract');
      if (can('contacts.edit')) kinds.push('contact');
      if (can('storage.edit')) kinds.push('storage');
      if (kinds.length) {
        work.push(PangiaDB.loadHistory(name, kinds).then(function (h) {
          if (can('contract.docs')) res.contractHistory = h.contract || [];
          if (can('contacts.edit')) res.contactHistory = h.contact || [];
          if (can('storage.edit')) res.storageHistory = h.storage || [];
        }, function (err) { console.warn('Supabase history failed', err.detail || err); }));
      }
      if (can('inventory')) {
        work.push(PangiaDB.inventoryForSchool(name, dbAppNames()).then(function (v) { res.inventory = v; },
          function (err) { console.warn('Supabase inventory failed', err.detail || err); }));
      }
      if (can('finance')) {
        work.push(PangiaDB.financeForSchool(name, dbAppNames()).then(function (b) { res.billing = b; },
          function (err) { console.warn('Supabase billing failed', err.detail || err); }));
      }
      if (can('storage')) {
        work.push(PangiaDB.loadStorage(dbAppNames(), dbStorageCaps()).then(function (list) {
          res.storage = list.filter(function (st) { return norm(st.school) === norm(name); });
        }, function (err) { console.warn('Supabase storage failed', err.detail || err); }));
      }
      work.push(PangiaDB.loadActivity(dbAppNames(), name, 10).then(function (a) { res.activity = a; },
        function (err) { console.warn('Supabase activity failed', err.detail || err); }));
      if (isManager()) {
        work.push(PangiaDB.programsFor(name).then(function (p) { res.programs = p; },
          function (err) { console.warn('Supabase programs failed', err.detail || err); }));
      }
      if (can('logs') || role() === 'Campus Manager') {
        work.push(PangiaDB.loadLogRows(name, isSuperAdmin()).then(function (l) { res.logRows = l; },
          function (err) { console.warn('Supabase log rows failed', err.detail || err); }));
      }
      if (can('onboarding')) {
        work.push(PangiaDB.onboardingFor(name, dbAppNames(), obLogsOk).then(function (o) { res.onboarding = o; },
          function (err) { console.warn('Supabase onboarding failed', err.detail || err); }));
      }
      work.push(PangiaDB.loadRegistered(name).then(function (r) {
        res.registered = r.registered;
        if (isManager() || role() === 'School Admin') res.history = r.history;
      }, function (err) { console.warn('Supabase registered info failed', err.detail || err); }));
      return Promise.all(work).then(function () { return res; });
    }).then(function (res) {
      state.schoolCache[name] = res;
      paintSchool(name, res);
    }).catch(function (err) {
      if (err.code === 'auth_expired') return;
      // A school that so far exists only in Supabase: show what Supabase has.
      var only = useDb() && state.data && (state.data.schools || []).filter(function (x) { return x.name === name && x.fromDb; })[0];
      if (only) {
        var res = { school: only, activity: [], contacts: (state.data.contacts || []).filter(function (ct) { return norm(ct.school) === norm(name); }) };
        applyDbSchool(name, res);
        state.schoolCache[name] = res;
        paintSchool(name, res);
        return;
      }
      var body = $('#school-body');
      if (body && !cached) body.innerHTML = '<div class="empty">' + esc(err.message) + '</div>';
    });
  }

  function paintSchool(name, res) {
    var route = parseRoute();
    if (route.name !== 'school' || route.school !== name) return;
    var body = $('#school-body');
    if (!body) return;
    var s = res.school;
    var mgr = isManager();
    var dates = can('contract.dates');
    var docs = can('contract.docs');
    var h = s.health || { score: null, contract: 0, stock: 0, tasks: 0 };

    var health = '<section class="card" aria-labelledby="h-h"><h2 id="h-h">Health score</h2><div class="row" style="gap:20px;flex-wrap:nowrap">' + ring(h.score, 112) +
      '<div class="parts">' + [['Contract', h.contract, 40], ['Stock coverage', h.stock, 40], ['CM tasks', h.tasks, 20]].map(function (p) {
        var r = p[1] / p[2];
        var col = r >= 0.8 ? 'var(--ring-good)' : r >= 0.5 ? 'var(--ring-warn)' : 'var(--ring-bad)';
        return '<div class="part"><div class="top"><span style="font-weight:600">' + p[0] + '</span><span class="muted">' + p[1] + ' / ' + p[2] + '</span></div><div class="track"><div style="width:' + Math.round(r * 100) + '%;background:' + col + '"></div></div></div>';
      }).join('') + '</div></div><p class="small muted" style="margin:0">' + esc(biggestLift(h)) + '</p></section>';

    var c = s.contract;
    var contract;
    if (!c) {
      contract = '<section class="card"><div class="card-head"><h2>Contract</h2>' + contractBadge(null) + '</div><div class="empty">No contract on file yet.</div>' +
        (mgr ? '<a class="btn" href="#/contracts?school=' + encodeURIComponent(s.name) + '">' + icon('plus', 16, 2) + 'Add contract</a>' : '') + '</section>';
    } else {
      var start = toDate(c.start), end = toDate(c.end);
      var pct = start && end ? Math.max(0, Math.min(1, (Date.now() - start) / (end - start))) : 0;
      var r60 = end ? new Date(end.getTime() - 60 * 86400000) : null;
      var r30 = end ? new Date(end.getTime() - 30 * 86400000) : null;
      var step = function (done, label, when) {
        return '<div>' + (done ? '<span class="dotdone">' + icon('check', 12, 3) + '</span>' : '<span class="dotnext"></span>') + '<span class="grow">' + label + '</span><span class="muted">' + esc(when) + '</span></div>';
      };
      var live = c.status === 'Active' || c.status === 'Renewing soon';
      contract = '<section class="card"><div class="card-head"><h2>Contract</h2>' + contractBadge(c) + '</div>' +
        (dates ? '<div class="dates"><div><span class="muted">Start</span><b>' + esc(fmtDate(c.start)) + '</b></div><div style="text-align:right"><span class="muted">End</span><b>' + esc(fmtDate(c.end)) + '</b></div></div>' +
          '<div class="track lg"><div style="width:' + Math.round(pct * 100) + '%;background:var(--accent)"></div></div>' : '<div class="dates"><div><span class="muted">Ends</span><b>' + esc(fmtDate(c.end)) + '</b></div></div>') +
        (live && r60 ? '<div class="steps">' + step(c.daysLeft <= 60, '60-day reminder', fmtDate(r60.toISOString(), { month: 'short', day: 'numeric' })) + step(c.daysLeft <= 30, '30-day reminder', fmtDate(r30.toISOString(), { month: 'short', day: 'numeric' })) + '</div>' : '') +
        (docs && c.note && /blank|not signed|no start/i.test(c.note) ? '<div class="badge b-warn" style="white-space:normal;align-self:flex-start">' + icon('alert', 14, 2) + 'Confirm: ' + esc(c.note.split('.')[0]) + '</div>' : '') +
        (docs && safeUrl(c.pdf) ? '<a class="rowlink" style="margin:0;border:1px solid var(--border)" href="' + esc(safeUrl(c.pdf)) + '" target="_blank" rel="noopener">' + icon('file') + '<span class="t"><b style="font-size:14px">Signed contract</b></span><span class="small" style="color:var(--link);font-weight:600">View</span></a>' : '') +
        '</section>';
    }

    var stock = '<section class="card"><div class="card-head"><h2>Stock coverage</h2>' + (mgr && state.data.inventoryDashboardUrl ? '<a href="' + esc(safeUrl(state.data.inventoryDashboardUrl)) + '" target="_blank" rel="noopener">Inventory dashboard</a>' : '') + '</div>' +
      (s.products.length ? s.products.map(function (p) {
        var cov = p.ordered ? Math.round(coverage(p.inStock, p.ordered) * 100) + '% coverage' : '';
        return '<div style="display:flex;flex-direction:column;gap:8px"><div class="card-head"><span style="font-size:15px;font-weight:600">' + esc(p.label) + '</span><span class="badge ' + (STOCK_CLASS[p.status] || 'b-mute') + '">' + esc(p.status === 'Check' ? 'Needs a check' : p.status) + '</span></div>' +
          covBar(p.inStock, p.ordered, p.status, true) +
          '<span class="small muted">' + (p.inStock == null ? 'Stock count missing' : '<strong style="color:var(--ink)">' + fmtNum(p.inStock) + '</strong> in stock for ' + fmtNum(p.ordered) + ' ordered' + (cov ? ' · ' + cov : '')) + '</span></div>';
      }).join('') : '<div class="empty">This school isn\'t in the inventory sheet yet.</div>') + '</section>';

    var logs = noSheets() ? (appTiles() ? '<section class="card span-all"><h2>Your apps</h2>' + appTiles() + '</section>' : '') : '<section class="card span-all"><h2>Logs</h2>' + logTiles(s) + '</section>';

    var people = mgr ? '<section class="card"><div class="card-head"><h2>People with access</h2></div>' +
      ((res.people && res.people.length) ? res.people.map(function (p) {
        return '<div class="person"><div class="avatar">' + esc(initials(p.name)) + '</div><div class="t"><b>' + esc(p.name) + '</b><span>' + esc(p.email) + '</span></div><span class="badge ' + (p.role === 'School Admin' ? 'b-good' : 'b-info') + '">' + esc(p.role) + '</span></div>';
      }).join('') : '<div class="empty">No Campus Manager or School Admin is assigned yet. Add them in the Users &amp; Roles sheet.</div>') + '</section>' : '';

    var activity = '<section class="card" style="gap:4px"><h2 style="margin-bottom:10px">Recent activity</h2>' + activityList(res.activity, false) + '</section>';

    var reg = '<section class="card"><div class="card-head"><h2>Registered info</h2>' + (res.registered && res.registered.updatedAt ? '<span class="hint">Updated ' + esc(relTime(res.registered.updatedAt)) + '</span>' : '') + '</div>' +
      regFacts(res.registered) + '</section>';

    var editor = mgr ? '<section class="card span-all"><div class="card-head"><h2>Edit registered info</h2><span class="hint">School Admins can edit this too</span></div>' + regForm(s.name, res.registered, true) + '</section>' +
      '<section class="card span-all" style="gap:6px"><div class="card-head" style="margin-bottom:8px"><h2>Change history</h2><span class="hint">Every save is kept</span></div><div id="history">' + historyList(res.history) + '</div></section>' : '';

    var contractsCard = docs ? contractRecords(s.name, res, mgr) : '';
    var ob = res.onboarding, obCard = onboardingCard(ob, s.name), obFirst = ob && ob.started && ob.done < ob.total;
    body.innerHTML = '<div class="grid">' + (obFirst ? obCard : '') + (s.health ? health : '') + contract + stock + contactsCard(s.name, res.contacts || [], res.contactHistory) + (res.programs ? programsCard(res.programs.list, res.programs.schoolId, true) : '') + storageCard(s.name, res.storage, res.storageHistory) + contractsCard + (can('logs') || role() === 'Campus Manager' ? logs : '') + (can('logs') || role() === 'Campus Manager' ? schoolLogCards(s, res.logRows) : '') + profileCard(res.profile) + schoolAssetsCard(res.profile) + marketingKitCard(s.name) + (mgr && useDb() ? brandCard(s.name) : '') + billingCard(res.billing, s.name) + (can('inventory') ? inventoryCard(res.inventory, s.name) : '') + (obFirst ? '' : obCard) + people + activity + reg + editor + '</div>';
  }

  function contractRecords(schoolName, res, editable) {
    var docs = res.docs || [];
    var rows = res.contracts || [];
    var hist = res.contractHistory || [];
    var docHtml = docs.length ? docs.map(function (d) {
      var u = safeUrl(d.url);
      return '<a class="rowlink" href="' + esc(u) + '" target="_blank" rel="noopener"><span class="tag">' + icon('file', 18) + '</span>' +
        '<span class="t"><b style="font-size:14px">' + esc(d.title) + '</b><span>' + esc(d.kind) + ' · ' + esc(d.type) + (d.signed ? ' · Signed' : '') + '</span></span>' + icon('ext', 16) + '</a>';
    }).join('') : '<div class="empty">No contract PDFs linked yet.</div>';

    var rowHtml = rows.length ? rows.map(function (c) {
      return '<div style="border-top:1px solid var(--border);padding:12px 0;display:flex;flex-direction:column;gap:8px">' +
        '<div class="card-head"><span style="display:flex;flex-direction:column;gap:3px"><b style="font-size:14px">' + esc(fmtDate(c.start, { month: 'short', year: 'numeric' })) + ' to ' + esc(fmtDate(c.end, { month: 'short', year: 'numeric' })) + '</b>' +
        '<span class="small muted">' + esc(c.type || 'Contract') + (c.note ? ' · ' + esc(c.note) : '') + '</span></span>' +
        '<span class="badge ' + (CONTRACT_CLASS[c.status] || 'b-mute') + '">' + esc(c.status) + '</span></div>' +
        (editable ? '<details><summary class="small" style="cursor:pointer;color:var(--link);font-weight:600">Edit this contract</summary>' +
        '<form class="form contract-edit" data-row="' + c.row + '" data-school="' + esc(schoolName) + '" style="margin-top:12px" novalidate><div class="fields">' +
        '<div class="field"><label for="ce-s-' + c.row + '">Start date</label><input id="ce-s-' + c.row + '" name="start" type="date" value="' + esc(c.start) + '" required></div>' +
        '<div class="field"><label for="ce-e-' + c.row + '">End date</label><input id="ce-e-' + c.row + '" name="end" type="date" value="' + esc(c.end) + '" required></div>' +
        '<div class="field"><label for="ce-t-' + c.row + '">Type</label><select id="ce-t-' + c.row + '" name="type"><option' + (c.type !== 'Lease' ? ' selected' : '') + '>Rental</option><option' + (c.type === 'Lease' ? ' selected' : '') + '>Lease</option></select></div>' +
        '<div class="field"><label for="ce-p-' + c.row + '">PDF link</label><input id="ce-p-' + c.row + '" name="pdf" type="url" value="' + esc(c.pdf) + '" placeholder="https://"></div>' +
        '<div class="field full"><label for="ce-n-' + c.row + '">Note</label><input id="ce-n-' + c.row + '" name="note" type="text" maxlength="300" value="' + esc(c.note) + '"></div>' +
        '</div><div class="row" style="justify-content:flex-end"><button type="submit" class="btn primary sm">Save contract</button></div></form></details>' : '') + '</div>';
    }).join('') : '<div class="empty">No contract periods on file.</div>';

    var histHtml = hist.length ? hist.map(function (h) {
      return '<div class="hist"><span class="dot" aria-hidden="true"></span><div class="t"><b>' + esc(h.field) + ' changed</b>' +
        '<span>' + (h.oldValue ? '<s>' + esc(h.oldValue) + '</s> to ' : '') + esc(h.newValue || '(blank)') + '</span>' +
        '<span>' + esc(h.by) + ' · ' + esc(relTime(h.at)) + '</span></div></div>';
    }).join('') : '<div class="empty">No contract changes yet. Edits and new contracts are recorded here.</div>';

    return '<section class="card span-all" aria-labelledby="cr-h"><div class="card-head"><h2 id="cr-h">Contract records</h2><span class="hint">' + (editable ? 'Managers only' : 'View only') + '</span></div>' +
      '<div class="grid" style="gap:28px">' +
      '<div style="display:flex;flex-direction:column;gap:4px;min-width:0"><span class="legend-title" style="margin-bottom:6px">Signed documents · ' + docs.length + '</span>' + docHtml + '</div>' +
      '<div style="display:flex;flex-direction:column;min-width:0"><span class="legend-title" style="margin-bottom:6px">Contract periods</span>' + rowHtml + '</div>' +
      '<div style="display:flex;flex-direction:column;gap:4px;min-width:0"><span class="legend-title" style="margin-bottom:6px">Change history</span>' + histHtml + '</div>' +
      '</div></section>';
  }

  function biggestLift(h) {
    var gaps = [['contract', 40 - h.contract, 'Get a current contract on file'], ['stock', 40 - h.stock, 'Restock this school'], ['tasks', 20 - h.tasks, 'Close out open CM tasks']]
      .sort(function (a, b) { return b[1] - a[1]; });
    return gaps[0][1] > 0 ? 'Biggest lift: ' + gaps[0][2].charAt(0).toLowerCase() + gaps[0][2].slice(1) + '.' : 'Everything looks healthy.';
  }

  /* ---------------------------------------------------------------- */
  /* Registered info                                                  */
  /* ---------------------------------------------------------------- */

  function regFacts(reg) {
    var fields = state.data.regFields || [];
    if (!reg) return '<div class="empty">The School Admin hasn\'t added registered info yet.</div>';
    var pick = ['office', 'contact', 'email', 'phone', 'moveIn', 'moveOut'];
    return '<dl class="facts">' + fields.filter(function (f) { return pick.indexOf(f.key) !== -1; }).map(function (f) {
      var v = reg[f.key];
      if (f.type === 'date' && v) v = fmtDate(v);
      return '<div><dt>' + esc(f.label) + '</dt><dd>' + (v ? esc(v) : '<span class="muted" style="font-weight:400">Not set</span>') + '</dd></div>';
    }).join('') + '</dl>';
  }

  function regForm(schoolName, reg, editable) {
    var fields = state.data.regFields || [];
    var r = reg || {};
    var groups = [
      { title: 'Housing office', keys: ['office', 'contact', 'title', 'email', 'phone', 'address'] },
      { title: 'Academic year dates', keys: ['moveIn', 'moveOut', 'notes'] }
    ];
    var full = ['office', 'address', 'notes'];
    var ph = { office: 'e.g. Housing & Residential Education', contact: 'Full name', title: 'e.g. Assistant Director', email: 'name@school.edu', phone: '(555) 555-5555', address: 'Street, city, state, ZIP', notes: 'Loading dock hours, building access, anything our crew should know' };
    var html = groups.map(function (g) {
      return '<div class="fields"><span class="legend-title">' + g.title + '</span>' + g.keys.map(function (k) {
        var f = fields.filter(function (x) { return x.key === k; })[0];
        if (!f) return '';
        var id = 'reg-' + k;
        var common = ' id="' + id + '" name="' + k + '" maxlength="' + (f.max || 500) + '"' + (editable ? '' : ' readonly');
        var input = k === 'notes' ?
          '<textarea' + common + ' rows="3" placeholder="' + esc(ph[k] || '') + '">' + esc(r[k] || '') + '</textarea>' :
          '<input' + common + ' type="' + (f.type === 'date' ? 'date' : f.type === 'email' ? 'email' : k === 'phone' ? 'tel' : 'text') + '" value="' + esc(r[k] || '') + '" placeholder="' + esc(ph[k] || '') + '">';
        return '<div class="field' + (full.indexOf(k) !== -1 ? ' full' : '') + '"><label for="' + id + '">' + esc(f.label) + (k === 'notes' ? ' <span class="muted" style="font-weight:400">(optional)</span>' : '') + '</label>' + input + '</div>';
      }).join('') + '</div>';
    }).join('');
    var saved = r.updatedAt ? 'Last saved ' + relTime(r.updatedAt) : 'Not saved yet';
    return '<form class="form" id="reg-form" data-school="' + esc(schoolName) + '" novalidate>' + html +
      (editable ? '<div class="formfoot"><span class="small muted" id="reg-saved">' + esc(saved) + '</span><div class="row"><button type="reset" class="btn">Discard</button><button type="submit" class="btn primary">Save changes</button></div></div>' : '') +
      '</form>';
  }

  function historyList(items) {
    if (!items || !items.length) return '<div class="empty">No changes yet.</div>';
    var undoable = role() !== 'Campus Manager';
    return items.map(function (h, i) {
      var change = h.oldValue || h.newValue ?
        '<span>' + (h.oldValue ? '<s>' + esc(h.oldValue) + '</s> to ' : 'Set to ') + esc(h.newValue || '(blank)') + '</span>' : '';
      return '<div class="hist' + (i === 0 ? ' latest' : '') + '"><span class="dot" aria-hidden="true"></span><div class="t"><b>' + esc(h.field) + ' changed</b>' + change +
        '<span>' + esc(h.by) + ' · ' + esc(relTime(h.at)) + (h.undone ? ' · Undone' : useDb() ? '' : ' · College Products notified') + '</span></div>' +
        (undoable && !h.undone ? '<button type="button" class="btn sm" data-action="undo" data-id="' + esc(h.id) + '">Undo</button>' : '') + '</div>';
    }).join('');
  }

  /* ---------------------------------------------------------------- */
  /* School Admin home                                                */
  /* ---------------------------------------------------------------- */

  // School portal tabs. Panels named here are filled by loadPortal once the data arrives.
  var PORTAL_TABS = [['overview', 'Overview'], ['season', 'Deliveries and pickups'], ['programs', 'Programs'], ['invoices', 'Invoices'], ['messages', 'Messages'], ['info', 'School info']];

  function viewAdminHome() {
    var d = state.data;
    var s = d.schools[0];
    if (!s) return '<div class="empty">No school is assigned to your account yet. Ask your College Products contact to set this up.</div>';
    var head = '<header class="schoolhead"><div class="who">' + brandMark(s.name) +
      '<div style="display:flex;flex-direction:column;gap:8px"><span class="eyebrow">' + greeting() + ', ' + esc(firstName(d.user.name)) + '</span><h1 class="h1">' + esc(s.name) + '</h1>' +
      '<div class="row" style="gap:8px"><span class="badge b-good">Partner school</span>' + s.products.map(function (p) { return '<span class="badge b-info">' + esc(p.label) + '</span>'; }).join('') + '</div></div></div></header>';
    var info = '<div class="row" style="align-items:flex-start;gap:20px">' +
      '<section class="card" style="flex:2 1 520px;padding:28px" aria-labelledby="reg-h"><div class="card-head" style="align-items:flex-start;flex-wrap:wrap">' +
      '<div style="display:flex;flex-direction:column;gap:6px"><h2 id="reg-h" style="font-family:var(--display);font-size:20px;font-weight:600;letter-spacing:-0.02em">Registered information</h2>' +
      '<p class="sub small" style="max-width:520px">Keep this current. College Products uses it for deliveries, print materials and move-in planning.</p></div>' +
      '<span class="badge b-good">' + icon('check', 14, 2.4) + 'You can edit this</span></div>' + regForm(s.name, d.registered, true) + '</section>' +
      '<div class="stack" style="flex:1 1 300px">' +
      (appTiles() ? '<section class="card"><h2>Your apps</h2>' + appTiles() + '</section>' : '') +
      (canEditContacts() || (d.contacts || []).length ? '<section class="card" style="gap:4px"><div class="card-head" style="margin-bottom:6px"><div style="display:flex;flex-direction:column;gap:4px"><h2>Contacts on file</h2><span class="hint">Who we reach out to</span></div>' +
        (canEditContacts() ? '<button type="button" class="btn sm" data-action="add-contact" data-school="' + esc(s.name) + '">' + icon('plus', 15, 2) + 'Add contact</button>' : '') + '</div>' +
        ((d.contacts || []).length ? d.contacts.map(function (ct) { return contactPerson(ct, canEditContacts()); }).join('') : '<div class="empty">No contacts on file yet. Add the people we should reach out to.</div>') +
        '<p class="small muted" style="margin:10px 0 0">' + (canEditContacts() ? 'Keep this list current. Every change is saved in your history.' : 'Something out of date? Let your College Products manager know.') + '</p></section>' : '') +
      '<section class="card" style="gap:6px"><div class="card-head" style="margin-bottom:8px"><h2>Change history</h2><span class="hint">Every save is kept</span></div><div id="history">' + historyList(d.history) + '</div></section>' +
      '<section class="helpcard"><h2 style="font-size:16px">Need something changed?</h2><p>Contract or product questions go to your College Products manager.</p></section>' +
      '</div></div>';
    // Without Supabase there is no portal data: the page stays as one view.
    if (!useDb()) return head + info;
    var cur = portalTabNow();
    var skel = '<div class="grid"><div class="skel" style="height:220px"></div><div class="skel" style="height:220px"></div><div class="skel" style="height:220px"></div></div>';
    var panel = function (id, html) {
      return '<div class="ptab-panel" role="tabpanel" id="ptp-' + id + '" aria-labelledby="ptt-' + id + '" tabindex="-1"' + (id === cur ? '' : ' hidden') + '>' + html + '</div>';
    };
    return head +
      '<div class="ptabs" role="tablist" aria-label="Portal sections">' + PORTAL_TABS.map(function (t) {
        var on = t[0] === cur;
        return '<button type="button" role="tab" class="ptab" id="ptt-' + t[0] + '" aria-controls="ptp-' + t[0] + '" aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '" data-action="portal-tab" data-tab="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>' +
      '<div id="portal-body">' +
      panel('overview', skel) + panel('season', skel) + panel('programs', skel) + panel('invoices', skel) +
      panel('messages', '<section class="card" aria-labelledby="msg-h"><div class="card-head"><h2 id="msg-h">Messages</h2><span class="hint">Your conversation with College Products</span></div>' + threadBox(s.name, 'school') + '</section>') +
      panel('info', info) + '</div>';
  }

  // The open tab is kept for this browser session, so a refresh comes back to it.
  function portalTabNow() {
    var t = '';
    try { t = sessionStorage.getItem('pangia.portalTab') || ''; } catch (e) { /* private mode */ }
    return PORTAL_TABS.some(function (x) { return x[0] === t; }) ? t : 'overview';
  }

  function portalTab(id, focus) {
    var tab = document.getElementById('ptt-' + id);
    if (!tab || tab.hidden) return;
    if (!state.tour) trackEv('view', 'portal:' + id, '', trackSchool());
    PORTAL_TABS.forEach(function (x) {
      var b = document.getElementById('ptt-' + x[0]), p = document.getElementById('ptp-' + x[0]);
      var on = x[0] === id;
      if (b) { b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
      if (p) p.hidden = !on;
    });
    try { sessionStorage.setItem('pangia.portalTab', id); } catch (e) { /* private mode */ }
    if (focus) tab.focus();
  }

  // Arrow keys, Home and End move between tabs.
  function portalTabKeys(e) {
    var t = e.target.closest && e.target.closest('.ptab');
    if (!t) return;
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.ptab')).filter(function (b) { return !b.hidden; });
    var i = tabs.indexOf(t), n = tabs.length, j = -1;
    if (e.key === 'ArrowRight') j = (i + 1) % n;
    else if (e.key === 'ArrowLeft') j = (i - 1 + n) % n;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = n - 1;
    if (j < 0) return;
    e.preventDefault();
    portalTab(tabs[j].getAttribute('data-tab'), true);
  }

  /* ---------------------------------------------------------------- */
  /* School portal cards (School Admins, Supabase only)               */
  /* ---------------------------------------------------------------- */

  function loadPortal() {
    var s = state.data && state.data.schools[0];
    var box = $('#portal-body');
    if (!s || !box) return;
    loadThreadInto(s.name, 'school');
    var bar = document.querySelector('.ptabs');
    if (bar && !bar._keys) { bar.addEventListener('keydown', portalTabKeys); bar._keys = true; }
    // A School Admin who is also the Campus Manager gets the full, editable logs in place of the read-only tables.
    var cmLogs = state.data.user.alsoCm ? PangiaDB.loadLogRows(s.name, false).then(null, function (err) { console.warn('Log rows failed', err.detail || err); return null; }) : Promise.resolve(null);
    var fill = function (id, html) { var el = document.getElementById('ptp-' + id); if (el) el.innerHTML = html; };
    Promise.all([PangiaDB.portalData(s.name), cmLogs]).then(function (both) {
      var p = both[0];
      p.logRows = both[1];
      p.openTasks = s.openTasks;
      var parts = portalCards(p);
      ['overview', 'season', 'programs', 'invoices'].forEach(function (id) { fill(id, parts[id] || ''); });
      // No invoices for this school: hide that tab, and leave it if it was open.
      var inv = document.getElementById('ptt-invoices');
      if (inv) inv.hidden = !parts.invoices;
      if (!parts.invoices && portalTabNow() === 'invoices') portalTab('overview');
    }, function (err) {
      ['overview', 'season', 'programs', 'invoices'].forEach(function (id) { fill(id, '<div class="empty">' + esc(err.message) + '</div>'); });
    });
  }

  // Opens the tab that holds the given heading id, scrolls to its card and highlights it for a moment.
  function portalJump(target) {
    var h = document.getElementById(target);
    var card = h && (h.closest('.card') || h);
    if (!card) return;
    var pane = card.closest('.ptab-panel');
    if (pane && pane.hidden) portalTab(pane.id.replace(/^ptp-/, ''));
    card.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    card.classList.add('flash');
    setTimeout(function () { card.classList.remove('flash'); }, 1600);
  }

  // "Learn more" text for each program, from collegeproducts.com/partner-with-us. Overview, then how it works.
  var PROGRAM_INFO = {
    rental32: { about: 'Students and families rent a MicroChill 3.2 combo (fridge, freezer and microwave in one) online. It costs your university nothing, and your school earns a share of every rental.',
      steps: ['A 15 minute intro call about your halls', 'We build your school\'s ordering page and ready-made student and family materials', 'Students order online', 'We deliver and set up before move-in, service units during the year and pick them up at year end'] },
    lease32: { about: 'Your university leases MicroChill 3.2 combos for university-owned rooms, so you never buy them. Yearly costs are predictable and can be part of the housing rate.',
      steps: ['An intro call about your halls, room counts and budget cycle', 'A proposal with equipment, lease terms and a delivery plan', 'We install before move-in', 'We service units during the term and handle pickup, storage or swap-out on your schedule'] },
    fridge: { about: 'Students and families rent a MicroChill refrigerator online. Delivered, serviced and picked up by us, at no cost to your university.',
      steps: ['A 15 minute intro call', 'We set up your ordering page and student materials', 'Students order online', 'We deliver before move-in and pick up at year end'] },
    loft: { about: 'Students rent loft kits that our crews install in their rooms before move-in. More floor space for students, and no lofting work for your facilities team.',
      steps: ['A 15 minute intro call about your beds and halls', 'We set up your ordering page and student materials', 'Students order online', 'Our crews install before move-in and remove the kits at year end'] },
    beds: { about: 'Bed frames for student rooms, delivered and set up by our crews. Ask us how this can work for your halls.',
      steps: ['A 15 minute intro call about your halls and room counts', 'A proposal that fits your schedule', 'Delivery and setup before students arrive'] },
    safes: { about: 'Students rent a room safe for laptops, IDs and valuables. Ordered online, delivered and picked up by us, at no cost to your university.',
      steps: ['A 15 minute intro call', 'We add safes to your ordering page and student materials', 'Students order online', 'We deliver before move-in and pick up at year end'] },
    moving: { about: 'We remove room furniture (beds, desks, dressers and wardrobes), store it off-site and bring it back room by room. Every item is logged from removal to return.',
      steps: ['A walkthrough of your building, room counts and dates', 'A move plan with a schedule and quote', 'Removal and storage while work is done', 'Return and setup before students move in'] }
  };

  // "Your programs": what a school has with us, and what else we offer. Portal: "Learn more" and "I'm interested". Managers: Auto, On or Off.
  function programsCard(list, schoolId, manage) {
    if (!list || !list.length) return '';
    var row = function (x) {
      var right, info = !manage && !x.active && PROGRAM_INFO[x.program];
      if (manage) {
        var v = x.set === true ? 'on' : x.set === false ? 'off' : 'auto';
        right = '<select class="input" style="width:auto;padding:4px 8px;font-size:12px" data-program="' + esc(x.program) + '" data-school-id="' + esc(schoolId) + '" aria-label="' + esc(x.name) + '">' +
          '<option value="auto"' + (v === 'auto' ? ' selected' : '') + '>Auto (' + (x.auto ? 'active' : 'not active') + ')</option>' +
          '<option value="on"' + (v === 'on' ? ' selected' : '') + '>Active</option>' +
          '<option value="off"' + (v === 'off' ? ' selected' : '') + '>Not active</option></select>';
      } else if (x.active) {
        right = '<span class="badge sm b-good">Active</span>';
      } else {
        right = (info ? '<button type="button" class="prog-more" data-action="program-more" aria-expanded="false" aria-controls="pm-' + esc(x.program) + '">Learn more</button>' : '') +
          (x.interested ? '<span class="small muted">We\'ll be in touch</span>'
            : '<button type="button" class="btn sm" style="padding:3px 10px;font-size:12px" data-action="program-interest" data-program="' + esc(x.program) + '" data-school-id="' + esc(schoolId) + '">I\'m interested</button>');
      }
      return '<div style="border-top:1px solid var(--line)">' +
        '<div class="row" style="justify-content:space-between;flex-wrap:nowrap;gap:10px;padding:8px 0' + (x.active || manage ? '' : ';opacity:.85') + '">' +
        '<span style="flex:1;min-width:0' + (x.active ? ';font-weight:600' : '') + '">' + esc(x.name) +
        (manage && x.interested ? '<div style="margin-top:4px"><span class="badge sm b-info">Interested ' + esc(fmtDate(String(x.interestedAt || '').slice(0, 10))) + '</span></div>' : '') +
        '</span><span class="row" style="gap:8px;flex-wrap:nowrap;flex-shrink:0">' + right + '</span></div>' +
        (info ? '<div class="prog-info" id="pm-' + esc(x.program) + '"><div><div class="prog-bubble"><p>' + esc(info.about) + '</p><b class="small">How it works</b><ol>' +
          info.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
          (x.interested ? '' : '<p class="small muted" style="margin:0">Click <b>I\'m interested</b> and our team will reach out to set up a short call.</p>') + '</div></div></div>' : '') +
        '</div>';
    };
    var mine = list.filter(function (x) { return x.active; }), rest = list.filter(function (x) { return !x.active; });
    return '<section class="card" id="programs-card" aria-labelledby="pt-prog"><div class="card-head"><h2 id="pt-prog">' + (manage ? 'Programs' : 'Your programs') + '</h2><span class="hint">' +
      (manage ? 'Auto uses pricing, contracts and orders' : 'With College Products') + '</span></div>' +
      (manage ? list.map(row).join('') : mine.map(row).join('') + rest.map(row).join('')) + '</section>';
  }

  function redrawPrograms(list, schoolId, manage) {
    var old = document.getElementById('programs-card');
    if (!old) return;
    var t = document.createElement('div'); t.innerHTML = programsCard(list, schoolId, manage);
    if (t.firstChild) old.replaceWith(t.firstChild);
  }

  function portalCards(p) {
    var seasonRow = function (label, doneWord, x, dueLabel) {
      if (!x || !x.orders) return '<div class="row" style="justify-content:space-between"><b>' + label + '</b><span class="small muted">No orders yet</span></div>';
      var pct = Math.round(x.done / x.orders * 100);
      return '<div style="display:flex;flex-direction:column;gap:6px"><div class="row" style="justify-content:space-between"><b>' + label + '</b>' +
        '<span class="small">' + fmtNum(x.done) + ' of ' + fmtNum(x.orders) + ' orders ' + doneWord + '</span></div>' +
        '<div class="sprog"><i class="' + (pct === 100 ? 'good' : '') + '" style="width:' + pct + '%"></i></div>' +
        '<span class="small muted">' + fmtNum(x.unitsDone) + ' of ' + fmtNum(x.units) + ' units' + (x.due ? ' · ' + dueLabel + ' ' + esc(fmtYmd(x.due)) : '') + '</span></div>';
    };
    var se = p.season || {};
    var season = '<section class="card" aria-labelledby="pt-season"><div class="card-head"><h2 id="pt-season">Deliveries and pickups</h2><span class="hint">This school year</span></div>' +
      seasonRow('Move-in deliveries', 'delivered', se.delivery, 'move-in') +
      seasonRow('Fall pickups', 'picked up', se.fall, '') +
      seasonRow('Spring pickups', 'picked up', se.spring, 'move-out') + '</section>';

    var stock = '<section class="card" aria-labelledby="pt-stock"><div class="card-head"><h2 id="pt-stock">Rental units</h2><span class="hint">Ordered this year and on hand</span></div>' +
      (p.stock.length ? '<div style="display:grid;grid-template-columns:1fr auto auto;gap:10px 18px;align-items:baseline">' +
        '<span class="small muted">Product</span><span class="small muted" style="text-align:right">Ordered</span><span class="small muted" style="text-align:right">On hand</span>' +
        p.stock.map(function (x) {
          return '<b style="font-weight:600">' + esc(x.label) + '</b><span style="text-align:right">' + fmtNum(x.ordered) + '</span>' +
            '<span style="text-align:right">' + (x.inStock == null ? '<span class="small muted">Not counted</span>' : fmtNum(x.inStock)) + '</span>';
        }).join('') + '</div>' : '<div class="empty">No rental units on file for this school yet.</div>') + '</section>';

    var c = p.contract;
    var contract;
    if (!c) contract = '<section class="card" aria-labelledby="pt-contract"><h2 id="pt-contract">Contract</h2><div class="empty">No contract on file yet.</div></section>';
    else {
      var left = c.end ? Math.ceil((new Date(c.end + 'T12:00:00') - new Date()) / 86400000) : null;
      var pdf = safeUrl(c.pdf);
      var docs = (c.docs || []).map(function (d) { var u = safeUrl(d.url); return u ? '<a class="plink" href="' + esc(u) + '" target="_blank" rel="noopener">' + icon('file', 15, 2) + '<span>' + esc(d.title || 'Contract document') + '</span></a>' : ''; }).join('');
      contract = '<section class="card" aria-labelledby="pt-contract"><div class="card-head"><h2 id="pt-contract">Contract</h2>' + (c.type ? '<span class="badge b-info">' + esc(c.type) + '</span>' : '') + '</div>' +
        '<div class="row" style="gap:24px"><div><span class="small muted">Start</span><div><b>' + esc(c.start ? fmtYmd(c.start) : 'Not set') + '</b></div></div>' +
        '<div><span class="small muted">End</span><div><b>' + esc(c.end ? fmtYmd(c.end) : 'Not set') + '</b></div></div>' +
        (left != null ? '<div><span class="small muted">Time left</span><div><b>' + (left > 0 ? fmtNum(left) + ' days' : 'Ended') + '</b></div></div>' : '') + '</div>' +
        (pdf ? '<a class="plink" href="' + esc(pdf) + '" target="_blank" rel="noopener">' + icon('file', 15, 2) + '<span>Signed contract (PDF)</span></a>' : '') + docs + '</section>';
    }

    var invoices = '';
    if (p.invoices.length || (c && /lease/i.test(c.type || ''))) {
      var today = todayYmd();
      invoices = '<section class="card span-all" aria-labelledby="pt-inv"><div class="card-head"><h2 id="pt-inv">Invoices</h2><span class="hint">Sent by College Products</span></div>' +
        (p.invoices.length ? '<div class="scroll"><table data-tf="pt-inv" data-tf-cols="Status@status"><thead><tr><th>Invoice</th><th>Date</th><th>For</th><th style="text-align:right">Total</th><th>Status</th></tr></thead><tbody>' +
          p.invoices.map(function (i) {
            var st = i.status === 'Paid' ? '<span class="badge b-good">Paid</span>' : i.due && i.due < today ? '<span class="badge b-bad">Overdue</span>' : '<span class="badge b-warn">Due ' + esc(i.due ? fmtYmd(i.due) : '') + '</span>';
            return '<tr data-f-status="' + (i.status === 'Paid' ? 'Paid' : i.due && i.due < today ? 'Overdue' : 'Due') + '"><td><b>' + esc(i.number || '') + '</b>' + (i.po ? '<div class="small muted">PO ' + esc(i.po) + '</div>' : '') + '</td><td class="small">' + esc(i.date ? fmtYmd(i.date) : '') + '</td><td class="small">' + esc(i.period || '') + '</td>' +
              '<td style="text-align:right">' + usd(i.total) + '</td><td>' + st + '</td></tr>';
          }).join('') + '</tbody></table></div>' : '<div class="empty">No invoices yet.</div>') + '</section>';
    }

    var kit = '', kitLinks = '';
    if (p.kit.length) {
      var k = p.kit[0], u = safeUrl(k.url);
      if (u) {
        var part = function (folder, label, note) {
          return '<a class="plink" href="' + esc(u.replace(/\/$/, '') + '/' + encodeURIComponent(folder)) + '" target="_blank" rel="noopener">' + icon('ext', 15, 2) + '<span><b>' + label + '</b> <span class="muted small">' + note + '</span></span></a>';
        };
        kitLinks = '<div class="card-head"><h3 style="margin:0;font-size:14px">Digital kit</h3><a href="' + esc(u) + '" target="_blank" rel="noopener">Open kit</a></div>' +
          '<p class="small muted" style="margin:0">' + esc(k.title) + '</p>' +
          part('01_Social', 'Social posts', 'Ready to share') + part('02_Emails', 'Emails to students', 'HTML and PNG') + part('03_Website_Placement', 'Website placement', 'Blurbs, snippets, banners');
      }
    }
    kit = '<section class="card" aria-labelledby="pt-kit"><h2 id="pt-kit">Marketing material</h2>' + kitLinks + marketingForm(p) + '</section>';
    state.portal = p;
    // One entry per portal tab. Overview: charts and units in the main column, the kit and our people beside them.
    var logs = p.logRows ? '<div class="grid">' + schoolLogCards(state.data.schools[0], p.logRows) + '</div>' : portalLogCards(p.logs);
    return {
      overview: portalDashboard(p) + stock + '</div>' + rentalsCard(p) + '</div><div class="stack portal-side">' + kit + collegeCard(p.collegeContacts) + '</div></div>',
      season: '<div class="stack">' + season + logs + '</div>',
      programs: programsCard(p.programs, p.schoolId, false) || '<div class="empty">No programs to show yet.</div>',
      invoices: invoices
    };
  }

  // Printed material a School Admin can reorder. The request is saved and Managers get an email.
  function marketingForm(p) {
    var row = function (key, label) {
      return '<div class="qtyrow"><label for="mk-' + key + '">' + label + '</label><span class="qty"><button type="button" class="btn sm" data-action="mk-step" data-for="mk-' + key + '" data-by="-1" aria-label="Fewer: ' + label.toLowerCase() + '">-</button>' +
        '<input id="mk-' + key + '" name="' + key + '" type="number" inputmode="numeric" min="0" max="10000" step="1" value="0">' +
        '<button type="button" class="btn sm" data-action="mk-step" data-for="mk-' + key + '" data-by="1" aria-label="More: ' + label.toLowerCase() + '">+</button></span></div>';
    };
    return '<form id="mk-form" class="mkform" data-school-id="' + esc(p.schoolId) + '"><h3 style="margin:0;font-size:14px">Reorder printed material</h3>' +
      row('rack', 'Rack cards') + row('posters', 'Posters') + row('other', 'Other') +
      '<div class="field" id="mk-other-item" hidden><label for="mk-item">What is the other item?</label><input id="mk-item" name="what" maxlength="200" placeholder="For example, table tents"></div>' +
      '<div class="field"><label for="mk-note">Note <span class="muted" style="font-weight:400">(optional)</span></label><textarea id="mk-note" name="note" rows="2" maxlength="1000" placeholder="When you need them, or where to send them"></textarea></div>' +
      '<button type="submit" class="btn primary">Send request</button></form><div id="mk-past">' + marketingPast(p.marketing) + '</div>';
  }
  function marketingPast(list) {
    if (!list || !list.length) return '';
    return '<h3 style="margin:0 0 6px;font-size:14px">Past requests</h3>' + list.map(function (m) {
      var bits = [m.rack ? fmtNum(m.rack) + ' rack cards' : '', m.posters ? fmtNum(m.posters) + ' posters' : '', m.other ? fmtNum(m.other) + ' ' + m.item : ''].filter(Boolean).join(', ');
      return '<div class="small" style="padding:6px 0;border-top:1px solid var(--border)"><b>' + esc(bits) + '</b><div class="muted">' + esc(relTime(m.at)) + (m.by ? ' by ' + esc(m.by) : '') + '</div></div>';
    }).join('');
  }
  function mkOtherShown() { var o = $('#mk-other'), f = $('#mk-other-item'); if (o && f) { f.hidden = !(Number(o.value) > 0); $('#mk-item').required = !f.hidden; } }

  var RENTAL_STATUS = { processing: ['Ordered', 'b-info'], 'on-hold': ['On hold', 'b-warn'], delivered: ['Delivered', 'b-good'], completed: ['Delivered', 'b-good'] };
  var SEASON_MONTHS = ['Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb'];

  // Key numbers and two charts at the top of the portal.
  function portalDashboard(p) {
    var se = p.season || {}, today = todayYmd();
    var units = 0;
    p.rentals.forEach(function (o) { o.lines.forEach(function (l) { units += l.qty; }); });
    var del = se.delivery, spr = se.spring;
    var next = [[del && del.due, 'move-in'], [spr && spr.due, 'move-out']].filter(function (d) { return d[0] && d[0] >= today; }).sort(function (a, b) { return a[0].localeCompare(b[0]); })[0];
    var days = next ? Math.round((new Date(next[0] + 'T12:00:00') - new Date(today + 'T12:00:00')) / 86400000) : null;
    // Each number jumps to the card with its details (target is that card's heading id).
    var kpi = function (label, value, note, target) {
      var inner = '<span class="label">' + esc(label) + '</span><span class="value">' + esc(value) + '</span>' + (note ? '<span class="small muted">' + esc(note) + '</span>' : '');
      return target ? '<button type="button" class="kpi" data-action="portal-jump" data-target="' + target + '" aria-label="' + esc(label + ': ' + value + '. Show details') + '">' + inner + '</button>' : '<div class="kpi">' + inner + '</div>';
    };
    var kpis = '<div class="kpis" style="margin-bottom:20px">' +
      kpi('Active rentals', fmtNum(p.rentals.length), fmtNum(units) + ' units', 'pt-rent') +
      kpi('Open CM tasks', p.openTasks == null ? 'None' : fmtNum(p.openTasks), p.openTasks == null ? 'No CM Log linked yet' : p.openTasks ? 'Pending on your CM Log' : 'All caught up', p.logRows ? 'lg-cm-h' : p.logs && (p.logs.cm || []).length ? 'pl-cm-h' : '') +
      (p.logs && (p.logs.collection || []).length
        ? kpi('Open pickups', fmtNum(p.logs.collection.filter(function (r) { return LOG_OPEN.test(r.status || ''); }).length), 'of ' + fmtNum(p.logs.collection.length) + ' on your Collection Log', p.logRows ? 'lg-col-h' : 'pl-col-h')
        : kpi('Pickups left', spr && spr.orders ? fmtNum(spr.orders - spr.done) : '0', spr && spr.orders ? 'of ' + fmtNum(spr.orders) + ' spring pickups' : 'None scheduled', 'pt-season')) +
      kpi(next ? 'Days to ' + next[1] : 'Next date', next ? fmtNum(days) : 'Not set', next ? fmtYmd(next[0]) : 'Add move-in and move-out dates on the School info tab', next ? 'pt-season' : 'reg-h') + '</div>';

    // Rentals per month: this season against last season.
    var mo = p.monthly || {}, a = mo.this || [], b = mo.last || [];
    var max = Math.max.apply(null, [1].concat(a, b));
    var curIdx = (new Date().getMonth() + 12 - 2) % 12;
    var bars = SEASON_MONTHS.map(function (m, i) {
      var h = function (v) { return Math.max(v ? 3 : 0, Math.round((v || 0) / max * 120)); };
      var tip = m + ': ' + fmtNum(a[i] || 0) + ' this season, ' + fmtNum(b[i] || 0) + ' last season';
      return '<div style="display:flex;flex-direction:column;align-items:center;gap:6px;flex:1;min-width:0" title="' + esc(tip) + '">' +
        '<div style="display:flex;align-items:flex-end;gap:2px;height:124px">' +
        '<i style="display:block;width:9px;border-radius:3px 3px 0 0;background:var(--border-strong, rgba(127,127,127,.35));height:' + h(b[i]) + 'px"></i>' +
        (i <= curIdx ? '<i style="display:block;width:9px;border-radius:3px 3px 0 0;background:var(--brand, #0b5394);height:' + h(a[i]) + 'px"></i>' : '<i style="display:block;width:9px"></i>') +
        '</div><span class="small muted">' + m + '</span></div>';
    }).join('');
    var thisTotal = a.reduce(function (s, v) { return s + (v || 0); }, 0), lastTotal = b.reduce(function (s, v) { return s + (v || 0); }, 0);
    var trend = '<section class="card" aria-labelledby="pt-trend"><div class="card-head"><h2 id="pt-trend">Rentals over time</h2><span class="hint">Orders per month, March to February</span></div>' +
      '<div role="img" aria-label="' + esc('Rentals this season: ' + fmtNum(thisTotal) + '. Last season: ' + fmtNum(lastTotal) + '.') + '" style="display:flex;gap:4px">' + bars + '</div>' +
      '<div class="row" style="gap:16px"><span class="small"><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:var(--brand, #0b5394);margin-right:6px"></i>This season: <b>' + fmtNum(thisTotal) + '</b></span>' +
      '<span class="small"><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:var(--border-strong, rgba(127,127,127,.35));margin-right:6px"></i>Last season: <b>' + fmtNum(lastTotal) + '</b></span></div></section>';

    // Rentals by product, from this year's orders.
    var prods = p.stock.filter(function (x) { return x.ordered > 0; });
    var pmax = Math.max.apply(null, [1].concat(prods.map(function (x) { return x.ordered; })));
    var byProduct = '<section class="card" aria-labelledby="pt-prod"><div class="card-head"><h2 id="pt-prod">Rentals by product</h2><span class="hint">Ordered this year</span></div>' +
      (prods.length ? '<div style="display:flex;flex-direction:column;gap:10px">' + prods.map(function (x) {
        return '<div style="display:grid;grid-template-columns:110px 1fr 48px;gap:10px;align-items:center"><span class="small" style="font-weight:600">' + esc(x.label) + '</span>' +
          '<div class="sprog"><i class="alt" style="width:' + Math.round(x.ordered / pmax * 100) + '%"></i></div><span class="small" style="text-align:right">' + fmtNum(x.ordered) + '</span></div>';
      }).join('') + '</div>' : '<div class="empty">No rentals ordered yet this year.</div>') + '</section>';

    // The charts open the portal grid. portalCards adds the other cards and closes it, so they all pack together.
    return kpis + '<div class="portal-cols"><div class="stack portal-main">' + trend + '<div class="portal-pair">' + byProduct;
  }

  // The school's Campus Managers, with contact details.
  function campusCard(list) {
    return '<section class="card" aria-labelledby="pt-cm"><div class="card-head"><h2 id="pt-cm">Your Campus Manager</h2><span class="hint">Your contact on campus</span></div>' +
      ((list || []).length ? list.map(function (c) {
        var tel = String(c.phone || '').replace(/[^0-9+]/g, '');
        return '<div style="display:flex;flex-direction:column;gap:6px"><b>' + esc(c.name) + '</b>' +
          (c.email ? '<a class="plink" href="mailto:' + esc(c.email) + '">' + icon('mail', 15, 2) + '<span>' + esc(c.email) + '</span></a>' : '') +
          (c.phone ? '<a class="plink" href="tel:' + esc(tel) + '">' + icon('phone', 15, 2) + '<span>' + esc(c.phone) + '</span></a>' : '') + '</div>';
      }).join('') : '<div class="empty">No Campus Manager is assigned yet. Send us a message below and we\'ll connect you.</div>') + '</section>';
  }

  // College Products people a Manager marks on Users and Roles. Same list for every school.
  function collegeCard(list) {
    // Whoever has "Systems" in their title is who schools contact when something isn't working.
    var sys = (list || []).filter(function (c) { return /systems/i.test(c.title || '') && c.email; })[0];
    return '<section class="card" aria-labelledby="pt-cp"><div class="card-head"><h2 id="pt-cp">College Products contacts</h2><span class="hint">Reach out any time</span></div>' +
      (sys ? '<p class="small" style="margin:0 0 14px">Something not working in Pangia or the apps? <a href="mailto:' + esc(sys.email) + '">Email ' + esc(String(sys.name).split(' ')[0]) + '</a>.</p>' : '') +
      ((list || []).length ? '<div style="display:flex;flex-direction:column;gap:14px">' + list.map(function (c) {
        var tel = String(c.phone || '').replace(/[^0-9+]/g, '');
        return '<div style="display:flex;flex-direction:column;gap:6px"><div><b>' + esc(c.name) + '</b>' + (c.title ? '<div class="small muted">' + esc(c.title) + '</div>' : '') + '</div>' +
          (c.email ? '<a class="plink" href="mailto:' + esc(c.email) + '">' + icon('mail', 15, 2) + '<span>' + esc(c.email) + '</span></a>' : '') +
          (c.phone ? '<a class="plink" href="tel:' + esc(tel) + '">' + icon('phone', 15, 2) + '<span>' + esc(c.phone) + '</span></a>' : '') + '</div>';
      }).join('') + '</div>' : '<div class="empty">Send us a message below and the right person will get back to you.</div>') + '</section>';
  }

  function rentalRows(list) {
    var q = norm(state.rentQ || '');
    var rows = list.filter(function (o) { return !q || norm(o.number + ' ' + o.student + ' ' + o.hall + ' ' + o.room + ' ' + o.lines.map(function (l) { return l.name + ' ' + l.term; }).join(' ')).indexOf(q) !== -1; });
    if (!rows.length) return '<tr><td colspan="8"><div class="empty">' + (list.length ? 'No rentals match.' : 'No active rentals this season yet.') + '</div></td></tr>';
    return rows.map(function (o) {
      var st = RENTAL_STATUS[o.status] || [o.status, 'b-mute'];
      var terms = o.lines.map(function (l) { return l.term; }).filter(function (t, i, all) { return t && all.indexOf(t) === i; }).join(', ');
      return '<tr data-f-hall="' + esc(hallName(list, o.hall)) + '"><td><b>' + (o.student ? esc(o.student) : 'Not set') + '</b></td><td>' + hallRoom(o) + '</td>' +
        '<td>' + o.lines.map(function (l) { return esc((l.qty !== 1 ? fmtNum(l.qty) + ' x ' : '') + l.name); }).join('<br>') + '</td><td>' + orNone(o.upgrades) + '</td><td>' + planBadge(o.plan) + '</td>' +
        '<td class="small">' + esc(terms || 'Not set') + '</td><td><b>#' + esc(o.number) + '</b><div class="small muted">' + esc(fmtYmd(o.placed)) + '</div></td><td><span class="badge ' + st[1] + '">' + esc(st[0]) + '</span></td></tr>';
    }).join('');
  }

  // Every active rental this season, with who it is for.
  function rentalsCard(p) {
    return '<section class="card" aria-labelledby="pt-rent"><div class="card-head" style="flex-wrap:wrap;gap:10px"><div><h2 id="pt-rent">Active rentals</h2>' +
      '<span class="small muted">' + fmtNum(p.rentals.length) + ' orders this season, newest first</span></div>' +
      '<div class="row" style="gap:8px"><input type="search" id="rent-q" placeholder="Search student, hall or item" aria-label="Search rentals" value="' + esc(state.rentQ || '') + '" style="width:220px">' +
      '<button type="button" class="btn" data-action="rentals-csv"' + (p.rentals.length ? '' : ' disabled') + '>' + icon('file', 16, 2) + 'Download CSV</button></div></div>' +
      '<div class="scroll"><table data-tf="rentals" data-tf-page="25" data-tf-cols="Hall@hall,Item,Refund plan,Term,Status" data-tf-q="0"><thead><tr><th>Student</th><th>Hall and room</th><th>Item</th><th>Upgrades</th><th>Refund plan</th><th>Term</th><th>Order</th><th>Status</th></tr></thead><tbody id="rent-rows">' + rentalRows(p.rentals) + '</tbody></table></div></section>';
  }

  /* ---------------------------------------------------------------- */
  /* Log tables (phase 1: a copy of the Google Sheets)                */
  /* ---------------------------------------------------------------- */

  var LOG_OPEN = /^(pending|partial)/i;
  function logStatusBadge(st) {
    var c = /^(completed|collected|delivered)/i.test(st) ? 'b-good' : /^pending/i.test(st) ? 'b-warn' : /^partial/i.test(st) ? 'b-info' : 'b-mute';
    return st ? '<span class="badge sm ' + c + '">' + esc(st) + '</span>' : '<span class="muted small">Not set</span>';
  }
  // Students type their hall by hand, so one hall comes in several spellings. Names made of the same words are one hall:
  // "Clinton Hall North", "Clinton NorthHall" and "North Clinton" match. Real misspellings are left as they are.
  function hallKey(h) {
    var words = String(h || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/['\u2019.]/g, '').replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);
    var core = words.filter(function (w) { return !/^(the|halls?|residence|dorm|dormitory)$/.test(w); });
    return (core.length ? core : words).sort().join(' ');
  }
  // The most used spelling of each hall in a list of rows, by key.
  function hallNames(rows) {
    if (rows._halls) return rows._halls;
    var seen = {}, out = {};
    rows.forEach(function (r) { var h = String(r.hall || '').trim(), k = hallKey(h); if (k) { seen[k] = seen[k] || {}; seen[k][h] = (seen[k][h] || 0) + 1; } });
    Object.keys(seen).forEach(function (k) { out[k] = Object.keys(seen[k]).sort(function (x, y) { return seen[k][y] - seen[k][x] || (x < y ? -1 : 1); })[0]; });
    return rows._halls = out;
  }
  function hallName(rows, h) { return hallNames(rows)[hallKey(h)] || ''; }
  function hallRoom(r) { return esc([r.hall, r.room].filter(Boolean).join(', ')) || '<span class="muted">Not set</span>'; }

  // Rental Refund Plan. Blank means neither the order nor the log says.
  function planBadge(v) { return v === 'Active' ? '<span class="badge sm b-good">Active</span>' : v === 'Inactive' ? '<span class="badge sm b-mute">Inactive</span>' : '<span class="muted small">Not set</span>'; }
  function orNone(v) { return v ? esc(v) : '<span class="muted small">None</span>'; }

  // Columns per table. staff: CM and Collection Logs with student details. portal: School Admins, no pay or staff notes.
  var LOG_COLS = {
    cm: [
      ['Student', function (r) { return '<b>' + esc(r.student || 'Not set') + '</b>' + (r.phone ? '<div class="small muted">' + esc(r.phone) + '</div>' : ''); }],
      ['Hall and room', hallRoom],
      ['Task', function (r) { return esc(r.action) + (r.upgrades ? '<div class="small muted">' + esc(r.upgrades) + '</div>' : '') + (r.taskNotes ? '<div class="small muted">' + esc(r.taskNotes) + '</div>' : ''); }],
      ['Priority', function (r) { return esc(r.priority); }],
      ['Added', function (r) { return '<span class="small">' + esc(r.added ? fmtYmd(r.added) : '') + '</span>'; }],
      ['Status', function (r) { return logStatusBadge(r.status); }],
      ['Completed', function (r) { return '<span class="small">' + esc([r.completedBy, r.completed ? fmtYmd(r.completed) : ''].filter(Boolean).join(', ')) + '</span>'; }],
      ['Notes', function (r) { return r.notes ? '<span class="small">' + esc(r.notes) + '</span>' : ''; }]
    ],
    cmPay: [
      ['Pay', function (r) { return r.pay ? '<span class="small">' + esc([r.pay.type, r.pay.perJob, r.pay.hours ? r.pay.hours + ' h' : ''].filter(Boolean).join(', ')) + '</span>' + (r.pay.paid ? '<div class="small muted">Paid ' + esc(fmtYmd(r.pay.paid)) + (r.pay.paidBy ? ' by ' + esc(r.pay.paidBy) : '') + '</div>' : '') : ''; }]
    ],
    collection: [
      ['Student', function (r) { return '<b>' + esc(r.student || 'Not set') + '</b>' + (r.phone ? '<div class="small muted">' + esc(r.phone) + '</div>' : ''); }],
      ['Hall and room', hallRoom],
      ['Product', function (r) { return esc(r.product) + (r.upgrades ? '<div class="small muted">' + esc(r.upgrades) + '</div>' : ''); }],
      ['Run', function (r) { return esc(r.run); }],
      ['Status', function (r) { return logStatusBadge(r.status); }],
      ['Collected', function (r) { return '<span class="small">' + esc([r.collectedBy, r.collected ? fmtYmd(r.collected) : ''].filter(Boolean).join(', ')) + '</span>'; }],
      ['Notes', function (r) { return r.notes ? '<span class="small">' + esc(r.notes) + '</span>' : ''; }]
    ],
    portalCm: [
      ['Student', function (r) { return '<b>' + esc(r.student || 'Not set') + '</b>' + (r.phone ? '<div class="small muted">' + esc(r.phone) + '</div>' : ''); }],
      ['Hall and room', hallRoom],
      ['Task', function (r) { return esc(r.action); }],
      ['Item', function (r) { return r.item ? esc(r.item) : '<span class="muted small">Not set</span>'; }],
      ['Upgrades', function (r) { return orNone(r.upgrades); }],
      ['Refund plan', function (r) { return planBadge(r.plan); }],
      ['Added', function (r) { return '<span class="small">' + esc(r.added ? fmtYmd(r.added) : '') + '</span>'; }],
      ['Status', function (r) { return logStatusBadge(r.status); }],
      ['Completed', function (r) { return '<span class="small">' + esc(r.completed ? fmtYmd(r.completed) : '') + '</span>'; }]
    ],
    portalCollection: [
      ['Student', function (r) { return '<b>' + esc(r.student || 'Not set') + '</b>' + (r.phone ? '<div class="small muted">' + esc(r.phone) + '</div>' : ''); }],
      ['Hall and room', hallRoom],
      ['Item', function (r) { return esc(r.product); }],
      ['Upgrades', function (r) { return orNone(r.upgrades); }],
      ['Refund plan', function (r) { return planBadge(r.plan); }],
      ['Run', function (r) { return esc(r.run); }],
      ['Status', function (r) { return logStatusBadge(r.status); }],
      ['Collected', function (r) { return '<span class="small">' + esc(r.collected ? fmtYmd(r.collected) : '') + '</span>'; }]
    ]
  };

  // Edits made in Pangia wait in Supabase until Apps Script writes them into the Sheet (about every 5 minutes).
  var LOG_EDIT_FIELDS = { cm: { status: 'status', by: 'completedBy', date: 'completed', notes: 'notes' }, collection: { status: 'status', by: 'collectedBy', date: 'collected', notes: 'notes' } };
  var LOG_STATUSES = { cm: ['Pending', 'Partially Completed', 'Completed', 'Cancelled', 'No Action Needed'], collection: ['Pending', 'Collected'] };

  function logEditFor(t, r) {
    if (!t.edits || !t.kind || r.rowNo == null) return null;
    var hit = null;
    t.edits.forEach(function (e) {
      if (e.kind === t.kind && e.rowNo === r.rowNo && norm(e.match.studentName || '') === norm(r.student || '') && norm(e.match.hall || '') === norm(r.hall || '') && norm(e.match.room || '') === norm(r.room || '')) hit = e;
    });
    return hit;
  }
  // The row as it will look once a pending edit reaches the Sheet.
  function logRowView(t, r) {
    var e = logEditFor(t, r);
    if (!e || e.status !== 'pending') return { row: r, edit: e };
    var v = {};
    Object.keys(r).forEach(function (k) { v[k] = r[k]; });
    var map = LOG_EDIT_FIELDS[t.kind];
    Object.keys(e.changes).forEach(function (f) { if (map[f]) v[map[f]] = e.changes[f].new || ''; });
    return { row: v, edit: e };
  }

  function logRowsHtml(id) {
    var t = state.logTables[id];
    if (!t) return '';
    var q = norm(t.q || '');
    var cols = t.cols.length + (t.editable ? 1 : 0);
    var rows = t.rows.map(function (r, i) { var x = logRowView(t, r); x.i = i; return x; }).filter(function (x) {
      var r = x.row;
      if (t.openOnly && !LOG_OPEN.test(r.status || '') && !(x.edit && x.edit.status === 'pending')) return false;
      return !q || norm(Object.keys(r).map(function (k) { return typeof r[k] === 'string' ? r[k] : ''; }).join(' ')).indexOf(q) !== -1;
    });
    if (!rows.length) return '<tr><td colspan="' + cols + '"><div class="empty">' + (t.rows.length ? 'No rows match.' : 'Nothing on this log yet.') + '</div></td></tr>';
    return rows.slice(0, 500).map(function (x) {
      var e = x.edit;
      var note = !e ? '' : e.status === 'pending' ? '<div><span class="badge sm b-info">Saving to Sheet</span></div>'
        : e.status !== 'applied' ? '<div class="small" style="color:var(--bad)">Not saved: ' + esc(e.message || 'the Sheet could not be updated.') + '</div>' : '';
      return '<tr data-f-hall="' + esc(hallName(t.rows, x.row.hall)) + '" data-f-by="' + esc(x.row.completedBy || x.row.collectedBy || '') + '">' + t.cols.map(function (c, ci) { return '<td>' + c[1](x.row) + (c[0] === 'Status' ? note : '') + '</td>'; }).join('') +
        (t.editable ? '<td style="text-align:right"><button type="button" class="copybtn" data-action="edit-log" data-log="' + id + '" data-i="' + x.i + '" aria-label="Edit this row" title="Edit">' + icon('pencil', 15, 2) + '</button></td>' : '') + '</tr>';
    }).join('') +
      (rows.length > 500 ? '<tr><td colspan="' + cols + '"><div class="small muted">Showing the first 500 of ' + fmtNum(rows.length) + '. Search to narrow it down.</div></td></tr>' : '');
  }

  // One log as a searchable table. id is unique per page; url is the Google Sheet (staff only).
  // opts.kind and opts.edits turn on editing (staff with the logs cap and Campus Managers).
  function logTableCard(id, title, rows, cols, opts) {
    opts = opts || {};
    state.logTables = state.logTables || {};
    var prev = state.logTables[id] || {};
    state.logTables[id] = { rows: rows, cols: cols, q: prev.q || '', openOnly: prev.openOnly != null ? prev.openOnly : true,
      kind: opts.kind || '', edits: opts.edits || null, editable: !!(opts.kind && opts.edits) };
    var t = state.logTables[id];
    var open = rows.filter(function (r) { return LOG_OPEN.test(r.status || ''); }).length;
    var url = noSheets() ? '' : safeUrl(opts.url);
    return '<section class="card span-all" aria-labelledby="' + id + '-h"><div class="card-head" style="flex-wrap:wrap;gap:10px"><div><h2 id="' + id + '-h">' + esc(title) + '</h2>' +
      '<span class="small muted">' + fmtNum(open) + ' open of ' + fmtNum(rows.length) + (opts.syncedAt ? ' · copied from the Sheet ' + esc(relTime(opts.syncedAt)) : '') + '</span>' + (opts.note ? '<div class="small muted">' + esc(opts.note) + '</div>' : '') + '</div>' +
      '<div class="row" style="gap:8px"><input type="search" class="log-q" data-log="' + id + '" placeholder="Search" aria-label="Search ' + esc(title) + '" value="' + esc(t.q) + '" style="width:200px">' +
      '<label class="checkline"><input type="checkbox" class="log-open" data-log="' + id + '"' + (t.openOnly ? ' checked' : '') + '> Open only</label>' +
      (url ? '<a class="btn sm" href="' + esc(url) + '" target="_blank" rel="noopener">Open Sheet' + icon('ext', 14, 2) + '</a>' : '') + '</div></div>' +
      '<div class="scroll" style="max-height:520px;overflow:auto"><table data-tf="' + id + '-' + esc(norm(currentSchoolName() || '')) + '" data-tf-q="0" data-tf-cols="Hall@hall,Priority,Product,Item,Refund plan,Run,Status' + (rows.some(function (r) { return r.completedBy || r.collectedBy; }) ? ',Done by@by' : '') + '"><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c[0]) + '</th>'; }).join('') +
      (t.editable ? '<th><span class="sr-only">Edit</span></th>' : '') + '</tr></thead>' +
      '<tbody id="' + id + '-rows">' + logRowsHtml(id) + '</tbody></table></div></section>';
  }

  function openLogEditModal(id, i) {
    var t = state.logTables && state.logTables[id];
    var r = t && t.rows[i];
    if (!t || !t.editable || !r || !r.id) return;
    var v = logRowView(t, r).row;
    var map = LOG_EDIT_FIELDS[t.kind];
    var cm = t.kind === 'cm';
    var statuses = LOG_STATUSES[t.kind].slice();
    if (v.status && statuses.indexOf(v.status) === -1) statuses.unshift(v.status);
    closePalette();
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="le-h">' +
      '<div class="card-head"><h2 id="le-h" style="font-family:var(--display);font-size:20px;font-weight:800">' + (cm ? 'Update task' : 'Update pickup') + '</h2>' +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<p class="small muted" style="margin:0 0 12px">' + esc(r.student || 'Student not set') + ' · ' + esc([r.hall, r.room].filter(Boolean).join(', ') || 'No hall or room') + ' · ' + esc(cm ? r.action : r.product) + '</p>' +
      '<form class="form" id="log-edit-form" data-log="' + id + '" data-i="' + i + '" novalidate><div class="fields">' +
      '<div class="field"><label for="le-status">Status</label><select id="le-status" name="status">' + statuses.map(function (s) { return '<option' + (s === v.status ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="le-by">' + (cm ? 'Completed by' : 'Collected by') + '</label><input id="le-by" name="by" maxlength="120" value="' + esc(v[map.by] || '') + '"></div>' +
      '<div class="field"><label for="le-date">' + (cm ? 'Date completed' : 'Date collected') + '</label><input id="le-date" name="date" type="date" value="' + esc(v[map.date] || '') + '"></div>' +
      '<div class="field full"><label for="le-notes">Notes</label><textarea id="le-notes" name="notes" rows="3" maxlength="2000">' + esc(v.notes || '') + '</textarea></div>' +
      '</div><div class="formfoot" style="border:0;padding:0"><span class="small muted">Saved to the Google Sheet within about 5 minutes.</span>' +
      '<button type="submit" class="btn primary">Save</button></div></form></div></div>';
    var first = $('#le-status');
    if (first) first.focus();
  }

  function saveLogEdit(form) {
    var id = form.getAttribute('data-log'), i = Number(form.getAttribute('data-i'));
    var t = state.logTables && state.logTables[id];
    var r = t && t.rows[i];
    if (!r) return;
    var el = form.elements;
    var values = { status: el.status.value, by: el.by.value.trim(), date: el.date.value, notes: el.notes.value.trim() };
    var btn = form.querySelector('[type="submit"]');
    btn.disabled = true; btn.textContent = 'Saving...';
    PangiaDB.queueLogEdit(t.kind, r.id, values).then(function (e) {
      var old = logEditFor(t, r);
      if (old && old.status === 'pending') t.edits.splice(t.edits.indexOf(old), 1);
      if (e) t.edits.push(e);
      closeModal();
      toast(e ? 'Saved. It goes into the Google Sheet within about 5 minutes.' : 'No changes to save.');
      var tb = document.getElementById(id + '-rows');
      if (tb) tb.innerHTML = logRowsHtml(id);
    }).catch(function (err) {
      btn.disabled = false; btn.textContent = 'Save';
      toast(err.message || 'Could not save the change.', true);
    });
  }

  // Staff and Campus Managers on a school page.
  function schoolLogCards(s, lr) {
    if (!lr || (!lr.cm.length && !lr.collection.length && !lr.syncedAt)) return '';
    var pay = isSuperAdmin();
    var edits = useDb() && lr.edits ? lr.edits : null;
    return logTableCard('lg-cm', 'CM Log', lr.cm, LOG_COLS.cm.concat(pay ? LOG_COLS.cmPay : []), { url: s.cmLogUrl, syncedAt: lr.syncedAt, kind: 'cm', edits: edits }) +
      logTableCard('lg-col', 'Collection Log', lr.collection, LOG_COLS.collection, { url: s.collectionLogUrl, syncedAt: lr.syncedAt, kind: 'collection', edits: edits });
  }

  // School Admins: tasks and pickups at their school.
  function portalLogCards(lg) {
    if (!lg || (!(lg.cm || []).length && !(lg.collection || []).length)) return '';
    return '<div class="grid">' +
      logTableCard('pl-cm', 'Campus Manager tasks', lg.cm || [], LOG_COLS.portalCm, { syncedAt: lg.syncedAt }) +
      logTableCard('pl-col', 'Pickups on the Collection Log', lg.collection || [], LOG_COLS.portalCollection, { syncedAt: lg.syncedAt, note: 'Only pickups our team has logged so far.' }) + '</div>';
  }

  function rentalsCsv() {
    var p = state.portal, s = state.data && state.data.schools[0];
    if (!p) return;
    var rows = [['Order', 'Placed', 'Status', 'Student', 'Hall', 'Room', 'Item', 'Quantity', 'Upgrades', 'Rental Refund Plan', 'Term']];
    p.rentals.forEach(function (o) {
      var st = (RENTAL_STATUS[o.status] || [o.status])[0];
      o.lines.forEach(function (l) { rows.push([o.number, o.placed, st, o.student, o.hall, o.room, l.name, l.qty, o.upgrades, o.plan || 'Not set', l.term]); });
    });
    downloadCsv(((s ? s.name : 'School') + ' active rentals ' + todayYmd()).replace(/[^\w -]+/g, '') + '.csv', rows);
  }

  /* ---------------------------------------------------------------- */
  /* Messages: one conversation per school (Supabase only)            */
  /* ---------------------------------------------------------------- */

  // The conversation box. mine is 'school' for School Admins and 'team' for our staff.
  // channel: 'school' (School Admins and our team) or 'cm' (Campus Managers and Managers).
  function threadBox(school, mine, channel) {
    var cm = channel === 'cm';
    var placeholder = mine === 'school' ? (cm ? 'Write to the managers' : 'Write to College Products') : 'Reply to ' + (cm ? 'the Campus Manager at ' : '') + school;
    return '<div class="stack" style="gap:14px"><div id="thread" class="thread" style="display:flex;flex-direction:column;gap:12px;max-height:460px;overflow:auto;padding:4px 2px" aria-live="polite"><div class="skel" style="height:80px"></div></div>' +
      '<form id="msg-form" data-school="' + esc(school) + '" data-side="' + mine + '" data-channel="' + (cm ? 'cm' : 'school') + '" style="display:flex;flex-direction:column;gap:8px">' +
      '<label class="sr-only" for="msg-body">Message</label><textarea id="msg-body" name="body" rows="3" maxlength="4000" required placeholder="' + esc(placeholder) + '"></textarea>' +
      '<div class="row" style="justify-content:space-between;align-items:center"><span class="small muted">' + (mine === 'school' ? (cm ? 'Managers get an email and reply here.' : 'Our team gets an email and replies here.') : cm ? 'Campus Managers at this school get an email.' : 'School Admins at this school get an email.') + '</span>' +
      '<button type="submit" class="btn primary">' + icon('mail', 16, 2) + 'Send</button></div></form></div>';
  }

  function paintThread(rows, mine) {
    var box = $('#thread');
    if (!box) return;
    if (!rows.length) { box.innerHTML = '<div class="empty">No messages yet. ' + (mine === 'school' ? 'Questions about deliveries, pickups or invoices? Ask here.' : 'Start the conversation below.') + '</div>'; return; }
    box.innerHTML = rows.map(function (m) {
      var me = m.side === mine;
      var who = m.side === 'team' ? (m.author || 'College Products') + (mine === 'school' ? ' · College Products' : '') : (m.author || 'School staff');
      return '<div style="display:flex;flex-direction:column;align-items:' + (me ? 'flex-end' : 'flex-start') + ';gap:4px">' +
        '<span class="small muted">' + esc(who) + ' · <span title="' + esc(fmtDate(m.at, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })) + '">' + esc(relTime(m.at)) + '</span></span>' +
        '<div style="max-width:80%;padding:10px 14px;border-radius:14px;white-space:pre-wrap;word-break:break-word;background:' + (me ? 'var(--brand, #0b5394);color:#fff' : 'var(--panel-2, rgba(127,127,127,.12))') + '">' + esc(m.body) + '</div></div>';
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  function loadThreadInto(school, mine, channel) {
    return PangiaDB.loadThread(school, channel).then(function (rows) { paintThread(rows, mine); if (cmHomeOn()) cmSeen(school, rows); }, function (err) {
      var b = $('#thread'); if (b) b.innerHTML = '<div class="empty">' + esc(err.message) + '</div>';
    });
  }

  // Campus Managers only have their own conversation. Managers switch between the two. Customer Success has the school one.
  function msgChannel(route) { return role() === 'Campus Manager' ? 'cm' : isManager() && route.query && route.query['with'] === 'cm' ? 'cm' : 'school'; }
  function msgHref(school, channel) { return '#/messages' + (school ? '/' + encodeURIComponent(school) : '') + (channel === 'cm' && isManager() ? '?with=cm' : ''); }

  function viewMessages(school, channel) {
    var mineCm = role() === 'Campus Manager', cm = channel === 'cm';
    if (mineCm && !school && state.data.schools.length === 1) school = state.data.schools[0].name;
    var tab = function (ch, label) { return '<a class="seg" style="text-decoration:none" href="' + msgHref('', ch) + '"' + (channel === ch ? ' aria-current="page"' : '') + '>' + label + '</a>'; };
    var pick = isManager() && cm ? '<label class="field" style="margin:0 0 10px"><span class="small muted">Write to a school\'s Campus Manager</span><select id="msg-pick"><option value="">Pick a school</option>' + state.data.schools.map(function (s) { return '<option' + (norm(s.name) === norm(school) ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') + '</select></label>' : '';
    return '<header class="pagehead"><div class="titles"><h1 class="h1">Messages</h1><p class="sub">' + (mineCm ? 'Your conversation with the College Products managers.' : cm ? 'Conversations with Campus Managers. Newest first.' : 'Conversations with school housing staff. Newest first.') + '</p></div></header>' +
      (isManager() ? '<nav class="segbar" aria-label="Who you are writing with" style="margin-bottom:16px">' + tab('school', 'School staff') + tab('cm', 'Campus Managers') + '</nav>' : '') +
      '<div class="row" style="align-items:flex-start;gap:20px">' +
      (mineCm && state.data.schools.length === 1 ? '' : '<section class="card" style="flex:1 1 300px;gap:4px" aria-label="Schools with messages">' + pick + '<div id="threads"><div class="skel" style="height:240px"></div></div></section>') +
      '<section class="card" style="flex:2 1 480px" aria-labelledby="msg-h">' +
      (school ? '<div class="card-head"><h2 id="msg-h">' + esc(school) + '</h2><a href="' + schoolHref(school) + '">School page</a></div>' + threadBox(school, mineCm ? 'school' : 'team', channel)
        : '<h2 id="msg-h" class="sr-only">Conversation</h2><div class="empty">Pick a school to read and reply.</div>') + '</section></div>';
  }

  function loadMessagesPage(school, channel) {
    var mineCm = role() === 'Campus Manager';
    if (mineCm && !school && state.data.schools.length === 1) school = state.data.schools[0].name;
    PangiaDB.loadThreads(dbAppNames(), channel).then(function (list) {
      var b = $('#threads');
      if (!b) return;
      // A Campus Manager can start a conversation, so all their schools are listed.
      if (mineCm) state.data.schools.forEach(function (s) { if (!list.some(function (t) { return norm(t.school) === norm(s.name); })) list.push({ school: s.name, at: '', side: '', author: '', preview: 'No messages yet' }); });
      b.innerHTML = list.length ? list.map(function (t) {
        var waiting = t.side === (mineCm ? 'team' : 'school');
        return '<a class="rowlink" href="' + msgHref(t.school, channel) + '"' + (norm(t.school) === norm(school) ? ' aria-current="page"' : '') + '><span class="t"><b>' + esc(t.school) + '</b>' +
          '<span class="small muted">' + esc((t.author ? t.author + ': ' : '') + t.preview) + '</span></span>' +
          '<span style="display:flex;flex-direction:column;align-items:flex-end;gap:4px"><span class="small muted">' + (t.at ? esc(relTime(t.at)) : '') + '</span>' + (waiting ? '<span class="badge ' + (mineCm ? 'b-info">Replied' : 'b-warn">Needs reply') + '</span>' : '') + '</span></a>';
      }).join('') : '<div class="empty">No messages yet. When ' + (channel === 'cm' ? 'a Campus Manager' : 'a school') + ' writes in, it shows up here.</div>';
    }, function (err) {
      var b = $('#threads'); if (b) b.innerHTML = '<div class="empty">' + esc(err.message) + '</div>';
    });
    if (school) loadThreadInto(school, mineCm ? 'school' : 'team', channel);
  }

  /* ---------------------------------------------------------------- */
  /* Campus Manager home                                              */
  /* ---------------------------------------------------------------- */

  // Built for a phone: tasks first, then pickups, messages and stock. Tasks and pickups come from the logs copied into Supabase.
  function cmHomeOn() { return useDb() && role() === 'Campus Manager'; }
  function cmKey() { return 'pangia_cm_school_' + state.data.user.email; }
  function cmSchool() {
    var list = state.data.schools, want = state.cmSchool || '';
    if (!want) { try { want = localStorage.getItem(cmKey()) || ''; } catch (e) { /* private mode */ } }
    var hit = list.filter(function (s) { return s.name === want; })[0] || list[0];
    return hit ? hit.name : '';
  }
  function cmData() { return (state.cm || {})[cmSchool()] || null; }
  function plural(n, w) { return fmtNum(n) + ' ' + w + (n === 1 ? '' : 's'); }

  function cmTop() {
    var s = cmSchool();
    return '<header class="cm-top"><a href="#/" aria-label="Home">' + logo(34) + '</a><div><b>' + esc(s || 'Pangia') + '</b><small>Campus Manager</small></div>' +
      '<a class="avatar" href="#/more" aria-label="Your account">' + esc(initials(state.data.user.name)) + '</a></header>';
  }
  function cmBar(r) {
    var item = function (href, ico, label, on, count) {
      return '<a href="' + href + '"' + (on ? ' aria-current="page"' : '') + '>' + icon(ico, 22) + '<span>' + label + '</span>' + (count ? '<span class="cm-dot" data-cm-count="' + count + '" hidden></span>' : '') + '</a>';
    };
    return '<nav class="cm-bar" aria-label="Menu">' + item('#/', 'home', 'Home', r === 'home') + item('#/tasks', 'clip', 'Tasks', r === 'tasks', 'tasks') +
      item('#/pickups', 'collection', 'Pickups', r === 'pickups') + item('#/messages', 'mail', 'Messages', r === 'messages', 'messages') +
      item('#/more', 'layers', 'More', ['home', 'tasks', 'pickups', 'messages'].indexOf(r) === -1) + '</nav>';
  }

  function viewCm(page) {
    var d = state.data, title = { tasks: 'Tasks', pickups: 'Pickups', more: 'More' }[page] || greeting() + ', ' + esc(firstName(d.user.name));
    if (!d.schools.length) return '<header class="pagehead"><div class="titles"><h1 class="h1">' + title + '</h1></div></header><div class="empty">No schools are assigned to your account yet. Ask your manager to set your school scope.</div>';
    var cur = cmSchool();
    var pick = d.schools.length > 1 && page !== 'more' ? '<div class="field cm-pick"><label for="cm-school">School</label><select id="cm-school">' + d.schools.map(function (s) {
      return '<option' + (s.name === cur ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') + '</select></div>' : '';
    return '<header class="pagehead"><div class="titles"><h1 class="h1">' + title + '</h1><p class="sub" id="cm-sub"></p></div>' + pick + '</header>' +
      '<div id="cm-body" data-page="' + page + '">' + (page === 'more' ? cmMore() : '<div class="skel" style="height:260px"></div>') + '</div>';
  }

  // Rows with Pangia's own edits on top, including ones already in the Sheet but not copied back yet.
  function cmRows(kind) {
    var c = cmData();
    if (!c || !c.logs) return [];
    var t = { kind: kind, rows: c.logs[kind], edits: c.logs.edits };
    return t.rows.map(function (r) {
      var e = logEditFor(t, r), v = r;
      if (e && (e.status === 'pending' || (e.status === 'applied' && (!c.logs.syncedAt || new Date(e.at) > new Date(c.logs.syncedAt))))) {
        v = Object.assign({}, r);
        var map = LOG_EDIT_FIELDS[kind];
        Object.keys(e.changes).forEach(function (f) { if (map[f]) v[map[f]] = e.changes[f]['new'] || ''; });
      }
      return Object.assign({}, v, { edit: e, hallName: hallName(t.rows, r.hall) || r.hall || 'No hall set' });
    });
  }
  // Never say "all caught up" for a school whose log has not been copied in.
  function cmLinked() { var c = cmData(); return !!(c && c.logs && (c.logs.syncedAt || c.logs.cm.length)); }
  function cmOpen(r) { return !r.status || LOG_OPEN.test(r.status); }
  function cmOpenTasks() {
    var rank = { high: 0, medium: 1, low: 3 }, of = function (r) { var x = rank[norm(r.priority)]; return x == null ? 2 : x; };
    return cmRows('cm').filter(function (r) { return cmOpen(r) && (r.action || r.student); }).sort(function (a, b) { return of(a) - of(b) || String(a.added || '9').localeCompare(String(b.added || '9')) || a.rowNo - b.rowNo; });
  }
  // From September to January only the fall pickups are due. Academic-year rentals are collected in spring.
  function cmPickups() {
    var m = new Date().getMonth(), fall = m >= 8 || m === 0, out = { now: [], later: 0 };
    cmRows('collection').forEach(function (r) {
      if (!r.student && !r.product) return;
      if (fall && /^\s*(ay\b|academic|year|4|spring)/i.test(r.run)) { if (cmOpen(r)) out.later++; return; }
      out.now.push(r);
    });
    out.left = out.now.filter(cmOpen);
    return out;
  }
  function cmHalls(rows) {
    var by = {};
    rows.forEach(function (r) { (by[r.hallName] = by[r.hallName] || []).push(r); });
    return Object.keys(by).sort().map(function (h) { return { hall: h, rows: by[h].sort(function (a, b) { return String(a.room).localeCompare(String(b.room), undefined, { numeric: true }); }) }; });
  }

  function cmCall(r) {
    var h = telHref(r.phone);
    return h ? '<a class="cm-call" href="' + esc(h) + '" aria-label="Call ' + esc(r.student || 'the student') + '">' + icon('phone', 19) + '</a>' : '<span></span>';
  }
  function cmTask(r) {
    var done = !cmOpen(r), open = state.cmOpenId === r.id, name = r.action || 'Task', e = r.edit;
    var where = [r.hallName + (r.room ? ' ' + r.room : ''), r.student].filter(Boolean).join(' · ');
    return '<div class="cm-task' + (done ? ' done' : '') + '"><button type="button" class="cm-tick" data-action="cm-tick" data-id="' + esc(r.id) + '" aria-label="' + (done ? 'Reopen: ' : 'Mark done: ') + esc(name + ', ' + where) + '"><i>' + icon('check', 16, 2.4) + '</i></button>' +
      '<button type="button" class="cm-open" data-action="cm-open" data-id="' + esc(r.id) + '" aria-expanded="' + open + '"><b>' + esc(name) + '</b>' + (!done && /^high/i.test(r.priority) ? ' <span class="badge sm b-bad">High</span>' : '') + (/^partial/i.test(r.status) ? ' <span class="badge sm b-warn">Partly done</span>' : '') +
      '<span class="cm-where">' + esc(where) + '</span>' + (e && e.status !== 'pending' && e.status !== 'applied' ? '<span class="cm-where" style="color:var(--bad)">Not saved: ' + esc(e.message || 'the Sheet could not be updated.') + '</span>' : '') + '</button>' + cmCall(r) +
      (open ? '<div class="cm-more">' + [r.taskNotes, r.upgrades ? 'Upgrades: ' + r.upgrades : '', r.added ? 'Added ' + fmtYmd(r.added) : ''].filter(Boolean).map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') +
        '<label class="sr-only" for="cm-note">Notes</label><textarea id="cm-note" rows="2" maxlength="2000" placeholder="Add a note">' + esc(r.notes || '') + '</textarea><button type="button" class="btn" data-action="cm-note" data-id="' + esc(r.id) + '">Save note</button></div>' : '') + '</div>';
  }
  function cmList(rows) { return '<div class="cm-panel">' + (rows.length ? rows.map(cmTask).join('') : '<p class="cm-none">' + (cmLinked() ? 'All caught up. So long, and thanks for all the fridges.' : 'No CM Log linked yet.') + '</p>') + '</div>'; }

  function cmPickCard(p) {
    var app = appFor('collection'), s = season(new Date()), total = p.now.length, done = total - p.left.length;
    var btn = app ? '<a class="btn" href="' + esc(safeUrl(app.url)) + '" target="_blank" rel="noopener">Open ' + esc(app.name) + icon('ext', 16, 2) + '</a>' : '';
    var later = p.later ? '<p class="cm-later">' + plural(p.later, 'academic-year pickup') + ' due in spring</p>' : '';
    if (!total) return '<section class="cm-pickcard" aria-label="Pickups"><h3>' + esc(s.title) + '</h3><p>No pickups on your list right now.</p>' + later + btn + '</section>';
    var halls = cmHalls(p.left).sort(function (a, b) { return b.rows.length - a.rows.length; });
    return '<section class="cm-pickcard" aria-label="Pickups"><h3>' + esc(s.log === 'collection' ? s.title : 'Pickups') + '</h3><p><b class="cm-big">' + fmtNum(done) + '</b> of ' + plural(total, 'pickup') + ' done</p>' +
      '<div class="cm-track"><i style="width:' + Math.round(done / total * 100) + '%"></i></div>' +
      halls.slice(0, 5).map(function (h) { return '<div class="cm-hall"><span>' + esc(h.hall) + '</span><b>' + h.rows.length + ' left</b></div>'; }).join('') +
      (halls.length > 5 ? '<div class="cm-hall"><a href="#/pickups">' + plural(halls.length - 5, 'more hall') + '</a></div>' : '') + later + btn + '</section>';
  }
  function cmStock(s) {
    if (!s || !(s.products || []).length) return '';
    return '<div class="cm-sec"><h2>Stock at your school</h2></div><div class="cm-panel">' + s.products.map(function (p) {
      return '<div class="cm-line"><span class="t"><b>' + esc(p.label) + '</b><span>' + (p.inStock == null ? 'Stock count missing' : fmtNum(p.inStock) + ' in stock for ' + fmtNum(p.ordered || 0) + ' ordered') + '</span></span>' +
        (p.status && p.inStock != null ? '<span class="badge ' + (STOCK_CLASS[p.status] || 'b-mute') + '">' + esc(p.status) + '</span>' : '') + '</div>'; }).join('') + '</div>';
  }
  function cmMore() {
    var line = function (href, ico, title, sub, ext) { return '<a class="cm-line" href="' + esc(href) + '"' + (ext ? ' target="_blank" rel="noopener"' : '') + '>' + icon(ico, 22) + '<span class="t"><b>' + esc(title) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</span>' + icon(ext ? 'ext' : 'chev', 18) + '</a>'; };
    var act = function (action, ico, title) { return '<button type="button" class="cm-line" data-action="' + action + '">' + icon(ico, 22) + '<span class="t"><b>' + title + '</b></span></button>'; };
    return '<div class="cm-slim"><div class="cm-panel">' + state.data.schools.map(function (s) { return line(schoolHref(s.name), 'school', state.data.schools.length > 1 ? s.name : 'School details', state.data.schools.length > 1 ? 'School details' : s.name); }).join('') +
      (can('contacts') ? line('#/contacts', 'users', 'Contacts') : '') + (can('map') ? line('#/map', 'map', 'Map') : '') + (can('assets') ? line('#/assets', 'library', 'Asset Library') : '') + '</div>' +
      ((state.data.apps || []).length ? '<div class="cm-sec"><h2>Apps</h2></div><div class="cm-panel">' + state.data.apps.filter(function (x) { return safeUrl(x.url); }).map(function (x) { return line(safeUrl(x.url), x.icon || 'ext', x.name, '', true); }).join('') + '</div>' : '') +
      '<div class="cm-sec"><h2>Your account</h2></div><div class="cm-panel">' + act('palette', 'search', 'Search') + act('theme', isDark() ? 'sun' : 'moon', isDark() ? 'Switch to light mode' : 'Switch to dark mode') + act('signout', 'logout', 'Sign out') + '</div></div>';
  }

  function paintCm() {
    var box = $('#cm-body'), c = cmData();
    if (cmHomeOn()) paintCmCounts();
    if (!box || !c || box.getAttribute('data-page') === 'more') return;
    var page = box.getAttribute('data-page'), sub = $('#cm-sub');
    if (!c.logs) { box.innerHTML = '<div class="empty">' + esc(c.error || 'Your tasks could not load.') + '</div>'; return; }
    var open = cmOpenTasks(), p = cmPickups(), high = open.filter(function (r) { return /^high/i.test(r.priority); }).length;
    var s = state.data.schools.filter(function (x) { return x.name === cmSchool(); })[0];
    if (page === 'tasks') {
      var by = state.cmBy === 'hall' ? 'hall' : 'priority', today0 = todayYmd();
      var done = cmRows('cm').filter(function (r) { return /^completed/i.test(r.status) && r.completed === today0; });
      sub.textContent = open.length ? plural(open.length, 'open task') + (high ? ', ' + high + ' high priority' : '') : '';
      box.innerHTML = '<div class="cm-slim"><div class="segbar" role="group" aria-label="Order tasks by">' + [['priority', 'By priority'], ['hall', 'By hall']].map(function (b) {
        return '<button type="button" class="seg" data-action="cm-by" data-by="' + b[0] + '" aria-pressed="' + (by === b[0]) + '">' + b[1] + '</button>'; }).join('') + '</div>' +
        (by === 'hall' && open.length ? cmHalls(open).map(function (h) { return '<div class="cm-sec"><h2>' + esc(h.hall) + '</h2></div>' + cmList(h.rows); }).join('') : cmList(open)) +
        (done.length ? '<div class="cm-sec"><h2>Done today</h2></div>' + cmList(done) : '') + '</div>';
    } else if (page === 'pickups') {
      sub.textContent = p.left.length ? 'Mark each pickup in the Collections app.' : '';
      box.innerHTML = '<div class="cm-slim">' + cmPickCard(p) + cmHalls(p.left).map(function (h) {
        return '<div class="cm-sec"><h2>' + esc(h.hall) + '</h2><span class="small muted">' + h.rows.length + ' left</span></div><div class="cm-panel">' + h.rows.map(function (r) {
          return '<div class="cm-line"><span class="t"><b>' + esc(r.room ? 'Room ' + r.room : 'No room set') + '</b><span>' + esc([r.student, r.product].filter(Boolean).join(' · ')) + '</span></span>' + cmCall(r) + '</div>'; }).join('') + '</div>'; }).join('') + '</div>';
    } else {
      var m = c.thread && c.thread[c.thread.length - 1], pl = p.left.length;
      sub.textContent = (open.length ? plural(open.length, 'open task') + (high ? ', ' + high + ' high priority' : '') : cmLinked() ? 'No open tasks' : 'No CM Log linked yet') + (pl ? ' and ' + plural(pl, 'pickup') + ' left.' : '.');
      box.innerHTML = '<div class="cm-cols"><div><div class="cm-sec"><h2>Do first</h2><a href="#/tasks">All tasks</a></div>' + cmList(open.slice(0, window.innerWidth > 860 ? 8 : 3)) + '</div>' +
        '<div><div class="cm-sec"><h2>Pickups</h2>' + (pl ? '<a href="#/pickups">See the list</a>' : '') + '</div>' + cmPickCard(p) +
        '<div class="cm-sec"><h2>Messages</h2></div><div class="cm-panel"><a class="cm-line" href="' + msgHref(cmSchool(), 'cm') + '"><span class="t"><b>' + esc(m ? (m.side === 'team' ? m.author || 'College Products' : 'You') : 'Write to the managers') + '</b><span class="cm-prev">' + esc(m ? m.body : 'They get an email and reply here.') + '</span></span>' + icon('chev', 18) + '</a></div>' +
        cmStock(s) + '</div></div>';
    }
  }

  function cmSeenKey(school) { return 'pangia_cm_seen_' + state.data.user.email + '_' + norm(school); }
  function cmSeen(school, rows) {
    state.cm = state.cm || {};
    var c = state.cm[school]; if (c) c.thread = rows;
    var last = rows[rows.length - 1];
    if (last) { try { localStorage.setItem(cmSeenKey(school), String(last.id)); } catch (e) { /* private mode */ } }
    paintCmCounts();
  }
  function paintCmCounts() {
    var c = cmData(), n = { tasks: c && c.logs ? cmOpenTasks().length : 0, messages: 0 };
    var last = c && c.thread && c.thread[c.thread.length - 1];
    if (last && last.side === 'team') { var seen = ''; try { seen = localStorage.getItem(cmSeenKey(cmSchool())); } catch (e) { /* private mode */ } if (seen !== String(last.id)) n.messages = 1; }
    document.querySelectorAll('[data-cm-count]').forEach(function (el) { var v = n[el.getAttribute('data-cm-count')]; el.textContent = v || ''; el.hidden = !v; });
  }

  // Shows what is already loaded, then refreshes it behind the page.
  function loadCm() {
    var school = cmSchool();
    if (!school) return Promise.resolve();
    state.cmOpenId = '';
    if (cmData()) paintCm();
    return Promise.all([
      PangiaDB.loadLogRows(school, false).then(function (l) { return { logs: l }; }, function (err) { console.warn('Tasks failed', err.detail || err); return { error: err.message }; }),
      PangiaDB.loadThread(school, 'cm').then(null, function (err) { console.warn('Messages failed', err.detail || err); return null; })
    ]).then(function (r) {
      state.cm = state.cm || {};
      var old = state.cm[school] || {};
      // A save made while this was loading is newer than what came back.
      state.cm[school] = { logs: (state.cmSaving ? old.logs : r[0].logs) || old.logs, error: r[0].error, thread: r[1] || old.thread };
      if (cmHomeOn() && cmSchool() === school && !state.cmOpenId) paintCm(); else if (cmHomeOn()) paintCmCounts();
    });
  }

  function cmToggle(id) {
    state.cmOpenId = state.cmOpenId === id ? '' : id;
    paintCm();
    var b = document.querySelector('.cm-open[data-id="' + id + '"]'); if (b) b.focus({ preventScroll: true });
  }
  // Queues one change. If the log was copied again since the page loaded, the row has a new id: find it and try once more.
  function cmSave(school, row, values, again) {
    return PangiaDB.queueLogEdit('cm', row.id, values).then(function (e) {
      var logs = state.cm[school].logs, had = row.edit;
      logs.edits = logs.edits.filter(function (x) { return !(had && x.id === had.id && had.status === 'pending') && !(e && x.id === e.id); });
      if (e) logs.edits.push(e);
      if (state.schoolCache) delete state.schoolCache[school];
      return e;
    }, function (err) {
      if (again || !/refreshed from the Sheet/i.test(err.message + ' ' + (err.detail && err.detail.message || ''))) throw err;
      return PangiaDB.loadLogRows(school, false).then(function (l) {
        state.cm[school].logs = l;
        var hit = cmRows('cm').filter(function (r) { return r.rowNo === row.rowNo && norm(r.student) === norm(row.student) && norm(r.hall) === norm(row.hall) && norm(r.room) === norm(row.room) && norm(r.action) === norm(row.action); })[0];
        if (!hit) throw err;
        return cmSave(school, hit, values, true);
      });
    });
  }
  function cmFind(id) { return cmRows('cm').filter(function (r) { return r.id === id; })[0]; }
  function cmTick(id) {
    var r = cmFind(id), school = cmSchool();
    if (!r || state.cmSaving) return;
    var done = cmOpen(r), before = { status: r.status, by: r.completedBy, date: r.completed, notes: r.notes };
    var values = done ? { status: 'Completed', date: todayYmd() } : { status: 'Pending', by: '', date: '' };
    var btn = document.querySelector('.cm-tick[data-id="' + id + '"]'), row = btn && btn.closest('.cm-task');
    if (row) row.classList.toggle('done', done);
    state.cmSaving = true; state.cmOpenId = '';
    cmSave(school, r, values).then(function () {
      state.cmSaving = false; paintCm();
      undoToast((done ? 'Marked done: ' : 'Reopened: ') + (r.action || 'Task'), function () {
        var now = cmRows('cm').filter(function (x) { return x.rowNo === r.rowNo && norm(x.student) === norm(r.student); })[0];
        if (!now || state.cmSaving) return;
        state.cmSaving = true;
        cmSave(school, now, before).then(function () {
          // If the change reached the Sheet first, the undo has nothing to cancel. Check, so it never looks undone when it is not.
          return PangiaDB.loadLogRows(school, false).then(function (l) {
            state.cmSaving = false; state.cm[school].logs = l; paintCm();
            var x = cmRows('cm').filter(function (y) { return y.rowNo === r.rowNo && norm(y.student) === norm(r.student); })[0];
            if (x && cmOpen(x) !== done) toast('That was already saved to the log. Open Tasks and change it there in a few minutes.', true); else toast('Undone');
          });
        }).catch(cmFail);
      });
    }).catch(cmFail);
  }
  function cmFail(err) { state.cmSaving = false; paintCm(); if (err.code !== 'auth_expired') toast(err.message || 'Could not save the change.', true); }
  function cmNote(id, btn) {
    var r = cmFind(id), box = $('#cm-note');
    if (!r || !box || state.cmSaving) return;
    btn.disabled = true; btn.textContent = 'Saving...'; state.cmSaving = true;
    cmSave(cmSchool(), r, { notes: box.value.trim() }).then(function (e) {
      state.cmSaving = false; state.cmOpenId = ''; paintCm(); toast(e ? 'Note saved' : 'No changes to save.');
    }).catch(function (err) { state.cmSaving = false; btn.disabled = false; btn.textContent = 'Save note'; if (err.code !== 'auth_expired') toast(err.message || 'Could not save the note.', true); });
  }
  function undoToast(msg, fn) {
    var root = $('#toast-root'), old = root.querySelector('.toast.undo'); if (old) old.remove();
    var el = document.createElement('div'), b = document.createElement('button'), t = document.createElement('span');
    el.className = 'toast undo'; t.textContent = msg; b.type = 'button'; b.textContent = 'Undo';
    b.addEventListener('click', function () { el.remove(); fn(); });
    el.appendChild(t); el.appendChild(b); root.appendChild(el);
    setTimeout(function () { el.remove(); }, 6000);
  }

  // The older home, only used when Supabase is switched off.
  function viewCampusHome() {
    var d = state.data;
    var cards = d.schools.map(function (s) {
      var tasks = s.openTasks ? s.openTasks + ' open CM task' + (s.openTasks === 1 ? '' : 's') : 'No open CM tasks';
      var stock = s.products.length ? s.products.map(function (p) {
        return '<div style="display:flex;flex-direction:column;gap:6px"><div class="card-head"><span style="font-weight:600;font-size:14px">' + esc(p.label) + '</span><span class="badge ' + (STOCK_CLASS[p.status] || 'b-mute') + '" style="padding:2px 8px;font-size:11px">' + esc(p.status) + '</span></div>' +
          covBar(p.inStock, p.ordered, p.status) + '<span class="small muted">' + (p.inStock == null ? 'Stock count missing' : '<strong style="color:var(--ink)">' + fmtNum(p.inStock) + '</strong> in stock for ' + fmtNum(p.ordered) + ' ordered') + '</span></div>';
      }).join('') : '<div class="empty">No stock data for this school.</div>';
      return '<article class="card" style="gap:20px;border-radius:22px"><a class="rowlink" style="margin:0;padding:0" href="' + schoolHref(s.name) + '">' + ring(s.health ? s.health.score : null, 56) +
        '<span class="t"><b style="font-family:var(--display);font-size:20px;font-weight:800">' + esc(s.name) + '</b><span class="row" style="gap:6px">' + contractBadge(s.contract) + '<span class="badge b-info">' + esc(tasks) + '</span></span></span>' + icon('chev') + '</a>' +
        '<div style="display:flex;flex-direction:column;gap:14px"><span class="small muted" style="font-weight:600;text-transform:uppercase;letter-spacing:.06em;font-size:12px">Stock coverage</span>' + stock + '</div>' +
        appTiles() + '</article>';
    }).join('');
    return '<header class="pagehead"><div class="titles"><span class="eyebrow">' + esc(today()) + '</span><h1 class="h1">' + greeting() + ', ' + esc(firstName(d.user.name)) + '</h1></div></header>' +
      seasonHero(true) +
      (d.schools.length ? '<div class="grid">' + cards + '</div>' : '<div class="empty">No schools are assigned to your account yet. Ask your manager to set your school scope.</div>') +
      '<section class="card" style="gap:4px"><h2 style="margin-bottom:10px">Recent activity at your schools</h2>' + activityList(d.activity, true) + '</section>';
  }

  /* ---------------------------------------------------------------- */
  /* Logs list                                                        */
  /* ---------------------------------------------------------------- */

  function logRows(type) {
    var q = state.logSearch.trim().toLowerCase();
    var list = state.data.schools.filter(function (s) { return !q || s.name.toLowerCase().indexOf(q) !== -1; });
    if (!list.length) return '<div class="empty">No schools match. Space is big. Really big.</div>';
    return list.map(function (s) {
      var u = safeUrl(s[LOG_FIELD[type]]);
      var note = type === 'cm' && s.openTasks != null ? (s.openTasks ? s.openTasks + ' open task' + (s.openTasks === 1 ? '' : 's') : 'No open tasks') : (u ? 'Open in Google Sheets' : 'Not connected yet');
      return u ? '<a class="rowlink" href="' + esc(u) + '" target="_blank" rel="noopener"><span class="tag">' + icon(type, 18) + '</span><span class="t"><b>' + esc(s.name) + '</b><span>' + esc(note) + '</span></span>' + icon('ext', 16) + '</a>' :
        '<div class="rowlink" style="opacity:.6"><span class="tag">' + icon(type, 18) + '</span><span class="t"><b>' + esc(s.name) + '</b><span>' + esc(note) + '</span></span></div>';
    }).join('');
  }

  function viewLogs(type) {
    return '<header class="pagehead"><div class="titles"><h1 class="h1">' + LOG_NAMES[type] + 's</h1><p class="sub">Open any school\'s ' + LOG_NAMES[type] + ' in Google Sheets.</p></div>' +
      '<div class="field" style="width:280px;max-width:100%"><label for="log-search" class="sr-only">Filter schools</label><input id="log-search" type="search" placeholder="Filter schools" value="' + esc(state.logSearch) + '" autocomplete="off" data-type="' + type + '"></div></header>' +
      '<section class="card" id="log-rows" style="gap:0">' + logRows(type) + '</section>';
  }

  /* ---------------------------------------------------------------- */
  /* Contracts (Manager)                                              */
  /* ---------------------------------------------------------------- */

  // Months left, in words a person would use.
  function timeLeft(c) {
    if (!c || !c.end) return '';
    var n = c.daysLeft != null ? c.daysLeft : Math.round((new Date(c.end + 'T00:00:00') - new Date(todayYmd() + 'T00:00:00')) / 86400000), d = Math.abs(n);
    var t = d < 1 ? 'today' : d < 90 ? d + (d === 1 ? ' day' : ' days') : d < 700 ? Math.round(d / 30.4) + ' months' : (d / 365.25).toFixed(1).replace('.0', '') + ' years';
    return d < 1 ? 'Ends today' : n < 0 ? 'Ended ' + t + ' ago' : t;
  }
  function addMonths(ymd, n) {
    var p = ymd.split('-').map(Number), first = new Date(Date.UTC(p[0], p[1] - 1 + n, 1));
    var last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    first.setUTCDate(Math.min(p[2], last));
    return first.toISOString().slice(0, 10);
  }
  // Suggested dates for a renewal: starts where the last one ended, and runs as long.
  function renewalDates(c) {
    if (!c || !c.start || !c.end || c.status === 'Expired') return { start: '', end: '' };
    var base = c.start, full = state.dbContracts && state.dbContracts.periods[c.school] || [];
    var last = full.filter(function (x) { return x.end === c.end; })[0]; if (last) base = last.start;
    var s = base.split('-').map(Number), e = c.end.split('-').map(Number);
    var months = Math.max(1, Math.round((e[0] - s[0]) * 12 + (e[1] - s[1]) + (e[2] - s[2]) / 30));
    var next = new Date(c.end + 'T00:00:00Z'); next.setUTCDate(next.getUTCDate() + 1);
    return { start: s[2] === e[2] ? c.end : next.toISOString().slice(0, 10), end: addMonths(c.end, months) };
  }
  function contractPdf(s) {
    var docs = state.dbContracts && state.dbContracts.docs[s.name] || [];
    return safeUrl(s.contract && s.contract.pdf) || safeUrl((docs.filter(function (d) { return d.signed; })[0] || docs[0] || {}).url);
  }

  function openContractModal(school, renew) {
    if (!isManager()) return;
    closePalette();
    var s = state.data.schools.filter(function (x) { return norm(x.name) === norm(school); })[0], c = s && s.contract;
    var v = renew ? renewalDates(c) : { start: '', end: '' };
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="add-h">' +
      '<div class="card-head"><h2 id="add-h" style="font-family:var(--display);font-size:20px;font-weight:800">' + (renew ? 'Renew contract' : 'Add a contract') + '</h2>' +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<form class="form" id="contract-form" novalidate><div class="fields">' +
      '<div class="field full"><label for="c-school">School</label><input id="c-school" name="school" list="c-schools" required autocomplete="off" placeholder="Pick a school, or type a new lease school" value="' + esc(school || '') + '"' + (renew ? ' readonly' : '') + '><datalist id="c-schools">' +
      state.data.schools.map(function (x) { return '<option value="' + esc(x.name) + '"></option>'; }).join('') + '</datalist></div>' +
      '<div class="field full"><label for="c-type">Contract type</label><select id="c-type" name="type"><option>Rental</option><option' + (c && c.type === 'Lease' ? ' selected' : '') + '>Lease</option></select></div>' +
      '<div class="field"><label for="c-start">Start date</label><input id="c-start" name="start" type="date" required value="' + esc(v.start) + '"></div>' +
      '<div class="field"><label for="c-end">End date</label><input id="c-end" name="end" type="date" required value="' + esc(v.end) + '"></div>' +
      (renew && v.start ? '<p class="small muted full" style="margin:-8px 0 0">Suggested from the last contract, same length. Check the dates against the signed copy.</p>' : '') +
      '<div class="field full"><label for="c-pdf">Signed contract PDF link <span class="muted" style="font-weight:400">(optional)</span></label><input id="c-pdf" name="pdf" type="url" placeholder="Paste a Google Drive sharing link"></div>' +
      '</div><div class="formfoot" style="border:0;padding:0"><span class="small muted">Past contracts are kept as history.</span><button type="submit" class="btn primary">Save contract</button></div></form></div></div>';
    var f = $(school ? '#c-start' : '#c-school'); if (f) f.focus();
  }

  // The next 12 months, with how many contracts end in each. Picking a month lists the schools.
  function contractMonths(schools) {
    var now = new Date(), cells = [], max = 1;
    for (var i = 0; i < 12; i++) {
      var d = new Date(now.getFullYear(), now.getMonth() + i, 1), key = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
      var list = schools.filter(function (s) { return s.contract && s.contract.status !== 'Expired' && String(s.contract.end).slice(0, 7) === key; });
      max = Math.max(max, list.length);
      cells.push({ key: key, d: d, list: list });
    }
    var open = cells.filter(function (c) { return c.key === state.ctMonth && c.list.length; })[0];
    return '<div class="ctm-row" role="group" aria-label="Contracts ending in the next 12 months">' + cells.map(function (c, i) {
      var label = c.d.toLocaleDateString('en-US', { month: 'short' }), n = c.list.length;
      return '<button type="button" class="ctm" data-action="ct-month" data-m="' + c.key + '"' + (n ? '' : ' disabled') + ' aria-expanded="' + (open === c) + '" aria-label="' + esc(c.d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) + ': ' + n + (n === 1 ? ' contract ends' : ' contracts end')) + '">' +
        '<b>' + (n || '') + '</b><i style="height:' + (n ? Math.max(8, Math.round(n / max * 44)) : 3) + 'px"></i><span>' + label + (i === 0 || c.d.getMonth() === 0 ? '<small>' + c.d.getFullYear() + '</small>' : '') + '</span></button>';
    }).join('') + '</div>' + (open ? '<div class="ctm-list">' + open.list.sort(function (x, y) { return x.contract.end.localeCompare(y.contract.end); }).map(function (s) {
      return '<a class="chip" style="text-decoration:none" href="' + schoolHref(s.name) + '">' + esc(s.name) + ' · ' + esc(fmtYmd(s.contract.end)) + '</a>'; }).join('') + '</div>' : '');
  }

  function viewContracts() {
    var schools = state.data.schools, mgr = isManager();
    var rank = { 'Renewing soon': 0, 'Expired': 1, 'Pending': 2, 'Active': 3 };
    var stOf = function (s) { return s.contract ? s.contract.status : 'No contract'; };
    var sorted = schools.slice().sort(function (a, b) {
      var ra = a.contract ? rank[a.contract.status] : 4, rb = b.contract ? rank[b.contract.status] : 4;
      if (ra !== rb) return ra - rb;
      if (a.contract && b.contract) return new Date(a.contract.end) - new Date(b.contract.end);
      return a.name.localeCompare(b.name);
    });
    var of = function (st) { return sorted.filter(function (s) { return stOf(s) === st; }); };
    var soon = of('Renewing soon'), cur = tfState('contracts').sel.Status || '';
    var kpi = function (st, label, note, tone) {
      return '<button type="button" class="kpi kpibtn' + (tone && of(st).length ? ' ' + tone : '') + '" data-action="ct-status" data-status="' + st + '" aria-pressed="' + (cur === st) + '"><span class="label">' + label + '</span><span class="value">' + of(st).length + '</span><span class="small muted">' + esc(note) + '</span></button>';
    };
    var row = function (s) {
      var c = s.contract, pdf = contractPdf(s), term = '<span class="muted">Not set</span>';
      if (c && c.end) {
        var t0 = c.start ? new Date(c.start + 'T00:00:00') : null, t1 = new Date(c.end + 'T00:00:00');
        var pct = t0 && t1 > t0 ? Math.max(0, Math.min(100, Math.round((Date.now() - t0) / (t1 - t0) * 100))) : null;
        term = '<span class="ct-term">' + (c.start ? esc(fmtYmd(c.start)) + ' to ' : 'Ends ') + esc(fmtYmd(c.end)) + '</span>' +
          (pct != null ? '<div class="sprog ct-bar" aria-hidden="true"><i' + (c.status === 'Expired' ? ' class="bad"' : '') + ' style="width:' + pct + '%"></i></div>' : '') +
          (c.renewed ? '<div class="small muted">Renewed from ' + esc(fmtYmd(c.renewed)) + '</div>' : '');
      }
      var act = !mgr ? '' : !c ? '<button type="button" class="btn sm" data-action="ct-add" data-school="' + esc(s.name) + '">Add contract</button>'
        : c.status === 'Renewing soon' || c.status === 'Expired' ? '<button type="button" class="btn sm primary" data-action="ct-renew" data-school="' + esc(s.name) + '">Renew</button>' : '';
      return '<tr data-f-status="' + esc(stOf(s)) + '" data-f-type="' + esc(c && c.type || '') + '" data-f-ends="' + esc(c && c.end ? c.end.slice(0, 4) : '') + '" data-f-pdf="' + (pdf ? 'Linked' : 'Missing') + '">' +
        '<td><a class="ct-school" href="' + schoolHref(s.name) + '">' + esc(s.name) + '</a></td><td>' + (c && c.type ? esc(c.type) : '') + '</td><td>' + (c ? term : '') + '</td>' +
        '<td>' + esc(timeLeft(c)) + '</td><td><span class="badge ' + (c ? CONTRACT_CLASS[c.status] || 'b-mute' : 'b-mute') + '">' + esc(stOf(s)) + '</span></td>' +
        '<td>' + (pdf ? '<a href="' + esc(pdf) + '" target="_blank" rel="noopener" aria-label="Open contract PDF for ' + esc(s.name) + '">Open' + icon('ext', 13, 2) + '</a>' : '<span class="muted small">Missing</span>') + '</td>' +
        (mgr ? '<td style="text-align:right">' + act + '</td>' : '') + '</tr>';
    };
    return '<header class="pagehead"><div class="titles"><h1 class="h1">Contracts</h1><p class="sub">Status comes from the dates, so it stays current on its own.' + (mgr ? ' Renewal reminders are emailed 60 and 30 days out.' : '') + '</p></div>' +
      (mgr ? '<button type="button" class="btn primary" data-action="ct-add">' + icon('plus', 16, 2) + 'Add contract</button>' : '') + '</header>' +
      '<section class="kpis ct-kpis" aria-label="Filter by status">' +
      kpi('Renewing soon', 'Renewing soon', soon.length ? soon[0].name + ' in ' + soon[0].contract.daysLeft + ' days' : 'Nothing due in 90 days', 'warn') +
      kpi('Expired', 'Expired', of('Expired').length ? 'Renew or close out' : 'None', 'bad') +
      kpi('Active', 'Active', 'More than 90 days left') +
      kpi('No contract', 'No contract on file', 'Schools with nothing saved') + '</section>' +
      '<section class="card" aria-labelledby="ctm-h"><div class="card-head"><h2 id="ctm-h">Ending in the next 12 months</h2><span class="hint">Pick a month to see the schools</span></div><div id="ct-months">' + contractMonths(schools) + '</div></section>' +
      '<section class="tablecard" aria-label="All contracts"><div class="scroll"><table class="cttable" data-tf="contracts" data-tf-page="25" data-tf-cols="Status@status,Type@type,Ends@ends,PDF@pdf"><thead><tr><th>School</th><th>Type</th><th>Term</th><th>Time left</th><th>Status</th><th>PDF</th>' + (mgr ? '<th><span class="sr-only">Action</span></th>' : '') + '</tr></thead><tbody>' +
      sorted.map(row).join('') + '</tbody></table></div></section>';
  }
  // The number cards and the Status dropdown are the same filter, so they always agree.
  function ctSync() {
    var cur = tfState('contracts').sel.Status || '';
    document.querySelectorAll('[data-action="ct-status"]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-status') === cur)); });
  }

  /* ---------------------------------------------------------------- */
  /* Contacts                                                         */
  /* ---------------------------------------------------------------- */

  var ROLE_CLASS = { Primary: 'b-good', Secondary: 'b-info', Housing: 'b-info', Billing: 'b-mute', Other: 'b-mute' };

  function webUrl(u) {
    u = String(u || '').trim();
    if (/^https?:\/\/[^\s"'<>]+$/i.test(u)) return u;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/[^\s"'<>]*)?$/i.test(u)) return 'https://' + u;
    return '';
  }
  function telHref(p) {
    var m = String(p || '').match(/\+?\d[\d\s().-]{5,}\d/);
    return m ? 'tel:' + m[0].replace(/[^\d+]/g, '') : '';
  }
  function money(n) { return n == null ? '' : '$' + Number(n).toFixed(2); }
  function copyBtn(text, what) {
    return '<button type="button" class="copybtn" data-action="copy" data-copy="' + esc(text) + '" aria-label="Copy ' + esc(what) + '" title="Copy ' + esc(what) + '">' + icon('copy', 15, 2) + '</button>';
  }
  function reachLine(kind, value) {
    if (!value) return '';
    var href = kind === 'mail' ? 'mailto:' + value : telHref(value);
    return '<div class="reachline">' + icon(kind, 14, 2) + (href ? '<a href="' + esc(href) + '">' + esc(value) + '</a>' : '<span>' + esc(value) + '</span>') + copyBtn(value, kind === 'mail' ? 'email' : 'phone') + '</div>';
  }

  function contactPerson(ct, editable) {
    return '<div class="contact' + (ct.status === 'Inactive' ? ' inactive' : '') + '">' +
      '<div class="avatar" aria-hidden="true">' + esc(initials(ct.name)) + '</div>' +
      '<div class="t"><div class="nm"><b>' + esc(ct.name) + '</b><span class="badge sm ' + (ROLE_CLASS[ct.role] || 'b-mute') + '">' + esc(ct.role) + '</span>' +
      (ct.status === 'Inactive' ? '<span class="badge sm b-mute">Inactive</span>' : '') +
      (ct.review ? '<span class="badge sm b-warn">' + icon('alert', 12, 2.2) + 'Review</span>' : '') + '</div>' +
      (ct.title ? '<span class="small muted">' + esc(ct.title) + '</span>' : '') +
      '<div class="reach">' + reachLine('mail', ct.email) + reachLine('phone', ct.phone) + '</div>' +
      (ct.review ? '<div class="reviewnote">' + esc(ct.review) + '</div>' : '') + '</div>' +
      (editable ? '<button type="button" class="copybtn" data-action="edit-contact" data-id="' + esc(ct.id) + '" aria-label="Edit ' + esc(ct.name) + '" title="Edit">' + icon('pencil', 15, 2) + '</button>' : '') +
      '</div>';
  }

  function contactsCard(schoolName, contacts, hist) {
    var mgr = can('contacts.edit');
    var list = contacts.slice().sort(function (a, b) { return (a.status === 'Inactive') - (b.status === 'Inactive'); });
    var active = list.filter(function (c) { return c.status === 'Active'; }).length;
    var histHtml = (mgr && hist && hist.length) ? '<details class="morebox"><summary>Contact changes · ' + hist.length + '</summary>' + hist.map(function (h) {
      return '<div class="hist"><span class="dot" aria-hidden="true"></span><div class="t"><b>' + esc(h.field) + '</b>' +
        '<span>' + (h.oldValue ? '<s>' + esc(h.oldValue) + '</s> to ' : '') + esc(h.newValue || '(blank)') + '</span>' +
        '<span>' + esc(h.by) + ' · ' + esc(relTime(h.at)) + '</span></div></div>';
    }).join('') + '</details>' : '';
    return '<section class="card span-all" aria-labelledby="ct-h"><div class="card-head"><div style="display:flex;flex-direction:column;gap:4px"><h2 id="ct-h">Contacts</h2>' +
      '<span class="hint">' + (active ? active + ' active contact' + (active === 1 ? '' : 's') : 'No active contacts yet') + '</span></div>' +
      '<div class="row">' + (mgr ? '<button type="button" class="btn sm" data-action="add-contact" data-school="' + esc(schoolName) + '">' + icon('plus', 15, 2) + 'Add contact</button>' : '') +
      '<a class="btn sm" href="#/contacts?school=' + encodeURIComponent(schoolName) + '">All contacts</a></div></div>' +
      (list.length ? '<div class="contact-grid">' + list.map(function (c) { return contactPerson(c, mgr); }).join('') + '</div>' : '<div class="empty">No contacts on file for this school yet.</div>') +
      histHtml + '</section>';
  }

  function profileCard(p) {
    if (!p) return '';
    var mgr = isManager();
    var a = p.address || {};
    var addrLines = [a.attention, a.line1, a.line2, [a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean);
    var addrText = addrLines.join('\n');
    var block = function (title, inner) { return inner ? '<div class="pblock"><span class="legend-title">' + title + '</span>' + inner + '</div>' : ''; };
    var link = function (label, u) { var w = webUrl(u); return w ? '<a class="plink" href="' + esc(w) + '" target="_blank" rel="noopener">' + icon('globe', 15, 2) + '<span>' + esc(label) + '</span>' + icon('ext', 13, 2) + '</a>' : ''; };
    var yn = function (label, v) { if (!v) return ''; var yes = /^y/i.test(v); return '<span class="badge sm ' + (yes ? 'b-good' : 'b-mute') + '">' + esc(label) + ': ' + (yes ? 'Yes' : 'No') + '</span>'; };

    var col1 = block('Mailing address', addrLines.length ? '<div class="row" style="gap:6px;align-items:flex-start;flex-wrap:nowrap"><div class="addr">' + esc(addrText) + '</div>' + copyBtn(addrText, 'address') + '</div>' : '<div class="small muted">No mailing address on file.</div>') +
      block('Links', link('School website', p.website) + link('Housing page', p.housingUrl) + link('Our listing on their site', p.listingUrl)) +
      (p.marketing ? block('Print materials', '<div class="chips">' + yn('Rack cards in stock', p.marketing.rackStock) + yn('Posters in stock', p.marketing.posterStock) + yn('Rack cards shipped', p.marketing.rackShipped) + yn('Posters shipped', p.marketing.posterShipped) + '</div>') : '') +
      (mgr && p.listingNotes ? block('Listing notes', '<p class="small" style="margin:0;white-space:pre-line">' + esc(p.listingNotes) + '</p>') : '');

    var facts = [['Products offered', p.products], ['Service', p.service], ['Service requirements', p.requirements], ['School rules', p.regulations]].filter(function (f) { return f[1]; });
    var prices = (p.pricing || []).length ? '<table class="prices"><thead><tr><th>Product</th><th class="num">Regular</th><th class="num">Early bird</th></tr></thead><tbody>' + p.pricing.map(function (x) {
      return '<tr><td><b>' + esc(x.product) + '</b>' + (x.notes ? '<div class="small muted">' + esc(x.notes) + '</div>' : '') + '</td><td class="num">' + esc(money(x.regular)) + '</td><td class="num">' + (x.earlyBird != null ? esc(money(x.earlyBird)) : '<span class="muted">None</span>') + '</td></tr>';
    }).join('') + '</tbody></table>' : '';
    var col2 = block('Service', facts.length ? '<dl class="facts one">' + facts.map(function (f) { return '<div><dt>' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd></div>'; }).join('') + '</dl>' : '') +
      block('Pricing', prices);

    var dorms = p.dorms || [];
    var chip = function (n) { return '<span class="chip">' + esc(n) + '</span>'; };
    var dormHtml = dorms.length ? '<div class="chips">' + dorms.slice(0, 14).map(chip).join('') + '</div>' +
      (dorms.length > 14 ? '<details class="morebox"><summary>Show all ' + dorms.length + ' halls</summary><div class="chips" style="margin-top:10px">' + dorms.slice(14).map(chip).join('') + '</div></details>' : '') : '';
    var flags = (p.flags || []).length ? '<div style="display:flex;flex-direction:column;gap:8px">' + p.flags.map(function (f) {
      return '<div class="reviewnote" style="margin:0"><b>' + esc(f.area) + ':</b> ' + esc(f.issue) + '</div>';
    }).join('') + '</div>' : '';
    var col3 = block('Residence halls' + (dorms.length ? ' · ' + dorms.length : ''), dormHtml || '<div class="small muted">No residence halls on file.</div>') +
      (mgr ? block('Data to review', flags) : '');

    return '<section class="card span-all" aria-labelledby="pf-h"><div class="card-head"><h2 id="pf-h">School profile</h2>' +
      (mgr && p.code ? '<span class="hint">School code: <b style="color:var(--ink)">' + esc(p.code) + '</b></span>' : '') + '</div>' +
      '<div class="profile-grid"><div class="stack" style="gap:22px">' + col1 + '</div><div class="stack" style="gap:22px">' + col2 + '</div><div class="stack" style="gap:22px">' + col3 + '</div></div></section>';
  }

  var CONTACT_FILTERS = [
    { key: 'all', label: 'All', mgr: false },
    { key: 'primary', label: 'Primary', mgr: false },
    { key: 'other', label: 'Other roles', mgr: false },
    { key: 'review', label: 'Needs review', mgr: true, cap: 'contacts.review' },
    { key: 'inactive', label: 'Inactive', mgr: true, cap: 'contacts.edit' },
    { key: 'missing', label: 'Schools with no contact', mgr: false }
  ];

  function contactMatches(ct, f) {
    if (f === 'inactive') { if (ct.status !== 'Inactive') return false; }
    else if (ct.status !== 'Active') return false;
    if (f === 'primary' && ct.role !== 'Primary') return false;
    if (f === 'other' && ct.role === 'Primary') return false;
    if (f === 'review' && !ct.review) return false;
    return true;
  }

  function filteredContacts() {
    var q = state.contactSearch.trim().toLowerCase();
    var sch = state.contactSchool;
    return (state.data.contacts || []).filter(function (ct) {
      if (!contactMatches(ct, state.contactFilter)) return false;
      if (sch && ct.school !== sch) return false;
      if (state.contactRole && ct.role !== state.contactRole) return false;
      if (q && (ct.name + ' ' + ct.title + ' ' + ct.email + ' ' + ct.phone + ' ' + ct.school + ' ' + ct.role).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }

  function schoolsWithoutContact() {
    var covered = {};
    (state.data.contacts || []).forEach(function (ct) { if (ct.status === 'Active') covered[ct.school.toLowerCase()] = true; });
    var q = state.contactSearch.trim().toLowerCase();
    return state.data.schools.filter(function (s) {
      return !covered[s.name.toLowerCase()] && (!q || s.name.toLowerCase().indexOf(q) !== -1) && (!state.contactSchool || s.name === state.contactSchool);
    });
  }

  function contactResults() {
    var mgr = can('contacts.edit');
    if (state.contactFilter === 'missing') {
      var miss = schoolsWithoutContact();
      return '<section class="card" style="gap:0">' + (miss.length ? miss.map(function (s) {
        return '<div class="rowlink"><span class="tag">' + esc(initials(s.name)) + '</span><span class="t"><a href="' + schoolHref(s.name) + '" style="color:var(--ink);text-decoration:none"><b>' + esc(s.name) + '</b></a><span>No active contact on file</span></span>' +
          (mgr ? '<button type="button" class="btn sm" data-action="add-contact" data-school="' + esc(s.name) + '">' + icon('plus', 15, 2) + 'Add contact</button>' : '') + '</div>';
      }).join('') : '<div class="empty">Every school has at least one active contact.</div>') + '</section>';
    }
    var list = filteredContacts();
    var emails = list.filter(function (c) { return c.email; }).length;
    var rows = list.length ? list.map(function (ct) {
      return '<tr' + (ct.status === 'Inactive' ? ' style="opacity:.6"' : '') + '><td><div class="namecell"><div class="avatar" aria-hidden="true">' + esc(initials(ct.name)) + '</div><div style="display:flex;flex-direction:column;gap:2px;min-width:0"><b>' + esc(ct.name) + '</b>' +
        (ct.title ? '<span class="small muted">' + esc(ct.title) + '</span>' : '') + (ct.review ? '<span class="small" style="color:var(--warn)">' + icon('alert', 12, 2.2) + ' ' + esc(ct.review) + '</span>' : '') + '</div></div></td>' +
        '<td><a class="plain" href="' + schoolHref(ct.school) + '">' + esc(ct.school) + '</a></td>' +
        '<td><span class="badge sm ' + (ROLE_CLASS[ct.role] || 'b-mute') + '">' + esc(ct.role) + '</span></td>' +
        '<td>' + (ct.email ? reachLine('mail', ct.email) : '<span class="muted small">None</span>') + '</td>' +
        '<td>' + (ct.phone ? reachLine('phone', ct.phone) : '<span class="muted small">None</span>') + '</td>' +
        '<td style="text-align:right">' + (mgr ? '<button type="button" class="btn sm" data-action="edit-contact" data-id="' + esc(ct.id) + '">' + icon('pencil', 14, 2) + 'Edit</button>' : '') + '</td></tr>';
    }).join('') : '<tr><td colspan="6"><div class="empty">No contacts match.</div></td></tr>';
    return '<section class="tablecard" aria-label="Contacts"><div class="scroll"><table>' +
      '<thead><tr><th scope="col">Name</th><th scope="col">School</th><th scope="col">Role</th><th scope="col">Email</th><th scope="col">Phone</th><th scope="col"><span class="sr-only">Edit</span></th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      '<div class="tfoot"><span>' + list.length + ' contact' + (list.length === 1 ? '' : 's') + '</span>' +
      (emails ? '<button type="button" class="btn sm" data-action="copy-emails">' + icon('copy', 14, 2) + 'Copy ' + emails + ' email' + (emails === 1 ? '' : 's') + '</button>' : '') + '</div></section>';
  }

  function viewContacts() {
    var d = state.data;
    var mgr = can('contacts.edit');
    var all = d.contacts || [];
    var active = all.filter(function (c) { return c.status === 'Active'; });
    var review = active.filter(function (c) { return c.review; }).length;
    var missing = schoolsWithoutContactAll();
    var covered = d.schools.length - missing;
    var names = {};
    d.schools.forEach(function (s) { names[s.name] = true; });
    all.forEach(function (c) { names[c.school] = true; });
    var opts = Object.keys(names).sort().map(function (n) { return '<option value="' + esc(n) + '"' + (n === state.contactSchool ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('');
    var pills = CONTACT_FILTERS.filter(function (f) { return !f.cap || can(f.cap); }).map(function (f) {
      var n = f.key === 'missing' ? missing : all.filter(function (c) { return contactMatches(c, f.key); }).length;
      return '<button type="button" class="pill" data-cfilter="' + f.key + '" aria-pressed="' + (state.contactFilter === f.key) + '">' + esc(f.label) + ' · ' + n + '</button>';
    }).join('');
    var kpis = [
      { label: 'Active contacts', value: active.length, f: 'all' },
      { label: 'Schools covered', value: covered + ' of ' + d.schools.length, f: 'all' },
      { label: 'Schools with no contact', value: missing, f: 'missing' }
    ];
    if (can('contacts.review')) kpis.push({ label: 'Needs review', value: review, f: 'review' });
    return '<header class="pagehead"><div class="titles"><h1 class="h1">Contacts</h1><p class="sub">Everyone we work with at ' + (can('directory') ? 'our partner schools' : 'your schools') + '. Click the copy icon next to any email or phone number.</p></div>' +
      (mgr ? '<button type="button" class="btn primary" data-action="add-contact">' + icon('plus', 16, 2) + 'Add contact</button>' : '') + '</header>' +
      '<section class="kpis" aria-label="Contact summary">' + kpis.map(function (k) {
        return '<button type="button" class="kpi kpibtn" data-cfilter="' + k.f + '"><span class="label">' + esc(k.label) + '</span><span class="value">' + esc(k.value) + '</span></button>';
      }).join('') + '</section>' +
      '<div class="row" style="justify-content:space-between;align-items:flex-end"><div class="row" role="group" aria-label="Contact filters">' + pills + '</div>' +
      '<div class="row" style="gap:10px"><div class="field" style="width:240px;max-width:100%"><label for="contact-school" class="sr-only">School</label><select id="contact-school"><option value="">All schools</option>' + opts + '</select></div>' +
      '<div class="field" style="width:150px;max-width:100%"><label for="contact-role" class="sr-only">Role</label><select id="contact-role"><option value="">All roles</option>' + Object.keys(all.reduce(function (o, c) { if (c.role) o[c.role] = 1; return o; }, {})).sort().map(function (n) { return '<option value="' + esc(n) + '"' + (n === state.contactRole ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field" style="width:240px;max-width:100%"><label for="contact-search" class="sr-only">Search contacts</label><input id="contact-search" type="search" placeholder="Search name, email, title" value="' + esc(state.contactSearch) + '" autocomplete="off"></div></div></div>' +
      '<div id="contact-results">' + contactResults() + '</div>';
  }

  function schoolsWithoutContactAll() {
    var covered = {};
    (state.data.contacts || []).forEach(function (ct) { if (ct.status === 'Active') covered[ct.school.toLowerCase()] = true; });
    return state.data.schools.filter(function (s) { return !covered[s.name.toLowerCase()]; }).length;
  }

  function repaintContacts() {
    var box = $('#contact-results');
    if (box) box.innerHTML = contactResults();
    document.querySelectorAll('[data-cfilter]').forEach(function (b) {
      if (b.classList.contains('pill')) b.setAttribute('aria-pressed', String(b.getAttribute('data-cfilter') === state.contactFilter));
    });
  }

  function currentSchoolName() {
    var route = parseRoute();
    return route.name === 'school' ? route.school : '';
  }

  // School Admins keep their own school's contacts current (Supabase only). Staff need the contacts.edit cap.
  function canEditContacts() { return can('contacts.edit') || (useDb() && role() === 'School Admin'); }

  function openContactModal(ct, presetSchool) {
    if (!canEditContacts()) return;
    var ownSchool = role() === 'School Admin' ? ((state.data.schools[0] || {}).name || '') : '';
    if (ownSchool) presetSchool = ownSchool;
    closePalette();
    var d = state.data;
    var roles = d.contactRoles || ['Primary', 'Secondary', 'Housing', 'Billing', 'Other'];
    var school = ct ? ct.school : (presetSchool || '');
    var names = {};
    d.schools.forEach(function (s) { names[s.name] = true; });
    (d.contacts || []).forEach(function (c) { names[c.school] = true; });
    var v = ct || { role: 'Primary', name: '', title: '', email: '', phone: '', status: 'Active' };
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="cm-h">' +
      '<div class="card-head"><h2 id="cm-h" style="font-family:var(--display);font-size:20px;font-weight:800">' + (ct ? 'Edit contact' : 'Add a contact') + '</h2>' +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<form class="form" id="contact-modal-form" data-id="' + esc(ct ? ct.id : '') + '" novalidate>' +
      (ct && ct.review ? '<div class="reviewnote" style="margin:0"><b>Flagged for review:</b> ' + esc(ct.review) + '<label class="checkline"><input type="checkbox" name="reviewed"> Mark as reviewed</label></div>' : '') +
      '<div class="fields">' +
      (ownSchool ? '<div class="field full"><label for="m-school">School</label><input id="m-school" name="school" readonly value="' + esc(ownSchool) + '"></div>' : '<div class="field full"><label for="m-school">School</label><input id="m-school" name="school" list="m-schools" required autocomplete="off" value="' + esc(school) + '"><datalist id="m-schools">' + Object.keys(names).sort().map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join('') + '</datalist></div>') +
      '<div class="field"><label for="m-name">Name</label><input id="m-name" name="name" required maxlength="120" value="' + esc(v.name) + '"></div>' +
      '<div class="field"><label for="m-role">Role</label><select id="m-role" name="role">' + roles.map(function (r) { return '<option' + (r === v.role ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field full"><label for="m-title">Title or department <span class="muted" style="font-weight:400">(optional)</span></label><input id="m-title" name="title" maxlength="160" value="' + esc(v.title) + '"></div>' +
      '<div class="field"><label for="m-email">Email</label><input id="m-email" name="email" type="email" maxlength="200" value="' + esc(v.email) + '"></div>' +
      '<div class="field"><label for="m-phone">Phone</label><input id="m-phone" name="phone" type="tel" maxlength="60" value="' + esc(v.phone) + '"></div>' +
      (ct ? '<div class="field"><label for="m-status">Status</label><select id="m-status" name="status"><option' + (v.status !== 'Inactive' ? ' selected' : '') + '>Active</option><option' + (v.status === 'Inactive' ? ' selected' : '') + '>Inactive</option></select></div>' : '') +
      '</div><div class="formfoot" style="border:0;padding:0"><span class="small muted">' + (ct ? 'Every change is kept in the school\'s contact history.' : 'Add an email, a phone number, or both.') + '</span>' +
      '<button type="submit" class="btn primary">' + (ct ? 'Save contact' : icon('plus', 16, 2) + 'Add contact') + '</button></div></form></div></div>';
    var first = $(school ? '#m-name' : '#m-school');
    if (first) first.focus();
  }

  function closeModal() {
    if (!state.modal) return;
    state.modal = false;
    $('#palette-root').innerHTML = '';
  }

  /* ---------------------------------------------------------------- */
  /* Team home (Customer Success, Sales, Finance, On-Field)           */
  /* ---------------------------------------------------------------- */

  var TEAM_INFO = {
    'Customer Success': 'Contacts, school details and logs, so every student and partner question gets a fast, right answer.',
    'Sales': 'Partner contacts, contracts and renewals, all in one place.',
    'Finance': 'Contracts, renewals and storage costs across every school.',
    'On-Field': 'Storage locations, access codes, stock and open tasks for every campus.'
  };

  function kpiCard(label, value, href, note) {
    return '<a class="kpi" href="' + href + '" style="text-decoration:none;color:var(--ink)"><span class="label">' + esc(label) + '</span><span class="value">' + esc(value) + '</span>' + (note ? '<span class="small muted">' + esc(note) + '</span>' : '') + '</a>';
  }

  function storageRateTotal(list) {
    return list.reduce(function (a, st) { var n = parseFloat(String(st.rate || '').replace(/[^0-9.]/g, '')); return a + (isFinite(n) ? n : 0); }, 0);
  }

  function viewTeamHome() {
    var d = state.data;
    var r = role();
    var schools = d.schools;
    var renewals = schools.filter(function (s) { return s.contract && s.contract.status === 'Renewing soon'; }).sort(function (a, b) { return a.contract.daysLeft - b.contract.daysLeft; });
    var storage = (d.storage || []).filter(function (st) { return st.status !== 'Closed'; });
    var critical = schools.filter(function (s) { return s.stockStatus === 'Critical'; });
    var tasks = schools.filter(function (s) { return s.openTasks; }).sort(function (a, b) { return b.openTasks - a.openTasks; });
    var contacts = (d.contacts || []).filter(function (c) { return c.status === 'Active'; });
    var review = contacts.filter(function (c) { return c.review; });
    var missing = schoolsWithoutContactAll();
    var kpis = '';
    var main = '';
    var schoolRow = function (s, sub, badge) { return '<a class="rowlink" href="' + schoolHref(s.name) + '"><span class="tag">' + esc(initials(s.name)) + '</span><span class="t"><b>' + esc(s.name) + '</b><span>' + esc(sub) + '</span></span>' + (badge || icon('chev')) + '</a>'; };
    var listCard = function (title, hint, rows, empty) { return '<section class="card" style="gap:0"><div class="card-head" style="margin-bottom:8px"><h2>' + title + '</h2>' + (hint ? '<span class="hint">' + hint + '</span>' : '') + '</div>' + (rows || '<div class="empty">' + empty + '</div>') + '</section>'; };
    var renewCard = listCard('Renewals in the next 90 days', 'Soonest first', renewals.map(function (s) { return schoolRow(s, 'Ends ' + fmtDate(s.contract.end) + ' · ' + s.contract.daysLeft + ' days left', contractBadge(s.contract)); }).join(''), 'No contracts end in the next 90 days.');

    if (r === 'Customer Success') {
      kpis = kpiCard('Active contacts', contacts.length, '#/contacts') + kpiCard('Contacts to review', review.length, '#/contacts?filter=review') + kpiCard('Schools with no contact', missing, '#/contacts?filter=missing') + kpiCard('Open CM tasks', tasks.reduce(function (a, s) { return a + s.openTasks; }, 0), '#/logs/cm');
      main = listCard('Contacts to review', 'Flagged in the master sheet', review.map(function (ct) {
        return '<a class="rowlink" href="' + schoolHref(ct.school) + '"><span class="tag">' + esc(initials(ct.name)) + '</span><span class="t"><b>' + esc(ct.name) + '</b><span>' + esc(ct.school) + ' · ' + esc(ct.review) + '</span></span>' + icon('chev') + '</a>';
      }).join(''), 'Every contact has been reviewed.') +
        listCard('Schools with open CM tasks', 'Most first', tasks.slice(0, 8).map(function (s) { return schoolRow(s, s.openTasks + ' open task' + (s.openTasks === 1 ? '' : 's')); }).join(''), 'No open CM tasks.');
    } else if (r === 'Sales') {
      var noContract = schools.filter(function (s) { return !s.contract; });
      kpis = kpiCard('Partner schools', schools.length, '#/schools') + kpiCard('Renewing in 90 days', renewals.length, '#/contracts') + kpiCard('No contract on file', noContract.length, '#/schools') + kpiCard('Active contacts', contacts.length, '#/contacts');
      main = renewCard + listCard('No contract on file', 'Worth a conversation', noContract.map(function (s) { return schoolRow(s, s.products.map(function (p) { return p.label; }).join(', ') || 'No products listed'); }).join(''), 'Every school has a contract on file.');
    } else if (r === 'Finance') {
      var total = storageRateTotal(storage);
      var expired = schools.filter(function (s) { return s.contract && s.contract.status === 'Expired'; });
      kpis = kpiCard('Monthly storage cost', money(total), '#/map?layer=storage', storage.length + ' locations') + kpiCard('Renewing in 90 days', renewals.length, '#/contracts') + kpiCard('Expired contracts', expired.length, '#/contracts') + kpiCard('Active contracts', schools.filter(function (s) { return s.contract && s.contract.status === 'Active'; }).length, '#/contracts');
      main = listCard('Storage costs', 'Highest first', storage.slice().sort(function (a, b) { return storageRateTotal([b]) - storageRateTotal([a]); }).map(function (st) {
        return '<a class="rowlink" href="#/map?storage=' + encodeURIComponent(st.id) + '"><span class="tag">' + icon('box', 16) + '</span><span class="t"><b>' + esc(st.company || st.address) + '</b><span>' + esc(st.school) + (st.size ? ' · ' + esc(st.size) : '') + '</span></span><b>' + (st.rate ? esc(money(storageRateTotal([st]))) + '<span class="small muted"> /mo</span>' : '<span class="small muted">No rate</span>') + '</b></a>';
      }).join(''), 'No storage locations yet.') + renewCard;
    } else {
      kpis = kpiCard('Storage locations', storage.length, '#/map?layer=storage') + kpiCard('Critical stock', critical.length, '#/schools', 'Schools') + kpiCard('Open CM tasks', tasks.reduce(function (a, s) { return a + s.openTasks; }, 0), '#/logs/cm') + kpiCard('Schools on the map', (d.locations || []).length, '#/map');
      main = '<section class="card" style="gap:4px"><div class="card-head" style="margin-bottom:8px"><h2>Storage locations</h2>' + (can('storage.edit') ? '<button type="button" class="btn sm" data-action="add-storage">' + icon('plus', 15, 2) + 'Add storage</button>' : '') + '</div>' +
        (storage.length ? '<div style="display:flex;flex-direction:column">' + storage.map(storageRow).join('') + '</div>' : '<div class="empty">No storage locations yet.</div>') + '</section>' +
        '<div class="stack">' + listCard('Critical stock', 'Restock first', critical.map(function (s) { return schoolRow(s, fmtNum(s.inStock) + ' in stock for ' + fmtNum(s.ordered) + ' ordered', '<span class="badge b-bad">Critical</span>'); }).join(''), 'No schools are critical right now.') +
        listCard('Open CM tasks', 'Most first', tasks.slice(0, 6).map(function (s) { return schoolRow(s, s.openTasks + ' open task' + (s.openTasks === 1 ? '' : 's')); }).join(''), 'No open CM tasks.') + '</div>';
    }
    var tiles = [
      can('map') ? ['#/map', 'map', 'Map', 'Schools and storage'] : null,
      ['#/schools', 'school', 'Schools', schools.length + ' schools'],
      can('contacts') ? ['#/contacts', 'users', 'Contacts', contacts.length + ' people'] : null,
      can('contract.docs') ? ['#/contracts', 'file', 'Contracts', renewals.length + ' renewing soon'] : null,
      can('logs') ? ['#/logs/cm', 'cm', 'CM Logs', 'Per school'] : null,
      can('assets') ? ['#/assets', 'library', 'Asset Library', (d.assets || []).length + ' files'] : null,
      can('finance') ? ['#/finance', 'dollar', 'Invoices and tax', 'Finance'] : null
    ].filter(Boolean);
    return '<header class="pagehead"><div class="titles"><span class="eyebrow">' + esc(today()) + ' · ' + esc(r) + '</span><h1 class="h1">' + greeting() + ', ' + esc(firstName(d.user.name)) + '</h1><p class="sub">' + esc(TEAM_INFO[r] || '') + '</p></div></header>' +
      todoStrip() +
      '<section class="kpis" aria-label="Summary">' + kpis + '</section>' +
      '<div class="tiles">' + tiles.map(function (t) { return '<a class="tile" href="' + t[0] + '"><span class="ic">' + icon(t[1], 20) + '</span><span style="display:flex;flex-direction:column;gap:4px"><b>' + t[2] + '</b><small>' + esc(t[3]) + '</small></span></a>'; }).join('') + '</div>' +
      '<div class="grid-2">' + main + '</div>' +
      '<section class="card" style="gap:4px"><h2 style="margin-bottom:10px">Recent activity</h2>' + activityList(d.activity, true) + '</section>';
  }

  /* ---------------------------------------------------------------- */
  /* Storage                                                          */
  /* ---------------------------------------------------------------- */

  function directionsUrl(lat, lng, addr) {
    if (lat != null && lng != null) return 'https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lng;
    return addr ? 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(addr) : '';
  }
  function storageAddress(st) {
    if (st.address && ((st.zip && st.address.indexOf(st.zip) !== -1) || (st.city && st.address.indexOf(st.city) !== -1))) return st.address;
    return [st.address, st.city, [st.state, st.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  }

  function storageRow(st) {
    var bits = [st.gate ? 'Gate ' + st.gate : '', st.padlock ? 'Lock ' + st.padlock : '', st.unit ? 'Unit ' + st.unit : ''].filter(Boolean);
    return '<a class="rowlink" href="#/map?storage=' + encodeURIComponent(st.id) + '"><span class="tag">' + icon('box', 16) + '</span><span class="t"><b>' + esc(st.company || st.address) + '</b><span>' + esc(st.school) + (st.city ? ' · ' + esc(st.city) : '') + '</span>' +
      (bits.length ? '<span class="codeline">' + bits.map(function (b) { return '<code>' + esc(b) + '</code>'; }).join('') + '</span>' : '') + '</span>' + icon('chev') + '</a>';
  }

  function storageItem(st, editable, withSchool) {
    var addr = storageAddress(st);
    var dir = directionsUrl(st.lat, st.lng, addr);
    var fact = function (label, v) { return v ? '<div><dt>' + label + '</dt><dd>' + esc(v) + '</dd></div>' : ''; };
    var secret = function (label, v) { return v ? '<div class="secret"><span class="small muted">' + label + '</span><b>' + esc(v) + '</b>' + copyBtn(v, label.toLowerCase()) + '</div>' : ''; };
    var codes = secret('Gate code', st.gate) + secret('Padlock', st.padlock) + secret('Account login', st.accountLogin) + secret('Account email', st.accountEmail);
    var site = webUrl(st.website);
    return '<div class="storage' + (st.status === 'Closed' ? ' inactive' : '') + '">' +
      '<div class="card-head" style="align-items:flex-start"><div style="display:flex;gap:12px;min-width:0"><span class="tag">' + icon('box', 18) + '</span><div style="display:flex;flex-direction:column;gap:4px;min-width:0">' +
      '<div class="nm"><b>' + esc(st.company || 'Storage') + '</b><span class="badge sm b-info">' + esc(st.type || 'Storage') + '</span>' + (st.status === 'Closed' ? '<span class="badge sm b-mute">Closed</span>' : '') + '</div>' +
      (withSchool ? '<a class="small plain" href="' + schoolHref(st.school) + '">' + esc(st.school) + '</a>' : '') + '</div></div>' +
      '<div class="row" style="gap:4px;flex-wrap:nowrap">' + (dir ? '<a class="copybtn" href="' + esc(dir) + '" target="_blank" rel="noopener" title="Directions" aria-label="Directions to ' + esc(st.company || 'storage') + '">' + icon('dir', 16, 2) + '</a>' : '') +
      (can('map') && st.lat != null ? '<a class="copybtn" href="#/map?storage=' + encodeURIComponent(st.id) + '" title="Show on map" aria-label="Show on map">' + icon('map', 16, 2) + '</a>' : '') +
      (editable ? '<button type="button" class="copybtn" data-action="edit-storage" data-id="' + esc(st.id) + '" title="Edit" aria-label="Edit ' + esc(st.company || 'storage') + '">' + icon('pencil', 15, 2) + '</button>' : '') + '</div></div>' +
      (addr ? '<div class="reachline">' + icon('pin', 14, 2) + '<span>' + esc(addr) + '</span>' + copyBtn(addr, 'address') + '</div>' : '') +
      '<dl class="facts">' + fact('Size', st.size) + fact('Unit', st.unit) + (st.rate ? fact('Monthly rate', money(storageRateTotal([st]))) : '') + fact('Location contact', st.contact) + '</dl>' +
      (codes ? '<div class="codes">' + codes + '</div>' : '') +
      (site ? '<a class="plink" href="' + esc(site) + '" target="_blank" rel="noopener">' + icon('globe', 15, 2) + '<span>' + esc(site.replace(/^https?:\/\//, '').replace(/\/$/, '')) + '</span>' + icon('ext', 13, 2) + '</a>' : '') +
      (st.notes ? '<p class="small muted" style="margin:0;white-space:pre-line">' + esc(st.notes) + '</p>' : '') +
      '</div>';
  }

  function storageCard(schoolName, list, hist) {
    if (!list) return '';
    var edit = can('storage.edit');
    var histHtml = (hist && hist.length) ? '<details class="morebox"><summary>Storage changes · ' + hist.length + '</summary>' + hist.map(function (h) {
      return '<div class="hist"><span class="dot" aria-hidden="true"></span><div class="t"><b>' + esc(h.field) + '</b><span>' + (h.oldValue ? '<s>' + esc(h.oldValue) + '</s> to ' : '') + esc(h.newValue || '(blank)') + '</span><span>' + esc(h.by) + ' · ' + esc(relTime(h.at)) + '</span></div></div>';
    }).join('') + '</details>' : '';
    return '<section class="card span-all" aria-labelledby="st-h"><div class="card-head"><div style="display:flex;flex-direction:column;gap:4px"><h2 id="st-h">Storage</h2><span class="hint">' + (list.length ? list.length + ' location' + (list.length === 1 ? '' : 's') : 'Where our products are kept near campus') + '</span></div>' +
      (edit ? '<button type="button" class="btn sm" data-action="add-storage" data-school="' + esc(schoolName) + '">' + icon('plus', 15, 2) + 'Add storage</button>' : '') + '</div>' +
      (list.length ? '<div class="contact-grid" style="grid-template-columns:repeat(auto-fill,minmax(340px,1fr))">' + list.map(function (st) { return storageItem(st, edit, false); }).join('') + '</div>' : '<div class="empty">No storage location on file for this school.</div>') +
      histHtml + '</section>';
  }

  var STORAGE_TYPES = ['Self storage', 'On campus', 'Semi parking', 'Yard', 'Warehouse', 'Other'];

  function openStorageModal(st, presetSchool) {
    if (!can('storage.edit')) return;
    closePalette();
    var d = state.data;
    var names = {};
    d.schools.forEach(function (s) { names[s.name] = true; });
    (d.locations || []).forEach(function (l) { names[l.school] = true; });
    var v = st || { type: 'Self storage', status: 'Active' };
    var f = function (id, label, val, opts) {
      opts = opts || {};
      return '<div class="field' + (opts.full ? ' full' : '') + '"><label for="s-' + id + '">' + label + (opts.optional ? ' <span class="muted" style="font-weight:400">(optional)</span>' : '') + '</label>' +
        (opts.area ? '<textarea id="s-' + id + '" name="' + id + '" maxlength="1000">' + esc(val || '') + '</textarea>' : '<input id="s-' + id + '" name="' + id + '" value="' + esc(val || '') + '"' + (opts.list ? ' list="' + opts.list + '" autocomplete="off"' : '') + (opts.mode ? ' inputmode="' + opts.mode + '"' : '') + '>') + '</div>';
    };
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="sm-h">' +
      '<div class="card-head"><h2 id="sm-h" style="font-family:var(--display);font-size:20px;font-weight:800">' + (st ? 'Edit storage location' : 'Add a storage location') + '</h2>' +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<form class="form" id="storage-modal-form" data-id="' + esc(st ? st.id : '') + '" novalidate><div class="fields">' +
      f('school', 'School', st ? st.school : (presetSchool || ''), { full: true, list: 's-schools' }) + '<datalist id="s-schools">' + Object.keys(names).sort().map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join('') + '</datalist>' +
      '<div class="field"><label for="s-type">Type</label><select id="s-type" name="type">' + STORAGE_TYPES.map(function (t) { return '<option' + (t === v.type ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
      f('company', 'Company or place', v.company) +
      f('address', 'Street address', v.address, { full: true }) +
      f('city', 'City', v.city) + f('state', 'State', v.state) + f('zip', 'ZIP', v.zip, { mode: 'numeric' }) + f('size', 'Size', v.size, { optional: true }) +
      f('unit', 'Unit or trailer', v.unit, { optional: true }) + f('rate', 'Monthly rate', v.rate, { optional: true, mode: 'decimal' }) +
      '<span class="legend-title">Access</span>' +
      f('gate', 'Gate code', v.gate, { optional: true }) + f('padlock', 'Padlock', v.padlock, { optional: true }) +
      f('accountEmail', 'Account email', v.accountEmail, { optional: true }) + f('accountLogin', 'Account login', v.accountLogin, { optional: true }) +
      '<span class="legend-title">Details</span>' +
      f('contact', 'Location contact', v.contact, { optional: true }) + f('website', 'Website', v.website, { optional: true }) +
      f('notes', 'Notes', v.notes, { full: true, area: true, optional: true }) +
      (st ? '<div class="field"><label for="s-status">Status</label><select id="s-status" name="status"><option' + (v.status !== 'Closed' ? ' selected' : '') + '>Active</option><option' + (v.status === 'Closed' ? ' selected' : '') + '>Closed</option></select></div>' : '') +
      '</div><div class="formfoot" style="border:0;padding:0"><span class="small muted">Codes are only shown to Managers, On-Field and Campus Managers.</span>' +
      '<button type="submit" class="btn primary">' + (st ? 'Save storage' : icon('plus', 16, 2) + 'Add storage') + '</button></div></form></div></div>';
    var first = $(st || presetSchool ? '#s-company' : '#s-school');
    if (first) first.focus();
  }

  /* ---------------------------------------------------------------- */
  /* Map                                                              */
  /* ---------------------------------------------------------------- */

  var PROGRAM_COLORS = { Rental: '#1F6FB5', Lease: '#5FA02E', Purchase: '#E08A1E', Other: '#8A99A8' };
  var PROGRAMS = ['Rental', 'Lease', 'Purchase', 'Other'];
  var leafletPromise = null;

  function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise(function (resolve, reject) {
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(css);
      var s = document.createElement('script');
      s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      s.onload = function () { resolve(window.L); };
      s.onerror = function () { leafletPromise = null; reject(new Error('The map could not load. Check your connection and try again.')); };
      document.head.appendChild(s);
    });
    return leafletPromise;
  }

  function programOf(p) { return PROGRAMS.indexOf(p) !== -1 ? p : 'Other'; }

  function mapPoints() {
    var d = state.data;
    var bySchool = {};
    d.schools.forEach(function (s) { bySchool[norm(s.name)] = s; });
    var seen = {};
    var pts = (d.locations || []).map(function (l) {
      var s = bySchool[norm(l.school)] || null;
      var program = programOf(l.program || (s && s.contract && s.contract.type));
      var key = l.lat.toFixed(3) + ',' + l.lng.toFixed(3);
      var n = seen[key] = (seen[key] || 0) + 1;
      return { id: 'sc:' + l.school, kind: 'school', name: l.school, program: program, lat: l.lat, lng: l.lng + (n - 1) * 0.012, loc: l, school: s };
    });
    (d.storage || []).forEach(function (st) {
      if (st.lat == null || st.lng == null || st.status === 'Closed') return;
      pts.push({ id: 'st:' + st.id, kind: 'storage', name: st.company || st.address || 'Storage', lat: st.lat, lng: st.lng, storage: st });
    });
    return pts;
  }

  function mapFiltered() {
    var m = state.map;
    var q = m.q.trim().toLowerCase();
    return mapPoints().filter(function (p) {
      if (p.kind === 'storage') { if (!m.storage) return false; }
      else {
        if (!m.programs[p.program]) return false;
        if (m.critical && !(p.school && p.school.stockStatus === 'Critical')) return false;
      }
      if (!q) return true;
      var hay = p.kind === 'storage' ? [p.name, p.storage.school, p.storage.city, p.storage.state, p.storage.type].join(' ') : [p.name, p.loc.city, p.loc.state, p.program].join(' ');
      return hay.toLowerCase().indexOf(q) !== -1;
    });
  }

  function miles(a, b) {
    var R = 3958.8, toR = Math.PI / 180;
    var dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  }

  function viewMap(query) {
    if (!state.map) state.map = { programs: { Rental: true, Lease: true, Purchase: true, Other: true }, storage: true, critical: false, q: '', selected: null };
    var m = state.map;
    m.selected = null;
    if (query.school) m.selected = 'sc:' + query.school;
    if (query.storage) { m.selected = 'st:' + query.storage; m.storage = true; }
    if (query.layer === 'storage') { m.storage = true; m.programs = { Rental: false, Lease: false, Purchase: false, Other: false }; }
    return '<header class="pagehead"><div class="titles"><h1 class="h1">Map</h1><p class="sub">Every school we rent, lease and sell to' + (can('storage') ? ', plus our storage spots' : '') + '. Click a pin to see how it connects.</p></div></header>' +
      '<div class="mapwrap"><aside class="card mappanel" id="map-panel" aria-label="Map details">' + mapPanel() + '</aside>' +
      '<div class="mapbox"><div id="map" role="region" aria-label="Map of schools"><div class="empty" style="margin:20px">Loading the map...</div></div>' +
      '<div class="maplegend">' + PROGRAMS.map(function (p) { return '<span><i style="background:' + PROGRAM_COLORS[p] + '"></i>' + p + '</span>'; }).join('') + (can('storage') ? '<span><i class="sq"></i>Storage</span>' : '') + '<span><i style="background:#fff;border:2px solid #D64545"></i>Critical stock</span></div></div></div>';
  }

  function mapPanel() {
    var m = state.map;
    var all = mapPoints();
    if (m.selected) {
      var p = all.filter(function (x) { return x.id === m.selected; })[0];
      if (p) return p.kind === 'storage' ? mapStorageDetail(p, all) : mapSchoolDetail(p, all);
    }
    var counts = {};
    all.forEach(function (x) { var k = x.kind === 'storage' ? 'storage' : x.program; counts[k] = (counts[k] || 0) + 1; });
    var chips = PROGRAMS.filter(function (p) { return counts[p]; }).map(function (p) {
      return '<button type="button" class="pill sm" data-mapf="' + p + '" aria-pressed="' + !!m.programs[p] + '"><i class="dot" style="background:' + PROGRAM_COLORS[p] + '"></i>' + p + ' · ' + counts[p] + '</button>';
    }).join('') + (counts.storage ? '<button type="button" class="pill sm" data-mapf="storage" aria-pressed="' + m.storage + '"><i class="dot sq"></i>Storage · ' + counts.storage + '</button>' : '') +
      (all.some(function (x) { return x.school && x.school.stockStatus === 'Critical'; }) ? '<button type="button" class="pill sm" data-mapf="critical" aria-pressed="' + m.critical + '">Critical stock only</button>' : '');
    var list = mapFiltered().sort(function (a, b) { return (a.kind === b.kind ? 0 : a.kind === 'school' ? -1 : 1) || a.name.localeCompare(b.name); });
    return '<div class="field"><label for="map-search" class="sr-only">Search the map</label><input id="map-search" type="search" placeholder="Search schools, cities, storage" value="' + esc(m.q) + '" autocomplete="off"></div>' +
      '<div class="row" style="gap:6px">' + chips + '</div>' +
      '<div class="small muted">' + list.length + ' on the map</div>' +
      '<div class="maplist" id="map-list">' + mapListHtml(list) + '</div>';
  }

  function mapListHtml(list) {
    if (!list.length) return '<div class="empty">Nothing matches these filters.</div>';
    return list.map(function (p) {
      var sub = p.kind === 'storage' ? [p.storage.type, p.storage.school].filter(Boolean).join(' · ') : [p.program, [p.loc.city, p.loc.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
      var mark = p.kind === 'storage' ? '<span class="pinmark sq"></span>' : '<span class="pinmark' + (p.school && p.school.stockStatus === 'Critical' ? ' crit' : '') + '" style="background:' + PROGRAM_COLORS[p.program] + '"></span>';
      return '<button type="button" class="maprow" data-mappick="' + esc(p.id) + '">' + mark + '<span class="t"><b>' + esc(p.name) + '</b><span>' + esc(sub) + '</span></span>' + icon('chev', 16) + '</button>';
    }).join('');
  }

  function nearbyStorage(p, all) {
    return all.filter(function (x) { return x.kind === 'storage'; }).map(function (x) {
      return { p: x, mi: miles(p, x), own: norm(x.storage.school) === norm(p.name) };
    }).filter(function (x) { return x.own || x.mi < 60; }).sort(function (a, b) { return (b.own - a.own) || a.mi - b.mi; }).slice(0, 4);
  }

  function mapSchoolDetail(p, all) {
    var s = p.school;
    var l = p.loc;
    var addr = l.address && ((l.zip && l.address.indexOf(l.zip) !== -1) || (l.city && l.address.indexOf(l.city) !== -1)) ? l.address : [l.address, l.city, [l.state, l.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    var contacts = (state.data.contacts || []).filter(function (c) { return c.status === 'Active' && norm(c.school) === norm(p.name); });
    var primary = contacts.filter(function (c) { return c.role === 'Primary'; })[0] || contacts[0];
    var near = nearbyStorage(p, all);
    var block = function (title, inner) { return inner ? '<div class="pblock"><span class="legend-title">' + title + '</span>' + inner + '</div>' : ''; };
    var stock = s && s.products && s.products.length ? s.products.slice(0, 4).map(function (pr) {
      return '<div style="display:flex;flex-direction:column;gap:6px"><div class="card-head"><span style="font-weight:600;font-size:13px">' + esc(pr.label) + '</span>' + (pr.status ? '<span class="badge sm ' + (STOCK_CLASS[pr.status] || 'b-mute') + '">' + esc(pr.status === 'Check' ? 'Check' : pr.status) + '</span>' : '') + '</div>' +
        (pr.ordered != null ? covBar(pr.inStock, pr.ordered, pr.status) + '<span class="small muted">' + (pr.inStock == null ? 'Stock count missing' : fmtNum(pr.inStock) + ' in stock for ' + fmtNum(pr.ordered) + ' ordered') + '</span>' : '') + '</div>';
    }).join('') : '';
    return '<button type="button" class="btn sm" data-action="map-back" style="align-self:flex-start">' + icon('chev', 14, 2).replace('<svg', '<svg style="transform:rotate(180deg)"') + 'All locations</button>' +
      '<div style="display:flex;flex-direction:column;gap:8px"><h2 style="font-family:var(--display);font-size:20px;font-weight:800;margin:0">' + esc(p.name) + '</h2>' +
      '<div class="row" style="gap:6px"><span class="badge sm" style="background:' + PROGRAM_COLORS[p.program] + ';color:#fff">' + esc(p.program) + '</span>' + (s && s.contract ? contractBadge(s.contract) : '') + (s && s.openTasks ? '<span class="badge sm b-info">' + s.openTasks + ' open CM task' + (s.openTasks === 1 ? '' : 's') + '</span>' : '') + '</div></div>' +
      block('Campus', (addr ? '<div class="reachline">' + icon('pin', 14, 2) + '<span>' + esc(addr) + '</span>' + copyBtn(addr, 'address') + '</div>' : '') +
        '<a class="plink" href="' + esc(directionsUrl(l.lat, l.lng, addr)) + '" target="_blank" rel="noopener">' + icon('dir', 15, 2) + '<span>Directions</span>' + icon('ext', 13, 2) + '</a>') +
      block('Stock', stock) +
      block('Inventory', invSummaryLine('school:' + schoolKey(p.name)) + invSummaryLine('sold:' + schoolKey(p.name))) +
      block('Contact', primary ? '<div style="display:flex;flex-direction:column;gap:2px"><b style="font-size:14px">' + esc(primary.name) + '</b>' + (primary.title ? '<span class="small muted">' + esc(primary.title) + '</span>' : '') + reachLine('mail', primary.email) + reachLine('phone', primary.phone) + '</div>' + (contacts.length > 1 ? '<span class="small muted">+' + (contacts.length - 1) + ' more on the school page</span>' : '') : '') +
      block('Storage nearby', near.map(function (x) {
        return '<button type="button" class="maprow" data-mappick="' + esc(x.p.id) + '"><span class="pinmark sq"></span><span class="t"><b>' + esc(x.p.name) + '</b><span>' + esc(x.p.storage.type || 'Storage') + ' · ' + (x.mi < 0.2 ? 'on campus' : x.mi.toFixed(1) + ' mi away') + (x.own ? '' : ' · ' + esc(x.p.storage.school)) + '</span></span>' + icon('chev', 16) + '</button>';
      }).join('')) +
      (s ? '<a class="btn primary" href="' + schoolHref(s.name) + '">Open school page' + icon('chev', 16, 2) + '</a>' : '<p class="small muted" style="margin:0">' + (p.program === 'Purchase' ? 'A Purchase school. It has no CM Log or rental stock in Pangia.' : 'Not in the Pangia directory yet.') + '</p>');
  }

  function mapStorageDetail(p, all) {
    var st = p.storage;
    var campus = all.filter(function (x) { return x.kind === 'school' && norm(x.name) === norm(st.school); })[0];
    return '<button type="button" class="btn sm" data-action="map-back" style="align-self:flex-start">' + icon('chev', 14, 2).replace('<svg', '<svg style="transform:rotate(180deg)"') + 'All locations</button>' +
      storageItem(st, can('storage.edit'), true) +
      (invSummaryLine('wh:' + st.id) ? '<div class="pblock"><span class="legend-title">Inventory here</span>' + invSummaryLine('wh:' + st.id) + '<a class="plink" href="#/inventory?tab=stock&loc=' + encodeURIComponent(st.company || '') + '">' + icon('layers', 15, 2) + '<span>Open in Inventory</span></a></div>' : '') +
      (campus ? '<button type="button" class="maprow" data-mappick="' + esc(campus.id) + '"><span class="pinmark" style="background:' + PROGRAM_COLORS[campus.program] + '"></span><span class="t"><b>' + esc(campus.name) + '</b><span>Campus · ' + (miles(p, campus) < 0.2 ? 'on campus' : miles(p, campus).toFixed(1) + ' mi away') + '</span></span>' + icon('chev', 16) + '</button>' : '');
  }

  function setMapTiles() {
    var L = window.L;
    if (!L || !state.mapObj) return;
    if (state.mapTiles) state.mapObj.removeLayer(state.mapTiles);
    // OpenStreetMap tiles need no key. Dark mode is done with a CSS filter on the tiles.
    state.mapTiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, className: 'pangia-tiles', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    }).addTo(state.mapObj);
  }

  function drawMarkers(fit) {
    var L = window.L;
    if (!L || !state.mapObj) return;
    if (state.mapLayer) state.mapObj.removeLayer(state.mapLayer);
    var layer = L.layerGroup();
    var markers = {};
    var pts = mapFiltered();
    pts.forEach(function (p) {
      var mk;
      var sel = state.map.selected === p.id;
      if (p.kind === 'storage') {
        mk = L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'stpin' + (sel ? ' sel' : ''), html: '<span>' + icon('box', 12, 2.4) + '</span>', iconSize: [22, 22], iconAnchor: [11, 11] }), keyboard: true, title: p.name });
      } else {
        var crit = p.school && p.school.stockStatus === 'Critical';
        mk = L.circleMarker([p.lat, p.lng], { radius: sel ? 10 : 7, fillColor: PROGRAM_COLORS[p.program], fillOpacity: 1, color: crit ? '#D64545' : (sel ? '#10233A' : '#FFFFFF'), weight: crit || sel ? 3 : 2 });
      }
      mk.bindTooltip(esc(p.name), { direction: 'top', offset: [0, -6] });
      mk.on('click', function () { selectMapPoint(p.id, false); });
      mk.addTo(layer);
      markers[p.id] = mk;
    });
    layer.addTo(state.mapObj);
    state.mapLayer = layer;
    state.mapMarkers = markers;
    if (fit && pts.length) {
      var sel = pts.filter(function (p) { return p.id === state.map.selected; })[0];
      if (sel) state.mapObj.setView([sel.lat, sel.lng], 11);
      else state.mapObj.fitBounds(L.latLngBounds(pts.map(function (p) { return [p.lat, p.lng]; })).pad(0.08), { maxZoom: 9 });
    }
  }

  function selectMapPoint(id, fly) {
    state.map.selected = id;
    var panel = $('#map-panel');
    if (panel) { panel.innerHTML = mapPanel(); panel.scrollTop = 0; }
    drawMarkers(false);
    var p = mapPoints().filter(function (x) { return x.id === id; })[0];
    if (p && state.mapObj && fly) state.mapObj.flyTo([p.lat, p.lng], Math.max(state.mapObj.getZoom(), 10), { duration: 0.6 });
  }

  function initMap() {
    loadLeaflet().then(function (L) {
      var el = $('#map');
      if (!el || parseRoute().name !== 'map') return;
      el.innerHTML = '';
      state.mapObj = L.map(el, { zoomControl: true, worldCopyJump: true }).setView([39.5, -96], 4);
      setMapTiles();
      drawMarkers(true);
    }).catch(function (err) {
      var el = $('#map');
      if (el) el.innerHTML = '<div class="empty" style="margin:20px">' + esc(err.message) + '</div>';
    });
  }

  function destroyMap() {
    if (state.mapObj) { try { state.mapObj.remove(); } catch (e) { /* already gone */ } }
    state.mapObj = null; state.mapLayer = null; state.mapTiles = null; state.mapMarkers = null;
  }

  function repaintMapPanel() {
    var list = $('#map-list');
    var panel = $('#map-panel');
    if (state.map.selected || !list) { if (panel) panel.innerHTML = mapPanel(); }
    else list.innerHTML = mapListHtml(mapFiltered().sort(function (a, b) { return (a.kind === b.kind ? 0 : a.kind === 'school' ? -1 : 1) || a.name.localeCompare(b.name); }));
    drawMarkers(false);
  }

  /* ---------------------------------------------------------------- */
  /* Asset Library                                                    */
  /* ---------------------------------------------------------------- */

  var FORMAT_COLORS = { PDF: '#C2410C', DOCX: '#1D5FBF', DOC: '#1D5FBF', XLSX: '#1E7B45', XLS: '#1E7B45', PPTX: '#C04A1A', GDOC: '#1D5FBF', GSHEET: '#1E7B45', GSLIDES: '#B7791F', CANVA: '#7C3AED', PNG: '#0E7490', JPG: '#0E7490', SVG: '#0E7490', FOLDER: '#5B6B7C', LINK: '#5B6B7C' };
  var CATEGORY_ICON = { 'Spec sheet': 'file', 'SOP': 'cm', 'Marketing kit': 'spark', 'Poster': 'layers', 'Rack card': 'layers', 'Email': 'mail', 'Social': 'users', 'Logo': 'spark', 'Presentation': 'layers', 'Template': 'pencil', 'Training': 'school', 'Other': 'file' };

  function assetList() { return (state.data.assets || []); }

  function filteredAssets() {
    var a = state.assets;
    var q = a.q.trim().toLowerCase();
    return assetList().filter(function (x) {
      if (a.audience !== 'all' && x.audience !== a.audience) return false;
      if (a.category !== 'all' && x.category !== a.category) return false;
      if (a.archived !== (x.status === 'Archived')) return false;
      if (q && [x.title, x.description, x.product, x.category, x.tags, x.audience, x.format].join(' ').toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }

  function assetCard(x) {
    var u = safeUrl(x.url);
    var color = FORMAT_COLORS[x.format] || '#5B6B7C';
    var restricted = x.access && x.access.length;
    return '<article class="asset' + (x.status === 'Archived' ? ' inactive' : '') + '">' +
      '<a class="asset-top" href="' + esc(u) + '" target="_blank" rel="noopener" style="--fmt:' + color + '" aria-label="Open ' + esc(x.title) + '">' +
      '<span class="asset-ic">' + icon(CATEGORY_ICON[x.category] || 'file', 22, 1.8) + '</span><span class="asset-fmt">' + esc(x.format || 'LINK') + '</span></a>' +
      '<div class="asset-body"><div class="row" style="gap:6px"><span class="badge sm b-info">' + esc(x.category) + '</span><span class="badge sm ' + (x.audience === 'Internal' ? 'b-mute' : 'b-good') + '">' + esc(x.audience) + '</span>' +
      (restricted ? '<span class="badge sm b-warn" title="Only these teams can see it">' + icon('lock', 11, 2.2) + esc(x.access.join(', ')) + '</span>' : '') +
      (x.status === 'Archived' ? '<span class="badge sm b-mute">Archived</span>' : '') + '</div>' +
      '<b class="asset-title">' + esc(x.title) + '</b>' +
      (x.description ? '<p class="asset-desc">' + esc(x.description) + '</p>' : '') +
      '<div class="asset-foot"><span class="small muted">' + esc(x.source || 'Link') + (x.updatedAt ? ' · ' + esc(relTime(x.updatedAt)) : '') + '</span>' +
      '<span class="row" style="gap:2px;flex-wrap:nowrap">' + copyBtn(u, 'link') +
      (can('assets.edit') ? '<button type="button" class="copybtn" data-action="edit-asset" data-id="' + esc(x.id) + '" title="Edit" aria-label="Edit ' + esc(x.title) + '">' + icon('pencil', 15, 2) + '</button>' : '') +
      '<a class="btn sm primary" href="' + esc(u) + '" target="_blank" rel="noopener">Open' + icon('ext', 14, 2) + '</a></span></div></div></article>';
  }

  function assetResults() {
    var list = filteredAssets();
    if (!list.length) return '<div class="empty">' + (assetList().length ? 'Nothing matches these filters.' : 'The library is empty. Run importAssets() in Apps Script to load the spec sheets and SOPs.') + '</div>';
    var groups = {};
    list.forEach(function (x) { (groups[x.category] = groups[x.category] || []).push(x); });
    var order = ((state.data.assetOptions || {}).categories || []).concat(Object.keys(groups));
    var seen = {};
    return order.filter(function (c) { if (seen[c] || !groups[c]) return false; seen[c] = true; return true; }).map(function (c) {
      return '<section class="asset-group"><div class="card-head"><h2>' + esc(c) + (/s$/.test(c) || c === 'Other' ? '' : 's') + '</h2><span class="hint">' + groups[c].length + ' file' + (groups[c].length === 1 ? '' : 's') + '</span></div>' +
        '<div class="asset-grid">' + groups[c].map(assetCard).join('') + '</div></section>';
    }).join('');
  }

  function viewAssets(query) {
    if (!state.assets) state.assets = { audience: 'all', category: 'all', q: '', archived: false };
    var a = state.assets;
    if (query.q != null) a.q = query.q;
    if (query.category) a.category = query.category;
    var all = assetList().filter(function (x) { return x.status !== 'Archived'; });
    var count = function (fn) { return all.filter(fn).length; };
    var audTabs = [['all', 'Everything'], ['B2B', 'B2B · partners'], ['B2C', 'B2C · students'], ['Internal', 'Internal']].map(function (t) {
      var n = t[0] === 'all' ? all.length : count(function (x) { return x.audience === t[0]; });
      return '<button type="button" class="seg" data-assetaud="' + t[0] + '" aria-pressed="' + (a.audience === t[0]) + '">' + esc(t[1]) + '<span>' + n + '</span></button>';
    }).join('');
    var cats = {};
    all.forEach(function (x) { cats[x.category] = (cats[x.category] || 0) + 1; });
    var chips = '<button type="button" class="pill sm" data-assetcat="all" aria-pressed="' + (a.category === 'all') + '">All types</button>' +
      Object.keys(cats).sort().map(function (k) { return '<button type="button" class="pill sm" data-assetcat="' + esc(k) + '" aria-pressed="' + (a.category === k) + '">' + esc(k) + ' · ' + cats[k] + '</button>'; }).join('') +
      (can('assets.edit') && assetList().some(function (x) { return x.status === 'Archived'; }) ? '<button type="button" class="pill sm" data-assetarch="1" aria-pressed="' + a.archived + '">Archived</button>' : '');
    return '<header class="pagehead"><div class="titles"><h1 class="h1">Asset Library</h1><p class="sub">Spec sheets, SOPs and marketing files for every team. Files open straight from SharePoint or Google Drive.</p></div>' +
      (can('assets.edit') ? '<button type="button" class="btn primary" data-action="add-asset">' + icon('plus', 16, 2) + 'Add a file</button>' : '') + '</header>' +
      '<div class="segbar" role="group" aria-label="Audience">' + audTabs + '</div>' +
      '<div class="row" style="justify-content:space-between;align-items:center"><div class="row" style="gap:6px" role="group" aria-label="File type">' + chips + '</div>' +
      '<div class="field" style="width:280px;max-width:100%"><label for="asset-search" class="sr-only">Search the library</label><input id="asset-search" type="search" placeholder="Search titles, products, tags" value="' + esc(a.q) + '" autocomplete="off"></div></div>' +
      '<div id="asset-results" class="stack" style="gap:28px">' + assetResults() + '</div>';
  }

  function repaintAssets() {
    var box = $('#asset-results');
    if (box) box.innerHTML = assetResults();
    document.querySelectorAll('[data-assetaud]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-assetaud') === state.assets.audience)); });
    document.querySelectorAll('[data-assetcat]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-assetcat') === state.assets.category)); });
    var ar = $('[data-assetarch]');
    if (ar) ar.setAttribute('aria-pressed', String(state.assets.archived));
  }

  // "3.2 USB/SS Combo, Loft Kit" -> ['3.2combo']. Used to match spec sheets to a school's products.
  function productKeys(text) {
    var keys = [];
    String(text || '').split(/,|\bor\b|\//).forEach(function (part) {
      var size = (part.match(/(\d+\.\d+)/) || [])[1];
      var type = /combo|combination/i.test(part) ? 'combo' : /fridge|refrigerator/i.test(part) ? 'fridge' : /microwave/i.test(part) ? 'microwave' : '';
      if (size && type) keys.push(size + type);
    });
    return keys;
  }

  // The school's partner marketing kit (social, emails, website), if one is in the Asset Library.
  function marketingKitCard(schoolName) {
    if (!can('assets')) return '';
    var key = schoolKey(schoolName);
    var kits = assetList().filter(function (x) {
      return x.status !== 'Archived' && x.category === 'Marketing kit' && String(x.tags || '').split(',').some(function (t) { return schoolKey(t.replace(/^\s*school:/i, '')) === key; });
    });
    if (!kits.length) return '';
    var k = kits[kits.length - 1];
    var u = safeUrl(k.url);
    if (!u) return '';
    var part = function (folder, label, note) {
      return '<a class="plink" href="' + esc(u.replace(/\/$/, '') + '/' + encodeURIComponent(folder)) + '" target="_blank" rel="noopener">' + icon('ext', 15, 2) + '<span><b>' + label + '</b> <span class="muted small">' + note + '</span></span></a>';
    };
    return '<section class="card" aria-labelledby="mk-h"><div class="card-head"><h2 id="mk-h">Marketing kit</h2><a href="' + esc(u) + '" target="_blank" rel="noopener">Open kit</a></div>' +
      '<p class="small muted" style="margin:0">' + esc(k.title) + '</p>' +
      part('01_Social', 'Social posts', '4 posts, 6 sizes, collab and CP only') +
      part('02_Emails', 'School emails', '4 emails, HTML and PNG') +
      part('03_Website_Placement', 'Website placement', 'Blurbs, snippets, banners') + '</section>';
  }

  function schoolAssetsCard(profile) {
    if (!can('assets') || !profile) return '';
    var want = productKeys(profile.products);
    if (!want.length) return '';
    var hits = assetList().filter(function (x) {
      return x.status !== 'Archived' && x.category === 'Spec sheet' && productKeys(x.product).some(function (k) { return want.indexOf(k) !== -1; });
    });
    if (!hits.length) return '';
    return '<section class="card" aria-labelledby="sa-h"><div class="card-head"><h2 id="sa-h">Spec sheets for this school</h2><a href="#/assets">Asset Library</a></div>' +
      hits.map(function (x) {
        var u = safeUrl(x.url);
        return '<div class="rowlink"><span class="tag" style="background:' + (FORMAT_COLORS[x.format] || '#5B6B7C') + ';color:#fff;font-size:10px">' + esc(x.format) + '</span>' +
          '<a class="t" href="' + esc(u) + '" target="_blank" rel="noopener" style="text-decoration:none;color:var(--ink)"><b>' + esc(x.title) + '</b><span>Matches ' + esc(x.product) + '</span></a>' + copyBtn(u, 'link') + '</div>';
      }).join('') + '</section>';
  }

  function openAssetModal(x) {
    if (!can('assets.edit')) return;
    closePalette();
    var opts = state.data.assetOptions || { categories: ['Other'], audiences: ['Internal'], roles: [] };
    var v = x || { category: 'Other', audience: 'Internal', access: [], status: 'Active' };
    var roles = (opts.roles || []).filter(function (r) { return r !== 'Manager'; });
    var sel = function (name, list, cur) { return '<select id="a-' + name + '" name="' + name + '">' + list.map(function (o) { return '<option' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>'; };
    var inp = function (name, label, val, extra) { return '<div class="field' + (extra && extra.full ? ' full' : '') + '"><label for="a-' + name + '">' + label + (extra && extra.optional ? ' <span class="muted" style="font-weight:400">(optional)</span>' : '') + '</label>' +
      (extra && extra.area ? '<textarea id="a-' + name + '" name="' + name + '" maxlength="600">' + esc(val || '') + '</textarea>' : '<input id="a-' + name + '" name="' + name + '" value="' + esc(val || '') + '"' + (extra && extra.type ? ' type="' + extra.type + '"' : '') + '>') + '</div>'; };
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="am-h">' +
      '<div class="card-head"><h2 id="am-h" style="font-family:var(--display);font-size:20px;font-weight:800">' + (x ? 'Edit library file' : 'Add a file to the library') + '</h2>' +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<form class="form" id="asset-modal-form" data-id="' + esc(x ? x.id : '') + '" novalidate><div class="fields">' +
      inp('title', 'Title', v.title, { full: true }) +
      inp('url', 'Link', v.url, { full: true, type: 'url' }) +
      '<div class="field"><label for="a-category">Type</label>' + sel('category', opts.categories, v.category) + '</div>' +
      '<div class="field"><label for="a-audience">Audience</label>' + sel('audience', opts.audiences, v.audience) + '</div>' +
      inp('product', 'Product', v.product, { optional: true }) + inp('tags', 'Tags', v.tags, { optional: true }) +
      inp('description', 'Short description', v.description, { full: true, area: true, optional: true }) +
      '<div class="field full"><span class="legend-title" style="margin-bottom:4px">Who can see it</span><div class="row" style="gap:8px">' +
      roles.map(function (r) { return '<label class="checkline pillcheck"><input type="checkbox" name="access" value="' + esc(r) + '"' + ((v.access || []).indexOf(r) !== -1 ? ' checked' : '') + '> ' + esc(r) + '</label>'; }).join('') +
      '</div><span class="small muted">Leave all unchecked so every team can see it. Managers always can.</span></div>' +
      (x ? '<div class="field"><label for="a-status">Status</label>' + sel('status', ['Active', 'Archived'], v.status) + '</div>' : '') +
      '</div><div class="formfoot" style="border:0;padding:0"><span class="small muted">Paste a SharePoint, Google Drive or Canva link.</span>' +
      '<button type="submit" class="btn primary">' + (x ? 'Save file' : icon('plus', 16, 2) + 'Add file') + '</button></div></form></div></div>';
    var f = $(x ? '#a-title' : '#a-title');
    if (f) f.focus();
  }

  /* ---------------------------------------------------------------- */
  /* Users and Roles (Managers, Supabase only)                        */
  /* ---------------------------------------------------------------- */

  var ALL_ROLES = ['Manager', 'Customer Success', 'Sales', 'Finance', 'On-Field', 'Campus Manager', 'School Admin'];

  function viewTeam() {
    return '<header class="pagehead"><div class="titles"><h1 class="h1">Users and Roles</h1><p class="sub">Who can sign in to Pangia, what they can see, and which schools they cover.</p></div>' +
      '<button type="button" class="btn primary" data-action="add-person">' + icon('plus', 16, 2) + 'Add a person</button></header>' +
      '<div id="team-body"><div class="skel" style="height:320px"></div></div>';
  }

  function loadTeamPage() {
    return PangiaDB.loadTeam(dbAppNames()).then(function (list) { state.team = list; paintTeam(); }, function (err) {
      var b = $('#team-body'); if (b) b.innerHTML = '<div class="empty">' + esc(err.message) + '</div>';
    });
  }

  function paintTeam() {
    var b = $('#team-body'), list = state.team;
    if (!b || !list || parseRoute().name !== 'team') return;
    var rows = list.map(function (p) {
      var scope = p.schools.length ? (p.schools.length > 2 ? esc(p.schools.slice(0, 2).join(', ')) + ' <span class="muted">+' + (p.schools.length - 2) + ' more</span>' : esc(p.schools.join(', ')))
        : '<span class="muted">' + (p.role === 'Campus Manager' || p.role === 'School Admin' ? 'None picked' : 'All schools') + '</span>';
      return '<tr' + (p.status === 'Inactive' ? ' class="inactive"' : '') + ' data-f-school="' + esc(p.schools.join('|')) + '"><td><b>' + esc(p.name || p.email) + '</b>' + (p.me ? ' <span class="chip">You</span>' : '') +
        (p.name ? '<div class="small muted">' + esc(p.email) + '</div>' : '') + '</td>' +
        '<td>' + esc(p.role) + (p.alsoCm && p.role === 'School Admin' ? '<div class="small muted">Also Campus Manager</div>' : '') + (p.superAdmin ? '<div class="small muted">Super Admin</div>' : '') + '</td><td class="small">' + scope + '</td>' +
        '<td class="small">' + (p.signedIn ? 'Yes' : '<span class="muted">Not yet</span>') + '</td>' +
        '<td><span class="badge sm ' + (p.status === 'Active' ? 'b-good' : 'b-mute') + '">' + esc(p.status) + '</span></td>' +
        '<td style="text-align:right"><button type="button" class="copybtn" data-action="edit-person" data-id="' + esc(p.id) + '" title="Edit" aria-label="Edit ' + esc(p.name || p.email) + '">' + icon('pencil', 15, 2) + '</button></td></tr>';
    }).join('');
    b.innerHTML = '<section class="tablecard" aria-label="Team"><div class="scroll"><table data-tf="team" data-tf-cols="Role,School@school,Signed in,Status"><thead><tr><th>Person</th><th>Role</th><th>Schools</th><th>Signed in</th><th>Status</th><th><span class="sr-only">Edit</span></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6"><div class="empty">No one is on the team yet.</div></td></tr>') + '</tbody></table></div></section>' +
      '<p class="small muted" style="margin-top:12px">People sign in with the Google account for the email listed here. Until the live site moves to the new system, also add new people to the Users &amp; Roles sheet.</p>';
  }

  function openPersonModal(p) {
    if (!isManager()) return;
    // The database only lets a Super Admin change a Super Admin's role or status.
    var fixed = !!p && (p.me || (p.superAdmin && !isSuperAdmin()));
    closePalette();
    var v = p || { role: 'Customer Success', status: 'Active', schools: [] };
    var have = {}; (v.schools || []).forEach(function (n) { have[norm(n)] = true; });
    var schools = dbAppNames().slice().sort();
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="pm-h">' +
      '<div class="card-head"><h2 id="pm-h" style="font-family:var(--display);font-size:20px;font-weight:800">' + (p ? 'Edit ' + esc(p.name || p.email) : 'Add a person') + '</h2>' +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<form class="form" id="person-form" data-id="' + esc(p ? p.id : '') + '" novalidate><div class="fields">' +
      '<div class="field"><label for="pm-name">Name</label><input id="pm-name" name="name" maxlength="120" value="' + esc(v.name || '') + '" autocomplete="off"></div>' +
      '<div class="field"><label for="pm-email">Email</label><input id="pm-email" name="email" type="email" maxlength="200" value="' + esc(v.email || '') + '"' + (p ? ' disabled' : '') + ' autocomplete="off"></div>' +
      '<div class="field"><label for="pm-phone">Phone</label><input id="pm-phone" name="phone" type="tel" maxlength="40" value="' + esc(v.phone || '') + '" autocomplete="off" placeholder="Shown to the school for Campus Managers"></div>' +
      '<div class="field"><label for="pm-role">Role</label><select id="pm-role" name="role"' + (fixed ? ' disabled' : '') + '>' +
        ALL_ROLES.map(function (r) { return '<option' + (r === v.role ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select></div>' +
      (p ? '<div class="field"><label for="pm-status">Status</label><select id="pm-status" name="status"' + (fixed ? ' disabled' : '') + '>' +
        ['Active', 'Inactive'].map(function (s) { return '<option' + (s === v.status ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div>' : '') +
      '<div class="field full" id="pm-alsocm-wrap"' + (v.role === 'School Admin' ? '' : ' hidden') + '><label class="checkline"><input type="checkbox" id="pm-alsocm" name="alsoCm"' + (v.alsoCm ? ' checked' : '') + '> Also the Campus Manager for these schools</label>' +
        '<span class="small muted">They can edit the CM Log and Collection Log, see student details on them, and get the Google Sheets.</span></div>' +
      (isSuperAdmin() ? '<div class="field full" id="pm-super-wrap"' + (v.role === 'Manager' ? '' : ' hidden') + '><label class="checkline"><input type="checkbox" id="pm-super" name="superAdmin"' + (v.superAdmin ? ' checked' : '') + (p && p.me ? ' disabled' : '') + '> Super Admin</label>' +
        '<span class="small muted">' + (p && p.me ? 'You can\'t remove your own Super Admin access.' : 'Also sees App activity: who uses Pangia and what they do. Only Super Admins can change this.') + '</span></div>' : '') +
      '<div class="field full"><span class="legend-title" style="margin-bottom:4px">Schools</span>' +
      '<input type="search" id="pm-filter" placeholder="Filter schools" autocomplete="off" aria-label="Filter schools" style="margin-bottom:6px">' +
      '<div id="pm-schools" style="max-height:220px;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:2px 12px">' +
        schools.map(function (n) { return '<label class="checkline" data-name="' + esc(norm(n)) + '"><input type="checkbox" name="schools" value="' + esc(n) + '"' + (have[norm(n)] ? ' checked' : '') + '> ' + esc(n) + '</label>'; }).join('') + '</div>' +
      '<span class="small muted" id="pm-hint"></span></div>' +
      '</div><div class="formfoot" style="border:0;padding:0">' + (p ? '<span class="small muted">To change an email, turn this person off and add the new address.</span>' : '<span></span>') +
      '<button type="submit" class="btn primary">' + (p ? 'Save' : icon('plus', 16, 2) + 'Add person') + '</button></div></form></div></div>';
    personHint();
    var f = $(p ? '#pm-name' : '#pm-name');
    if (f) f.focus();
  }

  function personHint() {
    var r = $('#pm-role'), h = $('#pm-hint');
    if (!r || !h) return;
    var w = $('#pm-alsocm-wrap');
    if (w) w.hidden = r.value !== 'School Admin';
    var sw = $('#pm-super-wrap');
    if (sw) sw.hidden = r.value !== 'Manager';
    h.textContent = r.value === 'Campus Manager' || r.value === 'School Admin' ? 'Pick the schools this person covers. They only see these schools.'
      : r.value === 'Manager' ? 'Managers see every school.' : 'Leave all unchecked to see every school, or pick schools to limit what they see.';
  }

  /* ---------------------------------------------------------------- */
  /* Finance: invoices, lease billing, tax exemptions                 */
  /* ---------------------------------------------------------------- */

  var INV_CLASS = { 'Draft': 'b-mute', 'Ready': 'b-info', 'In QuickBooks': 'b-warn', 'Paid': 'b-good', 'Void': 'b-mute', 'Overdue': 'b-bad' };
  var EX_CLASS = { 'Exempt': 'b-good', 'Requested': 'b-warn', 'Not exempt': 'b-mute', 'Missing': 'b-bad' };

  function usd(n) { return '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function todayYmd() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function invStatus(i) { return i.status === 'In QuickBooks' && i.due && i.due < todayYmd() ? 'Overdue' : i.status; }
  function fmtYmd(s, opts) { return s ? fmtDate(s + 'T12:00:00', opts || { month: 'short', day: 'numeric', year: 'numeric' }) : ''; }

  function loadFinance(force) {
    if (state.fin && !force) return Promise.resolve(state.fin);
    return finApi('finance').then(function (f) { state.fin = f; return f; });
  }

  // Finance (billing, invoices, exemptions, sales tax and year-end) runs on Supabase when it's on.
  function finApi(action, payload) {
    return useDb() ? PangiaDB.finance(action, payload, dbAppNames()) : api(action, payload);
  }

  function viewFinance(query) {
    state.finTab = query.tab || state.finTab || 'invoices';
    return '<header class="pagehead"><div class="titles"><h1 class="h1">Finance</h1><p class="sub">Prepare invoices for QuickBooks, keep lease billing on schedule, and get sales tax and year-end numbers ready to file.</p></div></header>' +
      '<div id="fin-body">' + (state.fin ? financeBody() : '<div class="kpis"><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div></div><div class="skel" style="height:360px;margin-top:20px"></div>') + '</div>';
  }

  function paintFinance() {
    var b = $('#fin-body');
    if (b && parseRoute().name === 'finance') b.innerHTML = financeBody();
  }

  function financeBody() {
    var f = state.fin;
    var inv = f.invoices || [];
    var t = todayYmd();
    var ready = inv.filter(function (i) { return i.status === 'Ready'; });
    var unpaid = inv.filter(function (i) { return i.status === 'In QuickBooks'; });
    var overdue = unpaid.filter(function (i) { return i.due && i.due < t; });
    var month = new Date(Date.now() - 30 * 86400000);
    var paid30 = inv.filter(function (i) { return i.status === 'Paid' && i.paidAt && new Date(i.paidAt + 'T12:00:00') >= month; });
    var sum = function (l) { return l.reduce(function (a, i) { return a + i.total; }, 0); };
    var kpi = function (label, value, note, tab) { return '<button type="button" class="kpi kpibtn" data-fintab="' + tab + '"><span class="label">' + esc(label) + '</span><span class="value">' + esc(value) + '</span>' + (note ? '<span class="small muted">' + esc(note) + '</span>' : '') + '</button>'; };
    var tabs = [['invoices', 'Invoices', inv.filter(function (i) { return i.status !== 'Paid' && i.status !== 'Void'; }).length], ['leases', 'Lease billing', (f.due || []).length], ['tax', 'Sales tax', 0], ['exemptions', 'Tax exemptions', exemptionRows().filter(function (r) { return r.flag; }).length]].concat(isSuperAdmin() ? [['yearend', 'Year-end', 0]] : []);
    if (state.finTab === 'yearend' && !isSuperAdmin()) state.finTab = 'invoices';
    var body = state.finTab === 'leases' ? financeLeases() : state.finTab === 'exemptions' ? financeExemptions() : state.finTab === 'tax' ? financeTax() : state.finTab === 'yearend' ? financeYearEnd() : financeInvoices();
    return '<section class="kpis" aria-label="Finance summary">' +
      kpi('Lease invoices to prepare', String((f.due || []).length), (f.due || []).some(function (d) { return d.late; }) ? 'Some are past their bill date' : 'Next 30 days', 'leases') +
      kpi('Ready for QuickBooks', usd(sum(ready)), ready.length + ' invoice' + (ready.length === 1 ? '' : 's'), 'invoices') +
      kpi('Unpaid in QuickBooks', usd(sum(unpaid)), overdue.length ? overdue.length + ' overdue, ' + usd(sum(overdue)) : 'None overdue', 'invoices') +
      kpi('Paid in the last 30 days', usd(sum(paid30)), paid30.length + ' invoice' + (paid30.length === 1 ? '' : 's'), 'invoices') + '</section>' +
      '<div class="segbar" role="group" aria-label="Finance sections" style="margin-top:20px">' + tabs.map(function (x) {
        return '<button type="button" class="seg" data-fintab="' + x[0] + '" aria-pressed="' + (state.finTab === x[0]) + '">' + x[1] + (x[2] ? '<span>' + x[2] + '</span>' : '') + '</button>';
      }).join('') + '</div><div style="margin-top:20px" class="stack">' + body + '</div>';
  }

  function financeInvoices() {
    var f = state.fin;
    var st = state.finStatus || 'Open';
    var all = f.invoices || [];
    var filters = ['Open', 'Draft', 'Ready', 'In QuickBooks', 'Overdue', 'Paid', 'Void', 'All'];
    var match = function (i) { var s = invStatus(i); return st === 'All' || (st === 'Open' ? (s !== 'Paid' && s !== 'Void') : s === st); };
    var list = all.filter(match);
    var due = (f.due || []).slice(0, 6);
    var dueCard = due.length ? '<section class="card" style="gap:0"><div class="card-head" style="margin-bottom:8px"><h2>Lease invoices to prepare</h2><button type="button" class="btn sm" data-fintab="leases">Lease billing</button></div>' +
      due.map(function (d) {
        return '<div class="rowlink"><span class="tag">' + esc(initials(d.school)) + '</span><span class="t"><b>' + esc(d.school) + '</b><span>' + esc(d.period) + ' · bill date ' + esc(fmtYmd(d.billDate)) + (d.late ? ' · past due to send' : '') + '</span></span>' +
          '<b>' + usd(d.amount) + '</b><button type="button" class="btn sm primary" data-action="prepare-lease" data-terms="' + esc(d.termsId) + '" data-period="' + esc(d.period) + '">Prepare</button></div>';
      }).join('') + '</section>' : '';
    var rows = list.length ? list.map(function (i) {
      var s = invStatus(i);
      return '<tr><td style="white-space:nowrap"><b>' + esc(i.ref) + '</b>' + (i.qbNumber ? '<div class="small muted">QB #' + esc(i.qbNumber) + '</div>' : '') + '</td>' +
        '<td><a class="plain" href="' + schoolHref(i.school) + '">' + esc(i.school) + '</a>' + (i.customer && i.customer !== i.school ? '<div class="small muted">' + esc(i.customer) + '</div>' : '') + '</td>' +
        '<td>' + esc(i.type) + (i.period ? '<div class="small muted">' + esc(i.period) + '</div>' : '') + '</td><td style="white-space:nowrap">' + esc(i.po || '') + '</td>' +
        '<td style="white-space:nowrap">' + esc(fmtYmd(i.date)) + '</td><td style="white-space:nowrap">' + esc(fmtYmd(i.due)) + '</td><td style="text-align:right;white-space:nowrap"><b>' + usd(i.total) + '</b></td>' +
        '<td><span class="badge sm ' + (INV_CLASS[s] || 'b-mute') + '">' + esc(s) + '</span></td>' +
        '<td style="text-align:right;white-space:nowrap">' + (i.status === 'Draft' ? '<button type="button" class="btn sm" data-action="inv-status" data-id="' + esc(i.id) + '" data-status="Ready">Mark ready</button> ' : '') +
        (i.status === 'In QuickBooks' ? '<button type="button" class="btn sm" data-action="inv-status" data-id="' + esc(i.id) + '" data-status="Paid">Mark paid</button> ' : '') +
        '<button type="button" class="btn sm" data-action="edit-invoice" data-id="' + esc(i.id) + '">' + icon('pencil', 14, 2) + 'Open</button></td></tr>';
    }).join('') : '<tr><td colspan="9"><div class="empty">No invoices here yet.</div></td></tr>';
    var readyCount = all.filter(function (i) { return i.status === 'Ready'; }).length;
    return dueCard +
      '<div class="row" style="justify-content:space-between"><div class="row" style="gap:6px">' + filters.map(function (x) {
        var n = x === 'All' ? all.length : all.filter(function (i) { var s = invStatus(i); return x === 'Open' ? (s !== 'Paid' && s !== 'Void') : s === x; }).length;
        return '<button type="button" class="pill sm" data-invfilter="' + x + '" aria-pressed="' + (st === x) + '">' + x + ' · ' + n + '</button>';
      }).join('') + '</div><div class="row" style="gap:8px">' +
      '<button type="button" class="btn" data-action="export-qb"' + (readyCount ? '' : ' disabled title="Mark invoices Ready first"') + '>' + icon('file', 16, 2) + 'Export Ready for QuickBooks' + (readyCount ? ' (' + readyCount + ')' : '') + '</button>' +
      '<button type="button" class="btn primary" data-action="new-invoice">' + icon('plus', 16, 2) + 'New invoice</button></div></div>' +
      '<section class="tablecard" aria-label="Invoices"><div class="scroll"><table data-tf="invoices" data-tf-cols="School,Type"><thead><tr><th>Invoice</th><th>School</th><th>Type</th><th>PO</th><th>Date</th><th>Due</th><th style="text-align:right">Total</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="tfoot"><span>Pangia numbers invoices PG-0001 and up. Turn on custom transaction numbers in QuickBooks to keep them, or record the QuickBooks number on each invoice.</span></div></section>';
  }

  function financeLeases() {
    var f = state.fin;
    var termsBy = {};
    (f.terms || []).forEach(function (t) { termsBy[t.contractKey] = t; });
    var nextBill = function (t) { var d = (f.due || []).filter(function (x) { return x.termsId === t.id; })[0]; return d ? d.billDate : ''; };
    var rows = (f.leases || []).map(function (l) {
      var t = termsBy[l.key];
      return '<tr><td><a class="plain" href="' + schoolHref(l.school) + '"><b>' + esc(l.school) + '</b></a><div class="small muted">' + esc(fmtYmd(l.start, { month: 'short', year: 'numeric' })) + ' to ' + esc(fmtYmd(l.end, { month: 'short', year: 'numeric' })) + '</div></td>' +
        '<td><span class="badge sm ' + (CONTRACT_CLASS[l.status] || 'b-mute') + '">' + esc(l.status) + '</span></td>' +
        '<td>' + (t ? '<b>' + usd(t.amount) + '</b> <span class="small muted">' + esc(t.frequency.toLowerCase()) + '</span>' : '<span class="small muted">Not set up</span>') + '</td>' +
        '<td>' + (t ? esc(t.terms) : '') + '</td><td>' + (t && t.po ? esc(t.po) : '') + '</td>' +
        '<td>' + (t ? (nextBill(t) ? esc(fmtYmd(nextBill(t))) : '<span class="small muted">Nothing due in 30 days</span>') : '') + '</td>' +
        '<td style="text-align:right"><button type="button" class="btn sm' + (t ? '' : ' primary') + '" data-action="edit-terms" data-key="' + esc(l.key) + '">' + (t ? 'Edit billing' : 'Set up billing') + '</button></td></tr>';
    }).join('');
    return '<section class="tablecard" aria-label="Lease billing"><div class="scroll"><table data-tf="leases" data-tf-cols="Contract,Terms"><thead><tr><th>Lease</th><th>Contract</th><th>Billing</th><th>Terms</th><th>PO</th><th>Next bill</th><th><span class="sr-only">Edit</span></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7"><div class="empty">No lease contracts on file. Add them on the Contracts page with the type set to Lease.</div></td></tr>') + '</tbody></table></div>' +
      '<div class="tfoot"><span>Once billing is set up, Pangia lists each lease invoice 30 days before its bill date under Invoices.</span></div></section>';
  }

  function exemptionRows() {
    var f = state.fin;
    var by = {};
    (f.exemptions || []).forEach(function (e) { by[norm(e.school)] = e; });
    var names = {};
    state.data.schools.forEach(function (s) { names[s.name] = true; });
    (f.exemptions || []).forEach(function (e) { names[e.school] = true; });
    var soon = new Date(Date.now() + 60 * 86400000);
    return Object.keys(names).sort().map(function (n) {
      var e = by[norm(n)] || null;
      var status = e ? e.status : 'Missing';
      var exp = e && e.expires ? new Date(e.expires + 'T12:00:00') : null;
      var expired = exp && exp < new Date();
      var expiring = exp && !expired && exp < soon;
      return { school: n, e: e, status: status, expired: expired, expiring: expiring, flag: status === 'Missing' || status === 'Requested' || expired || expiring };
    });
  }

  function financeExemptions() {
    var fl = state.exFilter || 'all';
    var list = exemptionRows().filter(function (r) { return fl === 'all' || (fl === 'attention' ? r.flag : r.status === fl); });
    var rows = list.map(function (r) {
      var e = r.e || {};
      var u = safeUrl(e.link);
      return '<tr><td><a class="plain" href="' + schoolHref(r.school) + '"><b>' + esc(r.school) + '</b></a></td>' +
        '<td><span class="badge sm ' + (EX_CLASS[r.status] || 'b-mute') + '">' + esc(r.status) + '</span></td><td>' + esc(e.state || '') + '</td>' +
        '<td>' + (e.expires ? '<span' + (r.expired ? ' style="color:var(--bad, #B42318);font-weight:600"' : r.expiring ? ' style="color:var(--warn);font-weight:600"' : '') + '>' + esc(fmtYmd(e.expires)) + (r.expired ? ' (expired)' : r.expiring ? ' (soon)' : '') + '</span>' : '<span class="small muted">' + (e.status === 'Exempt' ? 'No expiry' : '') + '</span>') + '</td>' +
        '<td>' + (u ? '<a class="plink" href="' + esc(u) + '" target="_blank" rel="noopener">' + icon('file', 14, 2) + '<span>Certificate</span>' + icon('ext', 12, 2) + '</a>' : '<span class="small muted">None</span>') + '</td>' +
        '<td style="text-align:right"><button type="button" class="btn sm" data-action="edit-exemption" data-school="' + esc(r.school) + '">' + (r.e ? 'Edit' : 'Add') + '</button></td></tr>';
    }).join('');
    var all = exemptionRows();
    var pill = function (k, label) { var n = k === 'all' ? all.length : k === 'attention' ? all.filter(function (r) { return r.flag; }).length : all.filter(function (r) { return r.status === k; }).length; return '<button type="button" class="pill sm" data-exfilter="' + k + '" aria-pressed="' + (fl === k) + '">' + label + ' · ' + n + '</button>'; };
    return '<div class="row" style="gap:6px">' + pill('all', 'All schools') + pill('attention', 'Needs attention') + pill('Exempt', 'Exempt') + pill('Requested', 'Requested') + pill('Not exempt', 'Not exempt') + pill('Missing', 'Missing') + '</div>' +
      '<section class="tablecard" aria-label="Tax exemptions"><div class="scroll"><table data-tf="exemptions" data-tf-cols="State"><thead><tr><th>School</th><th>Status</th><th>State</th><th>Expires</th><th>Certificate</th><th><span class="sr-only">Edit</span></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6"><div class="empty">No schools match.</div></td></tr>') + '</tbody></table></div>' +
      '<div class="tfoot"><span>Schools marked Exempt are billed without sales tax. Certificates expiring within 60 days are flagged.</span></div></section>';
  }

  function billingCard(b, schoolName) {
    if (!b || !can('finance')) return '';
    var e = b.exemption;
    var s = e ? e.status : 'Missing';
    return '<section class="card" aria-labelledby="bl-h"><div class="card-head"><h2 id="bl-h">Billing</h2><a href="#/finance">Finance</a></div>' +
      '<div class="row" style="gap:8px"><span class="small muted">Sales tax</span><span class="badge sm ' + (EX_CLASS[s] || 'b-mute') + '">' + esc(s) + '</span>' + (e && e.expires ? '<span class="small muted">until ' + esc(fmtYmd(e.expires)) + '</span>' : '') + '</div>' +
      (b.terms && b.terms.length ? b.terms.map(function (t) { return '<div class="small"><b>' + usd(t.amount) + '</b> ' + esc(t.frequency.toLowerCase()) + ', ' + esc(t.terms) + (t.po ? ', PO ' + esc(t.po) : '') + '</div>'; }).join('') : '') +
      (b.invoices && b.invoices.length ? b.invoices.slice(0, 5).map(function (i) { var st = invStatus(i); return '<div class="rowlink" style="padding:8px;margin:0 -8px"><span class="t"><b style="font-size:14px">' + esc(i.ref) + ' · ' + usd(i.total) + '</b><span>' + esc(i.type) + (i.period ? ', ' + esc(i.period) : '') + '</span></span><span class="badge sm ' + (INV_CLASS[st] || 'b-mute') + '">' + esc(st) + '</span></div>'; }).join('') : '<div class="small muted">No invoices yet.</div>') +
      '<button type="button" class="btn sm" data-action="new-invoice" data-school="' + esc(schoolName) + '">' + icon('plus', 14, 2) + 'New invoice</button></section>';
  }

  function allCustomerNames() {
    var names = {};
    state.data.schools.forEach(function (s) { names[s.name] = true; });
    (state.data.locations || []).forEach(function (l) { names[l.school] = true; });
    return Object.keys(names).sort();
  }

  function lineRow(l, i) {
    l = l || { item: '', description: '', qty: 1, rate: '' };
    return '<div class="invline" data-line="' + i + '">' +
      '<input aria-label="Item" name="li-item" placeholder="Item (QuickBooks product)" value="' + esc(l.item) + '">' +
      '<input aria-label="Description" name="li-desc" placeholder="Description" value="' + esc(l.description) + '">' +
      '<input aria-label="Quantity" name="li-qty" type="number" min="0" step="1" value="' + esc(l.qty) + '">' +
      '<input aria-label="Rate" name="li-rate" type="number" min="0" step="0.01" placeholder="0.00" value="' + esc(l.rate) + '">' +
      '<span class="li-amt">' + usd((Number(l.qty) || 0) * (Number(l.rate) || 0)) + '</span>' +
      '<button type="button" class="copybtn" data-action="remove-line" aria-label="Remove line">' + icon('x', 15, 2) + '</button></div>';
  }

  function openInvoiceModal(inv, presetSchool) {
    if (!can('finance')) return;
    var f = state.fin || { options: {} };
    var o = f.options || {};
    var v = inv || { school: presetSchool || '', type: 'Product sale', date: todayYmd(), terms: 'Net 30', lines: [{ item: '', description: '', qty: 1, rate: '' }], taxable: false, taxRate: 0, status: 'Draft' };
    if (!inv && presetSchool) {
      var cu = (f.customers || []).filter(function (c) { return norm(c.school) === norm(presetSchool); })[0];
      if (cu) { v.customer = cu.qbName; if (cu.terms) v.terms = cu.terms; }
    }
    var sel = function (name, list, cur) { return '<select id="i-' + name + '" name="' + name + '">' + list.map(function (x) { return '<option' + (x === cur ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>'; };
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="im-h">' +
      '<div class="card-head"><h2 id="im-h" style="font-family:var(--display);font-size:20px;font-weight:800">' + (inv ? 'Invoice ' + esc(inv.ref) : 'New invoice') + '</h2>' +
      '<div class="row" style="gap:6px">' + (inv ? '<button type="button" class="btn sm" data-action="copy-invoice">' + icon('copy', 14, 2) + 'Copy for QuickBooks</button>' : '') +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div></div>' +
      '<form class="form" id="invoice-form" data-id="' + esc(inv ? inv.id : '') + '" novalidate><div class="fields three">' +
      '<div class="field"><label for="i-school">School</label><input id="i-school" name="school" list="i-schools" value="' + esc(v.school) + '" autocomplete="off"><datalist id="i-schools">' + allCustomerNames().map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join('') + '</datalist></div>' +
      '<div class="field"><label for="i-customer">QuickBooks customer <span class="muted" style="font-weight:400">(if different)</span></label><input id="i-customer" name="customer" value="' + esc(v.customer && v.customer !== v.school ? v.customer : '') + '"></div>' +
      '<div class="field"><label for="i-type">Type</label>' + sel('type', ['Product sale', 'Lease payment', 'Service'], v.type) + '</div>' +
      '<div class="field"><label for="i-po">PO number</label><input id="i-po" name="po" value="' + esc(v.po || '') + '"></div>' +
      '<div class="field"><label for="i-date">Invoice date</label><input id="i-date" name="date" type="date" value="' + esc(v.date) + '"></div>' +
      '<div class="field"><label for="i-terms">Terms</label>' + sel('terms', o.terms || ['Net 30'], v.terms) + '</div>' +
      '</div><div class="stack" style="gap:8px"><span class="legend-title">Lines</span><div class="invline head"><span>Item</span><span>Description</span><span>Qty</span><span>Rate</span><span style="text-align:right">Amount</span><span></span></div>' +
      '<div id="inv-lines" class="stack" style="gap:8px">' + (v.lines.length ? v.lines : [{}]).map(lineRow).join('') + '</div>' +
      '<button type="button" class="btn sm" data-action="add-line" style="align-self:flex-start">' + icon('plus', 14, 2) + 'Add line</button></div>' +
      '<div class="invtotals"><label class="checkline"><input type="checkbox" name="taxable"' + (v.taxable ? ' checked' : '') + '> Charge sales tax</label>' +
      '<div class="field" style="width:110px"><label for="i-rate" class="sr-only">Tax rate</label><input id="i-rate" name="taxRate" type="number" min="0" max="30" step="0.001" value="' + esc(v.taxRate || '') + '" placeholder="Rate %"></div>' +
      '<div class="tot" id="inv-tot"></div></div>' +
      '<div class="fields three"><div class="field" style="grid-column:span 2"><label for="i-memo">Memo <span class="muted" style="font-weight:400">(optional)</span></label><input id="i-memo" name="memo" value="' + esc(v.memo || '') + '"></div>' +
      '<div class="field"><label for="i-status">Status</label>' + sel('status', o.statuses || ['Draft', 'Ready', 'In QuickBooks', 'Paid', 'Void'], v.status) + '</div>' +
      '<div class="field"><label for="i-qb">QuickBooks invoice #</label><input id="i-qb" name="qbNumber" value="' + esc(v.qbNumber || '') + '" placeholder="After it is in QuickBooks"></div>' +
      (inv && inv.period ? '<div class="field"><label>Lease period</label><input value="' + esc(inv.period) + '" readonly></div>' : '') +
      '</div><div class="formfoot" style="border:0;padding:0"><span class="small muted">' + (inv && inv.sentAt ? 'In QuickBooks since ' + esc(fmtYmd(inv.sentAt)) + (inv.paidAt ? ', paid ' + esc(fmtYmd(inv.paidAt)) : '') : 'Mark it Ready when it is checked and good to go into QuickBooks.') + '</span>' +
      '<button type="submit" class="btn primary">' + (inv ? 'Save invoice' : icon('plus', 16, 2) + 'Create invoice') + '</button></div></form></div></div>';
    updateInvoiceTotals();
    var first = $(presetSchool || inv ? '#i-po' : '#i-school');
    if (first) first.focus();
  }

  function readInvoiceForm() {
    var form = $('#invoice-form');
    var lines = Array.prototype.slice.call(form.querySelectorAll('.invline[data-line]')).map(function (r) {
      return { item: r.querySelector('[name="li-item"]').value.trim(), description: r.querySelector('[name="li-desc"]').value.trim(), qty: Number(r.querySelector('[name="li-qty"]').value) || 0, rate: Number(r.querySelector('[name="li-rate"]').value) || 0 };
    }).filter(function (l) { return l.item || l.description; });
    var el = form.elements;
    return { id: form.getAttribute('data-id'), school: el.school.value.trim(), customer: el.customer.value.trim(), type: el.type.value, po: el.po.value.trim(), date: el.date.value, terms: el.terms.value,
      lines: lines, taxable: el.taxable.checked, taxRate: Number(el.taxRate.value) || 0, memo: el.memo.value.trim(), status: el.status.value, qbNumber: el.qbNumber.value.trim() };
  }

  function updateInvoiceTotals() {
    var box = $('#inv-tot');
    if (!box) return;
    var v = readInvoiceForm();
    document.querySelectorAll('.invline[data-line]').forEach(function (r) {
      var q = Number(r.querySelector('[name="li-qty"]').value) || 0, rt = Number(r.querySelector('[name="li-rate"]').value) || 0;
      r.querySelector('.li-amt').textContent = usd(q * rt);
    });
    var sub = v.lines.reduce(function (a, l) { return a + l.qty * l.rate; }, 0);
    var tax = v.taxable ? Math.round(sub * v.taxRate) / 100 : 0;
    box.innerHTML = '<span>Subtotal <b>' + usd(sub) + '</b></span><span>Tax <b>' + usd(tax) + '</b></span><span class="grand">Total <b>' + usd(sub + tax) + '</b></span>';
  }

  function invoiceText(i) {
    var lines = ['Invoice ' + i.ref + (i.qbNumber ? ' (QuickBooks #' + i.qbNumber + ')' : ''), 'Customer: ' + (i.customer || i.school), 'Invoice date: ' + fmtYmd(i.date), 'Due date: ' + fmtYmd(i.due) + ' (' + i.terms + ')'];
    if (i.po) lines.push('PO: ' + i.po);
    lines.push('');
    i.lines.forEach(function (l) { lines.push(l.item + (l.description ? ' | ' + l.description : '') + ' | ' + l.qty + ' x ' + usd(l.rate) + ' = ' + usd(l.qty * l.rate)); });
    lines.push('', 'Subtotal: ' + usd(i.subtotal) + (i.taxable ? ' | Tax (' + i.taxRate + '%): ' + usd(i.tax) : ' | Not taxable') + ' | Total: ' + usd(i.total));
    if (i.memo) lines.push('Memo: ' + i.memo);
    return lines.join('\n');
  }

  function exportQuickBooksCsv() {
    var ready = (state.fin.invoices || []).filter(function (i) { return i.status === 'Ready'; });
    if (!ready.length) return toast('Mark invoices Ready first.', true);
    var q = function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var us = function (s) { var p = String(s || '').split('-'); return p.length === 3 ? p[1] + '/' + p[2] + '/' + p[0] : ''; };
    var rows = [['InvoiceNo', 'Customer', 'InvoiceDate', 'DueDate', 'Terms', 'Memo', 'Item(Product/Service)', 'ItemDescription', 'ItemQuantity', 'ItemRate', 'ItemAmount', 'Taxable', 'TaxRate']];
    ready.forEach(function (i) {
      i.lines.forEach(function (l) {
        rows.push([i.ref, i.customer || i.school, us(i.date), us(i.due), i.terms, [i.po ? 'PO ' + i.po : '', i.memo].filter(Boolean).join('. '), l.item, l.description, l.qty, l.rate.toFixed(2), (l.qty * l.rate).toFixed(2), i.taxable ? 'Y' : 'N', i.taxable ? i.taxRate + '%' : '']);
      });
    });
    var csv = rows.map(function (r) { return r.map(q).join(','); }).join('\r\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'pangia-invoices-' + todayYmd() + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    toast('Exported ' + ready.length + ' invoice' + (ready.length === 1 ? '' : 's') + '. Mark each one In QuickBooks after the import.');
  }

  function openTermsModal(key) {
    var f = state.fin;
    var l = (f.leases || []).filter(function (x) { return x.key === key; })[0];
    if (!l) return;
    var t = (f.terms || []).filter(function (x) { return x.contractKey === key; })[0] || { amount: '', frequency: 'Per semester', firstBill: l.start, terms: 'Net 30', item: 'Lease payment', po: '', memo: '' };
    var c = (f.customers || []).filter(function (x) { return norm(x.school) === norm(l.school); })[0] || {};
    var sel = function (name, list, cur) { return '<select id="t-' + name + '" name="' + name + '">' + list.map(function (x) { return '<option' + (x === cur ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>'; };
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="tm-h">' +
      '<div class="card-head"><div style="display:flex;flex-direction:column;gap:4px"><h2 id="tm-h" style="font-family:var(--display);font-size:20px;font-weight:800">Lease billing</h2><span class="small muted">' + esc(l.school) + ', ' + esc(fmtYmd(l.start)) + ' to ' + esc(fmtYmd(l.end)) + '</span></div>' +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<form class="form" id="terms-form" data-key="' + esc(key) + '" data-school="' + esc(l.school) + '" novalidate><div class="fields">' +
      '<div class="field"><label for="t-amount">Amount per bill</label><input id="t-amount" name="amount" type="number" min="0" step="0.01" value="' + esc(t.amount) + '"></div>' +
      '<div class="field"><label for="t-frequency">Billed</label>' + sel('frequency', (f.options || {}).frequencies || ['Annual'], t.frequency) + '</div>' +
      '<div class="field"><label for="t-firstBill">First bill date</label><input id="t-firstBill" name="firstBill" type="date" value="' + esc(t.firstBill) + '"></div>' +
      '<div class="field"><label for="t-terms">Terms</label>' + sel('terms', (f.options || {}).terms || ['Net 30'], t.terms) + '</div>' +
      '<div class="field"><label for="t-item">QuickBooks item</label><input id="t-item" name="item" value="' + esc(t.item) + '"></div>' +
      '<div class="field"><label for="t-po">PO number <span class="muted" style="font-weight:400">(optional)</span></label><input id="t-po" name="po" value="' + esc(t.po) + '"></div>' +
      '<div class="field full"><label for="t-memo">Memo on each invoice <span class="muted" style="font-weight:400">(optional)</span></label><input id="t-memo" name="memo" value="' + esc(t.memo) + '"></div>' +
      '<span class="legend-title">Customer in QuickBooks</span>' +
      '<div class="field"><label for="t-qb">QuickBooks customer name</label><input id="t-qb" name="qbName" value="' + esc(c.qbName || '') + '" placeholder="' + esc(l.school) + '"></div>' +
      '<div class="field"><label for="t-email">Bill-to email</label><input id="t-email" name="billToEmail" type="email" value="' + esc(c.billToEmail || '') + '"></div>' +
      '</div><div class="formfoot" style="border:0;padding:0"><span class="small muted">The QuickBooks name must match the customer exactly, or the import creates a new one.</span>' +
      '<button type="submit" class="btn primary">Save billing</button></div></form></div></div>';
    $('#t-amount').focus();
  }

  function openExemptionModal(school) {
    var f = state.fin;
    var e = (f.exemptions || []).filter(function (x) { return norm(x.school) === norm(school); })[0] || { status: 'Requested' };
    var sel = function (name, list, cur) { return '<select id="x-' + name + '" name="' + name + '">' + list.map(function (x) { return '<option' + (x === cur ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>'; };
    var loc = (state.data.locations || []).filter(function (l) { return norm(l.school) === norm(school); })[0];
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="xm-h">' +
      '<div class="card-head"><div style="display:flex;flex-direction:column;gap:4px"><h2 id="xm-h" style="font-family:var(--display);font-size:20px;font-weight:800">Tax exemption</h2><span class="small muted">' + esc(school) + '</span></div>' +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<form class="form" id="exemption-form" data-id="' + esc(e.id || '') + '" data-school="' + esc(school) + '" novalidate><div class="fields">' +
      '<div class="field"><label for="x-status">Status</label>' + sel('status', (f.options || {}).exemptStatuses || ['Exempt', 'Requested', 'Not exempt'], e.status) + '</div>' +
      '<div class="field"><label for="x-state">State</label><input id="x-state" name="state" value="' + esc(e.state || (loc ? loc.state : '')) + '"></div>' +
      '<div class="field full"><label for="x-link">Certificate link</label><input id="x-link" name="link" type="url" value="' + esc(e.link || '') + '" placeholder="SharePoint or Google Drive link to the signed certificate"></div>' +
      '<div class="field"><label for="x-number">Exemption number <span class="muted" style="font-weight:400">(optional)</span></label><input id="x-number" name="number" value="' + esc(e.number || '') + '"></div>' +
      '<div class="field"><label for="x-expires">Expires <span class="muted" style="font-weight:400">(optional)</span></label><input id="x-expires" name="expires" type="date" value="' + esc(e.expires || '') + '"></div>' +
      '<div class="field full"><label for="x-notes">Notes <span class="muted" style="font-weight:400">(optional)</span></label><input id="x-notes" name="notes" value="' + esc(e.notes || '') + '"></div>' +
      '</div><div class="formfoot" style="border:0;padding:0"><span class="small muted">Keep the certificate itself in SharePoint and link it here.</span><button type="submit" class="btn primary">Save</button></div></form></div></div>';
  }

  function finSave(action, payload, btn, label, msg) {
    btn.disabled = true; btn.textContent = 'Saving...';
    return finApi(action, payload).then(function (f) {
      state.fin = f;
      closeModal();
      toast(msg);
      var r = parseRoute();
      if (r.name === 'finance') paintFinance();
      else if (r.name === 'school') { delete state.schoolCache[r.school]; loadSchool(r.school); }
    }).catch(function (err) {
      btn.disabled = false; btn.textContent = label;
      if (err.code !== 'auth_expired') toast(err.message, true);
    });
  }

  /* ---------------------------------------------------------------- */
  /* Finance: sales tax and year-end                                  */
  /* ---------------------------------------------------------------- */

  function loadTax() {
    var kind = state.taxKind || 'quarter';
    return finApi('salesTax', { kind: kind }).then(function (t) { state.tax = t; if (!state.taxPeriod || !t.periods.some(function (p) { return p.period === state.taxPeriod; })) state.taxPeriod = t.periods[0] ? t.periods[0].period : ''; return t; });
  }
  function loadYearEnd() {
    var y = state.yeYear || new Date().getFullYear();
    return finApi('yearEnd', { year: y }).then(function (r) { state.ye = r; return r; });
  }

  function periodName(p) {
    if (/^\d{4}-Q\d$/.test(p)) return 'Q' + p.slice(6) + ' ' + p.slice(0, 4);
    if (/^\d{4}-\d{2}$/.test(p)) return fmtDate(p + '-15T12:00:00', { month: 'long', year: 'numeric' });
    return p;
  }

  function downloadCsv(name, rows) {
    var q = function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rows.map(function (r) { return r.map(q).join(','); }).join('\r\n')], { type: 'text/csv' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }

  function financeTax() {
    var t = state.tax;
    if (!t) { loadTax().then(paintFinance).catch(function (err) { if (err.code !== 'auth_expired') toast(err.message, true); }); return '<div class="skel" style="height:420px"></div>'; }
    var names = t.stateNames || {};
    var registered = {};
    (t.taxStates || []).forEach(function (s) { if (s.registered) registered[s.state] = true; });
    var per = (t.periods || []).filter(function (p) { return p.period === state.taxPeriod; })[0];
    var kinds = [['month', 'Month'], ['quarter', 'Quarter'], ['year', 'Year']].map(function (k) { return '<button type="button" class="seg" data-taxkind="' + k[0] + '" aria-pressed="' + ((state.taxKind || 'quarter') === k[0]) + '">' + k[1] + '</button>'; }).join('');
    var opts = (t.periods || []).map(function (p) { return '<option value="' + esc(p.period) + '"' + (p.period === state.taxPeriod ? ' selected' : '') + '>' + esc(periodName(p.period)) + '</option>'; }).join('');
    var today = todayYmd();
    var cal = (t.calendar || []).length ? (t.calendar || []).map(function (c) {
      return '<div class="filing"><div class="card-head"><b>' + esc(c.name) + '</b><span class="small muted">' + esc(c.frequency) + ', due day ' + c.dueDay + '</span></div><div class="row" style="gap:6px">' +
        c.periods.map(function (p) {
          var cls = p.filed ? 'b-good' : !p.closed ? 'b-mute' : p.due < today ? 'b-bad' : 'b-warn';
          var label = p.filed ? periodName(p.period) + ': filed' : !p.closed ? periodName(p.period) + ': open' : periodName(p.period) + ': due ' + fmtYmd(p.due, { month: 'short', day: 'numeric' });
          return '<button type="button" class="badge ' + cls + ' filebtn" data-action="file-period" data-state="' + esc(c.state) + '" data-period="' + esc(p.period) + '"' + (p.closed || p.filed ? '' : ' disabled') + ' title="' + (p.filed ? 'Filed ' + esc(fmtYmd(p.filed.filedOn)) + (p.filed.confirmation ? ', ' + esc(p.filed.confirmation) : '') : p.closed ? 'Mark as filed' : 'Period still open') + '">' + esc(label) + '</button>';
        }).join('') + '</div></div>';
    }).join('') : '<div class="empty">Add the states where College Products is registered to collect sales tax, and Pangia will track each filing deadline.</div>';
    var rows = per ? per.states : [];
    var tot = { orders: 0, gross: 0, taxable: 0, exempt: 0, tax: 0, refunds: 0, refundTax: 0, b2bTaxable: 0, b2bExempt: 0, b2bTax: 0 };
    rows.forEach(function (s) { Object.keys(tot).forEach(function (k) { tot[k] += s[k] || 0; }); });
    var cell = function (v) { return '<td style="text-align:right;white-space:nowrap">' + usd(v) + '</td>'; };
    var tr = function (s, isTotal) {
      var nm = isTotal ? 'All states' : s.state === '??' ? 'School not matched' : (names[s.state] || s.state);
      return '<tr' + (isTotal ? ' class="totrow" data-total' : '') + '><td>' + (isTotal ? '<b>' + nm + '</b>' : esc(nm) + (registered[s.state] ? ' <span class="badge sm b-info">Registered</span>' : '') + (s.noTax ? ' <span class="badge sm b-warn" title="' + fmtNum(s.noTax) + ' orders, ' + usd(s.noTaxGross) + ' in sales, at a taxed school but with no tax on file. Most were imported from the old website.">' + fmtNum(s.noTax) + ' without tax on file</span>' : '')) + '</td>' +
        '<td style="text-align:right">' + fmtNum(s.orders) + '</td>' + cell(s.gross) + cell(s.taxable) + cell(s.exempt) + cell(s.tax) + cell(s.refunds) + cell(s.refundTax) +
        '<td style="text-align:right;white-space:nowrap"><b>' + usd((s.tax || 0) - (s.refundTax || 0) + (s.b2bTax || 0)) + '</b></td>' + cell(s.b2bTaxable) + cell(s.b2bExempt) + '</tr>';
    };
    return '<div class="row" style="justify-content:space-between"><div class="row" style="gap:10px"><div class="segbar" role="group" aria-label="Period length">' + kinds + '</div>' +
      '<div class="field" style="width:220px"><label for="tax-period" class="sr-only">Period</label><select id="tax-period">' + opts + '</select></div></div>' +
      '<div class="row" style="gap:8px"><span class="small muted">' + fmtNum(t.ordersOnFile) + ' web orders on file' + (t.syncedAt ? ', synced ' + esc(relTime(t.syncedAt)) : ', not synced yet') + '</span>' +
      '<button type="button" class="btn sm" data-action="sync-sales">' + icon('refresh', 14, 2) + 'Sync WooCommerce</button>' +
      '<button type="button" class="btn sm" data-action="export-tax"' + (per ? '' : ' disabled') + '>' + icon('file', 14, 2) + 'Export CSV</button></div></div>' +
      '<section class="card" style="gap:12px"><div class="card-head"><h2>Filing calendar</h2><button type="button" class="btn sm" data-action="tax-states">' + icon('pencil', 14, 2) + 'Manage states</button></div><div class="filings">' + cal + '</div></section>' +
      '<section class="tablecard" aria-label="Sales tax by state"><div class="scroll"><table data-tf="tax" class="taxtable"><thead><tr><th>State</th><th style="text-align:right">Web orders</th><th style="text-align:right">Gross sales</th><th style="text-align:right">Taxable</th><th style="text-align:right">Non-taxable</th><th style="text-align:right">Tax collected</th><th style="text-align:right">Refunds</th><th style="text-align:right">Tax refunded</th><th style="text-align:right">Net tax due</th><th style="text-align:right">B2B taxable</th><th style="text-align:right">B2B exempt</th></tr></thead><tbody>' +
      (rows.length ? rows.map(function (s) { return tr(s, false); }).join('') + tr(tot, true) : '<tr><td colspan="11"><div class="empty">' + (t.ordersOnFile ? 'No sales in this period.' : 'No sales yet. Click Sync WooCommerce to pull orders in.') + '</div></td></tr>') + '</tbody></table></div>' +
      '<div class="tfoot"><span>Web orders are placed in the state of the school on the order (from the School Tax tab), plus B2B invoices by school state. Tax is the Tax fee charged on each order. Processing fees count as non-taxable. Net tax due includes B2B tax. Check the totals before filing.</span></div></section>';
  }

  function exportTaxCsv() {
    var t = state.tax, per = (t.periods || []).filter(function (p) { return p.period === state.taxPeriod; })[0];
    if (!per) return;
    var rows = [['Period', 'State', 'Web orders', 'Gross sales', 'Taxable sales', 'Non-taxable sales', 'Tax collected', 'Refunds', 'Tax refunded', 'Net tax due', 'B2B taxable', 'B2B exempt', 'B2B tax']];
    per.states.forEach(function (s) { rows.push([periodName(per.period), (t.stateNames || {})[s.state] || s.state, s.orders, s.gross, s.taxable, s.exempt, s.tax, s.refunds, s.refundTax, Math.round((s.tax - s.refundTax + s.b2bTax) * 100) / 100, s.b2bTaxable, s.b2bExempt, s.b2bTax]); });
    downloadCsv('pangia-sales-tax-' + per.period + '.csv', rows);
  }

  function openFilingModal(st, period) {
    var c = (state.tax.calendar || []).filter(function (x) { return x.state === st; })[0];
    var p = c && c.periods.filter(function (x) { return x.period === period; })[0];
    if (!p) return;
    var f = p.filed || {};
    var perData = (state.tax.periods || []).filter(function (x) { return x.period === period; })[0];
    var row = perData && perData.states.filter(function (x) { return x.state === st; })[0];
    var est = row ? Math.round((row.tax - row.refundTax + row.b2bTax) * 100) / 100 : 0;
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="fm-h">' +
      '<div class="card-head"><div style="display:flex;flex-direction:column;gap:4px"><h2 id="fm-h" style="font-family:var(--display);font-size:20px;font-weight:800">' + esc(c.name) + ' sales tax, ' + esc(periodName(period)) + '</h2>' +
      '<span class="small muted">Due ' + esc(fmtYmd(p.due)) + (row ? '. Pangia shows ' + usd(est) + ' net tax for this period.' : '') + '</span></div>' +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<form class="form" id="filing-form" data-state="' + esc(st) + '" data-period="' + esc(period) + '" novalidate><div class="fields">' +
      '<div class="field"><label for="f-on">Filed on</label><input id="f-on" name="filedOn" type="date" value="' + esc(f.filedOn || todayYmd()) + '"></div>' +
      '<div class="field"><label for="f-amt">Amount paid</label><input id="f-amt" name="amount" type="number" step="0.01" min="0" value="' + esc(f.amount != null ? f.amount : est) + '"></div>' +
      '<div class="field full"><label for="f-conf">Confirmation number <span class="muted" style="font-weight:400">(optional)</span></label><input id="f-conf" name="confirmation" value="' + esc(f.confirmation || '') + '"></div>' +
      '<div class="field full"><label for="f-notes">Notes <span class="muted" style="font-weight:400">(optional)</span></label><input id="f-notes" name="notes" value="' + esc(f.notes || '') + '"></div>' +
      '</div><div class="formfoot" style="border:0;padding:0">' + (p.filed ? '<button type="button" class="btn sm" data-action="unfile">Undo filed</button>' : '<span></span>') +
      '<button type="submit" class="btn primary">' + (p.filed ? 'Save' : 'Mark as filed') + '</button></div></form></div></div>';
  }

  function openTaxStatesModal() {
    var t = state.tax;
    var names = t.stateNames || {};
    var have = {};
    (t.taxStates || []).forEach(function (s) { have[s.state] = s; });
    var rowsHtml = (t.taxStates || []).map(function (s) {
      return '<div class="taxstate" data-st="' + esc(s.state) + '"><b>' + esc(names[s.state] || s.state) + '</b>' +
        '<select name="frequency">' + ['Monthly', 'Quarterly', 'Annual'].map(function (fq) { return '<option' + (fq === s.frequency ? ' selected' : '') + '>' + fq + '</option>'; }).join('') + '</select>' +
        '<label class="small muted">Due day <input name="dueDay" type="number" min="1" max="31" value="' + s.dueDay + '"></label>' +
        '<button type="button" class="btn sm" data-action="save-taxstate">Save</button><button type="button" class="copybtn" data-action="remove-taxstate" aria-label="Remove ' + esc(names[s.state] || s.state) + '">' + icon('x', 15, 2) + '</button></div>';
    }).join('');
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="ts-h">' +
      '<div class="card-head"><h2 id="ts-h" style="font-family:var(--display);font-size:20px;font-weight:800">States where we file sales tax</h2><button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<div class="stack" style="gap:8px">' + (rowsHtml || '<div class="empty">No states yet.</div>') + '</div>' +
      '<div class="taxstate add"><select id="ts-new"><option value="">Add a state...</option>' + Object.keys(names).filter(function (k) { return !have[k]; }).map(function (k) { return '<option value="' + k + '">' + esc(names[k]) + '</option>'; }).join('') + '</select>' +
      '<select id="ts-freq"><option>Monthly</option><option selected>Quarterly</option><option>Annual</option></select><label class="small muted">Due day <input id="ts-day" type="number" min="1" max="31" value="20"></label>' +
      '<button type="button" class="btn sm primary" data-action="add-taxstate">Add</button></div>' +
      '<p class="small muted" style="margin:0">Use the due day your state gives you, for example 20 for the 20th of the month after the period ends. Use 31 for the last day of that month.</p></div></div>';
  }

  function taxStateCall(payload) {
    payload.kind = state.taxKind || 'quarter';
    return finApi('saveTaxState', payload).then(function (t) { state.tax = t; openTaxStatesModal(); paintFinance(); toast('Saved'); })
      .catch(function (err) { if (err.code !== 'auth_expired') toast(err.message, true); });
  }

  function financeYearEnd() {
    var r = state.ye;
    if (!r) { loadYearEnd().then(paintFinance).catch(function (err) { if (err.code !== 'auth_expired') toast(err.message, true); }); return '<div class="skel" style="height:420px"></div>'; }
    var t = r.totals;
    var total = t.b2c + t.lease + t.purchase;
    var y0 = new Date().getFullYear();
    var years = [y0, y0 - 1, y0 - 2].map(function (y) { return '<option' + (String(y) === r.year ? ' selected' : '') + '>' + y + '</option>'; }).join('');
    var usd0 = function (v) { return '$' + Math.round(v || 0).toLocaleString('en-US'); };
    var k = function (label, v, note) { return '<div class="kpi"><span class="label">' + esc(label) + '</span><span class="value">' + esc(v) + '</span>' + (note ? '<span class="small muted">' + esc(note) + '</span>' : '') + '</div>'; };
    var max = Math.max.apply(null, r.months.map(function (m) { return m.total; }).concat([1]));
    var monthsAll = []; for (var i = 1; i <= 12; i++) monthsAll.push(r.year + '-' + String(i).padStart(2, '0'));
    var bars = monthsAll.map(function (key) {
      var m = r.months.filter(function (x) { return x.key === key; })[0] || { b2c: 0, lease: 0, purchase: 0, total: 0 };
      var h = function (v) { return Math.round(v / max * 150); };
      return '<div class="ybar" title="' + esc(periodName(key)) + ': ' + usd(m.total) + '"><div class="stackbar"><i style="height:' + h(m.purchase) + 'px;background:#E08A1E"></i><i style="height:' + h(m.lease) + 'px;background:#5FA02E"></i><i style="height:' + h(m.b2c) + 'px;background:#1F6FB5"></i></div><span>' + esc(fmtDate(key + '-15T12:00:00', { month: 'short' })) + '</span></div>';
    }).join('');
    var table = function (rows, label) {
      return '<section class="tablecard"><div class="scroll fc-tall"><table data-tf="ye-' + label.toLowerCase() + '"><thead><tr><th>' + label + '</th>' + (label === 'Product' ? '<th style="text-align:right">Qty</th>' : '') + '<th style="text-align:right">Web (B2C)</th><th style="text-align:right">Lease payments</th><th style="text-align:right">B2B sales and services</th><th style="text-align:right">Total</th></tr></thead><tbody>' +
        (rows.length ? rows.map(function (x) { return '<tr><td>' + (label === 'School' ? '<a class="plain" href="' + schoolHref(x.key) + '">' + esc(x.key) + '</a>' : esc(x.key)) + '</td>' + (label === 'Product' ? '<td style="text-align:right">' + fmtNum(x.qty) + '</td>' : '') +
          '<td style="text-align:right">' + usd(x.b2c) + '</td><td style="text-align:right">' + usd(x.lease) + '</td><td style="text-align:right">' + usd(x.purchase) + '</td><td style="text-align:right"><b>' + usd(x.total) + '</b></td></tr>'; }).join('') : '<tr><td colspan="6"><div class="empty">No sales for this year yet.</div></td></tr>') +
        '</tbody></table></div>' + '</section>';
    };
    return '<div class="row" style="justify-content:space-between"><div class="field" style="width:160px"><label for="ye-year" class="sr-only">Year</label><select id="ye-year">' + years + '</select></div>' +
      '<div class="row" style="gap:8px"><span class="small muted">' + (r.syncedAt ? 'Web orders synced ' + esc(relTime(r.syncedAt)) : 'Web orders not synced yet') + '</span>' +
      '<button type="button" class="btn sm" data-action="export-ye">' + icon('file', 14, 2) + 'Export CSV</button></div></div>' +
      '<section class="kpis">' + k('Total revenue', usd0(total), r.year) + k('Web rentals and sales', usd0(t.b2c), 'WooCommerce, before tax') + k('Lease payments', usd0(t.lease), 'Invoices sent or paid') + k('B2B sales and services', usd0(t.purchase), 'Invoices sent or paid') + k('Sales tax collected', usd0(t.tax), 'Refunds ' + usd(t.refunds)) + '</section>' +
      '<section class="card"><div class="card-head"><h2>By month</h2><div class="maplegend" style="position:static;box-shadow:none;border:0;padding:0"><span><i style="background:#1F6FB5"></i>Web</span><span><i style="background:#5FA02E"></i>Lease</span><span><i style="background:#E08A1E"></i>B2B sales</span></div></div><div class="ybars">' + bars + '</div></section>' +
      '<div class="card-head"><h2>By product</h2></div>' + table(r.products, 'Product') +
      '<div class="card-head"><h2>By school</h2></div>' + table(r.schools, 'School');
  }

  function exportYearEndCsv() {
    var r = state.ye;
    var rows = [['Year', 'Group', 'Name', 'Qty', 'Web (B2C)', 'Lease payments', 'B2B sales and services', 'Total', 'Sales tax']];
    r.products.forEach(function (x) { rows.push([r.year, 'Product', x.key, x.qty, x.b2c, x.lease, x.purchase, x.total, x.tax]); });
    r.schools.forEach(function (x) { rows.push([r.year, 'School', x.key, '', x.b2c, x.lease, x.purchase, x.total, x.tax]); });
    r.months.forEach(function (x) { rows.push([r.year, 'Month', x.key, '', x.b2c, x.lease, x.purchase, x.total, x.tax]); });
    downloadCsv('pangia-year-end-' + r.year + '.csv', rows);
  }

  /* ---------------------------------------------------------------- */
  /* Inventory                                                        */
  /* ---------------------------------------------------------------- */

  var SHIP_HINTS = {
    Shipment: 'Units leave a warehouse for a school.',
    Pickup: 'Units come back from a school to a warehouse.',
    Transfer: 'Units move between two warehouses or two schools.',
    Received: 'New units arrive from the supplier.',
    Sale: 'Units are sold to a school and stop being ours.',
    Count: 'You counted a location. This sets its number for that product.',
    'Write-off': 'Units are damaged, scrapped or lost.'
  };
  var SHIP_CLASS = { Shipment: 'b-info', Pickup: 'b-good', Transfer: 'b-mute', Received: 'b-good', Sale: 'b-warn', Count: 'b-mute', 'Write-off': 'b-bad' };

  // Same rules as schoolKey_ in Apps Script, so map pins and school pages find their inventory.
  function schoolKey(name) {
    return String(name || '').replace(/&amp;/gi, '&').toLowerCase().replace(/univesity/g, 'university').replace(/\bsaint\b/g, 'st').replace(/&/g, ' ')
      .replace(/\b(and|at|the)\b/g, ' ').replace(/[^a-z0-9]/g, '');
  }

  // The Season board is worked out from the synced orders in Supabase when it's on.
  function seasonApi() {
    return useDb() ? PangiaDB.season({ mode: state.seasonMode }, dbAppNames()) : api('season', { mode: state.seasonMode });
  }

  function loadInventory(force) {
    if (state.inv && !force) return Promise.resolve(state.inv);
    // With Supabase on, the Apps Script part is only lists and the edit flag, so it's built here.
    var base = useDb() ? Promise.resolve({ schools: dbAppNames().slice().sort(), options: { types: ['Shipment', 'Pickup', 'Transfer', 'Received', 'Sale', 'Count', 'Write-off'], categories: ['Combo', 'Fridge', 'Microwave', 'Loft', 'Bed', 'Safe', 'Parts', 'Other'] },
      canEdit: can('inventory.edit'), products: [], locations: [], shipments: [], shipmentCount: 0, b2c: [] }) : api('inventory');
    return base.then(withDbProducts).then(function (r) { state.inv = r; return r; });
  }

  // Products, the shipments log, stock and rental stock by product (b2c) come from Supabase.
  function withDbProducts(inv) {
    if (!useDb() || !inv) return Promise.resolve(inv);
    return PangiaDB.loadInventory(dbAppNames()).then(function (d) {
      Object.assign(inv, d);
      if (state.data && state.data.schools) inv.b2c = b2cFromSchools();
      return inv;
    }, function (err) {
      console.warn('Supabase inventory failed', err.detail || err);
      toast('Inventory could not load from Supabase, so these numbers are from Google Sheets.', true);
      return inv;
    });
  }

  function viewInventory(query) {
    state.invTab = query.tab || state.invTab || 'stock';
    if (query.loc) { state.invQ = query.loc; state.invTab = 'stock'; }
    return '<header class="pagehead"><div class="titles"><h1 class="h1">Inventory</h1><p class="sub">Units at every warehouse and school, all calculated from one shipments log.</p></div></header>' +
      '<div id="inv-body">' + (state.inv ? inventoryBody() : '<div class="kpis"><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div></div><div class="skel" style="height:360px;margin-top:20px"></div>') + '</div>';
  }

  function paintInventory() {
    var b = $('#inv-body');
    if (b && parseRoute().name === 'inventory') b.innerHTML = inventoryBody();
  }

  // Units at a school are grouped by the school's program: rental (students rent online) or lease.
  function locGroup(l) {
    if (l.kind !== 'school') return l.kind;
    return /rental/i.test(l.program || '') ? 'rental' : /lease/i.test(l.program || '') ? 'lease' : 'other';
  }

  function productName(id) {
    var p = ((state.inv || {}).products || []).filter(function (x) { return x.id === id; })[0];
    return p ? p.name : id;
  }

  function inventoryBody() {
    var v = state.inv;
    var sumKind = function (k) { return v.locations.filter(function (l) { return l.kind === k || locGroup(l) === k; }).reduce(function (a, l) { return a + l.total; }, 0); };
    var otherAtSchools = sumKind('other');
    var crit = (v.b2c || []).filter(function (s) { return s.status === 'Critical'; }).length;
    var tabs = [['stock', 'Stock by location'], ['log', 'Shipments log'], ['rental', 'Rental stock'], ['restock', 'Restock planner'], ['products', 'Products']];
    var body = state.invTab === 'log' ? invLog() : state.invTab === 'rental' ? invRental() : state.invTab === 'restock' ? invRestock() : state.invTab === 'products' ? invProducts() : invStock();
    var kpiCard = function (label, value, x, note) { return '<div class="kpi"><span class="label">' + esc(label) + '</span><span class="value">' + esc(value) + '</span><span class="small muted">' + esc(note) + '</span></div>'; };
    return '<section class="kpis" aria-label="Inventory summary">' +
      kpiCard('In warehouses', fmtNum(sumKind('warehouse')), '', (function (n) { return n + (n === 1 ? ' location' : ' locations') + ' with stock'; })(v.locations.filter(function (l) { return l.kind === 'warehouse' && l.total; }).length)) +
      kpiCard('At rental schools', fmtNum(sumKind('rental')), '', 'Units placed for student rentals') +
      kpiCard('At lease schools', fmtNum(sumKind('lease') + otherAtSchools), '', otherAtSchools ? fmtNum(otherAtSchools) + ' at schools with no program set' : 'Units leased to schools') +
      kpiCard('Sold to schools', fmtNum(sumKind('sold')), '', 'Logged sales') +
      kpiCard('Rental stock to check', String(crit), '', crit ? 'Schools at critical stock' : 'No critical schools') + '</section>' +
      '<div class="row" style="justify-content:space-between;margin-top:20px"><div class="segbar" role="group" aria-label="Inventory sections">' + tabs.map(function (x) {
        return '<button type="button" class="seg" data-invtab="' + x[0] + '" aria-pressed="' + (state.invTab === x[0]) + '">' + x[1] + '</button>';
      }).join('') + '</div>' + (v.canEdit ? '<button type="button" class="btn primary" data-action="log-shipment">' + icon('plus', 16, 2) + 'Log a shipment</button>' : '') + '</div>' + body;
  }

  function invStock() {
    var v = state.inv;
    var f = state.invKind || 'all';
    var q = norm(state.invQ || '');
    var counts = { all: 0, warehouse: 0, rental: 0, lease: 0, other: 0, sold: 0 };
    v.locations.forEach(function (l) { var g = locGroup(l); if (counts[g] != null) { counts[g]++; counts.all++; } });
    var list = v.locations.filter(function (l) { var g = locGroup(l); return counts[g] != null && (f === 'all' || g === f || (f === 'lease' && g === 'other')) && (!q || norm(l.label).indexOf(q) !== -1); });
    var kindLabel = { warehouse: 'Warehouse', rental: 'Rental school', lease: 'Lease school', other: 'At school', sold: 'Sold to school' };
    var pills = [['all', 'All'], ['warehouse', 'Warehouses'], ['rental', 'Rental schools'], ['lease', 'Lease schools'], ['sold', 'Sold']].map(function (x) {
      return '<button type="button" class="pill sm" data-invkind="' + x[0] + '" aria-pressed="' + (f === x[0]) + '">' + x[1] + ' · ' + (counts[x[0]] + (x[0] === 'lease' ? counts.other : 0)) + '</button>';
    }).join('');
    return '<div class="row" style="justify-content:space-between;margin-top:16px"><div class="row" style="gap:6px">' + pills + '</div>' +
      '<div class="field" style="width:280px"><label for="inv-q" class="sr-only">Search locations</label><input id="inv-q" type="search" placeholder="Search locations" value="' + esc(state.invQ || '') + '" autocomplete="off"></div></div>' +
      '<section class="tablecard" aria-label="Stock by location"><div class="scroll"><table data-tf="stock" data-tf-cols="Product@product" data-tf-q="0"><thead><tr><th>Location</th><th>Kind</th><th>Products</th><th style="text-align:right">Units</th><th>Last movement</th></tr></thead><tbody id="inv-rows">' +
      (list.length ? list.map(function (l) {
        var items = Object.keys(l.items).sort(function (a, b) { return l.items[b] - l.items[a]; });
        var name = l.school && l.kind !== 'warehouse' ? '<a class="plain" href="' + schoolHref(l.school) + '"><b>' + esc(l.label) + '</b></a>' : '<b>' + esc(l.label) + '</b>';
        return '<tr data-f-product="' + esc(items.map(productName).join('|')) + '"><td>' + name + (l.type ? '<div class="small muted">' + esc(l.type) + '</div>' : '') + '</td><td><span class="badge sm ' + (l.kind === 'warehouse' ? 'b-info' : l.kind === 'sold' ? 'b-warn' : locGroup(l) === 'rental' ? 'b-good' : 'b-mute') + '">' + kindLabel[locGroup(l)] + '</span></td>' +
          '<td>' + (items.length ? '<div class="row" style="gap:6px">' + items.map(function (p) { return '<span class="chip' + (l.items[p] < 0 ? ' neg' : '') + '">' + fmtNum(l.items[p]) + ' ' + esc(productName(p)) + '</span>'; }).join('') + '</div>' : '<span class="muted small">' + (l.kind === 'warehouse' ? 'No count yet' : 'None') + '</span>') + '</td>' +
          '<td style="text-align:right"><b>' + fmtNum(l.total) + '</b></td>' +
          '<td class="small">' + (l.last ? esc(l.last.type) + ', ' + fmtNum(l.last.qty) + '<div class="muted">' + esc(fmtYmd(l.last.date)) + '</div>' : '<span class="muted">Nothing logged</span>') + '</td></tr>';
      }).join('') : '<tr><td colspan="5"><div class="empty">No locations match.</div></td></tr>') + '</tbody></table></div>' +
      '<div class="tfoot"><span>Warehouses are the storage locations on the Map. Add a Count to set a starting number, then log shipments and pickups as they happen. A negative number means more left than was counted in.</span></div></section>';
  }

  function invLog() {
    var v = state.inv;
    var t = state.invType || 'All';
    var q = norm(state.invLogQ || '');
    var list = v.shipments.filter(function (s) {
      return (t === 'All' || s.type === t) && (!q || norm([s.fromLabel, s.toLabel, productName(s.product), s.ref, s.notes].join(' ')).indexOf(q) !== -1);
    });
    return '<div class="row" style="justify-content:space-between;margin-top:16px"><div class="row" style="gap:10px">' +
      '<div class="field" style="width:180px"><label for="inv-type" class="sr-only">Type</label><select id="inv-type">' + ['All'].concat(v.options.types).map(function (x) { return '<option' + (x === t ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>' +
      '<div class="field" style="width:280px"><label for="inv-logq" class="sr-only">Search the log</label><input id="inv-logq" type="search" placeholder="Search places, products, references" value="' + esc(state.invLogQ || '') + '" autocomplete="off"></div></div>' +
      '<button type="button" class="btn sm" data-action="export-ship">' + icon('file', 14, 2) + 'Export CSV</button></div>' +
      '<section class="tablecard" aria-label="Shipments log"><div class="scroll"><table data-tf="shipments" data-tf-cols="Product,From,To,By" data-tf-q="0"><thead><tr><th>Date</th><th>Type</th><th>Product</th><th style="text-align:right">Qty</th><th>From</th><th>To</th><th>Reference</th><th>By</th></tr></thead><tbody>' +
      (list.length ? list.map(function (s) {
        var auto = s.source === 'WooCommerce';
        return '<tr' + (v.canEdit && !auto ? ' class="clickrow" data-action="edit-shipment" data-id="' + esc(s.id) + '" tabindex="0"' : '') + '><td style="white-space:nowrap">' + esc(fmtYmd(s.date)) + '</td>' +
          '<td><span class="badge sm ' + (SHIP_CLASS[s.type] || 'b-mute') + '">' + esc(s.type) + '</span>' + (auto ? ' <span class="badge sm b-info" title="Calculated from WooCommerce order statuses. Not editable here.">Auto</span>' : '') + '</td><td>' + esc(productName(s.product)) + '</td><td style="text-align:right"><b>' + fmtNum(s.qty) + '</b></td>' +
          '<td>' + esc(s.type === 'Count' ? '' : s.fromLabel) + '</td><td>' + esc(s.toLabel) + '</td><td class="small">' + esc(s.ref) + (s.notes ? '<div class="muted">' + esc(s.notes) + '</div>' : '') + '</td><td class="small muted" style="white-space:nowrap">' + esc(s.by) + '</td></tr>';
      }).join('') : '<tr><td colspan="8"><div class="empty">' + (v.shipments.length ? 'Nothing matches.' : 'No shipments yet. Log the first one, or add a Count for each warehouse.') + '</div></td></tr>') +
      '</tbody></table></div>' + (v.shipmentCount > v.shipments.length ? '<div class="tfoot"><span>Showing the latest ' + v.shipments.length + ' of ' + fmtNum(v.shipmentCount) + '. The full log is in the Shipments tab of the data sheet.</span></div>' : '') + '</section>';
  }

  function invRental() {
    var v = state.inv;
    var rank = { Critical: 0, Low: 1, Check: 2, Healthy: 3 };
    var pf = state.invRentalProduct || 'All';
    var names = {};
    (v.b2c || []).forEach(function (s) { (s.products || []).forEach(function (p) { names[p.label] = true; }); });
    var schools = (v.b2c || []).map(function (s) {
      var prods = (s.products || []).filter(function (p) { return pf === 'All' || p.label === pf; })
        .sort(function (a, b) { return (rank[a.status] != null ? rank[a.status] : 4) - (rank[b.status] != null ? rank[b.status] : 4) || a.label.localeCompare(b.label); });
      return { school: s.school, prods: prods, worst: prods.length ? (rank[prods[0].status] != null ? rank[prods[0].status] : 4) : 9 };
    }).filter(function (s) { return s.prods.length; }).sort(function (a, b) { return a.worst - b.worst || a.school.localeCompare(b.school); });
    var rows = '';
    schools.forEach(function (s) {
      s.prods.forEach(function (p, i) {
        rows += '<tr' + (i === 0 ? ' class="grpstart"' : '') + '><td>' + '<a class="plain' + (i ? ' grprep' : '') + '" href="' + schoolHref(s.school) + '"><b>' + esc(s.school) + '</b></a></td>' +
          '<td>' + esc(p.label) + '</td><td>' + (p.ordered ? covBar(p.inStock, p.ordered, p.status) : '') + '</td>' +
          '<td style="text-align:right">' + (p.inStock == null ? '<span class="muted">-</span>' : fmtNum(p.inStock)) + '</td><td style="text-align:right">' + fmtNum(p.ordered || 0) + '</td>' +
          '<td>' + (p.status ? '<span class="badge sm ' + (STOCK_CLASS[p.status] || 'b-mute') + '">' + esc(p.status) + '</span>' : '') + '</td></tr>';
      });
    });
    return '<div class="row" style="justify-content:flex-end;margin-top:16px;gap:8px">' + (useDb() && v.canEdit ? '<button type="button" class="btn sm" data-action="addon-counts">' + icon('pencil', 14, 2) + 'Shelf and ladder counts</button>' : '') +
      '<div class="field" style="width:260px"><label for="inv-rprod" class="sr-only">Product</label><select id="inv-rprod">' +
      ['All'].concat(Object.keys(names).sort()).map(function (n) { return '<option value="' + esc(n) + '"' + (n === pf ? ' selected' : '') + '>' + (n === 'All' ? 'All products' : esc(n)) + '</option>'; }).join('') + '</select></div></div>' +
      '<section class="tablecard" aria-label="Rental stock"><div class="scroll"><table data-tf="rentalstock" data-tf-cols="School,Status"><thead><tr><th>School</th><th>Product</th><th style="width:28%">Coverage</th><th style="text-align:right">In stock</th><th style="text-align:right">Ordered</th><th>Status</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6"><div class="empty">No rental stock found in the Inventory Dashboard sheet.</div></td></tr>') +
      '</tbody></table></div><div class="tfoot"><span>' + (useDb() ? 'Rental (B2C) stock per school and product, read from WooCommerce. Shelf and ladder are counted by hand. Worst status first.' : 'Rental (B2C) stock per school and product, read from the Inventory Dashboard sheet that syncs with WooCommerce. Worst status first.') + (state.data.inventoryDashboardUrl ? ' <a href="' + esc(safeUrl(state.data.inventoryDashboardUrl)) + '" target="_blank" rel="noopener">Open the dashboard</a>' : '') + '</span></div></section>';
  }

  function invProducts() {
    var v = state.inv;
    return '<div class="row" style="justify-content:flex-end;margin-top:16px">' + (v.canEdit ? '<button type="button" class="btn sm" data-action="add-product">' + icon('plus', 14, 2) + 'Add a product</button>' : '') + '</div>' +
      '<section class="tablecard" aria-label="Products"><div class="scroll"><table data-tf="products" data-tf-cols="Category,Status"><thead><tr><th>Product</th><th>Category</th><th>Also called</th><th>Status</th></tr></thead><tbody>' +
      v.products.map(function (p) {
        return '<tr' + (v.canEdit ? ' class="clickrow" data-action="edit-product" data-id="' + esc(p.id) + '" tabindex="0"' : '') + '><td><b>' + esc(p.name) + '</b></td><td>' + esc(p.category) + '</td><td class="small muted">' + esc(p.aliases.join(', ')) + '</td><td>' + (p.active ? '<span class="badge sm b-good">Active</span>' : '<span class="badge sm b-mute">Retired</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="tfoot"><span>"Also called" helps Pangia read notes like "3.2 CB" or "232 C" when importing.</span></div></section>';
  }

  function locOptions(selected, kinds) {
    var v = state.inv;
    var opt = function (val, label) { return '<option value="' + esc(val) + '"' + (val === selected ? ' selected' : '') + '>' + esc(label) + '</option>'; };
    var wh = v.locations.filter(function (l) { return l.kind === 'warehouse'; });
    var schools = v.schools.slice();
    v.locations.forEach(function (l) { if (l.school && l.kind !== 'warehouse' && schools.indexOf(l.school) === -1) schools.push(l.school); });
    schools.sort();
    var html = '<option value="">Pick a place</option>';
    if (kinds.indexOf('wh') !== -1) html += '<optgroup label="Warehouses and storage">' + wh.map(function (l) { return opt(l.loc, l.label); }).join('') + '</optgroup>';
    if (kinds.indexOf('school') !== -1) html += '<optgroup label="Schools (rental or lease, units we own)">' + schools.map(function (s) { return opt('school:' + s, s); }).join('') + '</optgroup>';
    if (kinds.indexOf('sold') !== -1) html += '<optgroup label="Sold to school">' + schools.map(function (s) { return opt('sold:' + s, s + ' (sold)'); }).join('') + '</optgroup>';
    var other = [];
    if (kinds.indexOf('supplier') !== -1) other.push(opt('supplier', 'Supplier'));
    if (kinds.indexOf('scrap') !== -1) other.push(opt('scrap', 'Written off'));
    if (other.length) html += '<optgroup label="Other">' + other.join('') + '</optgroup>';
    return html;
  }

  var SHIP_LOCS = {
    Shipment: [['wh'], ['school', 'sold']], Pickup: [['school', 'sold'], ['wh']], Transfer: [['wh', 'school'], ['wh', 'school']],
    Received: [['supplier'], ['wh']], Sale: [['wh', 'supplier'], ['sold']], Count: [[], ['wh', 'school', 'sold']], 'Write-off': [['wh', 'school'], ['scrap']]
  };

  function openShipmentModal(s, preset) {
    var v = state.inv;
    if (!v || !v.canEdit) return;
    closePalette();
    s = s || {};
    preset = preset || {};
    var type = s.type || preset.type || 'Shipment';
    var locs = SHIP_LOCS[type] || SHIP_LOCS.Shipment;
    var from = s.from || preset.from || (type === 'Received' ? 'supplier' : '');
    var to = s.to || preset.to || (type === 'Write-off' ? 'scrap' : '');
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="sh-h">' +
      '<div class="card-head"><h2 id="sh-h" style="font-family:var(--display);font-size:20px;font-weight:800">' + (s.id ? 'Edit ' + (type === 'Count' ? 'count' : 'shipment') : type === 'Count' ? 'Log a count' : 'Log a shipment') + '</h2>' +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<form class="form" id="shipment-form" data-id="' + esc(s.id || '') + '" novalidate><div class="fields">' +
      '<div class="field"><label for="sh-type">Type</label><select id="sh-type" name="type">' + v.options.types.map(function (x) { return '<option' + (x === type ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="sh-date">Date</label><input id="sh-date" name="date" type="date" value="' + esc(s.date || todayYmd()) + '"></div>' +
      '<p class="small muted" style="margin:-4px 0 0;grid-column:1/-1">' + esc(SHIP_HINTS[type]) + '</p>' +
      '<div class="field"><label for="sh-product">Product</label><select id="sh-product" name="product"><option value="">Pick a product</option>' + v.products.filter(function (p) { return p.active || p.id === s.product; }).map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === s.product ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="sh-qty">' + (type === 'Count' ? 'Counted' : 'Quantity') + '</label><input id="sh-qty" name="qty" type="number" min="0" step="1" inputmode="numeric" value="' + esc(s.qty != null ? s.qty : '') + '"></div>' +
      (type === 'Count' ? '' : '<div class="field full"><label for="sh-from">From</label><select id="sh-from" name="from">' + locOptions(from, locs[0]) + '</select></div>') +
      '<div class="field full"><label for="sh-to">' + (type === 'Count' ? 'Where you counted' : 'To') + '</label><select id="sh-to" name="to">' + locOptions(to, locs[1]) + '</select></div>' +
      '<div class="field"><label for="sh-ref">Reference <span class="muted" style="font-weight:400">(optional)</span></label><input id="sh-ref" name="ref" placeholder="PO, BOL or log row" value="' + esc(s.ref || '') + '"></div>' +
      '<div class="field"><label for="sh-notes">Notes <span class="muted" style="font-weight:400">(optional)</span></label><input id="sh-notes" name="notes" value="' + esc(s.notes || '') + '"></div>' +
      '</div><div class="formfoot" style="border:0;padding:0">' + (s.id ? '<button type="button" class="btn sm" data-action="del-shipment">Delete</button>' : '<span></span>') +
      '<button type="submit" class="btn primary">' + (s.id ? 'Save' : 'Log it') + '</button></div></form></div></div>';
  }

  // Rental stock by product, from the school stock already on each school.
  function b2cFromSchools() {
    return (state.data.schools || []).filter(function (s) { return s.products && s.products.length; }).map(function (s) {
      return { school: s.name, ordered: s.ordered, inStock: s.inStock, status: s.stockStatus, products: s.products };
    });
  }

  // Shelf and Ladder are counted by hand (the store has no reliable number for them).
  function openAddonModal() {
    var v = state.inv;
    if (!v || !v.canEdit || !useDb()) return;
    PangiaDB.loadAddonStock(dbAppNames()).then(function (list) {
      state.addonCounts = list;
      state.modal = true;
      var names = (state.data.schools || []).map(function (s) { return s.name; }).sort();
      $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="ad-h">' +
        '<div class="card-head"><h2 id="ad-h" style="font-family:var(--display);font-size:20px;font-weight:800">Shelf and ladder counts</h2>' +
        '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
        '<form class="form" id="addon-form" novalidate><div class="fields">' +
        '<div class="field full"><label for="ad-school">School</label><input id="ad-school" name="school" list="ad-schools" required autocomplete="off"><datalist id="ad-schools">' +
        names.map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist></div>' +
        '<div class="field"><label for="ad-shelf">Shelves in stock</label><input id="ad-shelf" name="shelf" type="number" min="0" step="1" inputmode="numeric"></div>' +
        '<div class="field"><label for="ad-ladder">Ladders in stock</label><input id="ad-ladder" name="ladder" type="number" min="0" step="1" inputmode="numeric"></div>' +
        '</div><div class="formfoot" style="border:0;padding:0"><span class="small muted" id="ad-note">' + list.length + ' schools have counts. Leave a box blank if it is not counted at that school.</span><button type="submit" class="btn primary">Save counts</button></div></form></div></div>';
      $('#ad-school').focus();
    }).catch(function (err) { if (err.code !== 'auth_expired') toast(err.message, true); });
  }

  function fillAddonCounts() {
    var input = $('#ad-school');
    if (!input) return;
    var key = schoolKey(input.value);
    var hit = (state.addonCounts || []).filter(function (a) { return schoolKey(a.school) === key; })[0];
    if (!hit) return;
    $('#ad-shelf').value = hit.shelf == null ? '' : hit.shelf;
    $('#ad-ladder').value = hit.ladder == null ? '' : hit.ladder;
    $('#ad-note').textContent = 'Last updated ' + relTime(hit.updatedAt) + '.';
  }

  function openProductModal(p) {
    var v = state.inv;
    if (!v || !v.canEdit) return;
    p = p || { category: 'Combo', active: true, aliases: [] };
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="pr-h">' +
      '<div class="card-head"><h2 id="pr-h" style="font-family:var(--display);font-size:20px;font-weight:800">' + (p.id ? 'Edit product' : 'Add a product') + '</h2>' +
      '<button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<form class="form" id="product-form" data-id="' + esc(p.id || '') + '" novalidate><div class="fields">' +
      '<div class="field"><label for="pr-name">Name</label><input id="pr-name" name="name" value="' + esc(p.name || '') + '"></div>' +
      '<div class="field"><label for="pr-cat">Category</label><select id="pr-cat" name="category">' + v.options.categories.map(function (c) { return '<option' + (c === p.category ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></div>' +
      '<div class="field full"><label for="pr-al">Also called <span class="muted" style="font-weight:400">(comma separated)</span></label><input id="pr-al" name="aliases" value="' + esc((p.aliases || []).join(', ')) + '"></div>' +
      '<div class="field"><label for="pr-act">Status</label><select id="pr-act" name="active"><option value="Y"' + (p.active ? ' selected' : '') + '>Active</option><option value="N"' + (p.active ? '' : ' selected') + '>Retired</option></select></div>' +
      '</div><div class="formfoot" style="border:0;padding:0"><span></span><button type="submit" class="btn primary">Save product</button></div></form></div></div>';
    $('#pr-name').focus();
  }

  function invSave(action, payload, btn, msg) {
    var label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
    var saving = useDb() && action === 'saveProduct'
      ? PangiaDB.saveProduct(payload).then(function (list) { return Object.assign({}, state.inv, { products: list }); })
      : useDb() && action === 'saveShipment'
        ? PangiaDB.saveShipment(payload, dbAppNames()).then(function (d) { return Object.assign({}, state.inv, d); })
        : api(action, payload).then(withDbProducts);
    return saving.then(function (r) {
      state.inv = r;
      closeModal();
      toast(msg);
      var rt = parseRoute();
      if (rt.name === 'inventory') paintInventory();
      else if (rt.name === 'school') { delete state.schoolCache[rt.school]; loadSchool(rt.school); }
      refreshInvSummary();
    }).catch(function (err) { if (btn) { btn.disabled = false; btn.textContent = label; } if (err.code !== 'auth_expired') toast(err.message, true); });
  }

  // Rebuild the per-location summary used by the map from the fresh inventory data.
  function refreshInvSummary() {
    var v = state.inv, out = {};
    if (!v) return;
    v.locations.forEach(function (l) {
      var key = l.kind === 'warehouse' ? 'wh:' + l.storageId : l.kind + ':' + schoolKey(l.school);
      var prev = out[key] || { units: 0, last: null };
      prev.units += l.total;
      if (l.last && (!prev.last || l.last.date > prev.last.date)) prev.last = l.last;
      out[key] = prev;
    });
    state.data.invSummary = out;
  }

  function exportShipmentsCsv() {
    var v = state.inv;
    var rows = [['Date', 'Type', 'Product', 'Qty', 'From', 'To', 'Reference', 'Notes', 'By']];
    v.shipments.forEach(function (s) { rows.push([s.date, s.type, productName(s.product), s.qty, s.type === 'Count' ? '' : s.fromLabel, s.toLabel, s.ref, s.notes, s.by]); });
    downloadCsv('pangia-shipments-' + todayYmd() + '.csv', rows);
  }

  function invSummaryLine(key) {
    var x = (state.data.invSummary || {})[key];
    if (!x) return '';
    return '<div style="display:flex;flex-direction:column;gap:2px"><b style="font-size:15px">' + fmtNum(x.units) + ' units</b>' +
      (x.last ? '<span class="small muted">Last: ' + esc(x.last.type) + ' of ' + fmtNum(x.last.qty) + ' on ' + esc(fmtYmd(x.last.date)) + '</span>' : '') + '</div>';
  }

  function inventoryCard(inv, schoolName) {
    if (!inv) return '';
    var list = function (arr) { return arr.map(function (x) { return '<span class="chip">' + fmtNum(x.qty) + ' ' + esc(x.product) + '</span>'; }).join(''); };
    var editable = state.inv ? state.inv.canEdit : can('inventory.edit');
    var has = inv.placed.length || inv.sold.length || inv.moves.length;
    return '<section class="card" aria-labelledby="ic-h"><div class="card-head"><h2 id="ic-h">Inventory</h2>' +
      '<a href="#/inventory?tab=stock&loc=' + encodeURIComponent(schoolName) + '">All inventory</a></div>' +
      (has ? (inv.placed.length ? '<div class="pblock"><span class="legend-title">Units we own here</span><div class="row" style="gap:6px">' + list(inv.placed) + '</div></div>' : '') +
        (inv.sold.length ? '<div class="pblock"><span class="legend-title">Sold to this school</span><div class="row" style="gap:6px">' + list(inv.sold) + '</div></div>' : '') +
        (inv.moves.length ? '<div class="pblock"><span class="legend-title">Recent movements</span>' + inv.moves.map(function (m) {
          return '<div class="row" style="justify-content:space-between;gap:8px"><span class="small"><span class="badge sm ' + (SHIP_CLASS[m.type] || 'b-mute') + '">' + esc(m.type) + '</span> ' + fmtNum(m.qty) + ' ' + esc(m.product) +
            (m.type === 'Count' ? '' : '<span class="muted">, ' + esc(m.from) + ' to ' + esc(m.to) + '</span>') + '</span><span class="small muted" style="white-space:nowrap">' + esc(fmtYmd(m.date)) + '</span></div>';
        }).join('') + '</div>' : '')
        : '<div class="empty">No shipments logged for this school yet.</div>') +
      (editable ? '<button type="button" class="btn" style="width:100%" data-action="log-shipment" data-school="' + esc(schoolName) + '">' + icon('plus', 16, 2) + 'Log a shipment</button>' : '') + '</section>';
  }

  /* ---------------------------------------------------------------- */
  /* Dynamic home: to-do strip, sparklines, count-up, auto refresh,   */
  /* clickable season timeline, mini map and home customization       */
  /* ---------------------------------------------------------------- */

  function todoStrip() {
    var t = state.data.todo;
    if (!t) return '';
    if (!t.length) return '<section class="todo calm" aria-label="Today"><span class="todo-h">' + icon('check', 16, 2.2) + 'Today</span><span class="muted small">Nothing needs you right now. Nice.</span></section>';
    return '<section class="todo" aria-label="Today"><span class="todo-h">' + icon('spark', 16, 2.2) + 'Today</span>' + t.map(function (x) {
      return '<a class="todo-item t-' + esc(x.tone) + '" href="' + esc(x.href) + '"><b data-count="' + x.count + '">' + fmtNum(x.count) + '</b><span>' + esc(x.label) + '</span>' + icon('chev', 14, 2) + '</a>';
    }).join('') + '</section>';
  }

  // A tiny 30-day trend line from Daily Stats. Up is good unless "lowerIsBetter".
  function sparkline(field, lowerIsBetter) {
    var pts = (state.data.trends || []).filter(function (r) { return r[field] != null; });
    if (pts.length < 2) return '<span class="spark-note">Trend line starts filling in tomorrow</span>';
    var vals = pts.map(function (r) { return r[field]; });
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals), w = 120, h = 30;
    var span = max - min || 1;
    var xy = vals.map(function (v, i) { return [Math.round(i / (vals.length - 1) * w * 10) / 10, Math.round((h - 3 - (v - min) / span * (h - 6)) * 10) / 10]; });
    var first = vals[0], last = vals[vals.length - 1], diff = last - first;
    var good = diff === 0 ? null : (diff > 0) !== !!lowerIsBetter;
    var color = good == null ? 'var(--muted)' : good ? '#3F8F2E' : '#C2410C';
    var line = xy.map(function (p) { return p.join(','); }).join(' ');
    return '<span class="spark" title="' + esc(pts[0].d + ' to ' + pts[pts.length - 1].d) + '"><svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">' +
      '<polyline points="0,' + h + ' ' + line + ' ' + w + ',' + h + '" fill="' + color + '" opacity=".1"/>' +
      '<polyline points="' + line + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + xy[xy.length - 1][0] + '" cy="' + xy[xy.length - 1][1] + '" r="2.6" fill="' + color + '"/></svg>' +
      '<small style="color:' + color + '">' + (diff === 0 ? 'No change' : (diff > 0 ? '+' : '') + fmtNum(Math.round(diff)) + ' in ' + (pts.length - 1) + ' days') + '</small></span>';
  }

  // Numbers marked data-count count up from 0 (or from their old value on refresh).
  function countUp(root, from) {
    if (calmMotion()) return;
    (root || document).querySelectorAll('[data-count]').forEach(function (el) {
      var to = Number(el.getAttribute('data-count'));
      if (!isFinite(to)) return;
      var start = from && from[el.getAttribute('data-key') || ''] != null ? from[el.getAttribute('data-key')] : 0;
      if (start === to) return;
      var t0 = performance.now(), dur = 700;
      var step = function (t) {
        var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        el.textContent = fmtNum(Math.round(start + (to - start) * e));
        if (k < 1) requestAnimationFrame(step);
      };
      el.textContent = fmtNum(start);
      requestAnimationFrame(step);
    });
  }

  // Refresh the data every 5 minutes while the home page is open and nobody is mid-task.
  var autoTimer = null;
  function startAutoRefresh() {
    clearInterval(autoTimer);
    autoTimer = setInterval(function () {
      var rt = parseRoute();
      if (!state.data || rt.name !== 'home' || state.modal || state.palette.open || document.hidden) return;
      var before = {};
      document.querySelectorAll('[data-count][data-key]').forEach(function (el) { before[el.getAttribute('data-key')] = Number(el.getAttribute('data-count')); });
      startData().then(function (data) {
        if (parseRoute().name !== 'home' || state.modal || state.palette.open) return;
        var y = window.scrollY;
        state.data = data;
        renderRoute(true);
        window.scrollTo(0, y);
        countUp(document, before);
        var note = $('#home-updated'); if (note) note.textContent = 'Updated just now';
      }).catch(function () { /* try again next time */ });
    }, 5 * 60 * 1000);
  }

  // Season timeline: what happens in each month.
  var MONTH_NOTES = [
    'Spring term is starting. Lock in renewals and restock before spring orders open.',
    'Spring term. Stay on top of CM tasks.',
    'Spring term. Line up renewals before the May collection.',
    'Spring term. Spring collection prep: get Collection Logs ready.',
    'Spring collection. The big pickup of the year.',
    'Pre-season. Restock low schools and check contracts.',
    'Pre-season. Early bird ends July 31. Deliveries start next month.',
    'Delivery season. Move-in deliveries are underway.',
    'Fall term. Campuses are settled in.',
    'Off season. Renewals and restocking.',
    'Off season. Fall collection is next month.',
    'Fall collection. Fall rentals are picked up.'
  ];
  function monthDetail(i) {
    var names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var now = new Date();
    var year = i < now.getMonth() ? now.getFullYear() + 1 : now.getFullYear();
    var ends = state.data.schools.filter(function (s) {
      if (!s.contract || !s.contract.end) return false;
      var e = toDate(s.contract.end);
      return e.getMonth() === i && e.getFullYear() === year;
    });
    return '<div class="mdetail" role="region" aria-live="polite"><div class="row" style="justify-content:space-between"><b>' + names[i] + ' ' + year + '</b><button type="button" class="copybtn light" data-action="month-close" aria-label="Close">' + icon('x', 14, 2) + '</button></div>' +
      '<span>' + esc(MONTH_NOTES[i]) + '</span>' +
      (ends.length ? '<span class="mlist"><b>' + ends.length + ' contract' + (ends.length === 1 ? '' : 's') + ' end:</b> ' + ends.slice(0, 6).map(function (s) { return '<a href="' + schoolHref(s.name) + '">' + esc(s.name) + '</a>'; }).join(', ') + (ends.length > 6 ? ' and ' + (ends.length - 6) + ' more' : '') + '</span>' : '<span class="mlist muted">No contracts end this month.</span>') + '</div>';
  }

  // Mini map on the home page: school pins colored by stock status.
  var HOME_PIN = { Critical: '#C2410C', Low: '#E0A42A', Healthy: '#3F8F2E', Check: '#8A94A6' };
  function homeMapCard() {
    if (!can('map') || !(state.data.locations || []).length) return '';
    return '<section class="card" aria-labelledby="hm-h" data-home="map"><div class="card-head"><h2 id="hm-h">Map</h2><a href="#/map">Open the map</a></div>' +
      '<div id="home-map" class="home-map" role="img" aria-label="Map of partner schools colored by stock status"></div>' +
      '<div class="row small muted" style="gap:12px">' + [['Critical', HOME_PIN.Critical], ['Low', HOME_PIN.Low], ['Healthy', HOME_PIN.Healthy], ['No rental stock', '#1F6FB5']].map(function (k) { return '<span class="row" style="gap:5px"><i class="dot" style="width:8px;height:8px;border-radius:50%;background:' + k[1] + '"></i>' + k[0] + '</span>'; }).join('') + '</div></section>';
  }
  function initHomeMap() {
    var el = $('#home-map');
    if (!el) return;
    loadLeaflet().then(function (L) {
      L = L || window.L;
      if (!$('#home-map') || !L) return;
      if (state.homeMap) { try { state.homeMap.remove(); } catch (e) { /* gone */ } }
      var m = L.map('home-map', { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false });
      state.homeMap = m;
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'pangia-tiles' }).addTo(m);
      var byName = {};
      state.data.schools.forEach(function (s) { byName[norm(s.name)] = s; });
      var pts = [];
      state.data.locations.forEach(function (l) {
        if (l.lat == null || l.lng == null) return;
        var s = byName[norm(l.school)];
        var c = HOME_PIN[s && s.stockStatus] || '#1F6FB5';
        L.circleMarker([l.lat, l.lng], { radius: s && s.stockStatus === 'Critical' ? 6 : 4.5, color: '#fff', weight: 1.5, fillColor: c, fillOpacity: .95 }).addTo(m);
        pts.push([l.lat, l.lng]);
      });
      if (pts.length) m.fitBounds(pts, { padding: [14, 14] }); else m.setView([39.5, -96], 3);
      el.addEventListener('click', function () { location.hash = '#/map'; });
    }).catch(function () { el.innerHTML = '<div class="empty">The map could not load.</div>'; });
  }

  // Each person can hide or reorder the home cards. Saved in this browser.
  var HOME_CARDS = [['todo', 'Today'], ['kpis', 'Summary numbers'], ['attention', 'Schools needing attention'], ['renewals', 'Renewals'], ['map', 'Map'], ['activity', 'Activity']];
  function homePrefs() {
    var p = null;
    try { p = JSON.parse(localStorage.getItem('pangia_home_' + state.data.user.email) || 'null'); } catch (e) { p = null; }
    var order = (p && p.order || []).filter(function (k) { return HOME_CARDS.some(function (c) { return c[0] === k; }); });
    HOME_CARDS.forEach(function (c) { if (order.indexOf(c[0]) === -1) order.push(c[0]); });
    return { order: order, hidden: (p && p.hidden) || [] };
  }
  function saveHomePrefs(p) { try { localStorage.setItem('pangia_home_' + state.data.user.email, JSON.stringify(p)); } catch (e) { /* private mode */ } }

  function openCustomizeHome() {
    var p = homePrefs();
    var label = {}; HOME_CARDS.forEach(function (c) { label[c[0]] = c[1]; });
    state.modal = true;
    $('#palette-root').innerHTML = '<div class="overlay" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="ch-h">' +
      '<div class="card-head"><h2 id="ch-h" style="font-family:var(--display);font-size:20px;font-weight:800">Customize my home</h2><button type="button" class="copybtn" data-action="close-modal" aria-label="Close">' + icon('x', 18, 2) + '</button></div>' +
      '<p class="small muted" style="margin:0">Show, hide and reorder your home cards. This is saved in this browser only.</p>' +
      '<div class="stack" id="home-cards" style="gap:8px">' + p.order.map(function (k, i) {
        return '<div class="homecard-row" data-k="' + k + '"><label class="row" style="gap:10px;flex:1"><input type="checkbox"' + (p.hidden.indexOf(k) === -1 ? ' checked' : '') + '> <b>' + esc(label[k]) + '</b></label>' +
          '<button type="button" class="copybtn" data-action="home-up" aria-label="Move up"' + (i === 0 ? ' disabled' : '') + '>' + icon('chev', 15, 2).replace('<svg', '<svg style="transform:rotate(-90deg)"') + '</button>' +
          '<button type="button" class="copybtn" data-action="home-down" aria-label="Move down"' + (i === p.order.length - 1 ? ' disabled' : '') + '>' + icon('chev', 15, 2).replace('<svg', '<svg style="transform:rotate(90deg)"') + '</button></div>';
      }).join('') + '</div>' +
      '<div class="formfoot" style="border:0;padding:0"><button type="button" class="btn sm" data-action="home-reset">Reset</button><button type="button" class="btn primary" data-action="home-save">Save</button></div></div></div>';
  }
  function readCustomizeHome() {
    var order = [], hidden = [];
    document.querySelectorAll('#home-cards .homecard-row').forEach(function (r) { var k = r.getAttribute('data-k'); order.push(k); if (!r.querySelector('input').checked) hidden.push(k); });
    return { order: order, hidden: hidden };
  }

  /* ---------------------------------------------------------------- */
  /* Season board: delivery and collection progress per school        */
  /* ---------------------------------------------------------------- */

  function defaultSeasonMode() { var m = new Date().getMonth(); return (m >= 5 && m <= 8) ? 'delivery' : m >= 9 ? 'fall' : 'spring'; }

  function viewSeason(query) {
    state.seasonMode = query.mode === 'collection' ? defaultSeasonMode() : (query.mode || state.seasonMode || defaultSeasonMode());
    return '<header class="pagehead"><div class="titles"><h1 class="h1">Season board</h1><p class="sub">Live delivery and collection progress for every rental school, from WooCommerce order statuses.</p></div>' +
      '<div class="segbar" role="group" aria-label="Season">' + [['delivery', 'Deliveries'], ['fall', 'Fall collection'], ['spring', 'Spring collection']].concat(useDb() ? [['forecast', 'Forecast']] : []).map(function (x) { return '<button type="button" class="seg" data-seasonmode="' + x[0] + '" aria-pressed="' + (state.seasonMode === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div></header>' +
      '<div id="season-body"><div class="kpis"><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div><div class="skel" style="height:118px"></div></div><div class="skel" style="height:420px;margin-top:20px"></div></div>';
  }

  function loadSeason() {
    if (state.seasonMode === 'forecast') { if (!useDb()) state.seasonMode = defaultSeasonMode(); else return loadForecast(); }
    return seasonApi().then(function (r) { state.season = r; paintSeason(); })
      .catch(function (err) { if (err.code !== 'auth_expired') { var b = $('#season-body'); if (b) b.innerHTML = '<div class="empty">' + esc(err.message) + '</div>'; } });
  }

  var SEASON_BADGE = { Behind: 'b-bad', 'In progress': 'b-info', 'Not started': 'b-mute', Done: 'b-good' };

  function paintSeason() {
    var b = $('#season-body'), s = state.season;
    if (!b || !s || parseRoute().name !== 'season') return;
    var del = s.mode === 'delivery';
    var t = s.totals, pct = t.orders ? Math.round(t.done / t.orders * 100) : 0;
    var max = Math.max.apply(null, s.days.map(function (d) { return d.n; }).concat([1]));
    var k = function (label, v, note, key) { return '<div class="kpi"><span class="label">' + esc(label) + '</span><span class="value" data-count="' + v + '" data-key="' + key + '">' + fmtNum(v) + '</span><span class="small muted">' + esc(note) + '</span></div>'; };
    var bars = s.days.map(function (d) {
      return '<div class="sbar" title="' + esc(fmtYmd(d.d)) + ': ' + d.n + '"><i style="height:' + Math.max(2, Math.round(d.n / max * 110)) + 'px"></i><span>' + esc(fmtDate(d.d + 'T12:00:00', { day: 'numeric' })) + '</span></div>';
    }).join('');
    b.innerHTML = '<section class="kpis">' +
      k(del ? 'Orders delivered' : 'Orders collected', t.done, pct + '% of ' + fmtNum(t.orders), 'done') +
      k('Still to go', t.orders - t.done, fmtNum(t.units - t.unitsDone) + ' units', 'left') +
      k(del ? 'Units delivered' : 'Units back', t.unitsDone, 'of ' + fmtNum(t.units), 'units') +
      k('Schools behind', t.behind, del ? 'Past move-in with orders left' : s.mode === 'spring' ? 'Past move-out with pickups left' : 'Needs move-out dates to track', 'behind') + '</section>' +
      '<section class="card"><div class="card-head"><h2>' + (del ? 'Deliveries' : 'Collections') + ' per day, last 3 weeks</h2><span class="small muted">' + (s.syncedAt ? 'Orders synced ' + esc(relTime(s.syncedAt)) : '') + '</span></div><div class="sbars">' + bars + '</div></section>' +
      '<section class="tablecard" aria-label="Progress by school"><div class="scroll"><table data-tf="season" data-tf-cols="Status"><thead><tr><th>School</th><th style="width:30%">Progress</th><th style="text-align:right">' + (del ? 'Delivered' : 'Collected') + '</th><th style="text-align:right">To go</th><th>' + (del ? 'Move-in' : s.mode === 'spring' ? 'Move-out' : '') + '</th><th>Status</th><th></th></tr></thead><tbody>' +
      (s.schools.length ? s.schools.map(function (x) {
        var sch = (state.data.schools || []).filter(function (y) { return norm(y.name) === norm(x.school); })[0];
        var log = sch && safeUrl(sch[del ? 'deliveryLogUrl' : 'collectionLogUrl']);
        return '<tr><td>' + (sch ? '<a class="plain" href="' + schoolHref(sch.name) + '"><b>' + esc(x.school) + '</b></a>' : '<b>' + esc(x.school) + '</b>') + '<div class="small muted">' + fmtNum(x.unitsDone) + ' of ' + fmtNum(x.units) + ' units</div></td>' +
          '<td><div class="sprog"><i class="' + (x.state === 'Behind' ? 'bad' : x.state === 'Done' ? 'good' : '') + '" style="width:' + x.pct + '%"></i></div><span class="small muted">' + x.pct + '%</span></td>' +
          '<td style="text-align:right">' + fmtNum(x.done) + '</td><td style="text-align:right"><b>' + fmtNum(x.remaining) + '</b></td>' +
          '<td class="small">' + (x.due ? esc(fmtYmd(x.due)) : s.mode === 'fall' ? '' : '<span class="muted">Not set</span>') + '</td>' +
          '<td><span class="badge sm ' + (SEASON_BADGE[x.state] || 'b-mute') + '">' + esc(x.state) + '</span></td>' +
          '<td>' + (log ? '<a class="small" href="' + esc(log) + '" target="_blank" rel="noopener">Log</a>' : '') + '</td></tr>';
      }).join('') : '<tr><td colspan="7"><div class="empty">No rental orders this school year yet.</div></td></tr>') +
      '</tbody></table></div><div class="tfoot"><span>' + (del ? 'Delivered means the order is Delivered, Completed or Returned in WooCommerce.' : (s.mode === 'fall' ? 'Fall collection counts fall semester rentals only.' : 'Spring collection counts spring semester and academic year rentals.') + ' Collected means the order is Returned in WooCommerce. Not Home and Damaged stay in the Collection Logs.') + ' Counts this school year from ' + esc(fmtYmd(s.since)) + '. Move-in and move-out dates come from each school\'s registered info. Refreshes every 5 minutes.</span></div></section>';
    countUp(b);
  }


  /* ---------------------------------------------------------------- */
  /* Season board forecast (Super Admins). Every pickup and CM task is */
  /* loaded once, so school, hall, room and item filters are instant.  */
  /* ---------------------------------------------------------------- */

  var FC_ORDER = { Behind: 0, Stalled: 1, 'Not started': 2, 'At risk': 3, 'On track': 4, Done: 5 };
  var FC_BADGE = { Behind: 'b-bad', Stalled: 'b-bad', 'Not started': 'b-warn', 'At risk': 'b-warn', 'On track': 'b-good', Done: 'b-mute' };

  function ymdNum(s) { var p = String(s).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000; }
  function numYmd(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
  function fcDefaultRun() { var m = new Date().getMonth(); return m >= 9 || m === 0 ? 'Fall' : 'AY'; }
  // Fall pickups aim to finish by Dec 22; year-long pickups by May 15. A Super Admin can change it, and it is remembered on this browser.
  function fcTarget(run, today) {
    var saved = null;
    try { saved = localStorage.getItem('pangia_fc_target_' + run); } catch (e) { /* private mode */ }
    if (saved && /^\d{4}-\d{2}-\d{2}$/.test(saved)) return saved;
    var y = +today.slice(0, 4), m = +today.slice(5, 7);
    return run === 'Fall' ? (m <= 2 ? y - 1 : y) + '-12-22' : (m >= 7 ? y + 1 : y) + '-05-15';
  }

  // Pace is pickups per calendar day over the last 14 days (or since the first pickup, if that is sooner).
  function fcCalc(rows, today, target) {
    var t = ymdNum(today), total = rows.length, first = '', last = '', collected = 0, recent = 0, week = 0;
    rows.forEach(function (r) {
      if (!fcDone(r)) return;
      collected++;
      if (!r.d) return;
      if (!first || r.d < first) first = r.d;
      if (r.d > last) last = r.d;
    });
    var span = first ? Math.max(1, Math.min(14, t - ymdNum(first) + 1)) : 14;
    rows.forEach(function (r) { if (fcDone(r) && r.d) { var d = ymdNum(r.d); if (d > t - span && d <= t) recent++; if (d > t - 7 && d <= t) week++; } });
    var pending = total - collected, rate = recent / span, left = ymdNum(target) - t;
    var needed = pending ? (left >= 0 ? pending / Math.max(1, left) : null) : 0; // on the target day itself, all of it
    var predicted = !pending ? last : rate > 0 ? numYmd(t + Math.ceil(pending / rate)) : null;
    var late = predicted ? ymdNum(predicted) - ymdNum(target) : null;
    var st;
    if (!pending) st = 'Done';
    else if (!collected) st = left <= 7 ? 'Behind' : 'Not started';
    else if (last && t - ymdNum(last) > 7) st = 'Stalled';
    else if (late > 0 || left <= 0) st = 'Behind';
    else if (late > -3 || (needed && rate < needed)) st = 'At risk';
    else st = 'On track';
    return { total: total, collected: collected, pending: pending, rate: rate, week: week, needed: needed, predicted: predicted, late: late, left: left, state: st,
      first: first, last: last, pct: total ? Math.round(collected / total * 100) : 0 };
  }

  function fcDone(r) { return r.st === 'Collected'; }
  function fcPace(n) { return n == null ? '' : n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10); }
  // "4.2 a day", or "3 a week" when it's slower than one a day.
  function fcRate(n) { return n == null ? '' : !n ? '0' : n >= 1 ? fcPace(n) + ' a day' : n * 7 >= 0.1 ? fcPace(n * 7) + ' a week' : 'under 1 a week'; }
  function fcDay(d) { return esc(fmtYmd(d, { month: 'short', day: 'numeric' })); }
  function fcKey(v) { return String(v || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function fcSort(a, b) { return String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' }); }
  function fcGroup(rows, key) {
    var out = {};
    rows.forEach(function (r) { var k = fcKey(r[key]); (out[k] = out[k] || { key: k, name: r[key] || (key === 'h' ? 'No hall' : 'No room'), rows: [] }).rows.push(r); });
    return Object.keys(out).map(function (k) { return out[k]; }).sort(function (a, b) { return fcSort(a.name, b.name); });
  }
  function fcFilters() { return state.fcF = state.fcF || { run: fcDefaultRun(), s: '', h: null, r: null, p: '' }; }
  function fcSchool(id) { return (state.fc.schools[id] || {}).name || 'School not matched'; }
  function fcTargetFor(id) {
    var mo = fcFilters().run !== 'Fall' && id && state.fc.schools[id] && state.fc.schools[id].moveOut;
    return mo || fcTarget(fcFilters().run, state.fc.today);
  }
  function fcInRun(r) { return fcFilters().run === 'Fall' ? r.run === 'Fall' : ['Fall', 'Summer'].indexOf(r.run) === -1; }
  function fcInPlace(r) { var f = fcFilters(); return (!f.s || r.s === f.s) && (f.h === null || fcKey(r.h) === f.h) && (f.r === null || fcKey(r.r) === f.r); }

  function loadForecast(quiet) {
    return PangiaDB.seasonRows(dbAppNames()).then(function (f) {
      state.fcAt = Date.now();
      var sig = JSON.stringify(f);
      if (quiet && sig === state.fcSig) { var u = $('#fc-updated'); if (u) u.textContent = fcUpdated(); return; }
      state.fcSig = sig; state.fc = f;
      // Don't redraw under someone who is typing or choosing; the next refresh catches up.
      var act = document.activeElement;
      if (quiet && act && act.closest && act.closest('#season-body') && /^(INPUT|SELECT)$/.test(act.tagName)) { state.fcSig = ''; return; }
      paintForecast();
    }, function (err) {
      if (quiet) return;
      var b = $('#season-body'); if (b) b.innerHTML = '<div class="empty">' + esc(err.message) + '</div>';
    });
  }
  function fcUpdated() { return 'Checked ' + relTime(new Date(state.fcAt).toISOString()) + (state.fc && state.fc.syncedAt ? ' · last log change copied ' + relTime(state.fc.syncedAt) : ''); }

  // Goes to a school, hall or room. Clears what no longer applies.
  function fcGo(s, h, r) {
    var f = fcFilters();
    f.s = s || ''; f.h = h == null ? null : h; f.r = r == null ? null : r;
    if (state.tf) { delete state.tf['fc-pick']; delete state.tf['fc-task']; delete state.tf['fc-group']; }
    paintForecast();
    var b = $('#season-body');
    if (b && b.getBoundingClientRect().top < 0) window.scrollTo(0, b.getBoundingClientRect().top + window.scrollY - 80);
  }

  // Burn-up: pickups so far, the projected line to the finish, and the target date.
  function fcChart(rows, all, target, today) {
    var total = all.total;
    if (!total) return '';
    var byDay = {}, dated = 0;
    rows.forEach(function (r) { if (fcDone(r) && r.d) { byDay[r.d] = (byDay[r.d] || 0) + 1; dated++; } });
    var tNum = ymdNum(today), tgt = ymdNum(target);
    var start = all.first ? Math.min(ymdNum(all.first), tNum - 14) : tNum - 21;
    var endPred = all.predicted ? ymdNum(all.predicted) : tNum + 30;
    var end = Math.min(start + 150, Math.max(tgt, endPred, tNum) + 3);
    var W = 760, H = 230, L = 44, R = 16, T = 22, B = 30;
    var x = function (d) { return L + (d - start) / Math.max(1, end - start) * (W - L - R); };
    var y = function (v) { return T + (1 - v / total) * (H - T - B); };
    var cum = all.collected - dated, pts = ['M' + x(start).toFixed(1) + ',' + y(cum).toFixed(1)];
    for (var d = start; d <= tNum; d++) { cum += byDay[numYmd(d)] || 0; pts.push('L' + x(d).toFixed(1) + ',' + y(cum).toFixed(1)); }
    var area = pts.join(' ') + ' L' + x(tNum).toFixed(1) + ',' + y(0) + ' L' + x(start).toFixed(1) + ',' + y(0) + ' Z';
    var pe = Math.min(endPred, end);
    var proj = all.pending && all.predicted ? '<path d="M' + x(tNum).toFixed(1) + ',' + y(all.collected).toFixed(1) + ' L' + x(pe).toFixed(1) + ',' + y(Math.min(total, all.collected + all.rate * (pe - tNum))).toFixed(1) + '" class="fc-proj"/>' : '';
    var ticks = '', step = Math.max(7, Math.ceil((end - start) / 49) * 7);
    for (var k = start; k <= end; k += step) ticks += '<text x="' + x(k).toFixed(1) + '" y="' + (H - 8) + '" class="fc-tick" text-anchor="middle">' + fcDay(numYmd(k)) + '</text>';
    var yv = [0, Math.round(total / 2), total].filter(function (v, i, a) { return a.indexOf(v) === i; });
    var yt = yv.map(function (v) { return '<text x="' + (L - 8) + '" y="' + (y(v) + 4).toFixed(1) + '" class="fc-tick" text-anchor="end">' + fmtNum(v) + '</text><line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" class="fc-grid"/>'; }).join('');
    return '<svg class="fc-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Picked up so far: ' + all.collected + ' of ' + total + '. ' + (all.predicted ? 'Predicted finish ' + esc(fmtYmd(all.predicted)) : 'No finish date yet') + '. Target ' + esc(fmtYmd(target)) + '.">' +
      yt + ticks + '<path d="' + area + '" class="fc-area"/><path d="' + pts.join(' ') + '" class="fc-line"/>' + proj +
      (tgt >= start && tgt <= end ? '<line x1="' + x(tgt).toFixed(1) + '" x2="' + x(tgt).toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '" class="fc-target"/><text x="' + (x(tgt) - 6).toFixed(1) + '" y="' + (T + 12) + '" class="fc-label" text-anchor="end">Target</text>' : '') +
      '<circle cx="' + x(tNum).toFixed(1) + '" cy="' + y(all.collected).toFixed(1) + '" r="5" class="fc-now"/>' +
      (all.predicted && all.pending && endPred <= end ? '<circle cx="' + x(endPred).toFixed(1) + '" cy="' + y(total).toFixed(1) + '" r="4" class="fc-end"/><text x="' + (x(endPred) - 8).toFixed(1) + '" y="' + (y(total) - 9).toFixed(1) + '" class="fc-label" text-anchor="end">Finish ' + fcDay(all.predicted) + '</text>' : '') +
      '</svg><div class="fc-legend small muted"><span><i></i>Picked up</span>' + (proj ? '<span><i class="l-proj"></i>At today\'s pace</span>' : '') + '<span><i class="l-target"></i>Target</span></div>';
  }

  // The filters at the top. Everything below follows them.
  function fcBar() {
    var f = fcFilters(), fc = state.fc;
    var waiting = {};
    fc.pickups.filter(fcInRun).forEach(function (r) { if (!fcDone(r)) waiting[r.s] = (waiting[r.s] || 0) + 1; });
    var ids = Object.keys(fc.schools).sort(function (a, b) { return fcSort(fcSchool(a), fcSchool(b)); });
    var halls = f.s ? fcGroup(fc.pickups.filter(function (r) { return r.s === f.s && fcInRun(r); }).concat(fc.tasks.filter(function (t) { return t.s === f.s && fcOpen(t); })), 'h') : [];
    var rooms = f.h !== null ? fcGroup(fc.pickups.filter(fcInRun).concat(fc.tasks.filter(fcOpen)).filter(function (r) { return r.s === f.s && fcKey(r.h) === f.h; }), 'r') : [];
    var items = {};
    fc.pickups.filter(fcInRun).forEach(function (r) { if (r.p && (!f.s || r.s === f.s)) items[r.p] = 1; });
    if (f.p) items[f.p] = 1;
    var opt = function (v, label, on) { return '<option value="' + esc(v) + '"' + (on ? ' selected' : '') + '>' + esc(label) + '</option>'; };
    var sel = function (id, label, body, off) { return '<div class="field"><label for="' + id + '">' + label + '</label><select id="' + id + '" class="fc-sel"' + (off ? ' disabled' : '') + '>' + body + '</select></div>'; };
    var any = f.s || f.p;
    return '<section class="card fc-bar" aria-label="Filters"><div class="segbar" role="group" aria-label="Which pickups">' + [['Fall', 'Fall pickups'], ['AY', 'Year-long pickups']].map(function (x) {
        return '<button type="button" class="seg" data-action="fc-run" data-run="' + x[0] + '" aria-pressed="' + (f.run === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<div class="fc-fields">' +
      sel('fc-s', 'School', opt('', 'All schools', !f.s) + ids.map(function (id) { return opt(id, fcSchool(id) + (waiting[id] ? ' (' + waiting[id] + ' waiting)' : ''), id === f.s); }).join('')) +
      sel('fc-h', 'Hall', f.s ? opt('*', 'All halls', f.h === null) + halls.map(function (g) { return opt(g.key, g.name, g.key === f.h); }).join('') : opt('*', 'Pick a school first', true), !f.s) +
      sel('fc-r', 'Room', f.h !== null ? opt('*', 'All rooms', f.r === null) + rooms.map(function (g) { return opt(g.key, g.name, g.key === f.r); }).join('') : opt('*', 'Pick a hall first', true), f.h === null) +
      sel('fc-p', 'Item', opt('', 'All items', !f.p) + Object.keys(items).sort(fcSort).map(function (p) { return opt(p, p, p === f.p); }).join('')) +
      '<div class="field"><label for="fc-target">Target date</label><input type="date" id="fc-target" value="' + esc(fcTarget(f.run, fc.today)) + '"></div>' +
      (any ? '<button type="button" class="btn" data-action="fc-clear">Clear filters</button>' : '') + '</div>' +
      '<div class="fc-foot"><nav class="fc-crumbs" aria-label="Where you are">' + fcCrumbs() + '</nav><span class="small muted" id="fc-updated">' + esc(fcUpdated()) + '</span></div></section>';
  }
  function fcName(rows, key, val) { var hit = rows.filter(function (r) { return fcKey(r[key]) === val; })[0]; return (hit && hit[key]) || (key === 'h' ? 'No hall' : 'No room'); }
  function fcCrumbs() {
    var f = fcFilters(), all = state.fc.pickups.concat(state.fc.tasks).filter(function (r) { return r.s === f.s; });
    var parts = [['All schools', '', null, null]];
    if (f.s) parts.push([fcSchool(f.s), f.s, null, null]);
    if (f.h !== null) parts.push([fcName(all, 'h', f.h), f.s, f.h, null]);
    if (f.r !== null) parts.push(['Room ' + fcName(all, 'r', f.r), f.s, f.h, f.r]);
    return parts.map(function (p, i) {
      return i === parts.length - 1 ? '<b aria-current="page">' + esc(p[0]) + '</b>'
        : '<button type="button" data-action="fc-go" data-s="' + esc(p[1]) + '"' + (p[2] !== null ? ' data-h="' + esc(p[2]) + '"' : '') + '>' + esc(p[0]) + '</button>' + icon('chev', 13, 2);
    }).join('');
  }

  // Schools, then halls, then rooms: whichever is one step below the current view.
  function fcBreakdown(rows) {
    var f = fcFilters(), today = state.fc.today;
    if (!rows.length || f.r !== null) return '';
    var bar = function (c) { return '<div class="sprog"><i class="' + (c.state === 'Behind' || c.state === 'Stalled' ? 'bad' : c.state === 'Done' || c.state === 'On track' ? 'good' : '') + '" style="width:' + c.pct + '%"></i></div><span class="small muted">' + fmtNum(c.collected) + ' of ' + fmtNum(c.total) + '</span>'; };
    var last = function (c) { return c.last ? fcDay(c.last) : '<span class="muted">None yet</span>'; };
    var worst = function (a, b) { return (FC_ORDER[a.c.state] - FC_ORDER[b.c.state]) || (b.c.pending - a.c.pending) || fcSort(a.name, b.name); };
    if (!f.s) {
      var by = {};
      rows.forEach(function (r) { (by[r.s] = by[r.s] || []).push(r); });
      var list = Object.keys(by).map(function (id) { return { id: id, name: fcSchool(id), c: fcCalc(by[id], today, fcTargetFor(id)), halls: fcGroup(by[id].filter(function (r) { return !fcDone(r); }), 'h').length }; }).sort(worst);
      return '<section class="tablecard" aria-labelledby="fc-g-h"><div class="card-head fc-th"><h2 id="fc-g-h">Schools</h2><span class="hint">Most behind first. Click a school to see its halls.</span></div>' +
        '<div class="scroll"><table data-tf="fc-group" data-tf-cols="Status,Campus Manager@cm"><thead><tr><th>School</th><th>Status</th><th style="width:20%">Progress</th><th class="num">Waiting</th><th>Pace</th><th>Needed</th><th>Predicted finish</th><th>Last pickup</th></tr></thead><tbody>' +
        list.map(function (g) {
          var c = g.c, cms = (state.fc.schools[g.id] || {}).cms || '';
          var fin = c.state === 'Done' ? '<span class="muted">' + (c.last ? 'Finished ' + fcDay(c.last) : 'Finished') + '</span>' : c.predicted ? fcDay(c.predicted) + (c.late > 0 ? ' <span class="fc-bad small">' + c.late + 'd late</span>' : c.late < 0 ? ' <span class="fc-good small">' + (-c.late) + 'd early</span>' : '') : '<span class="muted">No recent pickups</span>';
          return '<tr class="clickrow" data-action="fc-go" data-s="' + esc(g.id) + '" tabindex="0" data-f-cm="' + esc(cms ? cms.split(', ').join('|') : 'No Campus Manager') + '"><td><b>' + esc(g.name) + '</b><div class="small muted">' + esc(cms || 'No Campus Manager') + '</div></td>' +
            '<td><span class="badge sm ' + FC_BADGE[c.state] + '">' + c.state + '</span></td><td>' + bar(c) + '</td>' +
            '<td class="num"><b>' + fmtNum(c.pending) + '</b>' + (c.pending ? '<div class="small muted">' + g.halls + (g.halls === 1 ? ' hall' : ' halls') + '</div>' : '') + '</td>' +
            '<td class="small" style="white-space:nowrap">' + (c.pending ? fcRate(c.rate) : '') + '</td><td class="small" style="white-space:nowrap">' + (!c.pending ? '' : c.needed == null ? '<span class="fc-bad">Target passed</span>' : fcRate(c.needed)) + '</td>' +
            '<td class="small" style="white-space:nowrap">' + fin + '</td><td class="small" style="white-space:nowrap">' + last(c) + '</td></tr>';
        }).join('') + '</tbody></table></div><div class="tfoot"><span>Pace is pickups over the last 14 days. Needed is what it takes to finish by the target. From the Collection Logs.</span></div></section>';
    }
    var tg = fcTargetFor(f.s);
    if (f.h === null) {
      var halls = fcGroup(rows, 'h').map(function (g) { g.c = fcCalc(g.rows, today, tg); return g; }).sort(worst);
      return '<section class="tablecard" aria-labelledby="fc-g-h"><div class="card-head fc-th"><h2 id="fc-g-h">Halls</h2><span class="hint">Most behind first. Click a hall to see its rooms.</span></div>' +
        '<div class="scroll"><table data-tf="fc-group" data-tf-cols="Status"><thead><tr><th>Hall</th><th>Status</th><th style="width:28%">Progress</th><th class="num">Waiting</th><th class="num">Rooms left</th><th>Last pickup</th></tr></thead><tbody>' +
        halls.map(function (g) {
          var rl = fcGroup(g.rows.filter(function (r) { return !fcDone(r); }), 'r').length, ra = fcGroup(g.rows, 'r').length;
          return '<tr class="clickrow" data-action="fc-go" data-s="' + esc(f.s) + '" data-h="' + esc(g.key) + '" tabindex="0"><td><b>' + esc(g.name) + '</b></td><td><span class="badge sm ' + FC_BADGE[g.c.state] + '">' + g.c.state + '</span></td><td>' + bar(g.c) + '</td>' +
            '<td class="num"><b>' + fmtNum(g.c.pending) + '</b></td><td class="num">' + rl + ' of ' + ra + '</td><td class="small">' + last(g.c) + '</td></tr>';
        }).join('') + '</tbody></table></div></section>';
    }
    var rms = fcGroup(rows, 'r').map(function (g) { g.left = g.rows.filter(function (r) { return !fcDone(r); }).length; return g; });
    var open = rms.filter(function (g) { return g.left; }).length;
    return '<section class="card" aria-labelledby="fc-g-h"><div class="card-head"><h2 id="fc-g-h">Rooms</h2><span class="hint">' + (open ? open + ' of ' + rms.length + ' still waiting. Click a room for its items.' : 'All ' + rms.length + ' done') + '</span></div><div class="fc-rooms">' +
      rms.map(function (g) {
        return '<button type="button" class="fc-room ' + (!g.left ? 'done' : g.left < g.rows.length ? 'part' : '') + '" data-action="fc-go" data-s="' + esc(f.s) + '" data-h="' + esc(f.h) + '" data-r="' + esc(g.key) + '"><b>' + esc(g.name) + '</b><span>' + (g.left ? g.left + ' waiting' : 'Done') + '</span></button>';
      }).join('') + '</div></section>';
  }

  function fcOpen(t) { return !t.st || t.st === 'Pending'; }

  // Every pickup, or every open CM task, in the current view.
  function fcDetail(rows, tasks) {
    var f = fcFilters(), tab = state.fcTab || 'pick', today = state.fc.today;
    var open = tasks.filter(fcOpen).sort(function (a, b) { return String(a.a0 || '9').localeCompare(String(b.a0 || '9')); });
    var sorted = rows.slice().sort(function (a, b) { return (fcDone(a) - fcDone(b)) || (fcDone(a) ? String(b.d).localeCompare(String(a.d)) : 0) || fcSort(fcSchool(a.s), fcSchool(b.s)) || fcSort(a.h, b.h) || fcSort(a.r, b.r); });
    var place = function (r) { return (f.s ? '' : '<td>' + esc(fcSchool(r.s)) + '</td>') + '<td>' + esc(r.h || '') + '</td><td>' + esc(r.r || '') + '</td>'; };
    var ph = (f.s ? '' : '<th>School</th>') + '<th>Hall</th><th>Room</th>';
    var seg = '<div class="segbar" role="group" aria-label="Details">' + [['pick', 'Pickups', rows.length], ['task', 'Open CM tasks', open.length]].map(function (x) {
      return '<button type="button" class="seg" data-action="fc-tab" data-tab="' + x[0] + '" aria-pressed="' + (tab === x[0]) + '">' + x[1] + '<span>' + fmtNum(x[2]) + '</span></button>'; }).join('') + '</div>';
    var body;
    if (tab === 'task') {
      body = open.length ? '<div class="scroll fc-tall"><table data-tf="fc-task" data-tf-cols="School,Hall,Waiting@age"><thead><tr>' + ph + '<th>Task</th><th>Added</th><th>Waiting</th></tr></thead><tbody>' + open.map(function (t) {
        var age = t.a0 ? ymdNum(today) - ymdNum(t.a0) : null;
        return '<tr data-f-age="' + (age == null ? 'No date' : age > 14 ? 'Over 2 weeks' : age > 7 ? '1 to 2 weeks' : 'Up to a week') + '">' + place(t) + '<td>' + esc(t.a) + '</td><td class="small" style="white-space:nowrap">' + (t.a0 ? fcDay(t.a0) : '') + '</td><td>' + (age == null ? '' : '<span class="badge sm ' + (age > 14 ? 'b-bad' : age > 7 ? 'b-warn' : 'b-good') + '">' + age + (age === 1 ? ' day' : ' days') + '</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="empty">No open Campus Manager tasks here.</div>';
    } else {
      body = sorted.length ? '<div class="scroll fc-tall"><table data-tf="fc-pick" data-tf-cols="School,Hall,Item,Status,Collected by"><thead><tr>' + ph + '<th>Item</th><th>Status</th><th>Collected by</th><th>When</th></tr></thead><tbody>' + sorted.map(function (r) {
        var tm = r.t && r.t.slice(0, 10) === r.d ? (r.x ? ', ' : ', about ') + fcClock(+r.t.slice(11, 13) * 60 + +r.t.slice(14, 16)) : '';
        return '<tr>' + place(r) + '<td>' + esc(r.p) + '</td><td><span class="badge sm ' + (fcDone(r) ? 'b-good' : 'b-warn') + '">' + (fcDone(r) ? 'Collected' : esc(r.st && r.st !== 'Pending' ? r.st : 'Waiting')) + '</span></td><td>' + (fcDone(r) ? esc(r.by || 'Not recorded') : '') + '</td><td class="small" style="white-space:nowrap">' + (fcDone(r) ? (r.d ? fcDay(r.d) + tm : '<span class="muted">No date</span>') : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="empty">No pickups here for this run.</div>';
    }
    return '<section class="tablecard" aria-label="Details"><div class="card-head fc-th">' + seg + '</div>' + body + '</section>';
  }

  function fcClock(min) { if (min == null) return ''; min = Math.round(min); var h = Math.floor(min / 60), m = min % 60; return (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? ' am' : ' pm'); }

  // Hour by hour, from pickup times. Shown once there are enough timed pickups to mean something.
  function fcRhythm(rows) {
    var timed = rows.filter(function (r) { return fcDone(r) && r.t; }).sort(function (a, b) { return a.t < b.t ? -1 : 1; });
    var head = '<section class="card"><div class="card-head"><h2>Pickup day, hour by hour</h2><span class="hint">Eastern time</span></div>';
    if (timed.length < 5) {
      return head + '<div class="fc-wait"><b>Collecting pickup times' + (timed.length ? ': ' + timed.length + ' so far' : '') + '.</b> Each pickup marked Collected gets a time: the exact minute in Pangia, or within about 7 minutes from the Sheet or the Collections app. This fills in after 5 timed pickups in this view.</div></section>';
    }
    var hrs = {}, who = {}, top = 1, lo = 7, hi = 21, busy = null;
    timed.forEach(function (r) {
      var h = +r.t.slice(11, 13), min = h * 60 + +r.t.slice(14, 16), d = r.t.slice(0, 10), n = r.by || 'Not recorded';
      hrs[h] = (hrs[h] || 0) + 1; top = Math.max(top, hrs[h]); lo = Math.min(lo, h); hi = Math.max(hi, h);
      var p = who[n] = who[n] || { name: n, n: 0, days: {} };
      p.n++; (p.days[d] = p.days[d] || []).push(min);
    });
    Object.keys(hrs).forEach(function (h) { if (busy === null || hrs[h] > hrs[busy]) busy = +h; });
    var lab = function (h) { return (h % 12 || 12) + (h < 12 ? 'am' : 'pm'); };
    var bars = '';
    for (var h = lo; h <= hi; h++) bars += '<div class="sbar" title="' + lab(h) + ': ' + (hrs[h] || 0) + '"><i style="height:' + Math.max(2, Math.round((hrs[h] || 0) / top * 110)) + 'px' + (busy === h ? ';background:var(--good, #2E8B3E)' : '') + '"></i><span>' + (h % 2 ? '&nbsp;' : lab(h)) + '</span></div>';
    var avg = function (a) { return a.length ? a.reduce(function (x, y2) { return x + y2; }, 0) / a.length : null; };
    var people = Object.keys(who).map(function (k) {
      var p = who[k], ds = Object.keys(p.days).map(function (d) { return p.days[d]; }), gaps = [], span = 0, n = 0;
      ds.forEach(function (m) { for (var i = 1; i < m.length; i++) if (m[i] > m[i - 1] && m[i] - m[i - 1] <= 90) gaps.push(m[i] - m[i - 1]); if (m[m.length - 1] > m[0]) { span += (m[m.length - 1] - m[0]) / 60; n += m.length; } });
      return { name: p.name, n: p.n, days: ds.length, start: avg(ds.map(function (m) { return m[0]; })), end: avg(ds.map(function (m) { return m[m.length - 1]; })), gap: avg(gaps), perHour: span ? n / span : null };
    }).filter(function (p) { return p.n >= 2; }).sort(function (a, b) { return b.n - a.n; });
    var none = '<span class="muted">Not yet</span>';
    return head + '<p class="fc-sub">Most pickups happen around <b>' + lab(busy) + '</b>. ' + fmtNum(timed.length) + ' timed pickups since ' + fcDay(timed[0].t.slice(0, 10)) + '.</p>' +
      '<div class="sbars" style="grid-template-columns:repeat(' + (hi - lo + 1) + ', minmax(0, 1fr))">' + bars + '</div>' +
      (people.length ? '<div class="scroll" style="margin-top:18px"><table><thead><tr><th>Person</th><th class="num">Timed</th><th>Starts</th><th>Finishes</th><th class="num">Minutes between</th><th class="num">An hour</th></tr></thead><tbody>' + people.map(function (p) {
        return '<tr><td><b>' + esc(p.name) + '</b><div class="small muted">' + p.days + (p.days === 1 ? ' day' : ' days') + '</div></td><td class="num">' + p.n + '</td><td>' + fcClock(p.start) + '</td><td>' + fcClock(p.end) + '</td><td class="num">' + (p.gap != null ? fcPace(p.gap) : none) + '</td><td class="num">' + (p.perHour != null ? fcPace(p.perHour) : none) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="small muted" style="margin-top:8px">Gaps over 90 minutes are left out, so breaks don\'t skew the averages.</p>' : '') + '</section>';
  }

  function fcTeam(rows) {
    var today = ymdNum(state.fc.today), people = {}, dayTot = {};
    rows.forEach(function (r) {
      if (!fcDone(r) || !r.d) return;
      var n = r.by || 'Not recorded', p = people[n] = people[n] || { name: n, n: 0, days: {}, week: 0, last: '', schools: {} };
      p.n++; p.days[r.d] = (p.days[r.d] || 0) + 1; p.schools[r.s] = 1; dayTot[r.d] = (dayTot[r.d] || 0) + 1;
      if (ymdNum(r.d) > today - 7) p.week++;
      if (r.d > p.last) p.last = r.d;
    });
    var list = Object.keys(people).map(function (k) { return people[k]; }).sort(function (a, b) { return b.n - a.n; });
    var bars = [], max = 1, sum7 = 0;
    for (var i = 20; i >= 0; i--) { var dk = numYmd(today - i), n = dayTot[dk] || 0; max = Math.max(max, n); bars.push([dk, n]); if (i < 7) sum7 += n; }
    var best = Object.keys(dayTot).sort(function (a, b) { return dayTot[b] - dayTot[a]; })[0];
    return '<div class="grid-2"><section class="card"><div class="card-head"><h2>Pickups a day</h2><span class="hint">Last 3 weeks</span></div><div class="sbars">' +
      bars.map(function (x) { return '<div class="sbar" title="' + esc(fmtYmd(x[0])) + ': ' + x[1] + '"><i style="height:' + Math.max(2, Math.round(x[1] / max * 110)) + 'px"></i><span>' + esc(fmtYmd(x[0], { day: 'numeric' })) + '</span></div>'; }).join('') + '</div>' +
      '<p class="small muted" style="margin-top:12px">' + sum7 + ' in the last 7 days.' + (best ? ' Best day so far: <b>' + fcDay(best) + '</b>, with ' + dayTot[best] + '.' : '') + '</p></section>' +
      '<section class="card"><div class="card-head"><h2>Team pace</h2><span class="hint">Who is picking up</span></div>' + (list.length ? '<ol class="fc-people">' + list.map(function (p) {
        var ds = Object.keys(p.days), ns = Object.keys(p.schools).length;
        return '<li><span class="avatar">' + esc(initials(p.name)) + '</span><div class="fc-p-main"><b>' + esc(p.name) + '</b><div class="small muted">' + ds.length + (ds.length === 1 ? ' day' : ' days') + ' out, ' + fcPace(p.n / ds.length) + ' a day on average, best ' + Math.max.apply(null, ds.map(function (d) { return p.days[d]; })) + (fcFilters().s ? '' : ' · ' + ns + (ns === 1 ? ' school' : ' schools')) + '</div>' +
          '<span class="act-bar-track"><i style="width:' + Math.max(3, Math.round(p.n / list[0].n * 100)) + '%"></i></span></div><div class="fc-p-n"><b>' + fmtNum(p.n) + '</b><span class="small muted">' + (p.week ? p.week + ' this week' : 'last ' + fcDay(p.last)) + '</span></div></li>';
      }).join('') + '</ol>' : '<div class="empty">No pickups recorded here yet.</div>') + '</section></div>';
  }

  function fcTasks(tasks) {
    var today = ymdNum(state.fc.today), f = fcFilters();
    var open = tasks.filter(fcOpen), took = [], done7 = 0, add7 = 0, who = {}, groups = {};
    tasks.forEach(function (t) {
      if (t.a0 && ymdNum(t.a0) > today - 7) add7++;
      if (t.st !== 'Completed' || !t.d || ymdNum(t.d) < today - 90) return;
      if (ymdNum(t.d) > today - 7) done7++;
      var n = t.by || 'Not recorded', p = who[n] = who[n] || { name: n, n: 0, took: [] };
      p.n++;
      if (t.a0 && t.d >= t.a0) { var k = ymdNum(t.d) - ymdNum(t.a0); took.push(k); p.took.push(k); }
    });
    open.forEach(function (t) {
      var k = !f.s ? t.s : f.h === null ? fcKey(t.h) : fcKey(t.r);
      var g = groups[k] = groups[k] || { k: k, name: !f.s ? fcSchool(t.s) : f.h === null ? t.h || 'No hall' : 'Room ' + (t.r || 'not set'), n: 0, over: 0, old: 0 };
      var age = t.a0 ? today - ymdNum(t.a0) : 0; g.n++; if (age > 7) g.over++; g.old = Math.max(g.old, age);
    });
    took.sort(function (a, b) { return a - b; });
    var med = took.length ? (took[Math.floor((took.length - 1) / 2)] + took[Math.ceil((took.length - 1) / 2)]) / 2 : null;
    var days = function (n) { return fcPace(n) + (n === 1 ? ' day' : ' days'); };
    var gl = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return b.over - a.over || b.old - a.old; }).slice(0, 8);
    var pl = Object.keys(who).map(function (k) { return who[k]; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 8);
    var keep = done7 >= add7;
    return '<section class="card"><div class="card-head"><h2>Campus Manager tasks</h2><span class="hint">From the CM Logs</span></div>' +
      '<div class="act-mini"><div><b>' + fmtNum(open.length) + '</b><span>Open now</span></div><div><b>' + (med == null ? 'None yet' : days(med)) + '</b><span>Typical time to finish</span></div>' +
      '<div><b>' + done7 + ' done</b><span>' + add7 + ' added this week</span></div><div><b class="' + (keep ? 'fc-good' : 'fc-bad') + '">' + (keep ? 'Keeping up' : 'Falling behind') + '</b><span>' + (keep ? 'Finishing at least as many as added' : 'More added than finished') + '</span></div></div>' +
      '<div class="grid-2" style="gap:20px"><div><h3 class="act-sub">Waiting longest</h3>' + (gl.length ? '<ul class="act-quiet fc-wl">' + gl.map(function (g) {
        return '<li><div><b>' + esc(g.name) + '</b><div class="small muted">' + g.n + ' open' + (g.over ? ', ' + g.over + ' over a week' : '') + '</div></div><span class="badge sm ' + (g.old > 14 ? 'b-bad' : g.old > 7 ? 'b-warn' : 'b-good') + '">Oldest ' + g.old + 'd</span></li>';
      }).join('') + '</ul>' : '<div class="empty">No open tasks here.</div>') + '</div><div><h3 class="act-sub">Who finishes them (last 90 days)</h3>' + (pl.length ? '<ol class="act-bars">' + pl.map(function (p) {
        return '<li><span class="act-bar-name">' + esc(p.name) + '</span><span class="act-bar-track"><i style="width:' + Math.max(3, Math.round(p.n / pl[0].n * 100)) + '%"></i></span><span class="act-bar-n">' + fmtNum(p.n) + '<small>' + (p.took.length ? days(p.took.reduce(function (a, b) { return a + b; }, 0) / p.took.length) + ' each' : '') + '</small></span></li>';
      }).join('') + '</ol>' : '<div class="empty">Nothing finished in the last 90 days.</div>') + '</div></div></section>';
  }

  function paintForecast() {
    var b = $('#season-body'), fc = state.fc;
    if (!b || !fc || parseRoute().name !== 'season' || state.seasonMode !== 'forecast') return;
    var f = fcFilters();
    var tasks = fc.tasks.filter(fcInPlace);
    var rows = fc.pickups.filter(function (r) { return fcInRun(r) && fcInPlace(r) && (!f.p || r.p === f.p); });
    var target = fcTargetFor(f.s), all = fcCalc(rows, fc.today, target);
    var what = (f.p ? f.p + ' ' : '') + (f.run === 'Fall' ? 'fall pickups' : 'year-long pickups');
    var head;
    if (!all.total) head = 'No ' + esc(what) + ' are on the Collection Log here.';
    else if (!all.pending) head = all.total === 1 ? 'The one pickup here is <span class="fc-good">done</span>.' : 'All ' + fmtNum(all.total) + ' ' + esc(what) + ' here are <span class="fc-good">done</span>.';
    else if (all.total === 1) head = 'The one pickup here is still waiting.';
    else if (!all.predicted) head = '<b>' + fmtNum(all.pending) + '</b> of ' + fmtNum(all.total) + ' ' + esc(what) + ' are still waiting. There\'s been no pickup in the last 14 days, so there\'s no finish date yet.';
    else head = '<b>' + fmtNum(all.pending) + '</b> of ' + fmtNum(all.total) + ' ' + esc(what) + ' are still waiting. At today\'s pace of <b>' + fcRate(all.rate) + '</b> they finish on <b>' + esc(fmtYmd(all.predicted, { weekday: 'short', month: 'short', day: 'numeric' })) + '</b>, ' +
      (all.late > 0 ? '<span class="fc-bad">' + all.late + (all.late === 1 ? ' day' : ' days') + ' after</span> the target.' : all.late < 0 ? '<span class="fc-good">' + (-all.late) + (all.late === -1 ? ' day' : ' days') + ' before</span> the target.' : 'right on the target.');
    var kpi = function (label, v, note) { return '<div class="kpi"><span class="label">' + label + '</span><span class="value">' + v + '</span><span class="small muted">' + note + '</span></div>'; };
    var places = !f.s ? null : f.h === null ? fcGroup(rows, 'h') : fcGroup(rows, 'r');
    var fourth;
    if (!f.s) {
      var by = {}; rows.forEach(function (r) { (by[r.s] = by[r.s] || []).push(r); });
      var st = Object.keys(by).map(function (id) { return fcCalc(by[id], fc.today, fcTargetFor(id)).state; });
      fourth = kpi('Schools behind', st.filter(function (x) { return x === 'Behind' || x === 'Stalled'; }).length, 'of ' + st.filter(function (x) { return x !== 'Done'; }).length + ' still going');
    } else {
      var left = places.filter(function (g) { return g.rows.some(function (r) { return !fcDone(r); }); }).length;
      fourth = kpi(f.h === null ? 'Halls left' : 'Rooms left', left, 'of ' + places.length);
    }
    var link = f.s ? '<a class="btn sm" href="' + schoolHref(fcSchool(f.s)) + '">Open school page</a>' : '';
    b.innerHTML = '<div class="stack">' + fcBar() +
      '<section class="card fc-hero"><div class="fc-hero-top"><p class="fc-head">' + head + '</p>' + (all.total ? '<span class="badge ' + FC_BADGE[all.state] + '">' + all.state + '</span>' : '') + link + '</div>' + (f.r === null ? fcChart(rows, all, target, fc.today) : '') + '</section>' +
      (all.total ? '<section class="kpis">' + kpi('Picked up', fmtNum(all.collected), all.pct + '% of ' + fmtNum(all.total)) +
        kpi('Pace', all.pending ? fcRate(all.rate).replace(/ (a day|a week)$/, '<small> $1</small>') : 'Done', !all.pending ? 'nothing left' : all.needed == null ? 'the target date has passed' : 'needs ' + fcRate(all.needed) + ' to finish on time') +
        kpi('Predicted finish', all.predicted ? fcDay(all.predicted) : '<span class="muted">Not yet</span>', 'target ' + fcDay(target) + (target !== fcTarget(f.run, fc.today) ? ', their move-out' : '')) + fourth + '</section>' : '') +
      fcBreakdown(rows) + fcDetail(rows, tasks) + (f.r === null ? fcTeam(rows) + fcTasks(tasks) + fcRhythm(rows) : '') +
      '<p class="small muted">Delivery day forecasts start once the Delivery Log is connected.</p></div>';
  }

  var seasonTimer = null;
  function startSeasonRefresh() {
    clearInterval(seasonTimer);
    state.seasonAt = Date.now();
    seasonTimer = setInterval(function () {
      if (parseRoute().name !== 'season') { clearInterval(seasonTimer); return; }
      if (document.hidden || state.modal) return;
      if (state.seasonMode === 'forecast') { if (Date.now() - (state.fcAt || 0) > 110000) loadForecast(true); return; }
      if (Date.now() - (state.seasonAt || 0) < 290000) return;
      state.seasonAt = Date.now();
      seasonApi().then(function (r) { state.season = r; paintSeason(); }).catch(function () { /* next time */ });
    }, 60 * 1000);
  }

  /* ---------------------------------------------------------------- */
  /* Restock planner (Inventory tab)                                  */
  /* ---------------------------------------------------------------- */

  function restockGrowth() { var g = 10; try { g = Number(localStorage.getItem('pangia_growth')); if (!isFinite(g) || localStorage.getItem('pangia_growth') == null) g = 10; } catch (e) { g = 10; } return g; }

  function restockRows() {
    var r = state.restock, g = restockGrowth() / 100, pf = state.rsProduct || 'All';
    return r.rows.filter(function (x) { return (pf === 'All' || x.productName === pf) && (!state.rsSchool || x.school === state.rsSchool); }).map(function (x) {
      var base = x.now;
      var forecast = Math.ceil(base * (1 + g));
      var onHand = (x.owned || 0) + (x.atSchool || 0) + (x.inStorage || 0);
      return Object.assign({}, x, { forecast: forecast, onHand: onHand, order: Math.max(0, forecast - onHand), noStock: !x.owned && x.atSchool == null && !x.inStorage });
    }).filter(function (x) { return !state.rsShort || x.order > 0; })
      .sort(function (a, b) { return b.order - a.order || a.school.localeCompare(b.school); });
  }

  function rsTip(x, w) {
    var rent = w === 'last' ? x.lastRent : x.nowRent, sold = w === 'last' ? x.lastSold : x.nowSold;
    return rent == null ? '' : ' title="Rented at the busiest point ' + fmtNum(rent) + ', sold ' + fmtNum(sold || 0) + '"';
  }

  function invRestock() {
    var r = state.restock;
    if (!r) {
      (useDb() ? PangiaDB.restock(dbAppNames(), (state.data && state.data.schools) || []) : api('restock')).then(function (d) { state.restock = d; paintInventory(); }).catch(function (err) { if (err.code !== 'auth_expired') toast(err.message, true); });
      return '<div class="skel" style="height:420px;margin-top:16px"></div>';
    }
    var rows = restockRows();
    var byProduct = {};
    rows.forEach(function (x) { byProduct[x.productName] = (byProduct[x.productName] || 0) + x.order; });
    var names = {}; r.rows.forEach(function (x) { names[x.productName] = true; });
    var pf = state.rsProduct || 'All';
    var totals = Object.keys(byProduct).filter(function (k) { return byProduct[k] > 0; }).sort(function (a, b) { return byProduct[b] - byProduct[a]; });
    return '<div class="row" style="justify-content:space-between;margin-top:16px;gap:12px"><div class="row" style="gap:12px">' +
      '<div class="field" style="width:150px"><label for="rs-growth">Growth %</label><input id="rs-growth" type="number" step="1" value="' + restockGrowth() + '"></div>' +
      '<div class="field" style="width:240px"><label for="rs-product">Product</label><select id="rs-product">' + ['All'].concat(Object.keys(names).sort()).map(function (n) { return '<option value="' + esc(n) + '"' + (n === pf ? ' selected' : '') + '>' + (n === 'All' ? 'All products' : esc(n)) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field" style="width:240px"><label for="rs-school">School</label><select id="rs-school"><option value="">All schools</option>' + Object.keys(r.rows.reduce(function (o, x) { o[x.school] = 1; return o; }, {})).sort().map(function (n) { return '<option value="' + esc(n) + '"' + (n === state.rsSchool ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select></div>' +
      '<label class="row" style="gap:8px;align-self:flex-end;padding-bottom:10px"><input type="checkbox" id="rs-short"' + (state.rsShort ? ' checked' : '') + '> Only schools that need units</label></div>' +
      '<button type="button" class="btn sm" data-action="export-restock" style="align-self:flex-end">' + icon('file', 14, 2) + 'Export purchase list</button></div>' +
      '<section class="card" style="gap:10px;margin:16px 0"><div class="card-head"><h2>Draft purchase list</h2><span class="small muted">Forecast for ' + esc(r.thisSeason.replace(/^(\d{4})-(\d{2})$/, function (m, a, b) { return (Number(a) + 1) + '-' + String(Number(b) + 1).padStart(2, '0'); })) + ' at +' + restockGrowth() + '%</span></div>' +
      (totals.length ? '<div class="row" style="gap:8px">' + totals.map(function (k) { return '<span class="chip">' + fmtNum(byProduct[k]) + ' ' + esc(k) + '</span>'; }).join('') + '</div>' : '<div class="empty">Nothing to order at this growth rate.</div>') + '</section>' +
      '<section class="tablecard" aria-label="Restock by school"><div class="scroll"><table><thead><tr><th>School</th><th>Product</th><th style="text-align:right">Last season</th><th style="text-align:right">This season</th><th style="text-align:right">Forecast</th><th style="text-align:right">On hand</th><th style="text-align:right">Suggested order</th></tr></thead><tbody>' +
      (rows.length ? rows.map(function (x) {
        return '<tr><td><a class="plain" href="' + schoolHref(x.school) + '"><b>' + esc(x.school) + '</b></a></td><td>' + esc(x.productName) + '</td>' +
          '<td style="text-align:right"' + rsTip(x, 'last') + '>' + fmtNum(x.last) + '</td><td style="text-align:right"' + rsTip(x, 'now') + '>' + fmtNum(x.now) + '</td><td style="text-align:right">' + fmtNum(x.forecast) + '</td>' +
          '<td style="text-align:right" title="Rental units the school already has ' + fmtNum(x.owned || 0) + ', free at the school ' + fmtNum(x.atSchool || 0) + ', in its storage ' + fmtNum(x.inStorage || 0) + '">' + (x.noStock ? '<span class="muted">No count</span>' : fmtNum(x.onHand)) + '</td>' +
          '<td style="text-align:right">' + (x.order ? '<b class="rs-need">' + fmtNum(x.order) + '</b>' : '<span class="muted">0</span>') + '</td></tr>';
      }).join('') : '<tr><td colspan="7"><div class="empty">No rental orders found for these seasons.</div></td></tr>') +
      '</tbody></table></div><div class="tfoot"><span>Seasons run March to February, so spring orders for the fall count toward that fall. Last season includes orders from the old website. Loft configurations are left out (a setup service, not units). Units needed = rentals out at the busiest point (year-long plus the larger of fall or spring) plus units sold. Forecast = this season plus ' + restockGrowth() + '% (last season, ' + esc(r.lastSeason) + ', is shown for comparison). On hand = rental units the school already has (they come back each year), plus free stock at the school and units in its storage. Suggested order = forecast minus on hand. Growth % is saved in this browser.</span></div></section>';
  }

  function exportRestockCsv() {
    var rows = [['School', 'Product', 'Last season', 'This season so far', 'Forecast', 'On hand', 'Suggested order']];
    restockRows().forEach(function (x) { rows.push([x.school, x.productName, x.last, x.now, x.forecast, x.noStock ? '' : x.onHand, x.order]); });
    downloadCsv('pangia-restock-plan-' + todayYmd() + '.csv', rows);
  }

  /* ---------------------------------------------------------------- */
  /* Onboarding checklist                                             */
  /* ---------------------------------------------------------------- */

  function onboardingCard(ob, schoolName) {
    if (!ob || !can('onboarding')) return '';
    if (!ob.started) {
      return '<section class="card" aria-labelledby="ob-h"><div class="card-head"><h2 id="ob-h">Onboarding</h2></div>' +
        '<p class="small muted" style="margin:0">New school? Track contract, website, operations and stock setup in one checklist.</p>' +
        '<button type="button" class="btn sm" style="align-self:flex-start" data-action="ob-start" data-school="' + esc(schoolName) + '">' + icon('clip', 16, 2) + 'Start onboarding checklist</button></section>';
    }
    var pct = Math.round(ob.done / ob.total * 100);
    var cols = ob.groups.map(function (g, gi) {
      var its = ob.items.filter(function (i) { return i.group === gi; });
      var d = its.filter(function (i) { return i.done; }).length;
      return '<div class="obcol"><div class="card-head"><span class="legend-title">' + esc(g) + '</span><span class="small ' + (d === its.length ? 'ob-ok' : 'muted') + '">' + d + ' of ' + its.length + '</span></div>' +
        its.map(function (i) {
          var meta = i.auto ? '<span class="chip">Auto</span>' : i.done && i.by ? '<span class="small muted">' + esc(i.by) + (i.at ? ', ' + esc(relTime(i.at)) : '') + '</span>' : '';
          return '<label class="obitem' + (i.done ? ' done' : '') + '"><input type="checkbox" class="ob-item" data-school="' + esc(schoolName) + '" data-item="' + esc(i.id) + '"' + (i.done ? ' checked' : '') + (i.auto ? ' disabled title="Ticked from data already in Pangia"' : '') + '>' +
            '<span class="t"><span>' + esc(i.label) + '</span>' + meta + '</span></label>';
        }).join('') + '</div>';
    }).join('');
    return '<section class="card span-all" aria-labelledby="ob-h"><div class="card-head"><h2 id="ob-h">Onboarding checklist</h2><span class="row" style="gap:12px"><span class="small muted">' + ob.done + ' of ' + ob.total + ' done' + (ob.startedBy ? ' · started by ' + esc(ob.startedBy) + ' ' + esc(relTime(ob.startedAt)) : '') + '</span>' +
      (isManager() ? '<button type="button" class="btn sm" data-action="ob-stop" data-school="' + esc(schoolName) + '">Stop tracking</button>' : '') + '</span></div>' +
      '<div class="sprog" style="height:10px"><i class="' + (pct === 100 ? 'good' : '') + '" style="width:' + pct + '%"></i></div>' +
      (pct === 100 ? '<div class="badge b-good" style="align-self:flex-start">' + icon('check', 14, 2.4) + 'Fully onboarded</div>' : '') +
      '<div class="obgrid">' + cols + '</div>' +
      '<p class="small muted" style="margin:0">Items marked Auto tick themselves from contracts, contacts, storage, logs, assets and inventory. Tick the rest by hand.</p></section>';
  }

  function viewOnboarding() {
    return '<header class="pagehead"><div class="titles"><h1 class="h1">Onboarding</h1><p class="sub">Every new school\'s setup in one place: contract and billing, website and marketing, operations, and stock.</p></div></header>' +
      '<div id="ob-body"><div class="skel" style="height:80px"></div><div class="skel" style="height:320px;margin-top:20px"></div></div>';
  }

  function loadOnboarding() {
    return (useDb() ? PangiaDB.onboardingList(dbAppNames(), obLogsOk) : api('onboarding', {})).then(function (r) { state.ob = r; paintOnboarding(); })
      .catch(function (err) { if (err.code !== 'auth_expired') { var b = $('#ob-body'); if (b) b.innerHTML = '<div class="empty">' + esc(err.message) + '</div>'; } });
  }

  function paintOnboarding() {
    var b = $('#ob-body'), r = state.ob;
    if (!b || !r || parseRoute().name !== 'onboarding') return;
    var on = {}; r.schools.forEach(function (x) { on[schoolKey(x.school)] = true; });
    var left = r.all.filter(function (n) { return !on[schoolKey(n)]; }).sort();
    var picker = '<section class="card"><div class="card-head"><h2>Start a checklist</h2></div><div class="row" style="gap:12px">' +
      '<div class="field" style="width:340px"><label for="ob-pick">School</label><select id="ob-pick"><option value="">Pick a school</option>' + left.map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('') + '</select></div>' +
      '<button type="button" class="btn primary" style="align-self:flex-end" data-action="ob-start-pick">' + icon('plus', 16, 2) + 'Start</button></div>' +
      '<p class="small muted" style="margin:0">A school has to be in the directory first. Add new schools to the school list sheet.</p></section>';
    var rows = r.schools.length ? r.schools.map(function (x) {
      var pct = Math.round(x.done / x.total * 100);
      return '<tr><td><a class="plain" href="' + schoolHref(x.school) + '"><b>' + esc(x.school) + '</b></a></td>' +
        '<td><div class="sprog"><i class="' + (pct === 100 ? 'good' : '') + '" style="width:' + pct + '%"></i></div><span class="small muted">' + x.done + ' of ' + x.total + '</span></td>' +
        x.groups.map(function (g) { return '<td style="text-align:center"><span class="small ' + (g.done === g.total ? 'ob-ok' : '') + '">' + g.done + '/' + g.total + '</span></td>'; }).join('') +
        '<td class="small">' + (x.next ? esc(x.next) : '<span class="badge b-good">Done</span>') + '</td><td class="small muted">' + esc(relTime(x.startedAt)) + '</td></tr>';
    }).join('') : '<tr><td colspan="8"><div class="empty">No schools are being onboarded. Pick a new school above to start its checklist.</div></td></tr>';
    b.innerHTML = picker + '<section class="tablecard" style="margin-top:20px" aria-label="Schools being onboarded"><div class="scroll"><table data-tf="onboarding" data-tf-cols="Next step"><thead><tr><th>School</th><th style="width:20%">Progress</th>' +
      ['Contract', 'Website', 'Operations', 'Stock'].map(function (h) { return '<th style="text-align:center">' + h + '</th>'; }).join('') + '<th>Next step</th><th>Started</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>';
  }

  function saveOnboarding(payload, el, msg) {
    if (el) el.disabled = true;
    return (useDb() ? PangiaDB.saveOnboarding(payload, dbAppNames(), obLogsOk) : api('saveOnboarding', payload)).then(function (res) {
      var c = state.schoolCache[payload.school];
      if (c) { c.onboarding = res; paintSchool(payload.school, c); }
      state.ob = null;
      if (parseRoute().name === 'onboarding') loadOnboarding();
      if (msg) toast(msg);
    }).catch(function (err) {
      if (el) { el.disabled = false; if (el.type === 'checkbox') el.checked = !el.checked; }
      if (err.code !== 'auth_expired') toast(err.message, true);
    });
  }

  /* ---------------------------------------------------------------- */
  /* Command palette (Ctrl+K)                                         */
  /* ---------------------------------------------------------------- */

  function paletteItems() {
    var d = state.data;
    var items = [];
    var r = role();
    if (r !== 'School Admin') {
      d.schools.forEach(function (s) {
        var bits = [];
        if (s.health) bits.push('Health ' + s.health.score);
        if (s.contract && s.contract.status === 'Renewing soon') bits.push('Renewal in ' + s.contract.daysLeft + ' days');
        if (s.ordered != null) bits.push(fmtNum(s.inStock) + ' of ' + fmtNum(s.ordered) + ' in stock');
        items.push({ group: 'Schools', tag: initials(s.name), label: s.name, sub: bits.join(' · ') || s.products.map(function (p) { return p.label; }).join(', '), href: schoolHref(s.name), words: s.products.map(function (p) { return p.label; }).join(' ') });
      });
    }
    if (can('contacts')) {
      (d.contacts || []).forEach(function (ct) {
        if (ct.status !== 'Active') return;
        items.push({ group: 'People', tag: initials(ct.name), label: ct.name, sub: [ct.role, ct.title, ct.school].filter(Boolean).join(' · '), href: schoolHref(ct.school) + '?contact=' + encodeURIComponent(ct.id), words: ct.email + ' ' + ct.phone, contactSchool: ct.school });
      });
    }
    if (!noSheets()) d.schools.forEach(function (s) {
      ['cm', 'delivery', 'collection'].forEach(function (t) {
        var u = safeUrl(s[LOG_FIELD[t]]);
        if (u) items.push({ group: 'Logs', tag: t === 'cm' ? 'CM' : t === 'delivery' ? 'DL' : 'CL', label: s.name + ' ' + LOG_NAMES[t], sub: 'Opens in Google Sheets', href: u, external: true });
      });
    });
    (d.storage || []).forEach(function (st) {
      if (st.status === 'Closed') return;
      items.push({ group: 'Storage', tag: icon('box', 16), raw: true, label: st.company || st.address, sub: [st.type, st.school, st.city].filter(Boolean).join(' · '), href: '#/map?storage=' + encodeURIComponent(st.id), words: 'storage ' + st.unit + ' ' + st.address });
    });
    (d.assets || []).forEach(function (x) {
      if (x.status === 'Archived' || !safeUrl(x.url)) return;
      items.push({ group: 'Files', tag: esc(x.format || 'LINK'), label: x.title, sub: [x.category, x.audience, x.product].filter(Boolean).join(' · '), href: safeUrl(x.url), external: true, words: x.tags + ' ' + x.description, raw: true });
    });
    if (r !== 'School Admin') items.push({ group: 'Go to', tag: icon('home', 16), label: 'Home', sub: 'Your overview', href: '#/', raw: true });
    if (can('assets')) items.push({ group: 'Go to', tag: icon('library', 16), label: 'Asset Library', sub: 'Spec sheets, SOPs and marketing files', href: '#/assets', raw: true });
    if (can('assets.edit')) items.push({ group: 'Actions', tag: icon('plus', 16), label: 'Add a file to the library', sub: 'Asset Library', action: 'add-asset', raw: true });
    if (can('finance')) {
      items.push({ group: 'Go to', tag: icon('dollar', 16), label: 'Invoices and tax', sub: 'Finance', href: '#/finance', raw: true });
      items.push({ group: 'Go to', tag: icon('dollar', 16), label: 'Lease billing', sub: 'Finance', href: '#/finance?tab=leases', raw: true });
      items.push({ group: 'Go to', tag: icon('dollar', 16), label: 'Tax exemptions', sub: 'Finance', href: '#/finance?tab=exemptions', raw: true });
      items.push({ group: 'Go to', tag: icon('dollar', 16), label: 'Sales tax by state', sub: 'Finance', href: '#/finance?tab=tax', raw: true });
      if (isSuperAdmin()) items.push({ group: 'Go to', tag: icon('dollar', 16), label: 'Year-end summary', sub: 'Finance', href: '#/finance?tab=yearend', raw: true });
    }
    if (can('inventory')) {
      items.push({ group: 'Go to', tag: icon('layers', 16), label: 'Inventory', sub: 'Stock by location', href: '#/inventory', raw: true });
      if (isSuperAdmin()) items.push({ group: 'Go to', tag: icon('spark', 16), label: 'Season board', sub: 'Delivery and collection progress', href: '#/season', raw: true });
      if (can('onboarding')) items.push({ group: 'Go to', tag: icon('clip', 16), label: 'Onboarding', sub: 'New school checklists', href: '#/onboarding', raw: true });
      items.push({ group: 'Go to', tag: icon('layers', 16), label: 'Restock planner', sub: 'Inventory', href: '#/inventory?tab=restock', raw: true });
      items.push({ group: 'Go to', tag: icon('layers', 16), label: 'Shipments log', sub: 'Inventory', href: '#/inventory?tab=log', raw: true });
      if (can('inventory.edit')) items.push({ group: 'Actions', tag: icon('plus', 16), label: 'Log a shipment', sub: 'Inventory', action: 'log-shipment', raw: true });
      items.push({ group: 'Actions', tag: icon('plus', 16), label: 'New invoice', sub: 'Finance', action: 'new-invoice', raw: true });
    }
    if (can('directory')) items.push({ group: 'Go to', tag: icon('school', 16), label: 'Schools', sub: 'The full directory', href: '#/schools', raw: true });
    if (can('contacts')) items.push({ group: 'Go to', tag: icon('users', 16), label: 'Contacts', sub: 'Everyone we work with at each school', href: '#/contacts', raw: true });
    if (can('map')) items.push({ group: 'Go to', tag: icon('map', 16), label: 'Map', sub: 'Schools and storage on a map', href: '#/map', raw: true });
    if (can('contract.docs')) items.push({ group: 'Go to', tag: icon('file', 16), label: 'Contracts', sub: 'Contract status and renewals', href: '#/contracts', raw: true });
    if (can('contacts.edit')) items.push({ group: 'Actions', tag: icon('plus', 16), label: 'Add a contact', sub: 'Contacts', action: 'add-contact', raw: true });
    if (can('storage.edit')) items.push({ group: 'Actions', tag: icon('plus', 16), label: 'Add a storage location', sub: 'Storage', action: 'add-storage', raw: true });
    if (r === 'Manager') {
      items.push({ group: 'Actions', tag: icon('plus', 16), label: 'Add a contract', sub: 'Contracts', href: '#/contracts?school=', raw: true });
      items.push({ group: 'Actions', tag: icon('refresh', 16), label: 'Refresh the directory', sub: 'Re-read logs, inventory and contracts', action: 'refresh', raw: true });
    }
    items.push({ group: 'Actions', tag: icon(isDark() ? 'sun' : 'moon', 16), label: isDark() ? 'Switch to light mode' : 'Switch to dark mode', sub: 'Appearance', action: 'theme', raw: true });
    items.push({ group: 'Actions', tag: icon('spark', 16), label: 'Take the tour', sub: 'See the welcome and a quick look at how Pangia works', action: 'tour', raw: true });
    items.push({ group: 'Actions', tag: icon('logout', 16), label: 'Sign out', sub: state.data.user.email, action: 'signout', raw: true });
    return items;
  }

  function openPalette() {
    if (!state.data || state.palette.open) return;
    state.palette = { open: true, query: '', index: 0, items: [] };
    $('#palette-root').innerHTML = '<div class="overlay" data-action="palette-bg"><div class="palette" role="dialog" aria-modal="true" aria-label="Search Pangia">' +
      '<div class="q">' + icon('search', 22, 2) + '<label for="pal-q" class="sr-only">Search Pangia</label><input id="pal-q" type="text" autocomplete="off" spellcheck="false" placeholder="Search schools, people, logs or actions" role="combobox" aria-expanded="true" aria-controls="pal-list"><kbd>Esc</kbd></div>' +
      '<div class="results" id="pal-list" role="listbox"></div>' +
      '<div class="foot"><span><kbd>↑ ↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Ctrl K</kbd> anywhere in Pangia</span></div></div></div>';
    paintPalette();
    $('#pal-q').focus();
  }

  function closePalette() {
    if (!state.palette.open) return;
    state.palette.open = false;
    $('#palette-root').innerHTML = '';
  }

  function paintPalette() {
    var q = state.palette.query.trim().toLowerCase();
    var all = paletteItems();
    var hits = all.filter(function (it) {
      if (!q) return it.group !== 'Logs' && it.group !== 'People' && it.group !== 'Storage' && it.group !== 'Files';
      var hay = (it.label + ' ' + (it.sub || '') + ' ' + (it.words || '')).toLowerCase();
      return q.split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
    });
    var groups = ['Schools', 'People', 'Files', 'Storage', 'Go to', 'Logs', 'Actions'];
    var flat = [];
    var html = '';
    groups.forEach(function (g) {
      var inGroup = hits.filter(function (h) { return h.group === g; }).slice(0, q ? 6 : 5);
      if (!inGroup.length) return;
      html += '<div class="group">' + g + '</div>';
      inGroup.forEach(function (it) {
        var i = flat.length;
        flat.push(it);
        html += '<button type="button" class="item' + (i === state.palette.index ? ' sel' : '') + '" role="option" aria-selected="' + (i === state.palette.index) + '" data-pal="' + i + '">' +
          '<span class="tag">' + (it.raw ? it.tag : esc(it.tag)) + '</span><span class="t"><b>' + esc(it.label) + '</b><span>' + esc(it.sub || '') + '</span></span>' +
          (it.external ? icon('ext', 16) : (i === state.palette.index ? '<kbd>Enter</kbd>' : '')) + '</button>';
      });
    });
    if (!flat.length) html = '<div class="empty" style="margin:16px">Nothing here. Space is big. Really big. Try a school name or a log.</div>';
    if (/\b(drinks?|cocktails?|beers?|gargle|blaster|happy hour)\b/.test(q)) html = '<div class="egg">Pan Galactic Gargle Blaster? Maybe just water. It\'s a workday.</div>' + (flat.length ? html : '');
    if (/^(42|forty[ -]?two|(the )?meaning of life|(the )?answer to (life|everything).*|life,? the universe,? and everything)$/.test(q)) html = '<div class="egg">42. Now what was the question?</div>' + (flat.length ? html : '');
    state.palette.items = flat;
    if (state.palette.index >= flat.length) state.palette.index = Math.max(0, flat.length - 1);
    $('#pal-list').innerHTML = html;
    var sel = $('#pal-list .item.sel');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
  }

  function runPaletteItem(i) {
    var it = state.palette.items[i];
    if (!it) return;
    closePalette();
    if (it.action) return doAction(it.action);
    if (it.external) return window.open(it.href, '_blank', 'noopener');
    if (location.hash === it.href) renderRoute(); else location.hash = it.href;
  }

  /* ---------------------------------------------------------------- */
  /* Actions & events                                                 */
  /* ---------------------------------------------------------------- */

  function doAction(name, el) {
    if (TRACK_SKIP.indexOf(name) === -1) trackEv('action', name, '', (el && el.getAttribute('data-school')) || trackSchool(parseRoute()));
    if (name === 'theme') { toggleTheme(); if (state.palette.open) paintPalette(); return; }
    if (name === 'signout') return signOut();
    if (name === 'retry') return boot();
    if (name === 'palette') return openPalette();
    if (name === 'no-log') return toast('This log is not connected yet.');
    if (name === 'copy' && el) {
      var val = el.getAttribute('data-copy') || '';
      if (navigator.clipboard) navigator.clipboard.writeText(val).then(function () { toast('Copied ' + val.split('\n')[0]); }, function () { toast(val); });
      else toast(val);
      return;
    }
    if (name === 'copy-emails') {
      var list = filteredContacts().map(function (c) { return c.email; }).filter(Boolean);
      var joined = list.filter(function (x, i) { return list.indexOf(x) === i; }).join(', ');
      if (navigator.clipboard) navigator.clipboard.writeText(joined).then(function () { toast(list.length + ' emails copied'); }, function () { toast(joined); });
      else toast(joined);
      return;
    }
    if (name === 'add-contact') return openContactModal(null, (el && el.getAttribute('data-school')) || currentSchoolName() || state.contactSchool);
    if (name === 'program-more' && el) {
      var pm = document.getElementById(el.getAttribute('aria-controls'));
      var open = el.getAttribute('aria-expanded') !== 'true';
      el.setAttribute('aria-expanded', String(open)); el.textContent = open ? 'Show less' : 'Learn more';
      if (pm) pm.classList.toggle('open', open);
      return;
    }
    if (name === 'portal-jump' && el) return portalJump(el.getAttribute('data-target'));
    if (name === 'portal-tab' && el) return portalTab(el.getAttribute('data-tab'));
    if (name === 'welcome-enter') return enterPangia();
    if (name === 'fc-run' && el) { state.fcF = { run: el.getAttribute('data-run'), s: fcFilters().s, h: null, r: null, p: '' }; state.tf = {}; return paintForecast(); }
    if (name === 'fc-clear') { fcFilters().p = ''; return fcGo('', null, null); }
    if (name === 'fc-tab' && el) { state.fcTab = el.getAttribute('data-tab'); return paintForecast(); }
    if (name === 'fc-go' && el) return fcGo(el.getAttribute('data-s'), el.getAttribute('data-h'), el.getAttribute('data-r'));
    if (name === 'act-days' && el) { state.actDays = Number(el.getAttribute('data-days')) || 7; document.querySelectorAll('[data-action="act-days"]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === el)); }); var ab = $('#act-body'); if (ab) ab.style.opacity = '.5'; return loadActivityPage().then(function () { var ab2 = $('#act-body'); if (ab2) ab2.style.opacity = ''; }); }
    if (name === 'act-person' && el) return openPersonActivity(el.getAttribute('data-id'));
    if (name === 'tour') { closePalette(); return showWelcome(); }
    if (name === 'tour-next') return tourMove(1);
    if (name === 'tour-back') return tourMove(-1);
    if (name === 'tour-end') return endTour();
    if (name === 'program-interest' && el) {
      el.disabled = true;
      PangiaDB.programInterest(el.getAttribute('data-school-id'), el.getAttribute('data-program')).then(function (list) {
        redrawPrograms(list, el.getAttribute('data-school-id'), false);
        toast('Thanks. Our team will reach out to set up a time.');
        loadThreadInto(state.data.schools[0].name, 'school');
      }, function (err) { el.disabled = false; toast(err.message || 'That did not go through. Please try again.', true); });
      return;
    }
    if (name === 'ct-add' || name === 'ct-renew') return openContractModal(el ? el.getAttribute('data-school') || '' : '', name === 'ct-renew');
    if (name === 'ct-status' && el) {
      var cst = tfState('contracts'), cv = el.getAttribute('data-status');
      if (cst.sel.Status === cv) delete cst.sel.Status; else cst.sel.Status = cv;
      cst.page = 1; tfAll(); ctSync();
      return;
    }
    if (name === 'ct-month' && el) {
      var cm = el.getAttribute('data-m');
      state.ctMonth = state.ctMonth === cm ? '' : cm;
      $('#ct-months').innerHTML = contractMonths(state.data.schools);
      var cmb = document.querySelector('.ctm[data-m="' + cm + '"]'); if (cmb) cmb.focus();
      return;
    }
    if (name === 'mk-step' && el) {
      var mq = document.getElementById(el.getAttribute('data-for'));
      // Rack cards move by 25, everything else by 1. Any number can be typed.
      if (mq) { mq.value = Math.max(0, Math.min(10000, (Math.floor(Number(mq.value)) || 0) + Number(el.getAttribute('data-by')) * (mq.name === 'rack' ? 25 : 1))); mkOtherShown(); }
      return;
    }
    if (name === 'cm-tick' && el) return cmTick(el.getAttribute('data-id'));
    if (name === 'cm-open' && el) return cmToggle(el.getAttribute('data-id'));
    if (name === 'cm-note' && el) return cmNote(el.getAttribute('data-id'), el);
    if (name === 'cm-by' && el) { state.cmBy = el.getAttribute('data-by'); paintCm(); var cb = document.querySelector('[data-action="cm-by"][data-by="' + state.cmBy + '"]'); if (cb) cb.focus(); return; }
    if (name === 'edit-log' && el) return openLogEditModal(el.getAttribute('data-log'), Number(el.getAttribute('data-i')));
    if (name === 'edit-contact' && el) {
      var id = el.getAttribute('data-id');
      var ct = (state.data.contacts || []).filter(function (c) { return c.id === id; })[0];
      if (ct) openContactModal(ct);
      return;
    }
    if (name === 'close-modal') return closeModal();
    if (name === 'add-storage') return openStorageModal(null, (el && el.getAttribute('data-school')) || currentSchoolName());
    if (name === 'edit-storage' && el) {
      var sid = el.getAttribute('data-id');
      var stv = (state.data.storage || []).filter(function (x) { return x.id === sid; })[0];
      if (stv) openStorageModal(stv);
      return;
    }
    if (name === 'add-asset') return openAssetModal(null);
    if (name === 'add-person') return openPersonModal(null);
    if (name === 'rentals-csv') return rentalsCsv();
    if (name === 'edit-person' && el) {
      var pid = el.getAttribute('data-id');
      var pv = (state.team || []).filter(function (x) { return x.id === pid; })[0];
      if (pv) openPersonModal(pv);
      return;
    }
    if (name === 'new-invoice') { var ps = (el && el.getAttribute('data-school')) || currentSchoolName(); return loadFinance(false).then(function () { openInvoiceModal(null, ps); }); }
    if (name === 'edit-invoice' && el) { var iv = (state.fin.invoices || []).filter(function (x) { return x.id === el.getAttribute('data-id'); })[0]; if (iv) openInvoiceModal(iv); return; }
    if (name === 'add-line') { var box = $('#inv-lines'); if (box) { box.insertAdjacentHTML('beforeend', lineRow(null, box.children.length)); updateInvoiceTotals(); } return; }
    if (name === 'remove-line' && el) { var ln = el.closest('.invline'); if (ln && document.querySelectorAll('.invline[data-line]').length > 1) ln.remove(); updateInvoiceTotals(); return; }
    if (name === 'copy-invoice') {
      var cid = $('#invoice-form').getAttribute('data-id');
      var ci = (state.fin.invoices || []).filter(function (x) { return x.id === cid; })[0];
      if (ci) { var txt = invoiceText(ci); if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { toast('Invoice copied'); }, function () { toast(txt); }); }
      return;
    }
    if (name === 'export-qb') return exportQuickBooksCsv();
    if (name === 'inv-status' && el) {
      var si = (state.fin.invoices || []).filter(function (x) { return x.id === el.getAttribute('data-id'); })[0];
      if (!si) return;
      el.disabled = true;
      return finApi('saveInvoice', Object.assign({}, si, { status: el.getAttribute('data-status') })).then(function (f) { state.fin = f; paintFinance(); toast(si.ref + ' marked ' + el.getAttribute('data-status')); })
        .catch(function (err) { el.disabled = false; if (err.code !== 'auth_expired') toast(err.message, true); });
    }
    if (name === 'prepare-lease' && el) {
      el.disabled = true; el.textContent = 'Preparing...';
      return finApi('prepareLeaseInvoice', { termsId: el.getAttribute('data-terms'), period: el.getAttribute('data-period') }).then(function (f) {
        state.fin = f; state.finTab = 'invoices'; state.finStatus = 'Open'; paintFinance(); toast('Draft invoice created. Check it, then mark it Ready.');
      }).catch(function (err) { el.disabled = false; el.textContent = 'Prepare'; if (err.code !== 'auth_expired') toast(err.message, true); });
    }
    if (name === 'edit-terms' && el) return openTermsModal(el.getAttribute('data-key'));
    if (name === 'customize-home') return openCustomizeHome();
    if ((name === 'home-up' || name === 'home-down') && el) {
      var hr = el.closest('.homecard-row'), sib = name === 'home-up' ? hr.previousElementSibling : hr.nextElementSibling;
      if (sib) { if (name === 'home-up') hr.parentNode.insertBefore(hr, sib); else hr.parentNode.insertBefore(sib, hr); }
      var rows2 = document.querySelectorAll('#home-cards .homecard-row');
      rows2.forEach(function (r2, i2) { r2.querySelector('[data-action="home-up"]').disabled = i2 === 0; r2.querySelector('[data-action="home-down"]').disabled = i2 === rows2.length - 1; });
      return;
    }
    if (name === 'home-save') { saveHomePrefs(readCustomizeHome()); closeModal(); renderRoute(); toast('Home updated'); return; }
    if (name === 'home-reset') { try { localStorage.removeItem('pangia_home_' + state.data.user.email); } catch (e) { /* ignore */ } closeModal(); renderRoute(); toast('Home reset'); return; }
    if (name === 'month-close') { state.monthOpen = null; return renderRoute(true); }
    if (name === 'log-shipment') {
      var sch = el && el.getAttribute('data-school');
      return loadInventory().then(function () { openShipmentModal(null, sch ? { type: 'Shipment', to: 'school:' + sch } : null); }).catch(function (err) { if (err.code !== 'auth_expired') toast(err.message, true); });
    }
    if (name === 'edit-shipment' && el) { var es = state.inv.shipments.filter(function (x) { return x.id === el.getAttribute('data-id'); })[0]; return openShipmentModal(es); }
    if (name === 'del-shipment') {
      var dsf = $('#shipment-form');
      if (!window.confirm('Delete this shipment? Stock numbers will be recalculated.')) return;
      return invSave('saveShipment', { id: dsf.getAttribute('data-id'), remove: true }, el, 'Shipment deleted');
    }
    if (name === 'add-product') return openProductModal(null);
    if (name === 'addon-counts') return openAddonModal();
    if (name === 'edit-product' && el) return openProductModal(state.inv.products.filter(function (x) { return x.id === el.getAttribute('data-id'); })[0]);
    if (name === 'export-ship') return exportShipmentsCsv();
    if (name === 'export-restock') return exportRestockCsv();
    if (name === 'ob-start' && el) return saveOnboarding({ school: el.getAttribute('data-school'), item: '_start' }, el, 'Onboarding checklist started');
    if (name === 'ob-start-pick') {
      var obp = $('#ob-pick');
      if (!obp || !obp.value) return toast('Pick a school first', true);
      return saveOnboarding({ school: obp.value, item: '_start' }, el, 'Checklist started for ' + obp.value);
    }
    if (name === 'ob-stop' && el) {
      if (!window.confirm('Stop tracking onboarding for this school? Its ticked items are cleared.')) return;
      return saveOnboarding({ school: el.getAttribute('data-school'), item: '_start', remove: true }, el, 'Onboarding tracking stopped');
    }
    if (name === 'sync-sales' && el) {
      el.disabled = true; el.textContent = 'Syncing...';
      toast('Reading WooCommerce orders. The first sync can take a few runs.');
      return finApi('syncSales', {}).then(function (r) { toast(r.message); state.ye = null; return loadTax(); }).then(paintFinance)
        .catch(function (err) { el.disabled = false; el.textContent = 'Sync WooCommerce'; if (err.code !== 'auth_expired') toast(err.message, true); });
    }
    if (name === 'export-tax') return exportTaxCsv();
    if (name === 'export-ye') return exportYearEndCsv();
    if (name === 'file-period' && el) return openFilingModal(el.getAttribute('data-state'), el.getAttribute('data-period'));
    if (name === 'unfile') {
      var uf = $('#filing-form');
      return finApi('logFiling', { state: uf.getAttribute('data-state'), period: uf.getAttribute('data-period'), undo: true, kind: state.taxKind }).then(function (t) { state.tax = t; closeModal(); paintFinance(); toast('Filing removed'); })
        .catch(function (err) { if (err.code !== 'auth_expired') toast(err.message, true); });
    }
    if (name === 'tax-states') return openTaxStatesModal();
    if (name === 'add-taxstate') { var ns = $('#ts-new').value; if (!ns) return toast('Pick a state.', true); return taxStateCall({ state: ns, frequency: $('#ts-freq').value, dueDay: $('#ts-day').value }); }
    if (name === 'save-taxstate' && el) { var rw = el.closest('.taxstate'); return taxStateCall({ state: rw.getAttribute('data-st'), frequency: rw.querySelector('[name="frequency"]').value, dueDay: rw.querySelector('[name="dueDay"]').value }); }
    if (name === 'remove-taxstate' && el) return taxStateCall({ state: el.closest('.taxstate').getAttribute('data-st'), remove: true });
    if (name === 'edit-exemption' && el) return openExemptionModal(el.getAttribute('data-school'));
    if (name === 'edit-asset' && el) {
      var aid = el.getAttribute('data-id');
      var av = assetList().filter(function (x) { return x.id === aid; })[0];
      if (av) openAssetModal(av);
      return;
    }
    if (name === 'map-back') { state.map.selected = null; var mp = $('#map-panel'); if (mp) mp.innerHTML = mapPanel(); drawMarkers(false); return; }
    if (name === 'copy-link') {
      var text = location.href;
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast('Link copied'); }, function () { toast(text); });
      else toast(text);
      return;
    }
    if (name === 'refresh') {
      var btn = $('[data-action="refresh"]');
      if (btn) btn.classList.add('spin');
      toast('Refreshing the directory. This can take a minute.');
      return startData('refresh').then(function (data) {
        state.data = data;
        state.schoolCache = {};
        renderRoute();
        toast('Directory refreshed');
      }).catch(function (err) {
        if (btn) btn.classList.remove('spin');
        if (err.code !== 'auth_expired') toast(err.message, true);
      });
    }
    if (name === 'undo' && el) {
      el.disabled = true;
      var undoing = useDb()
        ? PangiaDB.undoRegistered(el.getAttribute('data-id'), regSchoolName())
        : api('undoChange', { id: el.getAttribute('data-id') });
      return undoing.then(function (res) {
        applyRegResult(res);
        toast('Change undone');
      }).catch(function (err) {
        el.disabled = false;
        if (err.code !== 'auth_expired') toast(err.message, true);
      });
    }
  }

  // The school whose registered info is on screen: a School Admin's own school, or the open school page.
  function regSchoolName() {
    if (role() === 'School Admin') return state.data && state.data.schools && state.data.schools[0] ? state.data.schools[0].name : '';
    var route = parseRoute();
    return route.name === 'school' ? route.school : '';
  }

  function applyRegResult(res) {
    var route = parseRoute();
    if (role() === 'School Admin') {
      state.data.registered = res.registered;
      state.data.history = res.history;
      renderRoute();
    } else if (route.name === 'school') {
      var c = state.schoolCache[route.school];
      if (c) { c.registered = res.registered; c.history = res.history; paintSchool(route.school, c); }
    }
  }

  var logoClicks = [];
  document.addEventListener('click', function (e) {
    var brandMark = e.target.closest('.brand svg');
    if (brandMark) {
      var now = Date.now();
      logoClicks = logoClicks.filter(function (t) { return now - t < 4000; }).concat([now]);
      if (logoClicks.length >= 7) {
        logoClicks = [];
        brandMark.classList.remove('spin42'); void brandMark.getBoundingClientRect(); brandMark.classList.add('spin42');
        starBurst(brandMark);
        toast('Mostly harmless.');
      }
    }
    var pal = e.target.closest('[data-pal]');
    if (pal) { e.preventDefault(); return runPaletteItem(Number(pal.getAttribute('data-pal'))); }
    if (e.target.matches('[data-action="palette-bg"]')) return closePalette();
    if (e.target.matches('[data-action="modal-bg"]')) return closeModal();
    var act = e.target.closest('[data-action]');
    if (act && act.getAttribute('data-action') !== 'palette-bg' && act.getAttribute('data-action') !== 'modal-bg') {
      e.preventDefault();
      return doAction(act.getAttribute('data-action'), act);
    }
    var tk = e.target.closest('[data-taxkind]');
    if (tk) { state.taxKind = tk.getAttribute('data-taxkind'); state.taxPeriod = ''; state.tax = null; return paintFinance(); }
    var mo = e.target.closest('[data-month]');
    if (mo) { var mi = Number(mo.getAttribute('data-month')); state.monthOpen = state.monthOpen === mi ? null : mi; var yy = window.scrollY; renderRoute(true); window.scrollTo(0, yy); return; }
    var smo = e.target.closest('[data-seasonmode]');
    if (smo) { state.seasonMode = smo.getAttribute('data-seasonmode'); state.season = null; location.hash = '#/season?mode=' + state.seasonMode; return; }
    var itb = e.target.closest('[data-invtab]');
    if (itb) { state.invTab = itb.getAttribute('data-invtab'); return paintInventory(); }
    var ikd = e.target.closest('[data-invkind]');
    if (ikd) { state.invKind = ikd.getAttribute('data-invkind'); return paintInventory(); }
    var ft = e.target.closest('[data-fintab]');
    if (ft) { state.finTab = ft.getAttribute('data-fintab'); return paintFinance(); }
    var ivf = e.target.closest('[data-invfilter]');
    if (ivf) { state.finStatus = ivf.getAttribute('data-invfilter'); return paintFinance(); }
    var exf = e.target.closest('[data-exfilter]');
    if (exf) { state.exFilter = exf.getAttribute('data-exfilter'); return paintFinance(); }
    var aa = e.target.closest('[data-assetaud]');
    if (aa) { state.assets.audience = aa.getAttribute('data-assetaud'); return repaintAssets(); }
    var ac = e.target.closest('[data-assetcat]');
    if (ac) { state.assets.category = ac.getAttribute('data-assetcat'); return repaintAssets(); }
    if (e.target.closest('[data-assetarch]')) { state.assets.archived = !state.assets.archived; return repaintAssets(); }
    var mpick = e.target.closest('[data-mappick]');
    if (mpick) return selectMapPoint(mpick.getAttribute('data-mappick'), true);
    var mf = e.target.closest('[data-mapf]');
    if (mf) {
      var k = mf.getAttribute('data-mapf');
      if (k === 'storage') state.map.storage = !state.map.storage;
      else if (k === 'critical') state.map.critical = !state.map.critical;
      else state.map.programs[k] = !state.map.programs[k];
      var pnl = $('#map-panel');
      if (pnl) pnl.innerHTML = mapPanel();
      drawMarkers(true);
      return;
    }
    var cf = e.target.closest('[data-cfilter]');
    if (cf) {
      state.contactFilter = cf.getAttribute('data-cfilter');
      return repaintContacts();
    }
    var f = e.target.closest('[data-filter]');
    if (f) {
      state.filter = f.getAttribute('data-filter');
      document.querySelectorAll('[data-filter]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === f)); });
      var rows = $('#school-rows');
      if (rows) rows.innerHTML = schoolRows();
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target.id === 'br-pick') { var bra = document.getElementById('br-accent'); if (bra) bra.value = e.target.value.toUpperCase(); return; }
    if (e.target.id === 'br-accent' && /^#[0-9a-fA-F]{6}$/.test(e.target.value.trim())) { var brp = document.getElementById('br-pick'); if (brp) brp.value = e.target.value.trim(); }
    if (e.target.id === 'school-search') {
      state.search = e.target.value;
      var rows = $('#school-rows');
      if (rows) rows.innerHTML = schoolRows();
    } else if (e.target.closest && e.target.closest('#invoice-form')) {
      updateInvoiceTotals();
    } else if (e.target.classList && e.target.classList.contains('log-q')) {
      var lq = e.target.getAttribute('data-log');
      if (state.logTables && state.logTables[lq]) { state.logTables[lq].q = e.target.value; var lb = document.getElementById(lq + '-rows'); if (lb) lb.innerHTML = logRowsHtml(lq); }
    } else if (e.target.id === 'mk-other') {
      mkOtherShown();
    } else if (e.target.id === 'rent-q') {
      state.rentQ = e.target.value;
      var rr = $('#rent-rows');
      if (rr && state.portal) { rr.innerHTML = rentalRows(state.portal.rentals); tfState('rentals').page = 1; tfAll(); }
    } else if (e.target.id === 'pm-filter') {
      var fq = norm(e.target.value);
      document.querySelectorAll('#pm-schools [data-name]').forEach(function (l) { l.style.display = !fq || l.getAttribute('data-name').indexOf(fq) !== -1 ? '' : 'none'; });
    } else if (e.target.id === 'asset-search') {
      state.assets.q = e.target.value;
      var ab = $('#asset-results');
      if (ab) ab.innerHTML = assetResults();
    } else if (e.target.id === 'map-search') {
      state.map.q = e.target.value;
      repaintMapPanel();
    } else if (e.target.id === 'contact-search') {
      state.contactSearch = e.target.value;
      repaintContacts();
    } else if (e.target.id === 'log-search') {
      state.logSearch = e.target.value;
      var lr = $('#log-rows');
      if (lr) lr.innerHTML = logRows(e.target.getAttribute('data-type'));
    } else if (e.target.id === 'inv-q' || e.target.id === 'inv-logq') {
      if (e.target.id === 'inv-q') state.invQ = e.target.value; else state.invLogQ = e.target.value;
      var pos = e.target.selectionStart, id0 = e.target.id;
      paintInventory();
      var el2 = $('#' + id0); if (el2) { el2.focus(); try { el2.setSelectionRange(pos, pos); } catch (er) {} }
    } else if (e.target.id === 'pal-q') {
      state.palette.query = e.target.value;
      state.palette.index = 0;
      paintPalette();
      babelFish(e.target.value);
    }
  });

  document.addEventListener('change', function (e) {
    if (e.target.id === 'fc-target' && /^\d{4}-\d{2}-\d{2}$/.test(e.target.value) && state.fc) { try { localStorage.setItem('pangia_fc_target_' + fcFilters().run, e.target.value); } catch (er) { /* private mode */ } paintForecast(); var ti = $('#fc-target'); if (ti) ti.focus(); return; }
    if (e.target.classList && e.target.classList.contains('fc-sel') && state.fc) {
      var ff = fcFilters(), fv = e.target.value, fid = e.target.id, one = fv === '*' ? null : fv;
      if (fid === 'fc-s') { ff.p = ''; fcGo(fv, null, null); }
      else if (fid === 'fc-h') fcGo(ff.s, one, null);
      else if (fid === 'fc-r') fcGo(ff.s, ff.h, one);
      else { ff.p = fv; fcGo(ff.s, ff.h, ff.r); }
      var again = document.getElementById(fid); if (again) again.focus({ preventScroll: true });
      return;
    }
    var pg = e.target.closest && e.target.closest('select[data-program]');
    if (pg) {
      var pv = pg.value === 'auto' ? null : pg.value === 'on';
      pg.disabled = true;
      PangiaDB.setSchoolProgram(pg.getAttribute('data-school-id'), pg.getAttribute('data-program'), pv).then(function (list) {
        redrawPrograms(list, pg.getAttribute('data-school-id'), true); toast('Program updated');
      }, function (err) { pg.disabled = false; toast(err.message || 'Could not save', true); });
      return;
    }
    if (e.target.classList && e.target.classList.contains('log-open')) {
      var lo = e.target.getAttribute('data-log');
      if (state.logTables && state.logTables[lo]) { state.logTables[lo].openOnly = e.target.checked; var lob = document.getElementById(lo + '-rows'); if (lob) lob.innerHTML = logRowsHtml(lo); }
      return;
    }
    if (e.target.closest && e.target.closest('#invoice-form')) updateInvoiceTotals();
    if (e.target.id === 'tax-period') { state.taxPeriod = e.target.value; return paintFinance(); }
    if (e.target.id === 'inv-type') { state.invType = e.target.value; return paintInventory(); }
    if (e.target.id === 'inv-rprod') { state.invRentalProduct = e.target.value; return paintInventory(); }
    if (e.target.id === 'ad-school') return fillAddonCounts();
    if (e.target.id === 'pm-role') return personHint();
    if (e.target.id === 'rs-growth') { var gv = Math.max(-90, Math.min(300, Math.round(Number(e.target.value) || 0))); try { localStorage.setItem('pangia_growth', String(gv)); } catch (er) { /* private mode */ } return paintInventory(); }
    if (e.target.id === 'rs-school') { state.rsSchool = e.target.value; return paintInventory(); }
    if (e.target.id === 'rs-product') { state.rsProduct = e.target.value; return paintInventory(); }
    if (e.target.classList && e.target.classList.contains('ob-item')) return saveOnboarding({ school: e.target.getAttribute('data-school'), item: e.target.getAttribute('data-item'), done: e.target.checked }, e.target);
    if (e.target.id === 'rs-short') { state.rsShort = e.target.checked; return paintInventory(); }
    if (e.target.id === 'sh-type') {
      var sf = $('#shipment-form');
      var keep = { id: sf.getAttribute('data-id'), type: e.target.value, date: sf.elements.date.value, product: sf.elements.product.value, qty: sf.elements.qty.value, ref: sf.elements.ref.value, notes: sf.elements.notes.value };
      return openShipmentModal(keep.id ? Object.assign({}, state.inv.shipments.filter(function (x) { return x.id === keep.id; })[0], keep, { from: '', to: '' }) : null, keep);
    }
    if (e.target.id === 'ye-year') { state.yeYear = e.target.value; state.ye = null; return paintFinance(); }
    if (e.target.id === 'i-school' && !$('#invoice-form').getAttribute('data-id')) {
      var cu = ((state.fin || {}).customers || []).filter(function (c) { return norm(c.school) === norm(e.target.value); })[0];
      if (cu) { if (cu.qbName) $('#i-customer').value = cu.qbName; if (cu.terms) $('#i-terms').value = cu.terms; }
    }
    if (e.target.id === 'contact-role') { state.contactRole = e.target.value; return repaintContacts(); }
    if (e.target.id === 'contact-school') {
      state.contactSchool = e.target.value;
      repaintContacts();
    }
  });

  document.addEventListener('submit', function (e) {
    var form = e.target;
    trackEv('action', 'save:' + (form.id || String(form.className).split(' ')[0] || 'form'), '', trackSchool(parseRoute()));
    if (form.id === 'brand-form') { e.preventDefault(); return saveBrand(form); }
    if (form.id === 'invoice-form') {
      e.preventDefault();
      var iv2 = readInvoiceForm();
      if (!iv2.school) { toast('Pick the school or customer.', true); return; }
      if (!iv2.lines.some(function (l) { return l.qty > 0; })) { toast('Add at least one line with a quantity.', true); return; }
      if ((iv2.status === 'In QuickBooks' || iv2.status === 'Paid') && !iv2.qbNumber) toast('Tip: add the QuickBooks invoice number so it is easy to find later.');
      var ib = form.querySelector('[type="submit"]');
      return finSave('saveInvoice', iv2, ib, iv2.id ? 'Save invoice' : 'Create invoice', iv2.id ? 'Invoice saved' : 'Invoice created');
    }
    if (form.id === 'terms-form') {
      e.preventDefault();
      var te = form.elements;
      var tp = { contractKey: form.getAttribute('data-key'), amount: te.amount.value, frequency: te.frequency.value, firstBill: te.firstBill.value, terms: te.terms.value, item: te.item.value.trim(), po: te.po.value.trim(), memo: te.memo.value.trim() };
      if (!(Number(tp.amount) > 0)) { toast('Enter the amount billed each period.', true); return; }
      if (!tp.firstBill) { toast('Pick the first bill date.', true); return; }
      var tb = form.querySelector('[type="submit"]');
      var cust = { school: form.getAttribute('data-school'), qbName: te.qbName.value.trim(), billToEmail: te.billToEmail.value.trim(), terms: tp.terms };
      tb.disabled = true; tb.textContent = 'Saving...';
      return finApi('saveCustomer', cust).then(function () { tb.disabled = false; return finSave('saveBillingTerms', tp, tb, 'Save billing', 'Lease billing saved'); })
        .catch(function (err) { tb.disabled = false; tb.textContent = 'Save billing'; if (err.code !== 'auth_expired') toast(err.message, true); });
    }
    if (form.id === 'shipment-form') {
      e.preventDefault();
      var se = form.elements;
      return invSave('saveShipment', { id: form.getAttribute('data-id'), type: se.type.value, date: se.date.value, product: se.product.value, qty: se.qty.value,
        from: se.from ? se.from.value : '', to: se.to.value, ref: se.ref.value.trim(), notes: se.notes.value.trim() }, form.querySelector('[type="submit"]'), form.getAttribute('data-id') ? 'Shipment saved' : 'Shipment logged');
    }
    if (form.id === 'addon-form') {
      e.preventDefault();
      var ae = form.elements, ab = form.querySelector('[type="submit"]');
      ab.disabled = true; ab.textContent = 'Saving...';
      return PangiaDB.saveAddonStock({ school: ae.school.value.trim(), shelf: ae.shelf.value, ladder: ae.ladder.value }).then(function () {
        return withDbStock(state.data);
      }).then(function () {
        if (state.inv) state.inv.b2c = b2cFromSchools();
        closeModal();
        toast('Counts saved');
        if (parseRoute().name === 'inventory') paintInventory();
      }).catch(function (err) { ab.disabled = false; ab.textContent = 'Save counts'; if (err.code !== 'auth_expired') toast(err.message, true); });
    }
    if (form.id === 'product-form') {
      e.preventDefault();
      var pe = form.elements;
      return invSave('saveProduct', { id: form.getAttribute('data-id'), name: pe.name.value.trim(), category: pe.category.value, aliases: pe.aliases.value, active: pe.active.value === 'Y' }, form.querySelector('[type="submit"]'), 'Product saved');
    }
    if (form.id === 'filing-form') {
      e.preventDefault();
      var fe2 = form.elements;
      var fb = form.querySelector('[type="submit"]');
      fb.disabled = true; fb.textContent = 'Saving...';
      return finApi('logFiling', { state: form.getAttribute('data-state'), period: form.getAttribute('data-period'), filedOn: fe2.filedOn.value, amount: fe2.amount.value, confirmation: fe2.confirmation.value.trim(), notes: fe2.notes.value.trim(), kind: state.taxKind })
        .then(function (t) { state.tax = t; closeModal(); paintFinance(); toast('Filing logged'); })
        .catch(function (err) { fb.disabled = false; fb.textContent = 'Mark as filed'; if (err.code !== 'auth_expired') toast(err.message, true); });
    }
    if (form.id === 'exemption-form') {
      e.preventDefault();
      var xe = form.elements;
      var xp = { id: form.getAttribute('data-id'), school: form.getAttribute('data-school'), status: xe.status.value, state: xe.state.value.trim(), link: xe.link.value.trim(), number: xe.number.value.trim(), expires: xe.expires.value, notes: xe.notes.value.trim() };
      if (xp.link && !/^https:\/\//i.test(xp.link)) { toast('The certificate link must start with https://', true); return; }
      return finSave('saveExemption', xp, form.querySelector('[type="submit"]'), 'Save', 'Exemption saved');
    }
    if (form.id === 'link-form') {
      e.preventDefault();
      var lbtn = form.querySelector('[type="submit"]');
      var lmail = form.elements.email.value.trim();
      lbtn.disabled = true; lbtn.textContent = 'Sending...';
      PangiaDB.sendSignInLink(lmail).then(function () {
        form.innerHTML = '<div class="badge b-good" style="white-space:normal;justify-content:center">If ' + esc(lmail) + ' is set up in Pangia, a sign-in link is on its way. Open it on this device.</div>';
      }).catch(function (err) {
        lbtn.disabled = false; lbtn.innerHTML = icon('mail', 16, 2) + 'Email me a link';
        toast(err.message, true);
      });
      return;
    }
    if (form.id === 'mk-form') {
      e.preventDefault();
      var mf = form.elements, mn = function (k) { return Math.max(0, Math.floor(Number(mf[k].value)) || 0); };
      var req = { rack: mn('rack'), posters: mn('posters'), other: mn('other'), item: mf.what.value.trim(), note: mf.note.value.trim() };
      if (!(req.rack + req.posters + req.other)) return toast('Pick a quantity for at least one item.', true);
      var mkb = form.querySelector('[type="submit"]'), mkId = form.getAttribute('data-school-id');
      mkb.disabled = true;
      PangiaDB.requestMarketing(mkId, req).then(function () {
        form.reset(); mkOtherShown(); mkb.disabled = false;
        toast('Request sent. Our managers get an email.');
        return PangiaDB.marketingRequests(mkId).then(function (l) { var mp = $('#mk-past'); if (mp) mp.innerHTML = marketingPast(l); }, function () { /* the request itself went through */ });
      }, function (err) { mkb.disabled = false; toast(err.message, true); });
      return;
    }
    if (form.id === 'msg-form') {
      e.preventDefault();
      var mbody = form.elements.body.value.trim();
      var mschool = form.getAttribute('data-school'), mside = form.getAttribute('data-side'), mch = form.getAttribute('data-channel') || 'school';
      if (!mbody) return;
      var mbtn = form.querySelector('[type="submit"]');
      mbtn.disabled = true;
      PangiaDB.sendMessage(mschool, mbody, mch).then(function () {
        form.elements.body.value = '';
        mbtn.disabled = false;
        toast('Message sent');
        if (parseRoute().name === 'messages') loadMessagesPage(mschool, mch); else loadThreadInto(mschool, mside, mch);
      }).catch(function (err) {
        mbtn.disabled = false;
        toast(err.message, true);
      });
      return;
    }
    if (form.id === 'person-form') {
      e.preventDefault();
      var pe = form.elements;
      var pp = { id: form.getAttribute('data-id'), name: pe.name.value.trim(), email: pe.email.value.trim(), phone: pe.phone.value.trim(), role: pe.role.value, status: pe.status ? pe.status.value : 'Active', alsoCm: !!(pe.alsoCm && pe.alsoCm.checked), superAdmin: pe.superAdmin ? (pe.superAdmin.disabled ? true : pe.superAdmin.checked) : undefined,
        schools: Array.prototype.slice.call(form.querySelectorAll('input[name="schools"]:checked')).map(function (i) { return i.value; }) };
      var pbtn = form.querySelector('[type="submit"]');
      pbtn.disabled = true; pbtn.textContent = 'Saving...';
      PangiaDB.saveTeamMember(pp, dbAppNames()).then(function (list) {
        state.team = list;
        closeModal();
        toast(pp.id ? 'Saved' : 'Person added');
        paintTeam();
      }).catch(function (err) {
        pbtn.disabled = false; pbtn.textContent = pp.id ? 'Save' : 'Add person';
        toast(err.message, true);
      });
      return;
    }
    if (form.id === 'asset-modal-form') {
      e.preventDefault();
      var fe = form.elements;
      var ap = { id: form.getAttribute('data-id'), title: fe.title.value.trim(), url: fe.url.value.trim(), category: fe.category.value, audience: fe.audience.value,
        product: fe.product.value.trim(), tags: fe.tags.value.trim(), description: fe.description.value.trim(), status: fe.status ? fe.status.value : 'Active',
        access: Array.prototype.slice.call(form.querySelectorAll('input[name="access"]:checked')).map(function (i) { return i.value; }) };
      if (!ap.title) { toast('Give the file a title.', true); return; }
      if (!/^https:\/\//i.test(ap.url)) { toast('The link must start with https://', true); return; }
      var abtn = form.querySelector('[type="submit"]');
      abtn.disabled = true; abtn.textContent = 'Saving...';
      (useDb() ? PangiaDB.saveAsset(ap).then(function (res) {
        return PangiaDB.logActivity('', 'AS', (ap.id ? 'Library file updated: ' : 'Library file added: ') + ap.title).then(function () { return res; });
      }) : api('saveAsset', ap)).then(function (res) {
        state.data.assets = res.assets;
        closeModal();
        toast(ap.id ? 'File saved' : 'File added to the library');
        renderRoute();
      }).catch(function (err) {
        abtn.disabled = false; abtn.textContent = ap.id ? 'Save file' : 'Add file';
        if (err.code !== 'auth_expired') toast(err.message, true);
      });
      return;
    }
    if (form.id === 'storage-modal-form') {
      e.preventDefault();
      var se = form.elements;
      var sp = { id: form.getAttribute('data-id') };
      ['school', 'type', 'company', 'address', 'city', 'state', 'zip', 'size', 'unit', 'rate', 'gate', 'padlock', 'accountEmail', 'accountLogin', 'contact', 'website', 'notes'].forEach(function (k) { sp[k] = se[k] ? se[k].value.trim() : ''; });
      sp.status = se.status ? se.status.value : 'Active';
      if (!sp.school) { toast('Pick a school for this storage location.', true); return; }
      if (!sp.company && !sp.address) { toast('Add the storage company or the address.', true); return; }
      var sbtn = form.querySelector('[type="submit"]');
      sbtn.disabled = true; sbtn.textContent = 'Saving...';
      var savingStorage = useDb() ? PangiaDB.saveStorage(sp, dbAppNames(), dbStorageCaps()) : api('saveStorage', sp);
      savingStorage.then(function (res) {
        state.data.storage = res.storage;
        // On Supabase, keep its map pins, and reload the school page so it doesn't fall back to Sheets data.
        if (res.locations && !useDb()) state.data.locations = res.locations;
        if (useDb()) delete state.schoolCache[sp.school];
        else if (res.school) state.schoolCache[sp.school] = res.school;
        closeModal();
        toast(!res.changed ? 'No changes to save.' : sp.id ? 'Storage saved. The change is in the history.' : 'Storage location added');
        renderRoute();
      }).catch(function (err) {
        sbtn.disabled = false; sbtn.textContent = sp.id ? 'Save storage' : 'Add storage';
        if (err.code !== 'auth_expired') toast(err.message, true);
      });
      return;
    }
    if (form.id === 'log-edit-form') { e.preventDefault(); saveLogEdit(form); return; }
    if (form.id === 'contact-modal-form') {
      e.preventDefault();
      var el = form.elements;
      var cp = { id: form.getAttribute('data-id'), school: el.school.value.trim(), role: el.role.value, name: el.name.value.trim(), title: el.title.value.trim(),
        email: el.email.value.trim(), phone: el.phone.value.trim(), status: el.status ? el.status.value : 'Active', reviewed: !!(el.reviewed && el.reviewed.checked) };
      if (!cp.school) { toast('Pick a school for this contact.', true); return; }
      if (!cp.name) { toast('Enter the contact\'s name.', true); return; }
      if (cp.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cp.email)) { toast('Please enter a valid email address.', true); return; }
      if (!cp.email && !cp.phone) { toast('Add an email or a phone number.', true); return; }
      var mb = form.querySelector('[type="submit"]');
      mb.disabled = true; mb.textContent = 'Saving...';
      var savingContact = useDb()
        ? PangiaDB.saveContact(cp).then(function (r) { return withDbContacts(state.data).then(function () { return { changed: r.changed }; }); })
        : api('saveContact', cp);
      savingContact.then(function (res) {
        if (res.contacts) state.data.contacts = res.contacts;
        if (res.school) state.schoolCache[cp.school] = res.school;
        else delete state.schoolCache[cp.school];
        closeModal();
        toast(!res.changed ? 'No changes to save.' : cp.id ? 'Contact saved. The change is in the history.' : 'Contact added');
        renderRoute();
      }).catch(function (err) {
        mb.disabled = false; mb.textContent = cp.id ? 'Save contact' : 'Add contact';
        if (err.code !== 'auth_expired') toast(err.message, true);
      });
      return;
    }
    if (form.id === 'reg-form') {
      e.preventDefault();
      var values = {};
      (state.data.regFields || []).forEach(function (f) { var el = form.elements[f.key]; if (el) values[f.key] = el.value.trim(); });
      if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) { toast('Please enter a valid email address.', true); return; }
      var btn = form.querySelector('[type="submit"]');
      btn.disabled = true; btn.textContent = 'Saving...';
      var savingReg = useDb()
        ? PangiaDB.saveRegistered(form.getAttribute('data-school'), values)
        : api('saveRegisteredInfo', { school: form.getAttribute('data-school'), values: values });
      savingReg.then(function (res) {
        applyRegResult(res);
        // Email alerts to Managers still come from Apps Script, so the Supabase version doesn't promise one yet.
        toast(!res.changed ? 'No changes to save.' : useDb() ? 'Saved. The change is in the history.' : 'Saved. College Products has been notified.');
      }).catch(function (err) {
        btn.disabled = false; btn.textContent = 'Save changes';
        if (err.code !== 'auth_expired') toast(err.message, true);
      });
    } else if (form.classList.contains('contract-edit')) {
      e.preventDefault();
      var payload = { row: Number(form.getAttribute('data-row')), school: form.getAttribute('data-school'), start: form.elements.start.value, end: form.elements.end.value, type: form.elements.type.value, pdf: form.elements.pdf.value.trim(), note: form.elements.note.value.trim() };
      if (!payload.start || !payload.end) { toast('Start and end dates are required.', true); return; }
      if (payload.end < payload.start) { toast('The end date must be after the start date.', true); return; }
      var sb = form.querySelector('[type="submit"]');
      sb.disabled = true; sb.textContent = 'Saving...';
      if (useDb()) {
        payload.id = form.getAttribute('data-row');
        PangiaDB.updateContract(payload).then(function (r) {
          return withDbContracts(state.data).then(function () {
            delete state.schoolCache[payload.school];
            toast(r.changed ? 'Contract saved. The change is in the history.' : 'No changes to save.');
            renderRoute();
          });
        }).catch(function (err) {
          sb.disabled = false; sb.textContent = 'Save contract';
          toast(err.message, true);
        });
        return;
      }
      api('updateContract', payload).then(function (res) {
        state.data = res.boot;
        state.schoolCache[payload.school] = res.school;
        toast(res.changed ? 'Contract saved. The change is in the history.' : 'No changes to save.');
        renderRoute();
      }).catch(function (err) {
        sb.disabled = false; sb.textContent = 'Save contract';
        if (err.code !== 'auth_expired') toast(err.message, true);
      });
    } else if (form.id === 'contract-form') {
      e.preventDefault();
      var data = { school: form.elements.school.value.trim(), type: form.elements.type.value, start: form.elements.start.value, end: form.elements.end.value, pdf: form.elements.pdf.value.trim() };
      if (!data.school || !data.start || !data.end) { toast('School, start date and end date are required.', true); return; }
      if (data.end < data.start) { toast('The end date must be after the start date.', true); return; }
      var b = form.querySelector('[type="submit"]');
      b.disabled = true; b.textContent = 'Saving...';
      if (useDb()) {
        PangiaDB.addContract(data).then(function () {
          return withDbContracts(state.data).then(function () {
            state.schoolCache = {};
            closeModal();
            toast('Contract saved for ' + data.school);
            renderRoute();
          });
        }).catch(function (err) {
          b.disabled = false; b.textContent = 'Save contract';
          toast(err.message, true);
        });
        return;
      }
      api('addContract', data).then(function (res) {
        state.data = res;
        state.schoolCache = {};
        closeModal();
        toast('Contract saved for ' + data.school);
        renderRoute();
      }).catch(function (err) {
        b.disabled = false; b.textContent = 'Save contract';
        if (err.code !== 'auth_expired') toast(err.message, true);
      });
    }
  });

  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      closeModal();
      if (state.palette.open) closePalette(); else openPalette();
      return;
    }
    if (state.tour && !state.palette.open) {
      if (e.key === 'Escape') { e.preventDefault(); return endTour(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); return tourMove(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); return tourMove(-1); }
    }
    if (state.modal && e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
    if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('clickrow')) { e.preventDefault(); return doAction(e.target.getAttribute('data-action'), e.target); }
    if (!state.palette.open) return;
    if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); state.palette.index = Math.min(state.palette.index + 1, state.palette.items.length - 1); paintPalette(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); state.palette.index = Math.max(state.palette.index - 1, 0); paintPalette(); }
    else if (e.key === 'Enter' && e.target.id === 'pal-q') { e.preventDefault(); runPaletteItem(state.palette.index); }
  });

  window.addEventListener('hashchange', function () {
    if (state.data) renderRoute();
  });

  /* ---------------------------------------------------------------- */
  /* Start                                                            */
  /* ---------------------------------------------------------------- */


  /* ---------------------------------------------------------------- */
  /* Button feel: a magnetic pull, and a fill that says what it does  */
  /* ---------------------------------------------------------------- */

  // Red for stepping back or removing, green for saving or saying yes. Read from each button's own words.
  var FX_BAD = /^(delete|remove|cancel|discard|reset|undo|stop|turn off|sign out|deactivate|revoke|clear|archive|reject|skip)\b/i;
  var FX_GOOD = /^(save|add|send|confirm|approve|mark (ready|paid|collected|done|picked|filed)|i'?m interested|enter pangia|start using|complete|activate|prepare|file|done|yes|create|upload|publish|restore|apply)\b/i;

  function tagButtons(root) {
    (root || document).querySelectorAll('.btn:not([data-fx])').forEach(function (b) {
      var t = (b.textContent || '').trim();
      b.setAttribute('data-fx', FX_BAD.test(t) ? 'bad' : FX_GOOD.test(t) ? 'good' : 'none');
    });
  }

  /* ---------------------------------------------------------------- */
  /* Table filters. Any table (or list of .rowlink) with data-tf gets  */
  /* a search box and a dropdown for each column in data-tf-cols.      */
  /* "Role@role" reads the row's data-f-role instead of a column.      */
  /* data-tf-q="0" leaves the search out, where the page has its own.  */
  /* data-tf-page="25" splits a longer list into pages.                */
  /* ---------------------------------------------------------------- */

  function tfState(id) { state.tf = state.tf || {}; return state.tf[id] = state.tf[id] || { q: '', sel: {} }; }
  function tfActive(st) { return !!(st.q || Object.keys(st.sel).length); }
  function tfRows(el) {
    if (el.tagName !== 'TABLE') return Array.prototype.slice.call(el.querySelectorAll('.rowlink'));
    return Array.prototype.filter.call(el.tBodies[0] ? el.tBodies[0].rows : [], function (r) { return !r.hasAttribute('data-total') && !(r.cells.length === 1 && r.cells[0].colSpan > 1); });
  }
  // A cell's filter values: data-v="A|B", or its chips, or the first text in it.
  function tfCell(td) {
    if (!td) return [];
    if (td.hasAttribute('data-v')) return td.getAttribute('data-v').split('|');
    var w = document.createTreeWalker(td, NodeFilter.SHOW_TEXT), n;
    var chips = td.querySelectorAll('.chip');
    if (chips.length) return Array.prototype.map.call(chips, function (c) { return c.textContent.trim(); });
    while ((n = w.nextNode())) if (n.nodeValue.trim()) return [n.nodeValue.trim()];
    return [];
  }

  function tfApply(el) {
    var id = el.getAttribute('data-tf'), st = tfState(id), rows = tfRows(el);
    var key = JSON.stringify(st), seen = el._tf;
    if (seen && seen.bar.isConnected && seen.key === key && seen.n === rows.length && seen.a === rows[0] && seen.z === rows[rows.length - 1]) return;
    var heads = el.tagName === 'TABLE' && el.tHead ? Array.prototype.map.call(el.tHead.rows[0].cells, function (c) { return c.textContent.trim(); }) : [];
    var cols = (el.getAttribute('data-tf-cols') || '').split(',').filter(Boolean).map(function (c) { var p = c.split('@'); return { label: p[0], attr: p[1] ? 'data-f-' + p[1] : '', i: heads.indexOf(p[0]) }; })
      .filter(function (c) { return c.attr || c.i !== -1; });
    var bar = seen && seen.bar.isConnected ? seen.bar : null;
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'tf-bar';
      bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Table filters'); bar.setAttribute('data-tf-for', id);
      bar.innerHTML = (el.getAttribute('data-tf-q') === '0' ? '' : '<input type="search" class="tf-q" placeholder="Search" aria-label="Search this table" autocomplete="off" value="' + esc(st.q) + '">') +
        cols.map(function (c) { return '<select class="tf-sel" data-col="' + esc(c.label) + '" aria-label="Filter by ' + esc(c.label.toLowerCase()) + '"></select>'; }).join('') +
        '<button type="button" class="btn sm tf-clear" hidden>Clear</button><span class="small muted tf-n" role="status"></span>';
      var spot = el.closest('.scroll') || el;
      spot.parentNode.insertBefore(bar, spot);
    }
    var vals = rows.map(function (r) { return r._tfv || (r._tfv = cols.map(function (c) { return (c.attr ? (r.getAttribute(c.attr) || '').split('|') : tfCell(r.cells[c.i])).filter(Boolean); })); });
    var shownSel = 0;
    cols.forEach(function (c, ci) {
      var s = bar.querySelector('.tf-sel[data-col="' + c.label + '"]'), set = {}, cur = st.sel[c.label] || '';
      vals.forEach(function (v) { v[ci].forEach(function (x) { set[x] = 1; }); });
      if (cur) set[cur] = 1;
      var list = Object.keys(set).sort(function (a, b) { return a.localeCompare(b, 'en', { numeric: true }); });
      var html = '<option value="">' + esc(c.label) + ': all</option>' + list.map(function (x) { return '<option value="' + esc(x) + '">' + esc(x) + '</option>'; }).join('');
      if (s._html !== html) { s.innerHTML = html; s._html = html; }
      s.value = cur;
      s.hidden = list.length < 2 && !cur;
      s.classList.toggle('on', !!cur);
      if (!s.hidden) shownSel++;
    });
    var q = st.q.toLowerCase().trim(), shown = 0, on = tfActive(st), hits = [];
    rows.forEach(function (r, i) {
      var ok = cols.every(function (c, ci) { return !st.sel[c.label] || vals[i][ci].indexOf(st.sel[c.label]) !== -1; }) && (!q || r.textContent.toLowerCase().indexOf(q) !== -1);
      if (r.hidden === ok) r.hidden = !ok;
      if (ok) { shown++; hits.push(r); }
    });
    tfPager(el, id, st, hits);
    key = JSON.stringify(st);
    if (el.tagName === 'TABLE') Array.prototype.forEach.call(el.querySelectorAll('tr[data-total]'), function (r) { r.hidden = on; });
    var msg = !on ? '' : shown ? fmtNum(shown) + ' of ' + fmtNum(rows.length) : 'Nothing matches';
    var ns = bar.querySelector('.tf-n'); if (ns.textContent !== msg) ns.textContent = msg;
    bar.querySelector('.tf-clear').hidden = !on;
    bar.hidden = !on && (rows.length < 5 || (!shownSel && !bar.querySelector('.tf-q')));
    if (on) el.setAttribute('data-tf-on', ''); else el.removeAttribute('data-tf-on');
    el._tf = { bar: bar, key: key, n: rows.length, a: rows[0], z: rows[rows.length - 1] };
  }
  // Shows one page of the matching rows, with a page selector under the table.
  function tfPager(el, id, st, hits) {
    var size = Number(el.getAttribute('data-tf-page')) || 0;
    if (!size) return;
    var spot = el.closest('.scroll') || el, nav = spot.nextElementSibling;
    if (!nav || !nav.classList.contains('tf-pages')) {
      nav = document.createElement('nav');
      nav.className = 'tf-pages';
      nav.setAttribute('aria-label', 'Pages'); nav.setAttribute('data-pages-for', id);
      spot.parentNode.insertBefore(nav, spot.nextSibling);
    }
    var pages = Math.ceil(hits.length / size) || 1, cur = Math.max(1, Math.min(pages, st.page || 1));
    st.page = cur;
    nav.hidden = pages < 2;
    if (pages < 2) { nav.innerHTML = ''; return; }
    var from = (cur - 1) * size;
    hits.forEach(function (r, i) { r.hidden = i < from || i >= from + size; });
    var btn = function (p, label, name, off) { return '<button type="button" class="pgbtn" data-page="' + p + '"' + (name ? ' aria-label="' + name + '"' : '') + (off ? ' disabled' : '') + (label === String(p) && p === cur ? ' aria-current="page"' : '') + '>' + label + '</button>'; };
    // Seven numbers in a row (three on phones), plus the first and last page.
    var span = window.matchMedia('(max-width: 640px)').matches ? 3 : 7;
    var lo = Math.max(1, Math.min(cur - (span - 1) / 2, pages - span + 1)), hi = lo + span - 1;
    var nums = '', last = 0;
    for (var p = 1; p <= pages; p++) {
      if (p !== 1 && p !== pages && (p < lo || p > hi)) continue;
      if (p - last === 2) nums += btn(p - 1, String(p - 1), 'Page ' + (p - 1));
      else if (p - last > 2) nums += '<span class="muted" aria-hidden="true">...</span>';
      nums += btn(p, String(p), 'Page ' + p);
      last = p;
    }
    nav.innerHTML = '<span class="small muted" role="status">' + fmtNum(from + 1) + ' to ' + fmtNum(Math.min(from + size, hits.length)) + ' of ' + fmtNum(hits.length) + '</span>' +
      '<span class="pgset">' + btn(cur - 1, 'Previous', '', cur === 1) + nums + btn(cur + 1, 'Next', '', cur === pages) + '</span>';
  }
  function tfAll() { Array.prototype.forEach.call(document.querySelectorAll('[data-tf]'), function (el) { try { tfApply(el); } catch (e) { console.warn('Table filter failed', e); } }); }

  document.addEventListener('input', function (e) {
    if (!e.target.classList || !e.target.classList.contains('tf-q')) return;
    tfState(e.target.closest('[data-tf-for]').getAttribute('data-tf-for')).q = e.target.value; tfState(e.target.closest('[data-tf-for]').getAttribute('data-tf-for')).page = 1; tfAll();
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'cm-school') { state.cmSchool = e.target.value; try { localStorage.setItem(cmKey(), state.cmSchool); } catch (err) { /* private mode */ } renderRoute(); var cs = $('#cm-school'); if (cs) cs.focus({ preventScroll: true }); return; }
    if (e.target.id === 'msg-pick') { if (e.target.value) location.hash = msgHref(e.target.value, 'cm'); return; }
    if (!e.target.classList || !e.target.classList.contains('tf-sel')) return;
    var st = tfState(e.target.closest('[data-tf-for]').getAttribute('data-tf-for')), c = e.target.getAttribute('data-col');
    if (e.target.value) st.sel[c] = e.target.value; else delete st.sel[c];
    st.page = 1;
    tfAll();
    ctSync();
  });
  document.addEventListener('click', function (e) {
    var pb = e.target.closest && e.target.closest('.pgbtn');
    if (pb && !pb.disabled) {
      var pn = pb.closest('.tf-pages'), pid = pn.getAttribute('data-pages-for'), word = pb.textContent;
      tfState(pid).page = Number(pb.getAttribute('data-page'));
      tfAll();
      // Keep the keyboard where it was, and bring the top of the list back into view.
      var again = Array.prototype.filter.call(pn.querySelectorAll('.pgbtn'), function (b) { return b.textContent === word && !b.disabled; })[0] || pn.querySelector('[aria-current]');
      if (again) again.focus({ preventScroll: true });
      var card = pn.closest('.card');
      if (card && card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      return;
    }
    var c = e.target.closest && e.target.closest('.tf-clear');
    if (!c) return;
    var bar = c.closest('[data-tf-for]');
    state.tf[bar.getAttribute('data-tf-for')] = { q: '', sel: {} };
    var q = bar.querySelector('.tf-q'); if (q) q.value = '';
    tfAll();
    ctSync();
    (q || bar.querySelector('.tf-sel') || bar).focus();
  });

  function initButtonFx() {
    tagButtons(document); tfAll();
    var queued = false;
    new MutationObserver(function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; tagButtons(document); tfAll(); });
    }).observe(document.body, { childList: true, subtree: true });

    // The fill grows from where the pointer came in.
    document.addEventListener('pointerover', function (e) {
      var b = e.target.closest && e.target.closest('.btn[data-fx="bad"], .btn[data-fx="good"]');
      if (!b || b.contains(e.relatedTarget)) return;
      var r = b.getBoundingClientRect();
      b.style.setProperty('--fx-x', (e.clientX - r.left) + 'px');
      b.style.setProperty('--fx-y', (e.clientY - r.top) + 'px');
    });

    // Magnetic pull: only with a mouse, and never when someone asked for less motion.
    if (!window.matchMedia('(pointer: fine)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var MAG = '.btn:not([disabled]), .iconbtn';
    var REACH = 28, PULL = 0.28, MAX = 7;
    var held = null, frame = 0, px = 0, py = 0;
    var release = function (b) { b.style.removeProperty('--mx'); b.style.removeProperty('--my'); b.classList.remove('mag-on'); };
    document.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      px = e.clientX; py = e.clientY;
      if (frame) return;
      frame = requestAnimationFrame(function () {
        frame = 0;
        // The button under the pointer, or one within reach of it, pulls toward the pointer.
        var near = null, best = REACH;
        var under = document.elementFromPoint(px, py);
        var hit = under && under.closest && under.closest(MAG);
        if (hit) near = hit;
        else {
          document.querySelectorAll('.btn.primary:not([disabled]), .btn[data-fx="good"]:not([disabled]), .btn[data-fx="bad"]:not([disabled]), .iconbtn').forEach(function (b) {
            var r = b.getBoundingClientRect();
            if (!r.width) return;
            var dx = Math.max(r.left - px, 0, px - r.right), dy = Math.max(r.top - py, 0, py - r.bottom);
            var d = Math.sqrt(dx * dx + dy * dy);
            if (d < best) { best = d; near = b; }
          });
        }
        if (held && held !== near) release(held);
        held = near;
        if (!near) return;
        var r = near.getBoundingClientRect();
        var mx = Math.max(-MAX, Math.min(MAX, (px - (r.left + r.width / 2)) * PULL));
        var my = Math.max(-MAX, Math.min(MAX, (py - (r.top + r.height / 2)) * PULL));
        near.classList.add('mag-on');
        near.style.setProperty('--mx', mx.toFixed(1) + 'px');
        near.style.setProperty('--my', my.toFixed(1) + 'px');
      });
    }, { passive: true });
    document.addEventListener('pointerleave', function () { if (held) { release(held); held = null; } });
    window.addEventListener('blur', function () { if (held) { release(held); held = null; } });
  }
  function start() {
    if ($('#splash')) showSplash();
    initButtonFx();
    if (!CFG.API_URL || !/^https:\/\//.test(CFG.API_URL)) { renderSetupNeeded(); return; }
    var saved = null;
    try { saved = sessionStorage.getItem('pangia_token'); } catch (e) { /* ignore */ }
    // Back from an email link: that login wins over any Google sign-in still saved in this tab.
    if (useDb() && /[?&]code=/.test(location.search)) { saved = null; try { sessionStorage.removeItem('pangia_token'); } catch (e) { /* ignore */ } }
    if (saved && tokenValid(saved)) { state.token = saved; boot(); }
    else if (useDb()) PangiaDB.hasSession().then(function (ok) { if (ok) bootFromDb(); else renderSignIn(); }, function () { renderSignIn(); });
    else renderSignIn();
    waitForGsi(initGsi);
  }

  start();
})();
