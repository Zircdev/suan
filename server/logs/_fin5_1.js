
  if (typeof renderNav === 'function') renderNav();
  // ==================== Instand 金融 ====================
  var STOCKS = [];
  var CUR = null;
  var CHART_MODE = 'kline';
  var SPAN = '5m';
  var SERIES = [];
  var TRADE_SIDE = 'buy';
  var ORDER_TYPE = 'market';
  var MONEY_MODE = 'deposit';
  var MA_SET = {};
  var HOVER = -1;
  var me = null;
  var timer = null;
  var REFRESH_MS = 15000;
  var LAST_OK = false;
  var FAVS = {};

  function getFavs() {
    try { FAVS = JSON.parse(localStorage.getItem('instand_favs') || '{}') || {}; } catch (e) { FAVS = {}; }
    return FAVS;
  }
  function saveFavs() { try { localStorage.setItem('instand_favs', JSON.stringify(FAVS)); } catch (e) {} }

  function applyFreq(ms) {
    REFRESH_MS = ms || 0;
    if (timer) { clearInterval(timer); timer = null; }
    if (REFRESH_MS > 0) timer = setInterval(function () { loadAll(true); }, REFRESH_MS);
    try { localStorage.setItem('instand_freq', String(REFRESH_MS)); } catch (e) {}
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
      .then(function (r) { return r.json(); })
      .catch(function () { return { success: false, error: '网络错误' }; });
  }
  function fmt(n, d) { return (Number(n) || 0).toFixed(d === undefined ? 2 : d); }

  function init() {
    me = getUser();
    if (!me) {
      document.querySelector('main').innerHTML =
        '<div class="text-center py-20"><p class="text-gray-500 mb-4">请先登录后再使用金融功能</p>' +
        '<a href="/index.html" class="inline-block px-5 py-2.5 bg-gray-900 text-white text-sm font-medium rounded-xl">去登录</a></div>';
      return;
    }
    getFavs();
    var saved = parseInt(localStorage.getItem('instand_freq'), 10);
    var sel = document.getElementById('freqSelect');
    if (!isNaN(saved) && saved >= 0) sel.value = String(saved);
    loadAll();
    applyFreq(parseInt(sel.value, 10) || 0);
    loadOrders();
    loadAlerts();
  }

  function setStatus(ok, msg) {
    LAST_OK = ok;
    var dot = document.getElementById('tbDot');
    dot.className = 'status-dot ' + (ok ? 'on' : 'off');
    document.getElementById('tbStatus').textContent = msg || (ok ? '已连接' : '连接断开');
    var u = document.getElementById('tbUpdated');
    if (ok) u.textContent = '更新于 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false });
  }

  function loadAll(silent) {
    return api('/api/finance/list?username=' + encodeURIComponent(me.username)).then(function (d) {
      if (!d.success) { setStatus(false, '连接断开'); if (!silent) toast(d.error || '加载失败'); return; }
      setStatus(true);
      STOCKS = d.stocks || [];
      renderList();
      renderWallet(d.wallet);
      if (d.alertsTriggered && d.alertsTriggered.length) {
        d.alertsTriggered.forEach(function (a) {
          toast('🔔 ' + a.name + ' ' + (a.dir === 'above' ? '涨到' : '跌到') + ' ' + fmt(a.price) + '（现价 ' + fmt(a.triggerPrice) + '）');
        });
        loadAlerts();
      }
      if (!CUR && STOCKS.length) { selectStock(STOCKS[0].symbol); }
      else if (CUR) {
        var found = STOCKS.filter(function (s) { return s.symbol === CUR; })[0];
        if (found) { renderHeader(); renderTopbar(); }
      }
      renderQtSymbol();
      loadTrades();
      loadOrders();
      if (CUR) loadKline();
    });
  }

  // ---------- 官方顶部栏挂载 ----------
  function mountNavTools() {
    var slot = document.getElementById('navSlot');
    var tools = document.getElementById('finNavTools');
    if (!slot || !tools) { setTimeout(mountNavTools, 60); return; }
    if (tools.parentElement !== slot) slot.appendChild(tools);
    tools.classList.remove('hidden');
    var sel = document.getElementById('freqSelect');
    if (sel && !sel.__bound) {
      sel.__bound = true;
      sel.addEventListener('change', function () {
        var ms = parseInt(this.value, 10) || 0;
        applyFreq(ms);
        toast(ms > 0 ? ('已切换为每 ' + (ms / 1000) + ' 秒刷新') : '已切换为手动刷新');
      });
    }
    var rb = document.getElementById('tbRefresh');
    if (rb && !rb.__bound) {
      rb.__bound = true;
      rb.addEventListener('click', function () { loadAll(); toast('已刷新'); });
    }
  }

  // ---------- 页面内快速交易 ----------
  function renderQtSymbol() {
    var sel = document.getElementById('qtSymbol');
    if (!sel) return;
    var cur = sel.value;
    sel.innerHTML = STOCKS.map(function (s) {
      return '<option value="' + s.symbol + '">' + s.icon + ' ' + s.name + ' (' + s.symbol + ')</option>';
    }).join('');
    if (cur && STOCKS.some(function (s) { return s.symbol === cur; })) sel.value = cur;
    else if (CUR) sel.value = CUR;
    var qp = document.getElementById('qtPrice');
    var qs = qtStock();
    if (qp && qs && (!qp.value || !isFinite(parseFloat(qp.value)) || parseFloat(qp.value) <= 0)) qp.value = fmt(qs.price);
    updateQt();
  }
  function qtStock() {
    var sel = document.getElementById('qtSymbol');
    var sym = sel ? sel.value : CUR;
    return STOCKS.filter(function (s) { return s.symbol === sym; })[0] || null;
  }
  function updateQt() {
    var s = qtStock();
    var price = parseFloat(document.getElementById('qtPrice').value);
    if (!isFinite(price) || price <= 0) { price = s ? s.price : 0; }
    var qty = Math.max(0, parseInt(document.getElementById('qtQty').value, 10) || 0);
    document.getElementById('qtTotal').textContent = fmt(price * qty) + ' EC';
    return { stock: s, price: price, qty: qty };
  }
  function doQtTrade(side) {
    var st = updateQt();
    if (!st.stock) { toast('请先选择标的'); return; }
    if (!st.qty) { toast('请填写数量'); return; }
    api('/api/finance/trade', { method: 'POST', body: JSON.stringify({ username: me.username, stockId: st.stock.id, side: side, qty: st.qty }) })
      .then(function (d) {
        if (!d.success) { toast(d.error || '交易失败'); return; }
        toast((side === 'buy' ? '买入成功 ' : '卖出成功 ') + st.qty + ' ' + (st.stock.unit || '股') + ' @ ' + fmt(d.trade.price));
        loadAll();
      });
  }

  // ---------- 顶栏 ----------
  function renderTopbar() {
    var s = STOCKS.filter(function (x) { return x.symbol === CUR; })[0];
    if (!s) return;
    document.getElementById('tbSymbol').textContent = s.icon + ' ' + s.name + ' ' + s.symbol;
    var p = document.getElementById('tbPrice');
    p.textContent = fmt(s.price);
    var cls = s.change > 0 ? 'price-up' : (s.change < 0 ? 'price-down' : '');
    p.className = 'text-sm font-bold tabular-nums ' + cls;
    var c = document.getElementById('tbChg');
    var sign = s.change > 0 ? '+' : '';
    c.textContent = sign + fmt(s.change) + ' (' + sign + fmt(s.changePct) + '%)';
    c.className = 'text-[11px] font-medium tabular-nums ' + cls;
  }

  // ---------- 行情列表 ----------
  function visibleStocks() {
    var q = (document.getElementById('searchBox').value || '').trim().toLowerCase();
    var onlyFav = document.getElementById('favFilter').classList.contains('active');
    var sort = document.getElementById('sortSelect').value;
    var list = STOCKS.filter(function (s) {
      if (onlyFav && !FAVS[s.symbol]) return false;
      if (!q) return true;
      return (s.name || '').toLowerCase().indexOf(q) >= 0 || (s.symbol || '').toLowerCase().indexOf(q) >= 0;
    });
    list.sort(function (a, b) {
      if (sort === 'gain') return b.changePct - a.changePct;
      if (sort === 'loss') return a.changePct - b.changePct;
      if (sort === 'price') return b.price - a.price;
      if (sort === 'hot') return (b.vol || 0) - (a.vol || 0);
      return 0;
    });
    return list;
  }

  function renderList() {
    var box = document.getElementById('stockList');
    var list = visibleStocks();
    if (!list.length) { box.innerHTML = '<div class="px-4 py-8 text-center text-xs text-gray-400">没有匹配的标的</div>'; return; }
    box.innerHTML = list.map(function (s) {
      var cls = s.change > 0 ? 'price-up' : (s.change < 0 ? 'price-down' : '');
      var sign = s.change > 0 ? '+' : '';
      return '<div class="stock-row' + (s.symbol === CUR ? ' active' : '') + '" onclick="selectStock(\'' + s.symbol + '\')">' +
        '<span class="star' + (FAVS[s.symbol] ? ' on' : '') + '" onclick="event.stopPropagation();toggleFav(\'' + s.symbol + '\')">' + (FAVS[s.symbol] ? '★' : '☆') + '</span>' +
        '<div class="st-icon">' + (s.icon || '📈') + '</div>' +
        '<div class="flex-1 min-w-0">' +
          '<div class="st-name truncate">' + s.name + '</div>' +
          '<div class="st-sym">' + s.symbol + ' · ' + (s.kind === 'wipe' ? '湿纸巾' : '股票') + '</div>' +
        '</div>' +
        '<div>' +
          '<div class="st-price ' + cls + '">' + fmt(s.price) + '</div>' +
          '<div class="st-chg ' + cls + '">' + sign + fmt(s.changePct) + '%</div>' +
        '</div>' +
      '</div>';
    }).join('');
  }
  function toggleFav(sym) {
    if (FAVS[sym]) delete FAVS[sym]; else FAVS[sym] = 1;
    saveFavs(); renderList();
  }

  function selectStock(sym) {
    CUR = sym;
    var s = STOCKS.filter(function (x) { return x.symbol === sym; })[0];
    if (!s) return;
    renderHeader(); renderTopbar(); renderList();
    var qsel = document.getElementById('qtSymbol');
    if (qsel) qsel.value = sym;
    var qp = document.getElementById('qtPrice');
    if (qp) qp.value = fmt(s.price);
    updateQt();
    loadKline();
  }

  function renderHeader() {
    var s = STOCKS.filter(function (x) { return x.symbol === CUR; })[0];
    if (!s) return;
    document.getElementById('curIcon').textContent = s.icon || '📈';
    document.getElementById('curName').textContent = s.name;
    document.getElementById('curSym').textContent = s.symbol + ' · ' + (s.unit || '股');
    var pe = document.getElementById('curPrice');
    pe.textContent = fmt(s.price);
    var cls = s.change > 0 ? 'price-up' : (s.change < 0 ? 'price-down' : '');
    pe.className = 'text-2xl font-bold tabular-nums ' + cls;
    var ce = document.getElementById('curChg');
    var sign = s.change > 0 ? '+' : '';
    ce.textContent = sign + fmt(s.change) + ' (' + sign + fmt(s.changePct) + '%)';
    ce.className = 'text-xs font-medium tabular-nums ' + cls;
  }

  function renderWallet(w) {
    if (!w) return;
    window.__wallet = w;
    document.getElementById('totalAssets').textContent = fmt(w.totalAssets);
    document.getElementById('cashVal').textContent = fmt(w.cash);
    document.getElementById('posVal').textContent = fmt(w.positionValue);
    var profit = (w.positions || []).reduce(function (a, p) { return a + (p.profit || 0); }, 0);
    var pv = document.getElementById('profitVal');
    pv.textContent = (profit > 0 ? '+' : '') + fmt(profit);
    pv.className = 'text-xl font-bold tabular-nums ' + (profit > 0 ? 'price-up' : (profit < 0 ? 'price-down' : 'text-gray-900'));
    var u = getUser();
    if (u) { u.ec = w.ec !== undefined ? w.ec : u.ec; try { sessionStorage.setItem('rui_user_object', JSON.stringify(u)); } catch (e) {} }
    document.getElementById('ecVal').textContent = fmt(w.ec !== undefined ? w.ec : (u ? u.ec : 0));

    var box = document.getElementById('posList');
    var ps = w.positions || [];
    if (!ps.length) { box.innerHTML = '<div class="text-xs text-gray-400">暂无持仓</div>'; return; }
    box.innerHTML = ps.map(function (p) {
      var cls = p.profit > 0 ? 'price-up' : (p.profit < 0 ? 'price-down' : 'text-gray-500');
      return '<div class="pos-row">' +
        '<div class="min-w-0"><span class="font-medium text-gray-900">' + p.icon + ' ' + p.name + '</span> ' +
          '<span class="text-gray-400">' + p.symbol + '</span>' +
          '<div class="text-[11px] text-gray-400">成本 ' + fmt(p.avgCost) + ' · 现价 ' + fmt(p.price) + ' · ' + p.qty + ' ' + (p.unit || '股') + '</div>' +
        '</div>' +
        '<div class="text-right">' +
          '<div class="font-medium text-gray-900 tabular-nums">' + fmt(p.marketValue) + '</div>' +
          '<div class="text-[11px] tabular-nums ' + cls + '">' + (p.profit > 0 ? '+' : '') + fmt(p.profit) + ' (' + (p.profitPct > 0 ? '+' : '') + fmt(p.profitPct) + '%)</div>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  // ---------- K线 / 折线 ----------
  function loadKline() {
    if (!CUR) return;
    var cnt = SPAN === '1d' ? 90 : (SPAN === '1h' ? 120 : 80);
    return api('/api/finance/kline?symbol=' + encodeURIComponent(CUR) + '&span=' + SPAN + '&count=' + cnt).then(function (d) {
      if (!d.success) { if (!HOVER) toast(d.error || '加载K线失败'); return; }
      SERIES = d.series || [];
      drawChart();
    });
  }

  function maOf(n) {
    var out = [];
    for (var i = 0; i < SERIES.length; i++) {
      if (i < n - 1) { out.push(null); continue; }
      var s = 0;
      for (var j = i - n + 1; j <= i; j++) s += SERIES[j].c;
      out.push(s / n);
    }
    return out;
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
    var hi = -Infinity, lo = Infinity;
    SERIES.forEach(function (s) { hi = Math.max(hi, s.h); lo = Math.min(lo, s.l); });
    var span = (hi - lo) || 1;
    hi += span * 0.06; lo -= span * 0.06;
    function py(v) { return padT + ch - (v - lo) / (hi - lo) * ch; }
    function px(i) { return padL + (SERIES.length === 1 ? cw / 2 : i / (SERIES.length - 1) * cw); }

    g.strokeStyle = '#f0f1f3'; g.lineWidth = 1;
    g.fillStyle = '#9ca3af'; g.font = '10px sans-serif'; g.textAlign = 'left';
    for (var i = 0; i <= 4; i++) {
      var y = padT + ch / 4 * i;
      g.beginPath(); g.moveTo(padL, y); g.lineTo(padL + cw, y); g.stroke();
      var val = hi - (hi - lo) / 4 * i;
      g.fillText(val.toFixed(2), padL + cw + 5, y + 3);
    }

    if (CHART_MODE === 'kline') {
      var bw = Math.max(2, Math.min(12, cw / SERIES.length * 0.68));
      SERIES.forEach(function (s, idx) {
        var x = px(idx);
        var up = s.c >= s.o;
        var col = up ? '#e11d48' : '#16a34a';
        g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1;
        g.beginPath(); g.moveTo(x, py(s.h)); g.lineTo(x, py(s.l)); g.stroke();
        var yo = py(s.o), yc = py(s.c);
        var top = Math.min(yo, yc), hgt = Math.max(1, Math.abs(yc - yo));
        g.fillRect(x - bw / 2, top, bw, hgt);
      });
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
      g.beginPath();
      SERIES.forEach(function (s, idx) { var x = px(idx), y = py(s.c); if (idx === 0) g.moveTo(x, y); else g.lineTo(x, y); });
      g.strokeStyle = '#2563eb'; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke();
      g.lineTo(px(SERIES.length - 1), padT + ch); g.lineTo(px(0), padT + ch); g.closePath();
      var grad = g.createLinearGradient(0, padT, 0, padT + ch);
      grad.addColorStop(0, 'rgba(37,99,235,.22)'); grad.addColorStop(1, 'rgba(37,99,235,0)');
      g.fillStyle = grad; g.fill();
      var last = SERIES[SERIES.length - 1];
      g.beginPath(); g.arc(px(SERIES.length - 1), py(last.c), 3.5, 0, Math.PI * 2);
      g.fillStyle = '#2563eb'; g.fill();
    }

    // 均线
    var maColors = { '5': '#f59e0b', '20': '#8b5cf6', '60': '#06b6d4' };
    Object.keys(MA_SET).forEach(function (k) {
      if (!MA_SET[k]) return;
      var n = parseInt(k, 10);
      var vals = maOf(n);
      g.beginPath();
      var started = false;
      vals.forEach(function (v, idx) {
        if (v === null) return;
        var x = px(idx), y = py(v);
        if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
      });
      g.strokeStyle = maColors[k] || '#888'; g.lineWidth = 1.4; g.stroke();
    });

    // 最新价虚线
    var lastC = SERIES[SERIES.length - 1].c;
    g.setLineDash([3, 3]); g.strokeStyle = '#9ca3af'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(padL, py(lastC)); g.lineTo(padL + cw, py(lastC)); g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#6b7280'; g.font = '10px sans-serif'; g.textAlign = 'left';
    g.fillText('最新 ' + lastC.toFixed(2), padL + cw + 5, py(lastC) + 3);

    // 十字光标
    var tip = document.getElementById('chartTip');
    if (HOVER >= 0 && HOVER < SERIES.length) {
      var hx = px(HOVER), hs = SERIES[HOVER];
      g.strokeStyle = '#9ca3af'; g.lineWidth = 1; g.setLineDash([2, 3]);
      g.beginPath(); g.moveTo(hx, padT); g.lineTo(hx, padT + ch); g.stroke();
      g.beginPath(); g.moveTo(padL, py(hs.c)); g.lineTo(padL + cw, py(hs.c)); g.stroke();
      g.setLineDash([]);
      tip.style.display = 'block';
      tip.innerHTML = '开 ' + fmt(hs.o) + ' 高 ' + fmt(hs.h) + '<br>低 ' + fmt(hs.l) + ' 收 ' + fmt(hs.c) + '<br>量 ' + hs.v;
      var tw = tip.offsetWidth, th = tip.offsetHeight;
      tip.style.left = Math.min(Math.max(4, hx + 10), W - tw - 4) + 'px';
      tip.style.top = Math.max(4, py(hs.c) - th - 10) + 'px';
    } else {
      tip.style.display = 'none';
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

  function onChartMove(ev) {
    if (!SERIES.length) return;
    var cv = document.getElementById('chart');
    var rect = cv.getBoundingClientRect();
    var x = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
    var W = rect.width;
    var padL = 6, padR = 46;
    var cw = W - padL - padR;
    var idx = Math.round((x - padL) / cw * (SERIES.length - 1));
    if (idx < 0) idx = 0; if (idx >= SERIES.length) idx = SERIES.length - 1;
    if (idx !== HOVER) { HOVER = idx; drawChart(); }
  }
  function onChartLeave() { HOVER = -1; drawChart(); }
  window.addEventListener('resize', drawChart);

  // ---------- 交易 ----------
  function currentStock() { return STOCKS.filter(function (x) { return x.symbol === CUR; })[0]; }
  function tradePrice() {
    if (ORDER_TYPE === 'limit') {
      var v = parseFloat(document.getElementById('limitPrice').value);
      return v > 0 ? v : (currentStock() ? currentStock().price : 0);
    }
    return currentStock() ? currentStock().price : 0;
  }
  function openTrade(side) {
    var s = currentStock();
    if (!s) { toast('请先选择标的'); return; }
    TRADE_SIDE = side;
    document.getElementById('tmTitle').textContent = (side === 'buy' ? '买入 ' : '卖出 ') + s.name;
    document.getElementById('tmPrice').textContent = '当前价 ' + fmt(s.price) + ' EC / ' + (s.unit || '股');
    document.getElementById('tradeQty').value = 1;
    document.getElementById('limitPrice').value = fmt(s.price);
    document.getElementById('tmConfirm').textContent = side === 'buy' ? '确认买入' : '确认卖出';
    document.getElementById('tmConfirm').className = 'w-full py-2.5 text-sm font-medium rounded-xl transition-colors ' + (side === 'buy' ? 'btn-buy' : 'btn-sell');
    updateTotal();
    document.getElementById('tradeModal').classList.add('show');
  }
  function closeTrade() { document.getElementById('tradeModal').classList.remove('show'); }
  function stepQty(d) {
    var i = document.getElementById('tradeQty');
    i.value = Math.max(1, (parseInt(i.value, 10) || 1) + d);
    updateTotal();
  }
  function setQtyPct(pct) {
    var s = currentStock(); if (!s) return;
    var q = 1;
    if (TRADE_SIDE === 'buy') {
      var cash = (window.__wallet && window.__wallet.cash) || 0;
      q = Math.floor(cash / tradePrice() * pct);
    } else {
      var pos = ((window.__wallet && window.__wallet.positions) || []).filter(function (x) { return x.symbol === CUR; })[0];
      q = Math.floor((pos ? pos.qty : 0) * pct);
    }
    document.getElementById('tradeQty').value = Math.max(1, q);
    updateTotal();
  }
  function adjLimit(dir) {
    var s = currentStock(); if (!s) return;
    var p = s.price * (1 + dir * 0.01);
    document.getElementById('limitPrice').value = fmt(p);
    updateTotal();
  }
  function updateTotal() {
    var qty = Math.max(0, parseInt(document.getElementById('tradeQty').value, 10) || 0);
    var p = tradePrice();
    document.getElementById('tmTotal').textContent = fmt(p * qty) + ' EC';
    document.getElementById('tmTotalLabel').textContent = ORDER_TYPE === 'limit' ? '委托金额' : '预估金额';
  }
  function doTrade() {
    var s = currentStock(); if (!s) return;
    var qty = Math.max(1, parseInt(document.getElementById('tradeQty').value, 10) || 1);
    if (ORDER_TYPE === 'limit') {
      var price = round2f(parseFloat(document.getElementById('limitPrice').value));
      if (!(price > 0)) { toast('请填写有效的委托价格'); return; }
      api('/api/finance/orders', { method: 'POST', body: JSON.stringify({ username: me.username, stockId: s.id, side: TRADE_SIDE, qty: qty, price: price }) })
        .then(function (d) {
          if (!d.success) { toast(d.error || '挂单失败'); return; }
          closeTrade();
          toast(d.filled ? '委托已立即成交' : '委托已提交，等待触价成交');
          loadAll(); loadOrders();
        });
      return;
    }
    api('/api/finance/trade', { method: 'POST', body: JSON.stringify({ username: me.username, stockId: s.id, side: TRADE_SIDE, qty: qty }) })
      .then(function (d) {
        if (!d.success) { toast(d.error || '交易失败'); return; }
        closeTrade();
        toast((TRADE_SIDE === 'buy' ? '买入成功 ' : '卖出成功 ') + qty + ' ' + (s.unit || '股') + ' @ ' + fmt(d.trade.price));
        loadAll();
      });
  }
  function round2f(n) { return Math.round(n * 100) / 100; }

  // ---------- 委托 ----------
  function loadOrders() {
    if (!me) return;
    api('/api/finance/orders?username=' + encodeURIComponent(me.username)).then(function (d) {
      if (!d.success) return;
      var list = d.orders || [];
      var box = document.getElementById('orderList');
      if (!list.length) { box.innerHTML = '<div class="text-xs text-gray-400">暂无委托</div>'; return; }
      box.innerHTML = '<table class="mini-tbl"><thead><tr><th>标的</th><th>方向</th><th>价格</th><th>数量</th><th>状态</th><th></th></tr></thead><tbody>' +
        list.map(function (o) {
          var st = o.status === 'open' ? '<span class="tag" style="background:#dbeafe;color:#1d4ed8">挂单中</span>'
            : (o.status === 'filled' ? '<span class="tag" style="background:#dcfce7;color:#15803d">已成交</span>'
            : '<span class="tag">已撤销</span>');
          var side = o.side === 'buy' ? '<span class="price-up">买入</span>' : '<span class="price-down">卖出</span>';
          var act = o.status === 'open' ? '<button class="text-[11px] text-gray-400 hover:text-red-600" onclick="cancelOrder(\'' + o.id + '\')">撤销</button>' : '';
          return '<tr><td>' + (o.icon || '') + ' ' + o.name + '</td><td>' + side + '</td><td class="tabular-nums">' + fmt(o.price) +
            '</td><td class="tabular-nums">' + o.qty + '</td><td>' + st + '</td><td>' + act + '</td></tr>';
        }).join('') + '</tbody></table>';
    });
  }
  function cancelOrder(id) {
    api('/api/finance/orders/cancel', { method: 'POST', body: JSON.stringify({ username: me.username, orderId: id }) })
      .then(function (d) {
        if (!d.success) { toast(d.error || '撤单失败'); return; }
        toast('已撤单');
        loadOrders(); loadAll();
      });
  }

  // ---------- 提醒 ----------
  var ALERT_DIR = 'above';
  function loadAlerts() {
    if (!me) return;
    api('/api/finance/alerts?username=' + encodeURIComponent(me.username)).then(function (d) {
      if (!d.success) return;
      var list = d.alerts || [];
      var box = document.getElementById('alertList');
      if (!list.length) { box.innerHTML = '<div class="text-xs text-gray-400">暂无提醒</div>'; return; }
      box.innerHTML = list.map(function (a) {
        var dir = a.dir === 'above' ? '涨到' : '跌到';
        return '<div class="pos-row"><div><span class="font-medium text-gray-900">' + (a.icon || '') + ' ' + a.name +
          '</span> <span class="text-gray-400">' + dir + ' ' + fmt(a.price) + '</span></div>' +
          '<button class="text-[11px] text-gray-400 hover:text-red-600" onclick="delAlert(\'' + a.id + '\')">删除</button></div>';
      }).join('');
    });
  }
  function delAlert(id) {
    api('/api/finance/alerts/delete', { method: 'POST', body: JSON.stringify({ username: me.username, alertId: id }) })
      .then(function (d) { if (d.success) { toast('已删除提醒'); loadAlerts(); } });
  }
  function openAlert() {
    var sel = document.getElementById('alSymbol');
    sel.innerHTML = STOCKS.map(function (s) { return '<option value="' + s.symbol + '">' + s.name + ' (' + s.symbol + ')</option>'; }).join('');
    var s = currentStock();
    if (s) { sel.value = s.symbol; document.getElementById('alPrice').value = fmt(s.price); }
    document.getElementById('alertModal').classList.add('show');
  }
  function closeAlert() { document.getElementById('alertModal').classList.remove('show'); }
  function addAlert() {
    var sym = document.getElementById('alSymbol').value;
    var price = round2f(parseFloat(document.getElementById('alPrice').value));
    if (!(price > 0)) { toast('请填写有效的提醒价格'); return; }
    api('/api/finance/alerts', { method: 'POST', body: JSON.stringify({ username: me.username, symbol: sym, dir: ALERT_DIR, price: price }) })
      .then(function (d) {
        if (!d.success) { toast(d.error || '添加失败'); return; }
        closeAlert(); toast('提醒已添加'); loadAlerts();
      });
  }

  // ---------- 创建股票 ----------
  function openCreate() {
    document.getElementById('createModal').classList.add('show');
  }
  function closeCreate() { document.getElementById('createModal').classList.remove('show'); }
  function createStock() {
    var body = {
      username: me.username,
      name: document.getElementById('csName').value.trim(),
      symbol: document.getElementById('csSymbol').value.trim(),
      basePrice: Number(document.getElementById('csPrice').value) || 100,
      volatility: (Number(document.getElementById('csVol').value) || 2) / 100,
      icon: document.getElementById('csIcon').value.trim() || '📈',
      desc: document.getElementById('csDesc').value.trim()
    };
    if (!body.name || body.symbol.length < 2) { toast('请填写名称和至少 2 位代码'); return; }
    api('/api/finance/stocks/create', { method: 'POST', body: JSON.stringify(body) }).then(function (d) {
      if (!d.success) { toast(d.error || '创建失败'); return; }
      closeCreate();
      document.getElementById('csName').value = ''; document.getElementById('csSymbol').value = '';
      toast('已创建 ' + d.stock.name);
      loadAll();
    });
  }
  function delStock(id) {
    api('/api/finance/stocks/delete', { method: 'POST', body: JSON.stringify({ username: me.username, stockId: id }) })
      .then(function (d) { if (d.success) { toast('已删除'); loadAll(); } else toast(d.error || '删除失败'); });
  }

  // ---------- 充提现 ----------
  function openMoney(mode) {
    MONEY_MODE = mode;
    document.getElementById('mmTitle').textContent = mode === 'deposit' ? '从 EC 转入投资账户' : '从投资账户转回 EC';
    document.getElementById('mmAmount').value = '';
    document.getElementById('mmConfirm').textContent = mode === 'deposit' ? '确认转入' : '确认转出';
    var u = getUser();
    document.getElementById('mmHint').textContent = mode === 'deposit'
      ? ('账户可用 EC：' + fmt(u ? u.ec : 0))
      : ('投资账户可用：' + fmt((window.__wallet && window.__wallet.cash) || 0) + ' EC');
    document.getElementById('moneyModal').classList.add('show');
  }
  function closeMoney() { document.getElementById('moneyModal').classList.remove('show'); }
  function quickAmount(v) {
    var i = document.getElementById('mmAmount');
    if (v === 0) {
      if (MONEY_MODE === 'deposit') { var u = getUser(); i.value = Math.floor(u ? u.ec : 0); }
      else { i.value = Math.floor((window.__wallet && window.__wallet.cash) || 0); }
    } else i.value = v;
  }
  function doMoney() {
    var amount = Number(document.getElementById('mmAmount').value) || 0;
    if (amount <= 0) { toast('请输入正确的金额'); return; }
    api('/api/finance/' + MONEY_MODE, { method: 'POST', body: JSON.stringify({ username: me.username, amount: amount }) })
      .then(function (d) {
        if (!d.success) { toast(d.error || '操作失败'); return; }
        closeMoney();
        toast(MONEY_MODE === 'deposit' ? '已转入 ' + fmt(amount) + ' EC' : '已转回 ' + fmt(amount) + ' EC');
        loadAll();
      });
  }

  // ---------- 交易记录 ----------
  function loadTrades() {
    if (!me) return;
    api('/api/finance/trades?username=' + encodeURIComponent(me.username)).then(function (d) {
      if (!d.success) return;
      var list = d.trades || [];
      var box = document.getElementById('tradeList');
      if (!list.length) { box.innerHTML = '<div class="text-xs text-gray-400">暂无记录</div>'; return; }
      box.innerHTML = '<table class="mini-tbl"><thead><tr><th>时间</th><th>标的</th><th>方向</th><th>价格</th><th>数量</th><th>金额</th></tr></thead><tbody>' +
        list.map(function (t) {
          var side = t.side === 'buy' ? '<span class="price-up">买入</span>' : '<span class="price-down">卖出</span>';
          var ty = t.type === 'limit' ? ' <span class="tag">限价</span>' : '';
          return '<tr><td class="text-gray-400">' + new Date(t.createdAt).toLocaleString('zh-CN', { hour12: false }).slice(5) +
            '</td><td>' + (t.icon || '') + ' ' + t.name + '</td><td>' + side + ty + '</td><td class="tabular-nums">' + fmt(t.price) +
            '</td><td class="tabular-nums">' + t.qty + '</td><td class="tabular-nums">' + fmt(t.total) + '</td></tr>';
        }).join('') + '</tbody></table>';
    });
  }

  // ---------- 事件绑定 ----------
  document.addEventListener('DOMContentLoaded', function () {
    init();
    mountNavTools();
    window.addEventListener('app:nav-rendered', mountNavTools);
    window.addEventListener('app:nav-slot-restored', mountNavTools);
    document.getElementById('searchBox').addEventListener('input', renderList);
    document.getElementById('sortSelect').addEventListener('change', renderList);
    document.getElementById('favFilter').addEventListener('click', function () {
      this.classList.toggle('active'); renderList();
    });
    document.getElementById('buyBtn').addEventListener('click', function () { openTrade('buy'); });
    document.getElementById('sellBtn').addEventListener('click', function () { openTrade('sell'); });
    document.getElementById('tmConfirm').addEventListener('click', doTrade);
    document.getElementById('tradeQty').addEventListener('input', updateTotal);
    document.getElementById('limitPrice').addEventListener('input', updateTotal);
    document.getElementById('createStockBtn').addEventListener('click', openCreate);
    document.getElementById('csConfirm').addEventListener('click', createStock);
    document.getElementById('depositBtn').addEventListener('click', function () { openMoney('deposit'); });
    document.getElementById('withdrawBtn').addEventListener('click', function () { openMoney('withdraw'); });
    document.getElementById('mmConfirm').addEventListener('click', doMoney);
    document.getElementById('alertBtn').addEventListener('click', openAlert);
    document.getElementById('alConfirm').addEventListener('click', addAlert);
    document.getElementById('sellAllBtn').addEventListener('click', function () {
      var ps = (window.__wallet && window.__wallet.positions) || [];
      if (!ps.length) { toast('当前没有持仓'); return; }
      if (!confirm('确定一键清仓全部持仓（' + ps.length + ' 个标的）？')) return;
      var jobs = ps.map(function (p) {
        return api('/api/finance/trade', { method: 'POST', body: JSON.stringify({ username: me.username, stockId: p.stockId, side: 'sell', qty: p.qty }) });
      });
      Promise.all(jobs).then(function (rs) {
        var ok = 0, bad = '';
        rs.forEach(function (d) { if (d.success) ok++; else bad = d.error || '失败'; });
        toast(ok ? ('已清仓 ' + ok + ' 个标的') : bad);
        loadAll();
      });
    });

    document.querySelectorAll('[data-chart]').forEach(function (b) {
      b.addEventListener('click', function () {
        CHART_MODE = b.getAttribute('data-chart');
        document.querySelectorAll('[data-chart]').forEach(function (x) { x.classList.toggle('active', x === b); });
        drawChart();
      });
    });
    document.querySelectorAll('[data-span]').forEach(function (b) {
      b.addEventListener('click', function () {
        SPAN = b.getAttribute('data-span');
        document.querySelectorAll('[data-span]').forEach(function (x) { x.classList.toggle('active', x === b); });
        loadKline();
      });
    });
    document.querySelectorAll('.ma-chip').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-ma');
        MA_SET[k] = !MA_SET[k];
        b.classList.toggle('active', !!MA_SET[k]);
        drawChart();
      });
    });
    document.querySelectorAll('[data-order]').forEach(function (b) {
      b.addEventListener('click', function () {
        ORDER_TYPE = b.getAttribute('data-order');
        document.querySelectorAll('[data-order]').forEach(function (x) { x.classList.toggle('active', x === b); });
        document.getElementById('limitBox').classList.toggle('hidden', ORDER_TYPE !== 'limit');
        updateTotal();
      });
    });
    document.querySelectorAll('#alertModal [data-dir]').forEach(function (b) {
      b.addEventListener('click', function () {
        ALERT_DIR = b.getAttribute('data-dir');
        document.querySelectorAll('#alertModal [data-dir]').forEach(function (x) { x.classList.toggle('active', x === b); });
      });
    });

    var cv = document.getElementById('chart');
    cv.addEventListener('mousemove', onChartMove);
    cv.addEventListener('mouseleave', onChartLeave);
    cv.addEventListener('touchstart', onChartMove, { passive: true });
    cv.addEventListener('touchmove', onChartMove, { passive: true });
    cv.addEventListener('touchend', onChartLeave);

    document.querySelectorAll('[data-span]')[1].classList.add('active');
    document.getElementById('qtSymbol').addEventListener('change', function () {
      var s = qtStock();
      if (s) document.getElementById('qtPrice').value = fmt(s.price);
      updateQt();
    });
    document.getElementById('qtPrice').addEventListener('input', updateQt);
    document.getElementById('qtQty').addEventListener('input', updateQt);
    document.getElementById('qtPriceBtn').addEventListener('click', function () {
      var s = qtStock();
      if (s) document.getElementById('qtPrice').value = fmt(s.price);
      updateQt();
    });
    document.getElementById('qtBuy').addEventListener('click', function () { doQtTrade('buy'); });
    document.getElementById('qtSell').addEventListener('click', function () { doQtTrade('sell'); });
  });
  