import { Leva } from "leva";
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import InitKeyboardController from "@/components/common/game-controller/init-keyboard";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import { LevelCanvas } from "../level-kit/level-canvas";
import { LevelContext, usePlaySession } from "../level-kit/play-session";
import { PlayHud } from "../level-kit/components/play-hud";
import { loadArah } from "./level";

export default function ArahGame() {
  const [attempt, setAttempt] = useState(0);
  const [source] = useState(() => ({ level: loadArah(), character: "obrii" as const }));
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
