import { destinations as builtIn, type Expedition } from "./expedition";
import { stations } from "./ship-announcements";

// The bridge terminal's command line. Plain JS-looking calls on a few ship
// objects; parsed, never evaluated.
export type TerminalContext = {
  state: Expedition;
  english?: boolean;
  worldTitle?: (key: string) => string;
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
  'rift.open("Арах") · rift.open(1) · rift.close()',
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
  const commands = ctx.english ? help.map(line => line.replace("Арах", "Arah")) : help;
  return { lines: ctx.alarming
    ? [ctx.english ? "! Pressure drop in line 3 → pressure.reset()" : "! Тривога: падіння тиску в магістралі 3 → pressure.reset()", ...commands]
    : commands };
}

export function runCommand(input: string, ctx: TerminalContext): Reply {
  const en = ctx.english;
  const destinations = ctx.state.routes ?? builtIn;
  const title = (d: typeof destinations[number]) => d.cue && ctx.worldTitle ? ctx.worldTitle(d.cue) : d.title;
  const line = input.trim().replace(/;$/, "");
  if (!line) return { lines: [] };
  if (line === "help" || line === "?") return helpReply(ctx);
  const call = /^([A-Za-z_]\w*)(?:\.([A-Za-z_]\w*))?\s*\((.*)\)$/s.exec(line);
  if (!call) return { lines: [en ? "SyntaxError: expected a call such as pik.dance()" : "SyntaxError: очікую виклик, наприклад pik.dance()"], error: true };
  const [, object, method, raw] = call;
  const arg = argument(raw);
  const { state } = ctx;
  const name = method ? `${object}.${method}` : object;
  switch (name) {
    case "help": return helpReply(ctx);
    case "clear": return { lines: [], clear: true };
    case "exit": return { lines: [en ? "Signing off." : "До зв'язку."], exit: true };
    case "whoami": return { lines: [en ? "pilot@obrii · guest access" : "pilot@obrii · рівень доступу: гість"] };
    case "pik.wake":
      if (state.online) return { lines: [en ? "Pik is already online." : "Пік уже на зв'язку."] };
      ctx.update(prev => ({ ...prev, online: true }));
      return { lines: [en ? "PIK: booting… online" : "PIK: завантаження… online"] };
    case "pik.sleep":
      if (!state.online) return { lines: [en ? "Pik is already asleep." : "Пік і так спить."] };
      ctx.update(prev => ({ ...prev, online: false }));
      return { lines: ["PIK: offline"] };
    case "pik.dance":
      if (!state.online) return { lines: [en ? "Error: Pik is offline. Run pik.wake() first." : "Error: Пік вимкнений. Спершу pik.wake()"], error: true };
      ctx.dance();
      return { lines: [en ? "PIK: ♪ dance mode, 6 s" : "PIK: ♪ режим танцю, 6 с"] };
    case "door.open":
      if (state.door === "open" || state.door === "opening") return { lines: [en ? "Airlock already open." : "Шлюз уже відчинено."] };
      ctx.update(prev => prev.door === "locked" ? { ...prev, door: "opening" } : prev);
      return { lines: [en ? "Airlock 01 · Bridge access granted. Opening." : "Шлюз 01: доступ підтверджено з містка. Відчиняю."] };
    case "rift.open": {
      if (state.door !== "open") return { lines: [en ? "Error: the portal is beyond the airlock. Run door.open() first." : "Error: портал за шлюзом. Спершу door.open()"], error: true };
      const index = typeof arg === "number" ? arg - 1
        : destinations.findIndex(d => typeof arg === "string" && [d.title, title(d)].some(text => text.toLowerCase() === arg.toLowerCase()));
      if (!destinations[index]) {
        return { lines: [`RangeError: ${en ? "unknown world" : "невідомий світ"} ${JSON.stringify(arg ?? "")}`,
          ...destinations.map((d, i) => `  ${i + 1} · "${title(d)}"`)], error: true };
      }
      const first = state.portal === "off";
      ctx.update(prev => ({ ...prev, portal: index }));
      if (first) ctx.ignite();
      return { lines: [en ? `Portal → ${title(destinations[index])}. Ring stable.` : `Портал → «${destinations[index].title}». Кільце стабільне.`] };
    }
    case "rift.close":
      if (state.portal === "off") return { lines: [en ? "Portal already offline." : "Портал і так вимкнено."] };
      ctx.update(prev => ({ ...prev, portal: "off", preview: undefined }));
      return { lines: [en ? "Portal powered down." : "Портал знеструмлено."] };
    case "lights.on":
    case "lights.off":
    case "lights.flicker":
      ctx.lights(method as "on" | "off" | "flicker");
      return { lines: [`lights → ${method}`] };
    case "radio.next":
    case "radio.tune": {
      const index = name === "radio.next" ? ctx.station + 1
        : stations.findIndex(s => Math.abs(Number(s.frequency) - Number(arg)) < .05);
      if (index < 0) return { lines: [`${en ? `No signal at ${arg ?? "?"} MHz. Available` : `Немає станції на ${arg ?? "?"} МГц. Є`}: ${stations.map(s => s.frequency).join(", ")}`], error: true };
      const station = stations[index % stations.length];
      ctx.tune(index);
      return { lines: [`RX-03 → ${station.frequency} ${en ? "MHz" : "МГц"} · ${en ? station.en : station.title}`] };
    }
    case "ship.alarm":
      return ctx.alarm() ? { lines: [en ? "Alarm raised. Run pressure.reset() to clear." : "Тривогу оголошено. Скинути: pressure.reset()"] } : { lines: [en ? "Alarm already active." : "Тривога вже триває."] };
    case "pressure.status":
      return { lines: ctx.alarming
        ? [en ? "Line 3 · 61.8 kPa ↓ · Valve locked" : "Магістраль 3: 61.8 кПа ↓ · клапан заблоковано", en ? "Run pressure.reset() to reset the circuit" : "Скинути контур: pressure.reset()"]
        : [en ? "Lines 1–4 · 101.2 kPa · Normal" : "Магістралі 1–4: 101.2 кПа · у нормі"] };
    case "pressure.reset":
      return ctx.pressure()
        ? { lines: [en ? "Resetting line 3…" : "Скидаю контур магістралі 3…", en ? "Pressure 101.2 kPa · Power restored" : "Тиск 101.2 кПа · живлення відновлено"] }
        : { lines: [en ? "Pressure normal. No reset needed." : "Тиск у нормі, скидати нічого."] };
    case "ship.status":
      if (en) return { lines: [
        `Airlock · ${state.door} · Portal · ${state.portal === "off" ? "off" : title(destinations[state.portal])}`,
        `Pik · ${state.online ? "online" : "offline"} · Orbit · 412 km · Pressure · ${ctx.alarming ? "61.8 kPa ↓ (line 3)" : "101.2 kPa"}`,
      ] };
      return { lines: [
        `Шлюз: ${state.door} · Портал: ${state.portal === "off" ? "off" : destinations[state.portal].title}`,
        `Пік: ${state.online ? "online" : "offline"} · Орбіта: 412 км · Тиск: ${ctx.alarming ? "61.8 кПа ↓ (магістраль 3)" : "101.2 кПа"}`,
      ] };
    case "pa.announce":
      ctx.announce();
      return { lines: [en ? "PA online." : "Гучномовець: увімкнено."] };
    case "mice.count":
      return { lines: [ctx.caught ? `${en ? "Caught and released" : "Спіймано й відпущено"}: ${ctx.caught}` : en ? "None yet. They’re fast." : "Поки нікого. Вони швидкі."] };
    default:
      return { lines: [`ReferenceError: ${name} is not defined. ${en ? "Try" : "Спробуй"} help()`], error: true };
  }
}
