/** Two loops cut from one track, so they share the tempo and the key.
 * The calm one never stops while music is on. The beat enters on its first
 * bar, on a bar line of the calm one or halfway between two. */
export type MusicMood = "off" | "calm" | "fight";
export const MUSIC = {
  /** Half a bar at 80 BPM. A full one would keep a fight waiting for up to 3 s. */
  bar: 1.5,
  overlap: 0.2,
  /** Seconds without a threat before the beat lets go, and the calm after a death. */
  hold: 4,
  mourning: 3,
  /** An infected that has noticed the pilot within this many metres is a fight. */
  threat: 20,
  gain: { calm: 0.4, fight: 0.5 },
  urls: { calm: "/sound/level-kit/music-calm.m4a", fight: "/sound/level-kit/music-fight.m4a" },
} as const;
type Part = "calm" | "fight";
type Voice = { source: AudioBufferSourceNode; level: GainNode };

/** The next bar line at least `lead` seconds away. */
export function nextBar(now: number, start: number, lead = 0.06, step: number = MUSIC.bar) {
  return start + Math.ceil((now + lead - start) / step - 1e-6) * step;
}

export class LevelMusic {
  private readonly loops = new Map<Part, AudioBuffer>();
  private calm?: Voice;
  private fight?: Voice;
  private started = 0;
  private mood: MusicMood = "off";
  private requested = false;

  constructor(private readonly ctx: AudioContext, private readonly output: AudioNode, private readonly signal: AbortSignal) {}

  /** `cut`: the beat breaks off at once, as when the pilot dies. */
  set(mood: MusicMood, cut = false) {
    if (mood !== "off" && !this.requested) {
      this.requested = true;
      for (const part of ["calm", "fight"] as const) void this.load(part);
    }
    if (mood === "off") {
      if (this.mood === "off") return;
      this.mood = mood;
      this.release("calm", this.ctx.currentTime, 0.9);
      this.release("fight", this.ctx.currentTime, 0.9);
      return;
    }
    const calm = this.loops.get("calm"), fight = this.loops.get("fight");
    if (!calm || !fight || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    if (!this.calm) {
      this.started = now + 0.05;
      this.calm = this.start(calm, this.started);
      this.calm.level.gain.setTargetAtTime(MUSIC.gain.calm, this.started, 1.1);
      this.mood = "calm";
    }
    if (mood === this.mood) return;
    this.mood = mood;
    if (mood === "fight") {
      const at = nextBar(now, this.started);
      this.release("fight", now, 0.02);
      this.fight = this.start(fight, at);
      this.fight.level.gain.setValueAtTime(MUSIC.gain.fight, at);
      this.calm.level.gain.setTargetAtTime(0, at, 0.08);
    } else {
      const at = cut ? now : nextBar(now, this.started);
      this.release("fight", at, cut ? 0.03 : 0.8);
      this.calm.level.gain.setTargetAtTime(MUSIC.gain.calm, at, cut ? 1.6 : 0.8);
    }
  }

  /** Seconds until the next kick or snare of the fight, if the beat is on. */
  get beatIn() {
    const now = this.ctx.currentTime;
    return this.mood === "fight" ? nextBar(now, this.started, 0.02, MUSIC.bar / 2) - now : undefined;
  }

  private start(buffer: AudioBuffer, at: number): Voice {
    const source = this.ctx.createBufferSource(), level = this.ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    // The first 0.2 s are repeated after the last bar. Wrapping inside that
    // overlap hides the silence some decoders leave at the head of the file.
    source.loopStart = MUSIC.overlap / 2;
    source.loopEnd = source.loopStart + Math.round((buffer.duration - MUSIC.overlap) / MUSIC.bar) * MUSIC.bar;
    level.gain.value = 0;
    source.connect(level).connect(this.output);
    source.start(at);
    return { source, level };
  }

  private release(part: Part, at: number, fade: number) {
    const voice = this[part];
    if (!voice) return;
    this[part] = undefined;
    voice.level.gain.setTargetAtTime(0, at, fade);
    voice.source.stop(at + fade * 6);
  }

  private async load(part: Part) {
    try {
      const response = await fetch(MUSIC.urls[part], { signal: this.signal });
      if (!response.ok) throw new Error(String(response.status));
      this.loops.set(part, await this.ctx.decodeAudioData(await response.arrayBuffer()));
    } catch (error) {
      if (!this.signal.aborted) console.warn("[level-music] could not load", MUSIC.urls[part], error);
    }
  }
}
