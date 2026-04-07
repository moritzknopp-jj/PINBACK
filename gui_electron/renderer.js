// Renderer Process for Electron GUI
// Handles UI events and communicates with backend

const els = {
  pine: document.getElementById('pine-script'),
  pair: document.getElementById('pair'),
  timeframe: document.getElementById('timeframe'),
  balance: document.getElementById('balance'),
  leverage: document.getElementById('leverage'),
  slippage: document.getElementById('slippage'),
  fees: document.getElementById('fees'),
  stopLoss: document.getElementById('stop-loss'),
  takeProfit: document.getElementById('take-profit'),
  makerFee: document.getElementById('maker-fee'),
  takerFee: document.getElementById('taker-fee'),
  spread: document.getElementById('spread'),
  multiPosition: document.getElementById('multi-position'),
  sizingMode: document.getElementById('sizing-mode'),
  fixedQty: document.getElementById('fixed-qty'),
  riskPerTrade: document.getElementById('risk-per-trade'),
  maxPositionPct: document.getElementById('max-position-pct'),
  maxDrawdownStop: document.getElementById('max-drawdown-stop'),
  dailyLossLimit: document.getElementById('daily-loss-limit'),
  seed: document.getElementById('seed'),
  strictStrategy: document.getElementById('strict-strategy'),
  graphType: document.getElementById('graph-type'),
  scriptStatus: document.getElementById('script-status'),
  validate: document.getElementById('validate'),
  run: document.getElementById('run'),
  run5: document.getElementById('run5'),
  optimize: document.getElementById('optimize'),
  stress: document.getElementById('stress'),
  walkForward: document.getElementById('walk-forward'),
  monteCarlo: document.getElementById('monte-carlo'),
  exportResults: document.getElementById('export-results'),
  exportChart: document.getElementById('export-chart'),
  loadPine: document.getElementById('load-pine'),
  loadData: document.getElementById('load-data'),
  dataFileLabel: document.getElementById('data-file-label'),
  loading: document.getElementById('loading'),
  loadingText: document.getElementById('loading-text'),
  error: document.getElementById('error'),
  tradeBody: document.getElementById('trade-body'),
  metrics: document.getElementById('metrics'),
  automationOutput: document.getElementById('automation-output'),
  conversionPreview: document.getElementById('conversion-preview'),
  originalPreview: document.getElementById('original-preview'),
  conversionContainer: document.getElementById('conversion-container'),
  unsupportedPanel: document.getElementById('unsupported-panel'),
  unsupportedBody: document.getElementById('unsupported-body'),
  chart: document.getElementById('equity-curve'),
  eventLogPanel: document.getElementById('event-log-panel'),
  eventLogBody: document.getElementById('event-log-body'),
  themeToggle: document.getElementById('theme-toggle'),
  shortcutsHelp: document.getElementById('shortcuts-help'),
  shortcutsModal: document.getElementById('shortcuts-modal'),
  closeShortcuts: document.getElementById('close-shortcuts'),
  progressContainer: document.getElementById('progress-bar-container'),
  progressFill: document.getElementById('progress-fill'),
  progressLabel: document.getElementById('progress-label'),
  historyCount: document.getElementById('history-count'),
  historyBody: document.getElementById('history-body'),
  clearHistory: document.getElementById('clear-history'),
  compareRuns: document.getElementById('compare-runs'),
  comparisonPanel: document.getElementById('comparison-panel'),
  comparisonContent: document.getElementById('comparison-content'),
  output: document.getElementById('output'),
  realismPanel: document.getElementById('realism-panel'),
  tradeCountLabel: document.getElementById('trade-count-label'),
  copyTrades: document.getElementById('copy-trades'),
  toastContainer: document.getElementById('toast-container'),
};

let selectedDataPath = null;
let currentResult = null;
let lastOptResult = null;
let lastStressResult = null;
let lastMCResult = null;
let workflowStep = 1;
let runHistory = [];
let crosshairEnabled = true;
let chartImageData = null;

els.balance.value = '10000';
els.leverage.value = '2';
els.slippage.value = '0.05';
els.fees.value = '0.04';
els.pine.value = `//@version=5
strategy("Simple MA", overlay=true)
fast = sma(close, 9)
slow = sma(close, 21)
if crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if crossunder(fast, slow)
    strategy.close("Long")`;

function setWorkflowStep(step) {
  workflowStep = step;
  document.querySelectorAll('.step').forEach(el => {
    const s = parseInt(el.dataset.step);
    el.classList.toggle('active', s <= step);
    el.classList.toggle('current', s === step);
  });
}

function setLoading(isLoading) {
  els.loading.classList.toggle('hidden', !isLoading);
  const buttons = [els.validate, els.run, els.run5, els.optimize, els.stress, els.walkForward, els.monteCarlo];
  buttons.forEach(b => { b.disabled = isLoading; });
}

function showError(message) {
  if (!message) {
    els.error.classList.add('hidden');
    els.error.textContent = '';
    return;
  }

  let hint = '';
  const msg = String(message).toLowerCase();
  if (msg.includes('empty')) hint = '\n\nHint: Paste a Pine Script strategy in the text area above.';
  else if (msg.includes('strategy.entry')) hint = '\n\nHint: Your script needs at least one strategy.entry() call. Try enabling auto-convert for indicator scripts.';
  else if (msg.includes('indicator') && msg.includes('strict')) hint = '\n\nHint: Uncheck "Strict Strategy Mode" to allow automatic indicator-to-strategy conversion.';
  else if (msg.includes('candles') || msg.includes('data')) hint = '\n\nHint: Try loading a larger dataset or using built-in sample data with more candles.';
  else if (msg.includes('balance') || msg.includes('leverage')) hint = '\n\nHint: Check that Starting Balance and Leverage are positive numbers.';
  else if (msg.includes('evaluate') || msg.includes('condition')) hint = '\n\nHint: The Pine Script contains constructs not yet supported by the parser. Try a simpler strategy.';
  else if (msg.includes('drawdown') && msg.includes('stop')) hint = '\n\nHint: The drawdown guardrail halted trading. Try increasing the Max Drawdown Stop % or disabling it (set to 0).';

  els.error.textContent = message + hint;
  els.error.classList.remove('hidden');
}

function showConversionPreview(text, originalScript) {
  if (!text) {
    els.conversionPreview.textContent = '';
    els.conversionContainer.classList.add('hidden');
    return;
  }
  if (originalScript) {
    els.originalPreview.textContent = originalScript;
  } else {
    els.originalPreview.textContent = els.pine.value.trim();
  }
  els.conversionPreview.textContent = text;
  els.conversionContainer.classList.remove('hidden');
}

function showUnsupported(diagnostics) {
  if (!diagnostics || diagnostics.length === 0) {
    els.unsupportedPanel.classList.add('hidden');
    return;
  }
  els.unsupportedPanel.classList.remove('hidden');
  els.unsupportedBody.innerHTML = diagnostics.map(d =>
    `<tr><td>L${d.line}</td><td>${d.text}</td><td>${d.hint}</td></tr>`
  ).join('');
}

function setProgress(pct, label) {
  if (pct < 0) {
    els.progressContainer.classList.add('hidden');
    return;
  }
  els.progressContainer.classList.remove('hidden');
  els.progressFill.style.width = pct + '%';
  els.progressLabel.textContent = label || '';
}

function getPayload() {
  const balance = Number(els.balance.value);
  const leverage = Number(els.leverage.value);
  const slippage = Number(els.slippage.value);
  const fees = Number(els.fees.value);
  const pineScript = els.pine.value.trim();

  if (!pineScript) {
    throw new Error('Paste or load a Pine Script strategy first.');
  }
  if (!(balance > 0)) {
    throw new Error('Starting balance must be greater than 0.');
  }
  if (!(leverage > 0)) {
    throw new Error('Leverage must be greater than 0.');
  }
  if (slippage < 0 || fees < 0) {
    throw new Error('Slippage and fees must be non-negative.');
  }

  const config = {
    pair: els.pair.value,
    timeframe: els.timeframe.value,
    balance,
    leverage,
    slippage,
    fees,
    stop_loss: Number(els.stopLoss.value) || 0,
    take_profit: Number(els.takeProfit.value) || 0,
    sizing_mode: els.sizingMode.value,
    fixed_qty: Number(els.fixedQty.value) || 0,
    risk_per_trade: Number(els.riskPerTrade.value) || 2,
    max_position_pct: Number(els.maxPositionPct.value) || 100,
    max_drawdown_stop: Number(els.maxDrawdownStop.value) || 0,
    daily_loss_limit: Number(els.dailyLossLimit.value) || 0,
    spread: Number(els.spread.value) || 0,
    multi_position: els.multiPosition.checked,
  };

  if (els.makerFee.value) config.maker_fee = Number(els.makerFee.value);
  if (els.takerFee.value) config.taker_fee = Number(els.takerFee.value);

  const payload = {
    pineScript,
    allowIndicatorConversion: !els.strictStrategy.checked,
    config,
    dataSource: selectedDataPath ? { path: selectedDataPath } : { candles: 500, startPrice: 120 }
  };

  if (els.seed.value) payload.seed = Number(els.seed.value);

  return payload;
}

function renderTrades(trades) {
  els.tradeBody.innerHTML = '';
  for (const trade of trades) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${trade.entry_time}</td>
      <td>${trade.exit_time}</td>
      <td class="${trade.direction === 'short' ? 'short-dir' : 'long-dir'}">${(trade.direction || 'long').toUpperCase()}</td>
      <td>${Number(trade.entry_price).toFixed(4)}</td>
      <td>${Number(trade.exit_price).toFixed(4)}</td>
      <td>${Number(trade.qty).toFixed(4)}</td>
      <td class="${trade.net_pnl >= 0 ? 'good' : 'bad'}">${Number(trade.net_pnl).toFixed(4)}</td>
    `;
    els.tradeBody.appendChild(tr);
  }
}

function renderMetrics(metrics) {
  const rows = [
    ['Trades', metrics.trade_count],
    ['Long', metrics.long_count || 0],
    ['Short', metrics.short_count || 0],
    ['Win Rate', `${Number(metrics.win_rate).toFixed(2)}%`],
    ['Total Profit', Number(metrics.total_profit).toFixed(4)],
    ['Ending Balance', Number(metrics.ending_balance).toFixed(4)],
    ['Max Drawdown', `${Number(metrics.max_drawdown).toFixed(2)}%`],
    ['Sharpe', Number(metrics.sharpe_ratio).toFixed(4)],
    ['Sortino', Number(metrics.sortino_ratio || 0).toFixed(4)],
    ['Calmar', Number(metrics.calmar_ratio || 0).toFixed(4)],
    ['VaR 95%', Number(metrics.var_95 || 0).toFixed(6)],
    ['CVaR 95%', Number(metrics.cvar_95 || 0).toFixed(6)],
    ['Profit Factor', metrics.profit_factor],
    ['Avg Win', Number(metrics.avg_win || 0).toFixed(4)],
    ['Avg Loss', Number(metrics.avg_loss || 0).toFixed(4)],
  ];

  if (metrics.halted) {
    rows.push(['HALTED', metrics.halt_reason || 'Risk guardrail triggered']);
  }

  // Get previous run for delta badges
  const prev = runHistory.length >= 2 ? runHistory[runHistory.length - 2] : null;
  const prevMap = {};
  if (prev) {
    prevMap['Total Profit'] = prev.metrics.total_profit;
    prevMap['Win Rate'] = prev.metrics.win_rate;
    prevMap['Sharpe'] = prev.metrics.sharpe_ratio;
    prevMap['Max Drawdown'] = prev.metrics.max_drawdown;
    prevMap['Ending Balance'] = prev.metrics.ending_balance;
  }

  els.metrics.innerHTML = rows
    .map(([k, v]) => {
      const tip = metricTooltips[k] ? ` title="${metricTooltips[k]}"` : '';
      let delta = '';
      if (prevMap[k] !== undefined) {
        const curr = parseFloat(v);
        const diff = curr - prevMap[k];
        if (!isNaN(diff) && diff !== 0) {
          const cls = (k === 'Max Drawdown' ? diff < 0 : diff > 0) ? 'good' : 'bad';
          delta = `<span class="metric-delta ${cls}">${diff > 0 ? '+' : ''}${diff.toFixed(2)}</span>`;
        }
      }
      return `<div class="metric"${tip}><span>${k}</span><strong>${v}</strong>${delta}</div>`;
    })
    .join('');
}

function renderEventLog(events) {
  if (!events || events.length === 0) {
    els.eventLogPanel.classList.add('hidden');
    return;
  }
  els.eventLogPanel.classList.remove('hidden');
  els.eventLogBody.innerHTML = events.map(e => {
    const details = Object.entries(e).filter(([k]) => !['bar','timestamp','type'].includes(k))
      .map(([k,v]) => `${k}=${typeof v === 'number' ? Number(v).toFixed(4) : v}`).join(', ');
    return `<tr><td>${e.bar}</td><td>${e.timestamp}</td><td>${e.type}</td><td>${details}</td></tr>`;
  }).join('');
}

function renderScriptStatus(meta) {
  if (!meta) {
    els.scriptStatus.textContent = 'No run yet';
    return;
  }
  if (meta.auto_converted) {
    els.scriptStatus.textContent = `Converted indicator -> strategy (${meta.script_type})`;
    showConversionPreview(meta.converted_script || 'Converted script available');
    return;
  }
  if (meta.compatibility_fallback_used) {
    els.scriptStatus.textContent = `Fallback mode (${meta.script_type})`;
    return;
  }
  els.scriptStatus.textContent = `Accepted ${meta.script_type} script`;
  showConversionPreview('');
  // Show unsupported construct diagnostics
  showUnsupported(meta.unsupported_constructs);
}

function computeReturns(values) {
  const returns = [];
  for (let i = 1; i < values.length; i += 1) {
    if (values[i - 1] !== 0) {
      returns.push((values[i] - values[i - 1]) / values[i - 1]);
    }
  }
  return returns;
}

// ── Canvas sizing ────────────────────────────────────────────

function resizeCanvas() {
  const canvas = els.chart;
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.floor(rect.width);
  const h = 300;
  if (w < 1) return; // tab is hidden
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
}

// ── Chart rendering ──────────────────────────────────────────

function renderChart(equityCurve, trades, extraData) {
  const canvas = els.chart;
  resizeCanvas();
  if (canvas.width < 1 || canvas.height < 1) return; // tab hidden
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.width / dpr;
  const H = canvas.height / dpr;
  ctx.clearRect(0, 0, W, H);

  const graphType = els.graphType.value;
  const pad = 24;

  const isLight = document.body.classList.contains('light-theme');
  ctx.fillStyle = isLight ? '#fafafa' : '#121212';
  ctx.fillRect(0, 0, W, H);

  const drawLineSeries = (series, color, fillArea) => {
    if (!series || series.length < 2) return;
    const min = Math.min(...series);
    const max = Math.max(...series);
    const spread = Math.max(max - min, 1e-9);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    series.forEach((value, i) => {
      const x = pad + (i / Math.max(series.length - 1, 1)) * (W - pad * 2);
      const y = H - pad - ((value - min) / spread) * (H - pad * 2);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    if (fillArea) {
      ctx.lineTo(W - pad, H - pad);
      ctx.lineTo(pad, H - pad);
      ctx.closePath();
      ctx.fillStyle = color.replace(')', ',0.18)').replace('rgb', 'rgba');
      ctx.fill();
    }
  };

  const drawBars = (series, colorFn) => {
    if (!series || series.length === 0) return;
    const min = Math.min(0, ...series);
    const max = Math.max(0, ...series);
    const spread = Math.max(max - min, 1e-9);
    const barWidth = (W - pad * 2) / Math.max(series.length, 1);
    for (let i = 0; i < series.length; i += 1) {
      const v = series[i];
      const x = pad + i * barWidth;
      const y0 = H - pad - ((0 - min) / spread) * (H - pad * 2);
      const yv = H - pad - ((v - min) / spread) * (H - pad * 2);
      const h = y0 - yv;
      ctx.fillStyle = colorFn(v);
      ctx.fillRect(x, h >= 0 ? yv : y0, Math.max(1, barWidth - 1), Math.max(1, Math.abs(h)));
    }
  };

  const labelColor = isLight ? '#555' : '#aaa';

  const drawLabel = (text, x, y, color) => {
    ctx.fillStyle = color || labelColor;
    ctx.font = '11px Segoe UI, Arial';
    ctx.fillText(text, x, y);
  };

  // Draw axes
  ctx.strokeStyle = isLight ? '#ddd' : '#2a2a2a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, pad - 4);
  ctx.lineTo(pad, H - pad);
  ctx.lineTo(W - pad, H - pad);
  ctx.stroke();

  if (!equityCurve || equityCurve.length < 2) {
    if (!['opt-heatmap', 'mc-fan', 'radar'].includes(graphType)) {
      if (canvas.width > 0 && canvas.height > 0) chartImageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return;
    }
  }

  const values = (equityCurve || []).map((p) => Number(p.equity));

  const saveImg = () => { if (canvas.width > 0 && canvas.height > 0) chartImageData = ctx.getImageData(0, 0, canvas.width, canvas.height); };

  if (graphType === 'equity-line') {
    drawLineSeries(values, 'rgb(0,255,136)', false);
    drawLabel('Equity Curve', pad, 14, '#00ff88');
    saveImg(); return;
  }
  if (graphType === 'equity-area') {
    drawLineSeries(values, 'rgb(0,255,136)', true);
    drawLabel('Equity Curve (Area)', pad, 14, '#00ff88');
    saveImg(); return;
  }

  if (graphType === 'drawdown' || graphType === 'underwater') {
    let peak = values[0];
    const drawdown = values.map((v) => { peak = Math.max(peak, v); return ((v - peak) / peak) * 100; });
    drawLineSeries(drawdown, 'rgb(255,125,125)', graphType === 'underwater');
    drawLabel('Drawdown %', pad, 14, '#ff7d7d');
    saveImg(); return;
  }

  if (graphType === 'returns-hist') {
    const returns = computeReturns(values);
    const bins = 24;
    const mn = Math.min(...returns, -0.01);
    const mx = Math.max(...returns, 0.01);
    const step = (mx - mn) / bins;
    const counts = new Array(bins).fill(0);
    for (const r of returns) { const idx = Math.min(bins - 1, Math.max(0, Math.floor((r - mn) / step))); counts[idx] += 1; }
    drawBars(counts, () => '#66d9ff');
    drawLabel('Returns Distribution', pad, 14, '#66d9ff');
    saveImg(); return;
  }

  if (graphType === 'pnl-bars') {
    const pnl = (trades || []).map((t) => Number(t.net_pnl));
    drawBars(pnl.length ? pnl : [0], (v) => (v >= 0 ? '#67ff8e' : '#ff7d7d'));
    drawLabel('Trade P&L', pad, 14, '#ddd');
    saveImg(); return;
  }

  if (graphType === 'rolling-vol') {
    const returns = computeReturns(values);
    const windowSize = 20;
    const rollingVol = returns.map((_r, i) => {
      if (i + 1 < windowSize) return 0;
      const slice = returns.slice(i + 1 - windowSize, i + 1);
      const avg = slice.reduce((a, b) => a + b, 0) / slice.length;
      const variance = slice.reduce((acc, x) => acc + (x - avg) ** 2, 0) / slice.length;
      return Math.sqrt(variance) * Math.sqrt(252);
    });
    drawLineSeries(rollingVol, 'rgb(255,224,102)', false);
    drawLabel('Rolling Volatility (20-bar)', pad, 14, '#ffe066');
    saveImg(); return;
  }

  if (graphType === 'cum-returns') {
    const base = values[0] || 1;
    const cum = values.map((v) => ((v - base) / base) * 100);
    drawLineSeries(cum, 'rgb(102,217,255)', false);
    drawLabel('Cumulative Returns %', pad, 14, '#66d9ff');
    saveImg(); return;
  }

  if (graphType === 'streaks') {
    const pnl = (trades || []).map((t) => Number(t.net_pnl));
    const streaks = [];
    let streak = 0;
    for (const p of pnl) {
      if (p > 0) streak = streak >= 0 ? streak + 1 : 1;
      else if (p < 0) streak = streak <= 0 ? streak - 1 : -1;
      else streak = 0;
      streaks.push(streak);
    }
    drawBars(streaks.length ? streaks : [0], (v) => (v >= 0 ? '#67ff8e' : '#ff7d7d'));
    drawLabel('Win/Loss Streaks', pad, 14, '#ddd');
    saveImg(); return;
  }

  if (graphType === 'trade-duration') {
    const durations = (trades || []).map((t) => {
      const entry = new Date(t.entry_time).getTime();
      const exit = new Date(t.exit_time).getTime();
      return Math.max(0, (exit - entry) / 60000);
    });
    drawBars(durations.length ? durations : [0], () => '#b39dff');
    drawLabel('Trade Durations (min)', pad, 14, '#b39dff');
    saveImg(); return;
  }

  if (graphType === 'monthly-heatmap') {
    renderMonthlyHeatmap(ctx, canvas, equityCurve, pad, W, H);
    saveImg(); return;
  }

  if (graphType === 'candlestick') {
    renderCandlestickChart(ctx, canvas, extraData, trades, pad, W, H);
    saveImg(); return;
  }

  if (graphType === 'exposure') {
    renderExposureChart(ctx, canvas, extraData, pad, W, H);
    saveImg(); return;
  }

  if (graphType === 'long-short-stack') {
    renderLongShortStack(ctx, canvas, trades, pad, W, H);
    saveImg(); return;
  }

  if (graphType === 'param-surface') {
    renderParamSurface(ctx, canvas, pad, W, H);
    saveImg(); return;
  }

  if (graphType === 'opt-heatmap') {
    renderOptHeatmap(ctx, canvas, pad, W, H);
    saveImg(); return;
  }

  if (graphType === 'mc-fan') {
    renderMCFan(ctx, canvas, pad, W, H);
    saveImg(); return;
  }

  if (graphType === 'radar') {
    renderRadarChart(ctx, canvas, pad, W, H);
    saveImg(); return;
  }

  drawLineSeries(values, 'rgb(0,255,136)', false);
  saveImg();
}

// ── Monthly Returns Heatmap ──
function renderMonthlyHeatmap(ctx, canvas, equityCurve, pad, W, H) {
  if (!equityCurve || equityCurve.length < 2) return;

  const monthly = {};
  let prevEq = Number(equityCurve[0].equity);
  for (let i = 1; i < equityCurve.length; i++) {
    const ts = equityCurve[i].timestamp || '';
    const ym = ts.slice(0, 7);
    if (!ym) continue;
    const eq = Number(equityCurve[i].equity);
    if (!monthly[ym]) monthly[ym] = { start: prevEq, end: eq };
    else monthly[ym].end = eq;
    prevEq = eq;
  }

  const entries = Object.entries(monthly).map(([ym, v]) => ({
    label: ym,
    ret: ((v.end - v.start) / Math.max(v.start, 1)) * 100
  }));

  if (entries.length === 0) return;

  const cols = Math.min(12, entries.length);
  const rows = Math.ceil(entries.length / cols);
  const cellW = (W - pad * 2) / cols;
  const cellH = Math.min(40, (H - pad * 2) / rows);
  const maxAbs = Math.max(1, ...entries.map(e => Math.abs(e.ret)));

  entries.forEach((e, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * cellW;
    const y = pad + 16 + row * cellH;
    const intensity = Math.min(1, Math.abs(e.ret) / maxAbs);
    if (e.ret >= 0) ctx.fillStyle = `rgba(0,255,100,${0.15 + intensity * 0.7})`;
    else ctx.fillStyle = `rgba(255,80,80,${0.15 + intensity * 0.7})`;
    ctx.fillRect(x + 1, y + 1, cellW - 2, cellH - 2);

    ctx.fillStyle = '#fff';
    ctx.font = '9px Segoe UI';
    ctx.fillText(e.label, x + 3, y + 12);
    ctx.fillText(`${e.ret >= 0 ? '+' : ''}${e.ret.toFixed(1)}%`, x + 3, y + cellH - 4);
  });

  ctx.fillStyle = '#aaa';
  ctx.font = '11px Segoe UI';
  ctx.fillText('Monthly Returns Heatmap', pad, 14);
}

// ── Candlestick Chart ──
function renderCandlestickChart(ctx, canvas, extraData, trades, pad, W, H) {
  const candles = extraData && extraData.candles;
  if (!candles || candles.length === 0) {
    ctx.fillStyle = '#666';
    ctx.font = '12px Segoe UI';
    ctx.fillText('Candlestick data not available - run a backtest first', pad, H / 2);
    return;
  }

  const rightPad = 60; // room for price axis
  const chartW = W - pad - rightPad;
  const allPrices = candles.flatMap(c => [c.high, c.low]);
  const minP = Math.min(...allPrices);
  const maxP = Math.max(...allPrices);
  const spread = Math.max(maxP - minP, 1e-9);
  const barW = chartW / candles.length;
  const bodyW = Math.min(Math.max(1, barW - 2), 12);

  const toY = (p) => H - pad - ((p - minP) / spread) * (H - pad * 2 - 16);

  // Grid lines
  const isLight = document.body.classList.contains('light-theme');
  const gridLevels = 5;
  ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  for (let g = 0; g <= gridLevels; g++) {
    const pVal = minP + (g / gridLevels) * spread;
    const gy = toY(pVal);
    ctx.beginPath(); ctx.moveTo(pad, gy); ctx.lineTo(pad + chartW, gy); ctx.stroke();
    // Price label on right axis
    ctx.fillStyle = isLight ? '#888' : '#666';
    ctx.font = '9px Segoe UI';
    ctx.fillText(pVal.toFixed(2), pad + chartW + 6, gy + 3);
  }
  ctx.setLineDash([]);

  // Candle bodies + wicks
  candles.forEach((c, i) => {
    const x = pad + i * barW;
    const cx = x + barW / 2;
    const bx = cx - bodyW / 2;
    const bull = c.close >= c.open;

    // Wick
    ctx.strokeStyle = bull ? '#22aa55' : '#aa3333';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, toY(c.high));
    ctx.lineTo(cx, toY(c.low));
    ctx.stroke();

    // Body
    const bodyTop = toY(Math.max(c.open, c.close));
    const bodyBot = toY(Math.min(c.open, c.close));
    const bodyH = Math.max(1, bodyBot - bodyTop);
    if (bull) {
      ctx.fillStyle = '#0e0e18';
      ctx.fillRect(bx, bodyTop, bodyW, bodyH);
      ctx.strokeStyle = '#00cc66';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, bodyTop, bodyW, bodyH);
    } else {
      ctx.fillStyle = '#cc3333';
      ctx.fillRect(bx, bodyTop, bodyW, bodyH);
      ctx.strokeStyle = '#992222';
      ctx.lineWidth = 0.5;
      ctx.strokeRect(bx, bodyTop, bodyW, bodyH);
    }
  });

  // Trade markers
  if (trades && trades.length > 0) {
    const tsMap = {};
    candles.forEach((c, i) => { tsMap[c.timestamp] = i; });
    const markerR = Math.max(2, Math.min(4, barW / 3));

    for (const t of trades) {
      const ei = tsMap[t.entry_time];
      const xi2 = tsMap[t.exit_time];
      if (ei !== undefined) {
        const x = pad + ei * barW + barW / 2;
        const y = toY(t.entry_price);
        ctx.fillStyle = t.direction === 'short' ? '#ff6600' : '#00ff66';
        ctx.beginPath(); ctx.arc(x, y, markerR, 0, Math.PI * 2); ctx.fill();
        if (barW > 6) {
          ctx.fillStyle = '#fff'; ctx.font = '8px Segoe UI';
          ctx.fillText(t.direction === 'short' ? 'S' : 'L', x - 3, y - markerR - 2);
        }
      }
      if (xi2 !== undefined) {
        const x = pad + xi2 * barW + barW / 2;
        const y = toY(t.exit_price);
        ctx.fillStyle = t.net_pnl >= 0 ? '#00ff66' : '#ff3333';
        ctx.beginPath();
        ctx.moveTo(x - markerR, y - markerR); ctx.lineTo(x + markerR, y); ctx.lineTo(x - markerR, y + markerR); ctx.closePath();
        ctx.fill();
      }
    }
  }

  // Bar count badge
  ctx.fillStyle = isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(W - rightPad - 70, H - pad - 22, 64, 18, 4);
  else ctx.rect(W - rightPad - 70, H - pad - 22, 64, 18);
  ctx.fill();
  ctx.fillStyle = isLight ? '#888' : '#555';
  ctx.font = '9px Segoe UI';
  ctx.fillText(candles.length + ' bars', W - rightPad - 62, H - pad - 9);

  ctx.fillStyle = '#aaa'; ctx.font = '11px Segoe UI';
  ctx.fillText('Candlestick + Trade Markers', pad, 14);
}

// ── Exposure Over Time ──
function renderExposureChart(ctx, canvas, extraData, pad, W, H) {
  const curve = extraData && extraData.exposure_curve;
  if (!curve || curve.length === 0) {
    ctx.fillStyle = '#666'; ctx.font = '12px Segoe UI';
    ctx.fillText('Exposure data not available - run a backtest first', pad, H / 2);
    return;
  }

  const exposures = curve.map(e => e.direction === 'short' ? -e.exposure : e.exposure);

  const min = Math.min(0, ...exposures);
  const max = Math.max(0, ...exposures);
  const spread = Math.max(max - min, 1e-9);
  const width = (W - pad * 2) / Math.max(exposures.length, 1);
  for (let i = 0; i < exposures.length; i++) {
    const v = exposures[i];
    const x = pad + i * width;
    const y0 = H - pad - ((0 - min) / spread) * (H - pad * 2);
    const yv = H - pad - ((v - min) / spread) * (H - pad * 2);
    const h = y0 - yv;
    ctx.fillStyle = v >= 0 ? '#4488ff' : '#ff8844';
    ctx.fillRect(x, h >= 0 ? yv : y0, Math.max(1, width - 1), Math.max(1, Math.abs(h)));
  }

  ctx.fillStyle = '#aaa'; ctx.font = '11px Segoe UI';
  ctx.fillText('Position Exposure % (positive=long, negative=short)', pad, 14);
}

// ── Long vs Short Stacked Bar ──
function renderLongShortStack(ctx, canvas, trades, pad, W, H) {
  if (!trades || trades.length === 0) {
    ctx.fillStyle = '#666'; ctx.font = '12px Segoe UI';
    ctx.fillText('No trades to display', pad, H / 2);
    return;
  }

  // Accumulate P&L per trade, separated by direction
  const longPnl = [];
  const shortPnl = [];
  trades.forEach((t, i) => {
    const dir = t.direction || 'long';
    longPnl.push(dir === 'long' ? Number(t.net_pnl) : 0);
    shortPnl.push(dir === 'short' ? Number(t.net_pnl) : 0);
  });

  const maxVal = Math.max(1, ...trades.map(t => Math.abs(Number(t.net_pnl))));
  const barW = (W - pad * 2) / trades.length;
  const midY = H / 2;
  const scale = (H / 2 - pad) / maxVal;

  trades.forEach((t, i) => {
    const x = pad + i * barW;
    const lv = longPnl[i];
    const sv = shortPnl[i];

    if (lv !== 0) {
      const h = Math.abs(lv) * scale;
      const y = lv >= 0 ? midY - h : midY;
      ctx.fillStyle = '#00cc66';
      ctx.fillRect(x + 1, y, Math.max(1, barW - 2), h);
    }
    if (sv !== 0) {
      const h = Math.abs(sv) * scale;
      const y = sv >= 0 ? midY - h : midY;
      ctx.fillStyle = '#ff8844';
      ctx.fillRect(x + 1, y, Math.max(1, barW - 2), h);
    }
  });

  // Zero line
  ctx.strokeStyle = '#555';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, midY);
  ctx.lineTo(W - pad, midY);
  ctx.stroke();

  // Legend
  ctx.fillStyle = '#00cc66'; ctx.fillRect(pad, 20, 10, 10);
  ctx.fillStyle = '#aaa'; ctx.font = '10px Segoe UI'; ctx.fillText('Long', pad + 14, 29);
  ctx.fillStyle = '#ff8844'; ctx.fillRect(pad + 55, 20, 10, 10);
  ctx.fillStyle = '#aaa'; ctx.fillText('Short', pad + 69, 29);

  ctx.fillStyle = '#aaa'; ctx.font = '11px Segoe UI';
  ctx.fillText('Long vs Short P&L per Trade', pad, 14);
}

// ── Parameter Surface Chart ──
function renderParamSurface(ctx, canvas, pad, W, H) {
  if (!lastOptResult || !lastOptResult.top) {
    ctx.fillStyle = '#666'; ctx.font = '12px Segoe UI';
    ctx.fillText('Run Optimize Params first to see parameter surface', pad, H / 2);
    return;
  }

  const data = lastOptResult.top;
  const leverages = [...new Set(data.map(d => d.params.leverage))].sort((a,b) => a - b);
  const slippages = [...new Set(data.map(d => d.params.slippage))].sort((a,b) => a - b);

  const profitMap = {};
  data.forEach(d => {
    const key = `${d.params.leverage}_${d.params.slippage}`;
    if (!profitMap[key]) profitMap[key] = [];
    profitMap[key].push(Number(d.metrics.total_profit));
  });

  const allProfits = data.map(d => Number(d.metrics.total_profit));
  const minP = Math.min(...allProfits);
  const maxP = Math.max(...allProfits);
  const spread = Math.max(maxP - minP, 1e-9);

  const cols = leverages.length;
  const rows = slippages.length;
  const cellW = (W - pad * 3) / Math.max(cols, 1);
  const cellH = (H - pad * 3) / Math.max(rows, 1);

  const isoX = 8;
  const isoY = -4;

  leverages.forEach((lev, ci) => {
    slippages.forEach((slip, ri) => {
      const key = `${lev}_${slip}`;
      const profits = profitMap[key] || [0];
      const avgProfit = profits.reduce((a, b) => a + b, 0) / profits.length;
      const norm = (avgProfit - minP) / spread;

      const x = pad + ci * cellW;
      const y = pad + 24 + ri * cellH;

      const elevation = norm * 20;
      const r = Math.round(255 * (1 - norm));
      const g = Math.round(255 * norm);
      const baseColor = `rgb(${r},${g},80)`;

      ctx.fillStyle = `rgba(0,0,0,0.3)`;
      ctx.fillRect(x + isoX, y + isoY + elevation, cellW - 2, cellH - 2);

      ctx.fillStyle = baseColor;
      ctx.fillRect(x, y - elevation, cellW - 2, cellH - 2);

      ctx.fillStyle = '#fff'; ctx.font = '8px Segoe UI';
      ctx.fillText(`$${avgProfit.toFixed(0)}`, x + 3, y - elevation + 12);
    });
  });

  ctx.fillStyle = '#aaa'; ctx.font = '11px Segoe UI';
  ctx.fillText('Parameter Surface (Leverage × Slippage → Profit)', pad, 14);
}

// ── Optimization Heatmap ──
function renderOptHeatmap(ctx, canvas, pad, W, H) {
  if (!lastOptResult || !lastOptResult.top) {
    ctx.fillStyle = '#666'; ctx.font = '12px Segoe UI';
    ctx.fillText('Run Optimize Params first to see heatmap', pad, H / 2);
    return;
  }

  const data = lastOptResult.top;
  const leverages = [...new Set(data.map(d => d.params.leverage))].sort((a,b) => a - b);
  const slippages = [...new Set(data.map(d => d.params.slippage))].sort((a,b) => a - b);

  const cols = leverages.length || 1;
  const rows = slippages.length || 1;
  const cellW = (W - pad * 2) / cols;
  const cellH = (H - pad * 2 - 20) / rows;

  const profitMap = {};
  data.forEach(d => {
    const key = `${d.params.leverage}_${d.params.slippage}`;
    profitMap[key] = Number(d.metrics.total_profit);
  });

  const allProfits = Object.values(profitMap);
  const maxProfit = Math.max(1, ...allProfits.map(Math.abs));

  leverages.forEach((lev, ci) => {
    slippages.forEach((slip, ri) => {
      const key = `${lev}_${slip}`;
      const profit = profitMap[key] || 0;
      const x = pad + ci * cellW;
      const y = pad + 20 + ri * cellH;
      const intensity = Math.min(1, Math.abs(profit) / maxProfit);

      if (profit >= 0) ctx.fillStyle = `rgba(0,200,100,${0.1 + intensity * 0.8})`;
      else ctx.fillStyle = `rgba(200,50,50,${0.1 + intensity * 0.8})`;
      ctx.fillRect(x + 1, y + 1, cellW - 2, cellH - 2);

      ctx.fillStyle = '#fff'; ctx.font = '9px Segoe UI';
      ctx.fillText(`L:${lev}`, x + 3, y + 13);
      ctx.fillText(`S:${slip}`, x + 3, y + 24);
      ctx.fillText(`$${profit.toFixed(1)}`, x + 3, y + cellH - 4);
    });
  });

  ctx.fillStyle = '#aaa'; ctx.font = '11px Segoe UI';
  ctx.fillText('Optimization Heatmap (Leverage x Slippage)', pad, 14);
}

// ── Monte Carlo Fan Chart ──
function renderMCFan(ctx, canvas, pad, W, H) {
  if (!lastMCResult || !lastMCResult.curves) {
    ctx.fillStyle = '#666'; ctx.font = '12px Segoe UI';
    ctx.fillText('Run Monte Carlo first to see fan chart', pad, H / 2);
    return;
  }

  const curves = lastMCResult.curves;
  const maxLen = Math.max(...curves.map(c => c.length));
  const allVals = curves.flat();
  const minV = Math.min(...allVals);
  const maxV = Math.max(...allVals);
  const spread = Math.max(maxV - minV, 1e-9);

  const toX = (i) => pad + (i / Math.max(maxLen - 1, 1)) * (W - pad * 2);
  const toY = (v) => H - pad - ((v - minV) / spread) * (H - pad * 2);

  curves.forEach((curve, ci) => {
    const alpha = ci === 0 ? 0.9 : 0.15;
    ctx.strokeStyle = ci === 0 ? '#00ff88' : `rgba(100,180,255,${alpha})`;
    ctx.lineWidth = ci === 0 ? 2 : 1;
    ctx.beginPath();
    curve.forEach((v, i) => {
      if (i === 0) ctx.moveTo(toX(i), toY(v)); else ctx.lineTo(toX(i), toY(v));
    });
    ctx.stroke();
  });

  if (lastMCResult.percentiles) {
    const p = lastMCResult.percentiles;
    ctx.fillStyle = '#aaa'; ctx.font = '10px Segoe UI';
    ctx.fillText(`P5: $${p.p5_balance.toFixed(0)}  P50: $${p.p50_balance.toFixed(0)}  P95: $${p.p95_balance.toFixed(0)}`, pad, H - 6);
  }

  ctx.fillStyle = '#aaa'; ctx.font = '11px Segoe UI';
  ctx.fillText(`Monte Carlo Fan (${curves.length} simulations)`, pad, 14);
}

// ── Scenario Radar Chart ──
function renderRadarChart(ctx, canvas, pad, W, H) {
  if (!lastStressResult || !lastStressResult.results) {
    ctx.fillStyle = '#666'; ctx.font = '12px Segoe UI';
    ctx.fillText('Run Stress Tests first to see radar chart', pad, H / 2);
    return;
  }

  const scenarios = lastStressResult.results;
  const metrics = ['total_profit', 'win_rate', 'sharpe_ratio', 'max_drawdown', 'profit_factor'];
  const labels = ['Profit', 'Win%', 'Sharpe', 'MaxDD', 'PF'];
  const centerX = W / 2;
  const centerY = H / 2 + 10;
  const radius = Math.min(W, H) / 2 - pad - 20;
  const angleStep = (Math.PI * 2) / metrics.length;

  const maxVals = metrics.map(m => {
    const vals = scenarios.map(s => Math.abs(Number(s.metrics[m]) || 0));
    return Math.max(1e-9, ...vals);
  });

  for (let ring = 0.25; ring <= 1; ring += 0.25) {
    ctx.strokeStyle = '#333'; ctx.lineWidth = 0.5;
    ctx.beginPath();
    metrics.forEach((_, i) => {
      const angle = i * angleStep - Math.PI / 2;
      const x = centerX + Math.cos(angle) * radius * ring;
      const y = centerY + Math.sin(angle) * radius * ring;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath(); ctx.stroke();
  }

  ctx.fillStyle = '#aaa'; ctx.font = '10px Segoe UI';
  metrics.forEach((_, i) => {
    const angle = i * angleStep - Math.PI / 2;
    const x = centerX + Math.cos(angle) * (radius + 14);
    const y = centerY + Math.sin(angle) * (radius + 14);
    ctx.fillText(labels[i], x - 12, y + 4);
  });

  const colors = ['#00ff88', '#ff6644', '#4488ff', '#ffcc00', '#cc66ff'];
  scenarios.forEach((s, si) => {
    ctx.strokeStyle = colors[si % colors.length];
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    metrics.forEach((m, mi) => {
      const val = Math.abs(Number(s.metrics[m]) || 0) / maxVals[mi];
      const angle = mi * angleStep - Math.PI / 2;
      const x = centerX + Math.cos(angle) * radius * Math.min(val, 1);
      const y = centerY + Math.sin(angle) * radius * Math.min(val, 1);
      if (mi === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath(); ctx.stroke();

    ctx.fillStyle = colors[si % colors.length];
    ctx.fillText(s.scenario, pad + si * 80, H - 6);
  });

  ctx.fillStyle = '#aaa'; ctx.font = '11px Segoe UI';
  ctx.fillText('Scenario Comparison Radar', pad, 14);
}

// ── Summary table renderers ──────────────────────────────────

function renderAutomationSummary(result) {
  const runMetrics = result.runs
    .map((run, i) => {
      const m = run.metrics;
      return `<tr><td>${i + 1}</td><td>${Number(m.total_profit).toFixed(4)}</td><td>${Number(m.win_rate).toFixed(2)}%</td><td>${Number(m.max_drawdown).toFixed(2)}%</td><td>${Number(m.sharpe_ratio).toFixed(4)}</td></tr>`;
    })
    .join('');

  els.automationOutput.innerHTML = `
    <h3>Automation Results</h3>
    <p>Saved reports to: ${result.saved.reports_dir}</p>
    <table>
      <thead><tr><th>Run</th><th>Total Profit</th><th>Win Rate</th><th>Max DD</th><th>Sharpe</th></tr></thead>
      <tbody>${runMetrics}</tbody>
    </table>
  `;
}

function renderOptimizationSummary(result) {
  lastOptResult = result;
  const rows = (result.top || [])
    .map((row, i) => {
      const m = row.metrics;
      return `<tr>
        <td>${i + 1}</td>
        <td>${row.params.leverage}</td>
        <td>${row.params.slippage}</td>
        <td>${row.params.fees}</td>
        <td>${Number(m.total_profit).toFixed(4)}</td>
        <td>${Number(m.sharpe_ratio).toFixed(4)}</td>
        <td>${Number(m.max_drawdown).toFixed(2)}%</td>
      </tr>`;
    })
    .join('');

  els.automationOutput.innerHTML = `
    <h3>Optimization Results</h3>
    <p>Tested combinations: ${result.count} | Select "Optimization Heatmap" in chart type to visualize</p>
    <table>
      <thead><tr><th>Rank</th><th>Lev</th><th>Slip</th><th>Fees</th><th>Profit</th><th>Sharpe</th><th>Max DD</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function renderStressSummary(result) {
  lastStressResult = result;
  const rows = (result.results || [])
    .map((row) => {
      const m = row.metrics;
      return `<tr>
        <td>${row.scenario}</td>
        <td>${Number(row.config.leverage).toFixed(4)}</td>
        <td>${Number(row.config.slippage).toFixed(4)}</td>
        <td>${Number(row.config.fees).toFixed(4)}</td>
        <td>${Number(m.total_profit).toFixed(4)}</td>
        <td>${Number(m.win_rate).toFixed(2)}%</td>
        <td>${Number(m.max_drawdown).toFixed(2)}%</td>
      </tr>`;
    })
    .join('');

  els.automationOutput.innerHTML = `
    <h3>Stress Test Results</h3>
    <p>Scenarios: ${result.count} | Select "Scenario Radar" in chart type to visualize</p>
    <table>
      <thead><tr><th>Scenario</th><th>Lev</th><th>Slip</th><th>Fees</th><th>Profit</th><th>Win Rate</th><th>Max DD</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function renderWalkForwardSummary(result) {
  const rows = (result.windows || [])
    .map((row) => {
      const tm = row.test_metrics;
      return `<tr>
        <td>${row.window}</td>
        <td>${Number(row.best_params.leverage).toFixed(4)}</td>
        <td>${Number(row.best_params.slippage).toFixed(4)}</td>
        <td>${Number(row.best_params.fees).toFixed(4)}</td>
        <td>${Number(tm.total_profit).toFixed(4)}</td>
        <td>${Number(tm.sharpe_ratio).toFixed(4)}</td>
        <td>${Number(tm.max_drawdown).toFixed(2)}%</td>
      </tr>`;
    })
    .join('');

  const s = result.summary || {};
  els.automationOutput.innerHTML = `
    <h3>Walk-Forward Results</h3>
    <p>Windows: ${result.count} | Avg Test Profit: ${Number(s.avg_test_profit || 0).toFixed(4)} | Avg Sharpe: ${Number(s.avg_test_sharpe || 0).toFixed(4)} | Avg Max DD: ${Number(s.avg_test_drawdown || 0).toFixed(2)}%</p>
    <table>
      <thead><tr><th>Window</th><th>Lev</th><th>Slip</th><th>Fees</th><th>Test Profit</th><th>Test Sharpe</th><th>Test Max DD</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function renderMonteCarloSummary(result) {
  lastMCResult = result;
  const p = result.percentiles || {};
  const simRows = (result.sim_metrics || []).slice(0, 20)
    .map(s => `<tr><td>${s.sim}</td><td>${Number(s.ending_balance).toFixed(2)}</td><td>${Number(s.total_return_pct).toFixed(2)}%</td><td>${Number(s.max_drawdown).toFixed(2)}%</td></tr>`)
    .join('');

  els.automationOutput.innerHTML = `
    <h3>Monte Carlo Results</h3>
    <p>Simulations: ${result.simulations} | Select "Monte Carlo Fan" in chart type to visualize</p>
    <div class="mc-percentiles">
      <div class="metric"><span>P5 Balance</span><strong>${Number(p.p5_balance || 0).toFixed(2)}</strong></div>
      <div class="metric"><span>P25 Balance</span><strong>${Number(p.p25_balance || 0).toFixed(2)}</strong></div>
      <div class="metric"><span>P50 Balance</span><strong>${Number(p.p50_balance || 0).toFixed(2)}</strong></div>
      <div class="metric"><span>P75 Balance</span><strong>${Number(p.p75_balance || 0).toFixed(2)}</strong></div>
      <div class="metric"><span>P95 Balance</span><strong>${Number(p.p95_balance || 0).toFixed(2)}</strong></div>
      <div class="metric"><span>P95 Drawdown</span><strong>${Number(p.p95_drawdown || 0).toFixed(2)}%</strong></div>
    </div>
    <table>
      <thead><tr><th>Sim</th><th>End Balance</th><th>Return %</th><th>Max DD %</th></tr></thead>
      <tbody>${simRows}</tbody>
    </table>
  `;
}

// ── Action handlers ──────────────────────────────────────────

async function runSingle() {
  try {
    showError('');
    setLoading(true);
    setWorkflowStep(4);
    setProgress(20, 'Parsing script...');
    const payload = getPayload();
    setProgress(40, 'Running backtest...');
    const data = await window.api.runBacktest(payload);
    currentResult = data;
    setProgress(70, 'Rendering results...');
    showOutput();
    renderTrades(data.trades);
    renderMetrics(data.metrics);
    renderChart(data.equity_curve, data.trades, data);
    renderScriptStatus(data.meta);
    renderEventLog(data.event_log);
    els.automationOutput.innerHTML = '';
    els.tradeCountLabel.textContent = data.trades.length + ' trades';
    const checks = checkRealism(data.metrics, data.trades);
    renderRealismCard(checks);
    addToHistory(data);
    setProgress(100, 'Complete');
    setWorkflowStep(5);
    switchTab('overview');
    saveWorkspaceState();
    showToast('Backtest complete — ' + data.metrics.trade_count + ' trades', 'success');
    setTimeout(() => setProgress(-1), 1500);
  } catch (err) {
    showError(err.message || String(err));
    showToast('Backtest failed', 'error');
    setProgress(-1);
  } finally {
    setLoading(false);
  }
}

async function validateScript() {
  try {
    showError('');
    setLoading(true);
    setWorkflowStep(3);
    const payload = getPayload();
    const result = await window.api.validateScript(payload);
    const mode = payload.allowIndicatorConversion ? 'AUTO-CONVERT' : 'STRICT';
    els.scriptStatus.textContent = `[${mode}] ${result.converted ? 'Converted indicator to strategy' : `Accepted ${result.script_type}`}`;
    if (result.converted_script) showConversionPreview(result.converted_script);
    else showConversionPreview('Validation passed. No conversion needed.');
  } catch (err) {
    showError(err.message || String(err));
  } finally {
    setLoading(false);
  }
}

async function runFive() {
  try {
    showError('');
    setLoading(true);
    setWorkflowStep(4);
    setProgress(10, 'Starting 5 simulations...');
    const payload = getPayload();
    const result = await window.api.runBacktest5(payload);
    const firstRun = result.runs[0];
    currentResult = firstRun;
    setProgress(80, 'Rendering...');
    showOutput();
    renderTrades(firstRun.trades);
    renderMetrics(firstRun.metrics);
    renderChart(firstRun.equity_curve, firstRun.trades, firstRun);
    renderScriptStatus(firstRun.meta);
    renderAutomationSummary(result);
    els.tradeCountLabel.textContent = firstRun.trades.length + ' trades';
    const checks = checkRealism(firstRun.metrics, firstRun.trades);
    renderRealismCard(checks);
    setWorkflowStep(5);
    switchTab('overview');
    setProgress(100, 'Complete');
    showToast('5 simulations complete', 'success');
    setTimeout(() => setProgress(-1), 1500);
  } catch (err) {
    showError(err.message || String(err));
    showToast('Simulation failed', 'error');
    setProgress(-1);
  } finally {
    setLoading(false);
  }
}

async function runOptimization() {
  try {
    showError('');
    setLoading(true);
    setWorkflowStep(4);
    setProgress(10, 'Optimizing parameters (27 combos)...');
    const payload = getPayload();
    const result = await window.api.runOptimization(payload);
    setProgress(90, 'Rendering results...');
    showOutput();
    renderOptimizationSummary(result);
    setWorkflowStep(5);
    switchTab('overview');
    setProgress(100, 'Complete');
    showToast('Optimization complete — ' + result.count + ' combos tested', 'success');
    setTimeout(() => setProgress(-1), 1500);
  } catch (err) {
    showError(err.message || String(err));
    showToast('Optimization failed', 'error');
    setProgress(-1);
  } finally {
    setLoading(false);
  }
}

async function runStressTests() {
  try {
    showError('');
    setLoading(true);
    setWorkflowStep(4);
    setProgress(10, 'Running stress scenarios...');
    const payload = getPayload();
    const result = await window.api.runStressTests(payload);
    setProgress(90, 'Rendering...');
    showOutput();
    renderStressSummary(result);
    setWorkflowStep(5);
    switchTab('overview');
    setProgress(100, 'Complete');
    showToast('Stress test complete — ' + result.count + ' scenarios', 'success');
    setTimeout(() => setProgress(-1), 1500);
  } catch (err) {
    showError(err.message || String(err));
    showToast('Stress test failed', 'error');
    setProgress(-1);
  } finally {
    setLoading(false);
  }
}

async function runWalkForward() {
  try {
    showError('');
    setLoading(true);
    setWorkflowStep(4);
    setProgress(10, 'Running walk-forward analysis...');
    const payload = getPayload();
    const result = await window.api.runWalkForward(payload);
    setProgress(80, 'Rendering...');
    showOutput();
    renderWalkForwardSummary(result);
    if (result.sample_report) {
      currentResult = result.sample_report;
      renderTrades(result.sample_report.trades);
      renderMetrics(result.sample_report.metrics);
      renderChart(result.sample_report.equity_curve, result.sample_report.trades, result.sample_report);
      renderScriptStatus(result.sample_report.meta);
      els.tradeCountLabel.textContent = result.sample_report.trades.length + ' trades';
      const checks = checkRealism(result.sample_report.metrics, result.sample_report.trades);
      renderRealismCard(checks);
    }
    setWorkflowStep(5);
    switchTab('overview');
    setProgress(100, 'Complete');
    showToast('Walk-forward complete', 'success');
    setTimeout(() => setProgress(-1), 1500);
  } catch (err) {
    showError(err.message || String(err));
    showToast('Walk-forward failed', 'error');
    setProgress(-1);
  } finally {
    setLoading(false);
  }
}

async function runMonteCarlo() {
  try {
    showError('');
    setLoading(true);
    setWorkflowStep(4);
    setProgress(10, 'Running Monte Carlo simulations...');
    const payload = getPayload();
    const result = await window.api.runMonteCarlo(payload);
    setProgress(80, 'Rendering...');
    showOutput();
    renderMonteCarloSummary(result);
    if (result.sample_report) {
      currentResult = result.sample_report;
      renderTrades(result.sample_report.trades);
      renderMetrics(result.sample_report.metrics);
      renderChart(result.sample_report.equity_curve, result.sample_report.trades, result.sample_report);
      renderScriptStatus(result.sample_report.meta);
      els.tradeCountLabel.textContent = result.sample_report.trades.length + ' trades';
      const checks = checkRealism(result.sample_report.metrics, result.sample_report.trades);
      renderRealismCard(checks);
    }
    setWorkflowStep(5);
    switchTab('overview');
    setProgress(100, 'Complete');
    showToast('Monte Carlo complete — ' + result.simulations + ' simulations', 'success');
    setTimeout(() => setProgress(-1), 1500);
  } catch (err) {
    showError(err.message || String(err));
    showToast('Monte Carlo failed', 'error');
    setProgress(-1);
  } finally {
    setLoading(false);
  }
}

async function exportResults() {
  try {
    showError('');
    if (!currentResult && !lastOptResult && !lastStressResult && !lastMCResult) {
      showError('Run a backtest first before exporting.');
      return;
    }
    setLoading(true);
    const payload = getPayload();

    if (lastMCResult) {
      payload.export = { type: 'montecarlo', data: lastMCResult };
    } else if (lastOptResult) {
      payload.export = { type: 'optimization', data: lastOptResult };
    } else if (lastStressResult) {
      payload.export = { type: 'stress', data: lastStressResult };
    } else {
      payload.export = { type: 'single', data: currentResult };
    }

    const result = await window.api.exportResults(payload);
    els.automationOutput.innerHTML = `
      <h3>Export Complete</h3>
      <p>Saved ${result.count} files to: ${result.export_dir}</p>
      <ul>${result.files.map(f => '<li>' + f + '</li>').join('')}</ul>
    `;
  } catch (err) {
    showError(err.message || String(err));
  } finally {
    setLoading(false);
  }
}

function exportChartPNG() {
  const canvas = els.chart;
  const link = document.createElement('a');
  link.download = 'pinback_chart_' + Date.now() + '.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
}

// ── Run History ──────────────────────────────────────────────

function loadHistory() {
  try {
    const saved = localStorage.getItem('pinback_run_history');
    if (saved) runHistory = JSON.parse(saved);
  } catch (e) { /* ignore corrupt data */ }
  renderHistory();
}

function saveHistory() {
  try {
    // Keep last 50 runs
    if (runHistory.length > 50) runHistory = runHistory.slice(-50);
    localStorage.setItem('pinback_run_history', JSON.stringify(runHistory));
  } catch (e) { /* quota exceeded */ }
}

function addToHistory(result) {
  const entry = {
    id: Date.now(),
    time: new Date().toLocaleTimeString(),
    date: new Date().toLocaleDateString(),
    metrics: {
      trade_count: result.metrics.trade_count,
      total_profit: result.metrics.total_profit,
      sharpe_ratio: result.metrics.sharpe_ratio,
      max_drawdown: result.metrics.max_drawdown,
      win_rate: result.metrics.win_rate,
      sortino_ratio: result.metrics.sortino_ratio,
      calmar_ratio: result.metrics.calmar_ratio,
      profit_factor: result.metrics.profit_factor,
      ending_balance: result.metrics.ending_balance,
    },
    config: {
      pair: els.pair.value,
      timeframe: els.timeframe.value,
      leverage: els.leverage.value,
    },
    equity_curve: result.equity_curve,
    trade_count: result.trades.length,
  };
  runHistory.push(entry);
  saveHistory();
  renderHistory();
}

function renderHistory() {
  els.historyCount.textContent = runHistory.length;
  els.historyBody.innerHTML = runHistory.map((h, i) => `
    <tr>
      <td><input type="checkbox" class="history-check" data-idx="${i}" /></td>
      <td>${i + 1}</td>
      <td>${h.time}</td>
      <td>${h.metrics.trade_count}</td>
      <td class="${h.metrics.total_profit >= 0 ? 'good' : 'bad'}">${Number(h.metrics.total_profit).toFixed(2)}</td>
      <td>${Number(h.metrics.sharpe_ratio).toFixed(4)}</td>
      <td>${Number(h.metrics.max_drawdown).toFixed(2)}%</td>
    </tr>
  `).join('');
}

function compareSelectedRuns() {
  const checks = document.querySelectorAll('.history-check:checked');
  if (checks.length < 2) {
    showError('Select at least 2 runs to compare.');
    return;
  }
  const indices = Array.from(checks).map(c => parseInt(c.dataset.idx));
  const selected = indices.map(i => runHistory[i]).filter(Boolean);

  els.comparisonPanel.classList.remove('hidden');
  els.comparisonContent.innerHTML = selected.map((run, i) => {
    const m = run.metrics;
    return `
      <div class="comparison-card">
        <h4>Run ${indices[i] + 1} — ${run.time}</h4>
        <div class="metric"><span>Trades</span><strong>${m.trade_count}</strong></div>
        <div class="metric"><span>Profit</span><strong class="${m.total_profit >= 0 ? 'good' : 'bad'}">${Number(m.total_profit).toFixed(2)}</strong></div>
        <div class="metric"><span>Win Rate</span><strong>${Number(m.win_rate).toFixed(2)}%</strong></div>
        <div class="metric"><span>Max DD</span><strong>${Number(m.max_drawdown).toFixed(2)}%</strong></div>
        <div class="metric"><span>Sharpe</span><strong>${Number(m.sharpe_ratio).toFixed(4)}</strong></div>
        <div class="metric"><span>Sortino</span><strong>${Number(m.sortino_ratio || 0).toFixed(4)}</strong></div>
        <div class="metric"><span>Calmar</span><strong>${Number(m.calmar_ratio || 0).toFixed(4)}</strong></div>
        <div class="metric"><span>PF</span><strong>${m.profit_factor}</strong></div>
        <div class="metric"><span>Config</span><strong>${run.config.pair} ${run.config.timeframe} ${run.config.leverage}x</strong></div>
      </div>
    `;
  }).join('');
}

// ── Tab Switching ────────────────────────────────────────────

let activeTab = 'overview';

function switchTab(tabName) {
  activeTab = tabName;
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-pane').forEach(pane => {
    pane.classList.toggle('active', pane.dataset.tab === tabName);
  });
  // Re-render chart when switching to chart tab (ensures proper sizing)
  if (tabName === 'chart' && currentResult) {
    resizeCanvas();
    renderChart(currentResult.equity_curve, currentResult.trades, currentResult);
  }
  localStorage.setItem('pinback_active_tab', tabName);
}

function showOutput() {
  els.output.classList.remove('hidden');
}

// ── Toast Notifications ──────────────────────────────────────

function showToast(message, type) {
  type = type || 'info';
  const toast = document.createElement('div');
  toast.className = 'toast toast-' + type;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  requestAnimationFrame(function() { toast.classList.add('show'); });
  setTimeout(function() {
    toast.classList.remove('show');
    setTimeout(function() { toast.remove(); }, 300);
  }, 3500);
}

// ── Realism Sanity Checker ───────────────────────────────────

function checkRealism(metrics, trades) {
  const checks = [];
  const tc = metrics.trade_count || 0;
  const balance = Number(els.balance.value) || 10000;

  if (tc === 0) {
    checks.push({ level: 'warn', label: 'No Trades', msg: 'Strategy produced zero trades — check entry conditions' });
    return checks;
  }

  if (metrics.ending_balance <= 0) {
    checks.push({ level: 'fail', label: 'Account Blown', msg: 'Ending balance ≤ 0 — strategy is not viable' });
  }

  if (tc > 0 && (metrics.win_rate === 0 || metrics.win_rate === 100)) {
    checks.push({ level: 'fail', label: 'Perfect Rate', msg: 'Win rate is exactly ' + metrics.win_rate + '% — strategy may not be executing correctly' });
  }

  if (Math.abs(metrics.sharpe_ratio) > 5) {
    checks.push({ level: 'warn', label: 'High Sharpe', msg: 'Sharpe of ' + metrics.sharpe_ratio.toFixed(2) + ' — possible overfitting or low sample' });
  }

  if (metrics.win_rate > 90 && metrics.win_rate < 100) {
    checks.push({ level: 'warn', label: 'High Win Rate', msg: metrics.win_rate.toFixed(1) + '% win rate — check for look-ahead bias' });
  }

  if (tc > 0 && metrics.max_drawdown === 0) {
    checks.push({ level: 'warn', label: 'Zero Drawdown', msg: 'Zero drawdown with trades is unrealistic' });
  }

  var pf = metrics.profit_factor;
  if (pf === 'Infinity' || pf === Infinity || (typeof pf === 'string' && pf.toLowerCase() === 'inf')) {
    checks.push({ level: 'warn', label: 'Infinite PF', msg: 'No losing trades — likely overfitted to sample data' });
  }

  var returnPct = ((metrics.ending_balance - balance) / balance) * 100;
  if (returnPct > 500) {
    checks.push({ level: 'warn', label: 'Extreme Return', msg: returnPct.toFixed(0) + '% return — verify with walk-forward analysis' });
  }

  if (tc < 5 && tc > 0) {
    checks.push({ level: 'warn', label: 'Few Trades', msg: 'Only ' + tc + ' trades — insufficient sample size for statistical significance' });
  }

  if (trades && trades.length > 1) {
    var avgDurMin = trades.reduce(function(sum, t) {
      return sum + Math.max(0, (new Date(t.exit_time) - new Date(t.entry_time)) / 60000);
    }, 0) / trades.length;
    if (avgDurMin < 1) {
      checks.push({ level: 'warn', label: 'Ultra-Short', msg: 'Avg trade duration < 1 min — check execution realism' });
    }
  }

  if (trades && trades.length > 1) {
    var dirs = new Set(trades.map(function(t) { return t.direction || 'long'; }));
    if (dirs.size === 1) {
      checks.push({ level: 'info', label: 'One Direction', msg: 'All trades are ' + Array.from(dirs)[0] + ' — consider testing both directions' });
    }
  }

  if (checks.length === 0) {
    checks.push({ level: 'pass', label: 'Looks Good', msg: 'No suspicious patterns detected' });
  }

  return checks;
}

function renderRealismCard(checks) {
  if (!checks || checks.length === 0) { els.realismPanel.innerHTML = ''; return; }

  var failCount = checks.filter(function(c) { return c.level === 'fail'; }).length;
  var warnCount = checks.filter(function(c) { return c.level === 'warn'; }).length;
  var overallClass = failCount > 0 ? 'realism-fail' : warnCount > 0 ? 'realism-warn' : 'realism-pass';
  var overallLabel = failCount > 0 ? 'Issues Found' : warnCount > 0 ? 'Warnings' : 'All Clear';

  var html = '<div class="realism-card ' + overallClass + '">';
  html += '<div class="realism-header"><span class="realism-title">Realism Check</span><span class="realism-badge">' + overallLabel + '</span></div>';
  html += '<div class="realism-checks">';
  checks.forEach(function(c) {
    var icon = c.level === 'pass' ? '✓' : c.level === 'fail' ? '✗' : c.level === 'warn' ? '!' : 'i';
    html += '<div class="realism-check realism-' + c.level + '"><span class="realism-icon">' + icon + '</span><span class="realism-label">' + c.label + '</span><span class="realism-msg">' + c.msg + '</span></div>';
  });
  html += '</div></div>';
  els.realismPanel.innerHTML = html;
}

// ── Copy Trades as CSV ───────────────────────────────────────

function copyTradesCSV() {
  if (!currentResult || !currentResult.trades || currentResult.trades.length === 0) {
    showToast('No trades to copy', 'warn');
    return;
  }
  var header = 'Entry Time,Exit Time,Direction,Entry Price,Exit Price,Qty,Net PnL';
  var rows = currentResult.trades.map(function(t) {
    return [t.entry_time, t.exit_time, t.direction || 'long', t.entry_price, t.exit_price, t.qty, t.net_pnl].join(',');
  });
  var csv = header + '\n' + rows.join('\n');
  navigator.clipboard.writeText(csv).then(function() {
    showToast('Copied ' + currentResult.trades.length + ' trades to clipboard', 'success');
  });
}

// ── Metric Tooltips ──────────────────────────────────────────

const metricTooltips = {
  'Trades': 'Total number of completed round-trip trades',
  'Long': 'Number of long (buy) trades',
  'Short': 'Number of short (sell) trades',
  'Win Rate': 'Percentage of profitable trades',
  'Total Profit': 'Net profit/loss in account currency',
  'Ending Balance': 'Final account balance after all trades',
  'Max Drawdown': 'Largest peak-to-trough equity decline',
  'Sharpe': 'Risk-adjusted return (higher is better, >1 is good)',
  'Sortino': 'Downside risk-adjusted return (penalizes only losses)',
  'Calmar': 'Annual return divided by max drawdown',
  'VaR 95%': 'Value at Risk — worst expected loss at 95% confidence',
  'CVaR 95%': 'Conditional VaR — expected loss beyond VaR threshold',
  'Profit Factor': 'Gross profit / gross loss (>1 means profitable)',
  'Avg Win': 'Average profit on winning trades',
  'Avg Loss': 'Average loss on losing trades',
};

// ── Crosshair Overlay ────────────────────────────────────────

function setupCrosshair() {
  const canvas = els.chart;

  canvas.addEventListener('mousemove', function(e) {
    if (!crosshairEnabled || !chartImageData) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const mouseX = (e.clientX - rect.left) * scaleX / dpr;
    const mouseY = (e.clientY - rect.top) * scaleY / dpr;
    drawCrosshair(mouseX, mouseY);
  });

  canvas.addEventListener('mouseleave', function() {
    if (!chartImageData) return;
    const ctx = canvas.getContext('2d');
    ctx.putImageData(chartImageData, 0, 0);
  });
}

function drawCrosshair(x, y) {
  const canvas = els.chart;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.width / dpr;
  const H = canvas.height / dpr;

  // Restore cached chart image
  if (chartImageData) {
    ctx.putImageData(chartImageData, 0, 0);
  }

  // Draw crosshair lines
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);

  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, H);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(W, y);
  ctx.stroke();

  ctx.restore();

  // Coordinate label with background
  ctx.save();
  ctx.scale(dpr, dpr);
  const pad = 24;

  // Compute meaningful value from Y position
  let labelText = '';
  if (currentResult && currentResult.equity_curve && currentResult.equity_curve.length > 1) {
    const ec = currentResult.equity_curve;
    const values = ec.map(p => Number(p.equity));
    const barIdx = Math.round(((x - pad) / Math.max(W - pad * 2, 1)) * (values.length - 1));
    const clampedIdx = Math.max(0, Math.min(values.length - 1, barIdx));
    const mn = Math.min(...values);
    const mx = Math.max(...values);
    const range = Math.max(mx - mn, 1e-9);
    const yVal = mn + (1 - (y - pad) / Math.max(H - pad * 2, 1)) * range;
    labelText = `Bar ${clampedIdx}  $${yVal.toFixed(2)}`;
  } else {
    labelText = `${Math.round(x)}, ${Math.round(y)}`;
  }

  const lx = Math.min(x + 10, W - 120);
  const ly = Math.max(y - 20, 14);
  const tw = ctx.measureText(labelText).width + 12;
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(lx, ly, tw, 20, 4);
  } else {
    ctx.rect(lx, ly, tw, 20);
  }
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '10px Segoe UI, Arial';
  ctx.fillText(labelText, lx + 6, ly + 14);
  ctx.restore();
}

// ── Theme Toggle ─────────────────────────────────────────────

function toggleTheme() {
  document.body.classList.toggle('light-theme');
  const isLight = document.body.classList.contains('light-theme');
  localStorage.setItem('pinback_theme', isLight ? 'light' : 'dark');
  els.themeToggle.textContent = isLight ? '🌙' : '🌓';
}

function loadTheme() {
  const saved = localStorage.getItem('pinback_theme');
  if (saved === 'light') {
    document.body.classList.add('light-theme');
    els.themeToggle.textContent = '🌙';
  }
}

// ── Auto-save Workspace State ────────────────────────────────

function saveWorkspaceState() {
  try {
    const state = {
      pine: els.pine.value,
      pair: els.pair.value,
      timeframe: els.timeframe.value,
      balance: els.balance.value,
      leverage: els.leverage.value,
      slippage: els.slippage.value,
      fees: els.fees.value,
      stopLoss: els.stopLoss.value,
      takeProfit: els.takeProfit.value,
      sizingMode: els.sizingMode.value,
      spread: els.spread.value,
      multiPosition: els.multiPosition.checked,
      strictStrategy: els.strictStrategy.checked,
      graphType: els.graphType.value,
    };
    localStorage.setItem('pinback_workspace', JSON.stringify(state));
  } catch (e) { /* ignore */ }
}

function loadWorkspaceState() {
  try {
    const saved = localStorage.getItem('pinback_workspace');
    if (!saved) return;
    const state = JSON.parse(saved);
    if (state.pine) els.pine.value = state.pine;
    if (state.pair) els.pair.value = state.pair;
    if (state.timeframe) els.timeframe.value = state.timeframe;
    if (state.balance) els.balance.value = state.balance;
    if (state.leverage) els.leverage.value = state.leverage;
    if (state.slippage) els.slippage.value = state.slippage;
    if (state.fees) els.fees.value = state.fees;
    if (state.stopLoss) els.stopLoss.value = state.stopLoss;
    if (state.takeProfit) els.takeProfit.value = state.takeProfit;
    if (state.sizingMode) els.sizingMode.value = state.sizingMode;
    if (state.spread) els.spread.value = state.spread;
    if (state.multiPosition) els.multiPosition.checked = state.multiPosition;
    if (state.strictStrategy) els.strictStrategy.checked = state.strictStrategy;
    if (state.graphType) els.graphType.value = state.graphType;
  } catch (e) { /* ignore corrupt data */ }
}

// ── Keyboard Shortcuts ───────────────────────────────────────

function setupKeyboardShortcuts() {
  document.addEventListener('keydown', function(e) {
    // Close modal on Escape
    if (e.key === 'Escape') {
      els.shortcutsModal.classList.add('hidden');
      els.comparisonPanel.classList.add('hidden');
      return;
    }

    // ? to show shortcuts
    if (e.key === '?' && !e.ctrlKey && !e.metaKey && document.activeElement !== els.pine) {
      els.shortcutsModal.classList.toggle('hidden');
      return;
    }

    // 1-4 to switch tabs (when not in textarea)
    if (!e.ctrlKey && !e.metaKey && document.activeElement !== els.pine) {
      var tabMap = { '1': 'overview', '2': 'chart', '3': 'trades', '4': 'history' };
      if (tabMap[e.key]) { switchTab(tabMap[e.key]); return; }
    }

    // Ctrl+ shortcuts
    if (e.ctrlKey || e.metaKey) {
      switch (e.key.toLowerCase()) {
        case 'enter':
          e.preventDefault();
          runSingle();
          break;
        case 'e':
          if (!e.shiftKey) {
            e.preventDefault();
            exportResults();
          }
          break;
        case 's':
          e.preventDefault();
          exportChartPNG();
          break;
        case 'm':
          e.preventDefault();
          runMonteCarlo();
          break;
        case 'o':
          e.preventDefault();
          runOptimization();
          break;
        case 't':
          e.preventDefault();
          toggleTheme();
          break;
      }
    }
  });
}

// ── Event bindings ───────────────────────────────────────────

els.run.addEventListener('click', runSingle);
els.run5.addEventListener('click', runFive);
els.validate.addEventListener('click', validateScript);
els.optimize.addEventListener('click', runOptimization);
els.stress.addEventListener('click', runStressTests);
els.walkForward.addEventListener('click', runWalkForward);
els.monteCarlo.addEventListener('click', runMonteCarlo);
els.exportResults.addEventListener('click', exportResults);
els.exportChart.addEventListener('click', exportChartPNG);
els.copyTrades.addEventListener('click', copyTradesCSV);

// Tab switching
document.querySelectorAll('.tab-btn').forEach(function(btn) {
  btn.addEventListener('click', function() { switchTab(btn.dataset.tab); });
});

els.themeToggle.addEventListener('click', toggleTheme);
els.shortcutsHelp.addEventListener('click', function() {
  els.shortcutsModal.classList.toggle('hidden');
});
els.closeShortcuts.addEventListener('click', function() {
  els.shortcutsModal.classList.add('hidden');
});
els.clearHistory.addEventListener('click', function() {
  runHistory = [];
  saveHistory();
  renderHistory();
});
els.compareRuns.addEventListener('click', compareSelectedRuns);

els.graphType.addEventListener('change', function() {
  if (!currentResult && !lastOptResult && !lastStressResult && !lastMCResult) return;
  var eq = currentResult ? currentResult.equity_curve : null;
  var tr = currentResult ? currentResult.trades : null;
  renderChart(eq, tr, currentResult);
});

els.pine.addEventListener('input', function() { setWorkflowStep(1); saveWorkspaceState(); });
els.pine.addEventListener('focus', function() { setWorkflowStep(1); });

[els.pair, els.timeframe, els.balance, els.leverage, els.slippage, els.fees].forEach(function(el) {
  el.addEventListener('change', function() {
    if (workflowStep < 2) setWorkflowStep(2);
    saveWorkspaceState();
  });
});

els.loadPine.addEventListener('click', async function() {
  try {
    const result = await window.api.pickPineFile();
    if (!result) return;
    els.pine.value = result.content;
    setWorkflowStep(2);
    saveWorkspaceState();
  } catch (err) {
    showError(err.message || String(err));
  }
});

els.loadData.addEventListener('click', async function() {
  try {
    const filePath = await window.api.pickDataFile();
    if (!filePath) return;
    selectedDataPath = filePath;
    els.dataFileLabel.textContent = 'Data: ' + filePath;
    setWorkflowStep(2);
  } catch (err) {
    showError(err.message || String(err));
  }
});

// ── Initialization ───────────────────────────────────────────

loadTheme();
loadWorkspaceState();
loadHistory();
setupCrosshair();
setupKeyboardShortcuts();
resizeCanvas();

// Restore last active tab
var savedTab = localStorage.getItem('pinback_active_tab');
if (savedTab) switchTab(savedTab);

window.addEventListener('resize', function() {
  resizeCanvas();
  if (currentResult) {
    renderChart(currentResult.equity_curve, currentResult.trades, currentResult);
  }
});
