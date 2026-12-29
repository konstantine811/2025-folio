import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Hand } from "lucide-react";
import { gameMenu, typing } from "../../../character-controller/hud/use-game-menu";
import { useTorch } from "../../../character-controller/carry/torch";
import { useCarry } from "../../../character-controller/carry/carry-store";
import { rifleRuntime, setSawGuard, useRifle } from "../../../character-controller/rifle/rifle-store";
import { WEAPONS } from "../../../character-controller/rifle/weapons";
import { useVitals } from "../enemies/level-combat";
import { chooseWeapon, useLoadout } from "../player-loadout";
import { usePlaySession } from "../play-session";
import { ICONS, REACH, SECTOR, sectorAngle, sectorAt, TAP_MS, WHEEL, wheelItems, type WheelItem } from "../weapon-wheel";
import "./weapon-wheel.css";

const at = (angle: number, radius: number) => {
  const a = angle * Math.PI / 180;
  return `${(Math.sin(a) * radius).toFixed(2)} ${(-Math.cos(a) * radius).toFixed(2)}`;
};
/** A piece of a ring between two radii. */
const ring = (from: number, to: number, inner: number, outer: number) =>
  `M${at(from, outer)}A${outer} ${outer} 0 0 1 ${at(to, outer)}L${at(to, inner)}A${inner} ${inner} 0 0 0 ${at(from, inner)}Z`;
const HALF = SECTOR / 2 - 1.6;
const PIECES = WHEEL.map((_, i) => {
  const a = sectorAngle(i);
  return { body: ring(a - HALF, a + HALF, 132, 262), rim: ring(a - HALF, a + HALF, 268, 277), line: ring(a - HALF + 1, a + HALF - 1, 124, 127) };
});

/** The most of each among the weapons: the full bar. */
const all = Object.values(WEAPONS), most = (of: (w: (typeof all)[number]) => number) => Math.max(...all.map(of));
const DAMAGE = most(w => w.damage), RATE = most(w => w.fireRate);

function Stats({ item }: { item: WheelItem }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  if (!item.weapon) return null;
  const { damage, fireRate, magazine } = WEAPONS[item.weapon];
  const bars: [string, number][] = [["damage", damage / DAMAGE], ["tempo", fireRate / RATE]];
  if (magazine) bars.push(["rounds", (item.ammo ?? 0) / magazine]);
  return <dl>{bars.map(([name, share]) => <div key={name}>
    <dt>{t(name)}</dt><dd><i style={{ width: Math.max(4, share * 100) + "%" }} /></dd>
  </div>)}</dl>;
}

function Wheel({ hover, tapped }: { hover: number | undefined; tapped: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const rifle = useRifle(), sheathed = useLoadout(s => s.sheathed), spare = useLoadout(s => s.spare);
  const items = wheelItems(rifle, { sheathed, spare }, useTorch());
  const now = items.findIndex(i => i.inHands), shown = items[hover ?? now] ?? items[0];
  const missing = (i: WheelItem) => i.slot !== "none" && !i.icon;
  return <div className="weapon-wheel" role="dialog" aria-label={t("wheel")}>
    <div className="weapon-wheel-disc">
      <svg viewBox="-290 -290 580 580" aria-hidden>
        <filter id="wheel-worn" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="3" seed="7" />
          <feDisplacementMap in="SourceGraphic" scale="7" />
        </filter>
        <g filter="url(#wheel-worn)">
          {PIECES.map((p, i) => <g key={WHEEL[i]} data-active={i === hover || undefined} data-now={i === now || undefined}>
            <path className="body" d={p.body} /><path className="rim" d={p.rim} /><path className="line" d={p.line} />
          </g>)}
        </g>
      </svg>
      {items.map((item, i) => {
        const a = sectorAngle(i) * Math.PI / 180;
        return <div key={item.slot} className="weapon-wheel-item" data-slot={item.slot} data-active={i === hover || undefined} data-missing={missing(item) || undefined}
          style={{ "--x": Math.sin(a), "--y": -Math.cos(a) } as CSSProperties}>
          {item.icon ? <img src={item.icon} alt="" draggable={false} /> : item.slot === "none" ? <Hand aria-hidden strokeWidth={1.4} /> : <span>—</span>}
          <b>{item.weapon && WEAPONS[item.weapon].magazine ? `${item.ammo} / ${WEAPONS[item.weapon].magazine}` : item.slot === "none" ? "" : missing(item) ? t("empty") : ""}</b>
        </div>;
      })}
      <div className="weapon-wheel-middle" aria-live="polite">
        <strong>{t(shown.label)}</strong>
        <small>{shown.inHands ? t(shown.slot === "none" ? "ready" : "inHands") : shown.icon ? t("onBack") : ""}</small>
        <Stats item={shown} />
      </div>
    </div>
    <p>{t(tapped ? "wheelTap" : "wheelHold")}</p>
  </div>;
}

const stop = (e: Event) => { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };

function canOpenWheel() {
  const { playStatus, playMenu } = usePlaySession.getState();
  return playStatus === "ready" && !playMenu && !gameMenu.open && useVitals.getState().hp > 0
    && !useLoadout.getState().throwing && !rifleRuntime.handsFull && !useCarry.getState().busy;
}

/** The mouse belongs to the wheel now. */
function lowerWeapon() {
  rifleRuntime.trigger = rifleRuntime.queued = false;
  rifleRuntime.blades.request = undefined;
  setSawGuard(false);
  useRifle.setState({ aiming: false });
}

/** Hold T, point at a weapon, release. A tap leaves the wheel open for a click. */
export function WeaponWheel({ top }: { top: number }) {
  const [open, setOpen] = useState(false);
  const [tapped, setTapped] = useState(false);
  const [hover, setHover] = useState<number>();
  const blocked = usePlaySession(s => s.playMenu || s.playStatus !== "ready"), dead = useVitals(s => s.hp <= 0);
  const close = useRef<() => void>(undefined);

  // The pictures are there before the first turn of the wheel.
  useEffect(() => { for (const icon of ICONS) new Image().src = icon; }, []);
  useEffect(() => { if (blocked || dead) close.current?.(); }, [blocked, dead]);
  useEffect(() => {
    let since = 0, x = 0, y = 0, sector: number | undefined, shown = false, stays = false;
    const show = (next: boolean) => {
      shown = next;
      setOpen(next);
      if (next) return;
      sector = undefined;
      setHover(undefined);
    };
    close.current = () => { if (shown) show(false); };
    const point = () => {
      const next = sectorAt(x, y);
      if (next !== undefined && next !== sector) setHover(sector = next);
    };
    const take = () => {
      const slot = sector === undefined ? undefined : WHEEL[sector];
      show(false);
      if (!slot || !chooseWeapon(slot)) return;
      // The same as key 1: a weapon wants the mouse, the other choices give it back.
      const canvas = document.querySelector<HTMLCanvasElement>("canvas[data-engine]");
      if (slot === "none" || slot === "torch") { if (document.pointerLockElement) document.exitPointerLock(); }
      else if (!document.pointerLockElement) void canvas?.requestPointerLock?.()?.catch(() => {});
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.code === "KeyT" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && !typing(e)) {
        if (e.repeat) { if (shown) stop(e); return; }
        if (shown) { stop(e); show(false); return; }
        if (!canOpenWheel()) return;
        stop(e);
        lowerWeapon();
        since = performance.now();
        x = y = 0;
        stays = false;
        setTapped(false);
        show(true);
      } else if (!shown) return;
      else if (e.code === "Escape") { stop(e); show(false); }
      // Another weapon key answers for itself.
      else if (/^Digit/.test(e.code)) show(false);
      else if (/^Key[VRXQGEF]$/.test(e.code)) stop(e);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code !== "KeyT" || !shown || stays) return;
      if (sector === undefined && performance.now() - since < TAP_MS) setTapped(stays = true);
      else take();
    };
    const onMove = (e: MouseEvent) => {
      if (!shown) return;
      stop(e);
      if (document.pointerLockElement) {
        x += e.movementX;
        y += e.movementY;
        const far = Math.hypot(x, y) / REACH;
        if (far > 1) { x /= far; y /= far; }
      } else {
        x = e.clientX - innerWidth / 2;
        y = e.clientY - (innerHeight + top) / 2;
      }
      point();
    };
    const onPress = (e: MouseEvent) => {
      if (!shown) return;
      // A pointerdown that is prevented never becomes a mousedown.
      if (e.type === "pointerdown") { e.stopImmediatePropagation(); return; }
      stop(e);
      if (e.type !== "mousedown") return;
      if (e.button === 0) take();
      else show(false);
    };
    const onBlur = () => { if (shown) show(false); };
    const capture = { capture: true };
    window.addEventListener("keydown", onDown, capture);
    window.addEventListener("keyup", onUp, capture);
    window.addEventListener("mousemove", onMove, capture);
    window.addEventListener("pointermove", onMoveOnly, capture);
    for (const type of ["pointerdown", "mousedown", "contextmenu", "wheel"] as const) window.addEventListener(type, onPress as EventListener, { capture: true, passive: false });
    window.addEventListener("blur", onBlur);
    function onMoveOnly(e: PointerEvent) { if (shown) e.stopImmediatePropagation(); }
    return () => {
      window.removeEventListener("keydown", onDown, capture);
      window.removeEventListener("keyup", onUp, capture);
      window.removeEventListener("mousemove", onMove, capture);
      window.removeEventListener("pointermove", onMoveOnly, capture);
      for (const type of ["pointerdown", "mousedown", "contextmenu", "wheel"] as const) window.removeEventListener(type, onPress as EventListener, capture);
      window.removeEventListener("blur", onBlur);
    };
  }, [top]);

  return open && createPortal(<div style={{ "--top": top + "px" } as CSSProperties}><Wheel hover={hover} tapped={tapped} /></div>, document.body);
}
