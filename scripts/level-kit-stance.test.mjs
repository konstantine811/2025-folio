// node_modules/.bin/esbuild scripts/level-kit-stance.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
// The pilot on a knee and on the ground: heights, room overhead, the shape that
// casts see, and what the recordings do to the body.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Group, Quaternion, Texture, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { KNEEL, PRONE, STAND, Stance } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/stance/stance.ts";
import { buildStancePose, STANCE_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/stance/stance-pose.ts";
import { leanToReload, proneReload } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/stance/prone-reload.ts";
import { buildRig, NAMES, sampleRifle } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-animation.ts";
import { solveRifleGrip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-ik.ts";
import { RELOAD, RIFLE, RIFLE_CLIPS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-config.ts";
import { fallClips, FALL_URLS, playerFall } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/player-fall.ts";
import { obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";
import { SCENERY_GROUPS, SCENERY_QUERY, groups } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";

globalThis.self ??= globalThis;
const warn = console.warn;
console.warn = (...a) => /Rapier|deprecated|FBXLoader|polygon|skinning/i.test(String(a[0])) || warn(...a);
await RAPIER.init();
const dt = 1 / 60, SUPPORT = obriiPilotRig.centre;

/** A flat floor, and a roof `clear` metres above it. */
function room(clear) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const box = (y, h, d) => world.createCollider(RAPIER.ColliderDesc.cuboid(3, h / 2, d / 2).setTranslation(0, y, 0).setCollisionGroups(SCENERY_GROUPS));
  box(-.1, .2, 20);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, SUPPORT, 0).lockRotations());
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(obriiPilotRig.capsuleHalfHeight, obriiPilotRig.capsuleRadius).setCollisionGroups(groups(0, [1, 2])), body);
  const stance = new Stance();
  stance.ready = true;
  world.step();
  const go = seconds => { for (let t = 0; t < seconds; t += dt) {
    stance.step(dt, { physics: { world, rapier: RAPIER }, filter: SCENERY_QUERY, body, support: SUPPORT, yaw: 0, grounded: true });
    world.propagateModifiedBodyPositionsToColliders();
  } };
  const roof = () => { box(clear + .15, .3, 8); world.step(); body.setTranslation({ x: 0, y: SUPPORT, z: 0 }, true); body.setLinvel({ x: 0, y: 0, z: 0 }, true); };
  const top = () => { let y = 3; const hit = world.castRay(new RAPIER.Ray({ x: 0, y, z: 0 }, { x: 0, y: -1, z: 0 }), 5, true, undefined, undefined, undefined, undefined, c => c.handle === collider.handle); return y - hit.timeOfImpact; };
  return { world, body, collider, stance, go, roof, top };
}

{
  const r = room(1.45), mass = r.collider.mass(), tall = r.top();
  r.stance.toggle(KNEEL); r.go(1);
  assert.equal(r.stance.at, KNEEL);
  r.world.step();
  assert.ok(r.top() < 1.35 && r.top() > 1.1, "kneeling top " + r.top());
  assert.ok(Math.abs(r.collider.shape.halfHeight - r.collider.halfHeight()) < 1e-4, "casts see the lowered capsule");
  assert.ok(Math.abs(r.collider.mass() - mass) < 1e-3, "the weight stays");
  r.roof();
  r.stance.toggle(KNEEL); r.go(1);
  assert.equal(r.stance.at, KNEEL, "no standing up into a roof");
  r.body.setTranslation({ x: 0, y: SUPPORT, z: 6 }, true); r.world.step(); r.go(1);
  assert.equal(r.stance.at, STAND, "stands up by itself once out");
  r.world.step();
  r.body.setTranslation({ x: 0, y: SUPPORT, z: 0 }, true);
  assert.ok(Math.abs(r.collider.halfHeight() - obriiPilotRig.capsuleHalfHeight) < 1e-4 && tall > 1.6);
}
{
  const r = room(.85);
  r.stance.toggle(PRONE); r.go(2.5); r.world.step();
  assert.equal(r.stance.at, PRONE);
  assert.ok(r.top() < .7, "lying top " + r.top());
  r.roof();
  r.stance.up(); r.go(2);
  assert.equal(r.stance.at, PRONE, "no kneeling under .85 m");
  assert.ok(r.stance.brace < .5 && r.stance.pace(4) < 1);
  assert.ok(r.stance.pace(4, true) < r.stance.pace(4), "backwards is slower");
  r.stance.planted = true;
  assert.equal(r.stance.pace(4), 0, "aiming on the ground stays put");
}

const buffer = path => { const b = readFileSync("public" + decodeURI(path)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
for (const name of ["skip-textures", "EXT_texture_webp", "KHR_texture_basisu"]) loader.register(() => ({ name, loadTexture: async () => new Texture() }));
const { scene } = await loader.parseAsync(buffer(obriiPilotRig.modelPath), "");
const fbx = url => new FBXLoader().parse(buffer(url), "");
const root = new Group();
root.add(scene); root.scale.setScalar(obriiPilotRig.scale); root.updateMatrixWorld(true);
const rest = []; root.traverse(o => rest.push([o, o.position.clone(), o.quaternion.clone()]));
const upright = () => { for (const [o, p, q] of rest) if (o !== root) { o.position.copy(p); o.quaternion.copy(q); } root.updateMatrixWorld(true); };
const y = name => root.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3()).y;
const JOINTS = ["Hips", "Head", "LeftHand", "RightHand", "LeftFoot", "RightFoot", "LeftLeg", "RightLeg"];
const stance = new Stance();
const pose = buildStancePose(root, STANCE_URLS.map(fbx), stance);
const settle = (at, seconds = 1.5) => { stance.at = stance.want = at; for (let t = 0; t < seconds; t += dt) { upright(); pose.update(dt, { aiming: false, firing: false, armed: 1 }); root.traverse(o => { if (o.isBone) pose.bone(o, 1); }); pose.pelvis(); root.updateMatrixWorld(true); } };
{
  // Empty hands lie on the ground; a torch stays in the right fist, a rifle in both.
  const z = name => root.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3()).z;
  const lie = (armed, torch, seconds = 1.5, speed = 0) => {
    stance.at = stance.want = PRONE; stance.torch = torch;
    const seen = [];
    root.position.z = 0;
    for (let t = 0; t < seconds; t += dt) {
      upright(); root.position.z += speed * dt; root.updateMatrixWorld(true);
      pose.update(dt, { aiming: false, firing: false, armed });
      root.traverse(o => { if (o.isBone) pose.bone(o, armed); }); pose.pelvis(); root.updateMatrixWorld(true);
      if (t > .6) seen.push(Object.fromEntries(["Hips", "LeftHand", "RightHand", "LeftForeArm", "RightForeArm", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot"].map(j => [j, { y: y(j), z: z(j) }])));
    }
    root.position.z = 0; stance.torch = false;
    return seen;
  };
  const empty = lie(0, false).pop(), torch = lie(0, true).pop(), rifle = lie(1, false).pop();
  if (process.env.INFO) console.log({ empty, torch, rifle });
  for (const side of ["Left", "Right"]) {
    assert.ok(empty[side + "Hand"].y < .09 && empty[side + "Hand"].y > .02, `${side} palm at ${empty[side + "Hand"].y}`);
    assert.ok(empty[side + "ForeArm"].y < .13 && empty[side + "ForeArm"].y > .02, `${side} elbow at ${empty[side + "ForeArm"].y}`);
  }
  assert.ok(torch.LeftHand.y < .09 && Math.abs(torch.RightHand.y - rifle.RightHand.y) < .01);
  assert.ok(rifle.LeftHand.y > .14, "the rifle keeps both hands up");
  // Feet first: the own recording, whose planted knee stays where it is on the ground.
  const back = lie(0, false, 4, -.5);
  assert.ok(pose.state.back > .99 && pose.state.crawl > .95);
  // Low Crawl lifts the hips to .4 m; this one keeps them down.
  assert.ok(Math.max(...back.map(f => f.Hips.y)) < .33, "hips " + Math.max(...back.map(f => f.Hips.y)));
  for (const side of ["Left", "Right"]) {
    const palm = back.map(f => f[side + "Hand"].y), elbow = back.map(f => f[side + "ForeArm"].y);
    if (process.env.INFO) console.log(side, "palm", Math.min(...palm).toFixed(3), Math.max(...palm).toFixed(3), "elbow", Math.min(...elbow).toFixed(3), Math.max(...elbow).toFixed(3));
    assert.ok(Math.min(...palm) > .02 && Math.min(...palm) < .08 && Math.max(...palm) < .16 && Math.min(...elbow) > .02, side + " arm leaves the ground");
  }
  // The right hand drags the rifle, the left one walks on the ground.
  assert.ok(Math.min(...lie(1, false, 4, -.5).map(f => f.LeftHand.y)) < .08);
  let slow = 0, frames = 0;
  for (let i = 1; i < back.length; i++) {
    frames++;
    if (["LeftHand", "RightHand", "LeftForeArm", "RightForeArm", "LeftLeg", "RightLeg"].some(j => back[i][j].y < .13 && Math.abs(back[i][j].z - back[i - 1][j].z) / dt < .2)) slow++;
  }
  if (process.env.INFO) console.log("held by something still", (slow / frames).toFixed(2));
  assert.ok(slow / frames > .85, `slides ${1 - slow / frames} of the time`);
  upright();
}
{
  // A lying body changes the magazine: no joint goes into the ground, the hand does not
  // jump or fold over, and it really reaches the belt.
  const rig = buildRig(root, Object.values(RIFLE_CLIPS).map(fbx)), { grip } = rig;
  const hold = { square: 1, drag: 0, barrel: new Quaternion(), floor: 0, ground: 0, change: proneReload() };
  const at = bone => bone.getWorldPosition(new Vector3());
  stance.at = stance.want = PRONE; stance.reset(); stance.at = stance.want = PRONE;
  for (let t = 0; t < 2; t += dt) { upright(); pose.update(dt, { aiming: false, firing: false, armed: 1 }); }
  const step = dt / RIFLE.reloadSeconds;
  let before, elbowBefore, fast = 0, sharp = 0, share = 0, belt = 9, far = 0, raised = 0, flat;
  const lowest = {};
  for (let phase = 0; phase < 1.1; phase += step) {
    upright();
    share += ((phase < 1 ? 1 : 0) - share) * (1 - Math.exp(-(phase < 1 ? 10 : 6) * dt));
    pose.update(dt, { aiming: false, firing: false, armed: 1 });
    sampleRifle(rig, { weights: NAMES.map(n => +(n === "idle")), times: NAMES.map(() => 0), armed: 1, fire: 0, reload: share, reloadTime: Math.min(phase, .999) * rig.clips[NAMES.indexOf("reload")].duration }, 0, false, pose);
    root.updateMatrixWorld(true);
    grip.lying = pose.state.lying;
    leanToReload(root, grip, grip.head, 0, pose.state.lying, share, Math.min(phase, 1), hold.change);
    solveRifleGrip(root, grip, null, 0, 1, share, Math.min(phase, 1), false, false, hold);
    root.updateMatrixWorld(true);
    const hand = at(grip.left.hand), elbow = at(grip.left.fore), shoulder = at(grip.left.arm);
    flat ??= shoulder.y;
    raised = Math.max(raised, shoulder.y - flat);
    if (before) fast = Math.max(fast, hand.distanceTo(before) / dt, elbow.distanceTo(elbowBefore) / dt);
    if (process.env.INFO === "2" && Math.round(phase / step) % 3 === 0) console.log(phase.toFixed(2), "hand", ...hand.toArray().map(n => n.toFixed(2)), "elbow", ...elbow.toArray().map(n => n.toFixed(2)), "v", before && (hand.distanceTo(before) / dt).toFixed(1), elbowBefore && (elbow.distanceTo(elbowBefore) / dt).toFixed(1));
    before = hand; elbowBefore = elbow;
    const fingers = new Vector3(0, 1, 0).applyQuaternion(grip.left.hand.getWorldQuaternion(new Quaternion()));
    const bend = fingers.angleTo(hand.clone().sub(elbow)) * 180 / Math.PI;
    if (bend > sharp) { sharp = bend; far = phase; }
    if (Math.abs(phase - RELOAD.pocket) < step) belt = hand.distanceTo(at(grip.hips));
    for (const [name, bone] of Object.entries({ hand: grip.left.hand, elbow: grip.left.fore, right: grip.right.hand, rightElbow: grip.right.fore, head: grip.head })) {
      const y = at(bone).y;
      if (!(y > lowest[name]?.[0])) lowest[name] = [y, +phase.toFixed(2)];
    }
  }
  if (process.env.INFO) console.log("prone reload", { fast, sharp, far, belt, raised, lowest });
  for (const [name, [y, when]] of Object.entries(lowest)) assert.ok(y > .02, `${name} at ${y} in phase ${when}`);
  assert.ok(raised > .03, "the shoulder comes off the ground");
  assert.ok(belt < .33, "misses the pouch by " + belt);
  assert.ok(sharp < 95 && fast < 7, `wrist bends ${sharp} at ${far}, moves ${fast} m/s`);
  upright();
}
const fall = playerFall(fallClips(scene, FALL_URLS.map(fbx)));
const standing = y("Head");
let standingLow = 0;
for (const [at, head, hips] of [[STAND, [1.3, 1.8], [.8, 1.1]], [KNEEL, [.75, 1.3], [.25, .75]], [PRONE, [.1, .6], [.05, .35]]]) {
  settle(at);
  assert.ok(y("Head") > head[0] && y("Head") < head[1], `head at ${at}: ${y("Head")}`);
  assert.ok(y("Hips") > hips[0] && y("Hips") < hips[1], `hips at ${at}: ${y("Hips")}`);
  for (const j of JOINTS) assert.ok(y(j) > -.05, `${j} under the ground at ${at}: ${y(j)}`);
  // A shot body goes down from where it is: it never stands up to fall.
  let high = 0, low = 1, lowest;
  const start = y("Head"), before = root.getObjectByName("mixamorigHips").getWorldPosition(new Vector3());
  let jump = 0;
  for (let t = 0; t < 2.6; t += dt) {
    fall.restore(); fall.apply(root, new Vector3(0, 0, -1), t, at); root.updateMatrixWorld(true);
    const now = root.getObjectByName("mixamorigHips").getWorldPosition(new Vector3());
    jump = Math.max(jump, now.distanceTo(before)); before.copy(now);
    high = Math.max(high, y("Head")); for (const j of JOINTS) if (y(j) < low) { low = y(j); lowest = j + ' ' + t.toFixed(2); }
  }
  console.log({ at, start: +start.toFixed(2), high: +high.toFixed(2), end: +y("Head").toFixed(2), low: +low.toFixed(2), lowest, jump: +jump.toFixed(3) });
  if (at === STAND) standingLow = low;
  assert.ok(high < start + .2, `rises to ${high} before falling from ${start}`);
  assert.ok(y("Head") < .4 && jump < .12, `ends at ${y("Head")}, jumps ${jump}`);
  assert.ok(low > Math.min(-.12, standingLow - .03), `${lowest} sinks to ${low}`);
  fall.reset();
}
console.log("standing head", standing.toFixed(2), "stance: ok");
