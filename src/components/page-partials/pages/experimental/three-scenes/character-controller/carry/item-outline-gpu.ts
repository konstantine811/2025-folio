import { BackSide, Vector2 } from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { cameraProjectionMatrix, color, Fn, modelNormalMatrix, modelViewMatrix, normalLocal, positionLocal, uniform, vec4 } from "three/tsl";
import { shellStencil, type ShellFactory } from "./item-outline";

/**
 * WebGPU: the same back-face shell as the GLSL one, in TSL. The vertex moves
 * out along its view-space normal by a fixed number of screen pixels.
 */
export const gpuShell: ShellFactory = (tint, width) => {
  const opacity = uniform(0);
  const resolution = uniform(new Vector2(1, 1));
  const material = new MeshBasicNodeMaterial({ side: BackSide, transparent: true, depthWrite: false, toneMapped: false, ...shellStencil });
  material.vertexNode = Fn(() => {
    const clip = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(positionLocal, 1)).toVar();
    // the vertex stage has no face direction, so not transformedNormalView
    const dir = cameraProjectionMatrix.mul(vec4(modelNormalMatrix.mul(normalLocal), 0)).xy.normalize();
    return vec4(clip.xy.add(dir.mul(width * 2).div(resolution).mul(clip.w)), clip.zw);
  })();
  material.colorNode = color(tint);
  material.opacityNode = opacity;
  return {
    material,
    setOpacity: value => void (opacity.value = value),
    setResolution: (w, h) => resolution.value.set(w, h),
  };
};
