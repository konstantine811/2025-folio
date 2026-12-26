import type { LevelObject, Vec3 } from "../level.types";
import { CARVED, FALLS, HANGED, outcrops } from "./chasm";
import { DEPTH, SHAFT, type Prop } from "./landmarks";
import { barrelSpots, hallRoom } from "./wall/hall";
import { startRoom } from "./wall/start-room";

const names = { hanged:"Повішений", slumped:"Повішений схилений", caught:"Повішений за руку" };
const round = (v:Vec3) => v.map(n => Math.round(n*1000)/1000 + 0) as Vec3; // + 0: no minus zero in the save

/** Everything around the lift and in the hall that can be picked on its own.
 * Positions, turns and sizes only: the shapes are built where they are drawn. */
export function depthProps(objects:LevelObject[]) {
  const props:LevelObject[] = [];
  const add = (id:string, landmark:Prop, name:string, position:Vec3, rotation:Vec3=[0,0,0], scale:Vec3=[1,1,1]) =>
    props.push({ id:"gh9-"+id,type:"landmark",landmark,name:"00 · "+name,position:round(position),rotation:round(rotation),scale:round(scale),physics:"none" });
  if (objects.some(o => o.landmark==="shaft")) {
    const at = ([x,y,z]:Vec3):Vec3 => [SHAFT[0]+x,y-DEPTH,SHAFT[1]+z];
    HANGED.forEach(([x,y,z,kind],i) => add("hanged-"+i,kind,names[kind],at([x,y,z])));
    for (const [kind,name,place] of CARVED) add(kind,kind,name,at(place));
    FALLS.forEach((place,i) => add("waterfall-"+i,"waterfall","Водоспад",at(place)));
    outcrops().forEach((o,i) => add("rock-"+i,o.kind,o.name,at(o.position),o.rotation,o.scale));
  }
  // The drums stand by the pillars, wherever the author has put those.
  const find = (part:string) => objects.find(o => o.greenhouse===part), all = (part:string) => objects.filter(o => o.greenhouse===part);
  const cell = find("cell"), vault = find("vault"), hatch = find("hatch"), hoist = find("hoist"), cage = find("cage");
  if (cell && vault && hatch && hoist && cage) {
    const room = startRoom(cell,objects);
    const hall = hallRoom({ cell,vault,hatch,hoist,cage,pillars:all("pillar"),vents:all("vent") },objects,room?.replaced);
    barrelSpots(hall,room?.origin).forEach(({ at,rotation },i) => add("barrel-"+i,"barrel","Бочка",at,rotation));
  }
  return props;
}
