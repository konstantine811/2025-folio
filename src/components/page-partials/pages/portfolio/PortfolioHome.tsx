import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { QuadCorners } from "@/components/ui-abc/shapes/quad-corners";
import { ThemePalette } from "@/config/theme-colors.config";
import { preload } from "react-dom";
import { models } from "../experimental/three-scenes/demo-scenes/obrii/deck/stream-paths";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, Gamepad2 } from "lucide-react";
import { DeckLanguage } from "../experimental/three-scenes/demo-scenes/obrii/hud/deck-language";
import { PortfolioLoading } from "../../preloader/preloader";
import DialogContact from "./DialogContact/DialogContact";
import { getProjectsData } from "./Experience/constant";
import { projectPath, workLinks } from "./work-links";
import { beacon, horizon } from "../experimental/three-scenes/demo-scenes/obrii/deck/insignia";
import PortfolioDetail from "./PortfolioDetail";
import "./portfolio-home.css";

const Ship = lazy(() => import("../experimental/three-scenes/demo-scenes/obrii/init"));

function canRenderShip() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch { return false; }
}

function preferLite() {
  const device = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return device.connection?.saveData || (device.deviceMemory ?? Infinity) <= 2 ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

class ShipBoundary extends Component<{ children: ReactNode; onFailure: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function usePageInfo(title: string, description: string, path: string, language: string) {
  useEffect(() => {
    const previous = document.title;
    const fields = [
      ['meta[name="description"]', description],
      ['meta[property="og:title"]', title],
      ['meta[property="og:description"]', description],
      ['meta[property="og:image"]', new URL("/images/three-views-scene/page_images/obrii.jpg", location.origin).href],
    ].map(([selector, value]) => {
      const tag = document.querySelector<HTMLMetaElement>(selector)!;
      const original = tag.content;
      tag.content = value;
      return () => { tag.content = original; };
    });
    const canonical = document.createElement("link");
    canonical.rel = "canonical";
    canonical.href = new URL(path, location.origin).href;
    document.head.appendChild(canonical);
    document.title = title;
    document.documentElement.lang = language === "ua" ? "uk" : "en";
    return () => {
      document.title = previous;
      canonical.remove();
      fields.forEach(restore => restore());
    };
  }, [title, description, path, language]);
}

export default function PortfolioHome() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { slug } = useParams();
  const view = new URLSearchParams(location.search).get("view");
  const projects = getProjectsData(t);
  const projectId = workLinks.find(([key]) => key === slug)?.[1];
  const project = projectId && projects[projectId];
  const [lightDefault] = useState(preferLite);
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);
  const stage = useRef<HTMLElement>(null);
  const [contact, setContact] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRoot = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  // A shared URL opens just the case. Opening a case within the tour preserves its camera.
  const returning = location.state?.portfolioSource;
  const wantsShip = slug ? returning === "tour" : view === "3d" || (view !== "lite" && !lightDefault);
  const [supported, setSupported] = useState<boolean>();
  useEffect(() => {
    if (!wantsShip || supported !== undefined) return;
    const available = canRenderShip();
    // Let the browser fetch the models alongside Three, only for an actual tour.
    if (available) {
      for (const url of models) preload(url, { as: "fetch", crossOrigin: "anonymous" });
    }
    setSupported(available);
  }, [wantsShip, supported]);
  const lite = !wantsShip || failed || supported === false;
  useEffect(() => {
    const element = stage.current;
    if (lite || !element) return;
    element.addEventListener("webglcontextlost", fail, true);
    return () => element.removeEventListener("webglcontextlost", fail, true);
  }, [fail, lite]);
  const name = t("portfolio.name");
  usePageInfo(
    (project ? project.title : t("portfolio.landing.title")) + " — " + name,
    project ? project.subtitle + " · " + name : t("portfolio.tour.intro"),
    project ? projectPath(project.id) : "/", i18n.language,
  );
  useEffect(() => {
    if (!menu) return;
    function dismiss(e: PointerEvent) {
      if (!menuRoot.current?.contains(e.target as Node)) setMenu(false);
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") { setMenu(false); menuButton.current?.focus(); }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", key);
    };
  }, [menu]);

  const switchView = lite ? "/?view=3d" : "/?view=lite";
  const liteLink = <Link to={switchView} onClick={() => { setFailed(false); setMenu(false); }}>
    {t(lite ? "portfolio.landing.scene" : "portfolio.landing.lite")}
  </Link>;
  const loading = <PortfolioLoading progress={10} />;
  const [revealLite, setRevealLite] = useState(() =>
    lite && !slug && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  return (
    <div className="folio-shell" style={{
      "--ob-accent": ThemePalette.dark.primary,
      "--panel": ThemePalette.dark.background,
      "--folio-card": ThemePalette.dark.card,
      "--folio-label": ThemePalette.dark.foreground,
    } as CSSProperties}>
      <header className="folio-bar">
        <Link className="folio-logo" to="/" aria-label={t("pages.home")} onClick={() => setMenu(false)}>
          <svg viewBox="0 0 48 36" aria-hidden="true">
            <path d={horizon} fill="currentColor" />
            <path className="folio-beacon" d={beacon} />
          </svg>
          <span>{i18n.language === "ua" ? "ОБРІЙ" : "OBRII"}</span><b>03</b>
        </Link>
        <nav className="folio-nav" aria-label={t("portfolio.landing.menu")}>
          <Link to={lite && supported === false ? { search: location.search, hash: "#projects" } : switchView}
            onClick={() => {
              if (lite && supported === false) document.getElementById("projects")?.scrollIntoView();
              else setFailed(false);
            }}>
            <span>{t(lite && supported !== false ? "portfolio.landing.scene" : "portfolio.landing.work")}</span>
          </Link>
          <Link to="/game"><Gamepad2 size={16} aria-hidden /><span>{t("pages.game")}</span></Link>
          <Link to="/labs"><span>Labs</span></Link>
          <Link to="/blog"><span>{t("pages.blog")}</span></Link>
        </nav>
        <div className="folio-actions">
          <DeckLanguage />
          <DialogContact open={contact} onOpenChange={setContact} trigger={
            <button type="button" className="folio-contact" aria-label={t("portfolio.landing.discuss")}>
              <span>{t("portfolio.landing.discuss")}</span><b>{t("portfolio.landing.contact")}</b>
              <ArrowUpRight size={17} aria-hidden />
            </button>
          } />
          <div className="folio-navigation" ref={menuRoot}>
            <button type="button" className="folio-menu-button" ref={menuButton}
              aria-label={menu ? t("game.close") : t("portfolio.landing.menu")}
              aria-expanded={menu} aria-controls="folio-menu" onClick={() => setMenu(!menu)}>
              <span aria-hidden="true" />
            </button>
            <nav id="folio-menu" inert={!menu} aria-label={t("portfolio.landing.menu")} onClick={() => setMenu(false)}>
              {supported !== false && liteLink}
              <Link to="/portfolio">{t("pages.portfolio")}</Link>
              <Link to="/game">{t("pages.game")}</Link>
              <Link to="/labs">Labs</Link>
              <Link to="/blog">{t("pages.blog")}</Link>
            </nav>
          </div>
        </div>
      </header>
      <main className="folio-stage" ref={stage}>
        {lite ? (
          <div className="folio-lite" data-lenis-prevent>
            <section>
              <p className="folio-kicker">{name}</p>
              <h1>{t("portfolio.landing.title")}</h1>
              <p>{t("portfolio.tour.intro")}</p>
              {(failed || supported === false) && <p role="status">{t("portfolio.landing.fallback")}</p>}
              {slug && !project && <p role="alert">{t("portfolio.landing.missing")}</p>}
              <Link to="/portfolio">{t("pages.portfolio")} <ArrowUpRight size={16} aria-hidden /></Link>
            </section>
            <nav id="projects" aria-label={t("portfolio.landing.all")}>
              {workLinks.map(([, id], index) => (
                <Link key={id} to={projectPath(id)} state={{ portfolioSource:"lite" }}>
                  <small>{String(index+1).padStart(2,"0")}</small>
                  <span>{projects[id].title}<small>{projects[id].subtitle}</small></span>
                  <ArrowUpRight size={19} aria-hidden />
                  <i aria-hidden className="folio-corners"><QuadCorners /></i>
                </Link>
              ))}
            </nav>
          </div>
        ) : supported ? (
          <ShipBoundary onFailure={fail}>
            <Suspense fallback={loading}>
              <Ship home={{ blocked: contact || menu || !!project,
                project: id => navigate(projectPath(id), {state:{ portfolioSource:"tour" }}),
                fail }} />
            </Suspense>
          </ShipBoundary>
        ) : loading}
        {lite && revealLite && <PortfolioLoading progress={100} onDone={() => setRevealLite(false)} />}
      </main>
      {project && <PortfolioDetail key={project.id} id={project.id} close={() => {
        if (returning) navigate(-1);
        else navigate("/?view=lite", { replace:true });
      }} />}
    </div>
  );
}
