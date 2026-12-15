import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
const require = createRequire(import.meta.url);
const root = '../src/';
function load(file, modules, globals = {}) {
  const exports = {};
  const source = readFileSync(new URL(root + file, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  vm.runInNewContext(code, { exports, ...globals, require: name => {
    if (name in modules) return modules[name];
    return require(name);
  } });
  return exports;
}
const storage = new Map();
const sessionStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
const newStore = () => load('storage/labs-navigation-store.ts', {
  '@/config/experimental/experimental-types': {},
}, { sessionStorage }).useLabsNavigationStore;
let store = newStore();
const useStore = Object.assign(selector => selector(store.getState()), { getState: () => store.getState() });
const routes = Array.from({ length: 24 }, (_, index) => ({ id: `example-${index}`, path: `three-example-${index}`, type: index % 2 ? 'webgpu' : 'physics' }));
const location = { pathname: '/labs', search: '?view=grid', hash: '#examples', state: null };
const effects = [];
const rafs = new Map();
let nextFrame = 0;
let restoredY;
let navigation;
const react = { useMemo: fn => fn(), useLayoutEffect: fn => effects.push(fn), useState: value => [value, () => {}], useEffect() {} };
const modules = {
  react,
  'react-router': { ...require('react-router'), useLocation: () => location },
  '@/components/ui-abc/card/card': { default: 'Card', __esModule: true },
  '@/config/router-config': { EXPERIMENTAL_ROUTERS: routes },
  '@/hooks/useRouteTransitionTo': { default: () => (...args) => { navigation = args; }, __esModule: true },
  '@/storage/headerSizeStore': { useHeaderSizeStore: selector => selector({ size: 56 }) },
  './main/header': { default: 'Header', __esModule: true },
  '@/components/ui-abc/pagination': { Pagination: 'Pagination' },
  '@/components/ui-abc/experimental-filters': { ExperimentalFilters: 'Filters' },
  '@/storage/labs-navigation-store': { useLabsNavigationStore: useStore },
  '@/hooks/useSmoothScroll': { restoreWindowScroll: y => { restoredY = y; } },
};
const { default: Labs } = load('components/page-partials/pages/experimental/test.tsx', modules, {
  window: { scrollY: 620 }, requestAnimationFrame: fn => { rafs.set(++nextFrame, fn); return nextFrame; }, cancelAnimationFrame: id => rafs.delete(id),
});
function find(node, type) {
  if (!node || typeof node !== 'object') return;
  if (node.type === type) return node;
  if (typeof node.type === 'function' && node.type.name === 'BackButton') return find(node.type(node.props), type);
  const children = node.props?.children;
  for (const child of Array.isArray(children) ? children : [children]) { const result = find(child, type); if (result) return result; }
}
store.getState().setType('webgpu');
store.getState().setPage(2);
const list = find(Labs(), 'Pagination');
assert.equal(list.props.page, 2);
assert.equal(list.props.items.length, 12);
const card = list.props.renderItem(list.props.items[8]);
card.props.onClick();
assert.equal(navigation[0], '/three-example-17');
assert.equal(navigation[1].state.labsReturnPath, '/labs?view=grid#examples');
assert.equal(store.getState().scrollY, 620);
assert.equal(store.getState().restorePending, true);

// Reload the demo: a new store must hydrate filter, page and return position.
store = newStore();
assert.equal(store.getState().selectedType, 'webgpu');
assert.equal(store.getState().page, 2);
assert.equal(store.getState().scrollY, 620);
assert.equal(store.getState().returnPath, '/labs?view=grid#examples');
effects.length = 0;
assert.equal(find(Labs(), 'Pagination').props.page, 2);
const cleanup = effects[0]();
cleanup(); // StrictMode cancels the first mount's pending restoration.
assert.equal(rafs.size, 0);
effects[0]();
for (let tick = 0; tick < 2; tick++) { const pending = [...rafs.values()]; rafs.clear(); pending.forEach(fn => fn()); }
assert.equal(restoredY, 620);
assert.equal(store.getState().restorePending, false);
store.getState().setType('physics');
assert.equal(store.getState().page, 1, 'Changing filters resets pagination');

// Controlled Pagination must render page 2 immediately, with no reset on mount.
const { Pagination } = load('components/ui-abc/pagination.tsx', {
  react, '@/lib/utils': { cn: (...values) => values.filter(Boolean).join(' ') },
  './sound-hover-element': { default: 'Hover', __esModule: true }, '@/types/sound': { HoverStyleElement: {}, SoundTypeElement: {} },
});
let pageChanged;
const tree = Pagination({ items: routes, itemsPerPage: 8, page: 2, onPageChange: page => { pageChanged = page; }, renderItem: item => item.id });
const grid = find(tree, 'ul');
assert.equal(grid.props.children[0].props.children, 'example-8');
assert.equal(grid.props.children.at(-1).props.children, 'example-15');
const buttons = tree.props.children[1].props.children[1].props.children;
buttons.at(-1).props.onClick();
assert.equal(pageChanged, 3);

const { default: BackButton } = load('components/page-partials/pages/experimental/labs-back-button.tsx', {
  ...modules,
  zustand: { create: init => {
    const inline = require('zustand/vanilla').createStore(init);
    return select => select(inline.getState());
  } },
  '@/utils/classname': { cn: (...values) => values.filter(Boolean).join(' ') },
  '@/components/ui-abc/sound-hover-element': { default: 'SoundButton', __esModule: true },
  '@/components/ui-abc/wrapper-hover-element': { default: 'HoverWrapper', __esModule: true },
  '@/types/sound': { HoverStyleElement: { quad: 'quad' }, SoundTypeElement: { BUTTON: 'button' } },
  '@/components/common/game-controller/store/usePauseMode': { usePauseStore: { getState: () => ({ setIsPaused() {} }) } },
}, { document: { pointerLockElement: null } });
location.pathname = '/three-example-17';
location.state = { labsReturnPath: '/labs?view=grid#examples' };
find(BackButton(), 'SoundButton').props.onClick();
assert.equal(navigation[0], -1, 'Card entry returns to the original browser history entry');
location.state = null;
find(BackButton(), 'SoundButton').props.onClick();
assert.equal(navigation[0], '/labs?view=grid#examples', 'Direct entry has a safe Labs fallback');
location.pathname = '/labs';
assert.equal(BackButton(), null);
location.pathname = '/blog';
assert.equal(BackButton(), null);
// Restore both native scrolling and Lenis' internal target (no smooth bounce).
const scrollEffects = [];
const scrollCalls = [];
const { restoreWindowScroll, useSmoothScroll } = load('hooks/useSmoothScroll.tsx', {
  react: { useRef: current => ({ current }), useEffect: fn => scrollEffects.push(fn) },
  lenis: { __esModule: true, default: class {
    scrollTo(top, options) { scrollCalls.push({ kind: 'lenis', top, ...options }); }
    destroy() {} raf() {}
  } },
}, {
  window: { scrollTo: options => scrollCalls.push({ kind: 'native', ...options }) },
  requestAnimationFrame: () => 1, cancelAnimationFrame() {},
});
restoreWindowScroll(620);
assert.equal(scrollCalls.at(-1).kind, 'native');
assert.equal(scrollCalls.at(-1).behavior, 'instant');
useSmoothScroll(true);
const disposeScroll = scrollEffects[0]();
restoreWindowScroll(620);
assert.equal(scrollCalls.at(-1).kind, 'lenis');
assert.equal(scrollCalls.at(-1).immediate, true);
assert.equal(scrollCalls.at(-1).force, true);
disposeScroll();
restoreWindowScroll(620);
assert.equal(scrollCalls.at(-1).kind, 'native');

// The existing transition hook must pass through history deltas and route state.
let scheduled;
let actualNavigation;
const { default: useTransitionRouteTo } = load('hooks/useRouteTransitionTo.tsx', {
  'react-router': { useLocation: () => location, useNavigate: () => (...args) => { actualNavigation = args; } },
  '@/config/sounds': { transitionSound: { play() {} } },
  '@/storage/soundEnabled': { useSoundEnabledStore: selector => selector({ isSoundEnabled: false }) },
  '@/storage/transitionRoutePath': { useTransitionStore: selector => selector({ onIsTransition() {} }) },
}, { setTimeout: fn => { scheduled = fn; } });
const transitionTo = useTransitionRouteTo();
transitionTo(-1); scheduled();
assert.equal(actualNavigation[0], -1);
const options = { state: { labsReturnPath: '/labs' } };
transitionTo('/three-tsl-practice', options); scheduled();
assert.equal(actualNavigation[1], options);
console.log('PASS: Labs filter/page/scroll survive entry and refresh; StrictMode; pagination; Back/fallback; Lenis/native restoration; transition history');
