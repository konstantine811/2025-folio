import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as THREE from 'three';

const require = createRequire(import.meta.url);
const frames = [];
const effects = [];
const afterEffects = new Set();
const modules = {
  react: {
    useRef: current => ({ current }),
    useMemo: fn => fn(),
    useEffect: fn => effects.push(fn),
  },
  'react/jsx-runtime': require('react/jsx-runtime'),
  '@react-three/drei': { useGLTF: () => ({ scene: new THREE.Group() }) },
  '@react-three/fiber': {
    createPortal: () => null,
    useFrame: (fn, priority = 0) => frames.push({ fn, priority }),
    addAfterEffect: fn => { afterEffects.add(fn); return () => afterEffects.delete(fn); },
  },
  three: THREE,
  './sci-fi-intro.config': { sciFiCinematicDuration: 18 },
};
const source = readFileSync(new URL('../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/sci-fi/sci-fi-cinematic.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
} }).outputText;
const exports = {};
vm.runInNewContext(compiled, { exports, document: { visibilityState: 'visible' }, require: name => {
  assert.ok(name in modules, name);
  return modules[name];
} });
const room = new THREE.Group();
const floor = new THREE.Group();
floor.position.set(0, -0.043, 17.86147);
room.add(floor);
exports.SciFiCinematic({ running: false, timeRef: { current: 0 }, room,
  doorOpenRef: { current: false }, onComplete() {} });
const cleanups = effects.map(fn => fn()).filter(fn => typeof fn === 'function');
const camera = new THREE.PerspectiveCamera();
for (let i = 0; i < 3; i++) {
  for (const { fn } of frames.sort((a, b) => a.priority - b.priority)) fn({ camera }, 1 / 60);
  room.updateMatrixWorld(true);
  assert.ok(room.position.lengthSq() > 0, 'Ship still moves for the cinematic render');
  for (const fn of afterEffects) fn();
  assert.equal(room.position.lengthSq(), 0, 'Physics initialization between frames sees the original room coordinates');
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(floor.matrixWorld).toArray(), floor.position.toArray(),
    'Deferred floor colliders see no cinematic translation');
  // Rapier caches this inverse when the chair/controller body mounts.
  const inverseParent = room.matrixWorld.clone().invert();
  const spawn = new THREE.Matrix4().makeTranslation(0, 1.137, 13.821);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(spawn.premultiply(inverseParent)).toArray(), [0, 1.137, 13.821]);
}
cleanups.forEach(fn => fn());
assert.equal(afterEffects.size, 0, 'Render callback is removed on cinematic unmount');
console.log('PASS: cinematic renders with flight offset; deferred physics and controller handoff retain original coordinates');
