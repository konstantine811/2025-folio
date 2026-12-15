import { memo, useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { useHeaderSizeStore } from "@storage/headerSizeStore";
import LanguagePicker from "../page-setting/lange-picker/language-picker";
import ToggleSound from "../page-setting/toggle-sound";
import { useIsAdoptive } from "@/hooks/useIsAdoptive";
import LogoHomeNav from "./logo-home-nav";
import ThemeToggle from "../page-setting/theme-toggle/theme-toggle";
import { useTranslation } from "react-i18next";
import NavMenu from "./nav-menu";
import RevealNavMenu from "./reveal-nav-menu";
import { BreakPoints } from "@/config/adaptive.config";
import { useNavMenuStore } from "@/storage/navMenuStore";

const Header = memo(() => {
  const headerRef = useRef<HTMLDivElement>(null!);
  const location = useLocation();
  const setHeaderSize = useHeaderSizeStore((state) => state.setHeaderSize);
  const { isOpen, setOpen } = useNavMenuStore((state) => state);
  const { t } = useTranslation();
  const { isAdoptiveSize: isMdSize } = useIsAdoptive();
  const { isAdoptiveSize: isSmSize } = useIsAdoptive(BreakPoints.sm);

  // Get first path segment (parent route)
  const pathName = location.pathname.split("/")[1] || "home";
  const pageName = t(`pages.${pathName}`, { defaultValue: pathName });
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;

    let frameId: number | null = null;
    const measure = () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        frameId = null;
        setHeaderSize(el.getBoundingClientRect().height);
      });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener("resize", measure);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      if (frameId !== null) cancelAnimationFrame(frameId);
    };
  }, [setHeaderSize]);
  return (
    <>
      <header
        ref={headerRef}
        className="fixed top-0 z-50 w-full left-0 right-0 mix-blend-difference border-b border-b-foreground/10 backdrop-blur-md"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 items-center container mx-auto">
          <div className="flex items-center gap-3">
            <LogoHomeNav />
            <div className="flex flex-col">
              <span className="font-mono text-xs font-bold tracking-widest text-foreground uppercase">
                {t("cubic_worlds_game.portfolio.main_section.name")}
              </span>
              <div className="flex items-center gap-2">
                <span className="hidden md:block font-mono text-[10px] tracking-widest text-muted-foreground">
                  WEB ARCHITECT
                </span>
                {pathName && (
                  <div className="font-mono text-xs tracking-widest text-foreground/50">
                    // {pageName}
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="flex justify-end items-center font-mono text-xs text-muted-foreground">
            {!isMdSize && (
              <>
                <ThemeToggle />
                <LanguagePicker />
                <ToggleSound />
              </>
            )}
          </div>
        </div>
      </header>
      <div data-site-menu className="fixed right-4 md:right-8 top-1/2 -translate-y-1/2 z-[9999999] w-12 h-12 bg-card border border-muted-foreground/10 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-card transition-all duration-300 shadow-2xl p-0 m-0 outline-0">
        <NavMenu />
      </div>
      {isOpen && (
        <div
          id="nav-menu-overlay"
          onClick={() => setOpen(false)}
          className="fixed z-30 h-full bg-background/5 w-full translate-y-15 sm:translate-y-0 sm:min-w-80  backdrop-blur-xs border border-muted-foreground/20 rounded-sm shadow-[0_0_50px_-12px_rgba(0,0,0,1)] menu-enter"
        ></div>
      )}
      {isSmSize && <RevealNavMenu />}
    </>
  );
});

export default Header;
