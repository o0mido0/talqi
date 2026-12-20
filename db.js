/* ================================================================
   تلقي — الاتصال بقاعدة البيانات (Firebase / Firestore).
   المفتاح اللي هنا مفتاح عام (بابليك) ومش سر: الحماية الحقيقية في
   قواعد الأمان على السيرفر — الزائر يقدر يبعت طلب جديد بس، ومحدش
   يقدر يقرا الطلبات غير بعد تسجيل دخول المشرف.
   ================================================================ */

window.FB = {
  apiKey: 'AIzaSyC8PmC6CPARBYa5oH3efVCPFNz1BMDsTTg',
  projectId: 'talqi-e86ec',
  base: 'https://firestore.googleapis.com/v1/projects/talqi-e86ec/databases/(default)/documents',
  auth: 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword',
  refresh: 'https://securetoken.googleapis.com/v1/token',
  colProducts: 'talqi_products',
  colOrders: 'talqi_orders'
};

(function () {
  var FB = window.FB;

  /* ---------- تحويل بين جافاسكريبت وشكل فايرستور ---------- */
  function enc(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'string') return { stringValue: v };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') {
      return (v % 1 === 0 && Math.abs(v) < 1e15) ? { integerValue: String(v) } : { doubleValue: v };
    }
    if (v instanceof Date) return { timestampValue: v.toISOString() };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
    if (typeof v === 'object') {
      var f = {};
      Object.keys(v).forEach(function (k) { f[k] = enc(v[k]); });
      return { mapValue: { fields: f } };
    }
    return { nullValue: null };
  }

  function dec(v) {
    if (!v) return null;
    if ('stringValue' in v) return v.stringValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('timestampValue' in v) return v.timestampValue;
    if ('nullValue' in v) return null;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
    if ('mapValue' in v) {
      var o = {};
      var f = v.mapValue.fields || {};
      Object.keys(f).forEach(function (k) { o[k] = dec(f[k]); });
      return o;
    }
    return null;
  }

  function encDoc(obj) {
    var f = {};
    Object.keys(obj).forEach(function (k) {
      if (obj[k] !== undefined) f[k] = enc(obj[k]);
    });
    return { fields: f };
  }

  function decDoc(d) {
    var o = dec({ mapValue: { fields: d.fields || {} } }) || {};
    if (d.name) o.id = d.name.split('/').pop();
    return o;
  }

  function headers(token) {
    var h = { 'Content-Type': 'application/json' };
    if (token) h['Authorization'] = 'Bearer ' + token;
    return h;
  }

  function handle(r) {
    return r.text().then(function (t) {
      var data = null;
      try { data = t ? JSON.parse(t) : null; } catch (e) { data = null; }
      if (!r.ok) {
        var msg = (data && data.error && (data.error.message || data.error)) || ('HTTP ' + r.status);
        var err = new Error(msg);
        err.status = r.status;
        throw err;
      }
      return data;
    });
  }

  /* ---------- قراءة ---------- */
  window.fsList = function (coll, token, limit) {
    var url = FB.base + '/' + coll + '?key=' + FB.apiKey + (limit ? '&pageSize=' + limit : '');
    return fetch(url, { headers: headers(token), cache: 'no-store' })
      .then(handle)
      .then(function (d) {
        return (d && d.documents ? d.documents.map(decDoc) : []);
      });
  };

  window.fsQueryDesc = function (coll, field, token, limit) {
    var url = FB.base + ':runQuery?key=' + FB.apiKey;
    var body = {
      structuredQuery: {
        from: [{ collectionId: coll }],
        orderBy: [{ field: { fieldPath: field }, direction: 'DESCENDING' }],
        limit: limit || 300
      }
    };
    return fetch(url, { method: 'POST', headers: headers(token), body: JSON.stringify(body) })
      .then(handle)
      .then(function (rows) {
        return (rows || []).filter(function (r) { return r.document; }).map(function (r) { return decDoc(r.document); });
      });
  };

  /* ---------- كتابة ---------- */
  window.fsAdd = function (coll, obj, token) {
    var url = FB.base + '/' + coll + '?key=' + FB.apiKey;
    return fetch(url, { method: 'POST', headers: headers(token), body: JSON.stringify(encDoc(obj)) })
      .then(handle)
      .then(decDoc);
  };

  window.fsSet = function (coll, id, obj, token) {
    var url = FB.base + '/' + coll + '/' + encodeURIComponent(id) + '?key=' + FB.apiKey;
    return fetch(url, { method: 'PATCH', headers: headers(token), body: JSON.stringify(encDoc(obj)) })
      .then(handle)
      .then(decDoc);
  };

  window.fsPatch = function (coll, id, obj, token) {
    var keys = Object.keys(obj);
    var mask = keys.map(function (k) { return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');
    var url = FB.base + '/' + coll + '/' + encodeURIComponent(id) + '?' + mask + '&key=' + FB.apiKey;
    return fetch(url, { method: 'PATCH', headers: headers(token), body: JSON.stringify(encDoc(obj)) })
      .then(handle)
      .then(decDoc);
  };

  window.fsDelete = function (coll, id, token) {
    var url = FB.base + '/' + coll + '/' + encodeURIComponent(id) + '?key=' + FB.apiKey;
    return fetch(url, { method: 'DELETE', headers: headers(token) }).then(handle);
  };

  /* ---------- الدخول ---------- */
  window.fbSignIn = function (email, password) {
    return fetch(FB.auth + '?key=' + FB.apiKey, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password, returnSecureToken: true })
    }).then(handle).then(function (d) {
      return {
        idToken: d.idToken,
        refreshToken: d.refreshToken,
        uid: d.localId,
        email: d.email,
        expiresAt: Date.now() + (Number(d.expiresIn || 3600) * 1000)
      };
    });
  };

  window.fbRefresh = function (refreshToken) {
    return fetch(FB.refresh + '?key=' + FB.apiKey, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(refreshToken)
    }).then(handle).then(function (d) {
      return {
        idToken: d.id_token,
        refreshToken: d.refresh_token,
        expiresAt: Date.now() + (Number(d.expires_in || 3600) * 1000)
      };
    });
  };

  /* ---------- إضافات التطبيق: استعلام بشرط، قراءة مستند، حسابات العملاء ---------- */
  window.fsQueryEq = function (coll, field, value, token, limit) {
    var url = FB.base + ':runQuery?key=' + FB.apiKey;
    var body = {
      structuredQuery: {
        from: [{ collectionId: coll }],
        where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: enc(value) } },
        limit: limit || 100
      }
    };
    return fetch(url, { method: 'POST', headers: headers(token), body: JSON.stringify(body) })
      .then(handle)
      .then(function (rows) {
        return (rows || []).filter(function (r) { return r.document; }).map(function (r) { return decDoc(r.document); });
      });
  };

  window.fsGet = function (coll, id, token) {
    var url = FB.base + '/' + coll + '/' + encodeURIComponent(id) + '?key=' + FB.apiKey;
    return fetch(url, { headers: headers(token), cache: 'no-store' }).then(handle).then(decDoc);
  };

  window.fbSignUp = function (email, password) {
    return fetch('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + FB.apiKey, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password, returnSecureToken: true })
    }).then(handle).then(function (d) {
      return {
        idToken: d.idToken,
        refreshToken: d.refreshToken,
        uid: d.localId,
        email: d.email,
        expiresAt: Date.now() + (Number(d.expiresIn || 3600) * 1000)
      };
    });
  };

  window.fbDeleteAccount = function (idToken) {
    return fetch('https://identitytoolkit.googleapis.com/v1/accounts:delete?key=' + FB.apiKey, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: idToken })
    }).then(handle);
  };

})();
