import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { shipPulse } from "../ship/ship-life";
import { useEffect, useMemo } from "react";
import { Color, MathUtils, Mesh, MeshBasicMaterial, type MeshStandardMaterial } from "three";
import { deckLight, deskEmitter } from "./deck-light";
import { deskLamp } from "./deck-layout";

const url = "/3d-models/obrii/desk-lamp.glb";

/**
 * "Abstract Cubic Lamp" by Dennis Hafemann (BlenderKit, royalty free) on the
 * berth desk. The deck is baked and unlit, so the marble takes the baked
 * light at the desk and the crystal column glows on its own.
 */
function crystal() {
  const material = new MeshBasicMaterial({ color: new Color(2.5, 1.34, .62), toneMapped: false });
  material.onBeforeCompile = shader => {
    shader.uniforms.coreHeight = { value: deskLamp.half[1] };
    shader.vertexShader = `varying float lampHeight;
      ` + shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      lampHeight = position.y;`);
    shader.fragmentShader = `varying float lampHeight;
      uniform float coreHeight;
      ` + shader.fragmentShader.replace("#include <color_fragment>", `
      float edge = smoothstep(.0, .09, abs(lampHeight - coreHeight));
      diffuseColor.rgb *= mix(vec3(1.), vec3(.58, .39, .18), edge);`);
  };
  return material;
}

// The glTF keeps only the source scan, a blue-grey stone; the .blend lifts it
// to white marble in its node tree. Do the same: its luminance, brightened.
function marble(source: MeshStandardMaterial, light: Color) {
  const material = new MeshBasicMaterial({ map: source.map, color: new Color(source.color).multiply(light) });
  if (source.map) {
    material.onBeforeCompile = shader => {
      // Warm transmitted light falls off into the stone above and below the slots.
      shader.uniforms.coreHeight = { value: deskLamp.half[1] };
      shader.vertexShader = `varying float lampHeight;
        varying vec3 lampNormal;
        ` + shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
        lampHeight = position.y;
        lampNormal = normal;`);
      shader.fragmentShader = `varying float lampHeight;
        varying vec3 lampNormal;
        uniform float coreHeight;
        ` + shader.fragmentShader.replace("#include <map_fragment>", `
        vec4 stone = texture2D(map, vMapUv);
        float grain = min(1., .32 + 1.25 * dot(stone.rgb, vec3(.299, .587, .114)));
        float side = .46 + .21 * lampNormal.y + .1 * lampNormal.z;
        float glow = exp(-24. * abs(lampHeight - coreHeight));
        diffuseColor.rgb *= grain * (side * vec3(.98, .96, .92) + glow * vec3(2.1, 1.04, .32));`);
    };
  }
  return material;
}

export function DeskLamp() {
  const { scene } = useGLTF(url);
  const { model, materials, colors } = useMemo(() => {
    const model = scene.clone(true);
    const [x, y, z] = deskLamp.position;
    const light = deckLight(new Color(), x, y + deskLamp.half[1], z, undefined, source => source === deskEmitter.source ? 0 : 1);
    for (const k of ["r", "g", "b"] as const) light[k] = MathUtils.clamp(light[k], .25, 1);
    const materials: MeshBasicMaterial[] = [];
    model.traverse(node => {
      if (!(node instanceof Mesh)) return;
      const source = node.material as MeshStandardMaterial;
      const glass = source.name.startsWith("Green Crystal");
      const material = glass ? crystal() : marble(source, light);
      node.material = material;
      node.userData.camExcludeCollision = true;
      materials.push(material);
    });
    return { model, materials, colors: materials.map(m => m.color.clone()) };
  }, [scene]);
  useFrame(() => {
    const { power, red } = shipPulse;
    materials.forEach(({ color }, i) => {
      color.copy(colors[i]).multiplyScalar(power);
      color.g *= 1 - .84 * red;
      color.b *= 1 - .88 * red;
    });
  });
  useEffect(() => () => materials.forEach(m => m.dispose()), [materials]);
  const [x, y, z] = deskLamp.position;
  // The model's origin is its bounds' foot, behind the body (the cable runs back).
  const back = deskLamp.body;
  return (
    <group position={[x - back * Math.sin(deskLamp.yaw), y, z - back * Math.cos(deskLamp.yaw)]} rotation-y={deskLamp.yaw}>
      <primitive object={model} />
    </group>
  );
}

useGLTF.preload(url);
