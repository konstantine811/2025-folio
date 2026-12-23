import type { Vector3Like } from "three";
import type { LevelDocument, LevelObject } from "../level.types";
import type { GreenhousePart } from "./layout";

const objective = {
  pump: "Знайди насос у насосній",
  drain: "Дочекайся осушення шахти",
  power: "Подай живлення на ліфт зі щита",
  lift: "Дочекайся підйому модуля",
  release: "Відкрий ворота з боку насосної",
  opening: "Ворота відчиняються",
  cart: "Повернися рейками до дрезини",
  board: "Займи місце на дрезині",
  travel: "Дрезина прямує до ліфта",
  load: "Завантаження модуля",
  exit: "Дрезина прямує до виїзду",
  done: "Модуль доставлено",
};
export type Stage = keyof typeof objective;
export const onRailcar = (stage?: Stage) =>
  stage === "travel" || stage === "load" || stage === "exit" || stage === "done";
const actions = {
  mira: "Поговорити з Мірою", pump: "Увімкнути насос", power: "Подати живлення",
  release: "Відкрити ворота", cart: "Запустити дрезину",
};
type Action = keyof typeof actions;
const target = { pump: "pump", power: "switch", release: "release", cart: "cart" } as const;
export type GreenhouseHud = {
  stage: Stage;
  title: string;
  action?: string;
  note?: string;
  distance?: number;
  progress?: number;
};
const clamp = (t: number) => Math.max(0, Math.min(1, t));
const ease = (t: number) => { const u = clamp(t); return u*u*(3-2*u); };
function range(p: Vector3Like, o: LevelObject) {
  const [x, y, z] = o.position;
  return Math.hypot(Math.max(0, Math.abs(x-p.x)-o.scale[0]/2),
    Math.max(0, Math.abs(y-p.y)-o.scale[1]/2), Math.max(0, Math.abs(z-p.z)-o.scale[2]/2));
}

// The moving parts read their rest transforms from the level. Only the Play
// instance owns the waterline, the gate position and the railcar's journey.
export class GreenhouseRun {
  stage: Stage = "pump";
  time = 0;
  drained = 0;
  raised = 0;
  open = 0;
  cartX: number;
  private message = "";
  private radio = 0;

  constructor(readonly parts: Record<"pump" | "switch" | "lift" | "water" | "module"
    | "release" | "gate" | "cart" | "shutter" | "exit", LevelObject> & { mira?: LevelObject }) {
    this.cartX = parts.cart.position[0];
  }

  get riding() { return onRailcar(this.stage); }
  get seatX() { return this.cartX - 1.75; }
  get seatZ() { return this.parts.cart.position[2]; }
  get travelTime() { return Math.max(2, Math.abs(this.loadX - this.parts.cart.position[0])/5.5); }
  get loadX() { return this.parts.lift.position[0] - .9; }
  get exitX() { return this.parts.exit.position[0]; }

  private say(text: string, seconds = 5) {
    this.message = text;
    this.radio = seconds;
  }

  private enter(stage: Stage) {
    this.time = 0;
    this.stage = stage;
  }

  private nearby(p: Vector3Like): Action | undefined {
    if (this.riding || this.stage === "board") return;
    if (this.stage === "pump" && this.parts.mira && range(p, this.parts.mira) < 2.6) return "mira";
    if (this.stage === "release" && p.x < this.parts.release.position[0] - 1.4) return;
    if (this.stage in target) {
      const action = this.stage as keyof typeof target;
      if (range(p, this.parts[target[action]]) < 2.2) return action;
    }
  }

  interact(p: Vector3Like) {
    const action = this.nearby(p);
    if (!action) return false;
    switch (action) {
      case "mira":
        this.say("Міра  /  Насосна за садом. Іди синьою галереєю або повз труби. Внизу є заражений.", 8);
        break;
      case "pump":
        this.enter("drain");
        this.say("Міра  /  Вода спадає. Садівник вийшов на патруль.", 5);
        break;
      case "power":
        this.enter("lift");
        this.say("Міра  /  Пульт воріт біля західного проходу, з боку рейок.");
        break;
      case "release":
        this.enter("opening");
        this.say("Міра  /  Шлях у депо відкрито. Дрезина підхопить модуль на ліфті.");
        break;
      case "cart":
        this.enter("board");
        this.radio = 0;
        break;
    }
    return true;
  }

  // Run at the physics timestep, including the stops at the lift and the exit.
  step(dt: number, p: Vector3Like) {
    this.time += dt;
    this.radio -= dt;
    const t = this.time;
    switch (this.stage) {
      case "drain":
        this.drained = ease(t/3);
        if (this.drained === 1) this.enter("power");
        break;
      case "lift":
        this.raised = ease(t/4);
        if (this.raised === 1) this.enter("release");
        break;
      case "opening":
        this.open = ease(t/1.65);
        if (this.open === 1) this.enter("cart");
        break;
      case "board":
        if (Math.hypot(p.x-this.seatX, p.z-this.seatZ) < .09) this.enter("travel");
        else if (t > 4) {
          this.enter("cart");
          this.say("Підійди до задньої частини дрезини.");
        }
        break;
      case "travel": {
        const start = this.parts.cart.position[0];
        this.cartX = start + (this.loadX-start)*ease(t/this.travelTime);
        if (t >= this.travelTime) this.enter("load");
        break;
      }
      case "load":
        if (t >= 1.3) this.enter("exit");
        break;
      case "exit":
        this.cartX = this.loadX + (this.exitX-this.loadX)*ease(t/4);
        if (t >= 4) this.enter("done");
        break;
    }
  }

  // Raise the load clear of the incoming car, then seat it on the forward deck.
  get cargoHeight() {
    if (this.stage === "travel") return .68 * ease((this.cartX - this.loadX + 12) / 6);
    if (this.stage === "load") return .68 - .45 * ease(this.time / 1.3);
    return this.stage === "exit" || this.stage === "done" ? .23 : 0;
  }

  get cargoTravel() {
    return this.stage === "exit" || this.stage === "done" ? this.cartX - this.loadX : 0;
  }

  hud(p: Vector3Like): GreenhouseHud {
    const action = this.nearby(p);
    const fixture = this.stage in target ? this.parts[target[this.stage as keyof typeof target]] : undefined;
    const progress = this.stage === "drain" ? this.drained : this.stage === "lift" ? this.raised :
      this.stage === "opening" ? this.open : undefined;
    let note = this.radio > 0 ? this.message : undefined;
    if (!note && this.stage === "pump") {
      if (range(p, this.parts.switch) < 2) note = "Щит заблоковано. Спершу осуши шахту.";
      else if (range(p, this.parts.gate) < 3 || range(p, this.parts.cart) < 2)
        note = "Ворота відкриваються з насосної. Обери галерею або сервісний обхід.";
    }
    return { stage: this.stage, title: objective[this.stage], action: action && actions[action], note,
      distance: fixture && Math.ceil(range(p, fixture)), progress: progress === undefined ? undefined : Math.round(progress*100) };
  }
}

export function startGreenhouse(level: LevelDocument) {
  if (level.scenery !== "greenhouse") return;
  const find = (part: GreenhousePart) => level.objects.find(o => o.greenhouse === part);
  const mira = find("mira"), pump = find("pump"), control = find("switch"), lift = find("lift"), water = find("water");
  const module = find("module"), release = find("release"), gate = find("gate"), cart = find("cart");
  const shutter = find("shutter"), exit = find("exit");
  // Deleted fixtures turn the edited copy into a free blockout, never a broken objective.
  if (pump && control && lift && water && module && release && gate && cart && shutter && exit)
    return new GreenhouseRun({ mira, pump, switch: control, lift, water, module, release, gate, cart, shutter, exit });
}
