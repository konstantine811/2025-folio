import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type { Group } from "three";
import type { StormPose, StormWalk } from "./storm-walk";

/** Two places in the character: the shorter step goes right after the walk, before
 * the feet look for the ground; the lean lies over the finished pose, before BracePose. */
export function StormStep({ walk, pose }: { walk: StormWalk; pose: () => StormPose }) {
  const anchor = useRef<Group>(null);
  useEffect(() => () => walk.reset(), [walk]);
  // After the layers above it, before the animation writes again.
  useFrame(() => walk.restore(), -3.3);
  useFrame((_, dt) => {
    const root = anchor.current?.parent;
    if (root) walk.step(root, Math.min(dt, .1), pose());
  });
  return <group ref={anchor} />;
}
export function StormLean({ walk, pose }: { walk: StormWalk; pose: () => StormPose }) {
  const anchor = useRef<Group>(null);
  useFrame((_, dt) => {
    const root = anchor.current?.parent;
    if (root) walk.apply(root, Math.min(dt, .1), pose());
  });
  return <group ref={anchor} />;
}
