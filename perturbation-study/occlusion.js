// Occlusion heatmap panel (shared by review.html and adjudicate.html). occlusion_maps.json comes from
// nvrd/affordance-test/code/model_probing/occlusion_maps.py, for each object's original image:
//   method "keep": per cell, the share of show-only windows containing it (everything else erased) from which the
//                  model still recognised the task. Green = this region is enough on its own.
//   method "hide": per cell, the share of masks covering it that made the model lose the task. Red = needed.
// A dropdown picks the model (or the average of the models); with a perturbation given, a second dropdown picks the
// version (0 = original, 1-5 = that perturbation's levels, from objects[id].levels["<pert>/<k>"]).
// Usage: OcclusionPanel.load().then((maps) => el.appendChild(OcclusionPanel.make(maps, objectId, perturbation)))
//        OcclusionPanel.makeGrid(maps, objectId, perturbation): every version x every model at once (review page)
window.OcclusionPanel = (function () {
  const NAMES = { "gemini-3.8-flash": "Gemini 3.8 Flash", "claude-sonnet-5.5": "Claude Sonnet 5.5",
                  "glm-5v-turbo": "GLM-5V Turbo" };
  const AVG = "__average__";
  let cache = null;

  function load() {
    if (!cache) cache = fetch("occlusion_maps.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    return cache;
  }

  function grid(maps, entry, model) {
    const ms = entry.models;
    if (model !== AVG) return ms[model].importance;
    const keys = Object.keys(ms);
    return ms[keys[0]].importance.map((row, r) => row.map((_, c) =>
      keys.reduce((s, k) => s + ms[k].importance[r][c], 0) / keys.length));
  }

  function draw(canvas, img, g, rgb) {
    const W = canvas.width, H = canvas.height, ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(img, 0, 0, W, H);
    // heat: draw the small grid to an offscreen canvas, then scale it up with smoothing (bilinear blur)
    const n = g.length, off = document.createElement("canvas");
    off.width = n; off.height = n;
    const o = off.getContext("2d"), px = o.createImageData(n, n);
    g.forEach((row, r) => row.forEach((v, c) => {
      const i = (r * n + c) * 4;
      px.data[i] = rgb[0]; px.data[i + 1] = rgb[1]; px.data[i + 2] = rgb[2]; px.data[i + 3] = Math.round(Math.min(1, v) * 200);
    }));
    o.putImageData(px, 0, 0);
    // scale the heat up with smoothing, then keep it only on the object's pixels (not the white background)
    const heat = document.createElement("canvas");
    heat.width = W; heat.height = H;
    const hc = heat.getContext("2d");
    hc.imageSmoothingEnabled = true;
    hc.imageSmoothingQuality = "high";
    hc.drawImage(off, 0, 0, W, H);
    const hp = hc.getImageData(0, 0, W, H), ip = ctx.getImageData(0, 0, W, H);
    for (let i = 0; i < hp.data.length; i += 4) {
      const bright = (ip.data[i] + ip.data[i + 1] + ip.data[i + 2]) / 3;
      if (bright > 235) hp.data[i + 3] = 0;
    }
    hc.putImageData(hp, 0, 0);
    ctx.drawImage(heat, 0, 0);
  }

  function make(maps, objectId, perturbation) {
    const wrap = document.createElement("div");
    wrap.className = "occl";
    const obj = maps && maps.objects && maps.objects[objectId];
    if (!obj) {
      wrap.innerHTML = '<span class="occl-note">No occlusion map for this object.</span>';
      return wrap;
    }
    const models = Object.keys(obj.models);
    const levels = perturbation ? [1, 2, 3, 4, 5].filter((k) => obj.levels && obj.levels[`${perturbation}/${k}`]) : [];
    const entryFor = (v) => (v === "0" ? obj : obj.levels[`${perturbation}/${v}`]);
    wrap.innerHTML = `
      <div class="occl-head">
        <b>Where the models look</b>
        <select class="occl-model">${models.map((m) => `<option value="${m}">${NAMES[m] || m}</option>`).join("")}
          <option value="${AVG}">Average of all models</option></select>
      </div>
      ${levels.length ? `<div class="occl-head"><span>Version</span>
        <select class="occl-level"><option value="0">0 (original)</option>
          ${levels.map((k) => `<option value="${k}">${k}</option>`).join("")}</select></div>` : ""}
      <canvas width="260" height="260"></canvas>
      <div class="occl-note"></div>`;
    const sel = wrap.querySelector(".occl-model"), lvl = wrap.querySelector(".occl-level");
    const canvas = wrap.querySelector("canvas"), note = wrap.querySelector(".occl-note");
    const img = new Image();
    let entry = obj;
    const keep = maps.method === "keep";
    function update() {
      const m = sel.value;
      draw(canvas, img, grid(maps, entry, m), keep ? [16, 150, 60] : [220, 38, 38]);
      const who = m === AVG ? "the models (averaged)" : (NAMES[m] || m);
      if (keep) {
        note.textContent = `Green = shown on its own (rest of the image erased), this region was enough for ${who} ` +
          "to recognise the object.";
      } else {
        note.textContent = `Red = hiding this region made ${who} lose the object.`;
      }
      if (m !== AVG) {
        const v = entry.models[m];
        if (!v.baseline_correct && !v.masks.length) {
          note.textContent += ` (${NAMES[m] || m} did not recognise this version as a whole, so no map.)`;
        } else {
          const hit = v.masks.filter((x) => x.correct === keep).length;
          note.textContent += keep ? ` (${hit} of ${v.masks.length} windows recognised` : ` (${hit} of ${v.masks.length} masked versions broke it`;
          note.textContent += v.baseline_correct ? ")." : "; it did not recognise the full image either).";
        }
      }
    }
    function setEntry() {
      entry = lvl ? entryFor(lvl.value) : obj;
      img.src = entry.image;
    }
    img.onload = update;
    sel.addEventListener("change", update);
    if (lvl) lvl.addEventListener("change", setEntry);
    setEntry();
    return wrap;
  }

  // Grid of all maps for one sequence: columns = versions 0-5, rows = each model + the average (2026-12-06).
  // Cells render lazily when the grid scrolls into view (33 sequences x 24 maps on the review page).
  function makeGrid(maps, objectId, perturbation) {
    const wrap = document.createElement("div");
    wrap.className = "occl-grid-wrap";
    const obj = maps && maps.objects && maps.objects[objectId];
    if (!obj) {
      wrap.innerHTML = '<span class="occl-note">No occlusion maps for this object.</span>';
      return wrap;
    }
    const keep = maps.method === "keep", rgb = keep ? [16, 150, 60] : [220, 38, 38];
    const models = Object.keys(obj.models);
    const entries = [obj].concat([1, 2, 3, 4, 5].map((k) => (obj.levels || {})[`${perturbation}/${k}`] || null));
    const rows = models.concat([AVG]);
    wrap.innerHTML = `
      <div class="occl-grid-title"><b>Where the models look</b>
        <span class="occl-note">${keep ? "Green = shown on its own (rest erased), this region was enough to recognise the object."
          : "Red = hiding this region made the model lose the object."} Grey cell = the model did not recognise that
          version as a whole.</span></div>
      <div class="occl-grid">
        <div></div>${entries.map((_, k) => `<div class="occl-colhead">${k}</div>`).join("")}
        ${rows.map((m) => `<div class="occl-rowhead">${m === AVG ? "Average" : (NAMES[m] || m)}</div>` +
          entries.map((e, k) => `<div class="occl-cell" data-m="${m}" data-k="${k}"><canvas width="140" height="140"></canvas>
            <span class="occl-tag"></span></div>`).join("")).join("")}
      </div>`;
    function render() {
      entries.forEach(function (e, k) {
        const cells = wrap.querySelectorAll(`.occl-cell[data-k="${k}"]`);
        if (!e) { cells.forEach((c) => { c.classList.add("missing"); c.querySelector(".occl-tag").textContent = "no data"; }); return; }
        const img = new Image();
        img.onload = function () {
          cells.forEach(function (cell) {
            const m = cell.dataset.m, canvas = cell.querySelector("canvas");
            draw(canvas, img, grid(maps, e, m), rgb);
            if (m !== AVG) {
              const v = e.models[m];
              if (!v.baseline_correct) {
                cell.classList.add("unrecognised");
                cell.querySelector(".occl-tag").textContent = "not recognised";
              } else {
                cell.querySelector(".occl-tag").textContent =
                  `${v.masks.filter((x) => x.correct === keep).length}/${v.masks.length}`;
              }
            }
          });
        };
        img.src = e.image;
      });
    }
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(function (es) {
        if (es.some((x) => x.isIntersecting)) { io.disconnect(); render(); }
      }, { rootMargin: "400px" });
      io.observe(wrap);
    } else {
      render();
    }
    return wrap;
  }

  return { load, make, makeGrid };
})();
