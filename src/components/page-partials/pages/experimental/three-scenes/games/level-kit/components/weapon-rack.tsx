import { useFrame, useThree } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { Box3, Matrix4, Vector3, type Group } from "three";
import { useCarry } from "../../../character-controller/carry/carry-store";
import { playerQuery } from "../../../character-controller/ecs";
import { typing } from "../../../character-controller/hud/use-game-menu";
import { WeaponModel } from "../../../character-controller/rifle/weapon-model";
import type { Weapon } from "../../../character-controller/rifle/weapons";
import { useLoot } from "../enemies/weapon-loot";
import { BatchGeometry } from "../greenhouse/batch-geometry";
import { Batch } from "../greenhouse/geometry";
import type { LevelObject } from "../level.types";
import { SCENERY_GROUPS } from "../physics-layers";
import { takeWeapon, useLoadout } from "../player-loadout";
import { besideRack, RACK, rackChoice, RACK_SLOTS } from "../weapon-rack";

const FRONT = .13;

function fittings() {
  const b = new Batch();
  const shell = "#38494d", trim = "#94a1a0", dark = "#1a262c";
  const { width: w, height: h, depth: d } = RACK;
  b.box(dark, 0, 1.13, -.04, w - .1, h - .28, .05);
  for (let i = 0; i < 17; i++) b.box(shell, 0, .3 + .105 * i, 0, w - .16, .084, .03);
  for (const side of [-1, 1]) {
    b.box(shell, side * (w / 2 - .04), h / 2, 0, .08, h, .14);
    b.box(shell, side * (w / 2 - .04), .035, .06, .1, .07, d + .3);
    b.box(trim, side * (w / 2 - .04), h / 2, .076, .03, h - .2, .012);
  }
  b.box(shell, 0, h - .03, .02, w, .09, .18);
  b.box(shell, 0, .2, .05, w - .1, .06, .2);
  for (const { at: [x, y], upright, plate: [pw, ph] } of RACK_SLOTS) {
    if (upright) b.box(trim, x, y + ph / 2 - .1, .05, pw * .8, .022, .1);
    else for (const side of [-1, 1]) b.box(trim, x + side * pw * .24, y - ph * .3, .06, .04, .025, .12);
  }
  return b.build()!;
}

/** Hangs the model by the middle of its bounds, so any new model fits its slot. */
function Hung({ children }: { children: ReactNode }) {
  const group = useRef<Group>(null);
  useLayoutEffect(() => {
    const g = group.current!;
    g.position.set(0, 0, 0);
    g.updateWorldMatrix(true, true);
    const box = new Box3(), part = new Box3(), inverse = new Matrix4().copy(g.matrixWorld).invert(), toHere = new Matrix4();
    g.traverse(o => {
      if (!("geometry" in o)) return;
      const { geometry } = o as unknown as { geometry: { boundingBox: Box3 | null; computeBoundingBox(): void } };
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      box.union(part.copy(geometry.boundingBox!).applyMatrix4(toHere.multiplyMatrices(inverse, o.matrixWorld)));
    });
    if (!box.isEmpty()) box.getCenter(g.position).negate();
  }, []);
  return <group ref={group}>{children}</group>;
}

function Weapons({ weapon, upright }: { weapon: Weapon; upright: boolean }) {
  const one = <Suspense fallback={null}><Hung><WeaponModel weapon={weapon} /></Hung></Suspense>;
  // The point goes down and the flat side faces the room.
  const turned = upright ? <group rotation-y={Math.PI / 2}><group rotation-x={Math.PI / 2}>{one}</group></group>
    : <group rotation-y={Math.PI / 2}>{one}</group>;
  return weapon === "dual" ? <><group position-x={-.1}>{turned}</group><group position-x={.1}>{turned}</group></> : turned;
}

/** The stand with one of every weapon. The origin is on the floor, the front faces +Z. */
export function WeaponRackModel({ offered = null }: { offered?: Weapon | null }) {
  const frame = useMemo(fittings, []);
  return <>
    <mesh castShadow receiveShadow>
      <BatchGeometry source={frame} />
      <meshStandardMaterial vertexColors roughness={.68} />
    </mesh>
    {RACK_SLOTS.map(({ weapon, at: [x, y], upright, plate: [w, h] }) => <group key={weapon} position={[x, y, 0]}>
      <mesh position-z={.018} visible={offered === weapon}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial color="#f9b865" transparent opacity={.5} depthWrite={false} toneMapped={false} />
      </mesh>
      <group position-z={FRONT}><Weapons weapon={weapon} upright={upright} /></group>
    </group>)}
  </>;
}

const inverse = new Matrix4();
const feet = new Vector3();
const eye = new Vector3();
const ray = new Vector3();

/** In Play the stand never runs out: E takes the weapon the player looks at. */
export function WeaponRack({ object }: { object: LevelObject }) {
  const place = useRef<Group>(null);
  const mine = useRef<Weapon | null>(null);
  const camera = useThree(s => s.camera);
  const offer = useLoadout(s => s.offer);
  const offered = offer?.rack === object.id ? offer.weapon : null;

  useFrame(() => {
    const p = playerQuery.first?.rigidBody?.translation();
    let next: Weapon | null = null;
    if (p && place.current) {
      inverse.copy(place.current.matrixWorld).invert();
      // Translation of the capsule is about a metre above the floor.
      feet.set(p.x, p.y - 1, p.z).applyMatrix4(inverse);
      const { busy, focus } = useCarry.getState();
      if (!busy && !focus && !useLoot.getState().focus && besideRack(feet.x, feet.y, feet.z)) {
        eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
        camera.getWorldDirection(ray).transformDirection(inverse);
        // A camera that glances along the panel is not choosing anything on it.
        const facing = ray.z < -.35 && eye.z > FRONT, reach = (FRONT - eye.z) / ray.z;
        next = rackChoice(facing ? eye.addScaledVector(ray, reach) : null, feet.x);
      }
    }
    if (next === mine.current) return;
    mine.current = next;
    // Another stand may already offer its own weapon. Leave that alone.
    if (next) useLoadout.setState({ offer: { rack: object.id, weapon: next } });
    else if (useLoadout.getState().offer?.rack === object.id) useLoadout.setState({ offer: null });
  });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.code !== "KeyE" || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      if (mine.current && takeWeapon(mine.current)) e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (useLoadout.getState().offer?.rack === object.id) useLoadout.setState({ offer: null });
    };
  }, [object.id]);

  return <RigidBody type="fixed" colliders={false} position={object.position} rotation={object.rotation}>
    <CuboidCollider args={[RACK.width / 2, RACK.height / 2, RACK.depth / 2]} position={[0, RACK.height / 2, .04]} collisionGroups={SCENERY_GROUPS} />
    <group ref={place}><WeaponRackModel offered={offered} /></group>
  </RigidBody>;
}
