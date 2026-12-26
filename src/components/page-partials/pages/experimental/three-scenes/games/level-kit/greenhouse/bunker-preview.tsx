import { useFrame } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import { lazy, memo, startTransition, Suspense, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { PlayAudio } from "../audio/level-play-sounds";
import { isShape } from "../components/level-object-view";
import { PlayObject } from "../components/level-play-scene";
import { Encounter } from "../enemies/level-combat";
import { levelEnvironment } from "../level-environment";
import type { LevelDocument, LevelObject } from "../level.types";
import { BunkerWorks, Gloom } from "./bunker";
import { isBunkerPart } from "./landmarks";
import { isMover } from "./railcar";
import { startGreenhouse, type GreenhouseRun } from "./run";
import { hallRoom } from "./wall/hall";
import { MasonryField } from "./wall/fracture";
import { Rubble } from "./wall/masonry";
import { startRoom } from "./wall/start-room";
import { StaticDetails } from "./works";

const WallReview = lazy(() => import("./wall/interior").then(m => ({ default:m.WallReview })));
const Hall = lazy(() => import("./wall/interior").then(m => ({ default:m.Hall })));

const same = (a:LevelObject[], b:LevelObject[]) => a.length===b.length && a.every((o,i) => o===b[i]);

/** Hands over the level a moment after the last change that matters below
 * ground, so that dragging a number does not rebuild the hall on every step. */
function useSettled(level:LevelDocument) {
  const [settled,setSettled] = useState(level);
  useEffect(()=>{
    if (level===settled) return;
    const parts = (l:LevelDocument) => l.objects.filter(o => !o.hidden && (isBunkerPart(o) || o.greenhouse || o.type==="playerStart"));
    if (same(parts(level),parts(settled))) return;
    const timer = setTimeout(()=>startTransition(()=>setSettled(level)),250);
    return ()=>clearTimeout(timer);
  },[level,settled]);
  return settled;
}

/** The very pieces Play builds, standing still. */
const Interior = memo(function Interior({ level,run,onReady }:{ level:LevelDocument; run:GreenhouseRun; onReady:()=>void }) {
  const { field,room,hall,encounter,others } = useMemo(()=>{
    const { site } = run.horde!, objects = level.objects.filter(o=>!o.hidden);
    const room = startRoom(site.cell,objects), hall = hallRoom(site,objects,room?.replaced);
    const encounter = new Encounter([0,0,0]);
    encounter.reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return { field:new MasonryField(),room,hall,encounter,others:objects.filter(o => isShape(o) && isBunkerPart(o)
      && !room?.replaced.has(o) && !hall.replaced.has(o) && !isMover(run,o)) };
  },[level,run]);
  const audio = useRef<PlayAudio>({}) as RefObject<PlayAudio>;
  useEffect(onReady,[onReady]);
  const { vault } = run.horde!.site;
  return <>
    {room && <WallReview field={field} room={room} />}
    <Rubble field={field} review={false} origin={room?.origin} floor={vault.position[1]+vault.scale[1]/2} />
    <Hall hall={hall} run={run} field={field} encounter={encounter} audio={audio} objects={level.objects} drums={false} />
    <BunkerWorks run={run} still />
    {others.map(o=><group key={o.id}>
      {o!==room?.cell && o.greenhouse && <StaticDetails object={o} />}
      <PlayObject object={o} field={field} />
    </group>)}
  </>;
});

// New shapes need new meshes, see `Details`. Each version of the level gets its own.
let takes = 0;

/** The start room and the hall in the editor as Play shows them. Physics is
 * there only because the pieces ask for it: the world never takes a step. */
export default function BunkerPreview({ level,shown,onReady }:{ level:LevelDocument; shown:boolean; onReady:()=>void }) {
  const settled = useSettled(level);
  const stage = useMemo(()=>{
    const run = startGreenhouse({ ...settled,objects:settled.objects.filter(o=>!o.hidden) });
    if (!run?.horde) return;
    // The door has been opened: every lamp of the hall and of the lift is on.
    run.doorOpen = 1;
    run.hallSeconds = 1;
    return { run,take:++takes };
  },[settled]);
  const run = stage?.run;
  const env = useMemo(()=>levelEnvironment(level.environment),[level.environment]);
  useFrame((_,dt)=>{ if (run && shown) run.hallSeconds += Math.min(dt,.1); });
  if (!stage || !run) return null;
  return <group visible={shown}>
    <Physics paused>
      <Suspense fallback={null}>
        <Interior key={stage.take} level={settled} run={run} onReady={onReady} />
      </Suspense>
    </Physics>
    {shown && <Gloom run={run} editor={env} />}
  </group>;
}
