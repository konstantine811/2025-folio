import {
  BoxGeometry, BufferAttribute, PlaneGeometry, Vector3, type Mesh,
} from "three";
import { randomSequence } from "../geometry";
import type { LevelObject, Vec3 } from "../../level.types";

// The load-bearing core still blocks bullets and the player. Only the outer
// 16 cm of render geometry fracture. Build a dense grid only on the first hit.
export function masonry(o: LevelObject) {
  if (o.type !== "box" || o.physics !== "static") return false;
  // The greenhouse chooses its own walls. Elsewhere any upright block crumbles
  // unless Details says otherwise. Slabs and thin sheets stay whole.
  if (!o.id.startsWith("gh9-")) return o.breakable ?? standing(o);
  return o.id.startsWith("gh9-bunker-") && o.gridTexture !== false
    && (o.greenhouse === "pillar" || (!o.greenhouse && o.scale[1] >= 4));
}
const standing = ({scale:[w,h,d]}: LevelObject) => h >= .8 && Math.min(w,d) >= .1;

export function panelGeometry([w,h,d]: Vec3, detailed: boolean) {
  const divisions = (size: number) => detailed ? Math.min(500,Math.ceil(size/.055)) : 1;
  const surface = d === 0
    ? new PlaneGeometry(1,1,divisions(w),divisions(h))
    : new BoxGeometry(1,1,1,divisions(w),divisions(h),divisions(d));
  surface.setAttribute("spall",new BufferAttribute(new Float32Array(surface.attributes.position.count*2),2));
  return surface;
}

// Rebuild only the normals touched by the cut. Each changed vertex affects
// its one-ring neighbours, whose normals also need the next row of triangles.
function refreshPatch(geometry: BoxGeometry | PlaneGeometry, start: number, cols: number, rows: number,
  left: number, right: number, top: number, bottom: number) {
  const {position,normal,spall} = geometry.attributes;
  const index = geometry.index!;
  const stride = cols+1;
  const base = index.getX(start);
  const x0=Math.max(0,left-1), x1=Math.min(cols,right+1);
  const y0=Math.max(0,top-1), y1=Math.min(rows,bottom+1);
  for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++)
    normal.setXYZ(base+y*stride+x,0,0,0);

  const a=new Vector3(), b=new Vector3(), c=new Vector3(), n=new Vector3();
  for(let y=Math.max(0,y0-1);y<=Math.min(y1,rows-1);y++) {
    const end=start+(y*cols+Math.min(x1+1,cols))*6;
    for(let t=start+(y*cols+Math.max(0,x0-1))*6;t<end;t+=3) {
      a.fromBufferAttribute(position,index.getX(t));
      b.fromBufferAttribute(position,index.getX(t+1));
      c.fromBufferAttribute(position,index.getX(t+2));
      c.sub(b).cross(a.sub(b));
      for(let j=t;j<t+3;j++) {
        const i=index.getX(j);
        const col=(i-base)%stride, row=Math.floor((i-base)/stride);
        if(col<x0 || col>x1 || row<y0 || row>y1) continue;
        n.fromBufferAttribute(normal,i).add(c);
        normal.setXYZ(i,n.x,n.y,n.z);
      }
    }
  }
  for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) {
    const i=base+y*stride+x;
    n.fromBufferAttribute(normal,i).normalize();
    normal.setXYZ(i,n.x,n.y,n.z);
  }
  // A single contiguous upload per attribute instead of a write per row.
  for(const attr of [position,normal,spall]) {
    if (attr instanceof BufferAttribute) attr.addUpdateRange((base+y0*stride+x0)*attr.itemSize,((y1-y0)*stride+x1-x0+1)*attr.itemSize);
    attr.needsUpdate=true;
  }
}

export class Fracture {
  readonly geometry;
  private readonly original;
  private readonly depth;
  private readonly grain;
  private readonly random = randomSequence(418);
  constructor(readonly size: Vec3) {
    this.geometry = panelGeometry(size,true);
    this.original = this.geometry.attributes.position.clone();
    this.depth = new Float32Array(this.original.count);
    this.grain = Float32Array.from({length:this.original.count}, randomSequence(902));
  }

  strike(p: Vector3, axis: "x"|"z", sign: number) {
    const [,h] = this.size;
    const {position,spall} = this.geometry.attributes;
    const u = axis === "x" ? 2 : 0;
    const v = axis === "x" ? 0 : 2;
    const scale = this.size[u], thickness = this.size[v];
    const offset = p.getComponent(u)*scale;
    // BoxGeometry groups are +X, -X, +Y, -Y, +Z, -Z. Each side
    // and the standalone plane use the same row-major grid.
    const g=this.geometry;
    const side=(axis==="x" ? 0 : 4)+(sign<0 ? 1 : 0);
    const start=g.groups[side]?.start ?? 0;
    const base=g.index!.getX(start);
    const cols=axis==="x" && g instanceof BoxGeometry ? g.parameters.depthSegments : g.parameters.widthSegments;
    const rows=g.parameters.heightSegments;
    const cx=(.5+p.getComponent(u)*sign*(axis==="x" ? -1 : 1))*cols;
    const cy=(.5-p.y)*rows;
    const area=(radius:number) => ({
      left:Math.max(0,Math.floor(cx-radius*cols/scale)),
      right:Math.min(cols,Math.ceil(cx+radius*cols/scale)),
      top:Math.max(0,Math.floor(cy-radius*rows/h)),
      bottom:Math.min(rows,Math.ceil(cy+radius*rows/h)),
    });
    const face = thickness ? sign*.5 : 0;
    const limit = Math.min(.16,(thickness || 1)*.34);
    let prior = 0;
    // Use original face coordinates even after the first layer is gone.
    const distance = (i:number) => {
      const x = this.original.getComponent(i,u)*scale-offset;
      const y = (this.original.getY(i)-p.y)*h;
      return x*x + y*y;
    };
    const probe=area(Math.sqrt(.014));
    for(let y=probe.top;y<=probe.bottom;y++) for(let x=probe.left;x<=probe.right;x++) {
      const i=base+y*(cols+1)+x;
      if (distance(i)<.014) prior=Math.max(prior,this.depth[i]);
    }
    const radius = .145 + this.random()*.085 + prior*1.85;
    const radius2 = radius*radius;
    // The same stone resists every round. A fixed grain field leaves ridges
    // in a deep scar instead of sanding the bottom flat after a long burst.
    const {left,right,top,bottom}=area(radius);
    let changed=false;
    for(let y=top;y<=bottom;y++) for(let x=left;x<=right;x++) {
      const i=base+y*(cols+1)+x;
      const r2=distance(i);
      if (r2>radius2) continue;
      // Keep hard edges shared by adjacent faces watertight.
      const along = this.original.getComponent(i,u);
      if(Math.abs(along)===.5 || Math.abs(this.original.getY(i))===.5) continue;
      const grain = this.grain[i];
      const seam = Math.sin(this.original.getY(i)*h*31 + Math.sin(offset*7) + along*scale*11);
      const falloff = 1 - Math.sqrt(r2/radius2);
      if (falloff < grain*.33 + seam*.106) continue;
      const rock = this.random();
      const cut = Math.min(limit*(.6+.4*grain),this.depth[i]+(.024+.092*falloff)*(.46+rock*.72));
      if(cut<=this.depth[i]) continue;
      changed=true;
      this.depth[i]=cut;
      position.setComponent(i,v,face-sign*cut/(thickness || 1));
      // Lateral movement breaks up the grid at the edge of exposed aggregate.
      position.setComponent(i,u,along+(rock-.5)*.032/scale);
      position.setY(i,this.original.getY(i)+(this.random()-.5)*.03/h);
      spall.setXY(i,Math.min(1,cut*38),(.32+.68*rock)*Math.max(.085,1-1.12*cut/limit));
    }
    if(changed) refreshPatch(g,start,cols,rows,left,right,top,bottom);
    return { radius, prior };
  }
}

type Face = { mesh: Mesh; size: Vec3; hit(p:Vector3,axis:"x"|"z",sign:number):void };
export class MasonryField {
  readonly faces = new Set<Face>();
  onDebris?: (point:Vector3, normal:Vector3) => void;
  shoot(point:Vector3,normal:Vector3) {
    if (Math.abs(normal.y)>.05) return false;
    for(const {mesh,size,hit} of this.faces) {
      const p = mesh.worldToLocal(point.clone());
      const n = normal.clone().transformDirection(mesh.matrixWorld.clone().invert());
      const axis = Math.abs(n.z) > Math.abs(n.x) ? "z" : "x";
      const sign = Math.sign(n[axis]);
      const span = axis==="z" ? size[2] : size[0];
      if (!span && (axis!=="z" || sign<0)) continue;
      if(Math.abs(p.y)>.5001 || Math.abs(axis==="z" ? p.x : p.z)>.5001 ||
          Math.abs(p[axis]*(span||1)-sign*span/2)>.018) continue;
      hit(p,axis,sign);
      this.onDebris?.(point,normal);
      return true;
    }
    return false;
  }
}
