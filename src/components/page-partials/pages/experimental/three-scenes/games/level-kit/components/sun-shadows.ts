import { LEVEL_SHADOW_MASK } from "../landscape/shadow-layers.ts";
import { Quaternion, Vector3, Matrix4, type Camera, type DirectionalLight } from "three";
import { CSMShadowNode } from "three/addons/csm/CSMShadowNode.js";

const RANGE = { play: 56, editor: 88 };
// Initial cascade sizes and live far-cascade refresh intervals per quality level.
const QUALITY = [
  { maps: [1536, 768], far: 1/15 },
  { maps: [1024, 512], far: 1/8 },
  { maps: [1024, 512], far: 1/4 },
];

// One sun, two texel-snapped orthographic cameras. The first quarter of
// the view gets the larger map. Three blends at the split and far limit.
export class SunShadows extends CSMShadowNode {
  private projection = new Matrix4();
  private elapsed = 0;
  private lastPosition = new Vector3();
  private lastRotation = new Quaternion();
  private lastSun = new Vector3();
  private level = 0;
  private mapLevel?: number;

  constructor(light: DirectionalLight, mode: keyof typeof RANGE) {
    super(light, {
      cascades: 2, mode: "custom", maxFar: RANGE[mode], lightMargin: 40,
      customSplitsCallback: (_count, _near, _far, breaks) => breaks.push(.25, 1),
    });
    this.fade = true;
    light.shadow.camera.near = .5;
    light.shadow.camera.far = 40 + RANGE[mode] * 3;
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.bias = -.00018;
    light.shadow.normalBias = .02;
    Object.assign(light.shadow, { shadowNode: this });
  }

  // CSM calls this after cloning the lights and before allocating maps.
  override updateFrustums() {
    super.updateFrustums();
    this.projection.copy(this.camera!.projectionMatrix);
    // Three r177 caches WebGPU bindings to both shadow textures. Resizing
    // a live map destroys them while draw commands still reference them.
    // Lock both sizes together before the first draw, including on FOV changes.
    const maps = QUALITY[this.mapLevel ??= this.level].maps;
    this.lights.forEach(({shadow}, i) => {
      if (!shadow) return;
      shadow.camera.layers.mask = LEVEL_SHADOW_MASK;
      shadow.autoUpdate = i === 0;
      shadow.needsUpdate = true;
      const size = maps[i];
      shadow.mapSize.setScalar(size);
      const texel = (shadow.camera.right - shadow.camera.left) / size;
      shadow.normalBias = Math.min(.08, Math.max(.012, texel * .7));
    });
  }

  setQuality(level: number) {
    level = Math.max(0, Math.min(QUALITY.length - 1, level));
    if (level === this.level) return;
    this.level = level;
  }

  syncCamera(camera: Camera, delta = 0) {
    if (!this.camera) return;
    if (camera !== this.camera || !this.projection.equals(camera.projectionMatrix)) {
      this.camera = camera;
      this.updateFrustums();
    }
    const near = this.lights[0]?.shadow;
    const far = this.lights[1]?.shadow;
    if (!near || !far) return;
    // Gloom fades the sun to zero inside the bunker. Keep both allocated
    // textures bound, but stop rendering casters until daylight returns.
    if (this.light.intensity === 0 && near.map && far.map) {
      near.autoUpdate = false;
      near.needsUpdate = far.needsUpdate = false;
      return;
    }
    if (!near.autoUpdate) {
      near.autoUpdate = true;
      near.needsUpdate = far.needsUpdate = true;
    }
    // Reuse both the depth texture and its original light matrix between
    // updates. Refresh immediately on a camera cut or a change in sunlight.
    this.elapsed += delta;
    if (!far.needsUpdate && this.elapsed < QUALITY[this.level].far &&
        camera.position.distanceToSquared(this.lastPosition) < 4 &&
        Math.abs(camera.quaternion.dot(this.lastRotation)) > .999 &&
        this.lastSun.equals(this.light.position)) return;
    far.needsUpdate = true;
    this.elapsed = 0;
    this.lastPosition.copy(camera.position);
    this.lastRotation.copy(camera.quaternion);
    this.lastSun.copy(this.light.position);
  }

  override dispose() {
    // React can reconnect effects on the same initialized CSM. Preserve
    // the cascade list so updateBefore can reattach the helpers.
    for (const light of this.lights) light.shadow?.dispose();
    if (this.lights.every(light => light.parent)) super.dispose();
  }
}
