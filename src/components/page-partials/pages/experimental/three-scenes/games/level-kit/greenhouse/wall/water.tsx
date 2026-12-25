import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { InstancedMesh, Object3D } from "three";
import { usePlaySession } from "../../play-session";
import { bead, channels, drips, fallingDrop } from "./runoff";

export function Runoff() {
  const beads = useRef<InstancedMesh>(null);
  const glints = useRef<InstancedMesh>(null);
  const waves = useRef<InstancedMesh>(null);
  const temp = useMemo(() => new Object3D(), []);
  const clock = useRef(0);
  useFrame((_,dt) => {
    const water = beads.current, light = glints.current, rings = waves.current;
    if (!water || !light || !rings) return;
    const state = usePlaySession.getState();
    if (state.playStatus === "ready" && !state.playMenu) clock.current += Math.min(dt,.05);
    const t = clock.current;
    function put(mesh:InstancedMesh,i:number,x:number,y:number,z:number,w:number,h:number,d:number) {
      temp.position.set(x,y,z);
      temp.scale.set(w,h,d);
      temp.updateMatrix();
      mesh.setMatrixAt(i,temp.matrix);
    }
    channels.forEach(({width},i) => {
      const {x,y,age} = bead(i,t);
      const r = width*.78;
      const stretch = r*(2.1+Math.sin(age*Math.PI*10)*.8);
      put(water,i,x,y,.004,r,stretch,r);
      put(light,i,x+r*.3,y+stretch*.45,r+.004,r*.33,r*.72,r*.26);
    });
    drips.forEach((_,i) => {
      const {x,y,z,impact} = fallingDrop(i,t);
      const j = channels.length+i, r=impact<0 ? .012 : .0001;
      put(water,j,x,y,z,r,r*(2.5+4*(1-y/4)),r);
      put(light,j,x,y,z+r,r*.31,r*2.32,r*.38);
      for(let k=0;k<2;k++) {
        const a = (impact-k*.118)/.68;
        const radius = a>0 && a<1 ? .324*Math.sqrt(a) : .0001;
        put(rings,i*2+k,x,.003,z,radius,.008*Math.max(0,1-a),radius);
      }
      for(let k=0;k<4;k++) {
        const index=channels.length+drips.length+i*4+k;
        const phase = i*4+k*1.58;
        const size = impact>0 && impact<.22 ? .007 : .0001;
        put(water,index,x+Math.cos(phase)*impact*.5,Math.max(.002,impact*(1.08-4.905*impact)),
          z+Math.sin(phase)*impact*.48,size,size*1.4,size);
      }
    });
    for (const mesh of [water,light,rings]) mesh.instanceMatrix.needsUpdate = true;
  });
  return <>
    <instancedMesh ref={beads} args={[undefined,undefined,channels.length+drips.length*5]} frustumCulled={false}>
      <sphereGeometry args={[1,9,7]} />
      <meshStandardMaterial roughness={.09} metalness={.28} color="#758a90" transparent opacity={.63} depthWrite={false} />
    </instancedMesh>
    <instancedMesh ref={glints} args={[undefined,undefined,channels.length+drips.length]} frustumCulled={false}>
      <sphereGeometry args={[1,6,5]} />
      <meshBasicMaterial transparent opacity={.71} color="#d2edfc" depthWrite={false} />
    </instancedMesh>
    <instancedMesh ref={waves} args={[undefined,undefined,drips.length*2]} frustumCulled={false}>
      <cylinderGeometry args={[1,.94,1,40,1,true]} />
      <meshStandardMaterial color="#a9bcc2" roughness={.1} transparent opacity={.52} depthWrite={false} />
    </instancedMesh>
  </>;
}
