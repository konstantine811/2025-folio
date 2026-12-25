import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { DoubleSide, Group, type Mesh, type Texture } from "three";
import { CapeSim, type CapeOptions } from "./cape-core";

type CapeProps = CapeOptions & {
  color?: string;
  map?: Texture;
  castShadow?: boolean;
};

/**
 * Cloth cape hanging from the neck and shoulders, swinging with the body.
 *
 * Mount it inside the character model group, after the animated model and any
 * IK (FootIK, Flashlight): it finds the rig from its parent and reads the final
 * pose. The cloth itself hangs in the scene, not under the moving model.
 */
export function Cape({ color = "#6b1d22", castShadow = true, map, ...options }: CapeProps) {
  const scene = useThree((s) => s.scene);
  const anchorRef = useRef<Group>(null);
  const meshRef = useRef<Mesh>(null);
  const { cols, rows, length, flare, damping, wind, windHeading, pleat } = options;
  const sim = useMemo(
    () => new CapeSim({ cols, rows, length, flare, damping, wind, windHeading, pleat }),
    [cols, rows, length, flare, damping, wind, windHeading, pleat],
  );
  useEffect(() => () => sim.dispose(), [sim]);

  useFrame((_, delta) => {
    const root = anchorRef.current?.parent;
    if (!root) return;
    sim.update(root, delta);
    meshRef.current?.position.copy(sim.origin);
  });

  return (
    <>
      <group ref={anchorRef} />
      {createPortal(
        <mesh ref={meshRef} userData={{camExcludeCollision: true}} geometry={sim.geometry} frustumCulled={false} castShadow={castShadow} receiveShadow>
          {/* polygonOffset: where the cloth lies on the body it wins the depth test instead of flickering */}
          <meshStandardMaterial
            color={color}
            map={map ?? null}
            emissive={map ? "#686976" : "black"}
            emissiveMap={map ?? null}
            alphaTest={map ? .5 : 0}
            roughness={0.85}
            metalness={0}
            side={DoubleSide}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-2}
          />
        </mesh>,
        scene,
      )}
    </>
  );
}
