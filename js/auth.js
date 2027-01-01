// Instand 用户管理系统 - 前端交互
// 依赖后端 API：/api/users/register、/api/users/login、/api/users

// ==================== 弹窗控制 ====================
function openModal(id) {
  const el = document.getElementById(id);
  if (el) { el.classList.remove('hidden'); el.classList.add('flex'); }
}
function closeModal(id) {
  const el = document.getElementById(id);
  if (el) { el.classList.add('hidden'); el.classList.remove('flex'); }
}

// ==================== 工具 ====================
async function apiPost(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return res.json();
}

function flash(msgElId, msg, isError) {
  const el = document.getElementById(msgElId);
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  el.classList.remove('bg-green-50', 'border-green-100', 'text-green-600');
  el.classList.remove('bg-red-50', 'border-red-100', 'text-red-600');
  if (isError) el.classList.add('bg-red-50', 'border-red-100', 'text-red-600');
  else el.classList.add('bg-green-50', 'border-green-100', 'text-green-600');
}

// ==================== 当前登录状态 ====================
function getCurrentUser() {
  const raw = sessionStorage.getItem('rui_user_object');
  return raw ? JSON.parse(raw) : null;
}
function setCurrentUser(user) {
  sessionStorage.setItem('rui_user_object', JSON.stringify(user));
  updateAuthUI();
}
function clearCurrentUser() {
  sessionStorage.removeItem('rui_user_object');
  updateAuthUI();
}

// ==================== 初始化（DOM 就绪后） ====================
function bindAuthEvents() {
  // 登录按钮 -> 打开登录弹窗
  const loginBtn = document.getElementById('loginBtn');
  if (loginBtn) {
    // 避免重复绑定
    if (!loginBtn.__bound) {
      loginBtn.__bound = true;
      loginBtn.addEventListener('click', () => {
        openModal('loginModal');
      });
    }
  }

  // 关闭按钮
  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    if (btn.__bound) return;
    btn.__bound = true;
    btn.addEventListener('click', function () {
      closeModal(this.getAttribute('data-close-modal'));
    });
  });

  // 点击弹窗遮罩关闭
  document.querySelectorAll('.modal').forEach(m => {
    if (m.__bound) return;
    m.__bound = true;
    m.addEventListener('click', function (e) {
      if (e.target === this) closeModal(this.id);
    });
  });

  // 登录表单
  const loginForm = document.getElementById('loginForm');
  if (loginForm && !loginForm.__bound) {
    loginForm.__bound = true;
    loginForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      const account = document.getElementById('loginAccount').value.trim();
      const password = document.getElementById('loginPassword').value;
      if (!account || !password) { flash('loginMsg', '账号和密码不能为空', true); return; }
      const res = await apiPost('/api/users/login', { account, password });
      if (res.success) {
        flash('loginMsg', '登录成功');
        setCurrentUser(res.user);
        setTimeout(() => closeModal('loginModal'), 800);
      } else {
        flash('loginMsg', res.error || '登录失败', true);
      }
    });
  }

  // 退出登录
  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn && !logoutBtn.__bound) {
    logoutBtn.__bound = true;
    logoutBtn.addEventListener('click', () => {
      clearCurrentUser();
    });
  }
}

document.addEventListener('DOMContentLoaded', function () {
  bindAuthEvents();
});

// 动态导航渲染后（renderNav 挂载弹窗）需要重新绑定事件
if (typeof window !== 'undefined') {
  window.addEventListener('app:nav-rendered', function () {
    bindAuthEvents();
    updateAuthUI();
  });
}

// ==================== 登录状态 UI ====================
function updateAuthUI() {
  const user = getCurrentUser();
  const authArea = document.getElementById('authArea');
  const userArea = document.getElementById('userArea');
  if (!authArea || !userArea) return;

  if (user) {
    authArea.classList.add('hidden');
    userArea.classList.remove('hidden');

    // 头像渲染：有则显示图片，无则首字母色块；并叠加已购买的道具效果
    const navAvatar = document.getElementById('userNavAvatar');
    if (navAvatar) {
      if (typeof ensureEffectStyle === 'function') ensureEffectStyle();
      if (typeof addUserEffects === 'function') addUserEffects(user);
      const frameCls = (typeof effectFrameClass === 'function') ? effectFrameClass(user.username) : '';
      navAvatar.className = ((navAvatar.className || '').replace(/s*fx-(host|frame)/g, '').trim() + ' fx-host' + frameCls);
      if (user.avatar) {
        navAvatar.innerHTML = '<img src="' + user.avatar + '" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:9999px">'
          + (typeof effectDecorHtml === 'function' ? effectDecorHtml(user.username) : '');
        navAvatar.style.background = '#e5e7eb';
      } else {
        navAvatar.textContent = String(user.nickname || user.username || '?').charAt(0).toUpperCase();
        navAvatar.style.background = (typeof avatarColor !== 'undefined') ? avatarColor(user.username) : '#7c3aed';
      }
    }

    const nameEl = document.getElementById('userDisplayName');
    if (nameEl) nameEl.textContent = user.nickname || user.username;

    // 等级/角色着色（调用站点公共模块 site.js）
    if (typeof LEVEL_META !== 'undefined' && typeof applyUserStyle !== 'undefined') {
      applyUserStyle(nameEl, user);
      const menuNameEl = document.getElementById('userMenuName');
      if (menuNameEl) applyUserStyle(menuNameEl, user);
    }
    const meta = (typeof LEVEL_META !== 'undefined' && LEVEL_META[user.role]) ? LEVEL_META[user.role] : { name: '用户', color: '#6b7280' };
    const menuMetaEl = document.getElementById('userMenuMeta');
    if (menuMetaEl) menuMetaEl.textContent = meta.name + ' · 等级 ' + (user.level || 1);

    const ecEl = document.getElementById('userEC');
    if (ecEl) ecEl.textContent = (user.ec || 0).toLocaleString();

    // 管理员显示控制面板入口（仅 admin 角色）
    const adminLink = document.getElementById('adminLink');
    if (adminLink) adminLink.classList.toggle('hidden', user.role !== 'admin');
    // 同步顶部栏的管理员专属入口（网页接口）
    if (typeof syncNavAdmin === 'function') syncNavAdmin();
    const adminAppCard = document.getElementById('adminAppCard');
    if (adminAppCard) adminAppCard.classList.toggle('hidden', user.role !== 'admin');

    // 展开/收起下拉菜单
    const userMenuBtn = document.getElementById('userMenuBtn');
    const userDropdown = document.getElementById('userDropdown');
    if (userMenuBtn && userDropdown) {
      userMenuBtn.onclick = function (e) {
        e.stopPropagation();
        const hide = userDropdown.classList.toggle('hidden');
        const caret = document.getElementById('userCaret');
        if (caret) caret.style.transform = hide ? 'rotate(0deg)' : 'rotate(180deg)';
      };
      if (!window.__userMenuDocHandler) {
        window.__userMenuDocHandler = function () {
          const dd = document.getElementById('userDropdown');
          if (dd) dd.classList.add('hidden');
        };
        document.addEventListener('click', window.__userMenuDocHandler);
      }
    }
  } else {
    authArea.classList.remove('hidden');
    userArea.classList.add('hidden');
  }
}