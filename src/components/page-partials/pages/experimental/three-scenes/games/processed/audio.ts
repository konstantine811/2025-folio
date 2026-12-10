/**
 * Sample-based sound for ОБРОБЛЕНІ (WebAudio). Files live in /public/sound/processed
 * (see CREDITS.md there) plus two shared game-sfx loops. Buffers are decoded once;
 * the AudioContext is created on the first call, which always comes from a key press.
 */
import { playerRuntime } from "./store";

const BASE = "/sound/processed/";
const SOUNDS = {
  siren: BASE + "siren.mp3",
  shot: BASE + "pistol-shot.wav",
  reload: BASE + "pistol-reload.wav",
  dryFire: "/sound/ui-efx/click-2.mp3",
  hurt: "/sound/game-sfx/punch.mp3",
  footsteps: "/sound/game-sfx/walk.mp3",
  ventilation: "/sound/game-sfx/ventilation.mp3",
  moans: BASE + "zombie-moans.m4a",
  growl1: BASE + "zombie-growl-1.wav",
  growl2: BASE + "zombie-growl-2.wav",
  growl3: BASE + "zombie-growl-3.wav",
  growl4: BASE + "zombie-growl-4.wav",
  growl5: BASE + "zombie-growl-5.wav",
  growl6: BASE + "zombie-growl-6.wav",
  attack1: BASE + "zombie-attack-1.wav",
  attack2: BASE + "zombie-attack-2.wav",
  attack3: BASE + "zombie-attack-3.wav",
  attack4: BASE + "zombie-attack-4.wav",
  death1: BASE + "zombie-death-1.wav",
  death2: BASE + "zombie-death-2.wav",
  death3: BASE + "zombie-death-3.wav",
} as const;
export type SoundName = keyof typeof SOUNDS;

export const GROWLS: SoundName[] = ["growl1", "growl2", "growl3", "growl4", "growl5", "growl6"];
export const ATTACKS: SoundName[] = ["attack1", "attack2", "attack3", "attack4"];
export const DEATHS: SoundName[] = ["death1", "death2", "death3"];

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const buffers = new Map<SoundName, AudioBuffer>();
const loading = new Map<SoundName, Promise<AudioBuffer | null>>();

function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return { ctx, out: master! };
}

function load(name: SoundName) {
  if (!loading.has(name)) {
    const { ctx } = audio();
    loading.set(name, fetch(SOUNDS[name])
      .then((r) => r.arrayBuffer())
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => { buffers.set(name, buffer); return buffer; })
      .catch(() => null));
  }
  return loading.get(name)!;
}

/** Decode everything up front (call from a user gesture, e.g. the intro's Enter). */
export function preloadSounds() {
  (Object.keys(SOUNDS) as SoundName[]).forEach((name) => void load(name));
}

export const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/** Simple distance falloff from the player (no HRTF; keeps the PS1 feel). */
function falloff(at?: [number, number]) {
  if (!at) return 1;
  const d = Math.hypot(at[0] - playerRuntime.position.x, at[1] - playerRuntime.position.z);
  return Math.max(0, 1 - d / 16) ** 1.5;
}

type PlayOptions = { volume?: number; rate?: number; jitter?: number; at?: [number, number] };

export function play(name: SoundName, { volume = 1, rate = 1, jitter = 0, at }: PlayOptions = {}) {
  const buffer = buffers.get(name);
  if (!buffer) { void load(name); return; }
  const gainValue = volume * falloff(at);
  if (gainValue <= 0.01) return;
  const { ctx, out } = audio();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter);
  const gain = ctx.createGain();
  gain.gain.value = gainValue;
  source.connect(gain).connect(out);
  source.start();
}

export type Loop = { setVolume: (v: number, ramp?: number) => void; setRate: (r: number) => void; stop: (fade?: number) => void };

/** Looping sample; volume/rate can be driven every frame. */
export function loop(name: SoundName, volume = 1): Loop {
  const { ctx, out } = audio();
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(out);
  let source: AudioBufferSourceNode | null = null;
  let stopped = false;
  let rate = 1;
  void load(name).then((buffer) => {
    if (!buffer || stopped) return;
    source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = rate;
    source.connect(gain);
    source.start();
    gain.gain.setTargetAtTime(volume, ctx.currentTime, 0.3);
  });
  return {
    setVolume: (v, ramp = 0.1) => gain.gain.setTargetAtTime(v, ctx.currentTime, ramp),
    setRate: (r) => { rate = r; if (source) source.playbackRate.value = r; },
    stop: (fade = 0.4) => {
      stopped = true;
      gain.gain.setTargetAtTime(0, ctx.currentTime, fade);
      window.setTimeout(() => { source?.stop(); gain.disconnect(); }, fade * 4000);
    },
  };
}

/** Radio static is literally noise, so this one stays synthesized. */
export function playRadioStatic(seconds: number) {
  const { ctx, out } = audio();
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (0.6 + 0.4 * Math.sin(i / 900));
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 1400;
  band.Q.value = 0.7;
  const gain = ctx.createGain();
  gain.gain.value = 0.12;
  gain.gain.setTargetAtTime(0, ctx.currentTime + seconds - 0.6, 0.2);
  source.connect(band).connect(gain).connect(out);
  source.start();
}
