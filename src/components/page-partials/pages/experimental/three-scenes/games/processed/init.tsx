import { Suspense, useEffect, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import { Group } from "three";
import { Physics, interactionGroups } from "@react-three/rapier";
import MainWrapperOffset from "@/components/ui-abc/main-wrapper-offset";
import InitKeyboardController from "@/components/common/game-controller/init-keyboard";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import ThreeLoader from "../../common/three-loader";
import { CharacterController } from "../../character-controller/controller/character-controller";
import { CodeworldsCharacter } from "../codeworlds/character";
import { Level } from "./experience/level";
import { InteractionProbe } from "./experience/interaction-probe";
import { FirstPersonRig } from "./experience/first-person-rig";
import { ExitTrigger, Horde } from "./experience/horde";
import { Overlays } from "./ui/overlays";
import { Hud, Intro } from "./ui/hud";
import { playRadioStatic, preloadSounds } from "./audio";
import { Weapon } from "./experience/weapon";
import { Soundscape } from "./experience/soundscape";
import { COUNTDOWN_S, InteractableId, RADIO_S, isRadioOn, resetProcessedGame, useProcessedStore } from "./store";

/**
 * ОБРОБЛЕНІ — cold open: 31.12.1999, ten seconds to midnight. Andrii's Y2K bug opens every
 * door in Object «Світанок» — including sector D. Reach the service exit; the Processed
 * follow the loudest sound, so the radio is the way past them.
 */

const PROMPTS: Record<InteractableId, string> = {
  terminal: "Термінал",
  cards: "Картки",
  radio: "Радіо",
  "sector-door": "Двері «Сектор Д»",
  bed: "Ліжко",
};

function clearInput() {
  useControlStore.setState({ forward: false, backward: false, leftward: false, rightward: false, run: false, jump: false, primaryClick: false });
}

function interact(id: InteractableId) {
  const { open, phase, activateRadio } = useProcessedStore.getState();
  const chaos = phase === "chaos";
  if (id === "radio") {
    if (!chaos) { open("radio"); return; }
    if (isRadioOn()) return;
    activateRadio();
    playRadioStatic(RADIO_S);
    return; // no overlay: the player must keep moving
  }
  if (id === "terminal") {
    open("message", chaos
      ? "На екрані: «01.01.1900 00:00. ВСІ ЗАМКИ: ВІДЧИНЕНО. ПОДАЧА СЕДАТИВУ: ЗУПИНЕНО». Останній рядок ти не писав. Але спричинив."
      : "ЯКЩО РІК = 00 ТО ВІДЧИНИТИ_ВСІ_ДВЕРІ() — рядок прийнято. Назад дороги немає.");
  } else if (id === "cards") open("cards");
  else if (id === "sector-door") {
    open("message", chaos ? "Звідти вони й виходять. Не стій тут." : "Зачинено. Доступ: рівень 2. За дверима — рівний гул вентиляції і щось схоже на кроки.");
  } else open("message", "Твоє ліжко. Під матрацом — Маркова карта «секретної країни». Ти забираєш її з собою.");
}

export default function Init() {
  const playerVisualRef = useRef<Group>(null);
  const overlay = useProcessedStore((s) => s.overlay);
  const nearby = useProcessedStore((s) => s.nearby);
  const ps1 = useProcessedStore((s) => s.ps1);
  const phase = useProcessedStore((s) => s.phase);
  const run = useProcessedStore((s) => s.run);
  const togglePs1 = useProcessedStore((s) => s.togglePs1);
  const cameraMode = useProcessedStore((s) => s.cameraMode);
  const toggleCameraMode = useProcessedStore((s) => s.toggleCameraMode);
  const startCountdown = useProcessedStore((s) => s.startCountdown);
  const firstPerson = cameraMode === "first-person";
  const alarm = phase === "chaos" || phase === "dead" || phase === "escaped";
  const inputBlocked = !!overlay || phase === "intro" || phase === "dead" || phase === "escaped";

  // Countdown → midnight.
  useEffect(() => {
    if (phase !== "countdown") return;
    const id = window.setTimeout(() => useProcessedStore.getState().startChaos(), COUNTDOWN_S * 1000);
    return () => window.clearTimeout(id);
  }, [phase, run]);

  useEffect(() => {
    if (!inputBlocked) return;
    clearInput();
    if (document.pointerLockElement) document.exitPointerLock();
  }, [inputBlocked]);

  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => {
      const state = useProcessedStore.getState();
      if (event.key === "Escape") { state.close(); return; }
      if (event.target instanceof Element && event.target.closest("input, textarea, select")) return;
      if (event.repeat) return;
      if (state.phase === "intro" && (event.code === "Enter" || event.code === "KeyE")) { preloadSounds(); state.startCountdown(); return; }
      if ((state.phase === "dead" || state.phase === "escaped") && (event.code === "KeyR" || event.code === "Enter")) { state.restart(); return; }
      if (event.code === "KeyE") {
        event.preventDefault();
        if (state.overlay) state.close();
        else if (state.nearby) { clearInput(); interact(state.nearby); }
      }
      if (event.code === "KeyV" && !state.overlay) state.toggleCameraMode();
    };
    window.addEventListener("keydown", keyDown);
    return () => window.removeEventListener("keydown", keyDown);
  }, []);

  useEffect(() => () => { clearInput(); resetProcessedGame(); }, []);

  return <MainWrapperOffset isFullHeight className="flex min-h-0 flex-1 flex-col">
    <div className="relative min-h-[340px] flex-1 overflow-hidden bg-black">
      {!inputBlocked && <InitKeyboardController isIgnorePause />}
      <ThreeLoader />
      <Canvas dpr={ps1 ? 0.38 : [1, 2]} camera={{ position: [2, 2.5, -2], fov: 58, near: 0.05, far: 60 }}
        gl={{ antialias: false }} className="!absolute inset-0 touch-none"
        onPointerDown={(event) => {
          if (!inputBlocked && event.pointerType === "mouse" && !document.pointerLockElement) {
            void (event.target as HTMLCanvasElement).requestPointerLock()?.catch(() => {});
          }
        }}
        style={{ imageRendering: ps1 ? "pixelated" : "auto" }}>
        <color attach="background" args={["#050806"]} />
        <fog attach="fog" args={["#050806", 6, 22]} />
        <ambientLight intensity={alarm ? 0.2 : 0.35} color={alarm ? "#c27a70" : "#a8c2b0"} />
        <Suspense fallback={null}>
          <Physics key={run} gravity={[0, -9.81, 0]}>
            <CharacterController cameraMode={cameraMode}
              startPosition={[0, 1.3, -1.6]} startModelRotationY={Math.PI} moveSpeed={6} jumpForce={0}
              capsuleCollisionGroups={interactionGroups(0, [1])} raycastFilterGroups={[1]}
              renderCharacter={({ modelRef, controllerState }) => (
                <group ref={modelRef} position={[0, -1.2, 0]}>
                  <group ref={playerVisualRef}>
                    <CodeworldsCharacter isMoving={controllerState.isMoving} isSprinting={controllerState.isSprinting}
                      isGrounded={controllerState.isGrounded} isJumpPreparing={controllerState.isJumpPreparing}
                      isMovingJump={controllerState.isMovingJump} verticalVelocity={controllerState.velocity.y} />
                  </group>
                </group>
              )} />
            <FirstPersonRig playerRef={playerVisualRef} enabled={firstPerson} />
            <InteractionProbe playerRef={playerVisualRef} />
            <Horde />
            <Weapon />
            <Soundscape />
            <ExitTrigger />
            <Level alarm={alarm} />
          </Physics>
        </Suspense>
      </Canvas>

      <div className="pointer-events-none absolute left-4 top-4 font-mono text-[11px] leading-relaxed text-[#cfe3d3]/80">
        <p className="text-sm font-bold tracking-[0.3em] text-[#cfe3d3]">ОБРОБЛЕНІ</p>
        <p>Об'єкт «Світанок»</p>
      </div>
      <div className="absolute right-4 top-4 flex gap-2 font-mono text-[11px]">
        <button onClick={toggleCameraMode}
          className="border border-white/20 bg-black/60 px-3 py-1 text-white/70 hover:text-white">
          {firstPerson ? "1-ша особа" : "3-тя особа"} · V
        </button>
        <button onClick={togglePs1}
          className="border border-white/20 bg-black/60 px-3 py-1 text-white/70 hover:text-white">
          {ps1 ? "PS1 · увімк." : "PS1 · вимк."}
        </button>
      </div>

      {nearby && !overlay && !inputBlocked && (
        <div className="pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 border border-white/30 bg-black/70 px-4 py-2 font-mono text-sm text-white">
          <span className="mr-2 text-[#2fae4f]">[E]</span>{PROMPTS[nearby]}
        </div>
      )}
      <p className="pointer-events-none absolute bottom-4 left-4 font-mono text-[11px] text-white/50">
        Клік — захопити мишу · ЛКМ — постріл · R — перезарядка · WASD — рух · Shift — біг · E — взаємодія · V — камера · Esc — закрити
      </p>
      <Hud />
      <Overlays />
      {phase === "intro" && <Intro onStart={() => { preloadSounds(); startCountdown(); }} />}
    </div>
  </MainWrapperOffset>;
}
