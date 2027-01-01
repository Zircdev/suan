// ==================== Instand 公共前端模块 site.js ====================
// 全站移动端样式（统一注入，保证所有页面都适配手机）
(function(){
  if (document.getElementById('mobileCssLink')) return;
  var l = document.createElement('link');
  l.id = 'mobileCssLink';
  l.rel = 'stylesheet';
  l.href = '/css/mobile.css';
  document.head.appendChild(l);
})();
// 职责：网站配置读取/应用、角色等级着色、传统节日判断
// 依赖：无（纯浏览器 JS）

// ---------- 用户头像工具（全站共用） ----------
var AVATAR_COLORS = ['#e11d48', '#ea580c', '#d97706', '#16a34a', '#2563eb', '#db2777', '#65a30d', '#0891b2'];
function avatarColor(name) {
  let h = 0;
  const s = String(name || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function avatarText(name) {
  return name ? String(name).charAt(0).toUpperCase() : '?';
}

// ---------- 角色颜色映射（唯一确定，别处不可覆盖） ----------
const LEVEL_META = {
  admin:    { name: '管理员',   color: '#7c3aed' },  // 紫色（仅管理员）
  core:     { name: '主要成员', color: '#2563eb' },  // 蓝色
  verified: { name: '认证成员', color: '#ca8a04' },  // 黄色
  banned:   { name: '封禁用户', color: '#16a34a' },  // 绿色
  member:   { name: '普通成员', color: '#6b7280' }   // 灰色（普通默认）
};

// ---------- 节日模式（手动开关 + 中国传统节日自动） ----------
let SITE_CONFIG = { siteName: 'Instand', noticeText: '', noticeEnabled: false, maintainMode: false, festivalMode: false };
let siteConfigLoaded = false;

function festivalCssColor() {
  return '#dc2626'; // 节日红色
}

// 中国传统节日表（含农历换算）
// 返回当前日期命中的节日名，无则返回 null
function getFestivalName(date) {
  const d = date || new Date();
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();

  // 公历节日
  const solar = {
    '1-1': '元旦',
    '5-1': '劳动节',
    '6-1': '儿童节',
    '10-1': '国庆节'
  };
  if (solar[`${m}-${day}`]) return solar[`${m}-${day}`];

  // 农历节日（清明为节气，单独处理）
  const lunar = getLunarDate(y, m, day);
  if (!lunar) return null;
  if (lunar.m === 1 && lunar.d === 1) return '春节';
  if (lunar.m === 1 && lunar.d === 15) return '元宵节';
  if (lunar.m === 5 && lunar.d === 5) return '端午节';
  if (lunar.m === 7 && lunar.d === 7) return '七夕节';
  if (lunar.m === 8 && lunar.d === 15) return '中秋节';
  if (lunar.m === 9 && lunar.d === 9) return '重阳节';
  if (lunar.m === 12 && lunar.d === 30) return '除夕';
  if (lunar.m === 12 && lunar.d === 29 && nextIsBigMonth(y, 12)) return '除夕';

  // 清明节（节气，约4月4-6日）
  const qingming = getQingming(y);
  if (m === qingming.m && day === qingming.d) return '清明节';

  return null;
}

function isFestivalToday() {
  if (SITE_CONFIG.festivalMode) return true; // 手动开启
  return !!getFestivalName(new Date());
}

// ---------- 农历换算（查表法，覆盖 1900-2100） ----------
const LUNAR_INFO = [
  0x04bd8,0x04ae0,0x0a570,0x054d5,0x0d260,0x0d950,0x16554,0x056a0,0x09ad0,0x055d2,
  0x04ae0,0x0a5b6,0x0a4d0,0x0d250,0x1d255,0x0b540,0x0d6a0,0x0ada2,0x095b0,0x14977,
  0x04970,0x0a4b0,0x0b4b5,0x06a50,0x06d40,0x1ab54,0x02b60,0x09570,0x052f2,0x04970,
  0x06566,0x0d4a0,0x0ea50,0x06e95,0x05ad0,0x02b60,0x186e3,0x092e0,0x1c8d7,0x0c950,
  0x0d4a0,0x1d8a6,0x0b550,0x056a0,0x1a5b4,0x025d0,0x092d0,0x0d2b2,0x0a950,0x0b557,
  0x06ca0,0x0b550,0x15355,0x04da0,0x0a5b0,0x14573,0x052b0,0x0a9a8,0x0e950,0x06aa0,
  0x0aea6,0x0ab50,0x04b60,0x0aae4,0x0a570,0x05260,0x0f263,0x0d950,0x05b57,0x056a0,
  0x096d0,0x04dd5,0x04ad0,0x0a4d0,0x0d4d4,0x0d250,0x0d558,0x0b540,0x0b5a0,0x195a6,
  0x095b0,0x049b0,0x0a974,0x0a4b0,0x0b27a,0x06a50,0x06d40,0x0af46,0x0ab60,0x09570,
  0x04af5,0x04970,0x064b0,0x074a3,0x0ea50,0x06b58,0x05ac0,0x0ab60,0x096d5,0x092e0,
  0x0c960,0x0d954,0x0d4a0,0x0da50,0x07552,0x056a0,0x0abb7,0x025d0,0x092d0,0x0cab5,
  0x0a950,0x0b4a0,0x0baa4,0x0ad50,0x055d9,0x04ba0,0x0a5b0,0x15176,0x052b0,0x0a930,
  0x07954,0x06aa0,0x0ad50,0x05b52,0x04b60,0x0a6e6,0x0a4e0,0x0d260,0x0ea65,0x0d530,
  0x05aa0,0x076a3,0x096d0,0x04afb,0x04ad0,0x0a4d0,0x1d0b6,0x0d250,0x0d520,0x0dd45,
  0x0b5a0,0x056d0,0x055b2,0x049b0,0x0a577,0x0a4b0,0x0aa50,0x1b255,0x06d20,0x0ada0,
  0x14b63,0x09370,0x049f8,0x04970,0x064b0,0x168a6,0x0ea50,0x06b20,0x1a6c4,0x0aae0,
  0x092e0,0x0d2e3,0x0c960,0x0d557,0x0d4a0,0x0da50,0x05d55,0x056a0,0x0a6d0,0x055d4,
  0x052d0,0x0a9b8,0x0a950,0x0b4a0,0x0b6a6,0x0ad50,0x055a0,0x0aba4,0x0a5b0,0x052b0,
  0x0b273,0x06930,0x07337,0x06aa0,0x0ad50,0x14b55,0x04b60,0x0a570,0x054e4,0x0d160,
  0x0e968,0x0d520,0x0daa0,0x16aa6,0x056d0,0x04ae0,0x0a9d4,0x0a2d0,0x0d150,0x0f252,
  0x0d520
];
const LUNAR_START_YEAR = 1900;

function lunarInfo(y) {
  return LUNAR_INFO[y - LUNAR_START_YEAR] || 0;
}
function leapMonth(y) { return lunarInfo(y) & 0xf; }
function leapDays(y) {
  if (leapMonth(y)) return (lunarInfo(y) & 0x10000) ? 30 : 29;
  return 0;
}
function lunarYearDays(y) {
  let sum = 348;
  for (let i = 0x8000; i > 0x8; i >>= 1) sum += (lunarInfo(y) & i) ? 1 : 0;
  return sum + leapDays(y);
}
function monthDays(y, m) {
  return (lunarInfo(y) & (0x10000 >> m)) ? 30 : 29;
}
function nextIsBigMonth(y, m) {
  // 判断下一个月是否大月（用于除夕判断：腊月廿九是否除夕）
  return monthDays(y, m + 1) === 30;
}

// 计算 (y,m,d) 对应的农历 {m, d, leap}
function getLunarDate(y, m, d) {
  const base = new Date(LUNAR_START_YEAR, 0, 31); // 1900-01-31 为农历1900年正月初一
  const now = new Date(y, m - 1, d);
  let offset = Math.floor((now - base) / 86400000);
  let i;
  for (i = LUNAR_START_YEAR; i < 2101 && offset > 0; i++) {
    const yd = lunarYearDays(i);
    offset -= yd;
  }
  if (offset < 0) { offset += lunarYearDays(i - 1); i--; }
  let leap = leapMonth(i);
  let isLeap = false;
  let j;
  for (j = 1; j < 13 && offset > 0; j++) {
    if (leap > 0 && j === (leap + 1) && !isLeap) {
      --j; isLeap = true;
      const ld = leapDays(i);
      offset -= ld;
    } else {
      const md = monthDays(i, j);
      offset -= md;
    }
    if (isLeap && j === (leap + 1)) isLeap = false;
  }
  return { m: j, d: offset + 1, leap: isLeap };
}

// 清明节气近似：4月4日（平年）或4月5日（闰年前后），用简单公式估算
function getQingming(year) {
  // 通用简化：清明在 4月4-6日
  // y % 4 === 0 时（闰年前一年偏5日），更准确算法：20.1234 + (y*0.2422 + 4.81) - floor(y/4)
  const day = Math.floor((year * 0.2422 + 4.81) - Math.floor(year / 4)) + (year % 4 === 0 ? 1 : 0);
  // 该公式给出 4月4日或4月5日
  return { m: 4, d: (day >= 4 && day <= 6) ? day : 5 };
}

// ---------- 站点配置 ----------
function fetchSiteConfig(cb) {
  // 成功回调 cb(config)，失败时用默认值（不阻塞页面）
  try {
    fetch('/api/site/config')
      .then(r => r.json())
      .then(data => {
        if (data && data.success) {
          SITE_CONFIG = Object.assign({}, SITE_CONFIG, data.config);
          siteConfigLoaded = true;
          if (cb) cb(SITE_CONFIG);
        }
      })
      .catch(() => { if (cb) cb(SITE_CONFIG); });
  } catch (e) { if (cb) cb(SITE_CONFIG); }
}

// 应用站点配置到页面（动态标题、页面内通知条；维护模式提示由各页处理）
function applySiteConfig() {
  // 标题
  const t = document.title;
  if (SITE_CONFIG.siteName && t && !t.startsWith(SITE_CONFIG.siteName)) {
    document.title = SITE_CONFIG.siteName;
  }
  // 通知横幅（页面中存在 #siteNoticeBar 则填充）
  const bar = document.getElementById('siteNoticeBar');
  if (bar) {
    if (SITE_CONFIG.noticeEnabled && SITE_CONFIG.noticeText) {
      bar.textContent = SITE_CONFIG.noticeText;
      bar.classList.remove('hidden');
    } else {
      bar.classList.add('hidden');
    }
  }
}

// ---------- 工具 ----------
function escHtml(s) {
  const d = document.createElement('div');
  d.textContent = s == null ? '' : String(s);
  return d.innerHTML;
}

// ---------- 用户名渲染工具 ----------
// levelBadgeHtml(level) -> Lv.x 徽标 HTML
function levelBadgeHtml(level) {
  const lv = Number(level) || 1;
  return `<span class="lv-badge" style="font-size:0.65em;font-weight:600;color:#9ca3af;border:1px solid #e5e7eb;border-radius:9999px;padding:0 0.35em;margin-left:0.25em;vertical-align:middle;line-height:1.4">Lv.${lv}</span>`;
}

// ensureNameSpan(el)：确保元素内用户名文本被包在 <span class="uname-text"> 内以着色
// ---------- 道具效果（全站共用：头像装饰 / 彩色昵称 / 昵称框） ----------
const USER_EFFECTS = {};
function addUserEffects(u) {
  if (!u || !u.username) return;
  USER_EFFECTS[u.username] = u.effects || [];
}
function effectsOf(username) {
  if (!username) return [];
  if (USER_EFFECTS[username] && USER_EFFECTS[username].length) return USER_EFFECTS[username];
  try {
    const raw = sessionStorage.getItem('rui_user_object');
    const u = raw ? JSON.parse(raw) : null;
    if (u && u.username === username && Array.isArray(u.effects)) return u.effects;
  } catch (e) {}
  return [];
}
// 道具属于哪类效果：frame 昵称框 / gradient 彩色昵称 / deco 头像装饰
function effectKind(e) {
  if (!e) return '';
  const icon = e.icon || '';
  const title = e.title || '';
  if (icon === '🖼️' || title.indexOf('昵称框') >= 0) return 'frame';
  if (icon === '🌈' || title.indexOf('彩色昵称') >= 0 || title.indexOf('渐变昵称') >= 0) return 'gradient';
  if (icon === '👑' || icon === '⚡' || title.indexOf('头像') >= 0) return 'deco';
  return '';
}
function effectIcons(username) {
  return effectsOf(username).filter(function (e) { return effectKind(e) === 'deco'; })
    .map(function (e) { return e.icon || '✨'; });
}
function hasEffectKind(username, kind) {
  return effectsOf(username).some(function (e) { return effectKind(e) === kind; });
}
function effectDecorHtml(username) {
  const icons = effectIcons(username);
  if (!icons.length) return '';
  return '<span class="fx-decor">' + icons.map(function (i) { return '<i>' + i + '</i>'; }).join('') + '</span>';
}
function effectFrameClass(username) {
  return hasEffectKind(username, 'frame') ? ' fx-frame' : '';
}
function effectGradient(username) {
  return hasEffectKind(username, 'gradient');
}
function ensureEffectStyle() {
  if (document.getElementById('siteEffectStyle')) return;
  const st = document.createElement('style');
  st.id = 'siteEffectStyle';
  st.textContent = [
    '.fx-host{position:relative;display:inline-flex}',
    '.fx-decor{position:absolute;right:-5px;top:-5px;display:flex;gap:1px;font-size:11px;line-height:1;pointer-events:none;z-index:2}',
    '.fx-decor i{font-style:normal;filter:drop-shadow(0 1px 2px rgba(0,0,0,.3))}',
    '.fx-frame{box-shadow:0 0 0 2px #fbbf24,0 0 0 4px rgba(251,191,36,.3)}',
    '.fx-grad{background-image:linear-gradient(90deg,#f43f5e,#f59e0b,#34d399,#60a5fa,#c084fc);-webkit-background-clip:text;background-clip:text;color:transparent!important;-webkit-text-fill-color:transparent}'
  ].join('');
  document.head.appendChild(st);
}

function applyUserStyle(el, user) {
  if (!el || !user) return;
  const role = user.role || 'member';
  const meta = LEVEL_META[role] || LEVEL_META.member;
  const festival = isFestivalToday();
  ensureEffectStyle();
  el.classList.add('uname');
  if (effectGradient(user.username)) {
    el.classList.add('fx-grad');
  } else {
    el.classList.remove('fx-grad');
    el.style.color = festival ? festivalCssColor() : meta.color;
  }
  el.setAttribute('title', `${user.nickname || user.username}（${meta.name}）`);
  // 追加 Lv 徽标（避免重复）
  const badge = el.querySelector('.lv-badge');
  if (badge) badge.remove();
  el.insertAdjacentHTML('beforeend', levelBadgeHtml(user.level));
}

// ---------- 右侧抽屉（论坛 / 学习等次级入口） ----------
function ensureDrawerStyle() {
  if (document.getElementById('siteDrawerStyle')) return;
  const st = document.createElement('style');
  st.id = 'siteDrawerStyle';
  st.textContent = [
    '.site-drawer-btn{width:32px;height:32px;display:flex;align-items:center;justify-content:center;border:none;background:none;border-radius:8px;color:#6b7280;cursor:pointer;transition:background .15s,color .15s}',
    '.site-drawer-btn:hover{background:#f3f4f6;color:#111827}',
    '.site-drawer{position:fixed;top:0;right:0;bottom:0;width:280px;max-width:82vw;background:#fff;z-index:120;transform:translateX(100%);transition:transform .32s cubic-bezier(.32,.72,.24,1);display:flex;flex-direction:column;box-shadow:-10px 0 34px rgba(0,0,0,.07)}',
    '.site-drawer.open{transform:none}',
    '.site-drawer-mask{position:fixed;inset:0;background:rgba(0,0,0,.28);z-index:110;opacity:0;pointer-events:none;transition:opacity .32s}',
    '.site-drawer-mask.open{opacity:1;pointer-events:auto}',
    '.site-drawer-head{display:flex;align-items:center;justify-content:space-between;padding:16px 18px;border-bottom:1px solid #f3f4f4}',
    '.site-drawer-title{font-size:14px;font-weight:600;color:#111827}',
    '.site-drawer-close{width:30px;height:30px;display:flex;align-items:center;justify-content:center;border:none;background:none;border-radius:8px;cursor:pointer;color:#9ca3af;transition:background .15s,color .15s}',
    '.site-drawer-close:hover{background:#f3f4f6;color:#111827}',
    '.site-drawer-body{padding:10px 12px;overflow-y:auto;display:flex;flex-direction:column;gap:2px}',
    '.site-drawer-link{display:flex;flex-direction:column;gap:3px;padding:11px 12px;border-radius:10px;text-decoration:none;transition:background .15s}',
    '.site-drawer-link:hover{background:#f7f7f7}',
    '.site-drawer-link .dl-t{font-size:14px;font-weight:500;color:#111827}',
    '.site-drawer-link .dl-d{font-size:11px;color:#9ca3af}',
    '/* ===== 移动端顶部栏 ===== */',
    '@media(max-width:768px){',
    '  nav{padding:10px 14px!important}',
    '  nav .max-w-6xl{gap:10px}',
    '  nav .flex.items-center.gap-8{gap:10px;flex:1;min-width:0}',
    '  nav .flex.items-center.gap-6{gap:12px;font-size:13px;overflow-x:auto;-webkit-overflow-scrolling:touch;flex-wrap:nowrap!important;scrollbar-width:none}',
    '  nav .flex.items-center.gap-6::-webkit-scrollbar{display:none}',
    '  nav .flex.items-center.gap-6 a{white-space:nowrap;padding:6px 2px}',
    '  nav a.text-xl{font-size:18px}',
    '  .site-drawer-btn{width:36px;height:36px}',
    '  #authArea button,#authArea a,#userMenuBtn{padding:8px 10px!important;font-size:12px!important}',
    '  #userMenuBtn .w-7{width:28px;height:28px}',
    '  #userDropdown{width:210px}',
    '}'
  ].join('');
  document.head.appendChild(st);
}
function closeDrawer() {
  const d = document.getElementById('siteDrawer');
  const m = document.getElementById('siteDrawerMask');
  if (d) { d.classList.remove('open'); d.setAttribute('aria-hidden', 'true'); }
  if (m) m.classList.remove('open');
  document.body.style.overflow = '';
}
function initDrawer() {
  const drawer = document.getElementById('siteDrawer');
  const mask = document.getElementById('siteDrawerMask');
  const btn = document.getElementById('drawerToggle');
  const close = document.getElementById('drawerClose');
  if (!drawer || !mask || !btn) return;
  function openDrawer() {
    drawer.classList.add('open');
    mask.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }
  btn.addEventListener('click', openDrawer);
  if (close) close.addEventListener('click', closeDrawer);
  mask.addEventListener('click', closeDrawer);
  drawer.querySelectorAll('a').forEach(a => a.addEventListener('click', closeDrawer));
  if (!window.__drawerEscBound) {
    window.__drawerEscBound = true;
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeDrawer();
    });
  }
}

// ---------- 统一顶部栏 ----------
// 用法：页面在 body 顶部放一个 <div id="navContainer"></div>，然后调用 renderNav();
// 提供「我的页面」「控制面板(仅管理员)」「退出登录」下拉菜单，与全站一致。
// 顶部栏主导航（论坛 / 学习已收进右侧抽屉）
const NAV_LINKS = [
  { href: '/dashboard.html', text: '仪表盘' },
  { href: '/chat.html', text: '聊天' },
  { href: '/market.html', text: '市场' },
  { href: '/finance.html', text: '金融' },
  { href: '/web-api.html', text: '网页接口', adminOnly: true },
  { href: '/admin.html', text: '控制面板', adminOnly: true }
];
// 抽屉内的次级入口
const DRAWER_LINKS = [
  { href: '/ruiflow.html', text: '论坛', desc: 'Instand Flow · 帖子与讨论' },
  { href: '/learn.html', text: '学习', desc: '资料 / 考试 / 作业' }
];

function renderNav() {
  const box = document.getElementById('navContainer');
  if (!box) return;
  // 渲染中标记：防止下面 updateAuthUI → syncNavAdmin 再触发 renderNav 造成无限递归
  window.__navRendering = true;
  // 保存插槽内容：renderNav 重渲染后需要还原（页面注入的工具条等）
  const prevSlot = document.getElementById('navSlot');
  const savedSlotNodes = prevSlot ? Array.from(prevSlot.childNodes) : [];
  // 当前页高亮（中性黑）
  const path = location.pathname;
  const linksHtml = NAV_LINKS.map(l => {
    const active = path === l.href ? ' style="color:#111827;font-weight:600"' : '';
    if (l.adminOnly) {
      const u = getCurrentUser ? getCurrentUser() : null;
      if (!u || u.role !== 'admin') return '';
    }
    return `<a href="${l.href}" class="text-gray-500 hover:text-gray-900 transition-colors"${active}>${l.text}</a>`;
  }).join('');
  const drawerLinksHtml = DRAWER_LINKS.map(l => `
    <a href="${l.href}" class="site-drawer-link">
      <span class="dl-t">${l.text}</span>
      <span class="dl-d">${l.desc || ''}</span>
    </a>`).join('');

  box.innerHTML = `
  <nav class="w-full px-6 py-4 site-nav-bar">
    <div class="max-w-6xl mx-auto flex items-center justify-between gap-3">
      <div class="flex items-center gap-8">
        <a href="/index.html" class="text-xl font-semibold text-gray-900 hover:text-gray-700 transition-colors">Instand</a>
        <div class="flex items-center gap-6 text-sm">
          ${linksHtml}
          <button id="drawerToggle" class="site-drawer-btn" title="更多" aria-label="打开抽屉菜单">
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="18" height="18"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"/></svg>
          </button>
        </div>
      </div>
      <div id="navSlot" class="flex items-center gap-2"></div>
      <div id="authArea" class="flex items-center gap-3">
        <a href="/register.html" class="px-3.5 py-2 bg-gray-100 text-gray-700 text-xs font-medium rounded-lg hover:bg-gray-200 transition-colors">注册</a>
        <button id="loginBtn" class="px-3.5 py-2 bg-gray-900 text-white text-xs font-medium rounded-lg hover:bg-gray-800 transition-colors">登录</button>
      </div>
      <div id="userArea" class="hidden items-center gap-3 relative">
        <button id="userMenuBtn" class="flex items-center gap-2 px-1 py-1 rounded-lg hover:bg-gray-50 transition-colors">
          <span id="userNavAvatar" class="w-7 h-7 rounded-full text-xs font-semibold text-white flex items-center justify-center" style="background:#e5e7eb"></span>
          <span id="userDisplayName" class="text-sm font-medium"></span>
          <svg class="w-4 h-4 text-gray-400 transition-transform" id="userCaret" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" /></svg>
        </button>
        <div id="userDropdown" class="hidden absolute right-0 top-full mt-2 w-52 bg-white rounded-xl shadow-xl border border-gray-200 py-2 z-[9999]">
          <div class="px-4 py-2 border-b border-gray-100">
            <div id="userMenuName" class="text-sm font-medium text-gray-900 text-left"></div>
            <div id="userMenuMeta" class="text-xs text-gray-500 text-left mt-0.5"></div>
          </div>
          <div id="userMenuBalance" class="px-4 py-2 border-b border-gray-100">
            <div class="flex items-center justify-between text-xs text-gray-500">
              <span class="flex items-center gap-1">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1" /></svg>
                EquaCoin
              </span>
              <span id="userEC" class="font-medium text-gray-700">0</span>
            </div>
          </div>
          <a href="/profile.html" class="px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-100 cursor-pointer flex items-center gap-2"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg> 我的页面</a>
          <button id="logoutBtn" class="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-100 cursor-pointer">退出登录</button>
        </div>
      </div>
    </div>
  </nav>
  <div id="siteNoticeBar" class="hidden w-full px-6 py-2 bg-amber-50 text-amber-800 text-sm text-center border-b border-amber-100"></div>
  <div id="siteDrawerMask" class="site-drawer-mask"></div>
  <aside id="siteDrawer" class="site-drawer" aria-hidden="true">
    <div class="site-drawer-head">
      <span class="site-drawer-title">更多</span>
      <button id="drawerClose" class="site-drawer-close" title="关闭" aria-label="关闭">
        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="16" height="16"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
      </button>
    </div>
    <nav class="site-drawer-body">
      <div class="mobile-nav-group" id="mobileNavGroup"></div>
      ${drawerLinksHtml}
    </nav>
  </aside>`;

  // 手机端抽屉内的主导航（桌面隐藏）
  (function(){
    var g = document.getElementById('mobileNavGroup');
    if (!g) return;
    var path = location.pathname;
    var html = NAV_LINKS.map(function(l){
      if (l.adminOnly) {
        var u = (typeof getCurrentUser === 'function') ? getCurrentUser() : null;
        if (!u || u.role !== 'admin') return '';
      }
      var active = path === l.href ? ' style="color:#111827;font-weight:600"' : '';
      return '<a href="' + l.href + '" class="site-drawer-link"' + active + '>'
        + '<span class="dl-t">' + l.text + '</span>'
        + '<span class="dl-d">' + (l.desc || '') + '</span>'
        + '</a>';
    }).join('');
    g.innerHTML = html;
  })();

  // 挂载登录弹窗（若页面没有）
  if (!document.getElementById('loginModal')) {
    const modal = document.createElement('div');
    modal.id = 'loginModal';
    modal.className = 'modal fixed inset-0 z-50 hidden items-center justify-center bg-black/30 backdrop-blur-sm p-4 sm:p-0';
    modal.innerHTML = `
      <div class="bg-white rounded-2xl shadow-2xl w-full max-w-sm mx-auto overflow-hidden max-h-[90vh] overflow-y-auto">
        <div class="p-6 border-b border-gray-100">
          <div class="flex items-center justify-between">
            <h2 class="text-lg font-semibold text-gray-900">登录</h2>
            <button data-close-modal="loginModal" class="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-gray-100 transition-colors"><svg class="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg></button>
          </div>
        </div>
        <form id="loginForm" class="p-6 space-y-4">
          <div id="loginMsg" class="hidden p-3 bg-red-50 border border-red-100 rounded-lg text-sm text-red-600"></div>
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1.5">用户名 / UID</label>
            <input id="loginAccount" type="text" name="username" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="请输入用户名或UID" class="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-gray-300 focus:bg-white transition-colors" required />
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1.5">密码</label>
            <input id="loginPassword" type="password" name="password" autocomplete="current-password" placeholder="请输入密码" class="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-gray-300 focus:bg-white transition-colors" required />
          </div>
          <button type="submit" class="w-full py-2.5 bg-gray-900 text-white text-sm font-medium rounded-xl hover:bg-gray-800 disabled:opacity-50 transition-colors">登录</button>
          <div class="text-center text-sm text-gray-500">
            没有账号？<a href="/register.html" class="text-gray-900 hover:text-gray-700 font-medium underline">立即注册</a>
          </div>
        </form>
      </div>`;
    document.body.appendChild(modal);
  }

  ensureDrawerStyle();
  initDrawer();

  // 还原插槽内容（页面注入的工具条等）
  const newSlot = document.getElementById('navSlot');
  if (newSlot && savedSlotNodes.length) {
    savedSlotNodes.forEach(function (n) { newSlot.appendChild(n); });
    if (typeof window.dispatchEvent === 'function' && typeof Event === 'function') {
      window.dispatchEvent(new Event('app:nav-slot-restored'));
    }
  }

  // 先同步管理员入口状态，再触发 UI 重绘
  // 否则 renderNav → updateAuthUI → syncNavAdmin → renderNav 会互相递归（管理员登录时必崩）
  window.__navAdminShown = isAdminNav();

  // 触发 auth.js 的 UI 重绘与事件绑定（若已加载）
  if (typeof window !== 'undefined' && typeof Event === 'function') {
    window.dispatchEvent(new Event('app:nav-rendered'));
  }
  if (typeof updateAuthUI === 'function') updateAuthUI();

  window.__navRendering = false;
  if (window.__navAdminPending) { window.__navAdminPending = false; syncNavAdmin(); }
}

// 管理员专属导航项的显隐同步（登录状态变化时调用）
function isAdminNav() {
  try {
    const raw = sessionStorage.getItem('rui_user_object');
    const u = raw ? JSON.parse(raw) : null;
    return !!(u && u.role === 'admin');
  } catch (e) { return false; }
}
function syncNavAdmin() {
  if (typeof renderNav !== 'function') return;
  if (window.__navRendering) { window.__navAdminPending = true; return; }
  if (window.__navAdminShown === isAdminNav()) return;
  renderNav();
}

// 效果样式：DOM 就绪后自动注入
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', ensureEffectStyle);
} else {
  ensureEffectStyle();
}