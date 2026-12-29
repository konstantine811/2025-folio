import { useTranslation } from "react-i18next";
import { Leva } from "leva";
import { use, useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import InitKeyboardController from "@/components/common/game-controller/init-keyboard";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import { LevelCanvas } from "../level-kit/level-canvas";
import { LevelContext, usePlaySession } from "../level-kit/play-session";
import { PlayHud } from "../level-kit/components/play-hud";
import { loadArah } from "./level";
import { connectedWorlds } from "../level-kit/site-worlds";
import { openVault } from "../level-kit/level-vault";
import { upgradeGreenhouse } from "../level-kit/greenhouse/layout";
import type { LevelSource } from "../level-kit/play-session";

function resolveWorld(id: string | null): LevelSource | undefined {
  if (id === null) return { level: loadArah(), character: "arah" };
  const world = connectedWorlds().find(w => w.level.id === id);
  if (!world?.level.hero) return;
  return { level: upgradeGreenhouse(structuredClone(world.level)), character: world.level.hero, cover: world.cover };
}

export default function ArahGame() {
  const { search } = useLocation();
  const id = new URLSearchParams(search).get("world");
  if (id !== null) use(openVault());
  return <GameSession key={id ?? ""} id={id} />;
}

function GameSession({ id }: { id: string | null }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const [attempt, setAttempt] = useState(0);
  const [source] = useState(() => resolveWorld(id));
  const ready = usePlaySession(s => s.playStatus === "ready" && !s.playMenu);
  const navigate = useNavigate();
  const returnTo = useLocation().state?.labsReturnPath === "/three-obrii" ? "/three-obrii" : "/";
  const exit = useCallback(() => {
    if (document.pointerLockElement) document.exitPointerLock();
    navigate(returnTo, { replace: true });
  }, [navigate, returnTo]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Escape" || event.repeat || event.defaultPrevented) return;
      event.preventDefault();
      exit();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      useControlStore.getState().resetControls();
      if (document.pointerLockElement) document.exitPointerLock();
    };
  }, [exit]);

  if (!source) return <div role="alert" className="fixed inset-0 grid place-content-center gap-4 bg-black text-center text-white">
    <strong>{t("failedWorld")}</strong>
    <button onClick={exit} className="rounded border border-white/30 p-2">{t("back")} · Esc</button>
  </div>;

  return (
    <LevelContext.Provider key={attempt} value={source}>
      <Leva hidden />
      {ready && <InitKeyboardController isIgnorePause />}
      <PlayHud onExit={exit} onRetry={() => setAttempt(n => n + 1)} />
      <div className="fixed inset-0 bg-black">
        <LevelCanvas />
      </div>
    </LevelContext.Provider>
  );
}
