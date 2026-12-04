// Occlusion heatmap panel (shared by review.html and adjudicate.html). occlusion_maps.json comes from
// nvrd/affordance-test/code/model_probing/occlusion_maps.py, for each object's original image:
//   method "keep": per cell, the share of show-only windows containing it (everything else erased) from which the
//                  model still recognised the task. Green = this region is enough on its own.
//   method "hide": per cell, the share of masks covering it that made the model lose the task. Red = needed.
// A dropdown picks the model (or the average of the models).
// Usage: OcclusionPanel.load().then((maps) => el.appendChild(OcclusionPanel.make(maps, objectId)))
window.OcclusionPanel = (function () {
  const NAMES = { "gemini-3.8-flash": "Gemini 3.8 Flash", "claude-sonnet-5.5": "Claude Sonnet 5.5",
                  "glm-5v-turbo": "GLM-5V Turbo" };
  const AVG = "__average__";
  let cache = null;

  function load() {
    if (!cache) cache = fetch("occlusion_maps.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    return cache;
  }

  function grid(maps, obj, model) {
    const ms = obj.models;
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

  function make(maps, objectId) {
    const wrap = document.createElement("div");
    wrap.className = "occl";
    const obj = maps && maps.objects && maps.objects[objectId];
    if (!obj) {
      wrap.innerHTML = '<span class="occl-note">No occlusion map for this object.</span>';
      return wrap;
    }
    const models = Object.keys(obj.models);
    wrap.innerHTML = `
      <div class="occl-head">
        <b>Where the models look</b>
        <select>${models.map((m) => `<option value="${m}">${NAMES[m] || m}</option>`).join("")}
          <option value="${AVG}">Average of all models</option></select>
      </div>
      <canvas width="260" height="260"></canvas>
      <div class="occl-note"></div>`;
    const sel = wrap.querySelector("select"), canvas = wrap.querySelector("canvas"), note = wrap.querySelector(".occl-note");
    const img = new Image();
    img.src = obj.image;
    const keep = maps.method === "keep";
    function update() {
      const m = sel.value;
      draw(canvas, img, grid(maps, obj, m), keep ? [16, 150, 60] : [220, 38, 38]);
      const who = m === AVG ? "the models (averaged)" : (NAMES[m] || m);
      if (keep) {
        note.textContent = `Green = shown on its own (rest of the image erased), this region was enough for ${who} ` +
          "to recognise the object.";
      } else {
        note.textContent = `Red = hiding this region made ${who} lose the object.`;
      }
      if (m !== AVG) {
        const v = obj.models[m], hit = v.masks.filter((x) => x.correct === keep).length;
        note.textContent += keep ? ` (${hit} of ${v.masks.length} windows recognised` : ` (${hit} of ${v.masks.length} masked versions broke it`;
        note.textContent += v.baseline_correct ? ")." : "; it did not recognise the full original either).";
      }
    }
    img.onload = update;
    sel.addEventListener("change", update);
    return wrap;
  }

  return { load, make };
})();
