// node_modules/.bin/esbuild scripts/level-kit-gait.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
// The pilot sets off, stops and turns back on flat ground at 60 Hz: a standing foot stays
// where it is, the pelvis never jumps, and the player's next key is obeyed at once.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Group, Texture, Vector3, AnimationMixer } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Gait, GAIT_TAKES } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/gait.ts";
import { recordedPoser } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/recorded-pose.tsx";
import { readMotion } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/recorded.ts";
import { obriiPilotRig as rig, pilotClips } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";

globalThis.self ??= globalThis;
const warn = console.warn;
console.warn = (...a) => /deprecated|FBXLoader|polygon|skinning/i.test(String(a[0])) || warn(...a);
const buffer = path => { const b = readFileSync("public" + decodeURI(path)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
for (const name of ["skip-textures", "EXT_texture_webp", "KHR_texture_basisu"]) loader.register(() => ({ name, loadTexture: async () => new Texture() }));
const { scene, animations } = await loader.parseAsync(buffer(rig.modelPath), "");
const read = new Map(), fbx = url => read.get(url) ?? (read.set(url, new FBXLoader().parse(buffer(url), "")), read.get(url));
const clips = Object.fromEntries(pilotClips(scene, animations, fbx(rig.runClip)).map(c => [c.name, c]));
scene.updateMatrixWorld(true);
const rest = scene.getObjectByName("mixamorigHips").getWorldPosition(new Vector3()).y;
const loops = { Walk: readMotion(scene, clips.Walk, rest), Run: readMotion(scene, clips.Run, rest) };
const poser = recordedPoser(scene, GAIT_TAKES, Object.values(GAIT_TAKES.urls).map(fbx));
const root = new Group();
root.add(scene);
root.scale.setScalar(rig.scale);
root.updateMatrixWorld(true);
const bone = (name, out = new Vector3()) => root.getObjectByName("mixamorig" + name).getWorldPosition(out);
const dt = 1 / 60, WALK = rig.runSpeed * rig.walkMultiplier, RUN = rig.runSpeed;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/** A controller and a mixer of a few lines: the same speeds and rates as in the game. */
function body({ armed = false, clear = () => true } = {}) {
  const gait = Object.assign(new Gait(), { motions: poser.motions, scale: poser.scale(root), armed });
  const mixer = new AnimationMixer(scene), at = new Vector3(), velocity = { x: 0, z: 0 };
  const [idle, walk, run] = ["Idle", "Walk", "Run"].map(n => mixer.clipAction(clips[n]).play());
  walk.weight = run.weight = 0;
  let facing = 0, handoff = 0;
  const b = { gait, at, velocity, free: true, wall: false, log: [], seen: [], facing: () => facing, pace: () => Math.hypot(velocity.x, velocity.z),
    go(seconds, wanted = null, fast = false) {
      for (let t = 0; t < seconds - 1e-6; t += dt) {
        const cruise = fast ? RUN : WALK;
        const lead = gait.step(dt, { facing, velocity, wanted, cruise, run: fast, ahead: wanted !== null, free: b.free, clear });
        if (lead) { velocity.x = lead.vx; velocity.z = lead.vz; if (wanted !== null) facing = lead.facing; else facing += wrap(lead.facing - facing) * .2; }
        else if (wanted !== null) {
          const speed = Math.min(gait.cap, cruise), k = 1 - .75;
          velocity.x += (Math.sin(wanted) * speed - velocity.x) * k; velocity.z += (Math.cos(wanted) * speed - velocity.z) * k;
          facing += wrap(wanted - facing) * .17;
        } else { velocity.x *= Math.exp(-14 * dt); velocity.z *= Math.exp(-14 * dt); }
        if (b.wall) velocity.x = velocity.z = 0;
        at.x += velocity.x * dt; at.z += velocity.z * dt;
        const pace = b.pace(), moving = pace > .42, to = (action, w) => { action.weight += (w - action.weight) * .2; };
        poser.restore();
        to(idle, moving ? 0 : 1); to(walk, moving && !fast ? 1 : 0); to(run, moving && fast ? 1 : 0);
        walk.timeScale = Math.min(pace, WALK) * clips.Walk.duration / rig.travel.Walk;
        run.timeScale = pace * clips.Run.duration / rig.travel.Run;
        if (gait.handoff !== handoff) {
          handoff = gait.handoff;
          for (const [name, action] of [["Walk", walk], ["Run", run]]) action.time = gait.match(loops[name], action.timeScale) * clips[name].duration;
        }
        mixer.update(dt);
        root.position.copy(at); root.rotation.y = facing;
        root.updateMatrixWorld(true);
        gait.show(dt);
        if (gait.weight() > 0) poser.apply(root, gait, false);
        root.updateMatrixWorld(true);
        if (gait.alert) poser.feet(root, gait, dt);
        b.seen.push({ clip: gait.clip, active: gait.active, time: gait.time, share: gait.weight(), pace, facing, hips: bone("Hips"), left: bone("LeftToeBase"), right: bone("RightToeBase"), z: at.z, x: at.x });
      }
      return b;
    },
    end() { poser.restore(); mixer.stopAllAction(); mixer.uncacheRoot(scene); },
  };
  return b;
}
/** Metres a toe on the ground slides over the whole move, the most in one step, and the worst change of the pelvis' speed in one frame. */
function judge(seen) {
  let slide = 0, jump = 0, foot = 0, air = 0;
  for (let i = 1; i < seen.length; i++) {
    const a = seen[i - 1], c = seen[i];
    for (const side of ["left", "right"]) {
      const moved = Math.hypot(c[side].x - a[side].x, c[side].z - a[side].z);
      if (Math.max(a[side].y, c[side].y) < DOWN) slide += moved;
      foot = Math.max(foot, c[side].distanceTo(a[side]));
    }
    if (Math.min(c.left.y, c.right.y) > .12) air += dt;
    if (i > 1) jump = Math.max(jump, c.hips.clone().sub(a.hips).sub(a.hips.clone().sub(seen[i - 2].hips)).length());
  }
  return { slide, jump, foot, air };
}
/** A toe this low carries weight. */
const DOWN = .035;
export { body, judge, WALK, RUN, wrap };
const show = process.env.SHOW;
const cases = {
  walkStart: b => b.go(.3).go(1.6, 0), runStart: b => b.go(.3).go(1.4, 0, true),
  ...Object.fromEntries([0, .12, .24, .36, .48].flatMap(p => [
    ["walkStop" + p, b => b.go(2 + p, 0).go(1.8)], ["runStop" + p, b => b.go(1.6 + p, 0, true).go(1.8)],
    ["turn" + p, b => b.go(1.6 + p, 0, true).go(1.4, Math.PI - .2, true)], ["walkTurn" + p, b => b.go(2 + p, 0).go(1.8, -2.9)]])),
};
if (show) for (const armed of [false, true]) for (const gaited of [true, false]) for (const [name, run] of Object.entries(cases)) {
  const b = body({ armed });
  if (!gaited) b.gait.allowed = false;
  run(b);
  const used = [...new Set(b.seen.map(s => s.clip).filter(Boolean))].join("+");
  const from = name.startsWith("walkStart") || name.startsWith("runStart") ? 10 : Math.round((name.startsWith("run") || name.startsWith("turn") ? 1.6 : 2) * 60 + (+name.replace(/\D*/, "") || 0) * 60) - 2;
  const j = judge(b.seen.slice(from));
  console.log(armed ? "ak" : "  ", gaited ? "gait" : "old ", name.padEnd(12), "slide", j.slide.toFixed(2), "air", j.air.toFixed(2), "jump", (j.jump * 100).toFixed(1), "foot", (j.foot * 100).toFixed(0), "end", b.pace().toFixed(2), b.facing().toFixed(2), "dist", (b.at.z - (b.seen[from]?.z ?? 0)).toFixed(2), used);
  if (process.env.TRACE === name && gaited && !armed) for (const s of b.seen.slice(from).filter((_, i) => i % 3 === 0).slice(0, 34)) console.log(s.clip ?? "-", s.active ? "on " : "off", s.time.toFixed(2), "share", s.share.toFixed(2), "v", s.pace.toFixed(2), "yaw", s.facing.toFixed(2), "z", s.z.toFixed(2), "hip", s.hips.x.toFixed(2), s.hips.y.toFixed(2), (s.hips.z - s.z).toFixed(2), "L", ...s.left.toArray().map(v => v.toFixed(2)), "R", ...s.right.toArray().map(v => v.toFixed(2)));
  b.end();
}

const clipsOf = b => [...new Set(b.seen.map(s => s.clip).filter(Boolean))];
/** How far a toe strays while the recording is between these seconds. */
const strays = (b, clip, side, from, to) => {
  const held = b.seen.filter(s => s.clip === clip && s.active && s.share === 1 && s.time >= from && s.time <= to).map(s => s[side]);
  assert.ok(held.length > 3, `${clip}: the ${side} foot was not seen`);
  return Math.max(...held.map(p => Math.hypot(p.x - held[0].x, p.z - held[0].z)));
};
let runs = 0;
for (const armed of [false, true]) for (const phase of [0, .1, .2, .3, .4, .5, .6]) {
  const what = `${armed ? "rifle" : "empty hands"}, ${phase} s later`;
  // From standing to a walk and to a stop.
  let b = body({ armed }).go(.3).go(2 + phase, 0), z = b.at.z;
  assert.equal(clipsOf(b)[0], armed ? "armedStart" : "start");
  assert.ok(Math.abs(b.pace() - WALK) < .02, what + ": the walk has its pace");
  b.go(1.8);
  assert.match(clipsOf(b).at(-1), armed ? /^armedStop$/ : /^stop/, what);
  assert.ok(b.pace() < .01 && !b.gait.clip, what + ": stands in the end");
  assert.ok(b.at.z - z < 1.2, `${what}: ${(b.at.z - z).toFixed(2)} m to stop from a walk`);
  assert.ok(judge(b.seen).jump < .025, `${what}: the pelvis jumps ${judge(b.seen).jump.toFixed(3)} on a walk`);
  b.end();
  // From a run to a stop: both feet stand while the body still comes up over them.
  b = body({ armed }).go(.3).go(1.6 + phase, 0, true); z = b.at.z;
  assert.ok(Math.abs(b.pace() - RUN) < .05, what + ": the run has its pace");
  b.go(1.8);
  const stop = clipsOf(b).at(-1);
  assert.match(stop, armed ? /^runStop$/ : /^runStop/, what);
  assert.ok(b.at.z - z < 2.3, `${what}: ${(b.at.z - z).toFixed(2)} m to stop from a run`);
  const lead = stop === "runStop" ? "left" : "right", stray = strays(b, stop, lead, 1.02, 1.4);
  assert.ok(stray < .04, `${what}: the front foot slides ${stray.toFixed(3)}`);
  assert.ok(judge(b.seen).jump < .045, `${what}: the pelvis jumps ${judge(b.seen).jump.toFixed(3)} on a run stop`);
  b.end();
  // Straight back, to either side.
  for (const to of [2.9, -2.6]) {
    b = body({ armed }).go(.3).go(1.6 + phase, 0, true).go(1, to, true);
    const turn = to > 0 ? "turnLeft" : "turn";
    assert.equal(clipsOf(b).at(-1), turn, what);
    assert.ok(Math.abs(wrap(b.facing() - to)) < .03 && b.pace() > RUN - .1, what + ": runs where it was sent");
    const pivot = strays(b, turn, to > 0 ? "right" : "left", .24, .45);
    assert.ok(pivot < .12, `${what}: the pivot foot slides ${pivot.toFixed(3)}`);
    const jump = judge(b.seen).jump;
    assert.ok(jump < .05, `${what}: the pelvis jumps ${jump.toFixed(3)} on a turn`);
    b.end();
  }
  runs += 4;
}
// The next key counts at once.
let b = body().go(.3).go(1.8, 0, true).go(.2);
assert.equal(b.gait.active, true);
b.go(dt, 0, true);
assert.equal(b.gait.active, false, "a key ends the stop");
b.go(.35, 0, true);
assert.ok(b.pace() > RUN - .3, "and the run is back"); b.end();
// Steps to the side, a fight, a ledge or a jump leave it to the loops.
b = body(); b.gait.allowed = false;
assert.deepEqual(clipsOf(b.go(.3).go(1.5, 0, true).go(1)), []); b.end();
b = body({ clear: () => false }).go(.3).go(1.5, 0, true); const at = b.at.z; b.go(1);
assert.deepEqual(clipsOf(b), ["start"]); assert.ok(b.at.z - at < .5, "stops short of a ledge"); b.end();
b = body().go(.3).go(.1, 0); b.free = false; b.go(dt, 0);
assert.equal(b.gait.active, false, "a jump ends the start"); b.end();
// A climb takes the body over: nobody asks the gait any more.
b = body().go(.3).go(.1, 0); for (let i = 0; i < 12; i++) b.gait.show(dt);
assert.equal(b.gait.clip, undefined, "a climb is not covered"); b.end();
// A wall in the way of a stop.
b = body().go(.3).go(1.8, 0, true).go(.1); b.wall = true; b.go(.1);
assert.equal(b.gait.active, false, "does not run on the spot"); b.end();
console.log(`gait: ${runs} moves, feet stand, keys obeyed`);
