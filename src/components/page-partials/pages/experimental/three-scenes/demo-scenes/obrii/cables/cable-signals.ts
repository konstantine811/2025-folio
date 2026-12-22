import {
  AdditiveBlending, BufferGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  Mesh, ShaderMaterial, Vector3, Vector4,
} from "three";
import { EXIT_LENGTH } from "../../sci-fi/character/cables/cable-socket";
import type { CableDock } from "./cable-dock";
import { CABLE_RADIUS } from "./cable-colliders";

const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");

// Expand a narrow strip towards the camera, just above the cable jacket.
// Coordinates along the strip are metres from the dock, independent of slack.
const vertexShader = /* glsl */ `
  attribute vec3 direction;
  attribute vec4 track;
  uniform float radius;
  uniform vec4 channels[8];
  varying vec4 pulses;
  varying vec3 flow;
  void main() {
    vec4 p = modelViewMatrix * vec4(position, 1.);
    vec3 eye = normalize(-p.xyz);
    vec3 across = cross(eye, mat3(modelViewMatrix) * direction);
    float span = max(length(across), .0001);
    across /= span;
    // A foreshortened tube extends further towards the camera than one radius.
    float offset = clamp(1.25 * length(direction) / span, 1.25, 3.);
    p.xyz += radius * (offset * eye + 4. * track.w * across);
    gl_Position = projectionMatrix * p;

    pulses = channels[int(track.z)];
    flow = track.xyw;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 flow;
  varying vec4 pulses;
  void main() {
    float x = abs(flow.z);
    float aa = clamp(fwidth(flow.x) * .5, .002, .012);
    float core = 1. - smoothstep(.12, .245, x);
    float line = exp(-82.*x*x);
    float bloom = exp(-4.8*x*x) * (1.-smoothstep(.76,1.,x));
    float fade = smoothstep(.06,.15,flow.x) * smoothstep(.03,.18,flow.y);
    vec3 blue = vec3(.12,.42,1.);
    vec3 ice = vec3(.72,.92,1.);
    vec3 light = vec3(0.);
    for (int i = 0; i < 4; i++) {
      float d = pulses[i] - flow.x;
      if (d < -.22 || d > 1.) continue;
      // A white leading edge, two data bands and a fading filament.
      float front = 1. - smoothstep(.015, .026 + aa, abs(d));
      float pair = 1. - smoothstep(.006, .012 + aa, min(abs(d-.084), abs(d-.135)));
      float wake = smoothstep(-.006, .02, d) * exp(-max(d,0.) * 5.);
      float flare = exp(-115.*d*d);
      light += ice * (front * core * 1.8 + line * wake * 1.28 + core * flare * .58);
      light += blue * (pair * core * 1.18 + wake * core * .84);
      light += blue * bloom * (1.12 * flare + .76 * wake);
    }
    gl_FragColor = vec4(light, fade);
  }
`;

// One shared draw during transmission, no draw between events.
export function createCableSignals(dock: CableDock, count: number) {
  const geometry = new BufferGeometry();
  const vertices = dock.leads.length * count * 2;
  function attribute(name: string, size: number) {
    const attr = new Float32BufferAttribute(vertices * size, size).setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, attr);
    return attr;
  }
  const position = attribute("position", 3);
  const direction = attribute("direction", 3);
  const track = attribute("track", 4);
  const indices = [];
  for (let i = 0; i < vertices; i += 2) {
    if (i % (2 * count) === 0) continue;
    indices.push(i-2, i-1, i, i, i-1, i+1);
  }
  geometry.setIndex(indices);
  geometry.setDrawRange(0, 0);
  // Each component holds one independent distance from the socket, or -1.
  const channels = dock.leads.map(() => new Vector4(-1, -1, -1, -1));
  let enabled = false;
  let active = false;

  function launch(preferred: number) {
    if (!enabled || reduced?.matches) return;
    let best = Infinity, cable = -1, slot = -1;
    for (let i = 0; i < channels.length; i++) {
      const lead = dock.leads[i];
      if (!lead.locked || lead.catchUp < 1 || lead.path?.length !== count) continue;
      const channel = channels[i];
      let free = -1, load = 0;
      for (let j = 0; j < 4; j++) {
        if (channel.getComponent(j) < 0) free = j;
        else load++;
      }
      // Prefer a free lead, then the nearest one to the control's own port.
      // A full rack never evicts or rewinds a pulse already in flight.
      const score = load * channels.length + Math.abs(preferred - i);
      if (free !== -1 && score < best) {
        best = score;
        cable = i;
        slot = free;
      }
    }
    if (cable === -1) return;
    channels[cable].setComponent(slot, .09);
    active = true;
  }

  function animate(delta: number) {
    const step = Math.min(delta, .065) * .53;
    active = false;
    for (let i = 0; i < channels.length; i++) {
      const { locked, catchUp, spacing } = dock.leads[i];
      const channel = channels[i];
      if (!enabled || !locked || catchUp < 1) {
        channel.setScalar(-1);
        continue;
      }
      const end = EXIT_LENGTH + (count - 2) * spacing + 1;
      for (let j = 0; j < 4; j++) {
        const distance = channel.getComponent(j);
        if (distance < 0) continue;
        const next = distance + step;
        channel.setComponent(j, next < end ? next : -1);
        if (next < end) active = true;
      }
    }
  }

  const material = new ShaderMaterial({
    vertexShader, fragmentShader, uniforms: { channels: { value: channels }, radius: { value: CABLE_RADIUS } },
    transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
  });
  material.forceSinglePass = true;
  const mesh = new Mesh(geometry, material);
  mesh.name = "Dock signals";
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.userData.camExcludeCollision = true;
  const axis = new Vector3();
  let revision = -1;

  function update(visible: boolean, delta: number) {
    enabled = visible && !reduced?.matches;
    if (active) animate(delta);
    mesh.visible = active;
    if (!visible) return;
    if (revision === dock.revision) return;
    revision = dock.revision;
    let v = 0;
    for (const [i, lead] of dock.leads.entries()) {
      const { path: points, spacing } = lead;
      if (!lead.locked || lead.catchUp < 1 || points?.length !== count) continue;
      const length = EXIT_LENGTH + (count - 2) * spacing;
      for (let j = 0; j < count; j++) {
        const p = points[j].current;
        axis.subVectors(points[Math.min(j+1, count-1)].current, points[Math.max(0, j-1)].current);
        const fromDock = j === 0 ? length : (count - 1 - j) * spacing;
        for (let side = -1; side <= 1; side += 2) {
          position.setXYZ(v,p.x,p.y,p.z);
          direction.setXYZ(v,axis.x,axis.y,axis.z);
          track.setXYZW(v++,fromDock,length-fromDock,i,side);
        }
      }
    }
    geometry.setDrawRange(0, (v / (2 * count)) * (count - 1) * 6);
    if (v > 0) position.needsUpdate = direction.needsUpdate = track.needsUpdate = true;
  }

  function socketLight(index: number) {
    if (!active) return 0;
    const channel = channels[index];
    let light = 0;
    for (let i = 0; i < 4; i++) {
      const distance = channel.getComponent(i);
      if (distance >= 0) light = Math.max(light, 1.6 - distance * 4);
    }
    return light;
  }

  return { mesh, launch, socketLight, update, dispose() { geometry.dispose(); material.dispose(); } };
}

// Port 0 is on the viewer's right. Spread even tightly packed or vertical
// menus across the rack by item order, independently of the viewport width.
function transmit(target: Element, launch: (port: number) => void) {
  const shape = target.querySelector<HTMLElement>(".terminal-plot")?.dataset.shape;
  if (shape) {
    const first = shape === "terrain" ? 5 : shape === "globe" ? 3 : 1;
    launch(first);
    launch(first + 1);
    return;
  }
  const group = target.closest("nav, .obrii-track, .deck-language");
  if (group) {
    const items = Array.from(group.querySelectorAll("a, button"));
    const index = items.indexOf(target);
    if (index >= 0) {
      launch(Math.round(7 * (1 - (index + .5) / items.length)));
      return;
    }
  }
  const rect = target.getBoundingClientRect();
  launch(Math.round(7 * (1 - (rect.left + rect.width / 2) / window.innerWidth)));
}

export function bindSignalPointer(root: HTMLElement, signals: ReturnType<typeof createCableSignals>) {
  const controller = new AbortController();
  const { signal } = controller;
  let current: Element | null = null;
  function leave() {
    current = null;
  }
  function move(event: PointerEvent) {
    if (event.pointerType === "touch" || document.pointerLockElement) return;
    const target = (event.target as Element).closest(
      "a, button, input, .obrii-intro-info dl > div, .obrii-intro h1, .obrii-byline, .obrii-intro-info p",
    );
    if (target === current) return;
    current = target;
    if (target) transmit(target, signals.launch);
  }
  // Only actual pointer movement can trigger a packet. Layout changes,
  // scrolling and moving between descendants of one control cannot retrigger it.
  root.addEventListener("pointermove", move, { signal, passive: true, capture: true });
  root.addEventListener("pointerleave", leave, { signal });
  window.addEventListener("blur", leave, { signal });
  return () => controller.abort();
}
