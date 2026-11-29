import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

await RAPIER.init();
const require = createRequire(import.meta.url);
const base = '../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/sci-fi/';
function load(file, modules, globals = {}) {
  const compiled = ts.transpileModule(readFileSync(new URL(base + file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, ...globals, require: name => {
    assert.ok(name in modules, name);
    return modules[name];
  } });
  return exports;
}
const introConfig = load('sci-fi-intro.config.ts', {});
const duration = introConfig.sciFiCinematicDuration;
const groups = load('sci-fi-collision-groups.ts', { '@react-three/rapier': {
  interactionGroups: (membership, filters) => ((1 << membership) << 16 | filters.reduce((mask, group) => mask | 1 << group, 0)) >>> 0,
} });
const smooth = t => { const x = Math.max(0, Math.min(1, t)); return x ** 3 * (x * (x * 6 - 15) + 10); };

for (const running of [false, true]) {
  const frames = [];
  const effects = [];
  const modules = {
    react: { useRef: current => ({ current }), useMemo: fn => fn(), useEffect: fn => effects.push(fn) },
    'react/jsx-runtime': require('react/jsx-runtime'),
    '@react-three/drei': { useGLTF: () => ({ scene: new THREE.Group() }) },
    '@react-three/fiber': { createPortal: () => null, useFrame: (fn, priority = 0) => frames.push({ fn, priority }) },
    three: THREE,
    './sci-fi-intro.config': introConfig,
  };
  const { SciFiCinematic } = load('sci-fi-cinematic.tsx', modules, { document: { visibilityState: 'visible' } });
  const room = new THREE.Group();
  const background = new THREE.Group();
  const floor = new THREE.Group();
  floor.position.set(0, -0.043, 17.86147);
  room.add(floor);
  const timeRef = { current: 0 };
  const doorOpenRef = { current: false };
  let completed = 0;
  SciFiCinematic({ running, timeRef, room, background, doorOpenRef, onComplete: () => completed++ });
  const cleanups = effects.map(fn => fn()).filter(fn => typeof fn === 'function');
  const camera = new THREE.PerspectiveCamera(30, 1.6, 0.1, 1000);
  // Include mounts during initial warmup, arrival, door opening and completion.
  for (const time of [0, 2, 5, 8, 9.5, 10, 12, duration - 0.1, duration]) {
    timeRef.current = time;
    for (const { fn } of frames.sort((a, b) => a.priority - b.priority)) {
      fn({ camera }, 0);
      room.updateMatrixWorld(true);
      assert.equal(room.position.lengthSq(), 0, 'Physics parents must be stationary even DURING the render frame');
      assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(floor.matrixWorld).toArray(), floor.position.toArray(),
        'Deferred floor collider mounts always use ship coordinates');
    }
    assert.equal(doorOpenRef.current, time >= 12);
    const arrival = smooth((time - 2) / 8);
    const offset = new THREE.Vector3(0, 8 * (1 - smooth((arrival - 0.86) / 0.14)), 150 * (1 - arrival));
    assert.ok(background.position.distanceTo(offset.clone().negate()) < 1e-10);
    // Camera-space positions match the previous flight for BOTH ship and Earth.
    const progress = smooth((time - 8) / (duration - 8));
    const originalCamera = camera.clone();
    originalCamera.position.lerpVectors(new THREE.Vector3(0, 1.7, 95), new THREE.Vector3(0, 1.7, 24.021), progress);
    originalCamera.position.x += 1.6 * Math.sin(Math.PI * progress) * smooth((time - 10) / 2);
    originalCamera.lookAt(new THREE.Vector3().lerpVectors(new THREE.Vector3(0, 1.7, -180), new THREE.Vector3(0, 1.35, 13.021), progress));
    camera.updateMatrixWorld(true);
    originalCamera.updateMatrixWorld(true);
    for (const point of [new THREE.Vector3(0, 1.85, 60), new THREE.Vector3(0, 0.057, 13.821)]) {
      const expected = point.clone().add(offset).applyMatrix4(originalCamera.matrixWorldInverse);
      const actual = point.clone().applyMatrix4(camera.matrixWorldInverse);
      assert.ok(actual.distanceTo(expected) < 1e-8, 'Ship framing remains identical');
    }
    const earthPoint = new THREE.Vector3(-100, 0, -200);
    assert.ok(earthPoint.clone().add(background.position).applyMatrix4(camera.matrixWorldInverse)
      .distanceTo(earthPoint.clone().applyMatrix4(originalCamera.matrixWorldInverse)) < 1e-8, 'Background framing remains identical');

    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const floorWorld = new THREE.Vector3().setFromMatrixPosition(floor.matrixWorld);
    world.createCollider(RAPIER.ColliderDesc.cuboid(6.7607, 0.1, 18.86147)
      .setTranslation(...floorWorld.toArray()).setCollisionGroups(groups.sciFiControllerFloorCollisionGroups()));
    const spawn = new THREE.Vector3(0, 1.137, 13.821).applyMatrix4(room.matrixWorld);
    const inverseParent = room.matrixWorld.clone().invert(); // Cached by react-three-rapier at mount.
    const player = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(...spawn.toArray()).lockRotations());
    world.createCollider(RAPIER.ColliderDesc.capsule(0.68, 0.4).setCollisionGroups(groups.sciFiControllerCapsuleCollisionGroups()), player);
    for (let step = 0; step < 120; step++) world.step();
    const rendered = new THREE.Vector3().copy(player.translation()).applyMatrix4(inverseParent);
    assert.ok(Math.abs(rendered.y - 1.137) < 0.02, `Play after time ${time}: capsule rests on floor, y=${rendered.y}`);
    world.free();
  }
  assert.equal(completed, 1);
  cleanups.forEach(fn => fn());
  assert.equal(background.position.lengthSq(), 0, 'Skip/unmount restores background');
  assert.equal(doorOpenRef.current, false);
}
console.log('PASS: stationary physics through warmup, flight and Play; Rapier floor contact; equivalent camera/background framing; skip cleanup');
