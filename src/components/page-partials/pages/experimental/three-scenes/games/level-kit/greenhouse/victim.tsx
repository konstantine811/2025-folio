import { useGLTF } from "@react-three/drei";
import { useLoader } from "@react-three/fiber";
import { useMemo } from "react";
import { Box3, CanvasTexture, Color, type Group, Mesh, type MeshStandardMaterial, SRGBColorSpace, Vector3, type Object3D, type SkinnedMesh } from "three";
import { FLASHLIGHT_HEAD_RADIUS, FLASHLIGHT_LENS_Z, FLASHLIGHT_SCALE, FLASHLIGHT_URL } from "../../../character-controller/character-attachment/flashlight-model";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { obriiPilotRig } from "../components/obrii-pilot-rig";
import { bindFall, FALL_URLS, fallClips } from "../enemies/player-fall";
import { randomSequence } from "./geometry";
import { useRoomResource } from "./wall/use-room-resource";
import type { Horde } from "./horde";

// Centre the fallen worker's chest under the hands, irrespective of the
// root travel in the recorded fall. Leave the player's own rig untouched.
function fallenWorker(source: Object3D, takes: Group[]) {
  const body = clone(source);
  const clip = fallClips(source,takes)[0];
  bindFall(body,clip).sample(clip.end);
  body.scale.setScalar(obriiPilotRig.scale);
  const joint = (name:string) => body.getObjectByName("mixamorig"+name)!.getWorldPosition(new Vector3());
  const axis = joint("Head").sub(joint("Hips"));
  body.rotation.y += Math.atan2(axis.z,axis.x) + .21;
  body.updateMatrixWorld(true);
  const centre = joint("Spine2");
  const floor = new Box3().setFromObject(body,true).min.y;
  body.position.sub(new Vector3(centre.x,floor+.008,centre.z));
  const skeletons = new Set<SkinnedMesh["skeleton"]>();
  body.traverse(o=>{
    const skin = o as SkinnedMesh;
    if (skin.isSkinnedMesh) {
      skin.frustumCulled=false;
      skeletons.add(skin.skeleton);
    }
  });
  return { body, dispose() { for(const skeleton of skeletons) skeleton.dispose(); } };
}

function pool() {
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=768;
  const ctx=canvas.getContext("2d")!, random=randomSequence(2079);
  ctx.translate(384,384);
  const stain=(x:number,y:number,r:number,k:number,angle:number)=>{
    ctx.beginPath();
    ctx.ellipse(x,y,r,k,angle,0,Math.PI*2);
    ctx.fill();
  };
  const red=ctx.createRadialGradient(14,8,40,0,0,215);
  red.addColorStop(0,"#4f0004");
  red.addColorStop(.75,"#ad0711");
  red.addColorStop(1,"#660008");
  ctx.fillStyle=red;
  stain(0,0,172,114,-.24);
  for (let i=0;i<100;i++) {
    const a=random()*Math.PI*2, r=75+random()*58;
    stain(Math.cos(a)*r*1.15,Math.sin(a)*r*.81,18+random()*40,8+random()*27,a);
  }
  for(let i=0;i<460;i++) {
    const a=random()*Math.PI*2, r=125+random()**2*230, size=.8+random()**4*8;
    stain(r*Math.cos(a),r*.86*Math.sin(a),size*(1+random()*1.8),size,a);
  }
  for(let i=0;i<4;i++) stain(-173,21+i*6,130-random()*25,2+random()*2,-.25);
  // Contact shadow under the torso and bent legs.
  ctx.save();
  ctx.rotate(-.22);
  ctx.scale(1,.41);
  const shadow=ctx.createRadialGradient(-35,0,12,-35,0,153);
  shadow.addColorStop(0,"#100407f2");
  shadow.addColorStop(1,"#0c040400");
  ctx.fillStyle=shadow;
  stain(-35,0,153,153,0);
  ctx.restore();
  const map=new CanvasTexture(canvas);
  map.colorSpace=SRGBColorSpace;
  return map;
}

const torchHeight=FLASHLIGHT_HEAD_RADIUS*FLASHLIGHT_SCALE+.008;
/** The same flashlight the player carries, still on, lying along +X. */
function droppedTorch(source:Object3D) {
  const model=source.clone(true), skins:MeshStandardMaterial[]=[];
  model.traverse(o=>{
    if(!(o instanceof Mesh)) return;
    const skin=(o.material as MeshStandardMaterial).clone();
    skin.emissive=new Color("#ffedc5");
    skin.emissiveIntensity=3;
    o.material=skin;
    o.castShadow=true;
    skins.push(skin);
  });
  model.scale.setScalar(FLASHLIGHT_SCALE);
  model.rotation.y=Math.PI/2;
  return { model,dispose() { skins.forEach(m=>m.dispose()); } };
}

export function Victim({ horde }: { horde:Horde }) {
  const {scene}=useGLTF(obriiPilotRig.modelPath);
  const takes=useLoader(FBXLoader,FALL_URLS);
  const worker=useMemo(()=>fallenWorker(scene,takes),[scene,takes]);
  const stain=useMemo(pool,[]);
  const lamp=useGLTF(FLASHLIGHT_URL).scene;
  const torch=useMemo(()=>droppedTorch(lamp),[lamp]);
  useRoomResource(torch);
  useRoomResource(stain);
  useRoomResource(worker);
  const {x,y,z}=horde.victim;
  return <group position={[x,y,z]} userData={{camExcludeCollision:true}}>
    <primitive object={worker.body} dispose={null} />
    {/* A dropped inspection light catches the face even on the dim part of the ceiling cycle. */}
    <group position={[-.86,torchHeight,1.06]} rotation-y={.98}>
      <primitive object={torch.model} dispose={null} />
      {/* The model glows only at its diodes. From aside the glass has to look lit too. */}
      <mesh position-x={FLASHLIGHT_LENS_Z*FLASHLIGHT_SCALE} rotation-y={Math.PI/2}>
        <circleGeometry args={[FLASHLIGHT_HEAD_RADIUS*FLASHLIGHT_SCALE*.8,20]} />
        <meshBasicMaterial color="#ffedc5" toneMapped={false} />
      </mesh>
      <pointLight position={[.57,.36,0]} color="#ffd8ae" intensity={.79} distance={2.65} />
    </group>
    <mesh position={[0,.013,0]} rotation-x={-Math.PI/2}>
      <planeGeometry args={[5.3,5.3]} />
      <meshStandardMaterial map={stain} roughness={.28} alphaTest={.38} polygonOffset polygonOffsetFactor={-1} />
    </mesh>
  </group>;
}
