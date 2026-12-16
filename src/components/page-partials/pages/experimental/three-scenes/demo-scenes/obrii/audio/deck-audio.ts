import { lifeCues, particles, portalCues, signals, type Cut } from "./interface-cues";
import { stations, type PaLine } from "../ship/ship-announcements";
import { chapters, type ProjectionKind } from "../tour/portfolio-route";
import { soundField, sourceAt, type Ear } from "./acoustics";
import { radio as radioPoint, type Point } from "../deck/deck-layout";
import type { CompanionTrail } from "../pik/companion-trail";
import { voiced } from "../pik/pik-remarks";
import type { PikCue, PikLink } from "../pik/pik-dialogue";
import type { CharacterControllerState } from "../../../character-controller/store/character-controller-store";
import type { AnimationAction } from "three";

// Normalized sole contacts measured on pilot.glb. Walk contains two full strides.
const contacts: Record<string, readonly number[]> = {
  SadWalking: [.21, .70],
  Walk: [.13, .37, .61, .88],
  Run: [.34, .83],
};

export function contactSide(clip: string, from: number, to: number) {
  const markers = contacts[clip];
  if (!markers) return 0;
  // Signed shortest arc, including a loop wrap or backwards scroll.
  const delta = to - from - Math.round(to - from);
  if (!delta || Math.abs(delta) >= .24) return 0;
  const direction = Math.sign(delta);
  for (let i = 0; i < markers.length; i++) {
    const gap = markers[i] - from;
    const ahead = direction * (gap - Math.round(gap));
    // Half-open interval so a frame exactly on a marker only fires once.
    if (ahead > 1e-7 && ahead <= Math.abs(delta) + 1e-7) return (i % 2 ? 1 : -1) * direction;
  }
  return 0;
}

const TUNE_SECONDS = 1.32;
const STEP_LENGTH = .36; // 10 heel-to-toe takes in steps.flac
const PIK_STEP = .2; // Five sole and latch variations in pik-steps.flac

type Cue = "hull" | "engine" | "drive" | "vent" | "terminal" | "rift" | "arc" | "signal"
  | "tuner" | "steps" | "hologram" | "scan" | "pik-steps" | "pik-servo" | "keys" | "assembly" | "jump" | "unplug" | "portal"
  | "life" | "radio-numbers" | "radio-morse" | "radio-pulsar";
// The hull bed: a 48 s ambient loop with .3 s of wrap-around on each side.
const HULL_LOOP = { pad: .3, length: 48 };
type Loop = { voice: AudioBufferSourceNode; volume: GainNode; eq: BiquadFilterNode; stereo: StereoPannerNode };
// The grain clusters converge on the projector in time with the shader.
const cascade = [.105, .267, .421, .56, .68, .794, .883, .95];
const pairs = [.12, .195, .38, .45, .64, .703, .86, .935];
const scanLine = [.10, .245, .32, .405, .6, .72, .832, .947];
const { drift, haze, mist, sparks, glints, halo } = particles;
const signatures = {
  frontend:  { pitch: 1,    beats: cascade,  cuts: [haze, mist, haze, glints, mist, sparks, glints, haze] },
  dna:       { pitch: 1.06, beats: pairs,    cuts: [mist, glints, mist, sparks, haze, glints, mist, haze] },
  telemetry: { pitch: .94,  beats: scanLine, cuts: [haze, mist, mist, glints, haze, sparks, mist, glints] },
  terrain:   { pitch: .84,  beats: cascade,  cuts: [haze, haze, mist, glints, mist, sparks, haze, mist] },
  globe:     { pitch: .89,  beats: pairs,    cuts: [mist, haze, sparks, mist, glints, haze, mist, glints] },
  gamepad:   { pitch: .97,  beats: scanLine, cuts: [glints, haze, mist, glints, sparks, mist, glints, haze] },
} satisfies Record<ProjectionKind, { pitch: number; beats: number[]; cuts: Cut[] }>;
type Assembly = { output: GainNode; phase: number };

type Speech = {
  cue: PikCue;
  link: PikLink;
  playing?: { source: AudioBufferSourceNode; gain: GainNode; stereo: StereoPannerNode; start: number };
};

// One context per audible deck, created from the sound button gesture.
export class DeckAudio {
  private readonly ctx = new AudioContext();
  private readonly bus = this.ctx.createGain();
  private readonly ambience = this.ctx.createGain();
  private speech?: Speech;
  private readonly abort = new AbortController();
  private readonly clips = new Map<Cue, AudioBuffer>();
  private readonly pending = new Set<Cue>();
  private readonly loops = new Map<Cue, Loop>();
  private lastAction: AnimationAction | null = null;
  private phase = 0;
  private distance = 0;
  private nextFootfall = 0;
  private nextProjection = 0;
  private tracing?: GainNode;
  private nextPreview = 0;
  private readonly assemblies = new Map<number, Assembly>();
  private grounded = false;
  private airborne = false;
  private fallSpeed = 0;
  private nextMix = 0;
  private sample = 0;
  private ready = false;
  private tunedAt = Infinity;
  private station = 0;
  private ear?: Ear;
  private siren = 0;
  private nextSiren = 0;
  private pa?: AudioBufferSourceNode;
  private pik?: { path: CompanionTrail; time: number; contact: number; yaw: number; neck: number; pitch: number };

  private async load(name: Cue) {
    const ext = name === "signal" || name === "hull" ? "m4a" : name === "keys" ? "wav" : "flac";
    const res = await fetch(`/sound/obrii/${name}.${ext}`, { signal: this.abort.signal });
    if (!res.ok) throw new Error(`Cannot load deck sound ${name}`);
    const buffer = await this.ctx.decodeAudioData(await res.arrayBuffer());
    if (!this.abort.signal.aborted) this.clips.set(name, buffer);
  }

  private warm(name: Cue) {
    if (this.clips.has(name) || this.pending.has(name)) return;
    this.pending.add(name);
    // An optional instrument failing shouldn't stop the walk or cause a fetch on every frame.
    void this.load(name).catch(() => {
      if (!this.abort.signal.aborted) console.warn(`Deck audio unavailable: ${name}`);
    });
  }

  async start() {
    await Promise.all([
      this.ctx.resume(), this.load("steps"), this.load("hologram"), this.load("scan"),
    ]);
    if (this.abort.signal.aborted) return;
    this.ready = true;
    // The ambient bed is the largest clip: fade it in once decoded instead of
    // holding the first sounds back for it.
    this.warm("hull");
    this.warm("unplug");
    this.warm("assembly");
    this.warm("portal");
    this.warm("life");
    this.ambience.connect(this.bus);
    this.bus.connect(this.ctx.destination);
    this.bus.gain.setValueAtTime(0, this.ctx.currentTime);
    this.bus.gain.linearRampToValueAtTime(.53, this.ctx.currentTime + .55);
    document.addEventListener("visibilitychange", this.visibility);
    if (document.hidden) this.visibility();
  }

  private visibility = () => {
    this.lastAction = null;
    this.grounded = this.airborne = false;
    if (this.pik) this.pik.time = -Infinity;
    const change = document.hidden ? this.ctx.suspend() : this.ctx.resume();
    void change.catch(() => {});
  };

  private play(buffer: AudioBuffer, level: number, pan: number, rate = 1, delay = 0, offset = 0, length = buffer.duration, to = pan, output = this.ambience) {
    const source = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    const stereo = this.ctx.createStereoPanner();
    const start = this.ctx.currentTime + delay;
    gain.gain.value = level;
    stereo.pan.setValueAtTime(pan, start);
    if (to !== pan) stereo.pan.linearRampToValueAtTime(to, start + length * .72 / rate);
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(gain).connect(stereo).connect(output);
    source.start(start, offset, length);
  }

  private layer(name: Cue, level: number, pan: number, cutoff: number, rate = 1) {
    const now = this.ctx.currentTime;
    const servo = name === "pik-servo";
    let layer = this.loops.get(name);
    if (level < .003) {
      if (layer) {
        layer.volume.gain.setTargetAtTime(0, now, servo ? .022 : .065);
        layer.voice.stop(now + (servo ? .13 : .4));
        this.loops.delete(name);
      }
      return;
    }
    const buffer = this.clips.get(name);
    if (!buffer) { this.warm(name); return; }
    if (!layer) {
      const voice = this.ctx.createBufferSource();
      const volume = this.ctx.createGain();
      const stereo = this.ctx.createStereoPanner();
      const eq = this.ctx.createBiquadFilter();
      voice.buffer = buffer;
      voice.loop = true;
      if (name === "hull") {
        // Loop the exact bar between the AAC pads (scripts/obrii-hull-loop.mjs).
        voice.loopStart = HULL_LOOP.pad;
        voice.loopEnd = HULL_LOOP.pad + HULL_LOOP.length;
      }
      voice.playbackRate.value = rate;
      eq.type = "lowpass";
      eq.frequency.value = cutoff;
      eq.Q.value = -.5;
      volume.gain.value = 0;
      stereo.pan.value = pan;
      voice.connect(eq).connect(volume).connect(stereo).connect(this.ambience);
      if (name === this.channel) voice.start(Math.max(now, this.tunedAt), Math.max(0, now - this.tunedAt) % buffer.duration);
      else if (name === "hull") voice.start(now, HULL_LOOP.pad + now % HULL_LOOP.length);
      else voice.start(now, (now * rate) % buffer.duration);
      layer = { voice, volume, eq, stereo };
      this.loops.set(name, layer);
    }
    layer.volume.gain.setTargetAtTime(level, now, servo ? .023 : .14);
    layer.stereo.pan.setTargetAtTime(pan, now, .085);
    layer.eq.frequency.setTargetAtTime(cutoff, now, .15);
    layer.voice.playbackRate.setTargetAtTime(rate, now, servo ? .042 : .36);
  }

  get radioOn() { return this.tunedAt < Infinity; }

  private get channel(): Cue { return stations[this.station || 0].clip; }

  // Turn the dial to the next station: static while the needle travels.
  tune(index: number) {
    const next = ((index % stations.length) + stations.length) % stations.length;
    if (next === this.station) return;
    this.layer(this.channel, 0, 0, 0);
    this.station = next;
    this.warm(this.channel);
    if (!this.radioOn || !this.ready || this.ctx.state !== "running") return;
    const pan = this.ear ? sourceAt(this.ear, radioPoint, 7.7, 2.4).pan : 0;
    this.signal(lifeCues.static, .5, pan, 1);
    this.tunedAt = this.ctx.currentTime + lifeCues.static.length * .8;
  }

  get tuning() {
    return Math.min(1, Math.max(0, 1 + (this.ctx.currentTime - this.tunedAt) / TUNE_SECONDS));
  }

  // Read the playing loop before distance attenuation. No analyser node or
  // extra decode, and the meter stays in time when the audio clock pauses.
  get radioLevel() {
    if (!this.radioOn) return 0;
    const elapsed = this.ctx.currentTime - this.tunedAt;
    const seeking = elapsed < 0;
    if (seeking && this.station) return .35 + .3 * Math.random();
    const clip = seeking ? this.clips.get("tuner") : this.loops.get(this.channel)?.voice.buffer;
    if (!clip) return 0;
    const pcm = clip.getChannelData(0);
    const start = Math.max(0, Math.floor((seeking ? elapsed + TUNE_SECONDS : elapsed) * clip.sampleRate));
    let power = 0;
    for (let i = 0; i < 64; i++) {
      const sample = pcm[(start + i * 12) % pcm.length];
      power += sample * sample;
    }
    return Math.min(1, (seeking ? 8 : 5.6) * Math.sqrt(power / 64));
  }

  private signal(cut: Cut, level: number, pan = 0, pitch = 1, delay = 0, output = this.ambience) {
    const buffer = this.clips.get(cut.bank);
    if (buffer && this.ready && this.ctx.state === "running") {
      this.play(buffer, level, pan, pitch, delay, cut.offset, cut.length, pan, output);
    }
  }

  keystroke(i: number) {
    if (!this.ready || this.ctx.state !== "running") return;
    const sample = this.clips.get("keys");
    const pan = i % 2 ? .13 : -.13;
    if (sample) this.play(sample, .4, pan, 1 - .018 * (i % 5), 0, (i % 4) * .1, .1);
    // The eight segments of the console light up under the pilot's fingers.
    this.signal(signals.tick, .26, pan, .73 + .052 * (i % 8), .016);
  }

  respond(action: "wake" | "sleep" | "unlock" | "power" | "choose" | "preview" | "cancel" | "play" | "enter") {
    if (!this.ready || this.ctx.state !== "running") return;
    const { tick, ping, close, confirm, power } = signals;
    const scan = this.clips.get("scan")!;
    switch (action) {
      case "enter":
        this.play(scan, .31, -.18, .68, .08, 0, scan.duration, .28);
        this.signal(particles.spectrum, .51, .21, .81, .36);
        this.signal(particles.sweep, .54, -.24, .65, 1.07);
        this.signal(particles.glass, .42, .18, 1.31, 1.41);
        this.signal(particles.seal, .64, 0, .75, 1.93);
        // The pilot's body breaks into light on the same clock as the dissolve.
        this.signal(portalCues.dissolve, .86, 0, 1);
        break;
      case "wake":
        this.signal(tick, .47, .07, .89);
        this.signal(ping, .66, .13, 1.45, .055);
        this.signal(confirm, .51, .13, 1.37, .162);
        break;
      case "sleep":
        this.signal(close, .63, .08, .83);
        break;
      case "unlock":
        this.signal(tick, .62, -.04, .86);
        this.play(scan, .29, -.12, .89, .018, 0, scan.duration, .13);
        this.signal(confirm, .79, 0, 1.03, .28);
        break;
      case "power":
        this.signal(power, .91, .12, .77);
        this.signal(ping, .57, -.18, 1.09, .43);
        break;
      case "preview":
        if (this.ctx.currentTime >= this.nextPreview) {
          this.nextPreview = this.ctx.currentTime + .09;
          this.signal(tick, .39, 0, .92);
        }
        break;
      case "choose":
        // The ring swings through the channels and latches on the new route.
        this.signal(portalCues.retune, .7, .06, 1, .03);
        this.signal(confirm, .77, -.09, .89);
        this.play(scan, .26, -.32, 1.28, .052, 0, scan.duration, .29);
        this.signal(tick, .58, .13, .73, .145);
        break;
      case "cancel":
        this.signal(close, .42, 0, 1.28);
        break;
      case "play":
        this.signal(ping, .62, 0, .96);
        this.signal(tick, .35, 0, 1.08, .084);
        break;
    }
  }

  // The browser caches the compressed files. Hold only the current decoded
  // line, and discard late responses from a previous zone or an old playthrough.
  private async speak(speech: Speech) {
    try {
      const res = await fetch(`/sound/obrii/pik/${speech.cue}.m4a`, { signal: this.abort.signal });
      if (!res.ok) throw Error("Speech unavailable");
      const buffer = await this.ctx.decodeAudioData(await res.arrayBuffer());
      if (speech !== this.speech || speech.link.cue !== speech.cue) return;
      const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
      const stereo = this.ctx.createStereoPanner();
      source.buffer = buffer;
      source.connect(gain).connect(stereo).connect(this.bus);
      const start = this.ctx.currentTime;
      speech.playing = { source, gain, stereo, start };
      speech.link.speaking = true;
      this.ambience.gain.setTargetAtTime(.46, start, .05);
      source.onended = () => {
        if (speech !== this.speech) return;
        speech.playing = undefined;
        speech.link.speaking = false;
        speech.link.level = 0;
        this.ambience.gain.setTargetAtTime(1, this.ctx.currentTime, .2);
      };
      source.start(start);
    } catch {
      if (this.speech === speech) {
        speech.link.speaking = false;
        this.ambience.gain.setTargetAtTime(1, this.ctx.currentTime, .16);
        console.warn("PIK voice unavailable", speech.cue);
      }
    }
  }

  private stopSpeech() {
    if (!this.speech) return;
    const { playing, link } = this.speech;
    this.speech = undefined;
    link.speaking = false;
    link.level = 0;
    if (playing) {
      const now = this.ctx.currentTime;
      playing.gain.gain.setTargetAtTime(0, now, .008);
      playing.source.stop(now + .035);
      this.ambience.gain.setTargetAtTime(1, now, .16);
    }
  }

  private dialogue(ear: Ear, link?: PikLink) {
    if (link?.cue !== this.speech?.cue) {
      this.stopSpeech();
      if (link?.cue && voiced(link.cue)) {
        this.speech = { cue: link.cue, link };
        void this.speak(this.speech);
      }
    }
    const line = this.speech?.playing;
    if (!line || !link) return;
    const x = link.head.x - ear.x, z = link.head.z - ear.z;
    const d = Math.hypot(x, z);
    const pan = d > 7 ? 0 : (x * ear.rightX + z * ear.rightZ) / Math.max(.6, d);
    line.stereo.pan.setTargetAtTime(.58 * pan, this.ctx.currentTime, .06);
    const clip = line.source.buffer!;
    const samples = clip.getChannelData(0);
    const first = Math.floor((this.ctx.currentTime - line.start) * clip.sampleRate);
    let peak = 0;
    for (let i = first; i < Math.min(samples.length, first + 960); i += 12) peak = Math.max(peak, Math.abs(samples[i]));
    link.level = Math.min(1, peak * 2.4);
  }

  private movement(ear: Ear, now: number, link?: PikLink) {
    const path = link?.motion;
    const last = this.pik;
    if (!path) {
      if (last) this.layer("pik-servo", 0, 0, 0);
      this.pik = undefined;
      return;
    }
    // Each foot reaches full extension as its knee straightens at π/2.
    // The trail accumulates phase from actual distance, including on stairs.
    const contact = Math.floor(path.phase / Math.PI + .5);
    const { neckYaw: neck, neckPitch: pitch } = link;
    if (!last || last.path !== path || now - last.time > .2) {
      if (last) this.layer("pik-servo", 0, 0, 0);
      this.pik = { path, time: now, contact, yaw: path.yaw, neck, pitch };
      return;
    }

    // Measure turns over at least one physics step, even on high-refresh displays.
    const dt = now - last.time;
    if (dt < .025 && last.contact === contact) return;
    // Exclude the slight head bob that already follows the walking cycle.
    const tilt = path.speed < .1 ? pitch - last.pitch : 0;
    const angle = Math.abs(path.yaw - last.yaw) + Math.hypot(neck - last.neck, tilt);
    const turn = Math.min(1, Math.max(0, (angle / Math.max(dt, .016) - .22) / 3.6));
    const speed = Math.min(1, Math.max(0, (path.speed - .08) / 4.32));
    const plant = last.contact + 1 === contact && speed > 0;
    last.contact = contact;
    last.time = now;
    last.yaw = path.yaw;
    last.neck = neck;
    last.pitch = pitch;
    if (!turn && !speed && !this.loops.has("pik-servo")) return;

    const motor = sourceAt(ear, [path.x, path.y + .61, path.z], 8, 1.1);
    const load = Math.min(1, speed * 1.8 + turn);
    const stroke = Math.abs(Math.cos(path.phase));
    this.layer("pik-servo", motor.level * load * (.24 + .17 * stroke), motor.pan,
      900 + 4800 * motor.level, .73 + .35 * speed + .40 * turn + .09 * stroke);

    const steps = this.clips.get("pik-steps");
    if (!plant || !steps) return;
    const side = contact % 2 ? 1 : -1;
    const foot = sourceAt(ear, [
      path.x + side * .11 * Math.cos(path.yaw), path.y + .06,
      path.z - side * .11 * Math.sin(path.yaw),
    ], 8, 1.5);
    if (foot.level < .015) return;
    // Keep individual impacts lighter as the two feet overlap at a sprint.
    const accent = side > 0 ? 1 : .89 - .44 * speed;
    const weight = Math.min(1, speed * 5) * (.79 - .24 * speed) * accent;
    this.play(steps, weight * foot.level, foot.pan, .90 + .18 * speed - .049 * side,
      0, (contact * 3 % 5) * PIK_STEP, PIK_STEP);
  }

  update(ear: Ear, portalPowered = false, link?: PikLink) {
    this.ear = ear;
    // Replay can disconnect PIK mid-line or while a clip is decoding.
    if (!link && this.speech) this.stopSpeech();
    const now = this.ctx.currentTime;
    if (!this.ready || this.ctx.state !== "running") return;
    this.movement(ear, now, link);
    if (now < this.nextMix) return;
    this.nextMix = now + .065;
    if (link) {
      this.warm("pik-steps");
      this.warm("pik-servo");
    }
    this.dialogue(ear, link);
    const field = soundField(ear);
    if (ear.z > 12) this.warm("keys");
    const { hull, window, cabinDepth, engine, drive, drivePan, vent, server, computer, portal, receiver } = field;
    const sway = Math.sin(now * .314);
    // The hull bed is a tonal ambient pad: breathe its level and space, never
    // its pitch, which would only sound out of tune.
    this.layer("hull", hull * (1 + .065 * sway), .12 * Math.sin(now * .266),
      5200 - 3300 * cabinDepth - 1500 * window);
    this.layer("engine", engine * .85, drivePan * .5, 255 + engine * 520, .87 + .135 * engine);
    this.layer("drive", drive * .77, drivePan, 400 + 3650 * drive, .91 + .037 * Math.cos(now * .23));
    this.layer("vent", vent.level * .91, vent.pan, 360 + 6400 * vent.level, .91 + .075 * Math.sin(ear.z * .43));
    const pc = computer.level >= server.level * .52;
    const machine = pc ? computer : server;
    this.layer("terminal", machine.level * (pc ? 1.1 : .52), machine.pan,
      470 + 6400 * machine.level, pc ? 1 : .81);
    this.layer("rift", portalPowered ? portal.level * 1.03 : 0, portal.pan * .73 + .21 * Math.sin(now * .8),
      480 + 9800 * portal.level, .88 + .12 * portal.level + .022 * Math.sin(now * .94));

    if (ear.z > -3 && ear.z < 16) this.warm("arc");
    if (ear.z > 3 && ear.z < 12 && ear.x < 1) {
      this.warm("tuner");
      this.warm(this.channel);
    }
    const tuner = this.clips.get("tuner");
    if (!this.radioOn && field.atRadio && tuner && this.clips.has(this.channel)) {
      this.play(tuner, .57, receiver.pan);
      this.tunedAt = now + TUNE_SECONDS;
    }
    if (ear.x > -1.1 || ear.z < 4.85 || ear.z > 10.75) this.tunedAt = Infinity;
    this.layer(this.channel, this.radioOn && now >= this.tunedAt - .05 ? .65 * receiver.level : 0, receiver.pan, 550 + 4700 * receiver.level);

    // The alarm while it sounds.
    if (this.siren && now >= this.nextSiren) {
      this.nextSiren = now + 1.75;
      this.signal(lifeCues.klaxon, .36 * this.siren, -.15, 1);
      this.signal(lifeCues.klaxon, .3 * this.siren, .2, 1.003, .02);
    }
  }

  spark(ear: Ear, position: Point) {
    const sound = this.clips.get("arc");
    if (!sound || this.ctx.state !== "running") return;
    const { level, pan } = sourceAt(ear, position, 7.6, 1.75);
    if (level > .02) this.play(sound, .89 * level, pan, .91 + Math.random() * .21);
  }

  project(index: number, pan: number, phase: number, brightness: number) {
    const now = this.ctx.currentTime;
    const { pitch, beats, cuts } = signatures[chapters[index].kind];
    const rate = pitch * .68;
    let projection = this.assemblies.get(index);
    if (!phase) {
      if (!projection) return;
      // Let the tail die away without firing a second UI sound on exit.
      projection.output.gain.setTargetAtTime(0, now, projection.phase === 1 ? .11 : .035);
      this.assemblies.delete(index);
      return;
    }
    const sound = this.clips.get("assembly");
    if (!sound || !this.ready || this.ctx.state !== "running" || projection?.phase === phase) return;
    const centre = pan * .46;
    if (!projection) {
      if ((phase < 1 && brightness < .04) || now < this.nextProjection) return;
      this.nextProjection = now + .24;
      const output = this.ctx.createGain();
      output.connect(this.ambience);
      projection = { output, phase };
      this.assemblies.set(index, projection);
      if (phase < .75) {
        const skip = phase < .13 ? 0 : drift.length * phase;
        if (skip) {
          output.gain.setValueAtTime(0, now);
          output.gain.linearRampToValueAtTime(1, now + .006);
        }
        this.play(sound, .61, pan * .59, rate, 0,
          drift.offset + skip, drift.length - skip, centre, output);
      }
    }
    const { output, phase: previous } = projection;
    for (let i = 0; i < beats.length; i++) {
      const at = beats[i];
      if (at <= previous || at > phase) continue;
      const width = (1 - at) * .54 * ((i + index) % 2 ? -1 : 1);
      const start = Math.max(-1, Math.min(1, centre * (.56 + .44 * at) + width));
      const cut = cuts[i];
      this.play(sound, .23 + .09 * at, start, rate, 0, cut.offset, cut.length, centre, output);
    }
    if (phase === 1) {
      // Reduced motion skips the swell and gets only a faint release.
      this.signal(halo, previous < 1 ? .44 : .18, centre, rate, 0, output);
    }
    projection.phase = phase;
  }

  /** A country outline on the bow-window globe draws in like a small hologram:
   *  the globe projection's own swell, three clusters and halo, compressed.
   *  `seed` keeps each country's voicing the same every time it is traced. */
  trace(seed: number) {
    const sound = this.clips.get("assembly");
    if (!sound || !this.ready || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    // A quick sweep across countries replaces the last trace, never stacks.
    this.tracing?.gain.setTargetAtTime(0, now, .03);
    const output = this.ctx.createGain();
    output.connect(this.ambience);
    this.tracing = output;
    const { pitch, cuts } = signatures.globe;
    const rate = pitch * .68 * (.97 + .06 * ((seed * 7) % 5) / 4);
    const side = seed % 2 ? 1 : -1;
    // The last third of the swell: it rises in ~.3 s instead of .9 s.
    const swell = drift.length * .66;
    this.play(sound, .42, -.12 * side, rate, 0, drift.offset + swell, drift.length - swell, .1 * side, output);
    for (let i = 0; i < 3; i++) {
      const cut = cuts[(seed + i * 3) % cuts.length];
      const at = .16 + .085 * i;
      this.play(sound, .17 + .04 * i, side * (.3 - .25 * i), rate, at, cut.offset, cut.length, side * .08, output);
    }
    this.play(sound, .2, 0, rate, .42, halo.offset, halo.length, 0, output);
  }

  /** A positional one-shot from the life bank, heard from the pilot. */
  effect(cut: Cut, at: Point, radius = 9, level = 1, rate = 1) {
    if (!this.ear || !this.ready || this.ctx.state !== "running") return;
    const sound = sourceAt(this.ear, at, radius, 1.1);
    if (sound.level > .01) this.signal(cut, level * sound.level, sound.pan, rate);
  }

  /** A non-positional interface or ship-wide sound. */
  cue(cut: Cut, level = .6, rate = 1, pan = 0) {
    this.signal(cut, level, pan, rate);
  }

  alarm(level: number) {
    if (level && !this.siren) this.nextSiren = 0;
    this.siren = level;
  }

  // A chime and a voice from the ceiling horns. The ambience ducks beneath it.
  async announce(line: PaLine) {
    if (!this.ready) return;
    try {
      const res = await fetch(`/sound/obrii/pa/${line}.flac`, { signal: this.abort.signal });
      if (!res.ok) throw Error("PA unavailable");
      const buffer = await this.ctx.decodeAudioData(await res.arrayBuffer());
      if (this.abort.signal.aborted || this.ctx.state !== "running") return;
      this.pa?.stop();
      const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = .62;
      source.connect(gain).connect(this.bus);
      const start = this.ctx.currentTime;
      this.ambience.gain.setTargetAtTime(.6, start, .2);
      source.onended = () => {
        if (this.pa !== source) return;
        this.pa = undefined;
        if (!this.speech?.playing) this.ambience.gain.setTargetAtTime(1, this.ctx.currentTime, .4);
      };
      this.pa = source;
      source.start(start);
    } catch {
      if (!this.abort.signal.aborted) console.warn("PA unavailable", line);
    }
  }

  // The console has just run its code: the ring charges and catches .8 s
  // later, as the deck reports the portal online and the rift bed fades in.
  ignite() {
    this.signal(portalCues.ignite, .78, .1, 1);
  }

  // The controller publishes lift-off only after its anticipation and ground
  // checks. This covers keyboard and joystick without firing on a held key.
  jump(controls?: Pick<CharacterControllerState, "isGrounded" | "velocity" | "isMoving">) {
    if (!controls || !this.ready || this.ctx.state !== "running") {
      this.grounded = this.airborne = false;
      return;
    }
    const sound = this.clips.get("jump");
    if (!sound) this.warm("jump");
    const { isGrounded, velocity, isMoving } = controls;
    if (this.grounded && !isGrounded && velocity.y > 2.5) {
      this.airborne = true;
      this.fallSpeed = 0;
      if (sound) this.play(sound, .9, -.04, isMoving ? 1.07 : .98, 0, 0, .48, .04);
    }
    if (this.airborne) {
      this.fallSpeed = Math.max(this.fallSpeed, -velocity.y);
      if (isGrounded) {
        this.airborne = false;
        this.nextFootfall = this.ctx.currentTime + .16;
        const weight = Math.min(1, this.fallSpeed / 6);
        if (sound) this.play(sound, .58 + .39 * weight, .025, 1.08 - .1 * weight, 0, .48, .68);
      }
    }
    this.grounded = isGrounded;
  }

  unplug(side: number, latch: number) {
    const sound = this.clips.get("unplug");
    if (!this.ready || !sound || this.ctx.state !== "running") return;
    // The latch is on the wall. Pan the trailing air and cable back inwards.
    const split = .24; // dry spring catch, followed by the longer pressure release
    const second = latch % 2;
    const rate = [1.06, .96, 1.13, .89][latch];
    this.play(sound, latch === 3 ? .85 : .7, side * .67, rate, 0,
      second ? split : 0, second ? sound.duration - split : split, side * .2);
  }

  walk(action: AnimationAction | null, distance: number, pace: number) {
    const steps = this.clips.get("steps");
    const previous = this.lastAction;
    this.lastAction = action;
    if (!action || !steps || this.ctx.state !== "running") return;
    const clip = action.getClip();
    const phase = action.time / clip.duration;
    const continuous = action === previous && Math.abs(distance - this.distance) <= .15;
    const side = continuous ? contactSide(clip.name, this.phase, phase) : 0;
    this.phase = phase;
    this.distance = distance;
    if (!side || this.ctx.currentTime < this.nextFootfall) return;
    this.nextFootfall = this.ctx.currentTime + .145;
    const run = clip.name === "Run";
    // Ease the contact as the controller brakes or the scroll settles.
    const weight = Math.sqrt(Math.min(1, Math.max(0, pace)));
    const level = (run ? .85 : clip.name === "SadWalking" ? .64 : .7) * (.48 + .52 * weight);
    const rate = (run ? .99 : .91) + .061 * weight + .042 * (Math.random() - .5);
    this.play(steps, level, side * .085, rate, 0, this.sample * STEP_LENGTH, STEP_LENGTH);
    this.sample = (this.sample + 3) % 10;
  }

  dispose() {
    if (this.abort.signal.aborted) return;
    this.stopSpeech();
    this.abort.abort();
    this.ready = false;
    this.tunedAt = Infinity;
    this.pa?.stop();
    this.pik = undefined;
    this.assemblies.clear();
    this.clips.clear();
    this.loops.clear();
    document.removeEventListener("visibilitychange", this.visibility);
    this.lastAction = null;
    if (this.ctx.state === "running") {
      this.bus.gain.cancelScheduledValues(this.ctx.currentTime);
      this.bus.gain.setTargetAtTime(0, this.ctx.currentTime, .009);
      window.setTimeout(() => void this.ctx.close(), 55);
    } else void this.ctx.close();
  }
}
