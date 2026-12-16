/**
 * The flashlight model (BlenderKit, "Flashlight" by Vadim Gubey, royalty
 * free): centred on its barrel axis, grip at the origin, lens facing +Z.
 * At scale 1 it is a big tactical lamp — 32 cm, a 2.2 cm barrel and a 3.85 cm
 * head; FLASHLIGHT_SCALE makes it an everyday torch (~21 cm) in the hand, on a
 * table and thrown alike.
 */
export const FLASHLIGHT_URL = "/3d-models/props/flashlight.glb";
export const FLASHLIGHT_SCALE = 0.65;
/** head radius at scale 1: lying on its side, the axis is this high */
export const FLASHLIGHT_HEAD_RADIUS = 0.0385;
/** device-local: the lens is this far along +Z (scale 1) */
export const FLASHLIGHT_LENS_Z = 0.147;
