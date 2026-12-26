import { useLoader } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from "three";
import { randomSequence } from "../geometry";

const maps = ["wall","floor","iron"].flatMap(id =>
  ["","-nor_gl","-rough"].map(s => "/textures/greenhouse-9/" + id + s + ".webp"));

const liftMaps=["iron","wall"].map(id=>"/textures/greenhouse-9/lift-"+id+".webp");
const textures=[...maps,...liftMaps];

// A small repeatable noise tile provides breakup at several physical scales.
function noiseTile() {
  const rand = randomSequence(109);
  const map = new DataTexture(Uint8Array.from({length:256*256*4},()=>rand()*256),256,256);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** Repeating copies of the bunker maps. Finishes scale them with their own
 * coordinates, never with `repeat`, so one upload serves the whole bunker. */
export function bunkerTiles(images:Texture[]) {
  const all = images.map((original,i) => {
    const m = original.clone();
    m.name = textures[i];
    if (i>=maps.length || i%3===0) m.colorSpace = SRGBColorSpace;
    m.wrapS = m.wrapT = RepeatWrapping;
    m.anisotropy = 4;
    m.needsUpdate = true;
    return m;
  });
  const [concrete,relief,grain,slab,pits,grit,iron,ironNormal,ironRough,liftIron,liftWall] = all, noise = noiseTile();
  return { concrete,relief,grain,slab,pits,grit,iron,ironNormal,ironRough,liftIron,liftWall,noise,
    dispose() { for (const m of [...all,noise]) m.dispose(); } };
}
export type Tiles = ReturnType<typeof bunkerTiles>;

const shared = new WeakMap<Texture,Tiles>(), users = new WeakMap<Tiles,number>();
/** The start room, the hall and the drums share one set. The last to leave
 * frees its video memory, and three uploads it again on the next visit. */
export function useBunkerTiles() {
  const images = useLoader(TextureLoader,textures);
  const tiles = useMemo(()=>{
    const known = shared.get(images[0]) ?? bunkerTiles(images);
    shared.set(images[0],known);
    return known;
  },[images]);
  useEffect(()=>{
    users.set(tiles,(users.get(tiles) ?? 0)+1);
    return ()=>{
      users.set(tiles,users.get(tiles)!-1);
      // React may mount the next user in the same turn, see `useRoomResource`.
      queueMicrotask(()=>{ if (!users.get(tiles)) tiles.dispose(); });
    };
  },[tiles]);
  return tiles;
}
