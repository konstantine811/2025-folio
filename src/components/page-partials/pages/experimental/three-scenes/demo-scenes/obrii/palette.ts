import { Color } from "three";
import { ThemePalette } from "@/config/theme-colors.config";

// The deck is baked against the dark portfolio even when the site switches theme.
export const deckTheme = ThemePalette.dark;
export const actionBlue = ThemePalette.light.primary;
export const accentLinear = new Color(deckTheme.primary);
// Additive plots write directly to the display. The pad uses colorspace_fragment.
export const accentSRGB = accentLinear.clone().convertLinearToSRGB();
export const ice = `#${accentLinear.clone().lerp(new Color(0xffffff), .44).getHexString()}`;
