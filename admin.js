/* تلقي — صفحة إدارة المنتجات.
   الكود (التوكن) بيتحفظ في المتصفح على الموبايل بس، ومش بيتحفظ في الموقع ولا في الريبو. */
(function () {
  'use strict';

  var OWNER = 'o0mido0';
  var REPO = 'talqi';
  var BRANCH = 'main';
  var API = 'https://api.github.com';
  var TKEY = 'talqi_admin_token_v1';

  var S = window.STORE || {};
  var CATS = (S.categories || []).slice();
  var CUR = S.currency || 'ج.م';

  var state = {
    token: '',
    products: [],
    snapshot: '',
    images: {},      /* id -> {base64, preview} صور لسه ما اتنشرتش */
    busy: false,
    editing: null    /* المنتج اللي بيتعدل، أو null لو جديد */
  };

  /* ---------- أدوات صغيرة ---------- */
  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) { return Number(n || 0).toLocaleString('en-US') + ' ' + CUR; }
  function catName(id) {
    for (var i = 0; i < CATS.length; i++) { if (CATS[i].id === id) return CATS[i].name; }
    return 'من غير قسم';
  }
  function today() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  var toastTimer;
  function toast(msg) {
    var t = el('toast'); if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }

  /* ---------- base64 للعربي ---------- */
  function utf8ToB64(str) {
    var bytes = new TextEncoder().encode(str), bin = '', i;
    for (i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64ToUtf8(b64) {
    var bin = atob(String(b64).replace(/\s+/g, '')), bytes = new Uint8Array(bin.length), i;
    for (i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  /* ---------- جيتهاب ---------- */
  function apiWith(token, method, path, body) {
    return fetch(API + path, {
      method: method,
      cache: 'no-store',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      if (r.ok) {
        if (r.status === 204) return {};
        return r.json();
      }
      var err = new Error('HTTP ' + r.status);
      err.status = r.status;
      return r.text().then(function (t) { err.body = t; throw err; });
    });
  }
  function api(method, path, body) { return apiWith(state.token, method, path, body); }

  function fetchProducts(token) {
    return apiWith(token, 'GET', '/repos/' + OWNER + '/' + REPO + '/contents/products.json?ref=' + BRANCH)
      .then(function (data) {
        var text = b64ToUtf8(data.content || '');
        var doc = JSON.parse(text);
        var list = doc && Array.isArray(doc.products) ? doc.products : [];
        return list;
      }, function (err) {
        if (err.status === 404) return [];
        throw err;
      });
  }

  /* حفظ كل حاجة في كوميت واحد: المنتجات + الصور الجديدة */
  function commitAll(token, products, images) {
    var head = null, baseTree = null;
    return apiWith(token, 'GET', '/repos/' + OWNER + '/' + REPO + '/git/ref/heads/' + BRANCH)
      .then(function (ref) {
        head = ref.object.sha;
        return apiWith(token, 'GET', '/repos/' + OWNER + '/' + REPO + '/git/commits/' + head);
      })
      .then(function (c) {
        baseTree = c.tree.sha;
        var entries = [];
        var chain = Promise.resolve();
        (images || []).forEach(function (im) {
          chain = chain.then(function () {
            return apiWith(token, 'POST', '/repos/' + OWNER + '/' + REPO + '/git/blobs', {
              content: im.base64, encoding: 'base64'
            }).then(function (b) {
              entries.push({ path: im.path, mode: '100644', type: 'blob', sha: b.sha });
            });
          });
        });
        return chain.then(function () {
          var doc = { updated: today(), products: products };
          var json = JSON.stringify(doc, null, 2) + '\n';
          return apiWith(token, 'POST', '/repos/' + OWNER + '/' + REPO + '/git/blobs', {
            content: utf8ToB64(json), encoding: 'base64'
          });
        }).then(function (b) {
          entries.push({ path: 'products.json', mode: '100644', type: 'blob', sha: b.sha });
          return entries;
        });
      })
      .then(function (entries) {
        return apiWith(token, 'POST', '/repos/' + OWNER + '/' + REPO + '/git/trees', {
          base_tree: baseTree, tree: entries
        });
      })
      .then(function (tree) {
        return apiWith(token, 'POST', '/repos/' + OWNER + '/' + REPO + '/git/commits', {
          message: 'تحديث المنتجات من صفحة الإدارة',
          tree: tree.sha,
          parents: [head]
        });
      })
      .then(function (commit) {
        return apiWith(token, 'PATCH', '/repos/' + OWNER + '/' + REPO + '/git/refs/heads/' + BRANCH, {
          sha: commit.sha, force: false
        }).then(function () { return commit; });
      });
  }

  /* ---------- صور الموبايل ---------- */
  function readPhoto(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var max = 1000;
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          var sc = Math.min(1, max / Math.max(w, h));
          var cw = Math.max(1, Math.round(w * sc));
          var ch = Math.max(1, Math.round(h * sc));
          var cv = document.createElement('canvas');
          cv.width = cw; cv.height = ch;
          var ctx = cv.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          var data = cv.toDataURL('image/jpeg', 0.82);
          URL.revokeObjectURL(url);
          resolve({ base64: data.split(',')[1], preview: data });
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('img')); };
      img.src = url;
    });
  }
  function newImagePath(id) {
    return 'images/p-' + id.replace(/[^a-z0-9]/gi, '') + '-' + Date.now().toString(36) + '.jpg';
  }
  function newId() {
    return 'p-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  }

  /* ---------- الرسم ---------- */
  function isDirty() {
    return JSON.stringify(state.products) !== state.snapshot;
  }
  function setStatus(kind, text) {
    var s = el('status'); if (!s) return;
    s.className = 'adm-status' + (kind ? ' ' + kind : '');
    s.textContent = text;
  }
  function idleStatus() {
    if (state.busy) return;
    setStatus(isDirty() ? 'work' : '', isDirty() ? 'فيه تعديلات لسه متحفظتش' : 'كل حاجة متحفظة');
  }

  function render() {
    var list = el('list');
    var samples = state.products.filter(function (p) { return p.sample === true; }).length;

    el('count').textContent = state.products.length
      ? state.products.length + ' منتج' + (samples ? ' • ' + samples + ' تجريبي' : '')
      : 'مفيش منتجات';

    var hint = el('hint');
    if (samples && state.products.length === samples) {
      hint.textContent = 'المنتجات اللي تحت نماذج للعرض. اضيف منتجاتك، وبعدين اضغط «شيل المنتجات التجريبية كلها» عشان كلمة «تجريبي» تختفي من المتجر.';
      hint.hidden = false;
    } else {
      hint.hidden = true;
    }

    el('dropSamples').hidden = samples === 0;

    if (!state.products.length) {
      list.innerHTML = '<div class="adm-empty">مفيش منتجات في المتجر دلوقتي.<br>اضغط «ضيف منتج» وابدأ بمنتجك الأول.</div>';
      idleStatus();
      return;
    }

    list.innerHTML = state.products.map(function (p) {
      var pend = state.images[p.id];
      var src = (pend && pend.preview) ? pend.preview : (p.img || '');
      var pic = src
        ? '<img src="' + esc(src) + '" alt="" loading="lazy" onerror="this.style.display=\'none\'">'
        : 'مفيش صورة';
      var tag = p.sample === true
        ? '<span class="adm-tag">تجريبي</span>'
        : '';
      var old = p.old ? '<s>' + Number(p.old).toLocaleString('en-US') + '</s>' : '';
      return '' +
        '<div class="adm-row" data-id="' + esc(p.id) + '">' +
          '<div class="adm-thumb">' + pic + '</div>' +
          '<div class="adm-meta">' +
            '<p class="adm-name">' + esc(p.name) + '</p>' +
            '<div class="adm-sub">' +
              '<span class="adm-price">' + money(p.price) + '</span>' + old +
              '<span>' + esc(catName(p.cat)) + '</span>' + tag +
            '</div>' +
          '</div>' +
          '<div class="adm-row-btns">' +
            '<button class="adm-mini" type="button" data-edit="' + esc(p.id) + '">تعديل</button>' +
            '<button class="adm-mini del" type="button" data-del="' + esc(p.id) + '">حذف</button>' +
          '</div>' +
        '</div>';
    }).join('');

    idleStatus();
  }

  /* ---------- الدخول ---------- */
  function showGate(msg) {
    el('app').hidden = true;
    el('bar').hidden = true;
    el('gate').hidden = false;
    var e = el('gateErr');
    if (msg) { e.textContent = msg; e.hidden = false; } else { e.hidden = true; }
  }
  function showApp() {
    el('gate').hidden = true;
    el('app').hidden = false;
    el('bar').hidden = false;
  }

  function start(token) {
    state.token = token;
    el('gateBtn').disabled = true;
    el('gateErr').hidden = true;
    setStatus('work', 'جاري تحميل المنتجات…');
    return fetchProducts(token).then(function (list) {
      state.products = list;
      state.snapshot = JSON.stringify(list);
      state.images = {};
      try { localStorage.setItem(TKEY, token); } catch (e) {}
      showApp();
      render();
      setStatus('', 'كل حاجة متحفظة');
    }).catch(function (err) {
      var msg = 'حصل خطأ وانت بتجيب المنتجات. جرّب تاني.';
      if (err.status === 401) msg = 'الكود مش مقبول. اتأكد إنك نسخته كله من أوله لآخره.';
      else if (err.status === 403 || err.status === 404) msg = 'الكود مش عنده صلاحية على المتجر. لازم يكون عليه صلاحية repo.';
      try { localStorage.removeItem(TKEY); } catch (e) {}
      state.token = '';
      showGate(msg);
      throw err;
    }).then(function () {
      el('gateBtn').disabled = false;
    }, function () {
      el('gateBtn').disabled = false;
    });
  }

  /* ---------- الشيت ---------- */
  function openSheet(product) {
    state.editing = product || null;
    el('sheetTitle').textContent = product ? 'تعديل منتج' : 'منتج جديد';
    el('fName').value = product ? product.name : '';
    el('fPrice').value = product ? product.price : '';
    el('fOld').value = product && product.old ? product.old : '';
    el('fDesc').value = product ? (product.desc || '') : '';

    var sel = el('fCat');
    var opts = CATS.slice();
    if (product && product.cat && !opts.some(function (c) { return c.id === product.cat; })) {
      opts.push({ id: product.cat, name: product.cat });
    }
    sel.innerHTML = opts.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>';
    }).join('');
    if (product && product.cat) sel.value = product.cat;
    else if (opts.length) sel.value = opts[0].id;

    var box = el('photoBox');
    var pending = product && state.images[product.id];
    var src = pending ? pending.preview : (product && product.img ? product.img : '');
    box.innerHTML = src ? '<img src="' + esc(src) + '" alt="">' : 'مفيش صورة';

    el('fSample').checked = !!(product && product.sample === true);

    el('photo').value = '';
    el('edErr').hidden = true;
    el('sheet').hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeSheet() {
    el('sheet').hidden = true;
    state.editing = null;
    if (state.images.__new__ && !state.images.__new__.pending) delete state.images.__new__;
    if (state.images.__new__) delete state.images.__new__;
    document.body.style.overflow = '';
  }

  function saveSheet() {
    var name = el('fName').value.trim();
    var price = Number(el('fPrice').value);
    var old = Number(el('fOld').value) || 0;
    var cat = el('fCat').value;
    var desc = el('fDesc').value.trim();
    var err = el('edErr');

    function bad(msg) { err.textContent = msg; err.hidden = false; return false; }
    if (name.length < 2) return bad('اكتب اسم المنتج.');
    if (!isFinite(price) || price <= 0) return bad('اكتب سعر صحيح للمنتج.');
    if (old && old <= price) return bad('السعر قبل الخصم لازم يكون أكبر من السعر الحالي.');

    var p = state.editing;
    var sample = el('fSample').checked;
    if (p) {
      p.name = name; p.price = price; p.old = old; p.cat = cat; p.desc = desc;
      if (sample) p.sample = true; else delete p.sample;
    } else {
      p = { id: newId(), name: name, price: price, old: old, cat: cat, desc: desc, img: '' };
      if (state.images.__new__) {
        state.images[p.id] = state.images.__new__;
        delete state.images.__new__;
      }
      if (sample) p.sample = true;
      state.products.unshift(p);
    }
    if (state.images[p.id] && state.images[p.id].pending) {
      state.images[p.id].path = newImagePath(p.id);
      p.img = state.images[p.id].path;
      state.images[p.id].pending = false;
    }
    err.hidden = true;
    closeSheet();
    render();
    toast('اتحفظ في الصفحة — لسه محتاج «حفظ ونشر»');
  }

  /* ---------- النشر ---------- */
  function publish() {
    if (state.busy) return;
    if (!state.products.length) { toast('مفيش منتجات تنشر'); return; }

    var used = {};
    state.products.forEach(function (p) { if (p.img) used[p.img] = true; });
    var images = [];
    Object.keys(state.images).forEach(function (id) {
      var im = state.images[id];
      if (im && im.pending && used[im.path]) images.push({ path: im.path, base64: im.base64 });
    });

    state.busy = true;
    el('saveBtn').disabled = true;
    setStatus('work', 'جاري النشر…');

    commitAll(state.token, state.products, images).then(function () {
      state.snapshot = JSON.stringify(state.products);
      Object.keys(state.images).forEach(function (id) { state.images[id].pending = false; });
      state.busy = false;
      el('saveBtn').disabled = false;
      setStatus('ok', 'تم النشر — التعديل بيظهر على المتجر خلال دقيقة');
      toast('تم النشر');
    }).catch(function (err) {
      state.busy = false;
      el('saveBtn').disabled = false;
      var msg = 'حصل خطأ وانت بتنشر. اتأكد من النت وجرّب تاني.';
      if (err && err.status === 401) msg = 'الكود مش مقبول أو انتهت صلاحيته. اضغط «تغيير الكود» وحط كود جديد.';
      else if (err && (err.status === 403 || err.status === 404)) msg = 'الكود مش عنده صلاحية يعدّل المتجر. لازم يكون عليه صلاحية repo.';
      else if (err && err.status === 409) msg = 'حصل تعارض في الحفظ. جرّب تاني.';
      setStatus('bad', msg);
    });
  }

  /* ---------- الأحداث ---------- */
  function wire() {
    el('gateBtn').addEventListener('click', function () {
      var t = el('tok').value.trim();
      if (t.length < 20) {
        var e = el('gateErr');
        e.textContent = 'الكود قصير — انسخ النص كله اللي بيبدأ بـ ghp_';
        e.hidden = false;
        return;
      }
      start(t).catch(function () {});
    });
    el('tok').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') el('gateBtn').click();
    });

    el('signOut').addEventListener('click', function () {
      if (isDirty() && !window.confirm('فيه تعديلات لسه ما اتنشرتش. تحب تطلع برضه؟')) return;
      try { localStorage.removeItem(TKEY); } catch (e) {}
      state.token = '';
      state.products = [];
      state.snapshot = '';
      state.images = {};
      el('tok').value = '';
      showGate('');
    });

    el('addBtn').addEventListener('click', function () { openSheet(null); });
    el('sheetClose').addEventListener('click', closeSheet);
    el('edCancel').addEventListener('click', closeSheet);
    el('edSave').addEventListener('click', saveSheet);
    el('sheet').addEventListener('click', function (ev) {
      if (ev.target === el('sheet')) closeSheet();
    });

    el('photo').addEventListener('change', function () {
      var f = el('photo').files && el('photo').files[0];
      if (!f) return;
      var box = el('photoBox');
      box.innerHTML = 'بنجهز الصورة…';
      readPhoto(f).then(function (im) {
        var p = state.editing;
        var id = p ? p.id : '__new__';
        state.images[id] = { base64: im.base64, preview: im.preview, path: newImagePath(p ? p.id : newId()), pending: true };
        box.innerHTML = '<img src="' + im.preview + '" alt="">';
        el('edErr').hidden = true;
      }).catch(function () {
        box.innerHTML = 'مفيش صورة';
        var e = el('edErr');
        e.textContent = 'الصورة دي مش مقروءة. جرّب صورة تانية من الكاميرا أو المعرض.';
        e.hidden = false;
      });
    });

    el('list').addEventListener('click', function (ev) {
      var t = ev.target.closest('button'); if (!t) return;
      var id;
      if ((id = t.getAttribute('data-edit'))) {
        for (var i = 0; i < state.products.length; i++) {
          if (state.products[i].id === id) { openSheet(state.products[i]); return; }
        }
      } else if ((id = t.getAttribute('data-del'))) {
        if (t.getAttribute('data-confirm') === '1') {
          state.products = state.products.filter(function (p) { return p.id !== id; });
          delete state.images[id];
          render();
          toast('اتشال من القايمة — لسه محتاج «حفظ ونشر»');
        } else {
          t.setAttribute('data-confirm', '1');
          t.textContent = 'متأكد؟';
          setTimeout(function () {
            if (!t.isConnected) return;
            t.removeAttribute('data-confirm');
            t.textContent = 'حذف';
          }, 4000);
        }
      }
    });

    el('dropSamples').addEventListener('click', function () {
      var b = el('dropSamples');
      if (b.getAttribute('data-confirm') !== '1') {
        b.setAttribute('data-confirm', '1');
        b.textContent = 'متأكد؟ اضغط تاني — هيتشالوا من القايمة';
        setTimeout(function () {
          b.removeAttribute('data-confirm');
          b.textContent = 'شيل المنتجات التجريبية كلها';
        }, 5000);
        return;
      }
      b.removeAttribute('data-confirm');
      b.textContent = 'شيل المنتجات التجريبية كلها';
      state.products = state.products.filter(function (p) { return p.sample !== true; });
      render();
      toast('النماذج اتشالت — لسه محتاج «حفظ ونشر»');
    });

    el('saveBtn').addEventListener('click', publish);

    window.addEventListener('beforeunload', function (ev) {
      if (isDirty()) { ev.preventDefault(); ev.returnValue = ''; }
    });
  }

  /* ---------- التشغيل ---------- */
  function boot() {
    wire();
    var saved = '';
    try { saved = localStorage.getItem(TKEY) || ''; } catch (e) {}
    if (saved) {
      start(saved).catch(function () {});
    } else {
      showGate('');
    }
  }

  /* للتجربة والمراجعة من بره الصفحة */
  window.TalqiAdmin = {
    commitAll: commitAll,
    fetchProducts: fetchProducts,
    getProducts: function () { return state.products.slice(); },
    setProducts: function (list) { state.products = list; state.snapshot = JSON.stringify(list); render(); },
    render: render
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
