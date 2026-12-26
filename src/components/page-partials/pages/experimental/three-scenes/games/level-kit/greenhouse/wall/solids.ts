import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Euler, Float32BufferAttribute, IcosahedronGeometry,
  Matrix4, Quaternion, TorusGeometry, TubeGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec3 } from "../../level.types";

const up = new Vector3(0,1,0);

/** Smooth-shaded props merged into one draw. The finish projects its
 * textures from world space, so nothing here carries UVs. */
export class Solids {
  private readonly parts:BufferGeometry[] = [];
  add(g:BufferGeometry, color:string, shade?:(p:Vector3)=>number) {
    const c=new Color(color), p=g.attributes.position, colors=new Float32Array(p.count*3), v=new Vector3();
    for (let i=0;i<p.count;i++) {
      const k=shade ? shade(v.fromBufferAttribute(p,i)) : 1;
      colors.set([c.r*k,c.g*k,c.b*k],i*3);
    }
    g.deleteAttribute("uv");
    g.setAttribute("color",new Float32BufferAttribute(colors,3));
    this.parts.push(g.index ? g : g.setIndex(Array.from({length:p.count},(_,i)=>i)));
  }
  box(color:string, at:Vec3, size:Vec3, turn:Vec3=[0,0,0]) {
    this.add(new BoxGeometry(...size).applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(...turn))).translate(...at),color);
  }
  tube(color:string, a:Vec3, b:Vec3, r:number, n=14, end=r) {
    const axis=new Vector3(...b).sub(new Vector3(...a)), length=axis.length();
    const mid=axis.clone().multiplyScalar(.5).add(new Vector3(...a));
    this.add(new CylinderGeometry(end,r,length,n).applyQuaternion(new Quaternion().setFromUnitVectors(up,axis.normalize())).translate(mid.x,mid.y,mid.z),color);
  }
  curve(color:string, points:Vec3[], r:number, n=10) {
    this.add(new TubeGeometry(new CatmullRomCurve3(points.map(p=>new Vector3(...p))),points.length*7,r,n,false),color);
  }
  ring(color:string, at:Vec3, r:number, t:number, turn:Vec3) {
    this.add(new TorusGeometry(r,t,9,24).applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(...turn))).translate(...at),color);
  }
  lump(color:string, at:Vec3, size:Vec3, yaw=0, detail=1) {
    // Vertices move by their own position, so shared corners stay welded.
    const g=new IcosahedronGeometry(1,detail), p=g.attributes.position;
    for (let i=0;i<p.count;i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      const k=1+.17*Math.sin(x*4.1+at[0]*9)+.15*Math.sin(z*5.3+at[2]*7+y*3);
      p.setXYZ(i,x*k,y*k,z*k);
    }
    g.computeVertexNormals();
    this.add(g.scale(...size).rotateY(yaw).translate(...at),color);
  }
  build() {
    const merged=mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    return merged;
  }
}
