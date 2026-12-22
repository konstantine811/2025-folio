import Header from "@components/page-partials/header-nav/header";
import StickyCursor from "@components/mouse/sticky-cursor";
import { subscribeToHoverSound } from "@services/subscribeHoverAudio";
// import MouseTrail from "@components/mouse/mouse-trail";
import { Suspense, useEffect, useLayoutEffect, useState } from "react";
import { matchPath, Routes, Route } from "react-router";
import { router, RoutPath } from "@config/router-config";
import TransitionPage from "@components/page-partials/page-setting/transition-page";
import RouteWrapper from "@components/page-partials/pages/RouteWrapper";
import Preloader, { PortfolioLoading } from "./components/page-partials/preloader/preloader";
import useSetTheme from "./hooks/useSetTheme";
import useLogin from "./services/firebase/useLogin";
import { isTouchDevice } from "./utils/touch-inspect";
import { useResizeListener } from "./hooks/useResizeListener";
import { isLocalhost } from "./utils/env-inspect";
import { Toaster } from "sonner";
import Footer from "./components/page-partials/footer/footer";
import { useSmoothScroll } from "./hooks/useSmoothScroll";
import { preloadSounds } from "./config/sounds";
import { setSoundsReady } from "./services/subscribeHoverAudio";
import { useLocation } from "react-router";
import LabsBackButton from "./components/page-partials/pages/experimental/labs-back-button";

function App() {
  subscribeToHoverSound();
  const location = useLocation();
  useLogin(); // ✅
  useSetTheme(); // ✅
  const [isTouch, setIsTouch] = useState(false);
  useResizeListener();
  useEffect(() => {
    setIsTouch(isTouchDevice);
  }, []);
  const portfolio = location.pathname === RoutPath.HOME || !!matchPath(RoutPath.WORK, location.pathname);
  const game = !!matchPath(RoutPath.GAME, location.pathname);
  const hideFooter =
    portfolio || game ||
    location.pathname === `/${RoutPath.EXPERIMENTAL_ANIMATION_STUDIO}` ||
    location.pathname.startsWith("/three-") ||
    location.pathname.startsWith(RoutPath.NODE_WRITER);
  const useFullViewportShell = hideFooter;
  // Obrii owns its audio. A tap on Play must not queue the entire site
  // sound library ahead of the ship's collision world and controls.
  const ownAudio = portfolio || location.pathname === `/${RoutPath.EXPERIMENTAL_THREE_OBRII}`;
  useLayoutEffect(() => {
    if (ownAudio) return;
    let soundsLoaded = false;

    const loadSoundsOnInteraction = () => {
      if (soundsLoaded) return;
      soundsLoaded = true;

      preloadSounds()
        .then(() => {
          setSoundsReady(true);
        })
        .catch((error) => {
          console.warn("Помилка завантаження звуків:", error);
        });

      // Видаляємо слухачі після першого завантаження
      window.removeEventListener("click", loadSoundsOnInteraction);
      window.removeEventListener("pointerdown", loadSoundsOnInteraction);
      window.removeEventListener("keydown", loadSoundsOnInteraction);
      window.removeEventListener("touchstart", loadSoundsOnInteraction);
    };

    // Додаємо слухачі для першої взаємодії
    window.addEventListener("click", loadSoundsOnInteraction, { once: true });
    window.addEventListener("pointerdown", loadSoundsOnInteraction, {
      once: true,
    });
    window.addEventListener("keydown", loadSoundsOnInteraction, { once: true });
    window.addEventListener("touchstart", loadSoundsOnInteraction, {
      once: true,
    });

    return () => {
      window.removeEventListener("click", loadSoundsOnInteraction);
      window.removeEventListener("pointerdown", loadSoundsOnInteraction);
      window.removeEventListener("keydown", loadSoundsOnInteraction);
      window.removeEventListener("touchstart", loadSoundsOnInteraction);
    };
  }, [ownAudio]);

  useSmoothScroll(!isTouch); // Увімкнути smooth scroll тільки для non-touch пристроїв

  const renderRoutes = (routes: typeof router) =>
    routes.map(({ path, Component, children, id, isDev }) => {
      if (isDev && !isLocalhost) return null; // ❌ Пропускаємо dev-роути у проді
      return (
        <Route key={id} path={path} element={<Component />}>
          {children && renderRoutes(children)} {/* 🔁 рекурсія */}
        </Route>
      );
    });
  return (
    <>
      {!isTouch && (
        <>
          <StickyCursor />
          {/* <MouseTrail /> */}
        </>
      )}
      <div
        className={
          useFullViewportShell
            ? "flex h-full min-h-0 min-h-screen w-full flex-1 flex-col justify-between"
            : "flex min-h-screen w-full flex-1 flex-col justify-between"
        }
      >
        {!portfolio && !game && <Header />}
        <LabsBackButton />
        <div
          className={
            useFullViewportShell
              ? "flex min-h-0 min-w-0 flex-1 flex-col"
              : "flex min-w-0 flex-1 flex-col"
          }
        >
          <Suspense fallback={portfolio ? <PortfolioLoading progress={5} /> : <Preloader />}>
            <div
              className={
                useFullViewportShell
                  ? "flex min-h-0 w-full min-w-0 flex-1 flex-col"
                  : "flex w-full min-w-0 flex-1 flex-col"
              }
            >
              <RouteWrapper silent={portfolio}>
                <Routes>{renderRoutes(router)}</Routes>
              </RouteWrapper>
            </div>
          </Suspense>
        </div>
        {/* <Map /> */}
        {!hideFooter && <Footer />}
      </div>
      <TransitionPage />
      <Toaster className="border-foreground/10 font-mono" />
    </>
  );
}

export default App;
