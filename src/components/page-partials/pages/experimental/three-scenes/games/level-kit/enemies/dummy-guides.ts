import { Vector3 } from "three";
import { playerQuery } from "../../../character-controller/ecs";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import { blockMelee } from "../../../character-controller/rifle/rifle-store";
import type { PlayAudio } from "../audio/level-play-sounds";
import { simulating, type EnemyAgent } from "./enemy-actor";
import type { createEnemyRig } from "./enemy-animation";
import { EnemyBrain } from "./enemy-brain";
import type { Terrain } from "./enemy-navigation";
import type { Encounter } from "./level-combat";
import type { Guide } from "./live-body";
import type { robotRig } from "./robot-rig";
import { StalkerBrain } from "./stalker-brain";
import type { stalkerRig } from "./stalker-rig";

/** What a guide needs from Play. */
export type Stage = {
  terrain: Terrain;
  encounter: Pick<Encounter, "guards" | "hunters" | "sight" | "untouchable">;
  /** Called again on use: the sounds load after the level. */
  sfx: () => PlayAudio["sfx"];
};
/** Fills the pose of the dummy from the enemy standing at `origin`. */
type Copy = (origin: Vector3, yaw: number) => void;

export type DummyGuide = Guide & {
  readonly brain: EnemyAgent;
  /** A blow landed: look for the player, and lose the swing to a blade. */
  hurt(blade: boolean): void;
  leave(): void;
};

/** The rifleman's patrols, cover, flanking and bursts, with empty hands. On shorter
 * legs (`stride` below 1) the steps come faster for the same ground. */
export function guardGuide(brain: EnemyBrain, rig: ReturnType<typeof createEnemyRig>, copy: Copy, { terrain, encounter }: Stage, stride = 1): DummyGuide {
  const pace = new Vector3();
  const crowd = encounter.guards;
  crowd.add(brain);
  let fired = false;
  function animate(dt: number) {
    rig.root.position.copy(brain.position);
    rig.root.rotation.y = brain.yaw;
    rig.animate(dt, pace.copy(brain.velocity).divideScalar(stride), brain.aiming ? brain.lastKnown : null, fired, brain.reload, terrain.ground);
    fired = false;
  }
  animate(0);
  return {
    brain, position: brain.position, airborne: false,
    get yaw() { return brain.yaw; },
    step(dt) {
      const player = usePlayerPositionStore.getState().position;
      if (!player || !simulating()) return;
      const ready = brain.update(dt, player, terrain, crowd, encounter.sight.upperBody);
      animate(dt);
      if (!ready) return;
      // The recoil and the reload follow the rounds it would have fired.
      if (!terrain.clear(brain.eye, brain.lastKnown)) return brain.blocked();
      brain.fired();
      fired = true;
    },
    hold(feet, yaw) {
      brain.position.copy(feet);
      brain.yaw = yaw;
      brain.velocity.setScalar(0);
      brain.aiming = false;
      animate(0);
    },
    pose: () => copy(brain.position, brain.yaw),
    hurt() {
      const player = usePlayerPositionStore.getState().position;
      if (player) brain.alert(player, true);
    },
    leave: () => { crowd.delete(brain); },
  };
}

/** The hunt of the Stalker or the robot: every leap, pounce and claw swing, without the wound. */
export function hunterGuide(brain: StalkerBrain, rig: ReturnType<typeof stalkerRig> | ReturnType<typeof robotRig>, copy: Copy,
  { terrain, encounter, sfx }: Stage): DummyGuide {
  const crowd = encounter.hunters;
  crowd.add(brain);
  const robot = "detail" in rig ? rig : null;
  let checked = 0;
  function animate(dt: number, upper?: Encounter["sight"]["upperBody"]) {
    const { model } = rig;
    model.position.copy(brain.position);
    if (!robot) model.position.y -= brain.lift;
    model.rotation.set(0, brain.yaw, 0, "YXZ");
    return robot ? robot.pose(brain.motion, brain.time, dt, upper, brain.pivot) : rig.pose(brain.motion, brain.time, dt, upper);
  }
  animate(0);
  return {
    brain, position: brain.position,
    get airborne() { return brain.motion === "Bound" || brain.motion === "Pounce"; },
    get yaw() { return brain.yaw; },
    step(dt) {
      const player = usePlayerPositionStore.getState().position;
      if (!player || !simulating()) return;
      const upper = encounter.sight.upperBody;
      brain.truce = encounter.untouchable;
      checked -= dt;
      const strike = brain.update(checked > 0 ? dt * 0.35 : dt, player, terrain, upper);
      const contact = animate(dt, upper);
      const { cue } = brain;
      if (cue && cue !== "takeoff") sfx()?.stalker(brain.position, cue);
      if (cue && !robot) sfx()?.growl(brain, brain.position, "monster", cue === "windup");
      if (!strike || !contact) return;
      // The player can parry it. Otherwise the touch is only heard.
      const body = playerQuery.first?.rigidBody;
      if (body && blockMelee(body.translation(), brain.position)) return;
      brain.connected();
      sfx()?.stalker(contact, "hit");
    },
    hold(feet, yaw) {
      if (brain.motion !== "Idle") brain.interruptClaw();
      brain.pivot = null;
      brain.lift = 0;
      brain.position.copy(feet);
      brain.yaw = yaw;
      animate(0);
    },
    pose: () => copy(brain.position, brain.yaw),
    hurt(blade) {
      const player = usePlayerPositionStore.getState().position;
      if (player) brain.alert(player, true);
      checked = blade ? 0.11 : 0.06;
      if (blade && brain.motion !== "Pounce" && brain.motion !== "Bound") brain.interruptClaw();
    },
    leave: () => { crowd.delete(brain); },
  };
}
