# TSL Practice

Відкрий `/three-tsl-practice` або знайди **TSL Practice** у Labs, категорія `webgpu`.

Починай із **`practice-material.ts`** — тут створюється `MeshStandardNodeMaterial`
для torus knot. Базовий білий матеріал повторює вигляд із вихідного прикладу.
У коментарях є три вправи: UV-кольори, анімація roughness через `time`
і зміщення вершин через `positionNode`. Нові вузли імпортуй із `three/tsl`.

- `experience.tsx` — підлога, torus knot, світло й OrbitControls.
- `init.tsx` — Canvas, камера та асинхронна ініціалізація WebGPURenderer.

Canvas сам керує resize, DPR і циклом рендерингу; OrbitControls оновлює damping.
Для JS-анімації об’єктів використовуй `useFrame`, а для TSL-анімації — вузол `time`.
Окремі `requestAnimationFrame` і `THREE.Timer` тут не потрібні.

Оригінальний `floor-color.jpg` не надано, тому використано
`public/images/textures/wood.jpg`. Щоб повернути оригінальну текстуру,
додай її як `public/floor-color.jpg` та зміни `FLOOR_TEXTURE`
у `experience.tsx` на `/floor-color.jpg`.

Документація: [TSL](https://github.com/mrdoob/three.js/wiki/Three.js-Shading-Language),
[Canvas / WebGPU](https://r3f.docs.pmnd.rs/api/canvas#webgpu).
