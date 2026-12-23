import { useTranslation } from "react-i18next";
import { useLayoutEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import { ArrowUpRight, Orbit, X } from "lucide-react";
import { consoleEvent, destinations as builtIn, type Expedition } from "../ship/expedition";
import { capturePointer, releasePointer } from "./play-pointer";
import { DeckButton } from "./deck-button";
import { QuadCorners } from "@/components/ui-abc/shapes/quad-corners";
import type { Journey } from "../tour/journey";

export function WorldPicker({ canvas, state, update, choose, trip }: {
  canvas: RefObject<HTMLCanvasElement | null>;
  trip: Journey;
  state: Expedition;
  update: Dispatch<SetStateAction<Expedition>>;
  choose: (index: number) => void;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const destinations = state.routes ?? builtIn;
  const selected = state.preview ?? 0;
  const initial = useRef(selected);
  useLayoutEffect(() => {
    const el = dialog.current!;
    if (canvas.current && document.pointerLockElement === canvas.current) locked.current = true;
    releasePointer(canvas.current);
    el.showModal();
    el.querySelectorAll("button")[initial.current]?.focus();
    return () => el.close();
  }, [canvas]);

  function preview(index: number) {
    if (selected !== index) trip.audio?.respond("preview");
    update(prev => prev.terminal === "choose" && prev.preview !== index ? { ...prev, preview: index } : prev);
  }
  function finish(index?: number, pointer = "mouse") {
    if (!dialog.current?.open) return;
    dialog.current.close();
    if (index === undefined) {
      trip.audio?.respond("cancel");
      update(prev => consoleEvent(prev, "cancel"));
    } else choose(index);
    // Re-enter pointer lock inside the click/key gesture, only if Play had it.
    if (locked.current) capturePointer(canvas.current, pointer);
  }
  return (
    <dialog className="obrii-worlds" ref={dialog} aria-labelledby="obrii-routes"
      onCancel={e => { e.preventDefault(); finish(undefined, "escape"); }}
      onKeyDown={e => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
        const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
        if (e.code === "Escape") {
          e.preventDefault();
          finish(undefined, "escape");
        } else if (digit && Number(digit[1]) <= destinations.length) {
          e.preventDefault();
          if (!e.repeat) finish(Number(digit[1]) - 1);
        } else if (["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(e.code)) {
          e.preventDefault();
          const step = e.code === "ArrowRight" || e.code === "ArrowDown" ? 1 : -1;
          const next = (selected + step + destinations.length) % destinations.length;
          e.currentTarget.querySelectorAll("button")[next].focus();
        }
      }}>
      <div className="obrii-targets" data-multiple={destinations.length > 1}>
        <h2 id="obrii-routes"><Orbit size={18} /> {t("choose")}</h2>
        <div className="obrii-views" data-lenis-prevent>
          {destinations.map((item, i) => (
            <button key={item.path} type="button" aria-keyshortcuts={i < 9 ? String(i+1) : undefined}
              data-preview={selected === i} aria-label={item.cue ? t(item.cue) : item.title}
              onMouseEnter={e => e.currentTarget.focus({ preventScroll: true })}
              onFocus={() => preview(i)}
              onClick={e => finish(i, (e.nativeEvent as PointerEvent).pointerType || "mouse")}>
              <img src={item.image} alt="" draggable={false} />
              <kbd>{i + 1}</kbd>
              <span className="obrii-destination"><span>{item.cue ? t(item.cue) : item.title}{item.cue === "arah" && ` · ${t("valley")}`}</span><ArrowUpRight size={19} aria-hidden /></span>
              <i aria-hidden="true" className="obrii-corners"><QuadCorners /></i>
            </button>
          ))}
        </div>
        <DeckButton className="obrii-cancel" aria-label={t("closeWorlds")}
          onClick={e => finish(undefined, (e.nativeEvent as PointerEvent).pointerType || "mouse")}>
          <kbd>Esc</kbd><X size={17} />
        </DeckButton>
      </div>
    </dialog>
  );
}
