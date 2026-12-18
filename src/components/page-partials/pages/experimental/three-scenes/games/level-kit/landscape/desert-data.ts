import { Box3, BufferAttribute, BufferGeometry, Vector3 } from "three";
import type { DesertField } from "./desert";

export function packField({geometry, heights, ...metadata}: DesertField) {
  const {position,normal,uv}=geometry.attributes;
  const {min,max}=geometry.boundingBox!;
  return {
    ...metadata, min:min.toArray(), max:max.toArray(),
    position:position.array, normal:normal.array, uv:uv.array,
    index:geometry.index!.array, heights:new Float32Array(heights),
  };
}

export type FieldData = ReturnType<typeof packField>;

export function unpackField(data: FieldData): DesertField {
  const {position,normal,uv,index,heights,min,max,...metadata}=data;
  const geometry=new BufferGeometry();
  geometry.setAttribute("position",new BufferAttribute(position,3));
  geometry.setAttribute("normal",new BufferAttribute(normal,3));
  geometry.setAttribute("uv",new BufferAttribute(uv,2));
  geometry.setIndex(new BufferAttribute(index,1));
  geometry.boundingBox=new Box3(new Vector3(...min),new Vector3(...max));
  // HeightfieldCollider expects number[] in this version of react-three-rapier.
  return {...metadata,geometry,heights:Array.from(heights)};
}
