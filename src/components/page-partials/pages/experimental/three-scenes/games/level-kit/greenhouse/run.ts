import type { Vector3Like } from "three";
import type { LevelDocument, LevelObject } from "../level.types";
import { railway, type GreenhousePart } from "./layout";
import { YARD } from "./landmarks";
import { FLATBED, LANDING, relative, TAIL } from "./deck";
import { FIRST_WAVE, Pursuit } from "./pursuit";
import type { RailPose, Route } from "./route";
import { Horde, type BunkerParts } from "./horde";
import { insideCabin, panelPosition } from "./cabin";
import { STRATA } from "./landmarks";
import { spawnFromLevel } from "../level-objects";

const objective = {
  wake: "Відчини двері шлюзу",
  purge: "Розблокуй ліфт",
  hoist: "Увімкни ліфт",
  ascent: "Підйом на поверхню",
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
  exit: "Виїзд на перегін",
  ride: "Перегін до станції",
  key: "Знайди ключ у диспетчерській",
  unlock: "Відкрий ворота перегону",
  parting: "Ворота перегону відчиняються",
  return: "Повернися на дрезину",
  reboard: "Займи місце на дрезині",
  onward: "Дрезина прямує далі",
  done: "Перегін відкрито",
};
export type Stage = keyof typeof objective;
/** Before the lift reaches the lookout. The greenhouse above is still asleep. */
export const bunkerBlackout = (stage?: Stage) =>
  stage === "wake" || stage === "purge" || stage === "hoist";
export const underground = (stage?: Stage) => bunkerBlackout(stage) || stage === "ascent";
export const onRailcar = (stage?: Stage) =>
  stage === "travel" || stage === "load" || stage === "exit" || stage === "ride" || stage === "onward" || stage === "done";
const actions = {
  wake: "Відчинити двері", hoist: "Запустити ліфт",
  mira: "Поговорити з Мірою", pump: "Увімкнути насос", power: "Подати живлення",
  release: "Відкрити ворота", cart: "Запустити дрезину", key: "Взяти ключ", unlock: "Відкрити ворота перегону",
  return: "Запустити дрезину", inspect: "Оглянути замок", log: "Прочитати журнал зміни", medkit: "Взяти аптечку",
};
type Action = keyof typeof actions;
const target = { wake: "hatch", hoist: "hoist", pump: "pump", power: "switch", release: "release", cart: "cart", key: "key", unlock: "lock", return: "cart" } as const;
/** Controller speeds on foot in this mission, before linear damping (m/s). */
export const GREENHOUSE_SPRINT = { pilot: 5.6, hub: 9.6 };
/** Metres per second on the open line, and how hard the car pulls away and brakes. */
const CRUISE = 10, PULL = 1.2, BRAKE = 1.5;
/** The car waits this far short of the junction gate. */
const STANDOFF = 14;
export type GreenhouseHud = {
  stage: Stage;
  title: string;
  action?: string;
  note?: string;
  onFoot?: boolean;
  kills?: number;
  /** Kills still needed to unlock the lift. The tunnels keep feeding the hall. */
  left?: number;
  endless?: boolean;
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
  /** Metres run along the line beyond the lift, and the current speed. */
  distance = 0;
  speed = 0;
  /** The junction gate, 0 shut to 1 raised. */
  unlocked = 0;
  hasKey = false;
  healed = false;
  /** The module rides on the car from the lift onwards. */
  laden = false;
  onFoot = false;
  secured = 0;
  railKills = 0;
  get kills() { return (this.horde?.kills ?? 0) + this.railKills; }
  readonly pursuit = new Pursuit();
  /** The bunker door, 0 shut to 1 raised, and metres the lift has climbed. */
  doorOpen = 0;
  hallSeconds = 0;
  lift = 0;
  liftSpeed = 0;
  readonly horde?: Horde;
  /** Set when the lift arrives: the pilot now returns to the lookout. */
  surface?: [number, number, number];
  /** Where the pilot returns after a death, once the car has reached the junction. */
  checkpoint?: [number, number, number];
  readonly route: Route;
  private readonly halt: number;
  private message = "";
  private radio = 0;

  constructor(readonly parts: Record<"pump" | "switch" | "lift" | "water" | "module"
    | "release" | "gate" | "cart" | "shutter" | "exit" | "barrier" | "lock" | "key", LevelObject>
    & Partial<Record<"mira" | "log" | "medkit" | "exitRail" | "hatch" | "hoist" | "cage" | "headRail", LevelObject>>,
    bunker?: BunkerParts) {
    if (bunker) {
      this.horde = new Horde(this.pursuit.pack, bunker);
      this.stage = "wake";
    }
    this.cartX = parts.cart.position[0];
    this.route = railway(this.loadX, parts.cart.position[2]);
    this.halt = this.route.nearest(parts.barrier.position[0], parts.barrier.position[2]) - STANDOFF;
  }

  /** Height of the bunker lift's travel. */
  get depth() { const c = this.parts.cage; return c && this.horde ? -(c.position[1] + c.scale[1]/2) : 0; }
  get packLive() { return this.stage === "ride" || (!!this.horde && underground(this.stage)); }
  get riding() { return onRailcar(this.stage) && !this.onFoot; }
  get freeDeck() { return this.riding && (this.stage === "ride" || this.stage === "onward"); }
  get entrance() { return this.halt + STANDOFF - YARD; }
  get grille() { return this.entrance + .35; }
  get canJumpOff() { return this.stage === "ride" && this.distance >= LANDING && this.distance < this.entrance; }

  groundPosition(p: Vector3Like) {
    const s = this.route.nearest(p.x,p.z);
    return { s, side: relative(p,this.route.at(s)).side };
  }
  /** The car's centre and heading. Inside the greenhouse it keeps to the X axis. */
  get pose(): RailPose {
    return this.laden ? this.route.at(this.distance) : { x: this.cartX, z: this.parts.cart.position[2], dx: 1, dz: 0 };
  }
  get seatX() { const p = this.pose; return p.x + (FLATBED.center+1) * p.dx; }
  get seatZ() { const p = this.pose; return p.z + (FLATBED.center+1) * p.dz; }
  get travelTime() { return Math.max(2, Math.abs(this.loadX - this.parts.cart.position[0])/5.5); }
  get loadX() { return this.parts.lift.position[0] - .9; }
  get exitX() { return this.parts.exit.position[0]; }
  /** Metres left to the next stop while the car is running. */
  get remaining() { return (this.stage === "onward" ? this.route.length : this.halt) - this.distance; }

  // Pull away, cruise and brake to a stand exactly on the mark.
  private roll(dt: number, stop: number) {
    const left = stop - this.distance;
    this.speed = Math.min(this.speed + PULL*dt, CRUISE, Math.sqrt(2*BRAKE*left) + .25);
    this.distance = Math.min(stop, this.distance + this.speed*dt);
    if (this.distance < stop) return false;
    this.speed = 0;
    return true;
  }

  // The car is a box along the line: reach it where it stands, not where it is stored.
  private reach(p: Vector3Like, o: LevelObject) {
    if (o !== this.parts.cart) return range(p, o);
    const { x, z } = this.pose;
    const tail = { ...o, position: [x + FLATBED.center, o.position[1], z] as [number,number,number],
      scale: [FLATBED.length,o.scale[1],FLATBED.width] as [number,number,number] };
    return Math.min(range(p, { ...o, position: [x, o.position[1], z] }), range(p, tail));
  }

  private say(text: string, seconds = 5) {
    this.message = text;
    this.radio = seconds;
  }

  private enter(stage: Stage) {
    this.time = 0;
    this.stage = stage;
  }

  private aboardLift(p: Vector3Like) {
    const cage = this.parts.cage;
    if (!cage || !insideCabin(cage,p.x,p.z,.4)) return false;
    const height = p.y - (cage.position[1] + cage.scale[1]/2 + this.lift);
    return height > 0 && height < 2.1;
  }

  private nearby(p: Vector3Like): Action | undefined {
    if (onRailcar(this.stage) || this.stage === "board" || this.stage === "reboard") return;
    if (this.stage === "hoist" && !this.aboardLift(p)) return;
    if (this.stage === "pump" && this.parts.mira && range(p, this.parts.mira) < 2.6) return "mira";
    if (this.stage === "release" && p.x < this.parts.release.position[0] - 1.4) return;
    if (this.stage in target) {
      const action = this.stage as keyof typeof target, fixture = this.parts[target[action]];
      if (fixture && this.reach(p, fixture) < 2.2) return action;
    }
    if (!this.checkpoint) return;
    const { lock, log, medkit } = this.parts;
    if (this.stage === "key" && lock && range(p, lock) < 2.2) return "inspect";
    if (log && range(p, log) < 2.2) return "log";
    if (medkit && !this.healed && range(p, medkit) < 2) return "medkit";
  }

  interact(p: Vector3Like, needsHealing = true) {
    const action = this.nearby(p);
    if (!action) return false;
    switch (action) {
      case "wake":
        this.enter("purge");
        this.radio = 0;
        break;
      case "hoist":
        this.enter("ascent");
        this.say("Міра  /  Сімдесят два метри породи. Дивись, що тут поховано.", 6);
        break;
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
      case "inspect":
        this.say("Замок воріт. Потрібен ключ диспетчера. Кабель від замка веде до складу.", 6);
        break;
      case "log":
        this.say("Журнал  /  День 41. Вони вилазять із води на світло. Ворота зачинили зсередини, ключ на столі в диспетчера. Склад більше не наш.", 10);
        break;
      case "medkit":
        if (!needsHealing) {
          this.say("Здоров’я повне. Аптечка залишиться тут.", 3);
          break;
        }
        this.healed = true;
        this.say("Здоров’я відновлено.", 3);
        break;
      case "key":
        this.hasKey = true;
        this.enter("unlock");
        this.say("Міра  /  Ключ у тебе. Замок біля воріт, з боку колії.");
        break;
      case "unlock":
        this.enter("parting");
        this.say("Міра  /  Механізм старий. Дай йому час.");
        break;
      case "return":
        this.enter("reboard");
        this.radio = 0;
        break;
    }
    return true;
  }

  // The lift and the station are stops. The old exit is only a camera hand-off.
  step(dt: number, p: Vector3Like) {
    this.time += dt;
    this.radio -= dt;
    const t = this.time;
    if (this.horde && this.stage !== "wake" && underground(this.stage)) {
      this.hallSeconds += dt;
      this.doorOpen = Math.min(1, this.hallSeconds / 1.5);
    }
    switch (this.stage) {
      case "purge":
        if (!this.horde!.remaining) {
          this.enter("hoist");
          this.say("Міра  /  Ліфт розблоковано! Пульт у кабіні, праворуч від входу.", 6);
        }
        break;
      case "ascent": {
        const before = this.lift, left = this.depth - before;
        this.liftSpeed = Math.min(this.liftSpeed + .7*dt, 2.6, Math.sqrt(1.6*left) + .12);
        this.lift = Math.min(this.depth, before + this.liftSpeed*dt);
        for (const [at, line] of [[STRATA.fossil - 7, "Міра  /  Хребет у породі. Він старший за бункер на мільйони років."],
          [STRATA.hull - 7, "Міра  /  Корпус корабля. У реєстрі «Обрію» такого немає."],
          [STRATA.crystals - 7, "Міра  /  Кристали світяться самі. Не чіпай стін."],
          [STRATA.roots - 6, "Міра  /  Це коріння Теплиці. Майже вдома."]] as const) {
          if (before < at && this.lift >= at) this.say(line, 6);
        }
        if (this.lift === this.depth) {
          this.liftSpeed = 0;
          this.horde!.clear();
          const c = this.parts.cage!;
          this.surface = [c.position[0] + c.scale[0]/2 + 3, 1.4, c.position[2]];
          this.enter("pump");
          this.say("Міра  /  Ти нагорі. Перед тобою Теплиця №9. Насосна за садом.", 8);
        }
        break;
      }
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
        else if (t > 5) {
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
        if (t >= 1.3) {
          this.laden = true;
          this.enter("exit");
        }
        break;
      case "exit":
      case "ride": {
        const arrived = this.roll(dt, this.halt);
        // Start with the pilot clear of the bars. If they vault back over
        // the rising grille, keep the entrance open for another attempt.
        const inside = !this.onFoot || this.route.nearest(p.x,p.z) >= (this.secured ? this.grille : this.entrance + 2);
        if (!inside) this.secured = 0;
        if (inside && this.distance + TAIL >= this.entrance + 1)
          this.secured = Math.min(1, this.secured + dt*1.4);
        if (arrived) {
          // If the car arrived first, let the grille and the walking camera
          // finish their travel together before handing off to the station.
          if (this.secured < 1) break;
          this.onFoot = false;
          const [x, z] = this.route.beside(this.distance - 2, -2.6);
          this.checkpoint = [x, this.parts.cart.position[1] + 1.4, z];
          this.enter("key");
          this.say("Міра  /  Ворота перегону зачинені. Кабель від замка веде до диспетчерської.", 8);
        } else if (this.stage === "exit" && this.distance > this.exitX - this.loadX + 4) {
          this.enter("ride");
          this.say("Міра  /  За аркою ліс. Стеж за узбіччями й тримай зброю напоготові.", 4);
        }
        break;
      }
      case "parting":
        this.unlocked = ease(t/7);
        if (this.unlocked === 1) this.enter("return");
        break;
      case "reboard":
        if (Math.hypot(p.x-this.seatX, p.z-this.seatZ) < .09) {
          this.enter("onward");
          this.say("Міра  /  За поворотом має бути Теплиця №10.", 7);
        } else if (t > 6) {
          this.enter("return");
          this.say("Підійди до задньої частини дрезини.");
        }
        break;
      case "onward":
        if (this.roll(dt, this.route.length)) this.enter("done");
        break;
    }
  }

  // Raise the load clear of the incoming car, then seat it on the forward deck.
  get cargoHeight() {
    if (this.stage === "travel") return .68 * ease((this.cartX - this.loadX + 12) / 6);
    if (this.stage === "load") return .68 - .45 * ease(this.time / 1.3);
    return this.laden ? .23 : 0;
  }

  hud(p: Vector3Like): GreenhouseHud {
    const action = this.nearby(p);
    const fixture = this.stage in target ? this.parts[target[this.stage as keyof typeof target]] : undefined;
    const progress = this.stage === "drain" ? this.drained : this.stage === "lift" ? this.raised :
      this.stage === "opening" ? this.open : this.stage === "parting" ? this.unlocked : undefined;
    const running = this.stage === "ride" || this.stage === "onward";
    let note = this.radio > 0 ? this.message : undefined;
    if (this.horde && underground(this.stage)) {
      const aboard = this.aboardLift(p);
      if (this.stage === "purge" && !this.horde.alerted)
        return { stage:this.stage, title:"Пройди до ліфта" };
      if (this.stage === "purge" && this.horde.calling)
        return { stage:this.stage, title:"Пройди до ліфта", note:this.horde.answering
          ? "Із глибини лунають крики…" : this.horde.pack[0].alive ? "Він тебе помітив!" : "Вони почули постріл…" };
      if (this.stage === "wake" && !note) note = "Шлюз навпроти вікна. Підійди до дверей і натисни E.";
      if (this.stage === "purge" && aboard) note = "Ліфт заблоковано. Заражені можуть забігти в кабіну!";
      if (this.stage === "hoist" && aboard && !action) note = "Підійди до пульта в кабіні.";
      const title = this.stage === "hoist" && !aboard ? "Зайди в ліфт" : objective[this.stage];
      return { stage: this.stage, title, action: action && actions[action], note,
        kills: this.stage === "wake" ? undefined : this.kills,
        left: this.stage === "purge" ? this.horde.remaining : undefined,
        endless: this.horde.hasTunnels && (this.stage === "purge" || this.stage === "hoist"),
        distance: this.stage === "ascent" ? Math.ceil(this.depth - this.lift) :
          fixture && this.stage !== "purge" ? Math.ceil(this.reach(p, fixture)) : undefined };
    }
    if (this.stage === "ride") {
      const chase = this.distance >= FIRST_WAVE && this.distance < this.entrance + 10;
      if (this.onFoot) {
        const left = this.secured ? 0 : this.entrance + 2 - this.route.nearest(p.x,p.z);
        const title = left > 0 ? "Біжи колією до станції" :
          this.remaining > 0 ? "Дочекайся дрезини у дворі" : "Захисна решітка зачиняється";
        return { stage: this.stage, title,
          onFoot: true, kills: this.kills, distance: Math.max(0,Math.ceil(left)),
          note: left > 0 ? "Shift · біг   /   Через проїзд між огорожами!" : undefined };
      }
      if (chase) {
        if (this.distance < 160) note = "Міра  /  Заражені з обох боків!  1 · зброя   ПКМ · приціл   ЛКМ · вогонь";
        else if (this.distance < 226) note = "R · перезарядка    /    Рух до борту + пробіл · зістрибнути. Внизу небезпечно!";
        return { stage: this.stage, title: "Відбийся від орди", kills: this.kills, distance: Math.ceil(this.remaining), note };
      }
      if (!note && this.distance < FIRST_WAVE) note = "WASD · рух по платформі     /     1 · зброя";
      if (this.secured && this.kills) note = "Міра  /  Перевір магазин, поки гальмуємо. Бачу рух на складі.";
    }
    if (!note && this.stage === "pump") {
      if (range(p, this.parts.switch) < 2) note = "Щит заблоковано. Спершу осуши шахту.";
      else if (range(p, this.parts.gate) < 3 || range(p, this.parts.cart) < 2)
        note = "Ворота відкриваються з насосної. Обери галерею або сервісний обхід.";
    }
    const title = objective[this.stage];
    return { stage: this.stage, title, action: action && actions[action], note,
      distance: running ? Math.ceil(this.remaining) : fixture && Math.ceil(this.reach(p, fixture)), progress: progress === undefined ? undefined : Math.round(progress*100) };
  }
}

export function startGreenhouse(level: LevelDocument) {
  if (level.scenery !== "greenhouse") return;
  const find = (part: GreenhousePart) => level.objects.find(o => o.greenhouse === part);
  const mira = find("mira"), pump = find("pump"), control = find("switch"), lift = find("lift"), water = find("water");
  const module = find("module"), release = find("release"), gate = find("gate"), cart = find("cart");
  const shutter = find("shutter"), exit = find("exit");
  // The original lookout rail spans the far end of the deck. It retracts for the train.
  const exitRail = exit && level.objects.find(o => o.greenhouse === "fence" &&
    Math.abs(o.position[0] - exit.position[0] - exit.scale[0]/2) < .05 &&
    Math.abs(o.position[2] - exit.position[2]) < .05 && Math.abs(o.scale[0] - exit.scale[2]) < .05);
  // The bunker is optional. With the start marker above ground the sortie begins at the lookout.
  const cell = find("cell"), vault = find("vault"), hatch = find("hatch"), panel = find("hoist"), cage = find("cage");
  // A moved cage or an older custom panel must still be usable. Fit it
  // to the cabin in Play without rewriting the author's level.
  const hoist = panel && cage && (!insideCabin(cage,panel.position[0],panel.position[2],.4) ||
    Math.abs(panel.position[1] - cage.position[1]) > 2)
    ? { ...panel, position: panelPosition(cage) } : panel;
  const bunker = cell && vault && hatch && hoist && cage && spawnFromLevel(level)[1] < cage.position[1] + 20
    ? { cell, vault, hatch, hoist, cage, pillars: level.objects.filter(o => o.greenhouse === "pillar"),
      vents: level.objects.filter(o => o.greenhouse === "vent") } : undefined;
  // The lookout rail beside the pit drops when the lift comes level with the deck.
  const headRail = cage && level.objects.find(o => o.greenhouse === "fence" && Math.abs(o.position[1]) < .2 &&
    Math.abs(o.position[0] - cage.position[0] - cage.scale[0]/2) < .05 &&
    Math.abs(o.position[2] - cage.position[2]) < .05 && o.scale[0] > cage.scale[2]);
  const barrier = find("barrier"), lock = find("lock"), key = find("key"), log = find("log"), medkit = find("medkit");
  // Deleted fixtures turn the edited copy into a free blockout, never a broken objective.
  if (pump && control && lift && water && module && release && gate && cart && shutter && exit && barrier && lock && key)
    return new GreenhouseRun({ mira, pump, switch: control, lift, water, module, release, gate, cart, shutter, exit,
      barrier, lock, key, log, medkit, exitRail, hatch, hoist, cage, headRail }, bunker);
}
