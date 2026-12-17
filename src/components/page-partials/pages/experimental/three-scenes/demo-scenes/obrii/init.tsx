import { usePikMemory } from "./pik/use-pik-memory";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Leva } from "leva";
import { MathUtils, Vector3, Vector4 } from "three";
import { Mouse, Play, RotateCcw, ChevronDown, ScanFace, X, MoveHorizontal } from "lucide-react";
import MainWrapperOffset from "@/components/ui-abc/main-wrapper-offset";
import InitKeyboardController from "@/components/common/game-controller/init-keyboard";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import { isMobileDevice } from "@/utils/device-capabilities";
import { LabsBackButtonInline } from "../../../labs-back-button";
import { deckTheme, ice } from "./deck/palette";
import { beacon, horizon } from "./deck/insignia";
import { DeckButton } from "./hud/deck-button";
import { actionAt, consoleEvent, destinations, finishReader, initialExpedition, type Nearby } from "./ship/expedition";
import { Crossing } from "./portal/crossing";
import { PortalTravel } from "./portal/portal-travel";
import { ConsoleMotion } from "./pilot/console-motion";
import { GuideHud } from "./hud/guide-hud";
import { PikLink } from "./pik/pik-dialogue";
import { SoundButton, SoundChoice } from "./audio/sound-controls";
import { useDeckSound } from "./audio/use-deck-sound";
import type { HelmetStyle } from "./pilot/prism-helmet";
import { PikDebug } from "./hud/pik-debug";
import { PlayMenu } from "./hud/play-menu";
import { useGameMenu } from "../../character-controller/hud/use-game-menu";
import { bindPlayPointer, capturePointer, releasePointer, type LookMode } from "./hud/play-pointer";
import type { Inspection } from "./tour/portrait-camera";
import { LIFT, MAX_LEAD, TOTAL, TOUCH_PX_PER_METRE, WHEEL_PX_PER_METRE, captionAnchor, introFrame, projectionAmount, tourStage, scrollBy, stopAt, type Journey, type Station } from "./tour/journey";
import { PAD_HEIGHT } from "./projectors/projector-base";
import { chapters, chapterTitle } from "./tour/portfolio-route";
import { PortfolioCaption, PortfolioDetail, PortfolioIntro, type PortfolioPanel } from "./tour/portfolio";
import { resetShipLife, useShipLife } from "./ship/ship-life";
import { useKeyboardInset } from "./hud/keyboard-inset";
import "./obrii.css";
import { DeckLoading, SceneError } from "./hud/deck-loading";
import { Flight, type UpdateTour } from "./flight";

const hudColors = {
  "--ob-accent": deckTheme.primary,
  "--ob-ice": ice,
  "--ob-ink": deckTheme.background,
  "--ob-label": deckTheme.foreground,
} as CSSProperties;

function Obrii() {
  const { t } = useTranslation();
  const [trip] = useState<Journey>(() => ({ target: 0, progress: 0, speed: 0, stations: [], arc: new Vector4(0,0,0,0) }));
  const [stations, setStations] = useState<Station[]>([]);
  const [playing, setPlaying] = useState(false);
  const [aiDebug, setAiDebug] = useState(false);
  const [link] = useState(() => new PikLink());
  const memory = usePikMemory(link, playing);
  const [expedition, setExpedition] = useState(initialExpedition);
  const [crossing, setCrossing] = useState<Crossing>();
  const enter = useCallback(() => {
    if (!playing || actionAt(expedition, "gate") !== "enter" || expedition.portal === "off") return;
    const zone = destinations[expedition.portal];
    setCrossing(current => current ?? new Crossing(zone));
  }, [playing, expedition]);
  const atDesk = !!expedition.terminal;
  // The bridge terminal and the window take the keyboard and the camera.
  const consoleOpen = useShipLife(s => s.console);
  const viewing = useShipLife(s => s.viewing);
  const still = consoleOpen || viewing;
  useEffect(() => { if (still) useControlStore.getState().resetControls(); }, [still]);
  useEffect(() => { if (!playing) resetShipLife(); }, [playing]);
  const terminal = useMemo(() => {
    if (!atDesk) return undefined;
    const motion: ConsoleMotion = new ConsoleMotion(event => {
      // The pilot has typed all but the last call: the visitor runs it from the bridge terminal.
      // The terminal opens as the pilot starts typing and mirrors every keystroke.
      if (event === "typing") {
        useShipLife.setState({ console: true, launch: {
          command: motion.command, file: motion.file, held: false,
          typed: () => motion.typedText(), run: () => motion.run(),
          cancel: () => setExpedition(prev => consoleEvent(prev, "cancel")),
        } });
        return;
      }
      if (event === "await") {
        useShipLife.setState(s => s.launch ? { launch: { ...s.launch, held: true } } : s);
        return;
      }
      setExpedition(prev => consoleEvent(prev, event));
      if (event === "ready") trip.audio?.respond("power");
    });
    return motion;
  }, [atDesk, trip]);
  // Leaving the desk withdraws the pending call and its terminal.
  useEffect(() => {
    if (terminal) return;
    const { launch } = useShipLife.getState();
    if (launch) useShipLife.setState({ launch: undefined, console: false });
  }, [terminal]);
  useLayoutEffect(() => {
    if (terminal) terminal.leaving = expedition.terminal === "leave";
  }, [terminal, expedition.terminal]);
  useEffect(() => {
    if (atDesk || crossing) useControlStore.getState().resetControls();
    if (crossing) trip.audio?.respond("enter");
  }, [atDesk, crossing, trip]);
  const onRead = useCallback((touched: boolean) => {
    setExpedition(prev => finishReader(prev, touched));
    if (touched) trip.audio?.respond("unlock");
  }, [trip]);
  const [nearby, setNearby] = useState<Nearby>({ area: "bridge", pikInFocus: false });
  const opened = useCallback(() => setExpedition(prev =>
    prev.door === "opening" ? { ...prev, door: "open" } : prev), []);
  const [look, setLook] = useState<LookMode>("free");
  const [menuOpen, setMenuOpen] = useGameMenu(playing && !atDesk && !crossing);
  // keys held when the menu opened must not keep the pilot walking
  useEffect(() => { if (menuOpen) useControlStore.getState().resetControls(); }, [menuOpen]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [detail, setDetail] = useState<PortfolioPanel>();
  const [stage, setStage] = useState(-1);
  const [inspection, setInspection] = useState<Inspection>();
  const [helmetStyle, setHelmetStyle] = useState<HelmetStyle>(() => {
    try {
      return localStorage.getItem("obrii.helmet") === "classic" ? "classic" : "prism";
    } catch {
      return "prism";
    }
  });
  function chooseHelmet(style: HelmetStyle) {
    setHelmetStyle(style);
    setInspection("helmet");
    try {
      localStorage.setItem("obrii.helmet", style);
    } catch {
      // The selection still works for this session without storage.
    }
  }
  const panel = useRef<HTMLDivElement>(null);
  useKeyboardInset(panel);
  const range = useRef<HTMLInputElement>(null);
  const touch = useRef(0);
  const [warmed, setWarmed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const sound = useDeckSound(trip, loaded);
  const ready = loaded && sound.status !== "prompt";
  const warm = useCallback(() => setWarmed(true), []);
  const reveal = useCallback(() => setLoaded(true), []);
  const active = stations[stage - 1];
  const finished = stage === stations.length + 1;

  // Only direct navigation (a section link or the scrubber) seeks instantly.
  const seek = useCallback((n: number) => {
    trip.progress = trip.target = MathUtils.clamp(n, 0, TOTAL);
    trip.speed = 0;
  }, [trip]);

  const [point] = useState(() => new Vector3());
  const update = useCallback<UpdateTour>((value, camera, width, height) => {
    if (range.current) range.current.value = String(value);
    const style = panel.current?.style;
    style?.setProperty("--ob-progress", (100 * value / TOTAL) + "%");
    // Keep the ceiling shade steady during the turns between projects.
    const walk = MathUtils.smoothstep(value, LIFT * .52, LIFT);
    style?.setProperty("--ob-shade", String(walk * (1 - MathUtils.smoothstep(value, TOTAL - 1.7, TOTAL))));
    const next = tourStage(trip.stations, value);
    const station = trip.stations[next - 1];
    if (next < 0) {
      const intro = introFrame(value);
      style?.setProperty("--ob-intro", String(intro.reveal));
      style?.setProperty("--ob-light", String(intro.opacity));
    } else if (station) {
      style?.setProperty("--ob-light", String(projectionAmount(station, value)));
      if (style && camera && width && height) {
        const anchor = captionAnchor(station, camera, width, height, PAD_HEIGHT, point);
        style.setProperty("--ob-x", anchor.x + "px");
        style.setProperty("--ob-y", anchor.y + "px");
        style.setProperty("--ob-radius", anchor.radius + "px");
      }
    } else {
      style?.setProperty("--ob-light", String(1 - walk));
    }
    setStage(next);
  }, [trip, point]);

  const openDetail = (panel?: PortfolioPanel) => {
    // Stop trackpad inertia before a project or the contact form takes focus.
    if (panel) seek(trip.progress);
    setDetail(panel);
  };

  const play = useCallback((pointerType?: string) => {
    // Play starts where the tour is: seated, mid-hall or at the window.
    trip.audio?.respond("play");
    seek(trip.progress);
    capturePointer(canvas.current, pointerType || (isMobileDevice ? "touch" : "mouse"));
    setPlaying(true);
  }, [seek, trip]);

  useEffect(() => {
    // The window and the terminal use the cursor themselves.
    if (playing && !crossing && !still && canvas.current) return bindPlayPointer(canvas.current, setLook);
  }, [playing, crossing, still]);

  function returnToPortfolio(from: "chair" | "restart") {
    if (from === "restart") sound.reset();
    setPlaying(false);
    setNearby({ area: "bridge", pikInFocus: false });
    // PIK returns to the dock with the tour. Keep the unlocked hatch and route.
    setExpedition(prev => from === "restart" ? initialExpedition : { ...prev, online: false });
    seek(0);
    update(0);
  }

  useEffect(() => {
    const el = panel.current;
    if (!el || !ready || detail) return;
    function wheel(event: WheelEvent) {
      if (playing || event.ctrlKey) return;
      event.preventDefault();
      if (inspection) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 600 : 1;
      scrollBy(trip, event.deltaY * unit / WHEEL_PX_PER_METRE);
    }
    function key(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (playing) {
        if (event.code === "F8" && !event.repeat) {
          event.preventDefault();
          setAiDebug(value => !value);
        }
        if (event.code === "Escape") releasePointer(canvas.current);
        return;
      }
      if (event.code === "KeyP" && !event.repeat) {
        setInspection(inspection ? undefined : "helmet");
        return;
      }
      if (inspection) {
        if (event.code === "Escape") setInspection(undefined);
        if (event.code === "KeyH" && !event.repeat) setInspection(inspection === "face" ? "helmet" : "face");
        return;
      }
      if (event.target instanceof HTMLButtonElement && ["Space", "Enter"].includes(event.code)) return;
      const bookmark = event.code.startsWith("Digit") && trip.stations[Number(event.code.slice(5)) - 1];
      if (event.code === "Enter" && trip.progress === TOTAL) play();
      else if (bookmark) seek(stopAt(bookmark));
      else if (event.code === "Home") seek(0);
      else if (event.code === "End") seek(TOTAL);
      else if (["ArrowDown", "ArrowRight", "Space", "PageDown"].includes(event.code)) scrollBy(trip, event.code.startsWith("Arrow") ? 1.1 : MAX_LEAD);
      else if (["ArrowUp", "ArrowLeft", "PageUp"].includes(event.code)) scrollBy(trip, event.code.startsWith("Arrow") ? -1.1 : -MAX_LEAD);
      else return;
      event.preventDefault();
    }
    el.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    return () => {
      el.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", key);
      if (playing) useControlStore.getState().resetControls();
    };
  }, [playing, ready, play, seek, trip, inspection, detail]);

  return (
    <MainWrapperOffset isFullHeight>
      <Leva hidden />
      <div className="obrii" style={hudColors} ref={panel} data-lenis-prevent data-playing={playing} data-inspecting={!!inspection}
        onTouchStart={e => { touch.current = e.touches[0].clientY; }}
        onTouchMove={e => {
          if (!ready || detail || playing || inspection || e.touches.length !== 1 || (e.target as Element).closest("button,input")) return;
          const y = e.touches[0].clientY;
          scrollBy(trip, (touch.current - y) / TOUCH_PX_PER_METRE);
          touch.current = y;
        }}
      >
        <Flight aiDebug={playing && aiDebug && !crossing && !menuOpen} helmetStyle={helmetStyle} canvasRef={canvas} trip={trip} playing={playing} inspection={inspection} load={setStations} update={update} onReady={warm}
          systems={{ expedition, link, onNearby: setNearby, opened, onRead, terminal, crossing, onEnter: enter }} />
        {crossing && <PortalTravel crossing={crossing} stay={() => setCrossing(undefined)} />}
        {playing && !atDesk && !crossing && !still && !menuOpen && <InitKeyboardController isIgnorePause />}
        {playing && aiDebug && !crossing && !menuOpen && <PikDebug link={link} />}
        {playing && !crossing && <GuideHud trip={trip} link={link} nearby={nearby} state={expedition} update={setExpedition} onEnter={enter}
          canvas={canvas} onPortfolio={() => returnToPortfolio("chair")} />}
        <div className="obrii-top">
          <LabsBackButtonInline className="obrii-back" />
          <div className="obrii-id">
            <svg viewBox="0 0 48 36" fill="currentColor" aria-hidden="true">
              <path d={horizon} /><path d={beacon} fill={deckTheme.primary} />
            </svg>
            ОБРІЙ <b>03</b>
          </div>
          <div className="obrii-tools">
            {loaded && sound.status !== "prompt" && <SoundButton status={sound.status} toggle={sound.toggle} />}
            {ready && !playing ? (
              <DeckButton
                className="obrii-portrait" aria-pressed={!!inspection}
                onClick={() => setInspection(inspection ? undefined : "helmet")}
                title="Огляд пілота (P)"
              >
                {inspection ? <X size={15} /> : <ScanFace size={15} />}
                {inspection ? "До сцени" : "Пілот"}
              </DeckButton>
            ) : playing && <span className="obrii-mode"><i />{atDesk ? "Термінал" : "Вільний рух"}</span>}
          </div>
        </div>
        {!loaded && <DeckLoading mounted={warmed && stations.length === chapters.length} onDone={reveal} />}
        {loaded && sound.status === "prompt" && <SoundChoice choose={sound.choose} />}
        {inspection && (
          <div className="obrii-inspection">
            <span><MoveHorizontal size={15} /> Потягніть, щоб оглянути</span>
            <div role="group" aria-label="Шолом пілота">
              <DeckButton aria-pressed={inspection === "helmet" && helmetStyle === "prism"} onClick={() => chooseHelmet("prism")}>Призма</DeckButton>
              <DeckButton aria-pressed={inspection === "helmet" && helmetStyle === "classic"} onClick={() => chooseHelmet("classic")}>Класика</DeckButton>
              <DeckButton aria-pressed={inspection === "face"} onClick={() => setInspection("face")}>Без шолома</DeckButton>
            </div>
          </div>
        )}
        {ready && !inspection && !playing && (
          <div className="obrii-story" aria-live={active ? "polite" : "off"} aria-atomic="true">
            <div className="sci-fi-scanline" aria-hidden />
            {stage < 0 && <PortfolioIntro />}
            {active && <PortfolioCaption key={active.module.id} station={active} open={openDetail} contactOpen={detail === "contact"} />}
          </div>
        )}
        {ready && (playing ? (
          <div className="obrii-play" hidden={atDesk || !!crossing}>
            <DeckButton onClick={() => returnToPortfolio("restart")} className="obrii-replay"><RotateCcw size={14} /> Спочатку</DeckButton>
            <PlayMenu memory={memory} open={menuOpen} setOpen={setMenuOpen} look={look} />
          </div>
        ) : (
          <>
            {finished && (
              <section className="obrii-finale">
                <span>{t("portfolio.tour.interactive")}</span>
                <h2 className="sci-fi-hero-title">{t("portfolio.tour.explore")}</h2>
                <DeckButton selected className="obrii-start" onClick={e => play((e.nativeEvent as PointerEvent).pointerType)}>
                  <Play size={15} fill="currentColor" aria-hidden /> Play
                </DeckButton>
              </section>
            )}
            <div className="obrii-bottom">
              {!finished && stage < 0 && (
                <div className="obrii-help">
                  <Mouse size={15} />{t("portfolio.tour.rise")}<ChevronDown size={14} />
                </div>
              )}
              <div className="obrii-timeline">
                <div className="obrii-track">
                  <input ref={range} type="range" aria-label={t("portfolio.tour.path")} aria-valuetext={active && chapterTitle(active.module, t)} min={0} max={TOTAL} step="any" defaultValue={0}
                    onChange={e => seek(e.currentTarget.valueAsNumber)} />
                  {stations.map((s, i) => (
                    <button key={s.module.id} title={chapterTitle(s.module, t)} aria-label={s.module.id + " " + chapterTitle(s.module, t)} aria-pressed={stage === i + 1}
                      onClick={() => seek(stopAt(s))} style={{ left: stopAt(s) / TOTAL * 100 + "%" }}>
                      <b>{s.module.id}</b><span>{chapterTitle(s.module, t)}</span>
                    </button>
                  ))}
                </div>
                <DeckButton selected={!finished} className="obrii-quick-play" title={t("portfolio.tour.playNow")} aria-label={t("portfolio.tour.playNow")}
                  onClick={e => play((e.nativeEvent as PointerEvent).pointerType)}>
                  <Play size={13} fill="currentColor" aria-hidden="true" /> Play
                </DeckButton>
              </div>
            </div>
          </>
        ))}
      </div>
      {detail && detail !== "contact" && <PortfolioDetail id={detail.project} close={() => setDetail(undefined)} />}
    </MainWrapperOffset>
  );
}

export default function ObriiInit() {
  return <SceneError><Obrii /></SceneError>;
}
