import { useEffect, useRef, useState, type Dispatch, type FormEvent, type RefObject, type SetStateAction } from "react";
import { SquareTerminal, X } from "lucide-react";
import { DeckButton } from "./deck-button";
import type { Expedition } from "../ship/expedition";
import { lifeCues } from "../audio/interface-cues";
import type { Journey } from "../tour/journey";
import { capturePointer, releasePointer } from "./play-pointer";
import { stations } from "../ship/ship-announcements";
import { announce, raiseAlarm, remark, resetPower, shipPulse, useShipLife } from "../ship/ship-life";
import { help, runCommand } from "../ship/ship-terminal";

export type ConsoleProps = {
  trip: Journey;
  canvas: RefObject<HTMLCanvasElement | null>;
  state: Expedition;
  update: Dispatch<SetStateAction<Expedition>>;
};

// The bridge terminal: a command line over the scene.
const bare = (line: string) => line.replace(/[\s;]/g, "");

export function Console({ trip, canvas, state, update }: ConsoleProps) {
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
      state, update, caught, station, alarming: useShipLife.getState().alarm,
      dance: () => {
        shipPulse.danceUntil = performance.now() / 1000 + 6;
        remark("dance");
      },
      alarm: raiseAlarm,
      pressure: () => {
        // the deck drops dark a beat before the lights catch again
        if (!resetPower()) return false;
        shipPulse.power = Math.min(shipPulse.power, .2);
        return true;
      },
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
