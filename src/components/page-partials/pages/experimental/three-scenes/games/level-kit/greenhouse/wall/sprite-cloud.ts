import { InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry } from "three";
import type { SpriteNodeMaterial } from "three/webgpu";

/** Many sprites in one draw. Every attribute holds four numbers per sprite,
 * and the material turns them into position, scale and motion on the GPU. */
export function spriteCloud(name:string, material:SpriteNodeMaterial, attributes:Record<string,Float32Array>) {
  const plane=new PlaneGeometry(), g=new InstancedBufferGeometry();
  g.index=plane.index;
  for (const key of ["position","uv","normal"]) g.setAttribute(key,plane.attributes[key]);
  for (const [key,values] of Object.entries(attributes)) {
    g.setAttribute(key,new InstancedBufferAttribute(values,4));
    g.instanceCount=values.length/4;
  }
  const mesh=new Mesh(g,material);
  mesh.name=name;
  mesh.frustumCulled=false;
  mesh.raycast=()=>{};
  return Object.assign(mesh,{ dispose() { g.dispose(); material.dispose(); } });
}
