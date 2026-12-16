import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

await RAPIER.init();
const source = readFileSync(new URL('../src/components/page-partials/pages/experimental/three-scenes/character-controller/useCharacterControllerPhysics.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;

// Run the same support, ray and step code used by Level Kit and Obrii.
const physicsModules = {};
for (const name of ['ground-support', 'ray-cast', 'classic-ground', 'float-support', 'visual-step-smoother']) {
  const path = '../src/components/page-partials/pages/experimental/three-scenes/character-controller/physics/';
  const code = ts.transpileModule(readFileSync(new URL(path + name + '.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: dep => physicsModules[dep.replace('./', './physics/')] });
  physicsModules['./physics/' + name] = exports;
}

function mountController(world, body, options) {
  const pivot = new THREE.Object3D();
  const followCam = new THREE.Object3D();
  followCam.position.z = -5;
  pivot.add(followCam);
  let frame, physics, afterPhysics;
  const refs = [];
  let refIndex = 0;
  let publishedState;
  const controls = { forward: true, backward: false, rightward: false, leftward: false, run: false, jump: false };
  const modules = {
    react: {
      useRef: current => refs[refIndex++] ?? (refs[refIndex - 1] = { current }),
      useMemo: fn => fn(),
      useState: initial => {
        let state = publishedState ?? initial;
        const setState = next => {
          state = typeof next === 'function' ? next(state) : next;
          publishedState = state;
        };
        publishedState = state;
        return [state, setState];
      },
    },
    '@react-three/fiber': { useFrame: fn => { frame = fn; } },
    '@react-three/rapier': {
      useRapier: () => ({ rapier: RAPIER, world }),
      useAfterPhysicsStep: fn => { afterPhysics = fn; },
      useBeforePhysicsStep: fn => { physics = fn; },
      interactionGroups: () => 0xffffffff,
    },
    three: THREE,
    ...physicsModules,
    '@/components/common/hooks/camera/useFollowCamera': { default: () => ({ pivot, followCam, cameraCollisionDetect() {} }), __esModule: true },
    '@/components/common/game-controller/store/control-game-store': { useControlStore: () => controls },
    '@/utils/game.utils': { getPivotMovingDirection: () => controls.forward ? pivot.rotation.y : null },
    '@/components/common/game-controller/utils/physics': {
      createMovementVelocity: (x,z,speed,y) => ({ x:x*speed,y,z:z*speed }),
      createJumpImpulse: force => ({ x:0,y:force*7.5,z:0 }),
      createFallForce: () => ({ x:0,y:0.07848,z:0 }),
    },
    '@/components/page-partials/pages/experimental/three-scenes/character-controller/physics-world/usePlayerPositionStore': {
      usePlayerPositionStore: selector => selector({setPosition() {}}),
      playerIntent: { x: 0, z: 0 },
    },
  };
  const exports = {};
  vm.runInNewContext(compiled, { exports, require: name => { assert(name in modules, name); return modules[name]; } });
  const model = new THREE.Group();
  const render = () => {
    refIndex = 0;
    exports.useCharacterControllerPhysics({ ...options, playerRef: {current:{rigidBody:body}}, modelRef:{current:model} });
  };
  render();
  const camera = new THREE.PerspectiveCamera();
  return {
    controls, pivot, model, render, camera,
    frame: delta => frame({camera}, delta),
    step() { physics(); world.step(); afterPhysics(); return publishedState; },
  };
}

{
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 1, 0));
  let frameDelta;
  const { camera, frame, pivot } = mountController(world, body, {
    capsuleHalfHeight: .6, capsuleRadius: .29,
    constrainCamera(eye, target, delta) {
      frameDelta = delta;
      assert.ok(Math.abs(eye.position.distanceTo(target) - 5) < 1e-6, "Always start at requested zoom");
      eye.position.z = Math.max(eye.position.z, -.4);
    },
  });
  for (const fps of [30, 60, 120]) {
    pivot.rotation.y = 0;
    frame(1/fps);
    assert.equal(frameDelta, 1/fps, "Pass real frame time to the scene's orbit constraint");
    assert.equal(camera.position.z, -.4);
    pivot.rotation.y = Math.PI;
    frame(1/fps);
    assert.equal(camera.position.z, 5, "Restore the unobstructed view on the first frame");
  }
  world.free();
  console.log("PASS: Custom orbit collision has no follow spring or stale zoom");
}

function simulate(renderHz, jumpStartDelay = 0, holdJump = false, movingJumpStartDelay = jumpStartDelay, movingAtTakeoff = true, spawnY = 1.2, minimumGroundY) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, spawnY, 0).lockRotations());
  world.createCollider(RAPIER.ColliderDesc.capsule(0.8, 0.4), body);
  world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setTranslation(0, -0.5, 0));
  const { controls, frame, render, step: tickPhysics } = mountController(world, body, {
    jumpStartDelay, movingJumpStartDelay, minimumGroundY, capsuleHalfHeight: .8, capsuleRadius: .4,
  });
  for (let tick=0; tick<240; tick++) {
    if (tick % (240/renderHz) === 0) frame(1/renderHz);
    if (tick % 4 === 0) { tickPhysics(); if (minimumGroundY !== undefined) assert.ok(body.translation().y >= 1.18, "Player remains above known floor from first step"); }
  }
  const distance = body.translation().z;
  controls.forward = movingAtTakeoff;
  for (let i = 0; i < 5; i++) { render(); tickPhysics(); }
  const expectedDelay = movingAtTakeoff ? movingJumpStartDelay : jumpStartDelay;
  let jumpStep = -1;
  let impulseCount = 0;
  let step = 0;
  const applyImpulse = body.applyImpulse.bind(body);
  body.applyImpulse = (impulse, wake) => {
    if (impulse.y > 1) { jumpStep = step; impulseCount++; }
    applyImpulse(impulse, wake);
  };
  for (step = 0; step < 180; step++) {
    controls.jump = holdJump || step === 0;
    render();
    const publishedState = tickPhysics();
    if (step === 0) assert.equal(publishedState.isMovingJump, movingAtTakeoff);
    if (step === 1) controls.forward = false;
    if (!publishedState.isGrounded) {
      assert.equal(publishedState.isMovingJump, movingAtTakeoff, 'Takeoff mode must survive releasing movement in the air');
    }
    if (step === 0 && expectedDelay > 0) {
      assert.equal(impulseCount, 0, 'Anticipation must not apply an immediate impulse');
      assert.equal(publishedState.isJumpPreparing, true);
    }
  }
  assert.equal(impulseCount, 1, 'Tap or held input must produce exactly one jump');
  assert(Math.abs(jumpStep / 60 - expectedDelay) < 1 / 60, 'Impulse must match animation takeoff time');
  world.free();
  return distance;
}
const distances = [30,60,120].map(hz => simulate(hz));
assert(distances.every(distance => distance > 2), 'Walking should advance');
assert(Math.max(...distances)-Math.min(...distances)<0.001,'Render refresh rate must not change movement');
console.log('PASS: movement at 30/60/120 Hz:', distances, '');

simulate(120, 0.55, false);
simulate(120, 0.55, true);
console.log("PASS: delayed takeoff for tap and held Space, immediate jump default preserved");

simulate(120, 0.55, false, 0, true);
simulate(120, 0.55, true, 0, true);
simulate(120, 0.55, false, 0, false);
console.log("PASS: moving jumps are immediate, stationary jumps retain anticipation, takeoff mode stays latched");

simulate(60, 0, false, 0, true, -4, 0);
simulate(30, 0.55, false, 0, false, 0.3, 0);
console.log("PASS: underground and partially embedded player spawns recover on first step; walking and jumps remain functional");

// Hold forward all the way to the bow window, then turn along it and away.
// A second pass has a low ledge that a ray from the body centre would miss.
for (const sprint of [false, true]) for (const sill of [false, true]) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.numSolverIterations = 8;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, .896, -47.81)
    .setLinearDamping(1).setGravityScale(3).lockRotations());
  world.createCollider(RAPIER.ColliderDesc.capsule(.4, .29).setTranslation(0, .2, 0), body);
  world.createCollider(RAPIER.ColliderDesc.cuboid(10, .5, 10).setTranslation(0, -.5, -45));
  world.createCollider(RAPIER.ColliderDesc.cuboid(8.4, 2.2, .06).setTranslation(0, 2.2, -49.94));
  if (sill) world.createCollider(RAPIER.ColliderDesc.cuboid(8, .36, .2).setTranslation(0, .36, -49.68));
  const pilot = mountController(world, body, {
    capsuleHalfHeight: .6, capsuleRadius: .29, floatHeight: .4, moveSpeed: 4.4,
    startModelRotationY: Math.PI, walkSpeedMultiplier: .44, wallBrakeTime: .46,
  });
  pilot.pivot.rotation.y = Math.PI;
  pilot.controls.forward = false;
  pilot.render();
  for (let i = 0; i < 24; i++) pilot.step();
  pilot.controls.forward = true;
  pilot.controls.run = sprint;
  pilot.render();
  const rates = [], speeds = [];
  for (let i = 0; i < 150; i++) {
    const state = pilot.step();
    rates.push(state.animTimeScale ?? 1);
    speeds.push(Math.abs(body.linvel().z));
    if (i >= 100) {
      assert.ok(!state.isMoving && !state.isSprinting && state.isGrounded, "Idle even with input held");
      assert.equal(state.animTimeScale, 0);
    }
  }
  const peak = speeds.indexOf(Math.max(...speeds));
  assert.ok(speeds[peak] > (sprint ? 3 : 1.6));
  assert.ok(new Set(rates.slice(peak)).size >= 8, "Slow the clip through the last steps");
  assert.ok(speeds.slice(peak + 1).every((speed, i) => speed <= speeds[peak + i] + .002), "Brake without restarting");
  const stop = body.translation().z;
  assert.ok(Math.abs(stop + (sill ? 49.48 : 49.88) - .29 - .03) < .01, "Stop at the nearest surface");
  const stillX = body.translation().x;
  pilot.pivot.rotation.y = Math.PI + .01;
  for (let i = 0; i < 60; i++) assert.ok(!pilot.step().isMoving);
  assert.ok(Math.abs(body.translation().x - stillX) < .001, "No sideways creep near a perpendicular stop");
  pilot.pivot.rotation.y = Math.PI * .75;
  for (let i = 0; i < 45; i++) pilot.step();
  assert.ok(pilot.step().isMoving && body.translation().x > .75, "Keep motion parallel to glass");
  assert.ok(Math.abs(body.translation().z - stop) < .01);
  pilot.pivot.rotation.y = 0;
  for (let i = 0; i < 24; i++) pilot.step();
  assert.ok(body.translation().z > stop + .5, "Depart the glass freely");
  pilot.controls.forward = pilot.controls.run = false;
  pilot.render();
  for (let i = 0; i < 30; i++) {
    const state = pilot.step();
    if (state.isMoving) assert.equal(state.isSprinting, sprint, "Keep the current gait while braking on release");
  }
  assert.ok(!pilot.step().isMoving);
  world.free();
}
console.log("PASS: Walk and sprint braking, held input, low sills, diagonal movement and departure");
