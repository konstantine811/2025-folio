import { DirectionalLight, Frustum, Matrix4, PointLight, Sphere, SpotLight, Vector4, type Light } from "three";
import {
  DirectionalLightNode, Lighting, LightsNode, NodeUpdateType, SpotLightNode,
  type LightingNode, type Node, type NodeBuilder, type NodeFrame, type WebGPURenderer,
} from "three/webgpu";
import { directPointLight, dot, Fn, If, int, Loop, positionView, renderGroup, transformedNormalView, uniform, uniformArray, vec3 } from "three/tsl";

/** Lamps lit and in view at once. Beyond that the farthest go dark. */
const MAX_LAMPS = 64;
// Missing from the typings of three.
type Shading = { context: { reflectedLight: Record<"directDiffuse" | "directSpecular", { toStack(): void }> } };
const pointLamp = directPointLight as unknown as (lamp: Record<"color" | "lightVector" | "cutoffDistance" | "decayExponent", Node>) => Parameters<LightsNode["setupDirectLight"]>[2];
const block = Fn as unknown as (body: () => void, type: "void") => () => void;

const isLamp = (light: Light): light is PointLight => light instanceof PointLight && !light.castShadow;

/** three writes the whole shading formula into every material once per point
 * light, 21 times in the bunker, and that costs even where a lamp is off or
 * rooms away. Here all lamps share one loop over the few that matter. The
 * light itself is the same. A lamp may come and go without a new shader. */
class NearLightsNode extends LightsNode {
  static override get type() {
    return "NearLightsNode";
  }

  private lamps: PointLight[] = [];
  // Two entries per lamp: view position with reach, then colour with decay.
  private readonly slots = Array.from({ length: 2 * MAX_LAMPS }, () => new Vector4());
  private readonly data = uniformArray(this.slots, "vec4").setGroup(renderGroup);
  private readonly count = uniform(0, "int").setGroup(renderGroup);
  private readonly frustum = new Frustum();
  private readonly view = new Matrix4();
  private readonly ball = new Sphere();

  constructor(private readonly lighting: NearLighting) {
    super();
    (this as { updateBeforeType: string }).updateBeforeType = NodeUpdateType.RENDER;
  }

  override setLights(lights: Light[]) {
    this.lamps = lights.filter(isLamp);
    // three sorts this list in place while it builds a shader, and its order is
    // part of the key of every material. Unsorted, one new object in view made
    // the whole scene compile again: a second without a frame.
    return super.setLights(lights.filter(l => !isLamp(l)).sort((a, b) => a.id - b.id));
  }

  override get hasLights() {
    return super.hasLights || this.lamps.length > 0;
  }

  /** Lamps are not in the key by id. Only the first one needs a new shader. */
  override customCacheKey() {
    return super.customCacheKey() * 2 + Number(this.lamps.length > 0);
  }

  override updateBefore({ scene, camera }: NodeFrame) {
    if (!scene || !camera) return;
    // Cameras share a compiled shader, and with it the node of whichever came
    // first. Ask for the lamps of this one, or they go stale and all go dark.
    const { lamps } = this.lighting.getNode(scene, camera) as NearLightsNode;
    const { ball, frustum, slots } = this;
    frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    let lit = lamps.filter(l => {
      ball.center.setFromMatrixPosition(l.matrixWorld);
      ball.radius = l.distance;
      return l.intensity > 0 && (!l.distance || frustum.intersectsSphere(ball));
    });
    if (lit.length > MAX_LAMPS) {
      const range = (l: PointLight) => ball.center.setFromMatrixPosition(l.matrixWorld).applyMatrix4(camera.matrixWorldInverse).length();
      lit = lit.sort((a, b) => range(a) - range(b)).slice(0, MAX_LAMPS);
    }
    lit.forEach((l, i) => {
      const { x, y, z } = ball.center.setFromMatrixPosition(l.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const { r, g, b } = l.color, k = l.intensity;
      slots[2 * i].set(x, y, z, l.distance);
      slots[2 * i + 1].set(r * k, g * k, b * k, l.decay);
    });
    this.count.value = lit.length;
  }

  override setupLights(builder: NodeBuilder, lightNodes: LightingNode[]) {
    // Worked out before any branch. Otherwise its parts are written inside the
    // sun's one, and with the sun off every wall with a normal map goes black.
    transformedNormalView.toStack();
    // Declared before the loop, so that every turn adds to the same sums.
    const { directDiffuse, directSpecular } = (builder as unknown as Shading).context.reflectedLight;
    directDiffuse.toStack();
    directSpecular.toStack();
    super.setupLights(builder, lightNodes);
    block(() => {
      Loop({ start: int(0), end: this.count, type: "int", condition: "<" }, ({ i }) => {
        const slot = int(i).mul(2);
        const place = this.data.element(slot).toVar(), glow = this.data.element(slot.add(1)).toVar();
        const toLamp = place.xyz.sub(positionView).toVar(), reach = place.w;
        If(reach.equal(0).or(dot(toLamp, toLamp).lessThan(reach.mul(reach))), () => {
          this.setupDirectLight(builder, this, pointLamp({
            color: glow.xyz, lightVector: toLamp, cutoffDistance: reach, decayExponent: glow.w,
          }));
        });
      });
    }, "void")();
  }
}

class NearLighting extends Lighting {
  override createNode(lights: Light[] = []) {
    return new NearLightsNode(this).setLights(lights);
  }
}

// The sun underground and the flashlight in the pocket: their soft shadows
// were filtered for every pixel, though they had no light to block.
function whenOn(lamp: object, shade: () => void) {
  // Once a lamp has a shadow, `colorNode` includes it. Ask for the lamp alone.
  const { baseColorNode, colorNode } = lamp as { baseColorNode: Node | null; colorNode: Node };
  If(dot(vec3(baseColorNode ?? colorNode), vec3(1)).greaterThan(0), shade);
}

class LitSunNode extends DirectionalLightNode {
  static override get type() {
    return "LitSunNode";
  }

  override setup(builder: NodeBuilder) {
    whenOn(this, () => { super.setup(builder); });
  }
}

class LitSpotLightNode extends SpotLightNode {
  static override get type() {
    return "LitSpotLightNode";
  }

  override setup(builder: NodeBuilder) {
    whenOn(this, () => { super.setup(builder); });
  }
}

/** Call before `renderer.init()`: the render lists keep the lighting they start with. */
export function lightNearby(renderer: WebGPURenderer) {
  renderer.lighting = new NearLighting();
  const { lightNodes } = renderer.library as unknown as { lightNodes: WeakMap<object, unknown> };
  lightNodes.set(DirectionalLight, LitSunNode);
  lightNodes.set(SpotLight, LitSpotLightNode);
}
