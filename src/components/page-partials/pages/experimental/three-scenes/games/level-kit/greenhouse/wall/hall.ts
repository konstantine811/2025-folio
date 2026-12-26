import { BLOCKOUT } from "../../blockout";
import type { LevelObject, Vec3 } from "../../level.types";
import type { BunkerParts } from "../horde";
import { crawlway } from "../crawlway";

export type Rect = { x0:number; x1:number; z0:number; z1:number };
const plan = (o:LevelObject):Rect => ({
  x0:o.position[0]-o.scale[0]/2, x1:o.position[0]+o.scale[0]/2, z0:o.position[2]-o.scale[2]/2, z1:o.position[2]+o.scale[2]/2,
});

/** The hall behind the airlock in its finished look. Only untouched grey
 * blocks are replaced: anything the author repainted, turned or hid stays. */
export function hallRoom(site:BunkerParts, objects:LevelObject[], taken?:ReadonlySet<LevelObject>) {
  const { vault, cell } = site;
  const replaced = new Set<LevelObject>(), walls:LevelObject[] = [], pillars:LevelObject[] = [], floors:LevelObject[] = [], crates:LevelObject[] = [];
  const area = plan(vault), floor = vault.position[1]+vault.scale[1]/2;
  for (const o of objects) {
    if (taken?.has(o) || o===cell || o.type!=="box" || o.physics!=="static" || !o.gridTexture || o.color!==BLOCKOUT.color) continue;
    if (!/^gh9-bunker-\d+(?:-b)*$/.test(o.id) || o.rotation.some(Boolean)) continue;
    const p = plan(o);
    // The hall with its two-metre walls. The start room has its own finish.
    if (p.x0<area.x0-2.1 || p.x1>area.x1+.6 || p.z0<area.z0-1.1 || p.z1>area.z1+1.1) continue;
    const list = o===vault || o.greenhouse==="cell" ? floors : o.greenhouse==="pillar" ? pillars
      : o.greenhouse==="crate" ? crates : !o.greenhouse ? walls : undefined;
    if (!list) continue;
    list.push(o);
    replaced.add(o);
  }
  const vents = site.vents.map(v => crawlway(v,vault));
  return { floor, area, roof:8, walls, pillars, floors, crates, replaced, vents,
    door:site.hatch.position[2], lift:site.cage.position[2] };
}
export type HallRoom = ReturnType<typeof hallRoom>;

/** Where a prop of this radius stands clear of the walkways and the two burrows. */
export function clear(hall:HallRoom, x:number, z:number, r:number) {
  const { area, pillars, vents, crates } = hall;
  if (x<area.x0+r || x>area.x1-r || z<area.z0+r || z>area.z1-r) return false;
  if (x<area.x0+5 && Math.abs(z-hall.door)<2+r) return false;
  if (x>area.x1-5 && Math.abs(z-hall.lift)<3.4+r) return false;
  for (const o of [...pillars,...crates]) {
    if (Math.abs(x-o.position[0])<o.scale[0]/2+r && Math.abs(z-o.position[2])<o.scale[2]/2+r) return false;
  }
  return vents.every(v => {
    const along=(x-v.x)*v.dx+(z-v.z)*v.dz, side=(x-v.x)*v.dz-(z-v.z)*v.dx;
    return along>5+r || Math.abs(side)>2.6+r;
  });
}

export const DRUM = { radius:.31, height:.92 };
/** `at` is the middle of the drum, `scale` counts from one. */
export type BarrelSpot = { at:Vec3; rotation:Vec3; scale?:number };
/** Oil drums by the pillars and in the corners, two of them in the start room. */
export function barrelSpots(hall:HallRoom, origin?:Vec3):BarrelSpot[] {
  const { area, floor } = hall, spots:BarrelSpot[] = [];
  const stand = ([x,y,z]:Vec3,yaw:number,lying=false) =>
    spots.push({ at:[x,y+(lying ? DRUM.radius : DRUM.height/2)+.012,z], rotation:lying ? [Math.PI/2,0,yaw] : [0,yaw,0] });
  const put = (x:number,z:number,lying=false) => {
    if (clear(hall,x,z,.38)) stand([x,floor,z],spots.length*2.4,lying);
  };
  hall.pillars.forEach((o,i) => {
    const [x,,z]=o.position, w=o.scale[0]/2+.43, d=o.scale[2]/2+.43;
    if (i%4===0) { put(x+w,z-.35); put(x+w+.06,z+.47); }
    else if (i%4===1) put(x-.3,z+(z>hall.door ? d : -d));
    else if (i%4===2) { put(x-w,z+.1); put(x-w-.72,z-.38,true); }
    else { put(x+.1,z-d); put(x+.92,z-d-.1); }
  });
  for (const [x,z] of [[area.x0,area.z0],[area.x1,area.z1]]) {
    const sx=x===area.x0?1:-1, sz=z===area.z0?1:-1;
    put(x+sx*.7,z+sz*.75); put(x+sx*1.52,z+sz*.62); put(x+sx*.66,z+sz*1.6);
  }
  put(area.x0+22,area.z1-.7); put(area.x0+22.9,area.z1-.62);
  if (origin) for (const [x,z] of [[3.25,6.73],[3.92,8.14]])
    stand([origin[0]-z,origin[1],origin[2]+x],x);
  return spots;
}
