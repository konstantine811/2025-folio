import { useTranslation } from "react-i18next";
import { Component, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { useGLTF } from "@react-three/drei";
import useTransitionRouteTo from "@/hooks/useRouteTransitionTo";
import { DeckButton } from "../hud/deck-button";
import type { Crossing } from "./crossing";

// Read into the same Drei cache used by the destination. This small Suspense
// boundary cannot blank the ship, and no second canvas or game mounts here.
function EntryModel({ path, ready }: { path: string; ready: (value: boolean) => void }) {
  useGLTF(path);
  useEffect(() => ready(true), [ready]);
  return null;
}

class AssetBoundary extends Component<{ children: ReactNode; fail: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.fail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

export function PortalTravel({ crossing, stay }: { crossing: Crossing; stay: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const { zone } = crossing;
  const navigate = useTransitionRouteTo();
  const { pathname } = useLocation();
  const sent = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [modelReady, setModelReady] = useState(!zone.entryModel);
  const [crossed, setCrossed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    let active = true;
    crossing.load().then(() => { if (active) setLoaded(true); }, () => { if (active) setFailed(true); });
    crossing.crossed.then(() => { if (active) setCrossed(true); });
    const timer = window.setTimeout(() => setSlow(true), 10000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [crossing]);

  const ready = crossed && loaded && modelReady && !failed;
  useEffect(() => {
    if (!ready || sent.current) return;
    sent.current = true;
    navigate(zone.path, { state: { labsReturnPath: zone.path === "/game" && pathname === "/" ? "/" : "/three-obrii" } });
  }, [navigate, ready, zone, pathname]);

  return <div className="obrii-crossing" data-arriving={crossed} role="status">
    {!failed && <AssetBoundary fail={() => {
      if (zone.entryModel) useGLTF.clear(zone.entryModel);
      setFailed(true);
    }}>
      <Suspense fallback={null}>
        {zone.entryModel && <EntryModel path={zone.entryModel} ready={setModelReady} />}
      </Suspense>
    </AssetBoundary>}
    {crossed && <div className="obrii-arrival">
      <span>{t(failed ? "failedWorld" : "loading")}</span>
      <strong>{zone.cue ? t(zone.cue) : zone.title}</strong>
      {!failed && <i aria-hidden />}
      {(failed || (slow && !ready)) && <DeckButton autoFocus onClick={stay}>{t("back")}</DeckButton>}
    </div>}
  </div>;
}
