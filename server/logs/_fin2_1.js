
  // ==================== Instand 金融 ====================
  var STOCKS = [];
  var CUR = null;
  var CHART_MODE = 'kline';
  var SPAN = '5m';
  var SERIES = [];
  var TRADE_SIDE = 'buy';
  var MONEY_MODE = 'deposit';
  var me = null;
  var timer = null;
  var REFRESH_MS = 15000;

  function applyFreq(ms) {
    REFRESH_MS = ms || 15000;
    if (timer) { clearInterval(timer); timer = null; }
    if (REFRESH_MS > 0) timer = setInterval(function () { loadAll(true); }, REFRESH_MS);
  }

  function getUser() {
    try { return JSON.parse(sessionStorage.getItem('rui_user_object') || 'null'); } catch (e) { return null; }
  }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._t); t._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function api(path, opts) {
    opts = opts || {};
    return fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts))
      .then(function (r) { return r.json(); });
  }

  function init() {
    me = getUser();
    if (!me) {
      document.querySelector('main').innerHTML =
        '<div class="text-center py-20"><p class="text-gray-500 mb-4">请先登录后再使用金融功能</p>' +
        '<a href="/index.html" class="inline-block px-5 py-2.5 bg-gray-900 text-white text-sm font-medium rounded-xl">去登录</a></div>';
      return;
    }
    loadAll();
    applyFreq(parseInt(document.getElementById('freqSelect').value, 10) || 15000);
  }

  function loadAll(silent) {
    return api('/api/finance/list?username=' + encodeURIComponent(me.username)).then(function (d) {
      if (!d.success) { if (!silent) toast(d.error || '加载失败'); return; }
      STOCKS = d.stocks || [];
      renderList();
      renderWallet(d.wallet);
      if (!CUR && STOCKS.length) { selectStock(STOCKS[0].symbol); }
      else if (CUR) {
        var found = STOCKS.filter(function (s) { return s.symbol === CUR; })[0];
        if (found) { CUR = found; renderHeader(); }
      }
      loadTrades();
      if (CUR) loadKline();
    });
  }

  function renderList() {
    var box = document.getElementById('stockList');
    if (!STOCKS.length) { box.innerHTML = '<div class="p-6 text-center text-xs text-gray-400">暂无标的</div>'; return; }
    box.innerHTML = STOCKS.map(function (s) {
      var cls = s.change > 0 ? 'price-up' : (s.change < 0 ? 'price-down' : '');
      var sign = s.change > 0 ? '+' : '';
      var mine = s.creator === me.username;
      return '<div class="stock-row' + (s.symbol === CUR ? ' active' : '') + '" onclick="selectStock(\'' + s.symbol + '\')">' +
        '<div class="st-icon">' + s.icon + '</div>' +
        '<div class="flex-1 min-w-0">' +
          '<div class="st-name truncate">' + s.name + (mine ? ' <span class="chip">我的</span>' : '') + '</div>' +
          '<div class="st-sym">' + s.symbol + ' · ' + (s.kind === 'wipe' ? '湿纸巾' : '股票') + '</div>' +
        '</div>' +
        '<div>' +
          '<div class="st-price ' + cls + '">' + s.price.toFixed(2) + '</div>' +
          '<div class="st-chg ' + cls + '">' + sign + s.change.toFixed(2) + ' (' + sign + s.changePct.toFixed(2) + '%)</div>' +
        '</div>' +
        (mine ? '<button class="text-gray-300 hover:text-red-500 px-1" title="删除" onclick="event.stopPropagation();delStock(\'' + s.id + '\')">✕</button>' : '') +
        '</div>';
    }).join('');
  }

  function renderWallet(w) {
    if (!w) return;
    document.getElementById('totalAssets').textContent = w.totalAssets.toFixed(2);
    document.getElementById('cashVal').textContent = w.cash.toFixed(2);
    document.getElementById('posVal').textContent = w.positionValue.toFixed(2);
    document.getElementById('ecVal').textContent = (me.ec || 0) + ' EC';
    // 持仓
    var pbox = document.getElementById('posList');
    if (!w.positions || !w.positions.length) { pbox.innerHTML = '<div class="text-xs text-gray-400">暂无持仓</div>'; }
    else {
      pbox.innerHTML = w.positions.map(function (p) {
        var cls = p.profit > 0 ? 'price-up' : (p.profit < 0 ? 'price-down' : '');
        return '<div class="pos-row">' +
          '<div><span class="text-gray-900 font-medium">' + p.icon + ' ' + p.name + '</span> <span class="text-gray-400">' + p.symbol + '</span></div>' +
          '<div class="text-right">' +
            '<div class="text-gray-900 font-medium tabular-nums">' + p.qty + ' · ' + p.marketValue.toFixed(2) + '</div>' +
            '<div class="text-gray-400 tabular-nums">成本 ' + p.avgCost.toFixed(2) + ' · <span class="' + cls + '">' + (p.profit > 0 ? '+' : '') + p.profit.toFixed(2) + '</span></div>' +
          '</div></div>';
      }).join('');
    }
  }

  function selectStock(sym) {
    CUR = sym;
    renderList();
    renderHeader();
    loadKline();
  }
  function renderHeader() {
    var s = STOCKS.filter(function (x) { return x.symbol === CUR; })[0];
    if (!s) return;
    document.getElementById('curIcon').textContent = s.icon;
    document.getElementById('curName').textContent = s.name;
    document.getElementById('curSym').textContent = s.symbol;
    var pe = document.getElementById('curPrice');
    pe.textContent = s.price.toFixed(2);
    var cls = s.change > 0 ? 'price-up' : (s.change < 0 ? 'price-down' : '');
    pe.className = 'text-2xl font-bold tabular-nums ' + cls;
    var ce = document.getElementById('curChg');
    var sign = s.change > 0 ? '+' : '';
    ce.textContent = sign + s.change.toFixed(2) + ' (' + sign + s.changePct.toFixed(2) + '%)';
    ce.className = 'text-xs font-medium tabular-nums ' + cls;
  }

  // ---------- K线 / 折线 ----------
  function loadKline() {
    if (!CUR) return;
    var cnt = SPAN === '1d' ? 90 : (SPAN === '1h' ? 120 : 80);
    api('/api/finance/kline?symbol=' + encodeURIComponent(CUR) + '&span=' + SPAN + '&count=' + cnt).then(function (d) {
      if (!d.success) { toast(d.error || '加载K线失败'); return; }
      SERIES = d.series || [];
      drawChart();
    });
  }

  function drawChart() {
    var cv = document.getElementById('chart');
    var wrap = cv.parentElement;
    var dpr = window.devicePixelRatio || 1;
    var W = wrap.clientWidth, H = wrap.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    var g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (!SERIES.length) {
      g.fillStyle = '#9ca3af'; g.font = '13px sans-serif'; g.textAlign = 'center';
      g.fillText('暂无数据', W / 2, H / 2);
      return;
    }
    var padL = 6, padR = 46, padT = 10, padB = 20;
    var cw = W - padL - padR, ch = H - padT - padB;
    // 价格区间
    var hi = -Infinity, lo = Infinity;
    SERIES.forEach(function (s) {
      hi = Math.max(hi, s.h); lo = Math.min(lo, s.l);
    });
    var span = (hi - lo) || 1;
    hi += span * 0.06; lo -= span * 0.06;
    function py(v) { return padT + ch - (v - lo) / (hi - lo) * ch; }
    function px(i) { return padL + (SERIES.length === 1 ? cw / 2 : i / (SERIES.length - 1) * cw); }

    // 横向网格 + 价格标签
    g.strokeStyle = '#f0f1f3'; g.lineWidth = 1;
    g.fillStyle = '#9ca3af'; g.font = '10px sans-serif'; g.textAlign = 'left';
    for (var i = 0; i <= 4; i++) {
      var y = padT + ch / 4 * i;
      g.beginPath(); g.moveTo(padL, y); g.lineTo(padL + cw, y); g.stroke();
      var val = hi - (hi - lo) / 4 * i;
      g.fillText(val.toFixed(2), padL + cw + 5, y + 3);
    }

    if (CHART_MODE === 'kline') {
      // 蜡烛图
      var bw = Math.max(2, Math.min(12, cw / SERIES.length * 0.68));
      SERIES.forEach(function (s, idx) {
        var x = px(idx);
        var up = s.c >= s.o;
        var col = up ? '#e11d48' : '#16a34a';
        g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1;
        // 影线
        g.beginPath(); g.moveTo(x, py(s.h)); g.lineTo(x, py(s.l)); g.stroke();
        // 实体
        var yo = py(s.o), yc = py(s.c);
        var top = Math.min(yo, yc), hgt = Math.max(1, Math.abs(yc - yo));
        if (up) { g.fillRect(x - bw / 2, top, bw, hgt); }
        else { g.fillRect(x - bw / 2, top, bw, hgt); }
      });
      // 成交量
      var maxV = Math.max.apply(null, SERIES.map(function (s) { return s.v; }));
      var volH = Math.min(46, ch * 0.22);
      SERIES.forEach(function (s, idx) {
        var x = px(idx);
        var h = (s.v / maxV) * volH;
        g.fillStyle = (s.c >= s.o ? 'rgba(225,29,72,.28)' : 'rgba(22,163,74,.28)');
        g.fillRect(x - bw / 2, padT + ch - h, bw, h);
      });
      g.strokeStyle = '#f0f1f3';
      g.beginPath(); g.moveTo(padL, padT + ch); g.lineTo(padL + cw, padT + ch); g.stroke();
    } else {
      // 普通折线 + 面积
      g.beginPath();
      SERIES.forEach(function (s, idx) { var x = px(idx), y = py(s.c); if (idx === 0) g.moveTo(x, y); else g.lineTo(x, y); });
      g.strokeStyle = '#2563eb'; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke();
      // 面积填充
      g.lineTo(px(SERIES.length - 1), padT + ch); g.lineTo(px(0), padT + ch); g.closePath();
      var grad = g.createLinearGradient(0, padT, 0, padT + ch);
      grad.addColorStop(0, 'rgba(37,99,235,.22)'); grad.addColorStop(1, 'rgba(37,99,235,0)');
      g.fillStyle = grad; g.fill();
      // 末端点
      var last = SERIES[SERIES.length - 1];
      g.beginPath(); g.arc(px(SERIES.length - 1), py(last.c), 3.5, 0, Math.PI * 2);
      g.fillStyle = '#2563eb'; g.fill();
    }

    // 时间标签
    g.fillStyle = '#9ca3af'; g.font = '10px sans-serif'; g.textAlign = 'center';
    var steps = Math.min(5, SERIES.length);
    for (var k = 0; k < steps; k++) {
      var idx2 = Math.round(k / Math.max(1, steps - 1) * (SERIES.length - 1));
      var t = new Date(SERIES[idx2].t * (SPAN === '1m' ? 60 : SPAN === '5m' ? 300 : SPAN === '15m' ? 900 : SPAN === '1h' ? 3600 : 86400) * 1000);
      var label = SPAN === '1d'
        ? (t.getMonth() + 1) + '/' + t.getDate()
        : ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2);
      g.fillText(label, px(idx2), H - 6);
    }
  }

  window.addEventListener('resize', drawChart);

  // ---------- 交易 ----------
  function openTrade(side) {
    var s = STOCKS.filter(function (x) { return x.symbol === CUR; })[0];
    if (!s) { toast('请先选择标的'); return; }
    TRADE_SIDE = side;
    document.getElementById('tmTitle').textContent = (side === 'buy' ? '买入 ' : '卖出 ') + s.name;
    document.getElementById('tmPrice').textContent = '当前价 ' + s.price.toFixed(2) + ' EC / ' + (s.unit || '股');
    document.getElementById('tradeQty').value = 1;
    document.getElementById('tmConfirm').textContent = side === 'buy' ? '确认买入' : '确认卖出';
    document.getElementById('tmConfirm').className = 'w-full py-2.5 text-sm font-medium rounded-xl transition-colors ' + (side === 'buy' ? 'btn-buy' : 'btn-sell');
    updateTotal();
    document.getElementById('tradeModal').classList.add('show');
  }
  function closeTrade() { document.getElementById('tradeModal').classList.remove('show'); }
  function stepQty(d) {
    var q = document.getElementById('tradeQty');
    q.value = Math.max(1, (parseInt(q.value, 10) || 1) + d);
    updateTotal();
  }
  function setQtyPct(pct) {
    var s = STOCKS.filter(function (x) { return x.symbol === CUR; })[0];
    if (!s) return;
    var q = 1;
    if (TRADE_SIDE === 'buy') {
      var w = LAST_WALLET || { cash: 0, positions: [] };
      q = Math.floor(w.cash * pct / s.price);
    } else {
      var w2 = LAST_WALLET || { positions: [] };
      var pos = (w2.positions || []).filter(function (p) { return p.symbol === CUR; })[0];
      q = Math.floor((pos ? pos.qty : 0) * pct);
    }
    document.getElementById('tradeQty').value = Math.max(1, q);
    updateTotal();
  }
  var LAST_WALLET = null;
  function updateTotal() {
    var s = STOCKS.filter(function (x) { return x.symbol === CUR; })[0];
    if (!s) return;
    var q = Math.max(0, parseInt(document.getElementById('tradeQty').value, 10) || 0);
    document.getElementById('tmTotal').textContent = (q * s.price).toFixed(2) + ' EC';
  }
  document.getElementById('tradeQty').addEventListener('input', updateTotal);

  function doTrade() {
    var s = STOCKS.filter(function (x) { return x.symbol === CUR; })[0];
    if (!s) return;
    var qty = Math.max(1, parseInt(document.getElementById('tradeQty').value, 10) || 1);
    api('/api/finance/trade', {
      method: 'POST',
      body: JSON.stringify({ username: me.username, stockId: s.id, side: TRADE_SIDE, qty: qty })
    }).then(function (d) {
      if (!d.success) { toast(d.error || '交易失败'); return; }
      toast((TRADE_SIDE === 'buy' ? '买入成功 ' : '卖出成功 ') + qty + ' ' + (s.unit || '股'));
      closeTrade();
      loadAll();
    });
  }
  document.getElementById('tmConfirm').addEventListener('click', doTrade);
  document.getElementById('buyBtn').addEventListener('click', function () { openTrade('buy'); });
  document.getElementById('sellBtn').addEventListener('click', function () { openTrade('sell'); });

  // ---------- 创建股票 ----------
  function openCreate() { document.getElementById('createModal').classList.add('show'); }
  function closeCreate() { document.getElementById('createModal').classList.remove('show'); }
  document.getElementById('createStockBtn').addEventListener('click', openCreate);
  document.getElementById('csConfirm').addEventListener('click', function () {
    var body = {
      username: me.username,
      name: document.getElementById('csName').value.trim(),
      symbol: document.getElementById('csSymbol').value.trim(),
      basePrice: Number(document.getElementById('csPrice').value) || 100,
      icon: document.getElementById('csIcon').value.trim() || '📈',
      desc: document.getElementById('csDesc').value.trim()
    };
    if (!body.name || body.symbol.length < 2) { toast('请填写名称和至少 2 位代码'); return; }
    api('/api/finance/stocks/create', { method: 'POST', body: JSON.stringify(body) }).then(function (d) {
      if (!d.success) { toast(d.error || '创建失败'); return; }
      toast('已创建 ' + d.stock.name);
      closeCreate();
      document.getElementById('csName').value = '';
      document.getElementById('csSymbol').value = '';
      loadAll();
      selectStock(d.stock.symbol);
    });
  });
  function delStock(id) {
    if (!confirm('确定删除这只股票？')) return;
    api('/api/finance/stocks/delete', { method: 'POST', body: JSON.stringify({ username: me.username, stockId: id }) })
      .then(function (d) {
        if (!d.success) { toast(d.error || '删除失败'); return; }
        toast('已删除');
        if (CUR) { /* 保持当前选择，列表会刷新 */ }
        loadAll();
      });
  }

  // ---------- 充/提现 ----------
  function openMoney(mode) {
    MONEY_MODE = mode;
    document.getElementById('mmTitle').textContent = mode === 'deposit' ? '从 EC 转入投资账户' : '从投资账户转回 EC';
    document.getElementById('mmAmount').value = '';
    document.getElementById('mmHint').textContent = mode === 'deposit'
      ? '可用 EC：' + (me.ec || 0)
      : '投资账户可用：' + (LAST_WALLET ? LAST_WALLET.cash : 0);
    document.getElementById('moneyModal').classList.add('show');
  }
  function closeMoney() { document.getElementById('moneyModal').classList.remove('show'); }
  document.getElementById('depositBtn').addEventListener('click', function () { openMoney('deposit'); });
  document.getElementById('withdrawBtn').addEventListener('click', function () { openMoney('withdraw'); });
  document.getElementById('mmConfirm').addEventListener('click', function () {
    var amount = Number(document.getElementById('mmAmount').value) || 0;
    api('/api/finance/' + (MONEY_MODE === 'deposit' ? 'deposit' : 'withdraw'), {
      method: 'POST', body: JSON.stringify({ username: me.username, amount: amount })
    }).then(function (d) {
      if (!d.success) { toast(d.error || '操作失败'); return; }
      me.ec = d.ec;
      toast(MONEY_MODE === 'deposit' ? '转入成功' : '转出成功');
      closeMoney();
      loadAll();
    });
  });

  // ---------- 图表模式 / 周期 ----------
  document.querySelectorAll('.fin-tab').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.fin-tab').forEach(function (x) { x.classList.remove('active'); });
      b.classList.add('active');
      CHART_MODE = b.getAttribute('data-chart');
      document.getElementById('chartHint').textContent = CHART_MODE === 'kline' ? '成交量 · 红涨绿跌' : '收盘价走势';
      drawChart();
    });
  });
  document.querySelectorAll('[data-span]').forEach(function (b) {
    b.addEventListener('click', function () {
      SPAN = b.getAttribute('data-span');
      document.querySelectorAll('[data-span]').forEach(function (x) { x.classList.remove('bg-gray-200'); });
      loadKline();
    });
  });
  document.getElementById('refreshBtn').addEventListener('click', function () { loadAll(); toast('已刷新'); });
  document.getElementById('freqSelect').addEventListener('change', function () {
    var ms = parseInt(this.value, 10) || 0;
    applyFreq(ms);
    toast(ms > 0 ? ('已切换为每 ' + (ms / 1000) + ' 秒刷新') : '已切换为手动刷新');
  });

  // ---------- 交易记录 ----------
  function loadTrades() {
    api('/api/finance/trades?username=' + encodeURIComponent(me.username)).then(function (d) {
      var box = document.getElementById('tradeList');
      var list = (d && d.trades) || [];
      if (!list.length) { box.innerHTML = '<div class="text-xs text-gray-400">暂无记录</div>'; return; }
      box.innerHTML = list.slice(0, 30).map(function (t) {
        var buy = t.side === 'buy';
        return '<div class="pos-row">' +
          '<div><span class="text-gray-900 font-medium">' + (buy ? '买入' : '卖出') + ' ' + t.icon + ' ' + t.name + '</span> <span class="text-gray-400">' + t.symbol + '</span></div>' +
          '<div class="text-right">' +
            '<div class="text-gray-900 tabular-nums">' + t.qty + ' @ ' + t.price.toFixed(2) + ' = ' + t.total.toFixed(2) + ' EC</div>' +
            '<div class="text-gray-400">' + new Date(t.createdAt).toLocaleString('zh-CN') + '</div>' +
          '</div></div>';
      }).join('');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  