// Pictures of the clothes in the inventory, drawn from the pieces of the hero's model. Needs a running dev server
// and a headless Chrome with remote debugging:  node scripts/level-kit-clothes-icons.mjs [dev url] [debugging port]
import { mkdirSync, writeFileSync } from "node:fs";

const [site = "http://localhost:5173", port = "9222", prefix = ""] = process.argv.slice(2);
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(done => { ws.onopen = done; });
let id = 0;
const waiting = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result ?? m); waiting.delete(m.id); };
const send = (method, params = {}) => new Promise(done => { waiting.set(++id, done); ws.send(JSON.stringify({ id, method, params })); });
await send("Page.enable");
await send("Page.navigate", { url: site + "/3d-models/arah/relief.webp" });
await new Promise(done => setTimeout(done, 1200));

const draw = async (prefix) => {
  const G = "/src/components/page-partials/pages/experimental/three-scenes/games/";
  const T = await import("/@id/three"), { GLTFLoader } = await import("/@id/three/addons/loaders/GLTFLoader.js");
  const { MeshoptDecoder } = await import("/@id/three/addons/libs/meshopt_decoder.module.js");
  const { ITEMS, outfitOf } = await import(G + "level-kit/inventory/items.ts"), { dyed, fieldModel } = await import(G + "arah/field-armor.ts");
  const { heroModels } = await import(G + "level-kit/components/hero-models.ts");
  const { roninParts, dressRonin } = await import(G + "level-kit/inventory/ronin.ts");
  const { viterParts, dressViter } = await import(G + "level-kit/inventory/viter.ts");
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene: model } = await loader.loadAsync(fieldModel);
  const { scene: human } = await loader.loadAsync(heroModels.ronin);
  const { scene: viter } = await loader.loadAsync(heroModels.viter);
  viter.updateMatrixWorld(true);
  model.updateMatrixWorld(true);
  human.updateMatrixWorld(true);
  const S = 256, renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(S, S);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  const PIECE = { hands: "Bracers", shins: "Greaves", head: "Hood", neck: "Scarf", chest: "Harness", waist: "Belt" }, out = {};
  for (const [name, item] of Object.entries(ITEMS)) {
    if (item.kind !== "clothes" || !name.startsWith(prefix)) continue;
    const scene = new T.Scene(), object = new T.Group();
    const worn = { [item.slot]: name };
    const ronin = name.startsWith("ronin-");
    let release;
    if (name.startsWith("viter-")) {
      release = dressViter(viter, worn);
      const base = viterParts[name];
      const attached = item.slot === "back" ? ["Keepers", "ShoulderStraps"] : base === "Cuffs" ? ["Guards", "GuardsLining"] : [];
      for (const part of [base, base + "Lining", ...attached]) {
        const source = viter.getObjectByName(part);
        if (!source) continue;
        const mesh = new T.Mesh(source.geometry, source.material);
        if (source.morphTargetInfluences) mesh.morphTargetInfluences = source.morphTargetInfluences.slice();
        mesh.applyMatrix4(source.matrixWorld);
        object.add(mesh);
      }
      object.rotation.y = ({ head: -.90, feet: .58, back: 2.65, hip: 2.92, hands: .48 })[item.slot] ?? -.31;
    } else if (ronin) {
      release = dressRonin(human, worn);
      const part = human.getObjectByName(roninParts[item.slot]);
      const mesh = new T.Mesh(part.geometry, part.material);
      mesh.applyMatrix4(part.matrixWorld);
      object.add(mesh);
      object.rotation.y = ({ feet: .68, back: 2.7, chest: .38 })[item.slot] ?? -.38;
    } else {
      const outfit = outfitOf(worn), base = item.slot === "body" ? ["Tunic", "Sleeves"] : item.slot === "legs" ? ["Trousers"] : undefined;
      const pieces = base ?? (outfit.drape ? ["Drape"] : PIECE[item.slot] ? [PIECE[item.slot]] : outfit.equipment);
      for (const piece of pieces) {
        const from = model.getObjectByName(piece), mesh = new T.Mesh(item.tint ? dyed(from.geometry, item.tint) : from.geometry, from.material);
        mesh.applyMatrix4(from.matrixWorld);
        object.add(mesh);
      }
      object.rotation.y = item.slot === "hip" ? .9 : -.45;
    }
    object.updateMatrixWorld(true);
    // The bracers are far apart: one of the two fills the picture.
    const box = new T.Box3().setFromObject(object, true);
    if (box.isEmpty()) throw new Error("Missing geometry for " + name);
    if (item.slot === "hands") {
      const v = new T.Vector3(), all = box.clone(), middle = all.getCenter(new T.Vector3()).x;
      box.makeEmpty();
      object.traverse(o => { const p = o.geometry?.attributes.position; if (p) for (let i = 0; i < p.count; i++) if (v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).x < middle) box.expandByPoint(v); });
    }
    scene.add(object, new T.HemisphereLight("#fff4e4", "#4a4640", 2.6));
    const sun = new T.DirectionalLight("#fff1dd", 4.2);
    sun.position.set(-2, 3, 4);
    scene.add(sun);
    const at = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3());
    const half = Math.max(size.x, size.y) / 2 * (ronin ? 1.18 : 1.06), camera = new T.OrthographicCamera(-half, half, half, -half, .01, 20);
    camera.position.set(at.x, at.y + 1, at.z + 5);
    camera.lookAt(at);
    renderer.toneMappingExposure = ronin ? 1.2 : name.startsWith("viter-") ? 1.08 : 1.5;
    renderer.render(scene, camera);
    release?.();
    out[name] = renderer.domElement.toDataURL("image/webp", .9).split(",")[1];
  }
  return out;
};
const { result, exceptionDetails } = await send("Runtime.evaluate", { expression: `(${draw})(${JSON.stringify(prefix)})`, awaitPromise: true, returnByValue: true });
if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
mkdirSync("public/images/clothes", { recursive: true });
for (const [name, data] of Object.entries(result.value)) writeFileSync(`public/images/clothes/${name}.webp`, Buffer.from(data, "base64"));
console.log(Object.keys(result.value).join(" "));
ws.close();
