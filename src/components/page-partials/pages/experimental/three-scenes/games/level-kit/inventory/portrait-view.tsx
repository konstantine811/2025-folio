import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useRef, type RefObject } from "react";
import { PerspectiveCamera, type Group } from "three";
import { useInventory } from "./inventory-store";
import { portrait, portraitPose } from "./portrait-camera";

/** Mount inside Physics: keeps walls out of the picture. */
export function PortraitRoom({ model, groups }: { model: RefObject<Group | null>; groups: number }) {
  const { world, rapier } = useRapier();
  const open = useInventory(s => s.open), last = useRef(false);
  useFrame(({ camera }) => {
    if (open !== last.current) {
      last.current = open;
      portrait.spin = 0;
    }
    if (!open || !model.current || !(camera instanceof PerspectiveCamera)) return;
    const { far, eye, facing } = portraitPose(model.current, camera);
    portrait.free = world.castRay(new rapier.Ray(eye, facing), far + .3, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, groups)?.timeOfImpact ?? Infinity;
  });
  return null;
}
