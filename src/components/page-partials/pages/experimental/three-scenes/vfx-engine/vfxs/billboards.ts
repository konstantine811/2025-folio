import {
  AdditiveBlending, BufferAttribute, BufferGeometry, type Camera, DataTexture, DynamicDrawUsage,
  LinearFilter, Mesh, MeshBasicMaterial, NormalBlending, type Texture,
} from "three";

// One shared, soft-edged sprite per batch. The darker smoke has a turbulent
// edge, the additive cores of the sparks taper off sharply.
function texture(smoke: boolean) {
  const size = 64, data = new Uint8Array(size*size*4);
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const offset = (y*size + x)*4;
    const u = (x+.5)/size*2-1, v = (y+.5)/size*2-1;
    const noise = Math.sin(u*11+Math.sin(v*9)*2.2)*Math.sin(v*16+Math.cos(u*5)*3);
    const d = Math.max(0,1-u*u-v*v);
    const shade = smoke ? 182 + v*42 + noise*27 : 255;
    data.set([shade,shade,shade,255*(smoke ? d**1.45*(.8+noise*.13) : d**5)], offset);
  }
  const map = new DataTexture(data,size,size);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

export class Billboards {
  private count = 0;
  private readonly positions: BufferAttribute;
  private readonly colors: BufferAttribute;
  private readonly geometry = new BufferGeometry();
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;

  constructor(private readonly capacity: number, smoke: boolean, private readonly sheet?: {
    map:Texture; columns:number; rows:number;
  }) {
    const uv = new Float32Array(capacity*8);
    const indices = [];
    for (let i=0; i<capacity; i++) {
      uv.set([0,0,1,0,1,1,0,1],8*i);
      const k = 4*i;
      indices.push(k,k+1,k+2,k,k+2,k+3);
    }
    this.positions = new BufferAttribute(new Float32Array(capacity*12),3).setUsage(DynamicDrawUsage);
    this.colors = new BufferAttribute(new Float32Array(capacity*16),4).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute("position",this.positions);
    this.geometry.setAttribute("color",this.colors);
    this.geometry.setAttribute("uv",new BufferAttribute(uv,2));
    this.geometry.setIndex(indices);
    this.mesh = new Mesh(this.geometry,new MeshBasicMaterial({
      vertexColors:true, transparent:true, map:sheet?.map ?? texture(smoke), depthWrite:false,
      blending: smoke ? NormalBlending : AdditiveBlending,
    }));
    if (sheet?.columns===1 && sheet.rows===1) this.sheet=undefined;
    this.mesh.raycast=()=>{};
    this.mesh.frustumCulled = false;
    this.mesh.userData.camExcludeCollision = true;
    this.mesh.renderOrder = smoke ? 2 : 3;
  }

  add(camera: Camera, x: number, y: number, z: number, w: number, h: number,
    r: number, g: number, b: number, alpha: number, angle=0, frame=0) {
    if (this.count === this.capacity || alpha <= 0) return;
    const e = camera.matrixWorld.elements;
    const offset = 4*this.count++;
    const c=Math.cos(angle), s=Math.sin(angle);
    for (let j=0; j<4; ++j) {
      const dx=j===0 || j===3 ? -1 : 1, dy=j<2 ? -1 : 1;
      const u=dx*w*c-dy*h*s, v=dx*w*s+dy*h*c;
      if (this.sheet) {
        const {columns,rows}=this.sheet;
        this.geometry.attributes.uv.setXY(offset+j,(frame%columns+(dx+1)/2)/columns,
          (Math.floor(frame/columns)%rows+(dy+1)/2)/rows);
      }
      this.positions.setXYZ(offset+j, x+u*e[0]+v*e[4], y+u*e[1]+v*e[5], z+u*e[2]+v*e[6]);
      this.colors.setXYZW(offset+j,r,g,b,alpha);
    }
  }

  commit() {
    this.geometry.setDrawRange(0,this.count*6);
    this.mesh.visible=this.count>0;
    if (!this.count) return;
    this.positions.needsUpdate = this.colors.needsUpdate = true;
    if (this.sheet) this.geometry.attributes.uv.needsUpdate=true;
    this.count = 0;
  }

  dispose() {
    this.geometry.dispose();
    this.mesh.material.map?.dispose();
    this.mesh.material.dispose();
  }
}
