// node_modules/.bin/esbuild scripts/level-kit-audio.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Group, Vector3 } from "three";
import { createCasings } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-casings.ts";
import { CUT_TIME, SAW_PERIOD } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/weapons.ts";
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

// Arah warning, radio and shell use the level mute switch and clean up all
// scheduled sources, including the delayed beeps.
{
  const tones = [];
  const control = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
  const cues = Object.assign(Object.create(LevelSfx.prototype), {
    clips, play: sound.play, voices: new Set(), master: {},
    ctx: {
      state: "running", currentTime: 1,
      createGain: () => ({ gain: control, connect(output) { assert.equal(output,cues.master); } }),
      createOscillator() {
        const tone = { frequency: control, connect: node=>node,
          start(time) { this.startTime=time; }, stop(time) { this.endTime=time; } };
        tones.push(tone);
        return tone;
      }
    },
  });
  played.length = 0;
  cues.siren();
  assert.deepEqual(tones.map(t=>t.startTime),[1,1+.32,1+.64]);
  cues.radio(false);
  cues.radio(true);
  assert.equal(tones.length,7);
  for (const tone of tones) {
    assert.ok(tone.endTime>tone.startTime);
    tone.onended();
  }
  assert.equal(cues.voices.size,0);
  const shots = [];
  const slices = [];
  cues.play = (buffer, o) => {
    shots.push(buffer.name);
    slices.push(o);
    return { source: Object.assign(new EventTarget(), { stop() {} }), level: { gain: { setTargetAtTime() {} } } };
  };
  for (const name of ["grenade", "infected", "monster", "claw"]) clips.set(name, { name });
  cues.cries = new Map();
  cues.nextGrowl = cues.nextRoar = 0;
  cues.lastTake = new Map();
  cues.listenerPosition = new Vector3();
  cues.blast(new Vector3());
  cues.stalker(new Vector3(), "claw");
  cues.growl({}, new Vector3(50, 0, 0));
  cues.growl({}, new Vector3());
  cues.growl({}, new Vector3());
  assert.deepEqual(shots,["grenade","claw","infected"],"far and overlapping growls stay silent");
  const beast = {};
  cues.growl(beast, new Vector3(40, 0, 0), "monster", true);
  cues.growl(beast, new Vector3(), "monster", true);
  assert.equal(shots.pop(),"monster","an attack roars over the idle growl, once");
  for (let i=0;i<3;i++) {
    cues.cries.clear();
    cues.ctx.currentTime += 20;
    cues.growl(beast, new Vector3(), "monster", true);
    assert.equal(shots.pop(),"monster","a single take can repeat");
  }
  cues.ctx.currentTime = 1;
  assert.equal(shots.length,3);
  assert.ok(slices.at(-1).offset>=3.119 && slices.at(-1).gain>slices[2].gain);
  cues.muted=true;
  cues.blast(new Vector3());
  cues.siren();
  cues.radio(true);
  assert.equal(tones.length,7);
  cues.stalker(new Vector3(), "claw");
  cues.ctx.currentTime += 10;
  cues.growl({}, new Vector3());
  assert.equal(shots.length,3);
}
console.log("PASS Arah siren, radio, explosion slices, cleanup and mute");

// The same paired loops should survive successive swings, then stop on
// holster, mute, menu or death. Hit samples only play on contact.
for (const name of ["idle", "drive", "revs", "bite", "metal"]) {
  const data = readFileSync("public/sound/level-kit/saw-" + name + ".wav");
  assert.equal(data.toString("ascii", 0, 4), "RIFF");
  assert.equal(data.readUInt32LE(24), 24000);
  const duration = data.readUInt32LE(40) / 48000;
  assert.ok(duration > (["idle", "drive"].includes(name) ? 1 : 0.15));
  const samples = new Int16Array(data.buffer, data.byteOffset + 44, data.readUInt32LE(40) / 2);
  assert.ok(samples.some(v => Math.abs(v) > 10000));
  if (["idle", "drive"].includes(name)) assert.ok(Math.abs(samples[0] - samples.at(-1)) < 1000, "loop seam");
  if (name === "revs") {
    const slot = 13440;
    assert.equal(samples.length, 6 * slot);
    for (let i = 0; i < 6; i++) {
      const take = samples.slice(i * slot, (i + 1) * slot);
      assert.equal(take[0], 0);
      assert.equal(take.at(-1), 0);
      assert.ok(take.some(x => Math.abs(x) > 10000));
    }
  }
  clips.set("saw" + name[0].toUpperCase() + name.slice(1), { name, duration });
}
// The engine also works while the optional transition bank is loading.
const revs = clips.get("sawRevs");
clips.delete("sawRevs");
const owner = {};
const param = () => ({ setTargetAtTime(v) { this.value = v; } });
let starts = 0, stops = 0;
sound.motors = new Map();
sound.muted = false;
sound.ctx.createBufferSource = () => ({
  playbackRate: param(), connect() { return this; }, start() { starts++; }, stop() { stops++; },
});
sound.ctx.createGain = () => ({ gain: param(), connect() {} });
{
  const ignition=readFileSync("public/sound/wizard-game/fire.mp3");
  const blast=readFileSync("public/sound/level-kit/flamethrower.flac");
  assert.ok(ignition.length>10000 && blast.length>100000);
  clips.set("ignition",{name:"fire",duration:1});
  clips.set("jet",{name:"jet",duration:5.58});
  played.length=0;
  for (let i=0;i<80;i++) sound.flame(true);
  assert.equal(starts,1);
  assert.deepEqual(played.map(p=>p.name),["fire"]);
  assert.equal(sound.fireVoice.source.loop,true);
  sound.flame(false,.5);
  assert.ok(sound.fireVoice.level.gain.value>0 && sound.fireVoice.level.gain.value<.3);
  sound.muted=true;
  sound.flame(true);
  assert.equal(stops,1);
  assert.equal(sound.fireVoice,undefined);
  sound.muted=false;
  starts=stops=0;
  played.length=0;
}
console.log("PASS single wizard ignition and sustained jet, quieter burning tail, mute releases loop");
sound.saw(owner, Infinity);
const { idle, drive } = sound.motors.get(owner);
assert.ok(idle.level.gain.value > 0 && drive.level.gain.value === 0);
for (let i = 0; i < 3; ++i) {
  sound.saw(owner, CUT_TIME);
  assert.ok(drive.level.gain.value > 0.5 && idle.level.gain.value > 0);
  sound.saw(owner, SAW_PERIOD);
  assert.equal(drive.level.gain.value, 0);
}
assert.equal(starts, 2);
sound.play = buffer => played.push(buffer.name);
sound.saw(owner, CUT_TIME);
const free = drive.source.playbackRate.value;
sound.sawHit(owner, new Vector3(), false);
sound.saw(owner, CUT_TIME);
assert.ok(drive.source.playbackRate.value < free * 0.8);
sound.ctx.currentTime += 0.15;
sound.saw(owner, CUT_TIME);
assert.equal(drive.source.playbackRate.value, free);
sound.sawHit(owner, new Vector3(), true);
sound.stopSaws();
assert.equal(stops, 2);
assert.deepEqual(played, ["bite", "metal"]);
sound.sawBlock();
assert.deepEqual(played.slice(2), ["contacts", "metal"]);
sound.muted = true;
sound.sawBlock();
assert.equal(played.length, 4);
sound.saw(owner, CUT_TIME);
assert.equal(starts, 2);
console.log("PASS saw idle, rev, repeat swings, metal and organic hits, stop and mute");
sound.bladeHit(new Vector3(),true,1);
assert.equal(played.length,4);
sound.muted=false;
sound.bladeHit(new Vector3(),false,.68);
assert.equal(played.length,5);
sound.bladeHit(new Vector3(),true,1.4);
assert.deepEqual(played.slice(4),["contacts","contacts","contacts"]);
console.log("PASS muted, soft and metal blade contacts");

clips.set("sawRevs", revs);
sound.muted = false;
const transitions = [];
sound.ctx.createBufferSource = () => ({
  playbackRate: param(), connect() { return this; },
  start(_, offset, duration) {
    if (this.buffer !== revs) return;
    assert.equal(duration, 0.56);
    assert.ok(offset >= 0 && offset + duration <= revs.duration + 1e-6);
    transitions.push(Math.round(offset / duration));
  },
  stop() { this.stopped = true; },
});
for (const fps of [10, 30, 60, 120]) {
  transitions.length = 0;
  sound.saw(owner, Infinity);
  for (let i = 0; i < 4; i++) {
    for (let frame = 0; frame <= SAW_PERIOD * fps; frame++) {
      sound.ctx.currentTime += 1 / fps;
      sound.saw(owner, frame / fps);
    }
    assert.equal(transitions.length, 2 * (i + 1), "one acceleration and release per swing");
    assert.ok(transitions[2 * i] < 3 && transitions[2 * i + 1] >= 3);
    if (i) {
      assert.notEqual(transitions[2 * i], transitions[2 * i - 2]);
      assert.notEqual(transitions[2 * i + 1], transitions[2 * i - 1]);
    }
  }
  const motor = sound.motors.get(owner);
  const tail = motor.rev.source;
  sound.saw(owner, 0);
  const pull = motor.rev.source;
  assert.ok(tail.stopped);
  tail.onended();
  assert.equal(motor.rev.source, pull, "old tail cannot orphan the current rev");
  sound.stopSaw(owner);
  assert.ok(pull.stopped && motor.idle.source.stopped && motor.drive.source.stopped);
}
console.log("PASS chainsaw-01 transition timing, variation, interruption and cleanup at 10–120 fps");

const pain = readFileSync("public/sound/level-kit/pain.wav");
const rate = pain.readUInt32LE(24);
const bank = new Int16Array(pain.buffer, pain.byteOffset + 44, (pain.length - 44) / 2);
assert.equal(bank.length, Math.round(43.2 * rate));
clips.set("pain", { duration: 43.2 });
const events = [];
const cries = Object.assign(Object.create(LevelSfx.prototype), {
  clips, cries: new Map(), lastTake: new Map(), ctx: { currentTime: 1, state: "running" },
  play(clip, options) {
    assert.equal(clip, clips.get("pain"));
    const source = new EventTarget();
    source.stop = () => { source.stopped = true; };
    events.push({ source, ...options });
    return { source, level: { gain: { cancelScheduledValues() {}, setTargetAtTime() {} } } };
  },
});
for (const [i, role] of ["player", "guard", "stalker", "robot"].entries()) {
  const actor = {}, at = i === 0 ? undefined : new Vector3(2, 1, -3);
  const offset = 10.8 * i;
  for (const [cue, start, count, size] of [["hit", 0, 4, 0.6], ["heavy", 2.4, 3, 1.2], ["death", 6, 2, 2.4]]) {
    for (let j = 0; j < count; j++) {
      const p = Math.round((offset + start + j * size) * rate);
      const samples = bank.subarray(p, p + Math.round(size * rate));
      assert.ok(samples.some(x => x > 4000) && samples.every(x => Math.abs(x) < 31000));
      assert.ok(!samples[0] && !samples[samples.length - 1], "silent boundaries");
    }
    const before = events.length;
    cries.pain(actor, role, cue, at);
    cries.pain(actor, role, cue, at);
    assert.equal(events.length, before + 1, "no overlapping cries during a burst");
    const event = events[before];
    assert.equal(event.at, at);
    assert.ok(event.offset >= offset + start && event.offset + event.duration <= offset + start + count * size + 1e-6);
    if (cue !== "hit") {
      const older = events[before - 1];
      assert.ok(older.source.stopped, "escalation interrupts the shorter cry");
      older.source.dispatchEvent(new Event("ended"));
      assert.equal(cries.cries.get(actor).source, event.source);
    }
  }
  events[events.length - 1].source.dispatchEvent(new Event("ended"));
  assert.equal(cries.cries.size, 0);
}
cries.muted = true;
cries.pain({}, "player", "death");
assert.equal(events.length, 12);
console.log("PASS 36 pain takes, spatial playback, burst priority, mute and cleanup");
