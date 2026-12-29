import { create } from "zustand";
import type { TargetHit } from "../../../character-controller/rifle/rifle-targets";
import { isBlade, WEAPONS, type Weapon } from "../../../character-controller/rifle/weapons";

/** Who takes the blows: a plain mannequin, or the dressed hero of the game. */
export const DUMMY_LOOKS = { wood: "Манекен", pilot: "Герой" } as const;
export type DummyLook = keyof typeof DUMMY_LOOKS;

/** Whose mind and movement a dummy borrows. It carries no weapon and does no harm. */
export const DUMMY_ROLES = {
  guard: "Стрілець", stalker: "Піщаний Сталкер", robot: "Робот-скелет",
  stroll: "Мирний, гуляє", stay: "Мирний, тримається свого місця", none: "Нікого, стоїть на місці",
} as const;
export type DummyRole = keyof typeof DUMMY_ROLES;
/** Those the hero only touches in passing, with a hand or a shoulder. */
export const isPeaceful = (role: DummyRole) => role === "stroll" || role === "stay" || role === "none";

/** What Details offers for a training dummy. */
export type DummySettings = {
  role: DummyRole;
  look: DummyLook;
  /** Kilograms. A heavier body moves less from the same blow. */
  mass: number;
  /** 0–1: how much push it takes before losing its footing. */
  balance: number;
  /** 0–2: how firmly the muscles hold the pose. */
  muscle: number;
  /** Multiplies the push of every weapon. */
  force: number;
  /** Seconds on the ground before getting up. 0 keeps it down. */
  rise: number;
  blood: boolean;
};

export const DUMMY: DummySettings = { role: "guard", look: "wood", mass: 80, balance: 0.5, muscle: 1, force: 1, rise: 1.5, blood: true };

export const DUMMY_FIELDS: { key: Exclude<keyof DummySettings, "blood" | "look" | "role">; label: string; min: number; max: number; step: number; unit: string; title: string }[] = [
  { key: "mass", label: "Вага", min: 30, max: 200, step: 5, unit: "кг", title: "Важчого важче зрушити й повалити" },
  { key: "balance", label: "Стійкість", min: 0, max: 1, step: 0.05, unit: "", title: "Скільки поштовху витримає, перш ніж упасти" },
  { key: "muscle", label: "М’язи", min: 0.1, max: 2, step: 0.05, unit: "×", title: "Менше: тіло м’яке й довго хитається. Більше: швидко повертається в стійку" },
  { key: "force", label: "Сила ударів", min: 0, max: 4, step: 0.1, unit: "×", title: "Множник поштовху від усієї зброї" },
  { key: "rise", label: "Лежить", min: 0, max: 10, step: 0.5, unit: "с", title: "Через скільки секунд підводиться. 0: не підводиться" },
];

export const dummySettings = (saved?: Partial<DummySettings>): DummySettings => ({ ...DUMMY, ...saved });

const KICK = 230, FOLLOW = 180;
/** The two heavy cuts already push. The throw that follows them adds less. */
export const kickImpulse = (heavyCut: boolean) => heavyCut ? FOLLOW : KICK;

/** Momentum of a blow in newton-seconds, by what delivered it. Larger than
 * life, so that one rifle round can be seen in the shoulders. */
export function blowOf({ blade, saw, damage = 10 }: TargetHit, weapon: Weapon) {
  if (blade) return { name: WEAPONS[weapon].name, impulse: damage * 3.2 };
  if (weapon === "saw" && saw) return { name: WEAPONS.saw.name, impulse: damage * 3 };
  if (damage <= WEAPONS.flamethrower.damage) return { name: "Вогонь", impulse: 1.5 };
  if (isBlade(weapon) || damage !== WEAPONS[weapon].damage) return { name: "Вибух", impulse: damage * 5.5 };
  return { name: WEAPONS[weapon].name, impulse: damage * 2.2 };
}

const PARTS: [RegExp, string][] = [
  [/head|neck/i, "Голова"], [/hand/i, "Кисть"], [/forearm/i, "Передпліччя"], [/arm/i, "Плече"], [/shoulder/i, "Плече"],
  [/upleg/i, "Стегно"], [/foot|toe/i, "Стопа"], [/leg/i, "Гомілка"], [/hips/i, "Таз"],
];
export function partName(bone = "") {
  const name = PARTS.find(([match]) => match.test(bone))?.[1] ?? "Торс";
  const side = /left/i.test(bone) ? " · ліва сторона" : /right/i.test(bone) ? " · права сторона" : "";
  return name + side;
}

export type DummyResult = "стоїть" | "відступає" | "відлітає" | "падає" | "лежить";
export type DummyBlow = {
  id: string; name: string; weapon: string; part: string;
  damage: number; impulse: number; result: DummyResult;
  /** Footing left after the blow, 0–1. */
  poise: number;
};
/** The latest blow for the Play panel, and how many landed in the current series. */
export const useDummyBlow = create<{ blow: DummyBlow | null; series: number; total: number }>(() => ({ blow: null, series: 0, total: 0 }));
