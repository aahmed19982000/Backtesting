const state = {
  nodes: [
    { id: crypto.randomUUID(), type: "indicator", label: "RSI", key: "rsi_14", x: 52, y: 24 },
    { id: crypto.randomUUID(), type: "operator", label: "يعبر من أسفل", operator: "cross_below", x: 36, y: 24 },
    { id: crypto.randomUUID(), type: "constant", label: "Constant", value: 30, x: 20, y: 24 },
  ],
  lastResult: null,
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

function routeName() {
  return window.location.pathname.startsWith("/results") ? "results" : "builder";
}

function setRoute(route) {
  $$(".screen").forEach((screen) => screen.classList.remove("active"));
  $(`#${route}-screen`).classList.add("active");
  $$("[data-route]").forEach((link) => link.classList.toggle("active", link.dataset.route === route));
  if (route === "results") {
    loadLatestResult();
  }
  window.scrollTo(0, 0);
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 3200);
}

function csrfToken() {
  return document.querySelector('meta[name="csrf-token"]')?.content || "";
}

function initNavigation() {
  $$("[data-route]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      const route = link.dataset.route;
      window.history.pushState({}, "", route === "results" ? "/results/" : "/builder/");
      setRoute(route);
    });
  });

  window.addEventListener("popstate", () => setRoute(routeName()));
}

function initDragDrop() {
  const canvas = $("#strategy-canvas");

  $$("[draggable='true']").forEach((item) => {
    item.addEventListener("dragstart", (event) => {
      event.dataTransfer.setData("application/json", JSON.stringify(item.dataset));
      event.dataTransfer.effectAllowed = "copy";
    });
  });

  canvas.addEventListener("dragover", (event) => {
    event.preventDefault();
    canvas.classList.add("is-dragging");
  });

  canvas.addEventListener("dragleave", () => canvas.classList.remove("is-dragging"));

  canvas.addEventListener("drop", (event) => {
    event.preventDefault();
    canvas.classList.remove("is-dragging");
    const data = JSON.parse(event.dataTransfer.getData("application/json") || "{}");
    const rect = canvas.getBoundingClientRect();
    addNode({
      id: crypto.randomUUID(),
      type: data.type || "constant",
      label: data.label || "Constant",
      key: data.key,
      operator: data.operator,
      value: data.type === "operator" ? "" : 30,
      x: ((event.clientX - rect.left) / rect.width) * 100,
      y: ((event.clientY - rect.top) / rect.height) * 100,
    });
  });
}

function addNode(node) {
  state.nodes.push(node);
  renderCanvas();
}

function renderCanvas() {
  const canvas = $("#strategy-canvas");
  canvas.querySelectorAll(".strategy-node").forEach((node) => node.remove());
  $("#drop-hint").style.display = state.nodes.length ? "none" : "grid";

  state.nodes.forEach((node) => {
    const el = document.createElement("article");
    el.className = `strategy-node ${node.type === "operator" ? "logic" : "indicator"}`;
    el.style.left = `calc(${Math.max(5, Math.min(82, node.x))}% - 80px)`;
    el.style.top = `calc(${Math.max(12, Math.min(76, node.y))}% - 45px)`;
    el.innerHTML = `
      <button class="node-close" type="button" aria-label="حذف">×</button>
      <strong>${node.type === "operator" ? "Logic" : node.label}</strong>
      <span>${node.operator ? node.label : node.value || node.key || "30"}</span>
    `;
    el.querySelector(".node-close").addEventListener("click", () => {
      state.nodes = state.nodes.filter((item) => item.id !== node.id);
      renderCanvas();
    });
    canvas.appendChild(el);
  });
}

function buildConditions() {
  const indicator = state.nodes.find((node) => node.type === "indicator") || { key: "rsi_14" };
  const operator = state.nodes.find((node) => node.type === "operator") || { operator: "lt" };
  const constant = state.nodes.find((node) => node.type === "constant" || node.value) || { value: 30 };
  const sellOperator = operator.operator === "lt" || operator.operator === "cross_below" ? "gt" : "lt";
  const sellValue = Number(constant.value || 30) >= 50 ? 30 : 70;

  return {
    buy: [{ indicator: indicator.key || "rsi_14", operator: normalizeOperator(operator.operator), value: Number(constant.value || 30) }],
    sell: [{ indicator: indicator.key || "rsi_14", operator: sellOperator, value: sellValue }],
  };
}

function normalizeOperator(operator) {
  if (operator === "cross_above") return "gt";
  if (operator === "cross_below") return "lt";
  return operator || "lt";
}

async function saveStrategy() {
  const strategyName = "استراتيجية بدون كود";
  const payload = {
    name: strategyName,
    description: "استراتيجية تم إنشاؤها من واجهة السحب والإفلات",
    conditions: buildConditions(),
  };

  const response = await fetch("/api/v1/strategies/", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRFToken": csrfToken(),
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error("تعذر حفظ الاستراتيجية في قاعدة البيانات.");
  }

  return response.json();
}

async function runBacktest() {
  try {
    const strategy = await saveStrategy();
    const response = await fetch("/api/v1/backtest/run/", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": csrfToken(),
      },
      body: JSON.stringify({
        symbol: $("#symbol-select").value,
        strategy_name: strategy.name,
        strategy_id: strategy.id,
        initial_balance: Number($("#balance-input").value || 10000),
      }),
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || "تعذر تشغيل الباك تست.");
    }

    state.lastResult = normalizeRun(await response.json());
    showToast("تم تشغيل الباك تست بنجاح.");
    window.history.pushState({}, "", "/results/");
    setRoute("results");
  } catch (error) {
    showToast(error.message);
  }
}

async function loadLatestResult() {
  if (state.lastResult) {
    renderResults(state.lastResult);
    return;
  }

  setResultsEmpty("جار تحميل آخر نتيجة حقيقية...");

  try {
    const response = await fetch("/api/v1/runs/?page_size=1");
    if (!response.ok) {
      throw new Error("تعذر تحميل النتائج من الخادم.");
    }

    const body = await response.json();
    const runs = Array.isArray(body) ? body : body.results || [];
    if (!runs.length) {
      setResultsEmpty("لا توجد نتائج محفوظة بعد. شغّل باك تست من صفحة بناء الاستراتيجية أولًا.");
      return;
    }

    state.lastResult = normalizeRun(runs[0]);
    renderResults(state.lastResult);
  } catch (error) {
    setResultsEmpty(error.message);
  }
}

function normalizeRun(run) {
  const parameters = run.parameters || {};
  const initialBalance = Number(run.initial_balance || 0);
  const finalBalance = Number(run.final_balance || 0);
  const profitLoss = Number(run.profit_loss || finalBalance - initialBalance);

  return {
    run_id: run.run_id || run.id,
    asset: run.asset || run.asset_symbol,
    strategy: run.strategy || run.strategy_name,
    start_date: String(run.start_date || "").slice(0, 10),
    end_date: String(run.end_date || "").slice(0, 10),
    initial_balance: initialBalance,
    final_balance: finalBalance,
    profit_loss: profitLoss,
    profit_loss_pct: run.profit_loss_pct ?? (initialBalance ? (profitLoss / initialBalance) * 100 : 0),
    total_trades: Number(run.total_trades || 0),
    win_rate: Number(run.win_rate || 0),
    profit_factor: Number(run.profit_factor ?? parameters.profit_factor ?? 0),
    max_drawdown_pct: Number(run.max_drawdown_pct ?? run.max_drawdown ?? 0),
    sharpe_ratio: Number(run.sharpe_ratio || 0),
    equity_curve: run.equity_curve || parameters.equity_curve || [],
    trades_list: run.trades_list || parameters.trades_list || [],
  };
}

function setResultsEmpty(message) {
  $("#result-strategy-name").textContent = "لا توجد نتيجة";
  $("#result-period").textContent = message;
  $("#metric-final").textContent = "$0";
  $("#metric-win").textContent = "0%";
  $("#metric-win-ring").textContent = "0%";
  $(".ring").style.setProperty("--value", 0);
  $("#metric-drawdown").textContent = "0%";
  $("#metric-profit-factor").textContent = "0";
  $("#metric-trades").textContent = "0";
  $("#return-chip").textContent = "0%";
  $("#chart-status").textContent = "لا توجد بيانات";
  renderChart([]);
  renderTrades([]);
}

function formatMoney(value) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value || 0);
}

function formatNumber(value, digits = 1) {
  return Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: digits });
}

function renderResults(result) {
  $("#result-strategy-name").textContent = result.strategy || "استراتيجية بدون كود";
  $("#result-period").textContent = `الفترة الزمنية: ${result.start_date || "2023-01-01"} - ${result.end_date || "2023-12-31"} | الإطار الزمني: ${$("#timeframe-select")?.value || "4h"}`;
  $("#metric-final").textContent = formatMoney(result.final_balance);
  $("#metric-win").textContent = `${formatNumber(result.win_rate)}%`;
  $("#metric-win-ring").textContent = `${Math.round(result.win_rate || 0)}%`;
  $(".ring").style.setProperty("--value", Math.round(result.win_rate || 0));
  $("#metric-drawdown").textContent = `${formatNumber(result.max_drawdown_pct)}%`;
  $("#metric-profit-factor").textContent = formatNumber(result.profit_factor, 2);
  $("#metric-trades").textContent = formatNumber(result.total_trades, 0);
  $("#return-chip").textContent = `${(result.profit_loss_pct || 0) >= 0 ? "+" : ""}${formatNumber(result.profit_loss_pct)}%`;
  $("#chart-status").textContent = `تشغيل #${result.run_id}`;
  renderChart(result.equity_curve || []);
  renderTrades(result.trades_list || []);
}

function renderChart(points) {
  const svg = $("#equity-chart");
  const width = 920;
  const height = 430;
  const pad = { top: 32, right: 28, bottom: 54, left: 34 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  if (!points.length) {
    svg.innerHTML = `
      <line class="axis-line" x1="${pad.left}" x2="${pad.left + innerW}" y1="${pad.top + innerH * 0.5}" y2="${pad.top + innerH * 0.5}" />
      <text class="tooltip-text" x="${width / 2}" y="${height / 2}">لا توجد بيانات رسم حقيقية بعد</text>
    `;
    return;
  }
  const values = points.map((point) => Number(point.equity || 0));
  const initial = values[0] || 0;
  const min = Math.min(...values, initial);
  const max = Math.max(...values, initial);
  const range = max - min || 1;
  const coord = (point, index) => {
    const x = pad.left + (index / Math.max(points.length - 1, 1)) * innerW;
    const y = pad.top + innerH - ((Number(point.equity || 0) - min) / range) * innerH;
    return [x, y];
  };

  const line = points.map((point, index) => coord(point, index).join(",")).join(" ");
  const [lastX, lastY] = coord(points[points.length - 1] || { equity: initial }, points.length - 1);
  const area = `${pad.left},${pad.top + innerH} ${line} ${pad.left + innerW},${pad.top + innerH}`;
  const initialY = pad.top + innerH - (((points[0]?.equity || initial) - min) / range) * innerH;

  svg.innerHTML = `
    <defs>
      <linearGradient id="equityGradient" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" stop-color="#b9b9ff" stop-opacity="0.34" />
        <stop offset="100%" stop-color="#b9b9ff" stop-opacity="0.02" />
      </linearGradient>
    </defs>
    <line class="axis-line" x1="${pad.left}" x2="${pad.left + innerW}" y1="${pad.top + innerH * 0.2}" y2="${pad.top + innerH * 0.2}" />
    <line class="axis-line" x1="${pad.left}" x2="${pad.left + innerW}" y1="${pad.top + innerH * 0.52}" y2="${pad.top + innerH * 0.52}" />
    <line class="axis-line" x1="${pad.left}" x2="${pad.left + innerW}" y1="${pad.top + innerH * 0.84}" y2="${pad.top + innerH * 0.84}" />
    <line class="base-line" x1="${pad.left}" x2="${pad.left + innerW}" y1="${initialY}" y2="${initialY}" />
    <polygon class="equity-fill" points="${area}" />
    <polyline class="equity-line" points="${line}" />
    <circle class="chart-point" cx="${lastX}" cy="${lastY}" r="6" />
    <g transform="translate(${Math.min(lastX - 118, width - 210)}, ${Math.max(lastY - 94, 20)})">
      <rect class="tooltip-box" width="184" height="78" rx="4" />
      <text class="tooltip-text" x="92" y="30">${formatMoney(points.at(-1)?.equity || 0)}</text>
      <text class="tooltip-accent" x="92" y="55">صفقة ناجحة (+${formatNumber(((points.at(-1)?.equity || 0) - (points.at(-2)?.equity || 0)) / 100, 1)}%)</text>
    </g>
  `;
}

function renderTrades(trades) {
  const rows = trades.slice(0, 8).map((trade, index) => {
    const pnl = Number(trade.pnl || 0);
    const positive = pnl >= 0;
    return `
      <tr>
        <td>${trades.length - index}</td>
        <td><span class="tag ${positive ? "buy" : "sell"}">${positive ? "BUY" : "SELL"}</span></td>
        <td>${trade.buy_time || "-"}</td>
        <td>${formatNumber(trade.buy_price, 5)}</td>
        <td>${trade.sell_time || "-"}</td>
        <td>${formatNumber(trade.sell_price, 5)}</td>
        <td class="${positive ? "profit" : "loss"}">${positive ? "+" : ""}${formatNumber(trade.pnl_pct * 25, 1)}</td>
        <td class="${positive ? "profit" : "loss"}">${positive ? "+" : "-"}${formatMoney(Math.abs(pnl))}</td>
      </tr>
    `;
  });
  $("#trades-body").innerHTML = rows.join("") || `<tr><td colspan="8">لا توجد صفقات مكتملة في هذه النتيجة.</td></tr>`;
}

function initActions() {
  $("#clear-canvas").addEventListener("click", () => {
    state.nodes = [];
    renderCanvas();
    showToast("تم مسح لوحة البناء.");
  });

  $("#save-strategy").addEventListener("click", async () => {
    try {
      await saveStrategy();
      showToast("تم حفظ الاستراتيجية.");
    } catch (error) {
      showToast(error.message);
    }
  });

  $("#run-backtest").addEventListener("click", runBacktest);
  $("#rail-run").addEventListener("click", runBacktest);
}

initNavigation();
initDragDrop();
initActions();
renderCanvas();
setRoute(routeName());
