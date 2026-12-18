/* ================================================================
   تلقي — الاتصال بقاعدة البيانات.
   الرابط والمفتاح العام بس (مفيش أي مفتاح سري هنا).
   الحماية الحقيقية في قواعد قاعدة البيانات نفسها: الزائر يقدر
   يبعت طلب جديد بس، ومحدش يقدر يقرا الطلبات غير بعد تسجيل الدخول.
   ================================================================ */

window.SB = {
  url: 'https://mwmrzxlzmnyyqvphfejv.supabase.co',
  key: 'sb_publishable_liXJNmlgl9r4dbBFvha4MA_W6sFvbfF',
  /* أسماء الجداول والمخزن. لو المتجر بقى في مشروع فيه تطبيقات تانية،
     الأسماء بتبقى بـ talqi_ عشان مفيش حاجة تتلخبط. */
  tables: { products: 'talqi_products', orders: 'talqi_orders' },
  bucket: 'talqi-products'
};

window.sbTable = function (name) {
  return (window.SB.tables && window.SB.tables[name]) || name;
};

(function () {
  var SB = window.SB;

  /* طلب واحد لقاعدة البيانات */
  window.sbFetch = function (path, opts) {
    opts = opts || {};
    var headers = opts.headers || {};
    headers['apikey'] = SB.key;
    /* المفتاح العام بيتحط في apikey، والتوكن بتاع الدخول بس هو اللي بيتحط في Authorization */
    if (opts.token) headers['Authorization'] = 'Bearer ' + opts.token;
    if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (opts.prefer) headers['Prefer'] = opts.prefer;
    return fetch(SB.url + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store'
    }).then(function (r) {
      var ct = r.headers.get('content-type') || '';
      var body = ct.indexOf('json') >= 0 ? r.json() : r.text();
      return body.then(function (data) {
        if (!r.ok) {
          var msg = (data && (data.message || data.error_description || data.error || data.msg)) || ('HTTP ' + r.status);
          var err = new Error(msg);
          err.status = r.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    });
  };
})();
