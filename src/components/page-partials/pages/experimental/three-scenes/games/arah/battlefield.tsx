import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { useStore } from "zustand";
import { DoubleSide, RingGeometry, type Group, type Mesh, type MeshBasicMaterial, type Vector3 } from "three";
import { usePlayerPositionStore } from "../../character-controller/physics-world/usePlayerPositionStore";
import type { Terrain } from "../level-kit/enemies/enemy-navigation";
import { BLAST_RADIUS, destination, extraction, WARNING } from "./mission";
import { createEffects } from "./particles";
import type { ArahRun } from "./survival";
import { Wreck } from "./wreck";

const noCamera = { camExcludeCollision: true };
const amber: [number,number,number] = [3,1.47,.18];
const aqua: [number,number,number] = [.07,3,2.5];

// Sample the perimeter once per new location, keeping it above the dune on
// both sides of an incline. Never re-target a shell during its countdown.
function groundRing(radius: number) {
  return new RingGeometry(radius-.105,radius,56).rotateX(-Math.PI/2);
}
function drape(ring: RingGeometry, centre: Vector3, terrain: Terrain) {
  const p = ring.attributes.position;
  for (let i=0; i<p.count; ++i) {
    const floor = terrain.ground(centre.x+p.getX(i),centre.z+p.getZ(i),centre.y+1.35,3);
    p.setY(i,(floor?.y ?? centre.y)-centre.y+.055);
  }
  p.needsUpdate = true;
  ring.computeBoundingSphere();
}

function Warning({ run, terrain }: { run: ArahRun; terrain: Terrain }) {
  const group = useRef<Group>(null);
  const pulse = useRef<Mesh>(null);
  const edge = useRef<MeshBasicMaterial>(null);
  const last = useRef<Vector3>(undefined);
  const ring = useMemo(()=>groundRing(BLAST_RADIUS),[]);
  useFrame(() => {
    const shot = run.barrage.pending;
    if (!group.current) return;
    group.current.visible = !!shot;
    if (!shot) return;
    if (last.current !== shot.point) {
      last.current = shot.point;
      group.current.position.copy(shot.point);
      drape(ring,shot.point,terrain);
    }
    edge.current!.opacity = .13+.2*(.5+.5*Math.sin(19*run.elapsed));
    pulse.current!.scale.setScalar(Math.max(.045,shot.left/WARNING));
  });
  return <group ref={group} userData={noCamera} visible={false}>
    <mesh geometry={ring}>
      <meshBasicMaterial color={[5,.08,.012]} side={DoubleSide} />
    </mesh>
    <mesh position-y={.22}>
      <cylinderGeometry args={[BLAST_RADIUS,BLAST_RADIUS,.46,56,1,true]} />
      <meshBasicMaterial ref={edge} color={[3,.036,.01]} side={DoubleSide} transparent depthWrite={false} />
    </mesh>
    <mesh ref={pulse} position-y={.26} rotation-x={-Math.PI/2}>
      <ringGeometry args={[BLAST_RADIUS-.16,BLAST_RADIUS,48]} />
      <meshBasicMaterial color={[6,.5,.05]} side={DoubleSide} />
    </mesh>
  </group>;
}

function Beacon({ point, terrain }: { point: Vector3; terrain: Terrain }) {
  const portal = point === extraction;
  const ring = useMemo(()=>groundRing(portal ? 2.2 : 2.3),[portal]);
  useEffect(()=>{ drape(ring,point,terrain); },[ring,point,terrain]);
  const tint = portal ? aqua : amber;
  return <group position={point} userData={noCamera}>
    <mesh geometry={ring}>
      <meshBasicMaterial color={tint} side={DoubleSide} />
    </mesh>
    <mesh position-y={portal ? 6 : 1.7}>
      <cylinderGeometry args={[.04,.04,portal ? 12 : 3.4,8]} />
      <meshBasicMaterial color={tint} transparent opacity={.68} depthWrite={false} />
    </mesh>
    {portal && <group position-y={1.93}>
      <mesh>
        <torusGeometry args={[2.02,.16,8,64]} />
        <meshStandardMaterial color="#283643" metalness={.7} />
      </mesh>
      <mesh>
        <torusGeometry args={[1.84,.071,6,64]} />
        <meshBasicMaterial color={aqua} />
      </mesh>
      <mesh>
        <circleGeometry args={[1.83,64]} />
        <meshBasicMaterial color={aqua} side={DoubleSide} transparent opacity={.18} depthWrite={false} />
      </mesh>
    </group>}
  </group>;
}

export function Battlefield({ run, terrain }: { run: ArahRun; terrain: Terrain }) {
  const point = useStore(run.progress, state=>destination(state.phase));
  const effects = useMemo(createEffects,[]);
  useEffect(()=>()=>effects.dispose(),[effects]);
  useFrame(({camera})=>{
    const player = usePlayerPositionStore.getState().position;
    if (player) run.onView?.(camera,player);
    effects.update(camera,run);
  });
  return <>
    <Wreck />
    <primitive object={effects.smoke} />
    <primitive object={effects.fire} />
    <Warning run={run} terrain={terrain} />
    {point && <Beacon point={point} terrain={terrain} />}
  </>;
}
