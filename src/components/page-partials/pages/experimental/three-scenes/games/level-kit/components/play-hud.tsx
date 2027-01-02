import { useTranslation } from "react-i18next";
import { DeckButton } from "../../../demo-scenes/obrii/hud/deck-button";
import { DeckLanguage } from "../../../demo-scenes/obrii/hud/deck-language";
import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import { Backpack, ArrowLeft, Clapperboard, LoaderCircle, Rotate3D, Square, Volume2, VolumeX } from "lucide-react";
import { HeroOrbit, HeroOrbitControls } from "./hero-orbit";
import { isFlowCourse } from "../flow-course";
import { FlowHud } from "./flow-hud";
import { useSoundEnabledStore } from "@/storage/soundEnabled";
import { useEffect, useLayoutEffect, useMemo, type MouseEvent, type ReactNode } from "react";
import { useCarry } from "../../../character-controller/carry/carry-store";
import { flashlightItem, MOVE_KEYS } from "../../../character-controller/carry/flashlight-controls";
import { GameMenu, Kbd, GameMenuButton, type MenuItem, type MenuKey } from "../../../character-controller/hud/game-menu";
import { InventoryScreen } from "../inventory/inventory-screen";
import { useInventory } from "../inventory/inventory-store";
import { useGameMenu } from "../../../character-controller/hud/use-game-menu";
import { useRifle } from "../../../character-controller/rifle/rifle-store";
import { isBlade, WEAPONS, weaponLabel } from "../../../character-controller/rifle/weapons";
import { Debrief, RunHud } from "../../arah/run-hud";
import { WeaponWheel } from "./weapon-wheel";
import { DummyHud } from "./dummy-hud";
import { ExpeditionNote } from "./expedition-beacon";
import { MAX_HP, useHitMarker, useVitals } from "../enemies/level-combat";
import { useLoot } from "../enemies/weapon-loot";
import { torchKey, useLoadout } from "../player-loadout";
import { useLevelSource, usePlaySession } from "../play-session";
import "./arah.css";
import { ClawMarks } from "./claw-marks";
import { BloodOnScreen } from "./melee-splash";
import { Delivery, GreenhouseObjective } from "../greenhouse/hud";
import { bunkerBlackout } from "../greenhouse/run";
import { useRide } from "../vehicle/ride";

/** At the truck: how to get in, and on the way out once it stands. */
function RidePrompt() {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const { near, phase, still } = useRide();
  const label = phase === "drive" ? still && "leaveCar" : phase === "out" && near && "takeWheel";
  if (!label) return null;
  return (
    <div className="arah-pickup pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center">
      <div className="flex items-center gap-2 rounded-full border border-border/20 bg-background/85 py-1.5 pr-4 pl-1.5 font-mono text-xs text-foreground backdrop-blur-md">
        <kbd className="grid size-6 place-items-center rounded-full bg-foreground text-[11px] font-bold text-background">E</kbd>
        {t(label)}
      </div>
    </div>
  );
}

const PICKUP_LABELS: Record<string, string> = { flashlight: "takeTorch" };

/** Play: what E does at the pick-up the player stands by. */
function PickupPrompt() {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const focus = useCarry((s) => s.focus);
  const { level } = useLevelSource();
  const pickup = focus ? level.objects.find(o => o.id === focus)?.pickup : undefined;
  const drop = useLoot(s => s.focus);
  const weapon = useRifle(s => s.weapon);
  const primary = useLoadout(s=>s.sheathed?.weapon) ?? weapon;
  const reserve = useLoadout(s => s.spare?.weapon);
  const offer = useLoadout(s => s.offer?.slot);
  if (!pickup && !drop && !offer) return null;
  return (
    <div className="arah-pickup pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center">
      <div className="flex items-center gap-2 rounded-full border border-border/20 bg-background/85 py-1.5 pr-4 pl-1.5 font-mono text-xs text-foreground backdrop-blur-md">
        <kbd className="grid size-6 place-items-center rounded-full bg-foreground text-[11px] font-bold text-background">E</kbd>
        {pickup ? t(PICKUP_LABELS[pickup] ?? "take") : drop && (
          <span>{t("swap")} · {t(primary === "pistol" && reserve ? reserve : primary)} → {t(drop.weapon)}
            {!WEAPONS[drop.weapon].melee && ` (${drop.ammo})`}</span>
        )}
        {!pickup && !drop && offer && <span>{t("take")} · {t(offer.look ?? offer.weapon)}</span>}
      </div>
    </div>
  );
}

const PLAY_KEYS: MenuKey[] = [
  ...MOVE_KEYS,
  { keys: ["C"], label: "kneel" },
  { keys: ["Z"], label: "lie" },
  { keys: ["E"], label: "pick" },
  { keys: ["G"], label: "throw" },
  { keys: ["F"], label: "light" },
  { keys: ["T"], label: "wheelKey" },
  { keys: ["1"], label: "arm" },
  { keys: ["$right", "Q"], label: "aim" },
  { keys: ["$left"], label: "shoot" },
  { keys: ["$right", "Q"], label: "guard" },
  { keys: ["V"], label: "push" },
  { keys: ["R"], label: "reloadKey" },
  { keys: ["M"], label: "audio" },
  { keys: ["$click"], label: "capture" },
  { keys: ["Esc"], label: "esc" },
  { keys: ["Tab"], label: "inventory.key" },
  { keys: ["H"], label: "menu" },
];

const VITER_KEYS = PLAY_KEYS.flatMap(key => key.label === "kneel" ? [
  { keys: ["Shift", "W", "$space"], label: "flow.bank" },
  { keys: ["Shift", "W", "C"], label: "flow.slide" },
  { keys: ["Shift", "W", "B"], label: "flow.dive" },
  key,
] : [key]);
const FLOW_KEYS = [{ keys: ["R"], label: "flow.reset" }, ...VITER_KEYS];
const BUNKER_KEYS = PLAY_KEYS.flatMap(key => key.label === "throw" ? [
  { keys: ["Shift + G"], label: "throw" },
  { keys: ["2", "3"], label: "rackWeapons" },
  { keys: ["4"], label: "swapPistol" },
  { keys: ["5"], label: "takeGrenade" },
  { keys: ["G"], label: "throwGrenade" },
] : [key]);

function flashDamage(node: HTMLDivElement | null) {
  node?.animate([{ opacity: 1 }, { opacity: 0.82, offset: 0.22 }, { opacity: 0 }], { duration: 520, fill: "forwards" });
}

function IncomingHit({ bearing }: { bearing: number | null }) {
  return (
    <div ref={flashDamage} aria-hidden className="absolute inset-0 flex items-center justify-center"
      style={{ boxShadow: "inset 0 0 95px 12px #a80808a6",
        background: bearing === null ? undefined : `linear-gradient(${bearing}rad, #ce151576, transparent 36%)` }}>
      {bearing !== null && <svg width="184" height="184" viewBox="-92 -92 184 184"
        style={{ transform: `rotate(${bearing}rad)`, filter: "drop-shadow(0 1px 2px #360300bb)" }}>
        <path d="M-43 -64 Q0 -96 43 -64 Q0 -80 -43 -64" fill="#ff392e" />
        <path d="M-10 -79 L0 -86 10 -79 0 -76Z" fill="#ffccae" />
      </svg>}
    </div>
  );
}

function confirmHit(node: SVGSVGElement | null) {
  if (!node) return;
  const kill = node.dataset.kind === "kill";
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  node.animate([
    { opacity: 1, transform: reduced ? "none" : "scale(1.34)" },
    { opacity: 1, transform: "scale(1)", offset: 0.25 },
    { opacity: 1, transform: "scale(1)", offset: 0.52 },
    { opacity: 0, transform: reduced ? "none" : "scale(0.9)" },
  ], { duration: kill ? 345 : 165, fill: "forwards" });
}

function HitMarker() {
  const { count, kind } = useHitMarker();
  if (!count) return null;
  const size = kind === "kill" ? 74 : 60;
  return (
    <div aria-hidden className="absolute inset-0 flex items-center justify-center">
      <svg key={count} ref={confirmHit} data-kind={kind} width={size} height={size} viewBox="-30 -30 60 60"
        fill={kind === "kill" ? "#ff4938" : kind === "head" ? "#ffca58" : "#fff"}
        style={{ filter: "drop-shadow(0 1px 1px #000c)" }}>
        {[0, 90, 180, 270].map(angle =>
          <path key={angle} transform={`rotate(${angle})`} d="M5 7 L7 5 16 16Z" />)}
      </svg>
    </div>
  );
}

function PlayerHealth({ top }: { top: number }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const { hp, hit, protected: grace, splash, bearing } = useVitals();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 overflow-hidden" style={{ top }}>
      <ClawMarks splash={splash} bearing={bearing} />
      {splash && hp > 0 && <BloodOnScreen splash={splash} />}
      {hp === 0 ? (
        <div className="absolute inset-x-0 bottom-[12%] mx-auto w-fit rounded-full bg-black/65 px-5 py-2 text-sm font-medium text-white" role="status">
          {t("respawn")}
        </div>
      ) : hit > 0 && !grace && (
        <IncomingHit key={hit} bearing={bearing} />
      )}
      <HitMarker />
      <DummyHud />
      <div className="arah-health absolute bottom-6 left-4 flex h-9 items-center gap-2 rounded-full border border-border/20 bg-background/85 px-4 font-mono text-xs text-foreground backdrop-blur-md">
        <span className={hp > 30 ? "text-emerald-500" : "text-red-500"}>✚</span>
        <div role="meter" aria-label={t("health")} aria-valuenow={hp} aria-valuemin={0} aria-valuemax={MAX_HP}
          className="relative h-1.5 w-24 overflow-hidden rounded-full bg-foreground/20">
          <div className="absolute inset-y-0 left-0 bg-orange-300 transition-[width] delay-150 duration-300" style={{ width: (hp / MAX_HP) * 100 + "%" }} />
          <div className={`relative h-full transition-colors ${hp > 30 ? "bg-emerald-500" : "bg-red-500"}`} style={{ width: (hp / MAX_HP) * 100 + "%" }} />
        </div>
        <span>{hp}</span>
        {grace && <span>{t("protection")}</span>}
      </div>
    </div>
  );
}

/** Play: the rifle key while it is away; ammo and reload while it is out. */
function RifleHud() {
  const armed = useRifle((s) => s.armed);
  const ammo = useRifle((s) => s.ammo);
  const weapon = useRifle(s => s.weapon);
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const name = t(weaponLabel(weapon, useRifle(s => s.look)));
  const { magazine, melee } = WEAPONS[weapon];
  const blocking = useRifle(s => s.blocking && !s.firing);
  const counter = useRifle(s=>s.counterReady);
  const reloading = useRifle((s) => s.reloading);
  const key = (k: string) => (
    <kbd className="grid h-6 min-w-6 place-items-center rounded-full bg-foreground px-1.5 text-[11px] font-bold text-background">{k}</kbd>
  );
  return (
    <div className="arah-weapon max-w-[95vw] flex-wrap justify-center pointer-events-none fixed right-4 bottom-6 z-50 flex items-center gap-2 rounded-full border border-border/20 bg-background/85 py-1.5 pr-4 pl-1.5 font-mono text-xs text-foreground backdrop-blur-md">
      <span title={t("wheelKey")}>{key("T")}</span>
      {armed && isBlade(weapon) ? <>
        {key("6 ↔ 7")}
        <span className={counter ? "text-amber-300" : ""}>{counter ? t("riposte") : name}</span>
        {key(t("left"))}{t("combo")}{key(t("right"))}<span className={blocking ? "text-amber-500" : ""}>{t("block")}</span>
        {key("X")}{t("chop")}{key("R")}{t("spin")}{key("V")}{t("kick")}
      </> : armed && melee ? <>{key(t("left"))}{name}{key(t("right"))}<span className={blocking ? "text-amber-500" : undefined}>{t("block")}</span>{key("V")}{t("kick")}</> : armed ? (
        <>
          {key("R")}
          <span className={ammo === 0 ? "text-destructive" : undefined}>
            {name} · {reloading ? t("reload") : `${ammo} / ${magazine}`}
          </span>
          {key("V")}{t("kick")}
        </>
      ) : (
        <>
          {key("1")}
          {name}
          {key("V")}{t("kick")}
        </>
      )}
    </div>
  );
}

/** Play: what the player carries — the level's pick-ups, or the torch a level without them starts with. */
function usePlayItems(): MenuItem[] {
  const { level: { objects }, testPose: test } = useLevelSource();
  const pickups = useMemo(() => objects.filter((o) => o.pickup === "flashlight"), [objects]);
  const light = usePlaySession((s) => s.flashlightOn);
  const held = useCarry((s) => s.held);
  const busy = useCarry((s) => s.busy);
  const toggle = torchKey;
  const blackout = usePlaySession(s => bunkerBlackout(s.greenhouse?.stage));
  if (blackout) return [];
  if (test && /^(torch|lit)\./.test(test) || !test && !pickups.length) return [flashlightItem({ id: "torch", light, busy: false, toggle, tossable: false })];
  // only what is in hand: an item left lying in the level is not listed
  return pickups.filter((o) => held.includes(o.id)).map((o) => flashlightItem({ id: o.id, light, busy, toggle }));
}

/** Play: Tab opens the gear, H the game menu. The world stands still while either is open. */
function PlayMenu({ top }: { top: number }) {
  const [open, setOpen] = useGameMenu(true, "KeyH");
  const [gear, setGear] = useGameMenu(true);
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const { character, level } = useLevelSource();
  const showcase = level.desertStyle === "twin-suns" && character === "viter";
  const [inspect, setInspect] = useGameMenu(showcase, "KeyP");
  const orbit = useMemo(() => inspect ? new HeroOrbit() : undefined, [inspect]);
  const bunker = useLoadout(s => s.enabled);
  const items = usePlayItems();
  useEffect(() => {
    usePlaySession.setState({ playMenu: open || gear || !!orbit, orbit });
    useInventory.setState({ open: gear });
    if (open || gear || orbit) useControlStore.getState().resetControls();
    return () => {
      usePlaySession.setState({ playMenu: false, orbit: undefined });
      useInventory.setState({ open: false });
    };
  }, [open, gear, orbit]);
  if (orbit) return <HeroOrbitControls orbit={orbit} close={() => setInspect(false)} top={top} />;
  return (
    <>
      {showcase && !gear && !open && <DeckButton className="game-menu-trigger" aria-keyshortcuts="P" onClick={() => setInspect(true)}>
        <Rotate3D size={15} aria-hidden /><span>{t("inventory.inspect")}</span><Kbd>P</Kbd>
      </DeckButton>}
      <DeckButton className="game-menu-trigger" aria-expanded={gear} aria-keyshortcuts="Tab" onClick={() => { setOpen(false); setGear(!gear); }}>
        <Backpack size={15} aria-hidden /><span>{t("inventory.key")}</span><Kbd>Tab</Kbd>
      </DeckButton>
      {gear && <InventoryScreen top={top} dressing={character === "arah" || character === "ronin" || character === "viter"} onClose={() => setGear(false)} />}
      <GameMenuButton open={open} hotkey="H" onClick={() => { setGear(false); setOpen(!open); }} />
      <GameMenu open={open} onClose={() => setOpen(false)} items={items}
        keys={bunker ? BUNKER_KEYS : character !== "viter" ? PLAY_KEYS : isFlowCourse(level) ? FLOW_KEYS : VITER_KEYS} />
    </>
  );
}

/** Play: the sound switch. The game route has no site header, so the bar carries its own. */
function SoundButton({ game }: { game: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const sound = useSoundEnabledStore(s => s.sceneSound);
  if (!sound) return null;
  const Icon = sound.enabled ? Volume2 : VolumeX;
  const props = {
    "aria-pressed": !sound.enabled, "aria-keyshortcuts": "M", "aria-label": t("audio"), title: t("audio") + " · M",
    // Give the keyboard back to the game: Space on a focused button would press it again.
    onClick: (event: MouseEvent<HTMLButtonElement>) => { sound.toggle(); event.currentTarget.blur(); },
  };
  const icon = <Icon size={15} aria-hidden className={sound.enabled ? undefined : "text-red-400"} />;
  return game ? <DeckButton {...props}>{icon}<kbd>M</kbd></DeckButton>
    : <button type="button" className="inline-flex items-center rounded-full p-1 hover:bg-foreground/10" {...props}>{icon}</button>;
}

/** Play crosshair (flashlight aim): centered on the canvas, which starts below the header. */
function Crosshair({ top }: { top: number }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex items-center justify-center" style={{ top }}>
      <div className="relative h-6 w-6">
        <div className="absolute top-1/2 left-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/90 shadow-[0_0_3px_rgba(0,0,0,0.9)]" />
        <div className="absolute inset-0 rounded-full border border-white/50 shadow-[0_0_3px_rgba(0,0,0,0.6)]" />
      </div>
    </div>
  );
}

/** Play: the in-game HUD (health, weapon, prompts, menu) and the bar with Stop. */
export function PlayHud({ onExit, onRetry, openStudio, debug }: {
  onExit: () => void;
  onRetry?: () => void;
  openStudio?: () => void;
  debug?: (top: number, enemies: boolean) => ReactNode;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const game = !openStudio;
  const { level, character, testPose, cover } = useLevelSource();
  const arah = level.id === "arah";
  const worldName = arah ? t("arah") : level.name;
  useLayoutEffect(() => {
    if (testPose?.startsWith("lit.")) usePlaySession.setState({ flashlightOn: true });
    return () => usePlaySession.setState(usePlaySession.getInitialState());
  }, [testPose]);
  useEffect(() => {
    if (!game) return;
    const previous = document.title;
    document.title = worldName + (arah ? " · " + t("valley") : "") + " — " + t("ship");
    return () => { document.title = previous; };
  }, [game, t, arah, worldName]);
  const headerSize = useHeaderSizeStore((s) => game ? 0 : s.size);
  const playStatus = usePlaySession((s) => s.playStatus);
  const inspecting = usePlaySession(s => !!s.orbit);
  const hasEnemies = level.objects.some(o => o.type === "enemy" || o.type === "foundry");
  const down = useVitals(s => s.hp === 0);
  const flashlightOn = usePlaySession((s) => s.flashlightOn && !bunkerBlackout(s.greenhouse?.stage));
  const armed = useRifle((s) => s.armed);
  const landing = playStatus === "landing";
  useEffect(() => {
    if (!landing) return;
    const skip = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat || event.target instanceof HTMLButtonElement) return;
      event.preventDefault();
      usePlaySession.setState({ playStatus: "ready" });
    };
    window.addEventListener("keydown", skip);
    return () => window.removeEventListener("keydown", skip);
  }, [landing]);

  if (playStatus === "finished") return level.scenery === "greenhouse"
    ? <Delivery onExit={onExit} onRetry={onRetry} />
    : <Debrief onExit={onExit} onRetry={onRetry} top={headerSize} />;
  if (game && !arah && playStatus === "loading") return (
    <div className="arah-intro kit-world-intro" style={{ backgroundImage: cover ? 'linear-gradient(#02070c55,#02070ce6), url("' + cover + '")' : undefined }}>
      <DeckLanguage />
      <div role="status" data-level-loading>
        <span>{t("ship")}</span>
        <strong>{worldName}</strong>
        <p>{t("loading")}</p>
      </div>
      <DeckButton onClick={onExit}>{t("back")} · Esc</DeckButton>
    </div>
  );
  if (landing || (game && playStatus === "loading")) return (
    <div className="arah-intro" data-landing={landing} style={{ top: headerSize }}>
      {game && <DeckLanguage />}
      <div role="status" data-level-loading={!landing || undefined}>
        <span>{t("ship")} / 01</span>
        <strong>{t("arah")}</strong>
        <p>{t("valley")} / {t(landing ? "landing" : "loading")}</p>
        <div className="arah-brief">{t("mission.brief")}</div>
        {!landing && <LoaderCircle className="mt-4 size-4 animate-spin" />}
      </div>
      <DeckButton onClick={() => landing
        ? usePlaySession.setState({ playStatus: "ready" })
        : onExit()}>{landing ? t("skip") : t("exit") + " · Esc"}</DeckButton>
    </div>
  );
  return (
    <>
      {playStatus === "ready" ? !inspecting && <>
        <ExpeditionNote />
        {character === "viter" && isFlowCourse(level) && !down && <FlowHud armed={armed} />}
        {!down && (flashlightOn || armed) && <Crosshair top={headerSize} />}
        {!down && <PickupPrompt />}
        {!down && <RidePrompt />}
        {level.scenery === "greenhouse" && <GreenhouseObjective top={headerSize} />}
        {hasEnemies && <PlayerHealth top={headerSize} />}
        {!down && <RifleHud />}
        <WeaponWheel top={headerSize} />
        {level.id === "arah" && <RunHud top={headerSize} />}
      </> : (
        <div className="fixed inset-x-0 bottom-0 z-40 grid place-items-center bg-black/20 backdrop-blur-sm" style={{ top: headerSize }}>
          {playStatus === "error" ? (
            <div role="alert" className="flex max-w-sm flex-col gap-3 rounded-xl border border-border/20 bg-background p-4 text-sm text-foreground">
              {t("error")}
              <button className="rounded-md bg-primary px-3 py-2 text-primary-foreground" onClick={onExit}>
                {t(game ? "portfolio" : "editor")}
              </button>
            </div>
          ) : (
            <div role="status" data-level-loading className="flex items-center gap-2 rounded-full border border-border/20 bg-background/90 px-4 py-2 font-mono text-xs text-foreground">
              <LoaderCircle className="size-4 animate-spin text-[#65e396]" /> {t("start")}
            </div>
          )}
        </div>
      )}
      <div className="pointer-events-none fixed inset-x-0 z-50 flex justify-center" hidden={inspecting} style={{ top: headerSize + 12 }}>
        <div className={game ? "arah-bar" : "pointer-events-auto flex items-center gap-3 rounded-full border border-border/20 bg-background/85 py-1.5 pr-1.5 pl-4 font-mono text-[11px] text-foreground backdrop-blur-md"}>
          <span className="flex items-center gap-1.5 tracking-[0.15em] text-[#65e396] uppercase">
            <span className="size-1.5 animate-pulse rounded-full bg-[#65e396]" />
            {game ? <b className="max-w-[28vw] truncate font-medium">{worldName}</b> : "Play"}
          </span>
          {game && <DeckLanguage />}
          <SoundButton game={game} />
          {playStatus === "ready" && <PlayMenu top={headerSize} />}
          {debug?.(headerSize + 64, hasEnemies && playStatus === "ready")}
          {testPose && openStudio && <button className="inline-flex items-center gap-1" onClick={() => {
            if (document.pointerLockElement) document.exitPointerLock();
            onExit();
            openStudio();
          }}><Clapperboard className="size-3.5" /> {t("pose")}</button>}
          {game ? (
            <DeckButton className="arah-return" aria-keyshortcuts="Escape" onClick={onExit}>
              <ArrowLeft size={15} aria-hidden /> {t("back")} <kbd>Esc</kbd>
            </DeckButton>
          ) : (
            <button type="button" className="inline-flex items-center gap-1.5 rounded-full bg-destructive/90 px-3 py-1 tracking-wide text-white uppercase hover:bg-destructive"
              onClick={onExit}><Square className="size-3 fill-current" /> Stop · Esc</button>
          )}
        </div>
      </div>
    </>
  );
}
