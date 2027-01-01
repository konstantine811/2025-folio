import { GRIP, setTrack, type Motion, type PoseId, type PoseLibrary } from "../three-scenes/character-controller/character-animation/pose-corrections";
import type { RifleClipName } from "../three-scenes/character-controller/rifle/rifle-config";
import type { PlayCharacter } from "../three-scenes/games/level-kit/use-level-editor-store";

export type Gear = "rifle" | "torch" | "free";
export type Focus = "body" | "upper" | "right" | "left";
export type EditMode = "rotation" | "shift";

// The draw and holster reaches play over these poses and have no pose of their own to correct.
const rifleTitles: Record<Exclude<RifleClipName, "draw" | "holster" | "beltDraw" | "beltStow">, string> = {
  idle: "Зброя напоготові", aimIdle: "Прицілювання", fire: "Постріл", aimWalk: "Ходьба з прицілом",
  walk: "Ходьба", run: "Біг", sprint: "Спринт", air: "У повітрі", reload: "Перезаряджання",
  aimWalkFwdLeft: "Приціл · вперед-ліворуч", aimWalkLeft: "Приціл · ліворуч", aimWalkBackLeft: "Приціл · назад-ліворуч",
  aimWalkBack: "Приціл · назад", aimWalkBackRight: "Приціл · назад-праворуч", aimWalkRight: "Приціл · праворуч",
  aimWalkFwdRight: "Приціл · вперед-праворуч",
};

const motions: Record<Motion, string> = {
  idle: "На місці", walk: "Ходьба", run: "Біг", air: "У повітрі",
};

export function poseChoices(character: PlayCharacter, gear: Gear): { id: PoseId; label: string }[] {
  if (gear === "rifle") return (Object.keys(rifleTitles) as (keyof typeof rifleTitles)[]).map(name => ({
    id: `rifle.${name}`, label: rifleTitles[name],
  }));
  const clips = (Object.keys(motions) as Motion[]).filter(m => m !== "walk" || character === "obrii");
  if (gear === "free") return clips.map(m => ({ id: `free.${m}`, label: motions[m] }));
  return [
    ...clips.filter(m => m !== "air").map(m => ({ id: `lit.${m}` as const, label: `Світити · ${motions[m].toLowerCase()}` })),
    ...clips.map(m => ({ id: `torch.${m}` as const, label: `Нести · ${motions[m].toLowerCase()}` })),
  ];
}

export function gearOf(id: PoseId): Gear {
  return id.startsWith("rifle.") ? "rifle" : /^(lit|torch)\./.test(id) ? "torch" : "free";
}

export const canAim = (id: PoseId) => id.startsWith("lit.") || id.startsWith("rifle.aim") || id === "rifle.fire";

export type HandSide = "left" | "right";
export const isFinger = (name: string) => /(?:hand|finger)(?:thumb|index|middle|ring|pinky)[123]$/.test(name);

/** Clear both the shared and individual corrections, including keys. */
export function resetFingers(poses: PoseLibrary, character: PlayCharacter, pose: PoseId, side: HandSide) {
  let next = poses;
  for (const name of Object.keys(poses[character]?.[pose] ?? {})) {
    if (name.startsWith(side) && isFinger(name)) next = setTrack(next, character, pose, name);
  }
  return next;
}

const fingers: Record<string, [string, string]> = {
  thumb: ["Великий", "#ffba65"],
  index: ["Вказівний", "#57d5ff"],
  middle: ["Середній", "#64e7af"],
  ring: ["Безіменний", "#bd9aff"],
  pinky: ["Мізинець", "#ff8ca9"],
};

export function fingerRows(side: HandSide, pilot: boolean) {
  return Object.entries(fingers).map(([name, [label, color]]) => {
    const prefix = side + (pilot || name === "thumb" ? "hand" : "finger") + name;
    return { label, color, joints: [1, 2, 3].map(i => prefix + i) };
  });
}

export const arm: Record<string, string> = {
  hand: "Кисть", forearm: "Передпліччя", arm: "Плече", shoulder: "Ключиця",
};

export const body: Record<string, string> = {
  head: "Голова", neck: "Шия", spine2: "Груди", spine1: "Спина", spine: "Поперек", hips: "Таз",
  leftupleg: "Ліве стегно", rightupleg: "Праве стегно", leftleg: "Ліва гомілка", rightleg: "Права гомілка",
  leftfoot: "Ліва стопа", rightfoot: "Права стопа", lefttoebase: "Лівий носок", righttoebase: "Правий носок",
};

export const sideOf = (name: string) => name in body ? "body" : name.startsWith("right") ? "right" : name.startsWith("left") ? "left" : "item";
export function boneLabel(name: string, pilot: boolean, item = "Предмет") {
  const side = sideOf(name);
  if (side === "item") return name === GRIP ? item + (item === "Ліхтарик" ? " + рука" : " + руки") : item;
  if (side === "body") return body[name];
  const bone = name.slice(side.length);
  const finger = bone.slice(0, -1).replace(/^(hand|finger)/, "");
  const label = arm[bone] ?? (!pilot && bone.startsWith("handindex") ? "Чотири разом" : fingers[finger]?.[0]) + " · " + bone.slice(-1);
  return (side === "left" ? "Ліва" : "Права") + " / " + label;
}
