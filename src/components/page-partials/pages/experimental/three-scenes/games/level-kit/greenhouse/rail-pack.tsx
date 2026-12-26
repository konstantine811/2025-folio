import { useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { useBeforePhysicsStep, useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { Vector3, type Group } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { playerQuery } from "../../../character-controller/ecs";
import type { BloodFx } from "../../../character-controller/rifle/rifle-blood";
import { blockMelee } from "../../../character-controller/rifle/rifle-store";
import { registerTarget, TARGET_GROUP } from "../../../character-controller/rifle/rifle-targets";
import type { PlayAudio } from "../audio/level-play-sounds";
import { MUSIC } from "../audio/level-music";
import { useHitMarker, useVitals, type Encounter } from "../enemies/level-combat";
import { RISE_URLS } from "../enemies/knockdown";
import { STALKER_URL } from "../enemies/stalker-rig";
import { groups, LAYER } from "../physics-layers";
import { usePlaySession } from "../play-session";
import { packMesh } from "./pack-mesh";
import { underground, type GreenhouseRun } from "./run";

// Only shot queries see these sensors. They cannot lift the pilot, push the
// train, or jam the station doorway as the train pulls in.
const SHOT_TARGET = groups(TARGET_GROUP,[LAYER.player]);

export function RailPack({ run, encounter, audio, blood }: {
  run: GreenhouseRun; encounter: Encounter; audio: RefObject<PlayAudio>; blood: RefObject<BloodFx|null>;
}) {
  const { scene, animations } = useGLTF(STALKER_URL);
  const rises = useLoader(FBXLoader,RISE_URLS) as Group[];
  const { world, rapier } = useRapier();
  const visuals = useMemo(() => packMesh(scene,animations,{world,rapier},rises), [scene,animations,world,rapier,rises]);
  useEffect(() => () => visuals.dispose(), [visuals]);
  const { pursuit } = run;
  const sync = useRef<(() => void)[]>([]);
  const scratch = useMemo(() => new Vector3(), []);
  const beat = useRef(0);
  // The bunker plays its calm loop until the hall comes for the pilot, or the pilot for the hall.
  const threat = useRef({ left: 0, calm: 0 });

  useEffect(() => {
    const slots = pursuit.pack.map(r => {
      const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setEnabled(false));
      const sensor = world.createCollider(rapier.ColliderDesc.capsule(.65,.4)
        .setCollisionGroups(SHOT_TARGET).setSensor(true),body);
      let id = 0, height = 0, release: (() => void) | undefined;
      function update() {
        if (!r.targetable) {
          if (id) { id = 0; release?.(); body.setEnabled(false); }
          return;
        }
        if (id !== r.id) {
          // A delayed tracer must never damage the next occupant of this slot.
          release?.();
          id = r.id;
          const target = "gh9-pack-"+id;
          const generation=id;
          let fragments: ReturnType<typeof visuals.shatter>;
          body.userData = {target};
          release = registerTarget(target, ({ point,normal,damage,dir,blade }) => {
            const killed = r.wound(damage ?? 10,dir,point,!!blade);
            if (killed === undefined) return;
            threat.current.left = MUSIC.hold;
            const headshot = point.y - r.position.y > (1.91-.85*r.crouch-.24*r.kneel)*r.size;
            if (killed) {
              if (r.ground === undefined) ++run.railKills;
              fragments=visuals.shatter(r,dir,point,damage ?? 10);
              blood.current?.rupture(point,dir);
            }
            useHitMarker.setState(s => ({count:s.count+1,kind:killed ? "kill" : headshot ? "head" : "body"}));
            audio.current.sfx?.pain(r,"infected",killed ? "death" : headshot ? "heavy" : "hit",point);
            if (killed) audio.current.sfx?.quip();
            return { point,normal,headshot };
          }, undefined, points=>{
            if (fragments) return fragments(points) ? "pieces" : false;
            if (r.id!==generation || !r.alive) return false;
            visuals.firePoints(r,points);
            return "alive";
          }, dir => r.id === generation && r.shove(dir));
          sensor.setRadius(.49*r.size);
          body.setEnabled(true);
        }
        const half = r.flat ? .06*r.size : (.77-.48*r.crouch-.09*r.kneel+.09*r.gallop)*r.size;
        if (height !== half) { height = half; sensor.setHalfHeight(half); }
        const ahead = r.thrownFor ? 0 : (r.swing ? .15 : .37+.13*r.crouch)*r.size;
        scratch.copy(r.position);
        scratch.x += Math.sin(r.yaw)*ahead;
        scratch.z += Math.cos(r.yaw)*ahead;
        scratch.y += half + .48*r.size;
        body.setNextKinematicTranslation(scratch);
      }
      return { update, dispose() {
        release?.();
        // Physics can reset its world before our cleanup in the editor.
        // Handles may already belong to bodies in the next Play session.
        if (world.getRigidBody(body.handle) === body) world.removeRigidBody(body);
      } };
    });
    sync.current = slots.map(s => s.update);
    return () => { sync.current = []; slots.forEach(s => s.dispose()); };
  }, [pursuit,run,world,rapier,scratch,audio,blood,visuals]);

  useFrame((_, dt) => {
    const music = audio.current.sfx?.music;
    if (!music) return;
    const { playStatus, playMenu } = usePlaySession.getState();
    const body = playerQuery.first?.rigidBody;
    if (!run.horde || !underground(run.stage) || playStatus !== "ready") { music.set("off"); return; }
    if (playMenu || !body) return;
    const t = threat.current, dead = !useVitals.getState().hp;
    t.calm = dead ? MUSIC.mourning : t.calm - dt;
    if (t.calm > 0) t.left = 0;
    else if (run.stage !== "wake" && run.horde.hunted(body.translation(), MUSIC.threat)) t.left = MUSIC.hold;
    else t.left -= dt;
    music.set(t.left > 0 ? "fight" : "calm", dead);
  });

  const live = useRef(false);
  useBeforePhysicsStep(() => {
    const { playStatus,playMenu } = usePlaySession.getState();
    const body = playerQuery.first?.rigidBody;
    if (!body || playMenu || playStatus !== "ready") return;
    if (!run.packLive && !live.current) return;
    live.current = run.packLive;
    const p = body.translation(), dt = world.timestep;
    if (live.current) visuals.step(dt,blood.current);
    else visuals.clear();
    const below = run.horde && run.stage !== "ride";
    const hit = (r: (typeof pursuit.pack)[number], damage: number) => {
      if (blockMelee(p,r.position)) return;
      const direction = scratch.copy(p).sub(r.position).setY(0).normalize();
      const heavy = below || run.onFoot, bite = r.attack === "bite";
      if (!encounter.hit(body,damage,{ heavy, side:r.flank, mark: bite ? "bite" : "claws" },direction)) return;
      audio.current.sfx?.stalker(r.position,bite ? "hit" : "claw");
      // Out of the pilot's own chest, or the neck for a bite.
      const wound = new Vector3(p.x,p.y+(bite ? .5 : .28),p.z).addScaledVector(direction,-.2);
      blood.current?.slash(wound,direction,heavy);
      if (heavy) blood.current?.playerHit(wound,direction.clone().negate().setY(.5).normalize());
    };
    // The hall under the lookout and the line share the slots, never the moment.
    if (below) {
      const cry = run.horde!.step(p,dt,run.stage !== "wake",hit,run.lift);
      if (cry?.kind==="caller") audio.current.sfx?.alarmCry(cry.owner,cry.at);
      else if (cry) audio.current.sfx?.tunnelCry(cry.at,cry.second);
    }
    else pursuit.step(run,p,dt,hit);
    for (const advance of sync.current) advance();
    if (below && (!run.horde!.alerted || run.horde!.calling)) return;
    if ((beat.current -= dt) <= 0) {
      const nearest = pursuit.pack.find(r => r.alive && !r.feeding && r.position.distanceToSquared(p) < 100);
      if (nearest) audio.current.sfx?.stalker(nearest.position,"step");
      const striker = pursuit.pack.find(r => r.alive && r.swing > 0 && r.position.distanceToSquared(p) < 100);
      if (striker) audio.current.sfx?.growl(striker,striker.position,"infected",true);
      const voice = nearest ?? pursuit.pack.find(r => r.alive && !r.feeding && r.position.distanceToSquared(p) < 625);
      if (voice) audio.current.sfx?.growl(voice,voice.position);
      beat.current = .14;
    }
  });
  useFrame(({camera}) => {
    visuals.group.visible = live.current;
    if (live.current) visuals.draw(camera,pursuit.pack,run.onFoot || run.stage !== "ride" ? playerQuery.first?.rigidBody?.translation() : undefined);
  });
  return <primitive object={visuals.group} />;
}
