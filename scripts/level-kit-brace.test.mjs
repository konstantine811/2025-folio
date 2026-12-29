// node_modules/.bin/esbuild scripts/level-kit-brace.test.mjs --bundle --platform=node --format=esm | node --input-type=module
// Hands on walls and people: the palm lies on the wall and stays on its spot,
// joints move at a human pace, the pose comes off clean, and nobody hostile is touched.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AnimationMixer, Group, Quaternion, Texture, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { adaptMixamoClip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/adapt-mixamo-clip.ts";
import { Brace } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/brace.ts";
import { STRIDE_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/stride-pose.ts";
import { obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";

globalThis.self ??= globalThis;
const warn = console.warn;
console.warn = (...a) => /deprecated|FBXLoader|polygon|skinning/i.test(String(a[0])) || warn(...a);

const buffer = path => { const b = readFileSync("public" + decodeURI(path)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
for (const name of ["skip-textures", "EXT_texture_webp", "KHR_texture_basisu"]) loader.register(() => ({ name, loadTexture: async () => new Texture() }));
const { scene } = await loader.parseAsync(buffer(obriiPilotRig.modelPath), "");
const fbx = url => new FBXLoader().parse(buffer(url), "");
const root = new Group();
root.add(scene); root.scale.setScalar(obriiPilotRig.scale); root.updateMatrixWorld(true);
const bone = name => root.getObjectByName("mixamorig" + name);
const at = name => bone(name).getWorldPosition(new Vector3());
const dt = 1 / 60;
const mixer = new AnimationMixer(scene);
const source = fbx(STRIDE_URLS[0]);
const clip = adaptMixamoClip({ source, target: scene, name: "walk", skipMissingBones: true });
clip.tracks = clip.tracks.filter(t => t.name.endsWith(".quaternion"));
mixer.clipAction(clip).play();

/** Boxes on the floor as {x0,x1,z0,z1,top}, hit from outside. */
const casting = boxes => (from, dir, reach, out) => {
  let best = reach, found = false;
  for (const b of boxes) {
    if (from.y > b.top) continue;
    let near = -Infinity, far = Infinity, axis = "x", sign = 0;
    for (const a of ["x", "z"]) {
      if (Math.abs(dir[a]) < 1e-6) { if (from[a] < b[a + "0"] || from[a] > b[a + "1"]) near = Infinity; continue; }
      const t0 = (b[a + "0"] - from[a]) / dir[a], t1 = (b[a + "1"] - from[a]) / dir[a];
      if (Math.min(t0, t1) > near) { near = Math.min(t0, t1); axis = a; sign = -Math.sign(dir[a]); }
      far = Math.min(far, Math.max(t0, t1));
    }
    if (near > 0 && near <= far && near < best) { best = near; found = true; out.normal.set(axis === "x" ? sign : 0, 0, axis === "z" ? sign : 0); }
  }
  if (found) out.at.copy(dir).multiplyScalar(best).add(from);
  return found;
};

/** Walk with `velocity` past the boxes and people; record every frame. */
function walk({ from, velocity, yaw = 0, boxes = [], people = [], seconds = 3, input = {}, stop }) {
  const brace = new Brace(), site = { wall: casting(boxes), people: () => people }, frames = [];
  root.position.set(...from); root.rotation.set(0, yaw, 0);
  let last;
  for (let t = 0; t < seconds; t += dt) {
    brace.restore();
    mixer.update(dt);
    root.position.x += velocity[0] * dt; root.position.z += velocity[1] * dt;
    if (stop) stop(root.position);
    root.updateMatrixWorld(true);
    const before = [];
    root.traverse(o => o.isBone && before.push([o, o.quaternion.clone()]));
    brace.apply(root, dt, { velocity: { x: velocity[0], z: velocity[1] }, moving: true, running: false, enabled: true, free: { left: "palm", right: "palm" }, ...input }, site);
    root.updateMatrixWorld(true);
    const now = { t };
    for (const side of ["left", "right"]) {
      const S = side === "left" ? "Left" : "Right", palm = brace.palms[side];
      const hand = at(S + "Hand"), fore = at(S + "ForeArm"), turn = bone(S + "Hand").getWorldQuaternion(new Quaternion());
      now[side] = {
        weight: palm.weight, planted: palm.weight === 1 && palm.held && !(palm.time < .46), hand, fore,
        fold: new Vector3(0, 1, 0).applyQuaternion(turn).angleTo(hand.clone().sub(fore)) * 180 / Math.PI,
        palm: new Vector3(0, 0, 1).applyQuaternion(turn),
        // against the body: walking itself does not count
        speed: last ? Math.max(hand.clone().sub(last[side].hand).sub(new Vector3(velocity[0] * dt, 0, velocity[1] * dt)).length(), fore.clone().sub(last[side].fore).sub(new Vector3(velocity[0] * dt, 0, velocity[1] * dt)).length()) / dt : 0,
      };
    }
    now.yaw = brace.yaw; now.x = root.position.x; now.z = root.position.z;
    frames.push(last = now);
    brace.restore();
    for (const [o, q] of before) assert.ok(o.quaternion.equals(q), "comes off clean: " + o.name);
  }
  brace.reset();
  return frames;
}
const info = (name, frames, side) => {
  const f = frames.filter(x => x[side].planted);
  if (process.env.INFO) console.log(name, side, { planted: +(f.length / frames.length).toFixed(2), fold: Math.max(...frames.map(x => x[side].fold)).toFixed(0), speed: Math.max(...frames.map(x => x[side].speed)).toFixed(1), yaw: Math.max(...frames.map(x => Math.abs(x.yaw))).toFixed(2) });
  return f;
};
const long = x => x > 0 ? { x0: x, x1: x + 1, z0: -20, z1: 20, top: 3 } : { x0: x - 1, x1: x, z0: -20, z1: 20, top: 3 };

for (const [side, sign] of [["left", 1], ["right", -1]]) for (const gap of [.34, .45, .6]) {
  const frames = walk({ from: [0, 0, 0], velocity: [0, 1.6], boxes: [long(sign * gap)] });
  const planted = info("wall " + gap, frames, side), other = side === "left" ? "right" : "left";
  assert.ok(planted.length > .15 * frames.length, `${side} ${gap}: on the wall ${planted.length}/${frames.length}`);
  assert.ok(frames.every(x => x[other].weight === 0), "the far hand is left alone");
  let slide = 0;
  for (const x of planted) {
    const off = gap - sign * x[side].hand.x;
    assert.ok(off > .025 && off < .075, `${side} ${gap}: wrist ${off.toFixed(3)} from the wall at ${x.t.toFixed(2)}`);
    assert.ok(x[side].palm.x * sign > .5, "palm to the wall " + x[side].palm.x.toFixed(2));
    const next = frames[frames.indexOf(x) + 1];
    if (next?.[side].planted && next[side].hand.distanceTo(x[side].hand) < .03) slide = Math.max(slide, next[side].hand.distanceTo(x[side].hand));
  }
  assert.ok(slide < .02, `${side} ${gap}: slides ${slide}`);
  assert.ok(Math.max(...frames.map(x => x[side].fold)) < 82, "the wrist does not fold over");
  assert.ok(Math.max(...frames.map(x => x[side].speed)) < 6, `${side} ${gap}: a joint at ${Math.max(...frames.map(x => x[side].speed))} m/s`);
}
{
  // Too far, a box at the knees, running, or a taken hand: nothing touches the wall.
  const still = (name, o) => assert.ok(walk({ from: [0, 0, 0], velocity: [0, 1.6], seconds: 1.5, ...o }).every(x => x.left.weight === 0 && x.right.weight === 0), name);
  still("out of reach", { boxes: [long(1)] });
  still("a low box", { boxes: [{ ...long(.45), top: .6 }] });
  still("running", { boxes: [long(.45)], input: { running: true } });
  still("a hand that holds something", { boxes: [long(-.45)], input: { free: { left: "palm", right: false } } });
}
{
  // Straight into a wall: both palms on it, and they stay.
  const wall = { x0: -3, x1: 3, z0: 2, z1: 3, top: 3 };
  const frames = walk({ from: [0, 0, 0], velocity: [0, 1.6], boxes: [wall], stop: p => { p.z = Math.min(p.z, 2 - .3); } });
  const end = frames[frames.length - 1];
  for (const side of ["left", "right"]) {
    info("ahead", frames, side);
    assert.ok(end[side].planted && Math.abs(2 - end[side].hand.z - .045) < .03, `${side} palm ${2 - end[side].hand.z} from the wall ahead`);
    assert.ok(Math.max(...frames.map(x => x[side].speed)) < 6.5, "ahead " + side + " at " + Math.max(...frames.map(x => x[side].speed)));
  }
}
for (const [name, velocity, yaw] of [["sideways along it", [0, 1.4], -Math.PI / 2], ["backwards", [0, -1.2], 0]]) {
  // Facing the wall and stepping along it, and backing past it.
  const frames = walk({ from: [0, 0, 0], velocity, yaw, boxes: [long(name === "backwards" ? .45 : -.5)] });
  for (const side of ["left", "right"]) info(name, frames, side);
  assert.ok(Math.max(...frames.flatMap(x => [x.left.speed, x.right.speed])) < 6.5, name + " " + Math.max(...frames.flatMap(x => [x.left.speed, x.right.speed])));
}
{
  // A person on the left gets a hand and is leaned on where it lies; with the hands taken, a shoulder does it.
  const R = .17;
  const meet = (input, x = .5) => {
    const pushes = [], who = {
      feet: new Vector3(x, 0, 2),
      chest: out => out.copy(who.feet).setY(1.3),
      // A round body.
      touch(from, towards, out) {
        out.normal.copy(from).sub(who.feet).setY(0).normalize();
        out.at.copy(who.feet).addScaledVector(out.normal, R).setY(towards.y);
        return true;
      },
      press: (point, dir, speed) => pushes.push({ point: point.clone(), dir: dir.clone(), speed, off: point.clone().sub(who.feet).setY(0).length() }),
    };
    return { pushes, frames: walk({ from: [0, 0, 0], velocity: [0, 1.6], people: [who], input }), who };
  };
  const top = pushes => Math.max(...pushes.map(p => p.speed));
  const hand = meet({});
  info("person", hand.frames, "left");
  assert.ok(Math.max(...hand.frames.map(x => x.left.weight)) === 1 && hand.frames.every(x => x.right.weight === 0));
  assert.ok(hand.pushes.length >= 5 && hand.pushes.every(p => p.dir.x > .3 && p.point.y > .9 && p.point.y < 1.5 && Math.abs(p.off - R) < .01), "leans on the surface of the body");
  assert.ok(hand.frames.filter(x => x.left.weight === 1).some(x => Math.abs(Math.hypot(x.left.hand.x - .5, x.left.hand.z - 2) - R - .045) < .05), "the palm lies on them");
  assert.equal(hand.frames[hand.frames.length - 1].left.weight, 0, "lets go once past");
  assert.ok(Math.max(...hand.frames.map(x => x.left.speed)) < 7, "person " + Math.max(...hand.frames.map(x => x.left.speed)));
  const shoulder = meet({ free: { left: "palm", right: false } }, -.45);
  assert.ok(shoulder.pushes.length && Math.max(...shoulder.frames.map(x => x.yaw)) > .15, "the right shoulder leads");
  assert.ok(shoulder.frames.every(x => x.right.weight === 0));
  const run = walk => meet({ running: walk, free: { left: false, right: false } }, .4).pushes;
  assert.ok(run(true).length && top(run(true)) > .5, "a run goes through with the shoulder");
}
{
  // A fist turns its back to the wall, and a sleeve is never wrung at the elbow.
  const twist = side => {
    const turn = bone(side + "Arm").getWorldQuaternion(new Quaternion()).invert().multiply(bone(side + "ForeArm").getWorldQuaternion(new Quaternion()));
    return Math.abs(2 * Math.atan2(turn.y, Math.abs(turn.w)) * (turn.w < 0 ? -1 : 1)) * 180 / Math.PI;
  };
  for (const grip of ["palm", "fist"]) {
    const brace = new Brace(), site = { wall: casting([long(-.45)]), people: () => [] };
    root.position.set(0, 0, 0); root.rotation.set(0, 0, 0);
    let most = 0, back = 0, held = 0;
    for (let i = 0; i < 180; i++) {
      brace.restore(); mixer.update(dt); root.position.z += 1.6 * dt; root.updateMatrixWorld(true);
      brace.apply(root, dt, { velocity: { x: 0, z: 1.6 }, moving: true, running: false, enabled: true, free: { left: "palm", right: grip } }, site);
      root.updateMatrixWorld(true);
      if (brace.palms.right.weight < 1) continue;
      held++;
      most = Math.max(most, twist("Right"));
      back += new Vector3(0, 0, 1).applyQuaternion(bone("RightHand").getWorldQuaternion(new Quaternion())).x;
    }
    if (process.env.INFO) console.log(grip, { twist: most.toFixed(0), palm: (back / held).toFixed(2), held });
    assert.ok(held > 30 && most < 100, grip + ": the elbow is wrung by " + most);
    assert.ok(back / held * (grip === "palm" ? -1 : 1) > .5, grip + " faces the wrong way " + back / held);
  }
}
console.log("brace: ok");
