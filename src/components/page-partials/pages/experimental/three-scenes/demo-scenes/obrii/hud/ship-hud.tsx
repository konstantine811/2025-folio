import { useEffect, useRef, useState, type Dispatch, type FormEvent, type RefObject, type SetStateAction } from "react";
import { Eye, Megaphone, Power, Radio, SquareTerminal, TriangleAlert, X } from "lucide-react";
import { DeckButton } from "./deck-button";
import { QuadCorners } from "@/components/ui-abc/shapes/quad-corners";
import type { Expedition } from "./expedition";
import { lifeCues } from "./interface-cues";
import type { Journey } from "./journey";
import { capturePointer, releasePointer } from "./play-pointer";
import { stations } from "./ship-announcements";
import { cities, globePointer, windowOverlay, windowShot } from "./ship-view";
import { announce, raiseAlarm, remark, resetPower, shipPulse, useShipLife, type Extra } from "./ship-life";
import { help, runCommand } from "./ship-terminal";

const labels: Record<Extra, { text: (station: number) => string; Icon: typeof Power }> = {
  terminal: { text: () => "Бортовий термінал", Icon: SquareTerminal },
  breaker: { text: () => "Скинути автомат", Icon: Power },
  radio: { text: s => `Перемкнути хвилю · ${stations[(s + 1) % stations.length].frequency}`, Icon: Radio },
  window: { text: () => "Подивитися у вікно", Icon: Eye },
};

type Props = {
  trip: Journey;
  canvas: RefObject<HTMLCanvasElement | null>;
  state: Expedition;
  update: Dispatch<SetStateAction<Expedition>>;
  /** How many route actions already hold E and F. */
  taken: number;
  blocked: boolean;
};

function useFresh<T extends { at: number } | undefined>(value: T, seconds: number) {
  const [shown, setShown] = useState<T>();
  useEffect(() => {
    if (!value) return;
    setShown(value);
    const id = window.setTimeout(() => setShown(undefined), seconds * 1000);
    return () => window.clearTimeout(id);
  }, [value, seconds]);
  return shown;
}

// The bridge terminal: a command line over the scene.
const bare = (line: string) => line.replace(/[\s;]/g, "");

function Console({ trip, canvas, state, update }: Omit<Props, "taken" | "blocked">) {
  const launch = useShipLife(s => s.launch);
  // Opened at the portal desk: keep that layout until it closes, even after the run.
  const [portal] = useState(() => !!useShipLife.getState().launch);
  const [log, setLog] = useState<{ text: string; kind: "in" | "out" | "error" }[]>(() => {
    const pending = useShipLife.getState().launch;
    return pending ? [
      { text: `OBRII-OS 3.1 · портальний пульт · ${pending.file}`, kind: "out" },
    ] : [
      { text: "OBRII-OS 3.1 · міст, консоль 2", kind: "out" },
      { text: "Введи help() — список команд. Esc — вийти.", kind: "out" },
    ];
  });
  const [history, setHistory] = useState<string[]>([]);
  const cursor = useRef(-1);
  const input = useRef<HTMLInputElement>(null);
  const restore = useRef(false);
  const scroll = useRef<HTMLDivElement>(null);
  const caught = useShipLife(s => s.caught);
  const station = useShipLife(s => s.station);
  const code = useRef<HTMLPreElement>(null);
  const held = !!launch?.held;

  // Mirror the pilot's keystrokes; the last line is left for the visitor to type.
  useEffect(() => {
    if (!launch) return;
    let frame = 0, shown = "";
    const tick = () => {
      const text = launch.typed();
      if (text !== shown && code.current) {
        shown = text;
        code.current.textContent = text;
        scroll.current?.scrollTo(0, scroll.current.scrollHeight);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [launch]);
  // The pilot stops before the last line. Pik names it; without him, point to him.
  useEffect(() => {
    if (!held) return;
    setLog(l => [...l, { text: "pilot: лишився останній рядок — він твій.", kind: "out" as const },
      ...state.online ? [] : [{ text: "Не знаєш, що вводити? Тобі допоможе робот Пік — знайди його на палубі й розбуди.", kind: "out" as const }]]);
    input.current?.focus();
    // Only the moment of the hold matters here, not later changes to Pik.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held]);

  useEffect(() => {
    restore.current = !!canvas.current && document.pointerLockElement === canvas.current;
    releasePointer(canvas.current);
    input.current?.focus();
    const element = canvas.current;
    return () => { if (restore.current) capturePointer(element, "mouse"); };
  }, [canvas]);
  useEffect(() => { scroll.current?.scrollTo(0, scroll.current.scrollHeight); }, [log]);

  // Closing the portal terminal walks the pilot away from the desk.
  const close = () => {
    const pending = useShipLife.getState().launch;
    useShipLife.setState({ console: false, launch: undefined });
    pending?.cancel();
  };
  function submit(e: FormEvent) {
    e.preventDefault();
    const line = input.current!.value;
    input.current!.value = "";
    cursor.current = -1;
    if (line.trim()) setHistory(h => [line, ...h].slice(0, 30));
    // The pilot's component: the visitor's line is the one that runs it.
    if (launch && bare(line) === bare(launch.command)) {
      if (!launch.held) {
        setLog(l => [...l, { text: "> " + line, kind: "in" as const }, { text: "pilot: зачекай, код ще набирається…", kind: "error" as const }]);
        return;
      }
      launch.run();
      trip.audio?.keystroke(launch.command.length);
      useShipLife.setState({ launch: undefined });
      setLog(l => [...l, { text: "> " + launch.command, kind: "in" as const }, { text: `▶ run ${launch.file}`, kind: "out" as const }]);
      window.setTimeout(() => useShipLife.setState({ console: false }), 650);
      return;
    }
    // The portal desk only runs its component: no ship commands, no calling Pik from here.
    if (launch) {
      trip.audio?.keystroke(line.length);
      if (!line.trim()) return;
      setLog(l => [...l, { text: "> " + line, kind: "in" as const },
        { text: launch.held ? `Пульт порталу виконує лише останній рядок ${launch.file}.` : "pilot: зачекай, код ще набирається…", kind: "error" as const },
        ...launch.held && !state.online ? [{ text: "Підказка: Пік знає, який рядок лишився. Він десь на палубі.", kind: "out" as const }] : []]);
      return;
    }
    const reply = runCommand(line, {
      state, update, caught, station,
      dance: () => {
        shipPulse.danceUntil = performance.now() / 1000 + 6;
        remark("dance");
      },
      alarm: raiseAlarm,
      lights: mode => {
        useShipLife.setState({ lights: mode });
        trip.audio?.cue(mode === "on" ? lifeCues.breaker : lifeCues.powerdown, .6);
      },
      tune: index => useShipLife.setState({ station: ((index % stations.length) + stations.length) % stations.length }),
      announce: () => announce(),
      ignite: () => trip.audio?.ignite(),
    });
    trip.audio?.keystroke(line.length);
    if (reply.clear) setLog([]);
    else setLog(l => [...l, { text: "> " + line, kind: "in" as const },
      ...reply.lines.map(text => ({ text, kind: reply.error ? "error" as const : "out" as const }))].slice(-80));
    if (reply.exit) window.setTimeout(close, 350);
  }
  return (
    <div className="obrii-console" data-launch={portal} role="dialog" aria-label="Бортовий термінал">
      <header><SquareTerminal size={15} aria-hidden /> pilot@obrii:~
        <DeckButton className="obrii-console-close" aria-label="Закрити термінал" onClick={close}><kbd>Esc</kbd><X size={15} /></DeckButton>
      </header>
      <div ref={scroll} className="obrii-console-log" aria-live="polite">
        {log.slice(0, portal ? 1 : log.length).map((entry, i) => <p key={i} data-kind={entry.kind}>{entry.text}</p>)}
        {portal && <pre ref={code} className="obrii-console-code" />}
        {log.slice(portal ? 1 : log.length).map((entry, i) => <p key={"r" + i} data-kind={entry.kind}>{entry.text}</p>)}
      </div>
      <form onSubmit={submit}>
        <span aria-hidden>&gt;</span>
        <input ref={input} spellCheck={false} autoComplete="off" aria-label="Команда" placeholder={launch ? (held ? "останній рядок…" : "") : help[0].split(" · ")[2]}
          onKeyDown={e => {
            if (e.key === "Escape") { e.preventDefault(); close(); }
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              cursor.current = Math.max(-1, Math.min(history.length - 1, cursor.current + (e.key === "ArrowUp" ? 1 : -1)));
              e.currentTarget.value = history[cursor.current] ?? "";
            }
            e.stopPropagation();
          }} />
      </form>
    </div>
  );
}

export function ShipHud({ trip, canvas, state, update, taken, blocked }: Props) {
  const extra = useShipLife(s => s.extra);
  const alarm = useShipLife(s => s.alarm);
  const viewing = useShipLife(s => s.viewing);
  const open = useShipLife(s => s.console);
  const station = useShipLife(s => s.station);
  const toastNow = useFresh(useShipLife(s => s.toast), 4.5);
  const pa = useFresh(useShipLife(s => s.announcement), 8.5);
  const key = taken === 0 ? "E" : "F";
  const usable = extra && taken < 2 && !blocked && !open && !viewing;

  // Looking out: free the cursor to point at countries, drag to look, wheel to zoom.
  useEffect(() => {
    if (!viewing) return;
    const element = canvas.current;
    const locked = !!element && document.pointerLockElement === element;
    releasePointer(element);
    let drag: { x: number; y: number } | undefined;
    const move = (e: PointerEvent) => {
      const rect = element?.getBoundingClientRect();
      if (!rect) return;
      globePointer.x = (e.clientX - rect.left) / rect.width * 2 - 1;
      globePointer.y = 1 - (e.clientY - rect.top) / rect.height * 2;
      globePointer.active = !(e.target as Element).closest?.("button");
      if (drag) {
        windowShot.turn(e.clientX - drag.x, e.clientY - drag.y);
        drag = { x: e.clientX, y: e.clientY };
      }
    };
    const down = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.("button")) drag = { x: e.clientX, y: e.clientY };
    };
    const up = () => { drag = undefined; };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      windowShot.scale(e.deltaY * (e.deltaMode === 1 ? 16 : 1));
    };
    const leave = () => { globePointer.active = false; };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("wheel", wheel, { passive: false });
    document.addEventListener("pointerleave", leave);
    return () => {
      globePointer.active = false;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("wheel", wheel);
      document.removeEventListener("pointerleave", leave);
      if (locked) capturePointer(element, "mouse");
    };
  }, [viewing, canvas]);

  // Keep the receiver on the station the store names.
  useEffect(() => { trip.audio?.tune(station); }, [trip, station]);

  function activate(which: Extra) {
    if (which === "terminal") useShipLife.setState({ console: true });
    if (which === "breaker" && resetPower()) shipPulse.power = Math.min(shipPulse.power, .2);
    if (which === "radio") {
      const next = (station + 1) % stations.length;
      useShipLife.setState({ station: next });
      if (next) remark("station");
    }
    if (which === "window") {
      useShipLife.setState({ viewing: true });
      remark("window");
    }
  }

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (viewing) {
        if (["KeyE", "Escape", "KeyW", "KeyA", "KeyS", "KeyD", "Space"].includes(e.code)) {
          e.preventDefault();
          useShipLife.setState({ viewing: false });
        }
        return;
      }
      if (usable && e.code === "Key" + key) {
        e.preventDefault();
        activate(extra);
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  });

  const { text, Icon } = extra ? labels[extra] : labels.window;
  return <>
    {alarm && <div className="obrii-alarm" role="alert">
      <TriangleAlert size={16} aria-hidden /> ТРИВОГА · падіння тиску в магістралі 3 · скиньте автомат на щитку за кріслом пілота
    </div>}
    {pa && <div key={pa.at} className="obrii-pa" aria-live="polite"><Megaphone size={15} aria-hidden /><span>{pa.text}</span></div>}
    {toastNow && <div key={toastNow.at} className="obrii-toast" aria-live="polite">{toastNow.text}</div>}
    <div ref={el => { windowOverlay.current = el; }} className="obrii-cities" data-shown="false" aria-hidden={!viewing}>
      <svg className="obrii-globe-border">
        <defs>
          <pattern id="obrii-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
            <line x1="0" y1="0" x2="0" y2="5" />
          </pattern>
        </defs>
        <path className="fill" /><path className="glow" pathLength={1} /><path className="line" pathLength={1} /><path className="comet" pathLength={1} />
      </svg>
      {cities.map((city, i) => <span key={city.name} data-city={i} hidden><i />{city.name}</span>)}
      <div className="obrii-globe-tip" hidden>
        <i className="obrii-corners" aria-hidden><QuadCorners /></i>
        <span><em /><b /></span><small />
      </div>
    </div>
    {viewing && <div className="obrii-window-hint">
      <span>Наведи на країну · тягни, щоб оглянути · коліщатко — наблизити</span>
      <DeckButton className="obrii-interact" onClick={() => useShipLife.setState({ viewing: false })}><kbd>E</kbd><X size={15} aria-hidden />Відійти</DeckButton>
    </div>}
    {open && <Console trip={trip} canvas={canvas} state={state} update={update} />}
    {usable && <div className="obrii-actions obrii-extra" data-slot={taken}>
      <DeckButton className="obrii-interact" data-action={extra} aria-keyshortcuts={key} onClick={() => activate(extra)}>
        <kbd>{key}</kbd><Icon size={17} aria-hidden />{text(station)}
      </DeckButton>
    </div>}
  </>;
}
