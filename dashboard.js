/* ================================================================
   تلقي — لوحة التحكم (الطلبات + المنتجات).
   الدخول بإيميل وباسورد، والجلسة بتتحفظ على الجهاز ده بس.
   ================================================================ */
(function () {
  'use strict';

  var S = window.STORE || {};
  var CUR = S.currency || 'ج.م';
  var CATS = S.categories || [];
  var SESSION_KEY = 'talqi_admin_session_v1';

  var STATUSES = [
    { key: 'new', label: 'تم الطلب' },
    { key: 'contacted', label: 'تم التأكيد' },
    { key: 'shipped', label: 'في الطريق' },
    { key: 'delivered', label: 'تم التسليم' },
    { key: 'canceled', label: 'ملغي' }
  ];

  var state = {
    session: null,
    orders: [],
    products: [],
    filter: 'all',
    tab: 'orders',
    editing: null,
    photoBlob: null
  };

  /* ---------- أدوات ---------- */
  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) { return Number(n || 0).toLocaleString('en-US') + ' ' + CUR; }
  function catName(id) {
    for (var i = 0; i < CATS.length; i++) if (CATS[i].id === id) return CATS[i].name;
    return 'منتجات';
  }
  var toastTimer;
  function toast(msg) {
    var t = el('dashToast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function statusLabel(k) {
    for (var i = 0; i < STATUSES.length; i++) if (STATUSES[i].key === k) return STATUSES[i].label;
    return k;
  }
  function two(n) { return n < 10 ? '0' + n : String(n); }
  function fmtWhen(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var now = new Date();
    var hm = d.getHours() % 12 || 12;
    var time = hm + ':' + two(d.getMinutes()) + ' ' + (d.getHours() < 12 ? 'ص' : 'م');
    var sameDay = d.toDateString() === now.toDateString();
    var y = new Date(now.getTime() - 864e5);
    if (sameDay) return 'النهاردة ' + time;
    if (d.toDateString() === y.toDateString()) return 'امبارح ' + time;
    return two(d.getDate()) + '/' + two(d.getMonth() + 1) + ' ' + time;
  }
  function digits(s) { return String(s || '').replace(/[^\d]/g, ''); }
  function waHref(phone) {
    var p = digits(phone);
    if (p.indexOf('0') === 0) p = '20' + p.slice(1);
    return 'https://wa.me/' + p;
  }
  function waOrderHref(o) {
    var p = digits(o.phone);
    if (p.indexOf('0') === 0) p = '20' + p.slice(1);
    var lines = orderLines(o).map(function (l) {
      return '• ' + l.name + ' × ' + l.qty + ' = ' + money(l.price * l.qty);
    });
    var txt = 'طلب ' + (o.code || '') + '\n' + lines.join('\n') + '\nالإجمالي: ' + money(orderCatalogueTotal(o));
    return 'https://wa.me/' + p + '?text=' + encodeURIComponent(txt);
  }
  function telHref(phone) { return 'tel:' + String(phone || '').replace(/\s/g, ''); }

  /* ---------- الجلسة ---------- */
  function saveSession(s) {
    state.session = s;
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) {}
  }
  function clearSession() {
    state.session = null;
    try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
  }
  function loadSession() {
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      return (s && s.refreshToken) ? s : null;
    } catch (e) { return null; }
  }

  function signIn(email, pass) {
    return fbSignIn(email, pass).then(function (d) {
      saveSession({
        idToken: d.idToken,
        refreshToken: d.refreshToken,
        expiresAt: d.expiresAt,
        email: d.email || email
      });
      return state.session;
    });
  }

  function refreshSession() {
    var s = state.session || loadSession();
    if (!s || !s.refreshToken) return Promise.reject(new Error('no session'));
    return fbRefresh(s.refreshToken).then(function (d) {
      saveSession({
        idToken: d.idToken,
        refreshToken: d.refreshToken,
        expiresAt: d.expiresAt,
        email: s.email
      });
      return state.session;
    });
  }

  /* بينفذ طلب على قاعدة البيانات بتوكن الدخول، ويجدده لو انتهى */
  function withToken(fn) {
    var s = state.session;
    if (!s) return Promise.reject(new Error('no session'));
    function run() { return fn(state.session.idToken); }
    if (s.expiresAt && s.expiresAt - 60000 < Date.now()) {
      return refreshSession().then(run);
    }
    return run().catch(function (err) {
      if (err && (err.status === 401 || err.status === 403)) {
        return refreshSession().then(run);
      }
      throw err;
    });
  }

  /* ---------- الشاشات ---------- */
  function showLogin(msg, ok) {
    el('loginView').hidden = false;
    el('dashView').hidden = true;
    var m = el('loginMsg');
    if (msg) { m.textContent = msg; m.hidden = false; m.className = 'msg' + (ok ? ' ok' : ''); }
    else { m.hidden = true; }
  }
  function showDash() {
    el('loginView').hidden = true;
    el('dashView').hidden = false;
    el('whoami').textContent = state.session.email || '';
    renderAll();
  }

  /* ---------- الطلبات ---------- */
  function loadOrders() {
    return withToken(function (t) {
      return fsQueryDesc(window.FB.colOrders, 'createdAt', t, 300);
    }).then(function (rows) { state.orders = rows || []; });
  }

  function dayStart(d) {
    var x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }

  function renderStats() {
    var now = new Date();
    var today = dayStart(now);
    var monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    var dayC = 0, dayT = 0, monC = 0, monT = 0;
    state.orders.forEach(function (o) {
      if (o.status === 'canceled') return;
      var t = new Date(o.createdAt);
      var amt = orderCatalogueTotal(o);
      if (t >= monthStart) { monC++; monT += amt; }
      if (t >= today) { dayC++; dayT += amt; }
    });
    el('statDayCount').textContent = dayC;
    el('statDayTotal').textContent = money(dayT);
    el('statMonCount').textContent = monC;
    el('statMonTotal').textContent = money(monT);
  }

  function renderFilters() {
    var counts = { all: state.orders.length };
    STATUSES.forEach(function (s) { counts[s.key] = 0; });
    state.orders.forEach(function (o) { counts[o.status] = (counts[o.status] || 0) + 1; });

    var suspect = state.orders.filter(function (o) { return orderFlags(o).length > 0; }).length;
    var html = '<button type="button" data-f="all" aria-pressed="' + (state.filter === 'all') + '">' +
      'الكل <span class="n">' + counts.all + '</span></button>' +
      '<button type="button" class="sus" data-f="suspect" aria-pressed="' + (state.filter === 'suspect') + '">' +
      'مشبوه <span class="n">' + suspect + '</span></button>';
    STATUSES.forEach(function (s) {
      html += '<button type="button" data-f="' + s.key + '" aria-pressed="' + (state.filter === s.key) + '">' +
        s.label + ' <span class="n">' + (counts[s.key] || 0) + '</span></button>';
    });
    el('filters').innerHTML = html;
  }

  /* الحقيقة من الكتالوج: بنجيب اسم وسعر المنتج بالـ id، مش اللي الطلب بعته */
  function catOf(id) {
    for (var i = 0; i < state.products.length; i++) {
      if (String(state.products[i].id) === String(id)) return state.products[i];
    }
    return null;
  }
  function lineTruth(it) {
    var qty = Number(it.qty || 1);
    var sentName = String(it.name || '');
    var sentPrice = Number(it.price || 0);
    var c = catOf(it.id);
    if (!c) return { name: sentName, price: sentPrice, qty: qty, missing: true, nameBad: false, priceBad: false };
    var catName = String(c.name || '');
    var catPrice = Number(c.price || 0);
    return {
      name: catName, price: catPrice, qty: qty, missing: false,
      nameBad: sentName !== catName, priceBad: Math.abs(sentPrice - catPrice) > 0.001
    };
  }
  function orderLines(o) {
    var items = Array.isArray(o.items) ? o.items : [];
    return items.map(lineTruth);
  }
  /* إشارات الطلب المشبوه: بوت أو كتالوج مختلف */
  var SIGNALS_SINCE = Date.parse('2026-12-20T13:29:00+02:00');
  function orderFlags(o) {
    var f = [];
    var old = new Date(o.createdAt || 0).getTime() < SIGNALS_SINCE;
    if (!old) {
      var hp = (o.hp == null ? '' : String(o.hp)).trim();
      if (hp) f.push('خانة مخفية متملية');
      var el = Number(o.elapsed);
      if (!isFinite(el) || el < 3) f.push('اتسجل في أقل من 3 ثواني');
      if (!o.device) f.push('من غير جهاز معروف');
    }
    var lines = orderLines(o);
    if (lines.some(function (l) { return l.missing || l.nameBad || l.priceBad; })) f.push('سطر مش مطابق للكتالوج');
    if (Math.abs(orderCatalogueTotal(o) - Number(o.total || 0)) > 0.001) f.push('الإجمالي مختلف عن الكتالوج');
    return f;
  }
  function orderCatalogueTotal(o) {
    return orderLines(o).reduce(function (s, l) { return s + l.price * l.qty; }, 0);
  }
  function itemsHtml(items) {
    if (!Array.isArray(items) || !items.length) return '';
    var rows = items.map(function (it) {
      var l = lineTruth(it);
      var bad = l.missing || l.nameBad || l.priceBad;
      var warn = l.missing ? 'المنتج مش في الكتالوج'
        : (l.nameBad && l.priceBad) ? 'الاسم والسعر مختلفين عن الكتالوج'
        : l.nameBad ? 'الاسم مختلف عن الكتالوج'
        : l.priceBad ? 'السعر مختلف عن الكتالوج' : '';
      return '<div class="o-item' + (bad ? ' bad' : '') + '">' +
        '<span class="nm">' + esc(l.name) + (bad ? ' <b class="flag">⚠ ' + esc(warn) + '</b>' : '') + '</span>' +
        '<span class="qty">' + l.qty + ' ×</span>' +
        '<span class="pr">' + money(l.qty * l.price) + '</span>' +
      '</div>';
    }).join('');
    return '<div class="o-items">' + rows + '</div>';
  }

  function orderHtml(o) {
    var st = o.status || 'new';
    var statusBtns = STATUSES.map(function (s) {
      return '<button type="button" data-status="' + s.key + '" data-id="' + o.id + '" aria-pressed="' +
        (st === s.key) + '">' + s.label + '</button>';
    }).join('');
    return '<article class="order ' + esc(st) + '" data-order="' + o.id + '">' +
      (function () {
        var fl = orderFlags(o);
        return fl.length ? '<div class="o-flag">⚠ مشبوه: ' + esc(fl.join(' · ')) + '</div>' : '';
      })() +
      '<div class="o-head">' +
        '<span class="o-no">' + (o.code ? esc(o.code) : 'طلب #' + esc(o.id)) + '</span>' +
        '<span class="o-time">' + esc(fmtWhen(o.createdAt)) + '</span>' +
        '<span class="pill ' + esc(st) + '">' + esc(statusLabel(st)) + '</span>' +
      '</div>' +
      '<div class="o-cust">' +
        '<span class="o-name">' + esc(o.name) + '</span>' +
        '<span class="o-actions">' +
          '<a href="' + esc(telHref(o.phone)) + '">اتصال</a>' +
          '<a class="wa" href="' + esc(waOrderHref(o)) + '" target="_blank" rel="noopener">واتساب</a>' +
        '</span>' +
      '</div>' +
      '<p class="o-addr">' + esc(o.address) + '<br><span dir="ltr">' + esc(o.phone) + '</span></p>' +
      (o.note ? '<p class="o-note">ملاحظات: ' + esc(o.note) + '</p>' : '') +
      itemsHtml(o.items) +
      (function () {
        var cat = orderCatalogueTotal(o);
        var ship = Number(o.shipFee || 0);
        var sentItems = (o.itemsTotal === 0 || o.itemsTotal) ? Number(o.itemsTotal) : Number(o.total || 0) - ship;
        var diff = Math.abs(cat - sentItems) > 0.001;
        return '<div class="o-total"><span>المنتجات حسب الكتالوج</span><span class="amt">' + money(cat) + '</span></div>' +
          (ship > 0 ? '<div class="o-total" style="border-top:0"><span>الشحن' + (o.shipZone ? ' — ' + esc(o.shipZone) : '') + '</span><span class="amt">' + money(ship) + '</span></div>' : '') +
          '<div class="o-total" style="border-top:1px dashed var(--line)"><span>الإجمالي</span><span class="amt">' + money(Number(o.total || 0)) + '</span></div>' +
          (diff ? '<div class="o-warn">⚠ الطلب وصل بإجمالي منتجات ' + money(sentItems) + ' — يتحصّل ' + money(cat) + ' حسب أسعار الكتالوج</div>' : '');
      })() +
      '<div class="o-status">' + statusBtns +
        '<button type="button" class="del" data-del="' + o.id + '">حذف</button>' +
      '</div>' +
    '</article>';
  }

  function renderOrders() {
    renderStats();
    renderFilters();
    var list = state.orders.filter(function (o) {
      if (state.filter === 'suspect') return orderFlags(o).length > 0;
      return state.filter === 'all' || o.status === state.filter;
    });
    el('ordersList').innerHTML = list.map(orderHtml).join('');
    el('ordersBlank').hidden = list.length > 0;
  }

  function setStatus(id, status) {
    var o = state.orders.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!o) return;
    var before = o.status;
    var hist = Array.isArray(o.history) ? o.history.slice() : [];
    hist.push({ status: status, at: new Date().toISOString() });
    o.status = status;
    o.history = hist;
    renderOrders();
    withToken(function (t) {
      return fsPatch(window.FB.colOrders, id, { status: status, history: hist, updatedAt: new Date() }, t);
    }).then(function () {
      toast('الحالة اتغيرت لـ ' + statusLabel(status));
    }).catch(function () {
      o.status = before;
      renderOrders();
      toast('ماعرفتش أحفظ التغيير — جرّب تاني');
    });
  }

  function deleteOrder(id) {
    var o = state.orders.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!o) return;
    if (!confirm('تحذف الطلب #' + id + ' نهائي؟')) return;
    withToken(function (t) { return fsDelete(window.FB.colOrders, id, t); })
      .then(function () {
        state.orders = state.orders.filter(function (x) { return String(x.id) !== String(id); });
        renderOrders();
        toast('الطلب اتحذف');
      })
      .catch(function () { toast('ماعرفتش أحذف الطلب'); });
  }

  /* ---------- المنتجات ---------- */
  function loadProducts() {
    return withToken(function (t) {
      return fsList(window.FB.colProducts, t, 300);
    }).then(function (rows) {
      rows = rows.filter(function (r) { return !r.kind || r.kind === 'product'; });
      rows.sort(function (a, b) {
        var sa = Number(a.sort || 0), sb = Number(b.sort || 0);
        if (sa !== sb) return sa - sb;
        return String(a.name || '').localeCompare(String(b.name || ''));
      });
      state.products = rows;
    });
  }

  function prodHtml(p) {
    var img = p.img
      ? '<img src="' + esc(p.img) + '" alt="" loading="lazy">'
      : 'صورة';
    var old = Number(p.old || 0) > 0
      ? '<span class="off"> قبل: <s>' + money(p.old) + '</s></span>' : '';
    return '<div class="prod' + (p.available === false ? ' off' : '') + '" data-prod="' + esc(p.id) + '">' +
      '<div class="thumb">' + img + '</div>' +
      '<div class="info">' +
        '<p class="nm">' + esc(p.name) + '</p>' +
        '<div class="meta">' + esc(catName(p.cat)) + '</div>' +
        '<div><span class="price">' + money(p.price) + '</span>' + old + '</div>' +
      '</div>' +
      '<div class="side">' +
        '<button type="button" data-toggle="' + esc(p.id) + '">' +
          (p.available === false ? 'مخفي — أظهره' : 'متوفر — اخفيه') + '</button>' +
        '<button type="button" data-edit="' + esc(p.id) + '">تعديل</button>' +
        '<button type="button" data-pdel="' + esc(p.id) + '">حذف</button>' +
      '</div>' +
    '</div>';
  }

  function renderProducts() {
    el('productsList').innerHTML = state.products.map(prodHtml).join('');
    el('productsBlank').hidden = state.products.length > 0;
  }

  function renderAll() {
    renderOrders();
    renderProducts();
  }

  function toggleAvailable(id) {
    var p = state.products.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!p) return;
    var next = p.available === false;
    p.available = next;
    renderProducts();
    withToken(function (t) {
      return fsPatch(window.FB.colProducts, id, { available: next, updatedAt: new Date() }, t);
    }).then(function () {
      toast(next ? 'المنتج بقى ظاهر في المتجر' : 'المنتج اتخبى من المتجر');
    }).catch(function () {
      p.available = !next;
      renderProducts();
      toast('ماعرفتش أحفظ التغيير');
    });
  }

  function deleteProduct(id) {
    var p = state.products.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!p) return;
    if (!confirm('تحذف «' + p.name + '» نهائي؟')) return;
    withToken(function (t) { return fsDelete(window.FB.colProducts, id, t); })
      .then(function () {
        state.products = state.products.filter(function (x) { return String(x.id) !== String(id); });
        renderProducts();
        toast('المنتج اتحذف');
      })
      .catch(function () { toast('ماعرفتش أحذف المنتج'); });
  }

  /* ---------- شيت المنتج ---------- */
  function openSheet(p) {
    state.editing = p || null;
    state.photoBlob = null;
    el('sheetTitle').firstChild.textContent = (p ? 'تعديل المنتج' : 'منتج جديد');
    el('pName').value = p ? p.name : '';
    el('pPrice').value = p ? p.price : '';
    el('pOld').value = p && Number(p.old) > 0 ? p.old : '';
    el('pDesc').value = p ? (p.descr || p.desc || '') : '';
    el('pErr').hidden = true;
    var sel = el('pCat');
    var cats = (window.__storeCats && window.__storeCats.length) ? window.__storeCats : CATS;
    sel.innerHTML = cats.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>';
    }).join('');
    sel.value = p ? p.cat : (cats[0] && cats[0].id);
    el('pPrev').innerHTML = (p && p.img) ? '<img src="' + esc(p.img) + '" alt="">' : 'صورة';
    el('pPhoto').value = '';
    el('sheetBg').classList.add('show');
  }
  function closeSheet() {
    el('sheetBg').classList.remove('show');
    state.editing = null;
    state.photoBlob = null;
  }

  /* تصغير الصورة قبل الرفع */
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () {
        var img = new Image();
        img.onerror = reject;
        img.onload = function () {
          var max = 1000;
          var w = img.width, h = img.height;
          if (w > max || h > max) {
            var r = Math.min(max / w, max / h);
            w = Math.round(w * r); h = Math.round(h * r);
          }
          var c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          c.toBlob(function (b) { b ? resolve(b) : reject(new Error('blob')); }, 'image/jpeg', 0.85);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* الصورة بتتحول لنص جوه قاعدة البيانات (مفيش مخزن ملفات منفصل) */
  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onerror = reject;
      r.onload = function () { resolve(String(r.result || '')); };
      r.readAsDataURL(blob);
    });
  }

  function saveProduct(e) {
    e.preventDefault();
    var name = el('pName').value.trim();
    var price = Number(el('pPrice').value);
    var oldP = Number(el('pOld').value || 0);
    var cat = el('pCat').value;
    var descr = el('pDesc').value.trim();
    var errBox = el('pErr');

    function fail(msg) { errBox.textContent = msg; errBox.hidden = false; }

    if (name.length < 2) return fail('اكتب اسم المنتج');
    if (!isFinite(price) || price < 0) return fail('اكتب سعر صح');
    if (oldP && oldP <= price) return fail('السعر قبل الخصم لازم يكون أكبر من السعر');

    errBox.hidden = true;
    var btn = el('pSave');
    btn.disabled = true;
    btn.textContent = 'جاري الحفظ…';

    var photoStep = state.photoBlob ? blobToDataUrl(state.photoBlob) : Promise.resolve(null);

    photoStep.then(function (imgUrl) {
      var p = state.editing;
      var body = {
        name: name,
        price: price,
        old: oldP || 0,
        cat: cat,
        descr: descr,
        sample: false,
        updatedAt: new Date()
      };
      if (imgUrl) body.img = imgUrl;
      return withToken(function (t) {
        if (p) {
          body.img = imgUrl || p.img || '';
          return fsPatch(window.FB.colProducts, p.id, body, t);
        }
        var id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        body.img = imgUrl || '';
        body.available = true;
        body.sort = state.products.length;
        body.createdAt = new Date();
        return fsSet(window.FB.colProducts, id, body, t);
      });
    }).then(function () {
      closeSheet();
      return loadProducts().then(function () {
        renderProducts();
        toast('المنتج اتحفظ وظهر في المتجر');
      });
    }).catch(function (err) {
      fail('حصل خطأ وماحفظناش. جرّب تاني. (' + (err.message || '') + ')');
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'حفظ المنتج';
    });
  }

  /* ---------- ربط الأحداث ---------- */
  function bind() {
    el('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var email = el('lEmail').value.trim();
      var pass = el('lPass').value;
      if (!email || !pass) return showLogin('اكتب الإيميل والباسورد');
      var btn = el('loginBtn');
      btn.disabled = true; btn.textContent = 'بيدخل…';
      signIn(email, pass).then(function () {
        showLogin(null);
        return Promise.all([loadOrders(), loadProducts()]);
      }).then(function () {
        showDash();
      }).catch(function () {
        clearSession();
        showLogin('الإيميل أو الباسورد مش مظبوط');
      }).then(function () {
        btn.disabled = false; btn.textContent = 'دخول';
      });
    });

    el('logoutBtn').addEventListener('click', function () {
      clearSession();
      el('lPass').value = '';
      showLogin('خرجت من اللوحة');
    });

    el('tabOrders').addEventListener('click', function () { switchTab('orders'); });
    el('tabProducts').addEventListener('click', function () { switchTab('products'); });
    el('tabLayout').addEventListener('click', function () { switchTab('layout'); });
    el('tabShip').addEventListener('click', function () { switchTab('ship'); });
    el('tabSettings').addEventListener('click', function () { switchTab('settings'); });
    el('saveSettingsBtn').addEventListener('click', function () { saveSettings(); });

    el('filters').addEventListener('click', function (e) {
      var b = e.target.closest('[data-f]');
      if (!b) return;
      state.filter = b.getAttribute('data-f');
      renderOrders();
    });

    el('ordersList').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-status')) setStatus(b.getAttribute('data-id'), b.getAttribute('data-status'));
      else if (b.hasAttribute('data-del')) deleteOrder(b.getAttribute('data-del'));
    });

    el('productsList').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var id;
      if ((id = b.getAttribute('data-toggle'))) toggleAvailable(id);
      else if ((id = b.getAttribute('data-edit'))) {
        var p = state.products.filter(function (x) { return String(x.id) === String(id); })[0];
        if (p) openSheet(p);
      } else if ((id = b.getAttribute('data-pdel'))) deleteProduct(id);
    });

    el('addProductBtn').addEventListener('click', function () { openSheet(null); });
    el('sheetClose').addEventListener('click', closeSheet);
    el('sheetBg').addEventListener('click', function (e) {
      if (e.target === el('sheetBg')) closeSheet();
    });
    el('prodForm').addEventListener('submit', saveProduct);

    el('pPhoto').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      shrink(f).then(function (blob) {
        state.photoBlob = blob;
        el('pPrev').innerHTML = '<img src="' + URL.createObjectURL(blob) + '" alt="">';
      }).catch(function () {
        el('pErr').textContent = 'الصورة دي مش راضية تتقري — جرّب صورة تانية';
        el('pErr').hidden = false;
      });
    });

    /* تحديث لما يرجع للتاب */
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.session) {
        loadOrders().then(renderOrders).catch(function () {});
      }
    });
  }

  function switchTab(tab) {
    state.tab = tab;
    el('tabOrders').setAttribute('aria-selected', String(tab === 'orders'));
    el('tabProducts').setAttribute('aria-selected', String(tab === 'products'));
    el('tabLayout').setAttribute('aria-selected', String(tab === 'layout'));
    el('tabShip').setAttribute('aria-selected', String(tab === 'ship'));
    el('tabSettings').setAttribute('aria-selected', String(tab === 'settings'));
    el('ordersView').hidden = tab !== 'orders';
    el('productsView').hidden = tab !== 'products';
    el('layoutView').hidden = tab !== 'layout';
    el('shipView').hidden = tab !== 'ship';
    el('settingsView').hidden = tab !== 'settings';
    if (tab === 'orders') loadOrders().then(renderOrders).catch(function () {});
    if (tab === 'products') loadProducts().then(renderProducts).catch(function () {});
    if (tab === 'layout' && window.LayoutTab) window.LayoutTab.open();
    if (tab === 'ship' && window.ShipTab) window.ShipTab.open();
    if (tab === 'settings') loadSettings();
  }


  /* ---------- إعدادات المتجر (الاسم، الجملة، النص الترحيبي) ---------- */
  var SETTINGS_ID = 'talqi_settings';

  function loadSettings() {
    var msg = el('setMsg');
    if (msg) { msg.hidden = true; }
    withToken(function (t) { return window.fsGet(window.FB.colProducts, SETTINGS_ID, t); })
      .then(function (d) {
        if (!d) return;
        if (el('storeName')) el('storeName').value = d.storeName || '';
        if (el('storeSlogan')) el('storeSlogan').value = d.slogan || '';
        if (el('storeIntro')) el('storeIntro').value = d.intro || '';
      })
      .catch(function () { /* أول مرة: مفيش إعدادات محفوظة */ });
  }

  function saveSettings() {
    var msg = el('setMsg'), btn = el('saveSettingsBtn');
    var name = (el('storeName').value || '').trim();
    var slogan = (el('storeSlogan').value || '').trim();
    var intro = (el('storeIntro').value || '').trim();
    if (name.length < 2) { msg.textContent = 'اكتب اسم المتجر'; msg.hidden = false; return; }
    msg.hidden = true;
    btn.disabled = true; btn.textContent = 'بيتحفظ…';
    var body = { kind: 'settings', storeName: name, slogan: slogan, intro: intro, updatedAt: new Date() };
    withToken(function (t) { return window.fsSet(window.FB.colProducts, SETTINGS_ID, body, t); })
      .then(function () { toast('إعدادات المتجر اتحفظت وظهرت في الموقع'); })
      .catch(function () { msg.textContent = 'ماعرفناش نحفظ. جرّب تاني.'; msg.hidden = false; })
      .then(function () { btn.disabled = false; btn.textContent = 'حفظ الإعدادات'; });
  }

  /* ---------- البدء ---------- */
  function boot() {
    bind();
    var s = loadSession();
    if (!s) { showLogin(null); return; }
    state.session = s;
    if (s.expiresAt && s.expiresAt - 60000 < Date.now()) {
      refreshSession().then(function () {
        return Promise.all([loadOrders(), loadProducts()]);
      }).then(showDash).catch(function () {
        clearSession();
        showLogin(null);
      });
      return;
    }
    Promise.all([loadOrders(), loadProducts()]).then(showDash).catch(function (err) {
      if (err.status === 401) { clearSession(); showLogin('الجلسة انتهت، ادخل تاني'); }
      else showLogin('مش عارف أوصل للسيرفر — جرّب تاني');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
