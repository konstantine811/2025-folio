import { LEVEL_SHADOW_MASK } from "../landscape/shadow-layers.ts";
import { LinearFilter, Quaternion, Vector3, Matrix4, type Camera, type DepthTexture, type DirectionalLight, type LightShadow } from "three";
import { Fn, If, positionView, reference, renderGroup, smoothstep, texture, vec2, vec4 } from "three/tsl";
import type { Node, NodeBuilder } from "three/webgpu";
import type { ShaderNodeObject } from "three/tsl";
import { CSMShadowNode } from "three/addons/csm/CSMShadowNode.js";

const RANGE = { play: 56, editor: 88 };
// Initial cascade sizes and live far-cascade refresh intervals per quality level.
const QUALITY = [
  { maps: [1536, 768], far: 1/15 },
  { maps: [1024, 512], far: 1/8 },
  { maps: [1024, 512], far: 1/4 },
];

/** The soft filter of three, 4 × 4 texels of the map, but in four samples and not in sixteen: the sampler
 * compares and blends four texels at a time. To the eye and to the number the edge is the same. */
export const softShadow = Fn(({ depthTexture, shadowCoord, shadow }: { depthTexture: DepthTexture; shadowCoord: ShaderNodeObject<Node>; shadow: LightShadow }) => {
  depthTexture.minFilter = depthTexture.magFilter = LinearFilter;
  const size = (reference("mapSize", "vec2", shadow) as unknown as { setGroup(group: unknown): ShaderNodeObject<Node> }).setGroup(renderGroup);
  const at = shadowCoord.xy.mul(size).add(.5).toVar(), f = at.fract().toVar(), texel = at.sub(f);
  // Along each axis the texels weigh 1-f, 1, 1, f. Two samples stand between them by those weights.
  const a = f.oneMinus().add(1).toVar(), b = f.add(1).toVar();
  const low = texel.sub(1.5).add(a.reciprocal()).div(size).toVar(), high = texel.add(.5).add(f.div(b)).div(size).toVar();
  const lit = (x: ShaderNodeObject<Node>, y: ShaderNodeObject<Node>) => texture(depthTexture, vec2(x, y)).compare(shadowCoord.z) as unknown as ShaderNodeObject<Node>;
  return lit(low.x, low.y).mul(a.x.mul(a.y)).add(lit(high.x, low.y).mul(b.x.mul(a.y)))
    .add(lit(low.x, high.y).mul(a.x.mul(b.y))).add(lit(high.x, high.y).mul(b.x.mul(b.y))).div(9);
});

/** The land whose large shadows stay visible from anywhere on it. */
export type Shade = { x: number; z: number; radius: number };
const SHADE = {
  maps: [2048, 4096, 4096], every: 4, reach: 2200,
  /** The live maps hand over to each other from `split`, and to the map of the land by `live` (m). */
  split: 16, blend: 5, live: { play: 110, editor: 140 }, handover: 35,
  /** Casters this far towards the sun still count: cliffs shade the player from afar. */
  sunward: 700,
  /** Spare metres around each live map, for the blend and for turns between two redraws. */
  spare: [8, 14],
};

// One sun, two texel-snapped orthographic cameras. The first quarter of
// the view gets the larger map. Three blends at the split and far limit.
// With `shade` a third map covers the whole land. It does not follow the
// camera, so it can stay as it is for seconds. It takes over gradually: a hard
// edge makes shadows appear in front of the player.
export class SunShadows extends CSMShadowNode {
  private projection = new Matrix4();
  private elapsed = 0;
  private lastPosition = new Vector3();
  private lastRotation = new Quaternion();
  private lastSun = new Vector3();
  private level = 0;
  private mapLevel?: number;
  private shadeAge = 0;

  constructor(light: DirectionalLight, mode: keyof typeof RANGE, private shade?: Shade) {
    super(light, {
      cascades: shade ? 3 : 2, mode: "custom", maxFar: shade ? SHADE.reach : RANGE[mode], lightMargin: shade ? SHADE.sunward : 40,
      customSplitsCallback: (_count, _near, far, breaks) => {
        if (shade) breaks.push(SHADE.split / far, SHADE.live[mode] / far, 1);
        else breaks.push(.25, 1);
      },
    });
    this.fade = true;
    light.shadow.camera.near = .5;
    light.shadow.camera.far = shade ? SHADE.sunward + SHADE.live[mode] * 3 : 40 + RANGE[mode] * 3;
    light.shadow.camera.updateProjectionMatrix();
    // A share of the depth range: about 4 cm either way.
    light.shadow.bias = shade ? -.04 / light.shadow.camera.far : -.00018;
    light.shadow.normalBias = .02;
    Object.assign(light.shadow, { shadowNode: this });
    if (shade) Object.assign(this, { _setupFade: () => this.blendLand(SHADE.live[mode]) });
  }

  /** The stock blend is a share of the whole range, half a metre here. */
  private blendLand(live: number) {
    const { _shadowNodes: maps } = this as unknown as { _shadowNodes: ReturnType<typeof vec4>[] };
    return Fn((builder: NodeBuilder) => {
      this.setupShadowPosition(builder);
      const away = positionView.z.negate().toVar();
      const mid = smoothstep(SHADE.split, SHADE.split + SHADE.blend, away).toVar();
      const land = smoothstep(live - SHADE.handover, live - 2, away).toVar();
      const light = vec4(0).toVar();
      If(mid.lessThan(1), () => { light.addAssign(maps[0].mul(mid.oneMinus())); });
      If(mid.greaterThan(0).and(land.lessThan(1)), () => { light.addAssign(maps[1].mul(mid).mul(land.oneMinus())); });
      If(land.greaterThan(0), () => { light.addAssign(maps[2].mul(land)); });
      return light;
    })();
  }

  // CSM calls this after cloning the lights and before allocating maps.
  override updateFrustums() {
    super.updateFrustums();
    this.projection.copy(this.camera!.projectionMatrix);
    // Three r177 caches WebGPU bindings to both shadow textures. Resizing
    // a live map destroys them while draw commands still reference them.
    // Lock both sizes together before the first draw, including on FOV changes.
    const maps = this.shade ? SHADE.maps : QUALITY[this.mapLevel ??= this.level].maps;
    this.lights.forEach(({shadow}, i) => {
      if (!shadow) return;
      shadow.camera.layers.mask = LEVEL_SHADOW_MASK;
      Object.assign(shadow, { filterNode: softShadow });
      shadow.autoUpdate = i === 0;
      shadow.needsUpdate = true;
      const size = maps[i];
      shadow.mapSize.setScalar(size);
      if (i === 2) {
        const { radius } = this.shade!, { camera } = shadow;
        camera.left = camera.bottom = -radius;
        camera.right = camera.top = radius;
        camera.near = 1;
        camera.far = radius * 4;
        camera.updateProjectionMatrix();
        shadow.normalBias = 2 * radius / size;
        shadow.bias = -.25 / camera.far;
        return;
      }
      if (this.shade) {
        const { camera } = shadow, spare = SHADE.spare[i];
        camera.left -= spare;
        camera.bottom -= spare;
        camera.right += spare;
        camera.top += spare;
        camera.updateProjectionMatrix();
      }
      const texel = (shadow.camera.right - shadow.camera.left) / size;
      shadow.normalBias = Math.min(.08, Math.max(.012, texel * .7));
    });
  }

  override updateBefore(...frame: Parameters<CSMShadowNode["updateBefore"]>) {
    super.updateBefore(...frame);
    const lamp = this.lights[2] as (DirectionalLight | undefined);
    if (!lamp) return;
    const { x, z, radius } = this.shade!;
    lamp.target.position.set(x, 0, z);
    lamp.position.copy(this.light.position).sub((this.light as DirectionalLight).target.position).setLength(radius * 2).add(lamp.target.position);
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
    // Rocks and models arrive one by one, so the map of the land is redrawn
    // now and then. A moving sun redraws it at once.
    const land = this.lights[2]?.shadow;
    this.shadeAge += delta;
    if (land && (this.shadeAge > SHADE.every || !this.lastSun.equals(this.light.position))) {
      land.needsUpdate = true;
      this.shadeAge = 0;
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
