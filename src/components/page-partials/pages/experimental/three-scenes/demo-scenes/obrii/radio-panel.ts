import { BufferGeometry, Float32BufferAttribute, ShaderMaterial, type Texture } from "three";

// Coordinates are in pixels on the 880×460 faceplate, depth in millimetres.
// The receiver and all its moving instruments use one indexed mesh.
type Point = [x: number, y: number, z: number];
type Tile = [x: number, y: number, width: number, height: number];
const enamel: Tile = [496,484,102,136], vents: Tile = [4,480,470,148];
const rubber: Tile = [620,484,100,136], steel: Tile = [742,484,100,136], grip: Tile = [861,484,24,136];

function bevel(x: number, y: number, w: number, h: number, r: number, z: number): Point[] {
  return [[x+r,y,z],[x+w-r,y,z],[x+w,y+r,z],[x+w,y+h-r,z],
    [x+w-r,y+h,z],[x+r,y+h,z],[x,y+h-r,z],[x,y+r,z]];
}

function rim(x: number, y: number, r: number, z: number, n: number): Point[] {
  return Array.from({ length: n }, (_,i) => {
    const a = (i/n - .25) * Math.PI * 2;
    return [x + r*Math.cos(a), y + r*Math.sin(a), z];
  });
}

export function receiverGeometry() {
  const positions: number[] = [], uv: number[] = [], tint: number[] = [], indices: number[] = [];
  function vertex([x,y,z]: Point, u: number, v: number, shade: number) {
    positions.push((x-440)*.00094,(230-y)*.00094,z*.001);
    uv.push(u/1024,1-v/640);
    tint.push(shade);
  }
  function cap(points: Point[], dx=0, dy=0, scale=1) {
    const start = tint.length;
    for(const [i,p] of points.entries()) {
      vertex(p,p[0]*scale+dx,p[1]*scale+dy,1);
      if(i>1) indices.push(start,start+i,start+i-1);
    }
  }
  function edge(a: Point[], b: Point[], tile: Tile, light=1, vented=false) {
    for (let i=0;i<a.length;i++) {
      const j=(i+1)%a.length, start=tint.length;
      const isVent = vented && !(i%2);
      const [x,y,w,h] = isVent ? vents : tile;
      const tx=a[j][0]-a[i][0], ty=a[j][1]-a[i][1];
      const shade = light*(.7+(.37*tx-.15*ty)/Math.hypot(tx,ty));
      vertex(a[i],x,y,shade); vertex(a[j],x+w,y,shade);
      vertex(b[j],x+w,y+h,shade); vertex(b[i],x,y+h,shade);
      indices.push(start,start+2,start+1,start,start+3,start+2);
    }
  }

  const back=bevel(8,8,864,444,17,-96), seal=bevel(4,4,872,452,17,-57);
  const body=bevel(-10,-10,900,480,21,-46), nose=bevel(-10,-10,900,480,21,68);
  const face=bevel(0,0,880,460,15,83);
  edge(back,seal,rubber); edge(seal,body,steel); edge(body,nose,enamel,.93,true);
  edge(nose,face,enamel,1.08); cap(face);

  // Pressed speaker surround and the raised lip around the tuning glass.
  const surround=rim(196,199,151,99,32), cone=rim(196,199,142,92,32);
  edge(rim(196,199,155,82,32),surround,steel);
  edge(surround,cone,rubber); cap(cone);
  const frame=bevel(394,50,442,153,8,101), glass=bevel(401,57,428,137,4,92);
  edge(bevel(390,46,450,161,10,82),frame,rubber); edge(frame,glass,steel,.7); cap(glass);

  function knob(x: number, y: number, r: number, z: number, tileY: number, large=false) {
    const n=large ? 28 : 16;
    const hub=rim(x,y,r,95,n), end=rim(x,y,r,z-5,n), top=rim(x,y,r-4,z,n);
    edge(rim(x,y,r+3,82,n),hub,rubber);
    edge(hub,end,grip,1.45); edge(end,top,steel,1.22);
    const scale=(large ? 69 : 46)/(r-4);
    cap(top,952-x*scale,tileY-y*scale,scale);
  }
  knob(449,285,32,123,217);
  knob(545,285,32,123,332);
  knob(736,311,68,144,79,true);
  for(let i=0;i<5;i++) {
    const x=402+47*i;
    const key=bevel(x,360,43,43,3,i===0?105:112);
    edge(bevel(x-1,359,45,45,3,82),key,i===0?rubber:enamel,.88);
    cap(key);
  }
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new Float32BufferAttribute(positions,3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv,2));
  geometry.setAttribute("shade", new Float32BufferAttribute(tint,1));
  return geometry;
}

export function receiverMaterial(atlas: Texture) {
  return new ShaderMaterial({
    uniforms: { atlas: { value: atlas }, power: { value: 0 }, tuning: { value: 0 }, level: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float shade;
      varying vec2 panel;
      varying float light;
      uniform float tuning;
      void main() {
        panel = vec2(uv.x, 1.-uv.y)*vec2(1024.,640.);
        // Rotate only the printed cap inside the stationary knurled rim.
        if (panel.x > 881. && panel.y < 155.) {
          float a = 2.2 - tuning * 3.4;
          vec2 centre = vec2(952.,79.);
          panel = centre + mat2(cos(a),sin(a),-sin(a),cos(a)) * (panel-centre);
        }
        light = shade;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 panel;
      varying float light;
      uniform sampler2D atlas;
      uniform float tuning, power, level;
      void main() {
        vec2 p = panel;
        vec3 color = texture2D(atlas, vec2(p.x/1024.,1.-p.y/640.)).rgb * light;
        if (p.x >= 401. && p.x <= 829. && p.y >= 57. && p.y <= 194.) {
          color *= .37 + 1.04*power;
          if (p.y < 156.) {
            float needle = abs(p.x - mix(445.,684.4,tuning));
            color *= .58 + .42*smoothstep(2.,7.,needle);
            color = mix(color,vec3(.65+.35*power,.043,.008),1.-smoothstep(1.6,2.8,needle));
          } else if (p.x >= 488. && p.x < 748. && p.y > 168. && p.y < 183.) {
            float tick = (p.x-488.)*.1;
            vec3 led = tick < 21. ? vec3(1.,.62,.14) : vec3(1.,.09,.022);
            color += led * step(fract(tick),.7) * step(floor(tick)+.5,level*26.) * power;
          }
        }
        if (abs(p.x-620.) < 25. && p.y > 224. && p.y < 331.) {
          bool fm = p.y > 277.;
          float d = distance(p,vec2(620.,fm ? 305. : 250.));
          vec3 hue = fm ? vec3(.18,.89,.63) * smoothstep(.95,1.,tuning) : vec3(1.,.24,.035);
          color += hue * power * (1.-smoothstep(6.,9.,d) + .22*(1.-smoothstep(0.,24.,d)));
        }
        gl_FragColor = vec4(color,1.);
        #include <colorspace_fragment>
      }
    `,
  });
}
