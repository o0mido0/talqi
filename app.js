/* =====================================================================
   تلقي — تطبيق المتجر. كل الشاشات بتترسم من هنا.
   الأقسام والاسم والرقم في config.js، والاتصال بقاعدة البيانات في db.js.
   ===================================================================== */
(function () {
  'use strict';

  var S = window.STORE || {};
  var CUR = S.currency || 'ج.م';
  var CATS = (S.categories || []).slice();
  var WA = String(S.whatsapp || '').replace(/\D/g, '');

  var CKEY = 'talqi_cart_v2';       /* السلة */
  var PKEY = 'talqi_products_v2';   /* نسخة المنتجات للطوارئ */
  var AKEY = 'talqi_auth_v1';       /* جلسة العميل */
  var PHONE_DOMAIN = 'phone.talqi.app';

  var state = {
    products: [],
    loading: true,
    source: '',        /* db | file | cache */
    cart: readCart(),
    auth: readAuth(),
    profile: null,
    lastOrder: null,
    cats: CATS.slice(),
    banners: [],
    ship: null,
    route: { name: 'home' }
  };

  /* ================= أدوات صغيرة ================= */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) { return Number(n || 0).toLocaleString('en-US') + ' ' + CUR; }
  function num(n) { return Number(n || 0); }
  function byId(id) {
    for (var i = 0; i < state.products.length; i++) { if (state.products[i].id === id) return state.products[i]; }
    return null;
  }
  function catName(id) {
    var list = state.cats || CATS;
    for (var i = 0; i < list.length; i++) { if (list[i].id === id) return list[i].name; }
    return '';
  }
  var SHIP_DEFAULT = {
    enabled: true,
    defaultFee: 65,
    defaultName: 'باقي المحافظات',
    zones: [
      { id: 'asyut', name: 'أسيوط', fee: 25, areas: 'اسيوط,أسيوط,ديروط,منفلوط,ابوتيج,أبوتيج,القوصية,صدفا,الغنايم,ساحل سليم,ابنوب,أبنوب,الفتح,البداري' },
      { id: 'near', name: 'محافظات قريبة', fee: 45, areas: 'المنيا,سوهاج,قنا,الاقصر,الأقصر,اسوان,أسوان,بني سويف,الفيوم,الوادي الجديد,البحر الاحمر' }
    ]
  };
  function shipCfg() {
    if (state.ship && Array.isArray(state.ship.zones) && state.ship.zones.length) return state.ship;
    return SHIP_DEFAULT;
  }
  function shipOn() { return shipCfg().enabled !== false; }
  function minShipFee() {
    var c = shipCfg(), m = null;
    for (var i = 0; i < c.zones.length; i++) {
      var f = num(c.zones[i].fee);
      if (m === null || f < m) m = f;
    }
    return m === null ? num(c.defaultFee) : m;
  }
  function feeFor(zoneId) {
    if (!shipOn()) return 0;
    var c = shipCfg();
    for (var i = 0; i < c.zones.length; i++) {
      if (String(c.zones[i].id) === String(zoneId)) return num(c.zones[i].fee);
    }
    return num(c.defaultFee);
  }
  function matchZone(text) {
    var t = norm(text);
    if (!t) return null;
    var c = shipCfg();
    for (var i = 0; i < c.zones.length; i++) {
      var areas = String(c.zones[i].areas || '').split(',');
      for (var j = 0; j < areas.length; j++) {
        var a = norm(areas[j]);
        if (a.length > 2 && t.indexOf(a) > -1) return c.zones[i];
      }
    }
    return null;
  }
  function zoneName(zoneId) {
    var c = shipCfg();
    for (var i = 0; i < c.zones.length; i++) {
      if (String(c.zones[i].id) === String(zoneId)) return c.zones[i].name;
    }
    return c.defaultName || 'باقي المحافظات';
  }
  function zoneOptions(selected) {
    var c = shipCfg(), out = '';
    for (var i = 0; i < c.zones.length; i++) {
      var z = c.zones[i];
      out += '<option value="' + esc(z.id) + '"' + (String(z.id) === String(selected) ? ' selected' : '') + '>' +
        esc(z.name) + ' — ' + money(z.fee) + '</option>';
    }
    out += '<option value=""' + (selected ? '' : ' selected') + '>' + esc(c.defaultName || 'باقي المحافظات') +
      ' — ' + money(c.defaultFee) + '</option>';
    return out;
  }

  function norm(s) {
    return String(s || '')
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[أإآا]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .toLowerCase().trim();
  }
  function digits(s) { return String(s || '').replace(/[^\d]/g, ''); }
  /* ---------- إشارات ضد الطلبات الآلية ---------- */
  var formAt = 0;
  function devId() {
    try {
      var d = localStorage.getItem('talqi_dev');
      if (!d) { d = 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); localStorage.setItem('talqi_dev', d); }
      return d;
    } catch (e) { return ''; }
  }
  function recentOrders() {
    try {
      var a = JSON.parse(localStorage.getItem('talqi_ord_ts') || '[]');
      var now = Date.now();
      return (Array.isArray(a) ? a : []).filter(function (t) { return now - t < 600000; });
    } catch (e) { return []; }
  }
  function noteOrder() {
    try {
      var a = recentOrders(); a.push(Date.now());
      localStorage.setItem('talqi_ord_ts', JSON.stringify(a.slice(-20)));
    } catch (e) {}
  }
  function fmtWhen(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    var h = d.getHours(), m = d.getMinutes();
    var ap = h < 12 ? 'ص' : 'م';
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return d.getDate() + ' ' + months[d.getMonth()] + ' • ' + h12 + ':' + (m < 10 ? '0' + m : m) + ' ' + ap;
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.className = 'toast show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, 2200);
  }

  /* ================= الأيقونات ================= */
  var ICONS = {
    home: '<path d="M4 11.2 12 4l8 7.2V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.6"/><rect x="13" y="4" width="7" height="7" rx="1.6"/><rect x="4" y="13" width="7" height="7" rx="1.6"/><rect x="13" y="13" width="7" height="7" rx="1.6"/>',
    bag: '<path d="M6 8h12l-1.2 11.2a1.6 1.6 0 0 1-1.6 1.4H8.8a1.6 1.6 0 0 1-1.6-1.4L6 8Z"/><path d="M9 8V6.4a3 3 0 0 1 6 0V8"/>',
    user: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.6-3.4 3.5-5.6 7-5.6s6.4 2.2 7 5.6"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    trash: '<path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/>',
    check: '<path d="M4 12.5l5 5L20 6.5"/>',
    truck: '<rect x="2.5" y="6.5" width="12" height="10" rx="1.6"/><path d="M14.5 10h3.6l3.4 3.4v3.1h-7"/><circle cx="7" cy="18.5" r="1.8"/><circle cx="17.5" cy="18.5" r="1.8"/>',
    shield: '<path d="M12 3l7 3v5.5c0 4.4-3 8-7 9.5-4-1.5-7-5.1-7-9.5V6z"/><path d="M9 12l2 2 4-4"/>',
    chat: '<path d="M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 20 17h-8l-5 3.5V17H4a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 4 5.5Z"/>',
    pin: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z"/><circle cx="12" cy="10" r="2.6"/>',
    box: '<path d="M12 3l8 4.2v9.6L12 21l-8-4.2V7.2z"/><path d="M4 7.2 12 11.5l8-4.3M12 11.5V21"/>',
    phone: '<path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.5 5.7 2 2 0 0 1 6.5 3.5Z"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9.5 8h5M9.5 12h5"/>',
    logout: '<path d="M15 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h9"/><path d="M18 12H9M15 8.5l3.5 3.5L15 15.5"/>',
    cart: '<circle cx="9" cy="20" r="1.6"/><circle cx="18" cy="20" r="1.6"/><path d="M3 4h2.2l2.6 10.4A1.6 1.6 0 0 0 9.4 15.6h8.9a1.6 1.6 0 0 0 1.6-1.2L21.5 7H6"/>'
  };
  function ico(name, size) {
    var s = size || 22;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (ICONS[name] || ICONS.bag) + '</svg>';
  }

  /* ================= السلة ================= */
  var memCart = {};
  function readCart() {
    try {
      var raw = localStorage.getItem(CKEY) || localStorage.getItem('souq_cart_v1');
      var o = raw ? JSON.parse(raw) : {};
      return (o && typeof o === 'object') ? o : {};
    } catch (e) { return memCart; }
  }
  function writeCart(c) {
    state.cart = c;
    try { localStorage.setItem(CKEY, JSON.stringify(c)); } catch (e) { memCart = c; }
    paintCount();
  }
  function cartQty() {
    var n = 0;
    for (var k in state.cart) { if (Object.prototype.hasOwnProperty.call(state.cart, k)) n += num(state.cart[k]); }
    return n;
  }
  function cartTotal() {
    var t = 0;
    for (var k in state.cart) {
      if (!Object.prototype.hasOwnProperty.call(state.cart, k)) continue;
      var p = byId(k); if (!p) continue;
      t += num(p.price) * num(state.cart[k]);
    }
    return t;
  }
  function cartLines() {
    var out = [];
    for (var k in state.cart) {
      if (!Object.prototype.hasOwnProperty.call(state.cart, k)) continue;
      var p = byId(k);
      if (!p) continue;
      out.push({ p: p, qty: num(state.cart[k]) });
    }
    return out;
  }
  function addToCart(id, qty) {
    var p = byId(id); if (!p) return;
    var q = num(qty) || 1;
    state.cart[id] = num(state.cart[id]) + q;
    if (state.cart[id] > 99) state.cart[id] = 99;
    writeCart(state.cart);
    toast('اتضاف للسلة');
  }
  function setQty(id, qty) {
    if (qty <= 0) delete state.cart[id]; else state.cart[id] = qty > 99 ? 99 : qty;
    writeCart(state.cart);
  }
  function paintCount() {
    var n = cartQty();
    ['cartDot', 'navDot'].forEach(function (id) {
      var e = $(id); if (!e) return;
      e.textContent = n > 9 ? '9+' : String(n);
      if (n > 0) e.removeAttribute('hidden'); else e.setAttribute('hidden', '');
    });
  }

  /* ================= حساب العميل ================= */
  function readAuth() {
    try { var a = JSON.parse(localStorage.getItem(AKEY) || 'null'); return (a && a.uid) ? a : null; }
    catch (e) { return null; }
  }
  function saveAuth(a) {
    state.auth = a;
    try { if (a) localStorage.setItem(AKEY, JSON.stringify(a)); else localStorage.removeItem(AKEY); } catch (e) {}
  }
  function isEmail(s) { return String(s || '').indexOf('@') > -1; }
  function toEmail(s) {
    s = String(s || '').trim();
    if (isEmail(s)) return s.toLowerCase();
    return digits(s) + '@' + PHONE_DOMAIN;
  }
  function toPhone(s) {
    s = String(s || '').trim();
    return isEmail(s) ? '' : digits(s);
  }
  function token() {
    if (!state.auth) return Promise.resolve(null);
    if (Date.now() < state.auth.expiresAt - 60000) return Promise.resolve(state.auth.idToken);
    return window.fbRefresh(state.auth.refreshToken).then(function (d) {
      state.auth.idToken = d.idToken;
      state.auth.refreshToken = d.refreshToken || state.auth.refreshToken;
      state.auth.expiresAt = d.expiresAt;
      saveAuth(state.auth);
      return state.auth.idToken;
    }).catch(function () { saveAuth(null); state.profile = null; return null; });
  }
  function authError(err) {
    var c = String((err && err.message) || '');
    if (c.indexOf('EMAIL_EXISTS') > -1) return 'الرقم أو الإيميل ده متسجل قبل كده. جرّب تدخل.';
    if (c.indexOf('EMAIL_NOT_FOUND') > -1 || c.indexOf('INVALID_PASSWORD') > -1 || c.indexOf('INVALID_LOGIN_CREDENTIALS') > -1) return 'الإيميل أو الباسورد غلط.';
    if (c.indexOf('WEAK_PASSWORD') > -1) return 'الباسورد لازم يكون 6 حروف أو أرقام على الأقل.';
    if (c.indexOf('INVALID_EMAIL') > -1) return 'الإيميل أو رقم الموبايل مش مظبوط.';
    if (c.indexOf('OPERATION_NOT_ALLOWED') > -1) return 'فتح الحسابات مقفول دلوقتي.';
    if (c.indexOf('TOO_MANY_ATTEMPTS') > -1) return 'محاولات كتير. استنى شوية وجرّب تاني.';
    if (c.indexOf('PERMISSION_DENIED') > -1) return 'مش مسموح. جرّب تدخل تاني.';
    if (c.indexOf('MISSING_PASSWORD') > -1) return 'اكتب الباسورد.';
    return 'حصلت مشكلة. جرّب تاني.';
  }
  function loadProfile() {
    if (!state.auth) return Promise.resolve(null);
    return token().then(function (t) {
      if (!t) return null;
      return window.fsGet('talqi_users', state.auth.uid, t).then(function (d) {
        state.profile = d || null; return state.profile;
      }).catch(function () { state.profile = null; return null; });
    });
  }
  function saveProfile(patch) {
    if (!state.auth) return Promise.resolve(null);
    var p = state.profile || {};
    for (var k in patch) { if (Object.prototype.hasOwnProperty.call(patch, k)) p[k] = patch[k]; }
    p.updatedAt = new Date();
    state.profile = p;
    return token().then(function (t) {
      if (!t) return p;
      return window.fsSet('talqi_users', state.auth.uid, p, t).then(function () { return p; })
        .catch(function () { return p; });
    });
  }

  /* ================= تحميل المنتجات ================= */
  function cleanList(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (p) {
      return p && p.id && p.name && isFinite(Number(p.price));
    }).map(function (p) {
      return {
        id: String(p.id),
        name: String(p.name),
        cat: p.cat ? String(p.cat) : '',
        price: Number(p.price),
        old: p.old ? Number(p.old) : 0,
        img: p.img ? String(p.img) : '',
        desc: (p.desc || p.descr) ? String(p.desc || p.descr) : '',
        sample: p.sample === true,
        available: p.available !== false,
        sort: num(p.sort)
      };
    }).filter(function (p) { return p.available; });
  }
  function loadCatalogue() {
    var fromDb = function () {
      if (!window.fsList) return Promise.reject(new Error('no db'));
      return window.fsList(window.FB.colProducts, null, 300).then(function (rows) {
        rows.sort(function (a, b) {
          if (num(a.sort) !== num(b.sort)) return num(a.sort) - num(b.sort);
          return String(a.name || '').localeCompare(String(b.name || ''));
        });
        return rows;
      });
    };
    var fromFile = function () {
      return fetch('products.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (d) { return Array.isArray(d) ? d : (d && d.products); });
    };
    return fromDb().then(function (rows) {
      state.source = 'db'; return rows;
    }).catch(function () {
      return fromFile().then(function (rows) { state.source = 'file'; return rows; });
    }).then(function (rows) {
      var raw = Array.isArray(rows) ? rows : [];
      var cats = raw.filter(function (r) { return r && r.kind === 'cat' && r.hidden !== true; });
      var bans = raw.filter(function (r) { return r && r.kind === 'banner' && r.hidden !== true; });
      var bySort = function (a, b) { return num(a.sort) - num(b.sort); };
      if (cats.length) {
        state.cats = cats.sort(bySort).map(function (c) {
          return { id: String(c.id), name: String(c.name || ''), icon: String(c.icon || ''), img: String(c.img || '') };
        });
      } else {
        state.cats = CATS.slice();
      }
      var setDoc = raw.filter(function (r) { return r && r.kind === 'settings'; })[0];
      if (setDoc) {
        if (setDoc.storeName) { S.name = String(setDoc.storeName); }
        if (setDoc.slogan) { S.slogan = String(setDoc.slogan); }
        if (setDoc.intro) { S.intro = String(setDoc.intro); }
        try { document.title = S.name + ' — ' + (S.slogan || 'المتجر'); } catch (e) {}
      }
      var shipDoc = raw.filter(function (r) { return r && r.kind === 'shipping'; })[0];
      state.ship = shipDoc ? {
        enabled: shipDoc.enabled !== false,
        defaultFee: num(shipDoc.defaultFee),
        defaultName: String(shipDoc.defaultName || 'باقي المحافظات'),
        zones: Array.isArray(shipDoc.zones) ? shipDoc.zones.map(function (z) {
          return { id: String(z.id || ''), name: String(z.name || ''), areas: String(z.areas || ''), fee: num(z.fee) };
        }) : []
      } : null;
      state.banners = bans.sort(bySort).map(function (b) {
        return {
          id: String(b.id),
          slot: String(b.slot || 'hero'),
          title: String(b.title || ''),
          sub: String(b.sub || ''),
          img: String(b.img || ''),
          link: String(b.link || '')
        };
      });
      var list = cleanList(raw.filter(function (r) { return !r || !r.kind || r.kind === 'product'; }));
      state.products = list;
      state.loading = false;
      try { localStorage.setItem(PKEY, JSON.stringify(list)); } catch (e) {}
    }).catch(function () {
      var cached = null;
      try { cached = JSON.parse(localStorage.getItem(PKEY) || 'null'); } catch (e) { cached = null; }
      state.products = cleanList(cached);
      state.cats = CATS.slice();
      state.banners = [];
      state.source = 'cache';
      state.loading = false;
    });
  }

  /* ================= مكوّنات ================= */
  function searchForm(q, id) {
    return '<form class="search" data-act="search-form" role="search">' +
      '<span style="display:flex;color:var(--ink-3)">' + ico('search', 19) + '</span>' +
      '<input id="' + (id || 'q') + '" name="q" type="search" inputmode="search" autocomplete="off" ' +
      'placeholder="دوّر على منتج…" aria-label="ابحث في المنتجات" value="' + esc(q || '') + '">' +
      '</form>';
  }

  function pcard(p, opts) {
    opts = opts || {};
    var off = p.old && p.old > p.price ? Math.round((1 - p.price / p.old) * 100) : 0;
    var cls = 'pcard' + (opts.wide ? ' wide' : '');
    return '<a class="' + cls + '" href="#/p/' + encodeURIComponent(p.id) + '">' +
      '<div class="pcard-img">' +
        (p.img ? '<img src="' + esc(p.img) + '" alt="' + esc(p.name) + '" loading="lazy" decoding="async">' : '<div style="height:100%;display:grid;place-items:center;color:var(--ink-3)">' + ico('bag', 34) + '</div>') +
        (off ? '<span class="off">-' + off + '%</span>' : '') +
        (p.sample && S.showSampleBadges !== false ? '<span class="tag-sample">تجريبي</span>' : '') +
      '</div>' +
      '<div class="pcard-body">' +
        '<p class="pcard-name">' + esc(p.name) + '</p>' +
        '<div class="pcard-price"><span class="price">' + money(p.price) + '</span>' +
          (off ? '<span class="old">' + money(p.old) + '</span>' : '') + '</div>' +
      '</div>' +
      '<button class="pcard-add" type="button" data-act="add" data-id="' + esc(p.id) + '" aria-label="أضف ' + esc(p.name) + ' للسلة">' + ico('plus', 19) + '</button>' +
      '</a>';
  }

  function grid(list) {
    if (!list.length) {
      return '<div class="empty">' + ico('search', 40) + '<p>مفيش منتجات هنا دلوقتي.</p></div>';
    }
    return '<div class="grid">' + list.map(function (p) { return pcard(p); }).join('') + '</div>';
  }

  function statusLabel(k) {
    return { new: 'تم الطلب', contacted: 'تم التأكيد', shipped: 'في الطريق', delivered: 'تم التسليم', canceled: 'ملغي' }[k] || 'تم الطلب';
  }
  function histAt(o, status) {
    var h = Array.isArray(o.history) ? o.history : [];
    for (var i = h.length - 1; i >= 0; i--) {
      if (h[i] && h[i].status === status && h[i].at) return h[i].at;
    }
    return status === 'new' ? o.createdAt : '';
  }
  function timeline(o) {
    var st = o.status || 'new';
    if (st === 'canceled') {
      return '<div class="tl"><div class="tl-row on cancel"><span class="tl-dot"></span>' +
        '<span class="tl-name">ملغي</span><span class="tl-when">' + fmtWhen(histAt(o, 'canceled') || o.createdAt) + '</span></div></div>';
    }
    var steps = [{ k: 'new', l: 'تم الطلب' }, { k: 'contacted', l: 'تم التأكيد' }, { k: 'shipped', l: 'في الطريق' }, { k: 'delivered', l: 'تم التسليم' }];
    var idx = 0;
    for (var i = 0; i < steps.length; i++) if (steps[i].k === st) idx = i;
    return '<div class="tl">' + steps.map(function (sp, i) {
      var done = idx >= i;
      var when = done ? histAt(o, sp.k) : '';
      return '<div class="tl-row' + (done ? ' on' : '') + '"><span class="tl-dot"></span>' +
        '<span class="tl-name">' + sp.l + '</span>' +
        '<span class="tl-when">' + (when ? fmtWhen(when) : '') + '</span></div>';
    }).join('') + '</div>';
  }

  /* ================= الهيدر والشريط ================= */
  function header(r, v) {
    var cartBtn = '<a class="hdr-btn" href="#/cart" aria-label="السلة">' + ico('cart', 21) +
      '<span class="dot" id="cartDot" hidden>0</span></a>';
    if (r.name === 'home') {
      return '<header class="hdr"><div class="hdr-in">' +
        '<a class="logo" href="#/">' + esc(S.name || 'تلقي') + '</a>' + searchForm('', 'q') + cartBtn +
        '</div></header>';
    }
    var back = '<a class="hdr-back" href="' + (v.back || '#/') + '" aria-label="رجوع">' + ico('back', 20) + '</a>';
    if (r.name === 'search') {
      return '<header class="hdr"><div class="hdr-in">' + back +
        searchForm(r.q || '', 'sq') + cartBtn + '</div></header>';
    }
    return '<header class="hdr"><div class="hdr-in">' + back +
      '<span class="hdr-title">' + esc(v.heading || 'تلقي') + '</span>' +
      (v.cart === false ? '' : cartBtn) + '</div></header>';
  }

  /* ---------- هيدر الديسكتوب (شاشة كبيرة) ---------- */
  function dtop(r) {
    var cats = (state.cats || []).slice(0, 7).map(function (c) {
      var on = (r.name === 'category' && String(r.id) === String(c.id)) ? ' class="on"' : '';
      return '<a href="#/c/' + esc(c.id) + '"' + on + '>' + esc(c.name) + '</a>';
    }).join('');
    var n = cartQty();
    return '<header class="dtop"><div class="dtop-in">' +
      '<a class="dtop-logo" href="#/">' + esc(S.name || 'تلقي') + '</a>' +
      '<form class="dsearch" data-act="search-form" role="search">' +
        '<input id="dq" name="q" type="search" placeholder="دور على منتج…" aria-label="بحث">' +
        '<button type="submit" aria-label="ابحث">' + ico('search', 19) + '</button>' +
      '</form>' +
      '<nav class="dcats" aria-label="أقسام المتجر">' + cats + '</nav>' +
      '<a class="dcart" href="#/cart" aria-label="السلة">' + ico('cart', 22) +
        '<span>السلة</span>' + (n ? '<b>' + n + '</b>' : '') + '</a>' +
      '</div></header>';
  }

  function nav(r) {
    var active = { home: 'home', category: 'cats', search: 'cats', cats: 'cats', offers: 'cats', cart: 'cart', account: 'account', orders: 'account' }[r.name] || '';
    function item(key, href, label, icon) {
      var cur = active === key ? ' aria-current="page"' : '';
      var dot = key === 'cart' ? '<span class="b-dot" id="navDot" hidden>0</span>' : '';
      return '<a href="' + href + '"' + cur + '>' + dot + ico(icon, 23) + '<span>' + label + '</span></a>';
    }
    return '<nav class="bnav" aria-label="التنقل">' +
      item('home', '#/', 'الرئيسية', 'home') +
      item('cats', '#/cats', 'الأقسام', 'grid') +
      item('cart', '#/cart', 'السلة', 'cart') +
      item('account', '#/account', 'حسابي', 'user') +
      '</nav>';
  }

  /* ================= الشاشات ================= */
  var views = {};

  views.home = function () {
    var offers = state.products.filter(function (p) { return p.old > p.price; });
    var html = '';

    var hero = (state.banners || []).filter(function (b) { return b.slot === 'hero'; })[0];
    if (hero && (hero.img || hero.title)) {
      html += '<a class="hero' + (hero.img ? ' hero-img' : '') + '" href="' + esc(hero.link || '#/cats') + '"' +
        (hero.img ? ' style="background-image:linear-gradient(180deg,rgba(10,79,68,.15),rgba(10,79,68,.72)),url(' + esc(hero.img) + ')"' : '') + '>' +
        '<span class="hero-kicker">' + esc(S.name || 'تلقي') + '</span>' +
        '<h1>' + esc(hero.title || S.slogan || '') + '</h1>' +
        (hero.sub ? '<p>' + esc(hero.sub) + '</p>' : '') +
        '</a>';
    } else {
      html += '<section class="hero">' +
        '<span class="hero-kicker">توصيل لكل مكان في أسيوط</span>' +
        '<h1>' + esc(S.slogan || 'كل اللي البيت محتاجه في مكان واحد') + '</h1>' +
        '<p>' + esc(S.intro || '') + '</p>' +
        '<a class="hero-cta" href="#/cats">اتفرج على الأقسام</a>' +
        '</section>';
    }

    html += '<div class="trust">' +
      '<div>' + ico('truck', 20) + 'توصيل للباب</div>' +
      '<div>' + ico('shield', 20) + 'دفع عند الاستلام</div>' +
      '<div>' + ico('chat', 20) + 'متابعة على واتساب</div>' +
      '</div>';

    html += '<section class="sec"><div class="sec-head"><h2 class="sec-title">الأقسام</h2>' +
      '<a class="sec-link" href="#/cats">كل الأقسام</a></div>' + catTiles() + '</section>';

    var offBan = (state.banners || []).filter(function (b) { return b.slot === 'offers'; })[0];
    if (offers.length) {
      html += '<section class="sec"><div class="sec-head"><h2 class="sec-title">' +
        esc(offBan && offBan.title ? offBan.title : 'عروض النهاردة') + '</h2>' +
        '<a class="sec-link" href="' + esc(offBan && offBan.link ? offBan.link : '#/offers') + '">شوف الكل</a></div>' +
        (offBan && offBan.img ? '<a href="' + esc(offBan.link || '#/offers') + '" class="rowban"><img src="' + esc(offBan.img) + '" alt="' + esc(offBan.title || '') + '" loading="lazy"></a>' : '') +
        '<div class="row">' + offers.slice(0, 8).map(function (p) { return pcard(p, { wide: true }); }).join('') + '</div></section>';
    }

    var newBan = (state.banners || []).filter(function (b) { return b.slot === 'new'; })[0];
    var newest = state.products.slice().sort(function (a, b) { return b.sort - a.sort; }).slice(0, 8);
    if (newest.length > 3) {
      html += '<section class="sec"><div class="sec-head"><h2 class="sec-title">' +
        esc(newBan && newBan.title ? newBan.title : 'وصل جديد') + '</h2></div>' +
        (newBan && newBan.img ? '<a href="' + esc(newBan.link || '#/') + '" class="rowban"><img src="' + esc(newBan.img) + '" alt="' + esc(newBan.title || '') + '" loading="lazy"></a>' : '') +
        '<div class="row">' + newest.map(function (p) { return pcard(p, { wide: true }); }).join('') + '</div></section>';
    }

    html += '<section class="sec"><div class="sec-head"><h2 class="sec-title">كل المنتجات</h2>' +
      '<span class="muted">' + state.products.length + ' منتج</span></div>' +
      grid(state.products) + '</section>';

    if (hasSamples()) html += '<p class="samples">' + esc(S.samplesNote || '') + '</p>';
    html += footer();
    return { html: html, title: '' };
  };

  function catTiles() {
    var list = state.cats || CATS;
    if (!list.length) return '';
    var icons = { home: 'box', tech: 'phone', care: 'shield', kids: 'grid' };
    return '<div class="cats">' + list.map(function (c) {
      var inner = c.img
        ? '<span class="cat-ico has-img"><img src="' + esc(c.img) + '" alt="" loading="lazy"></span>'
        : '<span class="cat-ico">' + ico(c.icon || icons[c.id] || 'grid', 26) + '</span>';
      return '<a class="cat" href="#/c/' + encodeURIComponent(c.id) + '">' + inner +
        '<span class="cat-name">' + esc(c.name) + '</span></a>';
    }).join('') + '</div>';
  }

  views.cats = function () {
    var html = '<div class="sec-head" style="margin-top:14px"><h2 class="sec-title">كل الأقسام</h2></div>' +
      '<div class="list-card">' + (state.cats || CATS).map(function (c) {
        var n = state.products.filter(function (p) { return p.cat === c.id; }).length;
        return '<a class="list-item" href="#/c/' + encodeURIComponent(c.id) + '">' +
          '<span class="li-ico">' + ico('grid', 19) + '</span>' +
          '<span class="li-t">' + esc(c.name) + '<span class="li-s">' + n + ' منتج</span></span>' +
          '<span class="chev">' + ico('back', 18) + '</span></a>';
      }).join('') + '</div>' +
      '<div class="sec"><div class="sec-head"><h2 class="sec-title">كل المنتجات</h2></div>' + grid(state.products) + '</div>' + footer();
    return { html: html, heading: 'الأقسام', back: '#/' };
  };

  views.category = function (r) {
    var list = state.products.filter(function (p) { return p.cat === r.id; });
    var html = '<div class="sec-head" style="margin-top:14px"><h2 class="sec-title">' + esc(catName(r.id) || 'قسم') + '</h2>' +
      '<span class="muted">' + list.length + ' منتج</span></div>' + grid(list) + footer();
    return { html: html, heading: catName(r.id) || 'قسم', back: '#/cats' };
  };

  views.offers = function () {
    var list = state.products.filter(function (p) { return p.old > p.price; });
    return {
      html: '<div class="sec-head" style="margin-top:14px"><h2 class="sec-title">عروض النهاردة</h2>' +
        '<span class="muted">' + list.length + ' منتج</span></div>' + grid(list) + footer(),
      heading: 'العروض', back: '#/'
    };
  };

  views.search = function (r) {
    var q = r.q || '';
    var list = q ? filterProducts(q) : [];
    var html = '<div id="sres" style="margin-top:14px">' + searchResults(q, list) + '</div>' + footer();
    return {
      html: html, heading: 'البحث', back: '#/', cart: false, q: q,
      after: function () {
        var input = $('sq');
        if (!input) return;
        try { input.focus(); input.setSelectionRange(input.value.length, input.value.length); } catch (e) {}
        input.addEventListener('input', function () {
          var v = input.value;
          var box = $('sres'); if (box) box.innerHTML = searchResults(v, v ? filterProducts(v) : []);
          try { history.replaceState(null, '', '#/s?q=' + encodeURIComponent(v)); } catch (e) {}
        });
      }
    };
  };

  function filterProducts(q) {
    var n = norm(q);
    return state.products.filter(function (p) {
      return norm(p.name).indexOf(n) > -1 || norm(p.desc).indexOf(n) > -1 || norm(catName(p.cat)).indexOf(n) > -1;
    });
  }

  function searchResults(q, list) {
    if (!q) return '<div class="empty">' + ico('search', 40) + '<p>اكتب اسم منتج وندوّرلك عليه.</p></div>';
    if (!list.length) return '<div class="empty">' + ico('search', 40) + '<p>مفيش منتج بالاسم ده. جرّب كلمة تانية.</p></div>';
    return '<p class="muted" style="margin:0 0 10px">' + list.length + ' نتيجة لـ «' + esc(q) + '»</p>' + grid(list);
  }

  views.product = function (r) {
    var p = byId(r.id);
    if (!p) {
      return {
        html: '<div class="empty" style="margin-top:24px">' + ico('bag', 40) + '<p>المنتج ده مش موجود.</p></div>' +
          '<div style="margin-top:14px"><a class="btn btn-soft btn-block" href="#/">رجوع للمتجر</a></div>',
        heading: 'منتج', back: '#/'
      };
    }
    var off = p.old && p.old > p.price ? Math.round((1 - p.price / p.old) * 100) : 0;
    var inCart = num(state.cart[p.id]);
    var html = '<div class="pdp">' +
      '<div class="pdp-img">' +
        (p.img ? '<img src="' + esc(p.img) + '" alt="' + esc(p.name) + '">' : '') +
        (off ? '<span class="off">-' + off + '%</span>' : '') +
        (p.sample && S.showSampleBadges !== false ? '<span class="tag-sample">تجريبي</span>' : '') +
      '</div>' +
      '<h1>' + esc(p.name) + '</h1>' +
      '<div class="pdp-price"><span class="price">' + money(p.price) + '</span>' +
        (off ? '<span class="old">' + money(p.old) + '</span><span class="off">وفّر ' + money(p.old - p.price) + '</span>' : '') +
      '</div>' +
      (p.cat ? '<p class="muted" style="margin:6px 0 0">' + esc(catName(p.cat)) + '</p>' : '') +
      (p.desc ? '<p class="pdp-desc">' + esc(p.desc) + '</p>' : '') +
      '<div class="pdp-meta">' +
        '<span>' + ico('truck', 18) + 'توصيل لكل مكان</span>' +
        '<span>' + ico('shield', 18) + esc(S.payNote || 'الدفع عند الاستلام') + '</span>' +
        '<span>' + ico('chat', 18) + 'طلب على واتساب</span>' +
      '</div>' +
      '<div style="margin-top:18px"><button class="btn btn-accent btn-block" type="button" data-act="buy" data-id="' + esc(p.id) + '">اشتري دلوقتي</button></div>' +
      (inCart ? '<p class="hint" style="text-align:center">في سلتك ' + inCart + ' من المنتج ده</p>' : '') +
      '<p class="samples" style="background:#fff;border-color:var(--line);color:var(--ink-2)">' + esc(S.delivery || '') + '</p>' +
      '</div>';
    var buybar = '<div class="buybar">' +
      '<div class="qty"><button type="button" data-act="pq-" aria-label="أقل">' + ico('minus', 18) + '</button>' +
      '<span id="pq">1</span>' +
      '<button type="button" data-act="pq+" aria-label="أكتر">' + ico('plus', 18) + '</button></div>' +
      '<button class="btn btn-primary" type="button" data-act="add-qty" data-id="' + esc(p.id) + '">أضف للسلة</button>' +
      '</div>';
    return { html: html, buybar: buybar, heading: '', back: '#/', cart: true, title: p.name };
  };

  views.cart = function () {
    var lines = cartLines();
    if (!lines.length) {
      return {
        html: '<div class="empty" style="margin-top:24px">' + ico('cart', 42) +
          '<p>السلة فاضية.</p><div style="margin-top:14px"><a class="btn btn-primary" href="#/">اتفرج على المنتجات</a></div></div>' + footer(),
        heading: 'السلة', back: '#/', cart: false
      };
    }
    var html = '<div class="cart-grid"><div class="cart-lines">' + lines.map(function (l) {
      return '<div class="line">' +
        '<div class="line-img">' + (l.p.img ? '<img src="' + esc(l.p.img) + '" alt="" loading="lazy">' : '') + '</div>' +
        '<div class="line-body">' +
          '<div class="line-name">' + esc(l.p.name) + '</div>' +
          '<div class="line-foot">' +
            '<div class="qty">' +
              '<button type="button" data-act="q-" data-id="' + esc(l.p.id) + '" aria-label="أقل">' + ico('minus', 16) + '</button>' +
              '<span>' + l.qty + '</span>' +
              '<button type="button" data-act="q+" data-id="' + esc(l.p.id) + '" aria-label="أكتر">' + ico('plus', 16) + '</button>' +
            '</div>' +
            '<span class="price">' + money(l.p.price * l.qty) + '</span>' +
          '</div>' +
        '</div>' +
        '<button class="line-x" type="button" data-act="rm" data-id="' + esc(l.p.id) + '" aria-label="امسح">' + ico('trash', 17) + '</button>' +
      '</div>';
    }).join('') + '</div>' +
    '<div class="summary">' +
      '<div class="summary-row"><span>عدد القطع</span><span>' + cartQty() + '</span></div>' +
      '<div class="summary-row"><span>الشحن</span><span>' + (shipOn() ? ('من ' + money(minShipFee()) + ' حسب المنطقة') : 'مجاني') + '</span></div>' +
      '<div class="summary-row total"><span>الإجمالي</span><span class="price">' + money(cartTotal()) + '</span></div>' +
      '<a class="btn btn-primary btn-block cart-cta" href="#/checkout">إتمام الطلب</a>' +
    '</div></div>' +
    '<p class="hint">' + esc(S.payNote || 'الدفع عند الاستلام') + '</p>' + footer();
    var buybar = '<div class="buybar"><div style="flex:1"><div class="muted small">الإجمالي</div>' +
      '<div class="price" style="font-size:18px">' + money(cartTotal()) + '</div></div>' +
      '<a class="btn btn-primary" style="flex:1.2" href="#/checkout">إتمام الطلب</a></div>';
    return { html: html, buybar: buybar, heading: 'السلة', back: '#/', cart: false };
  };

  views.checkout = function () {
    formAt = Date.now();
    var lines = cartLines();
    if (!lines.length) {
      return { html: '<div class="empty" style="margin-top:24px">' + ico('cart', 42) + '<p>السلة فاضية.</p></div>', heading: 'إتمام الطلب', back: '#/cart', cart: false };
    }
    var p = state.profile || {};
    var lastAddr = (p.addresses && p.addresses.length) ? p.addresses[0] : '';
    var prePhone = p.phone || (state.auth && !isEmail(state.auth.email) ? digits(state.auth.email.split('@')[0]) : '');
    var html = '<div class="co-grid">' +
      '<div class="co-form">' +
      '<form class="form" id="checkoutForm" novalidate>' +
        '<label class="field"><span>الاسم</span>' +
          '<input id="fName" name="name" autocomplete="name" placeholder="اسمك اللي هنكلمك بيه" value="' + esc(p.name || '') + '"></label>' +
        '<label class="field"><span>رقم الموبايل</span>' +
          '<input id="fPhone" name="phone" inputmode="tel" dir="ltr" autocomplete="tel" placeholder="01xxxxxxxxx" value="' + esc(prePhone) + '"></label>' +
        '<label class="field"><span>العنوان بالتفصيل</span>' +
          '<textarea id="fAddr" name="address" placeholder="الشارع، رقم العمارة، الدور، علامة مميزة">' + esc(lastAddr) + '</textarea></label>' +
        (shipOn() ? '<label class="field"><span>منطقة التوصيل</span><select id="fZone">' + zoneOptions('') + '</select></label>' : '') +
        '<label class="field"><span>ملاحظات (اختياري)</span>' +
          '<input id="fNote" name="note" placeholder="وقت مناسب للتوصيل أو أي حاجة تحب تقولها"></label>' +
        '<div aria-hidden="true" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">' +
          '<label>العنوان التاني<input id="fHp" name="hp" type="text" tabindex="-1" autocomplete="off"></label>' +
        '</div>' +
        (state.auth ? '<label class="list-item" style="padding:6px 2px;gap:8px;border:0"><input type="checkbox" id="fSave" checked style="width:20px;height:20px;accent-color:#0f6b5c"><span class="li-t" style="font-weight:600">احفظ العنوان ده لحسابي</span></label>' : '') +
        '<p class="msg err" id="cMsg" hidden></p>' +
        '<button class="btn btn-primary btn-block" id="cBtn" type="submit">تأكيد الطلب</button>' +
        '<p class="hint">الطلب بيتسجل عندنا الأول، وبعدين بنفتحلك واتساب تبعته وتأكد معانا. ' + esc(S.payNote || '') + '</p>' +
      '</form></div>' +
      '<div class="summary">' +
        '<div class="summary-row"><span>المنتجات (' + cartQty() + ')</span><span>' + money(cartTotal()) + '</span></div>' +
        '<div class="summary-row"><span>الشحن</span><span id="shipLine">' + money(shipOn() ? feeFor('') : 0) + '</span></div>' +
        '<div class="summary-row total"><span>الإجمالي</span><span class="price" id="grandLine">' + money(cartTotal() + (shipOn() ? feeFor('') : 0)) + '</span></div>' +
      '</div></div>';
    return {
      html: html, heading: 'إتمام الطلب', back: '#/cart', cart: false,
      after: function () {
        var sel = $('fZone'), addr = $('fAddr');
        function refresh() {
          var fee = shipOn() ? feeFor(sel ? sel.value : '') : 0;
          if ($('shipLine')) $('shipLine').textContent = money(fee);
          if ($('grandLine')) $('grandLine').textContent = money(cartTotal() + fee);
        }
        if (sel) sel.addEventListener('change', refresh);
        if (addr) addr.addEventListener('input', function () {
          var z = matchZone(addr.value);
          if (z && sel) { sel.value = z.id; refresh(); }
        });
        refresh();
      }
    };
  };

  views.done = function () {
    var o = state.lastOrder || {};
    var html = '<div class="done">' +
      '<div class="done-ico">' + ico('check', 40) + '</div>' +
      '<h1>وصلنا طلبك</h1>' +
      '<p>سجلناه باسمك، وهنكلمك على الرقم اللي كتبته عشان نأكد العنوان والميعاد.</p>' +
      (o.code ? '<div class="done-code">' + esc(o.code) + '</div>' : '') +
      '</div>' +
      '<div style="margin-top:18px;display:flex;flex-direction:column;gap:10px">' +
        (o.wa ? '<a class="btn btn-primary btn-block" href="' + esc(o.wa) + '" target="_blank" rel="noopener">ابعت الطلب على واتساب</a>' : '') +
        (state.auth ? '<a class="btn btn-ghost btn-block" href="#/orders">تابع طلباتي</a>' : '<a class="btn btn-ghost btn-block" href="#/account">اعمل حساب وتابع طلبك</a>') +
        '<a class="btn btn-soft btn-block" href="#/">كمّل تسوق</a>' +
      '</div>' + footer();
    return { html: html, heading: 'تم الطلب', back: '#/', cart: false };
  };

  var authMode = 'in';

  views.account = function () {
    if (!state.auth) {
      authMode = 'in';
      var html = '<div style="margin-top:18px">' +
        '<h1 style="font-size:20px;margin:0 0 4px">حسابي</h1>' +
        '<p class="muted" style="margin:0">ادخل برقم موبايلك أو إيميلك عشان تتابع طلباتك.</p>' +
        '<div class="tabs" role="tablist">' +
          '<button type="button" role="tab" data-act="tab" data-tab="in" aria-selected="true">دخول</button>' +
          '<button type="button" role="tab" data-act="tab" data-tab="up" aria-selected="false">حساب جديد</button>' +
        '</div>' +
        '<form class="form" id="authForm" novalidate>' +
          '<label class="field" id="nameField" hidden><span>الاسم</span><input id="aName" autocomplete="name" placeholder="اسمك"></label>' +
          '<label class="field"><span>الموبايل أو الإيميل</span><input id="aId" autocomplete="username" dir="ltr" placeholder="01xxxxxxxxx أو name@mail.com"></label>' +
          '<label class="field"><span>الباسورد</span><input id="aPass" type="password" autocomplete="current-password" dir="ltr" placeholder="6 حروف على الأقل"></label>' +
          '<p class="msg err" id="aMsg" hidden></p>' +
          '<button class="btn btn-primary btn-block" id="aBtn" type="submit">دخول</button>' +
          '<p class="hint">الحساب بيخليك تشوف طلباتك وحالتها في أي وقت، وبيحفظ عنوانك للمرة الجاية.</p>' +
        '</form></div>' + footer();
      return { html: html, heading: 'حسابي', back: '#/', cart: false };
    }
    var p = state.profile || {};
    var initial = (p.name || 'ت').trim().charAt(0);
    var ident = isEmail(state.auth.email) ? state.auth.email : digits(state.auth.email.split('@')[0]);
    var html = '<div style="margin-top:16px" class="profile">' +
      '<span class="avatar">' + esc(initial) + '</span>' +
      '<span style="flex:1;min-width:0"><b>' + esc(p.name || 'أهلاً بيك') + '</b><span>' + esc(ident) + '</span></span>' +
      '</div>' +
      '<div class="list-card">' +
        '<a class="list-item" href="#/orders"><span class="li-ico">' + ico('receipt', 19) + '</span>' +
          '<span class="li-t">طلباتي<span class="li-s">تابع طلباتك وحالتها</span></span><span class="chev">' + ico('back', 18) + '</span></a>' +
        '<div class="list-item" style="display:block"><span class="li-t" style="display:flex;gap:8px;align-items:center">' + ico('pin', 18) + 'عناويني</span>' +
          '<div class="li-s" style="margin-top:6px">' +
            (p.addresses && p.addresses.length ? p.addresses.map(function (a) { return '<div style="padding:6px 0;border-bottom:1px dashed var(--line)">' + esc(a) + '</div>'; }).join('') : 'مفيش عناوين محفوظة — أول طلب هيتحفظ لوحده.') +
          '</div></div>' +
        '<a class="list-item" href="#/cart"><span class="li-ico">' + ico('cart', 19) + '</span>' +
          '<span class="li-t">سلتي<span class="li-s">' + cartQty() + ' قطعة</span></span><span class="chev">' + ico('back', 18) + '</span></a>' +
        '<button class="list-item" type="button" data-act="logout"><span class="li-ico" style="background:#fdecea;color:#c0392b">' + ico('logout', 19) + '</span>' +
          '<span class="li-t">تسجيل الخروج</span></button>' +
      '</div>' +
      '<p class="hint" style="text-align:center">' + esc(S.name) + ' • ' + esc(S.slogan || '') + '</p>' + footer();
    return { html: html, heading: 'حسابي', back: '#/', cart: false };
  };

  views.orders = function () {
    if (!state.auth) {
      return {
        html: '<div class="empty" style="margin-top:24px">' + ico('receipt', 42) +
          '<p>ادخل بحسابك عشان تشوف طلباتك.</p><div style="margin-top:14px"><a class="btn btn-primary" href="#/account">دخول أو حساب جديد</a></div></div>',
        heading: 'طلباتي', back: '#/account', cart: false
      };
    }
    var html = '<div id="ordersBox" style="margin-top:14px">' +
      '<div class="muted" style="padding:14px 0">بنجيب طلباتك…</div></div>';
    return {
      html: html, heading: 'طلباتي', back: '#/account', cart: false,
      after: function () { renderOrders(); }
    };
  };

  function renderOrders() {
    var box = $('ordersBox'); if (!box) return;
    token().then(function (t) {
      if (!t) throw new Error('NOAUTH');
      return window.fsQueryEq(window.FB.colOrders, 'uid', state.auth.uid, t, 50);
    }).then(function (rows) {
      rows.sort(function (a, b) {
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });
      if (!rows.length) {
        box.innerHTML = '<div class="empty">' + ico('receipt', 40) +
          '<p>لسه مفيش طلبات على الحساب ده.</p><div style="margin-top:14px"><a class="btn btn-primary" href="#/">اطلب حاجة</a></div></div>';
        return;
      }
      box.innerHTML = rows.map(orderCard).join('');
    }).catch(function () {
      box.innerHTML = '<div class="empty">' + ico('receipt', 40) +
        '<p>مقدرناش نجيب الطلبات دلوقتي. جرّب تاني.</p>' +
        '<div style="margin-top:14px"><button class="btn btn-ghost" data-act="reload-orders">جرّب تاني</button></div></div>';
    });
  }

  function orderCard(o) {
    var st = o.status || 'new';
    var track = timeline(o);
    var items = Array.isArray(o.items) ? o.items : [];
    return '<div class="ocard">' +
      '<div class="ocard-top">' +
        '<span class="ocard-code">' + esc(o.code || '') + '</span>' +
        '<span class="pill ' + esc(st) + '">' + statusLabel(st) + '</span>' +
      '</div>' +
      '<div class="ocard-when">' + fmtWhen(o.createdAt) + '</div>' +
      '<div class="ocard-items">' + items.map(function (it) {
        var c = byId(it.id);
        var nm = c ? c.name : it.name;
        var pr = c ? num(c.price) : num(it.price);
        return '<div class="ocard-item"><span>' + esc(nm) + ' × ' + num(it.qty) + '</span>' +
          '<span>' + money(pr * num(it.qty)) + '</span></div>';
      }).join('') + '</div>' +
      '<div class="ocard-total"><span>المنتجات</span><span class="price">' + money(items.reduce(function (s, it) {
        var c = byId(it.id);
        return s + (c ? num(c.price) : num(it.price)) * num(it.qty);
      }, 0)) + '</span></div>' +
      (num(o.shipFee) > 0 ? '<div class="ocard-total" style="border-top:0;padding-top:2px"><span>الشحن' +
        (o.shipZone ? ' — ' + esc(o.shipZone) : '') + '</span><span>' + money(o.shipFee) + '</span></div>' : '') +
      '<div class="ocard-total" style="border-top:1px dashed var(--line);margin-top:6px;padding-top:8px"><span>الإجمالي</span><span class="price">' +
        money(num(o.total) || items.reduce(function (s2, it) {
          var c2 = byId(it.id);
          return s2 + (c2 ? num(c2.price) : num(it.price)) * num(it.qty);
        }, 0) + num(o.shipFee)) + '</span></div>' +
      track +
      '</div>';
  }

  function footer() {
    return '<footer class="foot"><b>' + esc(S.name || 'تلقي') + '</b>' +
      '<div>' + esc(S.payNote || '') + ' • ' + esc(S.delivery || '') + '</div>' +
      '<div class="small">الأسعار بالجنيه المصري</div>' +
      '<div class="foot-links">' +
        '<a href="about.html">مين إحنا</a>' +
        '<a href="returns.html">الاستبدال والاسترجاع</a>' +
        '<a href="terms.html">الشروط والأحكام</a>' +
      '</div>' +
      '</footer>';
  }

  function hasSamples() {
    for (var i = 0; i < state.products.length; i++) { if (state.products[i].sample === true) return true; }
    return false;
  }

  /* ================= التوجيه ================= */
  function parseRoute() {
    var h = String(location.hash || '').replace(/^#\/?/, '');
    var qi = h.indexOf('?');
    var qs = '';
    if (qi > -1) { qs = h.slice(qi + 1); h = h.slice(0, qi); }
    var parts = h.split('/').filter(Boolean);
    var params = {};
    qs.split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('=');
      if (i < 0) return;
      params[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' '));
    });
    var name = parts[0] || 'home';
    var map = { c: 'category', p: 'product', s: 'search', cart: 'cart', checkout: 'checkout', done: 'done', account: 'account', orders: 'orders', cats: 'cats', offers: 'offers' };
    name = map[name] || 'home';
    return { name: name, id: parts[1] ? decodeURIComponent(parts[1]) : '', q: params.q || '' };
  }

  function render() {
    var r = parseRoute();
    state.route = r;
    var v = (views[r.name] || views.home)(r) || {};
    var app = $('app');
    app.innerHTML = dtop(r) + header(r, v) + '<main class="wrap">' + (v.html || '') + '</main>' +
      (v.buybar ? '' : nav(r)) + (v.buybar || '');
    app.setAttribute('data-route', r.name);
    app.style.paddingBottom = v.buybar ? '96px' : '';
    document.title = (v.title ? v.title + ' — ' : (v.heading ? v.heading + ' — ' : '')) + 'تلقي';
    window.scrollTo(0, 0);
    paintCount();
    if (v.after) v.after();
  }

  /* ================= الأحداث ================= */
  document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!a) return;
    var act = a.getAttribute('data-act');
    var id = a.getAttribute('data-id');

    if (act === 'add') { addToCart(id, 1); ev.preventDefault(); return; }
    if (act === 'add-qty') {
      var pq = $('pq');
      addToCart(id, pq ? num(pq.textContent) : 1);
      if (pq) pq.textContent = '1';
      ev.preventDefault(); return;
    }
    if (act === 'buy') { addToCart(id, 1); location.hash = '#/checkout'; ev.preventDefault(); return; }
    if (act === 'q+' || act === 'q-') {
      var cur = num(state.cart[id]);
      setQty(id, act === 'q+' ? cur + 1 : cur - 1);
      render();
      ev.preventDefault(); return;
    }
    if (act === 'rm') { setQty(id, 0); render(); toast('اتشال من السلة'); ev.preventDefault(); return; }
    if (act === 'pq+' || act === 'pq-') {
      var el = $('pq'); if (!el) return;
      var n = num(el.textContent) + (act === 'pq+' ? 1 : -1);
      if (n < 1) n = 1; if (n > 99) n = 99;
      el.textContent = String(n);
      ev.preventDefault(); return;
    }
    if (act === 'tab') {
      authMode = a.getAttribute('data-tab');
      var tabs = document.querySelectorAll('.tabs [data-act="tab"]');
      Array.prototype.forEach.call(tabs, function (b) {
        b.setAttribute('aria-selected', b === a ? 'true' : 'false');
      });
      var nf = $('nameField'); if (nf) { if (authMode === 'up') nf.removeAttribute('hidden'); else nf.setAttribute('hidden', ''); }
      var btn = $('aBtn'); if (btn) btn.textContent = authMode === 'up' ? 'اعمل حساب' : 'دخول';
      var ps = $('aPass'); if (ps) ps.setAttribute('autocomplete', authMode === 'up' ? 'new-password' : 'current-password');
      ev.preventDefault(); return;
    }
    if (act === 'logout') {
      saveAuth(null); state.profile = null;
      toast('خرجت من الحساب');
      render();
      ev.preventDefault(); return;
    }
    if (act === 'reload-orders') { renderOrders(); ev.preventDefault(); return; }
  });

  document.addEventListener('submit', function (ev) {
    var f = ev.target;
    if (f.getAttribute('data-act') === 'search-form') {
      ev.preventDefault();
      var q = f.querySelector('input[name=q]');
      var v = q ? q.value.trim() : '';
      if (location.hash.indexOf('#/s') === 0) {
        var box = $('sres');
        if (box) box.innerHTML = searchResults(v, v ? filterProducts(v) : []);
        try { history.replaceState(null, '', '#/s?q=' + encodeURIComponent(v)); } catch (e) {}
      } else {
        location.hash = '#/s?q=' + encodeURIComponent(v);
      }
      if (q) q.blur();
      return;
    }
    if (f.id === 'authForm') { ev.preventDefault(); doAuth(); return; }
    if (f.id === 'checkoutForm') { ev.preventDefault(); doCheckout(); return; }
  });

  function doAuth() {
    var idv = ($('aId') || {}).value || '';
    var pass = ($('aPass') || {}).value || '';
    var nm = ($('aName') || {}).value || '';
    var msg = $('aMsg'), btn = $('aBtn');
    function fail(t) {
      if (msg) { msg.textContent = t; msg.removeAttribute('hidden'); }
      if (btn) { btn.disabled = false; btn.textContent = authMode === 'up' ? 'اعمل حساب' : 'دخول'; }
    }
    if (!idv.trim()) return fail('اكتب رقم الموبايل أو الإيميل.');
    if (String(pass).length < 6) return fail('الباسورد لازم يكون 6 حروف أو أرقام على الأقل.');
    if (authMode === 'up' && nm.trim().length < 2) return fail('اكتب اسمك.');
    if (msg) msg.setAttribute('hidden', '');
    if (btn) { btn.disabled = true; btn.textContent = 'لحظة…'; }

    var email = toEmail(idv);
    var mode = authMode;
    var p = mode === 'up'
      ? window.fbSignUp(email, pass).then(function (s) {
          saveAuth(s);
          return saveProfile({ name: nm.trim(), phone: toPhone(idv) || '' });
        })
      : window.fbSignIn(email, pass).then(function (s) {
          saveAuth(s);
          return loadProfile();
        });

    p.then(function () {
      toast(mode === 'up' ? 'اتعمل حسابك' : 'أهلاً بيك');
      if (location.hash === '#/account') render(); else location.hash = '#/account';
    }).catch(function (e) { fail(authError(e)); });
  }

  function doCheckout() {
    var name = ($('fName') || {}).value || '';
    var phone = digits(($('fPhone') || {}).value || '');
    var addr = ($('fAddr') || {}).value || '';
    var note = ($('fNote') || {}).value || '';
    var hp = ($('fHp') || {}).value || '';
    var save = $('fSave');
    var msg = $('cMsg'), btn = $('cBtn');
    function fail(t) {
      if (msg) { msg.textContent = t; msg.removeAttribute('hidden'); }
      if (btn) { btn.disabled = false; btn.textContent = 'تأكيد الطلب'; }
    }

    if (hp.trim()) return fail('مش قادرين نسجل الطلب ده. جرّب تاني أو ابعته على واتساب.');
    if (formAt && Date.now() - formAt < 3000) return fail('استنى لحظة صغيرة وجرّب تاني.');
    if (recentOrders().length >= 3) return fail('عندك طلبات كتير في وقت قصير. كمّل معانا على واتساب.');
    if (name.trim().length < 2) return fail('اكتب اسمك.');
    if (phone.length < 8) return fail('اكتب رقم موبايل صح.');
    if (addr.trim().length < 5) return fail('اكتب العنوان بالتفصيل عشان نوصلك.');
    var lines = cartLines();
    if (!lines.length) return fail('السلة فاضية.');

    if (msg) msg.setAttribute('hidden', '');
    if (btn) { btn.disabled = true; btn.textContent = 'بنسجل طلبك…'; }

    var zoneSel = $('fZone');
    if (shipOn() && !zoneSel) return fail('اختار منطقة التوصيل.');
    var shipFee = shipOn() ? feeFor(zoneSel ? zoneSel.value : '') : 0;
    var shipZone = shipOn() ? zoneName(zoneSel ? zoneSel.value : '') : '';
    var items = lines.map(function (l) { return { id: l.p.id, name: l.p.name, price: num(l.p.price), qty: l.qty }; });
    var itemsTotal = items.reduce(function (s, it) { return s + it.price * it.qty; }, 0);
    var total = itemsTotal + shipFee;
    var code = 'TQ-' + String(Date.now()).slice(-6);
    var payload = {
      code: code,
      uid: state.auth ? state.auth.uid : null,
      name: name.trim(),
      phone: phone,
      address: addr.trim(),
      note: note.trim(),
      items: items,
      count: items.reduce(function (s, it) { return s + it.qty; }, 0),
      itemsTotal: itemsTotal,
      shipZone: shipZone,
      shipFee: shipFee,
      total: total,
      status: 'new',
      source: 'web',
      hp: hp.trim(),
      elapsed: formAt ? Math.round((Date.now() - formAt) / 1000) : 0,
      device: devId(),
      createdAt: new Date()
    };

    var waText = 'طلب جديد من تلقي — ' + code + '\n' +
      'الاسم: ' + payload.name + '\n' +
      'الموبايل: ' + phone + '\n' +
      'العنوان: ' + payload.address + '\n' +
      (note.trim() ? 'ملاحظات: ' + note.trim() + '\n' : '') +
      (shipOn() ? ('الشحن (' + shipZone + '): ' + money(shipFee) + '\n') : '') +
      'الطلب:\n' + items.map(function (it) {
        return '• ' + it.name + ' × ' + it.qty + ' = ' + money(it.price * it.qty);
      }).join('\n') + '\n' +
      'الإجمالي: ' + money(total);
    var wa = WA ? ('https://wa.me/' + WA + '?text=' + encodeURIComponent(waText)) : '';

    token().then(function (t) {
      return window.fsAdd(window.FB.colOrders, payload, t);
    }).then(function () {
      if (state.auth && save && save.checked) {
        var list = ((state.profile || {}).addresses || []).slice();
        var at = list.indexOf(payload.address);
        if (at > -1) list.splice(at, 1);
        list.unshift(payload.address);
        saveProfile({ name: payload.name, phone: phone, addresses: list.slice(0, 5) });
      }
      state.lastOrder = { code: code, wa: wa, total: total };
      noteOrder();
      writeCart({});
      if (location.hash === '#/done') render(); else location.hash = '#/done';
      setTimeout(function () {
        if (wa) { try { window.open(wa, '_blank'); } catch (e) {} }
      }, 600);
    }).catch(function () {
      if (msg) { msg.textContent = 'مقدرناش نسجل الطلب ده على السيرفر. لو المنتجات اللي في الطلب كتير، قسّمه على أكتر من طلب صغير، أو ابعته على واتساب على طول.'; msg.removeAttribute('hidden'); }
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'ابعت الطلب على واتساب';
        btn.onclick = function () { if (wa) window.location.href = wa; };
      }
    });
  }

  /* ================= البداية ================= */
  var booted = false;
  function boot() {
    if (booted) return;
    booted = true;
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem(PKEY) || 'null'); } catch (e) { cached = null; }
    var list = cleanList(cached);
    if (list.length) {
      state.products = list;
      state.loading = false;
      state.source = 'cache';
      render();
    }
    if (state.auth) {
      loadProfile().then(function () { render(); });
    }
    loadCatalogue().then(function () { render(); });
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  window.addEventListener('hashchange', render);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
