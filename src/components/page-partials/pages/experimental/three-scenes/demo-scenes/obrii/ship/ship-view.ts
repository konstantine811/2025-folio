import { MathUtils, PerspectiveCamera, Spherical, Vector3, type Camera } from "three";
import { earthConfig } from "../../sci-fi/ship/earth.config";
import { radio } from "../deck/deck-layout";
import { useShipLife, type Extra } from "./ship-life";

// --- Where the extras can be used ----------------------------------------------

/** The two bridge terminals, port and starboard (deck x, z). */
export const consoles = [[-5.02, -47.2], [5.02, -47.2]] as const;

export function extraAt(x: number, z: number): Extra | undefined {
  if (consoles.some(([cx, cz]) => Math.hypot(x - cx, z - cz) < 1.25)) return "terminal";
  if (z < -45.4 && Math.abs(x) < 3.3) return "window";
  if (Math.hypot(x - radio[0], z - radio[2]) < 1.55) return "radio";
}

// --- The window shot ---------------------------------------------------------------

const eye = new Vector3(0, 1.72, -48.75);
// Towards the limb of the globe, a little above its centre. Drag turns the
// view a little around it; the wheel zooms.
const ahead = new Spherical().setFromVector3(new Vector3(-.2, -.06, -.97));
const aim = new Spherical(), look = new Vector3();

/** Scripted shot for the follow camera, like the console's. */
export const windowShot = {
  mix: 0,
  last: 0,
  fov: 48,
  yaw: 0,
  pitch: 0,
  zoom: 1,
  turn(dx: number, dy: number) {
    this.yaw = MathUtils.clamp(this.yaw - dx * .0022 / this.zoom, -.42, .42);
    this.pitch = MathUtils.clamp(this.pitch - dy * .0022 / this.zoom, -.2, .3);
  },
  scale(steps: number) {
    this.zoom = MathUtils.clamp(this.zoom * Math.exp(-steps * .0015), 1, 3.2);
  },
  frame(camera: Camera, target: Vector3) {
    const now = performance.now() / 1000;
    const dt = Math.min(.1, now - this.last);
    this.last = now;
    const viewing = useShipLife.getState().viewing;
    if (this.mix === 0 && viewing) {
      if (camera instanceof PerspectiveCamera) this.fov = camera.fov;
      this.yaw = this.pitch = 0;
      this.zoom = 1;
    }
    this.mix = MathUtils.clamp(this.mix + (viewing ? dt / 1.4 : -dt / .9), 0, 1);
    const k = MathUtils.smootherstep(this.mix, 0, 1);
    if (camera instanceof PerspectiveCamera) {
      const fov = MathUtils.lerp(this.fov, 30 / this.zoom, k);
      if (Math.abs(camera.fov - fov) > 1e-3) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    }
    if (!k) return;
    aim.set(1, ahead.phi - this.pitch, ahead.theta + this.yaw);
    look.setFromSpherical(aim).multiplyScalar(8).add(eye);
    target.lerp(look, k);
    camera.position.lerp(eye, k);
  },
  get active() { return this.mix > 0 || useShipLife.getState().viewing; },
};

// --- City labels on the globe ---------------------------------------------------

export const cities = [
  { name: "Київ", en: "Kyiv", lat: 50.45, lon: 30.52 },
  { name: "Львів", en: "Lviv", lat: 49.84, lon: 24.03 },
  { name: "Одеса", en: "Odesa", lat: 46.48, lon: 30.72 },
  { name: "Варшава", en: "Warsaw", lat: 52.23, lon: 21.01 },
  { name: "Берлін", en: "Berlin", lat: 52.52, lon: 13.4 },
  { name: "Париж", en: "Paris", lat: 48.86, lon: 2.35 },
  { name: "Лондон", en: "London", lat: 51.51, lon: -.13 },
  { name: "Рим", en: "Rome", lat: 41.9, lon: 12.5 },
  { name: "Стамбул", en: "Istanbul", lat: 41.01, lon: 28.98 },
  { name: "Каїр", en: "Cairo", lat: 30.04, lon: 31.24 },
  { name: "Мадрид", en: "Madrid", lat: 40.42, lon: -3.7 },
  { name: "Лісабон", en: "Lisbon", lat: 38.72, lon: -9.14 },
  { name: "Барселона", en: "Barcelona", lat: 41.39, lon: 2.17 },
  { name: "Марракеш", en: "Marrakesh", lat: 31.63, lon: -7.99 },
  { name: "Туніс", en: "Tunis", lat: 36.81, lon: 10.18 },
  { name: "Дакар", en: "Dakar", lat: 14.72, lon: -17.47 },
  { name: "Лагос", en: "Lagos", lat: 6.52, lon: 3.38 },
  { name: "Найробі", en: "Nairobi", lat: -1.29, lon: 36.82 },
  { name: "Кейптаун", en: "Cape Town", lat: -33.92, lon: 18.42 },
  { name: "Ріо-де-Жанейро", en: "Rio de Janeiro", lat: -22.91, lon: -43.17 },
  { name: "Нью-Йорк", en: "New York", lat: 40.71, lon: -74.01 },
  { name: "Токіо", en: "Tokyo", lat: 35.68, lon: 139.69 },
];

// The globe in earth-window.tsx: centre and radius, tilt and longitude offset
// from earth-material.ts mapUV(), spun by updateEarthMotion().
export const earthCentre = new Vector3(-51, -78, earthConfig.position[2]);
const centre = earthCentre;
const { radius } = earthConfig;
const spin = earthConfig.shader.rotationSpeed;

/** World position of a latitude/longitude on the rendered globe at time t. */
export function cityPoint(lat: number, lon: number, seconds: number, out = new Vector3()) {
  const rotation = (seconds * spin / (2 * Math.PI)) % 1;
  const u = (lon + 180) / 360;
  const phi = lat * Math.PI / 180;
  const a = 2 * Math.PI * (u - .423 + rotation);
  const tx = Math.sin(phi), ty = Math.cos(phi) * Math.cos(a);
  const nx = Math.cos(phi) * Math.sin(a);
  const ny = .98384 * tx + .17903 * ty, nz = -.17903 * tx + .98384 * ty;
  return out.set(nx, ny, nz).multiplyScalar(radius).add(centre);
}


// The globe's clock starts ahead, so Ukraine is in the middle of the bow
// window about two minutes in: about when a visitor reaches it.
export const EARTH_LEAD = 1014;
export const earthSeconds = (seconds: number) => seconds + EARTH_LEAD;

/** Latitude and longitude under a unit normal of the rendered globe at time t. */
export function latLonAt(n: Vector3, seconds: number) {
  const rotation = (seconds * spin / (2 * Math.PI)) % 1;
  const tx = .98384 * n.y - .17903 * n.z, ty = .17903 * n.y + .98384 * n.z;
  const u = Math.atan2(n.x, ty) / (2 * Math.PI) + .423 - rotation;
  return { lat: Math.asin(MathUtils.clamp(tx, -1, 1)) * 180 / Math.PI, lon: (((u % 1) + 1) % 1) * 360 - 180 };
}

// Country borders: Natural Earth 1:10m, Ukraine's point of view, simplified
// by scripts/obrii-countries.mjs. Loaded the first time the pilot looks out.
export type Country = { name: string; code: string; box: [number, number, number, number]; rings: [number, number][][] };
let atlas: Promise<Country[]> | undefined;
export function loadCountries() {
  atlas ??= fetch("/3d-models/obrii/countries.json").then(r => r.ok ? r.json() : []).catch(() => []);
  return atlas;
}

function inside(lon: number, lat: number, ring: [number, number][]) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

export function countryAt(countries: Country[], lat: number, lon: number) {
  return countries.find(({ box: [w, s, e, n], rings }) =>
    lon >= w && lon <= e && lat >= s && lat <= n && rings.some(ring => inside(lon, lat, ring)));
}

/** The cursor over the canvas, in normalised device coordinates, while looking out. */
export const globePointer = { x: 0, y: 0, active: false };

/** Shared with the HUD: the overlay holding the city labels, border and tooltip. */
export const windowOverlay = { current: null as HTMLDivElement | null };
