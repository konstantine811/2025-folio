import { LocalStorageKey } from "@/config/local-storage.config";
import { ThemePalette, ThemeType } from "@/config/theme-colors.config";
import { useThemeStore } from "@/storage/themeStore";
import { setTheme } from "@/utils/color-picker.util";
import { useEffect } from "react";

const useSetTheme = () => {
  const setThemeStore = useThemeStore((state) => state.onSetTheme);
  useEffect(() => {
    // The saved value is normally JSON ("\"dark\""), but another app on the same
    // localhost port can leave a bare word there, so accept both.
    const storedTheme = localStorage
      .getItem(LocalStorageKey.theme)
      ?.replace(/^"|"$/g, "");
    const theme =
      storedTheme && storedTheme in ThemePalette
        ? (storedTheme as keyof typeof ThemePalette)
        : ThemeType.DARK;
    setThemeStore(theme);
    setTheme(ThemePalette[theme]);
  }, [setThemeStore]);
};

export default useSetTheme;
