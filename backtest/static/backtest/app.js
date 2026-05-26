const state = {
  nodes: [
    {
      id: "node_data",
      type: "data_feed",
      label: "الأسعار وحجم التداول",
      x: 50,
      y: 200,
      inputs: [],
      outputs: [{ id: "out_price", label: "سعر الإغلاق" }, { id: "out_vol", label: "حجم التداول" }],
      data: {}
    },
    {
      id: "node_sma10",
      type: "sma",
      label: "SMA (10)",
      x: 270,
      y: 80,
      inputs: [{ id: "in_price", label: "سعر الإغلاق" }],
      outputs: [{ id: "out_sma", label: "SMA" }],
      data: { period: 10 }
    },
    {
      id: "node_sma30",
      type: "sma",
      label: "SMA (30)",
      x: 270,
      y: 260,
      inputs: [{ id: "in_price", label: "سعر الإغلاق" }],
      outputs: [{ id: "out_sma", label: "SMA" }],
      data: { period: 30 }
    },
    {
      id: "node_compare",
      type: "compare",
      label: "شرط مقارنة",
      x: 500,
      y: 170,
      inputs: [{ id: "in_a", label: "المؤشر 1" }, { id: "in_b", label: "المؤشر 2" }],
      outputs: [{ id: "out_res", label: "النتيجة" }],
      data: { operator: "cross_above" }
    },
    {
      id: "node_buy",
      type: "buy_signal",
      label: "إشارة شراء (Buy)",
      x: 720,
      y: 170,
      inputs: [{ id: "in_trigger", label: "تأكيد" }],
      outputs: [],
      data: {}
    }
  ],
  connections: [
    { fromNode: "node_data", fromPort: "out_price", toNode: "node_sma10", toPort: "in_price" },
    { fromNode: "node_data", fromPort: "out_price", toNode: "node_sma30", toPort: "in_price" },
    { fromNode: "node_sma10", fromPort: "out_sma", toNode: "node_compare", toPort: "in_a" },
    { fromNode: "node_sma30", fromPort: "out_sma", toNode: "node_compare", toPort: "in_b" },
    { fromNode: "node_compare", fromPort: "out_res", toNode: "node_buy", toPort: "in_trigger" }
  ],
  lastResult: null,
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

let activeNodeDrag = null;
let activePortDrag = null;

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
  if (!toast) return;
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

function drawConnections() {
  const svg = document.getElementById("connections-svg");
  if (!svg) return;
  svg.innerHTML = "";
  
  const canvasRect = $("#strategy-canvas").getBoundingClientRect();

  state.connections.forEach((conn, index) => {
    const fromEl = document.querySelector(`.port-out[data-node-id="${conn.fromNode}"][data-port-id="${conn.fromPort}"]`);
    const toEl = document.querySelector(`.port-in[data-node-id="${conn.toNode}"][data-port-id="${conn.toPort}"]`);
    if (fromEl && toEl) {
      const fromRect = fromEl.getBoundingClientRect();
      const toRect = toEl.getBoundingClientRect();
      
      const x1 = fromRect.left - canvasRect.left + fromRect.width / 2;
      const y1 = fromRect.top - canvasRect.top + fromRect.height / 2;
      const x2 = toRect.left - canvasRect.left + toRect.width / 2;
      const y2 = toRect.top - canvasRect.top + toRect.height / 2;
      
      const dx = Math.abs(x2 - x1) * 0.4;
      
      const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
      
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`);
      path.setAttribute("stroke", "#45f0c1");
      path.setAttribute("stroke-width", "3");
      path.setAttribute("fill", "none");
      path.style.cursor = "pointer";
      
      path.addEventListener("click", () => {
        state.connections.splice(index, 1);
        drawConnections();
        showToast("تم حذف التوصيل.");
      });

      g.appendChild(path);
      svg.appendChild(g);
    }
  });
}

function drawTempConnection(x2, y2) {
  if (!activePortDrag) return;
  const svg = document.getElementById("connections-svg");
  if (!svg) return;
  
  const oldTemp = svg.querySelector(".temp-path");
  if (oldTemp) oldTemp.remove();
  
  const canvasRect = $("#strategy-canvas").getBoundingClientRect();
  const fromEl = document.querySelector(`.port-out[data-node-id="${activePortDrag.nodeId}"][data-port-id="${activePortDrag.portId}"]`);
  if (!fromEl) return;
  
  const fromRect = fromEl.getBoundingClientRect();
  const x1 = fromRect.left - canvasRect.left + fromRect.width / 2;
  const y1 = fromRect.top - canvasRect.top + fromRect.height / 2;
  
  const dx = Math.abs(x2 - x1) * 0.4;
  
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("class", "temp-path");
  path.setAttribute("d", `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`);
  path.setAttribute("stroke", "#b7b7ff");
  path.setAttribute("stroke-width", "2");
  path.setAttribute("stroke-dasharray", "4 4");
  path.setAttribute("fill", "none");
  svg.appendChild(path);
}

function renderCanvas() {
  const container = $("#nodes-container");
  if (!container) return;
  container.innerHTML = "";

  state.nodes.forEach((node) => {
    const el = document.createElement("article");
    el.className = `strategy-node node-${node.type}`;
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;
    el.style.position = "absolute";
    el.style.zIndex = "10";
    el.dataset.nodeId = node.id;

    let controlsHtml = "";
    if (['sma', 'ema', 'rsi'].includes(node.type)) {
      controlsHtml = `
        <div class="node-control">
          <label>الفترة: 
            <input type="number" class="node-input period-input" value="${node.data.period || 14}" min="2" max="500">
          </label>
        </div>
      `;
    } else if (node.type === "constant") {
      controlsHtml = `
        <div class="node-control">
          <label>القيمة: 
            <input type="number" class="node-input val-input" value="${node.data.val || 30}">
          </label>
        </div>
      `;
    } else if (node.type === "compare") {
      controlsHtml = `
        <select class="node-select op-select">
          <option value="cross_above" ${node.data.operator === "cross_above" ? "selected" : ""}>يعبر من أعلى</option>
          <option value="cross_below" ${node.data.operator === "cross_below" ? "selected" : ""}>يعبر من أسفل</option>
          <option value="gt" ${node.data.operator === "gt" ? "selected" : ""}>أكبر من</option>
          <option value="lt" ${node.data.operator === "lt" ? "selected" : ""}>أصغر من</option>
          <option value="eq" ${node.data.operator === "eq" ? "selected" : ""}>يساوي</option>
        </select>
      `;
    }

    el.innerHTML = `
      <div class="node-header">
        <span class="node-title">${node.label}</span>
        <button class="node-close" type="button" aria-label="حذف">×</button>
      </div>
      <div class="node-body">
        ${controlsHtml || `<span style="font-size:11px;">عقدة تشغيل</span>`}
      </div>
      <div class="node-ports">
        <div class="inputs-column">
          ${node.inputs.map(port => `
            <div class="port-wrapper">
              <span class="port port-in" data-node-id="${node.id}" data-port-id="${port.id}"></span>
              <span class="port-label">${port.label}</span>
            </div>
          `).join('')}
        </div>
        <div class="outputs-column">
          ${node.outputs.map(port => `
            <div class="port-wrapper">
              <span class="port-label">${port.label}</span>
              <span class="port port-out" data-node-id="${node.id}" data-port-id="${port.id}"></span>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    const header = el.querySelector(".node-header");
    header.addEventListener("mousedown", (e) => {
      if (e.target.classList.contains("node-close")) return;
      e.preventDefault();
      activeNodeDrag = {
        nodeId: node.id,
        offsetX: e.clientX - node.x,
        offsetY: e.clientY - node.y
      };
    });

    const periodInput = el.querySelector(".period-input");
    if (periodInput) {
      periodInput.addEventListener("input", (e) => {
        node.data.period = Number(e.target.value);
        el.querySelector(".node-title").textContent = `${node.type.toUpperCase()} (${node.data.period})`;
      });
      periodInput.addEventListener("mousedown", (e) => e.stopPropagation());
    }

    const valInput = el.querySelector(".val-input");
    if (valInput) {
      valInput.addEventListener("input", (e) => {
        node.data.val = Number(e.target.value);
        el.querySelector(".node-title").textContent = `ثابت (${node.data.val})`;
      });
      valInput.addEventListener("mousedown", (e) => e.stopPropagation());
    }

    const opSelect = el.querySelector(".op-select");
    if (opSelect) {
      opSelect.addEventListener("change", (e) => {
        node.data.operator = e.target.value;
      });
      opSelect.addEventListener("mousedown", (e) => e.stopPropagation());
    }

    el.querySelector(".node-close").addEventListener("click", (e) => {
      e.stopPropagation();
      state.nodes = state.nodes.filter(n => n.id !== node.id);
      state.connections = state.connections.filter(c => c.fromNode !== node.id && c.toNode !== node.id);
      renderCanvas();
    });

    el.querySelectorAll(".port-out").forEach(portEl => {
      portEl.addEventListener("mousedown", (e) => {
        e.stopPropagation();
        e.preventDefault();
        const canvasRect = $("#strategy-canvas").getBoundingClientRect();
        activePortDrag = {
          nodeId: node.id,
          portId: portEl.dataset.portId,
          startX: e.clientX - canvasRect.left,
          startY: e.clientY - canvasRect.top
        };
      });
    });

    container.appendChild(el);
  });

  setTimeout(drawConnections, 0);
}

function initCanvasEvents() {
  const canvas = $("#strategy-canvas");
  if (!canvas) return;

  canvas.addEventListener("mousemove", (e) => {
    const canvasRect = canvas.getBoundingClientRect();
    const x = e.clientX - canvasRect.left;
    const y = e.clientY - canvasRect.top;

    if (activeNodeDrag) {
      const node = state.nodes.find(n => n.id === activeNodeDrag.nodeId);
      if (node) {
        node.x = Math.max(10, Math.min(canvasRect.width - 200, e.clientX - activeNodeDrag.offsetX));
        node.y = Math.max(10, Math.min(canvasRect.height - 120, e.clientY - activeNodeDrag.offsetY));
        
        const nodeEl = document.querySelector(`.strategy-node[data-node-id="${node.id}"]`);
        if (nodeEl) {
          nodeEl.style.left = `${node.x}px`;
          nodeEl.style.top = `${node.y}px`;
        }
        drawConnections();
      }
    } else if (activePortDrag) {
      drawTempConnection(x, y);
    }
  });

  canvas.addEventListener("mouseup", (e) => {
    if (activeNodeDrag) {
      activeNodeDrag = null;
    } else if (activePortDrag) {
      const elUnder = document.elementFromPoint(e.clientX, e.clientY);
      const portInEl = elUnder ? elUnder.closest(".port-in") : null;
      
      if (portInEl) {
        const toNodeId = portInEl.dataset.nodeId;
        const toPortId = portInEl.dataset.portId;
        
        const exists = state.connections.some(c => c.toNode === toNodeId && c.toPort === toPortId);
        if (!exists && toNodeId !== activePortDrag.nodeId) {
          state.connections.push({
            fromNode: activePortDrag.nodeId,
            fromPort: activePortDrag.portId,
            toNode: toNodeId,
            toPort: toPortId
          });
          showToast("تم التوصيل بنجاح.");
        }
      }
      
      activePortDrag = null;
      const svg = document.getElementById("connections-svg");
      if (svg) {
        const oldTemp = svg.querySelector(".temp-path");
        if (oldTemp) oldTemp.remove();
      }
      drawConnections();
    }
  });
}

function resolveIndicatorKey(nodeId, portId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return "close";
  
  if (node.type === "data_feed") {
    return portId === "out_vol" ? "volume" : "close";
  }
  if (['sma', 'ema', 'rsi'].includes(node.type)) {
    return `${node.type}_${node.data.period || 14}`;
  }
  return "close";
}

function resolveTarget(nodeId, portId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return { type: "value", value: 30 };

  if (node.type === "constant") {
    return { type: "value", value: Number(node.data.val || 30) };
  }
  if (['sma', 'ema', 'rsi', 'data_feed'].includes(node.type)) {
    return { type: "indicator", key: resolveIndicatorKey(nodeId, portId) };
  }
  return { type: "value", value: 30 };
}

function buildConditions() {
  const buyNode = state.nodes.find(n => n.type === "buy_signal");
  const sellNode = state.nodes.find(n => n.type === "sell_signal");

  function traceConditionsForNode(signalNode) {
    if (!signalNode) return [];
    
    const incomingConns = state.connections.filter(c => c.toNode === signalNode.id);
    const conds = [];

    incomingConns.forEach(conn => {
      const sourceNode = state.nodes.find(n => n.id === conn.fromNode);
      if (!sourceNode) return;

      if (sourceNode.type === "compare") {
        const connA = state.connections.find(c => c.toNode === sourceNode.id && c.toPort === "in_a");
        const connB = state.connections.find(c => c.toNode === sourceNode.id && c.toPort === "in_b");

        const leftKey = connA ? resolveIndicatorKey(connA.fromNode, connA.fromPort) : "rsi_14";
        const op = sourceNode.data.operator || "lt";

        if (connB) {
          const target = resolveTarget(connB.fromNode, connB.fromPort);
          if (target.type === "indicator") {
            if (op === "cross_above" || op === "cross_below") {
              conds.push({
                operator: op,
                indicator_1: leftKey,
                indicator_2: target.key
              });
            } else {
              conds.push({
                operator: op,
                indicator: leftKey,
                value_indicator: target.key
              });
            }
          } else {
            conds.push({
              operator: op,
              indicator: leftKey,
              value: Number(target.value)
            });
          }
        } else {
          conds.push({
            operator: op,
            indicator: leftKey,
            value: 30
          });
        }
      }
    });

    return conds;
  }

  const buyRules = traceConditionsForNode(buyNode);
  const sellRules = traceConditionsForNode(sellNode);

  if (buyRules.length > 0 && sellRules.length === 0) {
    buyRules.forEach(cond => {
      let op = cond.operator;
      if (op === "cross_above") op = "cross_below";
      else if (op === "cross_below") op = "cross_above";
      else if (op === "gt") op = "lt";
      else if (op === "lt") op = "gt";
      else if (op === "gte") op = "lte";
      else if (op === "lte") op = "gte";

      if (cond.indicator_1) {
        sellRules.push({
          operator: op,
          indicator_1: cond.indicator_1,
          indicator_2: cond.indicator_2
        });
      } else if (cond.value_indicator) {
        sellRules.push({
          operator: op,
          indicator: cond.indicator,
          value_indicator: cond.value_indicator
        });
      } else {
        const defaultSellVal = (cond.value >= 50) ? 30 : 70;
        sellRules.push({
          operator: op,
          indicator: cond.indicator,
          value: defaultSellVal
        });
      }
    });
  }

  return {
    buy: buyRules.length ? buyRules : [{ operator: "lt", indicator: "rsi_14", value: 30 }],
    sell: sellRules.length ? sellRules : [{ operator: "gt", indicator: "rsi_14", value: 70 }]
  };
}

async function saveStrategy() {
  const strategyName = "استراتيجية بدون كود";
  const payload = {
    name: strategyName,
    description: "استراتيجية تم إنشاؤها من واجهة n8n",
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
  const ring = $(".ring");
  if (ring) ring.style.setProperty("--value", 0);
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
  const ring = $(".ring");
  if (ring) ring.style.setProperty("--value", Math.round(result.win_rate || 0));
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
  if (!svg) return;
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
  const body = $("#trades-body");
  if (body) body.innerHTML = rows.join("") || `<tr><td colspan="8">لا توجد صفقات مكتملة في هذه النتيجة.</td></tr>`;
}

function initSidebar() {
  $$(".group-head").forEach((head) => {
    head.addEventListener("click", () => {
      const group = head.closest(".tool-group");
      group.classList.toggle("is-open");
      const arrow = head.querySelector("span:last-child");
      if (arrow) {
        arrow.textContent = group.classList.contains("is-open") ? "▾" : "▴";
      }
    });
  });

  $$(".tool-item").forEach((item) => {
    item.addEventListener("click", () => {
      const type = item.dataset.nodeType;
      const label = item.dataset.label;
      
      let inputs = [];
      let outputs = [];
      let data = {};

      if (type === "data_feed") {
        outputs = [{ id: "out_price", label: "سعر الإغلاق" }, { id: "out_vol", label: "حجم التداول" }];
      } else if (['sma', 'ema', 'rsi'].includes(type)) {
        inputs = [{ id: "in_price", label: "سعر الإغلاق" }];
        outputs = [{ id: `out_${type}`, label: type.toUpperCase() }];
        data = { period: type === "rsi" ? 14 : type === "sma" ? 50 : 200 };
      } else if (type === "compare") {
        inputs = [{ id: "in_a", label: "المؤشر 1" }, { id: "in_b", label: "المؤشر 2" }];
        outputs = [{ id: "out_res", label: "النتيجة" }];
        data = { operator: "cross_above" };
      } else if (type === "constant") {
        outputs = [{ id: "out_val", label: "القيمة" }];
        data = { val: 30 };
      } else if (type === "buy_signal" || type === "sell_signal") {
        inputs = [{ id: "in_trigger", label: "تأكيد" }];
      }

      const id = `node_${type}_${Date.now()}`;
      state.nodes.push({
        id,
        type,
        label: `${label} ${data.period ? `(${data.period})` : data.val ? `(${data.val})` : ''}`,
        x: 150 + Math.random() * 150,
        y: 150 + Math.random() * 150,
        inputs,
        outputs,
        data
      });

      renderCanvas();
      showToast(`تمت إضافة عقدة ${label} جديدة.`);
    });
  });
}

function initActions() {
  $("#clear-canvas").addEventListener("click", () => {
    state.nodes = [];
    state.connections = [];
    renderCanvas();
    showToast("تم مسح لوحة العمل بالكامل.");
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

// Window resize handler to redraw connections dynamically
window.addEventListener("resize", drawConnections);

initNavigation();
initSidebar();
initActions();
initCanvasEvents();
renderCanvas();
setRoute(routeName());
