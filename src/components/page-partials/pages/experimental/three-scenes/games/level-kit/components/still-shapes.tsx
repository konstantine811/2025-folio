import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { useEffect, useMemo } from "react";
import { BoxGeometry, CylinderGeometry, Euler, Matrix4, MeshStandardMaterial, Quaternion, Vector3, type BufferGeometry, type Material } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BLOCKOUT } from "../blockout";
import { rustMaterial } from "../landscape/rust-material";
import type { LevelObject } from "../level.types";
import { SCENERY_GROUPS } from "../physics-layers";

/** Plain blocks nobody can move or break: wires, cornices, plates of the great wall. */
export const isStill = (o: LevelObject) => (o.type === "box" || o.type === "cylinder") && !o.pickup && !o.greenhouse && o.gridTexture === false && o.breakable === false
  && (o.physics === "none" || (o.physics === "static" && o.type === "box" && o.finish === "rust"));

const box = new BoxGeometry(), rod = new CylinderGeometry(.5, .5, 1, 32), plain = new Map<string, Material>();
function materialOf({ finish, color = BLOCKOUT.color }: LevelObject) {
  if (finish === "rust") return rustMaterial(color);
  return plain.get(color) ?? plain.set(color, new MeshStandardMaterial({ color, roughness: .8, metalness: .05 })).get(color)!;
}

/** All of them in a few draws. Blocks that share a draw share their turn too: rust lies along the axes of its block. */
export function StillShapes({ objects }: { objects: LevelObject[] }) {
  const batches = useMemo(() => {
    const sets = new Map<string, LevelObject[]>();
    for (const o of objects) {
      // Only rust cares about the turn.
      const key = [o.finish, o.color, ...(o.finish === "rust" ? o.rotation : [])].join();
      sets.set(key, [...(sets.get(key) ?? []), o]);
    }
    return [...sets.values()].map(members => {
      const [first] = members, turn = new Quaternion().setFromEuler(new Euler(...first.rotation));
      const frame = new Matrix4().compose(new Vector3(...first.position), turn, new Vector3(1, 1, 1)), into = frame.clone().invert();
      const parts: BufferGeometry[] = members.map(o => (o.type === "box" ? box : rod).clone().applyMatrix4(
        new Matrix4().compose(new Vector3(...o.position), new Quaternion().setFromEuler(new Euler(...o.rotation)), new Vector3(...o.scale)).premultiply(into)));
      return { first, geometry: mergeGeometries(parts)!, material: materialOf(first) };
    });
  }, [objects]);
  useEffect(() => () => batches.forEach(b => b.geometry.dispose()), [batches]);
  return <>
    {batches.map(({ first, geometry, material }) =>
      <mesh key={first.id} geometry={geometry} material={material} position={first.position} rotation={first.rotation} castShadow receiveShadow dispose={null} />)}
    {objects.filter(o => o.physics === "static").map(o => <RigidBody key={o.id} type="fixed" colliders={false} position={o.position} rotation={o.rotation}>
      <CuboidCollider args={[o.scale[0] / 2, o.scale[1] / 2, o.scale[2] / 2]} friction={.8} collisionGroups={SCENERY_GROUPS} />
    </RigidBody>)}
  </>;
}
