/* The page's and its workers' Date, read from the simulator's clock (http://127.0.0.1:4601/clock). Put in front of the page and of every worker by site/serve.mjs. */
(function () {
  if (self.__simClock) return;
  var Real = Date, c = { base: Real.now(), realBase: Real.now(), speed: 1 }, URL_ = 'http://127.0.0.1:4601/clock';
  function now() { return Math.floor(c.base + (Real.now() - c.realBase) * c.speed); }
  function take(t) {
    var before = now(), n = JSON.parse(t); c = n;
    // A jump looks to the page like a laptop waking up.
    if (Math.abs(now() - before) > 60000 && typeof document !== 'undefined') { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); }
  }
  try { var x = new XMLHttpRequest(); x.open('GET', URL_, false); x.send(); take(x.responseText); } catch (e) { console.error('Simulator clock not reachable: this page is on real time', e); }
  setInterval(function () { fetch(URL_).then(function (r) { return r.text(); }).then(take).catch(function () {}); }, 1000);
  self.Date = new Proxy(Real, {
    construct: function (t, a, n) { return a.length ? Reflect.construct(t, a, n) : Reflect.construct(t, [now()], n); },
    apply: function () { return new Real(now()).toString(); },
    get: function (t, k) { return k === 'now' ? now : Reflect.get(t, k); },
  });
  self.__simClock = { now: now, real: Real };
})();
