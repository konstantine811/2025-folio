import { Vector3, type Vector3Like } from "three";
import type { Terrain } from "../level-kit/enemies/enemy-navigation";

// World metres in valley.json. The entry to the foundry faces -Z.
export const recorder = new Vector3(-1.96, .94, -23);
export const consolePad = new Vector3(0, .12, 1.9);
export const extraction = new Vector3(0, .93, -34);
export const ACCESS_KEYS = 5;
export const UPLOAD = 3;
export const EVACUATION = 22;
export const BLAST_RADIUS = 3.35;
export const WARNING = 2.55;

export type Phase = "signal" | "keys" | "upload" | "escape" | "saved" | "lost";
export type Strike = { point: Vector3; left: number };
export type Burst = { point: Vector3; start: number; kind: "shell" | "pulse" | "scrap" };

export function destination(phase: Phase) {
  switch (phase) {
    case "signal": return recorder;
    case "upload": return consolePad;
    case "escape": return extraction;
  }
}

export function inside(player: Vector3Like, point: Vector3, radius: number) {
  return Math.abs(player.y - point.y - .9) < 1.65 &&
    (point.x - player.x) ** 2 + (point.z - player.z) ** 2 <= radius ** 2;
}

// Once the targeting circle appears, neither the shot nor its damage
// follows the player. The tunnel shields the crew from overhead fire.
export class Barrage {
  pending?: Strike;
  private next = 5;

  reset() {
    this.next = 5;
    this.pending = undefined;
  }

  step(dt: number, player: Vector3Like, terrain: Pick<Terrain, "ground">, escape: boolean) {
    if (this.pending) {
      this.pending.left -= dt;
      if (this.pending.left > 0) return;
      const hit = this.pending.point;
      this.pending = undefined;
      this.next = escape ? .85 : 4.25;
      return hit;
    }
    this.next -= dt;
    if (this.next > 0 || (player.z > -.8 && Math.abs(player.x) < 6)) return;
    const floor = terrain.ground(player.x, player.z, player.y + .5, 6);
    if (floor) this.pending = { point: new Vector3(player.x, floor.y, player.z), left: WARNING };
  }
}
