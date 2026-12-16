import { useEffect, useState } from "react";
import { Eye, Megaphone, Power, Radio, SquareTerminal, TriangleAlert, X } from "lucide-react";
import { DeckButton } from "./deck-button";
import { QuadCorners } from "@/components/ui-abc/shapes/quad-corners";
import { capturePointer, releasePointer } from "./play-pointer";
import { stations } from "../ship/ship-announcements";
import { cities, globePointer, windowOverlay, windowShot } from "../ship/ship-view";
import { remark, useShipLife, type Extra } from "../ship/ship-life";
import { Console, type ConsoleProps } from "./ship-console";

const labels: Record<Extra, { text: (station: number) => string; Icon: typeof Power }> = {
  terminal: { text: () => "Бортовий термінал", Icon: SquareTerminal },
  radio: { text: s => `Перемкнути хвилю · ${stations[(s + 1) % stations.length].frequency}`, Icon: Radio },
  window: { text: () => "Подивитися у вікно", Icon: Eye },
};

type Props = ConsoleProps & {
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
      <TriangleAlert size={16} aria-hidden /> ТРИВОГА · падіння тиску в магістралі 3 · бортовий термінал на містку → help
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
