import { useMemo } from "react";
import { Color, ShaderMaterial } from "three";
import { RigidBody } from "@react-three/rapier";
import { starterHubCollision } from "./starter-hub-collision";
import {
  toonFragmentShader,
  toonVertexShader,
} from "./shaders/toon-shader";

const BALL_COUNT = 120;
const BALL_COLOR = "#51BCFF";
export function ToonBalls() {
  const toonMaterial = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          color: { value: new Color(BALL_COLOR) },
          outlineThickness: { value: 0.25 },
        },
        vertexShader: toonVertexShader,
        fragmentShader: toonFragmentShader,
      }),
    [],
  );

  const balls = useMemo(() => {
    return Array.from({ length: BALL_COUNT }, () => ({
      position: [
        (Math.random() - 0.5) * 10,
        Math.random() * 10 + 5,
        (Math.random() - 0.5) * 10,
      ] as [number, number, number],
      scale: Math.random() * 0.3 + 0.2,
    }));
  }, []);

  return (
    <>
      {balls.map((ball, index) => (
        <RigidBody
          key={index}
          colliders="ball"
          restitution={0.7}
          friction={0.25}
          linearDamping={0.15}
          angularDamping={0.4}
          position={ball.position}
          collisionGroups={starterHubCollision.props}
        >
          {/* camExcludeCollision: the follow camera must not dodge passing balls. */}
          <mesh castShadow receiveShadow userData={{ camExcludeCollision: true }}>
            <icosahedronGeometry args={[ball.scale, 2]} />
            <primitive object={toonMaterial} attach="material" />
          </mesh>
        </RigidBody>
      ))}
    </>
  );
}