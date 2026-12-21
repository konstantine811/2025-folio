import { useTranslation } from "react-i18next";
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
export function Console({ trip, canvas, state, update }: ConsoleProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "game" });
  const english = i18n.language === "en";
  const [log, setLog] = useState<{ text: string; kind: "in" | "out" | "error" }[]>([
    { text: english ? "OBRII-OS 3.1 · Bridge, console 2" : "OBRII-OS 3.1 · міст, консоль 2", kind: "out" },
    { text: english ? "Type help() for commands. Press Esc to exit." : "Введи help() — список команд. Esc — вийти.", kind: "out" },
  ]);
  const [history, setHistory] = useState<string[]>([]);
  const cursor = useRef(-1);
  const input = useRef<HTMLInputElement>(null);
  const restore = useRef(false);
  const scroll = useRef<HTMLDivElement>(null);
  const caught = useShipLife(s => s.caught);
  const station = useShipLife(s => s.station);

  useEffect(() => {
    restore.current = !!canvas.current && document.pointerLockElement === canvas.current;
    releasePointer(canvas.current);
    input.current?.focus();
    const element = canvas.current;
    return () => { if (restore.current) capturePointer(element, "mouse"); };
  }, [canvas]);
  useEffect(() => { scroll.current?.scrollTo(0, scroll.current.scrollHeight); }, [log]);

  const close = () => useShipLife.setState({ console: false });
  function submit(e: FormEvent) {
    e.preventDefault();
    const line = input.current!.value;
    input.current!.value = "";
    cursor.current = -1;
    if (line.trim()) setHistory(h => [line, ...h].slice(0, 30));
    const reply = runCommand(line, {
      english, worldTitle: key => t(key),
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
    <div className="obrii-console" role="dialog" aria-label={t("terminal")}>
      <header><SquareTerminal size={15} aria-hidden /> pilot@obrii:~
        <DeckButton className="obrii-console-close" aria-label={t("close")} onClick={close}><kbd>Esc</kbd><X size={15} /></DeckButton>
      </header>
      <div ref={scroll} className="obrii-console-log" aria-live="polite">
        {log.map((entry, i) => <p key={i} data-kind={entry.kind}>{entry.text}</p>)}
      </div>
      <form onSubmit={submit}>
        <span aria-hidden>&gt;</span>
        <input ref={input} spellCheck={false} autoComplete="off" aria-label={english ? "Command" : "Команда"} placeholder={help[0].split(" · ")[2]}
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
