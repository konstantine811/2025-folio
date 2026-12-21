import { useMemo, type ReactNode } from "react";
import { Mesh, Vector3 } from "three";
import { Physics, CylinderCollider, CuboidCollider, RigidBody, TrimeshCollider } from "@react-three/rapier";
import { PAD_HEIGHT, PAD_RADIUS } from "../projectors/projector-base";
import type { Station } from "../tour/journey";
import { starterHubCollision } from "../../../games/starter-hub/starter-hub-collision";
import { deckBarriers } from "./glazing";
import { sillGroups } from "./deck-camera";
import { cycleRack, deskLamp, dockSupports, receiverMount } from "./deck-layout";
import { reader } from "../ship/expedition";

export { Companion } from "../pik/companion";
export { Terminal, ShipSystems } from "../ship/ship-systems";
export { FreePilot } from "../pilot/free-pilot";

export function PlayWorld({ paused, children }: { paused: boolean; children: ReactNode }) {
  return <Physics paused={paused} interpolate updatePriority={-.25} gravity={[0, -9.81, 0]} numSolverIterations={8}>
    {children}
  </Physics>;
}

export function DeckColliders({ meshes, stations }: { meshes: Mesh[]; stations: Station[] }) {
  // The web export interleaves position, UV and vertex colour into 20-byte records.
  // Rapier needs contiguous xyz and 32-bit indices, even when the GLB uses shorts.
  const shapes = useMemo(() => meshes.map(mesh => {
    const attr = mesh.geometry.getAttribute("position");
    const vertices = new Float32Array(attr.count * 3);
    const v = new Vector3();
    for (let i = 0; i < attr.count; i++) v.fromBufferAttribute(attr, i).toArray(vertices, 3 * i);
    return {
      mesh, vertices, indices: new Uint32Array(mesh.geometry.index!.array),
    };
  }), [meshes]);
  return (
    <RigidBody type="fixed" colliders={false} collisionGroups={starterHubCollision.world} friction={0.8}>
      {shapes.map(({ mesh, vertices, indices }) => (
        <TrimeshCollider
          key={mesh.uuid}
          args={[vertices, indices]}
          position={mesh.position}
          quaternion={mesh.quaternion}
          collisionGroups={starterHubCollision.world}
        />
      ))}
      {dockSupports.map(({ position, half }) => (
        <CuboidCollider key={position[0]} position={[...position]} args={[...half]} collisionGroups={starterHubCollision.world} />
      ))}
      <CuboidCollider args={receiverMount.half} position={receiverMount.position} collisionGroups={starterHubCollision.world} />
      <CuboidCollider args={cycleRack.half} position={cycleRack.position} collisionGroups={starterHubCollision.world} />
      <CuboidCollider args={deskLamp.half} position={[deskLamp.position[0], deskLamp.position[1] + deskLamp.half[1], deskLamp.position[2]]} collisionGroups={starterHubCollision.world} />
      <CuboidCollider args={reader.half} position={[reader.x,reader.y,reader.z]} collisionGroups={starterHubCollision.world} />
      {deckBarriers.map(({ half, position, quaternion }) => (
        <CuboidCollider key={position.join(",")} args={half} position={position}
          quaternion={quaternion} collisionGroups={sillGroups} />
      ))}
      {stations.map(({ x, distance, module }) => (
        <CylinderCollider key={module.id} args={[PAD_HEIGHT / 2, PAD_RADIUS]} position={[x, PAD_HEIGHT / 2, -distance]} />
      ))}
    </RigidBody>
  );
}
