/* تلقي — كل حاجة بتشتغل من هنا. مش محتاج تلمس الملف ده غير لو عايز تغيّر الشكل. */
(function () {
  'use strict';

  var S = window.STORE || {};
  var CUR = S.currency || 'ج.م';
  var KEY = 'souq_cart_v1';
  var PCACHE = 'talqi_products_v1';
  var PRODUCTS = [];
  var loadState = 'loading';   /* loading | ok | cached | failed */
  var CATS = S.categories || [];

  /* ---------- رسومات احتياطية لو منتج مالوش صورة ---------- */
  var ICONS = {
    bag: '<path d="M14 17h20l-2 18.5a3 3 0 0 1-3 2.5H19a3 3 0 0 1-3-2.5L14 17Z"/><path d="M19.5 17v-2.5a4.5 4.5 0 0 1 9 0V17"/>',
    search: '<circle cx="22" cy="22" r="11"/><path d="M30.5 30.5L39 39"/>',
    cash: '<rect x="7" y="15" width="34" height="18" rx="3"/><circle cx="24" cy="24" r="5"/><path d="M12.5 20.5v7M35.5 20.5v7"/>',
    delivery: '<rect x="9" y="12" width="22" height="16" rx="2.5"/><path d="M31 18h4.5l3.5 4.5V29h-8"/><circle cx="16" cy="34" r="3.6"/><circle cx="32" cy="34" r="3.6"/>',
    chat: '<path d="M10 11h28a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H24l-8 6v-6h-6a2 2 0 0 1-2-2V13a2 2 0 0 1 2-2Z"/>'
  };
  function icon(name, cls) {
    var d = ICONS[name] || ICONS.bag;
    return '<svg class="ico-svg ' + (cls || '') + '" viewBox="0 0 48 48" fill="none" stroke="currentColor" ' +
      'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }
  function media(p) {
    if (p.img) return '<img src="' + esc(p.img) + '" alt="' + esc(p.name) + '" loading="lazy" decoding="async">';
    return icon(p.icon || 'bag');
  }

  /* ---------- أدوات صغيرة ---------- */
  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) { return Number(n || 0).toLocaleString('en-US') + ' ' + CUR; }
  function byId(id) {
    for (var i = 0; i < PRODUCTS.length; i++) { if (PRODUCTS[i].id === id) return PRODUCTS[i]; }
    return null;
  }
  function catName(id) {
    for (var i = 0; i < CATS.length; i++) { if (CATS[i].id === id) return CATS[i].name; }
    return '';
  }
  function norm(s) {
    return String(s || '')
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[أإآا]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .toLowerCase().trim();
  }

  /* ---------- تحميل المنتجات من products.json ---------- */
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
        available: p.available !== false
      };
    });
  }

  /* الأول من قاعدة البيانات عشان أي تعديل من لوحة التحكم يظهر في اللحظة،
     ولو قاعدة البيانات مش متاحة بنرجع لملف products.json، وبعدها للنسخة المحفوظة. */
  function fromDb() {
    if (!window.SB || !window.SB.url || !window.SB.key) return Promise.reject(new Error('no db'));
    return fetch(window.SB.url + '/rest/v1/' + sbTable('products') + '?select=*&order=sort.asc,created_at.asc', {
      headers: { apikey: window.SB.key },
      cache: 'no-store'
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function fromFile() {
    return fetch('products.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        return Array.isArray(data) ? data : (data && data.products);
      });
  }

  function loadCatalogue() {
    return fromDb().catch(fromFile)
      .then(function (data) {
        var list = cleanList(data);
        PRODUCTS = list;
        loadState = 'ok';
        try { localStorage.setItem(PCACHE, JSON.stringify(list)); } catch (e) {}
      })
      .catch(function () {
        var cached = null;
        try { cached = JSON.parse(localStorage.getItem(PCACHE) || 'null'); } catch (e) { cached = null; }
        var list = cleanList(cached);
        PRODUCTS = list;
        loadState = list.length ? 'cached' : 'failed';
      });
  }

  function hasSamples() {
    for (var i = 0; i < PRODUCTS.length; i++) { if (PRODUCTS[i].sample === true) return true; }
    return false;
  }

  /* ---------- السلة ---------- */
  var memCart = {};   /* احتياطي لو المتصفح مانع التخزين */
  function readCart() {
    try {
      var raw = localStorage.getItem(KEY);
      var o = raw ? JSON.parse(raw) : {};
      return (o && typeof o === 'object') ? o : {};
    } catch (e) { return memCart; }
  }
  function writeCart(c) {
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) { memCart = c; }
    paintCount();
  }
  function cartLines() {
    var c = readCart(), out = [];
    for (var id in c) {
      if (!Object.prototype.hasOwnProperty.call(c, id)) continue;
      var p = byId(id);
      if (!p) continue;
      out.push({ product: p, qty: c[id] });
    }
    return out;
  }
  function cartTotal() {
    return cartLines().reduce(function (a, l) { return a + l.product.price * l.qty; }, 0);
  }
  function cartQty() {
    return cartLines().reduce(function (a, l) { return a + l.qty; }, 0);
  }
  function addToCart(id, n) {
    var p = byId(id); if (!p) return;
    var c = readCart();
    c[id] = Math.min(99, (Number(c[id]) || 0) + (n || 1));
    writeCart(c);
    toast('اتضاف للسلة: ' + p.name);
  }
  function setQty(id, n) {
    var c = readCart();
    if (n <= 0) { delete c[id]; } else { c[id] = Math.min(99, n); }
    writeCart(c);
  }
  function paintCount() {
    var n = cartQty(), b = el('cartCount');
    if (!b) return;
    b.textContent = n;
    b.hidden = n === 0;
  }

  var toastTimer;
  function toast(msg) {
    var t = el('toast'); if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }

  /* ---------- الواتساب ---------- */
  function waNumber() { return String(S.whatsapp || '').replace(/\D/g, ''); }
  function waReady() { return waNumber().length >= 8; }
  function waLink(text) {
    return 'https://wa.me/' + waNumber() + '?text=' + encodeURIComponent(text);
  }
  function waNotSet() {
    toast('المتجر لسه مش متظبط: رقم الواتساب مش موجود في ملف config.js');
  }
  function orderText(lines, info) {
    var out = ['طلب جديد من ' + (S.name || 'المتجر'), ''];
    if (info && info.name) out.push('الاسم: ' + info.name);
    if (info && info.phone) out.push('الموبايل: ' + info.phone);
    if (info && info.address) out.push('العنوان: ' + info.address);
    out.push('');
    out.push('المنتجات:');
    var total = 0;
    lines.forEach(function (l, i) {
      var sub = l.product.price * l.qty;
      total += sub;
      out.push((i + 1) + ') ' + l.product.name + ' — ' + l.qty + ' × ' + money(l.product.price) + ' = ' + money(sub));
    });
    out.push('');
    out.push('الإجمالي: ' + money(total));
    out.push('الدفع عند الاستلام');
    if (info && info.notes) { out.push(''); out.push('ملاحظات: ' + info.notes); }
    return out.join('\n');
  }

  /* ---------- حفظ الطلب ----------
     الطلب بيتسجل الأول على السيرفر، وبعد كده بنفتح واتساب.
     لو النت قطع، الطلب بيتحفظ في الموبايل وبيتبعت لوحده بعدين. */
  var PENDING = 'talqi_pending_orders_v1';

  function orderPayload(lines, info) {
    var items = lines.map(function (l) {
      return { id: l.product.id, name: l.product.name, qty: l.qty, price: Number(l.product.price) };
    });
    var total = 0;
    items.forEach(function (it) { total += it.qty * it.price; });
    return {
      name: info.name,
      phone: info.phone,
      address: info.address,
      note: info.notes || '',
      items: items,
      total: total
    };
  }

  function postOrder(payload) {
    if (!window.SB || !window.SB.url || !window.SB.key) return Promise.reject(new Error('no db'));
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 7000);
    return fetch(window.SB.url + '/rest/v1/' + sbTable('orders'), {
      method: 'POST',
      headers: {
        apikey: window.SB.key,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify(payload),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return true;
    }, function (e) { clearTimeout(timer); throw e; });
  }

  function queueOrder(payload) {
    try {
      var q = JSON.parse(localStorage.getItem(PENDING) || '[]');
      if (!Array.isArray(q)) q = [];
      q.push(payload);
      localStorage.setItem(PENDING, JSON.stringify(q.slice(-20)));
    } catch (e) {}
  }

  function saveOrder(payload) {
    return postOrder(payload).catch(function (err) { queueOrder(payload); throw err; });
  }

  function flushOrders() {
    var q = null;
    try { q = JSON.parse(localStorage.getItem(PENDING) || '[]'); } catch (e) { return; }
    if (!Array.isArray(q) || !q.length) return;
    var rest = [];
    (function next(i) {
      if (i >= q.length) {
        try { localStorage.setItem(PENDING, JSON.stringify(rest)); } catch (e) {}
        return;
      }
      postOrder(q[i]).then(function () { next(i + 1); }, function () { rest.push(q[i]); next(i + 1); });
    })(0);
  }

  /* ---------- بيانات المتجر المشتركة ---------- */
  function applyStore() {
    var names = document.querySelectorAll('.brand-name');
    for (var i = 0; i < names.length; i++) names[i].textContent = S.name || 'المتجر';
    var f = el('footNote');
    if (f) f.textContent = (S.payNote || 'الدفع عند الاستلام') + ' • الطلب على واتساب';
    var p2 = el('payLine2');
    if (p2) p2.textContent = (S.payNote || 'الدفع عند الاستلام') + ' · ' + (S.delivery || 'التوصيل بنتفق عليه في واتساب');
    var h1 = el('heroTitle');
    if (h1 && S.slogan) h1.textContent = S.slogan;
    var sub = el('heroSub');
    if (sub && S.intro) sub.textContent = S.intro;
    paintCount();
  }

  /* ---------- الصفحة الرئيسية ---------- */
  function renderHome() {
    var state = { cat: 'all', q: '' };
    var chips = el('cats'), grid = el('grid'), count = el('count');

    var note = el('samplesNote');
    if (note) {
      if (S.showSampleBadges !== false && hasSamples() && S.samplesNote) {
        note.textContent = S.samplesNote;
        note.hidden = false;
      } else {
        note.hidden = true;
      }
    }

    var catsHtml = '<button class="chip" type="button" role="tab" data-cat="all" aria-selected="true">كل المنتجات</button>';
    CATS.forEach(function (c) {
      catsHtml += '<button class="chip" type="button" role="tab" data-cat="' + esc(c.id) + '" aria-selected="false">' + esc(c.name) + '</button>';
    });
    chips.innerHTML = catsHtml;

    function paint() {
      var list = PRODUCTS.filter(function (p) {
        if (p.available === false) return false;
        if (state.cat !== 'all' && p.cat !== state.cat) return false;
        if (!state.q) return true;
        var hay = norm(p.name + ' ' + (p.desc || '') + ' ' + catName(p.cat));
        return hay.indexOf(norm(state.q)) !== -1;
      });

      grid.innerHTML = list.map(function (p) {
        var badge = (S.showSampleBadges !== false && p.sample === true) ? '<em class="badge">تجريبي</em>' : '';
        var old = p.old ? '<s>' + Number(p.old).toLocaleString('en-US') + '</s>' : '';
        return '' +
          '<article class="card">' +
            '<a class="card-link" href="product.html?id=' + encodeURIComponent(p.id) + '">' +
              '<div class="thumb">' + media(p) + badge + '</div>' +
              '<div class="card-body">' +
                '<h3 class="card-title">' + esc(p.name) + '</h3>' +
                '<div class="price-row"><span class="price">' + money(p.price) + '</span>' + old + '</div>' +
              '</div>' +
            '</a>' +
            '<div class="card-actions"><button class="add" type="button" data-add="' + esc(p.id) + '">أضف للسلة</button></div>' +
          '</article>';
      }).join('');

      var emptyBox = el('gridEmpty');
      emptyBox.hidden = list.length > 0;
      if (!list.length) {
        var msg = emptyBox.querySelector('p:last-child');
        if (msg) {
          if (loadState === 'failed') {
            msg.textContent = 'مش قادرين نحمّل المنتجات دلوقتي. اتأكد من النت وجرّب تحديث الصفحة.';
          } else if (!state.q && state.cat === 'all') {
            msg.textContent = 'المتجر لسه بيتجهز — أول منتجات هتظهر هنا قريب.';
          } else {
            msg.textContent = 'مفيش منتج بالاسم ده. جرّب كلمة تانية أو اختار قسم من فوق.';
          }
        }
      }
      count.textContent = list.length + ' منتج';
    }

    chips.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cat]');
      if (!b) return;
      state.cat = b.getAttribute('data-cat');
      Array.prototype.forEach.call(chips.querySelectorAll('.chip'), function (c) {
        c.setAttribute('aria-selected', c === b ? 'true' : 'false');
      });
      paint();
    });

    grid.addEventListener('click', function (e) {
      var b = e.target.closest('[data-add]');
      if (!b) return;
      e.preventDefault();
      addToCart(b.getAttribute('data-add'), 1);
    });

    var q = el('q'), qClear = el('qClear');
    q.addEventListener('input', function () {
      state.q = q.value;
      qClear.hidden = !q.value;
      paint();
    });
    qClear.addEventListener('click', function () {
      q.value = ''; state.q = ''; qClear.hidden = true; paint(); q.focus();
    });

    paint();
  }

  /* ---------- صفحة المنتج ---------- */
  function renderProduct() {
    var id = new URLSearchParams(location.search).get('id');
    var p = byId(id);
    var box = el('pdp');

    if (!p) {
      document.title = 'المنتج مش موجود — ' + (S.name || '');
      box.innerHTML = '<div class="empty-card" style="margin-top:20px">' +
        '<span class="empty-ico">' + icon('search') + '</span>' +
        '<p class="empty-title">المنتج ده مش موجود</p>' +
        '<p class="muted">يمكن الرابط قديم أو المنتج اتشال من المتجر.</p>' +
        '<a class="btn btn-primary" href="index.html">رجوع للمتجر</a></div>';
      return;
    }

    document.title = p.name + ' — ' + (S.name || '');
    var badge = (S.showSampleBadges !== false && p.sample === true) ? '<em class="badge">منتج تجريبي</em>' : '';
    var old = p.old ? '<s>' + Number(p.old).toLocaleString('en-US') + '</s>' : '';

    box.innerHTML = '' +
      '<div class="pdp-thumb">' + media(p) + badge + '</div>' +
      '<p class="pdp-cat">' + esc(catName(p.cat)) + '</p>' +
      '<h1 class="pdp-title">' + esc(p.name) + '</h1>' +
      '<div class="pdp-price"><span class="price">' + money(p.price) + '</span>' + old + '</div>' +
      '<div class="pdp-qty">' +
        '<span>الكمية</span>' +
        '<div class="qty">' +
          '<button type="button" id="qMinus" aria-label="أقل">−</button>' +
          '<span id="qVal">1</span>' +
          '<button type="button" id="qPlus" aria-label="أكتر">+</button>' +
        '</div>' +
      '</div>' +
      '<p class="pdp-desc">' + esc(p.desc || '') + '</p>' +
      '<ul class="pdp-info">' +
        '<li><span class="ico">' + icon('cash') + '</span><span>' + esc(S.payNote || 'الدفع عند الاستلام') + ' — تدفع لما الطلب يوصلك.</span></li>' +
        '<li><span class="ico">' + icon('delivery') + '</span><span>' + esc(S.delivery || 'التوصيل بنتفق معاك في واتساب') + '</span></li>' +
        '<li><span class="ico">' + icon('chat') + '</span><span>أي سؤال عن المقاس أو اللون، اسأل على واتساب قبل ما تطلب.</span></li>' +
      '</ul>';

    var qty = 1;
    var bar = el('bottomBar');
    bar.hidden = false;

    function paintBar() {
      el('qVal').textContent = qty;
      el('qMinus').disabled = qty === 1;
      el('bbPrice').textContent = money(p.price * qty);
      el('bbNote').textContent = (S.payNote || 'الدفع عند الاستلام') + ' · التوصيل بنتفق عليه';
      var wa = el('waDirect');
      if (waReady()) {
        wa.href = waLink(
          'عايز أطلب من ' + (S.name || 'المتجر') + ':\n' + p.name + '\n' +
          qty + ' × ' + money(p.price) + ' = ' + money(p.price * qty) + '\nالدفع عند الاستلام'
        );
        wa.style.display = '';
      } else {
        wa.href = '#';
        wa.style.display = '';
      }
    }

    el('qMinus').addEventListener('click', function () { qty = Math.max(1, qty - 1); paintBar(); });
    el('qPlus').addEventListener('click', function () { qty = Math.min(99, qty + 1); paintBar(); });
    el('addBtn').addEventListener('click', function () { addToCart(p.id, qty); });
    el('waDirect').addEventListener('click', function (e) {
      if (!waReady()) { e.preventDefault(); waNotSet(); }
    });

    paintBar();
    if (p.available === false) {
      var ab = el('addBtn');
      if (ab) { ab.disabled = true; ab.textContent = 'المنتج مش متوفر حاليًا'; }
      var wd = el('waDirect');
      if (wd) wd.style.display = 'none';
    }
  }

  /* ---------- صفحة السلة ---------- */
  function renderCart() {
    var body = el('cartBody'), empty = el('cartEmpty'), done = el('cartDone');

    function paint() {
      var lines = cartLines();
      if (!lines.length) {
        body.hidden = true; empty.hidden = false; done.hidden = true;
        return;
      }
      empty.hidden = true; body.hidden = false;

      el('lines').innerHTML = lines.map(function (l) {
        var p = l.product;
        return '<li class="line">' +
          '<div class="line-thumb">' + media(p) + '</div>' +
          '<div class="line-main">' +
            '<p class="line-title">' + esc(p.name) + '</p>' +
            '<p class="line-price">' + money(p.price) + ' × ' + l.qty + ' = <b>' + money(p.price * l.qty) + '</b></p>' +
          '</div>' +
          '<div class="line-side">' +
            '<div class="qty sm">' +
              '<button type="button" data-minus="' + esc(p.id) + '" aria-label="أقل">−</button>' +
              '<span>' + l.qty + '</span>' +
              '<button type="button" data-plus="' + esc(p.id) + '" aria-label="أكتر">+</button>' +
            '</div>' +
            '<button class="line-remove" type="button" data-remove="' + esc(p.id) + '">شيل</button>' +
          '</div>' +
        '</li>';
      }).join('');

      var total = cartTotal();
      el('subtotal').textContent = money(total);
      el('total').textContent = money(total);
      el('payLine').textContent = S.payNote || 'الدفع عند الاستلام';
      el('shipNote').textContent = 'بيتفق عليه في واتساب';
    }

    el('lines').addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return;
      var id;
      if ((id = t.getAttribute('data-plus'))) { setQty(id, (readCart()[id] || 0) + 1); paint(); }
      else if ((id = t.getAttribute('data-minus'))) { setQty(id, (readCart()[id] || 0) - 1); paint(); }
      else if ((id = t.getAttribute('data-remove'))) { setQty(id, 0); paint(); toast('اتشال من السلة'); }
    });

    el('clearBtn').addEventListener('click', function () {
      writeCart({}); paint(); toast('السلة اتفضّت');
    });

    el('doneClear').addEventListener('click', function () {
      writeCart({}); done.hidden = true; paint(); toast('السلة اتفضّت');
    });

    /* التحقق والإرسال */
    var form = el('orderForm');
    function setErr(inputId, errId, bad) {
      var input = el(inputId), err = el(errId);
      var field = input.closest('.field');
      if (bad) { field.classList.add('invalid'); err.hidden = false; }
      else { field.classList.remove('invalid'); err.hidden = true; }
      return !bad;
    }
    ['fName', 'fPhone', 'fAddr'].forEach(function (id) {
      el(id).addEventListener('input', function () {
        el(id).closest('.field').classList.remove('invalid');
      });
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = el('fName').value.trim();
      var phone = el('fPhone').value.trim();
      var addr = el('fAddr').value.trim();

      var okName = setErr('fName', 'eName', name.length < 2);
      var digits = phone.replace(/[^\d]/g, '');
      var okPhone = setErr('fPhone', 'ePhone', !/^(20)?0?1[0125]\d{8}$/.test(digits));
      var okAddr = setErr('fAddr', 'eAddr', addr.length < 5);

      if (!(okName && okPhone && okAddr)) {
        var first = document.querySelector('.field.invalid input, .field.invalid textarea');
        if (first) first.focus();
        return;
      }
      if (!cartLines().length) { paint(); return; }
      if (!waReady()) { waNotSet(); return; }

      var noteEl = el('fNote');
      var info = {
        name: name,
        phone: phone,
        address: addr,
        notes: noteEl ? noteEl.value.trim() : ''
      };
      var lines = cartLines();
      var url = waLink(orderText(lines, info));
      el('reopenWa').href = url;

      /* بنسجل الطلب الأول، وبعدها بنفتح واتساب — حتى لو التسجيل اتأخر */
      var btn = el('sendBtn');
      var btnHtml = btn.innerHTML;
      btn.disabled = true;
      btn.textContent = 'بنسجّل الطلب…';

      function proceed() {
        btn.disabled = false;
        btn.innerHTML = btnHtml;
        window.open(url, '_blank', 'noopener');
        body.hidden = true;
        done.hidden = false;
        window.scrollTo(0, 0);
      }

      saveOrder(orderPayload(lines, info)).then(proceed, proceed);
      setTimeout(function () { if (btn.disabled) proceed(); }, 9000);
    });

    paint();
  }

  /* ---------- تشغيل ---------- */
  function boot() {
    applyStore();
    flushOrders();
    loadCatalogue().then(function () {
      var page = document.body.getAttribute('data-page');
      if (page === 'home') renderHome();
      else if (page === 'product') renderProduct();
      else if (page === 'cart') renderCart();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else { boot(); }
})();
