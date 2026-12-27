import { clipPlayer, takeBuild, zombieClip } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/zombie-takes.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { HitReaction } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/hit-reaction.ts";
import { EnemyLife } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-actor.ts";
import { EnemyBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-brain.ts";
import { StalkerBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-brain.ts";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { EnemyInjury } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-injury.ts";
import { INJURY_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/injured-motion.ts";
import { RISE_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/knockdown.ts";
import { BodySurface } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/body-surface.ts";
import { hpAfterHit } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { hitTarget, registerTarget } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-targets.ts";
import { groundSawTarget, sawContact } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/saw-contact.ts";
import { Group, Quaternion, Vector3 } from "three";
import { EnemyRemains } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-remains.ts";
import { EnemyFall } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-fall.ts";
import { RagdollContact } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/ragdoll-contact.ts";
import { WEAPONS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/weapons.ts";
import { RIFLE_POINTS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-config.ts";

// Compare bursts that differ by exactly one round. Looking only at the
// total displacement would also pass if the first hit masked all the rest.
export function checkGunBurst(model, kind, interval = 1 / WEAPONS.machineGun.fireRate) {
  const at = name => model.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3());
  const handSpan = () => at("LeftHand").distanceTo(at("RightHand"));
  const dir = new Vector3(0, 0, -1);
  const rest = at("Head"), foot = at("LeftFoot"), grip = handSpan();
  for (const fps of [30, 60, 120]) {
    const sample = Math.round(0.035 * fps);
    let previous;
    for (let count = 1; count <= 12; count++) {
      const recoil = new HitReaction();
      let shot = 0;
      for (let frame = 0; frame <= Math.round(count * interval * fps) + sample; frame++) {
        if (shot < count && frame === Math.round(shot * interval * fps)) {
          recoil.start(dir, false, false, kind === "stalker", "mixamorigSpine2");
          assert.ok(Math.abs(recoil.age - frame / fps) < 1e-6, "a burst must not rewind the clip");
          shot++;
        }
        recoil.apply(model, 1 / fps);
        if (frame === Math.round((count - 1) * interval * fps) + sample && previous) {
          const difference = at("Head").sub(previous).projectOnPlane(dir).length();
          assert.ok(difference > 0.012, kind + " round " + count + " masked at " + fps + " fps: " + difference);
          assert.ok(Math.abs(handSpan() - grip) < 1e-5 && at("LeftFoot").distanceTo(foot) < 1e-5);
        }
        if (frame === Math.round(count * interval * fps) + sample) previous = at("Head");
        recoil.restore();
      }
      for (let i = 0; i < 10; i++) {
        recoil.apply(model, 0.1);
        recoil.restore();
      }
      assert.equal(recoil.age, Infinity);
      assert.ok(at("Head").distanceTo(rest) < 1e-5);
    }
  }
  console.log("PASS", kind, "12 individual impacts and recovery at 30, 60 and 120 fps");
}

/** The recordings turn whole limbs. Whatever the bone axes, pelvis, chest, thighs and head keep facing ahead together. */
function checkBones(model, kind) {
  let skin;
  model.traverse(node => { if (!skin && node.isSkinnedMesh && node.skeleton.bones.some(b => b.name === "mixamorigHips")) skin = node; });
  const { bones, boneInverses } = skin.skeleton, own = bones.map(b => [b, b.quaternion.clone(), b.position.clone()]);
  const show = clipPlayer(model, zombieClip(model, "idle", "idle", takeBuild(model)));
  const inverse = model.getWorldQuaternion(new Quaternion()).invert(), unbind = skin.bindMatrix.clone().invert();
  for (const t of [0, 1.5, 3]) {
    show(t);
    model.updateMatrixWorld(true);
    for (const name of ["Hips", "Spine2", "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg", "Head"]) {
      const i = bones.findIndex(b => b.name === "mixamorig" + name), p = new Vector3(), s = new Vector3(), rest = new Quaternion();
      boneInverses[i].clone().invert().premultiply(unbind).decompose(p, rest, s);
      const ahead = new Vector3(0, 0, 1).applyQuaternion(rest.invert()).applyQuaternion(bones[i].getWorldQuaternion(new Quaternion())).applyQuaternion(inverse);
      ahead.y = 0;
      assert.ok(ahead.normalize().z > 0.6, `${kind} ${name} twisted ${ahead.z.toFixed(2)} at ${t}`);
    }
  }
  for (const [bone, turn, place] of own) { bone.quaternion.copy(turn); bone.position.copy(place); }
  model.updateMatrixWorld(true);
}

/** A cut or a burst throws the whole body back in real steps. One round does not. */
function checkStagger(model, kind) {
  checkBones(model, kind);
  const at = name => model.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3());
  const home = model.position.clone(), head = at("Head"), low = Math.min(at("LeftFoot").y, at("RightFoot").y);
  const dir = new Vector3(0, 0, -1), dt = 1 / 60;
  const terrain = { advance: (brain, x, z, next) => { next.copy(brain.position).add(new Vector3(x, 0, z)); return true; } };
  function play(seconds, hits) {
    const life = new EnemyLife({ enemyHealth: 100 }, kind);
    life.fire.prepare(model);
    let interrupted = 0;
    const brain = { yaw: 0, position: home.clone(), motion: "", interruptClaw: () => interrupted++ };
    const injury = { missing: new Set(), canKick: () => true };
    const heads = [], lean = [];
    let slide = 0, feet, floored = 0;
    for (let i = 0; i < seconds * 60; i++) {
      life.restore();
      life.relax(dt);
      model.position.copy(brain.position);
      model.updateWorldMatrix(true, true);
      const hit = hits(i);
      if (hit) life.reel(brain, model, injury, { dir, point: new Vector3(), normal: dir, ...hit }, true);
      if (life.stagger.active) {
        life.stagger.advance(dt, brain, terrain);
        // From here on the ragdoll has it.
        if (life.fire.falling && life.fire.toppled) { floored = i / 60; break; }
        model.position.copy(brain.position);
        life.stagger.beat(dt);
        life.stagger.apply(model);
      }
      const now = [at("LeftFoot"), at("RightFoot")];
      // A toe may dip while the reel starts over under steady fire.
      assert.ok(now.every(f => f.y > low - (life.fire.falling ? 0.25 : life.fire.active ? 0.1 : 0.06)), kind + " foot in the floor");
      if (feet) slide = Math.max(slide, Math.min(...now.map((f, n) => f.distanceTo(feet[n]))));
      feet = now;
      heads.push(at("Head"));
      lean.push(at("Head").sub(head).sub(brain.position).add(home));
    }
    life.drop();
    const back = home.z - brain.position.z;
    model.position.copy(home);
    model.updateWorldMatrix(true, true);
    assert.ok(at("Head").distanceTo(head) < 1e-4, kind + " recovers");
    return { interrupted, heads, lean, slide, back, floored };
  }
  { // At a run two rounds are enough and the feet slide on. In a leap the brain keeps flying it.
    const life = new EnemyLife({ enemyHealth: 100 }, kind), injury = { missing: new Set(), canKick: b => !b.aloft };
    life.fire.prepare(model);
    const brain = { yaw: 0, position: home.clone(), motion: "Sprint", aloft: false, interruptClaw() { this.motion = "Idle"; } };
    const round = () => life.reel(brain, model, injury, { dir, point: new Vector3(), normal: dir }, true, new Vector3(0, 0, 8));
    round(); round();
    assert.ok(life.fire.active && brain.motion === "Idle", kind + " thrown out of its run");
    life.stagger.advance(dt, brain, terrain);
    assert.ok(brain.position.z > home.z + 0.05, kind + " slides on");
    for (let i = 0; i < 180; i++) { life.relax(dt); if (life.stagger.active) life.stagger.advance(dt, brain, terrain); }
    assert.ok(!life.stagger.active);
    Object.assign(brain, { motion: "Pounce", aloft: true });
    round(); round();
    assert.ok(life.tumble(brain, dt) && brain.motion === "Pounce", kind + " thrown in the air");
    brain.aloft = false;
    assert.ok(!life.tumble(brain, dt) && brain.motion === "Idle" && life.fire.active, kind + " reels on after the landing");
    life.drop();
  }
  const cuts = [1, -1].map(side => play(1.6, i => i === 0 && { blade: { side, force: 1, stop: 0.1 } }));
  for (const cut of cuts) {
    assert.equal(cut.interrupted, 1);
    assert.ok(cut.back > 0.3, kind + " stepped back " + cut.back);
    assert.ok(Math.min(...cut.lean.map(l => l.z)) < -0.12, kind + " thrown along the cut");
    // It snaps within 0.05 s, then all but hangs until the blade lets go.
    const snap = cut.heads[2].distanceTo(head), creep = cut.heads[5].distanceTo(cut.heads[2]);
    assert.ok(snap > 0.08 && creep < snap * 0.45, `${kind} frozen on contact ${snap} ${creep}`);
    assert.ok(cut.slide < 0.03, kind + " both feet slide " + cut.slide);
  }
  assert.ok(cuts[0].lean[8].x * cuts[1].lean[8].x < 0, kind + " mirrored by the side of the cut");
  const damage = WEAPONS.machineGun.damage, every = Math.round(60 / WEAPONS.machineGun.fireRate);
  assert.equal(play(0.5, i => i === 0 && { damage }).interrupted, 0);
  const burst = play(4, i => i < 180 && i % every === 0 && { damage });
  // The third round of a burst takes the body off its feet, within a second or so.
  assert.ok(burst.interrupted === 1 && burst.floored > 0.3 && burst.floored < 1.5 && burst.back > 0.2, `${kind} burst ${burst.interrupted} ${burst.back} ${burst.floored}`);
  const rifle = play(3, i => [0, 8, 16].includes(i) && {});
  assert.ok(rifle.floored > 0.3 && rifle.floored < 1.5, `${kind} three rounds of the AK ${rifle.floored}`);
  // Two rounds, single shots and flames leave it standing.
  assert.equal(play(3, i => [0, 8].includes(i) && {}).floored, 0);
  assert.equal(play(4, i => i % 50 === 0 && {}).floored, 0);
  assert.equal(play(3, i => i % 6 === 0 && { damage: WEAPONS.flamethrower.damage }).floored, 0);
  assert.ok(Math.max(...burst.lean.map(l => l.length())) > 0.15, kind + " burst visible");
  console.log("PASS", kind, "stagger", { cut: +cuts[0].back.toFixed(2), burst: +burst.back.toFixed(2), floored: +burst.floored.toFixed(2), slide: +burst.slide.toFixed(3) });
}

function checkReactions(model, kind) {
  checkStagger(model, kind);
  checkGunBurst(model, kind);
  const at = name => model.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3());
  const head = at("Head"), foot = at("LeftFoot"), right = at("RightFoot"), hips = at("Hips");
  const grip = () => at("LeftHand").distanceTo(at("RightHand"));
  const separation = grip();
  const reaction = new HitReaction();
  function wound(bone) {
    const response = new HitReaction();
    const dir = model.getWorldDirection(new Vector3()).negate();
    response.start(dir, false, bone === "Head", kind === "stalker", "mixamorig"+bone);
    response.apply(model,.09);
    const sample = {
      drop: hips.y-at("Hips").y,
      shoulders: at("LeftArm").sub(at("RightArm")).dot(dir),
      neck: model.getObjectByName("mixamorigNeck").quaternion.clone(),
    };
    assert.ok(Math.abs(grip()-separation)<1e-5);
    assert.ok(at("LeftFoot").distanceTo(foot)<1e-5 && at("RightFoot").distanceTo(right)<1e-5);
    response.reset();
    return sample;
  }
  const torso=wound("Spine2"), leg=wound("LeftLeg"), skull=wound("Head");
  assert.ok(leg.drop>torso.drop+.065,kind+" catches weight at the knees");
  assert.ok(skull.neck.angleTo(torso.neck)>.09,kind+" distinct response to a head hit");
  assert.ok(wound("LeftArm").shoulders>wound("RightArm").shoulders+.045,kind+" struck shoulder yields first");
  for (const [dir, moving, clip] of [
    [new Vector3(0, 0, -1), false, "front"],
    [new Vector3(0, 0, 1), false, "back"],
    [new Vector3(1, 0, 0), true, "walk"],
  ]) {
    const creature = kind === "stalker";
    reaction.start(dir, moving, false, creature, "mixamorigLeftArm");
    let distance = 0, readableFrames = 0;
    for (let frame = 0; frame < 60; frame++) {
      if (frame === 4) reaction.start(dir, moving, false, creature);
      reaction.apply(model, 1 / 60);
      assert.equal(reaction.clip, creature ? "creature" : clip);
      const displacement = at("Head").sub(head);
      distance = Math.max(distance, displacement.dot(dir));
      // Looking down the shot line, pure depth motion barely changes the silhouette.
      if (displacement.projectOnPlane(dir).length() >= 0.07) readableFrames++;
      assert.ok(at("LeftFoot").distanceTo(foot) < 1e-5);
      assert.ok(at("RightFoot").distanceTo(right) < 1e-5);
      if (frame === 11) assert.ok(hips.y - at("Hips").y > (moving ? 0.04 : 0.09));
      assert.ok(Math.abs(grip() - separation) < 1e-5);
      reaction.restore();
      assert.ok(at("Head").distanceTo(head) < 1e-5);
    }
    assert.ok(readableFrames >= 8, kind + " " + clip + " visible frames " + readableFrames);
    assert.ok(distance > .025, kind + " " + clip + " recoil " + distance);
    assert.equal(reaction.age, Infinity);
  }
  const shot = new Vector3(0, 0, -1);
  reaction.start(shot, false, false);
  for (let i = 0; i < 16; i++) {
    reaction.restore();
    reaction.apply(model, 1 / 60);
  }
  const compressed = at("Hips");
  reaction.restore();
  reaction.start(shot, false, false);
  reaction.apply(model, 1 / 60);
  assert.ok(at("Hips").distanceTo(compressed) < 0.01, "no snap between bursts");
  reaction.reset();
  assert.ok(at("Hips").distanceTo(hips) < 1e-5);
  console.log("PASS", kind, "directional recoil, stance, feet, grip and recovery");
}

// Use the real rig for each enemy. Heights here measure the joints, not
// the surface of the skin, so a grounded skull still needs its radius.
export function checkEnemyFall(rapier, kind, make) {
  const results = [];
  for (const [slope, side, ledge] of [[0, -1, false], [0.36, 1, false], [-0.36, -1, false], [0, 1, true]]) {
    const world = new rapier.World({ x: 0, y: -9.81, z: 0 });
    world.numSolverIterations = 8;
    const y = ledge ? -3 : 0;
    const n = new Vector3(0, 1, -slope).normalize();
    const floor = rapier.ColliderDesc.cuboid(30, 0.1, 30)
      .setTranslation(0, y - n.y * 0.1, -n.z * 0.1)
      .setRotation(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), n));
    world.createCollider(floor.setCollisionGroups(0x00020007));
    if (ledge) world.createCollider(rapier.ColliderDesc.cuboid(3, 0.1, 2).setTranslation(0, -0.1, 1.8));
    world.step();
    const { model, releaseRifle, dispose } = make();
    if (!slope && !ledge) checkReactions(model, kind);
    const parent = new Group();
    parent.position.set(1, ledge ? 1.8 : 0, 0);
    parent.add(model);
    model.rotation.y = 0.18;
    parent.updateMatrixWorld(true);
    const p = name => model.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3());
    const height = v => v.dot(n) - y;
    const rifle = releaseRifle?.();
    const dir = new Vector3(0.34 * side, -0.08, -1).normalize();
    const velocity = new Vector3(0, 0, ledge ? -5 : 0);
    const start = p("Head");
    const fall = new EnemyFall({ world, rapier }, {
      model, kind, rifle, point: p(slope > 0 ? "Head" : "Spine2"), dir, velocity, bias: side * 0.47,
    });
    const label = kind + " slope " + slope + (ledge ? " ledge" : "");
    assert.ok(start.distanceTo(p("Head")) < 1e-4, "no jump to another clip");
    assert.ok(world.bodies.len() > 0 && world.impulseJoints.len() > 0);
    let down = false;
    for (let frame = 0; frame < 240 && !fall.settled(); frame++) {
      world.step();
      fall.update(1 / 60);
      if (frame === 5) {
        const movement = p("Head").sub(start);
        assert.ok(movement.dot(dir) > 0.015, label + " immediate recoil");
        results.push(movement.x);
      }
      if (frame < 75 && height(p("Spine1")) < 0.55) down = true;
    }
    assert.ok(down, label + " falls promptly");
    assert.ok(fall.settled() && model.visible, label + " comes to rest");
    assert.ok(height(p("Hips")) < 0.56 && height(p("Hips")) > 0, label + " hips");
    assert.ok(height(p("Head")) < 0.58 && height(p("Head")) > 0, label + " head");
    assert.ok(Math.min(height(p("LeftHand")), height(p("RightHand"))) < 0.33, label + " wrists");
    if (rifle) {
      assert.equal(rifle.parent, model);
      assert.ok(height(rifle.localToWorld(RIFLE_POINTS.muzzle.clone())) < 0.45, label + " dropped rifle");
      assert.equal(model.userData.camExcludeCollision, true, "fallen guards stay out of camera raycasts");
      model.updateWorldMatrix(true, true);
      const mesh = model.getObjectByProperty("isSkinnedMesh", true);
      const bounds = mesh.boundingSphere.clone().applyMatrix4(mesh.matrixWorld);
      assert.ok(bounds.containsPoint(p("Head")), "culling bounds follow the body");
    }
    assert.equal(world.bodies.len(), 0);
    assert.equal(world.impulseJoints.len(), 0);
    assert.equal(world.colliders.len(), ledge ? 2 : 1);
    const final = p("Head");
    fall.update(1);
    assert.deepEqual(p("Head"), final);
    if (!ledge) checkContact(rapier, world, fall, p, rifle, slope, label);
    checkBreakup(fall, kind, p, rifle, label);
    fall.dispose();
    assert.equal(world.bodies.len(), 0);
    dispose?.();
    world.free();
  }
  checkSawFinish(rapier, kind, make);
  if (kind === "guard") checkRifleLedge(rapier, make);
  checkInterruptedFall(rapier, kind, make);
  assert.ok(Math.max(...results) - Math.min(...results) > 0.02, kind + " directional response");
  console.log("PASS", kind, "fall, contact, slopes, ledge, breakup, particles and cleanup");
}

function checkSawFinish(rapier, kind, make) {
  const world = new rapier.World({ x: 0, y: -9.81, z: 0 });
  world.numSolverIterations = 8;
  world.createCollider(rapier.ColliderDesc.cuboid(30, 0.1, 30).setTranslation(0, -0.1, 0).setCollisionGroups(0x00020007));
  world.step();
  const { model, releaseRifle, dispose } = make();
  const parent = new Group();
  parent.position.set(6, 0, 4);
  parent.add(model);
  model.rotation.y = 0.72;
  parent.updateMatrixWorld(true);
  const sources = INJURY_URLS.map(url => {
    const b = readFileSync("public" + decodeURI(url));
    return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), "");
  });
  const rises = RISE_URLS.map(url => {
    const b = readFileSync("public" + decodeURI(url));
    return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), "");
  });
  const surface = new BodySurface(model);
  const injury = new EnemyInjury({ world, rapier }, model, surface, sources, kind, rises);
  const hipsNode = model.getObjectByName("mixamorigHips"), hipsAt = hipsNode.position.clone();
  const pose = name => model.getObjectByName("mixamorig" + name);
  const at = name => pose(name).getWorldPosition(new Vector3());
  const indices = () => model.getObjectsByProperty("isSkinnedMesh", true)
    .reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count), 0);
  const count = indices();
  const dir = new Vector3(0, 0, -1);
  const p = parent.position.clone();
  const brain = { position: p, yaw: 0, eye: new Vector3(), lastKnown: new Vector3() };
  const target = p.clone().add(new Vector3(0, 1, 8));
  const terrain = { clear: () => true, ground: () => ({ y: 0 }),
    advance(b, x, z, out) { out.copy(b.position).add(new Vector3(x, 0, z)); return true; } };
  const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z));
  const collider = world.createCollider(rapier.ColliderDesc.capsule(0.75, 0.36).setTranslation(0, 1.11, 0), body);
  body.userData = { target: kind };
  world.step();
  const shove = kind === "guard" ? new EnemyBrain(p, 0, 0) : new StalkerBrain(p.clone(), 0, 0);
  const standing = at("Head").y, held = new Map();
  model.traverse(node => held.set(node, node.quaternion.clone()));
  for (const mode of ["flat", "wall", "ledge", "killed"]) {
    const stage = new rapier.World({ x: 0, y: -9.81, z: 0 });
    stage.numSolverIterations = 8;
    const ledge = mode === "ledge";
    const scenery = desc => stage.createCollider(desc.setCollisionGroups(0x00020007));
    scenery(rapier.ColliderDesc.cuboid(9, 0.1, 9).setTranslation(p.x, -0.1, p.z + (ledge ? 8.2 : 0)));
    if (ledge) scenery(rapier.ColliderDesc.cuboid(12, 0.1, 12).setTranslation(p.x, -2.1, p.z));
    if (mode === "wall") scenery(rapier.ColliderDesc.cuboid(5, 2, 0.08).setTranslation(p.x, 2, p.z - 1.2));
    stage.step();
    const thrown = new EnemyInjury({ world: stage, rapier }, model, surface, sources, kind, rises);
    const nav = enemyTerrain({ world: stage, rapier }, 0x00010002);
    shove.position.copy(p);
    shove.home?.copy(p);
    shove.yaw = 0;
    if ("motion" in shove) shove.motion = "Claw";
    assert.ok(thrown.canKick(shove));
    thrown.kick(shove, dir, new Vector3());
    assert.ok(!thrown.canKick(shove));
    if ("motion" in shove) assert.equal(shove.motion, "Idle");
    let air = 0, low = 9, deep = 9, fast = 0, seconds = 0, before = at("Head"), prone = false, worst;
    while (seconds < 8) {
      stage.step();
      if (!thrown.stepKick(1 / 60, shove, nav, body)) break;
      seconds += 1 / 60;
      const floor = seconds < 0.8 && ledge ? 0 : shove.position.y;
      air = Math.max(air, Math.min(at("LeftFoot").y, at("RightFoot").y));
      low = Math.min(low, at("Head").y - floor);
      for (const part of ["Head", "Hips", "LeftHand", "RightHand", "LeftFoot", "RightFoot"]) {
        const y = at(part).y - (ledge ? -2 : 0);
        if (y < deep) { deep = y; worst = part + " " + seconds.toFixed(2); }
      }
      if (process.env.DBG && mode === "flat" && thrown.knock.rising >= 0 && Math.round(seconds * 60) % 5 === 0) console.log("RISE", kind, thrown.knock.side, thrown.knock.rising.toFixed(2), ["Hips", "Head", "LeftHand", "RightHand", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot"].map(n => n + " " + at(n).y.toFixed(2)).join(" "));
      const head = at("Head");
      if (thrown.knock.rising > 0) fast = Math.max(fast, head.distanceTo(before) * 60);
      before = head;
      prone ||= !!thrown.proneTorso();
      if (mode === "killed" && seconds > 0.3) {
        const speed = thrown.release();
        assert.ok(speed.z < -2 && stage.bodies.len() === 0, "a death in the air keeps the flight");
        break;
      }
    }
    const moved = p.z - shove.position.z;
    if (process.env.LOG) console.log(kind, mode, JSON.stringify({ worst, moved, air, low, deep, fast, seconds, y: shove.position.y, head: at("Head").y - shove.position.y, standing }));
    if (mode !== "killed") {
      assert.ok(prone && low < (mode === "wall" ? 1.05 : 0.6), kind + " " + mode + " falls down " + low);
      assert.ok(mode === "wall" ? moved < 0.8 : moved > 1.7 && moved < 7, kind + " " + mode + " flight " + moved);
      assert.ok(air > (mode === "wall" ? 0.12 : 0.25), kind + " leaves the floor " + air);
      assert.ok(deep > -0.08, kind + " " + mode + " stays above the floor " + deep);
      assert.ok(Math.abs(shove.position.y - (ledge ? -2 : 0)) < 0.05, "stands where it landed");
      assert.ok(at("Head").y - shove.position.y > 0.75 * standing && seconds < 5.5, kind + " " + mode + " gets up " + seconds);
      assert.ok(fast < 9, kind + " rises without a jump " + fast);
      assert.ok(thrown.canKick(shove) && stage.bodies.len() === 0);
      // The pose that the enemy's own mixer left comes back exactly.
      for (const [node, pose] of held) assert.ok(node === model || node.quaternion.angleTo(pose) < 1e-3, `${kind} ${node.type} ${node.name} ${node.parent?.name} ${node.quaternion.angleTo(pose)}`);
    }
    thrown.release();
    for (const [node, pose] of held) node.quaternion.copy(pose);
    hipsNode.position.copy(hipsAt);
    model.position.setScalar(0);
    model.rotation.y = 0.72;
    parent.updateMatrixWorld(true);
    stage.free();
  }
  model.position.setScalar(0);
  parent.updateMatrixWorld(true);
  body.setNextKinematicTranslation(p);
  world.step();
  const release = registerTarget(kind, () => {}, { surface, feet: p, alive: () => true });
  const aim = at("RightLeg").lerp(at("RightFoot"), 0.45);
  const camera = aim.clone().add(new Vector3(0, 1.6, 4));
  const player = p.clone().add(new Vector3(0, 1, 1.2));
  const contact = sawContact(world, new rapier.Ray(player, dir), 0xffffffff, player,
    aim.clone().sub(camera).normalize(), camera);
  assert.ok(contact?.contact?.bone.name.includes("Right"), kind + " aimed at shin " + contact?.contact?.bone.name);
  const wall = world.createCollider(rapier.ColliderDesc.cuboid(1, 1.5, 0.04)
    .setTranslation(player.x, 1.5, player.z - 0.43));
  world.step();
  assert.equal(sawContact(world, new rapier.Ray(player, dir), 0xffffffff, player,
    aim.clone().sub(camera).normalize(), camera), undefined, "cover blocks aimed cuts");
  world.removeCollider(wall, true);
  release();
  assert.equal(injury.cut(brain, pose("Spine2"), dir, 45), 45);
  assert.equal(indices(), count);
  assert.equal(injury.cut(brain, pose("LeftHand"), dir, 45), 18);
  assert.deepEqual([...injury.missing], ["LeftArm"]);
  assert.equal(injury.cut(brain, pose("LeftForeArm"), dir, 45), 45);
  assert.equal(injury.group.children.length, 1);
  const first = indices();
  assert.ok(first < count && first > count * 0.4);
  let bites = 0;
  const step = () => {
    world.step();
    injury.update(1 / 60);
    if (injury.pursue(1 / 60, brain, terrain, target, body)) bites++;
    parent.position.copy(p);
    model.position.setScalar(0);
    parent.updateMatrixWorld(true);
  };
  for (let i = 0; i < 95; i++) step();
  assert.ok(at("Head").y > 1.1 && p.z > 4.5, "still upright and walking " + at("Head").toArray());
  assert.equal(injury.cut(brain, pose("RightLeg"), dir, 45), 18);
  assert.deepEqual([...injury.missing], ["LeftArm", "RightUpLeg"]);
  assert.ok(!injury.canKick(shove), "crawl gets a ground cut rather than a kick");
  assert.ok(indices() < first && injury.group.children.length === 2);
  const z = p.z;
  let anchored = 0, longest = 0;
  for (let i = 0; i < 215; i++) {
    const wrist = at("RightHand");
    step();
    if (i < 55) continue;
    anchored = wrist.distanceTo(at("RightHand")) < 0.002 ? anchored + 1 : 0;
    longest = Math.max(longest, anchored);
    assert.ok(Math.abs(at("LeftUpLeg").y - at("RightUpLeg").y) < 0.08, kind + " hips stay level");
    assert.ok(at("LeftLeg").y > 0.05 && at("Spine1").y < 0.4, kind + " low crawl, knee above ground");
  }
  assert.ok(longest >= 10, kind + " plants remaining hand while advancing " + longest);
  assert.ok(at("RightHand").y < 0.26 && at("LeftFoot").y < 0.24, "hand and remaining foot stay low");
  assert.ok(at("Head").y < 1 && at("Head").z > p.z + 0.25 && p.z > z + 0.2, "prone and crawling");
  assert.ok(collider.rotation().w < 0.8 && collider.translation().y < 0.6);
  // Aiming at the missing shin cannot strike its old hit surface.
  const hit = surface.locate(at("RightLeg"), dir);
  assert.ok(!hit || !/Right(UpLeg|Leg|Foot|Toe)/.test(hit.bone.name));
  for (const grade of [0.25, -0.25]) {
    const start = p.z;
    terrain.ground = (_, z) => ({ y: grade * (z - start) });
    terrain.advance = (b, x, z, out) => {
      out.copy(b.position).add(new Vector3(x, 0, z));
      out.y = terrain.ground(out.x, out.z).y;
      return true;
    };
    for (let i = 0; i < 28; i++) {
      step();
      for (const joint of ["LeftLeg", "LeftFoot", "RightHand"]) {
        const jointPos = at(joint);
        const clearance = jointPos.y - terrain.ground(jointPos.x, jointPos.z).y;
        assert.ok(clearance > 0.025 && clearance < 0.33, kind + " slope clearance " + joint + " " + clearance);
      }
    }
  }
  terrain.ground = () => ({ y: 0 });
  p.y = 0;
  target.copy(p).add(new Vector3(0, 1, 1.18));
  const victim = world.createRigidBody(rapier.RigidBodyDesc.fixed().setTranslation(target.x, target.y, target.z));
  victim.userData = { type: "player" };
  world.createCollider(rapier.ColliderDesc.capsule(0.62, 0.32), victim);
  for (let i = 0; i < 90; ++i) step();
  assert.equal(bites, 1, "one close-range attack from the ground");
  world.removeRigidBody(victim);
  world.step();
  let hp = 100 - 2 * 18;
  const unregister = registerTarget(kind, hit => {
    hp = hpAfterHit(hp, injury.cut(brain, hit.contact.bone, hit.dir, hit.damage));
  }, { surface, feet: p, alive: () => hp > 0, proneTorso: injury.proneTorso });
  target.y = 1.21;
  const ray = new rapier.Ray(target, dir);
  const low = (locked, forward = dir) => sawContact(world, ray, 0xffffffff, target, forward, undefined, 0, locked);
  assert.equal(groundSawTarget(world, ray, 0xffffffff, target, dir)?.target, kind);
  assert.equal(low()?.contact.bone, pose("Spine1"), "flat aim reaches the crawling torso");
  assert.equal(low(kind, dir.clone().negate()), undefined, "cannot cut behind player");
  target.z += 0.4;
  const edge = low(kind);
  assert.ok(edge && edge.point.z >= at("Spine1").z, kind + " targets the near side of the torso");
  target.z -= 0.4;
  target.z += 2;
  assert.equal(low(kind), undefined, "out of reach during windup");
  target.z -= 2;
  const cover = world.createCollider(rapier.ColliderDesc.cuboid(2, 1, 0.04).setTranslation(target.x, 1, target.z - 0.35));
  world.step();
  assert.equal(low(kind), undefined, "cover blocks a downward swing");
  world.removeCollider(cover, true);
  world.step();
  hitTarget(kind, low(kind));
  assert.equal(hp, 19);
  hitTarget(kind, low(kind));
  assert.equal(hp, 0);
  assert.equal(low(kind), undefined);
  assert.equal(injury.missing.size, 2);
  unregister();
  world.removeRigidBody(body);
  const rifle = releaseRifle?.();
  const fall = new EnemyFall({ world, rapier }, {
    model, kind, rifle, point: at("Spine1"), dir, velocity: new Vector3(), bias: 0.4, missing: injury.missing,
  });
  const fallen = new Set([fall]);
  const remains = new EnemyRemains(fallen);
  assert.ok(!fall.links.some(link => /LeftArm|RightLeg/.test(link.bone.name)));
  for (let frame = 0; frame < 425; frame++) {
    world.step();
    fall.update(1 / 60);
    injury.update(1 / 60);
    remains.step(1 / 60, null);
  }
  assert.ok(fallen.has(fall) && !remains.group.children.length, "the torso outlasts detached limbs");
  assert.ok(!injury.group.children.length && !world.bodies.len());
  remains.dispose();
  injury.dispose();
  fall.dispose();
  dispose?.();
  world.free();
  console.log("PASS", kind, "aimed cut, successive limb loss, walking, crawl, downward cuts, fall and cleanup");
}

function checkRifleLedge(rapier, make) {
  // The guard rests on the platform while the AK falls far enough to
  // outlast the ragdoll's quiet-core timeout.
  const world = new rapier.World({ x: 0, y: -9.81, z: 0 });
  world.numSolverIterations = 8;
  const bottom = -50;
  world.createCollider(rapier.ColliderDesc.cuboid(1.35, 0.25, 5).setTranslation(0, -0.25, 0).setCollisionGroups(0x00020007));
  world.createCollider(rapier.ColliderDesc.cuboid(30, 0.2, 30).setTranslation(0, bottom - 0.2, 0).setCollisionGroups(0x00020007));
  world.step();
  const { model, releaseRifle } = make();
  const p = name => model.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3());
  const side = p("RightUpLeg").sub(p("LeftUpLeg")).normalize();
  const rifle = releaseRifle();
  rifle.position.copy(model.worldToLocal(side.multiplyScalar(1.8).setY(1.3)));
  const fall = new EnemyFall({ world, rapier }, {
    model, rifle, kind: "guard", point: p("Spine1"), dir: new Vector3(0, 0, -1), velocity: new Vector3(), bias: 0,
  });
  for (let i = 0; i < 360; ++i) {
    world.step();
    fall.update(1 / 60);
  }
  assert.ok(fall.settled() && p("Hips").y > 0, "guard stays on platform");
  assert.ok(rifle.visible, "AK stays visible after landing");
  for (const point of [RIFLE_POINTS.stock, RIFLE_POINTS.muzzle]) {
    const y = rifle.localToWorld(point.clone()).y;
    assert.ok(y > bottom - 0.02 && y < bottom + 0.15, "AK reaches lower floor, y=" + y);
  }
  assert.equal(world.bodies.len(), 0);
  fall.dispose();
  world.free();
}

function fillWithNewerDeaths(fallen) {
  for (let i = 0; i < 50; i++) fallen.add({ model: new Group() });
}

function checkInterruptedFall(rapier, kind, make) {
  const world = new rapier.World({ x: 0, y: -9.81, z: 0 });
  const { model, releaseRifle, dispose } = make();
  const rifle = releaseRifle?.();
  const fall = new EnemyFall({ world, rapier }, {
    model, kind, rifle, point: model.getObjectByName("mixamorigSpine1").getWorldPosition(new Vector3()),
    dir: new Vector3(0, 0, 1), velocity: new Vector3(), bias: 0,
  });
  const fallen = new Set([fall]);
  const remains = new EnemyRemains(fallen);
  assert.ok(!fall.settled());
  fillWithNewerDeaths(fallen);
  remains.step(0.1, null);
  assert.ok(fall.settled() && !fallen.has(fall) && fallen.size === 50);
  if (rifle) assert.equal(rifle.visible, false, "an AK without a floor cannot hang in the air after cleanup");
  assert.equal(world.bodies.len(), 0);
  assert.equal(world.impulseJoints.len(), 0);
  assert.equal(remains.group.children.length, 1);
  remains.dispose();
  assert.equal(remains.group.children.length, 0, "leaving Play mid-effect clears debris");
  dispose?.();
  world.free();
}

function checkBreakup(fall, kind, p, rifle, label) {
  const fallen = new Set([fall]);
  const remains = new EnemyRemains(fallen);
  const torso = p("Spine1");
  const bursts = [];
  const blood = { burst: origin => bursts.push(origin) };
  const dropped = rifle?.getWorldPosition(new Vector3());
  const before = fall.model.getObjectByProperty("isSkinnedMesh", true);
  const shared = before.geometry;
  remains.step(60, blood);
  assert.equal(fallen.size, 1);
  assert.equal(remains.group.children.length, 0);
  fillWithNewerDeaths(fallen);
  remains.step(0.1, blood);
  assert.ok(!fallen.has(fall) && fallen.size === 50, label + " no further contact");
  assert.deepEqual(bursts, kind === "robot" ? [] : [torso]);
  const effect = remains.group.children[0];
  const body = effect.children.find(node => node.isSkinnedMesh);
  const dust = effect.children.find(node => node.isInstancedMesh);
  const bones = [...new Set(body.skeleton.bones)];
  assert.ok(bones.length > 12 && bones.length < 256, label + " fragment count " + bones.length);
  const vertices = body.geometry.attributes.position;
  for (let i = 0; i < vertices.count; i += 27) {
    const point = new Vector3().fromBufferAttribute(vertices, i);
    assert.ok(point.distanceTo(torso) < 3, label + " fragments start on the posed model");
    const joint = body.geometry.attributes.skinIndex;
    assert.equal(joint.getX(i), joint.getX(i + 1));
    assert.equal(joint.getX(i), joint.getX(i + 2));
  }
  assert.equal(before.geometry, shared);
  const visible = [];
  fall.model.traverseVisible(node => visible.push(node));
  assert.ok(!visible.includes(before));
  if (rifle) {
    assert.ok(visible.includes(rifle) && rifle.getWorldPosition(new Vector3()).distanceTo(dropped) < 0.001);
  }
  let disposed = 0;
  for (const resource of [dust, dust.material, dust.geometry, body.geometry]) {
    resource.addEventListener("dispose", () => disposed++);
  }
  for (let i = 0; i < 7; i++) remains.step(0.1, blood);
  assert.ok(dust.visible && dust.instanceMatrix.array.some(n => n > 0));
  assert.ok(bones.some(b => b.scale.x < 0.5));
  for (let i = 0; i < 9; i++) remains.step(0.1, blood);
  assert.ok(!body.visible && dust.visible, label + " only particles remain");
  for (let i = 0; i < 10; i++) remains.step(0.1, blood);
  assert.equal(remains.group.children.length, 0);
  remains.dispose();
  assert.equal(disposed, 4);
}

function checkContact(rapier, world, fall, p, rifle, slope, label) {
  const contact = new RagdollContact({ world, rapier });
  const fallen = new Set([fall]);
  const hips = p("Hips");
  const detailPosition = hips.clone();
  const dropped = rifle?.getWorldPosition(new Vector3());
  const pilot = slope > 0;
  const half = pilot ? 0.4 : 0.6, radius = pilot ? 0.29 : 0.4;
  // Same floating collider as Play. The sole sits 40 cm below its bottom.
  let y = slope * hips.z + half + radius + 0.2;
  const player = world.createRigidBody(rapier.RigidBodyDesc.dynamic().setGravityScale(0).lockRotations()
    .setTranslation(hips.x - 4, y, hips.z));
  world.createCollider(rapier.ColliderDesc.capsule(half, radius)
    .setTranslation(0, 0.2, 0).setCollisionGroups(0x00010006), player);
  let z = hips.z;
  function step(x) {
    const at = new Vector3(x, y, z);
    player.setTranslation(at, true);
    contact.step(player, fallen);
    world.step();
    fall.update(1 / 60, detailPosition);
    assert.ok(at.distanceTo(player.translation()) < 0.001, label + " movement stays under player control");
  }
  step(hips.x - 4);
  step(hips.x + 4);
  assert.ok(fall.settled(), label + " distant respawn cannot hit a corpse");
  y += 0.95;
  step(hips.x);
  assert.ok(fall.settled(), label + " passing above the body keeps it at rest");
  for (const sign of [1, -1]) {
    const start = p("Hips");
    z = start.z;
    y = slope * z + half + radius + 0.2;
    let awake = false;
    for (let i = 0; i <= 60; ++i) {
      step(start.x + sign * (i / 10 - 3));
      awake ||= !fall.settled();
    }
    assert.ok(awake, label + " contact wakes the skeleton");
    for (let i = 0; i < 430 && !fall.settled(); ++i) step(start.x + sign * 3);
    assert.ok(fall.settled() && start.distanceTo(p("Hips")) > 0.08, label + " player displaces the body");
    assert.ok(detailPosition.distanceTo(p("Hips")) < 0.001, label + " detail follows displaced body");
    assert.equal(world.bodies.len(), 2);
    assert.equal(world.colliders.len(), 3);
    assert.equal(world.impulseJoints.len(), 0);
    if (rifle) assert.ok(rifle.getWorldPosition(new Vector3()).distanceTo(dropped) < 0.001, "rifle stays detached");
  }
  contact.dispose();
  world.removeRigidBody(player);
  assert.equal(world.colliders.len(), 1);
}
