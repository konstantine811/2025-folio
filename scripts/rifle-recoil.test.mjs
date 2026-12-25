import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as THREE from "three";

const path = "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/camera-recoil.ts";
const compiled = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exports = {};
vm.runInNewContext(compiled, { exports, Math, require: (name) => (assert.equal(name, "three"), THREE) });
const { CameraRecoil } = exports;

const deg = (r) => (r * 180) / Math.PI;
const dt = 1 / 60;
for (const side of [-1,0,1]) {
  const pulse=new CameraRecoil();
  pulse.blade(1.4,side);
  pulse.update(dt);
  const o=pulse.offsets();
  assert.equal(Math.sign(o.roll),side);
  assert.ok(o.pitch<0 && o.push>0 && o.push<.035);
  for(let i=0;i<60;i++) pulse.update(dt);
  assert.equal(pulse.active,false);
}

function run({ seconds, rate, aimed, record }) {
  const r = new CameraRecoil();
  let next = 0;
  const peak = { pitch: 0, roll: 0, push: 0 };
  for (let t = 0; t < seconds; t += dt) {
    if (rate && t >= next) { r.fire(aimed); next += 1 / rate; }
    r.update(dt);
    const o = r.offsets();
    peak.pitch = Math.max(peak.pitch, Math.abs(o.pitch));
    peak.roll = Math.max(peak.roll, Math.abs(o.roll));
    peak.push = Math.max(peak.push, o.push);
    record?.(o);
  }
  return { r, peak };
}

// one round from the hip: a short, small nod that settles
{
  const r = new CameraRecoil();
  r.fire(false);
  let peak = 0, peakAt = 0, t = 0;
  for (; t < 1; t += dt) {
    r.update(dt);
    if (r.pitch.x > peak) { peak = r.pitch.x; peakAt = t; }
  }
  console.log(`single hip round: peak ${deg(peak).toFixed(2)}° at ${(peakAt * 1000).toFixed(0)} ms, after 1 s ${deg(r.pitch.x).toFixed(4)}°`);
  assert.ok(deg(peak) > 0.25 && deg(peak) < 0.6, "single kick is felt but small");
  assert.ok(peakAt < 0.08, "the kick is quick");
  assert.ok(Math.abs(r.pitch.x) < 1e-4, "settles back");
  assert.ok(r.pitch.x > -1e-4, "critically damped: no dip below zero");
}

// a full 30-round magazine at 8 rounds/s, aimed and from the hip
for (const aimed of [true, false]) {
  const { r, peak } = run({ seconds: 3.75, rate: 8, aimed });
  console.log(`${aimed ? "aimed" : "hip  "} burst: pitch ≤ ${deg(peak.pitch).toFixed(2)}°, roll ≤ ${deg(peak.roll).toFixed(2)}°, push ≤ ${(peak.push * 100).toFixed(1)} cm`);
  assert.ok(deg(peak.pitch) < 1.2, "a long burst never climbs past ~1°");
  assert.ok(deg(peak.roll) < 0.4, "roll stays subtle");
  assert.ok(peak.push < 0.045, "push stays a few centimetres");
  // released: everything back within half a second
  for (let t = 0; t < 0.5; t += dt) r.update(dt);
  assert.ok(!r.active || Math.abs(r.offsets().pitch) < 0.001, "calm again after release");
}

// undo/apply: the push never accumulates in a camera that keeps its position
{
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2, 5);
  camera.lookAt(0, 1, 0);
  const home = camera.position.clone();
  const r = new CameraRecoil();
  for (let i = 0; i < 240; i++) {
    r.undo(camera);
    // a follow camera that re-aims but keeps the (possibly offset) position
    camera.lookAt(0, 1, 0);
    camera.updateMatrixWorld();
    if (i % 8 === 0 && i < 160) r.fire(false);
    r.update(dt);
    r.apply(camera);
    camera.updateMatrixWorld();
    assert.ok(camera.position.distanceTo(home) < 0.05, `frame ${i}: offset stays small`);
  }
  r.undo(camera);
  assert.ok(camera.position.distanceTo(home) < 1e-9, "undo returns exactly home");
}

console.log("rifle-recoil: PASS");
