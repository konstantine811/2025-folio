import { useEffect, useMemo } from "react";
import {
  checker,
  float,
  positionLocal,
  sin,
  time,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { MeshStandardNodeMaterial } from "three/webgpu";

/** Починай практику TSL тут: цей матеріал застосовано до torus knot. */
export function usePracticeMaterial() {
  const material = useMemo(() => {
    const material = new MeshStandardNodeMaterial();

    // Базовий вигляд MeshStandardMaterial із прикладу.
    const pattern = checker(uv().add(time.mul(0.02)).mul(vec2(0, 30)));
    material.colorNode = vec3(pattern, 0, 0);
    material.roughnessNode = pattern;
    material.metalnessNode = float(0.4);
    material.roughness = 2;
    const zOffset = sin(time.add(positionLocal.y.mul(3))).mul(0.4);
    material.positionNode = positionLocal.add(vec3(0, 0, zOffset));

    // Вправа 1: імпортуй uv, vec3 та заміни colorNode на:
    // material.colorNode = vec3(uv(), 0.5);
    // Вправа 2: імпортуй time та зміни roughnessNode:
    // material.roughnessNode = time.sin().mul(0.5).add(0.5);
    // Вправа 3: імпортуй positionLocal, normalLocal та time:
    // material.positionNode = positionLocal.add(normalLocal.mul(time.sin().mul(0.05)));

    return material;
  }, []);

  useEffect(() => () => material.dispose(), [material]);
  return material;
}
