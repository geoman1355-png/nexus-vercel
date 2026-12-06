
/* nexus-game-fix.js
 * Load this AFTER the big <script> that defines GAMES, e.g. just before </body>:
 *   <script src="nexus-game-fix.js"></script>
 * It replaces the external "merge.js" helper used by People Playground and
 * Baldi's Basics with a built-in one that runs inside the game frame.
 */
(function () {
  if (typeof GAMES === 'undefined') return;

  // This function's source is injected into the game page (it runs inside the frame).
  function shim() {
    var cfg = window.fileMergerConfig || { files: [], basePath: '' };
    var origFetch = window.fetch.bind(window);
    var baseDir = cfg.basePath || '';
    var cache = {};

    function abs(p) { return new URL(p, document.baseURI).href; }
    function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }

    // Part-name patterns, most likely first (".partN" is what the other games use).
    var TEMPLATES = [
      function (n, i) { return n + '.part' + i; },
      function (n, i) { return n + '.part' + pad(i, 2); },
      function (n, i) { return n + '.part' + pad(i, 3); },
      function (n, i) { return n + '.' + i; },
      function (n, i) { return n + '.' + pad(i, 2); },
      function (n, i) { return n + '.' + pad(i, 3); },
      function (n, i) { return n + '_part' + i; },
      function (n, i) { return n + '_' + i; },
      function (n, i) { return n + '-' + i; },
      function (n, i) { return n + i; },
      function (n, i) { return n + '.p' + i; },
      function (n, i) { return n + '.part.' + i; }
    ];

    function setStatus(t) {
      var el = document.getElementById('xp-loader-text');
      if (el) el.textContent = t;
    }

    function fetchParts(file) {
      var full = baseDir + file.name, count = file.parts;
      if (count <= 1) {
        // single "part": try the plain name first, then "<name>.part1"
        return origFetch(abs(full)).then(function (r) {
          if (r.ok) return r.blob();
          return origFetch(abs(full + '.part1')).then(function (r2) {
            if (!r2.ok) throw new Error('missing ' + full);
            return r2.blob();
          });
        });
      }
      // find which naming pattern + start index works by probing part 1
      var tries = [];
      TEMPLATES.forEach(function (t) { [1, 0].forEach(function (s) { tries.push([t, s]); }); });
      var chosen = null, firstBlob = null;
      return tries.reduce(function (p, tr) {
        return p.then(function () {
          if (chosen) return;
          return origFetch(abs(tr[0](full, tr[1]))).then(function (r) {
            if (!r.ok) return;
            return r.blob().then(function (b) {
              var head = b.size ? 1 : 0;
              if (head) { chosen = tr; firstBlob = b; }
            });
          }, function () {});
        });
      }, Promise.resolve()).then(function () {
        if (!chosen) throw new Error('could not find parts of ' + full);
        var t = chosen[0], s = chosen[1], jobs = [Promise.resolve(firstBlob)], done = 1;
        for (var k = 1; k < count; k++) {
          (function (idx) {
            jobs.push(origFetch(abs(t(full, s + idx))).then(function (r) {
              if (!r.ok) throw new Error('missing part ' + (s + idx) + ' of ' + full);
              return r.blob();
            }).then(function (b) { done++; setStatus(file.name + ': ' + done + '/' + count); return b; }));
          })(k);
        }
        return Promise.all(jobs);
      }).then(function (blobs) {
        return blobs instanceof Blob ? blobs : new Blob(blobs);
      });
    }

    function match(url) {
      var u;
      try { u = new URL(url, document.baseURI); } catch (e) { return null; }
      var path = u.origin + u.pathname;
      for (var i = 0; i < cfg.files.length; i++) {
        if (path === abs(baseDir + cfg.files[i].name).split('?')[0]) return cfg.files[i];
      }
      return null;
    }

    function load(file) {
      if (!cache[file.name]) {
        cache[file.name] = fetchParts(file).then(function (blob) {
          return blob;
        });
      }
      return cache[file.name];
    }

    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || String(input);
      var file = match(url);
      if (!file) return origFetch(input, init);
      return load(file).then(function (blob) {
        var type = /\.wasm$/i.test(file.name) ? 'application/wasm' : 'application/octet-stream';
        return new Response(blob, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(blob.size) } });
      }, function (err) {
        console.error('[nexus-game-fix]', err);
        setStatus('Failed: ' + err.message);
        return origFetch(input, init);
      });
    };

    // Older Unity builds use XMLHttpRequest instead of fetch.
    var OrigXHR = window.XMLHttpRequest;
    function XHR() {
      var x = new OrigXHR(), file = null, openArgs = null, self = this;
      var props = {};
      ['onload', 'onerror', 'onprogress', 'onreadystatechange', 'onloadend', 'responseType', 'timeout', 'withCredentials'].forEach(function (p) {
        Object.defineProperty(self, p, { get: function () { return props[p] !== undefined ? props[p] : x[p]; }, set: function (v) { props[p] = v; if (!file) x[p] = v; } });
      });
      ['readyState', 'status', 'statusText', 'response', 'responseText', 'responseURL'].forEach(function (p) {
        Object.defineProperty(self, p, { get: function () { return file ? self['_' + p] : x[p]; } });
      });
      self.open = function (m, u) { openArgs = arguments; file = match(u); if (!file) { Object.keys(props).forEach(function (k) { x[k] = props[k]; }); return x.open.apply(x, arguments); } };
      self.setRequestHeader = function () { if (!file) x.setRequestHeader.apply(x, arguments); };
      self.addEventListener = function () { return x.addEventListener.apply(x, arguments); };
      self.abort = function () { x.abort(); };
      self.getResponseHeader = function (n) { return file ? null : x.getResponseHeader(n); };
      self.getAllResponseHeaders = function () { return file ? '' : x.getAllResponseHeaders(); };
      self.overrideMimeType = function () { if (!file) x.overrideMimeType.apply(x, arguments); };
      self.send = function (body) {
        if (!file) { Object.keys(props).forEach(function (k) { x[k] = props[k]; }); return x.send(body); }
        load(file).then(function (blob) {
          return props.responseType === 'arraybuffer' ? blob.arrayBuffer() : props.responseType === 'blob' ? blob : blob.text();
        }).then(function (res) {
          self._readyState = 4; self._status = 200; self._statusText = 'OK'; self._response = res; self._responseURL = abs(baseDir + file.name);
          try { self._responseText = typeof res === 'string' ? res : ''; } catch (e) {}
          var ev = { target: self, type: 'load', lengthComputable: true, loaded: res.byteLength || res.size || 0, total: res.byteLength || res.size || 0 };
          if (props.onreadystatechange) props.onreadystatechange(ev);
          if (props.onprogress) props.onprogress(ev);
          if (props.onload) props.onload(ev);
          if (props.onloadend) props.onloadend(ev);
        }, function (err) {
          console.error('[nexus-game-fix]', err);
          if (props.onerror) props.onerror({ target: self, type: 'error' });
        });
      };
    }
    window.XMLHttpRequest = XHR;
  }

  var tag = '<script>/*nexus-game-fix*/(' + shim.toString() + ')();<\/script>';
  var re = /<script[^>]*src=["'][^"']*merge\.js["'][^>]*>\s*<\/script>/i;

  // Unity resolves streamingAssetsUrl against the page address, which is
  // "about:srcdoc" inside the frame and not a valid base. Make it absolute.
  var saRe = /streamingAssetsUrl\s*:\s*(["'])((?!https?:|\/\/|data:|blob:)[^"']*)\1/g;
  var swRe = /navigator\.serviceWorker\.register\(\s*["'][^"']*["']\s*\)/g;

  Object.keys(GAMES).forEach(function (k) {
    var h = GAMES[k];
    if (typeof h === 'string' && h.indexOf('nexus-sa-fix') < 0) {
      var h2 = h.replace(saRe, function (m, q, v) {
        return 'streamingAssetsUrl: new URL(' + q + v + q + ', document.baseURI).href /*nexus-sa-fix*/';
      }).replace(swRe, 'Promise.resolve() /*nexus-sw-off*/');
      if (h2 !== h) GAMES[k] = h = h2;
    }
    if (typeof h === 'string' && re.test(h) && h.indexOf('nexus-game-fix') < 0) {
      GAMES[k] = h.replace(re, function () { return tag; });
    }
  });
})();
