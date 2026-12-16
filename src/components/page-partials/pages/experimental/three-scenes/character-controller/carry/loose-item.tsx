import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { RigidBody, type RapierRigidBody } from "@react-three/rapier";
import { useEffect, useMemo, useRef } from "react";
import { Mesh, Vector3 } from "three";
import { itemSpots, LOOSE_ITEM_GROUPS, useCarry } from "./carry-store";
import { glShell, outlineItem, type ShellFactory } from "./item-outline";

type Vec3 = [number, number, number];

/** this far below where it last lay, a thrown item has fallen out of the world (m) */
const FELL_OUT = 6;

type LooseItemProps = {
  id: string;
  url: string;
  /** where it lies until the player first takes it */
  position: Vec3;
  rotation?: Vec3;
  scale?: Vec3;
  /** the outline colour while E would take it */
  glow?: string;
  /** how the outline shells are drawn: GLSL by default, `gpuShell` under WebGPU */
  shell?: ShellFactory;
};

/**
 * An item the player can take: its own copy of the model, outlined while it
 * is the one E would take. It rests where it was placed (no collider: it sits on
 * a table without settling or rolling off); once thrown it becomes a dynamic
 * body and lies wherever it ends up, and E takes it again from there.
 */
export function LooseItem({ id, url, position, rotation = [0, 0, 0], scale = [1, 1, 1], glow = "#ffe2a8", shell = glShell }: LooseItemProps) {
  const { scene } = useGLTF(url);
  const { model, outline } = useMemo(() => {
    const model = scene.clone(true);
    model.traverse((node) => {
      if (node instanceof Mesh) node.castShadow = true;
    });
    return { model, outline: outlineItem(model, glow, shell) };
  }, [scene, glow, shell]);
  useEffect(() => outline.dispose, [outline]);
  const size = useThree((s) => s.size);
  useEffect(() => outline.resize(size.width, size.height), [outline, size]);
  const shown = useRef(0);

  const held = useCarry((s) => s.held.includes(id));
  const drop = useCarry((s) => s.drops[id]);
  const body = useRef<RapierRigidBody>(null);
  const spot = useMemo(() => new Vector3(), []);
  // where the thrown body last came to rest: it goes back there if it ever
  // slips out of the world (a gap in the level's colliders)
  const rest = useMemo(() => new Vector3(), []);
  useEffect(() => void (drop && rest.set(...drop.position)), [drop, rest]);
  useEffect(() => () => void itemSpots.delete(id), [id]);

  useFrame(({ clock }) => {
    const { focus, busy } = useCarry.getState();
    shown.current += ((focus === id && !busy && !held ? 1 : 0) - shown.current) * 0.2;
    outline.set(shown.current, clock.elapsedTime);
    if (held) {
      itemSpots.delete(id);
      return;
    }
    const b = body.current;
    if (drop && !b) return; // the body mounts next frame
    if (b) {
      const t = b.translation();
      const v = b.linvel();
      if (t.y < rest.y - FELL_OUT) {
        b.setTranslation({ x: rest.x, y: rest.y + 0.05, z: rest.z }, true);
        b.setLinvel({ x: 0, y: 0, z: 0 }, true);
        b.setAngvel({ x: 0, y: 0, z: 0 }, true);
      } else if (v.x * v.x + v.y * v.y + v.z * v.z < 0.01) rest.set(t.x, t.y, t.z);
      spot.set(t.x, t.y, t.z);
    } else spot.set(...position);
    itemSpots.set(id, spot);
  });

  if (held) return null;
  if (drop) {
    return (
      <RigidBody
        key={drop.serial}
        ref={body}
        type="dynamic"
        colliders="hull"
        position={drop.position}
        quaternion={drop.quaternion}
        linearVelocity={drop.velocity}
        angularVelocity={drop.spin}
        linearDamping={0.3}
        angularDamping={1.2}
        friction={0.9}
        restitution={0.25}
        ccd
        collisionGroups={LOOSE_ITEM_GROUPS}
      >
        <group scale={drop.scale}>
          <primitive object={model} />
        </group>
      </RigidBody>
    );
  }
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <primitive object={model} />
    </group>
  );
}
