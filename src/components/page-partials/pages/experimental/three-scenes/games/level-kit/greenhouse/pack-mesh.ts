import {
  CircleGeometry, Color, DynamicDrawUsage, Frustum, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, MathUtils, Matrix4, MeshBasicMaterial, Object3D, Sphere, Vector3,
  type AnimationClip, type BufferGeometry, type Camera, type MeshStandardMaterial, type SkinnedMesh, type Vector3Like,
} from "three";
import { attribute } from "three/tsl";
import { bakePoses, PackMaterial, poses } from "./pack-poses";
import { PACK_LIMIT, SWIPE, type Runner } from "./pursuit";
import { railFloor } from "./terrain";

const tints = ["#bad29f","#c68365","#ccccbf","#8eaaa3","#cead77"].map(s => new Color(s));
const { smoothstep } = MathUtils;

// Ease through the edge of the camera corridor. A body beyond the pilot
// always stays solid, even if its feet are right beside the crosshair.
function opacity(eye: Vector3, pilot: Vector3Like, feet: Vector3) {
  const dx = eye.x-pilot.x, dz = eye.z-pilot.z;
  const x = feet.x-pilot.x, z = feet.z-pilot.z;
  const length = Math.max(.1, Math.hypot(dx,dz)), along = (x*dx+z*dz)/length;
  if (along<=0 || along>=length+.65) return 1;
  const across = Math.abs(x*dz-z*dx)/length;
  const above = pilot.y + (eye.y-pilot.y)*along/length - feet.y;
  return 1 - .85*smoothstep(along,0,.55)*(1-smoothstep(along,length,length+.65))
    *(1-smoothstep(across,.56,1.32))*(1-smoothstep(above,2.05,2.65));
}

type Clip = typeof poses.sprint;

function sample(out: InstancedBufferAttribute, i: number, clip: Clip, phase: number, weight: number) {
  const frame = phase*(clip === poses.claw ? clip.count-1 : clip.count);
  const k = Math.floor(frame);
  out.setXYZW(i,clip.first+k,clip.first+(k+1)%clip.count,frame-k,weight);
}

function pose(r: Runner, a: InstancedBufferAttribute, b: InstancedBufferAttribute, i: number, alpha: number) {
  const idle = (r.age/3.2 + r.id*.37)%1;
  let first = r.gait < 1 ? poses.idle : poses.walk;
  let second = r.gait < 1 ? poses.walk : poses.sprint;
  let blend = r.gait < 1 ? r.gait : r.gait-1;
  let next = r.phase;
  if (r.crouch) {
    first = poses.sprint;
    second = poses.crawl;
    blend = r.crouch;
  } else if (r.swing) {
    first = r.gait < .5 ? poses.idle : r.gait < 1.5 ? poses.walk : poses.sprint;
    second = poses.claw;
    next = r.swing/SWIPE;
    blend = smoothstep(Math.min(r.swing,SWIPE-r.swing),0,.125);
  }
  if (blend===1) {
    sample(a,i,second,next,alpha);
    b.setW(i,0);
  } else {
    sample(a,i,first,first===poses.idle ? idle : r.phase,alpha);
    sample(b,i,second,next,blend);
  }
}

export function packMesh(scene: Object3D, clips: AnimationClip[]) {
  const group = new Group();
  group.name = "Greenhouse · pursuit";
  group.userData.camExcludeCollision = true;
  const skin = scene.getObjectByProperty("isSkinnedMesh",true) as SkinnedMesh<BufferGeometry,MeshStandardMaterial>;
  const atlas = bakePoses(scene,clips);
  const batch = (geometry: InstancedBufferGeometry, mat: PackMaterial | MeshBasicMaterial) => {
    // Three r177 fixes the size of the matrix uniform on first draw.
    // Keep mesh.count at capacity and vary only geometry.instanceCount.
    const mesh = new InstancedMesh(geometry,mat,PACK_LIMIT);
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    geometry.instanceCount = 0;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  };
  function actors(transparent: boolean) {
    const material = new PackMaterial(atlas);
    material.map = skin.material.map;
    material.roughness = .86;
    material.emissiveMap = skin.material.emissiveMap;
    material.emissive.set("#ff6125");
    material.emissiveIntensity = 9;
    if (transparent) {
      material.transparent = true;
      material.depthWrite = false;
      material.opacityNode = attribute("poseA","vec4").w;
    }
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(skin.geometry.index);
    for (const key of ["position","normal","uv"]) geometry.setAttribute(key,skin.geometry.attributes[key]);
    const a = new InstancedBufferAttribute(new Float32Array(PACK_LIMIT*4),4).setUsage(DynamicDrawUsage);
    const b = new InstancedBufferAttribute(new Float32Array(PACK_LIMIT*4),4).setUsage(DynamicDrawUsage);
    const tunnel = new InstancedBufferAttribute(new Float32Array(PACK_LIMIT*2),2).setUsage(DynamicDrawUsage);
    geometry.setAttribute("poseA",a);
    geometry.setAttribute("poseB",b);
    geometry.setAttribute("tunnel",tunnel);
    const mesh = batch(geometry,material);
    mesh.setColorAt(0,tints[0]);
    mesh.instanceColor!.setUsage(DynamicDrawUsage);
    return { mesh,a,b,tunnel };
  }
  const solid = actors(false), foreground = actors(true);
  const shade = new MeshBasicMaterial({color:"#141a17",transparent:true,opacity:.43,depthWrite:false});
  const circle = new CircleGeometry(1,10).rotateX(-Math.PI/2);
  const disc = new InstancedBufferGeometry();
  disc.setIndex(circle.index);
  disc.setAttribute("position",circle.attributes.position);
  disc.setAttribute("normal",circle.attributes.normal);
  const shadow = batch(disc,shade);
  const all = [solid.mesh,foreground.mesh,shadow];
  const object = new Object3D(), projection = new Matrix4(), frustum = new Frustum();
  const sphere = new Sphere(new Vector3(),1.85);
  let firstDraw = true;

  function draw(camera: Camera, pack: Runner[], pilot?: Vector3Like) {
    for (const mesh of all) mesh.geometry.instanceCount = 0;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem);
    for (const r of pack) {
      if (!r.active) continue;
      sphere.center.copy(r.position).y += 1;
      if (!frustum.intersectsSphere(sphere)) continue;
      const alpha = pilot ? opacity(camera.position,pilot,r.position) : 1;
      const {mesh,a,b,tunnel} = alpha<1 ? foreground : solid;
      const i = mesh.geometry.instanceCount++;
      pose(r,a,b,i,alpha);
      if (Number.isFinite(r.passage)) tunnel.setXY(i,r.passage,r.size);
      else tunnel.setXY(i,2,0);
      const fall = Math.min(1,r.fall/.46);
      const k = r.size*Math.min(1,r.ground === undefined ? r.age*5 : 1,Math.max(0,(4-r.fall)*2));
      const recoil = .23*Math.sin(Math.PI*r.recoil/.16);
      object.position.copy(r.position);
      object.position.y += (.25*fall-.08*Math.sin(fall*Math.PI))*k;
      object.scale.setScalar(k);
      object.rotation.set(-recoil - 1.72*fall,r.yaw, (r.id%2 ? .52 : -.52)*fall,"YXZ");
      object.updateMatrix();
      mesh.setColorAt(i,tints[r.id%tints.length]);
      mesh.setMatrixAt(i,object.matrix);

      if (r.passage<=0) continue;
      const off = Math.abs(r.side);
      object.position.y = (r.ground ?? railFloor(off)) + .046;
      if (off>2.3 && off<4.8) {
        object.rotation.set(-.41*Math.sign(r.side),0,0);
      } else object.rotation.set(0,0,0);
      const radius = k*smoothstep(r.passage,0,.7);
      object.scale.set(.59*radius,1,.79*radius);
      object.updateMatrix();
      shadow.setMatrixAt(shadow.geometry.instanceCount++,object.matrix);
    }
    for (const mesh of all) {
      // Three builds the pipeline even for an empty draw. Prepare the
      // transparent pass here, before an attacker first crosses the camera.
      mesh.visible = firstDraw || mesh.geometry.instanceCount > 0;
      if (!mesh.geometry.instanceCount) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
        mesh.geometry.attributes.poseA.needsUpdate = true;
        mesh.geometry.attributes.poseB.needsUpdate = true;
        mesh.geometry.attributes.tunnel.needsUpdate = true;
      }
    }
    firstDraw = false;
  }

  return { group, draw, dispose() {
    for (const mesh of all) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }
    atlas.dispose();
  } };
}
