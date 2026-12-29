import { useFrame } from "@react-three/fiber";
import { interactionGroups, useRapier } from "@react-three/rapier";
import { useMemo, useRef } from "react";
import { Group } from "three";
import { drawnHeight, platformOf } from "../physics/platform";
import { FootIKSolver, type FootRest, type GroundQuery } from "./foot-ik-core";

/**
 * Foot IK (Unreal "Foot Placement" style) for Mixamo-like rigs.
 * Mount it as a sibling *after* the animated model inside the model group, so
 * its useFrame runs after the animation mixer. Logic lives in foot-ik-core.ts.
 */
export function FootIK({
  enabled = true,
  rest,
  isStanding,
  lifted,
  rayGroups = [1],
  onPose,
}: {
  /** Turn off in the air (blends back to the pure animation). */
  enabled?: boolean;
  rest?: FootRest;
  /** Evaluated after animation, including turns that step in place. */
  isStanding?: () => boolean;
  /** On the ground without standing on the feet, as when lying: leave the legs alone. */
  lifted?: () => boolean;
  /** Collision groups the foot rays may hit (world). */
  rayGroups?: readonly number[];
  /** Optional surface effects sample planted feet after both legs are solved. */
  onPose?: (solver: FootIKSolver, grounded: boolean, query: GroundQuery, delta: number) => void;
}) {
  const { world, rapier, rigidBodyStates } = useRapier();
  const anchorRef = useRef<Group>(null);
  const solver = useMemo(() => new FootIKSolver(rest), [rest]);
  const filter = useMemo(() => interactionGroups(0, [...rayGroups]), [rayGroups]);

  const query = useMemo<GroundQuery>(
    () => (x, z, fromY, length) => {
      const hit = world.castRayAndGetNormal(
        new rapier.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 }),
        length,
        true,
        undefined,
        filter,
      );
      if (!hit) return null;
      const platform = platformOf(hit.collider, rigidBodyStates);
      // The rays see a lift up to a whole step ahead of where it is drawn.
      const ahead = platform ? hit.collider.parent()!.translation().y - drawnHeight(platform) : 0;
      return { y: fromY - hit.timeOfImpact - ahead, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z, platform };
    },
    [world, rapier, rigidBodyStates, filter],
  );

  useFrame((_, delta) => {
    const root = anchorRef.current?.parent;
    if (!root) return;
    solver.update(root, delta, enabled && !lifted?.(), query, isStanding?.());
    onPose?.(solver, enabled, query, delta);
  });

  return <group ref={anchorRef} />;
}
