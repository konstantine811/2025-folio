import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdditiveBlending, type Sprite } from "three";
import { SpriteNodeMaterial } from "three/webgpu";
import { smoothstep, uv } from "three/tsl";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import type { LevelObject } from "../level.types";
import { useLevelSource, usePlaySession } from "../play-session";

/** The lamp pulses until approached, then stays cold and steady. */
export function ExpeditionBeacon({ station }: { station?: LevelObject }) {
  const found = usePlaySession(s => station && s.beacons.includes(station.id));
  const halo = useRef<Sprite>(null);
  const lamp = useMemo(() => {
    const m = new SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending,
      color: found ? "#79e9ff" : "#ff8133", fog: false });
    m.opacityNode = smoothstep(.5, 0, uv().sub(.5).length()).pow(3);
    return m;
  }, [found]);
  useEffect(() => () => lamp.dispose(), [lamp]);
  useFrame(({ clock }) => {
    if (halo.current) halo.current.scale.setScalar(found ? 2.3 : 5.6 + 1.8 * Math.sin(clock.elapsedTime * 3.4));
    if (!station) return;
    const session = usePlaySession.getState();
    if (session.playStatus !== "ready" || session.playMenu) return;
    const p = usePlayerPositionStore.getState().position;
    const [x,y,z] = station.position;
    if (!p) return;
    const distance = Math.hypot(p.x - x, p.y - y - 1.2, p.z - z);
    if (distance < 5.5 && !session.beacons.includes(station.id)) {
      usePlaySession.setState({ beacons: [...session.beacons, station.id], reading: station.id });
    } else if (distance < 5.5 && !session.reading) {
      usePlaySession.setState({ reading: station.id });
    } else if (distance > 7 && session.reading === station.id) {
      usePlaySession.setState({ reading: undefined });
    }
  });
  return <group>
    {[0, 2.094, 4.189].map(a => <group key={a} rotation-y={a}>
      <mesh position={[.46, .4, 0]} rotation-z={.52} castShadow>
        <boxGeometry args={[.105, 1.65, .105]} /><meshStandardMaterial color="#293747" />
      </mesh>
      <mesh position={[.345, .61, 0]} rotation-z={.52} castShadow>
        <boxGeometry args={[.142, .48, .142]} /><meshStandardMaterial color="#697783" metalness={.4} />
      </mesh>
    </group>)}
    <mesh position={[0, 1.24, 0]} castShadow>
      <cylinderGeometry args={[.23, .37, .79, 8]} /><meshStandardMaterial color="#e6641f" />
    </mesh>
    <mesh position={[0, 1.87, 0]} castShadow>
      <cylinderGeometry args={[.065, .115, 1.75, 8]} /><meshStandardMaterial color="#253346" />
    </mesh>
    {[.9,1.6,2.13].map(y => <mesh key={y} position={[0, y, 0]} castShadow>
      <cylinderGeometry args={[.245,.28,.12,8]} /><meshStandardMaterial color="#273645" metalness={.36} />
    </mesh>)}
    <mesh position={[0, 1.3, .29]} castShadow>
      <boxGeometry args={[.35, .28, .14]} /><meshStandardMaterial color="#223040" />
    </mesh>
    <mesh position={[0, 1.34, .365]}>
      <boxGeometry args={[.26, .084, .01]} /><meshBasicMaterial color={found ? "#a7faff" : "#ffc582"} />
    </mesh>
    <mesh position={[0, 2.43, 0]}>
      <cylinderGeometry args={[.2, .2, .51, 8]} />
      <meshBasicMaterial color={found ? "#a7faff" : "#ffbb49"} toneMapped={false} />
    </mesh>
    <mesh position={[0, 2.73, 0]} castShadow>
      <cylinderGeometry args={[.2, .24, .12, 8]} /><meshStandardMaterial color="#293747" />
    </mesh>
    <mesh position={[.21, 2.34, -.19]} castShadow>
      <cylinderGeometry args={[.016, .028, 2.23, 5]} /><meshStandardMaterial color="#334051" />
    </mesh>
    <mesh position={[.47, 3.26, -.19]} rotation-z={-.075} castShadow>
      <boxGeometry args={[.54, .29, .015]} /><meshStandardMaterial color="#f16017" />
    </mesh>
    <mesh position={[.96, 3.16, -.25]} rotation={[0,.26,-.28]} castShadow>
      <boxGeometry args={[.52, .29, .015]} /><meshStandardMaterial color="#e65615" />
    </mesh>
    <sprite ref={halo} position={[0, 2.43, 0]} material={lamp} raycast={() => {}} />
  </group>;
}

export function ExpeditionNote() {
  const { level } = useLevelSource();
  const visited = usePlaySession(s => s.beacons);
  const nearby = usePlaySession(s => s.reading);
  const [id, display] = useState<string>();
  useEffect(() => {
    if (nearby) {
      display(nearby);
      return;
    }
    if (!id) return;
    const timer = setTimeout(() => display(undefined), 6500);
    return () => clearTimeout(timer);
  }, [nearby, id]);
  if (!id) return null;
  const stations = level.objects.filter(o => o.type === "beacon");
  const station = stations.find(o => o.id === id);
  if (!station) return null;
  return <aside role="status" style={{ position: "fixed", zIndex: 38, pointerEvents: "none", left: "5%", bottom: "12%",
    maxWidth: "min(390px,90%)", padding: "14px 20px", borderLeft: "2px solid #ffb673", color: "white",
    background: "linear-gradient(100deg, #101b2bf0, #122436df)", fontSize: 15, lineHeight: 1.45 }}>
    <div style={{ color: "#ffc999", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase" }}>
      {visited.length === stations.length ? "Журнал зібрано" : "Журнал експедиції"} · {visited.length} / {stations.length}
    </div>
    <strong style={{ display: "block", fontSize: 20, marginBlock: 4 }}>{station.name}</strong>
    {station.note}
    {visited.length === stations.length && level.environment?.preset === "overcast" &&
      level.objects.some(o => o.type === "glacier") && <div style={{ marginTop: 6, color: "#98f3df" }}>
        Усі маяки на зв’язку. Поглянь на небо.
      </div>}
  </aside>;
}
