// Instand 端到端冒烟测试（无第三方依赖，Node >= 18）
// 用法：
//   停服后: node smoke-test.js prepare   —— 在 users.json 中创建/重置两个测试用户并注入 EC
//   起服后: node smoke-test.js run      —— 走完整任务流/论坛流/管理员抽奖次数流（纯 HTTP）
//   停服后: node smoke-test.js cleanup  —— 清理测试用户与测试数据
const fs = require('fs');
const path = require('path');

const BASE = 'http://127.0.0.1:8080';
const UA = '__smoke_user_a';   // 任务发布者
const UB = '__smoke_user_b';   // 接单者
const UC = '__smoke_user_c';   // 无关路人（测附件权限）
const ADMIN = 'Zircdev';

// 1x1 PNG（43字节）的 base64，用于附件测试
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const BAD_EXE = 'data:application/octet-stream;base64,TVqQAAMAAAAEAAAA//8AALgA';

// ---------- 数据文件操作（prepare/cleanup 模式用） ----------
function loadJson(f, dflt) {
  const p = path.join(__dirname, f);
  try { return JSON.parse(fs.readFileSync(p, 'utf-8')); } catch (e) { return dflt; }
}
function saveJson(f, data) {
  fs.writeFileSync(path.join(__dirname, f), JSON.stringify(data, null, 2), 'utf-8');
}
const crypto = require('crypto');
function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha256').toString('hex');
}

// ---------- HTTP ----------
async function api(method, p, body, headers = {}) {
  const res = await fetch(BASE + p, {
    method,
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch (e) {}
  return { status: res.status, data };
}

let passed = 0, failed = 0;
function assert(cond, name, extra) {
  if (cond) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name}${extra !== undefined ? '  -> ' + JSON.stringify(extra) : ''}`); }
}

// ================= prepare：停服状态下注入测试用户 =================
if (process.argv[2] === 'prepare') {
  const users = loadJson('users.json', []);
  [UA, UB, UC].forEach((username, i) => {
    const salt = crypto.randomBytes(16).toString('hex');
    const base = {
      username, uid: String(90000000 + i), nickname: '冒烟' + ['甲', '乙', '丙'][i],
      email: `${username}@test.local`, github: '', avatar: '',
      passHash: hashPassword('test123456', salt), salt,
      verified: true, disabled: false, role: 'member', level: 1,
      loginCount: 1, msgCount: 0, lastLoginAt: new Date().toISOString(), lastActiveAt: null,
      createdAt: new Date().toISOString(),
      ec: 50,
      wishes: [], lastLuck: null, roulettePending: false,
      location: { lat: 39.904 + i * 0.001, lng: 116.407 },
      locLabel: '', locUpdatedAt: new Date().toISOString(),
      spinCredits: 0, spinCreditDate: ''
    };
    const idx = users.findIndex(u => u.username === username);
    if (idx >= 0) users[idx] = base; else users.push(base);
  });
  saveJson('users.json', users);
  // 清掉旧测试残留
  saveJson('tasks.json', loadJson('tasks.json', []).filter(t => !String(t.author || '').startsWith('__smoke_')));
  saveJson('forum.json', loadJson('forum.json', []).filter(p => !String(p.author || '').startsWith('__smoke_')));
  console.log('prepare 完成：已创建测试用户并各注入 50 EC');
  process.exit(0);
}

// ================= cleanup：停服状态下移除测试数据 =================
if (process.argv[2] === 'cleanup') {
  const isSmoke = n => String(n || '').startsWith('__smoke_');
  const taskIds = loadJson('tasks.json', []).filter(t => isSmoke(t.author) || isSmoke(t.taker)).map(t => String(t.id));
  saveJson('users.json', loadJson('users.json', []).filter(u => !isSmoke(u.username)));
  saveJson('tasks.json', loadJson('tasks.json', []).filter(t => !isSmoke(t.author) && !isSmoke(t.taker)));
  saveJson('forum.json', loadJson('forum.json', []).filter(p => {
    if (isSmoke(p.author)) return false;
    p.replies = (p.replies || []).filter(r => !isSmoke(r.author));
    p.likes = (p.likes || []).filter(a => !isSmoke(a));
    return true;
  }));
  saveJson('wishes.json', loadJson('wishes.json', []).filter(w => !isSmoke(w.username)));
  // 清理测试任务的上传附件目录
  const upDir = path.join(__dirname, 'uploads');
  for (const id of taskIds) {
    const dir = path.join(upDir, id);
    try { if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  }
  console.log('cleanup 完成：测试数据与测试附件已清理');
  process.exit(0);
}

// ================= run：完整业务流（需服务已启动） =================
(async function main() {
  console.log('\n== 1. 注册与登录 ==');
  const regA = await api('GET', `/api/users?username=${UA}`);
  assert(regA.status === 200 && regA.data.user && regA.data.user.ec === 50, '测试用户A存在且EC=50', regA.data);

  const loginB = await api('POST', '/api/users/login', { account: UB, password: 'test123456' });
  assert(loginB.status === 200 && loginB.data.success, '测试用户B可登录', loginB.data);

  console.log('\n== 2. 论坛：发帖/回复/点赞 ==');
  const post = await api('POST', '/api/forum/create', { username: UA, board: '技术', title: '冒烟测试帖', content: '这是一条自动化冒烟测试内容。' });
  assert(post.status === 200 && post.data.success, '发帖成功', post.data);
  const postId = post.data.post.id;

  const badBoard = await api('POST', '/api/forum/create', { username: UA, board: '不存在的板块', title: 'x', content: 'y' });
  assert(badBoard.status === 400, '非法板块被拒绝');

  const reply = await api('POST', '/api/forum/reply', { username: UB, postId, text: '冒烟回复' });
  assert(reply.status === 200 && reply.data.replies.length === 1, '回帖成功', reply.data);
  const like1 = await api('POST', '/api/forum/like', { username: UB, postId });
  const like2 = await api('POST', '/api/forum/like', { username: UB, postId });
  assert(like1.data.liked === true && like2.data.liked === false, '点赞/取消点赞切换正常', { like1: like1.data, like2: like2.data });

  console.log('\n== 3. 接单平台：位置与附近列表 ==');
  // A 发布线下任务（北京坐标），B 在约 800m 外查询
  const createTask = await api('POST', '/api/tasks/create', {
    username: UA, type: 'offline', title: '冒烟任务：帮忙取个快递',
    desc: '自动化测试任务', reward: 10, lat: 39.9042, lng: 116.4074, label: '东区快递柜'
  });
  assert(createTask.status === 200 && createTask.data.success, '发布悬赏成功', createTask.data);
  assert(createTask.data.ecLeft === 40, '发布后托管扣减 EC（50->40）', createTask.data);

  const dup = await api('POST', '/api/tasks/create', {
    username: UA, type: 'code', title: '冒烟任务：帮忙取个快递', desc: '重复标题', reward: 1
  });
  assert(dup.status === 400, '同名进行中任务去重生效');

  const poor = await api('POST', '/api/tasks/create', {
    username: UB, type: 'other', title: '余额不足测试', desc: 'x', reward: 9999
  });
  assert(poor.status === 400 && /不足/.test(poor.data.error), 'EC 余额不足被拒绝');

  const tooBig = await api('POST', '/api/tasks/create', {
    username: UA, type: 'other', title: '超上限测试', desc: 'x', reward: 99999
  });
  assert(tooBig.status === 400 && /10000/.test(tooBig.data.error), '超过悬赏上限被拒绝');

  const nearby = await api('GET', `/api/tasks/nearby?lat=39.905&lng=116.408&sort=distance&username=${UB}`);
  const t = (nearby.data.tasks || [])[0];
  assert(t && t.distanceKm != null && t.distanceKm <= 1, '附近任务按距离返回（<1km）', t);
  const selfView = await api('GET', `/api/tasks/nearby?lat=39.905&lng=116.408&username=${UA}`);
  assert(selfView.data.tasks[0].mine === true, '发布者视角 mine 标记正确');

  console.log('\n== 4. 接单平台：接单->提交交付->审核->打回->再交付->通过 ==');
  const acceptSelf = await api('POST', '/api/tasks/accept', { username: UA, taskId: t.id });
  assert(acceptSelf.status === 400, '不能接自己发布的任务');

  const accept = await api('POST', '/api/tasks/accept', { username: UB, taskId: t.id });
  assert(accept.status === 200 && accept.data.task.status === 'taken', 'B 成功接单', accept.data);

  const confirmEarly = await api('POST', '/api/tasks/confirm', { username: UA, taskId: t.id });
  assert(confirmEarly.status === 400 && /尚未提交交付物/.test(confirmEarly.data.error), '未提交交付物时不可验收', confirmEarly.data);

  const deliverEmpty = await api('POST', '/api/tasks/deliver', { username: UB, taskId: t.id, note: '', files: [] });
  assert(deliverEmpty.status === 400, '无说明无附件的空交付被拒绝');

  const badType = await api('POST', '/api/tasks/deliver', {
    username: UB, taskId: t.id, note: '交付说明',
    files: [{ name: 'virus.exe', dataUrl: BAD_EXE }]
  });
  assert(badType.status === 400 && /类型不支持/.test(badType.data.error), '.exe 等危险附件被拒绝', badType.data);

  // 第1轮：只写文字说明
  const deliver1 = await api('POST', '/api/tasks/deliver', { username: UB, taskId: t.id, note: '第一轮交付：已完成，请查收。' });
  assert(deliver1.status === 200 && deliver1.data.task.status === 'delivered' && deliver1.data.task.hasDelivery === true, '第1轮交付成功（纯说明）', deliver1.data);
  assert(deliver1.data.task.delivery.note.indexOf('第一轮') >= 0, '发布者可见交付说明');

  // 打回返工
  const rejectByOther = await api('POST', '/api/tasks/reject', { username: UB, taskId: t.id, reason: 'x' });
  assert(rejectByOther.status === 403, '非发布者不能打回');
  const rejectNoReason = await api('POST', '/api/tasks/reject', { username: UA, taskId: t.id, reason: '' });
  assert(rejectNoReason.status === 400, '打回必须填写原因');
  const rejected = await api('POST', '/api/tasks/reject', { username: UA, taskId: t.id, reason: '缺少成果截图，请补充后重新提交。' });
  assert(rejected.status === 200 && rejected.data.task.status === 'taken', '打回后任务回到"进行中"', rejected.data);

  // 接单人视角可见打回原因
  const bView = await api('GET', `/api/tasks/nearby?username=${UB}`);
  const tb = bView.data.tasks.find(x => x.id === t.id);
  assert(tb && tb.lastRejection && /截图/.test(tb.lastRejection.reason), '接单人可见打回原因', tb && tb.lastRejection);

  // 第2轮：带 PNG 附件重新提交
  const deliver2 = await api('POST', '/api/tasks/deliver', {
    username: UB, taskId: t.id, note: '第二轮交付：已补充截图。',
    files: [{ name: 'result.png', dataUrl: TINY_PNG }]
  });
  assert(deliver2.status === 200 && deliver2.data.task.deliverRounds === 2, '第2轮交付成功（含附件）', deliver2.data);
  const fileMeta = deliver2.data.task.delivery.files[0];
  assert(fileMeta && /\.png$/.test(fileMeta.name), '附件元数据正确', fileMeta);

  // 附件权限：无关路人 403；双方 200
  const fUrl = `/api/tasks/file/${t.id}/${fileMeta.id}?username=`;
  const denyC = await fetch(BASE + fUrl + UC);
  assert(denyC.status === 403, '无关用户无法查看附件');
  const okB = await fetch(BASE + fUrl + UB);
  assert(okB.status === 200 && (okB.headers.get('content-type') || '').includes('image/png'), '接单人可下载附件且类型正确');
  const okA = await fetch(BASE + fUrl + UA);
  assert(okA.status === 200, '发布者可查看附件');

  // 审核通过并结算
  const confirm = await api('POST', '/api/tasks/confirm', { username: UA, taskId: t.id });
  assert(confirm.status === 200 && confirm.data.task.status === 'done', '审核通过，任务完成', confirm.data);
  const bAfter = (await api('GET', `/api/users?username=${UB}`)).data.user;
  assert(bAfter.ec === 60, '托管 EC 结算给接单人（50->60）', bAfter);

  console.log('\n== 5. 取消退回 ==');
  const t2 = await api('POST', '/api/tasks/create', {
    username: UA, type: 'code', title: '冒烟任务2：写个小脚本', desc: '取消流程', reward: 5
  });
  assert(t2.status === 200 && t2.data.ecLeft === 35, '第二单托管（40->35）', t2.data);
  const cancel = await api('POST', '/api/tasks/cancel', { username: UA, taskId: t2.data.task.id });
  assert(cancel.status === 200 && cancel.data.ecLeft === 40, '取消后 EC 退回（35->40）', cancel.data);

  console.log('\n== 6. 管理员指定抽奖次数 ==');
  const deny = await api('POST', `/api/admin/users/${UB}/spins`, { count: 3 }); // 无管理员头
  assert(deny.status === 401, '无管理员身份被拒绝');

  const setSpins = await api('POST', `/api/admin/users/${UB}/spins`, { count: 3 }, { 'X-Admin-User': ADMIN });
  assert(setSpins.status === 200 && setSpins.data.spinCredits === 3, '管理员设置抽奖次数=3', setSpins.data);

  const st = await api('GET', `/api/roulette/status?username=${UB}`);
  assert(st.data.bonusSpins === 3, 'status 返回赠送次数=3', st.data);

  const badSpin = await api('POST', `/api/admin/users/${UB}/spins`, { count: -1 }, { 'X-Admin-User': ADMIN });
  assert(badSpin.status === 400, '非法次数(-1)被拒绝');

  console.log('\n== 7. 用赠送次数抽奖 ==');
  const spin1 = await api('POST', '/api/roulette/spin', { username: UB });
  assert(spin1.status === 200 && spin1.data.success, '第1次抽奖成功', spin1.data);
  const st2 = await api('GET', `/api/roulette/status?username=${UB}`);
  assert(st2.data.bonusSpins === 2, '剩余赠送次数=2', st2.data);
  const spin2 = await api('POST', '/api/roulette/spin', { username: UB });
  const spin3 = await api('POST', '/api/roulette/spin', { username: UB });
  const spin4 = await api('POST', '/api/roulette/spin', { username: UB });
  assert(spin2.status === 200 && spin3.status === 200 && spin4.status === 400, '连抽3次后第4次被拒绝（次数用尽）');

  console.log('\n== 8. 管理员论坛删帖 ==');
  const delPost = await api('DELETE', `/api/admin/forum/${postId}`, null, { 'X-Admin-User': ADMIN });
  assert(delPost.status === 200, '管理员删除帖子', delPost.data);
  const listAfter = await api('GET', '/api/forum/list');
  assert(!listAfter.data.posts.some(p => p.id === postId), '帖子已从列表消失');

  console.log(`\n========== 结果：通过 ${passed} / 失败 ${failed} ==========`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('测试脚本异常:', e); process.exit(2); });
