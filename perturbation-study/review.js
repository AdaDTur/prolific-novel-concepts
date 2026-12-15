// Perturbation review page, 3D meshes (2026-12-10; replaces the selected-sequences view). For each object, its
// shape-deformation and part-removal sequences, each shown by its SELECTED version only (the final level from
// adjudication_results.json; the ratings themselves are not shown), as a render of its 3D mesh; each object also
// gets a card with its original (novel) and canonical (standard) meshes
// (meshes/<id>__<original|deform|remove>__<k>.glb, listed in meshes.json; Hunyuan3D-2 shape only, from
// nvrd/embodied/batch_shapes.py). Tile renders are made in the browser, lazily per card. Clicking a tile opens that
// mesh in the floating 3D window (three.js OrbitControls: drag to rotate, scroll to zoom, right-drag to pan).
// No model judgments or human ratings on this page.  Link: review.html
const PERTS = ["deform", "remove"];
const NAMES = { deform: "shape deformation", remove: "part removal" };
const MESH_COLOR = 0x8f96a3;

(async function () {
  const data = await fetch("stimuli.json").then((r) => r.json());
  const adj = await fetch("adjudication_results.json").then((r) => r.json());  // which version is selected
  let available = [];
  try { available = await fetch("meshes.json").then((r) => (r.ok ? r.json() : [])); } catch (e) {}
  const have = new Set(available);
  const meshUrl = (name) => `meshes/${name}.glb`;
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
  const list = document.getElementById("list");

  // ---- part addition preview (2026-12-14): objects regenerated with the open prompt "Add a new functional part to
  // this object." (add_preview.json), shown as images 0-5 at the top; click to enlarge
  let addPreview = [];
  try { addPreview = await fetch("add_preview.json").then((r) => (r.ok ? r.json() : [])); } catch (e) {}
  const files = {};
  data.stimuli.forEach((s) => { files[`${s.object}/${s.perturbation}/${s.level}`] = s.file; });
  if (addPreview.length) {
    const zoom = document.createElement("div");
    zoom.id = "zoom";
    zoom.innerHTML = "<img alt='zoomed' />";
    zoom.onclick = () => (zoom.style.display = "none");
    document.body.appendChild(zoom);
    const h = document.createElement("h2");
    h.className = "object-title";
    h.textContent = 'Part addition (open prompt: "Add a new functional part to this object.")';
    list.appendChild(h);
    addPreview.forEach(function (o) {
      const imgs = [files[`${o}/original/0`]].concat([1, 2, 3, 4, 5].map((k) => files[`${o}/add/${k}`]));
      if (!imgs.every(Boolean)) return;
      const card = document.createElement("section");
      card.className = "card";
      card.innerHTML = `<div class="card-head"><span class="name">${o} · part addition</span></div>
        <div class="tiles">${imgs.map((f, k) => `<div class="tile"><div class="num">${k}</div><img src="${f}" alt="version ${k}" /></div>`).join("")}</div>`;
      card.querySelectorAll("img").forEach((im) => (im.onclick = () => {
        zoom.querySelector("img").src = im.src;
        zoom.style.display = "flex";
      }));
      list.appendChild(card);
    });
  }
  let nTiles = 0, nReady = 0;
  Object.keys(byObject).sort().forEach(function (o) {
    const h = document.createElement("h2");
    h.className = "object-title";
    h.textContent = `${o} (${byObject[o].task})`;
    list.appendChild(h);
    // the novel original and its canonical (vanilla) counterpart, side by side (2026-12-15)
    const base = [[`${o}__original__0`, "original (novel)"], [`${o}__canonical__0`, "canonical (standard)"]];
    const bcard = document.createElement("section");
    bcard.className = "card";
    bcard.innerHTML = `<div class="card-head"><span class="name">${o} · original and canonical</span></div>
      <div class="tiles pair">${base.map(([n, label]) => `
        <div class="tile ${have.has(n) ? "has-mesh" : "pending"}" data-name="${n}" data-label="${label}">
          <div class="num">${label}</div>${have.has(n) ? `<img alt="${label} mesh" />` : '<div class="pending-note">mesh pending</div>'}</div>`).join("")}
      </div>`;
    list.appendChild(bcard);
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
      list.appendChild(card);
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
  document.getElementById("counts").textContent = `${ready} of ${unique.size} meshes generated so far`;
})();
