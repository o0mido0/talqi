/* ================================================================
   تلقي — تبويب «الشحن» في لوحة التحكم.
   مناطق التوصيل وأسعارها بتتحفظ في مستند واحد (kind: shipping) في نفس
   مجموعة المنتجات، والمتجر بيقراه مع المنتجات في أول تحميل.
   ================================================================ */
(function () {
  'use strict';

  var KEY = 'talqi_admin_session_v1';
  var DOC_ID = 'talqi_shipping';
  var DEFAULTS = {
    enabled: true,
    defaultFee: 65,
    defaultName: 'باقي المحافظات',
    zones: [
      { id: 'asyut', name: 'أسيوط', fee: 25, areas: 'اسيوط,أسيوط,ديروط,منفلوط,ابوتيج,أبوتيج,القوصية,صدفا,الغنايم,ساحل سليم,ابنوب,أبنوب,الفتح,البداري' },
      { id: 'near', name: 'محافظات قريبة', fee: 45, areas: 'المنيا,سوهاج,قنا,الاقصر,الأقصر,اسوان,أسوان,بني سويف,الفيوم,الوادي الجديد' }
    ]
  };

  var st = { cfg: null, loaded: false };

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg) {
    var t = el('dashToast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function session() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; }
  }
  function refreshTok(s) {
    return fetch(window.FB.refresh + '?key=' + window.FB.apiKey, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(s.refreshToken)
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.id_token) throw new Error('refresh');
      var next = { idToken: d.id_token, refreshToken: d.refresh_token || s.refreshToken, email: s.email, expiresAt: Date.now() + Number(d.expires_in || 3600) * 1000 };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }
  function withToken(fn) {
    var s = session();
    if (!s) return Promise.reject(new Error('no session'));
    function run() { return fn(session().idToken); }
    if (s.expiresAt && s.expiresAt - 60000 < Date.now()) return refreshTok(s).then(run);
    return run().catch(function (err) {
      if (err && (err.status === 401 || err.status === 403)) return refreshTok(s).then(run);
      throw err;
    });
  }

  function normalise(doc) {
    if (!doc) return JSON.parse(JSON.stringify(DEFAULTS));
    return {
      enabled: doc.enabled !== false,
      defaultFee: Number(doc.defaultFee || 0),
      defaultName: String(doc.defaultName || 'باقي المحافظات'),
      zones: Array.isArray(doc.zones) ? doc.zones.map(function (z, i) {
        return {
          id: String(z.id || ('z' + i)),
          name: String(z.name || ''),
          fee: Number(z.fee || 0),
          areas: String(z.areas || '')
        };
      }) : []
    };
  }

  function load() {
    return withToken(function (t) { return window.fsGet(window.FB.colProducts, DOC_ID, t); })
      .then(function (doc) { st.cfg = normalise(doc); st.loaded = true; })
      .catch(function () { st.cfg = normalise(null); st.loaded = true; });
  }

  function render() {
    var c = st.cfg;
    el('shipOn').checked = c.enabled !== false;
    el('shipDefaultFee').value = c.defaultFee;
    el('shipDefaultName').value = c.defaultName;
    el('shipZones').innerHTML = c.zones.map(function (z, i) {
      return '<div class="zone" data-i="' + i + '">' +
        '<div class="zone-top"><b>منطقة ' + (i + 1) + '</b>' +
          '<button type="button" class="zone-del" data-zdel="' + i + '">حذف</button></div>' +
        '<div class="row2">' +
          '<label class="field"><span>الاسم</span><input type="text" data-zn="' + i + '" value="' + esc(z.name) + '" placeholder="أسيوط"></label>' +
          '<label class="field"><span>السعر (ج.م)</span><input type="number" inputmode="decimal" min="0" step="1" data-zf="' + i + '" value="' + z.fee + '"></label>' +
        '</div>' +
        '<label class="field"><span>المناطق اللي بتغطيها (بينهم فاصلة)</span>' +
          '<input type="text" data-za="' + i + '" value="' + esc(z.areas) + '" placeholder="اسيوط, ديروط, منفلوط"></label>' +
      '</div>';
    }).join('');
  }

  function collect() {
    var c = st.cfg;
    c.enabled = el('shipOn').checked;
    c.defaultFee = Number(el('shipDefaultFee').value || 0);
    c.defaultName = el('shipDefaultName').value.trim() || 'باقي المحافظات';
    c.zones.forEach(function (z, i) {
      var n = document.querySelector('[data-zn="' + i + '"]');
      var f = document.querySelector('[data-zf="' + i + '"]');
      var a = document.querySelector('[data-za="' + i + '"]');
      if (n) z.name = n.value.trim();
      if (f) z.fee = Number(f.value || 0);
      if (a) z.areas = a.value.trim();
    });
    return c;
  }

  function save() {
    var c = collect();
    var err = el('shipErr'), btn = el('saveShipBtn');
    var bad = null;
    c.zones.forEach(function (z) {
      if (!bad && z.name.length < 2) bad = 'اكتب اسم لكل منطقة';
      if (!bad && (!isFinite(z.fee) || z.fee < 0)) bad = 'اكتب سعر صح لكل منطقة';
    });
    if (bad) { err.textContent = bad; err.hidden = false; return; }
    err.hidden = true;
    btn.disabled = true; btn.textContent = 'بيتحفظ…';
    var body = {
      kind: 'shipping',
      enabled: c.enabled,
      defaultFee: c.defaultFee,
      defaultName: c.defaultName,
      zones: c.zones,
      updatedAt: new Date()
    };
    withToken(function (t) { return window.fsSet(window.FB.colProducts, DOC_ID, body, t); })
      .then(function () {
        toast('إعدادات الشحن اتحفظت وظهرت في المتجر');
      })
      .catch(function () {
        err.textContent = 'ماعرفناش نحفظ. جرّب تاني.';
        err.hidden = false;
      })
      .then(function () { btn.disabled = false; btn.textContent = 'حفظ إعدادات الشحن'; });
  }

  function bind() {
    var box = el('shipZones');
    if (!box) return;
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-zdel]');
      if (!b) return;
      collect();
      st.cfg.zones.splice(Number(b.getAttribute('data-zdel')), 1);
      render();
    });
    el('addZoneBtn').addEventListener('click', function () {
      collect();
      st.cfg.zones.push({ id: 'z' + Date.now().toString(36), name: '', fee: 0, areas: '' });
      render();
    });
    el('saveShipBtn').addEventListener('click', save);
  }

  window.ShipTab = {
    open: function () {
      if (!st.loaded) {
        el('shipZones').innerHTML = '<div class="lsec-note">بنجهّز…</div>';
        load().then(render).catch(function () { toast('مش عارف أجيب إعدادات الشحن'); });
      } else {
        render();
      }
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
