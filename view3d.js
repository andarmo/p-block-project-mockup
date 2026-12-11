/* P Block 3D view – every room of the building model, drawn in 3D and coloured by its monitor. Plain JS, no libraries.
   Room shapes are traced from the current floor plans and placed at the floor heights of the 2013 IFC model
   (assets/pblock-rooms.js: plan polygon in metres, base height z, height h).
   Measures, limits and status rules come from app.js (METRICS, valueAt, statusOf, hasMetric, fmt).
   window.View3D.html() returns the markup; window.View3D.mount() starts it once the markup is on the page. */
(() => {
  const DATA = window.PBLOCK_DATA, NOW = DATA.now, ROOMS = window.PBLOCK_ROOMS;
  const PLAN = window.PBLOCK_PLAN_ROOMS, ALLOCATED = new Set(window.PBLOCK_ALLOCATED);
  const LEVELS = ["B", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
  const COLOR = { good: "#40bf79", warning: "#fbb315", critical: "#dc3c3d", offline: "#9aa1b0", info: "#47507a" };
  const LABEL = { good: "Meets standard", warning: "Close to limit", critical: "Above standard", offline: "Offline", info: "No IAQ limit" };
  const ORDER = ["critical", "warning", "offline", "good", "info"];
  const ISO = [-0.6, 0.95], TOP = [0, 0];   // [turn, tilt] in radians
  const lvlName = (l) => (l === "B" ? "Basement" : `Level ${l}`);
  const lvlShort = (l) => (l === "B" ? "B" : `L${l}`);

  /* The model grid runs at 41° to the IFC axes: turn it so the building lines up with the floor plans */
  const all = ROOMS.flatMap((r) => r.pts);
  const cx = (Math.min(...all.map((p) => p[0])) + Math.max(...all.map((p) => p[0]))) / 2;
  const cy = (Math.min(...all.map((p) => p[1])) + Math.max(...all.map((p) => p[1]))) / 2;
  const TURN = (-41 * Math.PI) / 180, tc = Math.cos(TURN), ts = Math.sin(TURN);
  ROOMS.forEach((r) => {
    if (r.p) return;
    r.p = r.pts.map(([x, y]) => { const X = x - cx, Y = y - cy; return [X * tc - Y * ts, X * ts + Y * tc]; });
    r.key = r.gross ? null : `${r.level}:${r.name}`;
    if (r.gross) r.h = 0.25;   // whole-floor outline, drawn as a thin slab
  });
  /* Monitors to rooms: monitor room "P716" on level 7 → model room "716" on level 7 */
  const byRoom = {};
  DATA.monitors.forEach((m) => { const k = `${m.level}:${m.room.replace(/^P/, "").replace(/\s*\(.*\)$/, "")}`; (byRoom[k] = byRoom[k] || []).push(m); });

  /* Master list of rooms per level: every room on the current floor plan (plus any room with a shape but not on the plan) */
  const roomNo = (c) => { const m = c.match(/^([A-Z]?)(\d+)(.*)$/); return m ? [m[1], +m[2], m[3]] : [c, 0, ""]; };
  const byNo = (a, b) => { const [p, q] = [roomNo(a), roomNo(b)]; return p[0].localeCompare(q[0]) || p[1] - q[1] || p[2].localeCompare(q[2]); };
  const SHAPE = new Map(ROOMS.filter((r) => r.key).map((r) => [r.key, r]));
  const MASTER = Object.fromEntries(LEVELS.map((l) => [l, [...new Set([...(PLAN[l] || []), ...ROOMS.filter((r) => r.key && r.level === l).map((r) => r.name)])].sort(byNo)]));
  const onPlan = (l, code) => (PLAN[l] || []).includes(code);
  const label = (code) => (/^\d/.test(code) ? `P${code}` : code);
  const allocated = (key) => ALLOCATED.has(label(key.split(":")[1]));

  const state = { list: "monitored", metric: "co2", level: null, view: ISO, yaw: ISO[0], tilt: ISO[1], zoom: 1, spread: false, hover: null, focus: null };
  const M = () => METRICS[state.metric];
  const show = (v) => (v == null ? "off" : fmt(v, M().decimals));

  /** Reading of a room for the chosen measure; a room with two monitors shows the worse one. */
  function reading(r) { return readingOf(r.key); }
  function readingOf(key) {
    const rows = (byRoom[key] || []).filter((m) => hasMetric(m, state.metric))
      .map((m) => { const v = shownValue(m, state.metric); return { m, v, s: statusOf(state.metric, v) }; });   // period-aware (app.js)
    rows.sort((a, b) => ORDER.indexOf(a.s) - ORDER.indexOf(b.s) || (b.v ?? 0) - (a.v ?? 0));
    return rows[0] || null;
  }

  function html() {
    return `<div class="v3d">
      <div class="v3d-head"><div class="level-head"><h1>P Block 3D view</h1>${periodTabs()}</div>
        <p class="muted small">Every room of the building model. Rooms with a monitor are coloured by the chosen measure: the latest reading for Today, the average while occupied for longer periods. Drag to rotate, scroll or use + / − to zoom, choose a level to see it on its own.</p>
        <div class="metric-tabs scroll-x" role="group" aria-label="Measure">${Object.entries(METRICS).map(([k, m]) =>
          `<button type="button" data-3d-metric="${k}" class="${k === state.metric ? "is-active" : ""}">${m.short ? `<span class="lbl-full">${m.label}</span><span class="lbl-short">${m.short}</span>` : m.label}</button>`).join("")}</div></div>
      <div class="v3d-wrap">
        <div class="scene" id="scene3d">
          <canvas class="cv3d" aria-label="3D view of P Block with rooms coloured by their reading"></canvas>
          <div class="floor-title"></div>
          <span class="hint">Drag to rotate · hover a room</span>
          <div class="tip3d" hidden></div>
          <div class="controls">
            <button type="button" data-3d-view="iso" class="is-active">3D view</button>
            <button type="button" data-3d-view="top">From above</button>
            <button type="button" data-3d-spread>Spread levels</button>
          </div>
          <div class="zoomctl" role="group" aria-label="Zoom">
            <button type="button" data-3d-zoom="in" aria-label="Zoom in">+</button>
            <button type="button" data-3d-zoom="out" aria-label="Zoom out">−</button>
          </div>
        </div>
        <aside class="panel3d">
          <form class="find3d" role="search"><input type="search" placeholder="Find a room, e.g. P735" aria-label="Find a room"><button type="submit">Find</button></form>
          <p class="find-msg muted small" hidden></p>
          <div class="lvl-buttons"></div>
          <div class="detail3d"></div>
          <p class="note3d">Rooms and their shapes come from the current floor plans, at the floor heights of the P Block building model (2013). Small service spaces (risers, ducts, lift and stair cores) have no 3D shape. Rooms on levels 7–8 come from the monitor deployment list (9 Dec 2026); readings on levels 7–8 are real (3–10 Dec 2026), other levels are simulated.</p>
        </aside>
      </div></div>`;
  }

  /* ---------- drawing: orthographic projection, faces painted back to front ---------- */
  let scene, cv, ctx, faces = [], zMid = 18, off = [0, 0], span = 0;
  /** Centre and size of each level's rooms, so a chosen level is drawn centred and filling the view. */
  const LEVEL_FIT = {};
  ROOMS.forEach((r) => { const b = LEVEL_FIT[r.level] ||= [1e9, 1e9, -1e9, -1e9]; r.p.forEach(([x, y]) => { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }); });
  Object.entries(LEVEL_FIT).forEach(([lv, b]) => {
    const c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    const rad = Math.max(...ROOMS.filter((r) => r.level === lv).flatMap((r) => r.p.map(([x, y]) => Math.hypot(x - c[0], y - c[1]))));
    LEVEL_FIT[lv] = { c, span: rad * 2 };
  });
  const levelZ = (r) => (state.spread ? r.z + LEVELS.indexOf(r.level) * 6 : r.z);
  function project(x, y, z) {
    x -= off[0]; y -= off[1];
    const c = Math.cos(state.yaw), s = Math.sin(state.yaw), xr = x * c - y * s, yr = x * s + y * c;
    const ct = Math.cos(state.tilt), st = Math.sin(state.tilt);
    const W = cv.clientWidth, H = cv.clientHeight, k = (Math.min(W, H * 1.25) / (span ? span * 1.08 : 135)) * state.zoom;
    return [W / 2 + xr * k, H / 2 + (-yr * ct - (z - zMid) * st) * k, -yr * st + z * ct];
  }
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) * k | 0},${((n >> 8) & 255) * k | 0},${(n & 255) * k | 0})`; };

  function draw() {
    if (!cv || !cv.isConnected) return;
    const W = cv.clientWidth, H = cv.clientHeight, sel = state.level;
    ctx.clearRect(0, 0, W, H);
    const one = sel && ROOMS.find((r) => r.level === sel);
    zMid = one ? levelZ(one) + 1.2 : state.spread ? 30 : 18;
    const fit = sel && LEVEL_FIT[sel];   // a chosen level: centre on its own rooms and fill the view
    off = fit ? fit.c : [0, 0]; span = fit ? fit.span : 0;
    faces = [];
    ROOMS.forEach((r) => {
      if (sel && r.level !== sel) return;   // a chosen level is shown on its own
      const z0 = levelZ(r), z1 = z0 + r.h, read = r.key && reading(r);
      const planned = !read && r.key && allocated(r.key);
      const fill = r.gross ? "#d9dce3" : read ? COLOR[read.s] : planned ? "#c9cfe3" : "#ffffff";
      const alpha = r.gross ? 0.9 : read || planned ? 1 : 0.55;
      const top = r.p.map(([x, y]) => project(x, y, z1)), bot = r.p.map(([x, y]) => project(x, y, z0)), n = r.p.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, q = [bot[i], bot[j], top[j], top[i]];
        faces.push({ q, d: (q[0][2] + q[1][2] + q[2][2] + q[3][2]) / 4 - 0.01, fill, alpha, side: true, r });
      }
      faces.push({ q: top, d: top.reduce((a, p) => a + p[2], 0) / n + 0.001, fill, alpha, side: false, r, read });
    });
    // lower levels first; on each level its floor slab first, then its rooms back to front (the view always looks from above)
    const lvIdx = Object.fromEntries(LEVELS.map((l, i) => [l, i]));
    faces.sort((a, b) => lvIdx[a.r.level] - lvIdx[b.r.level] || (b.r.gross ? 1 : 0) - (a.r.gross ? 1 : 0) || a.d - b.d);
    for (const f of faces) {
      ctx.beginPath(); f.q.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath();
      ctx.globalAlpha = f.alpha; ctx.fillStyle = f.side ? shade(f.fill, 0.82) : f.fill; ctx.fill();
      const hot = f.r === state.hover || (state.focus && f.r.key === state.focus);
      ctx.globalAlpha = Math.min(1, f.alpha + 0.25);
      ctx.strokeStyle = hot ? "#151934" : "rgba(60,66,90,.45)"; ctx.lineWidth = hot ? 2.5 : 0.6; ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (sel || state.zoom > 2.2 || state.focus) {   // values on the coloured rooms of the chosen level (or everywhere when zoomed in)
      ctx.font = "600 11px Inter, system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      for (const f of faces) {
        const focusOnly = !f.read && state.focus && f.r.key === state.focus;
        if (f.side || (!f.read && !focusOnly)) continue;
        const c = f.q.reduce((a, p) => [a[0] + p[0] / f.q.length, a[1] + p[1] / f.q.length], [0, 0]);
        const t = focusOnly ? label(f.r.name) : show(f.read.v), w = ctx.measureText(t).width + 10;
        ctx.fillStyle = "rgba(255,255,255,.92)"; ctx.beginPath(); ctx.roundRect(c[0] - w / 2, c[1] - 9, w, 18, 9); ctx.fill();
        ctx.fillStyle = "#151934"; ctx.fillText(t, c[0], c[1] + 0.5);
      }
    }
  }
  function pick(x, y) {
    for (let i = faces.length - 1; i >= 0; i--) {
      const f = faces[i]; if (f.side || f.r.gross) continue;
      let inside = false;
      for (let a = 0, b = f.q.length - 1; a < f.q.length; b = a++) {
        const [xa, ya] = f.q[a], [xb, yb] = f.q[b];
        if ((ya > y) !== (yb > y) && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) inside = !inside;
      }
      if (inside) return f.r;
    }
    return null;
  }
  function resize() {
    if (!cv || !cv.isConnected) return;
    const r = scene.getBoundingClientRect(), d = devicePixelRatio || 1;
    cv.width = r.width * d; cv.height = r.height * d; ctx.setTransform(d, 0, 0, d, 0, 0); draw();
  }

  /* ---------- side panel ---------- */
  function panel() {
    const p = document.querySelector(".panel3d");
    p.querySelector(".lvl-buttons").innerHTML = [...LEVELS].reverse().map((l) =>
      `<button type="button" data-3d-level="${l}" class="${l === state.level ? "is-active" : ""}">${lvlShort(l)}</button>`).join("") +
      `<button type="button" data-3d-level="" class="all${state.level ? "" : " is-active"}">Whole building</button>`;
    const what = `${M().label}${M().note ? ` (${M().note})` : ""}, ${M().unit} · ${shownCaption()}`;
    const levels = state.level ? [state.level] : [...LEVELS].reverse();
    const keys = levels.flatMap((l) => MASTER[l].map((c) => `${l}:${c}`));
    const list = keys.map((key) => ({ key, read: readingOf(key) })).filter((x) => x.read)
      .sort((a, b) => ORDER.indexOf(a.read.s) - ORDER.indexOf(b.read.s) || (b.read.v ?? 0) - (a.read.v ?? 0));
    const row = (key, read) => {
      const [l, code] = key.split(":"), here = state.focus === key;
      const where = state.level ? "" : `, ${lvlShort(l)}`;
      const note = !SHAPE.has(key) ? "no 3D shape" : !onPlan(l, code) ? "not on current plan" : "";
      const right = read ? `<b>${fmt(read.v, M().decimals)}</b>${here ? ` <a href="#/space/${read.m.id}" class="open3d">Open ›</a>` : ""}`
        : `<small>${allocated(key) ? "Monitor coming" : "No monitor"}</small>`;
      return `<div class="room3d${here ? " focus" : ""}" data-3d-room="${key}">
        <span><i class="st3" style="background:${read ? COLOR[read.s] : allocated(key) ? "#c9cfe3" : "#fff"};box-shadow:inset 0 0 0 1px #c3c8d4"></i>${label(code)}
        <small>${read ? `· ${read.m.use}` : ""}${where}${note ? ` · ${note}` : ""}</small></span><span>${right}</span></div>`;
    };
    const chips = ORDER.map((s) => [s, list.filter((x) => x.read.s === s).length]).filter(([, n]) => n)
      .map(([s, n]) => `<span class="chip"><i class="st3" style="background:${COLOR[s]}"></i>${n} ${LABEL[s].toLowerCase()}</span>`).join("");
    const noLimit = M().limit == null ? `<p class="muted small">Comfort information only; the proposed standard sets no limit.</p>` : "";
    p.querySelector(".detail3d").innerHTML = `<div class="muted small">${state.level ? "" : "Whole building · "}${what}</div>
      <h2>${state.level ? lvlName(state.level) : "P Block"}</h2>
      <p class="muted small">${keys.length} rooms · ${list.length} with a ${M().label} monitor</p>
      ${list.length ? `<div class="counts">${chips}</div>${noLimit}` : ""}
      <div class="seg list3d" role="group" aria-label="Rooms to list">${[["monitored", "With a monitor"], ["all", "All rooms"]].map(([k, t]) =>
        `<button type="button" data-3d-list="${k}" class="${state.list === k ? "is-active" : ""}">${t}</button>`).join("")}</div>
      ${state.list === "all" ? `<div class="rooms3d">${keys.map((k) => row(k, readingOf(k))).join("")}</div>`
        : list.length ? `<div class="rooms3d">${list.map(({ key, read }) => row(key, read)).join("")}</div>`
        : `<p class="muted small">No ${M().label} monitors on this level.</p>`}`;
    const fr = state.focus && p.querySelector(".room3d.focus");
    if (fr) { const box = fr.parentElement; box.scrollTop = fr.offsetTop - box.clientHeight / 2 + fr.offsetHeight / 2; }   // scroll the list only, not the page
    scene.querySelector(".floor-title").textContent = state.level ? lvlName(state.level) : "";
  }
  const render = () => { panel(); draw(); };
  const setView = (v) => { state.view = v; [state.yaw, state.tilt] = v;
    scene.querySelectorAll("[data-3d-view]").forEach((b) => b.classList.toggle("is-active", (b.dataset["3dView"] === "top") === (v === TOP))); };

  /* ---------- input: drag to rotate, wheel / buttons / pinch to zoom, hover and click rooms ---------- */
  let drag = null, pinch = null;
  const touches = new Map();
  const inScene = (e) => scene && scene.isConnected && scene.contains(e.target);
  function onDown(e) {
    if (!inScene(e) || e.target.closest("button")) return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), zoom: state.zoom }; }
    drag = { x: e.clientX, y: e.clientY, yaw: state.yaw, tilt: state.tilt, moved: false };
  }
  function onMove(e) {
    if (!scene || !scene.isConnected) return;
    const tip = scene.querySelector(".tip3d"), r = scene.getBoundingClientRect();
    if (drag) {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && touches.size === 2) {
        const [a, b] = [...touches.values()];
        state.zoom = Math.max(0.6, Math.min(6, pinch.zoom * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d)); drag.moved = true; draw(); return;
      }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true; scene.classList.add("dragging"); tip.hidden = true;
      state.yaw = drag.yaw + dx * 0.008; state.tilt = Math.max(0, Math.min(1.45, drag.tilt - dy * 0.006)); draw(); return;
    }
    if (e.pointerType === "touch") return;
    const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    const h = outside ? null : pick(e.clientX - r.left, e.clientY - r.top);
    if (h !== state.hover) { state.hover = h; draw(); }
    if (!h) { tip.hidden = true; return; }
    const read = reading(h);
    tip.innerHTML = `<b>P${h.name}</b> · ${lvlName(h.level)}${read ? `<br>${read.v == null ? "Offline" : `${show(read.v)} ${M().unit}`} · ${LABEL[read.s]}` : `<br><span class="muted">${allocated(h.key) ? "Monitor allocated, not installed yet" : `No ${M().label} monitor`}</span>`}`;
    tip.hidden = false; tip.style.left = `${Math.min(e.clientX - r.left + 14, r.width - 190)}px`; tip.style.top = `${e.clientY - r.top + 14}px`;
  }
  function onUp(e) {
    touches.delete(e.pointerId); if (touches.size < 2) pinch = null;
    if (scene) scene.classList.remove("dragging");
    setTimeout(() => (drag = null));
  }
  function onWheel(e) {
    if (!inScene(e)) return;
    e.preventDefault(); state.zoom = Math.max(0.6, Math.min(6, state.zoom * Math.exp(-e.deltaY * 0.0015))); draw();
  }
  function onClick(e) {
    if (!document.querySelector(".v3d")?.contains(e.target) || (drag && drag.moved)) return;
    if (e.target.closest("a")) return;   // "Open ›" goes to the room page
    const t = (sel) => e.target.closest(sel);
    if (t("[data-3d-metric]")) {
      state.metric = t("[data-3d-metric]").dataset["3dMetric"];
      document.querySelectorAll("[data-3d-metric]").forEach((b) => b.classList.toggle("is-active", b.dataset["3dMetric"] === state.metric));
      render(); return;
    }
    if (t("[data-3d-level]")) { state.level = t("[data-3d-level]").dataset["3dLevel"] || null; state.focus = null; state.zoom = 1; render(); return; }
    if (t("[data-3d-list]")) { state.list = t("[data-3d-list]").dataset["3dList"]; panel(); return; }
    if (t("[data-3d-room]")) {
      const key = t("[data-3d-room]").dataset["3dRoom"];
      state.focus = state.focus === key ? null : key; state.level = key.split(":")[0]; render(); return;
    }
    if (t("[data-3d-zoom]")) { state.zoom = Math.max(0.6, Math.min(6, state.zoom * (t("[data-3d-zoom]").dataset["3dZoom"] === "in" ? 1.4 : 1 / 1.4))); draw(); return; }
    if (t("[data-3d-view]")) { setView(t("[data-3d-view]").dataset["3dView"] === "top" ? TOP : ISO); draw(); return; }
    if (t("[data-3d-spread]")) { state.spread = !state.spread; t("[data-3d-spread]").classList.toggle("is-active", state.spread); draw(); return; }
    if (t(".cv3d")) {   // click (or tap) a room: open its level and mark it in the list
      const r = scene.getBoundingClientRect(), h = pick(e.clientX - r.left, e.clientY - r.top);
      if (h) { state.level = h.level; state.focus = h.key; if (!reading(h)) state.list = "all"; render(); }
    }
  }

  /** Find a room by number (P735, 735, p702b): open its level and mark it. */
  function find(text) {
    const code = text.trim().toUpperCase().replace(/^P(?=\d)/, "").replace(/\s+/g, "");
    const msg = document.querySelector(".find-msg");
    const l = LEVELS.find((x) => MASTER[x].includes(code));
    if (!code) { msg.hidden = true; return; }
    if (!l) { msg.textContent = `${label(code)} is not on any floor plan of P Block.`; msg.hidden = false; return; }
    const key = `${l}:${code}`, read = readingOf(key);
    msg.textContent = `${label(code)} is ${l === "B" ? "in the basement" : `on level ${l}`}. ${read ? "" : allocated(key) ? "A monitor is allocated but not installed yet." : "It has no monitor."}${SHAPE.has(key) ? "" : " It is newer than the 3D model, so it has no 3D shape."}`;
    msg.hidden = false;
    Object.assign(state, { level: l, focus: key, list: read ? state.list : "all", zoom: 1 });
    render();
  }

  let bound = false;
  function mount(opts = {}) {
    scene = document.getElementById("scene3d");
    cv = scene.querySelector(".cv3d"); ctx = cv.getContext("2d");
    // back from a room page: keep the chosen level and room; otherwise start from the whole building
    Object.assign(state, opts.keep ? { hover: null } : { level: null, focus: null, hover: null, zoom: 1 });
    setView(state.view);
    scene.querySelector("[data-3d-spread]").classList.toggle("is-active", state.spread);
    if (!bound) {
      bound = true;
      document.addEventListener("pointerdown", onDown);
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      document.addEventListener("wheel", onWheel, { passive: false });
      document.addEventListener("click", onClick);
      document.addEventListener("submit", (e) => { const f = e.target.closest(".find3d"); if (!f) return; e.preventDefault(); find(f.querySelector("input").value); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.level && scene?.isConnected) { state.level = null; state.focus = null; render(); } });
      window.addEventListener("resize", resize);
    }
    panel(); resize();
  }

  window.View3D = { html, mount, refresh: () => render() };
})();
