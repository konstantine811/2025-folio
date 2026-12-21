import { BoxGeometry, Color, Float32BufferAttribute, Matrix4, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// One vertex-coloured mesh for the wreckage. Box frames follow the radius
// of two old transfer rings. Their missing arcs end in exposed rails.
export function arahRuins() {
  const parts: BoxGeometry[] = [];
  const frame = new Matrix4(), local = new Matrix4();
  const center = new Vector3(), shade = new Color();
  function slab(x:number, y:number, z:number, w:number, h:number, d:number, hex:string) {
    const part = new BoxGeometry(w,h,d);
    part.translate(x,y,z).applyMatrix4(frame);
    const colors = new Float32Array(part.attributes.position.count*3);
    shade.set(hex);
    for (let i=0; i<colors.length; i+=3) shade.toArray(colors,i);
    part.setAttribute("color",new Float32BufferAttribute(colors,3));
    parts.push(part);
  }
  function ring(x:number,z:number,r:number,yaw:number,tilt:number,missing:number[]) {
    const pitch = Math.PI / 24, length = 2*r*Math.tan(pitch/2);
    const base = new Matrix4().makeRotationY(yaw)
      .multiply(local.makeRotationX(tilt)).setPosition(x, -1.4, z);
    for (let i=-13; i<=13; i++) {
      if (missing.includes(i)) continue;
      const a = i*pitch;
      center.set(-r*Math.sin(a), r*Math.cos(a), 0);
      frame.copy(base).multiply(local.makeRotationZ(a).setPosition(center));
      slab(0,0,0,length*1.04,1.36,1.7,"#443437");
      slab(0,.32,0,length*.93,1.5,2.12,i%3 ? "#89614b" : "#ae8161");
      slab(-length*.26,0,-1.14,.32,2.14,.22,"#543a35");
      slab(0,-.78,0,length*1.02,.18,1.9,"#bb8057");
      if (!(i%3)) {
        slab(0,-.19,0,.95,2.52,2.5,"#5e4540");
        slab(0,-.32,-1.3,.21,1.48,.1,"#d79b60");
      }
    }
  }
  ring(-45, 26, 21, .55, -.11, [4,5]);
  ring(44,-38,13,-.67,.29,[1,2,3,4,5,6]);
  // Sunken buttresses and relay towers near the fallen rings.
  for (const [x,z,h,lean] of [[-28,16,8,.12],[-31,17,6,.13],[-39,19,13,-.12],
    [-40,21,9,-.12],[26,31,14,.07],[23,31,9,.09],[22,-23,6,-.27],
    [-18,-38,5,.31],[-14,-46,9,-.03],[33,-56,7,-.15]]) {
    frame.makeRotationZ(lean).setPosition(x,-1,z);
    slab(0,h*.5,0,2,h,2.42,"#65443a");
    slab(.1,h*.44,-.18,2.32,h*.79,2.53,"#90644a");
    slab(-.34,h*.56,-1.49,.38,h*.7,.15,"#433739");
    slab(.5,h,-.2,.43,h*.28,.68,"#52403b");
    slab(0,h*.74,0,2.49,.39,3.13,"#4a3634");
    slab(0,.83,0,3.78,2.95,4,"#86634d");
  }
  const geometry = mergeGeometries(parts);
  parts.forEach(g => g.dispose());
  geometry.computeBoundingSphere();
  return geometry;
}
