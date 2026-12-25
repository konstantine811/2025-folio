import { PointLight } from "three";
import { PointLightNode, type Node, type NodeBuilder, type WebGPURenderer } from "three/webgpu";
import { dot, float, If, vec3 } from "three/tsl";

/** three shades every pixel with every lamp in the level, even one that is off
 * or rooms away. Skip a lamp where its own cutoff already makes it black, so
 * the picture stays the same. Hiding far lamps would rebuild every material. */
class NearPointLightNode extends PointLightNode {
  static override get type() {
    return "NearPointLightNode";
  }

  override setup(builder: NodeBuilder) {
    const toLight = vec3(this.getLightVector(builder)), reach = float(this.cutoffDistanceNode);
    const color = vec3((this as unknown as { colorNode: Node }).colorNode);
    const near = reach.equal(0).or(dot(toLight, toLight).lessThan(reach.mul(reach)));
    If(near.and(dot(color, vec3(1)).greaterThan(0)), () => {
      super.setup(builder);
    });
  }
}

export function skipFarLights(renderer: WebGPURenderer) {
  const { lightNodes } = renderer.library as unknown as { lightNodes: WeakMap<object, unknown> };
  lightNodes.set(PointLight, NearPointLightNode);
}
