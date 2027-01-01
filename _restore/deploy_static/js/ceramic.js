/* ============================================================
   Instand · Ceramic 交互层（ceramic.js）
   14 项新功能，全站自动生效：
    1. 陶瓷深/浅模式切换   2. 命令面板 (Ctrl+K)
    3. 全局快捷键           4. 阅读进度条
    5. 回到顶部             6. 专注模式
    7. 数字滚动动画         8. 3D 卡片倾斜
    9. 打字机标题           10. Konami 彩蛋
   11. 全局图片灯箱        12. 表单草稿自动保存
   13. 复制链接             14. Toast 通知中心
   ============================================================ */
(function () {
  'use strict';
  if (window.__ceramicLoaded) return;
  window.__ceramicLoaded = true;

  var doc = document;
  var root = doc.documentElement;

  function $(s, c) { return (c || doc).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || doc).querySelectorAll(s)); }
  function esc(s) { var d = doc.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }

  /* ---------- Toast 通知中心 (#14) ---------- */
  var toastWrap = null;
  function toast(msg, type) {
    if (!toastWrap) {
      toastWrap = doc.createElement('div');
      toastWrap.className = 'ceramic-toast-wrap';
      doc.body.appendChild(toastWrap);
    }
    var t = doc.createElement('div');
    t.className = 'ceramic-toast ' + (type || '');
    t.textContent = msg;
    toastWrap.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('show'); });
    setTimeout(function () {
      t.classList.remove('show');
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 260);
    }, 2600);
  }
  window.ceramicToast = toast;

  /* ---------- 1. 深/浅陶瓷模式 ---------- */
  function applyTheme(mode) {
    if (mode === 'dark') root.classList.add('ceramic-dark');
    else root.classList.remove('ceramic-dark');
    try { localStorage.setItem('ceramic_theme', mode); } catch (e) {}
    var b = $('#cfToggle');
    if (b) b.querySelector('.cf-txt').textContent = mode === 'dark' ? '浅色' : '深色';
  }
  function toggleTheme() {
    applyTheme(root.classList.contains('ceramic-dark') ? 'light' : 'dark');
  }

  /* ---------- 4. 阅读进度条 ---------- */
  var progress = doc.createElement('div');
  progress.className = 'ceramic-progress';
  doc.body.appendChild(progress);
  function updateProgress() {
    var h = doc.documentElement.scrollHeight - doc.documentElement.clientHeight;
    var p = h > 0 ? (window.scrollY / h) * 100 : 0;
    progress.style.width = Math.min(100, Math.max(0, p)) + '%';
  }

  /* ---------- 5. 回到顶部 ---------- */
  var topBtn = doc.createElement('button');
  topBtn.className = 'ceramic-fab';
  topBtn.style.display = 'none';
  topBtn.innerHTML = '<span class="cf-ico">↑</span><span class="cf-txt">顶部</span>';
  topBtn.onclick = function () { window.scrollTo({ top: 0, behavior: 'smooth' }); };
  doc.body.appendChild(topBtn);

  /* ---------- 浮标（主题 + 命令面板） ---------- */
  var fab = doc.createElement('div');
  fab.className = 'ceramic-fab';
  fab.innerHTML = '<span class="cf-ico">◈</span><span class="cf-txt">陶瓷</span>';
  fab.onclick = function (e) {
    if (e.target.closest('#cfToggle')) return;
    openCmd();
  };
  doc.body.appendChild(fab);
  var toggle = doc.createElement('button');
  toggle.id = 'cfToggle';
  toggle.style.cssText = 'all:unset;cursor:pointer;font-size:11px;color:#8b8b91;padding:0 2px';
  toggle.innerHTML = '<span class="cf-txt">深色</span>';
  toggle.onclick = function (e) { e.stopPropagation(); toggleTheme(); };
  fab.appendChild(toggle);

  /* ---------- 2. 命令面板 ---------- */
  var cmd = doc.createElement('div');
  cmd.className = 'ceramic-cmd';
  cmd.innerHTML =
    '<div class="ceramic-cmd-box">'
    + '<input id="cmInput" type="text" placeholder="搜索页面或执行命令…" autocomplete="off">'
    + '<div class="ceramic-cmd-list" id="cmList"></div>'
    + '</div>';
  doc.body.appendChild(cmd);
  var cmInput = $('#cmInput', cmd);
  var cmList = $('#cmList', cmd);
  var cmSel = 0;
  var cmItems = [];

  function cmCommands() {
    var list = [
      { t: '仪表盘', s: 'g d', go: '/dashboard.html' },
      { t: '聊天', s: 'g c', go: '/chat.html' },
      { t: '市场', s: 'g m', go: '/market.html' },
      { t: '网页接口', s: 'g a', go: '/web-api.html' },
      { t: '论坛', s: 'g f', go: '/ruiflow.html' },
      { t: '学习', s: 'g l', go: '/learn.html' },
      { t: '我的页面', s: 'g p', go: '/profile.html' }
    ];
    try {
      var u = JSON.parse(sessionStorage.getItem('rui_user_object') || 'null');
      if (u && u.role === 'admin') list.push({ t: '控制面板', s: 'g x', go: '/admin.html' });
    } catch (e) {}
    list.push({ t: '切换深色 / 浅色陶瓷', s: '', act: toggleTheme });
    list.push({ t: '专注模式', s: 'f', act: toggleFocus });
    list.push({ t: '回到顶部', s: '', act: function () { window.scrollTo({ top: 0, behavior: 'smooth' }); } });
    list.push({ t: '复制当前链接', s: '', act: function () { copyLink(); } });
    list.push({ t: '快捷键帮助', s: '?', act: showHelp });
    return list;
  }
  function renderCm(kw) {
    kw = (kw || '').toLowerCase();
    cmItems = cmCommands().filter(function (c) {
      return !kw || c.t.toLowerCase().indexOf(kw) >= 0 || (c.s || '').indexOf(kw) >= 0;
    });
    cmSel = 0;
    if (!cmItems.length) { cmList.innerHTML = '<div class="ceramic-cmd-empty">没有匹配的命令</div>'; return; }
    cmList.innerHTML = cmItems.map(function (c, i) {
      return '<div class="ceramic-cmd-item' + (i === 0 ? ' sel' : '') + '" data-i="' + i + '">'
        + '<span>' + esc(c.t) + '</span>'
        + (c.s ? '<span class="ci-kbd">' + esc(c.s) + '</span>' : '')
        + '</div>';
    }).join('');
  }
  function moveCm(d) {
    if (!cmItems.length) return;
    cmSel = (cmSel + d + cmItems.length) % cmItems.length;
    $$('.ceramic-cmd-item', cmList).forEach(function (el, i) { el.classList.toggle('sel', i === cmSel); });
    var cur = cmList.children[cmSel];
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  }
  function runCm(c) {
    closeCmd();
    if (!c) return;
    if (c.go) { window.location.href = c.go; return; }
    if (c.act) c.act();
  }
  function openCmd() {
    cmd.classList.add('show');
    cmInput.value = '';
    renderCm('');
    setTimeout(function () { cmInput.focus(); }, 30);
  }
  function closeCmd() { cmd.classList.remove('show'); }
  cmd.addEventListener('click', function (e) { if (e.target === cmd) closeCmd(); });
  cmInput.addEventListener('input', function () { renderCm(cmInput.value); });
  cmInput.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveCm(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveCm(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); runCm(cmItems[cmSel]); }
    else if (e.key === 'Escape') { e.preventDefault(); closeCmd(); }
  });
  cmList.addEventListener('click', function (e) {
    var it = e.target.closest('.ceramic-cmd-item');
    if (!it) return;
    runCm(cmItems[Number(it.getAttribute('data-i'))]);
  });

  /* ---------- 13. 复制链接 ---------- */
  function copyLink() {
    var url = location.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { toast('链接已复制', 'ok'); }, function () { fallbackCopy(url); });
    } else fallbackCopy(url);
  }
  function fallbackCopy(text) {
    var ta = doc.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    doc.body.appendChild(ta); ta.select();
    try { doc.execCommand('copy'); toast('链接已复制', 'ok'); } catch (e) { toast('复制失败', 'warn'); }
    if (ta.parentNode) ta.parentNode.removeChild(ta);
  }

  /* ---------- 6. 专注模式 ---------- */
  var focusBar = null;
  function toggleFocus() {
    var on = root.classList.toggle('ceramic-focus');
    if (on) {
      focusBar = doc.createElement('div');
      focusBar.className = 'ceramic-focus-bar';
      focusBar.textContent = '专注模式 · 按 Esc 或点击此处退出';
      focusBar.onclick = toggleFocus;
      doc.body.appendChild(focusBar);
    } else if (focusBar && focusBar.parentNode) {
      focusBar.parentNode.removeChild(focusBar); focusBar = null;
    }
    toast(on ? '已进入专注模式' : '已退出专注模式');
  }

  /* ---------- 快捷键帮助 (#3) ---------- */
  function showHelp() {
    var keys = [
      ['Ctrl / ⌘ + K', '命令面板'],
      ['G 然后 D', '仪表盘'],
      ['G 然后 C', '聊天'],
      ['G 然后 M', '市场'],
      ['G 然后 A', '网页接口'],
      ['G 然后 F', '论坛'],
      ['G 然后 L', '学习'],
      ['F', '专注模式'],
      ['?', '快捷键帮助'],
      ['Esc', '关闭面板 / 退出专注']
    ];
    toast('快捷键：' + keys.map(function (k) { return k[0] + ' ' + k[1]; }).join('，'), 'ok');
  }

  /* ---------- 7. 数字滚动动画 ---------- */
  function countUp(el) {
    var raw = el.textContent || '';
    var m = raw.match(/(\d[\d,\.\s]*)/);
    if (!m) return;
    var num = parseFloat(m[1].replace(/[, ]/g, ''));
    if (!isFinite(num)) return;
    var prefix = raw.slice(0, m.index);
    var suffix = raw.slice(m.index + m[1].length);
    var start = performance.now();
    var dur = 650;
    function step(t) {
      var k = Math.min(1, (t - start) / dur);
      var e = 1 - Math.pow(1 - k, 3);
      var v = num * e;
      el.textContent = prefix + (Math.abs(num) >= 1000 ? Math.round(v).toLocaleString() : (Math.round(v * 10) / 10)) + suffix;
      if (k < 1) requestAnimationFrame(step);
      else el.textContent = raw;
    }
    requestAnimationFrame(step);
  }
  function scanNumbers() {
    $$('#ecText, #userEC, .ec-num, [data-count]').forEach(function (el) {
      if (el.__cerCounted) return;
      el.__cerCounted = true;
      countUp(el);
    });
  }

  /* ---------- 8. 3D 卡片倾斜 ---------- */
  function initTilt() {
    $$('.svc-card, .grp-card, .card, .rounded-2xl').forEach(function (el) {
      if (el.__cerTilt) return;
      el.__cerTilt = true;
      el.classList.add('ceramic-tilt');
      var max = 5;
      el.addEventListener('mousemove', function (e) {
        var r = el.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width - .5;
        var y = (e.clientY - r.top) / r.height - .5;
        el.style.transform = 'perspective(700px) rotateX(' + (-y * max) + 'deg) rotateY(' + (x * max) + 'deg) translateY(-2px)';
      });
      el.addEventListener('mouseleave', function () { el.style.transform = ''; });
    });
  }

  /* ---------- 9. 打字机标题 ---------- */
  function initTypewriter() {
    var h = doc.querySelector('main h1');
    if (!h || !h.textContent.trim() || h.__cerTyped) return;
    var text = h.textContent.trim();
    if (text.length > 40) return;
    h.setAttribute('data-cer-orig', text);
    h.textContent = '';
    h.style.opacity = '1';
    var i = 0;
    (function step() {
      if (i > text.length) { h.textContent = text; return; }
      h.textContent = text.slice(0, i++);
      setTimeout(step, 55);
    })();
    h.__cerTyped = true;
  }

  /* ---------- 10. Konami 彩蛋 ---------- */
  var KONAMI = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','b','a'];
  var kIdx = 0;
  var eggOn = false;
  function initKonami() {
    doc.addEventListener('keydown', function (e) {
      if (e.key === KONAMI[kIdx]) {
        kIdx++;
        if (kIdx === KONAMI.length) { kIdx = 0; eggOn = true; celebrate(); }
      } else {
        kIdx = (e.key === KONAMI[0]) ? 1 : 0;
      }
    });
  }
  function celebrate() {
    toast('🌫 陶瓷之力已激活 —— 深感全开', 'ok');
    doc.body.style.transition = 'filter .6s cubic-bezier(.32,.72,.24,1)';
    doc.body.style.filter = 'contrast(1.06) saturate(1.08)';
    setTimeout(function () { doc.body.style.filter = ''; }, 1600);
    var glow = doc.createElement('div');
    glow.style.cssText = 'position:fixed;inset:0;z-index:9999;pointer-events:none;background:radial-gradient(circle at 50% 40%, rgba(255,255,255,.5), transparent 60%);opacity:0;transition:opacity .8s';
    doc.body.appendChild(glow);
    requestAnimationFrame(function () { glow.style.opacity = '1'; });
    setTimeout(function () { glow.style.opacity = '0'; }, 900);
    setTimeout(function () { if (glow.parentNode) glow.parentNode.removeChild(glow); }, 1800);
  }

  /* ---------- 11. 全局图片灯箱 ---------- */
  var lb = doc.createElement('div');
  lb.className = 'ceramic-lightbox';
  lb.innerHTML = '<button class="cl-close">✕</button><img alt="">';
  doc.body.appendChild(lb);
  lb.addEventListener('click', function (e) {
    if (e.target === lb || e.target.classList.contains('cl-close')) lb.classList.remove('show');
  });
  doc.addEventListener('click', function (e) {
    var img = e.target;
    if (!img || img.tagName !== 'IMG') return;
    if (img.closest('.mini-av') || img.closest('.ceramic-lightbox')) return;
    if (img.classList.contains('msg-img')) return;      // 聊天页有自己的灯箱
    if (img.naturalWidth < 160 || img.naturalHeight < 120) return;
    lb.querySelector('img').src = img.src;
    lb.classList.add('show');
  });

  /* ---------- 12. 表单草稿自动保存 ---------- */
  function initDraft() {
    var KEY = 'ceramic_draft_';
    $$('input[type="text"], input[type="email"], textarea').forEach(function (el) {
      if (!el.id && !el.name) return;
      var k = KEY + location.pathname + '#' + (el.id || el.name);
      try {
        var v = localStorage.getItem(k);
        if (v && !el.value) {
          el.value = v;
          el.setAttribute('placeholder', (el.getAttribute('placeholder') || '') + '（已恢复草稿）');
        }
      } catch (err) {}
      var save = function () {
        try { el.value ? localStorage.setItem(k, el.value) : localStorage.removeItem(k); } catch (err) {}
      };
      el.addEventListener('input', save);
      el.addEventListener('change', save);
    });
  }

  /* ---------- 键盘事件总控 ---------- */
  var gPending = false;
  function initKeys() {
    doc.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      var typing = tag === 'input' || tag === 'textarea' || e.target.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault(); openCmd(); return;
      }
      if (typing) return;
      if (e.key === 'Escape') {
        if (root.classList.contains('ceramic-focus')) { toggleFocus(); return; }
        closeCmd(); return;
      }
      if (e.key === '?') { e.preventDefault(); showHelp(); return; }
      if (e.key.toLowerCase() === 'f') { e.preventDefault(); toggleFocus(); return; }
      if (gPending) {
        gPending = false;
        var map = { d: '/dashboard.html', c: '/chat.html', m: '/market.html', a: '/web-api.html', f: '/ruiflow.html', l: '/learn.html', p: '/profile.html', x: '/admin.html' };
        var go = map[e.key.toLowerCase()];
        if (go) { e.preventDefault(); window.location.href = go; }
        return;
      }
      if (e.key.toLowerCase() === 'g') { gPending = true; setTimeout(function () { gPending = false; }, 1200); }
    });
  }

  /* ---------- 页脚署名 ---------- */
  function addPowered() {
    var f = doc.querySelector('footer');
    if (!f) {
      f = doc.createElement('footer');
      f.className = 'w-full px-6 py-5';
      f.style.cssText = 'text-align:center';
      doc.body.appendChild(f);
    }
    if (f.querySelector('.ceramic-powered')) return;
    var p = doc.createElement('div');
    p.className = 'ceramic-powered';
    p.innerHTML = '<span>Powered By CeramicTheme</span>';
    var holder = f.querySelector('.max-w-6xl');
    if (holder) holder.appendChild(p);
    else f.appendChild(p);
  }

  /* ---------- 骨架屏 ---------- */
  function initSkeleton() {
    $$('#serviceList, #galleryList, #orderList, #myOrderList').forEach(function (box) {
      if (!box || box.__cerSk) return;
      box.__cerSk = true;
      var obs = new MutationObserver(function () {
        if (box.children.length === 0 && box.offsetParent !== null) {
          box.innerHTML = '<div class="ceramic-skeleton" style="height:120px"></div><div class="ceramic-skeleton" style="height:120px;margin-top:16px"></div>';
        }
      });
      try { obs.observe(box, { childList: true }); } catch (e) {}
    });
  }

  /* ---------- 启动 ---------- */
  function boot() {
    root.classList.add('ceramic');
    try { applyTheme(localStorage.getItem('ceramic_theme') || 'light'); } catch (e) { applyTheme('light'); }
    addPowered();
    initKeys();
    initKonami();
    initDraft();
    initSkeleton();
    initTypewriter();
    initTilt();
    scanNumbers();
    window.addEventListener('scroll', function () {
      updateProgress();
      var show = window.scrollY > 420;
      topBtn.style.display = show ? 'flex' : 'none';
    }, { passive: true });
    window.addEventListener('resize', updateProgress);
    updateProgress();
    var mo = new MutationObserver(function () { initTilt(); scanNumbers(); initTypewriter(); });
    try { mo.observe(doc.body, { childList: true, subtree: true }); } catch (e) {}
    setTimeout(function () { initTilt(); scanNumbers(); }, 600);
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
