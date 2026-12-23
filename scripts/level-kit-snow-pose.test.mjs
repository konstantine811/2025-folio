// Browser console on the local Vite origin with WebGPU:
// await (await import("/scripts/level-kit-snow-pose.test.mjs")).checkSnowPose()
import { createElement as h } from "react";
import { createRoot, extend, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { WebGPURenderer } from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { desertOutfit, dressPilot, fieldModel } from "../src/components/page-partials/pages/experimental/three-scenes/games/arah/field-armor.ts";
import { StormMantle } from "../src/components/page-partials/pages/experimental/three-scenes/games/arah/storm-mantle.tsx";
import LevelExperience from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/experience.tsx";
import { LevelContext } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/play-session.ts";
import { DeformableSurface } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/deformable-surface.tsx";

// Compare the bone matrices actually uploaded for the hood with the rigid
// portrait in the main view. CPU skinning alone misses an early depth pass.
export async function checkSnowPose() {
  extend(THREE);
  const gl = new WebGPURenderer();
  await gl.init();
  if (!gl.backend.isWebGPUBackend) {
    gl.dispose();
    throw Error("WebGPU required for the footprint pass");
  }
  const root = createRoot(gl.domElement);
  const camera = new THREE.PerspectiveCamera(48, 1, .02, 25);
  camera.position.set(0, 1.4, 3);
  const size = { width: 160, height: 160, left: 0, top: 0 };
  await root.configure({ gl, camera, size, dpr: 1, frameloop: "never" });
  const { scene: pilot, animations } = await new GLTFLoader().loadAsync(fieldModel);
  const restore = dressPilot(pilot, desertOutfit);
  const { skeleton, geometry } = pilot.getObjectByName("ArahOutfit");
  const portrait = pilot.getObjectByName("Portrait");
  const joint = skeleton.bones.indexOf(portrait.parent);
  const mixer = new THREE.AnimationMixer(pilot);
  mixer.clipAction(animations.find(clip => clip.name === "Run")).play();
  function Runner() {
    useFrame(() => {
      pilot.position.x += .04;
      pilot.rotation.y += .12;
      mixer.update(1 / 30);
    });
    return h("primitive", { object: pilot, userData: { snowDeformers: true } });
  }
  // Mount snow before the player, as in Play. Use the same canvas render
  // order without loading physics, a full level or the user's saved worlds.
  const snow = { surface: "snow", scale: [5, .2, 5] };
  const fixture = h("group", null,
    h("group", { scale: snow.scale }, h(DeformableSurface, { object: snow })),
    h(Runner),
    h(StormMantle, { heading: .4, outfit: desertOutfit }));
  const source = { level: { id: "snow-test" }, character: "arah" };
  const store = root.render(h(LevelContext.Provider, { value: source }, h(LevelExperience, { editor: fixture })));
  const { advance, scene } = store.getState();
  let depth = 0, main = 0, samples = 0;
  scene.onBeforeRender = (_, __, view) => {
    if (view === camera) main++;
    else if (scene.overrideMaterial && view.isOrthographicCamera) depth++;
  };
  const matrix = new THREE.Matrix4();
  try {
    for (let frame = 1; frame <= 60 && samples < 8; ++frame) {
      await new Promise(requestAnimationFrame);
      depth = main = 0;
      const version = geometry.attributes.position.version;
      advance(frame / 30, false);
      if (!depth) continue;
      if (geometry.attributes.position.version === version) throw Error("Hood wind did not update");
      if (main !== 1) throw Error("Expected one main view after the snow pass");
      matrix.fromArray(skeleton.boneMatrices, joint * 16)
        .multiply(skeleton.boneInverses[joint].clone().invert());
      if (!matrix.elements.every((v,i) => Math.abs(v - portrait.matrixWorld.elements[i]) < 1e-5)) {
        throw Error("Hood and portrait used different poses at frame " + frame);
      }
      samples++;
    }
    if (samples < 8) throw Error("Missing snow depth passes");
    console.log("PASS: hood and portrait stay together while running and turning on snow");
  } finally {
    restore();
    root.unmount();
  }
}
