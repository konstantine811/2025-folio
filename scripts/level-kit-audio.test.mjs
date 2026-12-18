// node_modules/.bin/esbuild scripts/level-kit-audio.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Group, Vector3 } from "three";
import { createCasings } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-casings.ts";
import { LevelSfx } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/audio/level-sfx.ts";

// Run collision queries against the same shape types used by the level.
await RAPIER.init();
for (const sand of [false, true]) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(sand
    ? RAPIER.ColliderDesc.heightfield(2, 2, new Float32Array(9), { x: 30, y: 1, z: 30 })
    : RAPIER.ColliderDesc.cuboid(15, 0.1, 15).setTranslation(0, -0.1, 0));
  world.step();
  const casings = createCasings(world, RAPIER, 0xffffffff);
  const holder = new Group();
  holder.position.y = 1.25;
  for (const fps of [12, 30, 120]) {
    casings.eject(holder);
    const events = [];
    for (let i = 1; i <= 3 * fps; i++) {
      casings.step(1 / fps, (point, soft) => events.push({ point: point.clone(), soft, time: i / fps }));
    }
    assert.equal(events.length, 1, "one recording per casing, including all bounces");
    const [{ point, soft, time }] = events;
    assert.equal(soft, sand);
    assert.ok(time > 0.45 && time < 0.95 && point.x < -0.5 && Math.abs(point.y - 0.006) < 1e-4);
  }
  casings.dispose();
  world.free();
}
console.log("PASS casing contact on solid floors and desert terrain at 12, 30 and 120 fps");

// Read actual lengths from FLAC STREAMINFO. Capture the requested slices
// before Web Audio so this can run in Node without an audio device.
const clips = new Map();
for (const name of ["reports", "handling", "casings", "contacts", "equip", "grains"]) {
  const file = ["handling", "reports"].includes(name) ? "ak-" + name : name;
  const data = readFileSync("public/sound/level-kit/" + file + ".flac");
  assert.equal(data.toString("ascii", 0, 4), "fLaC");
  const info = data.readBigUInt64BE(18);
  const duration = Number(info & 0xfffffffffn) / Number(info >> 44n);
  clips.set(name, { name, duration });
}
const played = [];
const sound = Object.assign(Object.create(LevelSfx.prototype), {
  ctx: { state: "running", currentTime: 0 },
  clips, lastTake: new Map(), listenerPosition: new Vector3(),
  play(buffer, options) {
    const { offset, duration } = options;
    assert.ok(offset >= 0 && offset + duration <= buffer.duration + 1e-5, buffer.name + " overrun");
    played.push({ name: buffer.name, ...options });
  },
});

for (const frames of [13, 156]) {
  played.length = 0;
  for (let i = 1; i <= frames; i++) sound.reload((i - 1) / frames, i / frames);
  sound.reload(1, 0);
  assert.deepEqual(played.filter(p => p.name === "handling").map(p => Math.round(p.offset / 0.4)), [0, 1, 6, 2, 3, 4, 5]);
  assert.equal(played.filter(p => p.name === "equip").length, 3, "pocket, draw and return to grip");
  assert.ok(!played.some(p => p.name === "contacts"), "no guessed impact during reload");
}

let last;
for (let i = 0; i < 30; i++) {
  played.length = 0;
  sound.ctx.currentTime += 0.125;
  sound.shot(true, [{ distance: 17.15, pan: -0.83 }]);
  const [shot, action, echo] = played;
  assert.equal(shot.name, "reports");
  assert.notEqual(shot.offset, last);
  last = shot.offset;
  assert.equal(action.name, "handling");
  assert.equal(echo.offset, shot.offset);
  assert.ok(Math.abs(echo.delay - 0.1) < 1e-6 && echo.pan < 0 && echo.gain < shot.gain);
}
played.length = 0;
sound.casing("floor");
sound.casing("sand");
assert.deepEqual(played.map(p => p.name), ["casings", "contacts", "grains"]);
played.length = 0;
sound.muted = true;
sound.casing("floor");
sound.shot(false);
sound.magazine("floor");
sound.reload(0, 1);
assert.equal(played.length, 0);
console.log("PASS AK sound slices, reload timing, reflections, burst variation and mute");
