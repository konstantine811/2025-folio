import { OrbitControls, useTexture } from "@react-three/drei";
import { Vector3 } from "three";
import { usePracticeMaterial } from "./practice-material";
import { useMemo } from "react";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { uv, vec3, vec4 } from "three/tsl";

// Оригінальний floor-color.jpg не надано: поки використовуємо текстуру з проєкту.
// Щоб підставити свою: додай public/floor-color.jpg і зміни шлях на /floor-color.jpg.
const FLOOR_TEXTURE = "/images/textures/floor-color.jpg";
const lightPosition = new Vector3(2, 0.75, -1).normalize().multiplyScalar(10);

function Floor() {
  const texture = useTexture(FLOOR_TEXTURE);
  const materail = useMemo(() => {
    const material = new MeshStandardNodeMaterial({
      map: texture,
      transparent: true,
    });

    const fade = uv().sub(0.5).length().smoothstep(0.5, 0.2);
    material.outputNode = vec4(vec3(fade), 1);
    return material;
  }, [texture]);
  return (
    <mesh rotation-x={-Math.PI * 0.5} receiveShadow>
      <planeGeometry args={[10, 10]} />
      <primitive attach="material" object={materail} />
    </mesh>
  );
}

function Dummy() {
  const material = usePracticeMaterial();

  return (
    <mesh position-y={1} castShadow receiveShadow>
      <torusKnotGeometry args={[0.5, 0.24, 256, 64]} />
      <primitive attach="material" object={material} />
    </mesh>
  );
}

export default function Experience() {
  return (
    <>
      <OrbitControls makeDefault target={[0, 1, 0]} enableDamping />
      <Floor />
      <Dummy />
      <directionalLight
        color={0xffffff}
        intensity={4.5}
        position={lightPosition}
        castShadow
        // Concentrate the shadow map around the knot instead of a 20m-wide area.
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-top={3}
        shadow-camera-right={3}
        shadow-camera-bottom={-3}
        shadow-camera-left={-3}
        shadow-camera-near={0.01}
        shadow-camera-far={20}
        shadow-bias={-0.0001}
        shadow-normalBias={0.01}
      />
      <ambientLight color={0x859dff} intensity={1} />
    </>
  );
}
