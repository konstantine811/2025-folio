import { useFrame } from "@react-three/fiber";
import { interactionGroups, useRapier } from "@react-three/rapier";
import { useMemo, useRef } from "react";
import { Group } from "three";
import { FootIKSolver, type GroundQuery } from "./foot-ik-core";

/**
 * Foot IK (Unreal "Foot Placement" style) for Mixamo-like rigs.
 * Mount it as a sibling *after* the animated model inside the model group, so
 * its useFrame runs after the animation mixer. Logic lives in foot-ik-core.ts.
 */
export function FootIK({
  enabled = true,
  rayGroups = [1],
}: {
  /** Turn off in the air (blends back to the pure animation). */
  enabled?: boolean;
  /** Collision groups the foot rays may hit (world). */
  rayGroups?: readonly number[];
}) {
  const { world, rapier } = useRapier();
  const anchorRef = useRef<Group>(null);
  const solver = useMemo(() => new FootIKSolver(), []);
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
      return hit
        ? { y: fromY - hit.timeOfImpact, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z }
        : null;
    },
    [world, rapier, filter],
  );

  useFrame((_, delta) => {
    const root = anchorRef.current?.parent;
    if (root) solver.update(root, delta, enabled, query);
  });

  return <group ref={anchorRef} />;
}
