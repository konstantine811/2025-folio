/// <reference types="@webgpu/types" />
import { aspect, capacity, stride, type PlotShape } from "./plot-cloud";

// Each instance expands into one antialiased point.
// Premultiplied additive light lets neighbouring samples form continuous edges.
const shader = /* wgsl */ `
struct Sprite {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) params: vec3f,
}

@vertex fn vertex(
  @builtin(vertex_index) id: u32,
  @location(0) center: vec2f,
  @location(1) params: vec3f
) -> Sprite {
  let corners = array<vec2f, 6>(
    vec2f(-1,-1), vec2f(1,-1), vec2f(-1,1),
    vec2f(-1,1), vec2f(1,-1), vec2f(1,1)
  );
  let uv = corners[id] * 2.7;
  let p = (center + uv * params.x) / vec2f(${aspect}, 1.);
  return Sprite(vec4f(p, 0., 1.), uv, params);
}

// The globe and terrain are made of opaque silver beads painted back to front.
@fragment fn bead(s: Sprite) -> @location(0) vec4f {
  let d = length(s.uv);
  let aa = min(.48, .5 * fwidth(d));
  let alpha = 1. - smoothstep(.92-aa, .92+aa, d);
  let t = length(s.uv - vec2f(-.25,.333) * (1. - d));
  let shade = 1.3 - .88 * t - .42 * t*t;
  let tint = mix(vec3f(.98,.99,1.), vec3f(.16,.5,1.), s.params.z);
  let rgb = clamp(tint * shade * s.params.y, vec3f(0.), vec3f(1.));
  return vec4f(rgb * alpha, alpha);
}

@fragment fn fragment(s: Sprite) -> @location(0) vec4f {
  let d = dot(s.uv, s.uv);
  let dist = sqrt(d);
  let aa = clamp(fwidth(dist) * .6, .16, 1.);
  let core = 1. - smoothstep(1.-aa, 1.+aa, dist);
  let blue = s.params.z;
  let halo = exp(-d * .6) * (.06 + .42 * blue);
  let alpha = min(1., (core + halo) * s.params.y);
  let rgb = mix(vec3f(.86,.89,.94), vec3f(.12,.39,1.), blue);
  return vec4f(rgb * alpha, alpha);
}`;

export async function createPlotGPU(onLost: () => void) {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "low-power" });
  if (!adapter) return;
  const device = await adapter.requestDevice();
  const canvas = document.createElement("canvas");
  try {
    const context = canvas.getContext("webgpu");
    if (!context) throw new Error("WebGPU canvas unavailable");
    const format = navigator.gpu.getPreferredCanvasFormat();
    const module = device.createShaderModule({ code: shader });
    const additive = { srcFactor: "one", dstFactor: "one" } as const;
    const over = { srcFactor: "one", dstFactor: "one-minus-src-alpha" } as const;
    const createPipeline = (entryPoint: string, blend: GPUBlendComponent) => device.createRenderPipelineAsync({
      layout: "auto",
      vertex: {
        module, entryPoint: "vertex",
        buffers: [{
          arrayStride: stride * 4, stepMode: "instance",
          attributes: [
            { shaderLocation: 0, offset: 0, format: "float32x2" },
            { shaderLocation: 1, offset: 8, format: "float32x3" },
          ],
        }],
      },
      fragment: {
        module, entryPoint,
        targets: [{ format, blend: { color: blend, alpha: blend } }],
      },
    });
    const [layers, beads] = await Promise.all([
      createPipeline("fragment", additive), createPipeline("bead", over),
    ]);
    const buffer = device.createBuffer({
      size: capacity * stride * 4,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    context.configure({ device, format, alphaMode: "premultiplied" });
    void device.lost.then(info => {
      if (info.reason !== "destroyed") onLost();
    });

    return {
      canvas,
      draw(points: Float32Array<ArrayBuffer>, count: number, shape: PlotShape) {
        device.queue.writeBuffer(buffer, 0, points, 0, count * stride);
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
          colorAttachments: [{
            view: context.getCurrentTexture().createView(),
            clearValue: [0, 0, 0, 0], loadOp: "clear", storeOp: "store",
          }],
        });
        pass.setPipeline(shape === "cube" ? layers : beads);
        pass.setVertexBuffer(0, buffer);
        pass.draw(6, count);
        pass.end();
        device.queue.submit([encoder.finish()]);
      },
      dispose() {
        canvas.remove();
        context.unconfigure();
        buffer.destroy();
        device.destroy();
      },
    };
  } catch (error) {
    device.destroy();
    throw error;
  }
}
