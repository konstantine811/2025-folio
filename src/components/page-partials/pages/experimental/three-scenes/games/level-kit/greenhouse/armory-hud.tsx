import { useTranslation } from "react-i18next";
import { useCarry } from "../../../character-controller/carry/carry-store";
import { useRifle } from "../../../character-controller/rifle/rifle-store";
import { WEAPONS, type Weapon } from "../../../character-controller/rifle/weapons";
import { useVitals } from "../enemies/level-combat";
import { usePlaySession } from "../play-session";
import { GRENADE_LIMIT, selectGear, useLoadout, type GearAction } from "../player-loadout";
import "./armory.css";

const outlines = {
  machineGun: "M1 9h14V7h9V5h8v2h9v2h5v1h11V9h5v3H46v2h-9v6H26v-6h-4l-3 6h-4l2-7h-6l-10 3Zm39 5h2l5 7h-2Z",
  ak: "M1 9h15V7h14v2h13v1h9V7h2v3h8v2H43v2H32q1 4 5 6l-4 2q-6-3-6-8h-5l-3 6h-4l2-7h-6L1 17Z",
  flamethrower: "M1 10h12V7q0-3 4-3h14q4 0 4 4v2h8V8h13v1h5v6h-5v1H43v-2H31v3h-8v-3h-4l-3 7h-5l2-7H1ZM31 16h3q4 5 9-1h3q-6 11-15 1Z",
  pistol: "M15 6h31v6H32q0 5-4 5h-5l-1 5H13l4-10h-2Zm10 7-1 2h4l2-2Z",
  grenade: "M27 8V4h10l5 10h-2l-5-8v2a7 7 0 1 1-8 0Zm-2 4v2h12v-2Z",
  sword: "M2 12h12V6h3v6h38l8 2-8 2H17v6h-3v-6H2Z",
  dual: "M3 6h11V2h3v4h32l8 2-8 2H17v4h-3v-4H3ZM8 16h11v-4h3v4h32l8 2-8 2H22v4h-3v-4H8Z",
  saw: "M3 9h8V4h12v4h33a5 5 0 1 1 0 10H14v-4H3Zm11-3v2h6V6Zm14 6v2h29v-2Z",
};

function GearButton({code,item,label,count,disabled=false}:{
  code:GearAction; item:Weapon|"grenade"; label:string; count?:string; disabled?:boolean;
}) {
  return <button type="button" disabled={disabled} aria-keyshortcuts={code.slice(-1)}
    data-gear={code} onClick={event=>{event.currentTarget.blur();selectGear(code);}}>
    <kbd>{code.slice(-1)}</kbd>
    <svg width="50" height="22" viewBox="0 0 64 26" aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d={outlines[item]}/>
    </svg>
    <span>{label}</span><b>{count}</b>
  </button>;
}

export function ArmoryHud() {
  const { t } = useTranslation(undefined,{keyPrefix:"game"});
  const {rack,near,spare,grenades,throwing}=useLoadout();
  const hidden=usePlaySession(s=>s.playMenu);
  const alive=useVitals(s=>s.hp>0);
  const busy=useCarry(s=>s.busy);
  const look = useRifle(s=>s.look);
  if (hidden || !alive || busy) return null;
  return <>
    {near && <section className="gh-arsenal" aria-label="Арсенал">
      <header>Арсенал <small>09</small></header>
      {rack.map((gun,i)=><GearButton key={i} code={i?"Digit3":"Digit2"} item={gun.weapon}
        label={t(gun.weapon)} count={WEAPONS[gun.weapon].melee ? undefined : String(gun.ammo)} disabled={throwing}/>)}
      <GearButton code="Digit4" item={spare?.weapon ?? "pistol"} label={t(spare?.weapon ?? "pistol")}
        count={spare ? "⇄" : String(WEAPONS.pistol.magazine)} disabled={throwing}/>
      <GearButton code="Digit5" item="grenade" label={grenades===GRENADE_LIMIT ? "Гранати" : "Взяти гранату"}
        count={grenades+" / "+GRENADE_LIMIT} disabled={throwing || grenades===GRENADE_LIMIT}/>
      <GearButton code="Digit6" item="sword" label={t(look)} disabled={throwing}/>
      <GearButton code="Digit7" item="dual" label={t("dual")} disabled={throwing}/>
    </section>}
    {((!near && spare) || grenades>0) && <div className="gh-belt" aria-live="polite">
      {!near && spare && <GearButton code="Digit4" item={spare.weapon} label={t(spare.weapon)}
        count={WEAPONS[spare.weapon].melee ? undefined : String(spare.ammo)} disabled={throwing}/>}
      {grenades>0 && <GearButton code="KeyG" item="grenade" label="Кинути" count={"×"+grenades} disabled={throwing}/>}
    </div>}
  </>;
}
