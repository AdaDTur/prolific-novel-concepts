// Part regions (2026-12-19): draw rough polygons around each part of an object's photo, for part-level 3D meshes
// (nvrd/embodied: the regions are projected onto the object's mesh). Rough drawing is understood with the same rule
// the pipeline uses (interpret() below, mirrored in nvrd/embodied/regions_to_parts.py):
//   1. the object = the photo's non-white pixels; anything a region covers outside it is ignored
//   2. an object pixel covered by several regions goes to the SMALLEST of them
//   3. object pixels no region covers take the nearest labelled pixel (searching through the object first)
// Points are stored as fractions of the image (0-1). Progress is kept per object in this browser; Save sends the
// regions to the study sheet (group "part-regions"), Download saves the same JSON as a file.
// Items (2026-12-19): every image whose mesh is on the review page, from regions_items.json (built by
// nvrd/affordance-test/code/study_assets/build_regions_items.py): per object the canonical tool, the novel object
// (level 0) and part removal at its adjudicated level; suggested part names from the vision model.
// Link: regions.html?ID=<initials>[&item=comb_hair__original__0]   (legacy &obj=comb_hair = that object's level 0)
const SHEET_URL =
  "https://script.google.com/macros/s/AKfycbywIgg7tMNJVidcxyG25I9tU15H0CYPm_BQvs_DGCQIvBmGtjBsiIClNdRVg9ZNy9W5Rw/exec";
const COLORS = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#42d4f4", "#f032e6", "#9a6324"];
const N = 256;  // interpretation grid

(async function () {
  const params = new URLSearchParams(location.search);
  const participant = (params.get("ID") || params.get("PROLIFIC_PID") || "").trim();
  const $ = (id) => document.getElementById(id);
  const ITEMS = await fetch("regions_items.json", { cache: "no-cache" }).then((r) => r.json());
  // the newest save per item from the study sheet (nvrd/embodied/pull_regions.py): shown when this browser has no
  // outlines of its own for an item, and counted as saved
  let SAVED = {};
  try { SAVED = await fetch("regions_saved.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : {})); } catch (e) {}
  const byKey = Object.fromEntries(ITEMS.map((it) => [it.key, it]));
  const savedKey = (k) => `part-regions-saved-${k}-${participant || "anon"}`;
  const isSaved = (k) => { if (SAVED[k]) return true; try { return !!localStorage.getItem(savedKey(k)); } catch (e) { return false; } };
  const sel = $("obj");
  function fillSelect() {
    const cur = sel.value;
    const groups = [...new Set(ITEMS.map((it) => it.object))];
    sel.innerHTML = groups.map((o) => `<optgroup label="${o.replace(/_/g, " ")} (${ITEMS.find((it) => it.object === o).task})">${
      ITEMS.filter((it) => it.object === o).map((it) => `<option value="${it.key}">${isSaved(it.key) ? "✓ " : ""}${it.label}</option>`).join("")
    }</optgroup>`).join("");
    if (cur) sel.value = cur;
  }
  fillSelect();
  const wanted = params.get("item") || (params.get("obj") ? `${params.get("obj")}__original__0` : "");
  if (byKey[wanted]) sel.value = wanted;
  const photoC = $("photo"), fillC = $("fill"), drawC = $("draw");
  const W = photoC.width, H = photoC.height;
  let item = byKey[sel.value], regions = [], current = null, active = -1, silhouette = null, img = null;
  const key = () => `part-regions-${item.key}-${participant || "anon"}`;
  const save = () => { try { localStorage.setItem(key(), JSON.stringify(regions)); } catch (e) { /* blocked */ } };
  const loadSaved = () => {
    try {
      const v = JSON.parse(localStorage.getItem(key()));
      if (v) return v;
      // outlines drawn before items existed were kept per object (the novel object, level 0)
      const legacy = item.kind === "original" ? JSON.parse(localStorage.getItem(`part-regions-${item.object}-${participant || "anon"}`)) : null;
      if (legacy && legacy.length) return legacy;
      return SAVED[item.key] ? JSON.parse(JSON.stringify(SAVED[item.key].regions)) : [];
    } catch (e) { return []; }
  };
  const status = (t) => ($("status").textContent = t);
  const colourOf = (i) => COLORS[i % COLORS.length];

  // ---- photo + silhouette
  function loadObject() {
    item = byKey[sel.value]; regions = loadSaved(); current = null; active = -1;
    $("suggest").innerHTML = (item.suggest || []).map((s) => `<button type="button" data-name="${s}">${s}</button>`).join("");
    $("suggest").querySelectorAll("button").forEach((b) => (b.onclick = () => startRegion(b.dataset.name)));
    img = new Image();
    img.onload = () => {
      photoC.getContext("2d").drawImage(img, 0, 0, W, H);
      const c = document.createElement("canvas"); c.width = c.height = N;
      const g = c.getContext("2d"); g.drawImage(img, 0, 0, N, N);
      const d = g.getImageData(0, 0, N, N).data;
      silhouette = new Uint8Array(N * N);
      for (let i = 0; i < N * N; i++) silhouette[i] = Math.min(d[4 * i], d[4 * i + 1], d[4 * i + 2]) < 235 ? 1 : 0;
      renderAll();
    };
    img.src = item.image;
    status("");
  }

  // ---- interpretation (same rule as the pipeline)
  function interpret() {
    const n = regions.length, label = new Int16Array(N * N).fill(-1);
    if (!n || !silhouette) return label;
    const c = document.createElement("canvas"); c.width = c.height = N;
    const g = c.getContext("2d");
    const masks = regions.map((r) => {
      g.clearRect(0, 0, N, N); g.fillStyle = "#000"; g.beginPath();
      r.points.forEach(([x, y], i) => (i ? g.lineTo(x * N, y * N) : g.moveTo(x * N, y * N)));
      g.closePath(); g.fill();
      const d = g.getImageData(0, 0, N, N).data, m = new Uint8Array(N * N);
      for (let i = 0; i < N * N; i++) m[i] = d[4 * i + 3] > 127 && silhouette[i] ? 1 : 0;
      return m;
    });
    const area = masks.map((m) => m.reduce((a, b) => a + b, 0));
    const order = [...Array(n).keys()].sort((a, b) => area[b] - area[a]);  // largest first, smaller ones overwrite
    order.forEach((k) => { for (let i = 0; i < N * N; i++) if (masks[k][i]) label[i] = k; });
    // fill uncovered object pixels from the nearest labelled pixel: BFS through the object, then through anything
    for (const insideOnly of [true, false]) {
      const q = [];
      for (let i = 0; i < N * N; i++) if (label[i] >= 0) q.push(i);
      for (let h = 0; h < q.length; h++) {
        const i = q[h], x = i % N, y = (i / N) | 0;
        for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, y > 0 ? i - N : -1, y < N - 1 ? i + N : -1]) {
          if (j < 0 || label[j] >= 0 || (insideOnly && !silhouette[j])) continue;
          label[j] = label[i]; q.push(j);
        }
      }
    }
    for (let i = 0; i < N * N; i++) if (!silhouette[i]) label[i] = -1;  // the second pass crossed the background
    return label;
  }

  // ---- drawing
  function renderFill() {
    const g = fillC.getContext("2d");
    g.clearRect(0, 0, W, H);
    if (!$("show-fill").checked) return;
    const label = interpret(), c = document.createElement("canvas"); c.width = c.height = N;
    const cg = c.getContext("2d"), im = cg.createImageData(N, N);
    for (let i = 0; i < N * N; i++) {
      if (label[i] < 0) continue;
      const hex = colourOf(label[i]);
      im.data[4 * i] = parseInt(hex.slice(1, 3), 16); im.data[4 * i + 1] = parseInt(hex.slice(3, 5), 16);
      im.data[4 * i + 2] = parseInt(hex.slice(5, 7), 16); im.data[4 * i + 3] = 140;
    }
    cg.putImageData(im, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(c, 0, 0, W, H);
  }
  function renderLines() {
    const g = drawC.getContext("2d");
    g.clearRect(0, 0, W, H);
    const poly = (pts, col, closed, dash) => {
      if (!pts.length) return;
      g.strokeStyle = col; g.lineWidth = 2.5; g.setLineDash(dash ? [6, 5] : []);
      g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H)));
      if (closed) g.closePath();
      g.stroke();
      g.fillStyle = col; pts.forEach(([x, y]) => { g.beginPath(); g.arc(x * W, y * H, 3.5, 0, 7); g.fill(); });
    };
    if ($("show-lines").checked) regions.forEach((r, i) => poly(r.points, colourOf(i), true, false));
    if (current) poly(current.points, colourOf(current.index), false, true);
  }
  function renderList() {
    const ul = $("regions");
    $("empty").hidden = regions.length > 0;
    ul.replaceChildren(...regions.map((r, i) => {
      const li = document.createElement("li");
      if (i === active) li.className = "active";
      const chip = document.createElement("span"); chip.className = "chip"; chip.style.background = colourOf(i);
      const name = document.createElement("input"); name.type = "text"; name.value = r.name; name.id = `name-${i}`;
      name.setAttribute("aria-label", "Part name");
      name.onchange = () => { r.name = name.value.trim() || r.name; save(); };
      const redo = document.createElement("button"); redo.type = "button"; redo.textContent = "Redraw";
      redo.onclick = () => startRegion(r.name, i);
      const del = document.createElement("button"); del.type = "button"; del.textContent = "Delete";
      del.onclick = () => { regions.splice(i, 1); save(); renderAll(); };
      li.append(chip, name, redo, del);
      return li;
    }));
  }
  function renderAll() { renderFill(); renderLines(); renderList(); }

  function startRegion(name, index) {
    current = { name, index: index == null ? regions.length : index, points: [] };
    active = current.index;
    $("hint").textContent = `Drawing "${name}": click around it. Click the first point, double-click or press Enter to close; Backspace removes the last point, Esc cancels.`;
    renderAll();
  }
  function finishRegion() {
    if (!current) return;
    if (current.points.length >= 3) {
      const r = { name: current.name, points: current.points.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]) };
      if (current.index < regions.length) regions[current.index] = r; else regions.push(r);
      save();
    }
    current = null; active = -1;
    $("hint").textContent = "Add the next part, or check the coloured result. Rough outlines are fine.";
    renderAll();
  }
  const pos = (e) => { const b = drawC.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };
  drawC.addEventListener("click", (e) => {
    if (!current) { status("Pick a part name first (right), then click around that part."); return; }
    const p = pos(e), pts = current.points;
    if (pts.length >= 3) {
      const b = drawC.getBoundingClientRect(), [x0, y0] = pts[0];
      if (Math.hypot((p[0] - x0) * b.width, (p[1] - y0) * b.height) < 10) { finishRegion(); return; }
    }
    pts.push(p); renderLines();
  });
  drawC.addEventListener("dblclick", (e) => { e.preventDefault(); if (current) { current.points.pop(); finishRegion(); } });
  document.addEventListener("keydown", (e) => {
    if (!current || e.target.tagName === "INPUT") return;
    if (e.key === "Enter") finishRegion();
    else if (e.key === "Escape") { current = null; active = -1; renderAll(); }
    else if (e.key === "Backspace") { e.preventDefault(); current.points.pop(); renderLines(); }
  });
  $("add-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const n = $("new-name").value.trim();
    if (n) { $("new-name").value = ""; startRegion(n); }
  });
  $("show-fill").onchange = renderFill;
  $("show-lines").onchange = renderLines;
  sel.onchange = () => { if (current) finishRegion(); loadObject(); };

  // ---- save / download
  const payload = () => ({ study: "part_regions", object: item.object, item: item.key, kind: item.kind,
                           level: item.level, participant_id: participant, saved_at: new Date().toISOString(),
                           image: item.image, coords: "fractions of the image width / height", regions });
  $("save").onclick = () => {
    if (!regions.length) { status("Draw at least one part first."); return; }
    status("Saving…");
    fetch(SHEET_URL, { method: "POST", mode: "no-cors", keepalive: true, headers: { "Content-Type": "text/plain" },
                       body: JSON.stringify({ participant: participant || "(no ID)", group: "part-regions", results: payload() }) })
      .then(() => {
        try { localStorage.setItem(savedKey(item.key), new Date().toISOString()); } catch (e) { /* blocked */ }
        fillSelect();
        status(`Saved ${regions.length} part${regions.length === 1 ? "" : "s"} for ${item.object.replace(/_/g, " ")} · ${item.label}.`);
      })
      .catch(() => status("Could not reach the sheet. Use Download instead, or try again."));
  };
  $("download").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(payload(), null, 1)], { type: "application/json" }));
    a.download = `part_regions_${item.key}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  loadObject();
})();
