// Pictures of the weapon wheel, drawn from the models of the game. Needs a running dev server and a
// headless Chrome with remote debugging:  node scripts/level-kit-weapon-icons.mjs [dev url] [debugging port]
import { mkdirSync, writeFileSync } from "node:fs";

const [site = "http://localhost:5173", port = "9222"] = process.argv.slice(2);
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

const draw = async () => {
  const R = "/src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/";
  const T = await import("/@id/three"), { GLTFLoader } = await import("/@id/three/addons/loaders/GLTFLoader.js");
  const { MeshoptDecoder } = await import("/@id/three/addons/libs/meshopt_decoder.module.js");
  const { fieldGeometry } = await import(R + "field-models.ts"), { BLADES, WEAPONS } = await import(R + "weapons.ts");
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), W = 480, H = 200;
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H);
  const pewter = new T.MeshStandardMaterial({ color: "#d9d6cd", roughness: .55, metalness: .15 });
  const load = async url => (await loader.loadAsync(url)).scene;
  const field = prop => new T.Mesh(fieldGeometry(prop));
  const blade = async key => { const g = new T.Group(); g.add(await load(BLADES[key].url)); g.rotation.z = BLADES[key].roll; return g; };
  const pair = async () => {
    const both = new T.Group();
    for (const s of [-1, 1]) { const one = new T.Group(); one.add(await blade("uruk")); one.rotation.x = s * .3; one.position.set(s * .05, 0, 0); both.add(one); }
    return both;
  };
  const items = {
    ak: () => load(WEAPONS.ak.url), machineGun: () => load(WEAPONS.machineGun.url), saw: () => load(WEAPONS.saw.url),
    flamethrower: () => field("flamethrower"), pistol: () => field("pistol"), flat: () => blade("flat"), medieval: () => blade("medieval"), dual: pair,
    torch: () => load("/3d-models/props/flashlight.glb"),
  };
  const out = {};
  for (const [name, make] of Object.entries(items)) {
    const scene = new T.Scene(), object = await make();
    object.traverse(o => { if (o.isMesh) o.material = pewter; });
    scene.add(object, new T.HemisphereLight("#fff", "#3a3a40", 1.5));
    const sun = new T.DirectionalLight("#fff", 3.4);
    sun.position.set(2, 3, 1.2);
    scene.add(sun);
    const box = new T.Box3().setFromObject(object, true), at = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3());
    // From the right side: the muzzle or the tip points to the left.
    const half = Math.max(size.z / W * H, size.y) / 2 * 1.06;
    const camera = new T.OrthographicCamera(-half * W / H, half * W / H, half, -half, .01, 20);
    camera.position.set(at.x + 5, at.y, at.z);
    camera.lookAt(at);
    renderer.render(scene, camera);
    out[name] = renderer.domElement.toDataURL("image/webp", .9).split(",")[1];
  }
  return out;
};
const { result, exceptionDetails } = await send("Runtime.evaluate", { expression: `(${draw})()`, awaitPromise: true, returnByValue: true });
if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
mkdirSync("public/images/weapons", { recursive: true });
for (const [name, data] of Object.entries(result.value)) writeFileSync(`public/images/weapons/${name}.webp`, Buffer.from(data, "base64"));
console.log("ICONS", Object.entries(result.value).map(([name, data]) => `${name} ${(data.length * .75 / 1024).toFixed(1)}KB`).join(", "));
ws.close();
