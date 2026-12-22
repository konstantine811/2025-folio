import type { RapierRigidBody } from "@react-three/rapier";
import { Vector3, type Vector3Like } from "three";
import { livingTargets } from "../../character-controller/rifle/rifle-targets";
import type { LevelSfx } from "../level-kit/audio/level-sfx";
import type { Terrain } from "../level-kit/enemies/enemy-navigation";
import { MAX_HP, useVitals, type Encounter } from "../level-kit/enemies/level-combat";
import { BLAST_RADIUS, inside, type Burst } from "./mission";

// Resolve the warning against the same feet and contact handlers as the
// rifle. Ragdolls, drops, wave credit and the living cap have one owner.
export function detonate(burst: Burst, encounter: Encounter, player: Vector3Like, body?: RapierRigidBody) {
  const run = encounter.run!;
  const { point, kind } = burst;
  const pulse = kind === "pulse";
  const radius = pulse ? 14 : BLAST_RADIUS;
  const dir = new Vector3();
  if (pulse) {
    useVitals.setState({ hp: MAX_HP });
  } else if (body && inside(player, point, radius)) {
    dir.copy(player).sub(point).setY(0).normalize();
    if (encounter.hit(body, 38, undefined, dir)) {
      body.applyImpulse(dir.multiplyScalar(3).setY(2.8).multiplyScalar(body.mass()), true);
    }
  }
  const kills = run.progress.getState().kills;
  for (const [, target] of livingTargets()) {
    const aim = target.aim;
    if (!aim?.alive() || aim.feet.distanceToSquared(point) > radius * radius) continue;
    dir.copy(aim.feet).sub(point).setY(1.25).normalize();
    const chest = aim.feet.clone();
    chest.y += .95;
    target.onHit({ point: chest, dir, normal: dir.clone().negate(), damage: encounter.enemyHealth });
  }
  if (!pulse) run.salvage(run.progress.getState().kills - kills);
}

export function advanceMission(encounter: Encounter, dt: number, player: Vector3Like, terrain: Terrain,
  body?: RapierRigidBody, audio?: LevelSfx) {
  const run = encounter.run!;
  const before = run.progress.getState();
  const { hp } = useVitals.getState();
  const event = run.advance(dt, player, terrain, hp > 0);
  if (event) {
    audio?.blast(event.point);
    detonate(event, encounter, player, body);
  }
  const after = run.progress.getState();
  if (before.danger === "clear" && after.danger !== "clear") audio?.siren();
}
