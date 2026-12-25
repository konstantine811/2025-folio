import { BLOCKOUT } from "../../blockout";
import type { LevelObject, Vec3 } from "../../level.types";

// Window study coordinates: the threshold is the origin, +Z points into
// the room. In the bunker the same axis points west along world -X.
export function startRoom(cell:LevelObject | undefined, objects:LevelObject[]) {
  if (!cell || cell.scale[0]!==10 || cell.scale[2]!==10 || cell.rotation.some(Boolean)) return;
  const [x,y,z]=cell.position;
  const origin:Vec3=[x+5,y+cell.scale[1]/2,z];
  const walls:LevelObject[]=[];
  const replaced=new Set<LevelObject>();
  for(const o of objects) {
    if (o.type!=="box" || o.physics!=="static" || !o.gridTexture || o.color!==BLOCKOUT.color) continue;
    const id=/^gh9-bunker-(\d+)(?:-b)*$/.exec(o.id);
    if (!id) continue;
    const slot=Number(id[1]);
    // Keep the original solid walls, including both jambs and the lintel.
    if (slot>=4 && slot<=9) {
      walls.push(o);
      replaced.add(o);
    }
    // The grey mock-ups occupied the space of the drums and pipework.
    // Never conceal moved or resized props in an edited copy.
    if(slot>=26 && slot<=28 && o.greenhouse==="crate" && !o.rotation.some(Boolean)) {
      const expected=[
        [x-3.6,origin[1]+.25,z-3.6,2.2,.5,1],
        [x-4.4,origin[1]+.95,z+3.6,.9,1.9,1.6],
        [x+2.6,origin[1]+.7,z-3.8,1.4,1.4,1.4],
      ][slot-26];
      if([...o.position,...o.scale].every((v,i)=>Math.abs(v-expected[i])<.001)) replaced.add(o);
    }
  }
  return { origin,walls,replaced,cell };
}

export type StartRoom = NonNullable<ReturnType<typeof startRoom>>;
