/* P Block 3D view – the 12 level plans (B to 11) stacked as a building. Plain JS, no libraries.
   window.View3D.html() returns the markup; window.View3D.mount() starts it after the markup is on the page. */
(() => {
  const DATA = window.PBLOCK_DATA, NOW = DATA.now;

  /* Each plan was rendered from its PDF at 2296 px wide. The PDFs are fitted to the page, so their scale differs.
     tf = [s, ax, ay] maps a point of that render onto level 8's render: X = s·(x − ax) + 1111, Y = s·(y − ay) + 824
     (1111, 824 = lift 1 on level 8). s and the anchor come from the lift labels (lift 1 with lifts 2–3 or 4–5),
     checked against the GP140/GP141 section diagram on each sheet. Level 10 uses the stair core it shares with level 9. */
  const IMG = "assets/levels/";
  const FLOORS = [
    { id: "B", label: "Basement", crop: [780, 82, 2060, 1580], tf: [1.0, 1106, 1011] },
    { id: "1", label: "Level 1", crop: [640, 210, 2060, 1445], tf: [1.222, 915, 999] },
    { id: "2", label: "Level 2", crop: [535, 205, 2060, 1445], tf: [1.359, 847, 1035] },
    { id: "3", label: "Level 3", crop: [600, 455, 2060, 1560], tf: [1.347, 835, 1181] },
    { id: "4", label: "Level 4", crop: [735, 160, 2060, 1500], tf: [1.08, 1027, 1058] },
    { id: "5", label: "Level 5", crop: [795, 105, 2060, 1560], tf: [1.0, 1113, 1080] },
    { id: "6", label: "Level 6", crop: [795, 110, 2060, 1555], tf: [1.009, 1106, 1076] },
    { id: "7", label: "Level 7", crop: [795, 240, 2060, 1420], tf: [1.0, 1111, 942] },
    { id: "8", label: "Level 8", crop: [795, 360, 2060, 1305], tf: [1.0, 1111, 824] },
    { id: "9", label: "Level 9", crop: [665, 440, 2060, 1220], tf: [1.213, 926, 823] },
    { id: "10", label: "Level 10", crop: [1905, 530, 2060, 780], tf: [0.8815, 503, 621.6] },
    { id: "11", label: "Level 11 (roof)", crop: [800, 360, 2060, 1305], tf: [1.0, 1111, 824] },
  ];
  const toRef = (f, x, y) => [f.tf[0] * (x - f.tf[1]) + 1111, f.tf[0] * (y - f.tf[2]) + 824];
  FLOORS.forEach((f) => { const [a, b, c, d] = f.crop; [f.x0, f.y0] = toRef(f, a, b); [f.x1, f.y1] = toRef(f, c, d); });
  const FRAME = { x0: Math.min(...FLOORS.map((f) => f.x0)), y0: Math.min(...FLOORS.map((f) => f.y0)),
    x1: Math.max(...FLOORS.map((f) => f.x1)), y1: Math.max(...FLOORS.map((f) => f.y1)) };
  const FW = FRAME.x1 - FRAME.x0, FH = FRAME.y1 - FRAME.y0;
  const pctX = (x) => ((x - FRAME.x0) / FW) * 100, pctY = (y) => ((y - FRAME.y0) / FH) * 100;

  /* Measures, limits and status rules come from app.js (METRICS, valueAt, statusOf, hasMetric, fmt), so the 3D view
     shows exactly what the level pages show: CO2, PM2.5 (1-hour average), CO (8-hour average), temperature and humidity. */
  const LABEL = { good: "Meets standard", warning: "Close to limit", critical: "Above standard", offline: "Offline", info: "No IAQ limit" };
  const ORDER = ["critical", "warning", "offline", "good", "info"];
  const M = () => METRICS[state.metric];
  const show = (v) => (v == null ? "off" : fmt(v, M().decimals));
  const monitors = (id) => DATA.monitors.filter((m) => (id == null || String(m.level) === id) && hasMetric(m, state.metric))
    .map((m) => { const v = valueAt(m, state.metric); return { ...m, v, s: statusOf(state.metric, v) }; });
  const what = () => `${M().label}${M().note ? ` (${M().note})` : ""}, ${M().unit} · ${DATA.times[NOW]}`;
  const short = (f) => (f.id === "B" ? "B" : "L" + f.id);

  const state = { metric: "co2", selected: null, mode: "building", rot: -32, tilt: 58, spread: false, focus: null, view: null, fit: null };
  let scene, building, stack, BW, BH;

  function html() {
    return `<div class="v3d">
      <div class="v3d-head"><h1>P Block 3D view</h1>
        <p class="muted small">All levels of the building, stacked. Each point is a monitor coloured by the chosen measure at ${DATA.times[NOW]}. Drag to rotate, click a level to see it from above.</p>
        <div class="metric-tabs scroll-x" role="group" aria-label="Measure">${Object.entries(METRICS).map(([k, m]) =>
          `<button type="button" data-3d-metric="${k}" class="${k === state.metric ? "is-active" : ""}">${m.short ? `<span class="lbl-full">${m.label}</span><span class="lbl-short">${m.short}</span>` : m.label}</button>`).join("")}</div></div>
      <div class="v3d-wrap">
        <div class="scene" id="scene3d">
          <div class="building"><div class="stack"></div></div>
          <button type="button" class="back3d" data-3d-back>← Back to building</button>
          <div class="floor-title"></div>
          <span class="hint"></span>
          <div class="controls">
            <button type="button" data-3d-view="iso" class="is-active">3D view</button>
            <button type="button" data-3d-view="top">From above</button>
            <button type="button" data-3d-spread>Spread levels</button>
          </div>
          <div class="zoomctl" role="group" aria-label="Zoom">
            <button type="button" data-3d-zoom="in" aria-label="Zoom in">+</button>
            <button type="button" data-3d-zoom="out" aria-label="Zoom out">−</button>
            <button type="button" data-3d-fit aria-label="Fit level to screen">Fit</button>
          </div>
        </div>
        <aside class="panel3d">
          <div class="lvl-buttons"></div>
          <div class="detail3d"></div>
          <p class="note3d">Plans for every level come from the PDFs, scaled and lined up on the lift core. Rooms on levels 7–8 come from the deployment list (9 Dec 2026); other monitors and all readings are simulated.</p>
        </aside>
      </div></div>`;
  }

  function camera() {
    const gap = state.spread ? 60 : 34;
    building.style.setProperty("--gap", `${gap}px`);
    const phone = scene.clientWidth < 600;
    let zoom = phone ? (scene.clientWidth / BW) * 0.95 : 0.78, panx = 0, pany = 0, rot = state.rot, tilt = state.tilt;
    if (state.mode === "floor") {
      const f = FLOORS.find((x) => x.id === state.selected);
      const w = ((f.x1 - f.x0) / FW) * BW, h = ((f.y1 - f.y0) / FH) * BH;
      zoom = Math.min((scene.clientWidth * 0.9) / w, (scene.clientHeight * 0.74) / h, 4);
      const cx = ((f.x0 + f.x1) / 2 - FRAME.x0) / FW * BW - BW / 2, cy = ((f.y0 + f.y1) / 2 - FRAME.y0) / FH * BH - BH / 2;
      panx = -cx * zoom; pany = -cy * zoom + 18; rot = 0; tilt = 0;
      state.fit = { zoom, panx, pany };
      if (!state.view) state.view = { ...state.fit };   // the user's own zoom and pan on this level
      ({ zoom, panx, pany } = state.view);
    }
    Object.entries({ "--zoom": zoom, "--inv": 1 / zoom, "--panx": `${panx}px`, "--pany": `${pany}px`, "--rot": `${rot}deg`, "--tilt": `${tilt}deg` })
      .forEach(([k, v]) => building.style.setProperty(k, v));
    return gap;
  }

  function renderStack() {
    const gap = camera();
    scene.classList.toggle("floor-mode", state.mode === "floor");
    const sel = FLOORS.findIndex((f) => f.id === state.selected);
    stack.innerHTML = FLOORS.map((f, i) => {
      const box = `left:${pctX(f.x0)}%;top:${pctY(f.y0)}%;width:${pctX(f.x1) - pctX(f.x0)}%;height:${pctY(f.y1) - pctY(f.y0)}%`;
      // floor view: bring the chosen level to the middle of the stack so it is seen flat and at full size
      const lift = state.mode === "floor" && i === sel ? (FLOORS.length / 2 - i) * gap : 0;
      const [a, b, c, d] = f.crop;
      const pins = monitors(f.id).map((m) => {
        const [x, y] = toRef(f, a + (m.x / 100) * (c - a), b + (m.y / 100) * (d - b));
        return `<span class="pin p-${m.s}${state.focus === m.id ? " focus" : ""}" data-3d-pin="${m.id}" title="${m.room}: ${m.v == null ? "offline" : show(m.v) + " " + M().unit}"
          style="left:${pctX(x)}%;top:${pctY(y)}%">${show(m.v)}</span>`;
      }).join("");
      return `<div class="floor${i === sel ? " is-selected" : ""}" style="--i:${i};--lift:${lift}px">
        <div class="slab" data-3d-floor="${f.id}" style="${box}"><img src="${IMG}level-${f.id}.png" alt=""><span class="tag">${short(f)}</span></div>${pins}</div>`;
    }).join("");
    const f = FLOORS[sel];
    scene.querySelector(".floor-title").textContent = f && state.mode === "floor" ? `${f.label} · from above` : "";
    scene.querySelector(".hint").textContent = state.mode === "floor" ? "Scroll or pinch to zoom · drag to move" : "Drag to rotate · click a level";
  }

  function renderPanel() {
    const panel = document.querySelector(".panel3d");
    panel.querySelector(".lvl-buttons").innerHTML = [...FLOORS].reverse().map((f) =>
      `<button type="button" data-3d-floor="${f.id}" class="${f.id === state.selected ? "is-active" : ""}">${short(f)}</button>`).join("");
    const chips = (list) => ORDER.map((s) => [s, list.filter((x) => x === s).length]).filter(([, n]) => n)
      .map(([s, n]) => `<span class="chip"><i class="st3 p-${s}"></i>${n} ${LABEL[s].toLowerCase()}</span>`).join("");
    const detail = panel.querySelector(".detail3d");
    const noLimit = M().limit == null ? `<p class="muted small">Comfort information only; the proposed standard sets no limit.</p>` : "";
    if (state.selected == null) {
      const all = monitors(null);
      detail.innerHTML = `<div class="muted small">Whole building · ${what()}</div><h2>P Block</h2>
        <div class="counts">${chips(all.map((m) => m.s))}</div>${noLimit}
        <p class="muted small">${FLOORS.length} levels · ${all.length} monitors measure ${M().label}. Choose a level to see it from above.</p>`;
      return;
    }
    const f = FLOORS.find((x) => x.id === state.selected);
    const list = monitors(f.id).sort((p, q) => ORDER.indexOf(p.s) - ORDER.indexOf(q.s) || (q.v ?? 0) - (p.v ?? 0));
    detail.innerHTML = `<div class="muted small">${what()}</div><h2>${f.label}</h2>
      ${list.length ? `<div class="counts">${chips(list.map((m) => m.s))}</div>${noLimit}
      <div class="rooms3d">${list.map((m) => `<div class="room3d${state.focus === m.id ? " focus" : ""}" data-3d-pin="${m.id}">
        <span><i class="st3 p-${m.s}"></i>${m.room} <small>· ${m.use}</small></span>
        <span><b>${fmt(m.v, M().decimals)}</b>${state.focus === m.id ? ` <a href="#/space/${m.id}" class="open3d">Open ›</a>` : ""}</span></div>`).join("")}</div>`
      : `<p class="muted small">No ${M().label} monitors on this level.</p>`}`;
  }

  const render = () => { renderStack(); renderPanel(); };
  const openFloor = (id, focus = null) => {
    if (id !== state.selected || state.mode !== "floor") state.view = null;
    Object.assign(state, { selected: id, mode: "floor", focus });
    render();
  };
  const backToBuilding = () => { Object.assign(state, { mode: "building", selected: null, focus: null }); render(); };

  /* Zoom and pan in the level view. A point q (px from the scene centre) stays put while zooming. */
  function applyView() {
    const v = state.view;
    Object.entries({ "--zoom": v.zoom, "--inv": 1 / v.zoom, "--panx": `${v.panx}px`, "--pany": `${v.pany}px` }).forEach(([k, x]) => building.style.setProperty(k, x));
  }
  function zoomAt(factor, qx = 0, qy = 0) {
    const v = state.view, min = state.fit.zoom * 0.8, max = state.fit.zoom * 5;
    const z = Math.max(min, Math.min(max, v.zoom * factor)), k = z / v.zoom;
    v.panx = qx + k * (v.panx - qx); v.pany = qy + k * (v.pany - qy); v.zoom = z;
    applyView();
  }
  const fromCentre = (x, y) => { const r = scene.getBoundingClientRect(); return [x - r.left - r.width / 2, y - r.top - r.height / 2]; };
  let liveTimer;
  const live = () => { scene.classList.add("live"); clearTimeout(liveTimer); liveTimer = setTimeout(() => scene.classList.remove("live"), 180); };

  // Pointer input: rotate the building, or pan / pinch-zoom a level. A short press counts as a click.
  let drag = null, pinch = null;
  const touches = new Map();
  const inside = (e) => scene && scene.isConnected && scene.contains(e.target);

  function onDown(e) {
    if (!inside(e) || e.target.closest("button")) return;
    if (state.mode === "floor") {
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) }; }
      drag = { x: e.clientX, y: e.clientY, panx: state.view.panx, pany: state.view.pany, moved: false, floor: true };
    } else {
      drag = { x: e.clientX, y: e.clientY, rot: state.rot, tilt: state.tilt, moved: false };
    }
  }
  function onMove(e) {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (drag.floor) {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && touches.size === 2) {
        const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        live(); zoomAt(d / pinch.d, ...fromCentre((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)); pinch.d = d; drag.moved = true; return;
      }
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true; live();
      state.view.panx = drag.panx + dx; state.view.pany = drag.pany + dy; applyView(); return;
    }
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true; scene.classList.add("dragging");
    state.rot = drag.rot + dx * 0.35;
    state.tilt = Math.max(0, Math.min(75, drag.tilt - dy * 0.25));
    building.style.setProperty("--rot", `${state.rot}deg`); building.style.setProperty("--tilt", `${state.tilt}deg`);
  }
  function onUp(e) {
    touches.delete(e.pointerId); if (touches.size < 2) pinch = null;
    if (scene) scene.classList.remove("dragging");
    setTimeout(() => (drag = null));
  }
  function onWheel(e) {
    if (!inside(e) || state.mode !== "floor") return;
    e.preventDefault(); live();
    zoomAt(Math.exp(-e.deltaY * 0.0015), ...fromCentre(e.clientX, e.clientY));
  }
  function onClick(e) {
    if (!document.querySelector(".v3d")?.contains(e.target)) return;
    if (drag && drag.moved) return;
    if (e.target.closest("[data-3d-back]")) { backToBuilding(); return; }
    const zb = e.target.closest("[data-3d-zoom]");
    if (zb) { zoomAt(zb.dataset["3dZoom"] === "in" ? 1.5 : 1 / 1.5); return; }
    if (e.target.closest("[data-3d-fit]")) { state.view = null; camera(); return; }
    if (e.target.closest("a")) return;   // "Open ›" goes to the room page
    const mb = e.target.closest("[data-3d-metric]");
    if (mb) {
      state.metric = mb.dataset["3dMetric"];
      document.querySelectorAll("[data-3d-metric]").forEach((b) => b.classList.toggle("is-active", b === mb));
      render(); return;
    }
    const pin = e.target.closest("[data-3d-pin]");
    if (pin) { const m = DATA.monitors.find((x) => x.id === pin.dataset["3dPin"]); openFloor(String(m.level), m.id); return; }
    const floor = e.target.closest("[data-3d-floor]");
    if (floor) { openFloor(floor.dataset["3dFloor"]); return; }
    const view = e.target.closest("[data-3d-view]");
    if (view) {
      [state.rot, state.tilt] = view.dataset["3dView"] === "top" ? [0, 0] : [-32, 58];
      scene.querySelectorAll("[data-3d-view]").forEach((b) => b.classList.toggle("is-active", b === view)); render(); return;
    }
    const spread = e.target.closest("[data-3d-spread]");
    if (spread) { state.spread = !state.spread; spread.classList.toggle("is-active", state.spread); render(); }
  }

  let bound = false;
  function mount() {
    scene = document.getElementById("scene3d");
    building = scene.querySelector(".building");
    stack = scene.querySelector(".stack");
    BW = 760; BH = Math.round((BW * FH) / FW);
    Object.assign(building.style, { width: `${BW}px`, height: `${BH}px`, marginLeft: `${-BW / 2}px`, marginTop: `${-BH / 2}px` });
    building.style.setProperty("--floors", FLOORS.length);
    Object.assign(state, { selected: null, mode: "building", focus: null, view: null });
    if (!bound) {
      bound = true;
      document.addEventListener("pointerdown", onDown);
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      document.addEventListener("wheel", onWheel, { passive: false });
      document.addEventListener("click", onClick);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.mode === "floor" && scene?.isConnected) backToBuilding(); });
      window.addEventListener("resize", () => { if (scene?.isConnected) { state.view = null; camera(); } });
    }
    render();
  }

  window.View3D = { html, mount };
})();
