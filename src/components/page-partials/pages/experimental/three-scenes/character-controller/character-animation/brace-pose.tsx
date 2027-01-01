import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useRef } from "react";
import type { Group } from "three";
import { rifleRuntime, useRifle } from "../rifle/rifle-store";
import { WEAPONS } from "../rifle/weapons";
import { livingTargets } from "../rifle/rifle-targets";
import type { Stance } from "../stance/stance";
import type { CharacterControllerState } from "../store/character-controller-store";
import { playerQuery } from "../ecs";
import { playerIntent } from "../physics-world/usePlayerPositionStore";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import { Brace, type BraceSite, type Bystander } from "./brace";

function* bystanders(): Generator<Bystander> {
  for (const [, { aim }] of livingTargets()) if (aim?.bystander) yield Object.assign(aim.bystander, { feet: aim.feet });
}

/**
 * Hands on walls and people, laid over the finished pose. Mount after RiflePose
 * and the recorded moves, before the reactions to damage and the flashlight.
 */
export function BracePose({ state, stance, torch, enabled, wallGroups }: {
  state: CharacterControllerState;
  stance: Stance;
  /** The torch in the right hand. A lit one is held out by its own aim. */
  torch: "lit" | "off" | false;
  enabled: boolean;
  wallGroups: number;
}) {
  const anchor = useRef<Group>(null);
  const { world, rapier } = useRapier();
  const brace = useMemo(() => new Brace(), []);
  const site = useMemo((): BraceSite => {
    const ray = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
    return {
      people: bystanders,
      wall(from, dir, reach, out) {
        ray.origin = from;
        ray.dir = dir;
        const hit = world.castRayAndGetNormal(ray, reach, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, wallGroups);
        if (!hit || hit.timeOfImpact <= 0) return false;
        out.at.copy(dir).multiplyScalar(hit.timeOfImpact).add(from);
        out.normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
        return true;
      },
    };
  }, [world, rapier, wallGroups]);
  useEffect(() => () => brace.reset(), [brace]);
  // Taken off after the damage above it and before the pose below it.
  useFrame(() => brace.restore(), -3.5);
  useFrame((_, dt) => {
    const root = anchor.current?.parent;
    if (!root) return;
    const { armed, equipping, aiming, firing, blocking, kicking, weapon } = useRifle.getState();
    const still = !!equipping || aiming || firing || blocking || rifleRuntime.reload >= 0;
    const blade = armed && WEAPONS[weapon].melee, hands = !still && !blade;
    // A blocked runner may have lost the movement animation while still driving forward.
    const running = state.isSprinting || (useControlStore.getState().run && !stance.low);
    const velocity = playerQuery.first?.rigidBody?.linvel();
    brace.apply(root, Math.min(dt, .1), {
      velocity: velocity ?? state.velocity,
      intent: playerIntent,
      moving: state.isMoving,
      running,
      armed: armed || still,
      still,
      free: { left: hands && "palm", right: hands && !armed && torch !== "lit" && (torch ? "fist" : "palm") },
      enabled: enabled && !kicking && state.isGrounded && !state.isTraversing && !state.isJumpPreparing && stance.at <= 1,
    }, site);
  });
  return <group ref={anchor} />;
}
