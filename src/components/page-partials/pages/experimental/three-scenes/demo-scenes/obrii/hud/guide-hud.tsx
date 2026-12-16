import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { Fingerprint, Flashlight, MessageCircle, Mouse, Orbit, Power, Waypoints, X } from "lucide-react";
import { carryActions, useCarry } from "../../../character-controller/carry/carry-store";
import { actionAt, destinations, interact, targetsAt, type Nearby, type Expedition, type Target } from "../ship/expedition";
import { capturePointer, releasePointer } from "./play-pointer";
import { DeckButton } from "./deck-button";
import { guidance, pikTopics, type PikCue, type PikLink, type PikStory } from "../pik/pik-dialogue";
import type { Journey } from "../tour/journey";
import { ShipHud } from "./ship-hud";
import { useShipLife } from "../ship/ship-life";
import { PikChat } from "./pik-chat";
import { PikSpeech } from "./pik-speech";
import { WorldPicker } from "./world-picker";
import { PersonalNote } from "./personal-note";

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

export function GuideHud({ trip, link, nearby, state, update, canvas, onPortfolio, onEnter }: Props) {
  const { area } = nearby;
  const targets = targetsAt(state, nearby);
  const world = typeof state.portal === "number" ? destinations[state.portal] : undefined;
  const hint = guidance(state, area);
  const quiet = link.learning?.personality === "reserved";
  // The flashlight on the berth desk: while it is offered, E is its.
  const torchOffered = useCarry(s => !!s.focus);
  const canTalk = state.online && targets.includes("pik");
  const [chat, setChat] = useState(false);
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
  // An alarm keeps Pik on the job until the pressure is reset, while it is near enough to talk.
  const alarm = useShipLife(s => s.alarm) && !!nearby.pikNear;
  // Step by step: to a terminal, open it, type the reset.
  const alarmStep = useShipLife(s => s.console ? "alarmType" as const : s.extra === "terminal" ? "alarmTerminal" as const : "alarm" as const);
  useEffect(() => {
    if (!latest || (quiet && ["mouse","rat","drip","station","window"].includes(latest.cue))) {
      setAside(undefined);
      return;
    }
    setAside(latest.cue);
    const id = window.setTimeout(() => setAside(undefined), 6500);
    return () => window.clearTimeout(id);
  }, [latest, quiet]);

  // Selecting a topic replaces the current greeting. New navigation cues
  // take priority, and powering off must never replay a story on wake-up.
  useEffect(() => setStory(undefined), [hint, state.online]);

  useEffect(() => {
    link.choosingTopic = questions;
    return () => { link.choosingTopic = false; };
  }, [questions, link]);

  function openTopics() {
    restoreLook.current = !!canvas.current && document.pointerLockElement === canvas.current;
    releasePointer(canvas.current);
    setQuestions(true);
  }

  const closeTopics = useCallback(() => {
    setChat(false);
    setQuestions(false);
    if (restoreLook.current) capturePointer(canvas.current, "mouse");
  }, [canvas]);

  // Walking away can dismiss the topics just like picking one.
  useEffect(() => {
    if (questions && (!canTalk || alarm || launching)) closeTopics();
  }, [canTalk, questions, closeTopics, alarm, launching]);

  function ask(index: number) {
    const { stories, memory } = pikTopics[index];
    const cursor = (link.learning?.talks[memory] ?? nextStory.current[index]) % stories.length;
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
        if (e.code === "Escape") closeTopics();
        if (e.code === "Digit3" || e.code === "Numpad3") setChat(true);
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
    {state.online && (!chat || alarm || launching) && (state.terminal !== "approach" || launching)
      && <PikSpeech link={link} hold={launching || alarm} cue={launch ? (launch.command.startsWith("retune") ? "retune" : "launch") : alarm ? alarmStep : story ?? aside ?? hint} />}
    <ShipHud trip={trip} canvas={canvas} state={state} update={update}
      taken={targets.filter(t => actionAt(state, t) && actionAt(state, t) !== "choose").length}
      blocked={!!state.terminal || questions || torchOffered || (!targets.length && !!nearby.note && !!trip.album)} />
    {state.terminal === "choose" && area === "console"
      ? <WorldPicker trip={trip} canvas={canvas} state={state} update={update} choose={index => interactHere(area, index)} />
      : canTalk && questions && chat
      ? <PikChat link={link} state={state} close={closeTopics} />
      : canTalk && questions
      ? <div className="obrii-actions obrii-questions" role="group" aria-label="Запитати Піка">
        {pikTopics.map(({ title }, i) => (
          <DeckButton key={title} className="obrii-interact" aria-keyshortcuts={String(i + 1)}
            onClick={() => ask(i)}>
            <kbd>{i + 1}</kbd>{title}
          </DeckButton>
        ))}
        <DeckButton className="obrii-interact" aria-keyshortcuts="3" onClick={() => setChat(true)}>
          <kbd>3</kbd>Чат із Піком
        </DeckButton>
        <DeckButton className="obrii-interact" aria-label="Закрити теми" aria-keyshortcuts="R Escape"
          onClick={closeTopics}><kbd>R</kbd><X size={17} aria-hidden /></DeckButton>
      </div>
      : torchOffered && !state.terminal
      ? <div className="obrii-actions">
        <DeckButton className="obrii-interact" data-action="take" aria-keyshortcuts="E" onClick={() => carryActions.pick()}>
          <kbd>E</kbd><Flashlight size={17} aria-hidden />Взяти ліхтарик
        </DeckButton>
      </div>
      : !targets.length && !state.terminal && nearby.note && trip.album
      ? <PersonalNote key={nearby.note.topic} note={nearby.note} image={trip.album.image} />
      : !targets.length ? null
      : <div className="obrii-actions">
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
