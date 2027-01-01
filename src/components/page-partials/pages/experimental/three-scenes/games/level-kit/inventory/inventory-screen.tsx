import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { BriefcaseMedical, Flower2, Leaf, Shirt, SquareDashed, type LucideIcon } from "lucide-react";
import { useTorch } from "../../../character-controller/carry/torch";
import { useRifle } from "../../../character-controller/rifle/rifle-store";
import { WEAPONS } from "../../../character-controller/rifle/weapons";
import { MAX_HP, useVitals } from "../enemies/level-combat";
import { chooseWeapon, useLoadout, type WheelSlot } from "../player-loadout";
import { wheelItems } from "../weapon-wheel";
import { apply, CAPACITY, move, takeOff, useInventory, wear, wearingViterOutfit, wearViterOutfit } from "./inventory-store";
import { clothesIcon, itemOf, NEEDED, wardrobeSlots, type ItemId, type Slot } from "./items";
import { portrait } from "./portrait-camera";
import "./inventory.css";

/** Where a thing lies: a place in the pack or a place on the body. */
type Place = { pack: number } | { slot: Slot };
type Drag = { from: Place; id: ItemId; x: number; y: number };
/** Pixels the pointer goes before a press becomes a drag. */
const SLOP = 6;
const SUPPLIES: Partial<Record<ItemId, LucideIcon>> = { medkit: BriefcaseMedical, yarrow: Flower2, hypericum: Leaf };

function Bandage() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
    <ellipse cx="12" cy="7" rx="7" ry="3" /><ellipse cx="12" cy="7" rx="2.2" ry=".9" /><path d="M5 7v9c0 1.7 3.1 3 7 3s7-1.3 7-3V7M19 16l3 3.2-4.5.8" />
  </svg>;
}
function Picture({ id }: { id: ItemId }) {
  const item = itemOf(id);
  if (item.kind === "clothes") return <img src={clothesIcon(id)} alt="" draggable={false} />;
  const Icon = SUPPLIES[id];
  return <span className="inventory-supply" data-kind={item.kind}>{Icon ? <Icon strokeWidth={1.3} aria-hidden /> : <Bandage />}</span>;
}

const target = (x: number, y: number): Place | "hero" | undefined => {
  const at = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]")?.dataset.drop;
  if (!at || at === "hero") return at as "hero" | undefined;
  return at.startsWith("pack:") ? { pack: Number(at.slice(5)) } : { slot: at as Slot };
};
const slotOf = (id: ItemId) => { const item = itemOf(id); return item.kind === "clothes" ? item.slot : undefined; };
const same = (a: Place | undefined, b: Place) => !!a && ("pack" in a ? "pack" in b && a.pack === b.pack : "slot" in b && a.slot === b.slot);

function Panel({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return <section><h2>{title}{note && <small>{note}</small>}</h2>{children}</section>;
}

/** The hero with what they wear, their weapons and the pack. Things are dragged, or used with a double click or Enter. */
export function InventoryScreen({ top, dressing, onClose }: { top: number; /** The outfit of this hero can be changed. */ dressing: boolean; onClose: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const { worn, pack, wardrobe } = useInventory(), hp = useVitals(s => s.hp);
  const slots = wardrobeSlots[wardrobe], split = Math.ceil(slots.length / 2);
  const rifle = useRifle(), sheathed = useLoadout(s => s.sheathed), spare = useLoadout(s => s.spare), grenades = useLoadout(s => s.enabled ? s.grenades : 0);
  const weapons = wheelItems(rifle, { sheathed, spare }, useTorch()).filter(i => i.slot !== "none");
  const [chosen, setChosen] = useState<Place>(), [drag, setDrag] = useState<Drag>(), [note, setNote] = useState("");
  const press = useRef<{ from: Place; id: ItemId; x: number; y: number; moved: boolean }>(undefined);
  const turn = useRef<number>(undefined);
  const screen = useRef<HTMLDivElement>(null);
  useEffect(() => { screen.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(""), 2600);
    return () => clearTimeout(timer);
  }, [note]);

  const idAt = (place?: Place) => !place ? undefined : "pack" in place ? pack[place.pack]?.id : worn[place.slot];
  const say = (result: string) => { if (result !== "ok") setNote(t("inventory." + result)); };
  const dress = (index: number) => {
    if (!dressing && slotOf(pack[index]?.id ?? "medkit")) return setNote(t("inventory.fixed"));
    const slot = slotOf(pack[index]?.id ?? "medkit"), result = apply(index);
    say(result);
    if (result === "ok" && slot) setChosen({ slot });
  };
  const act = (place: Place) => "pack" in place ? dress(place.pack) : say(takeOff(place.slot));
  const drop = ({ from, id }: Drag, to: Place | "hero" | undefined) => {
    if (!to) return;
    if ("pack" in from) {
      if (to === "hero") dress(from.pack);
      else if ("pack" in to) { move(from.pack, to.pack); setChosen(to); }
      else if (slotOf(id) !== to.slot) setNote(t("inventory.wrong"));
      else if (!dressing) setNote(t("inventory.fixed"));
      else { say(wear(from.pack)); setChosen(to); }
    } else if (to !== "hero" && "pack" in to) {
      const result = takeOff(from.slot, to.pack);
      say(result);
      if (result === "ok") setChosen(to);
    }
  };
  const handlers = (from: Place, id: ItemId | undefined) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.button || !id) return;
      press.current = { from, id, x: e.clientX, y: e.clientY, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const p = press.current;
      if (!p || (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < SLOP)) return;
      p.moved = true;
      setDrag({ from: p.from, id: p.id, x: e.clientX, y: e.clientY });
    },
    onPointerUp: (e: ReactPointerEvent) => {
      const p = press.current;
      press.current = undefined;
      setDrag(undefined);
      if (p?.moved) drop({ ...p }, target(e.clientX, e.clientY));
    },
    onPointerCancel: () => { press.current = undefined; setDrag(undefined); },
    onClick: () => setChosen(id ? from : undefined),
    onDoubleClick: () => { if (id) act(from); },
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" && id && same(chosen, from)) { e.preventDefault(); act(from); } },
  });
  const over = drag && target(drag.x, drag.y), wanted = drag && slotOf(drag.id);

  const place = (slot: Slot) => {
    const id = worn[slot];
    return <button key={slot} type="button" className="inventory-slot" data-drop={slot} data-chosen={same(chosen, { slot }) || undefined}
      data-fits={wanted === slot || undefined} data-lifted={drag && same(drag.from, { slot }) || undefined} aria-label={`${t("inventory.slot." + slot)}: ${id ? t("inventory.item." + id) : t("inventory.bare")}`}
      {...handlers({ slot }, id)}>
      {id ? <Picture id={id} /> : <SquareDashed strokeWidth={1} aria-hidden />}
      <span>{t("inventory.slot." + slot)}</span>
    </button>;
  };
  const draw = (slot: WheelSlot) => {
    onClose();
    // The hands are the hero's again once the game goes on.
    setTimeout(() => chooseWeapon(slot), 60);
  };

  const shown = idAt(chosen), item = shown && itemOf(shown);
  return createPortal(<div ref={screen} tabIndex={-1} className="inventory" role="dialog" aria-modal="true" aria-label={t("inventory.title")} style={{ "--top": top + "px" } as CSSProperties} data-dragging={!!drag || undefined}
    onContextMenu={e => e.preventDefault()}>
    <div className="inventory-hero" data-drop="hero" data-over={over === "hero" || undefined} title={t("inventory.turn")}
      onPointerDown={e => { if (e.target !== e.currentTarget) return; turn.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={e => { if (turn.current === undefined) return; portrait.spin -= (e.clientX - turn.current) * .011; turn.current = e.clientX; }}
      onPointerUp={() => { turn.current = undefined; }} onPointerCancel={() => { turn.current = undefined; }}>
      {dressing && <><div className="inventory-slots">{slots.slice(0, split).map(place)}</div><div className="inventory-slots">{slots.slice(split).map(place)}</div></>}
    </div>
    <aside>
      <header>
        <h1>{t("inventory.title")}</h1>
        <button type="button" onClick={onClose}>{t("close")} <kbd>Tab</kbd></button>
      </header>
      {dressing && wardrobe === "viter" && <div className="inventory-outfits">
        {(["scout", "traveller"] as const).map(outfit => <button type="button" key={outfit}
          aria-pressed={wearingViterOutfit(worn, outfit)}
          onClick={() => { setChosen(undefined); setNote(""); say(wearViterOutfit(outfit)); }}>
          {t("inventory." + outfit)}
        </button>)}
      </div>}
      <Panel title={t("inventory.weapons")}>
        <ul className="inventory-weapons">
          {weapons.map(w => <li key={w.slot}><button type="button" data-now={w.inHands || undefined} onClick={() => draw(w.slot)} title={t("inventory.draw")}>
            <img src={w.icon} alt="" draggable={false} />
            <span>{t(w.label)}</span>
            <small>{w.inHands ? t("inHands") : wardrobe !== "field" && !worn.back ? t("inventory.stowed") : t(w.slot === "sword" ? "inventory.belt" : "inventory.back")}{w.weapon && WEAPONS[w.weapon].magazine ? ` · ${w.ammo}/${WEAPONS[w.weapon].magazine}` : ""}</small>
          </button></li>)}
          {grenades > 0 && <li><div><span>{t("inventory.grenades")}</span><small>×{grenades}</small></div></li>}
        </ul>
      </Panel>
      <Panel title={t("inventory.pack")} note={`${pack.filter(Boolean).length} / ${CAPACITY}`}>
        <div className="inventory-pack">
          {pack.map((stack, i) => <button key={i} type="button" data-drop={"pack:" + i} disabled={!stack && !drag} data-chosen={stack && same(chosen, { pack: i }) || undefined}
            data-over={over && over !== "hero" && "pack" in over && over.pack === i || undefined} data-lifted={drag && same(drag.from, { pack: i }) || undefined}
            aria-label={stack ? `${t("inventory.item." + stack.id)}${stack.count > 1 ? " ×" + stack.count : ""}` : t("inventory.free")} {...handlers({ pack: i }, stack?.id)}>
            {stack && <Picture id={stack.id} />}
            {stack && stack.count > 1 && <b>{stack.count}</b>}
          </button>)}
        </div>
      </Panel>
      <footer>
        <div className="inventory-health"><span>{t("health")}</span><i><i style={{ width: hp / MAX_HP * 100 + "%" }} /></i><b>{hp}</b></div>
        {item && shown && chosen ? <>
          <strong>{t("inventory.item." + shown)}</strong>
          <p>{item.kind === "clothes" ? t("inventory.slot." + item.slot) : t("inventory.heals", { count: item.heal })}</p>
          {(item.kind !== "clothes" || dressing) && !("slot" in chosen && wardrobe === "field" && NEEDED.includes(chosen.slot)) && <button type="button" onClick={() => act(chosen)}>
            {t("pack" in chosen ? item.kind === "clothes" ? "inventory.wear" : "inventory.use" : "inventory.takeOff")}
          </button>}
        </> : <p><Shirt size={15} aria-hidden /> {t("inventory.hint")}</p>}
        <output>{note}</output>
      </footer>
    </aside>
    {drag && <div className="inventory-ghost" style={{ left: drag.x, top: drag.y }}><Picture id={drag.id} /></div>}
  </div>, document.body);
}
