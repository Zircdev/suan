// ---------- 后端地址自适应 ----------
// 静态部署版本通过 window.__API_CANDIDATES__ 列出候选后端地址，
// 按顺序健康探测，命中第一个可用者；隧道换地址后前端仍能自动连上。
// 增强：运行期持续巡检，当前后端失联时自动切换到下一个可用地址。
(function () {
  if (window.__apiBridgeLoaded) return;
  window.__apiBridgeLoaded = true;

  var CAND = (window.__API_CANDIDATES__ || []).filter(function (s) { return !!s; });
  if (window.__API_BASE__ && CAND.indexOf(window.__API_BASE__) < 0) CAND.unshift(window.__API_BASE__);
  var PROBE = (window.__API_BASE__ || CAND[0] || '').replace(/\/+$/, '');

  function probe(base) {
    if (!base) return Promise.resolve(false);
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 4000);
    return fetch(base + '/api/site/config', ctrl ? { signal: ctrl.signal } : undefined)
      .then(function (r) { return r.ok; })
      .catch(function () { return false; })
      .then(function (ok) { clearTimeout(timer); return ok; });
  }

  function pickBackend(skip) {
    var chain = Promise.resolve('');
    CAND.forEach(function (base) {
      chain = chain.then(function (found) {
        if (found) return found;
        if (skip && base === skip) return '';
        return probe(base).then(function (ok) { return ok ? base : ''; });
      });
    });
    return chain;
  }

  // 从当前后端拉取最新候选地址（隧道换址后由后端广播）
  function refreshCandidates() {
    if (!PROBE) return Promise.resolve();
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 4000);
    return fetch(PROBE + '/api/site/endpoints', ctrl ? { signal: ctrl.signal } : undefined)
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (data) {
        clearTimeout(timer);
        if (data && data.success && data.endpoints && data.endpoints.length) {
          data.endpoints.forEach(function (u) {
            if (u && CAND.indexOf(u) < 0) CAND.push(u);
          });
        }
      })
      .catch(function () {});
  }

  var origFetch = window.fetch;
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('/api/') === 0 && PROBE) {
      var args = Array.prototype.slice.call(arguments);
      args[0] = PROBE + url;
      return origFetch.apply(this, args).catch(function (err) {
        // 当前后端失联 -> 立即换址重试
        return pickBackend(PROBE).then(function (nxt) {
          if (!nxt || nxt === PROBE) throw err;
          PROBE = nxt.replace(/\/+$/, '');
          window.__API_BASE__ = PROBE;
          args[0] = PROBE + url;
          return origFetch.apply(window, args);
        });
      });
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
    var bar = document.getElementById('staticPreviewBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'staticPreviewBar';
      bar.setAttribute('style', 'position:fixed;left:0;right:0;bottom:0;z-index:9999;background:#1a1a1a;color:#fff;font-size:12px;padding:9px 14px;text-align:center;line-height:1.6');
      document.body.appendChild(bar);
    }
    bar.textContent = text;
  }

  function ready() {
    refreshCandidates().then(function () {
      return pickBackend();
    }).then(function (base) {
      if (base && base !== PROBE) {
        PROBE = base.replace(/\/+$/, '');
        window.__API_BASE__ = PROBE;
      }
      showNotice(PROBE ? 'Instand 在线版 · 后端已连接' : '暂时连不上后端（隧道离线），稍后自动重试。');
    });
  }

  // 运行期巡检：每 20 秒确认当前后端仍可用，失联则自动换址
  function patrol() {
    if (!PROBE) { ready(); return; }
    probe(PROBE).then(function (ok) {
      if (!ok) {
        refreshCandidates().then(function () {
          return pickBackend(PROBE);
        }).then(function (nxt) {
          if (nxt && nxt !== PROBE) {
            PROBE = nxt.replace(/\/+$/, '');
            window.__API_BASE__ = PROBE;
            showNotice('Instand 在线版 · 已自动切换到新的后端地址');
          }
        });
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ready);
  } else { ready(); }

  setInterval(patrol, 20000);
})();
