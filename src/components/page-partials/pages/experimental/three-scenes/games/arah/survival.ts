import { createStore } from "zustand/vanilla";
import { Vector3, type Vector3Like } from "three";
import type { Terrain } from "../level-kit/enemies/enemy-navigation";

export const MEDKIT_EVERY = 3;
export const MEDKIT_HP = 30;
const MAX_KITS = 6;

type Kit = { id: number; position: Vector3 };
type Progress = {
  wave: number;
  kills: number;
  score: number;
  remaining: number;
  kits: Kit[];
  notice?: { id: number; healed?: number };
};

function initialProgress(): Progress {
  return { wave: 1, kills: 0, score: 0, remaining: 2, kits: [] };
}

// One run per arena, surviving a respawn but never saved into the level.
export class ArahRun {
  readonly progress = createStore<Progress>(initialProgress);
  private readonly player = new Vector3();
  private readonly centre = new Vector3();

  defeat(feet: Vector3, terrain: Pick<Terrain, "ground">) {
    const state = this.progress.getState();
    const kills = state.kills + 1;
    const cleared = state.remaining === 1;
    const wave = state.wave + Number(cleared);
    let { kits, notice } = state;
    if (kills % MEDKIT_EVERY === 0) {
      const floor = terrain.ground(feet.x, feet.z, feet.y + .45, 2);
      const position = new Vector3(feet.x, floor?.y ?? feet.y, feet.z);
      kits = [...kits, { id: kills, position }].slice(-MAX_KITS);
      notice = { id: kills };
    }
    this.progress.setState({
      wave, kills, kits, notice,
      remaining: cleared ? wave + 1 : state.remaining - 1,
      score: state.score + 100 + (cleared ? 50 * state.wave : 0),
    });
  }

  collect(player: Vector3Like, terrain: Pick<Terrain, "clear">, hp: number, max: number) {
    const { kits } = this.progress.getState();
    if (!kits.length || hp <= 0 || hp >= max) return 0;
    for (const kit of kits) {
      const p = kit.position;
      if ((player.x - p.x) ** 2 + (player.z - p.z) ** 2 > 1.55 ** 2
        || Math.abs(player.y - p.y - .9) > 1.1) continue;
      this.centre.copy(p).y += .55;
      if (!terrain.clear(this.centre, this.player.copy(player))) continue;
      const healed = Math.min(max - hp, MEDKIT_HP);
      this.progress.setState({ kits: kits.filter(k => k !== kit), notice: { id: kit.id, healed } });
      return healed;
    }
    return 0;
  }
}
