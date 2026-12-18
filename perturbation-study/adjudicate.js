// Adjudication of the perturbation sequences (all 44: first those where all three models disagree, then those where
// one model disagrees, then those where all agree; random order within each tier). For each object x
// perturbation the participant sees the six versions 0-5, plus the three recognition models' answers per level and
// their last recognised level (model_recognition.json, from
// nvrd/affordance-test/code/model_probing/perturbation_recognition.py), and decides which version is the last one
// still recognisable as a tool for the stated task ("None" if not even version 0). Optional note per item.
// Back/Next navigation; answers are kept in localStorage per ID so a reload resumes, and a finished ID is remembered. One row is saved to the shared Google
// Sheet at the end with results.study = "perturbation_recognition" and format = "adjudication" (routed to the
// "perturbation" tab). (Occlusion maps are on the review page only, user 2026-12-06.)
// Partial snapshots (2026-12-06): every SNAPSHOT_EVERY newly answered items, and when the tab is hidden or closed with
// unsent answers, a row with the answers so far is sent too (results.partial = true, group "adjudication-partial").
// Take the final row per ID if there is one, otherwise its latest partial row.
// Link: adjudicate.html?ID=<name or initials>
const SHEET_URL =
  "https://script.google.com/macros/s/AKfycbywIgg7tMNJVidcxyG25I9tU15H0CYPm_BQvs_DGCQIvBmGtjBsiIClNdRVg9ZNy9W5Rw/exec";
// Round 2 (2026-12-15): only the part-addition sequences, regenerated with the open prompt "Add a new functional part
// to this object." and re-scored. Round 1 (deform / add / remove, 33 sequences) rows carry no "round" field.
// Round 3 (2026-12-18): shape deformation (regenerated: named kinds of deformation, gentlest of two candidates per
// level) and part addition, both re-scored by the models; new storage slot and "round" tag, so earlier progress and
// rows stay separate.
const FOLDERS = ["deform", "add"];
const ROUND = "deform_and_add_1218";
const NAMES = { deform: "shape deformation", add: "part addition", remove: "part removal", texture: "texture shift" };
const MODEL_NAMES = { "gemini-3.8-flash": "Gemini 3.8 Flash", "claude-sonnet-5.5": "Claude Sonnet 5.5",
                      "glm-5v-turbo": "GLM-5V Turbo" };
const NONE = -1;

function shuffle(a) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

(async function () {
  const participant = new URLSearchParams(window.location.search).get("ID") || "";
  const STORE = "perturbation-adjudication-" + ROUND + "-" + (participant || "anon");  // new slot per round
  const data = await fetch("stimuli.json").then((r) => r.json());
  const recog = await fetch("model_recognition.json").then((r) => r.json());

  const byObject = {};
  data.stimuli.forEach(function (s) {
    (byObject[s.object] = byObject[s.object] || { task: s.task, files: {} }).files[`${s.perturbation}_${s.level}`] = s.file;
  });
  const items = {};
  Object.keys(byObject).forEach(function (o) {
    FOLDERS.forEach(function (p) {
      const ob = byObject[o];
      const files = [ob.files["original_0"]].concat([1, 2, 3, 4, 5].map((k) => ob.files[`${p}_${k}`]));
      const key = `${o}/${p}`;
      const models = recog.sequences[key];
      if (!files.every(Boolean) || !models) return;
      const lasts = Object.values(models).map((m) => m.last_recognised);
      const distinct = new Set(lasts).size;  // 3 = all models disagree, 2 = one disagrees, 1 = all agree
      items[key] = { key, object: o, task: ob.task, perturbation: p, files, models,
                     disagree: distinct > 1, tier: distinct >= lasts.length ? 2 : distinct > 1 ? 1 : 0 };
    });
  });

  // saved state: {order: [...keys], answers: {key: {level, note, rt_ms}}, pos}
  let state = null;
  try { state = JSON.parse(localStorage.getItem(STORE)); } catch (e) { state = null; }
  if (!state || !state.order || !state.order.every((k) => items[k])) {
    const keys = Object.keys(items);
    // all models disagree first, then one model disagrees, then all agree; random order within each tier
    state = { order: [2, 1, 0].flatMap((t) => shuffle(keys.filter((k) => items[k].tier === t))),
              answers: {}, pos: 0, start: new Date().toISOString() };
  }
  const persist = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* blocked */ } };
  const app = document.getElementById("app");
  if (state.submitted) {  // this ID already finished in this browser: don't start a second submission
    app.innerHTML = `<h2>Already finished</h2><p>The answers for ID <b>${participant || "(no ID)"}</b> were already
      submitted from this browser on ${new Date(state.submitted).toLocaleString()}. Thank you!</p>`;
    return;
  }
  let shownAt = Date.now();

  function render() {
    const it = items[state.order[state.pos]];
    const ans = state.answers[it.key] || {};
    const levelChips = (m) => m.correct.map((c, k) =>
      `<span class="lv ${c ? "ok" : "no"}" title="version ${k}: ${c ? "recognised" : "not recognised"}">${k}</span>`).join("");
    app.innerHTML = `
      <div class="progress">Sequence ${state.pos + 1} of ${state.order.length}
        ${it.tier === 2 ? '<span class="tag">all models disagree</span>' : it.tier === 1 ? '<span class="tag">one model disagrees</span>' : ""}</div>
      <p class="task-line">This object is for: <strong>${it.task}</strong> &nbsp;·&nbsp;
        <span class="muted">${NAMES[it.perturbation]}</span></p>
      <div class="tiles">${it.files.map((f, k) => `
        <div class="tile"><div class="num">${k}</div><img src="${f}" alt="version ${k}" /></div>`).join("")}</div>
      <div class="models">
        <div class="title">What three AI models chose for each version (green = recognised the task, red = did not)</div>
        ${Object.entries(it.models).map(([m, r]) => `
          <div class="mrow"><span class="mname">${MODEL_NAMES[m] || m}</span>${levelChips(r)}
            <span class="mlast">last recognised: <b>${r.last_recognised < 0 ? "none" : r.last_recognised}</b></span></div>`).join("")}
      </div>
      <p class="question">In your judgement, what is the highest-numbered version you would still recognise as a
        tool for ${it.task}?</p>
      <div class="choices">
        ${[0, 1, 2, 3, 4, 5].map((k) => `<button class="choice ${ans.level === k ? "selected" : ""}" data-v="${k}">${k}</button>`).join("")}
        <button class="choice ${ans.level === NONE ? "selected" : ""}" data-v="${NONE}">None (not even 0)</button>
      </div>
      <textarea id="note" placeholder="Optional: why, or which model you think got it wrong">${ans.note || ""}</textarea>
      <div class="hint" id="hint"></div>
      <div class="nav">
        <button id="back" ${state.pos === 0 ? "disabled" : ""}>Back</button>
        <span class="muted">${Object.keys(state.answers).filter((k) => state.answers[k].level !== undefined).length} of ${state.order.length} answered</span>
        <button id="next" class="primary">${state.pos === state.order.length - 1 ? "Finish" : "Next"}</button>
      </div>`;
    shownAt = Date.now();
    app.querySelectorAll(".choice").forEach((b) => b.addEventListener("click", function () {
      const a = state.answers[it.key] = state.answers[it.key] || {};
      a.level = Number(b.dataset.v);
      a.rt_ms = (a.rt_ms || 0) + (Date.now() - shownAt);
      shownAt = Date.now();
      persist();
      app.querySelectorAll(".choice").forEach((x) => x.classList.toggle("selected", x === b));
    }));
    app.querySelector("#note").addEventListener("input", function (e) {
      (state.answers[it.key] = state.answers[it.key] || {}).note = e.target.value;
      persist();
    });
    app.querySelector("#back").addEventListener("click", () => { state.pos--; persist(); render(); window.scrollTo(0, 0); });
    app.querySelector("#next").addEventListener("click", function () {
      if ((state.answers[it.key] || {}).level === undefined) {
        document.getElementById("hint").textContent = "Please choose a version (or None) before continuing.";
        return;
      }
      if (state.pos < state.order.length - 1) {
        state.pos++; persist(); maybeSnapshot(false); render(); window.scrollTo(0, 0);
      } else finish();
    });
  }

  function buildTrials(onlyAnswered) {
    return state.order.map((k, i) => {
      const it = items[k], a = state.answers[k] || {};
      return { position: i + 1, object: it.object, task: it.task, perturbation: it.perturbation, disagree: it.disagree,
               disagreement: ["all agree", "one model disagrees", "all models disagree"][it.tier],
               last_recognisable: a.level, note: (a.note || "").trim(), rt_ms: a.rt_ms,
               model_last_recognised: Object.fromEntries(Object.entries(it.models).map(([m, r]) => [m, r.last_recognised])) };
    }).filter((t) => !onlyAnswered || t.last_recognisable !== undefined);
  }

  const SNAPSHOT_EVERY = 3;
  const nAnswered = () => state.order.filter((k) => (state.answers[k] || {}).level !== undefined).length;
  function maybeSnapshot(force) {  // send the answers so far when enough are new (or force, e.g. tab hidden)
    if (state.submitted) return;
    const n = nAnswered(), sent = state.snapshot_n || 0;
    if (n === sent || (!force && n - sent < SNAPSHOT_EVERY)) return;
    const trials = buildTrials(true);
    const results = { study: "perturbation_recognition", format: "adjudication", round: ROUND, partial: true, n_answered: n,
                      n_items: state.order.length, participant_id: participant, start_time: state.start,
                      snapshot_time: new Date().toISOString(), trials };
    state.snapshot_n = n;
    persist();
    fetch(SHEET_URL, { method: "POST", mode: "no-cors", keepalive: true, headers: { "Content-Type": "text/plain" },
                       body: JSON.stringify({ participant: participant || "(no ID)", group: "adjudication-partial", results }) })
      .catch(() => { state.snapshot_n = sent; persist(); });  // retry with the next snapshot
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") maybeSnapshot(true); });
  window.addEventListener("pagehide", () => maybeSnapshot(true));

  function finish() {
    const trials = buildTrials(false);
    const results = { study: "perturbation_recognition", format: "adjudication", round: ROUND, participant_id: participant,
                      start_time: state.start, end_time: new Date().toISOString(), trials };
    app.innerHTML = `<h2>Thank you!</h2><p id="status">Saving your answers… please keep this tab open.</p>`;
    fetch(SHEET_URL, { method: "POST", mode: "no-cors", keepalive: true, headers: { "Content-Type": "text/plain" },
                       body: JSON.stringify({ participant: participant || "(no ID)", group: "adjudication", results }) })
      .then(() => {
        document.getElementById("status").textContent = "Your answers are saved. You can close this tab.";
        state.submitted = new Date().toISOString();
        persist();
      })
      .catch(() => {
        document.getElementById("status").textContent =
          "Saving failed (check your connection), so your answers are shown below. Please copy all of it and send it to the study organizer.";
        const pre = document.createElement("pre");
        pre.className = "dump";
        pre.textContent = JSON.stringify(results);
        app.appendChild(pre);
      });
  }

  render();
})();
