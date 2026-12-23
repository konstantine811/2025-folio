import { isHero, type LevelDocument, type Vec3 } from "./level.types";

export type World = {
  level: LevelDocument;
  cover?: string;
  camera?: { position: Vec3; yaw: number; pitch: number };
};

const shelf = "level-kit:world:";
export const PORTAL_PREFIX = "level-kit:portal:";
export const worldPath = (id: string) => "/game?world=" + encodeURIComponent(id);

function vector(v: unknown): v is Vec3 {
  return Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
}

// Portal files are data. They cannot supply navigation targets or module URLs.
export function validWorld(value: unknown): value is World {
  const world = value as World | undefined;
  const level = world?.level;
  const camera = world?.camera;
  return !!level && level.version === 1 && typeof level.id === "string" && !!level.id.trim()
    && level.id !== "arah" && typeof level.name === "string" && !!level.name.trim()
    && isHero(level.hero) && vector(level.spawn) && Array.isArray(level.objects)
    && level.objects.every(o => o && vector(o.position) && vector(o.rotation) && vector(o.scale)
      && (o.type !== "glb" || (typeof o.asset === "string" && o.asset.startsWith("/3d-models/") && !o.asset.includes(".."))))
    && level.objects.some(o => o.type === "playerStart")
    && (!world.cover || /^data:image\/(?:jpeg|webp);base64,[\w+/=]+$/.test(world.cover))
    && (!camera || (vector(camera.position) && Number.isFinite(camera.yaw) && Number.isFinite(camera.pitch)));
}

export function readWorlds(portal = false): World[] {
  const prefix = portal ? PORTAL_PREFIX : shelf;
  const result: World[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      try {
        const world: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
        if (validWorld(world) && key === prefix + world.level.id) result.push(world);
      } catch { /* One damaged entry must not block the other destinations. */ }
    }
  } catch { /* The ship and built-in levels also work without storage. */ }
  return result.sort((a, b) => a.level.id.localeCompare(b.level.id));
}

export function saveWorld(world: World, portal = false) {
  if (!validWorld(world)) throw new Error("invalid-world");
  localStorage.setItem((portal ? PORTAL_PREFIX : shelf) + world.level.id, JSON.stringify(world));
}

export function removeWorld(id: string, portal = false) {
  localStorage.removeItem((portal ? PORTAL_PREFIX : shelf) + id);
}

// A local rehearsal of a released level takes its existing channel. Detaching
// it reveals the packaged version again. Drafts never enter this catalogue.
export function portalWorlds(releases: unknown[], local = readWorlds(true)): World[] {
  const worlds = new Map<string, World>();
  for (const world of [...releases, ...local]) {
    if (validWorld(world)) worlds.set(world.level.id, world);
  }
  return Array.from(worlds.values());
}
