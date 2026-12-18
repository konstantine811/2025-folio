// node --experimental-transform-types scripts/level-kit-lod.test.mjs
import assert from "node:assert/strict";
import {Mesh, Raycaster, Vector3} from "three";
import {buildDesert, desertLayout, deviceResolution} from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.ts";
import {renderGeometry, terrainRaycast, tileDetail} from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert-lod.ts";

const object={position:[3,1,-4],rotation:[0,.41,0],scale:[240,8,240],desert:{infinite:1}};
const layout=desertLayout(object);
const center=new Vector3();
assert.equal(tileDetail(desertLayout({...object,desert:{}}),center,2,2),1);
assert.equal(tileDetail(layout,center,0,0),1);
assert.equal(tileDetail(layout,center,1,0),2);
assert.equal(tileDetail(layout,center,2,0),4);
assert.equal(tileDetail(layout,new Vector3(22,0,0),1,0,1),1);
assert.equal(tileDetail(layout,new Vector3(22,0,0),1,0,2),2);
assert.equal(tileDetail(layout,new Vector3(60,0,60),1,1),1);
assert.equal(tileDetail(layout,new Vector3(60,0,60),0,0),1);
assert.equal(tileDetail(layout,layout.localPoint(new Vector3(...layout.tile(-7,5).position)),-7,5),1);

assert.equal(deviceResolution(256),256);
assert.equal(deviceResolution(256,true),128);
assert.equal(deviceResolution(40,true),32);
const counts={};
for(const [w,d,resolution] of [[120,120,256],[120,87,253],[47,120,129],[33,220,66]]) {
  const field=buildDesert(w,d,{infinite:1,resolution},-3,5);
  const {geometry,cols,rows}=field;
  const index=geometry.index.array.slice();
  for(const step of [1,2,4]) {
    const lod=renderGeometry(field,step);
    const {position,normal}=lod.attributes;
    if (resolution===256) counts[step]=lod.index.count/3;
    // Same perimeter samples at every level, including odd grid sizes.
    const border=new Map();
    for(let i=0;i<position.count;i++){
      const x=position.getX(i), z=position.getZ(i);
      if(Math.max(Math.abs(x),Math.abs(z))!==.5) continue;
      const orig=Math.round((z+.5)*rows)*(cols+1)+Math.round((x+.5)*cols);
      assert.equal(position.getY(i),geometry.attributes.position.getY(orig));
      assert.deepEqual(new Vector3().fromBufferAttribute(normal,i),new Vector3().fromBufferAttribute(geometry.attributes.normal,orig));
      border.set(orig,i);
    }
    assert.equal(border.size,2*(cols+rows));
    const edges=new Map();
    let area=0;
    for(let i=0;i<lod.index.count;i+=3){
      const [a,b,c]=lod.index.array.subarray(i,i+3);
      const twiceArea=(position.getZ(b)-position.getZ(a))*(position.getX(c)-position.getX(a))
        -(position.getX(b)-position.getX(a))*(position.getZ(c)-position.getZ(a));
      assert.ok(twiceArea>0,"No inverted or degenerate faces");
      area+=twiceArea/2;
      for(const [u,v] of [[a,b],[b,c],[c,a]]){
        const key=Math.min(u,v)*position.count+Math.max(u,v);
        edges.set(key,(edges.get(key)??0)+1);
      }
    }
    assert.ok(Math.abs(area-1)<1e-6);
    assert.equal([...edges.values()].filter(n=>n===1).length,2*(cols+rows));
    assert.ok([...edges.values()].every(n=>n===1 || n===2));
    const mesh=new Mesh(lod);
    mesh.raycast=terrainRaycast(field);
    const ray=new Raycaster(new Vector3(.172,3,-.082),new Vector3(0,-1,0));
    assert.equal(ray.intersectObject(mesh)[0].point.y,ray.intersectObject(new Mesh(geometry))[0].point.y);
    assert.equal(mesh.geometry,lod);
    if(lod!==geometry) lod.dispose();
  }
  assert.deepEqual(geometry.index.array,index);
  // The grid walk must find the same nearest hit as brute force, from any
  // direction, through a rotated and scaled tile, and respect near and far.
  const fast=new Mesh(geometry), slow=new Mesh(geometry);
  fast.raycast=terrainRaycast(field);
  for (const m of [fast,slow]) {
    m.position.set(3,1,-4); m.rotation.set(0,.41,0); m.scale.set(w,8,d); m.updateMatrixWorld();
  }
  let seed=7;
  const rnd=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  let hits=0;
  for (let n=0;n<3000;n++) {
    const origin=new Vector3((rnd()-.5)*w*1.3+3,rnd()*14-2,(rnd()-.5)*d*1.3-4);
    const dir=new Vector3(rnd()-.5,(rnd()-.5)*(n%3 ? .4 : 2),rnd()-.5).normalize();
    const ray=new Raycaster(origin,dir,n%5 ? 0 : 1,n%4 ? Infinity : 6+rnd()*40);
    const a=ray.intersectObject(fast)[0], b=ray.intersectObject(slow)[0];
    assert.equal(!!a,!!b,`ray ${n}: grid ${!!a} brute ${!!b}`);
    if (!a) continue;
    hits++;
    assert.ok(Math.abs(a.distance-b.distance)<1e-6,`ray ${n}: ${a.distance} vs ${b.distance}`);
    assert.equal(a.faceIndex,b.faceIndex);
    assert.ok(a.face.normal.distanceTo(b.face.normal)<1e-9);
    assert.ok(a.normal.distanceTo(b.normal)<1e-6 && a.uv.distanceTo(b.uv)<1e-6);
  }
  assert.ok(hits>150,`only ${hits} hits`);
  geometry.dispose();
}
let total=0;
for(let z=-2;z<=2;z++) for(let x=-2;x<=2;x++) total+=counts[tileDetail(layout,center,x,z)];
const full=25*counts[1];
assert.ok(total<full*.3);
console.log("PASS: LOD borders, normals, winding, coverage, picking, hysteresis and unchanged source grid");
console.log({counts,full,total,reduction:1-total/full});
