import { BufferAttribute, MathUtils, PlaneGeometry } from "three";
import type { LevelObject, Vec3 } from "../level.types";
import type { Fixture } from "./emergency-power";
import { Batch, randomSequence } from "./geometry";

const iron = "#463c33", steel = "#706459";
const pipes = [[-2.16,.66,.135],[-1.73,.66,.082],[1.55,.46,.093],[2.7,.81,.18]] as const;

function cage(m: Batch, lamp: Fixture, roof: number) {
  const [x,y,z] = lamp.position, s = lamp.bracket ? .64 : 1;
  const at = (r:number,a:number,h:number):Vec3 => [x+r*s*Math.cos(a),y+h*s,z+r*s*Math.sin(a)];
  if (lamp.bracket) {
    const [bx,,bz] = lamp.bracket;
    m.tube(iron,lamp.bracket,[bx,y+.34,bz],.055);
    m.tube(steel,[bx,y+.34,bz],[x,y+.34,z],.05);
    m.tube(iron,[x,y+.34,z],[x,y+.15,z],.031);
  } else if (roof > y+.4) {
    m.tube(steel,[x,roof,z],[x,roof-.09,z],.17);
    m.tube(iron,[x,roof-.09,z],[x,y+.28,z],.031);
  }
  m.tube(iron,at(0,0,.35),at(0,0,.25),.074*s);
  m.tube(steel,at(0,0,.27),at(0,0,.15),.105*s,.244*s);
  m.tube(iron,at(0,0,.15),at(0,0,.116),.252*s);
  for (let i=0;i<16;i++) {
    const a = i*Math.PI/8;
    m.tube(steel,at(.205,a,-.104),at(.205,a+Math.PI/8,-.104),.009*s);
    if (i%2) continue;
    m.tube(iron,at(.217,a,.126),at(.205,a,-.114),.012*s);
    m.tube(iron,at(.205,a,-.114),at(.14,a,-.284),.012*s);
    m.tube(iron,at(.14,a,-.284),at(0,0,-.36),.011*s);
  }
}

// A single static batch for the metalwork. Bake the occlusion above the shades
// and along the pipes into the concrete instead of rendering five shadow maps.
export function hallFittings(vault: LevelObject, lamps: Fixture[]) {
  const [x,y,z] = vault.position, [w,h,d] = vault.scale, roof = y+h/2+8;
  const m = new Batch();
  for (const lamp of lamps) cage(m,lamp,roof);
  for (const [offset,drop,r] of pipes) {
    const Y = roof-drop, Z = z+offset;
    m.tube(steel,[x-w/2,Y,Z],[x+w/2,Y,Z],r);
    for (let i=-w/2+1;i<w/2;i+=4.8) {
      m.tube(iron,[x+i,Y,Z],[x+i,roof,Z],.022);
      m.tube(iron,[x+i-.07,Y,Z],[x+i+.07,Y,Z],r+.027);
    }
  }
  m.tube(iron,[x-w/2,roof-.05,z],[x+w/2,roof-.05,z],.048);
  const ceiling = new PlaneGeometry(w,d,Math.min(230,Math.ceil(w*5)),Math.min(170,Math.ceil(d*5)));
  ceiling.rotateX(Math.PI/2).translate(x,roof,z);
  const p = ceiling.attributes.position, colors = new Float32Array(p.count*3), rand = randomSequence(91);
  const overhead = lamps.filter(l=>!l.bracket);
  for (let i=0;i<p.count;i++) {
    const px=p.getX(i), pz=p.getZ(i);
    let shade=.125+rand()*.024;
    for (const { position:[lx,ly,lz] } of overhead) {
      const height=roof-ly;
      if (height<=.4 || Math.abs(px-lx)>8) continue;
      shade *= .065+.935*MathUtils.smoothstep(Math.hypot(px-lx,pz-lz)/height,.42,.73);
      for (const [offset,drop,r] of pipes) {
        const delta=Math.abs(lz+(pz-lz)*(1-drop/height)-z-offset);
        shade *= .18+.82*MathUtils.smoothstep(delta,r*.45,r+.14);
      }
    }
    colors.set([shade,shade*.91,shade*.79],i*3);
  }
  ceiling.setAttribute("color",new BufferAttribute(colors,3));
  return { ceiling, metal:m.build()! };
}
