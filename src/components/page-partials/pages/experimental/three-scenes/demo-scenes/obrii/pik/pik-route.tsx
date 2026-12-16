import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { BufferAttribute, BufferGeometry, DynamicDrawUsage } from "three";
import { deckHeight } from "../tour/journey";
import type { PikLink } from "./pik-dialogue";

// Debug only. Follow the treads rather than drawing a straight line through stairs.
export function PikRoute({ link }: { link: PikLink }) {
  const geometry = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(3 * 640), 3).setUsage(DynamicDrawUsage));
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(() => {
    const bot = link.motion;
    const points = geometry.getAttribute("position");
    let count = 0;
    if (bot?.plan && !bot.blocked && !bot.arrived) {
      let from: { x: number; z: number } = bot;
      for (const to of bot.route) {
        const dx = to.x - from.x, dz = to.z - from.z;
        const steps = Math.ceil(Math.hypot(dx, dz) / .18);
        for (let i = 1; i <= steps && count < points.count; i++) {
          const x = from.x + dx * i / steps, z = from.z + dz * i / steps;
          points.setXYZ(count++, x, deckHeight(z, x) + .055, z);
        }
        from = to;
      }
    }
    geometry.setDrawRange(0, count);
    points.needsUpdate = true;
  });
  return <points geometry={geometry} frustumCulled={false} raycast={() => null}>
    <pointsMaterial color="#77ffeb" size={.06} fog={false} depthWrite={false} />
  </points>;
}
