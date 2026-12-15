import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Color, DoubleSide, InstancedMesh, MeshBasicMaterial, Object3D } from "three";
import { impellerGeometry, placeRotor } from "./rotor-geometry";
import { exteriorVents, vents } from "./deck-layout";
import { deckLight } from "./deck-light";

const allVents = [...vents, ...exteriorVents];

export function Ventilation() {
  const { fans, clock } = useMemo(() => {
    const clock = { value: 0 };
    const material = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide });
    material.onBeforeCompile = shader => {
      shader.uniforms.rotorTime = clock;
      shader.vertexShader = "attribute float blade; uniform float rotorTime;\n" + shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        if (blade > .5) {
          float seed = dot(instanceMatrix[3].xyz, vec3(1.71, 2.13, .917));
          float a = seed + rotorTime * (4.2 + 1.9 * fract(seed));
          transformed.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * transformed.xy;
        }`,
      );
    };
    const fans = new InstancedMesh(impellerGeometry(), material, allVents.length);
    fans.name = "Deck ventilation";
    fans.userData.camExcludeCollision = true;
    const t = new Object3D();
    allVents.forEach((vent, i) => {
      const [x, y, z, , , , r, g, b] = vent;
      placeRotor(t, vent);
      fans.setMatrixAt(i, t.matrix);
      const tint = new Color(r / 255, g / 255, b / 255);
      if (i < vents.length) tint.multiply(deckLight(new Color(), x, y, z));
      fans.setColorAt(i, tint);
    });
    return { fans, clock };
  }, []);
  useFrame((_, dt) => { clock.value += Math.min(dt, .08); });
  useEffect(() => () => {
    fans.dispose();
    fans.geometry.dispose();
    fans.material.dispose();
  }, [fans]);
  return <primitive object={fans} />;
}
