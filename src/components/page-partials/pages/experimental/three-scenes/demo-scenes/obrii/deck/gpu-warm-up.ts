import type { Camera, Material, Object3D, Scene, ShaderMaterial, Texture, WebGLRenderer } from "three";

/**
 * Put everything in view-independent GPU memory before the visitor looks
 * round: three otherwise compiles a material, uploads its textures and its
 * geometry the first time each comes into the frame — a hitch at the first
 * look into the cabins or at the gate.
 */
export function warmUp(gl: WebGLRenderer, scene: Scene, camera: Camera) {
  gl.compile(scene, camera);

  const textures = new Set<Texture>();
  const collect = (value: unknown) => {
    if ((value as Texture | null)?.isTexture) textures.add(value as Texture);
  };
  scene.traverseVisible(o => {
    const material = (o as Object3D & { material?: Material | Material[] }).material;
    if (!material) return;
    for (const m of Array.isArray(material) ? material : [material]) {
      Object.values(m).forEach(collect);
      Object.values((m as ShaderMaterial).uniforms ?? {}).forEach(u => collect(u?.value));
    }
  });
  for (const texture of textures) if (texture.image) gl.initTexture(texture);

  // Vertex buffers upload on their first draw: draw the whole ship once into
  // a single pixel of the canvas, culling off. The next frame paints over it.
  const culled: Object3D[] = [];
  scene.traverseVisible(o => {
    if (o.frustumCulled) {
      o.frustumCulled = false;
      culled.push(o);
    }
  });
  const scissor = gl.getScissorTest();
  gl.setScissorTest(true);
  gl.setScissor(0, 0, 1, 1);
  gl.render(scene, camera);
  gl.setScissorTest(scissor);
  gl.setScissor(0, 0, gl.domElement.width, gl.domElement.height);
  for (const o of culled) o.frustumCulled = true;
}
