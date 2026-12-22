import { useMemo } from "react";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import {
  BoxGeometry, type BufferGeometry, Color, CylinderGeometry, Euler,
  Float32BufferAttribute, Quaternion, TorusGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SCENERY_GROUPS } from "../level-kit/physics-layers";
import { recorder } from "./mission";

const position: [number, number, number] = [-5.25, 1.72, -22.04];
const rotation: [number, number, number] = [.39, -.52, -.08];
const steel = 0x515569, ash = 0x201f2b, ceramic = 0xe1d2ac, orange = 0xe74516;
const fire = 0xff5e14, white = 0xffe599;

// The broken engine faces the arrival path. Bake the armour and lit parts
// separately so all ribs, panels, wires and fins cost two draw calls.
function buildWreck() {
  const hull: BufferGeometry[] = [], lamps: BufferGeometry[] = [];
  function add(g: BufferGeometry, paint: number, x: number, y: number, z: number,
    pitch = 0, yaw = 0, roll = 0) {
    const c = new Color(paint);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    g.setAttribute("color", new Float32BufferAttribute(colors, 3));
    g.applyQuaternion(new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, "ZXY")));
    g.translate(x,y,z);
    (paint === fire || paint === white ? lamps : hull).push(g);
  }
  function drum(r: number, front: number, length: number, z: number, paint: number) {
    add(new CylinderGeometry(r, front, length, 12), paint, 0,0,z,Math.PI/2);
  }
  drum(.82,1.18,2.7,.39,ash);
  drum(.44,.82,.88,2.18,ceramic);
  drum(1.05,1.11,.24,-1,steel);
  drum(.89,.88,.27,-1.23,ash);
  drum(.52,.58,.1,-1.38,fire);
  drum(.42,.34,.19,-1.44,ash);
  drum(.19,.15,.2,-1.5,white);
  for (const z of [-1.37,-1.42]) add(new TorusGeometry(.74,.047,6,24),fire,0,0,z);
  for (let i=0; i<12; ++i) {
    const a = i * Math.PI/6;
    function plate(r: number, z: number, w: number, t: number, l: number, paint: number, pitch=0) {
      add(new BoxGeometry(w,t,l), paint, -Math.sin(a)*r, Math.cos(a)*r, z, pitch,0,a);
    }
    plate(.91,-1.27,.32,.16,.42,steel);
    plate(.72,-1.45,.084,.41,.11,ash);
    if (i===10 || i===0) {
      plate(1.08,-.31,.07,.12,1.84,steel,.45);
      plate(1.04,-.55,.1,.08,.27,fire);
      continue;
    }
    plate(1.08,.18,.52,.17,2.28, i%3 ? ceramic : orange,.13);
    plate(1.18,-.56,.54,.2,.34,orange,.13);
    plate(1.24,-.87,.48,.21,.18,ash);
    plate(1.18,.32,.3,.055,.62,steel,.13);
    plate(1.13,.72,.28,.05,.07,white);
    if (i%3 === 1) {
      plate(1.53,-.42,.095,1.06,1.14,steel,.53);
      plate(1.99,-.59,.13,.16,1.35,orange,.53);
    }
  }
  return { armour: mergeGeometries(hull), light: mergeGeometries(lamps) };
}

function trail() {
  const pieces: BufferGeometry[] = [];
  for (let i = 0; i < 52; ++i) {
    const x = -4.34 + Math.sin(i*7.7)*1.27 + Math.cos(i);
    const z = -24 - (i*2.45 % 6);
    const size = .1 + .46 * Math.cos(i*45)**8;
    pieces.push(new BoxGeometry(size,.11,size*.4).rotateX(i*33).rotateY(i*2).translate(x,1.06,z));
  }
  return mergeGeometries(pieces);
}

export function Wreck() {
  const { armour, light } = useMemo(buildWreck,[]);
  const debris = useMemo(trail,[]);
  return <>
    <RigidBody type="fixed" position={position} rotation={rotation} colliders={false}>
      <CuboidCollider args={[1.02,1.08,1.72]} position={[0,0,.26]} collisionGroups={SCENERY_GROUPS} />
      <mesh geometry={armour} castShadow receiveShadow>
        <meshStandardMaterial vertexColors roughness={.63} metalness={.36} />
      </mesh>
      <mesh geometry={light}>
        <meshBasicMaterial vertexColors color={[3,2,1]} />
      </mesh>
    </RigidBody>
    <mesh geometry={debris} castShadow receiveShadow>
      <meshStandardMaterial color={ash} roughness={.83} />
    </mesh>
    <group position={recorder} rotation={[.09,.36,.08]}>
      <mesh position={[0,.23,0]} castShadow>
        <boxGeometry args={[.72,.46,.52]} />
        <meshStandardMaterial color={orange} />
      </mesh>
      <mesh position={[0,.23,0]}>
        <boxGeometry args={[.55,.5,.57]} />
        <meshStandardMaterial color={ash} />
      </mesh>
      <mesh position={[0,.35,0]}>
        <boxGeometry args={[.34,.06,.62]} />
        <meshBasicMaterial color={[3,1.8,.3]} />
      </mesh>
    </group>
  </>;
}
