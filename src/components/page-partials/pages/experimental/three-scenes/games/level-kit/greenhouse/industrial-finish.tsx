import { useMemo } from "react";
import { BufferAttribute, type BufferGeometry } from "three";
import { useBunkerTiles } from "./wall/tiles";

// Planar projection per flat triangle keeps the grain at a consistent scale
// across broken edges, the arch and the long girders. No per-frame projection.
export function IndustrialFinish({ source, metal=false, station=false }: { source: BufferGeometry; metal?: boolean; station?:boolean }) {
  const tiles=useBunkerTiles();
  const map=metal ? tiles.liftIron : station ? tiles.liftWall : tiles.concrete;
  const attributes=useMemo(()=>{
    const {position:p,normal:n}=source.attributes;
    const uv=new BufferAttribute(new Float32Array(2*p.count),2);
    const scale=metal ? .63 : .32;
    for(let i=0;i<p.count;i++) {
      const x=Math.abs(n.getX(i)),y=Math.abs(n.getY(i)),z=Math.abs(n.getZ(i));
      const u=x>y && x>z ? p.getZ(i) : p.getX(i);
      const v=y>=x && y>z ? p.getZ(i) : p.getY(i);
      uv.setXY(i,u*scale,v*scale);
    }
    return {...source.attributes,uv};
  },[source,metal]);
  return <>
    <bufferGeometry key={source.uuid} attributes={attributes} />
    <meshStandardMaterial vertexColors map={map} normalMap={metal ? tiles.ironNormal : tiles.relief} roughnessMap={metal ? tiles.ironRough : tiles.grain}
      color={metal ? [3.65,3.9,4.25] : [2.1,2.12,2.19]} roughness={.93} metalness={metal ? .26 : .04} />
  </>;
}
