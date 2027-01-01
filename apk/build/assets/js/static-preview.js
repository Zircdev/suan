// ---------- 后端地址自适应 ----------
// 静态部署版本通过 window.__API_CANDIDATES__ 列出候选后端地址，
// 按顺序健康探测，命中第一个可用者；隧道换地址后前端仍能自动连上。
(function () {
  if (window.__apiBridgeLoaded) return;
  window.__apiBridgeLoaded = true;

  var CAND = (window.__API_CANDIDATES__ || []).filter(function (s) { return !!s; });
  if (window.__API_BASE__ && CAND.indexOf(window.__API_BASE__) < 0) CAND.unshift(window.__API_BASE__);
  var PROBE = (window.__API_BASE__ || CAND[0] || '').replace(/\/+$/, '');

  function probe(base) {
    if (!base) return Promise.resolve(false);
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 3500);
    return fetch(base + '/api/site/config', ctrl ? { signal: ctrl.signal } : undefined)
      .then(function (r) { return r.ok; })
      .catch(function () { return false; })
      .then(function (ok) { clearTimeout(timer); return ok; });
  }

  function pickBackend() {
    var chain = Promise.resolve('');
    CAND.forEach(function (base) {
      chain = chain.then(function (found) {
        if (found) return found;
        return probe(base).then(function (ok) { return ok ? base : ''; });
      });
    });
    return chain;
  }

  var origFetch = window.fetch;
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('/api/') === 0 && PROBE) {
      var args = Array.prototype.slice.call(arguments);
      args[0] = PROBE + url;
      return origFetch.apply(this, args);
    }
    return origFetch.apply(this, arguments);
  };

  var origCreateElement = document.createElement.bind(document);
  document.createElement = function (tag) {
    var el = origCreateElement(tag);
    if (String(tag).toLowerCase() === 'img') {
      var desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      if (desc && desc.set) {
        Object.defineProperty(el, 'src', {
          get: function () { return desc.get.call(this); },
          set: function (v) {
            var val = String(v || '');
            if (PROBE && val.indexOf('/api/') === 0) val = PROBE + val;
            desc.set.call(this, val);
          }
        });
      }
    }
    return el;
  };

  function showNotice(text) {
    if (document.getElementById('staticPreviewBar')) return;
    var bar = document.createElement('div');
    bar.id = 'staticPreviewBar';
    bar.setAttribute('style', 'position:fixed;left:0;right:0;bottom:0;z-index:9999;background:#1a1a1a;color:#fff;font-size:12px;padding:9px 14px;text-align:center;line-height:1.6');
    bar.textContent = text;
    document.body.appendChild(bar);
  }

  function ready() {
    pickBackend().then(function (base) {
      if (base && base !== PROBE) {
        PROBE = base.replace(/\/+$/, '');
        window.__API_BASE__ = PROBE;
      }
      showNotice(PROBE ? 'Instand 在线版 · 后端已连接' : '暂时连不上后端（隧道离线），稍后自动重试。');
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ready);
  } else { ready(); }
})();
