import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, MathUtils, Mesh } from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { attribute, positionLocal, vec4 } from "three/tsl";
import type { ParkourFlow } from "../../../character-controller/parkour/flow";
import { usePlaySession } from "../play-session";

const COUNT = 32;
const HORIZON = .12;

function streak() {
  const angle = Math.random() * 2 * Math.PI;
  const x = Math.cos(angle), y = Math.sin(angle);
  // Distance from the vanishing point to the edge, in clip space.
  const edge = Math.max(Math.abs(x), Math.abs(y) / (1 - Math.sign(y) * HORIZON));
  return {
    x: x / edge, y: y / edge, age: 0,
    rate: 1.7 + Math.random() * 1.9,
    start: .22 + Math.random() * .4,
    length: .12 + Math.random() * .32,
    width: 1.05 + Math.random() * 1.25,
    light: .42 + Math.random() * .58,
  };
}

/** One screen-space draw. Each streak tapers from a transparent tail to
 * a bright ridge just before the tip. No framebuffer copy or history. */
function speedLines() {
  const lines = Array.from({ length: COUNT }, (_, i) => ({ ...streak(), age: i / COUNT }));
  const positions = new BufferAttribute(new Float32Array(COUNT * 5 * 3), 3).setUsage(DynamicDrawUsage);
  const alpha = new BufferAttribute(new Float32Array(COUNT * 5), 1).setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", positions);
  geometry.setAttribute("brightness", alpha);
  const indices = [];
  for (let i = 0; i < COUNT * 5; i += 5) {
    indices.push(i,i+1,i+2, i,i+2,i+3, i+1,i+4,i+2, i+2,i+4,i+3);
  }
  geometry.setIndex(indices);
  const material = new MeshBasicNodeMaterial({
    color: 0xf2faff, transparent: true, side: DoubleSide, forceSinglePass: true,
    depthWrite: false, depthTest: false, fog: false, toneMapped: false,
  });
  material.vertexNode = vec4(positionLocal.xy, .5, 1);
  material.opacityNode = attribute("brightness", "float");
  const mesh = new Mesh(geometry, material);
  mesh.visible = mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 1000;
  mesh.name = "Viter speed lines";

  function update(dt: number, speed: number, width: number, height: number) {
    mesh.visible = speed > .06 && width > 0 && height > 0;
    if (!mesh.visible) return;
    const scale = Math.max(.9, Math.min(width, height) / 720);
    for (let i = 0; i < COUNT; i++) {
      let line = lines[i];
      line.age += dt * line.rate * (.45 + .55 * speed);
      if (line.age >= 1) {
        const age = line.age - 1;
        lines[i] = line = streak();
        line.age = age;
      }
      const { x, y, age, start, length, light } = line;
      const tail = MathUtils.lerp(start, 1.04, age * age);
      const tip = tail + length * (.36 + age) * speed;
      const ridge = MathUtils.lerp(tail, tip, .8);
      const px = x * width, py = y * height;
      const radius = 2 * line.width * scale / Math.hypot(px, py);
      const dx = -py * radius / width, dy = px * radius / height;
      const k = i * 5;
      positions.setXY(k, x * tail, HORIZON + y * tail);
      positions.setXY(k + 1, x * ridge - dx, HORIZON + y * ridge - dy);
      positions.setXY(k + 2, x * ridge, HORIZON + y * ridge);
      positions.setXY(k + 3, x * ridge + dx, HORIZON + y * ridge + dy);
      positions.setXY(k + 4, x * tip, HORIZON + y * tip);
      alpha.setX(k + 2, light * speed * MathUtils.smoothstep(age, 0, .32));
    }
    positions.needsUpdate = alpha.needsUpdate = true;
  }
  return { mesh, update };
}

export function SprintEffects({ flow }: { flow: ParkourFlow }) {
  const camera = useThree(s => s.camera);
  const orbit = usePlaySession(s => !!s.orbit);
  const lines = useMemo(speedLines, []);
  const zoom = useRef(1);
  useLayoutEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { flow.reduceMotion = motion.matches; };
    sync();
    motion.addEventListener("change", sync);
    return () => motion.removeEventListener("change", sync);
  }, [flow]);
  useLayoutEffect(() => {
    if (orbit) return;
    zoom.current = camera.zoom;
    return () => {
      camera.zoom = zoom.current;
      camera.updateProjectionMatrix();
    };
  }, [camera, orbit]);
  useLayoutEffect(() => () => {
    lines.mesh.geometry.dispose();
    lines.mesh.material.dispose();
  }, [lines]);

  // After the pose, before the render. Inspection owns zoom while active.
  // Aiming independently controls camera.fov.
  useFrame(({ size }, dt) => {
    const { playMenu, playStatus } = usePlaySession.getState();
    if (playStatus === "loading" || orbit) {
      // Compile the zero-area triangles behind the loading screen so the
      // first sprint doesn't have to wait for a new GPU pipeline.
      lines.mesh.visible = playStatus === "loading";
      return;
    }
    const speed = flow.allowed && !flow.reduceMotion && playStatus === "ready" && !playMenu ? flow.pull : 0;
    const lens = zoom.current / (1 + .1 * speed);
    if (camera.zoom !== lens) {
      camera.zoom = lens;
      camera.updateProjectionMatrix();
    }
    lines.update(Math.min(dt, .1), speed, size.width, size.height);
  }, .5);
  return <primitive object={lines.mesh} />;
}
