// Perturbation-threshold study: for each object x perturbation (stimuli.json, built by
// nvrd/affordance-test/code/study_assets/build_perturbation_study.py), the participant is told the object's
// function and sees all six versions side by side, numbered 0 (the original) to 5 (the strongest perturbation).
// They pick the highest-numbered version they would still recognise as a tool for that function, or "None"
// if not even version 0 is. Trials come in a random order; the six images are always shown 0-5 in order.
// One row per participant is saved to the shared Google Sheet web app with results.study =
// "perturbation_recognition" (routed to the "perturbation" tab). Progress is saved in localStorage per ID
// (2026-12-06): a reload resumes at the first unanswered set in the same order, and a finished ID is remembered.
// Partial snapshots: every SNAPSHOT_EVERY new answers, and when the tab is hidden or closed with unsent answers, a row
// with the answers so far is sent too (results.partial = true, group "perturbation-partial"). Take the final row per
// ID if there is one, otherwise its latest partial row.
// Link: index.html?ID=<name or initials>
const SHEET_URL =
  "https://script.google.com/macros/s/AKfycbywIgg7tMNJVidcxyG25I9tU15H0CYPm_BQvs_DGCQIvBmGtjBsiIClNdRVg9ZNy9W5Rw/exec";
const LEVELS = [0, 1, 2, 3, 4, 5];
const NONE = "None (not even 0)";

function shuffle(a) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

(async function () {
  const data = await fetch("stimuli.json").then((r) => r.json());
  const participant = new URLSearchParams(window.location.search).get("ID") || "";

  // one trial per object x perturbation, with the original as level 0 of every sequence
  const byObject = {};
  data.stimuli.forEach(function (s) {
    (byObject[s.object] = byObject[s.object] || { task: s.task, files: {} }).files[`${s.perturbation}_${s.level}`] = s.file;
  });
  const sequences = [];
  Object.keys(byObject).forEach(function (o) {
    const ob = byObject[o];
    ["deform", "add", "remove"].forEach(function (p) {  // texture shift hidden for now (2026-12-02)
      const files = LEVELS.map((k) => (k === 0 ? ob.files["original_0"] : ob.files[`${p}_${k}`]));
      if (files.every(Boolean)) sequences.push({ object: o, task: ob.task, perturbation: p, files: files });
    });
  });
  // saved progress for this ID: {order: [keys], answers: {key: {last_recognisable, rt_ms}}, start, submitted}
  const STORE = "perturbation-threshold-v1-" + (participant || "anon");
  const keyOf = (sq) => `${sq.object}/${sq.perturbation}`;
  const byKey = Object.fromEntries(sequences.map((sq) => [keyOf(sq), sq]));
  let state = null;
  try { state = JSON.parse(localStorage.getItem(STORE)); } catch (e) { state = null; }
  if (!state || !state.order || !state.order.every((k) => byKey[k])) {
    state = { order: shuffle(sequences).map(keyOf), answers: {}, start: new Date().toISOString() };
  }
  const persist = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* blocked */ } };
  persist();
  if (state.submitted) {
    document.body.innerHTML = `<div class="intro"><h2>Already finished</h2><p>The answers for ID
      <b>${participant || "(no ID)"}</b> were already submitted from this browser. Thank you!</p></div>`;
    return;
  }
  const order = state.order.map((k) => byKey[k]);

  const jsPsych = initJsPsych({});
  const timeline = [];

  order.forEach(function (sq, i) {
    if (state.answers[keyOf(sq)]) return;  // answered before a reload
    const tiles = sq.files.map((f, k) => `
      <div class="tile"><div class="tile-num">${k}</div><img src="${f}" alt="version ${k}" /></div>`).join("");
    timeline.push({
      type: jsPsychHtmlButtonResponse,
      stimulus: `
        <div class="progress">Set ${i + 1} of ${order.length}</div>
        <p class="task-line">This object is for: <strong>${sq.task}</strong></p>
        <div class="tiles">${tiles}</div>
        <p class="question">What is the highest-numbered version you would still recognise as a tool for
        ${sq.task}?</p>`,
      choices: LEVELS.map(String).concat([NONE]),
      data: { object: sq.object, task: sq.task, perturbation: sq.perturbation, position: i + 1, is_item: true },
      on_finish: function (d) {
        d.last_recognisable = d.response === LEVELS.length ? -1 : LEVELS[d.response];
        state.answers[keyOf(sq)] = { last_recognisable: d.last_recognisable, rt_ms: d.rt };
        persist();
        maybeSnapshot(false);
      },
    });
  });

  timeline.push({
    type: jsPsychHtmlButtonResponse,
    stimulus: `
      <div class="intro">
        <h2>Thank you!</h2>
        <p class="save-status" id="save-status">Saving your answers... please keep this tab open.</p>
      </div>`,
    choices: [],
    on_load: submit,
  });

  const SNAPSHOT_EVERY = 3;
  function maybeSnapshot(force) {  // send the answers so far when enough are new (or force, e.g. tab hidden)
    if (state.submitted || submitted) return;
    const n = Object.keys(state.answers).length, sent = state.snapshot_n || 0;
    if (n === sent || (!force && n - sent < SNAPSHOT_EVERY)) return;
    const trials = order.map((sq, i) => ({ position: i + 1, object: sq.object, task: sq.task, perturbation: sq.perturbation,
      last_recognisable: (state.answers[keyOf(sq)] || {}).last_recognisable, rt_ms: (state.answers[keyOf(sq)] || {}).rt_ms }))
      .filter((t) => t.last_recognisable !== undefined);
    const results = { study: "perturbation_recognition", format: "threshold", partial: true, n_answered: n,
                      n_items: order.length, participant_id: participant, start_time: state.start,
                      snapshot_time: new Date().toISOString(), trials };
    state.snapshot_n = n;
    persist();
    fetch(SHEET_URL, { method: "POST", mode: "no-cors", keepalive: true, headers: { "Content-Type": "text/plain" },
                       body: JSON.stringify({ participant: participant || "(no ID)", group: "perturbation-partial", results }) })
      .catch(() => { state.snapshot_n = sent; persist(); });  // retry with the next snapshot
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") maybeSnapshot(true); });
  window.addEventListener("pagehide", () => maybeSnapshot(true));

  let submitted = false;
  function submit() {
    if (submitted) return;
    submitted = true;
    const trials = order.map((sq, i) => ({  // from the saved answers, so sets answered before a reload count too
      position: i + 1, object: sq.object, task: sq.task, perturbation: sq.perturbation,
      last_recognisable: (state.answers[keyOf(sq)] || {}).last_recognisable,
      rt_ms: (state.answers[keyOf(sq)] || {}).rt_ms,
    }));
    const results = {
      study: "perturbation_recognition",
      format: "threshold",  // -1 = not even the original was recognisable
      participant_id: participant,
      start_time: state.start,
      end_time: new Date().toISOString(),
      total_duration_ms: jsPsych.getTotalTime(),
      trials: trials,
    };
    const status = () => document.getElementById("save-status");
    fetch(SHEET_URL, {
      method: "POST",
      mode: "no-cors",
      keepalive: true,
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ participant: participant || "(no ID)", group: "perturbation", results: results }),
    })
      .then(function () {
        if (status()) status().textContent = "Your answers are saved. You can close this tab.";
        state.submitted = new Date().toISOString();
        persist();
      })
      .catch(function () {
        if (status()) {
          status().textContent =
            "Saving failed (check your connection), so your answers are shown below. Please copy all of it and send it to the study organizer.";
          const pre = document.createElement("pre");
          pre.style.cssText = "white-space:pre-wrap;word-break:break-all;max-height:40vh;overflow:auto;text-align:left;font-size:11px";
          pre.textContent = JSON.stringify(results);
          status().after(pre);
        }
      });
  }

  jsPsych.run(timeline);
})();
