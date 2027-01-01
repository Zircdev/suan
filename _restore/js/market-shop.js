/* ==================== 画廊 & 订单（市场子界面） ==================== */
var shopState = { goods: [], orders: [], sales: [], effects: [], serviceOrders: [], myServiceOrders: [] };
var buyingGoods = null;

function shopToast(msg) { if (typeof showToast === 'function') showToast(msg); }

async function loadShopData() {
  var u = getUser();
  try {
    var res = await fetch('/api/shop' + (u ? '?username=' + encodeURIComponent(u.username) : ''));
    var d = await res.json();
    if (!d.success) return;
    shopState.goods = d.goods || [];
    shopState.orders = d.orders || [];
    shopState.sales = d.sales || [];
    shopState.effects = d.effects || [];
    if (u && typeof addUserEffects === 'function') addUserEffects({ username: u.username, effects: d.effects || [] });
    renderShopGoods();
    renderShopOrderBox();
  } catch (e) { shopToast('加载画廊失败'); }
}
function renderShopGoods() {
  var box = document.getElementById('galleryList');
  if (!box) return;
  document.getElementById('galleryCount').textContent = shopState.goods.length + ' 件商品';
  if (!shopState.goods.length) {
    box.innerHTML = '<div class="col-span-2 bg-white rounded-2xl border border-gray-100 p-10 text-center text-sm text-gray-400">还没有人上架商品</div>';
    return;
  }
  box.innerHTML = shopState.goods.map(function (g) {
    return '<div class="svc-card">'
      + '<div class="flex items-start gap-3">'
      + '<div class="svc-icon">' + esc(g.icon || '🎁') + '</div>'
      + '<div class="min-w-0 flex-1">'
      + '<div class="flex items-center gap-1.5 flex-wrap">'
      + '<span class="svc-title">' + esc(g.title) + '</span>'
      + '<span class="chip tpl">' + (g.days || 1) + ' 天</span>'
      + '<span class="chip grp">已售 ' + (g.sold || 0) + '</span>'
      + '</div>'
      + '<div class="svc-owner mt-1.5">'
      + avatarHtml(g.seller, g.sellerHasAvatar)
      + '<span>' + esc(g.sellerNick || g.seller) + '</span>'
      + '<span class="text-gray-300">·</span><span>' + relTime(g.createdAt) + '</span>'
      + '</div>'
      + '</div></div>'
      + (g.desc ? '<p class="svc-desc">' + esc(g.desc) + '</p>' : '')
      + '<div class="flex items-center justify-between mt-auto pt-1">'
      + '<span class="text-sm font-semibold text-gray-900">' + (g.price || 0) + ' EC</span>'
      + '<div class="flex items-center gap-2">'
      + (isAdmin() ? '<button class="btn-ghost" data-gdel="' + g.id + '" onclick="askDeleteGoods(' + g.id + ')">删除</button>' : '')
      + '<button class="btn-dark" onclick="openBuyGoods(' + g.id + ')">购买</button>'
      + '</div></div></div>';
  }).join('');
}
function renderShopOrderBox() {
  var box = document.getElementById('shopOrderBox');
  if (!box) return;
  var u = getUser();
  document.getElementById('shopOrderCount').textContent = shopState.orders.length ? shopState.orders.length + ' 条' : '';
  if (!u) { box.innerHTML = '<p class="text-xs text-gray-400 py-3">登录后查看你的订单</p>'; return; }
  if (!shopState.orders.length) { box.innerHTML = '<p class="text-xs text-gray-400 py-3">还没有购买记录</p>'; return; }
  var map = { created: ['待发货', '#faf5ee', '#b5935a'], delivered: ['已发货', '#eefaf4', '#2a8a5a'], cancelled: ['已取消', '#f5f5f5', '#aaa'] };
  box.innerHTML = shopState.orders.map(function (o) {
    var st = map[o.status] || ['-', '#f5f5f5', '#aaa'];
    var actions = o.status === 'created' ? '<button onclick="cancelGoodsOrder(' + o.id + ')">取消订单</button>' : '';
    return '<div class="booking-row">'
      + '<div class="flex items-center gap-2"><span>' + esc(o.icon || '🎁') + '</span>'
      + '<span class="b-title">' + esc(o.goodsTitle) + ' ×' + (o.qty || 1) + '</span>'
      + '<span class="b-status ml-auto" style="background:' + st[1] + ';color:' + st[2] + '">' + st[0] + '</span></div>'
      + '<div class="b-meta">' + (o.total || 0) + ' EC · 有效 ' + (o.days || 1) + ' 天 · ' + relTime(o.createdAt) + '</div>'
      + (actions ? '<div class="b-actions">' + actions + '</div>' : '')
      + '</div>';
  }).join('');
}
async function createGoods() {
  var u = getUser();
  if (!u) { shopToast('请先登录后再上架商品'); return; }
  var title = document.getElementById('gTitle').value.trim();
  if (!title) { shopToast('给商品起个名字吧'); return; }
  var btn = document.getElementById('gSubmit');
  btn.disabled = true;
  try {
    var res = await fetch('/api/shop/goods', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: u.username, title: title,
        icon: document.getElementById('gIcon').value.trim() || '🎁',
        price: document.getElementById('gPrice').value,
        days: document.getElementById('gDays').value,
        desc: document.getElementById('gDesc').value.trim()
      })
    });
    var d = await res.json();
    if (!d.success) { shopToast(d.error || '上架失败'); return; }
    document.getElementById('gTitle').value = '';
    document.getElementById('gPrice').value = '';
    document.getElementById('gDesc').value = '';
    shopToast('已上架');
    loadShopData();
  } catch (e) { shopToast('网络异常，上架失败'); }
  finally { btn.disabled = false; }
}
function openBuyGoods(goodsId) {
  var u = getUser();
  if (!u) { shopToast('请先登录后再购买'); return; }
  buyingGoods = shopState.goods.find(function (g) { return g.id === goodsId; });
  if (!buyingGoods) return;
  document.getElementById('buyGoodsName').textContent = buyingGoods.title + ' · ' + (buyingGoods.price || 0) + ' EC/件';
  document.getElementById('buyQty').value = 1;
  document.getElementById('buyModal').classList.add('show');
  syncBuyGoods();
}
function stepQty(d) {
  var el = document.getElementById('buyQty');
  el.value = Math.max(1, Math.min(99, (parseInt(el.value, 10) || 1) + d));
  syncBuyGoods();
}
function syncBuyGoods() {
  if (!buyingGoods) return;
  var qty = Math.max(1, Math.min(99, parseInt(document.getElementById('buyQty').value, 10) || 1));
  document.getElementById('buyQty').value = qty;
  document.getElementById('buyPrice').textContent = '合计 ' + (buyingGoods.price || 0) * qty + ' EC';
  document.getElementById('buyHint').textContent = '共获得 ' + (buyingGoods.days || 1) * qty + ' 天有效期';
}
function closeBuyGoods() { document.getElementById('buyModal').classList.remove('show'); }
async function confirmBuyGoods() {
  var u = getUser();
  if (!u || !buyingGoods) return;
  var qty = Math.max(1, Math.min(99, parseInt(document.getElementById('buyQty').value, 10) || 1));
  var btn = document.getElementById('buyConfirm');
  btn.disabled = true;
  try {
    var res = await fetch('/api/shop/buy', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u.username, goodsId: buyingGoods.id, qty: qty })
    });
    var d = await res.json();
    if (!d.success) { shopToast(d.error || '购买失败'); return; }
    closeBuyGoods();
    shopToast('购买成功');
    try {
      u.ec = (u.ec || 0) - (d.order.total || 0);
      sessionStorage.setItem('rui_user_object', JSON.stringify(u));
    } catch (e) {}
    loadShopData();
    updateEcBadge();
  } catch (e) { shopToast('网络异常，购买失败'); }
  finally { btn.disabled = false; }
}
async function cancelGoodsOrder(orderId) {
  var u = getUser();
  if (!u) return;
  try {
    var res = await fetch('/api/shop/orders/cancel', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u.username, orderId: orderId })
    });
    var d = await res.json();
    if (!d.success) { shopToast(d.error || '取消失败'); return; }
    shopToast('已取消，费用已退回');
    try {
      var cur = getUser();
      var o = shopState.orders.find(function (x) { return x.id === orderId; });
      if (cur && o) { cur.ec = (cur.ec || 0) + (o.total || 0); sessionStorage.setItem('rui_user_object', JSON.stringify(cur)); }
    } catch (e) {}
    loadShopData(); updateEcBadge();
  } catch (e) { shopToast('网络异常，取消失败'); }
}
function askDeleteGoods(goodsId) {
  var btn = document.querySelector('[data-gdel="' + goodsId + '"]');
  if (!btn) return;
  if (btn.getAttribute('data-armed') === '1') { doDeleteGoods(goodsId); return; }
  btn.setAttribute('data-armed', '1');
  btn.textContent = '确认删除';
  btn.classList.add('armed');
  setTimeout(function () {
    if (btn && btn.getAttribute('data-armed') === '1') { btn.removeAttribute('data-armed'); btn.textContent = '删除'; btn.classList.remove('armed'); }
  }, 3000);
}
async function doDeleteGoods(goodsId) {
  var u = getUser();
  if (!u) { shopToast('请先登录'); return; }
  try {
    var res = await fetch('/api/shop/goods/delete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u.username, goodsId: goodsId })
    });
    var d = await res.json();
    if (!d.success) { shopToast(d.error || '删除失败'); loadShopData(); return; }
    shopToast('已删除「' + (d.title || '商品') + '」');
    loadShopData();
  } catch (e) { shopToast('网络异常，删除失败'); }
}

/* ---------- 订单（服务订单 / 我的订单） ---------- */
var orderState = { serviceOrders: [], myServiceOrders: [], myGoodsOrders: [], mySales: [], effects: [] };
function orderBox() {
  var m = curOrderTab || 'service';
  var id = (m === 'mine' || m === 'goods' || m === 'effect') ? 'myOrderList' : 'svcOrderList';
  return document.getElementById(id);
}
async function loadOrderData() {
  var u = getUser();
  var box = orderBox();
  if (!box) return;
  if (!u) { box.innerHTML = '<div class="p-10 text-center text-sm text-gray-400">登录后查看订单</div>'; return; }
  try {
    var res = await fetch('/api/orders?username=' + encodeURIComponent(u.username));
    var d = await res.json();
    if (!d.success) { box.innerHTML = '<div class="p-10 text-center text-sm text-gray-400">加载失败</div>'; return; }
    orderState = d;
    renderOrders();
  } catch (e) { box.innerHTML = '<div class="p-10 text-center text-sm text-gray-400">网络异常</div>'; }
}
function orderChip(status, map) {
  var st = map[status] || ['-', '#f5f5f5', '#aaa'];
  return '<span class="b-status ml-auto" style="background:' + st[1] + ';color:' + st[2] + '">' + st[0] + '</span>';
}
function renderOrders() {
  var box = orderBox();
  if (!box) return;
  var mode = curOrderTab || 'service';
  var SVC = { pending: ['待接单', '#faf5ee', '#b5935a'], done: ['已完成', '#eefaf4', '#2a8a5a'], cancelled: ['已取消', '#f5f5f5', '#aaa'] };
  var SHOP = { created: ['待发货', '#faf5ee', '#b5935a'], delivered: ['已发货', '#eefaf4', '#2a8a5a'], cancelled: ['已取消', '#f5f5f5', '#aaa'] };
  if (mode === 'effect') {
    var now = Date.now();
    var live = (orderState.effects || []).filter(function (x) { return x && x.expiresAt && new Date(x.expiresAt).getTime() > now; });
    if (!live.length) { box.innerHTML = '<div class="p-10 text-center text-sm text-gray-400">还没有生效中的道具</div>'; return; }
    box.innerHTML = live.map(function (x) {
      var left = Math.ceil((new Date(x.expiresAt).getTime() - now) / 86400000);
      return '<div class="booking-row" style="border:1px solid #eee;border-radius:14px;padding:14px 16px">'
        + '<div class="flex items-center gap-2"><span>' + esc(x.icon || '🎁') + '</span><span class="b-title">' + esc(x.title) + '</span></div>'
        + '<div class="b-meta">剩余 ' + left + ' 天 · 到期 ' + esc(String(x.expiresAt).slice(0, 10)) + '</div></div>';
    }).join('');
    return;
  }
  var list, isGoods = false;
  if (mode === 'service') list = orderState.serviceOrders;
  else if (mode === 'mine') list = orderState.myServiceOrders;
  else if (mode === 'goods') { list = orderState.myGoodsOrders; isGoods = true; }
  else { list = orderState.mySales; isGoods = true; }
  if (!list.length) { box.innerHTML = '<div class="p-10 text-center text-sm text-gray-400">还没有订单</div>'; return; }
  box.innerHTML = list.map(function (o) {
    if (isGoods) {
      var who = mode === 'sales' ? ('买家 ' + (o.buyerNick || o.buyer)) : ('卖家 ' + (o.sellerNick || o.seller));
      var acts = '';
      if (mode === 'sales' && o.status === 'created') acts = '<button onclick="deliverGoodsOrder(' + o.id + ')">标记发货</button>';
      if (mode === 'goods' && o.status === 'created') acts = '<button onclick="cancelGoodsOrder(' + o.id + ')">取消订单</button>';
      return '<div class="booking-row" style="border:1px solid #eee;border-radius:14px;padding:14px 16px">'
        + '<div class="flex items-center gap-2"><span>' + esc(o.icon || '🎁') + '</span>'
        + '<span class="b-title">' + esc(o.goodsTitle) + ' ×' + (o.qty || 1) + '</span>' + orderChip(o.status, SHOP) + '</div>'
        + '<div class="b-meta">' + esc(who) + ' · ' + (o.total || 0) + ' EC · 有效 ' + (o.days || 1) + ' 天 · ' + relTime(o.createdAt) + '</div>'
        + (acts ? '<div class="b-actions">' + acts + '</div>' : '') + '</div>';
    }
    var acts = '';
    if (mode === 'service' && o.status === 'pending') acts = '<button onclick="toggleOrderHandle(' + o.id + ')">处理</button>';
    if (mode === 'mine' && o.status === 'pending') acts = '<button onclick="cancelBooking(' + o.id + ')">取消预约</button>';
    return '<div class="booking-row" style="border:1px solid #eee;border-radius:14px;padding:14px 16px">'
      + '<div class="flex items-center gap-2">' + avatarHtml(o.booker, o.bookerHasAvatar)
      + '<span class="b-title">' + esc(o.serviceTitle) + '</span>' + orderChip(o.status, SVC) + '</div>'
      + '<div class="b-meta">' + esc(o.bookerNick || o.booker) + ' → ' + esc(o.target) + ' · ' + (o.price || 0) + ' EC · ' + relTime(o.createdAt)
      + (o.note ? ' · 备注：' + esc(o.note) : '') + '</div>'
      + (acts ? '<div class="b-actions">' + acts + '</div>' : '')
      + '<div id="handle-' + o.id + '" class="b-actions hidden" style="flex-wrap:wrap"></div>'
      + '</div>';
  }).join('');
}
/* ---- 订单处理菜单 ---- */
function toggleOrderHandle(id) {
  var box = document.getElementById('handle-' + id);
  if (!box) return;
  if (!box.classList.contains('hidden')) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  box.classList.remove('hidden');
  box.innerHTML = '<button onclick="finishBooking(' + id + ')">标记完成</button>'
    + '<button onclick="cancelBooking(' + id + ')">取消订单</button>';
}
async function deliverGoodsOrder(orderId) {
  var u = getUser();
  if (!u) return;
  var res = await fetch('/api/shop/orders/deliver', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u.username, orderId: orderId }) });
  var d = await res.json();
  if (!d.success) { shopToast(d.error || '操作失败'); return; }
  shopToast('已标记发货');
  loadOrderData();
}
function switchOrderTab(kind) {
  curOrderTab = kind;
  var svcSide = (kind === 'service' || kind === 'sales');
  ['service', 'sales'].forEach(function (k) {
    var el = document.getElementById('otab-' + k);
    if (el) el.classList.toggle('active', svcSide ? (k === kind) : false);
  });
  ['mine', 'goods', 'effect'].forEach(function (k) {
    var el = document.getElementById('otab-' + k);
    if (el) el.classList.toggle('active', svcSide ? false : (k === kind));
  });
  renderOrders();
}

/* ==========================================================
   CeramicKit 画廊增强：搜索 / 排序 / 分类筛选 / 效果预览 / 到期倒计时
   ========================================================== */
(function () {
  var G = { q: '', sort: 'new', kind: 'all' };
  var KIND_LABEL = { deco: '头像装饰', gradient: '彩色昵称', frame: '昵称框' };

  function kindOf(g) {
    if (typeof effectKind === 'function') {
      var k = effectKind({ title: g.title || '', icon: g.icon || '' });
      if (k) return k;
    }
    var t = g.title || '';
    if (t.indexOf('昵称框') >= 0) return 'frame';
    if (t.indexOf('彩色') >= 0 || t.indexOf('渐变') >= 0) return 'gradient';
    if (t.indexOf('头像') >= 0) return 'deco';
    return '';
  }
  function previewName(g) { return '__cmkPreview_' + g.id; }

  function buildBar() {
    var list = document.getElementById('galleryList');
    if (!list || document.getElementById('cmkGalleryBar')) return;
    var bar = document.createElement('div');
    bar.id = 'cmkGalleryBar';
    bar.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px;padding:12px 14px;border:1px solid rgba(43,38,34,.09);border-radius:16px;background:linear-gradient(180deg,#fffdfa,#faf5ee);box-shadow:0 2px 6px rgba(74,54,38,.07),0 10px 24px rgba(74,54,38,.08)';
    bar.innerHTML =
      '<input id="cmkGallerySearch" placeholder="搜索商品名称 / 描述" style="flex:1;min-width:180px;padding:8px 12px;font-size:13px;border:1px solid rgba(43,38,34,.16);border-radius:12px;background:#fffdfa;box-shadow:inset 0 2px 5px rgba(74,54,38,.06);outline:none">'
      + '<select id="cmkGallerySort" style="padding:8px 10px;font-size:13px;border:1px solid rgba(43,38,34,.16);border-radius:12px;background:#fffdfa;color:#2b2622">'
      + '<option value="new">最新上架</option><option value="priceAsc">价格从低到高</option>'
      + '<option value="priceDesc">价格从高到低</option><option value="daysDesc">时长最长</option>'
      + '<option value="sold">销量最高</option></select>'
      + '<div id="cmkGalleryKinds" style="display:flex;gap:6px;flex-wrap:wrap"></div>';
    list.parentNode.insertBefore(bar, list);

    var kinds = ['all', 'deco', 'gradient', 'frame'];
    var box = document.getElementById('cmkGalleryKinds');
    kinds.forEach(function (k) {
      var b = document.createElement('button');
      b.textContent = k === 'all' ? '全部' : (KIND_LABEL[k] || k);
      b.setAttribute('data-kind', k);
      b.style.cssText = 'padding:5px 12px;font-size:12px;border-radius:999px;border:1px solid rgba(43,38,34,.14);background:#faf5ee;color:#6b6058;cursor:pointer';
      b.addEventListener('click', function () {
        G.kind = k;
        Array.prototype.forEach.call(box.querySelectorAll('button'), function (x) {
          var on = x.getAttribute('data-kind') === k;
          x.style.background = on ? 'linear-gradient(180deg,#c98a5b,#a56b3f)' : '#faf5ee';
          x.style.color = on ? '#fff' : '#6b6058';
        });
        renderShopGoods();
      });
      box.appendChild(b);
    });

    document.getElementById('cmkGallerySearch').addEventListener('input', function (e) {
      G.q = e.target.value.trim().toLowerCase();
      renderShopGoods();
    });
    document.getElementById('cmkGallerySort').addEventListener('change', function (e) {
      G.sort = e.target.value;
      renderShopGoods();
    });
  }

  function filtered() {
    var arr = shopState.goods.slice();
    if (G.q) {
      arr = arr.filter(function (g) {
        return ((g.title || '') + ' ' + (g.desc || '') + ' ' + (g.icon || '')).toLowerCase().indexOf(G.q) >= 0;
      });
    }
    if (G.kind !== 'all') arr = arr.filter(function (g) { return kindOf(g) === G.kind; });
    arr.sort(function (a, b) {
      if (G.sort === 'priceAsc') return (a.price || 0) - (b.price || 0);
      if (G.sort === 'priceDesc') return (b.price || 0) - (a.price || 0);
      if (G.sort === 'daysDesc') return (b.days || 0) - (a.days || 0);
      if (G.sort === 'sold') return (b.sold || 0) - (a.sold || 0);
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    return arr;
  }

  var origRender = renderShopGoods;
  renderShopGoods = function () {
    buildBar();
    var box = document.getElementById('galleryList');
    if (!box) return;
    var all = shopState.goods.length;
    var list = filtered();
    var cnt = document.getElementById('galleryCount');
    if (cnt) cnt.textContent = list.length === all ? (all + ' 件商品') : (list.length + ' / ' + all + ' 件商品');
    if (!list.length) {
      box.innerHTML = '<div class="col-span-2 bg-white rounded-2xl border border-gray-100 p-10 text-center text-sm text-gray-400">'
        + (all ? '没有匹配的商品，换个关键词试试' : '还没有人上架商品') + '</div>';
      return;
    }
    box.innerHTML = list.map(function (g) {
      var k = kindOf(g);
      var pv = '';
      if (k && typeof addUserEffects === 'function') {
        var nm = previewName(g);
        addUserEffects({ username: nm, effects: [{ title: g.title, icon: g.icon }] });
        pv = '<div class="flex items-center gap-2 mt-2 text-xs text-gray-400">'
          + '<span>效果预览</span>' + avatarHtml(nm, false)
          + '<span class="chip grp">' + (KIND_LABEL[k] || k) + '</span></div>';
      }
      return '<div class="svc-card">'
        + '<div class="flex items-start gap-3">'
        + '<div class="svc-icon">' + esc(g.icon || '🎁') + '</div>'
        + '<div class="min-w-0 flex-1">'
        + '<div class="flex items-center gap-1.5 flex-wrap">'
        + '<span class="svc-title">' + esc(g.title) + '</span>'
        + '<span class="chip tpl">' + (g.days || 1) + ' 天</span>'
        + '<span class="chip grp">已售 ' + (g.sold || 0) + '</span>'
        + '</div>'
        + '<div class="svc-owner mt-1.5">'
        + avatarHtml(g.seller, g.sellerHasAvatar)
        + '<span>' + esc(g.sellerNick || g.seller) + '</span>'
        + '<span class="text-gray-300">·</span><span>' + relTime(g.createdAt) + '</span>'
        + '</div></div></div>'
        + pv
        + (g.desc ? '<p class="svc-desc">' + esc(g.desc) + '</p>' : '')
        + '<div class="flex items-center justify-between mt-auto pt-1">'
        + '<span class="text-sm font-semibold text-gray-900">' + (g.price || 0) + ' EC</span>'
        + '<div class="flex items-center gap-2">'
        + (isAdmin() ? '<button class="btn-ghost" data-gdel="' + g.id + '" onclick="askDeleteGoods(' + g.id + ')">删除</button>' : '')
        + '<button class="btn-dark" onclick="openBuyGoods(' + g.id + ')">购买</button>'
        + '</div></div></div>';
    }).join('');
    if (window.CeramicKit) { try { window.CeramicKit.initCounters(); } catch (e) {} }
  };

  /* 我的道具：到期倒计时 + 即将到期提醒 */
  var origOrder = renderOrders;
  renderOrders = function () {
    if (typeof origOrder === 'function') origOrder.apply(null, arguments);
    var m = curOrderTab || 'service';
    if (m !== 'effect') return;
    var box = document.getElementById('myOrderList');
    if (!box) return;
    var now = Date.now();
    var live = (orderState.effects || []).filter(function (x) { return x && x.expiresAt && new Date(x.expiresAt).getTime() > now; });
    if (!live.length) return;
    box.innerHTML = live.map(function (x) {
      var left = Math.ceil((new Date(x.expiresAt).getTime() - now) / 86400000);
      var soon = left <= 1;
      return '<div class="booking-row" style="border:1px solid ' + (soon ? '#f0c9a6' : '#eee') + ';border-radius:14px;padding:14px 16px;background:'
        + (soon ? 'linear-gradient(180deg,#fff7f0,#fffdfa)' : 'linear-gradient(180deg,#fffdfa,#faf5ee)') + '">'
        + '<div class="flex items-center gap-2"><span style="font-size:18px">' + esc(x.icon || '🎁') + '</span>'
        + '<span class="b-title">' + esc(x.title) + '</span>'
        + '<span class="b-status ml-auto" style="background:' + (soon ? '#fdece0' : '#eefaf4') + ';color:' + (soon ? '#b45309' : '#2a8a5a') + '">'
        + (soon ? '即将到期' : '生效中') + '</span></div>'
        + '<div class="b-meta">剩余 ' + left + ' 天 · 到期 ' + new Date(x.expiresAt).toLocaleString('zh-CN') + '</div>'
        + '</div>';
    }).join('');
  };
})();