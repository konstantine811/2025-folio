import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Color, Vector3, type DirectionalLight, type HemisphereLight, type Object3D } from "three";
import { type Inspection } from "../tour/portrait-camera";
import { deckLight, inPassage } from "../deck/deck-light";
import { type Journey } from "../tour/journey";

// The pilot, visor and companion share the same bounce as the static bake.
// Sample at shoulder height, independent of which side the camera is on.
export function ActorLights({ head, tint, inspection, trip }: { head: Object3D; tint: Color; inspection?: Inspection; trip: Journey }) {
  const sky = useRef<HemisphereLight>(null);
  const key = useRef<DirectionalLight>(null);
  const sample = useMemo(() => new Color(), []);
  const p = useMemo(() => new Vector3(), []);
  const direction = useMemo(() => new Vector3(), []);
  const incident = useMemo(() => new Vector3(), []);
  const base = useMemo(() => new Color(), []);
  useFrame((_, dt) => {
    if (inspection) {
      tint.setRGB(1,1,1);
      return;
    }
    head.getWorldPosition(p);
    p.y -= .22;
    const gallery = p.z < 0;
    const fill = gallery ? .23 : .004;
    deckLight(sample,p.x,p.y,p.z,direction).multiplyScalar(1-fill).addScalar(fill);
    const k = 1 - Math.exp(-12*dt);
    base.lerp(sample,k);
    tint.copy(base);
    const sun = key.current!, ambient = sky.current!;
    sun.position.normalize().lerp(direction,k).normalize();
    sun.intensity = gallery ? 1.55 : 2.15;
    ambient.intensity = gallery ? 1.26 : .68;
    ambient.color.copy(base);
    ambient.groundColor.copy(base).multiplyScalar(.32);
    const arc = trip.arc;
    if (arc.w > 0 && inPassage(p.x,p.z)) {
      incident.set(arc.x,arc.y,arc.z).sub(p);
      const d2 = incident.lengthSq();
      const flash = arc.w * Math.max(0, 1-d2/11)**2 / (.32+d2);
      sample.setRGB(.52,.79,1).multiplyScalar(flash);
      sun.position.lerp(incident.normalize(), Math.min(1,flash*15)).normalize();
      tint.add(sample);
      ambient.color.add(sample.multiplyScalar(.28));
    }
    sun.color.copy(tint);
  });
  if (inspection) return <>
    <hemisphereLight args={["#fff8f3", "#bbbec9", 1.48]} />
    <directionalLight key="portrait" position={[3, 4, -3]} color="#fff7e7" intensity={1.45} />
  </>;
  return <>
    <hemisphereLight ref={sky} intensity={1.26} />
    <directionalLight ref={key} position={[-3, 5, 2]} intensity={1.55} />
  </>;
}
