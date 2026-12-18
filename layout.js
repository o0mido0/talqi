/* ================================================================
   تلقي — تبويب «الأقسام والبنرات» في لوحة التحكم.
   الأقسام والبنرات بتتحفظ كـ مستندات في نفس مجموعة المنتجات بعلامة
   kind، عشان تظهر في المتجر في اللحظة من غير أي رفع ملفات.
   ================================================================ */
(function () {
  'use strict';

  var S = window.STORE || {};
  var KEY = 'talqi_admin_session_v1';

  var st = {
    cats: [],
    bans: [],
    products: [],
    editing: null,     /* {type:'cat'|'banner', doc} */
    photoBlob: null,
    loaded: false
  };

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg) {
    var t = el('dashToast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  /* ---------- الجلسة ---------- */
  function session() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; }
  }
  function refresh(s) {
    return fetch(window.FB.refresh + '?key=' + window.FB.apiKey, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(s.refreshToken)
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.id_token) throw new Error('refresh');
      var next = {
        idToken: d.id_token,
        refreshToken: d.refresh_token || s.refreshToken,
        email: s.email,
        expiresAt: Date.now() + Number(d.expires_in || 3600) * 1000
      };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }
  function withToken(fn) {
    var s = session();
    if (!s) return Promise.reject(new Error('no session'));
    function run() { return fn(session().idToken); }
    if (s.expiresAt && s.expiresAt - 60000 < Date.now()) return refresh(s).then(run);
    return run().catch(function (err) {
      if (err && (err.status === 401 || err.status === 403)) return refresh(s).then(run);
      throw err;
    });
  }

  /* ---------- تحميل ---------- */
  function load() {
    return withToken(function (t) { return window.fsList(window.FB.colProducts, t, 400); })
      .then(function (rows) {
        st.cats = rows.filter(function (r) { return r.kind === 'cat'; });
        st.bans = rows.filter(function (r) { return r.kind === 'banner'; });
        st.products = rows.filter(function (r) { return !r.kind || r.kind === 'product'; });
        st.cats.sort(function (a, b) { return Number(a.sort || 0) - Number(b.sort || 0); });
        st.bans.sort(function (a, b) { return Number(a.sort || 0) - Number(b.sort || 0); });
        window.__storeCats = st.cats;
        st.loaded = true;
      });
  }

  /* ---------- رسم القوائم ---------- */
  var SLOTS = { hero: 'بنر الرئيسية', offers: 'صف العروض', new: 'صف وصل جديد' };
  var ICONS = {
    box: 'صندوق', grid: 'شبكة', phone: 'موبايل', shield: 'درع', cart: 'سلة',
    bag: 'شنطة', home: 'بيت', pin: 'مكان', chat: 'شات', check: 'علامة صح'
  };

  function thumb(img, label) {
    if (img) return '<div class="lthumb"><img src="' + esc(img) + '" alt=""></div>';
    return '<div class="lthumb empty">' + esc(label || '') + '</div>';
  }

  function renderCats() {
    var box = el('catsList');
    if (!box) return;
    box.innerHTML = st.cats.map(function (c, i) {
      var n = st.products.filter(function (p) { return p.cat === c.id; }).length;
      return '<div class="lrow' + (c.hidden ? ' off' : '') + '">' +
        thumb(c.img, ICONS[c.icon] || 'قسم') +
        '<div class="lbody">' +
          '<div class="lname">' + esc(c.name) + (c.hidden ? ' <span class="lpill">مخفي</span>' : '') + '</div>' +
          '<div class="lsub">' + n + ' منتج • ' + esc(ICONS[c.icon] || '') + '</div>' +
        '</div>' +
        '<div class="lacts">' +
          '<button type="button" data-up="' + esc(c.id) + '" aria-label="فوق"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
          '<button type="button" data-down="' + esc(c.id) + '" aria-label="تحت"' + (i === st.cats.length - 1 ? ' disabled' : '') + '>▼</button>' +
          '<button type="button" data-edit="' + esc(c.id) + '">تعديل</button>' +
          '<button type="button" data-hide="' + esc(c.id) + '">' + (c.hidden ? 'إظهار' : 'إخفاء') + '</button>' +
          '<button type="button" class="del" data-del="' + esc(c.id) + '">حذف</button>' +
        '</div>' +
      '</div>';
    }).join('');
    el('catsBlank').hidden = st.cats.length > 0;
  }

  function renderBans() {
    var box = el('bansList');
    if (!box) return;
    box.innerHTML = st.bans.map(function (b, i) {
      return '<div class="lrow' + (b.hidden ? ' off' : '') + '">' +
        thumb(b.img, SLOTS[b.slot] || 'بنر') +
        '<div class="lbody">' +
          '<div class="lname">' + esc(b.title || '(بدون عنوان)') + (b.hidden ? ' <span class="lpill">مخفي</span>' : '') + '</div>' +
          '<div class="lsub">' + esc(SLOTS[b.slot] || '') + (b.link ? ' • ' + esc(b.link) : '') + '</div>' +
        '</div>' +
        '<div class="lacts">' +
          '<button type="button" data-bup="' + esc(b.id) + '" aria-label="فوق"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
          '<button type="button" data-bdown="' + esc(b.id) + '" aria-label="تحت"' + (i === st.bans.length - 1 ? ' disabled' : '') + '>▼</button>' +
          '<button type="button" data-bedit="' + esc(b.id) + '">تعديل</button>' +
          '<button type="button" data-bhide="' + esc(b.id) + '">' + (b.hidden ? 'إظهار' : 'إخفاء') + '</button>' +
          '<button type="button" class="del" data-bdel="' + esc(b.id) + '">حذف</button>' +
        '</div>' +
      '</div>';
    }).join('');
    el('bansBlank').hidden = st.bans.length > 0;
  }

  function renderAll() {
    renderCats();
    renderBans();
  }

  /* ---------- الشيت ---------- */
  function openSheet(type, doc) {
    st.editing = { type: type, doc: doc || null };
    st.photoBlob = null;
    var isCat = type === 'cat';
    el('itemTitle').firstChild.textContent = doc
      ? (isCat ? 'تعديل القسم' : 'تعديل البنر')
      : (isCat ? 'قسم جديد' : 'بنر جديد');
    el('fNameLabel').textContent = isCat ? 'اسم القسم' : 'عنوان البنر';
    el('fIconWrap').hidden = !isCat;
    el('fSlotWrap').hidden = isCat;
    el('fSubWrap').hidden = isCat;
    el('fLinkWrap').hidden = isCat;
    el('iName').value = doc ? (doc.name || doc.title || '') : '';
    el('iIcon').value = doc && doc.icon ? doc.icon : 'box';
    el('iSlot').value = doc && doc.slot ? doc.slot : 'hero';
    el('iSub').value = doc && doc.sub ? doc.sub : '';
    el('iLink').value = doc && doc.link ? doc.link : '';
    el('iPrev').innerHTML = doc && doc.img ? '<img src="' + esc(doc.img) + '" alt="">' : 'صورة';
    el('iPhoto').value = '';
    el('iErr').hidden = true;
    el('itemBg').classList.add('show');
  }
  function closeSheet() {
    el('itemBg').classList.remove('show');
    st.editing = null;
    st.photoBlob = null;
  }

  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () {
        var img = new Image();
        img.onerror = reject;
        img.onload = function () {
          var max = 1000, w = img.width, h = img.height;
          if (w > max || h > max) {
            var r = Math.min(max / w, max / h);
            w = Math.round(w * r); h = Math.round(h * r);
          }
          var c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          c.toBlob(function (b) { b ? resolve(b) : reject(new Error('blob')); }, 'image/jpeg', 0.82);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onerror = reject;
      r.onload = function () { resolve(String(r.result || '')); };
      r.readAsDataURL(blob);
    });
  }

  function save(e) {
    e.preventDefault();
    var isCat = st.editing.type === 'cat';
    var name = el('iName').value.trim();
    var err = el('iErr');
    if (name.length < 2) {
      err.textContent = isCat ? 'اكتب اسم القسم' : 'اكتب عنوان البنر';
      err.hidden = false;
      return;
    }
    err.hidden = true;
    var btn = el('iSave');
    btn.disabled = true;
    btn.textContent = 'بيتحفظ…';

    var photo = st.photoBlob ? blobToDataUrl(st.photoBlob) : Promise.resolve(null);
    photo.then(function (imgUrl) {
      var doc = st.editing.doc;
      var body = { kind: isCat ? 'cat' : 'banner', updatedAt: new Date() };
      if (isCat) {
        body.name = name;
        body.icon = el('iIcon').value;
        body.hidden = doc ? !!doc.hidden : false;
        body.sort = doc ? Number(doc.sort || 0) : st.cats.length;
      } else {
        body.title = name;
        body.slot = el('iSlot').value;
        body.sub = el('iSub').value.trim();
        body.link = el('iLink').value.trim();
        body.hidden = doc ? !!doc.hidden : false;
        body.sort = doc ? Number(doc.sort || 0) : st.bans.length;
      }
      if (imgUrl) body.img = imgUrl;
      else if (!doc) body.img = '';
      else body.img = doc.img || '';

      return withToken(function (t) {
        if (doc) return window.fsSet(window.FB.colProducts, doc.id, body, t);
        var id = (isCat ? 'cat_' : 'ban_') + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        body.createdAt = new Date();
        return window.fsSet(window.FB.colProducts, id, body, t);
      });
    }).then(function () {
      closeSheet();
      return load().then(function () {
        renderAll();
        toast(isCat ? 'القسم اتحفظ وظهر في المتجر' : 'البنر اتحفظ وظهر في المتجر');
      });
    }).catch(function (e2) {
      err.textContent = 'ماحفظناش. جرّب تاني. (' + (e2.message || '') + ')';
      err.hidden = false;
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'حفظ';
    });
  }

  /* ---------- ترتيب وإظهار وحذف ---------- */
  function move(list, id, dir, coll) {
    var i = -1;
    for (var k = 0; k < list.length; k++) if (list[k].id === id) { i = k; break; }
    if (i < 0) return;
    var j = i + dir;
    if (j < 0 || j >= list.length) return;
    var a = list[i], b = list[j];
    var sa = Number(a.sort || 0), sb = Number(b.sort || 0);
    if (sa === sb) { sa = i; sb = j; }
    withToken(function (t) {
      return Promise.all([
        window.fsPatch(window.FB.colProducts, a.id, { sort: sb }, t),
        window.fsPatch(window.FB.colProducts, b.id, { sort: sa }, t)
      ]);
    }).then(function () {
      a.sort = sb; b.sort = sa;
      list.sort(function (x, y) { return Number(x.sort || 0) - Number(y.sort || 0); });
      renderAll();
    }).catch(function () { toast('ماعرفتش أرتّب — جرّب تاني'); });
  }

  function toggleHidden(list, id, isCat) {
    var it = list.filter(function (x) { return x.id === id; })[0];
    if (!it) return;
    var next = !it.hidden;
    it.hidden = next;
    renderAll();
    withToken(function (t) { return window.fsPatch(window.FB.colProducts, id, { hidden: next }, t); })
      .then(function () { toast(next ? 'اتخبى من المتجر' : 'بقى ظاهر في المتجر'); })
      .catch(function () { it.hidden = !next; renderAll(); toast('ماعرفتش أحفظ التغيير'); });
  }

  function remove(list, id, label) {
    if (!confirm('تحذف «' + label + '» نهائي؟')) return;
    withToken(function (t) { return window.fsDelete(window.FB.colProducts, id, t); })
      .then(function () {
        for (var i = list.length - 1; i >= 0; i--) if (list[i].id === id) list.splice(i, 1);
        renderAll();
        toast('اتحذف');
      })
      .catch(function () { toast('ماعرفتش أحذف'); });
  }

  function find(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* ---------- الأحداث ---------- */
  function bind() {
    el('addCatBtn').addEventListener('click', function () { openSheet('cat', null); });
    el('addBanBtn').addEventListener('click', function () { openSheet('banner', null); });
    el('itemClose').addEventListener('click', closeSheet);
    el('itemBg').addEventListener('click', function (e) { if (e.target === el('itemBg')) closeSheet(); });
    el('itemForm').addEventListener('submit', save);
    el('iPhoto').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      shrink(f).then(function (blob) {
        st.photoBlob = blob;
        el('iPrev').innerHTML = '<img src="' + URL.createObjectURL(blob) + '" alt="">';
      }).catch(function () {
        el('iErr').textContent = 'الصورة دي مش راضية تتقري — جرّب صورة تانية';
        el('iErr').hidden = false;
      });
    });

    el('catsList').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var id;
      if ((id = b.getAttribute('data-up'))) move(st.cats, id, -1);
      else if ((id = b.getAttribute('data-down'))) move(st.cats, id, 1);
      else if ((id = b.getAttribute('data-edit'))) { var c = find(st.cats, id); if (c) openSheet('cat', c); }
      else if ((id = b.getAttribute('data-hide'))) toggleHidden(st.cats, id, true);
      else if ((id = b.getAttribute('data-del'))) { var d = find(st.cats, id); if (d) remove(st.cats, id, d.name); }
    });

    el('bansList').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var id;
      if ((id = b.getAttribute('data-bup'))) move(st.bans, id, -1);
      else if ((id = b.getAttribute('data-bdown'))) move(st.bans, id, 1);
      else if ((id = b.getAttribute('data-bedit'))) { var x = find(st.bans, id); if (x) openSheet('banner', x); }
      else if ((id = b.getAttribute('data-bhide'))) toggleHidden(st.bans, id, false);
      else if ((id = b.getAttribute('data-bdel'))) { var y = find(st.bans, id); if (y) remove(st.bans, id, y.title || 'بنر'); }
    });
  }

  window.LayoutTab = {
    open: function () {
      if (!st.loaded) {
        el('catsList').innerHTML = '<div class="lsec-note">بنجهّز…</div>';
        load().then(renderAll).catch(function () { toast('مش عارف أجيب الأقسام — جرّب تاني'); });
      } else {
        renderAll();
      }
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
