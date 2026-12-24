import { useMemo } from "react";
import { DoubleSide } from "three";
import type { Vec3 } from "../level.types";
import { Batch, pond, randomSequence } from "./geometry";
import { SHAFT } from "./landmarks";
import { railStart } from "./layout";

const jade = "#31585a", pale = "#a1bfa9", copper = "#bf7442";
const tau = Math.PI * 2;

function canopy(editor: boolean) {
  const mesh = new Batch();
  const vertex = (a: number, b: number): Vec3 =>
    [8 + 36*Math.cos(a)*Math.cos(b), 5 + 21*Math.sin(b), -5 + 29*Math.sin(a)*Math.cos(b)];
  // Preserve a clear view into the level in the editor. In Play the ribs
  // meet at a raised oculus above the three rows of hydroponics.
  for (let i=0; i<28; i++) {
    const a = tau*i/28, next = tau*(i+1)/28;
    const [x,h,z] = vertex(a,0);
    const outside = z < -23 || x < -28 || x > 41 || (z < -3 && x < -12);
    if (outside) {
      mesh.tube(jade,[x,-3,z],[x,h,z],.34);
      mesh.tube(copper,[x,3.7,z],[x,4.5,z],.41);
    }
    if (editor) {
      mesh.tube(pale,vertex(a,0),vertex(a+(next-a)*.72,0),.11);
      continue;
    }
    for (let k=0; k<7; k++) {
      const b = k*.20;
      mesh.tube(k === 0 || k === 6 ? jade : pale,vertex(a,b),vertex(next,b),k === 0 ? .25 : .075);
      mesh.tube(i%2 ? pale : jade,vertex(a,b),vertex(a,b+.20),i%2 ? .085 : .19);
    }
    mesh.tube(copper,vertex(a,1.40),vertex(next,1.40),.36);
    if (i%2 === 0) {
      const [x,y,z] = vertex(a,1.40);
      mesh.tube(jade,[x,y,z],[x,y-2,z],.12);
      const [nx,,nz] = vertex(next,1.40);
      mesh.tube(pale,[x,y-2,z],[nx,y-2,nz],.12);
    }
  }
  return mesh.build();
}

const onLine = (x: number, z: number, margin: number) => x > 30 && Math.abs(z - railStart[2]) < margin;

function lagoon() {
  const m = new Batch(), random = randomSequence(947);
  // Water below the walkways, with broken reflections and islands beyond the site.
  pond(m,"#386d70",0,-2.4,0,420,.35,420,SHAFT);
  for (let i=0; i<850; i++) {
    const x = random()*148-74, z = random()*120-60, length = random()*3.6+.3, width = random()*.12+.03;
    // No reflections across the lift's well.
    if (Math.abs(x-SHAFT[0]) > 6 || Math.abs(z-SHAFT[1]) > 4.5) m.box(i%4 ? "#528888" : "#86aba0", x,-2.22,z, length,.015,width);
  }
  for (let i=0; i<83; i++) {
    const a = i * 2.4, d = 68+random()*60, x = d*Math.cos(a), z = d*Math.sin(a);
    const h = (5 + random()*24) * (.6 + .6*Math.sin(a*3)**2);
    // The line to the junction leaves eastwards. Draw the same numbers either
    // way, so clearing its corridor leaves every other island where it was.
    const clear = !onLine(x,z,30), width = 10+random()*16;
    if (clear) {
      m.oval(i%3 ? "#456362" : "#3f5957",[x,-2,z],[width,h+5,12]);
      m.oval("#577760",[x,h*.72,z],[9,4.1,8.5]);
    }
    for (let j=0; j<8; j++) {
      const sx = x+random()*11-5, sz = z+random()*10-5, sw = 1.5+random(), sh = 3+random()*4;
      if (clear) m.oval(j%2 ? "#334f46" : "#487260",[sx,h*.82+1.6,sz],[sw,sh,2]);
    }
  }
  for (let i=0; i<90; i++) {
    const a = random()*tau, x = Math.cos(a)*(57+random()*10), z = Math.sin(a)*(45+random()*10);
    if (Math.abs(x)<50 && Math.abs(z)<39) continue;
    const clear = !onLine(x,z,9), mound = 1+random()*4;
    if (clear) m.oval("#44665b",[x,-2,z],[4,mound,4]);
    for (let j=0; j<5; j++) {
      const sx = x+random()*3, sz = z+random()*2, sh = 1+random()*2;
      if (clear) m.oval(j%2 ? "#557738" : "#729451",[sx,0,sz],[1,sh,1]);
    }
  }
  return m.build();
}

export function GreenhouseCanopy({ editor = false }: { editor?: boolean }) {
  const shell = useMemo(() => canopy(editor), [editor]);
  const landscape = useMemo(lagoon, []);
  return <group userData={{ camExcludeCollision: true }}>
    {landscape && <mesh geometry={landscape} raycast={() => {}} receiveShadow><meshStandardMaterial vertexColors /></mesh>}
    {shell && <mesh geometry={shell} raycast={() => {}} castShadow={!editor}>
      <meshStandardMaterial vertexColors roughness={.5} metalness={.25} />
    </mesh>}
    {!editor && <mesh position={[8,5,-5]} scale={[36,21,29]} raycast={() => {}}>
      <sphereGeometry args={[1,28,7,0,tau,.17,1.40]} />
      <meshBasicMaterial transparent opacity={.105} color="#62e2c0" side={DoubleSide} depthWrite={false} />
    </mesh>}
  </group>;
}
