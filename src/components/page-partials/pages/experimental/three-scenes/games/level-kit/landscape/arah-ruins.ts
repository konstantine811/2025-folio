import { BufferGeometry, Float32BufferAttribute, Matrix4, ShapeUtils, Vector2, Vector3 } from "three";

type Point = [number, number];
const iron = 0x857773, oxide = 0xc49374, chalk = 0xffe0b7, graphite = 0x565459;

// Profiles run counter-clockwise in local XY. The two large faces take a
// whole panel, with separate trim on the edges. Keep normals flat at folds.
export function arahRuins() {
  const positions: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [];
  const hull: number[] = [], triangles: number[] = [];
  const frame = new Matrix4(), local = new Matrix4(), point = new Vector3();
  let seed = 428;
  const rand = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;

  function vertex(x:number, y:number, z:number, u:number, v:number, tile:number, tint:number, ao:number) {
    point.set(x,y,z).applyMatrix4(frame);
    positions.push(point.x, point.y, point.z);
    // Five texels of inset stop neighbouring plates leaking into the trim.
    uv.push(((tile%4) + .02 + u*.96)*.25, 1 - ((tile>>2) + .98 - v*.96)*.25);
    const sand = Math.max(0, Math.min(1, (1.8-point.y)*.6));
    colors.push(ao*((tint>>16)/255 + .13*sand), ao*(((tint>>8)&255)/255 + .045*sand),
      ao*(tint&255)/255*(1-.23*sand));
  }

  function profile(shape: Point[], z:number, depth:number, face:number, edge:number, tint:number, solid=false) {
    const n = shape.length;
    const front = z+depth/2, back = z-depth/2;
    const minX = Math.min(...shape.map(p=>p[0])), maxX = Math.max(...shape.map(p=>p[0]));
    const minY = Math.min(...shape.map(p=>p[1])), maxY = Math.max(...shape.map(p=>p[1]));
    const base = positions.length/3;
    const cap = ShapeUtils.triangulateShape(shape.map(([x,y]) => new Vector2(x,y)), []);
    for (const side of [front, back]) {
      for (const [x,y] of shape) {
        const u = (x-minX)/(maxX-minX), v = (y-minY)/(maxY-minY);
        vertex(x,y,side,side===front ? u : 1-u,v,face,tint,.72+.28*v);
      }
    }
    for (const [a,b,c] of cap) indices.push(base+a,base+b,base+c,base+n+c,base+n+b,base+n+a);
    for (let i=0;i<n;i++) {
      const [x,y] = shape[i], [a,b] = shape[(i+1)%n];
      const k = positions.length/3;
      const shade = .8 - (a-x)/Math.hypot(a-x,b-y)*.18;
      const trim = Math.hypot(a-x,b-y) < .42 ? 14 : edge;
      vertex(x,y,front,0,1,trim,tint,shade);
      vertex(x,y,back,0,0,trim,tint,shade);
      vertex(a,b,back,1,0,trim,tint,shade);
      vertex(a,b,front,1,1,trim,tint,shade);
      indices.push(k,k+1,k+2,k,k+2,k+3);
    }
    if (!solid) return;
    // Share the two rings of cap vertices instead of sending split UVs
    // and bevels to Rapier. Surface decorations never become foot traps.
    const root = hull.length/3;
    for(let j=base*3;j<(base+2*n)*3;j++) hull.push(positions[j]);
    for (const [a,b,c] of cap) triangles.push(root+a,root+b,root+c,root+n+c,root+n+b,root+n+a);
    for (let i=0;i<n;i++) {
      const a = root+i, b = root+(i+1)%n;
      triangles.push(a,a+n,b+n,a,b+n,b);
    }
  }

  function slab(x:number,y:number,z:number,w:number,h:number,d:number,face:number,tint:number,edge=14,solid=false) {
    const l=x-w/2, r=x+w/2, b=y-h/2, t=y+h/2;
    profile([[l,b],[r,b],[r,t],[l,t]],z,d,face,edge,tint,solid);
  }
  function brace(x:number,y:number,z:number,dx:number,dy:number,w:number,d:number,tint:number) {
    const scale=w*.5/Math.hypot(dx,dy), u=dy*scale, v=-dx*scale;
    profile([[x-u,y-v],[x+u,y+v],[x+u+dx,y+v+dy],[x-u+dx,y-v+dy]],z,d,14,14,tint);
  }

  // Power cables hang from fractured edges. A short line of shallow ribs
  // casts a readable silhouette without simulating ropes in the browser.
  function cable(x:number,y:number,z:number,span:number,drop:number,sag:number) {
    let last = 0;
    for(let j=1;j<=7;j++) {
      const t=j/7, next = -drop*t-4*sag*t*(1-t);
      brace(x+span*(j-1)/7,y+last,z,span/7,next-last,.069,.077,graphite);
      last = next;
    }
  }

  function ring(x:number,z:number,r:number,yaw:number,tilt:number,missing:number[]) {
    const step = Math.PI/24, slope = Math.tan(step/2), w = r*slope;
    const base = new Matrix4().makeRotationY(yaw)
      .multiply(local.makeRotationX(tilt)).setPosition(x,-1.4,z);
    for(let i=-12;i<=12;i++) {
      if (missing.includes(i)) continue;
      const a=i*step;
      frame.copy(base).multiply(local.makeRotationZ(a).setPosition(-r*Math.sin(a),r*Math.cos(a),0));
      const broken = missing.includes(i-1) || missing.includes(i+1);
      const exposed = broken || i===-7 || i===9;
      // A continuous dark spine, interlocking armour and twin guide rails.
      const inner = w-.68*slope, outer = w+.82*slope;
      profile([[-inner,-.68],[inner,-.68],[outer,.82],[-outer,.82]],0,1.94,4,5,iron,true);
      if (!exposed) {
        const b=inner-.045, t=outer-.05, h=1.11+rand()*.23;
        profile([[-b,-.31],[b*.83,-.31],[b,-.06],[t,h-.21],[t-.21,h],
          [-t+.19,h],[-t,h-.26]],0,2.23,[0,2,13,1,3,0][(i+13)%6],i%4?12:5, i%3?chalk:oxide);
      }
      for (const s of [-1,1]) {
        slab(0,-.75,s*.76,2*inner,.26,.38,12,oxide,13);
        if(i%3===0 || exposed) brace(-inner*.86,-.58,s*1.19,w*1.36,1.56,.21,.22,iron);
      }
      if(i%3===0) {
        profile([[-.38,-1.22],[.38,-1.22],[.53,1.4],[.3,1.61],[-.55,1.61]],0,2.7,15,6,iron);
        slab(0,-1.25,0,1.15,.23,2.84,14,oxide,12);
      } else if(!exposed) {
        slab(w*.54,.37,0,.24,2.05,2.39,14,iron,13);
      }
      if (!broken) continue;
      // Bent severed beams project into the gap. Leave open air between tips.
      const dir = missing.includes(i-1) ? 1 : -1;
      // Hang loose ends vertically in the ring plane even on steep sections.
      const joint = frame.clone();
      frame.multiply(local.makeTranslation(dir*w,.01,0)).multiply(local.makeRotationZ(-a));
      cable(0,0,-.49,dir*.81,2.6,.32);
      cable(0,0,.66,dir*1.11,1.84,.25);
      frame.copy(joint);
      for (let j=0;j<5;j++) {
        const y=(rand()-.48)*1.35;
        brace(dir*(w-.22),y,-.84+j*.42,dir*(.53+rand()*1.28),rand()-.6,.12+rand()*.13,.17,j%2?oxide:iron);
      }
      for (const s of [-1,1]) brace(0,.63,s*.86,dir*(w+.65),.84,.23,.25,oxide);
    }
  }
  ring(-45,26,21,.55,-.11,[4,5]);
  ring(44,-38,13,-.67,.29,[1,2,3,4,5,6]);

  // Broken pylons share a footing and a central service trench. Offset
  // armour, collapsed shoulders and irregular crowns vary the silhouette.
  const sites = [[-28,16,8,.12],[-31,17,6,.13],[-39,19,13,-.12],[-40,21,9,-.12],
    [26,31,14,.07],[23,31,9,.09],[22,-23,6,-.27],[-18,-38,5,.31],[-14,-46,9,-.03],[33,-56,7,-.15]];
  sites.forEach(([x,z,h,lean],i) => {
    frame.makeRotationY((rand()-.5)*.72).multiply(local.makeRotationZ(lean)).setPosition(x,-.94,z);
    const lip = h*(.71+rand()*.13), trim = i%2 ? oxide : chalk;
    profile([[-1.2,0],[1.13,0],[.92,h-.56],[.42,h-.8],[.24,h-.33],[-.37,h-.61],[-.56,h],[-.96,h-.15]],
      0,2.15,4,6,iron,true);
    profile([[-2.2,0],[2.11,0],[1.58,2.25],[.88,2.75],[-1.32,2.6],[-1.99,1.85]],
      0,3.89,12,13,oxide,true);
    slab(0,2.16,0,3.64,.32,3.98,14,iron,14);
    // Broken teeth above the last intact storey.
    for(let j=0;j<5;j++) {
      brace(-.8+rand()*1.6,h-1,rand()*1.85-.92,rand()*.64-.32,.75+rand()*1.82,.09+rand()*.15,.17,iron);
    }
    for(const side of [-1,1]) {
      const top = side===1 ? h-.75 : lip;
      const count = Math.max(1,Math.round((top-2.35)/2.45));
      const height = (top-2.35)/count;
      for(let j=0;j<count;j++) {
        const l=side===1?-.25:-1.44, r=side===1?1.4:-.53;
        const y=2.37+j*height, t=y+height-.06;
        const cut=Math.min(.26,height*.18);
        const tile = side===-1 ? (j%2?4:5) : j===count-1 ? [8,10,9,11][i%4] : [0,13,2,3][j%4];
        profile([[l,y+cut],[l+cut,y],[r,y],[r,t-cut],[r-cut,t],[l,t]],0,2.76, tile, j%3?1:0,side===1?trim:iron,true);
      }
      slab(-.39,(lip+2.2)/2,side*1.39,.15,lip-2.2,.27,14,graphite);
      brace(side*1.92,1.38,0,-side*.79,h*.43,.47,2.91,trim);
    }
    slab(0,lip,0,3.1,.38,3.06,12,iron,14);
    slab(.48,lip+.27,0,1.73,.13,3.12,14,oxide);
    for(let j=0;j<3;j++) {
      const dir = (i+j)%2?1:-1, bx=dir*(2+rand()*1.58), top=1.5+rand()*1.05;
      profile([[bx-1,-.25],[bx+.83,-.25],[bx+.53,top-.4],[bx-.2,top],[bx-.68,top-.22]],
        (rand()-.5)*4,.65+rand(),j===1?3:12,14,oxide,true);
    }
  });

  // Sections of the old feeder gallery. Each end has a different break,
  // with a clear opening between the remains of the supports.
  function gallery(x:number,z:number,angle:number,width:number,height:number) {
    frame.makeRotationY(angle).setPosition(x,0,z);
    const tip = width*.43;
    profile([[0,-.8],[2.07,-.8],[1.63,height-1],[1.17,height+.65],[.4,height+.32],[0,height]],
      0,1.96,13,4,iron,true);
    profile([[.88,height-1.32],[tip-.41,height-1.32],[tip+.57,height-.8],[tip+.15,height-.5],
      [tip+.74,height-.11],[tip-.17,height+.49],[.88,height+.49]],0,1.6,12,5,chalk,true);
    slab((tip+1.15)*.5,height+.55,0,tip-.74,.22,1.77,14,oxide,12);
    brace(1.14,height-3.05,0,1.72,1.9,.4,1.58,iron);
    const edge = width-1.26;
    profile([[edge-.32,-.7],[width+.59,-.7],[width+.45,height-.47],
      [edge+.61,height-1.11],[edge,height-1.05]],0,2.09,1,13,oxide,true);
    profile([[width*.59,-.48],[width-.36,-.48],[width-.36,height-1.3],
      [width*.76,height-1.87],[width*.79,height-2.14],[width*.64,height-2.41]],
      0,1.61,2,5,iron,true);
    for (const s of [-1,1]) {
      brace(tip-.32,height+.04,.59*s,1.83,-.74+s*.3,.13,.19,iron);
      brace(edge-.72,height-1.74,s*.81,1.73,1.57,.28,.26,oxide);
      cable(tip-.24,height-.18,s*.64,edge-tip+.89,1.14,s>0 ? 2.2 : 1.27);
    }
    slab(edge+.5,height-.64,0,1.47,.33,2.25,4,iron);
  }
  gallery(-18,-38,1.11,8.98,4.48);
  gallery(22,-23,.43,10.2,4.15);
  gallery(-39,19,.25,8.1,5.77);
  gallery(26,31,-.51,9.83,6.52);

  const geometry = new BufferGeometry();
  geometry.setAttribute("position",new Float32BufferAttribute(positions,3));
  geometry.setAttribute("uv",new Float32BufferAttribute(uv,2));
  geometry.setAttribute("color",new Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return { geometry, vertices: new Float32Array(hull), indices: new Uint32Array(triangles) };
}
