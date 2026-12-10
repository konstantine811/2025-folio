import { useTexture } from "@react-three/drei";
import { RigidBody } from "@react-three/rapier";
import { DoubleSide, RepeatWrapping } from "three";
import { starterHubCollision } from "./starter-hub-collision";
import { sampleHubConfig } from "./sample-hub.config";

type BoxDimensions = [number, number, number];

const boxes: { position: readonly [number, number, number]; size: BoxDimensions }[] =
  [
    { position: [4, -1, -4], size: [3, 3, 3] },
    { position: [-4, -1, -4], size: [3, 3, 3] },
    { position: [8, -1, 4], size: [3, 3, 3] },
    { position: [-8, -1, 4], size: [3, 3, 3] },
    { position: [0, -1, 8], size: [3, 3, 3] },
  ];

export function StarterZoneGround() {
  const texture = useTexture(sampleHubConfig.texturePath);
  const platformTexture = texture.clone();
  const wallTexture = texture.clone();

  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(8, 8);

  platformTexture.wrapS = platformTexture.wrapT = RepeatWrapping;
  platformTexture.repeat.set(1, 1);

  wallTexture.wrapS = wallTexture.wrapT = RepeatWrapping;
  wallTexture.repeat.set(8, 1);

  const groundSize = sampleHubConfig.groundSize;
  const wallHeight = 3;
  const wallThickness = 1;

  return (
    <group userData={{ forNavMesh: true }}>
      <RigidBody
        type="fixed"
        colliders="cuboid"
        collisionGroups={starterHubCollision.world}
      >
        <mesh
          receiveShadow
          position={[0, -0.95, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[groundSize, groundSize]} />
          <meshStandardMaterial
            map={texture}
            roughness={0.8}
            metalness={0.2}
          />
        </mesh>
        <mesh position={[0, -1.05, 0]}>
          <boxGeometry args={[groundSize, 0.2, groundSize]} />
          <meshStandardMaterial visible={false} />
        </mesh>
      </RigidBody>

      <RigidBody
        type="fixed"
        colliders="cuboid"
        collisionGroups={starterHubCollision.world}
      >
        <mesh position={[0, 0.5, -groundSize / 2]} castShadow receiveShadow>
          <boxGeometry args={[groundSize, wallHeight, wallThickness]} />
          <meshStandardMaterial
            map={wallTexture}
            roughness={0.8}
            metalness={0.2}
            side={DoubleSide}
          />
        </mesh>
        <mesh position={[0, 0.5, groundSize / 2]} castShadow receiveShadow>
          <boxGeometry args={[groundSize, wallHeight, wallThickness]} />
          <meshStandardMaterial
            map={wallTexture}
            roughness={0.8}
            metalness={0.2}
            side={DoubleSide}
          />
        </mesh>
        <mesh
          position={[groundSize / 2, 0.5, 0]}
          rotation={[0, Math.PI / 2, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[groundSize, wallHeight, wallThickness]} />
          <meshStandardMaterial
            map={wallTexture}
            roughness={0.8}
            metalness={0.2}
            side={DoubleSide}
          />
        </mesh>
        <mesh
          position={[-groundSize / 2, 0.5, 0]}
          rotation={[0, Math.PI / 2, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[groundSize, wallHeight, wallThickness]} />
          <meshStandardMaterial
            map={wallTexture}
            roughness={0.8}
            metalness={0.2}
            side={DoubleSide}
          />
        </mesh>
      </RigidBody>

      {boxes.map((box, index) => (
        <RigidBody
          key={index}
          type="fixed"
          position={box.position}
          colliders="cuboid"
          friction={0.1}
          restitution={0}
          collisionGroups={starterHubCollision.world}
        >
          <mesh castShadow receiveShadow>
            <boxGeometry args={box.size} />
            <meshStandardMaterial
              map={platformTexture}
              side={DoubleSide}
              roughness={0.8}
              metalness={0.1}
            />
          </mesh>
        </RigidBody>
      ))}
    </group>
  );
}