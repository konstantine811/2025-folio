import { useFrame } from "@react-three/fiber";
import { useRef, type ReactNode } from "react";
import { Vector3, type Group, type Mesh } from "three";
import { usePlaySession } from "../play-session";
import { intoPost } from "./roofs";

const eye = new Vector3();
/** The walls of the post around its rooms, metres: from and to along X, then along Z. */
const WALLS = [-22, 9, -6, 6];

/** What stands in the rooms of the post. It is drawn only from where the eye can see in: close by, or through the
 * gate. The sun does not reach it, so it casts a shadow only in the light of the torch. */
export function Rooms({ children }: { children: ReactNode }) {
  const group = useRef<Group>(null), tick = useRef(0), lit = useRef(false);
  useFrame(({ camera }) => {
    if (!group.current) return;
    const { x, z } = intoPost(eye.copy(camera.position));
    const far = Math.hypot(Math.max(WALLS[0] - x, 0, x - WALLS[1]), Math.max(WALLS[2] - z, 0, z - WALLS[3]));
    group.current.visible = far < (z > WALLS[3] ? 45 : 14);
    const torch = usePlaySession.getState().flashlightOn;
    // Models arrive one by one, so look again now and then.
    if (!group.current.visible || (torch === lit.current && tick.current++ % 40)) return;
    lit.current = torch;
    group.current.traverse(o => { if ((o as Mesh).isMesh) o.castShadow = torch; });
  });
  return <group ref={group}>{children}</group>;
}
