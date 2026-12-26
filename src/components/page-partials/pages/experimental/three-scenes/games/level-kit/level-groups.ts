import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { LevelDocument, LevelGroup, LevelObject, Vec3 } from "./level.types";

/** Pure helpers for object groups (no store / React). */

/** Lights and PlayerStart never take scale. */
const UNSCALABLE = new Set(["pointLight", "playerStart", "foundry", "enemy", "weaponRack"]);

export function groupsOf(level: LevelDocument): LevelGroup[] {
  return level.groups ?? [];
}

export function membersOf(level: LevelDocument, groupId: string): LevelObject[] {
  return level.objects.filter((o) => o.groupId === groupId);
}

/** ids + every member of the groups they belong to */
export function expandToGroups(level: LevelDocument, ids: string[]): string[] {
  const groupIds = new Set(
    level.objects.filter((o) => ids.includes(o.id) && o.groupId).map((o) => o.groupId!),
  );
  if (!groupIds.size) return ids;
  const out = new Set(ids);
  level.objects.forEach((o) => o.groupId && groupIds.has(o.groupId) && out.add(o.id));
  return [...out];
}

/** The group the selection is exactly (all of its members, nothing else), or null. */
export function selectedGroup(level: LevelDocument, selectedIds: string[]): LevelGroup | null {
  if (selectedIds.length < 2) return null;
  const first = level.objects.find((o) => o.id === selectedIds[0]);
  if (!first?.groupId) return null;
  const members = membersOf(level, first.groupId);
  if (members.length !== selectedIds.length || !members.every((m) => selectedIds.includes(m.id))) {
    return null;
  }
  return groupsOf(level).find((g) => g.id === first.groupId) ?? null;
}

/** Drop groups with fewer than 2 members and stale groupIds. */
export function pruneGroups(level: LevelDocument): LevelDocument {
  const groups = groupsOf(level);
  if (!groups.length && !level.objects.some((o) => o.groupId)) return level;
  const counts = new Map<string, number>();
  level.objects.forEach((o) => o.groupId && counts.set(o.groupId, (counts.get(o.groupId) ?? 0) + 1));
  const alive = new Set(groups.filter((g) => (counts.get(g.id) ?? 0) >= 2).map((g) => g.id));
  const dirty = groups.length !== alive.size || level.objects.some((o) => o.groupId && !alive.has(o.groupId));
  if (!dirty) return level;
  return {
    ...level,
    groups: groups.filter((g) => alive.has(g.id)),
    objects: level.objects.map((o) => {
      if (!o.groupId || alive.has(o.groupId)) return o;
      const rest = { ...o };
      delete rest.groupId;
      return rest;
    }),
  };
}

export function nextGroupName(level: LevelDocument) {
  const used = new Set(groupsOf(level).map((g) => g.name));
  let i = 1;
  while (used.has(`Group ${i}`)) i += 1;
  return `Group ${i}`;
}

/* ---------- transforms ---------- */

const mA = new Matrix4();
const mB = new Matrix4();
const mDelta = new Matrix4();
const vP = new Vector3();
const vS = new Vector3();
const qR = new Quaternion();
const eR = new Euler();
const round = (v: number) => Math.round(v * 10000) / 10000;

export function composeTRS(t: { position: Vec3; rotation: Vec3; scale: Vec3 }, out = new Matrix4()) {
  return out.compose(
    vP.set(...t.position),
    qR.setFromEuler(eR.set(...t.rotation)),
    vS.set(...t.scale),
  );
}

export function decomposeTRS(m: Matrix4, keepScale?: Vec3) {
  m.decompose(vP, qR, vS);
  eR.setFromQuaternion(qR);
  return {
    position: [round(vP.x), round(vP.y), round(vP.z)] as Vec3,
    rotation: [round(eR.x), round(eR.y), round(eR.z)] as Vec3,
    scale: keepScale ?? ([vS.x, vS.y, vS.z].map((v) => round(Math.max(0.01, Math.abs(v)))) as Vec3),
  };
}

/**
 * Move a group to a new pivot: every member gets the same delta
 * (new pivot · old pivot⁻¹). Non-uniform scale of rotated members can't be
 * stored as TRS — it is decomposed (shear dropped), like the gizmo does.
 */
export function transformGroup(level: LevelDocument, groupId: string, pivot: Pick<LevelGroup, "position" | "rotation" | "scale">): LevelDocument {
  const group = groupsOf(level).find((g) => g.id === groupId);
  if (!group) return level;
  mDelta.multiplyMatrices(composeTRS(pivot, mA), composeTRS(group, mB).invert());
  return {
    ...level,
    groups: groupsOf(level).map((g) => (g.id === groupId ? { ...g, ...pivot } : g)),
    objects: level.objects.map((o) => {
      if (o.groupId !== groupId) return o;
      const m = composeTRS(o, mA).premultiply(mDelta);
      return { ...o, ...decomposeTRS(m, UNSCALABLE.has(o.type) ? o.scale : undefined) };
    }),
  };
}

/**
 * Copies of `sources` (already cloned to `copies`, same order): a group whose
 * every member was copied becomes a new group (pivot moved by `offset`);
 * copies of a lone member stay in its group.
 */
export function regroupCopies(
  level: LevelDocument,
  sources: LevelObject[],
  copies: LevelObject[],
  offset: Vec3 = [0, 0, 0],
  groupSource: LevelGroup[] = groupsOf(level),
): { copies: LevelObject[]; groups: LevelGroup[]; mapping: Record<string, string> } {
  const mapping: Record<string, string> = {};
  const newGroups: LevelGroup[] = [];
  const byGroup = new Map<string, LevelObject[]>();
  sources.forEach((s) => s.groupId && byGroup.set(s.groupId, [...(byGroup.get(s.groupId) ?? []), s]));
  byGroup.forEach((copied, groupId) => {
    const group = groupSource.find((g) => g.id === groupId);
    const all = level.objects.filter((o) => o.groupId === groupId);
    // whole group copied (or pasted from the clipboard, where the level may not have it any more)
    if (!group || (all.length && copied.length < all.length)) return;
    const id = crypto.randomUUID();
    mapping[groupId] = id;
    newGroups.push({
      ...group,
      id,
      name: `${group.name} copy`,
      position: [group.position[0] + offset[0], group.position[1] + offset[1], group.position[2] + offset[2]],
    });
  });
  return {
    copies: copies.map((c) => (c.groupId && mapping[c.groupId] ? { ...c, groupId: mapping[c.groupId] } : c)),
    groups: newGroups,
    mapping,
  };
}
