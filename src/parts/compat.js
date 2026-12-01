/* compat.js: small fill-ins so the site also works on iPad/iPhone (Safari, and Chrome on iOS, which uses Safari's engine)
   and on older browsers. Loaded before the PDF reader and the engine. Each one is added only if the browser lacks it. */
(function () {
  var def = function (obj, name, fn) { if (obj && !obj[name]) try { Object.defineProperty(obj, name, { value: fn, writable: true, configurable: true }); } catch (e) {} };

  // 1. Reading a stream with "for await" (the PDF reader does this for the text of every page). Safari does not support it.
  if (typeof ReadableStream !== 'undefined' && typeof Symbol !== 'undefined' && Symbol.asyncIterator) {
    var values = function (opts) {
      var reader = this.getReader(), keep = !!(opts && opts.preventCancel);
      var it = {
        next: function () { return reader.read(); },
        'return': function (v) {
          var done = function () { try { reader.releaseLock(); } catch (e) {} return { done: true, value: v }; };
          return keep ? Promise.resolve(done()) : reader.cancel(v).then(done, done);
        }
      };
      it[Symbol.asyncIterator] = function () { return this; };
      return it;
    };
    def(ReadableStream.prototype, 'values', values);
    def(ReadableStream.prototype, Symbol.asyncIterator, ReadableStream.prototype.values);
  }

  // 2. Newer built-ins used by the PDF reader and our own code
  def(Promise, 'withResolvers', function () { var r, j, p = new this(function (a, b) { r = a; j = b; }); return { promise: p, resolve: r, reject: j }; });
  def(Promise, 'try', function (fn) { var C = this, a = [].slice.call(arguments, 1); return new C(function (r) { r(fn.apply(void 0, a)); }); });
  var at = function (i) { var n = this.length; i = Math.trunc(i) || 0; if (i < 0) i += n; return i < 0 || i >= n ? undefined : this[i]; };
  def(Array.prototype, 'at', at); def(String.prototype, 'at', at);
  if (typeof Int8Array !== 'undefined') def(Object.getPrototypeOf(Int8Array.prototype), 'at', at);
  def(Array.prototype, 'findLast', function (f, t) { for (var i = this.length - 1; i >= 0; i--) if (f.call(t, this[i], i, this)) return this[i]; });
  def(Array.prototype, 'findLastIndex', function (f, t) { for (var i = this.length - 1; i >= 0; i--) if (f.call(t, this[i], i, this)) return i; return -1; });
  def(Object, 'hasOwn', function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); });
  def(String.prototype, 'replaceAll', function (s, r) { return s instanceof RegExp ? this.replace(s, r) : this.split(s).join(typeof r === 'function' ? r(s) : r); });
  if (typeof structuredClone === 'undefined') window.structuredClone = function (v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); };

  // 3. Show the real reason if something still breaks, instead of a bare "undefined is not a function"
  window.FP_COMPAT = { ua: navigator.userAgent, iterFixed: true };
})();
