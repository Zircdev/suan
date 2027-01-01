/* ============================================================
   Instand · 动效交互层（motion.js）
   只负责动画：点击光波、滚动进场、弹窗/面板开合、内容切换、页面切换、标题交互
   不修改任何样式属性（颜色/圆角/阴影/尺寸一律不动）
   ============================================================ */
(function () {
  'use strict';
  if (window.__motionLoaded) return;
  window.__motionLoaded = true;

  var EASE = 'cubic-bezier(.32,.72,.24,1)';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var DARK = /\bbg-(black|gray-8|gray-9|violet-6|violet-7|green-6|red-6|green-7|red-7)\b/;
  var BTN_LOOK = /\bbg-|\bborder-/;                 // 外观像按钮的链接
  var BTN_BOX = /\b(px|py)-/;                       // 有内边距才是按钮

  /* ---------- 交互元素打标（只给真正的按钮） ---------- */
  function tagInteractive(root) {
    var scope = root || document;
    var list = scope.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"], input[type="reset"]');
    for (var i = 0; i < list.length; i++) markTap(list[i]);
    var links = scope.querySelectorAll('a[href]');
    for (var j = 0; j < links.length; j++) {
      var a = links[j];
      var cn = a.className || '';
      if (!BTN_LOOK.test(cn) || !BTN_BOX.test(cn)) continue;   // 纯文字链接不动
      markTap(a);
    }
  }
  function markTap(el) {
    if (el.classList.contains('m-tap')) return;
    var disp = getComputedStyle(el).display;
    if (disp === 'inline') return;                  // 行内元素不参与位移
    el.classList.add('m-tap');
  }

  /* ---------- 点击光波（严格锁在按钮内） ---------- */
  function rippleHost(el) {
    if (!el || !el.closest) return null;
    var q = el.closest('.quick-app');              // 首页胶囊：形状/大小/颜色都不变，只加光波
    if (q) return q;
    var t = el.closest('.m-tap');
    if (t && t.tagName !== 'A') return t;          // 链接跳转太快，不做光波
    return null;
  }
  document.addEventListener('pointerdown', function (e) {
    if (reduce) return;
    var host = rippleHost(e.target);
    if (!host) return;
    var r = host.getBoundingClientRect();
    var size = Math.max(r.width, r.height) * 1.8;  // 不超过按钮尺寸太多，避免形成大色块
    var wave = document.createElement('span');
    wave.className = 'm-ripple go' + (DARK.test(host.className || '') ? ' on-dark' : '');
    wave.style.setProperty('--m-ripple-size', size + 'px');
    wave.style.left = (e.clientX - r.left) + 'px';
    wave.style.top = (e.clientY - r.top) + 'px';
    host.classList.add('m-ripple-host');
    if (getComputedStyle(host).position === 'static') host.classList.add('m-ripple-rel');
    // 计数：只有最后一个光波结束才解除裁剪，防止连点时光波溢出按钮
    host.__mWaves = (host.__mWaves || 0) + 1;
    host.appendChild(wave);
    setTimeout(function () {
      if (wave.parentNode) wave.parentNode.removeChild(wave);
      host.__mWaves = Math.max(0, (host.__mWaves || 1) - 1);
      if (host.__mWaves === 0) host.classList.remove('m-ripple-host', 'm-ripple-rel');
    }, 1100);
  }, { passive: true });

  /* ---------- 首页大字：逐字母空心 + 点击涟漪推开周围字母 ---------- */
  function initHeroTitle() {
    var h = document.querySelector('main h1');
    if (!h || !h.textContent.trim()) return;
    var text = h.textContent.trim();
    var ink = getComputedStyle(h).color;
    h.setAttribute('aria-label', text);
    h.textContent = '';
    var chars = [];
    for (var i = 0; i < text.length; i++) {
      var s = document.createElement('span');
      s.className = 'm-ch';
      s.textContent = text.charAt(i);
      s.setAttribute('aria-hidden', 'true');
      h.appendChild(s);
      chars.push(s);
    }
    h.classList.add('m-hero');
    h.style.setProperty('--m-hero-ink', ink);

    // 悬停某个字母：该字母变空心（描边），其余保持实心
    chars.forEach(function (c) {
      c.addEventListener('pointerenter', function () {
        chars.forEach(function (o) { o.classList.remove('m-hollow'); });
        c.classList.add('m-hollow');
      });
    });
    h.addEventListener('pointerleave', function () {
      chars.forEach(function (o) { o.classList.remove('m-hollow'); });
    });

    // 点击：涟漪从触点扩散，把周围字母推开再回弹
    h.addEventListener('click', function (e) {
      var hr = h.getBoundingClientRect();
      var px = e.clientX - hr.left, py = e.clientY - hr.top;   // 触点（相对标题左上角）
      chars.forEach(function (c) {
        var cr = c.getBoundingClientRect();
        var dx = (cr.left - hr.left) + cr.width / 2 - px;       // 字母中心（相对标题左上角）
        var dy = (cr.top - hr.top) + cr.height / 2 - py;
        var dist = Math.sqrt(dx * dx + dy * dy);
        var amp = (46 - dist) * 0.62;            // 越近推得越远
        if (amp > 20) amp = 20;
        if (amp < 1) return;
        var ux = dx / (dist || 1), uy = dy / (dist || 1);
        var anim = c.animate([
          { transform: 'translate(0px,0px) scale(1)' },
          { transform: 'translate(' + (ux * amp).toFixed(2) + 'px,' + (uy * amp).toFixed(2) + 'px) scale(1.08)' },
          { transform: 'translate(0px,0px) scale(1)' }
        ], { duration: 640, delay: Math.min(dist * 3.4, 340), easing: EASE });
        anim.onfinish = function () { c.style.transform = ''; };
      });
    });
  }

  /* ---------- 滚动进场 ---------- */
  var revealList = [];
  function collectReveal() {
    revealList = [];
    var seen = {};
    var sels = [
      'main section', 'main article',
      'main [class*="rounded-2xl"]', 'main [class*="rounded-xl"]',
      'main [class*="rounded-3xl"]'
    ];
    for (var s = 0; s < sels.length; s++) {
      var list = document.querySelectorAll(sels[s]);
      for (var i = 0; i < list.length; i++) {
        var el = list[i];
        if (!el.id && !el.className) continue;
        if (el.getAttribute('data-motion-no-reveal')) continue;
        if (seen[el.__motionId]) continue;
        el.__motionId = Math.random().toString(36).slice(2);
        seen[el.__motionId] = 1;
        revealList.push(el);
      }
    }
  }
  function initReveal() {
    if (!('IntersectionObserver' in window)) return;
    collectReveal();
    var vh = window.innerHeight || 800;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target;
        var sibs = revealList.filter(function (x) { return x.parentNode === el.parentNode; });
        var idx = sibs.indexOf(el);
        var delay = Math.min(idx < 0 ? 0 : idx, 8) * 55;
        setTimeout(function () { el.classList.add('m-in'); }, delay);
        io.unobserve(el);
      });
    }, { threshold: 0.04, rootMargin: '0px 0px -4% 0px' });

    revealList.forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r.top < vh * 0.94 && r.height > 0) { el.classList.add('m-in'); return; }  // 首屏直接显示
      el.classList.add('m-reveal');
      io.observe(el);
    });
    // 兜底：任何情况下 2.6 秒内全部可见
    setTimeout(function () {
      revealList.forEach(function (el) { el.classList.add('m-in'); });
    }, 2600);
  }

  /* ---------- 显隐切换动画 ---------- */
  function isHidden(el) {
    return el.classList.contains('hidden') || el.style.display === 'none';
  }
  function animateIn(el) {
    if (reduce) return;
    if (el.__motionAnimating) return;
    el.__motionAnimating = true;
    var a;
    if (el.classList.contains('modal')) {
      a = el.animate(
        [{ opacity: 0, transform: 'scale(.96) translateY(10px)' }, { opacity: 1, transform: 'none' }],
        { duration: 320, easing: EASE });
    } else if (el.id === 'userDropdown' || /dropdown|menu/i.test(el.className || '')) {
      a = el.animate(
        [{ opacity: 0, transform: 'translateY(-6px) scale(.98)' }, { opacity: 1, transform: 'none' }],
        { duration: 240, easing: EASE });
    } else {
      a = el.animate(
        [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
        { duration: 340, easing: EASE });
    }
    a.onfinish = function () { el.__motionAnimating = false; };
  }
  function animateModalOut(el) {
    if (reduce) { el.classList.add('hidden'); el.classList.remove('flex'); return; }
    el.classList.remove('hidden');
    el.classList.add('flex');
    el.__motionClosing = true;
    var a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: 'ease-in', fill: 'forwards' });
    a.onfinish = function () {
      el.classList.add('hidden');
      el.classList.remove('flex');
      el.__motionClosing = false;
      a.cancel();
    };
  }
  function initObserver() {
    if (!('MutationObserver' in window)) return;
    var mo = new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        if (m.type !== 'attributes' || m.attributeName !== 'class') return;
        var el = m.target;
        if (!(el instanceof HTMLElement)) return;
        if (el.__motionClosing) return;
        var was = !m.oldValue || /\bhidden\b/.test(m.oldValue);
        var now = isHidden(el);
        if (was && !now) {
          animateIn(el);
        } else if (!was && now) {
          if (el.classList.contains('modal')) animateModalOut(el);
        }
      });
    });
    mo.observe(document.body, { attributes: true, subtree: true, attributeOldValue: true, attributeFilter: ['class'] });
  }

  /* ---------- 页面切换（无 View Transitions 时降级为淡出） ---------- */
  function initPageTransition() {
    var ok = false;
    try { ok = !!(CSS && CSS.supports && CSS.supports('view-transition-name', 'none')); } catch (e) { ok = false; }
    if (ok) return;
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (!href || href.charAt(0) === '#' || a.target === '_blank' || a.hasAttribute('download')) return;
      if (/^(https?:)?\/\//i.test(href) && a.host && a.host !== location.host) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      document.body.classList.add('m-leaving');
      setTimeout(function () { location.href = a.href; }, 190);
    });
  }

  /* ---------- 启动 ---------- */
  function boot() {
    tagInteractive(document);
    initHeroTitle();
    initReveal();
    initObserver();
    initPageTransition();
    if ('MutationObserver' in window) {
      var mo2 = new MutationObserver(function () { tagInteractive(document); });
      mo2.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
