// Perturbation review page, 3D meshes (2026-12-10; replaces the selected-sequences view). For each object, its
// shape-deformation and part-removal sequences, each shown by its SELECTED version only (the final level from
// adjudication_results.json; the ratings themselves are not shown), as a render of its 3D mesh; each object also
// gets a card with its original (novel) and canonical (standard) meshes
// (meshes/<id>__<original|deform|remove>__<k>.glb, listed in meshes.json; Hunyuan3D-2 shape only, from
// nvrd/embodied/batch_shapes.py). Tile renders are made in the browser, lazily per card. Clicking a tile opens that
// mesh in the floating 3D window (three.js OrbitControls: drag to rotate, scroll to zoom, right-drag to pan).
// No model judgments or human ratings on this page.  Link: review.html
// 2026-12-16: two views, picked with the dropdown at the top (and kept in the URL hash, #images / #meshes):
//   images  every object's deform / add / remove sequence as images 0-5 (from stimuli.json), click to enlarge
//   meshes  the 3D mesh cards below, with the floating viewer
const PERTS = ["deform", "add", "remove"];  // 2026-12-21: + part addition (selected in adjudication round 3)
const NAMES = { deform: "shape deformation", add: "part addition", remove: "part removal" };
const MESH_COLOR = 0x8f96a3;

(async function () {
  const data = await fetch("stimuli.json", { cache: "no-cache" }).then((r) => r.json());
  const EXCLUDED = ["squeeze_juice"];  // 2026-12-29: dropped from the project (nvrd/embodied/excluded_objects.json)
  data.stimuli = data.stimuli.filter((s) => !EXCLUDED.includes(s.object));
  const adj = await fetch("adjudication_results.json", { cache: "no-cache" }).then((r) => r.json());  // which version is selected
  let available = [];
  try { available = await fetch("meshes.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : [])); } catch (e) {}
  const have = new Set(available);
  const meshUrl = (name) => `meshes/${name}.glb${data.build ? `?v=${data.build}` : ""}`;  // see bust below
  const loader = new THREE.GLTFLoader();
  const cache = {};
  function loadMesh(name) {  // -> Promise<THREE.Object3D>, grey material, centred, unit size
    if (!cache[name]) {
      cache[name] = new Promise((res, rej) => loader.load(meshUrl(name), (g) => {
        const obj = g.scene;
        obj.traverse((n) => {
          if (!n.isMesh) return;
          n.geometry.computeVertexNormals();  // the exported meshes carry no normals (lighting renders them black)
          const tex = n.material && n.material.map;  // textured meshes (Hunyuan3D-Paint) keep their colours
          n.material = tex ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0.0, side: THREE.DoubleSide })
            : new THREE.MeshStandardMaterial({ color: MESH_COLOR, roughness: 0.6, metalness: 0.05, side: THREE.DoubleSide });
          if (tex) tex.encoding = THREE.sRGBEncoding;
        });
        const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3());
        obj.position.sub(box.getCenter(new THREE.Vector3()));
        const wrap = new THREE.Group();
        wrap.add(obj);
        wrap.scale.setScalar(1 / Math.max(size.x, size.y, size.z));
        res(wrap);
      }, undefined, rej));
    }
    return cache[name];
  }
  function lights(scene) {
    scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 0.65));
    const d = new THREE.DirectionalLight(0xffffff, 0.9);
    d.position.set(1.5, 2, 2.5);
    scene.add(d);
  }

  // ---- tile renders: one offscreen renderer, renders queued one at a time
  const thumbR = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  thumbR.setSize(220, 220);
  thumbR.outputEncoding = THREE.sRGBEncoding;
  thumbR.setClearColor(0xffffff, 1);
  const thumbCam = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  thumbCam.position.set(1.1, 0.7, 1.9);
  thumbCam.lookAt(0, 0, 0);
  let queue = Promise.resolve();
  function renderThumb(name, img) {
    queue = queue.then(() => loadMesh(name).then((obj) => {
      const scene = new THREE.Scene();
      lights(scene);
      scene.add(obj);
      thumbR.render(scene, thumbCam);
      img.src = thumbR.domElement.toDataURL("image/png");
      scene.remove(obj);
    }).catch(() => { img.alt = "load failed"; }));
  }

  // ---- floating viewer
  const host = document.getElementById("viewer-canvas");
  const vr = new THREE.WebGLRenderer({ antialias: true });
  vr.outputEncoding = THREE.sRGBEncoding;
  vr.setPixelRatio(window.devicePixelRatio || 1);
  vr.setClearColor(0xffffff, 1);
  host.appendChild(vr.domElement);
  const vScene = new THREE.Scene();
  lights(vScene);
  const vCam = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  const controls = new THREE.OrbitControls(vCam, vr.domElement);
  controls.enableDamping = true;
  function resetView() { vCam.position.set(1.1, 0.7, 1.9); controls.target.set(0, 0, 0); controls.update(); }
  resetView();
  function size() { const w = host.clientWidth; vr.setSize(w, w); vCam.aspect = 1; vCam.updateProjectionMatrix(); }
  size();
  window.addEventListener("resize", size);
  (function loop() { requestAnimationFrame(loop); controls.update(); vr.render(vScene, vCam); })();
  let current = null;
  document.getElementById("viewer-reset").onclick = resetView;
  function open(name, title) {
    document.getElementById("viewer").hidden = false;
    size();
    document.getElementById("viewer-title").textContent = title + " (loading…)";
    loadMesh(name).then((obj) => {
      if (current) vScene.remove(current);
      current = obj.clone();
      vScene.add(current);
      resetView();
      document.getElementById("viewer-title").textContent = title;
    }).catch(() => (document.getElementById("viewer-title").textContent = title + ": failed to load"));
  }

  // ---- cards
  const byObject = {};
  data.stimuli.forEach((s) => { (byObject[s.object] = byObject[s.object] || { task: s.task }); });

  // ---- image view: every perturbation sequence, versions 0-5
  const IMG_PERTS = ["deform", "add", "remove"];
  const IMG_NAMES = { deform: "shape deformation", add: "part addition", remove: "part removal" };
  const files = {};
  const bust = data.build ? `?v=${data.build}` : "";  // rebuilt images keep their names; see build_perturbation_study.py
  data.stimuli.forEach((s) => { files[`${s.object}/${s.perturbation}/${s.level}`] = s.file + bust; });
  const zoom = document.createElement("div");
  zoom.id = "zoom";
  zoom.innerHTML = "<img alt='zoomed' />";
  zoom.onclick = () => (zoom.style.display = "none");
  document.body.appendChild(zoom);
  let variants = [];  // earlier versions of a sequence kept for comparison (variants.json, 2026-12-16)
  try { variants = await fetch("variants.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : [])); } catch (e) {}
  const listImages = document.getElementById("list-images");
  const listMeshes = document.getElementById("list-meshes");
  let nSeq = 0;
  Object.keys(byObject).sort().forEach(function (o) {
    const h = document.createElement("h2");
    h.className = "object-title";
    h.textContent = `${o} (${byObject[o].task})`;
    listImages.appendChild(h);
    IMG_PERTS.forEach(function (p) {
      const imgs = [files[`${o}/original/0`]].concat([1, 2, 3, 4, 5].map((k) => files[`${o}/${p}/${k}`]));
      if (!imgs.every(Boolean)) return;
      nSeq += 1;
      const vs = variants.filter((v) => v.object === o && v.perturbation === p);
      const seqs = [[`${IMG_NAMES[p]}${vs.length ? " · current" : ""}`, imgs, ""]].concat(
        vs.map((v) => [`${IMG_NAMES[p]} · ${v.label}`, [imgs[0]].concat(v.files.map((f) => f + bust)), "variant"]));
      seqs.forEach(function ([label, fs, cls]) {
        const card = document.createElement("section");
        card.className = "card " + cls;
        card.innerHTML = `<div class="card-head"><span class="name">${o} · ${label}</span></div>
          <div class="tiles">${fs.map((f, k) => `<div class="tile"><div class="num">${k}</div><img loading="lazy" src="${f}" alt="version ${k}" /></div>`).join("")}</div>`;
        card.querySelectorAll("img").forEach((im) => (im.onclick = () => {
          zoom.querySelector("img").src = im.src;
          zoom.style.display = "flex";
        }));
        listImages.appendChild(card);
      });
    });
  });
  let nTiles = 0, nReady = 0;
  Object.keys(byObject).sort().forEach(function (o) {
    const h = document.createElement("h2");
    h.className = "object-title";
    h.textContent = `${o} (${byObject[o].task})`;
    listMeshes.appendChild(h);
    // the novel original and its canonical (vanilla) counterpart, side by side (2026-12-15)
    const base = [[`${o}__original__0`, "original (novel)"], [`${o}__canonical__0`, "canonical (standard)"]];
    const bcard = document.createElement("section");
    bcard.className = "card";
    bcard.innerHTML = `<div class="card-head"><span class="name">${o} · original and canonical</span></div>
      <div class="tiles pair">${base.map(([n, label]) => `
        <div class="tile ${have.has(n) ? "has-mesh" : "pending"}" data-name="${n}" data-label="${label}">
          <div class="num">${label}</div>${have.has(n) ? `<img alt="${label} mesh" />` : '<div class="pending-note">mesh pending</div>'}</div>`).join("")}
      </div>`;
    listMeshes.appendChild(bcard);
    bcard.querySelectorAll(".tile.has-mesh").forEach((t) => {
      t.onclick = () => {
        document.querySelectorAll(".tile.selected").forEach((x) => x.classList.remove("selected"));
        t.classList.add("selected");
        open(t.dataset.name, `${o} · ${t.dataset.label}`);
      };
    });
    const bio = new IntersectionObserver((es) => {
      if (!es.some((x) => x.isIntersecting)) return;
      bio.disconnect();
      bcard.querySelectorAll(".tile.has-mesh").forEach((t) => renderThumb(t.dataset.name, t.querySelector("img")));
    }, { rootMargin: "300px" });
    bio.observe(bcard);
    PERTS.forEach(function (p) {
      const sel = adj.sequences[`${o}/${p}`];
      if (!sel) return;
      const ks = [Math.max(0, sel.final)];  // the selected version only
      const names = ks.map((k) => (k === 0 ? `${o}__original__0` : `${o}__${p}__${k}`));
      const card = document.createElement("section");
      card.className = "card";
      card.innerHTML = `<div class="card-head"><span class="name">${o} · ${NAMES[p]}</span></div>
        <div class="tiles single">${names.map((n, i) => `
          <div class="tile ${have.has(n) ? "has-mesh" : "pending"}" data-name="${n}" data-k="${ks[i]}">
            <div class="num">version ${ks[i]}</div>${have.has(n) ? `<img alt="version ${ks[i]} mesh" />` : '<div class="pending-note">mesh pending</div>'}</div>`).join("")}
        </div>`;
      listMeshes.appendChild(card);
      card.querySelectorAll(".tile.has-mesh").forEach((t) => {
        t.onclick = () => {
          document.querySelectorAll(".tile.selected").forEach((x) => x.classList.remove("selected"));
          t.classList.add("selected");
          open(t.dataset.name, `${o} · ${NAMES[p]} · version ${t.dataset.k}`);
        };
      });
      nTiles += names.length;
      nReady += names.filter((n) => have.has(n)).length;
      const io = new IntersectionObserver((es) => {
        if (!es.some((x) => x.isIntersecting)) return;
        io.disconnect();
        card.querySelectorAll(".tile.has-mesh").forEach((t) => renderThumb(t.dataset.name, t.querySelector("img")));
      }, { rootMargin: "300px" });
      io.observe(card);
    });
  });
  const unique = new Set([...document.querySelectorAll(".tile[data-name]")].map((t) => t.dataset.name));
  const ready = [...unique].filter((n) => have.has(n)).length;
  const counts = {
    images: `${nSeq} sequences from ${Object.keys(byObject).length} objects`,
    meshes: `${ready} of ${unique.size} meshes generated so far`,
  };

  // ---- view switch
  const modeSel = document.getElementById("mode");
  function setMode(m) {
    if (!counts[m]) m = "images";
    modeSel.value = m;
    listImages.hidden = m !== "images";
    document.getElementById("sub-images").hidden = m !== "images";
    listMeshes.hidden = m !== "meshes";
    document.getElementById("sub-meshes").hidden = m !== "meshes";
    document.getElementById("viewer").hidden = m !== "meshes" || !current;  // shown once a mesh tile is clicked
    document.getElementById("list").classList.toggle("with-viewer", m === "meshes");
    document.getElementById("page-title").textContent = m === "meshes" ? "Mesh review: 3D meshes" : "Perturbation review";
    document.getElementById("counts").textContent = counts[m];
    if (location.hash !== "#" + m) history.replaceState(null, "", "#" + m);
    if (m === "meshes") size();  // the viewer canvas has no width while hidden
  }
  modeSel.onchange = () => setMode(modeSel.value);
  window.addEventListener("hashchange", () => setMode(location.hash.slice(1)));
  setMode(location.hash.slice(1));
})();
