import {
  Color, Group, IcosahedronGeometry, InstancedBufferGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3,
} from "three";

// Beyond the detailed body budget, preserve the footprint of each limb with
// a chipped, low-poly proxy fitted to the same capsule. Pieces buried under
// another at the same spot share an instance, so growth follows floor area.
export function settledFragments() {
  const group=new Group();
  group.name="Greenhouse · settled remains";
  const occupied=new Set<string>();
  const geometry=new IcosahedronGeometry(1,1);
  const positions=geometry.attributes.position;
  for (let i=0;i<positions.count;i++) {
    const x=positions.getX(i),y=positions.getY(i),z=positions.getZ(i);
    const k=1+.15*Math.sin(11*x+6*y-7*z);
    positions.setXYZ(i,x*k,y,z*k*(1+.18*y));
  }
  geometry.computeVertexNormals();
  const material=new MeshStandardMaterial({roughness:.61});
  const matrix=new Matrix4(),scale=new Vector3(),color=new Color();
  const pages:InstancedMesh<InstancedBufferGeometry>[]=[];
  const capacity=1024;
  function add(p:Vector3,q:Quaternion,radius:number,half:number) {
    const key=[p.x,p.y,p.z].map(v=>Math.round(v*5)).join("/");
    if (occupied.has(key)) return;
    occupied.add(key);
    let page=pages[pages.length-1];
    if (!page || page.geometry.instanceCount===capacity) {
      const batch=new InstancedBufferGeometry();
      for (const [key,attr] of Object.entries(geometry.attributes)) batch.setAttribute(key,attr);
      batch.instanceCount=0;
      page=new InstancedMesh(batch,material,capacity);
      page.frustumCulled=false;
      page.raycast=()=>{};
      pages.push(page);
      group.add(page);
    }
    const i=page.geometry.instanceCount++;
    page.setMatrixAt(i,matrix.compose(p,q,scale.set(radius,half+radius,radius*.92)));
    page.setColorAt(i,color.set("#791116").multiplyScalar(.45+radius*2));
    page.instanceMatrix.needsUpdate=true;
    page.instanceColor!.needsUpdate=true;
  }
  function clear() {
    for (const page of pages) { page.geometry.dispose(); page.dispose(); }
    group.clear();
    pages.length=0;
    occupied.clear();
  }
  return {group,add,clear,dispose() {
    clear();
    geometry.dispose();
    material.dispose();
  }};
}
