import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, type ReactNode } from "react";
import { MathUtils, Quaternion, Vector3, type Group } from "three";
import { rifleRuntime as r, useRifle } from "./rifle-store";
import { bladeModel, type Blade } from "./weapons";

/** Beyond this the hand would have to let go: the back of the blade leads instead. */
const TURN_LIMIT = 1.9;
const turned = new WeakMap<Group, number>();
/** How far the sword in this socket is turned about its handle, in radians. */
export const edgeTurn = (socket: Group) => turned.get(socket) ?? 0;

const inverse = new Quaternion();
const velocity = new Vector3();

/** Clips were recorded with a round grip, so some of their cuts travel flat side
 * first. During a strike the sword turns in the hand until its edge meets the air. */
export function LeadingEdge({ socket, blade, children }: { socket: Group; blade: Blade; children: ReactNode }) {
  const model = useRef<Group>(null);
  const last = useRef<Vector3 | null>(null);
  useEffect(() => () => { turned.delete(socket); }, [socket]);
  useFrame((_, dt) => {
    if (!model.current || dt <= 0) return;
    const tip = socket.localToWorld(velocity.set(0, 0, r.blades.flip > .5 ? -.8 : .8));
    const before = last.current ??= tip.clone();
    const { x, y, z } = tip;
    velocity.sub(before).divideScalar(dt);
    before.set(x, y, z);
    const speed = velocity.length();
    let target = 0;
    if (useRifle.getState().firing && !r.kick && !r.blades.flip && speed < 90) {
      velocity.applyQuaternion(socket.getWorldQuaternion(inverse).invert());
      // The resting edge faces +Y of the socket.
      let turn = Math.atan2(-velocity.x, velocity.y);
      // Of two edges, the one that already faces the cut. It must not change halfway.
      if (bladeModel(blade, useRifle.getState().look).twoEdged)
        turn -= Math.PI * Math.round((turn - edgeTurn(socket)) / Math.PI);
      if (Math.abs(turn) < TURN_LIMIT) target = turn * MathUtils.smoothstep(speed, 8, 15);
    }
    const turn = MathUtils.damp(edgeTurn(socket), target, target ? 24 : 9, Math.min(dt, .05));
    turned.set(socket, turn);
    // Euler XYZ: the edge turns about the handle first, then the whole blade goes point down.
    model.current.rotation.set(Math.PI * r.blades.flip, 0, turn);
  });
  return <group ref={model}>{children}</group>;
}
