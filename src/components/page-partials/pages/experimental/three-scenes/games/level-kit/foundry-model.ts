import {
  AdditiveBlending, CanvasTexture, DoubleSide, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { positionLocal, sin, time, uv, vec3 } from "three/tsl";

export const FOUNDRY_URL = "/3d-models/foundry/foundry.glb";

// A single batched surface for both banners. The top seam stays pinned.
// Phase follows the vertices down each fold, including the torn hem.
export function banners(mounted: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#861714";
  g.fillRect(0, 0, 256, 512);
  g.strokeStyle = "#f3d5a0";
  g.lineWidth = 6;
  g.beginPath();
  g.arc(128, 208, 67, 0, Math.PI * 2);
  g.moveTo(128, 40);
  g.lineTo(128, 394);
  g.stroke();
  for (let i = 0; i < 256; i++) {
    g.fillStyle = "rgba(12,0,8," + (0.2 + 0.16 * Math.sin(i * 0.147) + 0.05 * Math.cos(i * 0.28)) + ")";
    g.fillRect(i, 0, 1, 512);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const mat = new MeshStandardNodeMaterial({ map, roughness: 1, side: DoubleSide });
  const loose = uv().y.oneMinus();
  const phase = loose.mul(6).add(positionLocal.x.mul(1.65)).sub(time.mul(2.45));
  const ripple = sin(phase).mul(0.23).add(sin(phase.mul(2.63).add(time.mul(2))).mul(0.066));
  mat.positionNode = positionLocal.add(vec3(sin(phase.mul(0.7)).mul(0.19), ripple.mul(0.3), ripple).mul(loose));
  const panels = (mounted ? [-1, 1] : [0]).map(side => {
    const cloth = new PlaneGeometry(2.15, 4.47, 32, 16);
    const p = cloth.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), f = 1 - cloth.attributes.uv.getY(i);
      const tear = f ** 9 * (Math.abs(x) * 0.55 + Math.abs(Math.sin(i * 51.7)) * 0.41);
      const down = f * 4.47 - tear;
      p.setXYZ(i, x, -down, Math.sin(x * 17) * 0.055 + down * (mounted ? 0.56 : 0.045));
    }
    cloth.computeVertexNormals();
    if (mounted) cloth.rotateY(side * 0.475).translate(side * 8.77, 5.61, -5.76);
    else cloth.translate(0, 4.47, 0);
    return cloth;
  });
  const mesh = new Mesh(mergeGeometries(panels), mat);
  for (const p of panels) p.dispose();
  mesh.name = "Banners";
  return { mesh, dispose() { map.dispose(); mat.dispose(); mesh.geometry.dispose(); } };
}

// Soft spill baked into a single additive mesh. No shadow maps or point
// lights per capsule, and the glow is never considered a wall by the camera.
function spill() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d")!;
  const ramp = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  ramp.addColorStop(0, "#ff9a32b0");
  ramp.addColorStop(0.21, "#ff5c1075");
  ramp.addColorStop(1, "#ff400000");
  g.fillStyle = ramp;
  g.fillRect(0, 0, 128, 128);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const material = new MeshBasicMaterial({ map, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const planes = [new PlaneGeometry(8, 2.2).translate(0, 4.51, 0.55),
    new PlaneGeometry(11, 6).translate(0, 7.72, -20.25)];
  for (const s of [-1, 1]) {
    planes.push(new PlaneGeometry(1.7, 6).translate(s * 3.65, 2, -0.03));
    for (let i = 0; i < 7; i++) {
      const z = -2.5 - 3.52 * i;
      planes.push(new PlaneGeometry(3.7, 5).rotateX(-Math.PI / 2).translate(s * 2.83, 0.15, z));
      planes.push(new PlaneGeometry(4.4, 5).rotateY(-s * 1.15).translate(s * 3.19, 2, z));
    }
  }
  const mesh = new Mesh(mergeGeometries(planes), material);
  for (const p of planes) p.dispose();
  mesh.name = "AmberSpill";
  mesh.userData.camExcludeCollision = true;
  mesh.raycast = () => {};
  return { mesh, dispose() { mesh.geometry.dispose(); material.dispose(); map.dispose(); } };
}

export function buildFoundry(source: Group, flags: boolean) {
  const model = source.clone();
  const owned: MeshStandardMaterial[] = [];
  const shell = model.getObjectByName("Citadel") as Mesh;
  shell.castShadow = shell.receiveShadow = true;
  const lit = (name: string, intensity: number) => {
    const mesh = model.getObjectByName(name) as Mesh;
    const material = (mesh.material as MeshStandardMaterial).clone();
    mesh.material = material;
    material.emissiveIntensity = intensity;
    owned.push(material);
    return material;
  };
  const ring = lit("Pulse", 3);
  const glass = lit("Glass", 1.15);
  glass.depthWrite = false;
  const amber = lit("Amber", 2.5), eye = lit("Eye", 7);
  const central = new Group();
  central.add(model.getObjectByName("Mother")!, model.getObjectByName("Eye")!);
  model.add(central);
  const glow = spill(), cloth = flags ? banners(true) : null;
  model.add(glow.mesh);
  if (cloth) model.add(cloth.mesh);
  const origin = new Vector3();
  let clock = 0, power = 1;
  return {
    model,
    update(dt: number, pulse: number, camera: Vector3, offline = false) {
      clock += dt;
      power = offline ? Math.max(0, power - dt*1.2) : 1;
      central.position.y = .19 * Math.sin(clock * 1.5) * power - (1-power)**2 * 3.5;
      ring.emissiveIntensity = (2.4 + .55 * Math.sin(clock * 2.4) + pulse * 8) * power;
      glass.emissiveIntensity = 1.15 * power;
      amber.emissiveIntensity = 2.5 * power;
      eye.emissiveIntensity = 7 * power;
      glow.mesh.material.opacity = (.53 + pulse * .17) * power;
      const distance = model.getWorldPosition(origin).distanceToSquared(camera);
      glow.mesh.visible = distance < 80 ** 2;
      if (cloth) cloth.mesh.visible = distance < 120 ** 2;
    },
    dispose() {
      cloth?.dispose();
      glow.dispose();
      for (const m of owned) m.dispose();
    },
  };
}
