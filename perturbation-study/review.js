// Perturbation review page, selected sequences (2026-12-10; replaces the Good / Needs-regeneration review). Shows the
// shape-deformation and part-removal sequences (part addition and texture excluded) with their FINAL level: the
// majority vote of the adjudicators' last recognisable level, or the median where all of them chose differently
// (marked "no majority"). Data: adjudication_results.json (anonymised votes; built from the adjudication rows in the
// "perturbation" tab of the response sheet). Each card also shows the models' per-level recognition
// (model_recognition.json) and the occlusion grid (occlusion.js, occlusion_maps.json).
// Link: review.html
const FOLDERS = ["deform", "remove"];
const NAMES = { deform: "shape deformation", add: "part addition", remove: "part removal", texture: "texture shift" };

(async function () {
  const data = await fetch("stimuli.json").then((r) => r.json());
  const adj = await fetch("adjudication_results.json").then((r) => r.json());
  let recog = { sequences: {} };
  try { recog = await fetch("model_recognition.json").then((r) => (r.ok ? r.json() : recog)); } catch (e) {}
  const occl = window.OcclusionPanel ? await window.OcclusionPanel.load() : null;

  const byObject = {};
  data.stimuli.forEach(function (s) {
    (byObject[s.object] = byObject[s.object] || { task: s.task, files: {} }).files[`${s.perturbation}_${s.level}`] = s.file;
  });

  const list = document.getElementById("list");
  const zoom = document.createElement("div");
  zoom.id = "zoom";
  zoom.innerHTML = "<img alt='zoomed' />";
  zoom.onclick = () => (zoom.style.display = "none");
  document.body.appendChild(zoom);

  const cards = [];
  Object.keys(byObject).sort().forEach(function (o) {
    const ob = byObject[o];
    const seqs = FOLDERS.filter((p) => adj.sequences[`${o}/${p}`]);
    if (!seqs.length) return;
    const h = document.createElement("h2");
    h.className = "object-title";
    h.textContent = `${o} (${ob.task})`;
    list.appendChild(h);

    seqs.forEach(function (p) {
      const key = `${o}/${p}`, a = adj.sequences[key];
      const files = [ob.files["original_0"]].concat([1, 2, 3, 4, 5].map((k) => ob.files[`${p}_${k}`]));
      if (!files.every(Boolean)) return;
      const rs = recog.sequences[key];
      const recogHtml = rs ? `
        <div class="recog"><span class="recog-title">Model recognition (task picked from ${recog.bank_size} options;
          last recognised = highest level with 0..k all correct)</span>
          ${Object.entries(rs).map(([m, r]) => `
            <div class="recog-row"><span class="recog-model">${m}</span>
              ${r.correct.map((c, k) => `<span class="lv ${c ? "ok" : "no"}" title="level ${k}: ${c ? "correct" : "wrong"}">${k}</span>`).join("")}
              <span class="recog-last">last recognised: <b>${r.last_recognised < 0 ? "none" : r.last_recognised}</b></span></div>`).join("")}
        </div>` : "";
      const finalTxt = a.final < 0 ? "none (not even 0)" : a.final;
      const how = a.unanimous ? "all raters agree" : a.majority ? `majority (${a.votes.filter((v) => v === a.final).length} of ${a.votes.length})`
        : "median";
      const card = document.createElement("section");
      card.className = "card" + (a.majority ? "" : " nomajority");
      card.dataset.key = key;
      card.dataset.majority = a.majority ? "1" : "0";
      card.innerHTML = `
        <div class="card-head">
          <span class="name">${o} · ${NAMES[p]}</span>
          <span class="final">Final level: <b>${finalTxt}</b> <span class="how">(${how})</span>
            ${a.majority ? "" : '<span class="tag-nomaj">no majority</span>'}</span>
        </div>
        <div class="votes">Adjudicators: ${a.votes.map((v, i) => `<span class="vote">Rater ${i + 1}: <b>${v < 0 ? "none" : v}</b></span>`).join("")}</div>
        <div class="tiles">${files.map((f, k) => `
          <div class="tile ${k === a.final ? "final" : ""} ${k > a.final ? "past" : ""}"><div class="num">${k}${k === a.final ? " · final" : ""}</div>
            <img src="${f}" alt="version ${k}" /></div>`).join("")}
        </div>${recogHtml}`;
      if (occl) card.querySelector(".tiles").after(window.OcclusionPanel.makeGrid(occl, o, p));
      list.appendChild(card);
      cards.push(card);
      card.querySelectorAll(".tiles img").forEach((im) => (im.onclick = () => {
        zoom.querySelector("img").src = im.src;
        zoom.style.display = "flex";
      }));
    });
  });

  const nomaj = cards.filter((c) => c.dataset.majority === "0").length;
  document.getElementById("counts").textContent =
    `${cards.length} sequences · ${cards.length - nomaj} with a majority · ${nomaj} without (median shown) · ${adj.n_raters} adjudicators`;
  const filter = document.getElementById("filter");
  filter.addEventListener("change", function () {
    cards.forEach((c) => (c.style.display = filter.value === "all" || c.dataset.majority === "0" ? "" : "none"));
    document.querySelectorAll(".object-title").forEach(function (h) {
      let n = h.nextElementSibling, any = false;
      while (n && n.classList.contains("card")) { if (n.style.display !== "none") any = true; n = n.nextElementSibling; }
      h.style.display = any ? "" : "none";
    });
  });
})();
