import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { useTranslation } from "react-i18next";
import { useProgress } from "@react-three/drei";
import { Physics } from "@react-three/rapier";
import { Leva } from "leva";
import { MathUtils, Vector3, Vector4, type Camera } from "three";
import { Mouse, Play, RotateCcw, ChevronDown, ScanFace, X, MoveHorizontal } from "lucide-react";
import MainWrapperOffset from "@/components/ui-abc/main-wrapper-offset";
import InitKeyboardController from "@/components/common/game-controller/init-keyboard";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import { getDprCap, isMobileDevice } from "@/utils/device-capabilities";
import { LabsBackButtonInline } from "../../../labs-back-button";
import { SceneLoadingOverlay, SceneReadyReporter } from "../scene-loading";
import { sciFiLoadingFadeMs } from "../sci-fi/sci-fi-intro.config";
import { deckTheme, ice } from "./palette";
import { beacon, horizon } from "./insignia";
import { DeckButton } from "./deck-button";
import { Deck } from "./deck";
import { actionAt, consoleEvent, destinations, finishReader, initialExpedition, type Nearby } from "./expedition";
import { Crossing } from "./crossing";
import { PortalTravel } from "./portal-travel";
import { ConsoleMotion } from "./console-motion";
import { GuideHud } from "./guide-hud";
import { PikLink } from "./pik-dialogue";
import type { Systems } from "./ship-systems";
import { SoundButton, SoundChoice } from "./sound-controls";
import { useDeckSound } from "./use-deck-sound";
import { EarthWindow } from "./earth-window";
import { Pilot } from "./pilot";
import { bindPlayPointer, capturePointer, releasePointer, type LookMode } from "./play-pointer";
import type { Inspection } from "./portrait-camera";
import {
  CAMERA_DISTANCE, CAMERA_FAR, CAMERA_FOV, CAMERA_NEAR, LIFT, MAX_LEAD, SEAT, TOTAL, TOUCH_PX_PER_METRE, WHEEL_PX_PER_METRE,
  captionAnchor, introFrame, projectionAmount, tourStage, scrollBy, stopAt, type Journey, type Station,
} from "./journey";
import { PAD_HEIGHT } from "./projector-base";
import { createDeckCableWorld } from "./cable-colliders";
import { chapters, chapterTitle } from "./portfolio-route";
import { PortfolioCaption, PortfolioDetail, PortfolioIntro, type PortfolioPanel } from "./portfolio";
import { resetShipLife, useShipLife } from "./ship-life";
import "./obrii.css";

const hudColors = {
  "--ob-accent": deckTheme.primary,
  "--ob-ice": ice,
  "--ob-ink": deckTheme.background,
  "--ob-label": deckTheme.foreground,
} as CSSProperties;

function DeckLoading({ mounted, onDone }: { mounted: boolean; onDone: () => void }) {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    if (mounted) {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // Let the line reach 100% before the scene fades in, even on a cache hit.
      const id = window.setTimeout(onDone, reduced ? 0 : 300 + sciFiLoadingFadeMs);
      return () => window.clearTimeout(id);
    }
    // Three loads nested files in waves. Keep the line moving forward and
    // reserve the last part for Suspense, physics and the first canvas frames.
    const update = ({ progress, active }: { progress: number; active: boolean }) => {
      if (active && Number.isFinite(progress)) {
        setProgress(current => Math.max(current, Math.floor(progress * .95)));
      }
    };
    update(useProgress.getState());
    return useProgress.subscribe(update);
  }, [mounted, onDone]);

  return (
    <div className="obrii-loading" data-mounted={mounted} style={{ animationDuration: `${sciFiLoadingFadeMs}ms` }}>
      <SceneLoadingOverlay label="Завантаження" progress={mounted ? 100 : progress} />
    </div>
  );
}

class SceneError extends Component<{children: ReactNode}, {failed: boolean}> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? (
      <div className="obrii-message" role="alert">
        Не вдалося завантажити корабель.
        <DeckButton onClick={() => window.location.reload()}>Спробувати знову</DeckButton>
      </div>
    ) : this.props.children;
  }
}

type UpdateTour = (value: number, camera?: Camera, width?: number, height?: number) => void;

function Progress({ trip, update }: { trip: Journey; update: UpdateTour }) {
  const previous = useRef({ value: -1, width: 0, height: 0 });
  useFrame(({ camera, size: { width, height } }) => {
    const last = previous.current;
    if (last.value === trip.progress && last.width === width && last.height === height) return;
    last.value = trip.progress;
    last.width = width;
    last.height = height;
    update(trip.progress, camera, width, height);
  });
  return null;
}

function ProjectSpeech({ link }: { link: PikLink }) {
  useFrame(({ camera, size }) => link.project(camera, size.width, size.height));
  return null;
}

function Flight({ canvasRef, trip, playing, inspection, load, update, onReady, systems }: {
  canvasRef: Ref<HTMLCanvasElement>;
  systems: Systems;
  onReady: () => void;
  inspection?: Inspection;
  trip: Journey; playing: boolean; load: (stations: Station[]) => void; update: UpdateTour;
}) {
  // The pilot solves the same obstacles the companion poses each frame.
  const shut = systems.expedition.door !== "open";
  const cableWorld = useMemo(() => createDeckCableWorld(shut), [shut]);
  return (
    <Canvas
      ref={canvasRef}
      style={{ position: "absolute", inset: 0 }}
      flat dpr={[1, Math.min(1.5, getDprCap()[1])]}
      camera={{ position: [0, 1.7, CAMERA_DISTANCE - SEAT], near: CAMERA_NEAR, far: CAMERA_FAR, fov: CAMERA_FOV }}
      gl={{ antialias: !isMobileDevice, powerPreference: "high-performance" }}
      fallback={<div className="obrii-message">Для перегляду потрібна підтримка WebGL 2.</div>}
    >
      <Suspense fallback={null}>
        <EarthWindow inspecting={!!inspection} />
        <Physics paused={!playing || !!systems.crossing} interpolate updatePriority={-.25} gravity={[0, -9.81, 0]} numSolverIterations={8}>
          <Deck trip={trip} cableWorld={cableWorld} playing={playing} inspecting={!!inspection} onLoad={load} systems={systems} />
          <Pilot trip={trip} playing={playing} inspection={inspection} cableWorld={cableWorld} systems={systems} />
          <ProjectSpeech link={systems.link} />
          {!inspection && !playing && <Progress trip={trip} update={update} />}
        </Physics>
        <SceneReadyReporter onReady={onReady} />
      </Suspense>
    </Canvas>
  );
}

function Obrii() {
  const { t } = useTranslation();
  const [trip] = useState<Journey>(() => ({ target: 0, progress: 0, speed: 0, stations: [], arc: new Vector4(0,0,0,0) }));
  const [stations, setStations] = useState<Station[]>([]);
  const [playing, setPlaying] = useState(false);
  const [link] = useState(() => new PikLink());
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
  const canvas = useRef<HTMLCanvasElement>(null);
  const [detail, setDetail] = useState<PortfolioPanel>();
  const [stage, setStage] = useState(-1);
  const [inspection, setInspection] = useState<Inspection>();
  const panel = useRef<HTMLDivElement>(null);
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
    // Both Play buttons start at the window, even mid-scroll.
    trip.audio?.respond("play");
    seek(TOTAL);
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
        <Flight canvasRef={canvas} trip={trip} playing={playing} inspection={inspection} load={setStations} update={update} onReady={warm}
          systems={{ expedition, link, onNearby: setNearby, opened, onRead, terminal, crossing, onEnter: enter }} />
        {crossing && <PortalTravel crossing={crossing} stay={() => setCrossing(undefined)} />}
        {playing && !atDesk && !crossing && !still && <InitKeyboardController isIgnorePause />}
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
            <div role="group" aria-label="Огляд пілота">
              <DeckButton aria-pressed={inspection === "helmet"} onClick={() => setInspection("helmet")}>У шоломі</DeckButton>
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
            <span className="obrii-keys">
              <span><kbd>WASD</kbd> рух</span>
              <span><kbd>Shift</kbd> біг</span>
              <span><kbd>Пробіл</kbd> стрибок</span>
              {look === "locked" && <><span><Mouse size={14} aria-hidden /> огляд</span><span><kbd>Esc</kbd> звільнити курсор</span></>}
              {look === "free" && <span>Клік по сцені · керувати камерою</span>}
              {look === "drag" && <span>Потягніть мишею для огляду</span>}
            </span>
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
