import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { ArrowUpRight, BookOpen, Fingerprint, MessageCircle, Mouse, Orbit, Power, Radio, Waypoints, X } from "lucide-react";
import { actionAt, consoleEvent, destinations, interact, targetsAt, type Nearby, type Expedition, type Target } from "./expedition";
import { capturePointer, releasePointer } from "./play-pointer";
import { DeckButton } from "./deck-button";
import { QuadCorners } from "@/components/ui-abc/shapes/quad-corners";
import { guidance, pikText, pikTopics, type PikCue, type PikLink, type PikStory } from "./pik-dialogue";
import type { Journey } from "./journey";
import { captions, type Keepsake } from "./keepsakes";
import { ShipHud } from "./ship-hud";
import { useShipLife } from "./ship-life";

const buttons = {
  wake: { text: "Увімкнути Піка", Icon: Power },
  sleep: { text: "Вимкнути Піка", Icon: Power },
  portfolio: { text: "Перейти в режим портфоліо", Icon: Mouse },
  unlock: { text: "Відкрити шлюз", Icon: Fingerprint },
  power: { text: "Увімкнути портал", Icon: Power },
  retune: { text: "Змінити світ", Icon: Waypoints },
  enter: { text: "Перейти", Icon: Orbit },
};

type Props = {
  canvas: RefObject<HTMLCanvasElement | null>;
  trip: Journey;
  link: PikLink;
  nearby: Nearby;
  onPortfolio: () => void;
  onEnter: () => void;
  state: Expedition;
  update: Dispatch<SetStateAction<Expedition>>;
};

/** `hold` keeps the bubble up while its instruction still applies. */
function PikSpeech({ link, cue, hold = false }: { link: PikLink; cue?: PikCue; hold?: boolean }) {
  const [active, setActive] = useState<PikCue>();
  const last = useRef<{ cue: PikCue; time: number } | null>(null);

  useEffect(() => {
    if (!cue) return;
    const now = performance.now();
    // Don't chatter on zone boundaries. Give the short unlock confirmation
    // time to finish even though the hatch takes only 1.12 s to open.
    const delay = cue === "passage" && link.cue === "unlock" ? 1750
      : cue === "unlock" ? 0 : 190;
    const timer = window.setTimeout(() => {
      if (last.current?.cue === cue && now - last.current.time < 12000) return;
      last.current = { cue, time: now };
      setActive(cue);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [cue, link]);

  useEffect(() => {
    if (!active) return;
    link.cue = active;
    // Switching sound on while the subtitle is visible can start the audio late.
    const finish = () => {
      if (link.speaking) timer = window.setTimeout(finish, 200);
      else setActive(undefined);
    };
    let timer = hold ? 0 : window.setTimeout(finish, Math.max(4900, 1500 + pikText[active].length * 100));
    return () => {
      window.clearTimeout(timer);
      link.cue = undefined;
    };
  }, [active, link, hold]);

  if (!active) return null;
  return <div ref={link.bubble} className="obrii-speech" role="status" aria-atomic="true" lang="uk">
    <div key={active} className="obrii-dialogue">
      <span className="obrii-pik"><i aria-hidden="true" />Пік</span>
      <span>{pikText[active]}</span>
      <Radio className="obrii-radio" size={15} aria-label="Радіозв’язок" />
    </div>
    <i className="obrii-leader" aria-hidden="true" />
  </div>;
}

function WorldPicker({ canvas, state, update, choose, trip }: Pick<Props, "canvas" | "state" | "update" | "trip"> & {
  choose: (index: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const selected = state.preview ?? 0;
  const initial = useRef(selected);
  useLayoutEffect(() => {
    const el = dialog.current!;
    if (canvas.current && document.pointerLockElement === canvas.current) locked.current = true;
    releasePointer(canvas.current);
    el.showModal();
    el.querySelectorAll("button")[initial.current].focus({ preventScroll: true });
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
          e.currentTarget.querySelectorAll("button")[next].focus({ preventScroll: true });
        }
      }}>
      <div className="obrii-targets">
        <h2 id="obrii-routes"><Orbit size={18} /> Обери світ</h2>
        <div className="obrii-views">
          {destinations.map((item, i) => (
            <button key={item.path} type="button" aria-keyshortcuts={String(i+1)}
              data-preview={selected === i} aria-label={item.title}
              onMouseEnter={e => e.currentTarget.focus({ preventScroll: true })}
              onFocus={() => preview(i)}
              onClick={e => finish(i, (e.nativeEvent as PointerEvent).pointerType || "mouse")}>
              <img src={item.image} alt="" draggable={false} />
              <kbd>{i + 1}</kbd>
              <span className="obrii-destination">{item.title}<ArrowUpRight size={19} aria-hidden /></span>
              <i aria-hidden="true" className="obrii-corners"><QuadCorners /></i>
            </button>
          ))}
        </div>
        <DeckButton className="obrii-cancel" aria-label="Закрити вибір світу"
          onClick={e => finish(undefined, (e.nativeEvent as PointerEvent).pointerType || "mouse")}>
          <kbd>Esc</kbd><X size={17} />
        </DeckButton>
      </div>
    </dialog>
  );
}

function PersonalNote({ note, image }: { note: Keepsake; image: CanvasImageSource }) {
  const [open, setOpen] = useState(false);
  const print = useRef<HTMLCanvasElement>(null);
  const [title, text] = captions[note.topic];
  const [x, y, w, h] = note.rect;
  useLayoutEffect(() => {
    if (!open) return;
    print.current?.getContext("2d")?.drawImage(image, x, y, w, h, 0, 0, w, h);
  }, [image, open, x, y, w, h]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === "Escape") setOpen(false);
      if (e.code === "KeyE") {
        e.preventDefault();
        setOpen(prev => !prev);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return <>
    {open && <aside className="obrii-note" aria-live="polite" aria-labelledby="obrii-note-title">
      <canvas ref={print} width={w} height={h} role="img"
        aria-label={note.topic === "print" ? "Дві сімейні світлини в настільній рамці" : title} />
      <div>
        <span>КОСТЯНТИН АБРАМКІН</span>
        <h2 id="obrii-note-title" className="sci-fi-hero-title">{title}</h2>
        <p>{text}</p>
      </div>
    </aside>}
    <div className="obrii-actions">
      <DeckButton className="obrii-interact" aria-keyshortcuts="E" data-action="read" aria-expanded={open}
        onClick={() => setOpen(prev => !prev)}>
        <kbd>E</kbd>{open ? <X size={17} aria-hidden /> : <BookOpen size={17} aria-hidden />}
        {open ? "Закрити" : title}
      </DeckButton>
    </div>
  </>;
}

export function GuideHud({ trip, link, nearby, state, update, canvas, onPortfolio, onEnter }: Props) {
  const { area } = nearby;
  const targets = targetsAt(state, nearby);
  const world = typeof state.portal === "number" ? destinations[state.portal] : undefined;
  const hint = guidance(state, area);
  const canTalk = state.online && targets.includes("pik");
  const [questions, setQuestions] = useState(false);
  const [story, setStory] = useState<PikStory>();
  const nextStory = useRef(pikTopics.map(() => 0));
  const restoreLook = useRef(false);
  // A remark on life aboard holds the bubble for a few seconds, under any story.
  const latest = useShipLife(s => s.remark);
  const [aside, setAside] = useState<PikCue>();
  // The pilot waits at the portal desk for the visitor's ENTER: Pik says so until it is pressed.
  const launch = useShipLife(s => s.launch);
  const launching = !!launch;
  // An alarm keeps Pik on the job until the breaker is reset.
  const alarm = useShipLife(s => s.alarm);
  useEffect(() => {
    if (!latest) return;
    setAside(latest.cue);
    const id = window.setTimeout(() => setAside(undefined), 6500);
    return () => window.clearTimeout(id);
  }, [latest]);

  // Selecting a topic replaces the current greeting. New navigation cues
  // take priority, and powering off must never replay a story on wake-up.
  useEffect(() => setStory(undefined), [hint, state.online]);

  function openTopics() {
    restoreLook.current = !!canvas.current && document.pointerLockElement === canvas.current;
    releasePointer(canvas.current);
    setQuestions(true);
  }

  const closeTopics = useCallback(() => {
    setQuestions(false);
    if (restoreLook.current) capturePointer(canvas.current, "mouse");
  }, [canvas]);

  // Walking away can dismiss the topics just like picking one.
  useEffect(() => {
    if (questions && !canTalk) closeTopics();
  }, [canTalk, questions, closeTopics]);

  function ask(index: number) {
    const { stories } = pikTopics[index];
    const cursor = nextStory.current[index];
    setStory(stories[cursor]);
    nextStory.current[index] = (cursor + 1) % stories.length;
    closeTopics();
  }

  function interactHere(target: Target, choice?: number) {
    const action = actionAt(state, target);
    if (!action) return;
    if (action === "portfolio") {
      onPortfolio();
      return;
    }
    if (action === "enter" && world) {
      onEnter();
      return;
    }
    const next = interact(state, target, choice);
    if (next !== state) {
      if (action === "wake" || action === "sleep" || action === "choose") trip.audio?.respond(action);
      update(next);
    }
  }

  useEffect(() => {
    if (!targets.length || state.terminal) return;
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (canTalk && e.code === "KeyR") {
        e.preventDefault();
        if (questions) closeTopics();
        else openTopics();
        return;
      }
      if (canTalk && questions) {
        if (e.code === "Escape") setQuestions(false);
        const digit = /^(?:Digit|Numpad)([12])$/.exec(e.code);
        if (digit) {
          e.preventDefault();
          ask(Number(digit[1]) - 1);
        }
        return;
      }
      const target = e.code === "KeyE" ? targets[0] : e.code === "KeyF" ? targets[1] : undefined;
      if (target) {
        e.preventDefault();
        interactHere(target);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  return <>
    {state.online && (state.terminal !== "approach" || launching)
      && <PikSpeech link={link} hold={launching || alarm} cue={launch ? (launch.command.startsWith("retune") ? "retune" : "launch") : alarm ? "alarm" : story ?? aside ?? hint} />}
    <ShipHud trip={trip} canvas={canvas} state={state} update={update}
      taken={targets.filter(t => actionAt(state, t) && actionAt(state, t) !== "choose").length}
      blocked={!!state.terminal || questions || (!targets.length && !!nearby.note && !!trip.album)} />
    {state.terminal === "choose" && area === "console"
      ? <WorldPicker trip={trip} canvas={canvas} state={state} update={update} choose={index => interactHere(area, index)} />
      : canTalk && questions
      ? <div className="obrii-actions obrii-questions" role="group" aria-label="Запитати Піка">
        {pikTopics.map(({ title }, i) => (
          <DeckButton key={title} className="obrii-interact" aria-keyshortcuts={String(i + 1)}
            onClick={() => ask(i)}>
            <kbd>{i + 1}</kbd>{title}
          </DeckButton>
        ))}
        <DeckButton className="obrii-interact" aria-label="Закрити теми" aria-keyshortcuts="R Escape"
          onClick={closeTopics}><kbd>R</kbd><X size={17} aria-hidden /></DeckButton>
      </div>
      : !targets.length && !state.terminal && nearby.note && trip.album
      ? <PersonalNote key={nearby.note.topic} note={nearby.note} image={trip.album.image} />
      : targets.length > 0 && <div className="obrii-actions">
        {targets.map((target, index) => {
          const action = actionAt(state, target);
          if (!action || action === "choose") return null;
          const { text, Icon } = buttons[action];
          const key = index === 0 ? "E" : "F";
          return <DeckButton key={target} className="obrii-interact" data-action={action}
            onClick={() => interactHere(target)} aria-keyshortcuts={key}>
            <kbd>{key}</kbd><Icon size={17} aria-hidden="true" />
            {text}{action === "enter" && world ? " · " + world.title : ""}
          </DeckButton>;
        })}
        {canTalk && <DeckButton className="obrii-interact" data-action="talk" aria-keyshortcuts="R"
          onClick={openTopics}>
          <kbd>R</kbd><MessageCircle size={17} aria-hidden />Поговорити
        </DeckButton>}
      </div>}
  </>;
}
