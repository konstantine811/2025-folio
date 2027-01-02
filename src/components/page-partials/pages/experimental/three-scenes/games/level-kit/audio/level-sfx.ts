import { Vector3, type Camera } from "three";
import { CUT_TIME, SAW_BITE } from "../../../character-controller/rifle/weapons";
import { sawThrottle } from "../../../character-controller/rifle/saw-chain";
import { LevelMusic } from "./level-music";
import { PILOT_LINES, QUIP } from "./pilot-lines";
import { TRUCK_TAKES, TruckVoice, type Drive, type TruckTake } from "./truck-voice";
import { RELOAD, RIFLE } from "../../../character-controller/rifle/rifle-config";

/** Recorded takes, trimmed and levelled offline. See /sound/level-kit/README.md. */
export type SfxSurface = "sand" | "floor" | "wall";
type Point = Pick<Vector3, "x" | "y" | "z">;
export type Reflection = { distance: number; pan: number };
const BASE = "/sound/level-kit/";
const FILES = {
  slash: "/sound/game-sfx/whoosh_hand.wav",
  ignition: "/sound/wizard-game/fire.mp3",
  jet: BASE + "flamethrower.flac",
  grenade: BASE + "grenade.flac",
  monster: BASE + "monster-voice.flac",
  infected: BASE + "infected-voice.flac",
  claw: BASE + "claw-hit.flac",
  lines: BASE + "pilot-lines.m4a",
  pain: BASE + "pain.wav",
  pilot: BASE + "player-voice.flac",
  sawIdle: BASE + "saw-idle.wav",
  sawDrive: BASE + "saw-drive.wav",
  sawRevs: BASE + "saw-revs.wav",
  sawBite: BASE + "saw-bite.wav",
  sawMetal: BASE + "saw-metal.wav",
  reports: BASE + "ak-reports.flac",
  handling: BASE + "ak-handling.flac",
  casings: BASE + "casings.flac",
  contacts: BASE + "contacts.flac",
  equip: BASE + "equip.flac",
  grains: BASE + "grains.flac",
  truck: BASE + "truck.flac",
  steps: "/sound/obrii/steps.flac",
  wind: BASE + "dry-wind.m4a",
} as const;
type Clip = keyof typeof FILES;
type EngineVoice = { source: AudioBufferSourceNode; level: GainNode };
const PAIN_BANK = { guard: 1, robot: 3 };
const PAIN = {
  hit: { offset: 0, size: 0.6, count: 4, gain: 0.76 },
  heavy: { offset: 2.4, size: 1.2, count: 3, gain: 0.91 },
  death: { offset: 6, size: 2.4, count: 2, gain: 0.97 },
};
/** Takes in the voice banks as [start, seconds]. `pause` is the silence after
 * an idle growl, `rage` the one after a roar, `range` how far the throat carries, in metres. */
const THROATS: Record<"monster" | "infected", {
  range: number; pause: [number, number]; rage: [number, number]; takes: Record<"growl" | "roar" | keyof typeof PAIN, [number, number][]>;
}> = {
  monster: { range: 45, pause: [1.4, 3.6], rage: [2.4, 5], takes: {
    growl: [[0, 3.059]],
    roar: [[3.119, 2.071]],
    hit: [[5.25, 0.595], [5.905, 0.625], [6.59, 0.61], [7.26, 0.641]],
    heavy: [[7.961, 1.389], [9.41, 1.316], [10.786, 1.429]],
    death: [[12.274, 3], [15.334, 3.158]],
  } },
  infected: { range: 28, pause: [0.9, 3], rage: [0.3, 1.5], takes: {
    growl: [[0, 1.463]],
    roar: [[1.523, 1.667]],
    hit: [[3.25, 0.505], [3.815, 0.489], [4.364, 0.526], [4.95, 0.521]],
    heavy: [[5.531, 1.167], [6.758, 1.023], [7.841, 1.071]],
    death: [[8.972, 2.174], [11.206, 2.347]],
  } },
};
/** The hero: one actor in real pain, from a grunt to a scream. */
const PILOT_CRIES: Record<keyof typeof PAIN, [number, number][]> = {
  hit: [[0, 0.55], [0.6, 0.54], [1.19, 0.63], [1.87, 0.72], [2.64, 0.65], [3.34, 0.66]],
  heavy: [[4.05, 0.88], [4.98, 1.32], [6.35, 1.25], [7.65, 1.3], [9, 1.17]],
  death: [[10.22, 1.61], [11.88, 2.37]],
};
/** The voice banks are mastered louder than `pain.wav`. */
const THROAT_PAIN = 0.65;
const REV_SLOT = 0.56;
const REV_TAKES = 3;
type PlayOptions = {
  gain: number; rate?: number; delay?: number; offset?: number; duration?: number;
  pan?: number; at?: Point; lowpass?: number; highpass?: number; fadeIn?: number;
};

const STEP_LENGTH = 0.36;
const STEP_TAKES = 10;
const VOLUME = { master: 0.8, shot: 0.94, step: 0.42, wind: 0.24 };
const rand = (a: number, b: number) => a + Math.random() * (b - a);

// Each clip has an equal-length slot per take, including a short fade to
// silence. Lead times place the recorded contact on the animation key.
const REPORT = 0.96, ACTION = 0.4, CASING = 0.84, CONTACT = 0.64;
const RELOAD_CUES = [
  [RELOAD.unlock - 0.045 / RIFLE.reloadSeconds, "release"],
  [RELOAD.drop - 0.115 / RIFLE.reloadSeconds, "extract"],
  [RELOAD.pocket - 0.19 / RIFLE.reloadSeconds, "pouch"],
  [RELOAD.pocket, "draw"],
  [RELOAD.align - 0.088 / RIFLE.reloadSeconds, "insert"],
  [RELOAD.lock - 0.076 / RIFLE.reloadSeconds, "lock"],
  [RELOAD.bolt - 0.116 / RIFLE.reloadSeconds, "pull"],
  [RELOAD.bolt + 0.047, "return"],
  [0.76, "grip"],
] as const;

export class LevelSfx {
  readonly ctx = new AudioContext({ latencyHint: "interactive" });
  private readonly master = this.ctx.createGain();
  private readonly clips = new Map<Clip, AudioBuffer>();
  private readonly lastTake = new Map<string, number>();
  private readonly cries = new Map<object, { priority: number; source: AudioBufferSourceNode; level: GainNode }>();
  private readonly voices = new Set<AudioScheduledSourceNode>();
  private readonly abort = new AbortController();
  readonly music = new LevelMusic(this.ctx, this.master, this.abort.signal);
  private wind?: GainNode;
  private windSource?: AudioBufferSourceNode;
  private fireVoice?: EngineVoice;
  private firing=false;
  private fireLoaded=false;
  private readonly motors = new Map<object, {
    idle: EngineVoice;
    drive: EngineVoice;
    rev?: EngineVoice;
    previous: number;
    spatial?: PannerNode;
    throttle: number;
    loadedUntil: number;
    loaded: boolean;
  }>();
  private windLevel = 0;
  private readonly listenerPosition = new Vector3();
  private lastShot = -Infinity;
  private nextGrowl = 0;
  private nextRoar = 0;
  private nextQuip = 0;
  private quips: number[] = [];
  private quipVoice?: EngineVoice;
  private disposed = false;
  muted = false;

  constructor(preview = false) {
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -7;
    limiter.knee.value = 6;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.105;
    this.master.gain.value = VOLUME.master;
    this.master.connect(limiter).connect(this.ctx.destination);
    for (const clip of Object.keys(FILES) as Clip[]) {
      if (clip==="ignition" || clip==="jet") continue;
      if (preview && (clip==="slash" || clip.startsWith("saw") || clip === "pain" || clip === "truck" || clip === "pilot" || clip === "lines" || clip === "wind" || clip === "steps" || clip === "grains")) continue;
      void this.load(clip);
    }
  }

  /** Browsers start the context suspended until a click or a key. */
  resume() {
    if (this.disposed || this.ctx.state !== "suspended") return;
    // A preview can unmount while the browser is still awaiting user input.
    void this.ctx.resume().catch(error => {
      if (!this.disposed) console.warn("[level-sfx] Audio resume failed", error);
    });
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.stopEffects();
    this.master.gain.setTargetAtTime(muted ? 0 : VOLUME.master, this.ctx.currentTime, 0.02);
  }

  stopEffects() {
    this.lastShot = -Infinity;
    this.nextGrowl = this.nextRoar = this.nextQuip = 0;
    this.flame(false);
    this.motor();
    this.stopSaws();
    for (const source of this.voices) source.stop();
    this.voices.clear();
    this.cries.clear();
  }

  dispose() {
    this.disposed = true;
    this.abort.abort();
    this.stopEffects();
    void this.ctx.close();
  }

  /** Ears follow the camera (positional impacts). */
  listen(camera: Camera) {
    const l = this.ctx.listener;
    const e = camera.matrixWorld.elements;
    const [x, y, z] = [e[12], e[13], e[14]];
    this.listenerPosition.set(x, y, z);
    // forward = −Z column, up = Y column
    const f = [-e[8], -e[9], -e[10]];
    const u = [e[4], e[5], e[6]];
    if (l.positionX) {
      const t = this.ctx.currentTime;
      l.positionX.setValueAtTime(x, t);
      l.positionY.setValueAtTime(y, t);
      l.positionZ.setValueAtTime(z, t);
      l.forwardX.setValueAtTime(f[0], t);
      l.forwardY.setValueAtTime(f[1], t);
      l.forwardZ.setValueAtTime(f[2], t);
      l.upX.setValueAtTime(u[0], t);
      l.upY.setValueAtTime(u[1], t);
      l.upZ.setValueAtTime(u[2], t);
    } else {
      // Safari < 14.1 / old Firefox
      l.setPosition(x, y, z);
      l.setOrientation(f[0], f[1], f[2], u[0], u[1], u[2]);
    }
  }

  // Arah's battery reuses the low end of the range recordings. Send
  // warnings through the same master bus and mute switch as the weapons.
  blast(at: Point) {
    if (!this.ready()) return;
    const clip = this.clips.get("grenade");
    if (clip) this.play(clip, { gain: 1.5, rate: rand(.94, 1.05), at });
  }

  /** A drum catches fire. Shares the flamethrower's ignition. */
  ignite(at: Point) {
    const clip = this.clips.get("ignition");
    if (!clip) return this.prepareFire();
    if (this.ready()) this.play(clip, { gain: .55, rate: rand(.92, 1.06), duration: 1.7, at });
  }

  private tone(hz: number, end: number, duration: number, delay: number) {
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(hz, t);
    osc.frequency.exponentialRampToValueAtTime(end, t + duration);
    const volume = this.ctx.createGain();
    volume.gain.setValueAtTime(0, t);
    volume.gain.linearRampToValueAtTime(.14, t + .025);
    volume.gain.exponentialRampToValueAtTime(.001, t + duration);
    osc.connect(volume).connect(this.master);
    this.voices.add(osc);
    osc.onended = () => this.voices.delete(osc);
    osc.start(t);
    osc.stop(t + duration);
  }

  siren() {
    if (!this.ready()) return;
    for (const delay of [0, .32, .64]) this.tone(250, 480, .38, delay);
  }

  radio(lost: boolean) {
    if (!this.ready()) return;
    this.tone(468, 392, .14, 0);
    this.tone(lost ? 294 : 588, lost ? 98 : 784, .34, .1);
  }

  // ── weapon ────────────────────────────────────────────────────────────

  /** Pick a different recording even on consecutive rounds of a burst. */
  private take(name: string, count: number) {
    if (count < 2) return 0;
    const last = this.lastTake.get(name);
    let i = Math.floor(Math.random() * (last === undefined ? count : count - 1));
    if (last !== undefined && i >= last) i++;
    this.lastTake.set(name, i);
    return i;
  }

  private slice(clip: Clip, size: number, take: number, options: PlayOptions) {
    const buffer = this.clips.get(clip);
    if (buffer) this.play(buffer, { offset: size * take, duration: size, ...options });
  }

  prepareFire() {
    if (this.fireLoaded) return;
    this.fireLoaded=true;
    void this.load("ignition");
    void this.load("jet");
  }

  flame(active:boolean, nearby=0) {
    if (!this.ready()) { active=false; nearby=0; }
    const start=this.clips.get("ignition"), jet=this.clips.get("jet");
    if (active && !this.firing && start) this.play(start,{offset:0,duration:.55,gain:.39,rate:.94});
    this.firing=active;
    if (!active && !nearby) {
      if (this.fireVoice) this.fadeEngine(this.fireVoice);
      this.fireVoice=undefined;
    } else if (jet) {
      const voice=this.fireVoice ??= this.engineLoop(jet,this.master);
      voice.source.playbackRate.setTargetAtTime(active ? .9 : .69,this.ctx.currentTime,.08);
      voice.level.gain.setTargetAtTime(active ? .74 : .31*nearby,this.ctx.currentTime,.055);
    }
  }

  private truck?: TruckVoice;
  /** The engine of the truck with somebody at the wheel. Without `drive` it stops: by the key, or at once for a pause. */
  motor(drive?: Drive, key = false) {
    const buffer = this.clips.get("truck");
    if (!drive || !buffer || !this.ready()) {
      if (this.truck && key) this.truckTake("stop", .9);
      this.truck?.stop(!key);
      this.truck = undefined;
      return;
    }
    if (!this.truck) {
      this.truck = new TruckVoice(this.ctx, buffer, this.master, key);
      if (key) this.truckTake("start", .9);
    }
    this.truck.step(drive);
  }
  truckDoor(open: boolean, at: Point) {
    const second = Math.random() < .5;
    this.truckTake(open ? second ? "open2" : "open" : second ? "shut2" : "shut", open ? 1.1 : 1.25, { at, rate: rand(.84, .92) });
  }
  private truckTake(name: TruckTake, gain: number, options?: Partial<PlayOptions>) {
    const buffer = this.clips.get("truck"), [offset, duration] = TRUCK_TAKES[name];
    if (buffer && this.ready()) this.play(buffer, { offset, duration, gain, ...options });
  }

  private engineLoop(buffer: AudioBuffer, output: AudioNode) {
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const level = this.ctx.createGain();
    level.gain.value = 0;
    source.connect(level).connect(output);
    source.start(0, rand(0, buffer.duration));
    return { source, level };
  }

  private fadeEngine({ level, source }: EngineVoice) {
    const t = this.ctx.currentTime;
    level.gain.setTargetAtTime(0, t, 0.012);
    source.stop(t + 0.07);
  }

  /** Each motor owns its transition so a dropped weapon or a pause
   * can silence a rev without cutting off another actor's engine. */
  private rev(buffer: AudioBuffer, output: AudioNode, rising: boolean, volume: number) {
    const source = this.ctx.createBufferSource();
    const level = this.ctx.createGain();
    const take = this.take(rising ? "revUp" : "revDown", REV_TAKES);
    const offset = (take + (rising ? 0 : REV_TAKES)) * REV_SLOT;
    source.buffer = buffer;
    source.playbackRate.value = rising ? 0.97 : 0.92;
    level.gain.value = volume * (rising ? 0.37 : 0.30);
    source.connect(level).connect(output);
    source.start(this.ctx.currentTime, offset, REV_SLOT);
    return { source, level };
  }

  /** Keep the engine turning between swings. Only a throttle change
   * plays a recorded transition, never an idle or held-contact frame. */
  saw(owner: object, time: number, at?: Vector3) {
    if (!this.ready() || (at && at.distanceToSquared(this.listenerPosition) > 24 ** 2)) {
      this.stopSaw(owner);
      return;
    }
    let motor = this.motors.get(owner);
    if (!motor) {
      const idle = this.clips.get("sawIdle"), drive = this.clips.get("sawDrive");
      if (!idle || !drive) return;
      const spatial = at && panner(this.ctx, at);
      spatial?.connect(this.master);
      motor = {
        idle: this.engineLoop(idle, spatial ?? this.master),
        drive: this.engineLoop(drive, spatial ?? this.master),
        throttle: -1, previous: Infinity, spatial, loadedUntil: 0, loaded: false,
      };
      this.motors.set(owner, motor);
    }
    const { idle, drive, spatial } = motor;
    if (at && spatial) spatial.setPosition(at.x, at.y, at.z);
    const power = sawThrottle(time);
    const t = this.ctx.currentTime;
    const loaded = t < motor.loadedUntil;
    const volume = at ? 0.55 : 1;
    const release = CUT_TIME + 0.15;
    const rising = time < 0.22 && motor.previous > time;
    const falling = time >= release && time < release + 0.22 && motor.previous < release;
    motor.previous = time;
    const revs = this.clips.get("sawRevs");
    if (revs && (rising || falling)) {
      if (motor.rev) this.fadeEngine(motor.rev);
      const rev = this.rev(revs, spatial ?? this.master, rising, volume);
      motor.rev = rev;
      rev.source.onended = () => {
        if (motor.rev === rev) motor.rev = undefined;
      };
    }
    if (motor.throttle === power && motor.loaded === loaded) return;
    motor.throttle = power;
    motor.loaded = loaded;
    // Keep the low exhaust pulses behind the high-speed chain. Contact
    // drags the motor down immediately, then the revs build back gradually.
    idle.level.gain.setTargetAtTime(volume * (0.21 - 0.19 * power), t, 0.04);
    const driveGain = (loaded ? 0.43 : 0.56) * (revs ? power ** 2 : power);
    drive.level.gain.setTargetAtTime(volume * driveGain, t, 0.025);
    idle.source.playbackRate.setTargetAtTime(0.94 + 0.10 * power, t, 0.055);
    drive.source.playbackRate.setTargetAtTime(loaded ? 0.69 : 0.77 + 0.14 * power, t, loaded ? 0.014 : 0.055);
  }

  stopSaw(owner: object) {
    const motor = this.motors.get(owner);
    if (!motor) return;
    this.fadeEngine(motor.idle);
    this.fadeEngine(motor.drive);
    if (motor.rev) this.fadeEngine(motor.rev);
    this.motors.delete(owner);
  }

  stopSaws() {
    for (const owner of this.motors.keys()) this.stopSaw(owner);
  }

  swordSwing(pair:boolean,attack:number,kick:boolean) {
    const clip=this.clips.get("slash");
    if(!clip || !this.ready()) return;
    const rate=kick ? .82 : attack===3 ? .9 : pair ? 1.47 : 1.15;
    this.play(clip,{gain:kick ? .46 : .81,rate:rate*rand(.94,1.05),pan:attack===1 ? -.25 : .25});
    if (attack===4 && !kick) this.play(clip,{gain:.54,rate:1.25,pan:-.24,delay:.17});
  }

  bladeHit(at:Point,metal:boolean,force:number) {
    if (!this.ready()) return;
    this.slice("contacts", CONTACT, 6+this.take("stone",2), {
      at, gain:.62*force, rate:1.04-.32*force, lowpass:metal ? 3400 : 1000,
    });
    if (metal) this.slice("contacts",CONTACT,this.take("drop",3),{
      at,gain:.57*force,rate:rand(1.12,1.32),delay:.009,
    });
  }

  /** The edge and both boots land on the floor at once. */
  swordSlam(at:Point) {
    if (!this.ready()) return;
    this.slice("contacts",CONTACT,6+this.take("stone",2),{at,gain:1.25,rate:.5,lowpass:900});
    this.slice("contacts",CONTACT,3+this.take("landing",3),{at,gain:.95,rate:.62,delay:.012});
    this.slice("contacts",CONTACT,this.take("drop",3),{at,gain:.5,rate:.78,lowpass:3800,delay:.02});
  }

  bladeClash() {
    if (this.ready()) this.slice("contacts",CONTACT,this.take("drop",3),{gain:.82,rate:rand(1.1,1.35)});
  }

  sawBlock() {
    if (!this.ready()) return;
    this.slice("contacts", CONTACT, this.take("drop", 3), { gain: 0.74, rate: rand(0.75, 0.86), lowpass: 4800 });
    const chain = this.clips.get("sawMetal");
    if (chain) this.play(chain, { gain: 0.52, rate: 0.9, delay: 0.012 });
  }

  sawHit(owner: object, at: Vector3, metal: boolean) {
    if (!this.ready()) return;
    const motor = this.motors.get(owner);
    if (motor) motor.loadedUntil = this.ctx.currentTime + SAW_BITE;
    const clip = this.clips.get(metal ? "sawMetal" : "sawBite");
    if (clip) this.play(clip, { at, gain: 0.94, rate: rand(0.85, 0.94) });
  }

  shot(aimed: boolean, reflections: readonly Reflection[] = []) {
    if (!this.ready()) return;
    const burst = this.ctx.currentTime - this.lastShot < 0.22;
    this.lastShot = this.ctx.currentTime;
    const take = this.take("reports", 5);
    const rate = rand(0.969, 1.017);
    this.slice("reports", REPORT, take, {
      gain: VOLUME.shot * (burst ? 0.9 : 1), rate, pan: aimed ? 0 : 0.065,
    });
    // The carrier returns between reports. Keep the distant decay from
    // the range recording, with early reflections only from nearby geometry.
    this.slice("handling", ACTION, 5, { gain: 0.23, delay: 0.027, rate: rand(1.4, 1.55), pan: 0.23 });
    for (const { distance, pan } of reflections) {
      this.slice("reports", REPORT, take, {
        duration: 0.29, delay: Math.max(0.008, (2 * distance) / 343), rate: rate * 0.985, pan,
        gain: (burst ? 0.23 : 0.31) / (1 + distance / 9),
        lowpass: 1000 + 3900 / (1 + distance / 10), highpass: 110,
      });
    }
  }

  enemyShot(at: Vector3) {
    if (!this.ready()) return;
    const distance = at.distanceTo(this.listenerPosition);
    this.slice("reports", REPORT, this.take("enemy", 5), {
      at, gain: 0.72, rate: rand(0.94, 1.04), delay: distance / 343,
      lowpass: 15500 / (1 + distance * 0.07),
    });
  }

  /** Advance only through crossed keys, so holstering cancels all future cues. */
  reload(previous: number, phase: number) {
    if (!this.ready() || phase < 0) return;
    for (const [at, cue] of RELOAD_CUES) {
      if (previous >= at || phase < at) continue;
      const rate = rand(0.97, 1.025);
      switch (cue) {
        case "release": this.slice("handling", ACTION, 0, { gain: 0.43, rate }); break;
        case "extract": this.slice("handling", ACTION, 1, { gain: 0.67, pan: -0.1, rate }); break;
        case "pouch": this.cloth(0.78, 0.42, 0.77, 1.2, -0.37); break;
        case "draw":
          this.cloth(0.17, 0.39, 0.68, 0.94, -0.33);
          this.slice("handling", ACTION, 6, { gain: 0.24, rate: 0.87, pan: -0.29 });
          break;
        case "insert": this.slice("handling", ACTION, 2, { gain: 0.49, pan: -0.12, rate }); break;
        case "lock": this.slice("handling", ACTION, 3, { gain: 0.73, rate }); break;
        case "pull": this.slice("handling", ACTION, 4, { gain: 0.66, rate }); break;
        case "return": this.slice("handling", ACTION, 5, { gain: 0.71, rate }); break;
        case "grip": this.cloth(0.32, 0.34, 0.68, 1.1, -0.16); break;
      }
    }
  }

  private cloth(offset: number, duration: number, gain: number, rate: number, pan: number) {
    const cloth = this.clips.get("equip");
    if (cloth) this.play(cloth, { gain, offset, duration, rate, pan, fadeIn: 0.015 });
  }

  equip(armed: boolean) {
    if (!this.ready()) return;
    this.cloth(armed ? 0 : 0.52, 0.79, 0.81, armed ? 1.15 : 1.3, 0.21);
    this.slice("handling", ACTION, 6, { gain: 0.31, rate: rand(0.92, 1.11), delay: armed ? 0.28 : 0.17 });
  }

  casing(surface: SfxSurface, at?: Point, delay = 0) {
    if (!this.ready()) return;
    if (surface === "sand") {
      this.sand(at, 0.115, 1.65, delay);
      return;
    }
    const take = this.take("casings", 5);
    this.slice("casings", CASING, take, {
      gain: [0.136, 0.089, 0.124, 0.103, 0.142][take], rate: rand(0.93, 1.07), at, delay,
      pan: at ? undefined : 0.5, lowpass: 10000,
    });
  }

  magazine(surface: SfxSurface, at?: Point) {
    if (!this.ready()) return;
    const soft = surface === "sand";
    if (soft) this.sand(at, 0.51, 0.89);
    this.slice("contacts", CONTACT, this.take("drop", 3), {
      gain: soft ? 0.21 : 0.58, rate: rand(1.05, 1.21), lowpass: soft ? 1700 : 9500, at,
    });
  }

  private sand(at: Point | undefined, gain: number, rate: number, delay = 0) {
    this.slice("contacts", CONTACT, 3 + this.take("sand", 3), { gain, rate, at, delay });
    const grains = this.clips.get("grains");
    if (grains) this.play(grains, {
      gain: gain * 0.85, offset: rand(0.4, 3.2), duration: 0.19,
      at, delay, rate: rate * 1.09, highpass: 1250, fadeIn: 0.004,
    });
  }

  /** The tracer already accounts for flight. Allow sound to travel back. */
  impact(surface: SfxSurface, at: Vector3, moved: boolean) {
    if (!this.ready()) return;
    const distance = at.distanceTo(this.listenerPosition);
    const delay = Math.min(0.4, distance / 343);
    if (surface === "sand") {
      this.sand(at, 0.96, rand(1.06, 1.25), delay);
      return;
    }
    const rate = rand(1.03, 1.24);
    this.slice("contacts", CONTACT, 6 + this.take("stone", 2), {
      gain: moved ? 0.47 : 0.94, rate: surface === "wall" ? rate * 1.15 : rate,
      lowpass: Math.max(1900, 13000 / (1 + distance * 0.062)), at, delay,
    });
    if (moved) this.slice("contacts", CONTACT, this.take("loose", 3), { gain: 0.42, rate: 1.23, at, delay });
  }

  // ── body ──────────────────────────────────────────────────────────────

  /** One voice per actor. A heavy wound can interrupt a grunt and a
   * death cry can interrupt either, without stacking voices in a burst. */
  pain(owner: object, role: keyof typeof PAIN_BANK | "player" | "stalker" | "infected", cue: keyof typeof PAIN, at?: Point) {
    const voiced = role === "stalker" ? "monster" : role === "player" ? "pilot" : role === "infected" ? role : undefined;
    const throat = voiced && (voiced === "pilot" ? PILOT_CRIES : THROATS[voiced].takes)[cue];
    const clip = this.clips.get(voiced ?? "pain");
    if (!clip || !this.ready()) return;
    const priority = cue === "death" ? 3 : cue === "heavy" ? 2 : 1;
    const current = this.cries.get(owner);
    if (current) {
      if (current.priority >= priority) return;
      const now = this.ctx.currentTime;
      current.level.gain.cancelScheduledValues(now);
      current.level.gain.setTargetAtTime(0, now, 0.008);
      current.source.stop(now + 0.04);
    } else if (at && this.cries.size >= 6 && cue === "hit") return;
    if (role === "player" && cue !== "hit" && this.quipVoice) this.fadeEngine(this.quipVoice);
    const { offset, size, count, gain } = PAIN[cue];
    const take = this.take(role + "-" + cue, throat?.length ?? count);
    const [start, duration] = throat?.[take] ?? [10.8 * PAIN_BANK[role as keyof typeof PAIN_BANK] + offset + take * size, size];
    const voice = this.play(clip, {
      offset: start, duration,
      gain: throat ? gain * (voiced === "pilot" ? 0.92 : THROAT_PAIN) : at ? gain : gain * 0.82, rate: rand(0.964, 1.035), delay: 0.035, at,
    });
    this.cries.set(owner, { priority, ...voice });
    voice.source.addEventListener("ended", () => {
      if (this.cries.get(owner)?.source === voice.source) this.cries.delete(owner);
    });
  }

  /** One idle voice at a time, spaced out so a horde does not become a
   * chorus. An attack roars over it. Pain or death of the same body cuts
   * either short. */
  growl(owner: object, at: Vector3, who: keyof typeof THROATS = "infected", attack = false) {
    const clip = this.clips.get(who), now = this.ctx.currentTime;
    const { range, takes, pause, rage } = THROATS[who], mood = attack ? "roar" : "growl";
    if (!clip || now < (attack ? this.nextRoar : this.nextGrowl) || !this.ready()
      || at.distanceToSquared(this.listenerPosition) > range ** 2) return;
    const current = this.cries.get(owner);
    if (current && (!attack || current.priority > 0)) return;
    if (current) {
      current.level.gain.setTargetAtTime(0, now, 0.02);
      current.source.stop(now + 0.1);
    }
    const [offset, duration] = takes[mood][this.take(who + mood, takes[mood].length)];
    this.nextGrowl = now + duration + rand(...pause);
    if (attack) this.nextRoar = now + duration + rand(...rage);
    const voice = this.play(clip, { offset, duration, gain: attack ? rand(.74, .86) : rand(.46, .6), rate: rand(.9, 1.08), at });
    this.cries.set(owner, { priority: 0, ...voice });
    voice.source.addEventListener("ended", () => {
      if (this.cries.get(owner)?.source === voice.source) this.cries.delete(owner);
    });
  }

  /** Audible across the hall. Keep this voice attached to the actor so
   * pain or death can cut it short without cancelling the replies. */
  alarmCry(owner:object,at:Point) {
    const bank = this.clips.has("infected") ? "infected" : "monster";
    const clip = this.clips.get(bank);
    if (!clip || !this.ready()) return;
    const current = this.cries.get(owner);
    if (current) {
      if (current.priority===3) return;
      current.level.gain.setTargetAtTime(0,this.ctx.currentTime,.009);
      current.source.stop(this.ctx.currentTime+.045);
    }
    const [offset,duration] = THROATS[bank].takes.roar[0];
    const distance = Math.hypot(at.x-this.listenerPosition.x,at.y-this.listenerPosition.y,at.z-this.listenerPosition.z);
    const voice = this.play(clip,{offset,duration,rate:1.12,at,gain:Math.min(9,.93*Math.max(1,distance/4))});
    this.cries.set(owner,{priority:0,...voice});
    voice.source.addEventListener("ended",()=>{
      if (this.cries.get(owner)?.source===voice.source) this.cries.delete(owner);
    });
  }

  /** The other side of the room answers in a lower register. */
  tunnelCry(at: Point, second = false) {
    const bank = this.clips.has("monster") ? "monster" : "infected";
    const clip = this.clips.get(bank);
    if (!clip || !this.ready()) return;
    const [offset,duration] = THROATS[bank].takes.roar[0];
    const voice = { offset,duration,rate:second ? .76 : .96 };
    // Compensate the inverse-distance panner at the airlock, with a cap for edited halls.
    const distance = Math.hypot(at.x-this.listenerPosition.x, at.y-this.listenerPosition.y, at.z-this.listenerPosition.z);
    this.play(clip,{ ...voice, at, gain:Math.min(6.5, (second ? .54 : .74)*Math.max(1,distance/4)) });
    for (const [delay,pan,gain,lowpass] of [[.17,-.55,.26,3800],[.36,.62,.16,2450],[.64,-.28,.09,1550],[.94,.2,.05,940]])
      this.play(clip,{ ...voice, delay,pan:second ? -pan : pan,gain:gain*(second ? .58 : .82),lowpass });
    this.nextGrowl = this.nextRoar = this.ctx.currentTime + duration/voice.rate + .85;
  }

  /** Now and then the pilot has something to say about a kill. The line lands
   * on the beat, and none repeats until all of them have been heard. */
  quip() {
    const clip = this.clips.get("lines"), delay = this.music.beatIn, now = this.ctx.currentTime;
    if (!clip || delay === undefined || !this.ready()) return;
    this.nextQuip ||= now + QUIP.first;
    if (now < this.nextQuip || Math.random() > QUIP.chance) return;
    if (!this.quips.length) {
      this.quips = PILOT_LINES.map((_, i) => i).sort(() => Math.random() - 0.5);
      // The first line of a new round is not the last one of the previous.
      if (this.quips[this.quips.length - 1] === this.lastTake.get("line")) this.quips.reverse();
    }
    const line = this.quips.pop()!, takes = PILOT_LINES[line];
    this.lastTake.set("line", line);
    const [offset, duration] = takes[Math.floor(Math.random() * takes.length)];
    this.nextQuip = now + delay + duration + rand(...QUIP.silence);
    this.quipVoice = this.play(clip, { offset, duration, gain: QUIP.gain, delay });
  }

  /** Positional footfalls and a short scrape as the hunter coils. */
  stalker(at: Vector3, cue: "step" | "land" | "windup" | "hit" | "claw") {
    if (!this.ready() || at.distanceToSquared(this.listenerPosition) > 35 ** 2) return;
    if (cue === "claw") {
      const clip = this.clips.get("claw");
      if (clip) this.play(clip, { at, gain: 1.15, rate: rand(.88, 1.12) });
      return;
    }
    if (cue === "hit") {
      this.slice("contacts", CONTACT, 6 + this.take("claw", 2), {
        at, gain: 1.05, rate: rand(0.58, 0.68), lowpass: 1250,
      });
      return;
    }
    if (cue === "windup") {
      this.sand(at, 0.72, rand(0.55, 0.65));
      return;
    }
    const heavy = cue === "land";
    this.slice("steps", STEP_LENGTH, this.take("stalker", STEP_TAKES), {
      at, gain: heavy ? 1.1 : 0.62, rate: heavy ? 0.54 : rand(0.64, 0.72), lowpass: 2100,
    });
    if (heavy) this.sand(at, 0.89, 0.72, 0.03);
  }

  /** A heel strike. `pace` 0..1 (walk → sprint) sets weight and tone. */
  step(surface: SfxSurface, side: number, pace: number) {
    if (!this.ready()) return;
    const steps = this.clips.get("steps");
    if (!steps) return;
    const take = this.take("footsteps", STEP_TAKES);
    const sand = surface === "sand";
    const gain = VOLUME.step * (0.75 + 0.5 * pace) * rand(0.88, 1.05);
    this.play(steps, {
      gain: sand ? gain * 0.7 : gain,
      rate: (sand ? 0.86 : 0.98) * (1 + 0.08 * pace) * rand(0.96, 1.04),
      offset: take * STEP_LENGTH,
      duration: STEP_LENGTH,
      pan: side * 0.07,
      lowpass: sand ? 1900 : 9000,
    });
    // sand squeaks and slides: a short slice of the grainy shaker under the heel
    const grains = this.clips.get("grains");
    if (sand && grains) {
      this.play(grains, {
        gain: 0.28 + 0.25 * pace,
        rate: rand(0.75, 0.95),
        offset: rand(0, grains.duration - 0.4),
        duration: 0.16 + 0.1 * pace,
        pan: side * 0.07,
        lowpass: 3800,
        fadeIn: 0.012,
      });
    }
  }

  land(surface: SfxSurface, strength: number) {
    if (!this.ready()) return;
    const s = Math.min(1, Math.max(0.2, strength));
    this.step(surface, -1, s);
    this.step(surface, 1, s * 0.8);
    this.slice("contacts", CONTACT, 3 + this.take("landing", 3), {
      gain: 0.43 * s, rate: 0.75, lowpass: surface === "sand" ? 380 : 700,
    });
  }

  /** A continuous stereo field recording with a low bed on dry hard levels. */
  setWind(level: number, rate = 1, ease = 0.62) {
    this.windLevel = level;
    const clip = this.clips.get("wind");
    if (!clip || this.disposed) return;
    if (!this.wind) {
      const source = this.ctx.createBufferSource();
      source.buffer = clip;
      source.loop = true;
      this.wind = this.ctx.createGain();
      this.wind.gain.value = 0;
      source.connect(this.wind).connect(this.master);
      source.start(0, rand(0, clip.duration));
      this.windSource = source;
    }
    this.wind.gain.setTargetAtTime(level * VOLUME.wind, this.ctx.currentTime, ease);
    this.windSource?.playbackRate.setTargetAtTime(rate, this.ctx.currentTime, ease);
  }

  // ── internals ─────────────────────────────────────────────────────────

  private ready() {
    return !this.muted && !this.disposed && this.ctx.state === "running";
  }

  private async load(clip: Clip) {
    try {
      const response = await fetch(FILES[clip], { signal: this.abort.signal });
      if (!response.ok) throw new Error(String(response.status));
      const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
      if (this.disposed) return;
      this.clips.set(clip, buffer);
      if (clip === "wind") this.setWind(this.windLevel);
    } catch (error) {
      if (!this.disposed) console.warn("[level-sfx] could not load", FILES[clip], error);
    }
  }

  private play(buffer: AudioBuffer, o: PlayOptions) {
    const ctx = this.ctx;
    const t = ctx.currentTime + (o.delay ?? 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = o.rate ?? 1;
    let node: AudioNode = source;
    if (o.lowpass) node = node.connect(filter(ctx, "lowpass", o.lowpass));
    if (o.highpass) node = node.connect(filter(ctx, "highpass", o.highpass));
    const gain = ctx.createGain();
    const duration = o.duration ? o.duration / (o.rate ?? 1) : undefined;
    if (o.fadeIn || duration) {
      gain.gain.setValueAtTime(o.fadeIn ? 0 : o.gain, t);
      if (o.fadeIn) gain.gain.linearRampToValueAtTime(o.gain, t + o.fadeIn);
      // a slice ends in a short fade, not a click
      if (duration) {
        gain.gain.setValueAtTime(o.gain, t + Math.max(o.fadeIn ?? 0, duration - 0.04));
        gain.gain.linearRampToValueAtTime(0, t + duration);
      }
    } else gain.gain.value = o.gain;
    node = node.connect(gain);
    if (o.at) node = node.connect(panner(ctx, o.at));
    else if (o.pan) {
      const stereo = ctx.createStereoPanner();
      stereo.pan.value = o.pan;
      node = node.connect(stereo);
    }
    node.connect(this.master);
    this.voices.add(source);
    source.onended = () => this.voices.delete(source);
    source.start(t, o.offset ?? 0, o.duration);
    return { source, level: gain };
  }
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, frequency: number, q = 0.707) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = q;
  return f;
}

function panner(ctx: BaseAudioContext, at: Point) {
  const p = ctx.createPanner();
  p.panningModel = "equalpower";
  p.distanceModel = "inverse";
  p.refDistance = 4;
  p.rolloffFactor = 1.1;
  p.maxDistance = 200;
  if (p.positionX) {
    p.positionX.value = at.x;
    p.positionY.value = at.y;
    p.positionZ.value = at.z;
  } else p.setPosition(at.x, at.y, at.z);
  return p;
}
