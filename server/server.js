// Instand 用户管理系统 - 后端入口
// 纯 Node.js 实现（http + crypto），无第三方依赖
// 静态托管 G:\New RuiHub 下的网页文件 + 提供 /api 用户管理接口 + /api/admin 管理员接口
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
let msgSeq = 0; // 消息自增序号（保证同毫秒多条消息 id 唯一）

// ---------------- 极简 .env 加载器（无第三方依赖） ----------------
// 读取 server/.env（若存在），格式 KEY=VALUE，写入 process.env（不覆盖已有变量）
(function loadEnv() {
  const envFile = path.join(__dirname, '.env');
  if (!fs.existsSync(envFile)) return;
  try {
    const lines = fs.readFileSync(envFile, 'utf-8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim();
      if (key && process.env[key] === undefined) process.env[key] = val;
    }
  } catch (e) { console.error('.env 加载失败:', e.message); }
})();

const PORT = Number.isInteger(parseInt(process.env.PORT, 10)) ? parseInt(process.env.PORT, 10) : 8080;
const HOST = process.env.HOST || '0.0.0.0'; // 部署模式监听全部网卡；仅本机访问可设 HOST=127.0.0.1
const ROOT = process.env.ROOT_DIR ? path.resolve(process.env.ROOT_DIR) : path.resolve(__dirname, '..'); // 网页根目录（server 的上一级）
// 数据目录：云端部署时可指向持久化卷（如 /data），本地默认 server/ 同级
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : __dirname;
const DATA_FILE = path.join(DATA_DIR, 'users.json');

// ---------------- 管理员配置 ----------------
// 管理员通过 用户名 或 UID 判定（满足其一即为管理员）
const ADMIN_USERNAMES = ['Zircdev'];
const ADMIN_UIDS = [];

// ---------------- GitHub OAuth 配置 ----------------
// 在 https://github.com/settings/developers 创建 OAuth App：
//   Homepage URL: http://127.0.0.1:8080
//   Authorization callback URL: http://127.0.0.1:8080/api/github/callback
// 填好后再启动服务即可生效。
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || '';
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || '';
const GITHUB_REDIRECT_URI = process.env.GITHUB_REDIRECT_URI || `http://${HOST}:${PORT}/api/github/callback`;

// ---------------- 用户数据存储 ----------------
// users.json 结构：[{ username, uid, nickname, email, github, passHash, salt, verified, emailToken, disabled, role, level, loginCount, msgCount, lastLoginAt, lastActiveAt, createdAt }]
let users = [];
if (fs.existsSync(DATA_FILE)) {
  try {
    users = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
  } catch (e) {
    console.error('用户数据文件读取失败，将以空数据启动:', e.message);
    users = [];
  }
}
// 数据迁移：老用户（无 verified 字段）默认视为已验证，避免旧账户被锁定
users.forEach(u => {
  if (u.verified === undefined) u.verified = true;
  if (u.disabled === undefined) u.disabled = false;
  // 等级系统迁移：补默认角色/等级/活跃数据
  if (u.role === undefined) {
    u.role = (ADMIN_USERNAMES.includes(u.username) || ADMIN_UIDS.includes(u.uid)) ? 'admin' : 'member';
  }
  // 头像字段（dataURL 或空字符串）
  if (u.avatar === undefined) u.avatar = '';
  if (u.loginCount === undefined) u.loginCount = 0;
  if (u.msgCount === undefined) u.msgCount = 0;
  if (u.level === undefined) u.level = 1;
  if (u.lastLoginAt === undefined) u.lastLoginAt = null;
  if (u.lastActiveAt === undefined) u.lastActiveAt = null;
  // 虚拟经济系统迁移
  if (u.ec === undefined) u.ec = 0;
  if (u.wishes === undefined) u.wishes = [];
  if (u.lastLuck === undefined) u.lastLuck = null;
  if (u.roulettePending === undefined) u.roulettePending = false;
  // 论坛/接单平台迁移
  if (u.location === undefined) u.location = null;        // 最近上报的地理位置 { lat, lng }
  if (u.locLabel === undefined) u.locLabel = '';           // 位置描述（如"图书馆三楼"）
  if (u.spinCredits === undefined) u.spinCredits = 0;      // 管理员赠送的今日抽奖次数
  if (u.spinCreditDate === undefined) u.spinCreditDate = '';
  // 学习中心迁移：资料上传计数
  if (u.uploads === undefined) u.uploads = 0;
});

function saveUsers() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(users, null, 2), 'utf-8');
}

// ---------------- 等级自动升级 ----------------
// 活跃积分 = loginCount×3 + msgCount×1 + uploads×15；level = min(60, 1 + ⌊积分/15⌋)
function recalcLevel(u) {
  const score = (u.loginCount || 0) * 3 + (u.msgCount || 0) * 1 + (u.uploads || 0) * 15;
  u.level = Math.min(60, 1 + Math.floor(score / 15));
  return u.level;
}

// ---------------- 网站设置存储 ----------------
const SITE_CONFIG_FILE = path.join(DATA_DIR, 'site-config.json');
const DEFAULT_SITE_CONFIG = {
  siteName: 'Instand',
  noticeText: '',
  noticeEnabled: false,
  maintainMode: false,
  festivalMode: false
};
let siteConfig = Object.assign({}, DEFAULT_SITE_CONFIG);
if (fs.existsSync(SITE_CONFIG_FILE)) {
  try {
    siteConfig = Object.assign({}, DEFAULT_SITE_CONFIG, JSON.parse(fs.readFileSync(SITE_CONFIG_FILE, 'utf-8')));
  } catch (e) {
    console.error('网站设置读取失败，使用默认配置:', e.message);
  }
}
function saveSiteConfig() {
  fs.writeFileSync(SITE_CONFIG_FILE, JSON.stringify(siteConfig, null, 2), 'utf-8');
}

// ---------------- 访问统计存储 ----------------
// stats.json 结构：{ totalPv, totalUv, visits: { "YYYY-MM-DD": { pv, uv, ips: [], logins, messages } } }
const STATS_FILE = path.join(DATA_DIR, 'stats.json');
let stats = { totalPv: 0, totalUv: 0, visits: {} };
if (fs.existsSync(STATS_FILE)) {
  try {
    stats = JSON.parse(fs.readFileSync(STATS_FILE, 'utf-8'));
  } catch (e) {
    console.error('统计文件读取失败，重新初始化:', e.message);
    stats = { totalPv: 0, totalUv: 0, visits: {} };
  }
}
// 统计写入改为「节流 + 增量裁剪」，避免每次请求同步全量重写整个文件
const STATS_KEEP_DAYS = 14;
let statsDirty = false;
let statsTimer = null;
function trimStats() {
  const keys = Object.keys(stats.visits).sort();
  while (keys.length > STATS_KEEP_DAYS) {
    const k = keys.shift();
    delete stats.visits[k];
  }
  // 单日 IP 列表封顶（UV 精度足够，内存可控）
  Object.keys(stats.visits).forEach(function (k) {
    const t = stats.visits[k];
    if (t.ips && t.ips.length > 2000) t.ips = t.ips.slice(-2000);
  });
}
function flushStats() {
  if (!statsDirty) return;
  statsDirty = false;
  statsTimer = null;
  try {
    fs.writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2), 'utf-8');
  } catch (e) { /* 统计写入失败不影响页面 */ }
}
function saveStats() {
  statsDirty = true;
  trimStats();
  if (statsTimer) return;
  statsTimer = setTimeout(flushStats, 5000);
  if (statsTimer.unref) statsTimer.unref();
}
function todayKey() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function statsToday(create = true) {
  const key = todayKey();
  if (!stats.visits[key]) {
    if (!create) return null;
    stats.visits[key] = { pv: 0, uv: 0, ips: [], logins: 0, messages: 0 };
  }
  return stats.visits[key];
}
function recordPv(req) {
  const key = todayKey();
  const t = statsToday();
  stats.totalPv += 1;
  t.pv += 1;
  // UV：按访问来源 IP 当日去重
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
             req.socket.remoteAddress || 'unknown';
  if (!t.ips.includes(ip)) {
    t.ips.push(ip);
    t.uv += 1;
    stats.totalUv += 1;
  }
  if (stats.visits[key] === t) { /* 已保存 */ }
  saveStats();
}

// ---------------- 管理操作日志 ----------------
const ADMIN_LOG_FILE = path.join(DATA_DIR, 'admin-logs.json');
let adminLogs = [];
if (fs.existsSync(ADMIN_LOG_FILE)) {
  try { adminLogs = JSON.parse(fs.readFileSync(ADMIN_LOG_FILE, 'utf-8')); } catch (e) { adminLogs = []; }
}
function saveAdminLogs() { fs.writeFileSync(ADMIN_LOG_FILE, JSON.stringify(adminLogs.slice(-2000), null, 2), 'utf-8'); }
function logAdmin(action, admin, target, detail) {
  adminLogs.push({ id: Date.now() + Math.random(), action, admin, target: target || '', detail: detail || '', at: new Date().toISOString() });
  if (adminLogs.length > 1000) adminLogs = adminLogs.slice(-1000);
  saveAdminLogs();
}

// ---------------- EC 收支流水 ----------------
const EC_FLOW_FILE = path.join(DATA_DIR, 'ec-flow.json');
let ecFlow = [];
if (fs.existsSync(EC_FLOW_FILE)) {
  try { ecFlow = JSON.parse(fs.readFileSync(EC_FLOW_FILE, 'utf-8')); } catch (e) { ecFlow = []; }
}
function saveEcFlow() { fs.writeFileSync(EC_FLOW_FILE, JSON.stringify(ecFlow.slice(-5000), null, 2), 'utf-8'); }
function recordEcFlow(username, delta, reason, operator) {
  ecFlow.push({ id: Date.now() + Math.random(), username, delta, reason: reason || '', operator: operator || '', at: new Date().toISOString() });
  if (ecFlow.length > 2000) ecFlow = ecFlow.slice(-2000);
  saveEcFlow();
}

// ---------------- 管理员会话（内存 token） ----------------
// Map<token, { username, expireAt }>
const adminSessions = new Map();

// ---------------- GitHub OAuth 暂存（内存 state） ----------------
// Map<state, { username, expire }>
const pendingGithubStates = new Map();

function createAdminSession(username) {
  const token = crypto.randomBytes(24).toString('hex');
  adminSessions.set(token, { username, expireAt: Date.now() + 2 * 3600 * 1000 }); // 2小时
  // 清理过期会话
  for (const [t, s] of adminSessions) {
    if (s.expireAt < Date.now()) adminSessions.delete(t);
  }
  return token;
}

function checkAdminToken(token) {
  if (!token) return null;
  const s = adminSessions.get(token);
  if (!s) return null;
  if (s.expireAt < Date.now()) { adminSessions.delete(token); return null; }
  return s;
}

// ---------------- 密码哈希（PBKDF2，含盐） ----------------
function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha256').toString('hex');
}

// ---------------- 工具函数 ----------------
function genUid() {
  let uid;
  do {
    uid = String(Math.floor(10000000 + Math.random() * 90000000));
  } while (users.some(u => u.uid === uid));
  return uid;
}

function isAdmin(u) {
  return ADMIN_USERNAMES.includes(u.username) || ADMIN_UIDS.includes(u.uid);
}

function publicUser(u) {
  return {
    username: u.username, uid: u.uid, nickname: u.nickname,
    email: u.email, github: u.github || '', avatar: u.avatar || '',
    verified: !!u.verified,
    disabled: !!u.disabled, role: u.role || 'member', level: u.level || 1,
    createdAt: u.createdAt,
    ec: u.ec || 0, uploads: u.uploads || 0,
    effects: activeEffectsOf(u)
  };
}

// 生效中的道具效果（过期的不返回）
function activeEffectsOf(u) {
  if (!u || !Array.isArray(u.effects)) return [];
  const now = Date.now();
  return u.effects
    .filter(function (x) { return x && x.expiresAt && new Date(x.expiresAt).getTime() > now; })
    .map(function (x) { return { title: x.title || '', icon: x.icon || '', expiresAt: x.expiresAt }; });
}

function readBody(req, limit = 1e6) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', c => { body += c; if (body.length > limit) req.destroy(); });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

// 交付附件白名单后缀（防可执行文件上传）
const DELIVER_FILE_EXT = ['png','jpg','jpeg','gif','webp','svg','txt','md','pdf','doc','docx','xls','xlsx','ppt','pptx','csv','json','zip','rar','7z','mp3','mp4','js','ts','py','java','c','cpp','h','cs','go','html','css'];
function deliverExtAllowed(name) {
  const i = String(name || '').lastIndexOf('.');
  if (i < 0) return false;
  return DELIVER_FILE_EXT.includes(String(name).slice(i + 1).toLowerCase());
}

// 统一 CORS 头：允许线上静态站跨域调用本机后端
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS,DELETE,PUT',
  'Access-Control-Allow-Headers': 'Content-Type,X-Admin-Token,X-Admin-User',
  'Access-Control-Max-Age': '86400'
};
function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8'
  }, CORS_HEADERS));
  res.end(payload);
}

// ---------------- 论坛存储 ----------------
// server/forum.json 结构：[{ id, board, title, content, author, createdAt, likes: [], replies: [{ author, text, time }] }]
const FORUM_FILE = path.join(DATA_DIR, 'forum.json');
const FORUM_BOARDS = ['综合', '技术', '求助', '闲聊'];
let forumPosts = [];
if (fs.existsSync(FORUM_FILE)) {
  try { forumPosts = JSON.parse(fs.readFileSync(FORUM_FILE, 'utf-8')); } catch (e) { forumPosts = []; }
}
// slug 迁移：老帖子补 slug
forumPosts.forEach(pp => { if (!pp.slug) pp.slug = pp.id.toString(36).slice(-6); });
function saveForum() {
  if (forumPosts.length > 500) forumPosts = forumPosts.slice(-500);
  fs.writeFileSync(FORUM_FILE, JSON.stringify(forumPosts, null, 2), 'utf-8');
}

// ---------------- 接单平台存储 ----------------
// server/tasks.json 结构：[{ id, type, title, desc, reward, author, loc:{lat,lng,label}, status, taker, createdAt, takenAt, doneAt, cancelledAt }]
const TASKS_FILE = path.join(DATA_DIR, 'tasks.json');
const TASK_TYPES = { code: '写代码', offline: '线下帮忙', other: '其他' };
let tasks = [];
if (fs.existsSync(TASKS_FILE)) {
  try { tasks = JSON.parse(fs.readFileSync(TASKS_FILE, 'utf-8')); } catch (e) { tasks = []; }
}
function saveTasks() {
  if (tasks.length > 200) tasks = tasks.slice(-200);
  fs.writeFileSync(TASKS_FILE, JSON.stringify(tasks, null, 2), 'utf-8');
}

// 两点球面距离（Haversine，返回 km）
function haversineKm(lat1, lng1, lat2, lng2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ---------------- API 路由 ----------------
async function handleApi(req, res, urlObj) {
  const method = req.method;
  const p = urlObj.pathname;

  if (method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  // ============ 公开接口 ============

  // GET /api/site/config - 网站配置（通知/站点名/维护模式/节日模式）
  if (method === 'GET' && p === '/api/site/config') {
    return sendJson(res, 200, {
      success: true,
      config: {
        siteName: siteConfig.siteName,
        noticeText: siteConfig.noticeText,
        noticeEnabled: !!siteConfig.noticeEnabled,
        maintainMode: !!siteConfig.maintainMode,
        festivalMode: !!siteConfig.festivalMode
      }
    });
  }

  // GET /api/site/endpoints - 返回当前可用的后端地址候选（隧道换址后前端据此自动切换）
  if (method === 'GET' && p === '/api/site/endpoints') {
    let list = [];
    try {
      const cf = path.join(DATA_DIR, 'backend-candidates.txt');
      if (fs.existsSync(cf)) {
        list = fs.readFileSync(cf, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      }
    } catch (e) { list = []; }
    return sendJson(res, 200, { success: true, endpoints: list });
  }

  // GET /api/users - 查询用户（支持按用户名/UID/邮箱精确查询）
  if (method === 'GET' && p === '/api/users') {
    const q = urlObj.searchParams;
    const username = q.get('username');
    const uid = q.get('uid');
    const email = q.get('email');

    if (username) {
      const u = users.find(x => x.username === username);
      if (!u) return sendJson(res, 404, { success: false, error: '用户不存在' });
      return sendJson(res, 200, { success: true, user: publicUser(u) });
    }
    if (uid) {
      const u = users.find(x => x.uid === uid);
      if (!u) return sendJson(res, 404, { success: false, error: '用户不存在' });
      return sendJson(res, 200, { success: true, user: publicUser(u) });
    }
    if (email) {
      const u = users.find(x => x.email === email);
      if (!u) return sendJson(res, 404, { success: false, error: '用户不存在' });
      return sendJson(res, 200, { success: true, user: publicUser(u) });
    }
    return sendJson(res, 200, { success: true, total: users.length });
  }

  // GET /api/avatar/:username - 输出用户头像图片（dataURL 转二进制，浏览器可缓存复用）
  if (method === 'GET' && p.startsWith('/api/avatar/')) {
    const name = decodeURIComponent(p.slice('/api/avatar/'.length)).trim();
    const u = users.find(x => x.username === name);
    if (!u || !u.avatar) return sendJson(res, 404, { success: false, error: '该用户还没有头像' });
    const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(u.avatar);
    if (!m) return sendJson(res, 404, { success: false, error: '头像数据无效' });
    const buf = Buffer.from(m[2].replace(/\s/g, ''), 'base64');
    res.writeHead(200, Object.assign({
      'Content-Type': m[1],
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=604800'
    }, CORS_HEADERS));
    res.end(buf);
    return;
  }

  // GET /api/users/check - 检查可用性（注册前校验）
  if (method === 'GET' && p === '/api/users/check') {
    const username = urlObj.searchParams.get('username') || '';
    const uid = urlObj.searchParams.get('uid') || '';
    const nickname = urlObj.searchParams.get('nickname') || '';
    const email = urlObj.searchParams.get('email') || '';
    return sendJson(res, 200, {
      success: true,
      usernameTaken: users.some(u => u.username === username),
      uidTaken: users.some(u => u.uid === uid),
      nicknameCount: users.filter(u => u.nickname === nickname).length,
      emailTaken: users.some(u => u.email === email)
    });
  }

  // POST /api/users/register - 注册（注册后需邮箱验证）
  if (method === 'POST' && p === '/api/users/register') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }

    if (siteConfig.maintainMode) {
      return sendJson(res, 403, { success: false, error: '网站维护中，暂时无法注册' });
    }

    const username = String(body.username || '').trim();
    const nickname = String(body.nickname || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const github = String(body.github || '').trim();
    const password = String(body.password || '');

    if (!username) return sendJson(res, 400, { success: false, error: '用户名不能为空' });
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return sendJson(res, 400, { success: false, error: '用户名需为3-20位字母、数字或下划线' });
    if (users.some(u => u.username === username)) return sendJson(res, 400, { success: false, error: '用户名已被占用' });

    if (!nickname) return sendJson(res, 400, { success: false, error: '昵称不能为空' });
    if (nickname.length > 20) return sendJson(res, 400, { success: false, error: '昵称最长20个字符' });
    const nickCount = users.filter(u => u.nickname === nickname).length;
    if (nickCount >= 3) return sendJson(res, 400, { success: false, error: '该昵称已被3个用户使用，请更换' });

    if (!email) return sendJson(res, 400, { success: false, error: '邮箱不能为空' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { success: false, error: '邮箱格式不正确' });
    if (users.some(u => u.email === email)) return sendJson(res, 400, { success: false, error: '邮箱已被注册' });

    if (!password || password.length < 6) return sendJson(res, 400, { success: false, error: '密码至少6位' });

    const salt = crypto.randomBytes(16).toString('hex');
    const user = {
      username,
      uid: genUid(),
      nickname,
      email,
      github: github.replace(/^@/, ''),
      avatar: '',
      passHash: hashPassword(password, salt),
      salt,
      verified: true,
      disabled: false,
      role: 'member',
      level: 1,
      loginCount: 0,
      msgCount: 0,
      lastLoginAt: null,
      lastActiveAt: null,
      createdAt: new Date().toISOString(),
      ec: 0,
      wishes: [],
      lastLuck: null,
      roulettePending: false
    };
    users.push(user);
    saveUsers();

    return sendJson(res, 200, { success: true, user: publicUser(user) });
  }

  // POST /api/users/verify-email {account, code} - 邮箱验证码校验（已停用，保留兼容）
  if (method === 'POST' && p === '/api/users/verify-email') {
    return sendJson(res, 200, { success: true, message: '当前注册无需邮箱验证' });
  }

  // POST /api/users/resend-verify {account} - 重新发送验证码（已停用，保留兼容）
  if (method === 'POST' && p === '/api/users/resend-verify') {
    return sendJson(res, 200, { success: true, message: '当前注册无需邮箱验证' });
  }

  // POST /api/users/login - 登录（用户名/UID + 密码；未验证或已禁用账号拒绝登录）
  if (method === 'POST' && p === '/api/users/login') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }

    const account = String(body.account || '').trim();
    const password = String(body.password || '');
    if (!account || !password) return sendJson(res, 400, { success: false, error: '账号和密码不能为空' });

    const u = users.find(x => x.username === account || x.uid === account);
    if (!u) return sendJson(res, 401, { success: false, error: '账号或密码错误' });
    if (u.passHash !== hashPassword(password, u.salt)) return sendJson(res, 401, { success: false, error: '账号或密码错误' });
    if (u.disabled) return sendJson(res, 403, { success: false, error: '账号已被禁用，请联系管理员' });

    // 等级与统计：登录计次 + 重算等级 + 今日登录统计
    u.loginCount = (u.loginCount || 0) + 1;
    u.lastLoginAt = new Date().toISOString();
    u.lastActiveAt = new Date().toISOString();
    recalcLevel(u);
    saveUsers();
    const t = statsToday();
    t.logins = (t.logins || 0) + 1;
    saveStats();

    return sendJson(res, 200, { success: true, user: publicUser(u) });
  }

  // ============ GitHub OAuth ============
  // POST /api/github/login {account} - 生成 GitHub 授权链接
  if (method === 'POST' && p === '/api/github/login') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const account = String(body.account || '').trim();
    const u = users.find(x => x.username === account || x.uid === account || x.email === account);
    if (!u) return sendJson(res, 404, { success: false, error: '用户不存在' });
    if (!GITHUB_CLIENT_ID) return sendJson(res, 400, { success: false, error: '管理员尚未配置 GitHub OAuth（缺少 Client ID）', needConfig: true });

    // 把待绑定的用户名暂存，回调后用于回写
    const state = crypto.randomBytes(16).toString('hex');
    // 清理过期 state，避免 Map 无限增长
    for (const [k, v] of pendingGithubStates) {
      if (v && v.expire < Date.now()) pendingGithubStates.delete(k);
    }
    pendingGithubStates.set(state, { username: u.username, expire: Date.now() + 10 * 60 * 1000 });
    const authUrl = 'https://github.com/login/oauth/authorize'
      + '?client_id=' + encodeURIComponent(GITHUB_CLIENT_ID)
      + '&redirect_uri=' + encodeURIComponent(GITHUB_REDIRECT_URI)
      + '&scope=read:user'
      + '&state=' + state;
    return sendJson(res, 200, { success: true, authUrl });
  }

  // GET /api/github/callback?code=&state= - GitHub 授权回调
  if (method === 'GET' && p === '/api/github/callback') {
    const code = urlObj.searchParams.get('code') || '';
    const state = urlObj.searchParams.get('state') || '';
    const pending = pendingGithubStates.get(state);
    if (!pending || Date.now() > pending.expire) {
      res.writeHead(302, { Location: '/github-result.html?success=false&error=' + encodeURIComponent('授权状态无效或已过期，请重新验证') });
      res.end(); return;
    }
    pendingGithubStates.delete(state);

    if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) {
      res.writeHead(302, { Location: '/github-result.html?success=false&error=' + encodeURIComponent('未配置 GitHub OAuth Client ID/Secret') });
      res.end(); return;
    }

    // 用 code 换 token -> 获取 GitHub 用户名
    try {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ client_id: GITHUB_CLIENT_ID, client_secret: GITHUB_CLIENT_SECRET, code, redirect_uri: GITHUB_REDIRECT_URI })
      });
      const tokenData = await tokenRes.json();
      if (!tokenData.access_token) throw new Error('获取访问令牌失败');

      const userRes = await fetch('https://api.github.com/user', {
        headers: { 'Authorization': 'Bearer ' + tokenData.access_token, 'Accept': 'application/vnd.github+json' }
      });
      const ghUser = await userRes.json();
      if (!ghUser.login) throw new Error('获取 GitHub 用户信息失败');

      const u = users.find(x => x.username === pending.username);
      if (!u) {
        res.writeHead(302, { Location: '/github-result.html?success=false&error=' + encodeURIComponent('未找到待绑定的用户') });
        res.end(); return;
      }
      const existed = users.find(x => x.github === ghUser.login && x.username !== u.username);
      u.github = ghUser.login;
      u.githubVerified = true;
      saveUsers();
      res.writeHead(302, { Location: '/github-result.html?success=true&github=' + encodeURIComponent(ghUser.login) });
      res.end();
    } catch (err) {
      console.error('[GitHub OAuth] 回调处理失败:', err.message);
      res.writeHead(302, { Location: '/github-result.html?success=false&error=' + encodeURIComponent('GitHub 授权失败：' + err.message) });
      res.end();
    }
    return;
  }

  // ============ 聊天接口（全员房间 + 私聊） ============
  // 消息存储：server/messages.json
  //  [ { id, from, to, text, time } ]  to 为空字符串=全员房间，否则为接收方用户名
  const MSG_FILE = path.join(DATA_DIR, 'messages.json');
  const MSG_ARCHIVE_FILE = path.join(DATA_DIR, 'messages-archive.json');
  const MESSAGE_KEEP = 2000;         // 在线保留条数
  const MESSAGE_ARCHIVE_KEEP = 5000;  // 归档保留条数
  function SG_ARCHIVE_TMP() { return MSG_ARCHIVE_FILE + '.tmp'; }
  let messages = [];
  if (fs.existsSync(MSG_FILE)) {
    try { messages = JSON.parse(fs.readFileSync(MSG_FILE, 'utf-8')); } catch (e) { messages = []; }
  }
  let deletedMsgIds = [];   // 最近撤回的消息 id（用于让其他端同步移除）
  function saveMessages() {
    // 超出上限的旧消息归档到 messages-archive.json，而不是直接丢弃
    if (messages.length > MESSAGE_KEEP) {
      const drop = messages.length - MESSAGE_KEEP;
      const old = messages.splice(0, drop);
      try {
        let archive = [];
        try { archive = JSON.parse(fs.readFileSync(MSG_ARCHIVE_FILE, 'utf-8')) || []; } catch (e) { archive = []; }
        archive = archive.concat(old).slice(-MESSAGE_ARCHIVE_KEEP);
        fs.writeFileSync(SG_ARCHIVE_TMP(), JSON.stringify(archive, null, 2), 'utf-8');
        fs.renameSync(SG_ARCHIVE_TMP(), MSG_ARCHIVE_FILE);
      } catch (e) { /* 归档失败不影响主流程 */ }
    }
    fs.writeFileSync(MSG_FILE, JSON.stringify(messages, null, 2), 'utf-8');
  }
  // 身份校验：前端传入登录用户名，校验存在且未禁用（本地试用模型）
  function authByUsername(usernameRaw) {
    const username = String(usernameRaw || '').trim();
    if (!username) return null;
    const u = users.find(x => x.username === username);
    if (!u || u.disabled) return null;
    return u;
  }
  // 会话过滤：A 能看到 全员消息 + (A,B) 或 (B,A) 的私聊
  function inConversation(m, me, other) {
    if (!m.to) return true;                        // 全员房间
    if (!other) return false;
    return (m.from === me && m.to === other) || (m.from === other && m.to === me);
  }


  // GET /api/chat/history?me=&with=&afterId= - 拉取消息（afterId 用于增量轮询）
  if (method === 'GET' && p === '/api/chat/history') {
    const me = String(urlObj.searchParams.get('me') || '').trim();
    const withUser = String(urlObj.searchParams.get('with') || '').trim();
    const afterId = parseInt(urlObj.searchParams.get('afterId') || '0', 10);
    const list = messages.filter(m => m.id > afterId && inConversation(m, me, withUser));
    // 轮询即视为活跃，更新在线时间（仅当用户存在时）
    const meUser = users.find(x => x.username === me && !x.disabled);
    if (meUser) {
      meUser.lastActiveAt = new Date().toISOString();
      // 不频繁写盘：仅当上次活跃超过 60 秒才保存
      if (!meUser._lastActiveSaved || Date.now() - meUser._lastActiveSaved > 60000) {
        meUser._lastActiveSaved = Date.now();
        saveUsers();
      }
    }
    return sendJson(res, 200, {
      success: true,
      messages: list,
      lastId: messages.length ? messages[messages.length - 1].id : 0,
      users: users.filter(u => !u.disabled && u.username !== me).map(u => ({
        username: u.username, nickname: u.nickname,
        role: u.role || 'member', level: u.level || 1,
        hasAvatar: !!u.avatar,
        effects: activeEffectsOf(u)
      })),
      deleted: deletedMsgIds.slice(-50)
    });
  }

  // POST /api/chat/send {username, text, to} - 发送消息（to 为空=全员，否则为对方用户名）
  if (method === 'POST' && p === '/api/chat/send') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再聊天' });
    const text = String(body.text || '').trim();
    if (!text) return sendJson(res, 400, { success: false, error: '消息内容不能为空' });
    if (text.length > 500) return sendJson(res, 400, { success: false, error: '消息最长500字' });
    let to = String(body.to || '').trim();
    if (to === u.username) return sendJson(res, 400, { success: false, error: '不能给自己发消息' });
    if (to) {
      const target = users.find(x => x.username === to);
      if (!target || target.disabled) return sendJson(res, 400, { success: false, error: '接收用户不存在' });
    }
    const msg = {
      id: Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000,
      from: u.username,
      to,
      type: 'text',
      text,
      time: new Date().toISOString()
    };
    messages.push(msg);
    saveMessages();

    // 等级与统计：消息计次 + 活跃时间 + 今日消息统计
    u.msgCount = (u.msgCount || 0) + 1;
    u.lastActiveAt = new Date().toISOString();
    recalcLevel(u);
    saveUsers();
    const t = statsToday();
    t.messages = (t.messages || 0) + 1;
    saveStats();

    return sendJson(res, 200, { success: true, message: msg });
  }

  // POST /api/chat/upload-image {username, to, dataUrl} - 发送图片消息
  if (method === 'POST' && p === '/api/chat/upload-image') {
    let body;
    try { body = JSON.parse(await readBody(req, 8e6)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误或图片过大' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再聊天' });
    const m = /^data:(image\/(png|jpeg|jpg|gif|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(String(body.dataUrl || ''));
    if (!m) return sendJson(res, 400, { success: false, error: '仅支持 png / jpg / gif / webp 图片' });
    const buf = Buffer.from(m[3], 'base64');
    if (!buf.length || buf.length > 2e6) return sendJson(res, 400, { success: false, error: '图片大小需在 2MB 以内' });
    let to = String(body.to || '').trim();
    if (to === u.username) return sendJson(res, 400, { success: false, error: '不能给自己发消息' });
    if (to) {
      const target = users.find(x => x.username === to);
      if (!target || target.disabled) return sendJson(res, 400, { success: false, error: '接收用户不存在' });
    }
    const dir = path.join(ROOT, 'uploads', 'chat');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const mime = m[1].toLowerCase();
    const ext = mime === 'image/jpeg' ? 'jpg' : mime.slice(mime.indexOf('/') + 1);
    const fname = Date.now() + '-' + crypto.randomBytes(4).toString('hex') + '.' + ext;
    fs.writeFileSync(path.join(dir, fname), buf);
    const msg = {
      id: Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000,
      from: u.username,
      to,
      type: 'image',
      text: '/uploads/chat/' + fname,
      size: buf.length,
      time: new Date().toISOString()
    };
    messages.push(msg);
    saveMessages();
    u.msgCount = (u.msgCount || 0) + 1;
    u.lastActiveAt = new Date().toISOString();
    recalcLevel(u);
    saveUsers();
    const t = statsToday();
    t.messages = (t.messages || 0) + 1;
    saveStats();
    return sendJson(res, 200, { success: true, message: msg });
  }

  // POST /api/chat/recall {username, id} - 撤回自己 5 分钟内发出的消息
  if (method === 'POST' && p === '/api/chat/recall') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const id = Number(body.id);
    const idx = messages.findIndex(m => m.id === id && m.from === u.username);
    if (idx < 0) return sendJson(res, 404, { success: false, error: '消息不存在或无法撤回' });
    const age = Date.now() - new Date(messages[idx].time).getTime();
    if (age > 5 * 60 * 1000) return sendJson(res, 400, { success: false, error: '超过 5 分钟的消息不能撤回' });
    messages.splice(idx, 1);
    deletedMsgIds.push(id);
    if (deletedMsgIds.length > 50) deletedMsgIds = deletedMsgIds.slice(-50);
    saveMessages();
    return sendJson(res, 200, { success: true });
  }


  // ============ 市场（服务模板 / 集团 / 预约） ============
  // 存储：server/market.json  { groups: [...], services: [...], bookings: [...] }
  const MARKET_FILE = path.join(DATA_DIR, 'market.json');
  let market = { groups: [], services: [], bookings: [] };
  if (fs.existsSync(MARKET_FILE)) {
    try { market = Object.assign({ groups: [], services: [], bookings: [] }, JSON.parse(fs.readFileSync(MARKET_FILE, 'utf-8'))); } catch (e) { market = { groups: [], services: [], bookings: [] }; }
  }
  // 服务模板：代干 / 办事 / 物流 / 抽奖 / 跟踪
  const MARKET_TEMPLATES = {
    proxy: '代干服务', errand: '办事服务', logistics: '物流服务', lottery: '抽奖服务', tracking: '跟踪服务',
    custom: '自定义服务'
  };
  function saveMarket() {
    if (market.bookings.length > 300) market.bookings = market.bookings.slice(-300);
    fs.writeFileSync(MARKET_FILE, JSON.stringify(market, null, 2), 'utf-8');
  }
  function marketUserView(name) {
    const o = users.find(x => x.username === name);
    return { username: name, nickname: o ? (o.nickname || o.username) : name, hasAvatar: o ? !!o.avatar : false, effects: activeEffectsOf(o) };
  }
  function marketServiceView(s) {
    const t = MARKET_TEMPLATES[s.template] ? s.template : 'proxy';
    const g = s.group ? market.groups.find(x => x.id === s.group) : null;
    const lead = users.find(x => x.username === s.lead);
    return Object.assign({}, s, {
      template: t,
      templateName: MARKET_TEMPLATES[t],
      leadNick: lead ? (lead.nickname || lead.username) : (s.lead || '未知'),
      leadHasAvatar: lead ? !!lead.avatar : false,
      groupName: g ? g.name : '',
      booked: market.bookings.filter(b => b.serviceId === s.id && b.status === 'pending').length
    });
  }
  function marketGroupView(g) {
    const lead = users.find(x => x.username === g.lead);
    const svcIds = market.services.filter(s => s.group === g.id).map(s => s.id);
    return Object.assign({}, g, {
      leadNick: lead ? (lead.nickname || lead.username) : (g.lead || '未知'),
      leadHasAvatar: lead ? !!lead.avatar : false,
      templateName: MARKET_TEMPLATES[g.template] || '',
      // 集团的任务：该集团下的全部预约记录
      tasks: market.bookings.filter(b => svcIds.indexOf(b.serviceId) >= 0),
      services: market.services.filter(s => s.group === g.id).map(marketServiceView)
    });
  }
  // 预设：曼巴集团（Wispy 主导）+ 至尊按摩（Zircdev 主导）
  if (!market.groups.length && !market.services.length) {
    const now = new Date().toISOString();
    const mambaLead = users.some(x => x.username === 'Wispy') ? 'Wispy' : (ADMIN_USERNAMES[0] || 'Zircdev');
    const group = { id: Date.now() * 1000 + 1, name: '曼巴集团', desc: '曼巴集团：物流、代肘、香炉三位一体。', lead: mambaLead, createdAt: now };
    market.groups.push(group);
    let sid = Date.now() * 1000 + 2;
    function preset(title, icon, template, fields, price, lead, grp) {
      market.services.push({
        id: sid++, title: title, icon: icon, price: price, template: template, fields: fields,
        desc: '', lead: lead, group: grp, official: true, createdAt: now
      });
    }
    preset('曼巴物流', '📦', 'logistics', { owner: '谁的货都运', goods: '泡面 / 显卡 / 心意', to: '曼巴仓库', note: '同城当日达' }, 10, mambaLead, group.id);
    preset('曼巴代肘', '🐍', 'proxy', { whoFor: '你指定的任意一位好友', what: '替他挨一次肘击', how: '先喊口号再出肘', note: '一击即止，概不还手' }, 15, mambaLead, group.id);
    preset('曼巴香炉', '🔥', 'lottery', { prize: '香炉一炷', rule: '抽中即赠 5 EC', note: '每日限一次' }, 5, mambaLead, group.id);
    preset('至尊按摩', '💆', 'proxy', { whoFor: '你', what: '至尊肩背放松', how: '手法稳、时间长', note: '预约制，需提前一天' }, 30, ADMIN_USERNAMES[0] || 'Zircdev', null);
    saveMarket();
  }

  // GET /api/market?username= - 服务 / 集团 / 我的预约
  if (method === 'GET' && p === '/api/market') {
    const me = String(urlObj.searchParams.get('username') || '').trim();
    return sendJson(res, 200, {
      success: true,
      templates: MARKET_TEMPLATES,
      services: market.services.map(marketServiceView),
      groups: market.groups.map(marketGroupView),
      bookings: me ? market.bookings.filter(b => b.booker === me || b.lead === me) : [],
      users: users.filter(u => !u.disabled).map(u => marketUserView(u.username))
    });
  }

  // POST /api/market/services {username, title, icon, price, template, fields, group, lead} - 发布服务
  if (method === 'POST' && p === '/api/market/services') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再发布服务' });
    const title = String(body.title || '').trim().slice(0, 24);
    if (!title) return sendJson(res, 400, { success: false, error: '服务名称不能为空' });
    const template = MARKET_TEMPLATES[body.template] ? body.template : 'proxy';
    const price = Math.max(0, Math.min(9999, parseInt(body.price, 10) || 0));
    const icon = String(body.icon || '🛠️').trim().slice(0, 4) || '🛠️';
    const fields = {};
    if (body.fields && typeof body.fields === 'object') {
      Object.keys(body.fields).forEach(function (k) { fields[String(k).slice(0, 12)] = String(body.fields[k] || '').trim().slice(0, 60); });
    }
    // 自定义服务：创建者自己挑选字段（键 + 名称），最多 8 个
    let fieldDefs = [];
    if (template === 'custom' && Array.isArray(body.fieldDefs)) {
      body.fieldDefs.slice(0, 8).forEach(function (d) {
        if (!d) return;
        const k = String(d.k || '').trim().slice(0, 12);
        const label = String(d.label || '').trim().slice(0, 12);
        if (!k || !label) return;
        if (fieldDefs.some(x => x.k === k)) return;
        fieldDefs.push({ k: k, label: label, ph: String(d.ph || '').trim().slice(0, 30) });
      });
    }
    let group = body.group ? Number(body.group) : null;
    if (group && !market.groups.some(g => g.id === group)) group = null;
    let lead = String(body.lead || u.username).trim();
    if (!users.some(x => x.username === lead && !x.disabled)) lead = u.username;
    const svc = {
      id: Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000,
      title: title, icon: icon, price: price, template: template, fields: fields, fieldDefs: fieldDefs,
      desc: String(body.desc || '').trim().slice(0, 200),
      lead: lead, group: group, official: false, createdAt: new Date().toISOString()
    };
    market.services.unshift(svc);
    saveMarket();
    return sendJson(res, 200, { success: true, service: svc });
  }

  // POST /api/market/services/delete {username, serviceId} - 管理员删除任意服务
  if (method === 'POST' && p === '/api/market/services/delete') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    if (!isAdmin(u)) return sendJson(res, 403, { success: false, error: '只有管理员可以删除服务' });
    const id = Number(body.serviceId);
    const idx = market.services.findIndex(s => s.id === id);
    if (idx < 0) return sendJson(res, 404, { success: false, error: '服务不存在' });
    const svc = market.services[idx];
    // 服务下架：未完成的预约自动取消并退款
    market.bookings.forEach(function (b) {
      if (b.serviceId !== id || b.status !== 'pending') return;
      b.status = 'cancelled';
      b.cancelledBy = u.username;
      b.cancelledAt = new Date().toISOString();
      if (b.price > 0) {
        const booker = users.find(x => x.username === b.booker);
        if (booker) {
          booker.ec = (booker.ec || 0) + b.price;
          recordEcFlow(booker.username, b.price, '服务下架退款：' + b.serviceTitle, 'system');
        }
      }
    });
    saveUsers();
    market.services.splice(idx, 1);
    saveMarket();
    return sendJson(res, 200, { success: true, title: svc.title });
  }

  // POST /api/market/groups {username, name, desc} - 创建集团
  if (method === 'POST' && p === '/api/market/groups') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再创建集团' });
    const name = String(body.name || '').trim().slice(0, 20);
    if (!name) return sendJson(res, 400, { success: false, error: '集团名称不能为空' });
    if (market.groups.some(g => g.name === name)) return sendJson(res, 400, { success: false, error: '同名集团已存在' });
    const group = {
      id: Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000,
      name: name, desc: String(body.desc || '').trim().slice(0, 120),
      lead: u.username, createdAt: new Date().toISOString()
    };
    market.groups.push(group);
    saveMarket();
    return sendJson(res, 200, { success: true, group: marketGroupView(group) });
  }

  // POST /api/market/groups/update {username, groupId, name, kind, desc} - 修改集团名称 / 性质 / 简介
  if (method === 'POST' && p === '/api/market/groups/update') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const g = market.groups.find(x => x.id === Number(body.groupId));
    if (!g) return sendJson(res, 404, { success: false, error: '集团不存在' });
    if (!isAdmin(u) && g.lead !== u.username) return sendJson(res, 403, { success: false, error: '只有集团主导人或管理员可以修改' });
    if (body.name !== undefined) {
      const name = String(body.name || '').trim().slice(0, 20);
      if (!name) return sendJson(res, 400, { success: false, error: '集团名称不能为空' });
      if (market.groups.some(x => x.id !== g.id && x.name === name)) return sendJson(res, 400, { success: false, error: '同名集团已存在' });
      g.name = name;
    }
    if (body.kind !== undefined) g.kind = String(body.kind || '').trim().slice(0, 12);
    if (body.desc !== undefined) g.desc = String(body.desc || '').trim().slice(0, 200);
    g.updatedAt = new Date().toISOString();
    saveMarket();
    return sendJson(res, 200, { success: true, group: g });
  }

  // POST /api/market/groups/template {username, groupId, template, apply} - 设置集团任务模板
  if (method === 'POST' && p === '/api/market/groups/template') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const g = market.groups.find(x => x.id === Number(body.groupId));
    if (!g) return sendJson(res, 404, { success: false, error: '集团不存在' });
    if (!isAdmin(u) && g.lead !== u.username) return sendJson(res, 403, { success: false, error: '只有集团主导人或管理员可以设置模板' });
    const tpl = MARKET_TEMPLATES[body.template] ? body.template : 'proxy';
    g.template = tpl;
    g.templateUpdatedAt = new Date().toISOString();
    let applied = 0;
    if (body.apply) {
      market.services.forEach(function (s) {
        if (s.group !== g.id) return;
        s.template = tpl;
        applied++;
      });
    }
    saveMarket();
    return sendJson(res, 200, { success: true, template: tpl, templateName: MARKET_TEMPLATES[tpl], applied: applied });
  }

  // POST /api/market/groups/lead {username, groupId, lead} - 更换集团主导人
  if (method === 'POST' && p === '/api/market/groups/lead') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const g = market.groups.find(x => x.id === Number(body.groupId));
    if (!g) return sendJson(res, 404, { success: false, error: '集团不存在' });
    if (g.lead !== u.username && !isAdmin(u)) return sendJson(res, 403, { success: false, error: '只有集团主导人或管理员可以更换主导人' });
    const lead = String(body.lead || '').trim();
    if (!users.some(x => x.username === lead && !x.disabled)) return sendJson(res, 400, { success: false, error: '主导人不存在' });
    g.lead = lead;
    saveMarket();
    return sendJson(res, 200, { success: true, group: marketGroupView(g) });
  }

  // POST /api/market/groups/assign {username, groupId, serviceId, lead} - 服务归入集团 / 更换服务主导人
  if (method === 'POST' && p === '/api/market/groups/assign') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const svc = market.services.find(s => s.id === Number(body.serviceId));
    if (!svc) return sendJson(res, 404, { success: false, error: '服务不存在' });
    const groupId = body.groupId ? Number(body.groupId) : null;
    const g = groupId ? market.groups.find(x => x.id === groupId) : null;
    if (groupId && !g) return sendJson(res, 400, { success: false, error: '集团不存在' });
    if (!isAdmin(u) && !(g && g.lead === u.username) && svc.lead !== u.username) {
      return sendJson(res, 403, { success: false, error: '无权管理该服务' });
    }
    svc.group = g ? g.id : null;
    if (body.lead) {
      const lead = String(body.lead).trim();
      if (!users.some(x => x.username === lead && !x.disabled)) return sendJson(res, 400, { success: false, error: '主导人不存在' });
      svc.lead = lead;
    }
    saveMarket();
    return sendJson(res, 200, { success: true, service: marketServiceView(svc) });
  }

  // POST /api/market/book {username, serviceId, target, note} - 预约服务
  if (method === 'POST' && p === '/api/market/book') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再预约' });
    const svc = market.services.find(s => s.id === Number(body.serviceId));
    if (!svc) return sendJson(res, 404, { success: false, error: '服务不存在' });
    const target = String(body.target || '').trim();
    if (!target) return sendJson(res, 400, { success: false, error: '请选择要预约的对象' });
    if (target === u.username) return sendJson(res, 400, { success: false, error: '不能预约自己' });
    const tUser = users.find(x => x.username === target);
    if (!tUser || tUser.disabled) return sendJson(res, 400, { success: false, error: '预约对象不存在' });
    if (market.bookings.some(b => b.serviceId === svc.id && b.booker === u.username && b.target === target && b.status === 'pending')) {
      return sendJson(res, 400, { success: false, error: '你已经预约过该服务' });
    }
    const price = svc.price || 0;
    if ((u.ec || 0) < price) return sendJson(res, 400, { success: false, error: 'EC 余额不足，先去签到赚点吧' });
    if (price > 0) {
      u.ec -= price;
      const leadUser = users.find(x => x.username === svc.lead);
      if (leadUser && leadUser.username !== u.username) {
        leadUser.ec = (leadUser.ec || 0) + price;
        recordEcFlow(leadUser.username, price, '市场服务：' + svc.title, u.username);
      }
      recordEcFlow(u.username, -price, '预约服务：' + svc.title, 'system');
      saveUsers();
    }
    const booking = {
      id: Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000,
      serviceId: svc.id, serviceTitle: svc.title, icon: svc.icon, price: price,
      booker: u.username, target: target, lead: svc.lead,
      note: String(body.note || '').trim().slice(0, 100),
      status: 'pending', createdAt: new Date().toISOString()
    };
    market.bookings.unshift(booking);
    saveMarket();
    return sendJson(res, 200, { success: true, booking: booking });
  }

  // POST /api/market/cancel {username, bookingId} - 取消预约并退款
  if (method === 'POST' && p === '/api/market/cancel') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const b = market.bookings.find(x => x.id === Number(body.bookingId));
    if (!b) return sendJson(res, 404, { success: false, error: '预约不存在' });
    if (b.booker !== u.username && b.lead !== u.username) return sendJson(res, 403, { success: false, error: '无权取消该预约' });
    if (b.status !== 'pending') return sendJson(res, 400, { success: false, error: '该预约已结束' });
    b.status = 'cancelled';
    b.cancelledBy = u.username;
    b.cancelledAt = new Date().toISOString();
    if (b.price > 0) {
      const booker = users.find(x => x.username === b.booker);
      if (booker) {
        booker.ec = (booker.ec || 0) + b.price;
        recordEcFlow(booker.username, b.price, '取消预约退款：' + b.serviceTitle, 'system');
        saveUsers();
      }
    }
    saveMarket();
    return sendJson(res, 200, { success: true });
  }

  // POST /api/market/finish {username, bookingId} - 服务方标记完成
  if (method === 'POST' && p === '/api/market/finish') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const b = market.bookings.find(x => x.id === Number(body.bookingId));
    if (!b) return sendJson(res, 404, { success: false, error: '预约不存在' });
    if (b.lead !== u.username) return sendJson(res, 403, { success: false, error: '只有服务主导人可以标记完成' });
    if (b.status !== 'pending') return sendJson(res, 400, { success: false, error: '该预约已结束' });
    b.status = 'done';
    b.finishedAt = new Date().toISOString();
    saveMarket();
    return sendJson(res, 200, { success: true });
  }
  // ============ 画廊（商品 / 订单） ============
  // 存储：server/shop.json  { goods: [...], orders: [...] }
  const SHOP_FILE = path.join(DATA_DIR, 'shop.json');
  let shop = { goods: [], orders: [] };
  if (fs.existsSync(SHOP_FILE)) {
    try { shop = Object.assign({ goods: [], orders: [] }, JSON.parse(fs.readFileSync(SHOP_FILE, 'utf-8'))); } catch (e) { shop = { goods: [], orders: [] }; }
  }
  function saveShop() {
    if (shop.orders.length > 300) shop.orders = shop.orders.slice(-300);
    fs.writeFileSync(SHOP_FILE, JSON.stringify(shop, null, 2), 'utf-8');
  }
  function shopUserView(name) {
    const o = users.find(x => x.username === name);
    return { username: name, nickname: o ? (o.nickname || o.username) : name, hasAvatar: o ? !!o.avatar : false, effects: activeEffectsOf(o) };
  }
  function shopGoodsView(g) {
    const seller = users.find(x => x.username === g.seller);
    return Object.assign({}, g, {
      sellerNick: seller ? (seller.nickname || seller.username) : (g.seller || '未知'),
      sellerHasAvatar: seller ? !!seller.avatar : false,
      sold: shop.orders.filter(o => o.goodsId === g.id && o.status !== 'cancelled').reduce(function (s, o) { return s + (o.qty || 1); }, 0)
    });
  }
  function shopOrderView(o) {
    const buyer = users.find(x => x.username === o.buyer);
    const seller = users.find(x => x.username === o.seller);
    return Object.assign({}, o, {
      buyerNick: buyer ? (buyer.nickname || buyer.username) : o.buyer,
      buyerHasAvatar: buyer ? !!buyer.avatar : false,
      sellerNick: seller ? (seller.nickname || seller.username) : o.seller,
      sellerHasAvatar: seller ? !!seller.avatar : false
    });
  }
  // 预设商品
  if (!shop.goods.length) {
    const now = new Date().toISOString();
    let gid = Date.now() * 1000 + 11;
    function pg(title, icon, price, days, desc, seller) {
      shop.goods.push({ id: gid++, title: title, icon: icon, price: price, days: days, desc: desc, seller: seller, createdAt: now });
    }
    const adminName = ADMIN_USERNAMES[0] || 'Zircdev';
    pg('头像闪电符号', '⚡', 100, 1, '头像右上角挂一个闪电符号，持续 1 天。', adminName);
    pg('头像皇冠', '👑', 200, 3, '头像加冕，持续 3 天。', adminName);
    pg('彩色昵称', '🌈', 60, 7, '昵称变成渐变色，持续 7 天。', adminName);
    pg('限定昵称框', '🖼️', 150, 7, '专属头像框，持续 7 天。', adminName);
    saveShop();
  }

  // ==================== 金融 / 股票 / 湿纸巾 ====================
  // （模块代码见 finance-module.js，此处内联）



// ==================== 金融 / 股票 / 湿纸巾 ====================
// 数据文件
const FIN_FILE = path.join(DATA_DIR, 'finance.json');
let fin = { stocks: [], trades: [], wallets: {}, orders: [], alerts: [] };
if (fs.existsSync(FIN_FILE)) {
  try { fin = Object.assign({ stocks: [], trades: [], wallets: {}, orders: [], alerts: [] }, JSON.parse(fs.readFileSync(FIN_FILE, 'utf-8'))); } catch (e) { fin = { stocks: [], trades: [], wallets: {}, orders: [], alerts: [] }; }
}
if (!fin.wallets) fin.wallets = {};
if (!fin.orders) fin.orders = [];
if (!fin.alerts) fin.alerts = [];
function saveFin() {
  if (fin.trades.length > 500) fin.trades = fin.trades.slice(-500);
  if (fin.orders.length > 300) fin.orders = fin.orders.slice(-300);
  if (fin.alerts.length > 200) fin.alerts = fin.alerts.slice(-200);
  fs.writeFileSync(FIN_FILE, JSON.stringify(fin, null, 2), 'utf-8');
}
function finId() { return Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000; }

// ---- 价格引擎：连续时间函数，秒级跳动，同一时刻恒定（历史一致） ----
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rnd(seed) {
  let x = seed >>> 0;
  x ^= x << 13; x >>>= 0;
  x ^= x >> 17; x >>>= 0;
  x ^= x << 5; x >>>= 0;
  return x / 4294967296;
}
// 平滑值噪声：整数格点随机 + 三次插值，得到随时间连续变化的曲线
function noise1(seed, x) {
  const i = Math.floor(x), f = x - i;
  const a = rnd((seed + Math.imul(i, 374761393)) >>> 0);
  const b = rnd((seed + Math.imul(i + 1, 374761393)) >>> 0);
  const u = f * f * (3 - 2 * f);
  return a + (b - a) * u;
}
function round2(n) { return Math.round(Number(n) * 100) / 100; }
// 任意时刻的价格（连续、确定、可复现）
function priceAt(stock, tsMs) {
  const base = Number(stock.basePrice) || 100;
  const vol = Number(stock.volatility) || 0.02;
  const seed = hashStr(String(stock.symbol || stock.id));
  const t = tsMs / 1000;                       // 秒
  const amp = base * vol;
  const fast = (noise1(seed + 11, t / 2.5) - 0.5) * 2 * 0.30;   // ~2.5秒微动
  const mid = (noise1(seed + 37, t / 25) - 0.5) * 2 * 0.42;      // ~25秒波段
  const slow = (noise1(seed + 73, t / 900) - 0.5) * 2 * 0.55;     // ~15分钟趋势
  const drift = Math.sin(t / 3600 + (seed % 97)) * 0.30;         // 1小时慢漂
  const p = base + amp * (fast + mid + slow + drift);
  return Math.max(0.01, p);
}
function latestPrice(stock) { return round2(priceAt(stock, Date.now())); }
function bucketOf(ts, spanSec) { return Math.floor(ts / (spanSec * 1000)); }
// 生成一根K线：open/close 由桶边界价格决定，high/low 由桶内采样决定
function genCandle(stock, bucketIndex, spanSec) {
  const start = bucketIndex * spanSec * 1000;
  const end = start + spanSec * 1000;
  const now = Date.now();
  const open = priceAt(stock, start);
  const close = priceAt(stock, Math.min(end, now));
  let hi = Math.max(open, close), lo = Math.min(open, close);
  const samples = 10;
  for (let i = 1; i < samples; i++) {
    const ts = start + (end - start) * (i / samples);
    const p = priceAt(stock, Math.min(ts, now));
    if (p > hi) hi = p;
    if (p < lo) lo = p;
  }
  const seed = hashStr(String(stock.symbol || stock.id));
  const vol = Math.round((10 + rnd((seed + Math.imul(bucketIndex, 2654435761)) >>> 0) * 90) * (1 + Math.abs(close - open) / Math.max(0.01, open) * 12));
  return {
    t: bucketIndex,
    o: round2(Math.max(0.01, open)),
    c: round2(Math.max(0.01, close)),
    h: round2(Math.max(0.01, hi)),
    l: round2(Math.max(0.01, lo)),
    v: vol
  };
}
function genSeries(stock, spanSec, count) {
  const out = [];
  const last = bucketOf(Date.now(), spanSec);
  for (let i = count - 1; i >= 0; i--) out.push(genCandle(stock, last - i, spanSec));
  return out;
}
function stockView(s) {
  const price = latestPrice(s);
  const prev = round2(priceAt(s, Date.now() - 86400000));   // 24小时前
  const change = round2(price - prev);
  const changePct = prev > 0 ? round2((change / prev) * 100) : 0;
  return {
    id: s.id, symbol: s.symbol, name: s.name, icon: s.icon || '📈',
    kind: s.kind || 'stock', unit: s.unit || '股',
    desc: s.desc || '', basePrice: s.basePrice, volatility: s.volatility || 0.02,
    price: price, change: change, changePct: changePct,
    prev24h: prev,
    creator: s.creator || '', createdAt: s.createdAt
  };
}
function walletOf(username) {
  if (!fin.wallets[username]) fin.wallets[username] = { cash: 0, positions: {} };
  const w = fin.wallets[username];
  if (!w.positions) w.positions = {};
  if (typeof w.cash !== 'number') w.cash = 0;
  return w;
}
function portfolioValue(w) {
  let v = 0;
  for (const sid in w.positions) {
    const s = fin.stocks.find(x => String(x.id) === String(sid));
    if (!s) continue;
    v += latestPrice(s) * (w.positions[sid].qty || 0);
  }
  return round2(v);
}
function positionsOf(username) {
  const w = walletOf(username);
  return Object.keys(w.positions).map(function (sid) {
    const s = fin.stocks.find(x => String(x.id) === String(sid));
    if (!s) return null;
    const pos = w.positions[sid];
    const qty = pos.qty || 0;
    if (!qty) return null;
    const price = latestPrice(s);
    const avgCost = round2(pos.avgCost || 0);
    const marketValue = round2(price * qty);
    const profit = round2((price - avgCost) * qty);
    return {
      stockId: s.id, symbol: s.symbol, name: s.name, icon: s.icon || '📈',
      unit: s.unit || '股', qty: qty, avgCost: avgCost, price: price,
      marketValue: marketValue, profit: profit,
      profitPct: avgCost > 0 ? round2((profit / (avgCost * qty)) * 100) : 0
    };
  }).filter(Boolean);
}
// ---- 内置标的：湿纸巾 ----
if (!fin.stocks.length) {
  const now = new Date().toISOString();
  fin.stocks.push({
    id: finId(), symbol: 'WCT', name: '湿纸巾', icon: '🧻', kind: 'wipe',
    unit: '包', basePrice: 12.5, volatility: 0.035,
    desc: '万物皆可湿纸巾。价格随市场情绪波动。',
    creator: 'system', createdAt: now
  });
  fin.stocks.push({
    id: finId(), symbol: 'INSTD', name: 'Instand', icon: '🏛️', kind: 'stock',
    unit: '股', basePrice: 100, volatility: 0.02,
    desc: '本平台的代表股票，随站内生态起伏。',
    creator: 'system', createdAt: now
  });
  saveFin();
}

// ---- 限价挂单撮合 ----
function fillOrder(order, fillPrice) {
  const s = fin.stocks.find(x => String(x.id) === String(order.stockId));
  if (!s) return null;
  const w = walletOf(order.username);
  const key = String(s.id);
  if (!w.positions[key]) w.positions[key] = { qty: 0, avgCost: 0 };
  const total = round2(fillPrice * order.qty);
  if (order.side === 'buy') {
    const oldQty = w.positions[key].qty || 0;
    const oldCost = (w.positions[key].avgCost || 0) * oldQty;
    const newQty = oldQty + order.qty;
    w.positions[key].qty = newQty;
    w.positions[key].avgCost = newQty > 0 ? round2((oldCost + total) / newQty) : 0;
    recordEcFlow(order.username, -total, '限价买入 ' + s.name + ' x' + order.qty, 'system');
  } else {
    w.cash = round2(w.cash + total);
    recordEcFlow(order.username, total, '限价卖出 ' + s.name + ' x' + order.qty, 'system');
  }
  order.status = 'filled';
  order.filledAt = new Date().toISOString();
  order.fillPrice = round2(fillPrice);
  const trade = {
    id: finId(), stockId: s.id, symbol: s.symbol, name: s.name, icon: s.icon || '📈',
    side: order.side, qty: order.qty, price: round2(fillPrice), total: total,
    username: order.username, type: 'limit', createdAt: order.createdAt
  };
  fin.trades.unshift(trade);
  return trade;
}
// 检查某个标的的挂单是否触价，返回成交列表
function matchOrders(stock) {
  const market = latestPrice(stock);
  const filled = [];
  for (const o of fin.orders) {
    if (o.status !== 'open') continue;
    if (String(o.stockId) !== String(stock.id)) continue;
    const hit = (o.side === 'buy' && market <= o.price) || (o.side === 'sell' && market >= o.price);
    if (!hit) continue;
    const t = fillOrder(o, o.price);
    if (t) filled.push(t);
  }
  if (filled.length) { saveFin(); saveUsers(); }
  return filled;
}
// 检查价格提醒，返回已触发的
function checkAlerts(username, stock) {
  const market = latestPrice(stock);
  const hit = [];
  for (const a of fin.alerts) {
    if (a.username !== username) continue;
    if (String(a.stockId) !== String(stock.id)) continue;
    const ok = (a.dir === 'above' && market >= a.price) || (a.dir === 'below' && market <= a.price);
    if (ok) {
      a.triggered = true;
      a.triggeredAt = new Date().toISOString();
      a.triggerPrice = market;
      hit.push(a);
    }
  }
  if (hit.length) saveFin();
  return hit;
}

// ==================== 金融 API ====================

// GET /api/finance/list?username= - 行情列表 + 我的资产
if (method === 'GET' && p === '/api/finance/list') {
  const me = String(urlObj.searchParams.get('username') || '').trim();
  const w = me ? walletOf(me) : { cash: 0, positions: {} };
  const triggered = [];
  fin.stocks.forEach(function (s) { matchOrders(s); });
  if (me) fin.stocks.forEach(function (s) { checkAlerts(me, s).forEach(function (a) { triggered.push(a); }); });
  return sendJson(res, 200, {
    success: true,
    serverTime: Date.now(),
    stocks: fin.stocks.map(stockView),
    alertsTriggered: triggered.map(function (a) {
      return { id: a.id, symbol: a.symbol, name: a.name, dir: a.dir, price: a.price, triggerPrice: a.triggerPrice };
    }),
    wallet: me ? {
      username: me,
      ec: (users.find(x => x.username === me) || {}).ec || 0,
      cash: round2(w.cash),
      positionValue: portfolioValue(w),
      totalAssets: round2(w.cash + portfolioValue(w)),
      positions: positionsOf(me)
    } : null
  });
}

// GET /api/finance/kline?symbol=&span=&count= - K线数据
if (method === 'GET' && p === '/api/finance/kline') {
  const sym = String(urlObj.searchParams.get('symbol') || '').trim();
  const span = String(urlObj.searchParams.get('span') || '5m');
  const cnt = Math.max(10, Math.min(300, parseInt(urlObj.searchParams.get('count'), 10) || 60));
  const s = fin.stocks.find(x => x.symbol === sym || String(x.id) === sym);
  if (!s) return sendJson(res, 404, { success: false, error: '标的不存在' });
  const spans = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '1d': 86400 };
  const spanSec = spans[span] || 300;
  const series = genSeries(s, spanSec, cnt);
  return sendJson(res, 200, {
    success: true,
    symbol: s.symbol, name: s.name, icon: s.icon || '📈', span: span,
    series: series,
    price: latestPrice(s),
    serverTime: Date.now()
  });
}

// POST /api/finance/stocks/create - 创建股票
if (method === 'POST' && p === '/api/finance/stocks/create') {
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
  const u = authByUsername(body.username);
  if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再创建股票' });
  const name = String(body.name || '').trim().slice(0, 20);
  const symbol = String(body.symbol || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  const basePrice = round2(Number(body.basePrice) || 100);
  const volatility = Math.max(0.005, Math.min(0.3, round2(Number(body.volatility) || 0.02)));
  const icon = String(body.icon || '📈').slice(0, 4) || '📈';
  const desc = String(body.desc || '').trim().slice(0, 120);
  if (!name) return sendJson(res, 400, { success: false, error: '请填写股票名称' });
  if (!symbol || symbol.length < 2) return sendJson(res, 400, { success: false, error: '请填写至少 2 位代码（字母或数字）' });
  if (basePrice <= 0) return sendJson(res, 400, { success: false, error: '初始价格必须大于 0' });
  if (fin.stocks.some(x => x.symbol === symbol)) return sendJson(res, 400, { success: false, error: '代码 ' + symbol + ' 已存在' });
  if (fin.stocks.filter(x => x.creator === u.username).length >= 20) {
    return sendJson(res, 400, { success: false, error: '你创建的股票数量已达上限（20）' });
  }
  const stock = {
    id: finId(), symbol: symbol, name: name, icon: icon, kind: 'stock',
    unit: '股', basePrice: basePrice, volatility: volatility,
    desc: desc, creator: u.username, createdAt: new Date().toISOString()
  };
  fin.stocks.push(stock);
  saveFin();
  return sendJson(res, 200, { success: true, stock: stockView(stock) });
}

// POST /api/finance/stocks/delete - 删除自己创建的股票
if (method === 'POST' && p === '/api/finance/stocks/delete') {
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
  const u = authByUsername(body.username);
  if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
  const s = fin.stocks.find(x => String(x.id) === String(body.stockId));
  if (!s) return sendJson(res, 404, { success: false, error: '标的不存在' });
  if (s.creator !== u.username && !isAdmin(u)) return sendJson(res, 403, { success: false, error: '只能删除自己创建的股票' });
  if (s.creator === 'system') return sendJson(res, 400, { success: false, error: '系统内置标的不能删除' });
  Object.keys(fin.wallets).forEach(function (name) {
    const w = fin.wallets[name];
    if (w && w.positions) delete w.positions[String(s.id)];
  });
  fin.orders = fin.orders.filter(o => String(o.stockId) !== String(s.id));
  fin.alerts = fin.alerts.filter(a => String(a.stockId) !== String(s.id));
  fin.stocks = fin.stocks.filter(x => String(x.id) !== String(s.id));
  saveFin();
  return sendJson(res, 200, { success: true });
}

// POST /api/finance/trade - 买入 / 卖出（市价）
if (method === 'POST' && p === '/api/finance/trade') {
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
  const u = authByUsername(body.username);
  if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再交易' });
  const s = fin.stocks.find(x => String(x.id) === String(body.stockId) || x.symbol === String(body.symbol || ''));
  if (!s) return sendJson(res, 404, { success: false, error: '标的不存在' });
  const side = String(body.side || '').toLowerCase();
  if (side !== 'buy' && side !== 'sell') return sendJson(res, 400, { success: false, error: '交易方向无效' });
  const qty = Math.max(1, Math.min(9999, parseInt(body.qty, 10) || 0));
  if (!qty) return sendJson(res, 400, { success: false, error: '请填写有效数量' });
  const price = latestPrice(s);
  const total = round2(price * qty);
  const w = walletOf(u.username);
  const key = String(s.id);
  if (!w.positions[key]) w.positions[key] = { qty: 0, avgCost: 0 };

  if (side === 'buy') {
    if (w.cash < total) return sendJson(res, 400, { success: false, error: '资金不足，当前可用 ' + round2(w.cash) + ' EC' });
    w.cash = round2(w.cash - total);
    const oldQty = w.positions[key].qty || 0;
    const oldCost = (w.positions[key].avgCost || 0) * oldQty;
    const newQty = oldQty + qty;
    w.positions[key].qty = newQty;
    w.positions[key].avgCost = newQty > 0 ? round2((oldCost + total) / newQty) : 0;
    recordEcFlow(u.username, -total, '买入' + s.name + ' x' + qty, 'system');
  } else {
    const held = w.positions[key].qty || 0;
    if (held < qty) return sendJson(res, 400, { success: false, error: '持仓不足，当前持有 ' + held + ' ' + (s.unit || '股') });
    w.positions[key].qty = held - qty;
    w.cash = round2(w.cash + total);
    if (w.positions[key].qty <= 0) { w.positions[key].qty = 0; w.positions[key].avgCost = 0; }
    recordEcFlow(u.username, total, '卖出' + s.name + ' x' + qty, 'system');
  }
  const trade = {
    id: finId(), stockId: s.id, symbol: s.symbol, name: s.name, icon: s.icon || '📈',
    side: side, qty: qty, price: price, total: total, type: 'market',
    username: u.username, createdAt: new Date().toISOString()
  };
  fin.trades.unshift(trade);
  saveFin();
  saveUsers();
  return sendJson(res, 200, {
    success: true, trade: trade,
    wallet: { cash: round2(w.cash), positionValue: portfolioValue(w), totalAssets: round2(w.cash + portfolioValue(w)) }
  });
}

// POST /api/finance/orders - 限价挂单
if (method === 'POST' && p === '/api/finance/orders') {
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
  const u = authByUsername(body.username);
  if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
  const s = fin.stocks.find(x => String(x.id) === String(body.stockId) || x.symbol === String(body.symbol || ''));
  if (!s) return sendJson(res, 404, { success: false, error: '标的不存在' });
  const side = String(body.side || '').toLowerCase();
  if (side !== 'buy' && side !== 'sell') return sendJson(res, 400, { success: false, error: '交易方向无效' });
  const qty = Math.max(1, Math.min(9999, parseInt(body.qty, 10) || 0));
  const price = round2(Number(body.price) || 0);
  if (!qty || price <= 0) return sendJson(res, 400, { success: false, error: '请填写有效的价格与数量' });
  const w = walletOf(u.username);
  const key = String(s.id);
  if (!w.positions[key]) w.positions[key] = { qty: 0, avgCost: 0 };
  const total = round2(price * qty);
  if (side === 'buy') {
    if (w.cash < total) return sendJson(res, 400, { success: false, error: '资金不足，当前可用 ' + round2(w.cash) + ' EC' });
    w.cash = round2(w.cash - total);          // 冻结资金
  } else {
    const held = w.positions[key].qty || 0;
    if (held < qty) return sendJson(res, 400, { success: false, error: '持仓不足，当前持有 ' + held + ' ' + (s.unit || '股') });
    w.positions[key].qty = held - qty;        // 冻结持仓
  }
  const order = {
    id: finId(), username: u.username, stockId: s.id, symbol: s.symbol, name: s.name,
    icon: s.icon || '📈', side: side, qty: qty, price: price, total: total,
    status: 'open', createdAt: new Date().toISOString()
  };
  fin.orders.unshift(order);
  saveFin(); saveUsers();
  // 立刻检查是否已触价
  const filled = matchOrders(s);
  return sendJson(res, 200, { success: true, order: order, filled: filled.length > 0 });
}

// POST /api/finance/orders/cancel - 撤单
if (method === 'POST' && p === '/api/finance/orders/cancel') {
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
  const u = authByUsername(body.username);
  if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
  const o = fin.orders.find(x => String(x.id) === String(body.orderId));
  if (!o) return sendJson(res, 404, { success: false, error: '委托不存在' });
  if (o.username !== u.username && !isAdmin(u)) return sendJson(res, 403, { success: false, error: '只能撤销自己的委托' });
  if (o.status !== 'open') return sendJson(res, 400, { success: false, error: '该委托已结束' });
  const s = fin.stocks.find(x => String(x.id) === String(o.stockId));
  const w = walletOf(u.username);
  const key = String(o.stockId);
  if (!w.positions[key]) w.positions[key] = { qty: 0, avgCost: 0 };
  if (o.side === 'buy') {
    w.cash = round2(w.cash + o.total);
  } else {
    w.positions[key].qty = (w.positions[key].qty || 0) + o.qty;
  }
  o.status = 'cancelled';
  o.cancelledAt = new Date().toISOString();
  saveFin(); saveUsers();
  return sendJson(res, 200, { success: true, name: s ? s.name : '' });
}

// GET /api/finance/orders?username= - 我的委托
if (method === 'GET' && p === '/api/finance/orders') {
  const me = String(urlObj.searchParams.get('username') || '').trim();
  if (!me) return sendJson(res, 200, { success: true, orders: [] });
  fin.stocks.forEach(function (s) { matchOrders(s); });
  return sendJson(res, 200, {
    success: true,
    orders: fin.orders.filter(o => o.username === me).slice(0, 100)
  });
}

// POST /api/finance/alerts - 设置价格提醒
if (method === 'POST' && p === '/api/finance/alerts') {
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
  const u = authByUsername(body.username);
  if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
  const s = fin.stocks.find(x => String(x.id) === String(body.stockId) || x.symbol === String(body.symbol || ''));
  if (!s) return sendJson(res, 404, { success: false, error: '标的不存在' });
  const dir = String(body.dir || 'above') === 'below' ? 'below' : 'above';
  const price = round2(Number(body.price) || 0);
  if (price <= 0) return sendJson(res, 400, { success: false, error: '请填写有效的提醒价格' });
  const a = {
    id: finId(), username: u.username, stockId: s.id, symbol: s.symbol, name: s.name,
    icon: s.icon || '📈', dir: dir, price: price, createdAt: new Date().toISOString()
  };
  fin.alerts.unshift(a);
  saveFin();
  return sendJson(res, 200, { success: true, alert: a });
}

// GET /api/finance/alerts?username= - 我的提醒
if (method === 'GET' && p === '/api/finance/alerts') {
  const me = String(urlObj.searchParams.get('username') || '').trim();
  if (!me) return sendJson(res, 200, { success: true, alerts: [] });
  return sendJson(res, 200, {
    success: true,
    alerts: fin.alerts.filter(a => a.username === me && !a.triggered).slice(0, 50)
  });
}

// POST /api/finance/alerts/delete - 删除提醒
if (method === 'POST' && p === '/api/finance/alerts/delete') {
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
  const u = authByUsername(body.username);
  if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
  const a = fin.alerts.find(x => String(x.id) === String(body.alertId) && x.username === u.username);
  if (!a) return sendJson(res, 404, { success: false, error: '提醒不存在' });
  fin.alerts = fin.alerts.filter(x => String(x.id) !== String(a.id));
  saveFin();
  return sendJson(res, 200, { success: true });
}

// GET /api/finance/trades?username= - 我的交易记录
if (method === 'GET' && p === '/api/finance/trades') {
  const me = String(urlObj.searchParams.get('username') || '').trim();
  if (!me) return sendJson(res, 200, { success: true, trades: [] });
  return sendJson(res, 200, {
    success: true,
    trades: fin.trades.filter(t => t.username === me).slice(0, 100)
  });
}

// POST /api/finance/deposit - 充值（从你的 EC 余额转入投资账户）
if (method === 'POST' && p === '/api/finance/deposit') {
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
  const u = authByUsername(body.username);
  if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
  const amount = round2(Number(body.amount) || 0);
  if (amount <= 0) return sendJson(res, 400, { success: false, error: '请输入正确的金额' });
  if (amount > (u.ec || 0)) return sendJson(res, 400, { success: false, error: 'EC 余额不足，当前余额 ' + (u.ec || 0) + ' EC' });
  u.ec = round2((u.ec || 0) - amount);
  const w = walletOf(u.username);
  w.cash = round2(w.cash + amount);
  recordEcFlow(u.username, -amount, '转入投资账户', 'system');
  saveUsers(); saveFin();
  return sendJson(res, 200, { success: true, cash: w.cash, ec: u.ec });
}

// POST /api/finance/withdraw - 提现（投资账户转回 EC）
if (method === 'POST' && p === '/api/finance/withdraw') {
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
  const u = authByUsername(body.username);
  if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
  const amount = round2(Number(body.amount) || 0);
  if (amount <= 0) return sendJson(res, 400, { success: false, error: '请输入正确的金额' });
  const w = walletOf(u.username);
  if (amount > w.cash) return sendJson(res, 400, { success: false, error: '投资账户余额不足，当前 ' + w.cash + ' EC' });
  w.cash = round2(w.cash - amount);
  u.ec = round2((u.ec || 0) + amount);
  recordEcFlow(u.username, amount, '从投资账户转出', 'system');
  saveUsers(); saveFin();
  return sendJson(res, 200, { success: true, cash: w.cash, ec: u.ec });
}


  // GET /api/shop?username= - 画廊商品 / 我的订单 / 我的出售
  if (method === 'GET' && p === '/api/shop') {
    const me = String(urlObj.searchParams.get('username') || '').trim();
    const meUser = me ? users.find(x => x.username === me) : null;
    return sendJson(res, 200, {
      success: true,
      goods: shop.goods.map(shopGoodsView),
      orders: me ? shop.orders.filter(o => o.buyer === me).map(shopOrderView) : [],
      sales: me ? shop.orders.filter(o => o.seller === me).map(shopOrderView) : [],
      effects: activeEffectsOf(meUser),
      users: users.filter(u => !u.disabled).map(u => shopUserView(u.username))
    });
  }

  // GET /api/orders?username= - 服务订单（我接到的）/ 我的订单（我买的）
  if (method === 'GET' && p === '/api/orders') {
    const me = String(urlObj.searchParams.get('username') || '').trim();
    const meUser = me ? users.find(x => x.username === me) : null;
    const svcView = function (b) {
      const svc = market.services.find(s => s.id === b.serviceId);
      const booker = users.find(x => x.username === b.booker);
      return Object.assign({}, b, {
        serviceIcon: b.icon || (svc ? svc.icon : '🛠️'),
        serviceTemplate: svc ? svc.template : '',
        bookerNick: booker ? (booker.nickname || booker.username) : b.booker,
        bookerHasAvatar: booker ? !!booker.avatar : false
      });
    };
    return sendJson(res, 200, {
      success: true,
      // 服务订单：别人预约我的服务
      serviceOrders: me ? market.bookings.filter(b => b.lead === me).map(svcView) : [],
      // 我的订单：我预约的服务
      myServiceOrders: me ? market.bookings.filter(b => b.booker === me).map(svcView) : [],
      // 我的商品订单
      myGoodsOrders: me ? shop.orders.filter(o => o.buyer === me).map(shopOrderView) : [],
      // 我的出售订单
      mySales: me ? shop.orders.filter(o => o.seller === me).map(shopOrderView) : [],
      effects: activeEffectsOf(meUser),
      users: users.filter(u => !u.disabled).map(u => marketUserView(u.username))
    });
  }

  // POST /api/shop/goods {username, title, icon, price, days, desc} - 发布商品
  if (method === 'POST' && p === '/api/shop/goods') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再发布商品' });
    const title = String(body.title || '').trim().slice(0, 24);
    if (!title) return sendJson(res, 400, { success: false, error: '商品名称不能为空' });
    const price = Math.max(0, Math.min(99999, parseInt(body.price, 10) || 0));
    const days = Math.max(1, Math.min(365, parseInt(body.days, 10) || 1));
    const goods = {
      id: Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000,
      title: title, icon: String(body.icon || '🎁').trim().slice(0, 4) || '🎁',
      price: price, days: days, desc: String(body.desc || '').trim().slice(0, 120),
      seller: u.username, createdAt: new Date().toISOString()
    };
    shop.goods.unshift(goods);
    saveShop();
    return sendJson(res, 200, { success: true, goods: goods });
  }

  // POST /api/shop/goods/delete {username, goodsId} - 管理员删除商品
  if (method === 'POST' && p === '/api/shop/goods/delete') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    if (!isAdmin(u)) return sendJson(res, 403, { success: false, error: '只有管理员可以删除商品' });
    const id = Number(body.goodsId);
    const idx = shop.goods.findIndex(g => g.id === id);
    if (idx < 0) return sendJson(res, 404, { success: false, error: '商品不存在' });
    const goods = shop.goods[idx];
    shop.orders.forEach(function (o) {
      if (o.goodsId !== id || o.status !== 'created') return;
      o.status = 'cancelled';
      o.cancelledBy = u.username;
      o.cancelledAt = new Date().toISOString();
      if (o.total > 0) {
        const buyer = users.find(x => x.username === o.buyer);
        if (buyer) {
          buyer.ec = (buyer.ec || 0) + o.total;
          recordEcFlow(buyer.username, o.total, '商品下架退款：' + o.goodsTitle, 'system');
        }
      }
    });
    saveUsers();
    shop.goods.splice(idx, 1);
    saveShop();
    return sendJson(res, 200, { success: true, title: goods.title });
  }

  // POST /api/shop/buy {username, goodsId, qty} - 购买商品（可多件）
  if (method === 'POST' && p === '/api/shop/buy') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再购买' });
    const goods = shop.goods.find(g => g.id === Number(body.goodsId));
    if (!goods) return sendJson(res, 404, { success: false, error: '商品不存在' });
    const qty = Math.max(1, Math.min(99, parseInt(body.qty, 10) || 1));
    const total = (goods.price || 0) * qty;
    if ((u.ec || 0) < total) return sendJson(res, 400, { success: false, error: 'EC 余额不足，先去签到赚点吧' });
    if (total > 0) {
      u.ec -= total;
      const seller = users.find(x => x.username === goods.seller);
      if (seller && seller.username !== u.username) {
        seller.ec = (seller.ec || 0) + total;
        recordEcFlow(seller.username, total, '画廊出售：' + goods.title + ' x' + qty, u.username);
      }
      recordEcFlow(u.username, -total, '购买商品：' + goods.title + ' x' + qty, 'system');
      saveUsers();
    }
    const days = (goods.days || 1) * qty;
    const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
    if (!Array.isArray(u.effects)) u.effects = [];
    u.effects = u.effects.filter(function (x) { return x && x.expiresAt && new Date(x.expiresAt).getTime() > Date.now(); });
    if (u.effects.length > 50) u.effects = u.effects.slice(-50);
    u.effects.push({
      goodsId: goods.id, title: goods.title, icon: goods.icon,
      days: days, expiresAt: expiresAt, at: new Date().toISOString()
    });
    saveUsers();
    const order = {
      id: Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000,
      goodsId: goods.id, goodsTitle: goods.title, icon: goods.icon,
      price: goods.price, qty: qty, total: total, days: days, expiresAt: expiresAt,
      buyer: u.username, seller: goods.seller, status: 'created',
      createdAt: new Date().toISOString()
    };
    shop.orders.unshift(order);
    saveShop();
    return sendJson(res, 200, { success: true, order: order });
  }

  // POST /api/shop/orders/deliver {username, orderId} - 卖家标记已发货
  if (method === 'POST' && p === '/api/shop/orders/deliver') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const o = shop.orders.find(x => x.id === Number(body.orderId));
    if (!o) return sendJson(res, 404, { success: false, error: '订单不存在' });
    if (o.seller !== u.username && !isAdmin(u)) return sendJson(res, 403, { success: false, error: '只有卖家可以标记发货' });
    if (o.status !== 'created') return sendJson(res, 400, { success: false, error: '该订单已处理' });
    o.status = 'delivered';
    o.deliveredAt = new Date().toISOString();
    saveShop();
    return sendJson(res, 200, { success: true });
  }

  // POST /api/shop/orders/cancel {username, orderId} - 买家取消订单并退款
  if (method === 'POST' && p === '/api/shop/orders/cancel') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const o = shop.orders.find(x => x.id === Number(body.orderId));
    if (!o) return sendJson(res, 404, { success: false, error: '订单不存在' });
    if (o.buyer !== u.username && !isAdmin(u)) return sendJson(res, 403, { success: false, error: '无权取消该订单' });
    if (o.status !== 'created') return sendJson(res, 400, { success: false, error: '该订单已处理' });
    o.status = 'cancelled';
    o.cancelledBy = u.username;
    o.cancelledAt = new Date().toISOString();
    if (o.total > 0) {
      const buyer = users.find(x => x.username === o.buyer);
      if (buyer) {
        buyer.ec = (buyer.ec || 0) + o.total;
        recordEcFlow(buyer.username, o.total, '取消订单退款：' + o.goodsTitle, 'system');
        saveUsers();
      }
    }
    saveShop();
    return sendJson(res, 200, { success: true });
  }

  // ============ 每日签到接口 ============
  // 存储：server/checkins.json  [{ date:'YYYY-MM-DD', username, time }]
  const CHECKIN_FILE = path.join(DATA_DIR, 'checkins.json');
  let checkins = [];
  if (fs.existsSync(CHECKIN_FILE)) {
    try { checkins = JSON.parse(fs.readFileSync(CHECKIN_FILE, 'utf-8')); } catch (e) { checkins = []; }
  }
  function saveCheckins() {
    if (checkins.length > 1000) checkins = checkins.slice(-1000);
    fs.writeFileSync(CHECKIN_FILE, JSON.stringify(checkins, null, 2), 'utf-8');
  }
  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  // GET /api/checkin/status?username= - 查询今日签到状态
  if (method === 'GET' && p === '/api/checkin/status') {
    const username = String(urlObj.searchParams.get('username') || '').trim();
    const u = authByUsername(username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const today = todayStr();
    const todayList = checkins.filter(c => c.date === today).sort((a, b) => a.time.localeCompare(b.time));
    const already = checkins.some(c => c.date === today && c.username === username);
    return sendJson(res, 200, { success: true, date: today, checked: already, todayCount: todayList.length });
  }

  // POST /api/checkin {username} - 今日打卡，返回打卡序号 + EC奖励 + 运气抽奖
  if (method === 'POST' && p === '/api/checkin') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const username = String(body.username || '').trim();
    const u = authByUsername(username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const today = todayStr();
    const exist = checkins.find(c => c.date === today && c.username === username);
    if (exist) {
      const ordered = checkins.filter(c => c.date === today).sort((a, b) => a.time.localeCompare(b.time));
      const idx = ordered.findIndex(c => c.username === username) + 1;
      return sendJson(res, 200, { success: true, alreadyChecked: true, order: idx, date: today, ecEarned: 0, luck: u.lastLuck || 0, rouletteTriggered: !!u.roulettePending });
    }
    const record = { date: today, username, time: new Date().toISOString() };
    checkins.push(record);
    saveCheckins();
    const order = checkins.filter(c => c.date === today).length;
    const ecEarned = 10;
    u.ec = (u.ec || 0) + ecEarned;
    recordEcFlow(username, ecEarned, '每日签到', 'system');
    const luck = Math.floor(Math.random() * 1000) + 1;
    u.lastLuck = luck;
    const role = u.role || 'member';
    let rouletteTriggered = false;
    if (u.disabled || role === 'banned') {
      rouletteTriggered = false;
    } else if (role === 'admin' || role === 'core' || role === 'verified') {
      rouletteTriggered = true;
    } else {
      rouletteTriggered = (luck === 111);
    }
    if (rouletteTriggered) {
      u.roulettePending = true;
    }
    saveUsers();
    return sendJson(res, 200, { success: true, alreadyChecked: false, order, date: today, ecEarned, luck, rouletteTriggered });
  }

  // ============ 许愿池存储 ============
  // server/wishes.json  [{ id, username, text, status:'pending'|'approved'|'rejected', createdAt, decidedAt, decidedBy }]
  const WISH_FILE = path.join(DATA_DIR, 'wishes.json');
  let wishes = [];
  if (fs.existsSync(WISH_FILE)) {
    try { wishes = JSON.parse(fs.readFileSync(WISH_FILE, 'utf-8')); } catch (e) { wishes = []; }
  }
  function saveWishes() {
    if (wishes.length > 500) wishes = wishes.slice(-500);
    fs.writeFileSync(WISH_FILE, JSON.stringify(wishes, null, 2), 'utf-8');
  }

  // GET /api/roulette/status?username= - 查询当前用户是否可抽奖（打卡触发或管理员赠送次数）
  if (method === 'GET' && p === '/api/roulette/status') {
    const username = String(urlObj.searchParams.get('username') || '').trim();
    const u = authByUsername(username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const bonusSpins = (u.spinCreditDate === todayKey()) ? (u.spinCredits || 0) : 0;
    return sendJson(res, 200, { success: true, pending: !!u.roulettePending, bonusSpins });
  }

  // POST /api/roulette/spin {username} - 轮盘抽奖
  if (method === 'POST' && p === '/api/roulette/spin') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const username = String(body.username || '').trim();
    const u = authByUsername(username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const bonusBefore = (u.spinCreditDate === todayKey()) ? (u.spinCredits || 0) : 0;
    const useBonus = !u.roulettePending; // 无打卡触发时消耗管理员赠送次数
    if (!u.roulettePending && bonusBefore <= 0) return sendJson(res, 400, { success: false, error: '暂未触发抽奖条件' });
    if (u.disabled || u.role === 'banned') return sendJson(res, 403, { success: false, error: '封禁用户无法参与抽奖' });

    const slots = [
      { label: '谢谢参与', type: 'none' },
      { label: '+3EC', type: 'ec', value: 3 },
      { label: '许愿', type: 'wish' },
      { label: '谢谢参与', type: 'none' },
      { label: '+5EC', type: 'ec', value: 5 },
      { label: '+3EC', type: 'ec', value: 3 },
      { label: '许愿', type: 'wish' },
      { label: '谢谢参与', type: 'none' },
      { label: '+3EC', type: 'ec', value: 3 },
      { label: '+5EC', type: 'ec', value: 5 }
    ];

    const slotIndex = Math.floor(Math.random() * 10);
    const slot = slots[slotIndex];
    let ecDelta = 0, wishCreated = null;

    if (slot.type === 'ec') {
      ecDelta = slot.value;
      u.ec = (u.ec || 0) + ecDelta;
      recordEcFlow(u.username, ecDelta, '轮盘抽奖', 'system');
    } else if (slot.type === 'wish') {
      const id = Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000;
      const wish = { id, username: u.username, text: '轮盘许愿', status: 'pending', createdAt: new Date().toISOString(), decidedAt: null, decidedBy: null };
      wishes.push(wish);
      u.wishes = u.wishes || [];
      u.wishes.push({ id, text: '轮盘许愿', status: 'pending', createdAt: wish.createdAt, decidedAt: null, decidedBy: null });
      wishCreated = wish;
    }

    if (useBonus) {
      u.spinCredits = bonusBefore - 1;
      u.spinCreditDate = todayKey();
    } else {
      u.roulettePending = false;
    }
    saveUsers();
    saveWishes();

    return sendJson(res, 200, { success: true, slotIndex, label: slot.label, result: { ecDelta, wishCreated } });
  }

  // POST /api/chat/transfer {username, to, amount} - EC转账
  if (method === 'POST' && p === '/api/chat/transfer') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const username = String(body.username || '').trim();
    const to = String(body.to || '').trim();
    const amount = parseInt(body.amount, 10);

    const sender = authByUsername(username);
    if (!sender) return sendJson(res, 401, { success: false, error: '请先登录' });
    const receiver = authByUsername(to);
    if (!receiver) return sendJson(res, 400, { success: false, error: '接收用户不存在' });
    if (!Number.isInteger(amount) || amount <= 0) return sendJson(res, 400, { success: false, error: '转账金额必须为正整数' });
    if (sender.username === receiver.username) return sendJson(res, 400, { success: false, error: '不能给自己转账' });
    if ((sender.ec || 0) < amount) return sendJson(res, 400, { success: false, error: 'EC余额不足' });

    sender.ec -= amount;
    receiver.ec = (receiver.ec || 0) + amount;
    recordEcFlow(sender.username, -amount, '转账给 ' + to, 'system');
    recordEcFlow(receiver.username, amount, '来自 ' + sender.username + ' 的转账', 'system');
    saveUsers();

    return sendJson(res, 200, { success: true, from: sender.username, to: receiver.username, amount });
  }

  // ============ 论坛接口 ============
  // GET /api/forum/list?board=&q= - 帖子列表（新帖在前，board=all 或留空返回全部）
  if (method === 'GET' && p === '/api/forum/list') {
    const board = String(urlObj.searchParams.get('board') || '').trim();
    const q = String(urlObj.searchParams.get('q') || '').trim();
    let list = forumPosts.filter(pp => !board || board === 'all' || pp.board === board);
    if (q) list = list.filter(pp => ((pp.title || '') + (pp.content || '')).includes(q));
    list = list.slice().sort((a, b) => b.id - a.id);
    // 参与者公开信息（用于前端昵称/角色着色）
    const names = new Set();
    list.forEach(pp => { names.add(pp.author); (pp.replies || []).forEach(r => names.add(r.author)); });
    const usersMap = Array.from(names).map(name => {
      const u = users.find(x => x.username === name);
      return u ? { username: u.username, nickname: u.nickname, role: u.role || 'member', level: u.level || 1 } : { username: name, nickname: name, role: 'member', level: 1 };
    });
    return sendJson(res, 200, { success: true, total: list.length, boards: FORUM_BOARDS, posts: list, usersMap });
  }

  // POST /api/forum/create {username, board, title, content} - 发布帖子
  if (method === 'POST' && p === '/api/forum/create') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再发帖' });
    const board = String(body.board || '').trim();
    const title = String(body.title || '').trim();
    const content = String(body.content || '').trim();
    if (!FORUM_BOARDS.includes(board)) return sendJson(res, 400, { success: false, error: '请选择有效的板块' });
    if (!title) return sendJson(res, 400, { success: false, error: '标题不能为空' });
    if (title.length > 50) return sendJson(res, 400, { success: false, error: '标题最长50字' });
    if (!content) return sendJson(res, 400, { success: false, error: '正文不能为空' });
    if (content.length > 3000) return sendJson(res, 400, { success: false, error: '正文最长3000字' });

    const id = Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000;
    // 生成短 slug（base36 截取，用于独立域名 /p/{slug}）
    const slug = id.toString(36).slice(-6);
    const post = { id, slug, board, title, content, author: u.username, createdAt: new Date().toISOString(), likes: [], replies: [] };
    forumPosts.push(post);
    if (forumPosts.length > 200) forumPosts = forumPosts.slice(-200); // 只保留最近500帖
    saveForum();
    return sendJson(res, 200, { success: true, post });
  }

  // GET /api/forum/by-slug?slug= - 按 slug 查找帖子（含完整回复 + 参与者信息）
  if (method === 'GET' && p === '/api/forum/by-slug') {
    const slug = String(urlObj.searchParams.get('slug') || '').trim();
    if (!slug) return sendJson(res, 400, { success: false, error: '缺少 slug' });
    const post = forumPosts.find(pp => pp.slug === slug);
    if (!post) return sendJson(res, 404, { success: false, error: '文章不存在' });
    const names = new Set([post.author]);
    (post.replies || []).forEach(r => names.add(r.author));
    const usersMap = Array.from(names).map(name => {
      const u = users.find(x => x.username === name);
      return u ? { username: u.username, nickname: u.nickname, role: u.role || 'member', level: u.level || 1 } : { username: name, nickname: name, role: 'member', level: 1 };
    });
    return sendJson(res, 200, { success: true, post, usersMap });
  }

  // POST /api/forum/reply {username, postId, text} - 回复帖子
  if (method === 'POST' && p === '/api/forum/reply') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再回复' });
    const postId = parseInt(body.postId, 10);
    const post = forumPosts.find(x => x.id === postId);
    if (!post) return sendJson(res, 404, { success: false, error: '帖子不存在或已被删除' });
    const text = String(body.text || '').trim();
    if (!text) return sendJson(res, 400, { success: false, error: '回复内容不能为空' });
    if (text.length > 500) return sendJson(res, 400, { success: false, error: '回复最长500字' });
    post.replies.push({ author: u.username, text, time: new Date().toISOString() });
    saveForum();
    return sendJson(res, 200, { success: true, replies: post.replies });
  }

  // POST /api/forum/delete {username, postId} - 删除帖子（作者本人或管理员）
  if (method === 'POST' && p === '/api/forum/delete') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再删除帖子' });
    const postId = parseInt(body.postId, 10);
    const post = forumPosts.find(x => x.id === postId);
    if (!post) return sendJson(res, 404, { success: false, error: '帖子不存在或已被删除' });
    if (post.author !== u.username && !isAdmin(u)) {
      return sendJson(res, 403, { success: false, error: '只能删除自己的帖子' });
    }
    forumPosts = forumPosts.filter(x => x.id !== postId);
    logAdmin('delete_forum_post', u.username, post.author, post.title);
    saveForum();
    return sendJson(res, 200, { success: true, message: '帖子已删除' });
  }

  // POST /api/forum/like {username, postId} - 点赞（切换）
  if (method === 'POST' && p === '/api/forum/like') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再点赞' });
    const postId = parseInt(body.postId, 10);
    const post = forumPosts.find(x => x.id === postId);
    if (!post) return sendJson(res, 404, { success: false, error: '帖子不存在或已被删除' });
    post.likes = post.likes || [];
    const i = post.likes.indexOf(u.username);
    if (i >= 0) post.likes.splice(i, 1);
    else post.likes.push(u.username);
    saveForum();
    return sendJson(res, 200, { success: true, liked: i < 0, count: post.likes.length });
  }

  // ============ 接单平台接口（EC 悬赏） ============
  // POST /api/tasks/location {username, lat, lng, label} - 上报我的位置（约百米精度，仅用于距离计算）
  if (method === 'POST' && p === '/api/tasks/location') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const lat = parseFloat(body.lat), lng = parseFloat(body.lng);
    if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return sendJson(res, 400, { success: false, error: '经纬度不合法' });
    }
    // 保留3位小数 ≈ 110米精度，避免暴露精确位置
    u.location = { lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000 };
    u.locLabel = String(body.label || '').trim().slice(0, 30);
    u.locUpdatedAt = new Date().toISOString();
    saveUsers();
    return sendJson(res, 200, { success: true, location: u.location, locLabel: u.locLabel });
  }

  // 任务脱敏视图：附上发布人信息与可选距离
  function taskView(t, myLat, myLng, username) {
    const au = users.find(x => x.username === t.author) || {};
    const tu = t.taker ? (users.find(x => x.username === t.taker) || {}) : null;
    let distanceKm = null;
    if (myLat != null && myLng != null && t.loc && typeof t.loc.lat === 'number') {
      distanceKm = Math.round(haversineKm(myLat, myLng, t.loc.lat, t.loc.lng) * 10) / 10;
    }
    // 交付内容仅发布者/接单人/管理员可见；旁观者只看到"已提交交付"状态
    const viewer = username ? users.find(x => x.username === username) : null;
    const involved = !!viewer && !viewer.disabled && ((t.author === viewer.username) || (t.taker === viewer.username));
    const privileged = involved || (!!viewer && isAdmin(viewer));
    let delivery = null, lastRejection = null;
    const rounds = (t.deliverLog || []).length;
    if (privileged && t.delivery) {
      delivery = { note: t.delivery.note || '', files: t.delivery.files || [], at: t.delivery.at };
    }
    if (privileged) {
      const rej = (t.deliverLog || []).filter(e => e.result === 'rejected').pop();
      if (rej) lastRejection = { reason: rej.rejectReason || '', at: rej.rejectedAt || null };
    }
    return {
      id: t.id, type: t.type, typeLabel: TASK_TYPES[t.type] || '其他',
      title: t.title, desc: t.desc, reward: t.reward,
      author: t.author, authorNickname: au.nickname || t.author,
      authorRole: au.role || 'member', authorLevel: au.level || 1,
      locLabel: (t.loc && t.loc.label) || '', distanceKm,
      status: t.status, taker: t.taker || '',
      takerNickname: tu ? (tu.nickname || tu.username) : '',
      createdAt: t.createdAt, takenAt: t.takenAt || null,
      mine: !!username && (t.author === username),
      takenByMe: !!username && (t.taker === username),
      hasDelivery: !!t.delivery, deliverRounds: rounds + (t.status === 'delivered' ? 1 : 0),
      delivery, lastRejection
    };
  }

  // GET /api/tasks/nearby?username=&lat=&lng=&type=&sort= - 任务大厅（sort: distance|reward|time）
  if (method === 'GET' && p === '/api/tasks/nearby') {
    const q = urlObj.searchParams;
    const username = String(q.get('username') || '').trim();
    let myLat = parseFloat(q.get('lat')), myLng = parseFloat(q.get('lng'));
    if (!isFinite(myLat) || !isFinite(myLng)) { myLat = null; myLng = null; }
    const type = String(q.get('type') || '').trim();
    const sort = String(q.get('sort') || 'distance').trim();

    let list = tasks.filter(t => t.status === 'open' || t.status === 'taken' || t.status === 'delivered');
    if (type && TASK_TYPES[type]) list = list.filter(t => t.type === type);

    let views = list.map(t => taskView(t, myLat, myLng, username));
    if (sort === 'reward') views.sort((a, b) => b.reward - a.reward || b.id - a.id);
    else if (sort === 'distance') {
      views.sort((a, b) => {
        if (a.distanceKm == null && b.distanceKm == null) return b.id - a.id;
        if (a.distanceKm == null) return 1;
        if (b.distanceKm == null) return -1;
        return a.distanceKm - b.distanceKm || b.id - a.id;
      });
    } else views.sort((a, b) => b.id - a.id); // time

    return sendJson(res, 200, { success: true, total: views.length, types: TASK_TYPES, tasks: views });
  }

  // GET /api/tasks/mine?username= - 我发布的与我接取的任务
  if (method === 'GET' && p === '/api/tasks/mine') {
    const username = String(urlObj.searchParams.get('username') || '').trim();
    const u = authByUsername(username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const published = tasks.filter(t => t.author === username).sort((a, b) => b.id - a.id).map(t => taskView(t, null, null, username));
    const taken = tasks.filter(t => t.taker === username).sort((a, b) => b.id - a.id).map(t => taskView(t, null, null, username));
    return sendJson(res, 200, { success: true, published, taken });
  }

  // POST /api/tasks/create {username, type, title, desc, reward, lat, lng, label} - 发布悬赏任务（托管 EC）
  if (method === 'POST' && p === '/api/tasks/create') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再发布任务' });
    const type = String(body.type || '').trim();
    if (!TASK_TYPES[type]) return sendJson(res, 400, { success: false, error: '请选择任务类型' });
    const title = String(body.title || '').trim();
    const desc = String(body.desc || '').trim();
    const reward = parseInt(body.reward, 10);
    if (!title) return sendJson(res, 400, { success: false, error: '任务标题不能为空' });
    if (title.length > 50) return sendJson(res, 400, { success: false, error: '任务标题最长50字' });
    if (!desc) return sendJson(res, 400, { success: false, error: '任务描述不能为空' });
    if (desc.length > 500) return sendJson(res, 400, { success: false, error: '任务描述最长500字' });
    if (!Number.isInteger(reward) || reward < 1 || reward > 10000) return sendJson(res, 400, { success: false, error: '悬赏需为 1-10000 的整数 EC' });
    if ((u.ec || 0) < reward) return sendJson(res, 400, { success: false, error: `EC 余额不足（当前 ${u.ec || 0}）` });

    let loc = null;
    const lat = parseFloat(body.lat), lng = parseFloat(body.lng);
    if (isFinite(lat) && isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      loc = { lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000, label: String(body.label || '').trim().slice(0, 30) };
    }
    // 同名任务去重提示：同用户存在同名进行中任务则拒绝
    if (tasks.some(t => t.author === u.username && t.title === title && t.status !== 'done' && t.status !== 'cancelled')) {
      return sendJson(res, 400, { success: false, error: '你已有同名进行中的任务' });
    }

    const id = Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000;
    const task = { id, type, title, desc, reward, author: u.username, loc, status: 'open', taker: null, createdAt: new Date().toISOString(), takenAt: null, doneAt: null, cancelledAt: null };
    tasks.push(task);
    u.ec -= reward; // 托管悬赏
    recordEcFlow(u.username, -reward, '发布悬赏任务托管', 'system');
    saveTasks();
    saveUsers();
    return sendJson(res, 200, { success: true, task: taskView(task, null, null, u.username), ecLeft: u.ec });
  }

  // POST /api/tasks/accept {username, taskId} - 接单
  if (method === 'POST' && p === '/api/tasks/accept') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const t = tasks.find(x => x.id === parseInt(body.taskId, 10));
    if (!t || t.status === 'cancelled' || t.status === 'done') return sendJson(res, 404, { success: false, error: '任务不存在或已结束' });
    if (t.status !== 'open') return sendJson(res, 400, { success: false, error: '该任务已被他人接取' });
    if (t.author === u.username) return sendJson(res, 400, { success: false, error: '不能接自己发布的任务' });
    t.status = 'taken';
    t.taker = u.username;
    t.takenAt = new Date().toISOString();
    saveTasks();
    return sendJson(res, 200, { success: true, task: taskView(t, null, null, u.username) });
  }

  // POST /api/tasks/deliver {username, taskId, note, files:[{name,dataUrl}]} - 接单人提交交付（说明+附件），等待发布者审核
  if (method === 'POST' && p === '/api/tasks/deliver') {
    let body;
    try { body = JSON.parse(await readBody(req, 12e6)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误或附件过大' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const t = tasks.find(x => x.id === parseInt(body.taskId, 10));
    if (!t) return sendJson(res, 404, { success: false, error: '任务不存在' });
    if (t.taker !== u.username) return sendJson(res, 403, { success: false, error: '只有接单人可以交付' });
    if (t.status !== 'taken') return sendJson(res, 400, { success: false, error: '任务当前状态不可交付' });

    const note = String(body.note || '').trim();
    if (note.length > 2000) return sendJson(res, 400, { success: false, error: '交付说明最长2000字' });
    const rawFiles = Array.isArray(body.files) ? body.files.slice(0, 3) : [];
    if (!note && !rawFiles.length) return sendJson(res, 400, { success: false, error: '请填写交付说明或上传附件' });

    // 校验并保存附件到磁盘 server/uploads/<taskId>/
    const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
    if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);
    const taskDir = path.join(UPLOAD_DIR, String(t.id));
    if (!fs.existsSync(taskDir)) fs.mkdirSync(taskDir);

    const savedFiles = [];
    for (const f of rawFiles) {
      const name = String(f.name || '').trim();
      if (!deliverExtAllowed(name)) return sendJson(res, 400, { success: false, error: `附件 ${name || '(未命名)'} 类型不支持` });
      const m = /^data:([^;,]+);base64,(.+)$/.exec(String(f.dataUrl || ''));
      if (!m) return sendJson(res, 400, { success: false, error: `附件 ${name} 内容不合法` });
      let buf;
      try { buf = Buffer.from(m[2], 'base64'); } catch (e) { buf = null; }
      if (!buf || !buf.length) return sendJson(res, 400, { success: false, error: `附件 ${name} 解码失败` });
      if (buf.length > 2 * 1024 * 1024) return sendJson(res, 400, { success: false, error: `附件 ${name} 超过 2MB` });
      const fileId = crypto.randomBytes(8).toString('hex');
      fs.writeFileSync(path.join(taskDir, fileId), buf);
      savedFiles.push({ id: fileId, name: name.slice(0, 80), size: buf.length, mime: m[1].slice(0, 60) });
    }

    t.status = 'delivered';
    t.deliveredAt = new Date().toISOString();
    t.delivery = { note, files: savedFiles, at: t.deliveredAt };
    t.deliverLog = t.deliverLog || [];
    saveTasks();
    return sendJson(res, 200, { success: true, task: taskView(t, null, null, u.username) });
  }

  // POST /api/tasks/reject {username, taskId, reason} - 发布者打回返工，附审核意见
  if (method === 'POST' && p === '/api/tasks/reject') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const t = tasks.find(x => x.id === parseInt(body.taskId, 10));
    if (!t) return sendJson(res, 404, { success: false, error: '任务不存在' });
    if (t.author !== u.username) return sendJson(res, 403, { success: false, error: '只有发布者可以打回' });
    if (t.status !== 'delivered') return sendJson(res, 400, { success: false, error: '当前没有待审核的交付' });
    const reason = String(body.reason || '').trim();
    if (!reason) return sendJson(res, 400, { success: false, error: '请填写打回原因' });
    if (reason.length > 200) return sendJson(res, 400, { success: false, error: '打回原因最长200字' });

    if (t.delivery) {
      t.deliverLog.push(Object.assign({}, t.delivery, { result: 'rejected', rejectReason: reason, rejectedAt: new Date().toISOString() }));
    }
    t.delivery = null;
    t.status = 'taken'; // 打回给接单人返工
    saveTasks();
    return sendJson(res, 200, { success: true, task: taskView(t, null, null, u.username) });
  }

  // POST /api/tasks/confirm {username, taskId} - 发布者审核通过，托管 EC 转给接单人
  if (method === 'POST' && p === '/api/tasks/confirm') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const t = tasks.find(x => x.id === parseInt(body.taskId, 10));
    if (!t) return sendJson(res, 404, { success: false, error: '任务不存在' });
    if (t.author !== u.username) return sendJson(res, 403, { success: false, error: '只有发布者可以验收' });
    if (t.status !== 'delivered') return sendJson(res, 400, { success: false, error: '接单人尚未提交交付物，无法验收' });

    if (t.delivery) {
      t.deliverLog.push(Object.assign({}, t.delivery, { result: 'approved', approvedAt: new Date().toISOString() }));
    }
    t.status = 'done';
    t.doneAt = new Date().toISOString();
    t.delivery = null;
    const takerUser = users.find(x => x.username === t.taker);
    if (takerUser) { takerUser.ec = (takerUser.ec || 0) + t.reward; recordEcFlow(takerUser.username, t.reward, '任务完成结算', 'system'); }
    saveTasks();
    saveUsers();
    return sendJson(res, 200, { success: true, task: taskView(t, null, null, u.username) });
  }

  // GET /api/tasks/file/:taskId/:fileId?username= - 查看/下载交付附件（仅发布者、接单人、管理员）
  const fileMatch = p.match(/^\/api\/tasks\/file\/(\d+)\/([a-f0-9]+)$/);
  if (method === 'GET' && fileMatch) {
    const t = tasks.find(x => x.id === parseInt(fileMatch[1], 10));
    if (!t) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('任务不存在'); return; }
    const uname = String(urlObj.searchParams.get('username') || '').trim();
    const vu = users.find(x => x.username === uname);
    const allowed = !!vu && !vu.disabled && ((t.author === vu.username) || (t.taker === vu.username) || isAdmin(vu));
    if (!allowed) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('无权限查看该附件'); return; }
    const allFiles = [].concat(t.delivery ? t.delivery.files : [], (t.deliverLog || []).flatMap(e => e.files || []));
    const meta = allFiles.find(f => f && f.id === fileMatch[2]);
    if (!meta) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('附件不存在'); return; }
    const fp = path.join(DATA_DIR, 'uploads', String(t.id), meta.id);
    if (!fs.existsSync(fp)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('附件文件缺失'); return; }
    res.writeHead(200, {
      'Content-Type': meta.mime || 'application/octet-stream',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(meta.name)}`,
      'Cache-Control': 'private, no-store'
    });
    fs.createReadStream(fp).pipe(res);
    return;
  }

  // POST /api/tasks/cancel {username, taskId} - 发布者取消（退回托管 EC）
  if (method === 'POST' && p === '/api/tasks/cancel') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const t = tasks.find(x => x.id === parseInt(body.taskId, 10));
    if (!t) return sendJson(res, 404, { success: false, error: '任务不存在' });
    if (t.author !== u.username) return sendJson(res, 403, { success: false, error: '只有发布者可以取消' });
    if (t.status === 'done') return sendJson(res, 400, { success: false, error: '已完成任务不可取消' });
    if (t.status === 'cancelled') return sendJson(res, 400, { success: false, error: '任务已取消' });
    t.status = 'cancelled';
    t.cancelledAt = new Date().toISOString();
    u.ec = (u.ec || 0) + t.reward; // 退回托管赏金
    recordEcFlow(u.username, t.reward, '任务取消退回', 'system');
    saveTasks();
    saveUsers();
    return sendJson(res, 200, { success: true, task: taskView(t, null, null, u.username), ecLeft: u.ec });
  }

  // POST /api/wishes {username, text} - 创建许愿
  if (method === 'POST' && p === '/api/wishes') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const username = String(body.username || '').trim();
    const u = authByUsername(username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    const text = String(body.text || '').trim();
    if (!text) return sendJson(res, 400, { success: false, error: '许愿内容不能为空' });

    const id = Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000;
    const wish = { id, username: u.username, text, status: 'pending', createdAt: new Date().toISOString(), decidedAt: null, decidedBy: null };
    wishes.push(wish);
    u.wishes = u.wishes || [];
    u.wishes.push({ id, text, status: 'pending', createdAt: wish.createdAt, decidedAt: null, decidedBy: null });
    saveWishes();
    saveUsers();

    return sendJson(res, 200, { success: true, wish });
  }

  // POST /api/users/avatar {username, avatar} - 设置头像（base64 dataURL 或清空）
  if (method === 'POST' && p === '/api/users/avatar') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const username = String(body.username || '').trim();
    const u = authByUsername(username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    let avatar = String(body.avatar || '').trim();
    // 只允许 dataURL 图片或空字符串；限制长度避免撑爆数据文件
    if (avatar && !/^data:image\/(png|jpe?g|gif|webp);base64,/.test(avatar)) {
      return sendJson(res, 400, { success: false, error: '头像格式不支持' });
    }
    if (avatar.length > 300000) { // 约 220KB
      return sendJson(res, 400, { success: false, error: '头像图片过大' });
    }
    u.avatar = avatar;
    saveUsers();
    return sendJson(res, 200, { success: true, user: publicUser(u) });
  }

  // ============ 学习中心（资料上传 + 洛谷题库代理 + 在线评测） ============
  // 资料存储：server/materials.json
  // [ { id, kind:'file'|'note', category:'resource'|'exam'|'homework'|'study',
  //     title, desc, filename, mime, size, dataBase64, content,
  //     uploader, createdAt, downloads } ]
  const MATERIALS_FILE = path.join(DATA_DIR, 'materials.json');
  let materials = [];
  if (fs.existsSync(MATERIALS_FILE)) {
    try { materials = JSON.parse(fs.readFileSync(MATERIALS_FILE, 'utf-8')); } catch (e) { materials = []; }
  }
  function saveMaterials() {
    if (materials.length > 200) materials = materials.slice(-200);
    fs.writeFileSync(MATERIALS_FILE, JSON.stringify(materials, null, 2), 'utf-8');
  }
  function materialView(m) {
    return {
      id: m.id, kind: m.kind, category: m.category, title: m.title, desc: m.desc || '',
      filename: m.filename || '', mime: m.mime || '', size: m.size || 0,
      uploader: m.uploader, createdAt: m.createdAt, downloads: m.downloads || 0
    };
  }

  // 内置题库（洛谷精选，测试点由参考程序实跑生成）
  // 按需加载并缓存，避免 200KB JSON 常驻内存
  const BUILTIN_PROBLEMS_FILE = path.join(DATA_DIR, 'problems.json');
  let builtinProblems = null;
  function getBuiltinProblems() {
    if (builtinProblems) return builtinProblems;
    try { builtinProblems = JSON.parse(fs.readFileSync(BUILTIN_PROBLEMS_FILE, 'utf-8')); }
    catch (e) { builtinProblems = []; }
    return builtinProblems;
  }

  // GET /api/learn/materials?category= - 资料列表（不含文件内容）
  if (method === 'GET' && p === '/api/learn/materials') {
    const category = String(urlObj.searchParams.get('category') || '').trim();
    const list = materials.filter(m => !category || m.category === category)
      .sort((a, b) => b.id - a.id)
      .map(materialView);
    return sendJson(res, 200, { success: true, total: list.length, materials: list });
  }

  // POST /api/learn/materials - 上传资料（文件）或发布笔记（纯文本）；每次 +15 活跃积分
  if (method === 'POST' && p === '/api/learn/materials') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再上传' });
    const kind = body.kind === 'note' ? 'note' : 'file';
    const category = ['resource', 'exam', 'homework', 'study'].includes(body.category) ? body.category : 'resource';
    const title = String(body.title || '').trim();
    const desc = String(body.desc || '').trim();
    if (!title) return sendJson(res, 400, { success: false, error: '标题不能为空' });
    if (title.length > 80) return sendJson(res, 400, { success: false, error: '标题最长80字' });
    if (desc.length > 500) return sendJson(res, 400, { success: false, error: '简介最长500字' });

    const m = {
      id: Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000,
      kind, category, title, desc,
      uploader: u.username, createdAt: new Date().toISOString(), downloads: 0
    };
    if (kind === 'note') {
      const content = String(body.content || '').trim();
      if (!content) return sendJson(res, 400, { success: false, error: '笔记内容不能为空' });
      if (content.length > 30000) return sendJson(res, 400, { success: false, error: '笔记内容过长（上限3万字符）' });
      m.content = content;
    } else {
      const dataBase64 = String(body.dataBase64 || '');
      const filename = String(body.filename || '').trim().slice(0, 120);
      const mime = String(body.mime || 'application/octet-stream').slice(0, 120);
      if (!dataBase64 || !filename) return sendJson(res, 400, { success: false, error: '请选择要上传的文件' });
      if (!/^data:[\w./+-]+;base64,[A-Za-z0-9+/=]+$/.test(dataBase64)) return sendJson(res, 400, { success: false, error: '文件格式不支持' });
      if (dataBase64.length > 8000000) return sendJson(res, 400, { success: false, error: '文件过大（上限约 6MB）' });
      m.filename = filename;
      m.mime = mime;
      m.size = Math.floor(dataBase64.length * 0.75);
      m.dataBase64 = dataBase64;
    }

    materials.push(m);
    if (materials.length > 200) materials = materials.slice(-200);
    saveMaterials();

    // 经验奖励：上传数 +1 → 活跃积分 +15 → 可能升级
    u.uploads = (u.uploads || 0) + 1;
    recalcLevel(u);
    saveUsers();

    return sendJson(res, 200, { success: true, material: materialView(m), user: publicUser(u), expGained: 15 });
  }

  // GET /api/learn/materials/:id/file - 下载资料文件
  const matFileMatch = method === 'GET' && /^\/api\/learn\/materials\/(\d+)\/file$/.exec(p);
  if (matFileMatch) {
    const m = materials.find(x => x.id === parseInt(matFileMatch[1], 10));
    if (!m || m.kind !== 'file') return sendJson(res, 404, { success: false, error: '资料不存在' });
    const base64 = m.dataBase64.split(',')[1] || '';
    const buf = Buffer.from(base64, 'base64');
    m.downloads = (m.downloads || 0) + 1;
    saveMaterials();
    res.writeHead(200, {
      'Content-Type': m.mime || 'application/octet-stream',
      'Content-Length': buf.length,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(m.filename || 'file')}`
    });
    return res.end(buf);
  }

  // GET /api/learn/note/:id - 获取笔记正文
  const noteMatch = method === 'GET' && /^\/api\/learn\/note\/(\d+)$/.exec(p);
  if (noteMatch) {
    const m = materials.find(x => x.id === parseInt(noteMatch[1], 10));
    if (!m || m.kind !== 'note') return sendJson(res, 404, { success: false, error: '笔记不存在' });
    return sendJson(res, 200, { success: true, note: { id: m.id, title: m.title, content: m.content || '', uploader: m.uploader, createdAt: m.createdAt } });
  }

  // ---------- 洛谷题库代理 ----------
  // 说明：洛谷未开放公开 API，此处解析页面内嵌的 lentille-context JSON。
  // 任何失败（限流/改版/无网络）都自动回退到内置题库，保证可用性。
  const LUOGU_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
  const luoguCache = new Map(); // key -> { at, value }
  const LUOGU_CACHE_MAX = 200;
  function cacheGet(key, ttlMs) {
    const hit = luoguCache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    return null;
  }
  function cacheSet(key, value) {
    // 缓存容量封顶，超出时丢弃最旧条目，避免内存无限增长
    if (luoguCache.size >= LUOGU_CACHE_MAX) {
      const oldest = luoguCache.keys().next().value;
      if (oldest !== undefined) luoguCache.delete(oldest);
    }
    luoguCache.set(key, { at: Date.now(), value });
  }
  function httpsGet(urlStr, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      const req = https.get(urlStr, { headers: { 'User-Agent': LUOGU_UA, 'Accept': '*/*' } }, res => {
        if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
        let data = '';
        res.setEncoding('utf-8');
        res.on('data', c => { data += c; if (data.length > 4 * 1024 * 1024) req.destroy(new Error('响应过大')); });
        res.on('end', () => resolve(data));
      });
      req.setTimeout(timeoutMs, () => req.destroy(new Error('请求超时')));
      req.on('error', reject);
    });
  }
  function extractLentille(html) {
    const marker = 'id="lentille-context"';
    const s = html.indexOf(marker);
    if (s < 0) throw new Error('页面结构已变更');
    const start = html.indexOf('>', s) + 1;
    const end = html.indexOf('</script>', start);
    if (end < 0) throw new Error('页面结构已变更');
    return JSON.parse(html.slice(start, end));
  }
  const DIFF_NAMES = { 0: '暂无评定', 1: '入门', 2: '普及-', 3: '普及/提高−', 4: '普及+/提高', 5: '提高+/省选−', 6: '省选/NOI−', 7: 'NOI/NOI+' };

  // GET /api/learn/problems?page=&keyword= - 题目列表（洛谷实时，失败回退内置）
  if (method === 'GET' && p === '/api/learn/problems') {
    const page = Math.max(1, parseInt(urlObj.searchParams.get('page') || '1', 10) || 1);
    const keyword = String(urlObj.searchParams.get('keyword') || '').trim();
    const cacheKey = `list:${page}:${keyword}`;
    const cached = cacheGet(cacheKey, 10 * 60 * 1000);
    if (cached) return sendJson(res, 200, cached);
    try {
      const html = await httpsGet(`https://www.luogu.com.cn/problem/list?_contentOnly=1&page=${page}&keyword=${encodeURIComponent(keyword)}&type=P`);
      const o = extractLentille(html);
      const result = (((o.data || {}).problems || {}).result || []).map(x => ({
        pid: x.pid, title: x.name || '', difficulty: x.difficulty || 0,
        difficultyName: DIFF_NAMES[x.difficulty] || '暂无评定',
        totalAccepted: x.totalAccepted || 0, totalSubmit: x.totalSubmit || 0
      }));
      if (!result.length) throw new Error('列表为空');
      const value = { success: true, source: 'luogu', page, problems: result };
      cacheSet(cacheKey, value);
      return sendJson(res, 200, value);
    } catch (e) {
      const kw = keyword.toLowerCase();
      const list = getBuiltinProblems().filter(b =>
        !kw || b.pid.toLowerCase().includes(kw) || b.title.toLowerCase().includes(kw) ||
        (b.tags || []).some(tg => tg.toLowerCase().includes(kw))
      ).map(b => ({
        pid: b.pid, title: b.title, difficulty: b.difficulty,
        difficultyName: DIFF_NAMES[b.difficulty] || '暂无评定',
        totalAccepted: 0, totalSubmit: 0
      }));
      return sendJson(res, 200, { success: true, source: 'builtin', page: 1, problems: list });
    }
  }

  // GET /api/learn/problem/:pid - 题目详情（含样例；洛谷实时，失败回退内置）
  const probDetailMatch = method === 'GET' && /^\/api\/learn\/problem\/([PBKCU]\d{4})$/i.exec(p);
  if (probDetailMatch) {
    const pid = probDetailMatch[1].toUpperCase();
    const cached = cacheGet(`detail:${pid}`, 30 * 60 * 1000);
    if (cached) return sendJson(res, 200, cached);
    try {
      const html = await httpsGet(`https://www.luogu.com.cn/problem/${pid}?_contentOnly=1`);
      const o = extractLentille(html);
      const pr = o.data.problem;
      const content = pr.content || {};
      // samples 兼容两种形态：[{input,output}] 或 [[input,output]]
      const rawSamples = Array.isArray(pr.samples) ? pr.samples : [];
      const samples = rawSamples.map(s => Array.isArray(s)
        ? { input: String(s[0] || ''), output: String(s[1] || '') }
        : { input: String((s && s.input) != null ? s.input : ''), output: String((s && s.output) != null ? s.output : '') }
      ).filter(s => s.input !== '' || s.output !== '');
      const builtin = getBuiltinProblems().find(b => b.pid === pid);
      const value = {
        success: true, source: 'luogu', pid, title: pr.name || pid,
        difficulty: pr.difficulty || 0, difficultyName: DIFF_NAMES[pr.difficulty] || '暂无评定',
        background: content.background || '',
        description: content.description || '',
        inputFormat: content.formatI || content.inputFormat || '',
        outputFormat: content.formatO || content.outputFormat || '',
        hint: content.hint || '',
        samples, tests: samples.map(s => ({ input: s.input, output: s.output })),
        builtinTests: builtin ? builtin.tests : [],
        visibleSamples: builtin ? builtin.visibleSamples : samples.length
      };
      cacheSet(`detail:${pid}`, value);
      return sendJson(res, 200, value);
    } catch (e) {
      const builtin = getBuiltinProblems().find(b => b.pid === pid);
      if (!builtin) return sendJson(res, 404, { success: false, error: '题目获取失败且不在内置题库中（洛谷可能限流，请稍后重试）' });
      const value = {
        success: true, source: 'builtin', pid, title: builtin.title,
        difficulty: builtin.difficulty, difficultyName: DIFF_NAMES[builtin.difficulty] || '暂无评定',
        background: '', description: builtin.content.description,
        inputFormat: builtin.content.inputFormat, outputFormat: builtin.content.outputFormat,
        hint: '', samples: builtin.tests.slice(0, builtin.visibleSamples).map(t => ({ input: t.input, output: t.output })),
        tests: builtin.tests, builtinTests: builtin.tests, visibleSamples: builtin.visibleSamples
      };
      return sendJson(res, 200, value);
    }
  }

  // ---------- 在线评测（云端沙箱编译运行：服务器无需本地 gcc） ----------
  // 编译执行由 wandbox.org 公共沙箱完成；本服务仅作转发与判定。
  const LANGUAGES = {
    cpp: { name: 'C++17 (GCC 13)', compiler: 'gcc-13.2.0', options: 'warning,gnu++17' },
    c: { name: 'C11 (GCC 13)', compiler: 'gcc-13.2.0-c', options: 'warning,gnu11' },
    python: { name: 'Python 3.12', compiler: 'cpython-3.12.7', options: '' },
    javascript: { name: 'JavaScript (Node 20)', compiler: 'nodejs-20.17.0', options: '' }
  };
  const ojRate = new Map(); // username -> [timestamps]
  function ojAllowed(username) {
    const now = Date.now();
    const arr = (ojRate.get(username) || []).filter(t => now - t < 60 * 1000);
    if (arr.length >= 12) return false;
    arr.push(now);
    ojRate.set(username, arr);
    // 用户数封顶，淘汰 5 分钟无活动的条目
    if (ojRate.size > 500) {
      for (const [k, v] of ojRate) {
        if (!v.length || now - v[v.length - 1] > 5 * 60 * 1000) ojRate.delete(k);
      }
    }
    return true;
  }
  function sandboxRun(compiler, options, code, stdin) {
    return new Promise(resolve => {
      const payload = JSON.stringify({ code, stdin, compiler, options, save: false });
      let settled = false, timedOut = false;
      const finish = r => { if (!settled) { settled = true; clearTimeout(timer); resolve(r); } };
      const req = https.request({
        hostname: 'api.wandbox.org', path: '/api/compile.ndjson', method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
      }, resp => {
        let raw = '';
        resp.setEncoding('utf-8');
        resp.on('data', d => raw += d);
        resp.on('end', () => {
          const out = { stdout: '', compileErr: '', exitCode: null, signal: null, timedOut: false };
          for (const line of raw.split('\n')) {
            if (!line.trim()) continue;
            try {
              const ev = JSON.parse(line);
              if (ev.type === 'StdOut') out.stdout += ev.data;
              else if (ev.type === 'CompilerMessageE') out.compileErr += ev.data;
              else if (ev.type === 'ExitCode') out.exitCode = Number(ev.data);
              else if (ev.type === 'Signal') out.signal = ev.data;
            } catch (e) {}
          }
          out.timedOut = timedOut;
          finish(out);
        });
      });
      const timer = setTimeout(() => { timedOut = true; req.destroy(); finish({ stdout: '', compileErr: '', exitCode: null, signal: 'SIGKILL', timedOut: true }); }, 15000);
      req.on('error', () => finish({ stdout: '', compileErr: '', exitCode: null, signal: 'NETERR', timedOut: timedOut }));
      req.write(payload);
      req.end();
    });
  }
  function normalizeOut(s) {
    return String(s || '').replace(/\r/g, '').split('\n').map(l => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');
  }

  // POST /api/oj/run {username, language, code, tests:[{input,output}]} - 逐测试点评测
  if (method === 'POST' && p === '/api/oj/run') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录后再提交评测' });
    if (!ojAllowed(u.username)) return sendJson(res, 429, { success: false, error: '评测太频繁，请稍后再试（每分钟最多12次）' });
    const lang = LANGUAGES[String(body.language || '').toLowerCase()];
    if (!lang) return sendJson(res, 400, { success: false, error: '不支持的语言' });
    const code = String(body.code || '');
    if (!code.trim()) return sendJson(res, 400, { success: false, error: '代码不能为空' });
    if (code.length > 100000) return sendJson(res, 400, { success: false, error: '代码过长（上限100KB）' });
    let tests = Array.isArray(body.tests) ? body.tests : [];
    tests = tests.slice(0, 6).map(t => ({ input: String((t && t.input) != null ? t.input : '').slice(0, 100000), output: String((t && t.output) != null ? t.output : '') }));
    if (!tests.length) return sendJson(res, 400, { success: false, error: '没有可用的测试点' });

    const results = [];
    for (const t of tests) {
      const startedAt = Date.now();
      const r = await sandboxRun(lang.compiler, lang.options, code, t.input);
      const timeMs = Date.now() - startedAt;
      let verdict = 'AC';
      if (r.compileErr && !r.stdout && r.exitCode !== 0) verdict = 'CE';
      else if (r.timedOut || r.signal === 'SIGKILL') verdict = 'TLE';
      else if (r.signal === 'NETERR') verdict = 'SE';
      else if (r.exitCode !== 0 || r.signal) verdict = 'RE';
      else if (normalizeOut(r.stdout) !== normalizeOut(t.output)) verdict = 'WA';
      results.push({
        verdict, timeMs,
        input: t.input.slice(0, 2000),
        expected: t.output.slice(0, 2000),
        output: String(r.stdout || '').slice(0, 2000),
        message: verdict === 'CE' ? r.compileErr.slice(0, 3000) :
                 verdict === 'RE' ? ('程序异常退出' + (r.signal ? ` (${r.signal})` : ` (退出码 ${r.exitCode})`)) : ''
      });
      if (verdict === 'CE') break; // 编译错误无需继续
    }
    const acCount = results.filter(r => r.verdict === 'AC').length;
    return sendJson(res, 200, {
      success: true,
      results,
      summary: { ac: acCount, total: results.length, allAc: acCount === results.length }
    });
  }

  // ============ 管理员接口（需 X-Admin-Token） ============
  if (method === 'POST' && p === '/api/admin/login') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const account = String(body.account || '').trim();
    const password = String(body.password || '');
    if (!account || !password) return sendJson(res, 400, { success: false, error: '账号和密码不能为空' });

    const u = users.find(x => x.username === account || x.uid === account);
    if (!u) return sendJson(res, 401, { success: false, error: '账号或密码错误' });
    if (u.passHash !== hashPassword(password, u.salt)) return sendJson(res, 401, { success: false, error: '账号或密码错误' });
    if (!isAdmin(u)) return sendJson(res, 403, { success: false, error: '该账号不是管理员' });

    const token = createAdminSession(u.username);
    return sendJson(res, 200, { success: true, token, user: publicUser(u) });
  }

  // POST /api/admin/logout - 退出管理员会话
  if (method === 'POST' && p === '/api/admin/logout') {
    const token = req.headers['x-admin-token'];
    if (token) adminSessions.delete(token);
    return sendJson(res, 200, { success: true });
  }

  // ==================== AI 代理接口（公开，无需管理员权限） ====================
  const AI_API_KEY = '20252a487bf4433dae034e4607626ff6.IZtAmpkRKydep2YR';
  const AI_BASE = 'https://open.bigmodel.cn/api/paas/v4';

  function proxyAI(path, method, body, callback) {
    const url = new URL(AI_BASE + path);
    const options = {
      hostname: url.hostname,
      port: 443,
      path: url.pathname + url.search,
      method: method,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + AI_API_KEY
      }
    };
    const mod = url.protocol === 'https:' ? require('https') : require('http');
    const proxyReq = mod.request(options, (proxyRes) => {
      let data = '';
      proxyRes.on('data', chunk => data += chunk);
      proxyRes.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          callback(null, proxyRes.statusCode, parsed);
        } catch {
          callback(null, proxyRes.statusCode, data);
        }
      });
    });
    proxyReq.on('error', (e) => callback(e));
    if (body) proxyReq.write(JSON.stringify(body));
    proxyReq.end();
  }

  // POST /api/ai/chat - 对话
  if (method === 'POST' && p === '/api/ai/chat') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { messages, temperature } = JSON.parse(body);
        proxyAI('/chat/completions', 'POST', {
          model: 'GLM-4-Flash',
          messages,
          temperature: temperature || 0.7
        }, (err, status, data) => {
          if (err) return sendJson(res, 502, { success: false, error: 'AI 服务连接失败', detail: err.message });
          sendJson(res, status, data);
        });
      } catch (e) { sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    });
    return;
  }

  // POST /api/ai/chat/stream - 流式对话（SSE）
  if (method === 'POST' && p === '/api/ai/chat/stream') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { messages, temperature, deep_thinking, enable_search } = JSON.parse(body);
        const aiBody = { model: 'GLM-4-Flash', messages, temperature: temperature || 0.7, stream: true };
        if (deep_thinking) aiBody.deep_thinking = true;
        if (enable_search) aiBody.enable_search = true;

        const url = new URL(AI_BASE + '/chat/completions');
        const options = {
          hostname: url.hostname, port: 443, path: url.pathname + url.search,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + AI_API_KEY
          }
        };
        const mod = require('https');
        const proxyReq = mod.request(options, (proxyRes) => {
          res.writeHead(proxyRes.statusCode || 200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*'
          });
          proxyRes.on('data', (chunk) => { res.write(chunk); });
          proxyRes.on('end', () => { res.end(); });
          proxyRes.on('error', (e) => { try { res.end(); } catch {} });
        });
        proxyReq.on('error', (e) => {
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'AI 服务连接失败', detail: e.message }));
          } else { try { res.end(); } catch {} }
        });
        proxyReq.write(JSON.stringify(aiBody));
        proxyReq.end();
      } catch (e) {
        sendJson(res, 400, { success: false, error: '请求格式错误' });
      }
    });
    return;
  }

  // POST /api/ai/image - 图片生成
  if (method === 'POST' && p === '/api/ai/image') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { prompt, size } = JSON.parse(body);
        proxyAI('/images/generations', 'POST', {
          model: 'CogView-3-Flash',
          prompt,
          size: size || '1024x1024'
        }, (err, status, data) => {
          if (err) return sendJson(res, 502, { success: false, error: 'AI 服务连接失败', detail: err.message });
          sendJson(res, status, data);
        });
      } catch (e) { sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    });
    return;
  }

  // POST /api/ai/video - 视频生成（提交）
  if (method === 'POST' && p === '/api/ai/video') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { prompt } = JSON.parse(body);
        proxyAI('/videos/generations', 'POST', {
          model: 'CogVideoX-Flash',
          prompt
        }, (err, status, data) => {
          if (err) return sendJson(res, 502, { success: false, error: 'AI 服务连接失败', detail: err.message });
          sendJson(res, status, data);
        });
      } catch (e) { sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    });
    return;
  }

  // GET /api/ai/status - 检查 AI 服务状态
  if (method === 'GET' && p === '/api/ai/status') {
    return sendJson(res, 200, { success: true, configured: true, models: ['GLM-4-Flash', 'CogView-3-Flash', 'CogVideoX-Flash'] });
  }

  // GET /api/ai/video/:taskId - 视频查询
  const videoQueryMatch = p.match(/^\/api\/ai\/video\/([^/]+)$/);
  if (method === 'GET' && videoQueryMatch) {
    const taskId = decodeURIComponent(videoQueryMatch[1]);
    proxyAI('/async-result/' + taskId, 'GET', null, (err, status, data) => {
      if (err) return sendJson(res, 502, { success: false, error: 'AI 服务连接失败', detail: err.message });
      sendJson(res, status, data);
    });
    return;
  }

  // ============ 自定义接口（公开调用） ============
  const CUSTOM_API_FILE = path.join(DATA_DIR, 'custom-apis.json');
  let customApis = [];
  if (fs.existsSync(CUSTOM_API_FILE)) {
    try { customApis = JSON.parse(fs.readFileSync(CUSTOM_API_FILE, 'utf-8')) || []; } catch (e) { customApis = []; }
  }
  function saveCustomApis() { fs.writeFileSync(CUSTOM_API_FILE, JSON.stringify(customApis, null, 2), 'utf-8'); }
  if (p.startsWith('/api/custom/')) {
    const slug = p.slice('/api/custom/'.length);
    const api = customApis.find(a => a.slug === slug);
    if (!api) return sendJson(res, 404, { success: false, error: '接口不存在' });
    return sendJson(res, 200, Object.assign({ success: true, api: api.name }, api.response || {}));
  }
  // 以下接口需要管理员权限（二选一）：
  //  1) 传统 X-Admin-Token（管理员会话）
  //  2) X-Admin-User: <username> —— 登录态管理员用户（免二次登录）
  const authToken = req.headers['x-admin-token'];
  const session = checkAdminToken(authToken);
  if (!session) {
    const adminUser = String(req.headers['x-admin-user'] || '').trim();
    const au = adminUser ? users.find(x => x.username === adminUser && !x.disabled) : null;
    if (!au || !isAdmin(au)) {
      return sendJson(res, 401, { success: false, error: '需要管理员权限' });
    }
  }

  // ============ 网页接口（管理员） ============
  // 内置接口清单（供「网页接口」页面展示）
  const API_CATALOG = [
    { group: '用户', method: 'GET', path: '/api/users', desc: '用户列表（基础信息）' },
    { group: '用户', method: 'POST', path: '/api/users/register', desc: '注册账号' },
    { group: '用户', method: 'POST', path: '/api/users/login', desc: '登录' },
    { group: '用户', method: 'GET', path: '/api/avatar/:username', desc: '获取用户头像图片' },
    { group: '用户', method: 'GET', path: '/api/checkin/status', desc: '签到状态查询' },
    { group: '用户', method: 'POST', path: '/api/checkin', desc: '每日签到' },
    { group: '用户', method: 'GET', path: '/api/roulette/status', desc: '抽奖状态' },
    { group: '用户', method: 'POST', path: '/api/roulette/spin', desc: '执行抽奖' },
    { group: '聊天', method: 'GET', path: '/api/chat/messages', desc: '拉取消息列表' },
    { group: '聊天', method: 'POST', path: '/api/chat/send', desc: '发送消息' },
    { group: '聊天', method: 'POST', path: '/api/chat/recall', desc: '撤回自己 5 分钟内的消息' },
    { group: '聊天', method: 'POST', path: '/api/chat/upload-image', desc: '上传聊天图片' },
    { group: '市场', method: 'GET', path: '/api/market', desc: '服务 / 集团 / 预约' },
    { group: '市场', method: 'POST', path: '/api/market/services', desc: '发布服务' },
    { group: '市场', method: 'POST', path: '/api/market/services/delete', desc: '管理员删除服务' },
    { group: '市场', method: 'POST', path: '/api/market/groups', desc: '创建集团' },
    { group: '市场', method: 'POST', path: '/api/market/groups/update', desc: '修改集团信息' },
    { group: '市场', method: 'POST', path: '/api/market/groups/template', desc: '设置集团任务模板' },
    { group: '市场', method: 'POST', path: '/api/market/groups/lead', desc: '更换集团主导人' },
    { group: '市场', method: 'POST', path: '/api/market/groups/assign', desc: '服务归组 / 换主导人' },
    { group: '市场', method: 'POST', path: '/api/market/book', desc: '预约服务' },
    { group: '市场', method: 'POST', path: '/api/market/cancel', desc: '取消预约并退款' },
    { group: '市场', method: 'POST', path: '/api/market/finish', desc: '服务方标记完成' },
    { group: '画廊', method: 'GET', path: '/api/shop', desc: '商品 / 我的订单 / 道具' },
    { group: '画廊', method: 'POST', path: '/api/shop/goods', desc: '上架商品' },
    { group: '画廊', method: 'POST', path: '/api/shop/buy', desc: '购买商品（可多件）' },
    { group: '画廊', method: 'POST', path: '/api/shop/goods/delete', desc: '管理员删除商品' },
    { group: '画廊', method: 'POST', path: '/api/shop/orders/deliver', desc: '卖家标记发货' },
    { group: '画廊', method: 'POST', path: '/api/shop/orders/cancel', desc: '取消商品订单并退款' },
    { group: '订单', method: 'GET', path: '/api/orders', desc: '订单聚合（服务 / 商品 / 道具）' },
    { group: '论坛', method: 'GET', path: '/api/forum/posts', desc: '帖子列表' },
    { group: '论坛', method: 'POST', path: '/api/forum/posts', desc: '发帖' },
    { group: '管理', method: 'GET', path: '/api/admin/users', desc: '用户列表' },
    { group: '管理', method: 'GET', path: '/api/admin/stats', desc: '流量与活跃统计' },
    { group: '管理', method: 'GET', path: '/api/admin/tasks', desc: '任务列表' },
    { group: '管理', method: 'GET', path: '/api/admin/system', desc: '系统状态' },
    { group: '管理', method: 'GET', path: '/api/admin/apis', desc: '接口清单（内置 + 自定义）' },
    { group: '管理', method: 'POST', path: '/api/admin/apis', desc: '创建自定义接口' },
    { group: '管理', method: 'DELETE', path: '/api/admin/apis/:id', desc: '删除自定义接口' },
    { group: '自定义', method: 'ANY', path: '/api/custom/:slug', desc: '调用管理员创建的自定义接口' }
  ];
  // GET /api/admin/apis - 接口清单
  if (method === 'GET' && p === '/api/admin/apis') {
    const u = authByUsername(String(urlObj.searchParams.get('username') || '').trim());
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    if (!isAdmin(u)) return sendJson(res, 403, { success: false, error: '只有管理员可以查看接口清单' });
    return sendJson(res, 200, { success: true, builtin: API_CATALOG, custom: customApis });
  }

  // POST /api/admin/apis - 创建自定义接口
  if (method === 'POST' && p === '/api/admin/apis') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const u = authByUsername(body.username);
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    if (!isAdmin(u)) return sendJson(res, 403, { success: false, error: '只有管理员可以创建接口' });
    const name = String(body.name || '').trim().slice(0, 30);
    if (!name) return sendJson(res, 400, { success: false, error: '接口名称不能为空' });
    const slug = String(body.slug || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30);
    if (!slug) return sendJson(res, 400, { success: false, error: '接口标识只能包含小写字母、数字、- 和 _' });
    if (customApis.some(a => a.slug === slug)) return sendJson(res, 400, { success: false, error: '该接口标识已存在' });
    let response = {};
    if (body.response && typeof body.response === 'object') {
      try { response = JSON.parse(JSON.stringify(body.response)); } catch (e) { response = { message: String(body.response) }; }
    } else if (body.response) {
      response = { message: String(body.response).slice(0, 500) };
    }
    const api = {
      id: Date.now() * 1000 + (msgSeq = (msgSeq || 0) + 1) % 1000,
      name: name, slug: slug, desc: String(body.desc || '').trim().slice(0, 120),
      response: response, createdAt: new Date().toISOString(), createdBy: u.username
    };
    customApis.unshift(api);
    saveCustomApis();
    return sendJson(res, 200, { success: true, api: api });
  }

  // DELETE /api/admin/apis/:id - 删除自定义接口
  if (method === 'DELETE' && p.startsWith('/api/admin/apis/')) {
    const id = Number(p.slice('/api/admin/apis/'.length));
    const u = authByUsername(String(urlObj.searchParams.get('username') || '').trim());
    if (!u) return sendJson(res, 401, { success: false, error: '请先登录' });
    if (!isAdmin(u)) return sendJson(res, 403, { success: false, error: '只有管理员可以删除接口' });
    const idx = customApis.findIndex(a => a.id === id);
    if (idx < 0) return sendJson(res, 404, { success: false, error: '接口不存在' });
    const gone = customApis.splice(idx, 1)[0];
    saveCustomApis();
    return sendJson(res, 200, { success: true, name: gone.name });
  }

  // GET /api/admin/mem - 内存诊断（临时）
  if (method === 'GET' && p === '/api/admin/mem') {
    const mu = process.memoryUsage();
    return sendJson(res, 200, {
      success: true,
      rss: Math.round(mu.rss / 1048576 * 100) / 100,
      heapUsed: Math.round(mu.heapUsed / 1048576 * 100) / 100,
      heapTotal: Math.round(mu.heapTotal / 1048576 * 100) / 100,
      external: Math.round(mu.external / 1048576 * 100) / 100,
      arrayBuffers: Math.round((mu.arrayBuffers || 0) / 1048576 * 100) / 100,
      counts: {
        users: users.length, messages: messages.length, statsDays: Object.keys(stats.visits).length,
        statsIps: Object.keys(stats.visits).reduce((s, k) => s + (stats.visits[k].ips || []).length, 0),
        ecFlow: ecFlow.length, adminLogs: adminLogs.length, checkins: checkins.length,
        wishes: wishes.length, forum: forumPosts.length, tasks: tasks.length,
        materials: materials.length, market: market.services.length, bookings: market.bookings.length,
        shop: shop.goods.length, shopOrders: shop.orders.length,
        builtinProblems: builtinProblems ? builtinProblems.length : 0,
        luoguCache: luoguCache.size, ojRate: ojRate.size
      }
    });
  }

  // GET /api/admin/mem/detail - 内存明细（诊断用）
  if (method === 'GET' && p === '/api/admin/mem/detail') {
    const mu = process.memoryUsage();
    const sizes = {
      users: JSON.stringify(users).length,
      messages: JSON.stringify(messages).length,
      stats: JSON.stringify(stats).length,
      tasks: JSON.stringify(tasks).length,
      forum: JSON.stringify(forumPosts).length,
      wishes: JSON.stringify(wishes).length,
      materials: JSON.stringify(materials).length,
      market: JSON.stringify(market).length,
      shop: JSON.stringify(shop).length,
      ecFlow: JSON.stringify(ecFlow).length,
      adminLogs: JSON.stringify(adminLogs).length,
      builtinProblems: builtinProblems ? JSON.stringify(builtinProblems).length : 0
    };
    return sendJson(res, 200, {
      success: true,
      rss: Math.round(mu.rss / 1048576 * 100) / 100,
      heapUsed: Math.round(mu.heapUsed / 1048576 * 100) / 100,
      heapTotal: Math.round(mu.heapTotal / 1048576 * 100) / 100,
      sizes: sizes,
      counts: {
        users: users.length, messages: messages.length, tasks: tasks.length,
        forum: forumPosts.length, wishes: wishes.length, materials: materials.length,
        bookings: market.bookings.length, shopOrders: shop.orders.length
      }
    });
  }

  // GET /api/admin/users - 用户列表（脱敏，含验证与禁用状态）
  if (method === 'GET' && p === '/api/admin/users') {
    const list = users.map(u => ({
      username: u.username, uid: u.uid, nickname: u.nickname,
      email: u.email, github: u.github || '', avatar: u.avatar || '',
      verified: !!u.verified, disabled: !!u.disabled,
      role: u.role || 'member', level: u.level || 1,
      loginCount: u.loginCount || 0, msgCount: u.msgCount || 0,
      lastLoginAt: u.lastLoginAt || null, lastActiveAt: u.lastActiveAt || null,
      createdAt: u.createdAt,
      ec: u.ec || 0,
      spinCredits: (u.spinCreditDate === todayKey()) ? (u.spinCredits || 0) : 0
    }));
    return sendJson(res, 200, { success: true, total: list.length, users: list });
  }

  // GET /api/admin/stats - 流量与活跃统计
  if (method === 'GET' && p === '/api/admin/stats') {
    const today = statsToday(false) || { pv: 0, uv: 0, logins: 0, messages: 0 };
    const activeUsers = users.filter(u => {
      if (!u.lastActiveAt) return false;
      return Date.now() - new Date(u.lastActiveAt).getTime() < 2 * 60 * 1000;
    }).length;
    const loggedInUsers = users.filter(u => u.lastLoginAt &&
      Date.now() - new Date(u.lastLoginAt).getTime() < 2 * 60 * 1000).length;
    // 近 7 日 PV/UV 序列
    const days = [];
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const v = stats.visits[k] || { pv: 0, uv: 0 };
      days.push({ date: k, pv: v.pv || 0, uv: v.uv || 0 });
    }
    return sendJson(res, 200, {
      success: true,
      stats: {
        totalPv: stats.totalPv, totalUv: stats.totalUv,
        todayPv: today.pv, todayUv: today.uv,
        todayLogins: today.logins || 0, todayMessages: today.messages || 0,
        regUsers: users.length, totalMessages: messages.length,
        activeUsers, loggedInUsers,
        days
      }
    });
  }

  // GET/POST /api/admin/site/config - 网站设置读写
  if (method === 'GET' && p === '/api/admin/site/config') {
    return sendJson(res, 200, { success: true, config: siteConfig });
  }
  if (method === 'POST' && p === '/api/admin/site/config') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    if (typeof body.siteName === 'string') siteConfig.siteName = String(body.siteName).trim().slice(0, 30) || 'Instand';
    if (typeof body.noticeText === 'string') siteConfig.noticeText = String(body.noticeText).slice(0, 500);
    if (typeof body.noticeEnabled === 'boolean') siteConfig.noticeEnabled = body.noticeEnabled;
    if (typeof body.maintainMode === 'boolean') siteConfig.maintainMode = body.maintainMode;
    if (typeof body.festivalMode === 'boolean') siteConfig.festivalMode = body.festivalMode;
    saveSiteConfig();
    return sendJson(res, 200, { success: true, config: siteConfig });
  }

  // POST /api/admin/users/:username/disable | /enable - 禁用/启用用户
  const disableMatch = p.match(/^\/api\/admin\/users\/([^/]+)\/(disable|enable)$/);
  if (method === 'POST' && disableMatch) {
    const target = users.find(x => x.username === decodeURIComponent(disableMatch[1]));
    if (!target) return sendJson(res, 404, { success: false, error: '用户不存在' });
    const action = disableMatch[2];
    target.disabled = action === 'disable';
    if (action === 'disable') target.role = 'banned';   // 禁用即封禁（绿色）
    else if (target.role === 'banned') target.role = 'member'; // 解禁恢复普通
    saveUsers();
    return sendJson(res, 200, { success: true, user: publicUser(target) });
  }

  // POST /api/admin/users/:username/role {role} - 设置角色 core/verified/member/banned
  const roleMatch = p.match(/^\/api\/admin\/users\/([^/]+)\/role$/);
  if (method === 'POST' && roleMatch) {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const target = users.find(x => x.username === decodeURIComponent(roleMatch[1]));
    if (!target) return sendJson(res, 404, { success: false, error: '用户不存在' });
    const role = String(body.role || '');
    const allowed = ['core', 'verified', 'member', 'banned'];
    if (!allowed.includes(role)) return sendJson(res, 400, { success: false, error: '无效的角色' });
    // 不能修改管理员角色
    if (isAdmin(target)) return sendJson(res, 403, { success: false, error: '不能修改管理员账号角色' });
    target.role = role;
    // 封禁=禁用；解除封禁恢复可用
    if (role === 'banned') target.disabled = true;
    else target.disabled = false;
    saveUsers();
    return sendJson(res, 200, { success: true, user: publicUser(target) });
  }

  // DELETE /api/admin/users/:username - 删除用户
  const deleteMatch = p.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (method === 'DELETE' && deleteMatch) {
    const target = users.find(x => x.username === decodeURIComponent(deleteMatch[1]));
    if (!target) return sendJson(res, 404, { success: false, error: '用户不存在' });
    // 不能删除管理员自己
    if (isAdmin(target)) return sendJson(res, 403, { success: false, error: '不能删除管理员账号' });
    users = users.filter(x => x.username !== target.username);
    saveUsers();
    return sendJson(res, 200, { success: true, message: `用户 ${target.username} 已删除` });
  }

  // POST /api/admin/users/:username/spins {count} - 指定该用户今日的抽奖次数（0-99）
  const spinsMatch = p.match(/^\/api\/admin\/users\/([^/]+)\/spins$/);
  if (method === 'POST' && spinsMatch) {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const target = users.find(x => x.username === decodeURIComponent(spinsMatch[1]));
    if (!target) return sendJson(res, 404, { success: false, error: '用户不存在' });
    const count = parseInt(body.count, 10);
    if (!Number.isInteger(count) || count < 0 || count > 99) return sendJson(res, 400, { success: false, error: '次数需为 0-99 的整数' });
    target.spinCreditDate = todayKey();
    target.spinCredits = count;
    saveUsers();
    return sendJson(res, 200, { success: true, user: publicUser(target), spinCredits: count });
  }

  // DELETE /api/admin/forum/:id - 删除论坛帖子
  const forumDeleteMatch = p.match(/^\/api\/admin\/forum\/([^/]+)$/);
  if (method === 'DELETE' && forumDeleteMatch) {
    const id = parseInt(decodeURIComponent(forumDeleteMatch[1]), 10);
    const post = forumPosts.find(x => x.id === id);
    if (!post) return sendJson(res, 404, { success: false, error: '帖子不存在' });
    forumPosts = forumPosts.filter(x => x.id !== id);
    saveForum();
    return sendJson(res, 200, { success: true, message: '帖子已删除' });
  }

  // GET /api/admin/wishes - 列出所有许愿（含用户信息）
  if (method === 'GET' && p === '/api/admin/wishes') {
    const list = wishes.map(w => {
      const u = users.find(x => x.username === w.username);
      return { ...w, userExists: !!u, userDisabled: u ? !!u.disabled : false };
    });
    return sendJson(res, 200, { success: true, total: list.length, wishes: list });
  }

  // POST /api/admin/wishes/:id/approve - 批准许愿
  const wishApproveMatch = p.match(/^\/api\/admin\/wishes\/([^/]+)\/approve$/);
  if (method === 'POST' && wishApproveMatch) {
    const id = parseInt(decodeURIComponent(wishApproveMatch[1]), 10);
    const wish = wishes.find(w => w.id === id);
    if (!wish) return sendJson(res, 404, { success: false, error: '许愿不存在' });
    if (wish.status !== 'pending') return sendJson(res, 400, { success: false, error: '该许愿已被处理' });

    const adminUser = String(req.headers['x-admin-user'] || '').trim();
    wish.status = 'approved';
    wish.decidedAt = new Date().toISOString();
    wish.decidedBy = adminUser;

    const u = users.find(x => x.username === wish.username);
    if (u && u.wishes) {
      const uw = u.wishes.find(w => w.id === id);
      if (uw) {
        uw.status = 'approved';
        uw.decidedAt = wish.decidedAt;
        uw.decidedBy = adminUser;
      }
    }

    saveWishes();
    saveUsers();

    return sendJson(res, 200, { success: true, wish });
  }

  // POST /api/admin/wishes/:id/reject - 拒绝许愿
  const wishRejectMatch = p.match(/^\/api\/admin\/wishes\/([^/]+)\/reject$/);
  if (method === 'POST' && wishRejectMatch) {
    const id = parseInt(decodeURIComponent(wishRejectMatch[1]), 10);
    const wish = wishes.find(w => w.id === id);
    if (!wish) return sendJson(res, 404, { success: false, error: '许愿不存在' });
    if (wish.status !== 'pending') return sendJson(res, 400, { success: false, error: '该许愿已被处理' });

    const adminUser = String(req.headers['x-admin-user'] || '').trim();
    wish.status = 'rejected';
    wish.decidedAt = new Date().toISOString();
    wish.decidedBy = adminUser;

    const u = users.find(x => x.username === wish.username);
    if (u && u.wishes) {
      const uw = u.wishes.find(w => w.id === id);
      if (uw) {
        uw.status = 'rejected';
        uw.decidedAt = wish.decidedAt;
        uw.decidedBy = adminUser;
      }
    }

    saveWishes();
    saveUsers();

    return sendJson(res, 200, { success: true, wish });
  }

  // ==================== 新增管理接口 ====================

  // PUT /api/admin/users/:username - 编辑用户资料
  const editUserMatch = p.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (method === 'PUT' && editUserMatch) {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const target = users.find(x => x.username === decodeURIComponent(editUserMatch[1]));
    if (!target) return sendJson(res, 404, { success: false, error: '用户不存在' });
    if (isAdmin(target)) return sendJson(res, 403, { success: false, error: '不能修改管理员资料' });
    if (typeof body.nickname === 'string') target.nickname = body.nickname.trim().slice(0, 20);
    if (typeof body.email === 'string') target.email = body.email.trim().slice(0, 100);
    if (typeof body.level === 'number' && body.level >= 1 && body.level <= 60) target.level = body.level;
    if (typeof body.verified === 'boolean') target.verified = body.verified;
    const adminUser = String(req.headers['x-admin-user'] || '').trim();
    logAdmin('edit_user', adminUser, target.username, JSON.stringify(body));
    saveUsers();
    return sendJson(res, 200, { success: true, user: publicUser(target) });
  }

  // POST /api/admin/users/:username/ec - 调整EC余额
  const ecMatch = p.match(/^\/api\/admin\/users\/([^/]+)\/ec$/);
  if (method === 'POST' && ecMatch) {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const target = users.find(x => x.username === decodeURIComponent(ecMatch[1]));
    if (!target) return sendJson(res, 404, { success: false, error: '用户不存在' });
    const delta = parseInt(body.delta, 10);
    const reason = String(body.reason || '').trim();
    if (!Number.isInteger(delta)) return sendJson(res, 400, { success: false, error: '调整数量必须为整数' });
    if (delta === 0) return sendJson(res, 400, { success: false, error: '调整数量不能为0' });
    if (delta < 0 && Math.abs(delta) > (target.ec || 0)) return sendJson(res, 400, { success: false, error: `扣减超出余额（当前 ${target.ec || 0} EC）` });
    if (!reason) return sendJson(res, 400, { success: false, error: '请填写调整原因' });
    target.ec = (target.ec || 0) + delta;
    const adminUser = String(req.headers['x-admin-user'] || '').trim();
    recordEcFlow(target.username, delta, reason, adminUser);
    logAdmin('adjust_ec', adminUser, target.username, `${delta > 0 ? '+' : ''}${delta} EC: ${reason}`);
    saveUsers();
    return sendJson(res, 200, { success: true, ec: target.ec, delta, reason });
  }

  // POST /api/admin/users/:username/password - 重置密码
  const pwdMatch = p.match(/^\/api\/admin\/users\/([^/]+)\/password$/);
  if (method === 'POST' && pwdMatch) {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const target = users.find(x => x.username === decodeURIComponent(pwdMatch[1]));
    if (!target) return sendJson(res, 404, { success: false, error: '用户不存在' });
    if (isAdmin(target)) return sendJson(res, 403, { success: false, error: '不能重置管理员密码' });
    const newPass = String(body.password || '').trim();
    if (newPass.length < 6) return sendJson(res, 400, { success: false, error: '密码至少6位' });
    const salt = crypto.randomBytes(16).toString('hex');
    target.salt = salt;
    target.passHash = crypto.pbkdf2Sync(newPass, salt, 10000, 64, 'sha256').toString('hex');
    const adminUser = String(req.headers['x-admin-user'] || '').trim();
    logAdmin('reset_password', adminUser, target.username, '密码已重置');
    saveUsers();
    return sendJson(res, 200, { success: true, message: '密码已重置' });
  }

  // POST /api/admin/users/batch - 批量操作 { action: 'ban'|'unban'|'delete', usernames: [...] }
  if (method === 'POST' && p === '/api/admin/users/batch') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const action = String(body.action || '');
    const names = Array.isArray(body.usernames) ? body.usernames : [];
    if (!['ban', 'unban', 'delete'].includes(action)) return sendJson(res, 400, { success: false, error: '无效操作' });
    if (!names.length) return sendJson(res, 400, { success: false, error: '未选择用户' });
    const adminUser = String(req.headers['x-admin-user'] || '').trim();
    let affected = 0;
    for (const name of names) {
      const target = users.find(x => x.username === name);
      if (!target || isAdmin(target)) continue;
      if (action === 'ban') { target.role = 'banned'; target.disabled = true; affected++; }
      else if (action === 'unban') { target.role = 'member'; target.disabled = false; affected++; }
      else if (action === 'delete') { users = users.filter(x => x.username !== name); affected++; }
    }
    logAdmin('batch_' + action, adminUser, names.join(','), `影响 ${affected} 个用户`);
    saveUsers();
    return sendJson(res, 200, { success: true, affected });
  }

  // GET /api/admin/tasks - 列出所有任务（含筛选）
  if (method === 'GET' && p === '/api/admin/tasks') {
    const urlParams = urlObj.searchParams;
    const statusF = urlParams.get('status') || '';
    const typeF = urlParams.get('type') || '';
    const q = (urlParams.get('q') || '').toLowerCase();
    let list = tasks.slice();
    if (statusF) list = list.filter(t => t.status === statusF);
    if (typeF) list = list.filter(t => t.type === typeF);
    if (q) list = list.filter(t => (t.title || '').toLowerCase().includes(q) || (t.desc || '').toLowerCase().includes(q) || (t.author || '').toLowerCase().includes(q) || (t.taker || '').toLowerCase().includes(q));
    list.sort((a, b) => b.id - a.id);
    const views = list.map(t => {
      const authorUser = users.find(x => x.username === t.author);
      const takerUser = t.taker ? users.find(x => x.username === t.taker) : null;
      return {
        id: t.id, type: t.type, title: t.title, desc: t.desc, reward: t.reward,
        author: t.author, authorNickname: authorUser ? authorUser.nickname : '',
        taker: t.taker || null, takerNickname: takerUser ? takerUser.nickname : '',
        status: t.status, createdAt: t.createdAt, takenAt: t.takenAt || null,
        doneAt: t.doneAt || null, cancelledAt: t.cancelledAt || null,
        hasDelivery: !!(t.delivery && (t.delivery.note || (t.delivery.files && t.delivery.files.length)))
      };
    });
    const statsObj = { total: tasks.length, open: 0, taken: 0, delivered: 0, done: 0, cancelled: 0, totalEc: 0 };
    tasks.forEach(t => { if (statsObj[t.status] !== undefined) statsObj[t.status]++; if (t.status === 'done') statsObj.totalEc += t.reward || 0; });
    return sendJson(res, 200, { success: true, total: views.length, tasks: views, stats: statsObj });
  }

  // DELETE /api/admin/tasks/:id - 强制删除任务
  const adminTaskDelMatch = p.match(/^\/api\/admin\/tasks\/([^/]+)$/);
  if (method === 'DELETE' && adminTaskDelMatch) {
    const id = parseInt(decodeURIComponent(adminTaskDelMatch[1]), 10);
    const t = tasks.find(x => x.id === id);
    if (!t) return sendJson(res, 404, { success: false, error: '任务不存在' });
    if (t.status === 'done') return sendJson(res, 400, { success: false, error: '已完成任务不能删除' });
    if (t.status === 'open' && t.reward > 0) {
      const author = users.find(x => x.username === t.author);
      if (author) { author.ec = (author.ec || 0) + t.reward; recordEcFlow(author.username, t.reward, '管理删除退回悬赏', 'admin'); }
    }
    tasks = tasks.filter(x => x.id !== id);
    const adminUser = String(req.headers['x-admin-user'] || '').trim();
    logAdmin('delete_task', adminUser, String(id), `${t.title}`);
    saveTasks(); saveUsers();
    return sendJson(res, 200, { success: true, message: '任务已删除' });
  }

  // POST /api/admin/tasks/:id/cancel - 强制取消任务
  const adminTaskCancelMatch = p.match(/^\/api\/admin\/tasks\/([^/]+)\/cancel$/);
  if (method === 'POST' && adminTaskCancelMatch) {
    const id = parseInt(decodeURIComponent(adminTaskCancelMatch[1]), 10);
    const t = tasks.find(x => x.id === id);
    if (!t) return sendJson(res, 404, { success: false, error: '任务不存在' });
    if (t.status === 'done' || t.status === 'cancelled') return sendJson(res, 400, { success: false, error: '任务已完成或已取消' });
    if (t.status === 'open' && t.reward > 0) {
      const author = users.find(x => x.username === t.author);
      if (author) { author.ec = (author.ec || 0) + t.reward; recordEcFlow(author.username, t.reward, '管理强制取消退回悬赏', 'admin'); }
    }
    t.status = 'cancelled';
    t.cancelledAt = new Date().toISOString();
    const adminUser = String(req.headers['x-admin-user'] || '').trim();
    logAdmin('cancel_task', adminUser, String(id), `${t.title}`);
    saveTasks(); saveUsers();
    return sendJson(res, 200, { success: true, message: '任务已取消' });
  }

  // GET /api/admin/tasks/stats - 任务统计
  if (method === 'GET' && p === '/api/admin/tasks/stats') {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const created = tasks.filter(t => (t.createdAt || '').startsWith(k)).length;
      const completed = tasks.filter(t => (t.doneAt || '').startsWith(k)).length;
      const ecSpent = tasks.filter(t => (t.doneAt || '').startsWith(k)).reduce((s, t) => s + (t.reward || 0), 0);
      days.push({ date: k, created, completed, ecSpent });
    }
    const avgReward = tasks.length ? Math.round(tasks.reduce((s, t) => s + (t.reward || 0), 0) / tasks.length) : 0;
    return sendJson(res, 200, {
      success: true, stats: {
        total: tasks.length, done: tasks.filter(t => t.status === 'done').length,
        avgReward, totalEc: tasks.filter(t => t.status === 'done').reduce((s, t) => s + (t.reward || 0), 0),
        days
      }
    });
  }

  // GET /api/admin/forum - 论坛帖子列表（含搜索）
  if (method === 'GET' && p === '/api/admin/forum') {
    const q = (urlObj.searchParams.get('q') || '').toLowerCase();
    const board = urlObj.searchParams.get('board') || '';
    let list = forumPosts.slice();
    if (board) list = list.filter(p => p.board === board);
    if (q) list = list.filter(p => (p.title || '').toLowerCase().includes(q) || (p.content || '').toLowerCase().includes(q) || (p.author || '').toLowerCase().includes(q));
    list.sort((a, b) => b.id - a.id);
    const views = list.map(p => ({
      id: p.id, board: p.board, title: p.title, author: p.author,
      createdAt: p.createdAt, replyCount: (p.replies || []).length,
      likeCount: (p.likes || []).length
    }));
    return sendJson(res, 200, { success: true, total: views.length, posts: views });
  }

  // DELETE /api/admin/forum/batch - 批量删除帖子 { ids: [...] }
  if (method === 'DELETE' && p === '/api/admin/forum/batch') {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return sendJson(res, 400, { success: false, error: '请求格式错误' }); }
    const ids = Array.isArray(body.ids) ? body.ids.map(Number) : [];
    if (!ids.length) return sendJson(res, 400, { success: false, error: '未选择帖子' });
    const adminUser = String(req.headers['x-admin-user'] || '').trim();
    const before = forumPosts.length;
    forumPosts = forumPosts.filter(p => !ids.includes(p.id));
    const affected = before - forumPosts.length;
    logAdmin('batch_delete_forum', adminUser, ids.join(','), `删除 ${affected} 个帖子`);
    saveForum();
    return sendJson(res, 200, { success: true, affected });
  }

  // DELETE /api/admin/forum/reply/:postId/:idx - 删除单条回复
  const replyDelMatch = p.match(/^\/api\/admin\/forum\/reply\/(\d+)\/(\d+)$/);
  if (method === 'DELETE' && replyDelMatch) {
    const postId = parseInt(replyDelMatch[1], 10);
    const idx = parseInt(replyDelMatch[2], 10);
    const post = forumPosts.find(x => x.id === postId);
    if (!post) return sendJson(res, 404, { success: false, error: '帖子不存在' });
    if (!post.replies || !post.replies[idx]) return sendJson(res, 404, { success: false, error: '回复不存在' });
    const removed = post.replies.splice(idx, 1)[0];
    const adminUser = String(req.headers['x-admin-user'] || '').trim();
    logAdmin('delete_reply', adminUser, postId + '#' + idx, `回复者: ${removed.author}`);
    saveForum();
    return sendJson(res, 200, { success: true, message: '回复已删除' });
  }

  // GET /api/admin/ec/flow - EC收支流水
  if (method === 'GET' && p === '/api/admin/ec/flow') {
    const q = (urlObj.searchParams.get('q') || '').toLowerCase();
    let list = ecFlow.slice();
    if (q) list = list.filter(f => (f.username || '').toLowerCase().includes(q) || (f.reason || '').toLowerCase().includes(q) || (f.operator || '').toLowerCase().includes(q));
    list.sort((a, b) => b.id - a.id);
    return sendJson(res, 200, { success: true, total: list.length, flow: list.slice(0, 500) });
  }

  // GET /api/admin/logs - 管理操作日志
  if (method === 'GET' && p === '/api/admin/logs') {
    const q = (urlObj.searchParams.get('q') || '').toLowerCase();
    let list = adminLogs.slice();
    if (q) list = list.filter(l => (l.action || '').toLowerCase().includes(q) || (l.admin || '').toLowerCase().includes(q) || (l.target || '').toLowerCase().includes(q));
    list.sort((a, b) => b.id - a.id);
    return sendJson(res, 200, { success: true, total: list.length, logs: list.slice(0, 500) });
  }

  // GET /api/admin/system - 系统状态
  if (method === 'GET' && p === '/api/admin/system') {
    const mem = process.memoryUsage();
    const upSec = Math.floor(process.uptime());
    const upH = Math.floor(upSec / 3600);
    const upM = Math.floor((upSec % 3600) / 60);
    const files = { users: 0, tasks: 0, forum: 0, wishes: 0, messages: 0, adminLogs: 0, ecFlow: 0 };
    try { files.users = fs.statSync(DATA_FILE).size; } catch (e) {}
    try { files.tasks = fs.statSync(path.join(DATA_DIR, 'tasks.json')).size; } catch (e) {}
    try { files.forum = fs.statSync(path.join(DATA_DIR, 'forum.json')).size; } catch (e) {}
    try { files.wishes = fs.statSync(path.join(DATA_DIR, 'wishes.json')).size; } catch (e) {}
    try { files.messages = fs.statSync(path.join(DATA_DIR, 'messages.json')).size; } catch (e) {}
    try { files.adminLogs = fs.statSync(ADMIN_LOG_FILE).size; } catch (e) {}
    try { files.ecFlow = fs.statSync(EC_FLOW_FILE).size; } catch (e) {}
    return sendJson(res, 200, {
      success: true, system: {
        uptime: upH + '时' + upM + '分',
        uptimeSec: upSec,
        memoryMB: { rss: Math.round(mem.rss / 1048576), heap: Math.round(mem.heapUsed / 1048576), heapTotal: Math.round(mem.heapTotal / 1048576) },
        files, nodeVersion: process.version, platform: process.platform,
        totalUsers: users.length, totalTasks: tasks.length,
        totalForum: forumPosts.length, totalWishes: wishes.length, totalMessages: messages.length
      }
    });
  }

  return sendJson(res, 404, { success: false, error: '接口不存在' });
}

// ---------------- 静态文件服务 ----------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

function serveStatic(req, res, urlPath) {
  // 默认静态文件服务
  let filePath = path.normalize(path.join(ROOT, urlPath));
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found'); return;
  }
  const ext = path.extname(filePath).toLowerCase();
  // 访问统计：仅统计 HTML 页面请求
  if (ext === '.html') {
    try { recordPv(req); } catch (e) { /* 统计失败不影响页面 */ }
  }
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(filePath).pipe(res);
}

// ---------------- 内存回收 ----------------
// Node 默认不会主动把堆还给系统，长时间运行后进程占用只增不减。
// 这里定期主动触发 GC 并释放可回收对象，保证内存占用稳定在低位。
let gcTimer = null;
function startMemoryJanitor() {
  if (typeof global.gc !== 'function') return;
  if (gcTimer) return;
  gcTimer = setInterval(function () {
    try {
      // 清理已过期的临时状态
      for (const [k, s] of adminSessions) if (s && s.expireAt < Date.now()) adminSessions.delete(k);
      for (const [k, v] of pendingGithubStates) if (v && v.expire < Date.now()) pendingGithubStates.delete(k);
      const now = Date.now();
      for (const [k, v] of ojRate) if (!v.length || now - v[v.length - 1] > 5 * 60 * 1000) ojRate.delete(k);
      flushStats();
      if (global.gc) global.gc();
    } catch (e) { /* 回收失败不影响服务 */ }
  }, 15 * 1000);
  if (gcTimer.unref) gcTimer.unref();
}

// ---------------- 启动 ----------------
const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (urlObj.pathname.startsWith('/api/')) {
    handleApi(req, res, urlObj).catch(err => {
      console.error('API 错误:', err);
      sendJson(res, 500, { success: false, error: '服务器内部错误' });
    });
    return;
  }
  // /p/{slug} -> article.html（前端从 URL 读取 slug）
  const pMatch = decodeURIComponent(urlObj.pathname).match(/^\/p\/([a-z0-9]+)$/);
  if (pMatch) {
    return serveStatic(req, res, '/article.html');
  }
  serveStatic(req, res, decodeURIComponent(urlObj.pathname));
});

// 作为模块被导入时（云函数）不自动监听；由调用方决定何时 listen
if (require.main === module) {
  server.listen(PORT, HOST, () => {
    startMemoryJanitor();
    console.log(`Instand 服务已启动: http://${HOST}:${PORT}`);
    console.log(`静态目录: ${ROOT}`);
    console.log(`用户数据: ${DATA_FILE}（当前 ${users.length} 个用户）`);
  });
}

module.exports = { server, handleApi, serveStatic, PORT, HOST, ROOT, DATA_DIR };

process.on('SIGINT', () => { console.log('服务已停止'); process.exit(0); });
