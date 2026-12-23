import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry,
  Matrix4, Quaternion, Vector3,
} from "three";
import type { Vec3 } from "../level.types";

const up = new Vector3(0,1,0);
const box = new BoxGeometry(), rod = new CylinderGeometry(1,1,1,10);
const crown = new IcosahedronGeometry(1,0), leaf = new IcosahedronGeometry(1,1);
const pos = new Vector3(), axis = new Vector3(), rot = new Quaternion();
const transform = new Matrix4(), vertex = new Vector3(), paint = new Color();

/** Batch the trim and planting of one editable object into one flat-shaded mesh. */
export class Batch {
  private points: number[] = [];
  private colors: number[] = [];

  private stamp(shape: BufferGeometry, color: string, centre: Vector3, scale: Vec3, orientation: Quaternion) {
    const { position } = shape.attributes;
    const index = shape.index;
    transform.compose(centre, orientation, axis.set(...scale));
    paint.set(color);
    for (let i = 0; i < (index?.count ?? position.count); i++) {
      vertex.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(transform);
      this.points.push(vertex.x, vertex.y, vertex.z);
      this.colors.push(paint.r, paint.g, paint.b);
    }
  }

  box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) {
    this.stamp(box, color, pos.set(x,y,z), [w,h,d], rot.setFromAxisAngle(up,yaw));
  }

  stripe(color: string, pitch: number, length: number) {
    this.stamp(box,color,pos.set(0,.016,0),[.26,.024,length],rot.setFromAxisAngle(axis.set(1,0,0),pitch));
  }

  tube(color: string, a: Vec3, b: Vec3, radius: number, endRadius = radius) {
    axis.set(...b).sub(pos.set(...a));
    const length = axis.length();
    pos.addScaledVector(axis,.5);
    rot.setFromUnitVectors(up,axis.normalize());
    const shape = endRadius === radius ? rod : new CylinderGeometry(endRadius/radius,1,1,9);
    this.stamp(shape,color,pos,[radius,length,radius],rot);
    if (shape !== rod) shape.dispose();
  }

  oval(color: string, centre: Vec3, scale: Vec3, direction?: Vec3) {
    if (direction) rot.setFromUnitVectors(up,axis.set(...direction).normalize());
    else rot.identity();
    this.stamp(direction ? leaf : crown,color,pos.set(...centre),scale,rot);
  }

  build() {
    if (!this.points.length) return null;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.points,3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.colors,3));
    geometry.computeVertexNormals();
    return geometry;
  }
}

export function randomSequence(seed: number) {
  return () => ((seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 4294967296);
}
