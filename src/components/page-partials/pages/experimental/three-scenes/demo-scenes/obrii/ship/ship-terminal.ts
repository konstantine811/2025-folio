import { destinations, type Expedition } from "./expedition";
import { stations } from "./ship-announcements";

// The bridge terminal's command line. Plain JS-looking calls on a few ship
// objects; parsed, never evaluated.
export type TerminalContext = {
  state: Expedition;
  update: (next: (prev: Expedition) => Expedition) => void;
  caught: number;
  /** The pressure alarm is on. */
  alarming: boolean;
  station: number;
  dance: () => void;
  alarm: () => boolean;
  /** Clears the pressure alarm; false when there was nothing to clear. */
  pressure: () => boolean;
  lights: (mode: "on" | "off" | "flicker") => void;
  tune: (index: number) => void;
  announce: () => void;
  ignite: () => void;
};
export type Reply = { lines: string[]; error?: boolean; clear?: boolean; exit?: boolean };

export const help = [
  "pik.wake() · pik.sleep() · pik.dance()",
  "door.open()",
  'rift.open("Світ магії") · rift.open(2) · rift.close()',
  "lights.on() · lights.off() · lights.flicker()",
  "radio.tune(94.0) · radio.next()",
  "pressure.status() · pressure.reset()",
  "ship.alarm() · ship.status() · pa.announce()",
  "mice.count() · whoami() · clear() · exit()",
];

function argument(raw: string) {
  const text = raw.trim();
  if (!text) return undefined;
  const quoted = /^(["'`])(.*)\1$/.exec(text);
  if (quoted) return quoted[2];
  const n = Number(text);
  return Number.isFinite(n) ? n : text;
}

// In an alarm, help leads with the command that clears it.
function helpReply(ctx: TerminalContext): Reply {
  return { lines: ctx.alarming
    ? ["! Тривога: падіння тиску в магістралі 3 → pressure.reset()", ...help]
    : help };
}

export function runCommand(input: string, ctx: TerminalContext): Reply {
  const line = input.trim().replace(/;$/, "");
  if (!line) return { lines: [] };
  if (line === "help" || line === "?") return helpReply(ctx);
  const call = /^([A-Za-z_]\w*)(?:\.([A-Za-z_]\w*))?\s*\((.*)\)$/s.exec(line);
  if (!call) return { lines: [`SyntaxError: очікую виклик, наприклад pik.dance()`], error: true };
  const [, object, method, raw] = call;
  const arg = argument(raw);
  const { state } = ctx;
  const name = method ? `${object}.${method}` : object;
  switch (name) {
    case "help": return helpReply(ctx);
    case "clear": return { lines: [], clear: true };
    case "exit": return { lines: ["До зв'язку."], exit: true };
    case "whoami": return { lines: ["pilot@obrii · рівень доступу: гість"] };
    case "pik.wake":
      if (state.online) return { lines: ["Пік уже на зв'язку."] };
      ctx.update(prev => ({ ...prev, online: true }));
      return { lines: ["PIK: завантаження… online"] };
    case "pik.sleep":
      if (!state.online) return { lines: ["Пік і так спить."] };
      ctx.update(prev => ({ ...prev, online: false }));
      return { lines: ["PIK: offline"] };
    case "pik.dance":
      if (!state.online) return { lines: ["Error: Пік вимкнений. Спершу pik.wake()"], error: true };
      ctx.dance();
      return { lines: ["PIK: ♪ режим танцю, 6 с"] };
    case "door.open":
      if (state.door === "open" || state.door === "opening") return { lines: ["Шлюз уже відчинено."] };
      ctx.update(prev => prev.door === "locked" ? { ...prev, door: "opening" } : prev);
      return { lines: ["Шлюз 01: доступ підтверджено з містка. Відчиняю."] };
    case "rift.open": {
      if (state.door !== "open") return { lines: ["Error: портал за шлюзом. Спершу door.open()"], error: true };
      const index = typeof arg === "number" ? arg - 1
        : destinations.findIndex(d => typeof arg === "string" && d.title.toLowerCase() === arg.toLowerCase());
      if (!destinations[index]) {
        return { lines: [`RangeError: невідомий світ ${JSON.stringify(arg ?? "")}`,
          ...destinations.map((d, i) => `  ${i + 1} · "${d.title}"`)], error: true };
      }
      const first = state.portal === "off";
      ctx.update(prev => ({ ...prev, portal: index }));
      if (first) ctx.ignite();
      return { lines: [`Портал → «${destinations[index].title}». Кільце стабільне.`] };
    }
    case "rift.close":
      if (state.portal === "off") return { lines: ["Портал і так вимкнено."] };
      ctx.update(prev => ({ ...prev, portal: "off", preview: undefined }));
      return { lines: ["Портал знеструмлено."] };
    case "lights.on":
    case "lights.off":
    case "lights.flicker":
      ctx.lights(method as "on" | "off" | "flicker");
      return { lines: [`lights → ${method}`] };
    case "radio.next":
    case "radio.tune": {
      const index = name === "radio.next" ? ctx.station + 1
        : stations.findIndex(s => Math.abs(Number(s.frequency) - Number(arg)) < .05);
      if (index < 0) return { lines: [`Немає станції на ${arg ?? "?"} МГц. Є: ${stations.map(s => s.frequency).join(", ")}`], error: true };
      const station = stations[index % stations.length];
      ctx.tune(index);
      return { lines: [`RX-03 → ${station.frequency} МГц · ${station.title}`] };
    }
    case "ship.alarm":
      return ctx.alarm() ? { lines: ["Тривогу оголошено. Скинути: pressure.reset()"] } : { lines: ["Тривога вже триває."] };
    case "pressure.status":
      return { lines: ctx.alarming
        ? ["Магістраль 3: 61.8 кПа ↓ · клапан заблоковано", "Скинути контур: pressure.reset()"]
        : ["Магістралі 1–4: 101.2 кПа · у нормі"] };
    case "pressure.reset":
      return ctx.pressure()
        ? { lines: ["Скидаю контур магістралі 3…", "Тиск 101.2 кПа · живлення відновлено"] }
        : { lines: ["Тиск у нормі, скидати нічого."] };
    case "ship.status":
      return { lines: [
        `Шлюз: ${state.door} · Портал: ${state.portal === "off" ? "off" : destinations[state.portal].title}`,
        `Пік: ${state.online ? "online" : "offline"} · Орбіта: 412 км · Тиск: ${ctx.alarming ? "61.8 кПа ↓ (магістраль 3)" : "101.2 кПа"}`,
      ] };
    case "pa.announce":
      ctx.announce();
      return { lines: ["Гучномовець: увімкнено."] };
    case "mice.count":
      return { lines: [ctx.caught ? `Спіймано й відпущено: ${ctx.caught}` : "Поки нікого. Вони швидкі."] };
    default:
      return { lines: [`ReferenceError: ${name} is not defined. Спробуй help()`], error: true };
  }
}
