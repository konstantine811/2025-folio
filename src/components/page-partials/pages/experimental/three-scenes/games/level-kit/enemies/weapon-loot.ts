import { Vector3, type Vector3Like } from "three";
import { create } from "zustand";
import { equipWeapon } from "../../../character-controller/rifle/rifle-store";
import { loaded, type Loadout, type Weapon } from "../../../character-controller/rifle/weapons";
import type { Terrain } from "./enemy-navigation";

type Drop = Loadout & { id: string; position: Vector3 };
type Loot = { drops: Drop[]; focus: Drop | null };
export const useLoot = create<Loot>(() => ({ drops: [], focus: null }));

export function dropWeapon(id: string, weapon: Weapon, feet: Vector3, yaw: number, terrain: Terrain) {
  // Set the weapon beside the fallen body, avoiding the far side of a wall or ledge.
  const from = feet.clone();
  from.y += 0.45;
  const position = from.clone().add(new Vector3(-Math.cos(yaw), 0, Math.sin(yaw)).multiplyScalar(0.7));
  let floor = terrain.clear(from, position) && terrain.ground(position.x, position.z, position.y, 1);
  if (!floor) {
    position.copy(from);
    floor = terrain.ground(from.x, from.z, from.y, 1000);
  }
  position.y = (floor ? floor.y : feet.y) + 0.12;
  const drop = { id, position, ...loaded(weapon) };
  useLoot.setState(s => ({ drops: [...s.drops, drop] }));
}

const chest = new Vector3();
export function nearestDrop(player: Vector3Like, terrain: Pick<Terrain, "clear">) {
  let nearest: Drop | null = null;
  let best = 1.8 ** 2;
  chest.copy(player);
  for (const drop of useLoot.getState().drops) {
    const p = drop.position;
    const distance = (p.x - player.x) ** 2 + (p.z - player.z) ** 2;
    if (distance > best || Math.abs(player.y - p.y) > 1.85 || !terrain.clear(chest, p)) continue;
    nearest = drop;
    best = distance;
  }
  return nearest;
}

export function exchange(drop: Drop) {
  const { drops } = useLoot.getState();
  if (!drops.includes(drop)) return;
  const previous = equipWeapon({ weapon: drop.weapon, ammo: drop.ammo });
  const replacement = { ...drop, ...previous };
  useLoot.setState({ drops: drops.map(d => d === drop ? replacement : d), focus: replacement });
}
