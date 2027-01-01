
// ==================== 金融 / 股票 / 湿纸巾 ====================
// 数据文件
const FIN_FILE = path.join(__dirname, 'finance.json');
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
