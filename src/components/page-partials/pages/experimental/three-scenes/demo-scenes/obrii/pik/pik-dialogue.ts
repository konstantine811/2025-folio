import type { PikLearning } from "./pik-learning";
import type { PikBrain } from "./pik-brain";
import { MathUtils, Vector3, type Camera } from "three";
import { destinations, type Area, type Expedition } from "../ship/expedition";
import type { CompanionTrail } from "./companion-trail";
import { pikRemarks } from "./pik-remarks";

// Clip stems and subtitles stay paired.
export const pikLines = {
  wake: "Я Пік! Іду за тобою. Розвернися й прямуй до шлюзу за кріслом.",
  door: "Шлюз замкнено. Бачиш термінал праворуч від дверей?",
  reader: "Ось він. Підтвердь доступ на екрані.",
  unlock: "Доступ є. Відчиняю шлюз.",
  passage: "До порталу йди прямо коридором, а потім угору сходами.",
  bay: "Портал знеструмлено. Пульт ліворуч від кільця.",
  power: "Увімкни живлення порталу на цьому пульті.",
  choose: "Усе працює! Обери світ.",
  back: "Повернися до пульта й обери світ.",
  cubes: "Кубічний світ. Піднімайся до центру кільця.",
  magic: "Світ магії. Піднімайся до центру кільця.",
  code: "Codeworlds. Піднімайся до центру кільця.",
  enter: "Перехід стабільний. Рушаймо!",
  creator: "Це портфоліо Костянтина Абрамкіна. Він створює карти й тривимірні світи для браузера. Ти зараз в одному з них.",
  fields: "Бачиш третю голограму? Костянтин розмістив на одній карті вісім тисяч полів. Там навіть видно, як рухається техніка.",
  guide: "Я Пік, бортовий помічник «Обрію». Знаю код від кожних дверей. Але до кнопок мені не дотягнутися.",
  radio: "У радіорубці грає «Далека орбіта». Я під неї вчуся танцювати. Поки що виходить тільки марширувати.",
} as const;

export const pikText: Record<PikCue, string> = { ...pikLines, ...pikRemarks };
export type PikCue = keyof typeof pikLines | keyof typeof pikRemarks;
export const pikTopics = [
  { title: "Про Костянтина", memory: "creatorTalks", stories: ["creator", "fields"] },
  { title: "Про Піка", memory: "pikTalks", stories: ["guide", "radio"] },
] as const;
export type PikStory = typeof pikTopics[number]["stories"][number];

export function guidance(state: Expedition, area: Area): PikCue | undefined {
  if (!state.online || state.door === "approaching") return;
  if (state.door === "opening") return "unlock";
  if (state.door === "locked") {
    if (area === "bridge") return "wake";
    if (area === "reader") return "reader";
    if (area === "door") return "door";
    return;
  }
  if (area === "door" || area === "reader" || area === "cabins") return "passage";
  if (area !== "bay" && area !== "console" && area !== "gate") return;
  if (state.terminal === "approach") return;
  if (state.terminal === "choose") return area === "console" ? "choose" : "back";
  if (state.portal === "off") return area === "console" ? "power" : "bay";
  return area === "gate" ? "enter" : (state.routes ?? destinations)[state.portal]?.cue;
}

// Shared by the animated head, the listener and the DOM. Project into the
// canvas's CSS pixels, independently of DPR, without React updates per frame.
export class PikLink {
  readonly position = new Vector3();
  readonly head = new Vector3();
  motion?: CompanionTrail;
  brain?: PikBrain;
  learning?: PikLearning;
  neckYaw = 0;
  neckPitch = 0;
  readonly bubble = { current: null as HTMLDivElement | null };
  cue?: PikCue;
  level = 0;
  speaking = false;
  choosingTopic = false;
  private side = 1;
  private width = 0;
  private height = 0;
  private menu?: { left: number; top: number };
  private banners = { bottom: 0, checked: 0 };
  private readonly screen = new Vector3();

  project(camera: Camera, width: number, height: number) {
    const el = this.bubble.current;
    if (!el || !this.cue) return;
    camera.updateMatrixWorld();
    const p = this.screen.copy(this.head);
    p.y += .34;
    p.project(camera);
    const local = Math.abs(p.x) < .98 && Math.abs(p.y) < .98 && Math.abs(p.z) <= 1
      && camera.position.distanceToSquared(this.head) < 100;
    const mode = local ? "near" : "radio";
    // Measure only on a new line, a layout change or a switch to radio.
    const layout = `${this.cue}/${mode}/${width}/${height}`;
    if (el.dataset.layout !== layout) {
      el.dataset.layout = layout;
      el.dataset.mode = mode;
      this.width = el.offsetWidth;
      this.height = el.offsetHeight;
      const menu = el.ownerDocument?.querySelector("[data-site-menu]")?.getBoundingClientRect();
      const deck = el.offsetParent?.getBoundingClientRect();
      this.menu = menu && deck ? { left: menu.left - deck.left - 10, top: menu.top - deck.top - 10 } : undefined;
    }
    const x = (1 + p.x) * width / 2, y = (1 - p.y) * height / 2;
    const w = this.width, h = this.height;
    // Clear of the alarm banner and the PA subtitle when they show (checked a few times a second).
    const now = Date.now();
    if (now - this.banners.checked > 250) {
      this.banners.checked = now;
      const deck = el.offsetParent?.getBoundingClientRect();
      this.banners.bottom = 0;
      if (deck) for (const banner of el.ownerDocument.querySelectorAll(".obrii-alarm, .obrii-pa")) {
        this.banners.bottom = Math.max(this.banners.bottom, banner.getBoundingClientRect().bottom - deck.top + 8);
      }
    }
    const top = Math.max(height <= 490 ? 50 : 72, this.banners.bottom);
    const reserve = this.cue === "choose" ? Math.min(310, height * .65) : Math.min(175, height * .34);
    if (Math.abs(p.x) > .14) this.side = Math.sign(p.x);
    // Leave the centre line of sight clear when PIK follows behind the pilot.
    const shift = Math.min(w * .64, Math.max(0, (width - w - 30) / 2));
    // Keep the full subtitle clear of the floating menu. On narrow screens
    // extend the leader upwards instead of squeezing the text into a column.
    let right = width - 12, bottom = height - reserve;
    if (this.menu) {
      if (this.menu.left >= w + 12) right = this.menu.left;
      else bottom = Math.min(bottom, this.menu.top);
    }
    const left = local ? MathUtils.clamp(x - w/2 + shift * this.side, 12, right - w) : (width - w) / 2;
    const up = local ? MathUtils.clamp(y - h - 46, top, Math.max(top, bottom - h)) : top;
    el.style.transform = `translate3d(${Math.round(left)}px,${Math.round(up)}px,0)`;
    if (local) {
      const start = MathUtils.clamp(x - left, 16, w - 16);
      const dx = x - left - start, dy = y - up - h;
      const pointer = el.lastElementChild as HTMLElement;
      pointer.hidden = dy < 2;
      pointer.style.transform = `translateX(${start}px) rotate(${Math.atan2(-dx, dy)}rad)`;
      pointer.style.height = Math.hypot(dx, dy) + "px";
    }
  }
}
