import { BackSide, BufferAttribute, BufferGeometry, FrontSide, Matrix4, Ray, Triangle, Vector2, Vector3, type Intersection, type Material, type Mesh } from "three";
import type { DesertField, desertLayout } from "./desert";

type Layout = ReturnType<typeof desertLayout>;
export type Detail = 1 | 2 | 4;

// Measure to the closest edge, so both tiles remain detailed at a crossing.
// A band between entering and leaving each tier prevents oscillation.
export function tileDetail(layout: Layout, local: Vector3, x: number, z: number, previous?: Detail): Detail {
  if (!layout.radius) return 1;
  const {width,depth,settings} = layout;
  const dx = Math.max(0,Math.abs(local.x-x*width)-width/2);
  const dz = Math.max(0,Math.abs(local.z-z*depth)-depth/2);
  const distance = Math.hypot(dx,dz);
  // Full detail covers the entire 24 m footprint area plus a margin.
  const near = Math.max(32,Math.min(width,depth)*.3);
  const far = Math.max(72,Math.max(width,depth)*1.1);
  const cell = 2*Math.max(width,depth)/settings.resolution;
  // Avoid undersampling dense dunes and already coarse authoring grids.
  if (distance<=near+(previous===1 ? 5 : 0) || cell*2>settings.spacing/10) return 1;
  return distance<=far+(previous===2 ? 10 : 0) || cell*4>settings.spacing/10 ? 2 : 4;
}

function interior(segments: number, step: number) {
  const count=Math.ceil((segments-2)/step);
  return Array.from({length:count+1},(_,i)=>1+Math.round(i*(segments-2)/count));
}

// Retain every perimeter vertex. Stitch the sparse inset rectangle to the
// four full-resolution sides, including odd and rectangular tile sizes.
export function renderGeometry(field: DesertField, step: Detail): BufferGeometry {
  const {geometry,cols,rows}=field;
  if (step===1 || Math.min(cols,rows)<4) return geometry;
  const xs=interior(cols,step), zs=interior(rows,step);
  const count=xs.length*zs.length+2*(cols+rows);
  const positions=new BufferAttribute(new Float32Array(count*3),3);
  const normals=new BufferAttribute(new Float32Array(count*3),3);
  const indices: number[]=[];
  const ids=new Int32Array((cols+1)*(rows+1)).fill(-1);
  const pos=geometry.attributes.position, norm=geometry.attributes.normal;
  let next=0;
  function vertex(x:number,z:number) {
    const src=z*(cols+1)+x;
    if (ids[src]!==-1) return ids[src];
    positions.setXYZ(next,pos.getX(src),pos.getY(src),pos.getZ(src));
    normals.setXYZ(next,norm.getX(src),norm.getY(src),norm.getZ(src));
    ids[src]=next;
    return next++;
  }
  for (let j=1;j<zs.length;j++) for (let i=1;i<xs.length;i++) {
    const a=vertex(xs[i-1],zs[j-1]), b=vertex(xs[i],zs[j-1]);
    const c=vertex(xs[i-1],zs[j]), d=vertex(xs[i],zs[j]);
    indices.push(a,c,b,c,d,b);
  }
  function strip(length:number, inner:number[], at:(t:number,inset:number)=>number) {
    let i=0, j=0;
    while(i<length || j<inner.length-1) {
      const outer=at(i,0), inset=at(inner[j],1);
      if (j===inner.length-1 || (i<length && i+1<=(inner[j]+inner[j+1])/2)) {
        indices.push(outer,inset,at(++i,0));
      } else {
        indices.push(outer,inset,at(inner[++j],1));
      }
    }
  }
  strip(cols,xs,vertex);
  strip(rows,zs,(z,k)=>vertex(cols-k,z));
  strip(cols,xs.slice().reverse().map(x=>cols-x),(x,k)=>vertex(cols-x,rows-k));
  strip(rows,zs.slice().reverse().map(z=>rows-z),(z,k)=>vertex(k,rows-z));
  const mesh=new BufferGeometry();
  mesh.setAttribute("position",positions);
  mesh.setAttribute("normal",normals);
  mesh.setIndex(indices);
  return mesh;
}

const inverse=new Matrix4(), local=new Ray();
const pa=new Vector3(), pb=new Vector3(), pc=new Vector3(), at=new Vector3(), bary=new Vector3();

// Editor picking, End placement, spawn rays and the follow camera must agree
// with Rapier, so rays always hit the full grid, never the LOD mesh. Walk only
// the cells under the ray, nearest first. Brute force over a 256 grid cost the
// camera collision ray about 7 ms on every Play frame.
export function terrainRaycast({geometry,cols,rows}: Pick<DesertField,"geometry"|"cols"|"rows">): Mesh["raycast"] {
  const {position,normal,uv}=geometry.attributes;
  const index=geometry.index!.array;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const {min,max}=geometry.boundingBox!;
  return function(this: Mesh, raycaster, hits) {
    const material=this.material as Material;
    if (!material || Array.isArray(material)) return;
    local.copy(raycaster.ray).applyMatrix4(inverse.copy(this.matrixWorld).invert());
    const {origin:o, direction:d}=local;
    // Slab test against the grid bounds.
    let t0=0, t1=Infinity;
    for (const axis of ["x","y","z"] as const) {
      if (Math.abs(d[axis])<1e-12) {
        if (o[axis]<min[axis] || o[axis]>max[axis]) return;
        continue;
      }
      const ta=(min[axis]-o[axis])/d[axis], tb=(max[axis]-o[axis])/d[axis];
      t0=Math.max(t0,Math.min(ta,tb));
      t1=Math.min(t1,Math.max(ta,tb));
    }
    if (t0>t1) return;
    // Amanatides-Woo traversal in grid units. Cells are visited in ray order.
    const gx=(o.x+d.x*t0+.5)*cols, gz=(o.z+d.z*t0+.5)*rows;
    const dx=d.x*cols, dz=d.z*rows;
    let i=Math.min(cols-1,Math.max(0,Math.floor(gx))), j=Math.min(rows-1,Math.max(0,Math.floor(gz)));
    const si=Math.sign(dx), sj=Math.sign(dz);
    let nextX=dx ? t0+(i+(si>0 ? 1 : 0)-gx)/dx : Infinity;
    let nextZ=dz ? t0+(j+(sj>0 ? 1 : 0)-gz)/dz : Infinity;
    const stepX=dx ? Math.abs(1/dx) : Infinity, stepZ=dz ? Math.abs(1/dz) : Infinity;
    const side=material.side, cull=side===FrontSide;
    while (i>=0 && i<cols && j>=0 && j<rows) {
      let best: Intersection | undefined;
      for (let f=2*(j*cols+i), k=0; k<2; k++, f++) {
        const a=index[f*3], b=index[f*3+1], c=index[f*3+2];
        pa.fromBufferAttribute(position,a);
        pb.fromBufferAttribute(position,b);
        pc.fromBufferAttribute(position,c);
        const point=side===BackSide ? local.intersectTriangle(pc,pb,pa,true,at) : local.intersectTriangle(pa,pb,pc,cull,at);
        if (!point) continue;
        const world=point.clone().applyMatrix4(this.matrixWorld);
        const distance=raycaster.ray.origin.distanceTo(world);
        if (distance<raycaster.near || distance>raycaster.far || (best && best.distance<=distance)) continue;
        Triangle.getBarycoord(point,pa,pb,pc,bary);
        const face={a,b,c,normal:new Vector3(),materialIndex:0};
        Triangle.getNormal(pa,pb,pc,face.normal);
        const shading=Triangle.getInterpolatedAttribute(normal as BufferAttribute,a,b,c,bary,new Vector3());
        if (shading.dot(d)>0) shading.negate();
        best={distance,point:world,object:this,face,faceIndex:f,barycoord:bary.clone(),normal:shading,
          uv:uv && Triangle.getInterpolatedAttribute(uv as BufferAttribute,a,b,c,bary,new Vector2())};
      }
      if (best) {
        hits.push(best);
        return;
      }
      // Hits beyond far only get farther.
      const exit=Math.min(nextX,nextZ);
      if (exit>t1 || raycaster.ray.origin.distanceTo(at.copy(o).addScaledVector(d,exit).applyMatrix4(this.matrixWorld))>raycaster.far) return;
      if (nextX<nextZ) {
        i+=si;
        nextX+=stepX;
      } else {
        j+=sj;
        nextZ+=stepZ;
      }
    }
  };
}
