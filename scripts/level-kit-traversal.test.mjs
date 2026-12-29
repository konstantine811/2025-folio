// node_modules/.bin/esbuild scripts/level-kit-traversal.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
// The pilot over real Rapier blocks: which move is chosen, where the body ends,
// and what the pose does to the block on the way.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Group, Texture, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { MOVES, Traversal } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/traversal.ts";
import { traversalPoser } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/traversal-pose.tsx";
import { obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";
import { SCENERY_GROUPS, SCENERY_QUERY, groups } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";

globalThis.self ??= globalThis;
const warn = console.warn;
console.warn = (...a) => /Rapier|deprecated|FBXLoader|polygon|skinning/i.test(String(a[0])) || warn(...a);
await RAPIER.init();
const buffer = path => { const b = readFileSync("public" + path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
for (const name of ["skip-textures", "EXT_texture_webp", "KHR_texture_basisu"]) loader.register(() => ({ name, loadTexture: async () => new Texture() }));
const { scene } = await loader.parseAsync(buffer(obriiPilotRig.modelPath), "");
const poser = traversalPoser(scene, Object.values(MOVES).map(m => new FBXLoader().parse(buffer(m.url), "")));
const SUPPORT = obriiPilotRig.centre, dt = 1 / 60;
const at = (name, out = new Vector3()) => root.getObjectByName("mixamorig" + name).getWorldPosition(out);
const root = new Group();
root.add(scene);
root.scale.setScalar(obriiPilotRig.scale);

/** Run at blocks along +z from `gap` metres before the first face and press the jump key. */
function run(blocks, { gap, speed, sprint, yaw = 0, turn = 0, carrying = false }) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = dt;
  const box = ([x, y, z], [w, h, d], a = 0) => world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2)
    .setTranslation(x, y, z).setRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }).setCollisionGroups(SCENERY_GROUPS),
    world.createRigidBody(RAPIER.RigidBodyDesc.fixed()));
  for (const b of blocks) box([b.x ?? 0, (b.y ?? 0) + b.h / 2, b.z + b.d / 2], [b.w ?? 5, b.h, b.d], b.yaw ?? turn);
  if (!blocks.some(b => b.pit)) box([0, -.1, 0], [60, .2, 60]);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, SUPPORT, -gap).lockRotations().setGravityScale(3).setLinearDamping(1));
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(obriiPilotRig.capsuleHalfHeight, obriiPilotRig.capsuleRadius).setCollisionGroups(groups(0, [1, 2])), body);
  world.step();
  body.setTranslation({ x: 0, y: SUPPORT, z: -gap }, true);
  const move = new Traversal();
  root.position.set(0, 0, -gap);
  root.rotation.y = 0;
  root.updateMatrixWorld(true);
  move.takes = poser.takes;
  move.scale = poser.scale(root);
  const started = move.begin({ physics: { rapier: RAPIER, world }, filter: SCENERY_QUERY, body, at: body.translation(), support: SUPPORT }, { yaw, speed, sprint });
  if (!started) return { name: undefined };
  const { name } = move.plan, first = blocks[0];
  const out = { name, sunk: 0, palm: 9, second: 9, frames: 0, fastest: 0, seconds: 0, peak: 0, stretch: move.plan.stretch, runUp: move.plan.runUp, scale: move.scale * 100, gap: move.plan.gap, from: move.plan.from };
  const p = new Vector3(), palm = new Vector3();
  let before;
  while (move.plan && out.frames++ < 240) {
    if (move.active) {
      move.step(dt, speed);
      out.seconds += dt;
    }
    world.step();
    const b = body.translation();
    root.position.set(b.x, b.y - SUPPORT, b.z);
    root.rotation.y = move.plan?.obstacle.yaw ?? root.rotation.y;
    move.show(dt);
    if (!move.plan) break;
    root.updateMatrixWorld(true);
    poser.apply(root, move, carrying);
    root.updateMatrixWorld(true);
    if (move.active && move.weight() > .95) {
      at("Hips", p);
      out.peak = Math.max(out.peak, p.y);
      if (before) out.fastest = Math.max(out.fastest, p.distanceTo(before) / dt);
      before = p.clone();
      for (const joint of ["Hips", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase", "Head", "Neck", "Spine2", "LeftArm", "RightArm"]) {
        at(joint, p);
        for (const o of blocks) if (Math.abs(p.x - (o.x ?? 0)) < (o.w ?? 5) / 2 && p.z > o.z && p.z < o.z + o.d && !turn) {
          const deep = Math.min((o.y ?? 0) + o.h - p.y, p.z - o.z, o.z + o.d - p.z);
          // The chest and the shoulders have flesh around the joint.
          if (/Head|Neck|Spine|Arm/.test(joint)) out.chest = Math.min(out.chest ?? 9, p.y - (o.y ?? 0) - o.h);
          if (deep > out.sunk) Object.assign(out, { sunk: deep, joint, when: move.shown });
        }
      }
      for (const side of ["left", "right"]) if (move.palm(side, palm) > .98 && !(carrying && side === "right")) {
        palm.y = first.h + .07;
        const key = side === "left" ? "palm" : "second", off = at(side === "left" ? "LeftHand" : "RightHand", p).distanceTo(palm);
        if (out[key] === 9 || off > out[key]) Object.assign(out, { [key]: off, [key + "At"]: move.shown });
      }
    }
    poser.restore();
  }
  assert.equal(collider.collisionGroups() >>> 0, groups(0, [1, 2]) >>> 0, "the capsule is solid again");
  assert.equal(body.gravityScale(), 3);
  for (let i = 0; i < 20; i++) world.step();
  out.end = body.translation();
  return out;
}
const say = (label, r) => console.log("INFO", label.padEnd(34), r.name ?? "plain jump", r.name ? Object.entries(r).filter(([k]) => k !== "name").map(([k, v]) =>
  k + "=" + (typeof v === "number" ? v.toFixed(2) : v?.z !== undefined ? v.y.toFixed(2) + "/" + v.z.toFixed(2) : v)).join(" ") : "");
const SPRINT = { speed: 4.4, sprint: true }, WALK = { speed: 1.36, sprint: false }, STILL = { speed: 0, sprint: false };

const cases = [
  ["bar at a sprint", "hurdle", [{ z: 0, h: .5, d: .3 }], { gap: 1.4, ...SPRINT }],
  ["bar, early", "hurdle", [{ z: 0, h: .4, d: .6 }], { gap: 2.1, ...SPRINT }],
  ["thin wall at a sprint", "vault", [{ z: 0, h: 1, d: .2 }], { gap: 1.2, ...SPRINT }],
  ["thin wall, early", "vault", [{ z: 0, h: 1, d: .4 }], { gap: 2.1, ...SPRINT }],
  ["thin wall, close", "vault", [{ z: 0, h: 1, d: .4 }], { gap: .45, ...SPRINT }],
  ["thick wall", "vault", [{ z: 0, h: 1.2, d: 1.6 }], { gap: 1.3, ...SPRINT }],
  ["the wall of the picture", "vault", [{ z: 0, h: 1.25, d: 2 }], { gap: 1.3, ...SPRINT }],
  ["low wall", "vault", [{ z: 0, h: .7, d: .5 }], { gap: 1, ...WALK }],
  ["wall from a standstill", "vault", [{ z: 0, h: 1, d: .5 }], { gap: .5, ...STILL }],
  ["with a gun", "vault", [{ z: 0, h: 1, d: .5 }], { gap: 1.2, ...SPRINT, carrying: true }],
  ["platform at a sprint", "climb", [{ z: 0, h: 1.1, d: 5 }], { gap: 1.4, ...SPRINT }],
  ["platform on foot", "climb", [{ z: 0, h: .6, d: 3 }], { gap: .8, ...WALK }],
  ["high platform, still", "climb", [{ z: 0, h: 1.45, d: 3 }], { gap: .5, ...STILL }],
  ["bar on foot", undefined, [{ z: 0, h: .4, d: .3 }], { gap: .8, ...WALK }],
  ["high wall", undefined, [{ z: 0, h: 2.4, d: .4 }], { gap: 1, ...SPRINT }],
  ["second wall behind", undefined, [{ z: 0, h: 1, d: .4 }, { z: 1.3, h: 2.4, d: .4 }], { gap: 1, ...SPRINT }],
  ["block under a ceiling", undefined, [{ z: 0, h: 1.1, d: 4 }, { z: 0, y: 2, h: .3, d: 4 }], { gap: 1, ...SPRINT }],
  ["wall over a drop", undefined, [{ z: 0, h: 1, d: .4, pit: true }, { z: -5, y: -.2, h: .2, d: 5.4, pit: true }], { gap: 1, ...SPRINT }],
  ["along the wall", undefined, [{ z: 0, h: 1, d: .4 }], { gap: .5, ...SPRINT, yaw: 1.2 }],
  ["nothing ahead", undefined, [{ z: 9, h: 1, d: .4 }], { gap: 1, ...SPRINT }],
];
let failed = 0;
for (const [label, expected, blocks, how] of cases) {
  const r = run(blocks, how), o = blocks[0], bad = [];
  say(label, r);
  const check = (ok, what) => { if (!ok) bad.push(what); };
  check(r.name === expected, "expected " + expected);
  if (r.name && expected === r.name) {
    check(r.sunk < .08, `${r.joint} inside the block`);
    check((r.chest ?? 9) > .1, "chest in the block");
    check(r.fastest < 7.5, "too fast");
    if (r.name === "climb") check(Math.abs(r.end.y - SUPPORT - o.h) < .06 && r.end.z > o.z + .2, "not on top");
    else check(Math.abs(r.end.y - SUPPORT) < .06 && r.end.z > o.z + o.d + .25, "not behind it");
    if (r.name === "vault" || (r.name === "climb" && o.h > .8)) check(r.palm < .05, "left palm off the top");
    if (r.second !== 9) check(r.second < .06, "right palm off the top");
  }
  if (bad.length) { failed++; console.log("FAIL", label, bad.join(", ")); }
}
const slant = run([{ z: 0, h: 1, d: .5 }], { gap: 1.3, ...SPRINT, turn: .5 });
say("slanted wall", slant);
assert.ok(slant.palm < .06);
assert.equal(slant.name, "vault");
assert.ok(Math.abs(slant.end.x) > .3, "the way turns square to the face");
assert.equal(failed, 0);
console.log("PASS hurdle, vault and climb");
