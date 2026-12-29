import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import {
  AnimationMixer, Box3, CatmullRomCurve3, Color, Group, LineCurve3, LoopOnce, Matrix4, Mesh, PerspectiveCamera, Quaternion, Raycaster, RedFormat, RepeatWrapping, RGFormat, SRGBColorSpace, ShaderLib, Texture, TubeGeometry, Vector3, Vector4,
} from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { findSurfaceOverlap } from "./obrii-surface-check.mjs";

const read = path => readFileSync(new URL("../" + path, import.meta.url));
const demo = "src/components/page-partials/pages/experimental/three-scenes/demo-scenes/";
// A stub object shared by several loads is keyed "./name": match it by file name
// wherever the importing file sits in the obrii/ folders.
function stubByName(dependencies, id) {
  if (!id.startsWith(".")) return undefined;
  const name = id.split("?")[0].split("/").pop();
  const key = Object.keys(dependencies).find(k => k.startsWith(".") && k.split("?")[0].split("/").pop() === name);
  return key && dependencies[key];
}

function loadTS(file, dependencies = {}, globals = {}) {
  const exported = {};
  const require = createRequire(import.meta.url);
  vm.runInNewContext(ts.transpileModule(read(demo + file).toString(), {
    fileName:file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.ReactJSX },
  }).outputText, { exports: exported, require: id => dependencies[id] ?? stubByName(dependencies, id) ?? require(id), ...globals });
  return exported;
}

const plotMap = loadTS("obrii/tour/plot-land.ts");
const plotCloud = loadTS("obrii/tour/plot-cloud.ts", { "./plot-land": plotMap }, { atob });
{
  assert.equal(atob(plotMap.land).length * 8, 2 * plotMap.rows ** 2);
  const { drawCloud, capacity, stride, aspect } = plotCloud;
  const buffer = new Float32Array(capacity * stride);
  const rest = { time: 0, rotation: 0, x: 0, y: 0, hover: 0, pulse: 0 };
  for (const shape of ["globe", "cube"]) {
    const idle = buffer.slice(0, drawCloud(shape, rest, buffer) * stride);
    for (let step = 0; step <= 24; step++) {
      const rotation = Math.PI * step / 12;
      const count = drawCloud(shape, {
        ...rest, rotation, x: aspect * Math.sin(rotation), y: Math.cos(rotation * 2),
        hover: 1, pulse: step / 24,
      }, buffer);
      assert.ok(count > 0 && count <= capacity);
      for (let i = 0; i < count * stride; i += stride) {
        const radius = buffer[i + 2];
        assert.ok(radius > 0 && Math.abs(buffer[i]) + radius <= aspect && Math.abs(buffer[i + 1]) + radius <= 1,
          shape + " stays inside the card through tilt and click");
        for (let k = 3; k < stride; k++) assert.ok(buffer[i + k] >= 0 && buffer[i + k] <= 1);
      }
      if (step === 6) assert.notDeepEqual(buffer.subarray(0, count * stride), idle);
    }
    const count = drawCloud(shape, rest, buffer);
    assert.deepEqual(buffer.subarray(0, count * stride), idle);
  }
  console.log("PASS: DREAM globe and engine layers stay in frame, fit the shared buffer and return to rest");
}

{
  const { capturePointer, releasePointer, bindPlayPointer } = loadTS("obrii/hud/play-pointer.ts");
  const doc = new EventTarget();
  const canvas = new EventTarget();
  canvas.ownerDocument = doc;
  let requests = 0;
  let mode;
  const setLock = element => {
    doc.pointerLockElement = element;
    doc.dispatchEvent(new Event("pointerlockchange"));
  };
  doc.exitPointerLock = () => setLock(null);
  canvas.requestPointerLock = () => { requests++; setLock(canvas); };
  const down = (pointerType, button = 0) =>
    canvas.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerType, button }));

  capturePointer(canvas, "touch");
  assert.equal(requests, 0);
  capturePointer(canvas, "mouse");
  const unbind = bindPlayPointer(canvas, value => { mode = value; });
  assert.equal(mode, "locked", "Play may acquire the lock before React mounts the controls");
  down("mouse");
  releasePointer(canvas);
  assert.equal(mode, "free");
  down("touch");
  down("mouse", 2);
  assert.equal(requests, 1);
  down("mouse");
  assert.equal(requests, 2, "A click on the scene recaptures the pointer after Escape");
  unbind();
  assert.equal(doc.pointerLockElement, null);
  down("mouse");
  assert.equal(requests, 2, "The scroll tour must not capture the pointer");
  delete canvas.requestPointerLock;
  const fallback = bindPlayPointer(canvas, value => { mode = value; });
  down("mouse");
  assert.equal(mode, "drag");
  setLock(doc);
  fallback();
  assert.equal(doc.pointerLockElement, doc, "Do not release another surface's lock");
  console.log("PASS: Play mouse capture, release, recapture, touch, drag fallback and cleanup");
}

const { skillStations } = loadTS("sci-fi/holograms/skill-stations.config.ts");
{
  const sound = loadTS("../../../../../../storage/soundEnabled.ts").useSoundEnabledStore;
  const { setSceneSound, setSoundEnabled } = sound.getState();
  for (const saved of [true, false]) {
    setSoundEnabled(saved);
    const toggle = () => setSceneSound({ enabled: !sound.getState().isSoundEnabled, toggle });
    setSceneSound({ enabled: false, toggle });
    assert.equal(sound.getState().isSoundEnabled, false, "A new visit starts silent");
    sound.getState().sceneSound.toggle();
    assert.equal(sound.getState().isSoundEnabled, true, "An explicit choice overrides mute for this visit");
    setSoundEnabled(saved);
    assert.equal(sound.getState().isSoundEnabled, true, "Remounting the site controls keeps the scene choice");
    setSceneSound(undefined);
    assert.equal(sound.getState().isSoundEnabled, saved, "Leaving restores the site preference");
  }
  console.log("PASS: Scene audio starts silent and restores either site preference on exit");
}
const { chapters, chapterCopy, chapterTitle, chapterSkills } = loadTS("obrii/tour/portfolio-route.ts");
const layout = loadTS("obrii/deck/deck-layout.ts");
const acoustics = loadTS("obrii/audio/acoustics.ts", { "../deck/deck-layout": layout });
const cuts = loadTS("obrii/audio/interface-cues.ts");
const pikRemarks = loadTS("obrii/pik/pik-remarks.ts");
const { contactSide, DeckAudio } = loadTS("obrii/audio/deck-audio.ts", {
  "./acoustics": acoustics, "./interface-cues": cuts, "../tour/portfolio-route": { chapters },
  "../ship/ship-announcements": loadTS("obrii/ship/ship-announcements.ts"), "../deck/deck-layout": layout, "../pik/pik-remarks": pikRemarks,
});
for (const [clip, count] of Object.entries({ SadWalking: 2, Walk: 4, Run: 2 })) {
  for (const frames of [25, 30, 60, 100, 120, 144]) {
    for (const direction of [-1, 1]) {
      const phase = frame => (direction * frame / frames + 4) % 1;
      const contacts = [];
      for (let i = 0; i < frames * 3; i++) {
        const side = contactSide(clip, phase(i), phase(i + 1));
        if (side) contacts.push(side);
      }
      assert.equal(contacts.length, 3 * count, `${clip} contacts, ${frames} frames, direction ${direction}`);
      assert.ok(contacts.every((side, i) => !i || side === -contacts[i - 1]));
    }
  }
}
assert.equal(contactSide("SadWalking", .21, .21), 0);
assert.equal(contactSide("Idle", .19, .24), 0);
assert.equal(contactSide("Run", .02, .4), 0, "A seek must not queue footfalls");
{
  const ctx = { currentTime: 0, state: "running" };
  const contacts = [];
  const audio = Object.assign(Object.create(DeckAudio.prototype), {
    ctx, clips: new Map([["steps", { duration: 3.6 }]]), sample: 0, nextFootfall: 0,
    play(buffer, gain, pan, rate, delay, offset, length) {
      assert.ok(offset >= 0 && offset + length <= buffer.duration + 1e-6);
      assert.ok(rate > 0 && delay === 0 && length === .36);
      contacts.push({ gain, pan, offset });
    },
  });
  const action = { time: 0, getClip: () => ({ name: "Walk", duration: 1 }) };
  for (let frame = 0; frame <= 180; frame++) {
    ctx.currentTime = frame / 60;
    action.time = ctx.currentTime % 1;
    audio.walk(action, 0, frame < 120 ? 1 : .16);
  }
  assert.equal(contacts.length, 12);
  assert.equal(new Set(contacts.slice(0, 10).map(c => c.offset)).size, 10);
  assert.ok(contacts.every((c, i) => !i || c.pan === -contacts[i - 1].pan));
  assert.ok(contacts[8].gain < contacts[7].gain, "Braking softens the next contact");
  console.log("PASS: Ten footstep variations alternate sides and respond to braking");
}

let coreBytes = 0, audioBytes = 0;
for (const [cue, duration] of Object.entries({
  steps: 10 * .36, hologram: 1.32, scan: 1.45, engine: 10, vent: 5.48,
  drive: 9, terminal: 6.48, rift: 10, arc: .91, tuner: 1.84,
  "pik-steps": 1, "pik-servo": 1, unplug: .66,
})) {
  const file = read("public/sound/obrii/" + cue + ".flac");
  assert.equal(file.toString("ascii", 0, 4), "fLaC");
  // STREAMINFO packs sample rate into 20 bits and total frames into 36 bits.
  const rate = file.readUIntBE(18, 3) >>> 4;
  const samples = file.readUIntBE(21, 5) % 2 ** 36;
  assert.ok(Math.abs(samples - duration * rate) <= 1, cue);
  audioBytes += file.length;
  if (["steps", "hologram", "scan"].includes(cue)) coreBytes += file.length;
}
const broadcast = read("public/sound/obrii/signal.m4a");
assert.equal(broadcast.toString("ascii", 4, 8), "ftyp");
// The ambient hull bed streams in after the first sounds: AAC, own budget.
const hullBed = read("public/sound/obrii/hull.m4a");
assert.equal(hullBed.toString("ascii", 4, 8), "ftyp");
assert.ok(hullBed.length < 450 * 1024, "hull bed stays small");
assert.ok(coreBytes < 250 * 1024 && audioBytes + broadcast.length < 1200 * 1024);
{
  const ctx = { currentTime: 0, state: "running" };
  const clips = new Map();
  for (const bank of [cuts.particles, cuts.signals]) {
    let cursor = 0;
    const name = Object.values(bank)[0].bank;
    const bytes = read("public/sound/obrii/" + name + ".flac");
    assert.equal(bytes.readUIntBE(18, 3) >>> 4, 24000);
    for (const cut of Object.values(bank)) {
      assert.equal(cut.bank, name);
      assert.equal(Math.round(cut.offset * 24000), cursor);
      cursor += Math.round(cut.length * 24000);
    }
    assert.equal(bytes.readUIntBE(21, 5) % 2 ** 36, cursor, "No unused tail or cut beyond EOF");
    clips.set(name, { name, duration: cursor / 24000 });
  }
  clips.set("scan", { name: "scan", duration: 1.45 });
  const calls = [];
  const audio = Object.assign(Object.create(DeckAudio.prototype), {
    ctx, clips, nextPreview: 0, ready: true,
    play(buffer, gain, pan, rate, delay, offset, length) {
      assert.ok(gain > 0 && rate > 0 && Math.abs(pan) <= 1 && delay >= 0);
      assert.ok(offset >= 0 && offset + length <= buffer.duration + 1e-6);
      calls.push([buffer.name, offset, rate]);
    },
  });
  const replies = new Set();
  for (const action of ["wake", "sleep", "play", "unlock", "power", "choose", "cancel", "preview"]) {
    calls.length = 0;
    audio.respond(action);
    assert.ok(calls.length, action);
    replies.add(JSON.stringify(calls));
  }
  assert.equal(replies.size, 8);
  audio.respond("preview");
  assert.equal(calls.length, 1, "Do not chatter when focus skips past many worlds");
  ctx.currentTime += .1;
  audio.respond("preview");
  assert.equal(calls.length, 2);
  calls.length = 0;
  for (let i = 0; i < 8; i++) audio.keystroke(i);
  assert.equal(new Set(calls.map(hit => hit[2])).size, 8, "Feedback continues while keyboard foley loads");
  ctx.state = "suspended";
  audio.respond("wake");
  audio.keystroke(0);
  assert.equal(calls.length, 8);
  console.log("PASS: Baked cue boundaries, distinct interface responses, key sequence, preview debounce and pause");
}
{
  const effects = [["assembly", 3.81], ["jump", 1.16]];
  let bytes = 0;
  for (const [key, seconds] of effects) {
    const track = read("public/sound/obrii/" + key + ".flac");
    assert.equal(track.toString("ascii", 0, 4), "fLaC");
    assert.equal(track.readUIntBE(18, 3) >>> 4, 24000);
    assert.equal(track.readUIntBE(21, 5) % 2 ** 36, Math.round(seconds * 24000));
    bytes += track.length;
  }
  assert.ok(bytes < 128 * 1024);
  for (const fps of [12, 30, 60, 120]) {
    const calls = [], fades = [];
    const ctx = {
      currentTime: 0, state: "running",
      createGain: () => ({ gain: { setTargetAtTime(v) { fades.push(v); }, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }),
    };
    const audio = Object.assign(Object.create(DeckAudio.prototype), {
      ctx, ready: true, nextProjection: 0, assemblies: new Map(),
      clips: new Map([...effects, ["hologram", 1.32]].map(([name, duration]) => [name, { name, duration }])),
      play(buffer, gain, pan, rate, delay, offset, length, end) {
        assert.ok(offset >= 0 && offset + length <= buffer.duration + 1e-6);
        assert.ok(Math.abs(pan) <= 1 && rate > 0 && delay === 0);
        calls.push({ name: buffer.name, time: ctx.currentTime, gain, pan, offset, end });
      },
    });
    let phase = 0;
    while (phase < 1) {
      ctx.currentTime += 1/fps;
      phase = Math.min(1, phase + Math.min(1/fps, .08) / 1.1);
      audio.project(0, -1, phase, 1);
    }
    audio.project(0, -1, 1, 1);
    assert.equal(calls.length, 10, "One swell, eight clusters, one soft tail");
    assert.equal(calls.at(-1).time, ctx.currentTime);
    assert.equal(calls.at(-1).offset, cuts.particles.halo.offset);
    assert.ok(calls.every(hit => hit.name === "assembly" && hit.offset < cuts.particles.spectrum.offset),
      "Exhibits never use the mechanical portal or panel cues");
    const dust = calls.slice(1, -1);
    assert.ok(dust.every(hit => hit.gain <= .33));
    assert.ok(dust.some(hit => hit.pan > 0) && dust.some(hit => hit.pan < 0));
    assert.ok(Math.abs(dust.at(-1).pan - dust.at(-1).end) < Math.abs(dust[0].pan - dust[0].end));
    audio.project(0, -1, 0, 0);
    assert.deepEqual(fades, [0]);
    assert.equal(audio.assemblies.size, 0);
    assert.equal(calls.length, 10, "Leaving an exhibit adds no second sound");
    const releaseCount = calls.length;
    audio.project(0, -1, 0, 0);
    assert.equal(calls.length, releaseCount);
    audio.project(1, 1, 1, 1);
    audio.project(1, 1, 0, 0);
    assert.equal(calls.length, 11, "Reduced motion plays just the quiet tail");
    assert.ok(calls.at(-1).gain < calls[9].gain && calls.at(-1).pan > 0);
    ctx.currentTime += .4;
    audio.project(0, 1, .24, 1);
    audio.project(0, 1, 0, 0);
    assert.equal(calls.length, 12, "Interrupted builds have no tail or exit sound");
    const patterns = new Set();
    for (let index = 0; index < chapters.length; index++) {
      ctx.currentTime += .5;
      calls.length = 0;
      for (let i = 1; i <= fps; i++) {
        ctx.currentTime += 1 / fps;
        audio.project(index, .92, i / fps, 1);
      }
      assert.equal(calls.length, 10, chapters[index].kind);
      patterns.add(calls.map(hit => hit.offset).join(","));
      audio.project(index, .92, 0, 0);
      assert.equal(calls.length, 10);
    }
    assert.equal(patterns.size, 6, "Each shape has distinct cuts even without pitch or pan");
    calls.length = 0;
    const step = (isGrounded, y) => {
      ctx.currentTime += 1/fps;
      audio.jump({ isGrounded, velocity: { y }, isMoving: false });
    };
    step(false, -2); step(true, 0); step(true, 3); step(false, .25); step(true, 0);
    assert.equal(calls.length, 0, "Spawning and stairs stay silent");
    step(false, 6); step(false, 4); step(false, -6);
    assert.equal(calls.length, 1, "No landing while still airborne");
    step(true, 0);
    const landedAt = ctx.currentTime;
    step(true, 0); step(false, 5); audio.jump(undefined); step(true, 0);
    assert.deepEqual(calls.map(hit => hit.offset), [0, .48, 0], "Exactly one pair and no stale landing after a mode switch");
    assert.ok(audio.nextFootfall > landedAt);
  }
  console.log("PASS: Particle convergence, reveal cancellation, reduced motion and jump physics at 12–120 Hz");
}
const listen = (x, z, rightX = 1) => ({ x, y: 1.52, z, rightX, rightZ: 0 });
const field = (x, z, right) => acoustics.soundField(listen(x, z, right));
assert.ok(field(0, -48).hull < field(0, -11).hull * .4);
assert.ok(field(0, -48).drive < field(0, 11.6).drive);
assert.ok(field(0, -11).vent.level > 0, "Hear gallery vents as the pilot scrolls past");
assert.ok(field(-1, .76).vent.pan < -.5 && field(-1, .76, -1).vent.pan > .5);
assert.ok(field(5, 2.6).computer.level > .9 && field(-4, 2.6).computer.level < .02);
assert.ok(field(-4, 7.8).atRadio && !field(0, 7.8).atRadio && !field(4, 7.8).atRadio);
assert.ok(field(-4, 7.8).receiver.level > .8 && field(-4, 4.6).receiver.level < .03);
assert.ok(field(0, 19).portal.level > .9 && field(0, 7).portal.level === 0);
assert.ok(acoustics.transmission(listen(0, 7.8), layout.radio) > acoustics.transmission(listen(0, 4), layout.radio));
{
  // Advance the audio clock independently from the render loop. No device or
  // network is needed to exercise the actual room trigger, loop and VU meter.
  const clock = { currentTime: 3, state: "running" };
  const samples = new Float32Array(32000);
  const music = { sampleRate: 32000, duration: 1, getChannelData: () => samples };
  const noise = { ...music, getChannelData: () => new Float32Array(64000).fill(.04) };
  let searches = 0;
  const audio = Object.assign(Object.create(DeckAudio.prototype), {
    ctx: clock, ready: true, nextMix: 0, tunedAt: Infinity,
    clips: new Map([["signal", music],["tuner",noise]]),
    loops: new Map([["signal", { voice: { buffer: music } }]]),
    warm() {}, layer() {}, play() { searches++; },
  });
  audio.update(listen(0,7.8));
  assert.equal(audio.radioOn,false);
  clock.currentTime = 4;
  audio.update(listen(-4,7.8));
  assert.ok(audio.radioOn && audio.tuning < .01);
  clock.currentTime += .66;
  audio.update(listen(-4,7.8));
  assert.ok(Math.abs(audio.tuning-.5) < .001 && audio.radioLevel > 0);
  clock.currentTime += .7;
  assert.equal(audio.tuning,1);
  assert.equal(audio.radioLevel,0);
  samples.fill(.13);
  clock.currentTime += 1;
  assert.ok(audio.radioLevel > .5 && audio.radioLevel < 1);
  audio.update(listen(0,7.8));
  assert.equal(audio.tuning,0);
  assert.equal(audio.radioLevel,0);
  assert.equal(searches,1);
  console.log("PASS: RX-03 tunes once on entry, meters decoded audio across the loop and goes dark on exit");
}
const theme = loadTS("../../../../../../config/theme-colors.config.ts");
const palette = loadTS("obrii/deck/palette.ts", { "@/config/theme-colors.config": theme });
const paint = { "./palette": palette };
const { impellerGeometry, placeRotor } = loadTS("obrii/deck/rotor-geometry.ts", paint);
const rotor = impellerGeometry();
const blades = rotor.attributes.blade;
assert.equal(layout.vents.length, 16);
assert.equal(layout.exteriorVents.length, 8);
assert.ok(blades.array.includes(1) && blades.array.includes(0));
assert.ok(rotor.index.count / 3 < 300 && rotor.index.array.every(i => i < blades.count));
console.log("PASS: Deck ambience, stereo reversal, door shielding, tuning zone, portal and rotor geometry");
console.log("PASS: Obrii audio assets, footfall timing in both directions and loop boundaries");
const { SEAT, SCALE, START, LIFT, END, TOTAL, WHEEL_PX_PER_METRE, TOUCH_PX_PER_METRE, CAMERA_DISTANCE, CAMERA_FOV, CAMERA_NEAR, CAMERA_FAR,
  MAX_LEAD, WALK_SPEED, WALK_CYCLE, advance, pose, stopAt, deckHeight, scrollBy, introFrame, projectionAmount, tourStage, tourFraming, captionAnchor, SYMBOL_HEIGHT, placeStations, APPROACH } = loadTS("obrii/tour/journey.ts");
const pikLife = loadTS("obrii/pik/pik-life.ts");
const expedition = loadTS("obrii/ship/expedition.ts", { "../tour/journey": { deckHeight, SEAT } });
const trail = loadTS("obrii/pik/companion-trail.ts", {
  "../tour/journey": { deckHeight, SEAT }, "../ship/expedition": expedition,
});
const guide = { ...expedition, ...trail };
{
  const en = JSON.parse(read("src/locales/en/game.json"));
  const ua = JSON.parse(read("src/locales/ua/game.json"));
  function labels(en, ua, path = "") {
    assert.equal(typeof en, typeof ua, path);
    if (typeof en === "string") {
      const slots = value => (value.match(/{{\w+}}/g) || []).sort();
      assert.deepEqual(slots(en), slots(ua), path);
      assert.ok(en.trim() && ua.trim(), path);
      return;
    }
    assert.deepEqual(Object.keys(en).sort(), Object.keys(ua).sort(), path);
    for (const key of Object.keys(en)) labels(en[key], ua[key], path + "." + key);
  }
  labels(en, ua);
  const radio = loadTS("obrii/ship/ship-announcements.ts");
  const { runCommand } = loadTS("obrii/ship/ship-terminal.ts", {
    "./expedition": expedition, "./ship-announcements": radio,
  });
  for (const language of [ua, en]) {
    const ctx = {
      state: { ...guide.initialExpedition, door: "open" },
      english: language === en, worldTitle: key => language[key],
      update: fn => { ctx.state = fn(ctx.state); }, ignite() {},
    };
    const example = runCommand("help()", ctx).lines.find(line => line.startsWith("rift.open"));
    assert.ok(example.includes(language.arah));
    assert.ok(!runCommand(example.split(" · ")[0], ctx).error);
    assert.equal(guide.destinations[ctx.state.portal].cue, "arah");
    assert.ok(runCommand("ship.status()", ctx).lines[0].includes(language.arah));
    for (const arg of ["2", "3", "4", "99", '"Codeworlds"', '"Світ магії"', '"Cubic Worlds"']) {
      assert.equal(runCommand(`rift.open(${arg})`, ctx).error, true);
      assert.equal(ctx.state.portal, 0);
    }
  }
  const ice = { title: "Полярна станція", path: "/game?world=ice" };
  const tower = { title: "Нічний маяк", path: "/game?world=tower" };
  let state = guide.tuneRoutes({ ...guide.initialExpedition, door: "open" }, [ice, tower]);
  const ctx = { get state() { return state; }, update(fn) { state = fn(state); }, ignite() {} };
  const choices = guide.consoleEvent(guide.interact(state, "console"), "ready");
  assert.equal(choices.routes[0].path, "/game");
  const walk = guide.consoleEvent(guide.interact(choices, "console", 1), "done");
  assert.equal(walk.routes[walk.portal].path, ice.path);
  assert.equal(guide.atPortal(walk, 0, 19.4), true);
  assert.ok(!runCommand('rift.open("Нічний маяк")', ctx).error);
  assert.equal(state.portal, 2);
  assert.ok(runCommand("ship.status()", ctx).lines[0].includes(tower.title));
  state = guide.tuneRoutes(state, [tower]);
  assert.equal(state.portal, 1);
  assert.equal(state.routes[state.portal].path, tower.path);
  state = guide.tuneRoutes(state, [ice]);
  assert.equal(state.portal, "off");
  assert.equal(guide.atPortal(state, 0, 19.4), false);
  assert.equal(guide.destinations.length, 1);
  console.log("PASS: connected worlds, retuning and disconnect without redirecting the pilot");
  console.log("PASS: Ukrainian and English game labels, interpolation and localized portal commands");
}
const { learning, utility, PikBrain } = (() => {
  const utility = loadTS("../game-ai/utility.ts");
  const tree = loadTS("../game-ai/behavior-tree.ts");
  const behavior = loadTS("obrii/pik/pik-behavior.ts", {
    "../../../game-ai/behavior-tree": tree, "./companion-trail": trail,
  });
  const learning = loadTS("obrii/pik/pik-learning.ts");
  const { PikBrain } = loadTS("obrii/pik/pik-brain.ts", {
    "./pik-life": pikLife, "./pik-learning": learning,
    "../../../game-ai/utility": utility, "../ship/expedition": guide, "./pik-behavior": behavior,
  });
  return { learning, utility, PikBrain };
})();
{
  const { replyTo } = loadTS("obrii/pik/pik-chat.ts");
  const saved = [];
  const profile = new learning.PikLearning(change=>saved.push(change),"pilot-1");
  const other = new learning.PikLearning(undefined,"pilot-2");
  const restored = new learning.PikLearning(undefined,"pilot-1");
  assert.notEqual(profile.rhythm,other.rhythm);
  assert.equal(profile.rhythm,restored.rhythm);
  const context = {state: guide.initialExpedition, room:"радіорубці", station:"Пульсар", profile};
  const english = { ...context, station: "Pulsar", english: true };
  const room = replyTo("Where are we?", english);
  assert.match(room.text, /radio room/);
  assert.match(replyTo("Yes", english, room).text, /Pulsar/);
  assert.match(replyTo("Where next?", english).text, /airlock/);
  assert.equal(replyTo("More hints", english).style, "caring");
  assert.ok(replyTo("Dance", english).dance);
  assert.match(replyTo("Dance", { ...english, alarm:true }).text, /pressure.reset/);
  const where = replyTo("Де ми?",context);
  assert.match(where.text,/радіорубці/);
  assert.match(replyTo("Так!",context,where).text,/Пульсар/);
  assert.match(replyTo("Куди далі?",context).text,/шлюзу/);
  assert.ok(replyTo("Потанцюй",context).dance);
  assert.ok(!replyTo("Потанцюй",{...context,alarm:true}).dance);
  assert.equal(replyTo("Не будь тихіше",context).style,undefined);
  assert.equal(saved.length,0);
  profile.select(replyTo("Тихіше",context).style);
  assert.equal(saved[0].personality,"reserved");
  const before = profile.habits.pause;
  const data = { personality:"reserved", pikTalks:3, readerSolo:2 };
  profile.restore(data);
  restored.restore(data);
  assert.ok(profile.habits.social && profile.habits.pause < before);
  assert.deepEqual(profile.habits,restored.habits);
  const memory = replyTo("Що ти пам’ятаєш?",context);
  assert.ok(replyTo("так",context,memory).text.includes(profile.habits.pause + " с"));
  console.log("PASS: PIK chat, follow-ups, alarm priority, stable individual habits and memory");

  const still = { x: 0, z: 0 };
  for (const assisted of [true, false]) {
    const profile = new learning.PikLearning();
    const start = { ...guide.initialExpedition, online: true };
    profile.observe(start);
    if (assisted) profile.pointed("reader");
    profile.observe({ ...start, door: "approaching" });
    profile.observe(start);
    assert.equal(learning.hintDelay(profile.counts, "reader"), 4, "Blocked attempts do not count");
    profile.observe({ ...start, door: "opening" });
    profile.observe({ ...start, door: "open" });
    assert.equal(learning.hintDelay(profile.counts, "portal"), 4);
    const path = new guide.CompanionTrail(), brain = new PikBrain();
    path.x = 0;
    path.z = -4.16;
    for (let i = 1; i <= 260; i++) {
      brain.update(i/60, { x: 0, z: -3 }, path, start, false, false, 1/60, still, profile);
    }
    assert.equal(brain.delay, assisted ? 3.5 : 5);
    assert.equal(brain.action, assisted ? "reader" : "follow");
  }
  console.log("PASS: Prior completed tasks change the next gesture delay for that objective only");
  assert.equal(utility.chooseAction({ idle: 1, move: 1 }, "move"), "move");
  for (const hz of [30, 60, 120]) {
    const brain = new PikBrain(), path = new guide.CompanionTrail();
    const state = { ...guide.initialExpedition, online: true };
    const pilot = { x: 0, z: -3 };
    path.x = 0;
    path.z = -4.16;
    let frame = 0;
    function step(seconds, alarm = false, busy = false) {
      for (let i = 0; i < Math.round(seconds * hz); i++) {
        brain.update(++frame / hz, pilot, path, state, alarm, busy, 1 / hz, still);
      }
    }
    step(6, false, true);
    assert.equal(brain.action, "follow", "No hints during conversation");
    step(3);
    pilot.x += .6;
    step(3);
    assert.equal(brain.action, "follow", "Movement restarts the hesitation timer");
    // Let the physical follower finish the short sidestep before the idle timer runs.
    for (let i = 0; i < 3 * hz && !brain.target; i++) step(1 / hz);
    assert.equal(brain.target, guide.reader);
    assert.equal(brain.step, "turn");
    step(.5);
    assert.equal(brain.step, "point");
    step(1 / hz, true);
    assert.equal(brain.action, "alarm");
    assert.equal(brain.step, "lead");
    assert.ok(path.goal && !brain.target, "Alarm immediately interrupts the gesture");
    step(6);
    assert.equal(path.goal, undefined);
    assert.ok(brain.cooldown > 0 && !brain.target, "Remember the previous hint");
    state.door = "open";
    path.park();
    pilot.z = 16;
    path.x = pilot.x;
    path.z = 15;
    step(5);
    assert.equal(brain.target, guide.portalDesk, "Separate memory for the portal");
    step(1.8);
    assert.equal(brain.step, "lower");
    step(1.2);
    assert.equal(brain.action, "follow", "Finish pointing");
    step(33);
    assert.equal(brain.target, guide.portalDesk);
    state.portal = 0;
    step(1 / hz);
    assert.equal(brain.action, "follow", "Stop once the objective changes");
    assert.equal(brain.step, "follow");
    path.x = pilot.x;
    path.z = pilot.z - .9;
    brain.update(++frame / hz, pilot, path, state, true, false, 1 / hz, { x: 0, z: -1 });
    assert.equal(brain.step, "yield", "Give way even while leading");
    path.park();
    path.x = 5.3;
    path.z = -40.2;
    pilot.x = 5.3;
    pilot.z = -35;
    step(.5, true);
    assert.equal(brain.step, "wait");
    for (let i = 0; i < hz * 6 && !path.arrived; i++) {
      pilot.z = path.z + 1.5;
      step(1 / hz, true);
    }
    assert.ok(path.arrived);
    assert.equal(brain.step, "terminal");
    step(1 / hz);
    assert.equal(brain.step, "follow");
    assert.equal(path.goal, undefined);
  }
  console.log("PASS: PIK gestures, memory, interruptions and alarm priority at 30/60/120 Hz");
}
{
  const loaded = [];
  let released = 0;
  class PreviewLoader {
    load(path) {
      const texture = new Texture({ width: 960, height: 800 });
      texture.name = path;
      texture.addEventListener("dispose", () => released++);
      loaded.push(path);
      return texture;
    }
  }
  const { portalField } = loadTS("obrii/portal/portal-field.ts", {
    "three": { ...await import("three"), TextureLoader: PreviewLoader },
    "../../../particle-morphing/shaders/simplexNoise3d.glsl?raw": { default: "" },
    "../deck/palette": palette, "../deck/deck-layout": layout,
  });
  const field = portalField();
  const u = field.material.uniforms;
  field.update(1, undefined, 0, 0);
  assert.ok(!loaded.length && !field.sparks.visible);
  const [a] = guide.destinations;
  const b = { image: "synthetic-preview.jpg" }; // Exercise crossfade independently of published routes.
  field.update(1, a.image, 0, 0);
  assert.ok(field.sparks.visible && u.opening.value === 1);
  assert.equal(u.landscape.value.colorSpace, SRGBColorSpace);
  field.update(.05, b.image, 0, 0);
  assert.equal(u.previous.value.name, a.image);
  assert.equal(u.landscape.value.name, b.image);
  assert.ok(u.blend.value > 0 && u.blend.value < 1);
  field.update(1, a.image, .7, .4);
  assert.deepEqual(loaded, [a.image,b.image]);
  assert.equal(u.previous.value, null);
  assert.equal(u.dive.value, .4);
  field.update(1, undefined, 0, 0);
  assert.ok(!field.sparks.visible && !u.opening.value);
  field.dispose();
  assert.equal(released, 2);
  console.log("PASS: Portal previews load on demand, crossfade, reuse and dispose their textures");
}
const { ReaderMotion, pad: scanner, stance } = loadTS("obrii/pilot/reader-motion.ts", { "../ship/expedition": guide });
const ik = { "../../character-controller/character-animation/ik-utils": loadTS("../character-controller/character-animation/ik-utils.ts") };
const arms = loadTS("obrii/pilot/reader-arm.ts", ik);
const { ReaderArm } = arms;
const terminal = loadTS("obrii/pilot/console-motion.ts");
const { TypingHands } = loadTS("obrii/pilot/typing-hands.ts", { ...ik, "./console-motion": terminal, "./reader-arm": arms });
const { guidance, pikLines, pikTopics, PikLink } = loadTS("obrii/pik/pik-dialogue.ts", { "../ship/expedition": guide, "./pik-remarks": pikRemarks });
{
  // Drive the real motion mixer with a controllable clock, without speakers.
  for (const fps of [30,60,120]) {
    const ctx = { currentTime: 0, state: "running" };
    const link = new PikLink(), path = new guide.CompanionTrail();
    const steps = [], loads = new Set(), loops = new Map();
    const audio = Object.assign(Object.create(DeckAudio.prototype), {
      ctx, ready: true, tunedAt: Infinity, nextMix: 0, loops,
      clips: new Map([["pik-steps", { duration: 1 }]]),
      warm(name) { loads.add(name); },
      layer(name,level,pan,cutoff,rate) {
        if (name !== "pik-servo") return;
        if (level < .003) loops.delete(name);
        else loops.set(name,{level,pan,rate});
      },
      play(buffer,level,pan,rate,delay,offset,duration) {
        assert.ok(offset >= 0 && offset + duration <= buffer.duration);
        steps.push({level,pan,offset});
      },
    });
    const ear = listen(guide.dock.x-1.4,guide.dock.z);
    const tick = (dt=1/fps) => {
      ctx.currentTime += dt;
      audio.update(ear,false,link);
    };
    audio.update(ear);
    assert.ok(!loads.has("pik-steps") && !loads.has("pik-servo"));
    tick(.1);
    assert.ok(loads.has("pik-steps") && loads.has("pik-servo") && !loops.size);
    link.motion = path;
    tick(.05);
    link.neckYaw += .3;
    tick(.05);
    assert.ok(loops.get("pik-servo").pan > 0 && !steps.length);
    tick(.05);
    assert.ok(!loops.size);
    for (const [speed,hits] of [[1.94,6],[4.4,11]]) {
      path.speed = speed;
      for (let i=0;i<fps;i++) {
        path.phase += Math.PI*hits/fps;
        tick();
      }
      ear.rightX *= -1;
    }
    assert.equal(steps.length,17);
    assert.equal(new Set(steps.map(s => s.offset)).size,5);
    assert.ok(steps.slice(0,6).every(s => s.pan > 0) && steps.slice(6).every(s => s.pan < 0));
    path.phase += 12*Math.PI;
    tick(.6);
    assert.equal(steps.length,17,"A suspended tab cannot queue contacts");
    ear.x -= 10;
    path.phase += Math.PI;
    tick(.05);
    assert.ok(!loops.size && steps.length === 17);
    ear.x += 10;
    tick(.05);
    assert.ok(loops.has("pik-servo"));
    link.motion = undefined;
    tick();
    assert.ok(!loops.size && steps.length === 17);
  }
  console.log("PASS: PIK foot contacts, five takes, stereo turns, stop, range and pause at 30/60/120 Hz");
}
{
  // The mixer normally runs every 65 ms. Replay must also invalidate a
  // pending decode and fade an audible line between two of those ticks.
  const ctx = { currentTime: 1, state: "running" };
  const ear = listen(0, -END);
  const link = new PikLink();
  link.cue = "wake";
  const lines = [];
  const audio = Object.assign(Object.create(DeckAudio.prototype), {
    ctx, ready: true, nextMix: 0, tunedAt: Infinity, clips: new Map(), loops: new Map(),
    warm() {}, layer() {}, speak(line) { lines.push(line); },
  });
  audio.update(ear);
  assert.equal(lines.length, 0);
  ctx.currentTime += .1;
  audio.update(ear, false, link);
  assert.equal(lines[0].cue, "wake");
  audio.update(ear);
  assert.equal(audio.speech, undefined, "Replay invalidates an in-flight voice request");
  ctx.currentTime += .1;
  audio.update(ear, false, link);
  const gain = { gain: { setTargetAtTime() {} } };
  let stopped;
  audio.ambience = gain;
  lines[1].playing = { gain, source: { stop(time) { stopped = time; } } };
  link.speaking = true;
  link.level = .75;
  audio.update(ear);
  assert.ok(stopped <= ctx.currentTime + .04 && !link.speaking && link.level === 0);
  console.log("PASS: Replay cancels pending and playing PIK dialogue before the next mix tick");
}
{
  const { initialExpedition, interact } = guide;
  assert.equal(guide.actionAt(initialExpedition, "pik"), "wake");
  assert.equal(guidance(initialExpedition, "bridge"), undefined);
  const awake = interact(initialExpedition, "pik");
  const approaching = interact(awake, "reader");
  assert.equal(guidance(approaching, "reader"), undefined);
  const opening = guide.finishReader(approaching, true);
  const past = { ...opening, door: "open" };
  const selecting = guide.consoleEvent(interact(past, "console"), "ready");
  const route = [
    [awake, "bridge", "wake"],
    [awake, "door", "door"], [awake, "reader", "reader"], [opening, "reader", "unlock"],
    [past, "cabins", "passage"], [past, "bay", "bay"], [past, "console", "power"],
    [selecting, "console", "choose"], [selecting, "gate", "back"],
    [interact(selecting,"console",0), "console", "arah"],
    [interact(selecting,"console",0), "gate", "enter"],
  ];
  let bytes = 0;
  const stories = pikTopics.flatMap(topic => topic.stories);
  assert.equal(pikTopics.length, 2);
  assert.equal(new Set(stories).size, 4);
  const archived = ["cubes", "magic", "code"];
  assert.equal(Object.keys(pikLines).length, route.length - 1 + archived.length + stories.length);
  for (const [state, area, expected] of route) {
    assert.equal(guidance({ ...state, online: false }, area), undefined, "Offline PIK must stay silent at " + area);
    const cue = guidance(state,area);
    assert.equal(cue, expected);
    if (cue === "arah") {
      assert.ok(pikRemarks.pikRemarks[cue].length, "Arah uses subtitles only");
      continue;
    }
    assert.ok(!archived.includes(cue));
    assert.ok(pikLines[cue].length);
    const clip = read("public/sound/obrii/pik/" + cue + ".m4a");
    assert.equal(clip.toString("ascii",4,8), "ftyp");
    assert.ok(clip.length > 8000 && clip.includes("mp4a"));
    bytes += clip.length;
  }
  assert.ok(bytes < 400 * 1024);
  let storyBytes = 0;
  for (const cue of stories) {
    assert.ok(pikLines[cue].length && route.every(([, , hint]) => hint !== cue));
    const clip = read("public/sound/obrii/pik/" + cue + ".m4a");
    assert.ok(clip.length > 8000 && clip.includes("mp4a"));
    storyBytes += clip.length;
  }
  assert.ok(storyBytes < 210 * 1024);
  const eye = new PerspectiveCamera(48, 16/9, .15, 100);
  const link = new PikLink();
  const bubble = link.bubble.current = { dataset: {}, offsetWidth: 286, offsetHeight: 80, style: {}, lastElementChild: { style: {} } };
  link.cue = "door";
  for (const [w,h] of [[1440,900],[320,568],[720,340]]) {
    eye.aspect = w/h; eye.updateProjectionMatrix();
    link.head.set(0,-.6,-3);
    link.project(eye,w,h);
    assert.equal(bubble.dataset.mode,"near");
    const near = bubble.style.transform;
    link.head.x = .5;
    link.project(eye,w,h);
    assert.notEqual(bubble.style.transform, near, "Dialogue follows lateral motion of the head");
    assert.ok(bubble.lastElementChild.style.transform.includes("rotate"));
    link.head.z = 3;
    link.project(eye,w,h);
    assert.equal(bubble.dataset.mode,"radio");
    assert.ok(!bubble.style.transform.includes("NaN"));
  }
  console.log("PASS: Silent until activation, 13 hints and 4 on-demand Ukrainian PIK stories, tracked dialogue and offscreen radio");
}
{
  const { terminalGeometry, terminalMaterial } = loadTS("obrii/ship/airlock-terminal.ts");
  const geo = terminalGeometry(), material = terminalMaterial(new Texture());
  assert.ok(geo.index.count / 3 < 450 && geo.groups.length === 0);
  assert.ok(geo.attributes.uv.array.every(x => x >= 0 && x <= 1));
  assert.equal(material.uniforms.stage.value,0);
  geo.computeBoundingBox();
  for (const [i,k] of ["x","y","z"].entries()) {
    assert.ok(geo.boundingBox.max[k] <= guide.reader.half[i] && geo.boundingBox.min[k] >= -guide.reader.half[i]);
  }
  const atlas = read("public/3d-models/obrii/reader.webp");
  assert.ok(atlas.length < 100*1024 && atlas.toString("ascii",8,12) === "WEBP");
  material.dispose(); geo.dispose();
  console.log("PASS: One terminal mesh with a shared display atlas and fitted collision bounds");
}
{
  const { canTargetPik, CompanionTrail, dock } = guide;
  const front = { x: 0, z: 1.16 }, feet = { x: 0, z: 0 };
  const radians = angle => angle * Math.PI / 180;
  assert.ok(canTargetPik(feet, 0, front));
  assert.ok(canTargetPik(feet, radians(-34), front));
  assert.ok(!canTargetPik(feet, radians(38), front));
  assert.ok(canTargetPik(feet, radians(38), front, true), "Keep focus at the edge during a slight turn");
  assert.ok(!canTargetPik(feet, radians(-43), front, true));
  assert.ok(!canTargetPik(feet, Math.PI / 2, front, true), "Side by side");
  assert.ok(!canTargetPik(feet, Math.PI, front, true), "Behind the pilot");
  assert.ok(!canTargetPik(feet, 0, feet));
  assert.ok(!canTargetPik(feet, 0, { x: 0, z: 1.78 }, true), "Gaze never extends the interaction distance");
  const follower = new CompanionTrail();
  for (let step = 1; step <= 180; step++) {
    const player = { x: dock.x, z: dock.z + step / 36 };
    follower.follow(player.x, player.z, 1 / 60, 1);
    assert.ok(!canTargetPik(player, 0, follower), "No buttons while PIK follows");
    if (step > 120) assert.ok(canTargetPik(player, Math.PI, follower), "Turn back to interact");
  }
  // Dead end: the pilot turns back and presses into PIK. It backs out along
  // its own trace instead of trapping the pilot.
  const blocker = new CompanionTrail();
  let pz = dock.z;
  for (let k = 0; k < 240; k++) { pz = dock.z + k / 40; blocker.follow(dock.x, pz, 1 / 60, 1, false, 0, 1); }
  const pressAt = blocker.z + .84;
  for (let k = 0; k < 30; k++) blocker.follow(dock.x, pressAt, 1 / 60, 1, false, 0, 0);
  const before = pressAt - blocker.z;
  for (let k = 0; k < 60; k++) blocker.follow(dock.x, pressAt, 1 / 60, 1, false, 0, -1);
  assert.ok(pressAt - blocker.z > before + .6, "PIK backs off a pilot pressing into it");
  assert.ok(Math.abs(blocker.x - dock.x) < .01, "PIK retreats along ground it already walked");
  assert.ok(Math.abs(Math.atan2(Math.sin(blocker.yaw), Math.cos(blocker.yaw))) < .3, "PIK keeps facing the pilot while backing off");
  for (let k = 0; k < 120; k++) blocker.follow(dock.x, pressAt, 1 / 60, 1, false, 0, 0);
  assert.equal(blocker.yielding, 0);
  // Alarm: PIK stops following and leads to the bridge terminal, round the chair.
  const { alarmPost, detour } = guide;
  // A pilot who walks after PIK, keeping a pace and a half behind it.
  const tail = (pilot, pik, dt = 1 / 60) => {
    const dx = pik.x - pilot.x, dz = pik.z - pilot.z, d = Math.hypot(dx, dz);
    const step = Math.min(Math.max(0, d - 1.4), 3 * dt);
    if (d > 0) { pilot.x += dx / d * step; pilot.z += dz / d * step; }
  };
  {
    const recast = await import("recast-navigation");
    await recast.init();
    const { navMesh } = recast.importNavMesh(new Uint8Array(read("public/3d-models/obrii/pik.navbin")));
    const query = new recast.NavMeshQuery(navMesh);
    const { planPath } = loadTS("obrii/pik/pik-navigation.ts", {
      "recast-navigation": recast, "../ship/expedition": guide, "../tour/journey": { deckHeight },
    });
    const plan = (...args) => planPath(query, ...args);
    for (const {goal} of pikLife.outings) {
      assert.ok(plan(goal,goal,false,true).length, "Unreachable leisure stop " + JSON.stringify(goal));
    }
    for (const hz of [30,60,120]) {
      const brain = new PikBrain(), path = new CompanionTrail(), profile = new learning.PikLearning();
      const pilot = { x: 3.1, z: 2.6 };
      Object.assign(path, { x: 4.26, z: 2.6, plan });
      let frame = 0;
      const tick = (alarm=false, busy=false) => brain.update(++frame/hz,pilot,path,
        {online:true,door:"open",portal:"off"},alarm,busy,1/hz,{x:0,z:0},profile);
      for(let i=0;i<16*hz;i++) tick();
      assert.equal(brain.step,"inspect");
      assert.equal(brain.life.outing.cue,"leaf");
      assert.equal(brain.target,brain.life.outing.look);
      if(hz===30) pilot.x-=.4;
      tick(hz===60,hz===120);
      assert.equal(brain.action,hz===60?"alarm":"follow");
      assert.equal(brain.life.outing,undefined);
      if(hz!==60) assert.equal(path.goal,undefined);
    }
    console.log("PASS: PIK explores a nearby garden and breaks off for movement, alarms and conversation");
    for (const hz of [30, 60, 120]) {
      const dt = 1 / hz;
      // Start inside each room with no player breadcrumbs whatsoever.
      for (const [x, z] of [[-4, 3], [4, 3], [-3.5, 7.7], [4.7, 8.5], [0, 19.6], [0, -22], [dock.x, dock.z]]) {
        const path = new CompanionTrail(), pilot = { x, z: z + 1 };
        let queries = 0;
        path.plan = (...args) => { queries++; return plan(...args); };
        path.x = x;
        path.z = z;
        path.goal = guide.alarmPostFor(path);
        for (let i = 0; i < 40 * hz && !path.arrived; i++) {
          tail(pilot, path, dt);
          const before = { x: path.x, z: path.z };
          path.follow(pilot.x, pilot.z, dt, 2 + i * dt);
          assert.ok(Math.hypot(path.x-before.x, path.z-before.z) <= dt * 3.41, "No corner teleport");
          if (Math.abs(path.z) < .4) assert.ok(Math.abs(path.x) < 1.45, "Through the hatch opening");
          assert.ok(Math.hypot(path.x, path.z + SEAT) > 1.2, "Walk around the chair");
        }
        assert.ok(path.arrived && !path.blocked, "NavMesh from " + x + "," + z);
        assert.equal(queries, 1, "A stationary goal needs one path query");
      }
      const bot = new CompanionTrail();
      Object.assign(bot, { x: -4, z: 3, goal: alarmPost, plan });
      bot.follow(-4, 4, dt, 2, false);
      bot.follow(-4, 4, dt, 2 + dt, true);
      assert.ok(bot.blocked && bot.waiting, "Closing the hatch invalidates the old route");
      bot.follow(-4, 4, dt, 2 + dt * 2, false);
      assert.ok(!bot.blocked && bot.route.length > 0);
      bot.goal = undefined;
      for (let i = 0; i < 8 * hz; i++) bot.follow(4, 3, dt, 3 + i * dt);
      assert.ok(Math.hypot(4 - bot.x, 3 - bot.z) < 1.3, "Follow across two cabins after alarm reset");
      for (let i = 0; i < 8 * hz; i++) bot.follow(-3.5, 7.7, dt, 11 + i * dt);
      assert.ok(Math.hypot(-3.5 - bot.x, 7.7 - bot.z) < 1.3, "Replan when the pilot changes rooms");
    }
    query.destroy();
    navMesh.destroy();
    console.log("PASS: PIK NavMesh, cabin exits, stairs, chair, hatch and changed destinations at 30/60/120 Hz");
  }
  const waiter = new CompanionTrail();
  waiter.x = -1.4; waiter.z = -31;
  waiter.goal = alarmPost;
  for (let k = 0; k < 600; k++) waiter.follow(-1.4, -32.5, 1 / 60, 2);
  const left = Math.hypot(waiter.x + 1.4, waiter.z + 32.5);
  assert.ok(waiter.waiting && !waiter.arrived && left > 3.3 && left < 4, "PIK waits for a pilot left behind instead of running off");
  const leader = new CompanionTrail();
  leader.x = -1.4; leader.z = -31;
  leader.goal = alarmPost;
  let nearest = Infinity;
  const chaser = { x: -1.4, z: -32.5 };
  for (let k = 0; k < 1200 && !leader.arrived; k++) {
    tail(chaser, leader);
    leader.follow(chaser.x, chaser.z, 1 / 60, 2);
    nearest = Math.min(nearest, Math.hypot(leader.x, leader.z + 25.2));
  }
  assert.ok(leader.arrived && Math.hypot(leader.x - alarmPost.x, leader.z - alarmPost.z) < .07, "PIK reaches its post by the terminal in an alarm");
  assert.ok(nearest > 1.2, "PIK walks round the observation chair");
  const mouth = detour({ x: 3, z: -30 }, alarmPost);
  assert.ok(mouth.x === 5.3 && mouth.z === -40.2, "Into the bridge lane only through its mouth");
  assert.deepEqual(detour({ x: 5.3, z: -40.2 }, alarmPost), alarmPost, "Straight down the lane when the chair is not in the way");
  assert.ok(alarmPost.z < -41 && alarmPost.x > 4.6, "The alarm post is in the starboard lane beside the bridge");
  for (let k = 0; k < 60; k++) leader.follow(-1.4, -32.5, 1 / 60, 2);
  assert.ok(leader.arrived, "PIK stays at its post");
  const facing = Math.atan2(-1.4 - leader.x, -32.5 - leader.z);
  assert.ok(Math.abs(Math.atan2(Math.sin(facing - leader.yaw), Math.cos(facing - leader.yaw))) < .2, "PIK waits facing the pilot");
  const bridge = new CompanionTrail();
  bridge.goal = alarmPost;
  for (let k = 0; k < 120; k++) bridge.follow(dock.x, dock.z + k / 60, 1 / 60, 2);
  assert.ok(bridge.z < -41 && !bridge.arrived, "On the bridge PIK keeps following, never cuts through the bulkhead");
  // Either terminal resets the pressure: PIK leads to the one on the pilot's side.
  const { alarmPosts, alarmPostFor } = guide;
  assert.equal(alarmPostFor({ x: -2, z: -30 }), alarmPosts[0], "A pilot on the port side is led to the port terminal");
  assert.equal(alarmPostFor({ x: 2, z: -30 }), alarmPosts[1]);
  assert.equal(alarmPostFor({ x: .3, z: -30 }, alarmPosts[0]), alarmPosts[0], "No flip-flop on the centre line");
  const portMouth = detour({ x: -3, z: -30 }, alarmPosts[0]);
  assert.ok(portMouth.x === -5.3 && portMouth.z === -40.2, "Into the port lane only through its mouth");
  const port = new CompanionTrail();
  port.x = 1.4; port.z = -31;
  port.goal = alarmPosts[0];
  const portPilot = { x: -1.4, z: -32.5 };
  for (let k = 0; k < 1200 && !port.arrived; k++) { tail(portPilot, port); port.follow(portPilot.x, portPilot.z, 1 / 60, 2); }
  assert.ok(port.arrived && Math.hypot(port.x - alarmPosts[0].x, port.z - alarmPosts[0].z) < .07, "PIK reaches the port post too");
  // From a cabin PIK walks back the way it came in, then leads across the hall.
  const cabin = new CompanionTrail();
  cabin.x = 0; cabin.z = -6;
  const walker = { x: 0, z: -6 };
  const route = [[0, -6], [0, -1.5], [0, 1], [0, 7.8], [-3.6, 7.8]];
  for (let i = 1; i < route.length; i++) {
    const [ax, az] = route[i - 1], [bx, bz] = route[i], steps = Math.ceil(Math.hypot(bx - ax, bz - az) / .02);
    for (let k = 1; k <= steps; k++) {
      walker.x = ax + (bx - ax) * k / steps; walker.z = az + (bz - az) * k / steps;
      cabin.follow(walker.x, walker.z, 1 / 60, 2);
    }
  }
  for (let k = 0; k < 120; k++) cabin.follow(walker.x, walker.z, 1 / 60, 2);
  assert.ok(cabin.x < -1 && cabin.z > 6, "PIK followed into the radio room");
  cabin.goal = guide.alarmPostFor(walker);
  let maxX = -Infinity;
  for (let k = 0; k < 4000 && !cabin.arrived; k++) {
    tail(walker, cabin);
    cabin.follow(walker.x, walker.z, 1 / 60, 2);
    if (cabin.z > 0 && cabin.z < 6) maxX = Math.max(maxX, Math.abs(cabin.x));
  }
  assert.ok(cabin.arrived && Math.hypot(cabin.x - cabin.goal.x, cabin.z - cabin.goal.z) < .07, "PIK leads out of a cabin all the way to a terminal");
  assert.ok(maxX < 1.2, "Back through the passage, not through the cabin wall");
  const across = detour({ x: 6.1, z: -44.9 }, alarmPosts[0]);
  assert.ok(across.x === 5.3 && across.z === -40.2, "From one lane to the other back out through its own mouth");
  console.log("PASS: PIK prompts require proximity and pilot facing, with a stable edge during turns");
}
{
  const { actionAt, areaAt, CompanionTrail, dock, interact, targetsAt, canTargetPik } = guide;
  const pik = new CompanionTrail();
  const online = { online: true, door: "open", portal: 0 };
  for (let k = 0; k < 140; k++) pik.follow(dock.x, dock.z + k / 28, 1/60, k/60);
  assert.ok(pik.speed > 0 && pik.phase > 0);
  const { x, z, yaw } = pik;
  const parked = interact(online, "pik");
  pik.park();
  assert.deepEqual([pik.x, pik.z, pik.yaw, pik.speed, pik.phase], [x, z, yaw, 0, 0]);
  assert.deepEqual([parked.online, parked.door, parked.portal], [false, "open", 0]);
  assert.equal(guidance(parked, "gate"), undefined);
  const actions = (state, x, z, facing = Math.atan2(pik.x - x, pik.z - z)) => {
    const targets = targetsAt(state, { area: areaAt(x, z), pikInFocus: canTargetPik({ x, z }, facing, pik) });
    return Array.from(targets, target => actionAt(state, target));
  };
  assert.deepEqual(actions(parked, dock.x, dock.z), [], "No wake prompt at an empty dock");
  assert.deepEqual(actions(parked, x - 1, z), ["wake"]);
  assert.deepEqual(actions(parked, x - 1, z, 0), []);
  const restarted = interact(parked, "pik");
  assert.deepEqual(actions(restarted, x - 1, z), ["sleep"]);
  assert.deepEqual(actions(restarted, x - 1, z, -Math.PI / 2), []);
  for (let k = 0; k < 100; k++) pik.follow(x - 1, z, 1/60, k/60);
  assert.deepEqual([pik.x, pik.z], [x, z], "Do not follow the stale trail after waking");
  assert.deepEqual(actions(online, 0, -SEAT + 2), []);
  assert.deepEqual(actions(parked, 1, -SEAT), ["portfolio"]);
  pik.x = 1;
  pik.z = -SEAT - 1;
  assert.deepEqual(actions(online, 1, -SEAT), ["portfolio", "sleep"]);
  assert.deepEqual(actions(online, 1, -SEAT, 0), ["portfolio"]);
  assert.deepEqual(actions(parked, 1, -SEAT), ["portfolio", "wake"]);
  pik.x = 2.66;
  pik.z = 17.36;
  assert.deepEqual(actions(online, pik.x, pik.z - 1), ["retune", "sleep"]);
  assert.deepEqual(actions(online, pik.x, pik.z - 1, Math.PI), ["retune"]);
  assert.deepEqual(actions({ ...online, terminal: "choose" }, pik.x, pik.z - 1), ["choose"]);
  assert.deepEqual(actions({ ...online, terminal: "approach" }, pik.x, pik.z - 1), []);
  console.log("PASS: PIK parks in place, wakes nearby and shares controls with the chair and console");
}
{
  const { dock, reader, initialExpedition, CompanionTrail, interact, areaAt, actionAt, destinations } = guide;
  const start = initialExpedition;
  assert.equal(areaAt(0, -END), "bridge");
  assert.equal(interact(start, "bridge"), start);
  assert.equal(interact(start, "console"), start);
  assert.ok(guide.canTargetPik({ x: dock.x - 1, z: dock.z }, Math.PI / 2, dock));
  const awake = interact(start, "pik");
  assert.ok(awake.online && !start.online);
  assert.equal(actionAt(awake, "pik"), "sleep");
  const bridgeWalk = new CompanionTrail();
  for (let k=0; k<180; k++) bridgeWalk.follow(Math.min(6.7,dock.x+k/24), -48.4, 1/60, k/60);
  assert.ok(bridgeWalk.x > 4.32 && Math.abs(bridgeWalk.y - .28) < .001, "Climb the raised bridge platform");
  assert.equal(interact(awake, areaAt(0, -.4)), awake);
  const approaching = interact(awake, areaAt(reader.x + .42, -.92));
  assert.equal(approaching.door, "approaching");
  assert.equal(actionAt(approaching, "reader"), undefined, "No repeated E while reaching");
  assert.equal(interact(approaching, "reader"), approaching);
  assert.equal(guide.finishReader(approaching, false).door, "locked");
  assert.equal(guide.finishReader(start, true), start, "Ignore a late touch after replay");
  // Approach the locked hatch at a run and let the companion catch up.
  // The player needs space to back up before sidestepping to the scanner.
  const waiting = new CompanionTrail();
  const wall = { x: -1.12, z: -.355 };
  for (let i = 0; i < 960; i++) waiting.follow(wall.x, Math.min(wall.z, -48 + 4.4*i/60), 1/60, 2, true);
  const motion = new ReaderMotion(() => {});
  for (let i = 0; i < 120; i++) {
    const drive = motion.drive(wall, 0, true, 1/60);
    if (i === 0) assert.ok(motion.steppingBack);
    wall.x += drive.vx/60;
    wall.z += drive.vz/60;
    waiting.follow(wall.x, wall.z, 1/60, 2, true);
    assert.ok(Math.hypot(waiting.x-wall.x, waiting.z-wall.z) > guide.pilotRadius + guide.companionBody.radius);
  }
  assert.ok(Math.hypot(wall.x-stance.x, wall.z-stance.z) < .015);
  for (let i = 0; i < 300; i++) waiting.follow(-.75, Math.min(2, stance.z+i/60), 1/60, 2, false);
  assert.ok(waiting.z > 0, "PIK follows again after the door opens");
  const opening = guide.finishReader(approaching, true);
  assert.equal(opening.door, "opening");
  const open = { ...opening, door: "open" };
  const consoleArea = areaAt(2.58, 16.32), gate = areaAt(0, 19.48);
  assert.equal(actionAt(open, gate), undefined);
  assert.equal(interact(open, consoleArea, 1), open);
  const approach = interact(open, consoleArea);
  assert.equal(approach.terminal, "approach");
  assert.equal(interact(approach, consoleArea, 0), approach);
  assert.equal(guide.consoleEvent(approach, "done").terminal, undefined);
  const stepBack = guide.consoleEvent(approach, "cancel");
  assert.equal(stepBack.terminal, "leave", "Escape during startup walks the pilot away");
  assert.equal(stepBack.portal, approach.portal);
  assert.equal(guide.consoleEvent(start, "ready"), start);
  const selecting = guide.consoleEvent(approach, "ready");
  assert.equal(selecting.terminal, "choose");
  assert.equal(guide.consoleEvent(selecting, "cancel").portal, "off");
  assert.equal(interact(selecting, "bay", 1), selecting);
  assert.equal(interact(selecting, consoleArea, 99), selecting);
  const routes = read("src/config/router-config.tsx") + read("src/config/experimental/three-game-demos.registry.ts");
  assert.deepEqual(Array.from(destinations, d => d.path), ["/game"]);
  for (const old of [1, 2, 3]) assert.equal(interact(selecting, consoleArea, old), selecting);
  assert.equal(guidance(interact(selecting, consoleArea, 0), "console"), "arah");
  for (const [i, destination] of destinations.entries()) {
    assert.ok([destination.path, destination.path.slice(1)].some(path => routes.includes('"' + path + '"')));
    const image = read("public" + destination.image);
    assert.ok(image.length < 65000 && image.readUInt16BE(0) === 0xffd8);
    assert.equal(typeof destination.load, "function");
    if (destination.entryModel) assert.equal(read("public" + destination.entryModel).subarray(0,4).toString(), "glTF");
    const leaving = interact(selecting, consoleArea, i);
    assert.equal(actionAt(leaving, gate), undefined);
    assert.equal(guide.atPortal(leaving, 0, 19.4), false);
    const selected = guide.consoleEvent(leaving, "done");
    assert.equal(selected.portal, i);
    assert.equal(actionAt(selected, gate), "enter");
    assert.equal(guide.atPortal(selected, 0, 19.2), true);
    for (const [x, z] of [[0, 18.85], [-1.45, 19.4], [1.45, 19.4], [0, 20.3]]) {
      assert.equal(guide.atPortal(selected, x, z), false);
    }
    assert.equal(actionAt(selected, consoleArea), "retune");
    const retune = guide.consoleEvent(interact(selected, consoleArea), "ready");
    assert.equal(guide.atPortal(retune, 0, 19.4), false);
    assert.equal(retune.preview, i);
    const cancel = guide.consoleEvent({ ...retune, preview: (i+1)%destinations.length }, "cancel");
    assert.equal(cancel.portal, i, "Browsing does not change the committed route");
    assert.equal(cancel.preview, undefined);
  }
  for (const fps of [30, 60, 120]) {
    const path = new CompanionTrail();
    let x = dock.x - .9, z = dock.z, time = 0;
    const tick = () => {
      const oldX = path.x, oldZ = path.z;
      time += 1 / fps;
      path.follow(x, z, 1 / fps, time);
      assert.ok(Math.hypot(path.x-oldX, path.z-oldZ) <= 5.6/fps + 1e-6);
      const clearance = guide.companionBody.radius + guide.pilotRadius;
      assert.ok(Math.hypot(path.x-x,path.z-z) >= Math.min(clearance, Math.hypot(oldX-x,oldZ-z)) - 1e-6,
        "On a U-turn PIK must not push into the pilot");
      if (Math.abs(path.z) < .25) assert.ok(Math.abs(path.x) < 1.86, "Follow through the hatch");
      if (Math.abs(path.x - 2.2) < .17 && path.z > 0 && path.z < 10) {
        assert.ok(Math.abs(path.z - 2.6) < .92, "Pass the cabin door instead of cutting its corner");
      }
    };
    for (const [tx,tz] of [[1,-4],[0,1],[.2,2.6],[4.7,2.6],[.2,2.6],[0,15],[0,19.6]]) {
      const steps = Math.ceil(Math.hypot(tx-x,tz-z) * fps/4.4);
      const dx=(tx-x)/steps, dz=(tz-z)/steps;
      for (let i=0;i<steps;i++) { x+=dx; z+=dz; tick(); }
    }
    for (let i=0; i<fps*2; i++) tick();
    assert.ok(Math.abs(path.z - 18.44) < .12 && Math.abs(path.y - .78) < .025);
    assert.ok(path.speed < .01);
  }
  const robot = read("public/3d-models/obrii/pik.glb");
  const { scene } = await new GLTFLoader().register(() => ({
    name: "PikTest", loadTexture: async () => new Texture(),
  })).parseAsync(new Uint8Array(robot).buffer, "");
  const pik = scene.getObjectByName("PIK");
  assert.ok(pik.isSkinnedMesh && robot.length < 512 * 1024 && pik.geometry.index.count / 3 < 6000);
  for (const bone of ["Frame","Visor","ArmL","ArmR","HipL","HipR","KneeL","KneeR","FootL","FootR"]) {
    assert.ok(pik.skeleton.getBoneByName(bone));
  }
  console.log("PASS: PIK rig, full route at 30/60/120 Hz, reader, portal interlocks and Arah as the only route");
}

const { earthMaps, earthMaterial, updateEarthMotion } = loadTS("obrii/deck/earth-material.ts");
const { earthConfig } = loadTS("sci-fi/ship/earth.config.ts");
const glazing = loadTS("obrii/deck/glazing.ts");
const { observationGeometry, glassColliders, bridgePods, deckBarriers, constrainWindowCamera } = glazing;
const { createDeckCamera, sillGroups } = loadTS("obrii/deck/deck-camera.ts", {
  "./glazing": glazing,
  "../../../character-controller/carry/carry-store": loadTS("../character-controller/carry/carry-store.ts"),
});
const laminate = read("public/3d-models/obrii/laminate.webp");
assert.ok(laminate.length < 40 * 1024);
assert.equal(laminate.readUInt16LE(26) & 0x3fff, 512);
assert.equal(laminate.readUInt16LE(28) & 0x3fff, 512);
const { earthMapWidths } = loadTS("obrii/deck/earth-material.ts");
{
  const paths = earthMaps();
  const widths = Object.values(earthMapWidths);
  assert.deepEqual(widths, [4096, 2048, 2048], "A sharp surface on phones too; lights and weather stay lighter");
  assert.equal(new Set(paths).size, 3);
  let bytes = 0;
  const textures = paths.map((url, i) => {
    const data = read("public" + url);
    assert.equal(data.toString("ascii", 8, 16), "WEBPVP8 ");
    assert.equal(data.readUInt16LE(26) & 0x3fff, widths[i]);
    assert.equal(data.readUInt16LE(28) & 0x3fff, widths[i] / 2);
    bytes += data.length;
    return new Texture();
  });
  assert.ok(bytes < 1150 * 1024, "Keep the three maps within their download budget");
  const wear = new Texture();
  const material = earthMaterial(new Vector3(), 100, new Vector3(1, 0, 0), [...textures, wear]);
  assert.ok(!material.transparent && material.depthWrite);
  assert.equal(material.uniforms.wearMap.value, wear);
  assert.equal(wear.format, RedFormat);
  assert.ok(wear.generateMipmaps && wear.wrapS === RepeatWrapping && wear.wrapT === RepeatWrapping);
  assert.equal(textures[0].colorSpace, SRGBColorSpace);
  assert.equal(textures[1].format, RedFormat);
  assert.equal(textures[2].format, RGFormat);
  assert.ok(textures.every(texture => !texture.generateMipmaps && texture.wrapS === RepeatWrapping));
  const { rotationSpeed, cloudSpeed } = earthConfig.shader;
  const { rotation, cloudFlow } = material.uniforms;
  const tau = Math.PI * 2;
  const drift = cloudFlow.value;
  updateEarthMotion(material, 10, rotationSpeed, 0);
  assert.ok(rotation.value > 0 && drift.lengthSq() === 0, "No wind leaves the clouds co-rotating with Earth");
  const land = rotation.value;
  updateEarthMotion(material, 10, rotationSpeed, cloudSpeed);
  assert.equal(rotation.value, land, "Wind cannot shift the continents");
  assert.ok(drift.x > 0 && drift.y > 0 && drift.x + drift.y < land * .5, "Wind adds a modest lead to both layers");
  assert.ok(drift.z > 0, "Cloud shapes should evolve");
  // Compare phases on a circle just before and after each wrapping boundary.
  const phases = seconds => {
    updateEarthMotion(material, seconds, rotationSpeed, cloudSpeed);
    return [rotation.value, drift.x, drift.y, drift.z / tau];
  };
  for (const rate of [1, 3 * cloudSpeed, 2 * cloudSpeed, 256 * cloudSpeed]) {
    const wrap = tau / (rotationSpeed * rate);
    const before = phases(wrap - 1 / 60), after = phases(wrap + 1 / 60);
    after.forEach((phase, i) => {
      assert.ok(phase >= 0 && phase < 1);
      const delta = (phase - before[i] + 1) % 1;
      assert.ok(delta > 0 && delta < .001, "No jump or reversal at the texture seam");
    });
  }
  assert.equal(cloudFlow.value, drift, "Reuse the wind vector across frames");
  material.dispose();
  wear.dispose();
  textures.forEach(texture => texture.dispose());
}
{
  function checkOrbit(camera, target, eye) {
    camera.position.copy(eye);
    constrainWindowCamera(camera, target);
    const offset = camera.position.clone().sub(target);
    assert.ok(offset.length() <= eye.distanceTo(target) + 1e-8);
    assert.ok(offset.normalize().dot(eye.clone().sub(target).normalize()) > 1 - 1e-8, "Preserve orbit angle");
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const samples = [camera.position];
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      samples.push(new Vector3(x, y, -1).unproject(camera));
    }
    for (const p of samples) {
      assert.ok(p.z > -50.08, "Eye and near plane must stay inside the bow");
      if (p.z <= -16.8) assert.ok(Math.abs(p.x) < (p.z < -45.54 ? 8.27 : 7.49), "Side glazing clipped");
    }
  }

  // A fast turn can put the eye beyond the pane, or only clip a corner of the frame.
  const camera = new PerspectiveCamera(48, 1.49, CAMERA_NEAR, CAMERA_FAR);
  const pilot = new Vector3(2.02, 1.56, -49.48);
  for (const z of [-50.105, -50.04]) checkOrbit(camera, pilot, new Vector3(.15, 2.34, z));
  const clear = new Vector3(.15, 2.34, -49.85);
  checkOrbit(camera, pilot, clear);
  assert.ok(camera.position.equals(clear), "Do not shorten an unobstructed orbit");

  for (const aspect of [9 / 16, 1.49, 16 / 9, 21 / 9, 32 / 9]) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    for (const x of [-1, 1]) for (const [width, z] of [[2, -49.59], [7.92, -48], [7.87, -46.18], [7.14, -45.31], [7.14, -25.2]]) {
      const target = new Vector3(x * width, 1.64, z);
      for (const pitch of [-.5, 0, .38]) for (let i = 0; i < 32; i++) {
        const eye = new Vector3().setFromSphericalCoords(5, Math.PI / 2 + pitch, i * Math.PI / 16).add(target);
        checkOrbit(camera, target, eye);
      }
    }
  }
  console.log("PASS: Front and side window camera orbits, including grazing angles and near-plane corners");
}

const { PAD_RADIUS, PAD_HEIGHT, projectorGeometry, projectorMaterial } = loadTS("obrii/projectors/projector-base.ts", paint);
const motionPreference = { matches: false };
const { skillVolume } = loadTS("obrii/projectors/skill-volume.ts", {
  ...paint, "./plot-cloud": plotCloud,
  "./dream-map": loadTS("obrii/projectors/dream-map.ts"),
  "./sky-arena": loadTS("obrii/projectors/sky-arena.ts"),
  "./kernel-fields": loadTS("obrii/projectors/kernel-fields.ts"),
  "./ixlayer-helix": loadTS("obrii/projectors/ixlayer-helix.ts"),
  "./code-sheet": loadTS("obrii/projectors/code-sheet.ts"),
}, { matchMedia: () => motionPreference });
const { projectionLight } = loadTS("obrii/projectors/projection-light.ts", paint);
const primary = theme.ThemePalette.dark.primary;
const base = projectorMaterial(new Vector3());
assert.equal("#" + base.uniforms.accent.value.getHexString(), primary);
base.dispose();
for (const ring of [true, false]) {
  const beam = projectionLight({ value: 0 }, ring);
  assert.equal("#" + beam.uniforms.accent.value.clone().convertSRGBToLinear().getHexString(), primary);
  beam.dispose();
}

// Only the physical rim should block the pilot. The outer band is light spill.
const pad = projectorGeometry();
const rim = pad.getAttribute("position");
const finish = pad.getAttribute("finish");
let height = 0, radius = 0;
for (let i = 0; i < rim.count; i++) {
  if (finish.getX(i) < -3.5) continue;
  height = Math.max(height, rim.getY(i));
  radius = Math.max(radius, Math.hypot(rim.getX(i), rim.getZ(i)));
}
assert.ok(Math.abs(height - PAD_HEIGHT) < 1e-6 && height < .08);
assert.ok(Math.abs(radius - PAD_RADIUS) < 1e-6 && radius * 2 < 1.1);
assert.ok(pad.index.count / 3 <= 512);

for (const { kind } of chapters) {
  const reveal = { value: 1 };
  const time = { value: 0 };
  const volume = skillVolume(kind, time, reveal);
  const { beads, gather } = volume;
  assert.ok(beads.isPoints && !beads.children.length && beads.userData.camExcludeCollision,
    kind + " uses one point draw without colliders");
  const bounds = new Box3().setFromObject(beads).getSize(new Vector3());
  const minWidth = kind === "dna" ? .36 : .7;
  assert.ok(bounds.x > minWidth && bounds.x <= 1.2 && bounds.y > 0 && bounds.y < 1.15 && bounds.z <= 1.2, kind);
  const { geometry, material } = beads;
  assert.equal(material.uniforms.gather, gather);
  assert.equal(material.uniforms.time, time);
  assert.equal(material.uniforms.reveal, reveal);
  assert.equal(material.uniforms.accent.value, palette.accentSRGB);
  assert.ok(material.transparent && material.depthWrite, "Occlude rear beads without painting their square corners");
  const signal = geometry.getAttribute("signal"), positions = geometry.getAttribute("position");
  assert.equal(signal.count, positions.count);
  assert.ok(signal.count > 300 && signal.count <= 2600, kind + " bead budget " + signal.count);
  // Exercise the actual tour rotations, including a full turn of the helix.
  for (time.value = 0; time.value <= 21; time.value += .25) {
    volume.orient();
    const projected = new Box3().setFromObject(beads, true);
    assert.ok(projected.min.y > -.8 && projected.max.y < .64, kind + " stays between pad and caption");
    assert.ok(projected.max.x - projected.min.x > .8, kind + " stays legible when turning");
    if (kind === "terrain") {
      assert.equal(beads.rotation.x, .46);
      assert.equal(beads.rotation.y, -.35 + .27 * Math.sin(time.value * .32));
    }
  }
  const roles = geometry.getAttribute("role");
  if (roles) assert.equal(roles.count, positions.count);
  if (kind === "terrain") {
    const samples = plotCloud.terrainSamples();
    assert.equal(signal.count, samples.length);
    samples.forEach(({ x, z, h, shade }, i) => {
      assert.equal(positions.getX(i), Math.fround(x * .34));
      assert.equal(positions.getY(i), Math.fround((h - .13) * .62));
      assert.equal(positions.getZ(i), Math.fround(z * .56));
      assert.equal(signal.getX(i), Math.fround(shade));
      assert.equal(signal.getY(i), Math.fround(3.3));
    });
  }
  if (kind === "frontend") assert.ok(bounds.z > .17 && bounds.y > .65, "Curled code sheet");
  if (kind === "dna") {
    assert.ok(material.defines.DNA && bounds.y > 1 && Math.max(bounds.x, bounds.z) < .5);
    assert.ok(!roles, "Only the two ribbons and their rungs");
  }
  if (kind === "telemetry") {
    assert.ok(material.defines.TELEMETRY && bounds.z > .8 && bounds.y > .2);
    const trace = roles.array.filter(r => r > 0);
    assert.ok(trace.length > 30 && trace[0] === 1 && trace.at(-1) === 255);
    assert.ok(trace.every((r, i) => !i || r > trace[i - 1]), "GPS sweep follows the track in order");
  }
  if (kind === "arena") {
    assert.ok(material.defines.ARENA && [1, 2, 3].every(r => roles.array.includes(r)),
      "Path, portal and floating reward");
  }
  if (kind === "city") {
    assert.ok(material.defines.CITY && bounds.x > 1.1);
    assert.equal(roles.array.filter(r => r === 1).length, 1, "One enlarged damage symbol");
    assert.ok(roles.array.filter(r => r === 2).length >= 3);
    for (let i = 0; i < roles.count; i++) {
      if (roles.getX(i)) assert.ok(Math.abs(positions.getY(i)) < .13, "DREAM pulses stay on the map");
    }
  }
  for (let i = 0; i < signal.count; i++) {
    assert.ok(signal.getX(i) > 0 && signal.getX(i) <= 1, kind + " brightness");
    assert.ok(signal.getY(i) > 0 && signal.getY(i) <= 5, kind + " diameter");
    assert.ok(signal.getZ(i) >= 0 && signal.getZ(i) < 1, kind + " assembly seed");
  }
  // A bookmark can light the pad instantly. The first particles should still
  // take flight, and pausing the scroll must not leave the symbol unfinished.
  for (const fps of [30, 60, 120]) {
    volume.updateGather(false, 1 / fps);
    assert.equal(gather.value, 0, "Rearm on leaving the projector");
    for (let frame = 1; frame <= fps * 1.2; frame++) {
      volume.updateGather(true, 1 / fps);
      if (frame === fps / 2) assert.ok(gather.value > .4 && gather.value < .5);
      if (frame === fps) assert.ok(gather.value > .85 && gather.value < 1);
    }
    assert.equal(gather.value, 1);
    assert.equal(reveal.value, 1, "Assembly does not retime the light or caption");
  }
  volume.updateGather(false, 0);
  motionPreference.matches = true;
  volume.updateGather(true, 1 / 60);
  assert.equal(gather.value, 1, "Skip the spiral for reduced motion");
  motionPreference.matches = false;
  volume.dispose();
}
console.log("PASS: Six particle assemblies at 30/60/120 Hz, re-entry and reduced motion");

const deck = read("public/3d-models/obrii/deck.glb");
const illumination = loadTS("obrii/deck/deck-light.ts", {"./deck-layout.ts":layout});
const equipment = loadTS("obrii/deck/equipment.ts", {"./deck-light": illumination, "./deck-layout": layout});
{
  // Exercise the same frame callback as Play, including entry from the
  // airlock, both contacts, the dark interval and returning to the tour.
  let frame, unmount;
  const { CableSparks } = loadTS("obrii/cables/cable-sparks.tsx", {
    "../deck/deck-layout":layout,
    "@react-three/fiber":{useFrame:fn=>{frame=fn;}},
    react:{useMemo:make=>make(),useEffect:effect=>{unmount=effect();}},
  }, { matchMedia:()=>motionPreference });
  for(const hz of [30,60,120]) {
    const ear={x:0,z:-1}, arc=new Vector4(0,0,0,0), sounds=[];
    const trip={arc,audio:{spark:(_,p)=>sounds.push(p)}};
    const lines=CableSparks({trip,ear}).props.object;
    for(let i=0;i<hz;i++)frame(null,1/hz);
    assert.ok(!lines.visible && !sounds.length && arc.w===0);
    ear.z=5;
    for(const [i,{tip}] of layout.wiring.entries()) {
      motionPreference.matches=i===1;
      for(let j=0;!lines.visible && j<3*hz;j++)frame(null,1/hz);
      assert.ok(lines.visible && arc.w>0);
      assert.ok(i===0 ? arc.w>1 : arc.w<.2, "Respect reduced motion");
      assert.equal(sounds.length,i+1);
      assert.deepEqual(lines.position.toArray(),[...tip]);
      assert.deepEqual(arc.toArray().slice(0,3),[...sounds[i]]);
      if(i===0) {
        for(let j=0;j<1.2*hz;j++)frame(null,1/hz);
        assert.ok(!lines.visible && arc.w===0);
      }
    }
    unmount();
    assert.equal(arc.w,0);
    motionPreference.matches=false;
  }
  console.log("PASS: Both wire tips, local arc light, sound timing and reduced motion at 30/60/120 Hz");
}
let stops;
{
  // Look through the actual hull with front-face culling, as the follow camera does.
  const { scene: hull } = await new GLTFLoader().register(() => ({
    name: "DeckTest", loadTexture: async () => new Texture(),
  })).parseAsync(new Uint8Array(deck).buffer, "");
  stops = Array.from(placeStations(hull, chapters));
  hull.updateMatrixWorld(true);
  assert.equal(hull.getObjectByName("ObservationChair").position.z, -SEAT);
  assert.equal(hull.getObjectByName("WalkStart").position.z, -START);
  for (const stop of stops) assert.equal(hull.getObjectByName("Hologram_" + stop.module.id).position.z, -stop.distance);
  const chamber = read("public/3d-models/obrii/cabin.glb");
  const { scene: collection } = await new GLTFLoader().register(() => ({
    name: "EXT_texture_webp", loadTexture: async () => new Texture(),
  })).parseAsync(new Uint8Array(chamber).buffer, "");
  {
    const map = new Texture();
    const clone = hull.clone(true), arc = new Vector4(0,0,0,0);
    const art = collection.clone(true), lights = equipment.deckActivity(clone, map, art, arc);
    const material = clone.getObjectByName("Radio").material;
    assert.notEqual(material,hull.getObjectByName("Radio").material);
    assert.equal(material.lightMap,map);
    assert.ok(map.channel===1 && map.colorSpace===SRGBColorSpace && !map.flipY && !map.generateMipmaps);
    const bytes = read("public/3d-models/obrii/illumination.webp");
    const image = await loadImage(bytes);
    assert.ok(bytes.length < 160*1024 && image.width===1024 && image.height===1024);
    const ctx = createCanvas(1024,1024).getContext("2d");
    ctx.drawImage(image,0,0);
    const imageData = ctx.getImageData(0,0,1024,1024).data;
    const texel = (u,v) => {
      const i = 4*(1024*Math.floor(v*1024)+Math.floor(u*1024));
      return new Color().setRGB(imageData[i]/255,imageData[i+1]/255,imageData[i+2]/255,SRGBColorSpace)
        .multiplyScalar(material.lightMapIntensity / Math.PI).toArray();
    };
    assert.ok(texel(0,0).every(c=>Math.abs(c-1)<.04), "Unmapped lights keep their brightness");
    for(const room of ["Gallery","GateHall","Bridge","Garden","Passage","Berth","Cafe","Roof"]) {
      assert.equal(clone.getObjectByName(room).material,material);
    }
    // Locate floor centres via the loaded UVs, including sparse normalized
    // data. An inverted map would mix unrelated rooms on adjacent tiles.
    function floor(room,x,z) {
      const {attributes:{position,uv1},index} = clone.getObjectByName(room).geometry;
      let nearest=Infinity, sample;
      for(let i=0;i<index.count;i+=6) {
        const ids=[...new Set(index.array.slice(i,i+6))];
        if(ids.length!==4 || ids.some(k=>position.getY(k)>.01 || uv1.getX(k)===0)) continue;
        const average = (attr,dim)=>ids.reduce((sum,k)=>sum+attr.getComponent(k,dim),0)/4;
        const d = Math.hypot(x-average(position,0),z-average(position,2));
        if(d>=nearest)continue;
        nearest=d;
        sample=texel(average(uv1,0),average(uv1,1));
      }
      assert.ok(nearest<.65,room+" must have mapped floor tiles");
      return sample;
    }
    const garden=floor("Garden",4,2.6), cafe=floor("Cafe",4,6.76), radio=floor("Radio",-5,7.8);
    assert.ok(garden[1]>garden[0]*1.5 && garden[1]>garden[2]);
    assert.ok(cafe[0]>cafe[1] && cafe[1]>cafe[2]*1.2);
    assert.ok(radio[2]>radio[0]*1.25);
    const key = new Vector3();
    const [lx,base,lz] = layout.deskLamp.position;
    const centre = new Vector3(lx,base+layout.deskLamp.half[1],lz);
    assert.ok(illumination.deskEmitter.source.distanceTo(centre)<.001);
    const nearLamp = illumination.deckLight(new Color(),lx+.18,base,lz,key);
    assert.ok(key.x<0 && key.y>0 && nearLamp.r>2*nearLamp.b, "Warm light from the crystal reaches the desk");
    const desk = clone.getObjectByName("Berth").geometry.attributes;
    const topIds = Array.from({length:desk.position.count},(_,i)=>i)
      .filter(i=>Math.abs(desk.position.getY(i)-base)<.015 && desk.uv1.getX(i)>0);
    const anchor = topIds[0];
    const deskAt = (x,z) => texel(
      desk.uv1.getX(anchor)+(z-desk.position.getZ(anchor))*65/1024,
      desk.uv1.getY(anchor)+(x-desk.position.getX(anchor))*65/1024);
    const pool = deskAt(lx+.17,lz);
    assert.ok(pool[0]>1.5 && pool[0]>2*pool[2] && deskAt(lx,lz)[0]<pool[0]*.5,
      "The baked desk has a warm pool beside the lamp and shade under its foot");
    const bright = illumination.deckLight(new Color(),4.17,.851,6.62,key);
    const blocked = illumination.deckLight(new Color(),4.17,.851,6.62,undefined,()=>0);
    const corner = illumination.deckLight(new Color(),2.85,.851,7.96);
    assert.ok(key.y>.9 && key.x<0 && bright.r>10*Math.max(blocked.r,corner.r), "The pendant casts down onto the table");
    const { position,uv1 } = clone.getObjectByName("Cafe").geometry.attributes;
    const top=[];
    for(let i=0;i<position.count;i++) {
      if (Math.abs(position.getY(i)-.851)<.001 && uv1.getX(i)>0) top.push(i);
    }
    assert.ok(top.length>40, "Map the entire rounded tabletop");
    const left = top.reduce((a,b)=>position.getX(a)<position.getX(b)?a:b);
    const far = top.reduce((a,b)=>position.getZ(a)>position.getZ(b)?a:b);
    const shadeAt = (x,z)=>texel(uv1.getX(far)+(z-position.getZ(far))*65/1024,
      uv1.getY(left)+(x-position.getX(left))*65/1024)[0];
    assert.ok(shadeAt(4.136,6.9)<.4*shadeAt(4.136,6.55), "Book casts a shadow on the table");
    console.log("PASS: Directional work light and shadows from personal items in the baked map");
    for (const z of [1.76,3.7,5.81,7.58,9.32]) {
      assert.ok(Math.max(...floor("Passage",.56,z))<.035, "No powered light in the service passage");
    }
    console.log("PASS: Baked room colours, unpowered corridor and neutral indicator texel");
    for(const room of ["Hull","PortalSurface"]) {
      assert.equal(clone.getObjectByName(room).material,hull.getObjectByName(room).material);
    }
    const program = { ...ShaderLib.basic, uniforms: {} };
    material.onBeforeCompile(program);
    assert.equal(program.uniforms.panelTime,lights.time);
    assert.equal(program.uniforms.arc.value,arc);
    const attachments = { ...ShaderLib.basic, uniforms: {} };
    art.getObjectByName("Prints_Passage").material.onBeforeCompile(attachments);
    assert.equal(attachments.uniforms.arc.value,arc);
    for (const room of ["Passage", "Garden", "Radio", "Cafe", "Gallery", "Berth"]) {
      const name = "Prints_" + room;
      assert.equal(art.getObjectByName(name).material, art.getObjectByName("Prints_Passage").material);
      assert.notEqual(art.getObjectByName(name).material, collection.getObjectByName(name).material);
    }
    assert.equal(attachments.uniforms.torchPos.value, equipment.torchBeam.position);
    assert.equal(attachments.uniforms.torchDir.value, equipment.torchBeam.direction);
    assert.match(attachments.fragmentShader, /outgoingLight \*= ambientPrint \+ torchLight\(\)/);
    console.log("PASS: All six print batches receive the deck flashlight independently of passage lighting");
    assert.match(program.vertexShader,/vPanel = equipment/);
    assert.match(program.fragmentShader,/diffuseColor.rgb = activity/);
    lights.dispose();
    console.log("PASS: All equipment shares one animated material without modifying cached deck or aperture");
  }
  {
    const { fitCollection } = equipment;
    const { captions, facingNote } = loadTS("obrii/tour/keepsakes.ts");
    const clone = hull.clone(true);
    const { album, art, dispose } = fitCollection(clone, collection);
    assert.ok(chamber.length < 400*1024 && art.children.length <= 6);
    assert.equal(new Set(art.children.map(m => m.material.map)).size, 1);
    for (const tag of ["EXIF", "XMP ", "IMG_", "/Users/"]) {
      assert.ok(!chamber.includes(tag), "No source photo metadata in the cabin");
    }
    const { notes } = album;
    assert.deepEqual(new Set(notes.map(n => n.topic)), new Set(Object.keys(captions)));
    for (const {rect:[x,y,w,h]} of notes) {
      assert.ok(x>=0 && y>=0 && w>0 && h>0 && x+w<=2048 && y+h<=1024);
    }
    const topic = (x,z,yaw) => facingNote(notes,x,z,yaw)?.topic;
    assert.equal(topic(-4.54,2.43,-Math.PI/2), "print");
    assert.equal(topic(-4.79,2.15,Math.PI), "ride");
    assert.equal(topic(-1.6,4.64,-Math.PI/2), "start");
    assert.equal(topic(-1.6,4.64,0), undefined);
    assert.equal(topic(-2.65,4.64,Math.PI/2), undefined, "No prompts through the cabin wall");
    assert.equal(topic(4.62,2.98,Math.PI/2), "quiet");

    const [u,v,w,h] = JSON.parse(read("outputs/obrii/three/source/uv.json")).keys;
    let removed = 0;
    for (const [name, cuts] of Object.entries(collection.userData.replaced)) {
      const prev = hull.getObjectByName(name).geometry;
      const next = clone.getObjectByName(name).geometry;
      // The Berth also replaces the 30 triangles of the original desk lamp.
      const lampFaces = name === "Berth" ? 30 : 0;
      assert.equal(prev.index.count-next.index.count, 3*(cuts.length + lampFaces));
      assert.equal(prev.attributes.position, next.attributes.position);
      assert.equal(prev.index.array.BYTES_PER_ELEMENT, next.index.array.BYTES_PER_ELEMENT);
      const uv = prev.attributes.uv;
      const painted = i => {
        const k = prev.index.getX(i), x = uv.getX(k)*2048, y = uv.getY(k)*1024;
        return x>=u && x<=u+w && y>=v && y<=v+h;
      };
      for (let i=0; i<prev.index.count; i+=3) if(painted(i) && painted(i+1) && painted(i+2)) {
        assert.ok(cuts.includes(i));
        removed++;
      }
    }
    assert.equal(removed, 2*(layout.workstations.length+1), "Every painted keyboard is removed, including the portal");
    const deskKeys = layout.workstations.filter(k=>k.y===layout.radioDesk);
    assert.equal(deskKeys.length, 3);
    const details = hull.getObjectByName("CrewDetails");
    const paper = new Vector3();
    let corners=0;
    for (let i=0; i<details.geometry.attributes.position.count; i++) {
      paper.fromBufferAttribute(details.geometry.attributes.position, i).applyMatrix4(details.matrixWorld);
      if (paper.x < -6.09 || paper.x > -5.3 || paper.y < .958 || paper.y > .99 || paper.z < 6 || paper.z > 9.25) continue;
      for (const keys of deskKeys) {
        assert.ok(Math.abs(paper.z - keys.z) > .401 * keys.scale + .015, "Free space between paper and keycaps");
      }
      corners++;
    }
    assert.ok(corners>=12, "Check both papers including the fold");
    const frames=art.getObjectByName("Prints_Passage");
    const passage=clone.getObjectByName("Passage"), stairs=clone.getObjectByName("GateHall");
    const ray=new Raycaster();
    // Each probe crosses the original lens, then the new metal housing
    // within the lens thickness. The housing must reach the surface behind it.
    function mounted(mesh,origin,direction) {
      ray.set(new Vector3(...origin),new Vector3(...direction));
      ray.far=.5;
      const [lens,wall]=ray.intersectObject(mesh);
      const mount=ray.intersectObject(frames);
      assert.ok(lens && wall && mount.length>=2, "Missing lens, mount or wall at "+origin);
      const depth=mount[0].distance-lens.distance;
      assert.ok(depth>.002 && depth<.018 && mount.at(-1).distance>wall.distance,
        "Detached light at "+origin);
    }
    for(const s of [-1,1]) {
      for (const bay of [2.6,7.8]) {
        mounted(passage,[s*1.87,1.63,bay-1.31*s],[s,0,0]);
        for(const end of [-1,1]) mounted(passage,[s*1.75,1.85,bay+end],[s,0,0]);
      }
      mounted(passage,[s*1.94,2.12,-.54],[0,0,1]);
      mounted(passage,[s*1.94,2.1,.54],[0,0,-1]);
      mounted(passage,[s*1.915,2.516,12.3],[0,0,1]);
      for(let i=0;i<4;i++) mounted(stairs,[s*(2.022-.202*i),.55+.15*i,17.75+.423*i],[0,0,1]);
    }
    const combined=clone.clone();
    combined.add(frames.clone());
    assert.equal(findSurfaceOverlap(combined),null);
    console.log("PASS: Four breaker housings, fourteen door strips and eight portal step mounts");
    dispose();
    console.log("PASS: Packed cabin art, room and facing checks, 3D keyboards and paper clearance");
  }
  const { receiverGeometry, receiverMaterial } = loadTS("obrii/ship/radio-panel.ts");
  const rx = new Mesh(receiverGeometry(), receiverMaterial(new Texture()));
  const mount = layout.receiverMount;
  rx.name = "RX-03";
  rx.position.set(...mount.origin);
  rx.scale.setScalar(mount.size);
  rx.rotation.y = Math.PI/2;
  assert.ok(rx.geometry.index.count / 3 < 900 && !rx.geometry.groups.length);
  assert.ok(rx.geometry.attributes.uv.array.every(v => v >= 0 && v <= 1));
  const casing = new Box3().setFromCenterAndSize(new Vector3(...mount.position),
    new Vector3(...mount.half).multiplyScalar(2));
  assert.ok(casing.containsBox(new Box3().setFromObject(rx,true)));
  assert.ok(casing.max.z - casing.min.z < .40);
  const deskSurface = new Raycaster(new Vector3(...mount.origin), new Vector3(0,-1,0))
    .intersectObject(hull.getObjectByName("Radio"))[0];
  assert.ok(Math.abs(deskSurface.point.y - casing.min.y) < .001, "Radio feet touch the worktop");
  const radioArt = read("public/3d-models/obrii/radio.webp");
  assert.ok(radioArt.length < 100*1024 && radioArt.toString("ascii",8,12) === "WEBP");
  // Measure the visible inside edge directly from the excluded exterior mesh.
  // Push the same floating capsule as FreePilot across both colour sections.
  assert.equal(bridgePods.length, 4);
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const limitCamera = createDeckCamera({ rapier: RAPIER, world });
  for (const { position, half, quaternion } of deckBarriers) {
    const shape = RAPIER.ColliderDesc.cuboid(...half).setTranslation(...position).setCollisionGroups(sillGroups);
    if (quaternion) shape.setRotation(quaternion);
    world.createCollider(shape);
  }
  for (const s of [-1, 1]) for (const z of [-46.1, -46.9, -47.69, -47.71, -48.55, -49.35]) {
    const ray = new Raycaster(new Vector3(s * 6.9, .81, z), new Vector3(s, 0, 0));
    const surface = ray.intersectObject(hull.getObjectByName("Hull"))[0];
    assert.ok(surface, "Test ray must hit the side pod");
    const player = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(s * 6.9, .89 + (z < -46.56 ? .28 : 0), z)
      .lockRotations().enabledTranslations(true, false, false));
    world.createCollider(RAPIER.ColliderDesc.capsule(.4, .29).setTranslation(0, .2, 0), player);
    for (let frame = 0; frame < 30; frame++) {
      player.setLinvel({ x: s * 4.4, y: 0, z: 0 }, true);
      world.step();
    }
    const gap = s * (surface.point.x - player.translation().x) - .29;
    assert.ok(Math.abs(gap) < .025, `Pod contact at ${s}, ${z} missed by ${gap} m`);
    world.removeRigidBody(player);
  }
  console.log("PASS: Pilot stops at both bridge pods along the taper and across the colour seam");
  // Check interaction distances against the actual player capsule and deck meshes.
  const solids = hull.children.filter(m => m.isMesh && !["Hull", "CrewDetails", "Planters"].includes(m.name));
  for (const mesh of solids) {
    const p = mesh.geometry.attributes.position, xyz = new Float32Array(3 * p.count);
    const v = new Vector3();
    for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).toArray(xyz, 3*i);
    world.createCollider(RAPIER.ColliderDesc.trimesh(xyz, new Uint32Array(mesh.geometry.index.array)));
  }
  const pilot = new RAPIER.Capsule(.60, guide.pilotRadius);
  const overlap = (x,z) => world.intersectionWithShape(
    {x, y: deckHeight(z,x) + .94, z}, {x:0, y:0, z:0, w:1}, pilot);
  const receiver = world.createCollider(RAPIER.ColliderDesc.cuboid(...mount.half).setTranslation(...mount.position));
  world.createCollider(RAPIER.ColliderDesc.cuboid(...layout.cycleRack.half).setTranslation(...layout.cycleRack.position));
  world.createCollider(RAPIER.ColliderDesc.cuboid(...guide.reader.half)
    .setTranslation(guide.reader.x,guide.reader.y,guide.reader.z));
  world.step();
  assert.ok(overlap(0, -SEAT), "The chair collider travels with the chair");
  assert.ok(!overlap(0, -11.2), "The old seat is clear in free play");
  // The receiver is behind the desk edge. Probe it above the worktop.
  assert.ok(overlap(-5.08,8.918), "Desk stops pilot in front of radio");
  const probe = new RAPIER.Ball(.025);
  const atRadio = gap => world.intersectionWithShape(
    {x: casing.max.x + .025 + gap, y: mount.position[1], z: mount.position[2]},
    {x:0, y:0, z:0, w:1}, probe);
  assert.equal(atRadio(-.012)?.handle,receiver.handle);
  assert.ok(!atRadio(.012));
  {
    const { x, z, half } = guide.hatch;
    const block = world.createCollider(RAPIER.ColliderDesc.cuboid(...half).setTranslation(x, half[1], z));
    world.step();
    assert.equal(overlap(x,z)?.handle, block.handle);
    const eye = new PerspectiveCamera(48, 16/9, CAMERA_NEAR, CAMERA_FAR);
    const target = new Vector3(0, 1.64, -1.35);
    eye.position.set(0, 1.64, 3);
    limitCamera(eye, target, 1/60);
    assert.ok(eye.position.z < z - half[2] && eye.position.z > -.2, "Stop before closed hatch in one frame");
    world.removeCollider(block, false);
    world.step();
    assert.ok(!overlap(x,z), "The open hatch must be clear");
    eye.position.set(0, 1.64, 3);
    limitCamera(eye, target, 1/60);
    assert.ok(eye.position.z > z-half[2] && eye.position.z < .5, "Ease through the newly opened hatch");
    for (let n=0;n<30;n++) {
      eye.position.set(0, 1.64, 3);
      limitCamera(eye, target, 1/60);
    }
    assert.equal(eye.position.z, 3, "Recover the requested distance through the open doorway");
  }
  {
    // Check the result against rendered triangles, independently of Rapier.
    const camera = new PerspectiveCamera(48, 16/9, CAMERA_NEAR, CAMERA_FAR);
    const target = new Vector3(), requested = new Vector3(), pt = new Vector3(), ray = new Raycaster();
    const rooms = [[0,5.4],[-2.1,2.27],[-4.42,2.4],[-3.9,7.77],[4,2.6],[4,8.3],[.55,11.9],[0,14.6],[0,-48]];
    for (const aspect of [390/787, 16/9, 32/9]) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      for (const [x,z] of rooms) {
        target.set(x,deckHeight(z,x)+1.635,z);
        for (const [azimuth,pitch] of [[0,0],[Math.PI,0],[1.57,0],[-1.57,0],[.41,1.16],[1.8,-1.3],[2.37,.2],[-.79,-.42]]) {
          requested.setFromSphericalCoords(7, Math.PI/2+pitch, azimuth);
          camera.position.copy(target).add(requested);
          limitCamera(camera, target, 1/60);
          const direction = pt.subVectors(camera.position, target);
          assert.ok(direction.length() > camera.near && direction.length() <= 7.00001);
          assert.ok(direction.normalize().dot(requested.normalize()) > .99999, "Preserve camera angle");
          camera.lookAt(target);
          camera.updateMatrixWorld();
          for (const [u,v] of [[0,0],[-1,1],[-1,-1],[1,1],[1,-1]]) {
            if (u) pt.set(u,v,-1).unproject(camera);
            else pt.copy(camera.position);
            ray.far = pt.distanceTo(target);
            ray.set(target,pt.sub(target).normalize());
            const hit = ray.intersectObjects(solids, false)[0];
            assert.ok(!hit, `Clipped ${hit?.object.name} at ${x},${z} on aspect ${aspect}`);
          }
        }
      }
    }
    target.set(0,1.64,5.4);
    camera.position.set(7,1.64,5.4);
    limitCamera(camera,target,1/60);
    assert.ok(camera.position.x > 1.8 && camera.position.x < 2.1, "Solid side wall");
    camera.position.set(0,1.64,10.4);
    limitCamera(camera,target,1/60);
    assert.ok(camera.position.z>7.2 && camera.position.z<8, "Begin easing out after a clear turn");
    target.set(0,1.64,-49.48);
    camera.position.set(0,1.64,-52);
    limitCamera(camera,target,1/60);
    assert.ok(camera.position.z < -49.9 && camera.position.z > -50.08, "Keep the bow glazing clearance above the sill");
    console.log("PASS: Same-frame camera clearance at walls, corners, stairs, furniture, floor, ceiling and hatch");
  }
  {
    const camera = new PerspectiveCamera(48, 16/9, CAMERA_NEAR, CAMERA_FAR);
    const target = new Vector3();
    for (const fps of [30, 60, 120]) {
      const follow = createDeckCamera({ rapier: RAPIER, world });
      const clamp = createDeckCamera({ rapier: RAPIER, world });
      let last = 5, lastLimit = 5, maxStep = 0, maxLimitStep = 0, early = false;
      // Walk past a side doorway with the camera looking across the corridor.
      for (let n = 0; n <= fps; n++) {
        target.set(0, 1.64, 2.6 + 1.95*n/fps);
        camera.position.set(5, target.y, target.z);
        clamp(camera, target, 0); // unsmoothed clearance at this exact pose
        const limit = camera.position.x;
        camera.position.set(5, target.y, target.z);
        follow(camera, target, 1/fps);
        const d = camera.position.x;
        assert.ok(d > camera.near && d <= limit + 1e-6, "Never ease through the jamb");
        if (limit > 4.999 && d < 4.99) early = true;
        maxStep = Math.max(maxStep, last - d);
        maxLimitStep = Math.max(maxLimitStep, lastLimit - limit);
        last = d;
        lastLimit = limit;
      }
      assert.ok(early && maxStep < maxLimitStep/2, "Anticipate the jamb and soften the biggest step");

      // Turn away from the solid wall. Only distance should ease, even at low FPS.
      target.set(0, 1.64, 5.4);
      camera.position.set(5, target.y, target.z);
      follow(camera, target, 1/fps);
      last = camera.position.x;
      for (let n = 1; n <= fps/2; n++) {
        camera.position.copy(target).z += 5;
        follow(camera, target, 1/fps);
        const d = camera.position.z - target.z;
        assert.equal(camera.position.x, 0, "Use the new orbit direction immediately");
        assert.ok(d >= last - 1e-6 && d <= 5.00001, "Recover without overshoot");
        if (n === fps/5) assert.ok(d > 4.75 && d < 4.95, "Similar recovery after 200 ms at all frame rates");
        last = d;
      }
      assert.ok(Math.abs(last - 5) < 1e-6, "Fully recover the requested zoom");
      camera.position.copy(target).z += 2;
      follow(camera, target, 1/fps);
      assert.equal(camera.position.z, target.z + 2, "Keep free zoom responsive");
    }
    console.log("PASS: Smooth approach and release at the side doorway at 30, 60 and 120 Hz");
  }
  {
    const { starterHubCollision } = loadTS("../games/starter-hub/starter-hub-collision.ts");
    const { dock, companionBody: { radius, halfHeight }, pilotRadius } = guide;
    const path = new guide.CompanionTrail();
    const pik = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(dock.x, 0, dock.z));
    const collider = world.createCollider(RAPIER.ColliderDesc.cylinder(halfHeight, radius)
      .setTranslation(0, halfHeight, 0).setFriction(0).setCollisionGroups(starterHubCollision.world), pik);
    world.step();
    function runIntoRobot() {
      assert.equal(overlap(path.x, path.z)?.handle, collider.handle);
      const player = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(path.x - 1.25, .89, path.z)
        .lockRotations().enabledTranslations(true, false, false).setCcdEnabled(true));
      world.createCollider(RAPIER.ColliderDesc.capsule(.4, pilotRadius).setTranslation(0, .2, 0)
        .setCollisionGroups(starterHubCollision.player), player);
      for (let i = 0; i < 35; i++) {
        player.setLinvel({ x: 4.4, y: 0, z: 0 }, true);
        world.step();
      }
      const gap = path.x - player.translation().x - radius - pilotRadius;
      assert.ok(Math.abs(gap) < .025, `PIK contact missed by ${gap} m`);
      world.removeRigidBody(player);
    }
    runIntoRobot();
    for (let i = 0; i < 200; i++) {
      path.follow(dock.x, dock.z + Math.min(6, 1 + i / 20), 1/60, i / 60);
      pik.setNextKinematicTranslation(path);
      world.step();
    }
    assert.ok(!overlap(dock.x,dock.z), "No invisible blocker at the old dock");
    runIntoRobot();
    world.removeRigidBody(pik);
  }
  for (const [x,z,area] of [[1.4,-48,"bridge"],[1,-SEAT,"chair"],[-1.4,-.95,"reader"],[2.58,16.32,"console"],[0,19.48,"gate"]]) {
    assert.equal(guide.areaAt(x,z), area);
    assert.ok(!overlap(x,z), "Pilot must fit next to " + area);
  }
  const { Crossing } = loadTS("obrii/portal/crossing.ts", { "../deck/deck-layout": layout });
  {
    let imports = 0;
    const arah = new Crossing({ ...guide.destinations[0], load: async () => { imports++; } });
    const pending = arah.load();
    assert.ok(arah.zone.entryModel, "The entry model is still available to preload during the crossing");
    for (let i = 0; i < 160; i++) arah.advance(1/60);
    await Promise.resolve();
    assert.equal(imports, 0, "Arah must not decode its scenery during the particle animation");
    assert.equal(arah.load(), pending);
    for (let i = 0; i < 20; i++) arah.advance(1/60);
    await pending;
    assert.equal(imports, 1);
  }
  for (const [fps, aspect] of [[30, 390/787], [60, 16/9], [120, 844/333]]) {
    let imports = 0, complete = false;
    const crossing = new Crossing({ ...guide.destinations[0], importOnArrival: false, load: async () => { imports++; } });
    const camera = new PerspectiveCamera(48,aspect,.15,100);
    camera.position.set(.18,3.2,14.22);
    crossing.startAt(camera);
    crossing.crossed.then(() => { complete = true; });
    const pending = crossing.load();
    assert.equal(crossing.load(), pending);
    await pending;
    assert.equal(imports, 1);
    const target = new Vector3();
    for (let i = 1; i <= fps * 3; i++) {
      crossing.advance(1/fps);
      target.set(.18,2.68,19.22);
      limitCamera(camera, target, 1/fps, crossing);
      assert.ok(camera.position.z < layout.portal[2], "Keep the camera inside the ship");
      if (i === fps * 2) {
        await Promise.resolve();
        assert.ok(!complete && crossing.pulse > .9, "A cached import must not end the dissolve early");
      }
    }
    await Promise.resolve();
    assert.ok(complete && crossing.dive === 1 && camera.position.z > 18.5);
    assert.ok(target.distanceTo(new Vector3(...layout.portal)) < .001);
  }
  console.log("PASS: Single zone import and protected portal dive at 30/60/120 fps");
  // Exercise the corners of the angled workstation against the ship mesh.
  for (const [x,z,aspect] of [[0,-1.53,16/9],[-1.24,.12,390/787],[.68,.83,844/333]]) {
    const start = new Vector3(x,0,z).applyQuaternion(terminal.turn).add(terminal.desk);
    const portal = x < 0 ? 0 : "off";
    let state = guide.interact({ ...guide.initialExpedition, door: "open", portal }, "console");
    const events = [];
    const motion = new terminal.ConsoleMotion(event => {
      events.push(event);
      state = guide.consoleEvent(state, event);
    });
    for (let i=0;i<720;i++) {
      const move = motion.drive(start, terminal.yaw, true, 1/60);
      start.x += move.vx/60;
      start.z += move.vz/60;
      assert.ok(!overlap(start.x,start.z), "Console path intersects equipment at " + start.toArray());
      motion.update({ type() {} },1/60);
    }
    assert.deepEqual(events, ["ready"], "A single interaction opens the picker without command input");
    assert.equal(state.terminal, "choose");
    assert.equal(state.preview, portal === "off" ? 0 : portal);
    assert.equal(state.portal, portal, "A preview must not commit a route");
    const camera = new PerspectiveCamera(48,aspect,.15,100);
    const target = start.clone();
    target.y = 2.12;
    camera.position.copy(start).z -= 3;
    limitCamera(camera,target,1/60,motion);
    assert.ok(camera.position.distanceTo(target) > 8, "Framing the portal must not push the camera into it");
    for (const [dx,dy] of [[0,0],[1.9,0],[-1.9,0],[0,1.9],[0,-1.9]]) {
      const aim = new Vector3(...layout.portal).add(new Vector3(dx,dy,0));
      const ray = new Raycaster(camera.position,aim.sub(camera.position).normalize());
      assert.equal(ray.intersectObject(hull)[0]?.object.name,"PortalSurface","Clear view of the selected world");
    }
    // The requested orbit can be behind the jamb during the handoff.
    motion.leaving = true;
    for (let i=0;i<60;i++) {
      motion.update({ type() {} },1/60);
      target.copy(start).y = 2.12;
      camera.position.set(start.x,2.4,i < 42 ? 11.8 : 14.3);
      limitCamera(camera,target,1/60,motion);
      const view = new Raycaster(camera.position,target.clone().sub(camera.position).normalize(),0,1.5);
      assert.equal(view.intersectObject(hull).length,0,`Camera hits jamb at ${aspect}, frame ${i}`);
    }
  }
  console.log("PASS: Angled workstation clearance and portal sightlines on wide and portrait cameras");
  world.free();
  console.log("PASS: Pilot stops against PIK at dock and after following, old dock and open hatch clear");
  const windows = new Mesh(observationGeometry());
  assert.equal(windows.geometry.index.count, 13 * 6);
  assert.equal(windows.geometry.groups.length, 0, "Keep the glazing in one draw");
  assert.equal(glassColliders.length, 5);
  const boxes = glassColliders.map(({ position, half }) =>
    new Box3().setFromCenterAndSize(new Vector3(...position), new Vector3(...half).multiplyScalar(2)));
  function checkView(start, direction, distance) {
    const ray = new Raycaster(start, direction);
    const hit = ray.intersectObjects([hull, windows])[0];
    assert.equal(hit?.object.uuid, windows.uuid, `Open aperture from ${start.toArray()} toward ${direction.toArray()} hit ${hit?.object.name}`);
    assert.ok(Math.abs(hit.distance - distance) < .002);
    assert.ok(boxes.some(box => ray.ray.intersectsBox(box)), "Glass blocks player movement");
  }
  checkView(new Vector3(0, 1.7, -46), new Vector3(0, 0, -1), 4.08);
  for (const sign of [-1, 1]) {
    const dir = new Vector3(sign, 0, 0);
    for (const distance of [19.6, 25.2, 30.8, 36.4, 42.37, 48]) {
      checkView(new Vector3(0, 2.22, -distance), dir, distance === 48 ? 8.27 : 7.49);
    }
  }
  // Include the procedurally generated geometry at its actual world positions.
  assert.ok(new Box3().setFromObject(hull).getSize(new Vector3()).length() < CAMERA_FAR);
  windows.name = "Glazing";
  hull.add(windows);
  for (const stop of stops) {
    const base = new Mesh(pad, windows.material);
    base.name = "Hologram_" + stop.module.id;
    base.position.set(stop.x, 0, -stop.distance);
    hull.add(base);
  }
  for (const vent of [...layout.vents, ...layout.exteriorVents]) {
    const fan = new Mesh(rotor, windows.material);
    fan.name = `Fan(${vent.slice(0, 3).join(", ")})`;
    placeRotor(fan, vent);
    hull.add(fan);
  }
  hull.add(rx);
  assert.equal(findSurfaceOverlap(hull), null, "Coplanar faces can flicker as the camera moves");
  rx.material.dispose(); rx.geometry.dispose();
  console.log("PASS: No coplanar overlaps in the deck, glazing, projector bases or ventilation");
  pad.dispose();
  rotor.dispose();
  windows.geometry.dispose();
  windows.material.dispose();
  console.log("PASS: Clear sightlines through all 13 panes, one glass batch, camera and player barriers");
}
const jsonSize = deck.readUInt32LE(12);
const { asset, nodes, images, meshes, accessors, bufferViews } = JSON.parse(deck.subarray(20, 20 + jsonSize).toString());
{
  const original = read("outputs/obrii/three/source/Obrii-03-Glazing.glb");
  const size = original.readUInt32LE(12);
  const source = JSON.parse(original.toString("utf8", 20, 20 + size));
  assert.equal(asset.extras.primary, primary, "Rebake the deck after a change to the site accent");
  assert.ok(deck.length <= original.length);
  assert.ok(!nodes.some(n => n.name === "Surveyors") && !meshes.some(m => m.name === "Surveyors"));
  const namedNodes = (ns, ms) => ns.filter(n => n.name !== "Surveyors").map(n => ({
    ...n, mesh: ms[n.mesh]?.name, children: n.children?.map(i => ns[i].name),
  }));
  assert.deepEqual(namedNodes(nodes,meshes), namedNodes(source.nodes,source.meshes));
  assert.deepEqual(images, source.images);
  const oldParts = source.meshes.find(m => m.name === "Surveyors").primitives[0];
  const removed = new Set([oldParts.indices,...Object.values(oldParts.attributes)]);
  const skip = new Set([...removed].map(i => source.accessors[i].bufferView));
  const oldViews = source.bufferViews.filter((_, i) => !skip.has(i));
  // Eight deck batches and the ceiling diffusers have light-map UVs. The original
  // streams (including the portal's UV1) keep the same connectivity/order.
  const previous=source.accessors.length-removed.size;
  const patches=accessors.slice(previous);
  assert.equal(patches.length,9);
  assert.equal(bufferViews.length,oldViews.length+patches.length*2);
  assert.ok(patches.every(a=>a.type==="VEC2" && a.normalized && a.componentType===5123 &&
    a.sparse.count>0 && a.sparse.count<a.count));
  assert.deepEqual(accessors.slice(0,previous), source.accessors.filter((_,i) => !removed.has(i)).map(a => ({
    ...a, bufferView: oldViews.indexOf(source.bufferViews[a.bufferView]),
  })));
  for (const [i, view] of bufferViews.slice(0,oldViews.length).entries()) {
    const start = 28 + jsonSize + view.byteOffset;
    const old = 28 + size + oldViews[i].byteOffset;
    const before = original.subarray(old, old + oldViews[i].byteLength);
    const after = deck.subarray(start, start + view.byteLength);
    if (images.some(img => img.bufferView === i)) {
      assert.ok(!before.equals(after), "Update all three material sheets");
      continue;
    }
    // The interleaved vertex stream may differ only in the RGB light bake.
    const color = accessors.find(a => a.bufferView === i && a.type === "VEC4");
    const copy = Buffer.from(after);
    if (color) for (let j = color.byteOffset; j < copy.length; j += view.byteStride) {
      before.copy(copy, j, j, j + 3);
    }
    assert.ok(before.equals(copy), "Preserve positions, UVs, indices and alpha");
  }
  console.log("PASS: Portfolio accent, six projections, three atlases, only the two retired robots removed");
}
const node = name => nodes.find(o => o.name === name);
assert.ok(new Vector3(...node("PortalSurface").translation).distanceTo(new Vector3(...layout.portal)) < .001);
// Locate the original fan quads by the atlas rectangle. Fail if a re-export
// moves a grille away from its moving blades and positional sound.
const fanCorners = [];
for (const mesh of meshes) for (const p of mesh.primitives) {
  if (p.material !== 0 || p.attributes.TEXCOORD_0 == null) continue;
  const positions = accessors[p.attributes.POSITION], uv = accessors[p.attributes.TEXCOORD_0];
  const view = bufferViews[uv.bufferView];
  assert.equal(positions.bufferView, uv.bufferView);
  for (let i = 0; i < uv.count; i++) {
    const start = 28 + jsonSize + view.byteOffset + view.byteStride * i;
    const u = deck.readUInt16LE(start + uv.byteOffset) * 2048 / 65535;
    const v = deck.readUInt16LE(start + uv.byteOffset + 2) * 1024 / 65535;
    if (u < 1248.9 || u > 1441.1 || v < 430.9 || v > 623.1) continue;
    fanCorners.push(new Vector3(...[0, 4, 8].map(k => deck.readFloatLE(start + (positions.byteOffset ?? 0) + k))));
  }
}
for (const [x, y, z, w, h, face] of [...layout.vents, ...layout.exteriorVents]) {
  // The two large hull intakes are octagonal. Their bounds and centres
  // locate the rotor just as for the rectangular interior panels.
  const centre = new Vector3(x, y, z);
  const extents = face.endsWith("x") ? new Vector3(0, h, w)
    : face.endsWith("z") ? new Vector3(w, h, 0) : new Vector3(w, 0, h);
  const region = new Box3().setFromCenterAndSize(centre, extents).expandByScalar(.002);
  const actual = new Box3().setFromPoints(fanCorners.filter(p => region.containsPoint(p)));
  assert.ok(actual.getCenter(new Vector3()).distanceTo(centre) < .002, `Fan centre at ${x}, ${y}, ${z}`);
  assert.ok(actual.getSize(new Vector3()).distanceTo(extents) < .002, `Fan size at ${x}, ${y}, ${z}`);
}
assert.ok(SEAT > CAMERA_DISTANCE && CAMERA_DISTANCE >= 10 && CAMERA_FOV === 30);
assert.ok(END - START > 20 && END - START < 23);
assert.ok(Math.abs(-node("WalkEnd").translation[2] - END) < 0.01);
assert.ok(!node("Navigator"), "The baked-in placeholder must not duplicate the animated character");
assert.ok(!images.some(img => img.name === "Signals"), "Do not load the old astronomy cards");
const anchors = nodes.filter(o => o.name.startsWith("Hologram_"));
assert.equal(anchors.length, 6);
assert.equal(stops.length, anchors.length);
for (const [i, { module, x, distance, from, to }] of stops.entries()) {
  const anchor = node("Hologram_" + module.id);
  assert.ok(anchor && anchor.mesh === undefined);
  assert.equal(x, anchor.translation[0]);
  assert.equal(x, skillStations[i].position[0]);
  assert.ok(from > LIFT && to < TOTAL && from < to);
  if (i) {
    const gap = from - stops[i - 1].to;
    assert.ok(gap > 0 && gap < 1, "Leave a short clear turn between displays");
    assert.equal(tourStage(stops, from - gap / 2), 0);
  }
  assert.ok(Math.abs(distance - pose(stopAt(stops[i])).root - APPROACH) < 1e-6);
}
assert.equal(new Set(stops.map(s => s.module.kind)).size, 6);
{
  const { CableWorld } = loadTS("sci-fi/character/cables/cable-world.ts");
  const { createDeckCableWorld, cableFloorAt, CABLE_RADIUS } = loadTS("obrii/cables/cable-colliders.ts", {
    "../deck/deck-layout": layout,
    "../ship/expedition": guide,
    "../../sci-fi/character/cables/cable-world": { CableWorld },
    "../tour/journey": { SEAT, deckHeight }, "../deck/glazing": { deckBarriers },
    "../projectors/projector-base": { PAD_HEIGHT, PAD_RADIUS },
  });
  const ship = createDeckCableWorld();
  const closed = createDeckCableWorld(true);
  for (const { position: [x, y, z], half } of layout.dockSupports) {
    const end = new Vector3(x, y, z);
    ship.constrain(new Vector3(x, y - 1, z), end);
    assert.ok(end.y < y - half[1] - CABLE_RADIUS, "The ceiling dock stops loose ends");
  }
  {
    const { position: [x,y,z], half } = layout.receiverMount;
    const end = new Vector3(x,y,z);
    ship.constrain(new Vector3(x+1,y,z),end);
    assert.ok(end.x > x + half[0] + CABLE_RADIUS, "Cables clear the receiver's tuning wheel");
  }
  const r = guide.reader;
  for (const deck of [ship,closed]) {
    const end = new Vector3(r.x, r.y, r.z);
    deck.constrain(new Vector3(r.x, r.y, r.z-1), end);
    assert.ok(end.z < r.z - r.half[2] - CABLE_RADIUS, "Cables clear the scanner after the hatch opens");
  }
  {
    const { x, z } = guide.hatch;
    const start = new Vector3(x,.64,z-.64);
    const end = new Vector3(x,.64,z+.64);
    closed.constrain(start,end);
    assert.ok(end.z < z);
    end.z = z + .64;
    ship.constrain(start,end);
    assert.ok(end.z > z + .63);
  }
  {
    const live = createDeckCableWorld();
    const place = (x, y, z, yaw = 0) => {
      const pose = new Matrix4().makeRotationY(yaw).setPosition(x,y,z);
      live.moveChassis(pose);
      live.moveVisor(pose.multiply(new Matrix4().makeTranslation(0,.705,0)).multiply(new Matrix4().makeRotationX(-.24)));
    };
    const cross = (x,y,z) => {
      const end = new Vector3(x,y,z+.68);
      live.constrain(new Vector3(x,y,z-.68), end);
      return end.sub(new Vector3(x,y,z));
    };
    const { x, z } = guide.dock;
    const yaw = new guide.CompanionTrail().yaw;
    place(x,0,z,yaw);
    for (const y of [CABLE_RADIUS, .46, 1.05]) {
      // Allow the contact to slide along the angled face.
      const local = cross(x,y,z).applyMatrix4(new Matrix4().makeRotationY(-yaw));
      assert.ok(local.x < -.315 - CABLE_RADIUS, "Parked feet, trunk and visor");
    }
    place(0,0,-26.42);
    assert.ok(cross(x,.46,z).z > .67, "PIK left the dock");
    const point = (x,y,z) => ({ current: new Vector3(x,y,z), previous: new Vector3(x,y,z) });
    const cable = [point(0, CABLE_RADIUS, -26.05), point(.1, CABLE_RADIUS, -26.05)];
    place(0,0,-26.22);
    live.sweepMoving(cable,1);
    assert.equal(cable[0].current.z, -26.05, "Pinned socket stays fixed");
    assert.ok(cable[1].current.z > -26, "Moving feet push a resting cable aside");
    assert.ok(cable[1].previous.distanceTo(cable[1].current) < 1e-6, "No launch on contact");
    const link = [point(0,1,-27), point(0,1,-25.5)];
    live.resolveChain(link,1);
    assert.ok(link[1].current.z < -26.42, "Block a crossing even when both ends clear the head");
    place(0,.78,19,Math.PI/2);
    assert.ok(cross(0,1.8,19).z < -.29, "PIK's head follows turns and stairs");
    console.log("PASS: PIK sweeps resting cables, blocks full links and clears the old dock");
  }
  const { pinCableSocket, swayCableExit, solveCableExit, SOCKET_PINS, EXIT_LENGTH } =
    loadTS("sci-fi/character/cables/cable-socket.ts");
  assert.equal(SOCKET_PINS, 1, "Only the helmet port is fixed");
  const anchor = new Vector3(.01, 1.62, .06);
  const mount = new Matrix4().makeRotationX(-.36).setPosition(anchor);
  const strand = () => [0, EXIT_LENGTH, EXIT_LENGTH + .13].map(drop => {
    const current = anchor.clone();
    current.y -= drop;
    return { current, previous: current.clone() };
  });
  for (const side of [-1, 1]) {
    const points = strand();
    const [port, joint, next] = points;
    next.current.x += side * .25;
    next.current.y = anchor.y - .13;
    for (let i = 0; i < 8; i++) {
      pinCableSocket(port, mount);
      solveCableExit(points, .13);
      assert.ok(port.current.equals(anchor) && port.previous.equals(anchor));
      assert.ok(joint.current.distanceTo(anchor) <= EXIT_LENGTH + 1e-6);
    }
    assert.ok(side * (joint.current.x - anchor.x) > .09, "A sideways pull must pivot the first link at the port");
    const free = joint.current.clone();
    pinCableSocket(port, new Matrix4().makeRotationY(Math.PI).setPosition(anchor));
    assert.ok(joint.current.equals(free), "Turning the socket must not drag the first joint around with it");
  }
  for (let lane = -3.5; lane <= 3.5; lane++) {
    const range = new Box3();
    for (let frame = 1; frame <= 90; frame++) {
      let reference;
      for (const fps of [30, 60, 120]) {
        const [, joint] = strand();
        // A turn changes the current direction. Sway must not try to
        // return the joint to a target under the helmet.
        joint.current.x += (fps - 60) / 600;
        const start = joint.current.clone();
        swayCableExit(joint, mount, lane, .0202, frame / 30, 1 / fps);
        const load = joint.current.sub(start).multiplyScalar(fps * fps);
        if (reference) assert.ok(load.distanceTo(reference) < 1e-8, "The load is independent of position and frame rate");
        else reference = load;
        range.expandByPoint(load);
      }
    }
    assert.ok(range.getSize(new Vector3()).length() > 1, "Each strand still sways on a held pose");
  }
  const { updateCableTube } = loadTS("sci-fi/character/cables/update-cable-tube.ts");
  const path = new LineCurve3(new Vector3(), new Vector3(0, 0, 6));
  const tube = new TubeGeometry(path, 64, CABLE_RADIUS, 5);
  updateCableTube(tube, path, .0069);
  for (const [ring, distance, expected] of [[0, 0, .0069], [1, .03, .00872], [5, .15, .016], [8, .24, .016], [64, 6, .016]]) {
    const p = new Vector3().fromBufferAttribute(tube.attributes.position, ring * 6);
    assert.ok(Math.abs(p.distanceTo(path.getPointAt(distance / 6)) - expected) < 1e-6);
  }
  const bendPath = new CatmullRomCurve3([new Vector3(),
    new Vector3(.03, -.115, -.09), new Vector3(.04, -.24, -.11), new Vector3(.2, -6, -.1)]);
  const positions = tube.attributes.position;
  for (let i = 0; i < 24; i++) {
    bendPath.points[1].x = .12 * Math.sin(i);
    bendPath.updateArcLengths();
    updateCableTube(tube, bendPath, .0069);
    assert.equal(tube.attributes.position, positions);
    assert.equal(positions.count, 65 * 6);
    assert.ok(positions.array.every(Number.isFinite));
    assert.ok(tube.attributes.normal.array.every(Number.isFinite));
  }
  tube.dispose();
  console.log("PASS: A single fixed helmet port, free lateral pull, sway at 30/60/120 Hz and unchanged cable buffers");
  function move(start, destination) {
    const end = new Vector3(...destination);
    ship.constrain(new Vector3(...start), end);
    return end;
  }
  // Both endpoints can clear a wall in one frame. Retain sliding along it.
  const wall = move([1.8, .9, 5], [2.6, .65, 4.8]);
  assert.ok(wall.x < 2.145 - CABLE_RADIUS && wall.x > 2.1 && wall.y === .65 && wall.z === 4.8);
  for (const s of [-1, 1]) {
    for (const z of [2.6, 7.8]) assert.equal(move([s, 1, z], [s * 2.8, 1, z]).x, s * 2.8);
    assert.ok(Math.abs(move([s * 7, 1.5, -25.2], [s * 8, 1.5, -25.2]).x) < 7.44);
    for (const z of [-46.5, -47.7, -48.5]) {
      const x = Math.abs(move([s * 7, .8, z], [s * 8.15, .8, z]).x);
      assert.ok(x < 7.89 && x > 7.65, "Cables must stop on the pod before the glass");
      const eye = new PerspectiveCamera(48, 16 / 9, CAMERA_NEAR, CAMERA_FAR);
      eye.position.set(s * 8.15, .8, z);
      constrainWindowCamera(eye, new Vector3(s * 7, .8, z));
      assert.ok(Math.abs(eye.position.x) < 7.89, "Low camera orbit clears the pod");
    }
    assert.ok(Math.abs(move([s * 5.9, .15, -25.2], [s * 7, .15, -25.2]).x) < 6.44);
    assert.ok(Math.abs(move([0, .15, -SEAT], [s * .4, .15, -SEAT]).x) < .22);
  }
  assert.ok(move([0, 1.6, -49.4], [0, 1.6, -50.5]).z > -49.88);
  assert.ok(move([0, 1.8, 19], [0, 1.8, 21]).z < 20);
  assert.equal(move([0, .14, -SEAT + .52], [0, .14, -SEAT - .55]).z, -SEAT - .55);
  const back = move([0, .68, -SEAT], [0, .68, -SEAT + .55]);
  assert.ok(back.z < -SEAT + .34 && back.y > .68, "Slide up the inclined chair back");
  // Measure the gap from the jacket to the collider, independent of cable thickness.
  for (const [x, z, top] of [[0, -SEAT, .4275], [-4.646, 7.049, .53], [3.983, 6.69, .854], [4.81, 6.69, .52], [-5, 4.36, .785]]) {
    const y = move([x, 1.12, z], [x, .16, z]).y;
    assert.ok(Math.abs(y - CABLE_RADIUS - top - .02) < .0005, `Cable support at ${x}, ${z}`);
  }
  for (const { x, distance } of stops) {
    assert.equal(cableFloorAt(-distance, x + .4, stops), PAD_HEIGHT);
    assert.equal(cableFloorAt(-distance + .4, x, stops), PAD_HEIGHT);
    assert.equal(cableFloorAt(-distance, x + PAD_RADIUS + .01, stops), 0);
  }
  for (const z of [10.56, 10.94, 11.32, 17.87, 18.3, 18.73, 19.15]) {
    assert.equal(cableFloorAt(z - .06, 0, stops), deckHeight(z + .01), "Clear the next stair edge");
  }
  // A 13 cm link crosses a thin face off-centre. Neither end nor midpoint
  // is inside. Keep the socket fixed and remove velocity into the surface.
  const thin = new CableWorld(CABLE_RADIUS);
  thin.addBox(0, 1, 0, .016, 1, 1);
  const particle = (x, y) => ({ current: new Vector3(x, y, 0), previous: new Vector3(x, y, 0) });
  const chain = [particle(-.035, 1), particle(.095, 1)];
  thin.resolveChain(chain, 1);
  assert.equal(chain[0].current.x, -.035);
  assert.ok(chain[1].current.x < -.008 - CABLE_RADIUS);
  assert.ok(chain[1].current.distanceTo(chain[1].previous) < 1e-8);
  // On a lip, drape across the top instead of dragging the tail back through it.
  const lip = [particle(-.16, 1.55), particle(-.05, 1.52), particle(.065, 1.48)];
  thin.resolveChain(lip, 1);
  assert.ok(lip[1].current.x < 0 && lip[2].current.x > 0);
  assert.ok(lip[1].current.y > 1.52 && lip[2].current.y > 1.48);
  console.log("PASS: Swept cable contacts, thin links, chair edges, clear doorways and deck furniture");
}
for (const [i, stop] of stops.entries()) {
  assert.ok(stopAt(stop) > LIFT && stopAt(stop) < TOTAL);
  if (!i) continue;
  const demoSpacing = Math.abs(skillStations[i].position[2] - skillStations[i - 1].position[2]);
  const spacing = stop.distance - stops[i - 1].distance;
  assert.ok(spacing > Math.max(3, demoSpacing) && spacing < 3.8, "One project per short walk");
  if (i > 1) assert.ok(stop.distance - stops[i - 2].distance > 6, "Separate pads on the same side");
}
{
  const { getProjectsData, getExperienceList } = loadTS("../../../portfolio/Experience/constant.ts");
  const { workLinks, projectPath } = loadTS("../../../portfolio/work-links.ts");
  assert.equal(new Set(workLinks.map(([slug]) => slug)).size, workLinks.length);
  for (const [slug, id] of workLinks) {
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.equal(projectPath(id), "/work/" + slug);
  }
  assert.equal(projectPath("missing"), "/?view=lite");
  const offer = stops.at(-1).module;
  assert.equal(offer.offer, "gamification");
  assert.equal(offer.kind, "arena");
  assert.equal(offer.example, "cubic_worlds");
  const entries = new Set(stops.flatMap(({ module }) =>
    "offer" in module ? [module.example] : module.study ? [module.work, module.study] : [module.work]
  ));
  for (const lang of ["ua", "en"]) {
    const locale = JSON.parse(read("src/locales/" + lang + "/translation.json"));
    const t = key => key.split(".").reduce((obj, part) => obj?.[part], locale);
    const projects = getProjectsData(t);
    assert.equal(workLinks.length, Object.keys(projects).length);
    for (const [, id] of workLinks) assert.equal(projects[id].id, id);
    for (const key of ["title", "work", "discuss", "contact", "link", "lite", "scene", "fallback", "missing"]) {
      assert.ok(t("portfolio.landing." + key), lang + " " + key);
    }
    for (const key of ["playNow", "sound.title", "sound.with", "sound.without", "sound.headphones", "sound.on", "sound.off", "sound.loading", "sound.error"]) {
      assert.ok(t("portfolio.tour." + key), lang + " " + key);
    }
    assert.equal(chapterTitle(offer, t), lang === "ua" ? "3D-сайти" : "3D websites");
    for (const key of ["example", "action", "contactTitle", "contactIntro", "placeholder"]) {
      assert.ok(t("portfolio.tour.chapters.gamification." + key), lang + " " + key);
    }
    assert.deepEqual(entries, new Set(Object.keys(projects)));
    for (const item of getExperienceList(t)) {
      assert.ok(item.description && item.category && entries.has(item.id));
    }
    for (const chapter of chapters) {
      assert.ok(chapterTitle(chapter, t));
      const { topic, summary } = chapterCopy(chapter, t);
      assert.ok(topic && summary.length > 20 && summary.length <= 54, chapter.kind);
      const labels = chapterSkills(chapter, t);
      assert.ok(labels.length === 3 && labels.every(Boolean), chapter.kind);
    }
    for (const id of entries) {
      assert.ok(projects[id].content && !projects[id].content.includes("undefined"), lang + " " + id);
      for (const image of projects[id].images ?? []) {
        assert.ok(image.alt && image.description && read("public" + image.src).length, image.src);
      }
    }
  }

  // Seek in both directions, including the turn between successive projections.
  for (const [i, s] of stops.entries()) {
    for (const p of [s.from, s.to]) {
      assert.equal(projectionAmount(s, p), 0);
      assert.equal(tourStage(stops, p), 0);
    }
    for (const p of [s.to - .1, stopAt(s), s.from + .1]) {
      assert.equal(tourStage(stops, p), i + 1);
      assert.equal(stops.filter(stop => projectionAmount(stop, p) > 0).length, 1);
    }
    assert.equal(projectionAmount(s, stopAt(s)), 1);
  }
  // The near edge of a projector is easiest to clip as the camera begins
  // looking across the hall at the next exhibit.
  for (const aspect of [.48, .75, 1, 4 / 3, 1.54, 1.55, 16 / 9, 21 / 9]) {
    const camera = new PerspectiveCamera(CAMERA_FOV, aspect, CAMERA_NEAR, CAMERA_FAR);
    const intro = tourFraming(stops, 0, aspect);
    camera.fov = intro.fov;
    camera.updateProjectionMatrix();
    camera.position.set(0, 1.7, CAMERA_DISTANCE - SEAT);
    camera.lookAt(intro.x, intro.y, -SEAT - .8);
    camera.updateMatrixWorld();
    const seated = new Vector3(0, 1.15, -SEAT).project(camera);
    assert.ok(Math.abs(seated.x) < .001, "Centre the seated pilot in the aisle at " + aspect);
    for (const progress of [0, LIFT * .75, LIFT, LIFT * .5, 0]) {
      const view = tourFraming(stops, progress, aspect);
      assert.equal(view.x, 0, "Only turn towards a hologram after the intro");
      assert.equal(view.y, 1.35, "Keep the Demo Scene look target while standing");
    }
    for (const s of stops) for (let p = s.from + .08; p < s.to - .08; p += .04) {
      const { root } = pose(p);
      const { x, y, fov } = tourFraming(stops, p, aspect);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.position.set(0, 1.7, CAMERA_DISTANCE - root);
      camera.lookAt(x, y, -root - .8);
      const w = 800 * aspect, h = 800;
      const anchor = captionAnchor(s, camera, w, h, PAD_HEIGHT, new Vector3());
      const centre = new Vector3(s.x, PAD_HEIGHT + SYMBOL_HEIGHT, -s.distance).project(camera);
      assert.ok(Math.abs(anchor.x - (1 + centre.x) * w / 2) < .01);
      assert.ok(Math.abs(anchor.y - (1 - centre.y) * h / 2) < .01);
      assert.ok(anchor.radius > 12);
      assert.ok(anchor.y - anchor.radius > .42 * h, "Keep room for the demo heading above the projection");
      const captionHalfWidth = Math.min(w * (aspect <= 1.2 ? .345 : .21), h * (aspect <= 1.2 ? .26 : .36));
      // CSS shifts the caption at the edge during the brief turn. At full light
      // the caption should centre on the pad without that adjustment.
      const minInset = Math.min(anchor.x, w - anchor.x) - captionHalfWidth;
      if (projectionAmount(s, p) === 1) assert.ok(minInset > .032 * w, "Centre the title above the pad");
      else assert.ok(minInset > -.03 * w, "Limit the edge clamp while turning");
      const shoulder = new Vector3(-s.side * .35, 1.7, -root).project(camera);
      assert.ok(Math.abs(shoulder.x) < .9, "Keep the pilot in frame at " + aspect);
      for (const dx of [-.62, .62]) {
        const point = new Vector3(s.x + dx, .85, -s.distance).project(camera);
        assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1, s.module.kind + " clipped at " + aspect);
      }
    }
  }
  assert.equal(tourStage(stops, 0), -1);
  assert.equal(tourStage(stops, TOTAL), stops.length + 1);
  console.log("PASS: Portfolio coverage, galleries, bookmarks and reversible projector cues");
}
assert.equal(WALK_SPEED, .88, "Use the relaxed portfolio walk on the shorter route");
{
  const trip = { progress: 0, speed: 0, target: 0, stations: stops };
  for (let i = 0; i < 120; i++) advance(trip, 1/60);
  assert.equal(introFrame(trip.progress).reveal, 0, "Waiting after preload shows only the name");
  scrollBy(trip, 1.1);
  assert.equal(introFrame(trip.progress).reveal, 0, "Queued input does not skip the reveal");
  for (let i = 0; i < 30; i++) advance(trip, 1/60);
  const reading = introFrame(trip.progress).reveal;
  assert.ok(reading > 0 && reading < 1);
  for (let i = 0; i < 120; i++) advance(trip, 1/60);
  const halfway = introFrame(trip.progress);
  assert.ok(halfway.reveal > .5 && halfway.reveal < .6, "One arrow advances roughly half the intro");
  for (const progress of [0, LIFT * .25, LIFT * .5, LIFT * .9, LIFT, LIFT * .75]) {
    const frame = introFrame(progress);
    assert.equal(frame.reveal, pose(progress).rise);
    assert.equal(frame.opacity, 1);
  }
  scrollBy(trip, 1.1);
  for (let i = 0; i < 120; i++) advance(trip, 1/60);
  assert.equal(introFrame(trip.progress).reveal, 1);
  assert.equal(introFrame(trip.progress).opacity, 1, "Read the full intro on the first step");
  const fade = stops[0].from - .15;
  assert.equal(tourStage(stops, fade), -1);
  assert.ok(introFrame(fade).opacity > 0 && introFrame(fade).opacity < 1);
  assert.equal(introFrame(stops[0].from).opacity, 0);
  scrollBy(trip, -2.2);
  for (let i = 0; i < 180; i++) advance(trip, 1/60);
  assert.equal(introFrame(trip.progress).reveal, 0);
  console.log("PASS: Name-first intro follows the full StandUp clip and fades before station 01");
}
assert.ok(MAX_LEAD <= 3.5);
for (const stop of stops) {
  for (const [edge, direction] of [[stop.from, 1], [stop.to, -1]]) {
    const lightAt = seconds => projectionAmount(stop, edge + direction * seconds * WALK_SPEED);
    assert.ok(lightAt(.15) < .3 && lightAt(.35) > .7 && lightAt(.35) < 1);
    assert.equal(lightAt(.5), 1, "Text and projector light reach full brightness in about half a second");
  }
}
assert.ok(TOTAL * WHEEL_PX_PER_METRE < 2100 && TOTAL * TOUCH_PX_PER_METRE < 1300);
// One strong gesture from rest reaches the next readable title, including
// from the chair. A final gesture takes the pilot to Play without overshoot.
for (const pixels of [WHEEL_PX_PER_METRE, TOUCH_PX_PER_METRE]) {
  const trip = { progress: 0, target: 0, speed: 0, stations: stops };
  for (let i = 0; i <= stops.length; i++) {
    scrollBy(trip, 300 / pixels);
    for (let frame = 0; frame < 5 * 60 && trip.target !== trip.progress; frame++) advance(trip, 1 / 60);
    assert.equal(trip.progress, trip.target);
    assert.equal(tourStage(stops, trip.progress), i + 1);
    if (stops[i]) assert.equal(projectionAmount(stops[i], trip.progress), 1);
  }
}
for (const fps of [30, 60, 120]) {
  const trip = { progress: 0, target: 0, speed: 0, stations: stops };
  scrollBy(trip, 150);
  assert.equal(trip.target, MAX_LEAD);
  advance(trip, 1 / fps);
  scrollBy(trip, -.5);
  assert.equal(trip.target, 0, "Reverse scroll should cancel the queued flick");
  advance(trip, 1 / fps);
  const seen = new Set();
  let previousSpeed = WALK_SPEED;
  let frames = 0;
  for (let i = 0; i < fps * 50 && trip.progress < TOTAL; i++) {
    frames++;
    const before = trip.progress;
    scrollBy(trip, 99);
    assert.ok(trip.target - before <= MAX_LEAD + 1e-6);
    advance(trip, 1 / fps);
    if (before >= LIFT) assert.ok((trip.progress - before) * fps <= WALK_SPEED + 1e-6);
    if (TOTAL - before < .8) {
      const speed = (trip.progress - before) * fps;
      assert.ok(speed <= previousSpeed + 1e-6, "Keep braking under continued scroll input");
      if (TOTAL - before < .4) assert.ok(speed < 1.1);
      previousSpeed = speed;
    }
    const live = stops.filter(stop => projectionAmount(stop, trip.progress) > 0);
    assert.equal(stops[tourStage(stops, trip.progress) - 1], live[0]);
    assert.ok(live.length <= 1);
    for (const stop of live) seen.add(stop.module.id);
  }
  assert.deepEqual([...seen], stops.map(s => s.module.id));
  assert.ok(frames / fps > 27 && frames / fps < 28, "Keep the short route at a natural pace");
  assert.equal(trip.progress, TOTAL);
  assert.ok(previousSpeed < .12 && trip.speed === 0, "Ease into the Play handoff");
  trip.progress = trip.target = trip.speed = 0;
  for (const target of [...stops.map(stopAt), TOTAL, ...stops.map(stopAt).reverse(), 0]) {
    trip.target = target;
    for (let i = 0; i < 11 * fps && trip.progress !== target; i++) {
      const before = trip.progress;
      advance(trip, 1 / fps);
      assert.ok(Math.abs(trip.progress - target) < Math.abs(before - target));
      const { root, rise, blend, rest } = pose(trip.progress);
      assert.ok(root >= SEAT && root <= END + 1e-5);
      for (const weight of [rise, blend, rest]) assert.ok(weight >= 0 && weight <= 1);
    }
    assert.equal(trip.progress, target);
  }
}
assert.equal(pose(0).root, SEAT);
assert.equal(pose(LIFT).root, START);
assert.ok(Math.abs(pose(TOTAL).root - END) < 1e-5);
assert.equal(pose(TOTAL).rest, 1);
assert.deepEqual([0, 10.65, 11, 11.6, 18, 18.5, 19, 19.8].map(z => deckHeight(z)),
  [0, 0.16, 0.32, 0.48, 0.63, 0.78, 0.93, 1.08]);
assert.equal(deckHeight(19.8, 3), 0.48);

const bytes = read("public/3d-models/obrii/pilot.glb");
// Node has no DOM image decoder. Read the real embedded texture payload and
// leave pixel decoding to the browser while exercising the actual scene graph.
const loader = new GLTFLoader().register(parser => ({
  name: "ObriiEmbeddedTexture",
  async loadTexture(index) {
    const image = parser.json.images[parser.json.textures[index].source];
    assert.equal(image.mimeType, "image/jpeg");
    const data = await parser.getDependency("bufferView", image.bufferView);
    assert.equal(new DataView(data).getUint16(0), 0xffd8);
    return new Texture();
  },
}));
const { scene, animations } = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
const head = scene.getObjectByName("mixamorigHead");
const portrait = scene.getObjectByName("Portrait");
const helmet = scene.getObjectByName("Helmet");
{
  const { mountHelmet } = loadTS("obrii/pilot/prism-helmet.ts");
  const original = helmet.children.slice();
  const ports = original.filter(o => o.name.startsWith("Port")).map(o => o.position.clone());
  assert.equal(ports.length, 8);
  for (let i = 0; i < 3; i++) {
    const restore = mountHelmet(helmet, "prism");
    assert.ok(helmet.getObjectByName("Prism").isMesh);
    assert.ok(helmet.getObjectByName("Cowl").visible);
    assert.equal(helmet.getObjectByName("Canopy").visible, false);
    assert.equal(helmet.getObjectByName("Markings").visible, false);
    assert.deepEqual(helmet.children.filter(o => o.name.startsWith("Port")).map(o => o.position), ports);
    restore();
    mountHelmet(helmet, "classic");
    assert.deepEqual(helmet.children, original);
    assert.ok(helmet.getObjectByName("Canopy").visible && helmet.getObjectByName("Markings").visible);
  }
  console.log("PASS: Prism and classic helmets share the same eight sockets and switch reversibly");
}
assert.equal(portrait.parent, head);
assert.ok(portrait.material.map?.isTexture);
const body = scene.getObjectByName("ObriiPilot");
assert.ok(body.isSkinnedMesh && body.material.map?.isTexture);
assert.equal(body.material.roughness, portrait.material.roughness);
assert.equal(body.geometry.attributes.uv.count, body.geometry.attributes.position.count);

// The torso's only open edge loop meets the rigid portrait. UV islands duplicate
// vertices, so cancel neighbouring triangle edges by position before checking it.
function neckBoundary(geometry) {
  const positions = geometry.attributes.position;
  const vertices = new Map();
  const welded = Array.from({ length: positions.count }, (_, i) => {
    const key = new Vector3().fromBufferAttribute(positions, i).toArray().join();
    if (!vertices.has(key)) vertices.set(key, i);
    return vertices.get(key);
  });
  const edges = new Map();
  const indices = geometry.index.array;
  for (let i = 0; i < indices.length; i++) {
    const a = welded[indices[i]];
    const b = welded[indices[i % 3 === 2 ? i - 2 : i + 1]];
    const key = Math.min(a, b) * positions.count + Math.max(a, b);
    if (!edges.delete(key)) edges.set(key, [a, b]);
  }
  const rim = new Set([...edges.values()].flat());
  assert.ok(rim.size > 0 && edges.size === rim.size, "Expected a closed neck rim");
  return welded.flatMap((id, i) => rim.has(id) ? [i] : []);
}

const headJoint = body.skeleton.bones.indexOf(head);
const toHead = body.skeleton.boneInverses[headJoint];
const skin = body.geometry.attributes;
const face = portrait.geometry.attributes;
const facePoints = Array.from({ length: face.position.count }, (_, i) =>
  new Vector3().fromBufferAttribute(face.position, i));
const neckPairs = neckBoundary(body.geometry).map(i => {
  const p = new Vector3().fromBufferAttribute(skin.position, i).applyMatrix4(toHead);
  const n = new Vector3().fromBufferAttribute(skin.normal, i).transformDirection(toHead);
  const match = facePoints.findIndex(q => q.distanceTo(p) < 1e-6);
  assert.ok(match >= 0, "The neck must meet the portrait in the bind pose");
  assert.ok(n.dot(new Vector3().fromBufferAttribute(face.normal, match)) > 0.9999, "Smooth nape shading");
  return [i, match];
});

function checkNeck() {
  scene.updateMatrixWorld(true);
  for (const [i, match] of neckPairs) {
    const point = body.getVertexPosition(i, new Vector3()).applyMatrix4(body.matrixWorld);
    const target = facePoints[match].clone().applyMatrix4(portrait.matrixWorld);
    assert.ok(point.distanceTo(target) < 1e-6, "The neck must follow the animated head without gaps");
  }
}

assert.equal(helmet.parent, head);
assert.ok(helmet.getObjectByName("Canopy")?.material.transparent);
for (const name of ["Cowl", "Markings"]) assert.ok(helmet.getObjectByName(name)?.isMesh);
const ports = helmet.children.filter(o => o.userData.type === "cableSocket");
assert.equal(ports.length, 8);
assert.equal(new Set(ports.map(p => p.position.x)).size, 8);
ports.forEach((port, index) => {
  assert.equal(port.name, "Port0" + (index + 1));
  assert.ok(port.position.z < 0, "Sockets should exit the rear of the helmet");
});
const clips = new Map(animations.map(clip => [clip.name, clip]));
for (const name of ["StandUp", "SadWalking", "Walk", "Idle", "Run", "FallingIdle"]) {
  assert.ok(clips.get(name)?.duration > 0, name);
}
for (const name of ["Head", "Hips", "LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase"]) {
  assert.ok(scene.getObjectByName("mixamorig" + name)?.isBone, name);
}
scene.scale.setScalar(SCALE);
scene.rotation.y = Math.PI;
const mixer = new AnimationMixer(scene);
const stand = mixer.clipAction(clips.get("StandUp"));
stand.setLoop(LoopOnce, 1).play();
stand.clampWhenFinished = true;
mixer.setTime(0);
checkNeck();
// The knee can lose its profile during a bend even if no faces fold over.
// Track the same ring of skin in the bind pose and in the seated pose.
for (const side of ["Left", "Right"]) {
  const knee = scene.getObjectByName("mixamorig" + side + "Leg");
  const ankle = scene.getObjectByName("mixamorig" + side + "Foot");
  const bind = body.skeleton.boneInverses[body.skeleton.bones.indexOf(knee)];
  const center = knee.getWorldPosition(new Vector3());
  const thigh = knee.parent.getWorldPosition(new Vector3()).sub(center).normalize();
  const shin = ankle.getWorldPosition(new Vector3()).sub(center).normalize();
  const bisector = thigh.add(shin).normalize();
  const rest = [], seated = [];
  for (let i = 0; i < skin.position.count; i++) {
    const p = new Vector3().fromBufferAttribute(skin.position, i).applyMatrix4(bind);
    if (Math.abs(p.y) > .02 || p.length() > .10) continue;
    rest.push(p.z * SCALE);
    seated.push(body.getVertexPosition(i, p).applyMatrix4(body.matrixWorld).dot(bisector));
  }
  const depth = samples => Math.max(...samples) - Math.min(...samples);
  assert.ok(rest.length > 0 && depth(rest) > 0);
  const ratio = depth(seated) / depth(rest);
  assert.ok(ratio > .9 && ratio < 1.1, side + " seated knee depth relative to bind pose: " + ratio);
}
console.log("PASS: Both knees retain their depth when seated");
const hips = scene.getObjectByName("mixamorigHips");
const start = hips.getWorldPosition(new Vector3());
const seatedPort = ports[0].getWorldPosition(new Vector3());
mixer.setTime(stand.getClip().duration);
checkNeck();
const end = hips.getWorldPosition(new Vector3());
const raisedPort = ports[0].getWorldPosition(new Vector3());
assert.ok(raisedPort.y - seatedPort.y > 0.2, "The socket follows the head when standing");
assert.ok(head.worldToLocal(raisedPort).distanceTo(ports[0].position) < 1e-6, "Cable socket in head space");
assert.ok(end.y - start.y > 0.36, "Pilot rises from the chair");
assert.ok(Math.abs(SEAT - end.z - START) < 0.02, "No root jump between standing and walking");
{
  const sockets = loadTS("sci-fi/character/cables/cable-socket.ts");
  const { createCableDock, plugGeometry } = loadTS("obrii/cables/cable-dock.ts", {
    "../deck/deck-layout": layout, "../tour/journey": { LIFT },
    "../../sci-fi/character/cables/cable-socket": sockets,
  });
  const plug = plugGeometry();
  assert.equal(plug.attributes.color.count, plug.attributes.position.count);
  const cues = [];
  const audio = Object.assign(Object.create(DeckAudio.prototype), {
    ready: true, ctx: { state: "running" }, clips: new Map([["unplug", { duration: .66 }]]),
    play(buffer, gain, pan, rate, delay, offset, length, to) {
      assert.ok(gain > 0 && rate > 0 && length >= .24 && offset + length <= buffer.duration);
      assert.ok(Math.abs(to) < Math.abs(pan) && !delay);
      cues.push(Math.sign(pan));
    },
  });
  const journey = { progress: 0, target: TOTAL, audio };
  const dock = createCableDock(journey);
  const { leads, tether } = dock;
  const reducedMotion = { matches: false };
  const { createCableSignals, bindSignalPointer } = loadTS("obrii/cables/cable-signals.ts", {
    "./cable-colliders": { CABLE_RADIUS: .016 },
    "../../sci-fi/character/cables/cable-socket": sockets,
  }, { matchMedia: () => reducedMotion, AbortController, window: new EventTarget(), document: {} });
  const signals = createCableSignals(dock, 48);
  const signalGeometry = signals.mesh.geometry;
  const { track, position: strip } = signalGeometry.attributes;
  const channels = signals.mesh.material.uniforms.channels.value;
  const pulses = channel => channel.toArray().filter(distance => distance >= 0);
  const inFlight = () => channels.flatMap(pulses).length;
  function checkSignals() {
    signals.update(true, 1 / 60);
    const connected = leads.filter(lead => lead.locked && lead.catchUp === 1);
    assert.equal(signals.mesh.visible, inFlight() > 0);
    assert.equal(signalGeometry.drawRange.count, connected.length * 47 * 6);
    connected.forEach((lead, slot) => {
      const start = slot * 96;
      assert.equal(track.getZ(start), leads.indexOf(lead), "Compaction preserves each signal's phase");
      assert.equal(track.getY(start), 0);
      assert.equal(track.getX(start + 94), 0);
      assert.ok(new Vector3().fromBufferAttribute(strip, start + 94).distanceTo(lead.port) < 1e-5);
      assert.ok(new Vector3().fromBufferAttribute(strip, start).distanceTo(lead.origin) < 1e-5);
    });
  }
  const { dockGeometry } = loadTS("obrii/cables/dock-geometry.ts", { "../deck/deck-layout": layout });
  const crown = dockGeometry();
  const { position, stroke, finish } = crown.attributes;
  assert.ok(crown.index.count / 3 < 8000, "Keep the moving overhead rig in one low-poly mesh");
  assert.equal(position.count, stroke.count);
  assert.equal(position.count, finish.count);
  const bores = new Set();
  const point = new Vector3(), shift = new Vector3();
  for (let j = 0; j < position.count; ++j) {
    const socket = stroke.getW(j);
    point.fromBufferAttribute(position, j);
    shift.fromBufferAttribute(stroke, j);
    assert.ok(point.y > 2.3 && point.y + shift.y <= layout.dockRing.ceiling + .013);
    if (socket < 0) {
      assert.equal(shift.lengthSq(), 0);
      continue;
    }
    const { axis, port } = leads[socket];
    const distance = shift.dot(axis);
    assert.ok(distance >= 0 && distance <= layout.dockRing.travel + 1e-6);
    assert.ok(shift.addScaledVector(axis, -distance).length() < 1e-6, "Sleeves slide along the plug axis");
    // A moving centre at the back of each bore. The mating face is 28 mm below it.
    if (point.addScaledVector(axis, -.028).distanceTo(port) < 1e-5) {
      assert.ok(Math.abs(distance - layout.dockRing.travel) < 1e-6);
      bores.add(socket);
    }
  }
  assert.equal(bores.size, ports.length);
  crown.dispose();
  console.log("PASS: The overhead ring stays fixed, all eight bores match the helmet leads and retract inside the ceiling limit");
  const ropes = ports.map(() => Array.from({ length: 48 }, () => ({ current: new Vector3(), previous: new Vector3() })));
  const tick = (progress, reset = false) => {
    journey.progress = progress;
    const states = ropes.map((points, i) => {
      const root = ports[i].getWorldPosition(new Vector3());
      root.z -= SEAT + Math.max(0, progress - LIFT);
      points[0].current.copy(root);
      const state = tether(i, points, reset, 1 / 60, .13);
      assert.ok(root.equals(points[0].current));
      if (state?.locked && state.catchUp === 1) {
        assert.ok(points.at(-1).current.equals(leads[i].port));
        assert.ok(root.x * leads[i].port.x > 0, "The fan follows the orientation of the real helmet");
        const tangent = new Vector3().subVectors(points.at(-1).current, points.at(-2).current).normalize();
        assert.ok(tangent.dot(leads[i].axis) > .98, "Plugs enter their sockets axially");
        assert.ok(points.every(({ current }) => current.y > .2), "Suspended above the deck");
        assert.ok(points.slice(1).every(({ current }, j) => current.distanceTo(points[j].current) < .155));
      }
      return state;
    });
    checkSignals();
    return states;
  };
  for (let i = 0; i <= 50; i++) {
    mixer.setTime(stand.getClip().duration * i / 50);
    assert.ok(tick(LIFT * i / 50, i === 0).every(state => state.locked));
  }
  assert.equal(cues.length, 0);
  const version = strip.version;
  const root = new EventTarget();
  const unbind = bindSignalPointer(root, signals);
  const menu = { querySelectorAll: () => items };
  const items = Array.from({ length: 4 }, () => ({
    querySelector: () => null, closest: () => menu,
  }));
  const hover = target => {
    root.closest = () => target;
    root.dispatchEvent(Object.assign(new Event("pointermove"), { pointerType: "mouse" }));
  };
  const wait = frames => {
    for (let frame = 0; frame < frames; frame++) signals.update(true, 1 / 60);
  };
  hover(null);
  wait(600);
  assert.equal(inFlight(), 0, "Idle and movement on the background send nothing");
  assert.equal(signals.mesh.visible, false);
  hover(items[0]);
  checkSignals();
  assert.ok(signals.socketLight(6) > 0);
  const [distance] = pulses(channels[6]);
  hover(items[0]);
  wait(60);
  assert.equal(inFlight(), 1, "Movement inside one menu item does not retrigger");
  assert.ok(Math.abs(pulses(channels[6])[0] - distance - .53) < 1e-6);
  items.slice(1).forEach(hover);
  checkSignals();
  assert.equal(inFlight(), 4, "Multiple entries in the same frame all survive");
  assert.ok([6, 4, 3, 1].every(i => pulses(channels[i]).length === 1));
  assert.ok(pulses(channels[6])[0] > distance + .53, "Later entries never restart the first pulse");
  for (let i = 0; i < 40; i++) hover(items[i % items.length]);
  assert.equal(inFlight(), 32);
  assert.ok(pulses(channels[6]).some(d => d > distance + .53), "A full rack never overwrites an active slot");
  wait(900);
  hover(items[3]);
  checkSignals();
  assert.equal(inFlight(), 0, "Holding the pointer on a control cannot create a loop");
  assert.equal(signals.mesh.visible, false);
  for (const [shape, pair] of [["terrain", [5,6]], ["globe", [3,4]], ["cube", [1,2]]]) {
    hover({ querySelector: () => ({ dataset: { shape } }) });
    checkSignals();
    assert.ok(pair.every(i => pulses(channels[i]).length === 1));
  }
  reducedMotion.matches = true;
  checkSignals();
  hover(items[0]);
  assert.equal(inFlight(), 0);
  reducedMotion.matches = false;
  assert.equal(strip.version, version, "Pointer events reuse the stationary strip");
  hover(items[1]);
  signals.update(false, 1/60);
  assert.equal(signals.mesh.visible, false);
  checkSignals();
  assert.equal(inFlight(), 0, "Hidden cables cancel pending transmissions");
  hover(items[2]);
  unbind();
  hover(items[3]);
  assert.equal(inFlight(), 1);
  console.log("PASS: Event-only cable signals, independent menu entries, capacity and reduced motion");
  for (let i = 1; i <= 75; i++) tick(LIFT + i / 100);
  assert.equal(inFlight(), 0, "Disconnect cancels active replies");
  assert.deepEqual(cues, [1, -1, 1, -1]);
  assert.ok(ropes.every(rope => rope.at(-1).previous.y > rope.at(-1).current.y), "Downward release velocity");
  for (let i = 0; i < 100; i++) tick(LIFT + .75);
  assert.ok(tick(LIFT + .75).every(state => !state), "Free Verlet ropes after settling");
  for (let i = 74; i >= 0; i--) tick(LIFT + i / 100);
  assert.ok(leads.every(lead => lead.locked && lead.catchUp === 1));
  tick(TOTAL, true);
  tick(0, true);
  assert.equal(cues.length, 4, "Rewind and chapter jumps are silent");
  for (let i = 0; i <= 38; i++) tick(LIFT + i / 50);
  assert.equal(cues.length, 8, "A new walk rearms the four latches");
  audio.ctx.state = "suspended";
  audio.unplug(1, 0);
  assert.equal(cues.length, 8);
  signals.dispose();
  console.log("PASS: Dock signals follow each seated plug through release, rewind and silent seeks");
  console.log("PASS: Helmet stays docked through StandUp, four stereo releases, rewind and silent seeks");
}
stand.stop();
// Check the planted ankle on the actual skeleton throughout the last step.
const walk = mixer.clipAction(clips.get("SadWalking")).play();
const idle = mixer.clipAction(clips.get("Idle")).play();
const supportFoot = scene.getObjectByName("mixamorigRightFoot");
const ankle = new Vector3();
const planted = [];
for (let i = 0; i <= 32; i++) {
  const { root, stride, rest } = pose(TOTAL - .16 + i * .005);
  walk.time = (stride / WALK_CYCLE % 1) * walk.getClip().duration;
  walk.setEffectiveWeight(1 - rest);
  idle.setEffectiveWeight(rest);
  mixer.update(0);
  planted.push(supportFoot.getWorldPosition(ankle).z - root);
}
assert.ok(Math.max(...planted) - Math.min(...planted) < .01, "Support ankle slides less than 1 cm");
console.log("PASS: Scroll braking and planted foot through the final blend to Idle");
idle.stop();
walk.setEffectiveWeight(1);
mixer.setTime(0.4);
const forward = head.quaternion.clone();
for (const turn of [-0.68, 0.68]) {
  head.quaternion.copy(forward);
  head.rotateY(turn);
  checkNeck();
}
console.log("PASS: Textured pilot, matching neck normals and continuous seam while seated, standing and turning");

{
  const { pilotDissolve } = loadTS("obrii/pilot/pilot-dissolve.ts", {
    "three": await import("three"),
    "../deck/deck-layout": layout,
    "three/addons/math/MeshSurfaceSampler.js": await import("three/addons/math/MeshSurfaceSampler.js"),
  });
  const cable = new Mesh(new TubeGeometry(new LineCurve3(new Vector3(2,0,-2), new Vector3(2,1,-2)), 8,.01,5));
  const original = [body.material, portrait.material, cable.material];
  let fullCount;
  for (const mobile of [false, true]) {
    const fx = pilotDissolve(scene, cable, mobile);
    const programs = new Set();
    const renderer = { compile(object) { programs.add(object.material); } };
    for (let i = 0; i < 20; i++) {
      const before = programs.size;
      fx.warm(renderer);
      assert.ok(programs.size <= before + 1, "Prepare at most one program per frame");
    }
    assert.ok(programs.has(fx.cloud.material));
    assert.ok(!fx.cloud.visible, "Preparing the portal must not start the effect");
    [body, portrait, cable].forEach((part, index) => assert.equal(part.material, original[index]));
    fx.start();
    assert.ok([body, portrait, cable].every(part => programs.has(part.material)));
    const points = fx.cloud.geometry.attributes.position;
    assert.ok(points.array.every(Number.isFinite));
    assert.ok(points.getX(points.count - 1) > 1.95, "Include the cables");
    if (!mobile) {
      fullCount = points.count;
      assert.ok(fullCount > 11000);
    } else assert.ok(Math.abs(fullCount * .5 - points.count) < 2);
    const shader = { ...ShaderLib.standard, uniforms: {} };
    body.material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader, /discard/);
    assert.equal(shader.uniforms.elapsed, fx.cloud.material.uniforms.elapsed);
    fx.update(1/60, 720);
    assert.ok(fx.cloud.visible, "Draw the first wave without a frozen pre-roll");
    fx.update(1.1, 720);
    assert.ok(fx.cloud.visible && shader.uniforms.elapsed.value === 1.1);
    const last = points.count - 1;
    const x = points.getX(last);
    const version = points.version;
    fx.reset();
    assert.ok(!fx.cloud.visible);
    [body, portrait, cable].forEach((part, index) => assert.equal(part.material, original[index]));
    cable.position.x += .5;
    fx.start();
    assert.equal(points, fx.cloud.geometry.attributes.position);
    assert.ok(points.version > version && Math.abs(points.getX(last) - x - .5) < 1e-5,
      "Retry reuses the buffer and captures current cable positions");
    assert.equal(shader.uniforms.elapsed.value, 0);
    cable.position.x -= .5;
    fx.update(2.85, 720);
    assert.equal(fx.cloud.visible, false);
    fx.dispose();
    [body, portrait, cable].forEach((part, index) => assert.equal(part.material, original[index]));
  }
  cable.geometry.dispose();
  cable.material.dispose();
  console.log("PASS: Warm dissolve without altering the rig, capture current pose, halve mobile budget and reuse buffers on retry");
}

// A folded triangle shows its back face as a dark slit even when the UV seam
// stays welded. Compare the deformed face with the normals used for lighting.
function jointSurfaceCheck() {
  const joints = [];
  for (const side of ["Left", "Right"]) {
    for (const [joint, radius] of Object.entries({ ForeArm: .12, Leg: .155, Hand: .084, Foot: .084 })) {
      const name = "mixamorig" + side + joint;
      const index = body.skeleton.bones.findIndex(bone => bone.name === name);
      assert.notEqual(index, -1, name);
      const center = new Vector3().setFromMatrixPosition(body.skeleton.boneInverses[index].clone().invert());
      joints.push({ name, center, radius });
    }
  }
  const vertices = new Map();
  for (let i = 0; i < skin.position.count; i++) {
    const rest = new Vector3().fromBufferAttribute(skin.position, i);
    const joint = joints.find(j => rest.distanceTo(j.center) < j.radius);
    if (joint) vertices.set(i, { joint, rest, point: new Vector3(), normal: new Vector3() });
  }
  const faces = [];
  const indices = body.geometry.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const a = vertices.get(indices[i]), b = vertices.get(indices[i + 1]), c = vertices.get(indices[i + 2]);
    if (a && a.joint === b?.joint && a.joint === c?.joint) faces.push([a, b, c]);
  }
  for (const joint of joints) assert.ok(faces.some(([a]) => a.joint === joint), joint.name);
  const edge = new Vector3(), faceNormal = new Vector3(), surfaceNormal = new Vector3();
  return label => {
    scene.updateMatrixWorld(true);
    for (const [i, { rest, point, normal }] of vertices) {
      body.getVertexPosition(i, point);
      // Subtract the transformed origin so translation doesn't affect the normal.
      body.applyBoneTransform(i, normal.fromBufferAttribute(skin.normal, i).add(rest)).sub(point).normalize();
    }
    for (const [a, b, c] of faces) {
      faceNormal.subVectors(b.point, a.point).cross(edge.subVectors(c.point, a.point));
      surfaceNormal.addVectors(a.normal, b.normal).add(c.normal);
      assert.ok(faceNormal.dot(surfaceNormal) > 0, label + " folded a triangle at " + a.joint.name);
    }
  };
}

const checkJointSurface = jointSurfaceCheck();
mixer.stopAllAction();
const jointMixer = new AnimationMixer(scene);
for (const clip of animations) {
  const action = jointMixer.clipAction(clip).setLoop(LoopOnce, 1).play();
  action.clampWhenFinished = true;
  for (let frame = 0; frame <= 16; frame++) {
    action.time = clip.duration * frame / 16;
    jointMixer.update(0);
    checkJointSurface(clip.name + " at " + action.time);
  }
  action.stop();
}
console.log("PASS: Elbows, wrists, knees and ankles keep outward-facing triangles throughout pilot animations");

// The pilot is already facing down the deck when the turn pack finishes loading.
{
  const controller = "../character-controller/";
  const animation = controller + "character-animation/";
  const { createTurnClip, sampleTurnYaw } = loadTS(animation + "turn-in-place.ts", {
    "./adapt-mixamo-clip": loadTS(animation + "adapt-mixamo-clip.ts"),
  });
  const { FootIKSolver } = loadTS(animation + "foot-ik-core.ts", {
    "./ik-utils": loadTS(animation + "ik-utils.ts"),
    "../physics/platform": loadTS(controller + "physics/platform.ts"),
    "../physics/ray-cast": loadTS(controller + "physics/ray-cast.ts"),
  });
  const { HandGripSolver } = loadTS(controller + "character-attachment/hand-grip-core.ts", {
    "../character-animation/ik-utils": loadTS(animation + "ik-utils.ts"),
  });
  const { FLASHLIGHT_SCALE } = loadTS(controller + "character-attachment/flashlight-model.ts");
  const handleRadius = .0209 * FLASHLIGHT_SCALE; // straight section of flashlight.glb
  mixer.stopAllAction();
  const root = new Group();
  root.add(scene);
  scene.rotation.y = 0;
  const hand = scene.getObjectByName("mixamorigRightHand");
  const elbow = scene.getObjectByName("mixamorigRightForeArm");
  const knuckle = scene.getObjectByName("mixamorigRightHandMiddle1");
  const grip = new HandGripSolver();
  const at = bone => bone.getWorldPosition(new Vector3());
  const aim = new Vector3(0, 1.5, -5);
  idle.reset().play();
  mixer.update(.4);
  const open = knuckle.quaternion.clone();
  const relaxed = at(hand);
  const pose = grip.update(root, .25, null);
  const carry = pose.position.clone();
  assert.ok(at(hand).distanceTo(relaxed) < .001 && carry.y < at(hips).y - .1,
    "Rest the unlit flashlight beside the thigh");
  const seat = hand.worldToLocal(pose.position.clone());
  const inHand = rotation => hand.getWorldQuaternion(new Quaternion()).normalize().invert().multiply(rotation);
  const alignment = inHand(pose.rotation);
  root.updateMatrixWorld(true);
  const tip = name => {
    const points = [];
    const joint = body.skeleton.bones.indexOf(scene.getObjectByName("mixamorigRightHand" + name + "3"));
    for (let i = 0; i < skin.skinIndex.count; i++) {
      if (skin.skinIndex.getX(i) === joint) points.push(body.getVertexPosition(i, new Vector3()).applyMatrix4(body.matrixWorld));
    }
    return points;
  };
  const thumb = tip("Thumb");
  for (const name of ["Index", "Middle", "Ring", "Pinky"]) {
    const points = tip(name);
    const radius = Math.min(...points.map(p => p.clone().sub(pose.position).cross(pose.direction).length()));
    assert.ok(Math.abs(radius - handleRadius) < .002, name + " pad meets the flashlight handle");
    if (name === "Index" || name === "Middle") {
      assert.ok(thumb.some(p => points.some(q => p.distanceTo(q) < .004)), "Thumb rests over " + name);
    }
  }
  grip.restore();
  assert.ok(knuckle.quaternion.equals(open), "Dropping the light releases a held keyframe");

  // The rear view should keep the elbow close to its idle position, including
  // when aiming down. Only the forearm's local Z hinge bends in these clips.
  const shoulder = scene.getObjectByName("mixamorigRightArm");
  const restOffset = Math.abs(at(shoulder).x - at(elbow).x);
  const restArm = shoulder.quaternion.clone();
  const light = new HandGripSolver();
  for (const target of [new Vector3(0, 1.4, 4), new Vector3(0, 0, 2), new Vector3(0, 0, 1)]) {
    const beam = light.update(root, 2, target);
    const { x, y, z } = elbow.quaternion;
    assert.ok(Math.hypot(x, y) < .001 && z < 0, "Elbow flexes forward without twisting sideways");
    assert.ok(Math.abs(at(shoulder).x - at(elbow).x) < restOffset + .02, "Keep the elbow near the ribs");
    assert.ok(beam.direction.angleTo(target.clone().sub(beam.position)) < .1, "Beam still follows the view");
    if (target.y > 0) assert.ok(beam.position.z > at(hips).z + .25, "Aiming forward keeps the light ahead of the torso");
  }
  const forward = new Vector3(0, 1.4, 4);
  for (const hz of [30, 60, 120]) {
    const raised = light.update(root, 2, forward).position.clone();
    const last = raised.clone();
    for (let frame = 0; frame < hz / 2; frame++) {
      const unlit = light.update(root, 1 / hz, null);
      assert.ok(unlit.position.distanceTo(last) < 3.6 / hz, "Lower the arm smoothly");
      assert.ok(hand.worldToLocal(unlit.position.clone()).distanceTo(seat) < 1e-5, "Keep the handle seated");
      last.copy(unlit.position);
    }
    assert.ok(raised.y - last.y > .15 && last.distanceTo(carry) < .001, "Switching off lowers the light to the thigh");
    assert.ok(at(hand).distanceTo(relaxed) < .001 && !knuckle.quaternion.equals(open), "Lower the wrist without opening the fist");
    for (let frame = 0; frame < hz / 2; frame++) light.update(root, 1 / hz, forward);
    assert.ok(light.pose.position.distanceTo(raised) < .002, "Switching on raises the light again");
  }
  light.restore();
  assert.ok(shoulder.quaternion.equals(restArm), "Dropping the light releases the arm");
  idle.stop();

  // Measure the swing relative to the shoulder so torso bob alone cannot pass.
  const run = mixer.clipAction(clips.get("Run")).reset().play();
  const runningLight = new HandGripSolver();
  const stride = [];
  for (let i = 0; i < 32; i++) {
    run.time = run.getClip().duration * i / 32;
    mixer.update(0);
    const animated = at(elbow).z - at(shoulder).z;
    const held = runningLight.update(root, i === 0 ? .5 : 1 / 60, forward, true);
    const origin = at(shoulder);
    stride.push({ animated, elbow: at(elbow).z - origin.z, light: held.position.z - origin.z });
    assert.ok(held.direction.angleTo(forward.clone().sub(held.position)) < .06, "Keep the beam on target while running");
    assert.ok(hand.worldToLocal(held.position.clone()).distanceTo(seat) < 1e-5, "No grip slip while running");
    assert.ok(inHand(held.rotation).angleTo(alignment) < 1e-5, "No handle roll while running");
    checkJointSurface("Running with flashlight at " + run.time);
    runningLight.restore();
  }
  stride.sort((a, b) => a.animated - b.animated);
  const back = stride[0], front = stride.at(-1);
  assert.ok(front.elbow - back.elbow > .08 && front.light - back.light > .08,
    "The elbow and lit flashlight swing forward with the running arm");
  const runningWrist = at(hand);
  runningLight.update(root, .5, null, true);
  assert.ok(at(hand).distanceTo(runningWrist) < .001, "Switching off restores the full running swing");
  runningLight.restore();
  run.stop();
  console.log("PASS: The lit flashlight follows the running stride and stays aimed with a fixed grip");

  for (const [file, angle] of [["left turn 90", 90], ["right turn 90", -90], ["left turn", 180], ["right turn", -180]]) {
    root.rotation.y = Math.PI;
    root.updateMatrixWorld(true);
    const data = read("public/3d-models/animations-pack/Locomotion Pack/" + file + ".fbx");
    const source = new FBXLoader().parse(new Uint8Array(data).buffer, "");
    const turn = createTurnClip(source, scene, file, clips.get("Idle"));
    assert.ok(Math.abs(turn.total - angle * Math.PI / 180) < .25, file);
    const action = mixer.clipAction(turn.clip).setLoop(LoopOnce, 1).play();
    action.clampWhenFinished = true;
    const feet = new FootIKSolver();
    const deck = () => ({ y: 0, nx: 0, ny: 1, nz: 0 });
    const heights = [];
    for (let i = 0; i <= 60; i++) {
      action.time = turn.clip.duration * i / 60;
      root.rotation.y = Math.PI + sampleTurnYaw(turn, action.time);
      mixer.update(0);
      if (i === 0) assert.ok(hips.quaternion.angleTo(new Quaternion()) < .2, "No controller yaw in the hip keys");
      heights.push(at(hips).y);
      feet.update(root, turn.clip.duration / 60, true, deck);
      for (const { knee, bend } of feet.rig.legs) {
        const halfTurn = new Quaternion().slerp(knee.quaternion, .5);
        assert.ok(bend && Math.abs(halfTurn.dot(bend.quaternion)) > .99999, "Knee helper follows the final bend");
      }
      const held = grip.update(root, turn.clip.duration / 60, aim);
      if (i % 5 === 0) checkJointSurface(file + " with flashlight at " + action.time);
      assert.ok(hand.worldToLocal(held.position.clone()).distanceTo(seat) < 1e-5, "No handle slip during a turn");
      assert.ok(inHand(held.rotation).angleTo(alignment) < 1e-5, "No handle roll during a turn");
      assert.ok(new Vector3(0, 0, 1).applyQuaternion(held.rotation).distanceTo(held.direction) < 1e-5);
      if (i > 45) assert.ok(at(hand).sub(at(elbow)).angleTo(at(knuckle).sub(at(hand))) < .8, "Avoid folding the wrist");
    }
    assert.ok(Math.max(...heights) - Math.min(...heights) < .025, file + " keeps a natural step height");
    grip.restore();
    action.stop();
  }
  root.remove(scene);
  console.log("PASS: Flashlight finger contact, wrist alignment, release and four grounded turns on the pilot rig");
}

// Use the rig and the skinned hand from pilot.glb, including the actual
// fingertip surface rather than just the position of the last joint.
{
  mixer.stopAllAction();
  scene.rotation.y = 0;
  idle.reset().play();
  const hand = new ReaderArm(scene);
  const tipBone = scene.getObjectByName("mixamorigRightHandIndex3");
  const tipIndex = body.skeleton.bones.indexOf(tipBone);
  const { skinIndex, skinWeight } = body.geometry.attributes;
  const vertices = [];
  for (let i = 0; i < skinIndex.count; i++) {
    if (skinIndex.getX(i) === tipIndex && skinWeight.getX(i) > .5) vertices.push(i);
  }
  assert.ok(vertices.length > 0);
  const tip = new Vector3();
  function surfaceGap() {
    scene.updateMatrixWorld(true);
    let nearest = Infinity;
    for (const i of vertices) {
      body.getVertexPosition(i, tip);
      nearest = Math.min(nearest, body.localToWorld(tip).distanceTo(scanner));
    }
    return nearest;
  }
  for (const [fps, x, z] of [[30,-1.07,-.47], [60,-3.01,-1.08], [120,-1.81,-1.94]]) {
    const dt = 1 / fps;
    const result = [];
    const motion = new ReaderMotion(touched => result.push(touched));
    scene.position.set(x,.005,z);
    scene.rotation.y = 3 * Math.PI;
    let contactFrames = 0;
    let elapsed = 0;
    mixer.setTime(fps * .035);
    for (let frame = 0; frame < fps * 4; frame++) {
      const step = motion.drive(scene.position, scene.rotation.y, true, dt);
      if (!step) break;
      elapsed += dt;
      scene.position.x += step.vx * dt;
      scene.position.z += step.vz * dt;
      const diff = step.facing - scene.rotation.y;
      scene.rotation.y += Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-13 * dt));
      mixer.update(dt);
      const base = tipBone.quaternion.clone();
      const before = result.length;
      motion.update(hand, dt);
      const touching = surfaceGap() < .004;
      if (!before && result.length) {
        assert.ok(touching && elapsed > .84, "The scan starts at contact, never on E");
        assert.ok(Math.hypot(scene.position.x - stance.x, scene.position.z - stance.z) < .015);
      }
      if (touching) contactFrames++;
      hand.restore();
      assert.ok(tipBone.quaternion.equals(base), "Return the fingers to the mixer");
    }
    assert.deepEqual(result, [true]);
    assert.ok(contactFrames / fps > .2 && contactFrames / fps < .45, "Brief, stable press");
    assert.equal(motion.drive(scene.position, 0, true, dt), undefined, "Restore controls");
  }
  const outcome = [];
  const blocked = new ReaderMotion(hit => outcome.push(hit));
  for (let step = 0; step < 240; step++) {
    blocked.drive({x: -1, z: -1}, 0, true, 1/60);
    blocked.update(hand, 1/60);
  }
  assert.deepEqual(outcome, [false], "A blocked pilot cannot scan remotely");
  assert.equal(blocked.drive(stance, 0, true, 1/60), undefined);
  console.log("PASS: Physical approach, index fingertip contact and release at 30/60/120 Hz, blocked approach recovery");
}
{
  const { ConsoleMotion, desk, turn, yaw, sequence, keyTop, keyZ } = terminal;
  const hands = new TypingHands(scene);
  const { skinIndex, skinWeight } = body.geometry.attributes;
  const fingertips = sequence.map(({ x, middle }) => {
    const name = "mixamorig" + (x > 0 ? "Left" : "Right") + "Hand" + (middle ? "Middle" : "Index") + "3";
    const joint = body.skeleton.bones.indexOf(scene.getObjectByName(name));
    const indices = [];
    for (let i=0; i<skinIndex.count; i++) {
      if (skinIndex.getX(i) === joint && skinWeight.getX(i) > .5) indices.push(i);
    }
    return indices;
  });
  const vertex = new Vector3(), toLocal = turn.clone().invert();
  for (const [fps,x,z] of [[30,0,-1.6],[60,-1.4,.12],[120,.36,1.04]]) {
    const events = [];
    const motion = new ConsoleMotion(event => events.push(event));
    const dt = 1 / fps;
    scene.position.set(x,.49,z).applyQuaternion(turn).add(desk);
    scene.rotation.y = Math.PI;
    mixer.setTime(.02*fps);
    let strokes = 0;
    for (let frame=0; frame < fps*13; frame++) {
      const step = motion.drive(scene.position, scene.rotation.y, true, dt);
      if (!step) break;
      scene.position.x += dt * step.vx;
      scene.position.z += dt * step.vz;
      const angle = step.facing - scene.rotation.y;
      scene.rotation.y += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-13*dt));
      mixer.update(dt);
      const neck = scene.getObjectByName("mixamorigNeck");
      const base = neck.quaternion.clone();
      motion.update(hands,dt);
      if (motion.typed > strokes) {
        assert.equal(events.length, 0, "Wait for the last keystroke before releasing the cursor");
        assert.ok(Math.cos(scene.rotation.y-yaw) > .999);
        scene.updateMatrixWorld(true);
        const key = sequence[strokes];
        let tipY = Infinity;
        for (const index of fingertips[strokes]) {
          body.getVertexPosition(index, vertex);
          body.localToWorld(vertex).sub(desk).applyQuaternion(toLocal);
          if (Math.abs(vertex.x-key.x)<.019 && Math.abs(vertex.z-keyZ)<.018) tipY = Math.min(tipY, vertex.y);
        }
        assert.ok(Math.abs(tipY - (keyTop-.005)) < .009,
          `${fps} Hz, ${key.label}, finger height ${tipY}`);
        strokes++;
      }
      hands.restore();
      assert.ok(base.equals(neck.quaternion), "Mixer restores neck on each step");
      if (events[0] === "ready" && motion.time > terminal.openAt + .53) motion.leaving = true;
    }
    assert.equal(strokes,sequence.length);
    assert.deepEqual(events,["ready","done"]);
  }
  const events = [], blocked = new ConsoleMotion(e => events.push(e));
  for (let i=0;i<360;i++) {
    blocked.drive({ x:2.5,z:16.2 }, 0, true, 1/60);
    blocked.update(hands,1/60);
  }
  assert.deepEqual(events,["done"], "A blocked approach releases movement without selecting a route");
  const cancelled = [];
  const startup = new ConsoleMotion(event => cancelled.push(event));
  startup.drive(new Vector3(0,0,-.69).applyQuaternion(turn).add(desk), yaw, true, 1/60);
  for (let i=0;i<180;i++) {
    if (i === 110) startup.leaving = true;
    startup.update({ type() {} }, 1/60);
  }
  assert.deepEqual(cancelled, ["done"], "Escape during startup cannot open the picker later");
  assert.equal(read("public/sound/obrii/keys.wav").toString("ascii",0,4), "RIFF");
  console.log("PASS: Physical console approach, left/right fingertip contacts, route selection and blocked recovery");
}
console.log("PASS: Obrii Earth textures, chair clearance, compact projector geometry, six portfolio holograms, bounded scroll at 30/60/120 Hz, reversible route, pilot portrait, visor, eight cable sockets, animation handoff and stairs");

