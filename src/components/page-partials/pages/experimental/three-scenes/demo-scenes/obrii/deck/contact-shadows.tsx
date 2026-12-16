import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { InstancedMesh, MathUtils, Object3D, Vector3 } from "three";
import { deckHeight, SEAT } from "../tour/journey";
import { contactMap } from "./contact-map";
import { radioDesk, receiverMount, workstations } from "./deck-layout";
import type { Crossing } from "../portal/crossing";

// Keep static worktop contacts in the same draw as the four moving stamps.
const [rx,,rz] = receiverMount.origin;
const contacts = [
  ...workstations.map(({x,y,z,yaw,scale}) => [x,y,z,1.42*scale,.65*scale,yaw]),
  [rx,radioDesk,rz,.235,.54], [rx,radioDesk,rz-.143,.14,.109], [rx,radioDesk,rz+.143,.14,.109],
  [-6.341,.889,2.406,.29,.661], [-5.879,radioDesk,6.987,.529,.769],
  [3.995,.851,6.86,.503,.32], [6.35,.985,7.96,.434,.358], [5.991,.95,3.008,.322,.309],
];

export function ContactShadows({ model, crossing }: { model: Object3D; crossing?: Crossing }) {
  const scene = useThree(s => s.scene);
  const ref = useRef<InstancedMesh>(null);
  const map = useMemo(contactMap, []);
  useEffect(() => () => map.dispose(), [map]);
  const { hips, feet, stamp, toe } = useMemo(() => ({
    hips: model.getObjectByName("mixamorigHips")!,
    feet: ["Left", "Right"].map(side => ({
      foot: model.getObjectByName("mixamorig" + side + "Foot")!,
      toes: model.getObjectByName("mixamorig" + side + "ToeBase")!,
    })),
    stamp: new Object3D(), toe: new Vector3(),
  }), [model]);
  useLayoutEffect(() => {
    contacts.forEach(([x,y,z,w,h,yaw = 0], i) => {
      stamp.position.set(x, y + .0014, z);
      stamp.rotation.set(-Math.PI/2, yaw, 0, "YXZ");
      stamp.scale.set(w, h, 1);
      stamp.updateMatrix();
      ref.current!.setMatrixAt(4 + i, stamp.matrix);
    });
  }, [stamp]);
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const p = stamp.position;
    p.set(0, 0.006, -SEAT);
    stamp.rotation.set(-Math.PI / 2, 0, 0);
    stamp.scale.set(1.55, 1.75, 1);
    stamp.updateMatrix();
    mesh.setMatrixAt(0, stamp.matrix);
    hips.getWorldPosition(p);
    const floor = deckHeight(p.z, p.x);
    const solid = 1 - MathUtils.smoothstep(crossing?.time ?? 0, .05, 1.03);
    const size = (1.65 - MathUtils.smoothstep(p.y - floor, 1, 1.9)) * solid;
    // Keep the moving shadows above both the deck markings and the doorway strips.
    p.y = floor + 0.016;
    stamp.scale.set(size, size * 0.84, 1);
    stamp.updateMatrix();
    mesh.setMatrixAt(1, stamp.matrix);
    feet.forEach(({ foot, toes }, i) => {
      foot.getWorldPosition(p);
      toes.getWorldPosition(toe);
      const angle = Math.atan2(toe.x - p.x, toe.z - p.z);
      p.lerp(toe, 0.42);
      const y = deckHeight(p.z, p.x);
      const strength = (1 - MathUtils.smoothstep(p.y - y, 0.085, 0.27)) * solid;
      p.y = y + 0.016;
      stamp.rotation.set(-Math.PI / 2, angle, 0, "YXZ");
      stamp.scale.set(0.34 * strength, 0.64 * strength, 1);
      stamp.updateMatrix();
      mesh.setMatrixAt(i + 2, stamp.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  return createPortal(
    <instancedMesh ref={ref} args={[undefined, undefined, 4 + contacts.length]} frustumCulled={false} userData={{ camExcludeCollision: true }}>
      <planeGeometry />
      <meshBasicMaterial color="#080907" map={map} transparent opacity={0.68} depthWrite={false} />
    </instancedMesh>, scene,
  );
}
