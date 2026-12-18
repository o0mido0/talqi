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
    { key: 'new', label: 'جديد' },
    { key: 'contacted', label: 'تم التواصل' },
    { key: 'shipped', label: 'تم الشحن' },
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
      return (s && s.refresh_token) ? s : null;
    } catch (e) { return null; }
  }

  function signIn(email, pass) {
    return sbFetch('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email: email, password: pass }
    }).then(function (d) {
      saveSession({
        access_token: d.access_token,
        refresh_token: d.refresh_token,
        expires_at: Date.now() + ((d.expires_in || 3600) * 1000),
        email: (d.user && d.user.email) || email
      });
      return state.session;
    });
  }

  function refreshSession() {
    var s = state.session || loadSession();
    if (!s || !s.refresh_token) return Promise.reject(new Error('no session'));
    return sbFetch('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: s.refresh_token }
    }).then(function (d) {
      saveSession({
        access_token: d.access_token,
        refresh_token: d.refresh_token,
        expires_at: Date.now() + ((d.expires_in || 3600) * 1000),
        email: (d.user && d.user.email) || s.email
      });
      return state.session;
    });
  }

  /* طلب لقاعدة البيانات بتوكن الدخول، وبيجدده لو انتهى */
  function api(path, opts) {
    opts = opts || {};
    var s = state.session;
    function run() {
      opts.token = state.session.access_token;
      return sbFetch(path, opts);
    }
    if (!s) return Promise.reject(new Error('no session'));
    if (s.expires_at && s.expires_at - 60000 < Date.now()) {
      return refreshSession().then(run);
    }
    return run().catch(function (err) {
      if (err.status === 401) return refreshSession().then(run);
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
    return api('/rest/v1/' + sbTable('orders') + '?select=*&order=created_at.desc&limit=300')
      .then(function (rows) { state.orders = rows || []; });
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
      var t = new Date(o.created_at);
      if (t >= monthStart) { monC++; monT += Number(o.total || 0); }
      if (t >= today) { dayC++; dayT += Number(o.total || 0); }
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

    var html = '<button type="button" data-f="all" aria-pressed="' + (state.filter === 'all') + '">' +
      'الكل <span class="n">' + counts.all + '</span></button>';
    STATUSES.forEach(function (s) {
      html += '<button type="button" data-f="' + s.key + '" aria-pressed="' + (state.filter === s.key) + '">' +
        s.label + ' <span class="n">' + (counts[s.key] || 0) + '</span></button>';
    });
    el('filters').innerHTML = html;
  }

  function itemsHtml(items) {
    if (!Array.isArray(items) || !items.length) return '';
    var rows = items.map(function (it) {
      var qty = Number(it.qty || 1);
      var price = Number(it.price || 0);
      return '<div class="o-item">' +
        '<span class="nm">' + esc(it.name || '') + '</span>' +
        '<span class="qty">' + qty + ' ×</span>' +
        '<span class="pr">' + money(qty * price) + '</span>' +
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
      '<div class="o-head">' +
        '<span class="o-no">طلب #' + o.id + '</span>' +
        '<span class="o-time">' + esc(fmtWhen(o.created_at)) + '</span>' +
        '<span class="pill ' + esc(st) + '">' + esc(statusLabel(st)) + '</span>' +
      '</div>' +
      '<div class="o-cust">' +
        '<span class="o-name">' + esc(o.name) + '</span>' +
        '<span class="o-actions">' +
          '<a href="' + esc(telHref(o.phone)) + '">اتصال</a>' +
          '<a class="wa" href="' + esc(waHref(o.phone)) + '" target="_blank" rel="noopener">واتساب</a>' +
        '</span>' +
      '</div>' +
      '<p class="o-addr">' + esc(o.address) + '<br><span dir="ltr">' + esc(o.phone) + '</span></p>' +
      (o.note ? '<p class="o-note">ملاحظات: ' + esc(o.note) + '</p>' : '') +
      itemsHtml(o.items) +
      '<div class="o-total"><span>الإجمالي</span><span class="amt">' + money(o.total) + '</span></div>' +
      '<div class="o-status">' + statusBtns +
        '<button type="button" class="del" data-del="' + o.id + '">حذف</button>' +
      '</div>' +
    '</article>';
  }

  function renderOrders() {
    renderStats();
    renderFilters();
    var list = state.orders.filter(function (o) {
      return state.filter === 'all' || o.status === state.filter;
    });
    el('ordersList').innerHTML = list.map(orderHtml).join('');
    el('ordersBlank').hidden = list.length > 0;
  }

  function setStatus(id, status) {
    var o = state.orders.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!o) return;
    var before = o.status;
    o.status = status;
    renderOrders();
    api('/rest/v1/' + sbTable('orders') + '?id=eq.' + encodeURIComponent(id), {
      method: 'PATCH',
      body: { status: status, updated_at: new Date().toISOString() },
      prefer: 'return=minimal'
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
    api('/rest/v1/' + sbTable('orders') + '?id=eq.' + encodeURIComponent(id), { method: 'DELETE', prefer: 'return=minimal' })
      .then(function () {
        state.orders = state.orders.filter(function (x) { return String(x.id) !== String(id); });
        renderOrders();
        toast('الطلب اتحذف');
      })
      .catch(function () { toast('ماعرفتش أحذف الطلب'); });
  }

  /* ---------- المنتجات ---------- */
  function loadProducts() {
    return api('/rest/v1/' + sbTable('products') + '?select=*&order=sort.asc,created_at.asc')
      .then(function (rows) { state.products = rows || []; });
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
    api('/rest/v1/' + sbTable('products') + '?id=eq.' + encodeURIComponent(id), {
      method: 'PATCH',
      body: { available: next, updated_at: new Date().toISOString() },
      prefer: 'return=minimal'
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
    api('/rest/v1/' + sbTable('products') + '?id=eq.' + encodeURIComponent(id), { method: 'DELETE', prefer: 'return=minimal' })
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
    sel.innerHTML = CATS.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>';
    }).join('');
    sel.value = p ? p.cat : (CATS[0] && CATS[0].id);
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

  function uploadPhoto(blob) {
    var name = 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6) + '.jpg';
    var url = window.SB.url + '/storage/v1/object/' + (window.SB.bucket || 'products') + '/' + name;
    return fetch(url, {
      method: 'POST',
      headers: {
        apikey: window.SB.key,
        Authorization: 'Bearer ' + state.session.access_token,
        'Content-Type': 'image/jpeg',
        'x-upsert': 'true'
      },
      body: blob
    }).then(function (r) {
      if (!r.ok) throw new Error('upload ' + r.status);
      return window.SB.url + '/storage/v1/object/public/' + (window.SB.bucket || 'products') + '/' + name;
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

    var photoStep = state.photoBlob ? uploadPhoto(state.photoBlob) : Promise.resolve(null);

    photoStep.then(function (imgUrl) {
      var p = state.editing;
      var body = {
        name: name,
        price: price,
        old: oldP || 0,
        cat: cat,
        descr: descr,
        sample: false,
        updated_at: new Date().toISOString()
      };
      if (imgUrl) body.img = imgUrl;
      if (p) {
        return api('/rest/v1/' + sbTable('products') + '?id=eq.' + encodeURIComponent(p.id), {
          method: 'PATCH', body: body, prefer: 'return=minimal'
        });
      }
      body.id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      body.img = imgUrl || '';
      body.available = true;
      body.sort = state.products.length;
      return api('/rest/v1/' + sbTable('products'), { method: 'POST', body: body, prefer: 'return=minimal' });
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
    el('ordersView').hidden = tab !== 'orders';
    el('productsView').hidden = tab !== 'products';
    if (tab === 'orders') loadOrders().then(renderOrders).catch(function () {});
    if (tab === 'products') loadProducts().then(renderProducts).catch(function () {});
  }

  /* ---------- البدء ---------- */
  function boot() {
    bind();
    var s = loadSession();
    if (!s) { showLogin(null); return; }
    state.session = s;
    if (s.expires_at && s.expires_at - 60000 < Date.now()) {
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
