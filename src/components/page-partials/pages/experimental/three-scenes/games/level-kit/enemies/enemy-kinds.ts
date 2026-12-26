import type { RobotWeapon } from "../../../character-controller/rifle/weapons";

/**
 * Every enemy the Level Kit can place, as plain data the editor, the outliner
 * and Play share. To add a kind, add it to `EnemyKind` and give it an entry
 * here. TypeScript then lists each remaining table that needs one: the Play
 * actor (`ENEMY_ACTORS` in level-enemies.tsx) and the editor preview
 * (`PREVIEWS` in enemy-marker.tsx).
 */
export type EnemyKind = "guard" | "stalker" | "robot" | "dummy";

export type EnemyKindInfo = {
  /** Default object name, also the Content Browser label. */
  name: string;
  /** Details → Тип ворога. */
  option: string;
  /** Outliner type column. */
  tag: string;
  /** Content Browser tile. The key is stored in drag data, so keep it stable. */
  content: { key: string; icon: string };
  /** Editor marker and its facing arrow, measured from the feet (m). */
  marker: { color: string; arrow: number };
  /** Hit capsule half height and centre above the feet (m). */
  capsule: { half: number; centre: number };
  /** Breakup effect: blood or metal shards and sparks. */
  remains: "organic" | "metal";
  /** Claw prints on Desert and Sand. */
  footprints: boolean;
  /** Accepts Details → Зброя робота. */
  armed: boolean;
  /** Details note. An armed enemy with a weapon shows the weapon's note instead. */
  hint?: string;
};

export const ENEMY_KINDS: Record<EnemyKind, EnemyKindInfo> = {
  guard: {
    name: "Enemy", option: "Стрілець · AK", tag: "Enemy",
    content: { key: "enemy", icon: "☠" },
    marker: { color: "#ef4444", arrow: 0.55 },
    capsule: { half: 0.77, centre: 1.13 },
    remains: "organic", footprints: false, armed: false,
  },
  stalker: {
    name: "Піщаний Сталкер", option: "Піщаний Сталкер", tag: "Stalker",
    content: { key: "stalker", icon: "♆" },
    marker: { color: "#f59e0b", arrow: 0.78 },
    capsule: { half: 0.95, centre: 1.31 },
    remains: "organic", footprints: true, armed: false,
    hint: "Чує постріли й переслідує гравця стрибками. Коли присідає перед атакою, ухиляйся вбік.",
  },
  robot: {
    name: "Робот-скелет", option: "Робот-скелет", tag: "Robot",
    content: { key: "robot", icon: "⚙" },
    marker: { color: "#ff4085", arrow: 0.78 },
    capsule: { half: 0.68, centre: 1.04 },
    remains: "metal", footprints: false, armed: true,
    hint: "Вистежує гравця на звук пострілів. З розбігу стрибає, а зблизька б’є кігтями. Ухиляйся вбік під час замаху.",
  },
  dummy: {
    name: "Манекен", option: "Манекен для тренувань", tag: "Dummy",
    content: { key: "dummy", icon: "♟" },
    marker: { color: "#e3a13c", arrow: 0.55 },
    capsule: { half: 0.6, centre: 0.96 },
    remains: "organic", footprints: false, armed: false,
    hint: "Рухається й атакує як ворог, якого імітує, але без зброї та без шкоди. Не гине: переступає від ударів, відлітає від удару ногою, падає й підводиться. Панель у Play показує останній удар.",
  },
};

export const ENEMY_KIND_LIST = Object.keys(ENEMY_KINDS) as EnemyKind[];

/** Older saves and the default rifleman have no `enemyKind`. */
export function enemyKindOf(object: { enemyKind?: EnemyKind }): EnemyKind {
  return object.enemyKind ?? "guard";
}

/** How an armed enemy uses each weapon the player can also carry. */
export const ENEMY_WEAPONS: Record<RobotWeapon, { damage: number; range?: number; hint: string }> = {
  /** Per swing. */
  saw: { damage: 35, hint: "Переслідує й атакує зблизька." },
  /** Per round, in four-round bursts within `range` metres. */
  machineGun: { damage: 7, range: 18, hint: "Зупиняється й стріляє чергами." },
};
