/* P Block Live Data – Prototype 5. Plain JS, no dependencies. All data simulated. */
const DATA = window.PBLOCK_DATA;
const NOW = DATA.now;
const LEVELS = ["11", "10", "9", "8", "7", "6", "5", "4", "3", "2", "1", "B"]; // top to bottom; B = basement, 11 = roof
const lvlShort = (l) => (l === "B" ? "B" : `L${l}`);
const lvlName = (l) => (l === "B" ? "Basement" : l === "11" ? "Level 11 (roof)" : `Level ${l}`);
const state = { metric: "co2", levelMetric: "co2", period: "today", mview: "list", zoom: false };
const isPhone = () => window.matchMedia("(max-width: 700px)").matches;
const STANDARD_METRICS = ["co2", "pm25", "co"]; // measures with a limit in the proposed standard

// Proposed IAQ standard (Morawska et al., Science 2024; pblockproject.com/about Table 1)
const METRICS = {
  co2: { label: "CO₂", unit: "ppm", decimals: 0, limit: 800, window: 1, note: "" },
  pm25: { label: "PM2.5", unit: "µg/m³", decimals: 1, limit: 15, window: 6, note: "1-hour average" },
  co: { label: "CO", unit: "mg/m³", decimals: 1, limit: 10, window: 48, note: "8-hour average" },
  temp: { label: "Temperature", short: "Temp.", unit: "°C", decimals: 1, window: 1, note: "" },
  rh: { label: "Humidity", unit: "%", decimals: 0, window: 1, note: "" },
};
const STATUS = {
  good: { icon: "✓", label: "Meets standard", color: "var(--good)" },
  warning: { icon: "!", label: "Close to limit", color: "var(--warning)" },
  critical: { icon: "✕", label: "Above standard", color: "var(--critical)" },
  offline: { icon: "–", label: "Offline", color: "var(--nodata)" },
  info: { icon: "i", label: "No IAQ limit", color: "var(--navy-soft)" },
};
const STATUS_ORDER = ["good", "warning", "critical", "offline"];

const $ = (sel) => document.querySelector(sel);
const fmt = (value, decimals) => (value == null ? "–" : value.toFixed(decimals));
const monitorsOn = (level) => DATA.monitors.filter((m) => String(m.level) === String(level));
const hasMetric = (m, key) => key in m.series;

/* ---------- values and status ---------- */
function windowMean(values, idx, size) {
  if (values[idx] == null) return null;
  const window = values.slice(Math.max(0, idx - size + 1), idx + 1).filter((v) => v != null);
  return window.reduce((a, b) => a + b, 0) / window.length;
}

/** Value used for display and compliance, averaged over the standard's window. */
function valueAt(m, key, idx = NOW) {
  return hasMetric(m, key) ? windowMean(m.series[key], idx, METRICS[key].window) : null;
}

function statusOf(key, value) {
  if (value == null) return "offline";
  const limit = METRICS[key].limit;
  if (limit == null) return "info";
  if (value > limit) return "critical";
  if (value >= limit * 0.875) return "warning";
  return "good";
}

function lastSeen(m) {
  const values = m.series.co2;
  for (let i = NOW; i >= 0; i--) if (values[i] != null) return DATA.times[i];
  return null;
}

function countStatuses(monitors, key) {
  const counts = { good: 0, warning: 0, critical: 0, offline: 0 };
  monitors.filter((m) => hasMetric(m, key)).forEach((m) => counts[statusOf(key, valueAt(m, key))]++);
  return counts;
}

/* ---------- small renderers ---------- */
function chip(status, text) {
  const s = STATUS[status];
  return `<span class="chip s-${status}"><i aria-hidden="true">${s.icon}</i>${text || s.label}</span>`;
}

function meter(counts) {
  const total = STATUS_ORDER.reduce((sum, k) => sum + counts[k], 0);
  if (!total) return `<div class="meter empty"></div>`;
  return `<div class="meter" role="img" aria-label="${STATUS_ORDER.map((k) => `${counts[k]} ${STATUS[k].label}`).join(", ")}">` +
    STATUS_ORDER.filter((k) => counts[k]).map((k) => `<span style="flex:${counts[k]};background:${STATUS[k].color}"></span>`).join("") + "</div>";
}

function legendChips(counts) {
  return STATUS_ORDER.filter((k) => counts[k]).map((k) => chip(k, `${counts[k]} ${STATUS[k].label.toLowerCase()}`)).join("");
}

/* ---------- periods and the building verdict (example rules, to agree with the team) ---------- */
const PERIODS = {
  today: { label: "Today", from: 144, to: NOW },
  yesterday: { label: "Yesterday", from: 0, to: 143 },
  week: { label: "Last 7 days", short: "7 days", from: 0, to: NOW },
  month: { label: "Last month", short: "Month", from: 0, to: NOW },
};
const OCCUPIED_FROM = 7, OCCUPIED_TO = 19; // assumed occupied hours (no people counting yet)
const isOccupied = (i) => { const h = +DATA.times[i].slice(0, 2); return h >= OCCUPIED_FROM && h < OCCUPIED_TO; };
const measured = (m) => STANDARD_METRICS.filter((k) => hasMetric(m, k));
const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

/** Example rule: a space meets the standard when every limit it measures is met. */
/** Status of one measure at idx: good / warning (close to limit) / critical / offline. */
const measureStatusAt = (m, key, idx) => statusOf(key, valueAt(m, key, idx));

/** Example rule: a space takes the worst status of the limits it measures. */
function spaceStatusAt(m, idx) {
  const states = measured(m).map((k) => measureStatusAt(m, k, idx));
  for (const s of ["offline", "critical", "warning"]) if (states.includes(s)) return s;
  return "good";
}
const spaceMeetsAt = (m, idx) => { const s = spaceStatusAt(m, idx); return s === "offline" ? null : s === "good"; };

/** Shares of time in use (good / warning / critical / offline) for one measure, or all measures when key is null. */
function timeShares(monitors, key, period) {
  const s = { good: 0, warning: 0, critical: 0, offline: 0 };
  monitors.forEach((m) => {
    if (key && !hasMetric(m, key)) return;
    for (let i = period.from; i <= period.to; i++) {
      if (isOccupied(i)) s[key ? measureStatusAt(m, key, i) : spaceStatusAt(m, i)]++;
    }
  });
  return s;
}
const totalOf = (s) => s.good + s.warning + s.critical + s.offline;
const metPct = (s) => pct(s.good, totalOf(s)); // only green counts as meeting the standard

function timeMeter(s) {
  const total = totalOf(s);
  if (!total) return `<div class="meter empty"></div>`;
  return `<div class="meter" role="img" aria-label="${STATUS_ORDER.map((k) => `${pct(s[k], total)}% ${STATUS[k].label}`).join(", ")}">` +
    STATUS_ORDER.filter((k) => s[k]).map((k) => `<span style="flex:${s[k]};background:${STATUS[k].color}"></span>`).join("") + "</div>";
}

/** Compact chips: icon + % only; the meaning is in the single legend (and on hover). */
function timeChips(s) {
  const total = totalOf(s);
  return STATUS_ORDER.filter((k) => s[k]).map((k) =>
    `<span class="chip s-${k}" title="${STATUS[k].label}"><i aria-hidden="true">${STATUS[k].icon}</i>${pct(s[k], total) || "<1"}%<span class="sr-only"> ${STATUS[k].label.toLowerCase()}</span></span>`).join("");
}

/** The one legend for the overview. */
const legendKey = () => `<div class="legend-key" aria-label="Legend">${STATUS_ORDER.map((k) =>
  `<span class="s-${k}"><i aria-hidden="true">${STATUS[k].icon}</i>${STATUS[k].label}</span>`).join("")}</div>`;

const VERDICT_TIP = "Example of the overall formula. To be defined by the team.";
const infoTip = (text) => `<span class="info-tip" tabindex="0" aria-label="${text}" data-tip="${text}">i</span>`;

function verdictCard(period) {
  const s = timeShares(DATA.monitors, null, period);
  return `<div class="card verdict">
    <div class="verdict-top"><span class="verdict-label">Building result · ${period.label.toLowerCase()} ${infoTip(VERDICT_TIP)}</span>${legendKey()}</div>
    <div class="verdict-value">${metPct(s)}%<small> meets standard</small></div>
    ${timeMeter(s)}
    <div class="legend small">${timeChips(s)}</div>
  </div>`;
}

/* ---------- views ---------- */
function viewOverview() {
  const period = PERIODS[state.period];
  const kpi = (key, title, sub) => {
    const s = timeShares(DATA.monitors, key, period);
    return `<div class="card"><h3>${title}</h3>
      <div class="kpi-value">${metPct(s)}%<small> meets standard</small></div>
      <div class="muted small">${DATA.monitors.filter((m) => hasMetric(m, key)).length} monitors</div>${timeMeter(s)}
      <div class="legend small">${timeChips(s)}</div><p class="muted small">${sub}</p></div>`;
  };
  const key = state.levelMetric;
  const label = METRICS[key].label;
  const rows = LEVELS.map((level) => {
    const monitors = monitorsOn(level).filter((m) => hasMetric(m, key));
    const count = `${monitors.length} monitor${monitors.length === 1 ? "" : "s"}`;
    if (!monitors.length) {
      return `<a class="level-row" href="#/level/${level}"><span class="level-num">${lvlShort(level)}</span>${meter({ good: 0, warning: 0, critical: 0, offline: 0 })}
        <span class="small muted">0 monitors</span><span class="small muted">No ${label} monitors on this level</span><span aria-hidden="true">→</span></a>`;
    }
    const s = timeShares(monitors, key, period);
    return `<a class="level-row" href="#/level/${level}"><span class="level-num">${lvlShort(level)}</span>
      <span class="level-meter">${timeMeter(s)}</span><span class="small">${count}</span>
      <span class="small muted">${metPct(s)}% meets ${label} standard</span><span aria-hidden="true">→</span></a>`;
  }).join("");
  const levelTabs = STANDARD_METRICS.map((k) =>
    `<button type="button" data-level-metric="${k}" class="${k === key ? "is-active" : ""}">${METRICS[k].label}</button>`).join("");
  const periodTabs = Object.entries(PERIODS).map(([k, p]) =>
    `<button type="button" data-period="${k}" class="${k === state.period ? "is-active" : ""}">${p.short ? `<span class="lbl-full">${p.label}</span><span class="lbl-short">${p.short}</span>` : p.label}</button>`).join("");
  return `
  <div class="section-head"><h2><span class="section-num">01</span>General overview</h2>
    <div class="metric-tabs period-tabs fit-row" role="group" aria-label="Time period">${periodTabs}</div></div>
  ${verdictCard(period)}
  <div class="grid grid-4">
    ${kpi("co2", "CO₂ · ventilation", "Every monitor measures CO₂.")}
    ${kpi("pm25", "PM2.5 · fine particles", "Measured by B- and C-type monitors only.")}
    ${kpi("co", "CO · carbon monoxide", "Measured by C-type monitors (car park and foyer).")}
    <div class="card placeholder"><h3>Ventilation per person</h3><div class="kpi-value">–</div>
      <p class="muted small">The standard asks for 14 L/s per person. This needs people counting, which is not available yet.</p></div>
  </div>
  <div class="section-head" style="margin-top:36px"><h2><span class="section-num">02</span>By level</h2>
    <div class="metric-tabs" role="group" aria-label="Measure shown by level">${levelTabs}</div></div>
  <div class="card level-stack">${rows}</div>
  <div class="more-actions">
    <a class="btn ghost" href="#/3d">P Block 3D view</a>
  </div>`;
}

function viewLevel(level) {
  const key = state.metric;
  const monitors = monitorsOn(level);
  if (!monitors.length) return viewEmptyLevel(level, key);
  const dots = monitors.map((m) => {
    if (!hasMetric(m, key)) return `<a class="dot small s-none" href="#/space/${m.id}" style="left:${m.x}%;top:${m.y}%" aria-label="Room ${m.room}: not measured"></a>`;
    const value = valueAt(m, key);
    const status = statusOf(key, value);
    return `<a class="dot s-${status}" href="#/space/${m.id}" data-dot="${m.id}" style="left:${m.x}%;top:${m.y}%"
      aria-label="Room ${m.room}: ${value == null ? "offline" : `${fmt(value, METRICS[key].decimals)} ${METRICS[key].unit}, ${STATUS[status].label}`}">${value == null ? "off" : fmt(value, METRICS[key].decimals)}</a>`;
  }).join("");
  const rows = monitors.map((m) => {
    const measured = hasMetric(m, key);
    const value = valueAt(m, key);
    const status = measured ? statusOf(key, value) : null;
    return `<a class="space-row" href="#/space/${m.id}"><span>Room ${m.room} <span class="muted small">· ${m.use}</span><br>${measured ? chip(status) : `<span class="muted small">Not measured</span>`}</span>
      <span class="val">${measured ? fmt(value, METRICS[key].decimals) : ""}</span></a>`;
  }).join("");
  const metricTabs = Object.entries(METRICS).map(([k, m]) => `<button type="button" data-metric="${k}" class="${k === key ? "is-active" : ""}"${hasMetricOnLevel(level, k) ? "" : ` disabled title="No ${m.label} monitors on this level"`}>${m.short ? `<span class="lbl-full">${m.label}</span><span class="lbl-short">${m.short}</span>` : m.label}</button>`).join("");
  const legend = METRICS[key].limit != null
    ? STATUS_ORDER.map((k) => chip(k)).join("") + `<span class="chip"><i class="none-dot"></i>Not measured here</span>`
    : `${chip("info")} <span class="muted small">Comfort information only; the proposed standard sets no limit.</span>`;
  return `
  ${levelStrip(level, key)}
  <div class="level-head"><h1>${lvlName(level)} <span>· ${METRICS[key].label}${METRICS[key].note ? ` (${METRICS[key].note})` : ""}, ${METRICS[key].unit}</span></h1></div>
  <div class="metric-tabs scroll-x" role="group" aria-label="Measure">${metricTabs}</div>
  ${levelSummary(level, key)}
  <div class="seg m-only" role="group" aria-label="Show as">${["list", "plan"].map((v) =>
    `<button type="button" data-mview="${v}" class="${state.mview === v ? "is-active" : ""}">${v === "list" ? "List" : "Plan"}</button>`).join("")}</div>
  <div class="level-body mview-${state.mview}">
  ${groupedList(monitors, key)}
  <div class="level-layout">
    <div><div class="plan-wrap${state.zoom ? " zoomed" : ""}"><button type="button" class="zoom-btn m-only" data-zoom>${state.zoom ? "Fit to screen" : "⤢ Zoom in"}</button><div class="plan"><img src="assets/levels/level-${level}.png" alt="${lvlName(level)} floor plan">${dots}</div></div>
      <div class="legend small" style="margin-top:12px">${legend}</div>
      <p class="muted small">${+level >= 7 ? "Rooms from the monitor deployment list (9 Dec 2026). Position within each room and space use are approximate." : "Monitor positions are assumed for this prototype."}</p></div>
    <div class="card desk-list" style="padding:12px"><div class="zone-head">${monitors.length} monitors</div><div class="space-list">${rows}</div></div>
  </div></div>`;
}

/** A level with no monitors yet (B, 9, 10, 11): the plan only. */
function viewEmptyLevel(level, key) {
  return `
  ${levelStrip(level, key)}
  <div class="level-head"><h1>${lvlName(level)}</h1></div>
  <p class="muted">No air quality monitors on this level yet. The floor plan is shown for reference.</p>
  <div class="plan-wrap"><div class="plan"><img src="assets/levels/level-${level}.png" alt="${lvlName(level)} floor plan"></div></div>`;
}

/* ---------- phone-only parts of the level view ---------- */
const WORST = ["critical", "warning", "offline", "good"];
/** Worst current status on a level for one measure (offline only if nothing else reports). */
function levelStatusNow(level, key) {
  if (METRICS[key].limit == null) return "info";
  const states = monitorsOn(level).filter((m) => hasMetric(m, key)).map((m) => statusOf(key, valueAt(m, key)));
  if (!states.length) return "none";
  return ["critical", "warning", "good", "offline"].find((s) => states.includes(s));
}

function levelStrip(level, key) {
  return `<nav class="level-strip m-only" aria-label="Choose level">${LEVELS.map((l) =>
    `<a href="#/level/${l}" class="${l === level ? "is-active" : ""}"${l === level ? ' aria-current="page"' : ""}>${lvlShort(l)}<i class="lvl-bar st-${levelStatusNow(l, key)}"></i></a>`).join("")}</nav>`;
}

function levelSummary(level, key) {
  const monitors = monitorsOn(level).filter((m) => hasMetric(m, key));
  if (METRICS[key].limit == null) {
    return `<div class="lsum m-only"><div class="muted small">${monitors.length} monitors · last updated ${DATA.times[NOW]}</div>
      <div class="small">Comfort information only; the proposed standard sets no limit.</div></div>`;
  }
  const s = timeShares(monitors, key, PERIODS.today);
  return `<div class="lsum m-only"><div class="small muted">${lvlName(level)} · ${METRICS[key].label} · today</div>
    <div class="verdict-value">${metPct(s)}%<small> meets standard</small></div>${timeMeter(s)}
    <div class="muted small">${monitors.length} monitors · last updated ${DATA.times[NOW]}</div></div>`;
}

/** Phone list: rooms grouped by current status, worst first. */
function groupedList(monitors, key) {
  const hasLimit = METRICS[key].limit != null;
  const groups = hasLimit ? [...WORST, "none"] : ["info", "offline", "none"];
  const statusFor = (m) => (!hasMetric(m, key) ? "none" : statusOf(key, valueAt(m, key)));
  const title = (g) => (g === "none" ? "Not measured here" : g === "info" ? "Readings" : STATUS[g].label);
  return `<div class="m-list m-only">${groups.map((g) => {
    const list = monitors.filter((m) => statusFor(m) === g)
      .sort((a, b) => (valueAt(b, key) ?? -1) - (valueAt(a, key) ?? -1));
    if (!list.length) return "";
    return `<div class="grp">${title(g)} · ${list.length}</div><div class="rlist">${list.map((m) => {
      const v = valueAt(m, key);
      return `<a class="rrow" href="#/space/${m.id}"><span><i class="st st-${g}"></i>${m.room} <small>· ${m.use}</small></span>
        <b>${g === "none" ? "" : fmt(v, METRICS[key].decimals)} <span aria-hidden="true">›</span></b></a>`;
    }).join("")}</div>`;
  }).join("")}</div>`;
}

/** Card shown when a plan marker is tapped on a phone. */
function showDotCard(id) {
  const m = DATA.monitors.find((x) => x.id === id);
  const key = state.metric;
  const v = valueAt(m, key);
  const status = statusOf(key, v);
  const card = $("#dot-card");
  card.innerHTML = `<button type="button" class="dc-close" data-dot-close aria-label="Close">×</button>
    <div class="dc-room">Room ${m.room} <span class="muted small">· ${m.use}</span></div>
    <div class="verdict-value">${v == null ? "–" : fmt(v, METRICS[key].decimals)}<small> ${METRICS[key].unit} ${METRICS[key].label}</small></div>
    ${chip(status)}
    <a class="btn dc-open" href="#/space/${m.id}">Open room</a>`;
  card.hidden = false;
}

function statCard(m, key) {
  const metric = METRICS[key];
  if (!hasMetric(m, key)) {
    return `<div class="card placeholder"><h3>${metric.label}</h3><div class="kpi-value">–</div>
      <p class="muted small">Not measured: ${m.kind}-type monitors have no ${metric.label} sensor.</p></div>`;
  }
  const value = valueAt(m, key);
  const day = m.series[key].slice(NOW - 143, NOW + 1).filter((v) => v != null);
  const avg = day.reduce((a, b) => a + b, 0) / day.length;
  return `<div class="card"><h3>${metric.label}${metric.note ? ` <span class="muted small">${metric.note}</span>` : ""}</h3>
    <div class="kpi-value">${fmt(value, metric.decimals)}<small> ${metric.unit}</small></div>${chip(statusOf(key, value))}
    <div class="stats"><span>24 h min <b>${fmt(Math.min(...day), metric.decimals)}</b></span><span>avg <b>${fmt(avg, metric.decimals)}</b></span><span>max <b>${fmt(Math.max(...day), metric.decimals)}</b></span></div></div>`;
}

function viewSpace(id) {
  const m = DATA.monitors.find((x) => x.id === id);
  if (!m) return `<p>Space not found. <a href="#/overview">Back to the building</a></p>`;
  const offline = m.series.co2[NOW] == null;
  const charts = ["co2", "pm25", "co", "temp", "rh"].filter((key) => hasMetric(m, key));
  return `
  <a class="back-link" href="#/level/${m.level}"><span aria-hidden="true">←</span> Back to Level ${m.level}</a>
  <h1>Room ${m.room} <span>· ${m.use}, Level ${m.level}</span></h1>
  <p class="muted small">Monitor ${m.id} (${m.kind}-type) · ${m.level >= 7 ? "room from the deployment list (9 Dec 2026)" : "location assumed for the prototype"}</p>
  ${offline ? `<div class="alert">${chip("offline")} This monitor has not reported since ${lastSeen(m)}. The charts show its readings up to then.</div>` : ""}
  <div class="grid grid-4" style="margin-top:18px">
    ${statCard(m, "co2")}${statCard(m, "pm25")}${statCard(m, "co")}
    <div class="card placeholder"><h3>Ventilation per person</h3><div class="kpi-value">–</div>
      <p class="muted small">Standard: 14 L/s per person while occupied. Needs a people count for this space.</p></div>
  </div>
  <h2 style="margin-top:28px">Last 24 hours</h2>
  <div class="grid grid-2">
    ${charts.map((key) => `<div class="card chart-card"><h3>${METRICS[key].label}${METRICS[key].note ? `, ${METRICS[key].note}` : ""} <span class="muted small">${METRICS[key].unit}</span></h3>
      ${lineChart(m.series[key].map((_, i) => windowMean(m.series[key], i, METRICS[key].window)), METRICS[key])}</div>`).join("")}
  </div>
  <p class="muted small" style="margin-top:14px">Temperature and humidity are shown for comfort. The proposed standard sets no limit for them.</p>`;
}

/* ---------- chart: last 24 hours ending at NOW ---------- */
const charts = [];
function lineChart(allValues, metric) {
  const start = NOW - 143;
  const values = allValues.slice(start, NOW + 1);
  const W = 560, H = 200, L = 44, R = 12, T = 14, B = 26;
  const present = values.filter((v) => v != null);
  let lo = Math.min(...present), hi = Math.max(...present);
  if (metric.limit != null) { hi = Math.max(hi, metric.limit * 1.08); lo = Math.min(lo, metric.limit > 100 ? 350 : 0); } // CO2 axis from ~outdoor level
  const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
  const last = values.length - 1;
  const x = (i) => L + (i / last) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  let path = "", pen = false;
  values.forEach((v, i) => { if (v == null) { pen = false; return; } path += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; });
  const ticks = [0, 1, 2, 3].map((k) => lo + ((hi - lo) * k) / 3);
  const hours = [0, 36, 72, 108, last].map((i) => `<text class="axis-label" x="${x(i)}" y="${H - 6}" text-anchor="middle">${DATA.times[start + i]}</text>`).join("");
  const id = charts.push({ values, start, metric, x, L, W, R, last }) - 1;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" data-chart="${id}" role="img" aria-label="${metric.label} over the last 24 hours">
    ${ticks.map((t) => `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text class="axis-label" x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${t.toFixed(t > 50 ? 0 : 1)}</text>`).join("")}
    ${hours}
    ${metric.limit != null ? `<line class="threshold" x1="${L}" x2="${W - R}" y1="${y(metric.limit)}" y2="${y(metric.limit)}"/><text class="threshold-label" x="${W - R}" y="${y(metric.limit) - 5}" text-anchor="end">${metric.limit} ${metric.unit} limit</text>` : ""}
    <path class="series" d="${path}"/>
    <line class="hover-line" y1="${T}" y2="${H - B}" visibility="hidden"/>
    <rect class="overlay" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/>
  </svg>`;
}

function bindCharts() {
  const tip = $("#tooltip");
  document.querySelectorAll("svg.chart").forEach((svg) => {
    const chart = charts[+svg.dataset.chart];
    const hoverLine = svg.querySelector(".hover-line");
    const overlay = svg.querySelector(".overlay");
    overlay.addEventListener("mousemove", (event) => {
      const box = svg.getBoundingClientRect();
      const px = ((event.clientX - box.left) / box.width) * chart.W;
      const i = Math.max(0, Math.min(chart.last, Math.round(((px - chart.L) / (chart.W - chart.L - chart.R)) * chart.last)));
      hoverLine.setAttribute("x1", chart.x(i)); hoverLine.setAttribute("x2", chart.x(i)); hoverLine.setAttribute("visibility", "visible");
      tip.hidden = false;
      tip.innerHTML = `${DATA.times[chart.start + i]}<br><b>${chart.values[i] == null ? "No data" : `${fmt(chart.values[i], chart.metric.decimals)} ${chart.metric.unit}`}</b>`;
      tip.style.left = `${event.clientX + 14}px`; tip.style.top = `${event.clientY - 40}px`;
    });
    overlay.addEventListener("mouseleave", () => { tip.hidden = true; hoverLine.setAttribute("visibility", "hidden"); });
  });
}

/* ---------- shell ---------- */
function render() {
  const [, route, param] = (location.hash || "#/overview").split("/");
  charts.length = 0;
  const level = LEVELS.includes(param) ? param : "8";
  if (route === "level" && !hasMetricOnLevel(level, state.metric)) state.metric = "co2";
  $("#view").innerHTML = route === "level" ? viewLevel(level) : route === "space" ? viewSpace(param) : route === "3d" ? window.View3D.html() : viewOverview();
  if (route === "3d") window.View3D.mount();
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("is-active", a.dataset.nav === (route === "space" ? "level" : route || "overview")));
  const levelNav = $("#level-nav");
  levelNav.hidden = $("#level-sep").hidden = route !== "level";
  levelNav.innerHTML = route === "level" ? [...LEVELS].reverse().map((l) =>
    `<a href="#/level/${l}" class="${l === level ? "is-active" : ""}">${lvlShort(l)}</a>`).join("") : "";
  $("#dot-card").hidden = true;
  const strip = $(".level-strip"), on = strip && strip.querySelector(".is-active");   // keep the current level in sight on phones
  if (on) strip.scrollLeft = on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2;
  document.querySelectorAll(".scroll-x, .level-strip").forEach((row) => {
    const mark = () => row.classList.toggle("has-more", row.scrollLeft + row.clientWidth < row.scrollWidth - 2);
    mark(); row.addEventListener("scroll", mark, { passive: true });
  });
  $("#updated").textContent = `Last updated ${DATA.times[NOW]}`;
  bindCharts();
}

function hasMetricOnLevel(level, key) {
  return METRICS[key].limit == null || monitorsOn(level).some((m) => hasMetric(m, key));
}

document.addEventListener("click", (event) => {
  const metric = event.target.closest("[data-metric]");
  if (metric) { state.metric = metric.dataset.metric; render(); }
  const levelMetric = event.target.closest("[data-level-metric]");
  if (levelMetric) { state.levelMetric = levelMetric.dataset.levelMetric; render(); }
  const period = event.target.closest("[data-period]");
  if (period) { state.period = period.dataset.period; render(); }
  if (event.target.closest(".site-header .brand")) window.scrollTo({ top: 0, behavior: "smooth" }); // same page: hashchange does not fire
  const mview = event.target.closest("[data-mview]");
  if (mview) { state.mview = mview.dataset.mview; render(); }
  if (event.target.closest("[data-zoom]")) { state.zoom = !state.zoom; render(); }
  const dot = event.target.closest("[data-dot]");
  if (dot && isPhone()) { event.preventDefault(); showDotCard(dot.dataset.dot); return; }
  if (event.target.closest("[data-dot-close]")) $("#dot-card").hidden = true;
  const opener = event.target.closest("[data-open-modal]");
  if (opener) document.getElementById(opener.dataset.openModal).hidden = false;
  const modal = event.target.closest(".modal");
  if (modal && (event.target.closest("[data-close]") || event.target === modal)) modal.hidden = true;
});
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
window.addEventListener("resize", () => document.querySelectorAll(".scroll-x, .level-strip").forEach((row) => row.dispatchEvent(new Event("scroll"))));
render();
