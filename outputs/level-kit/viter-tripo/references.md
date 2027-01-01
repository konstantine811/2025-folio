# Вітер у Tripo Studio

Два ракурси підготовлено з наданого аркуша за допомогою вбудованого ImageGen. Це перемальовані види для однієї моделі. Перед повторною генерацією порівняй контур щелепи, довжину рук і положення пальців з оригіналом.

## [Спереду](front.png)

Edit the user's latest character turn-around sheet for 3D modeling. Preserve the identity and artwork precisely. Isolate ONLY the single front-facing full-body T-pose figure of Viter from the top left of the model sheet. The other portraits on that sheet are references for his facial detail only. It is a 2D cel-shaded graphic illustration of a lean athletic adult male desert scout wearing fitted charcoal athletic shorts with a slate waistband and narrow rust-orange outer side stripes. Bare arms, bare torso, bare lower legs, bare feet. Short ivory hair with an asymmetric angular windswept fringe pointing to the viewer's left and dark taupe roots. Warm apricot skin, a single sharp-edged vermilion painted band across the eyes, visible ears, thick dark straight eyebrows angled down, narrow determined eyes, straight projecting nose, high cheekbones, slender plane-sided jaw with a distinct hard corner and flat-edged chin. Retain the exact clean broad polygonal shadow shapes, slender long legs, slim waist, subtle defined anatomy, sharp planes of elbows and shins, original proportions and angular outline of the reference. No redesign. Arms straight horizontal at shoulder height, palms down, straight fingers and thumbs visible, feet planted slightly apart. Symmetrical orthographic front view at eye level, no perspective. Frame the entire single character from tallest hair tip to toes and from fingertip to fingertip with a small clear margin all around, centered in a near-square portrait frame. Plain very light warm gray background. Remove every other figure, accessories, palette, swatches, guides, dividers, floor shadow and text. No shading gradients, no photorealism, no 3D render, no image grid.

## [Ззаду](back.png)

Prepare the back view for a multiview 3D model of the same original adult male game character. The last image, a single front T-pose in graphite athletic shorts on a blank pale gray background, is the exact scale, pose, identity, color and style reference. The preceding model sheet shows the design from the back. Show a SINGLE orthographic REAR view, directly from behind. Rotate the figure 180 degrees on his vertical axis. Keep the same angular shape language, silhouette, anatomy, head size, arm span, leg length, flat stance, outstretched straight arms with palms down. Hair from the back has a large full ivory cap, a few broad pointed locks, swept toward viewer right in the rear view. The lower hair at the back of the head is dark warm taupe ending in short pointed tufts at the nape like the model sheet. Ears visible. Show the back of his head, shoulder blades, athletic back, elbows, backs of legs and heels. The same fitted dark graphite athletic shorts with slate waistband and slim orange stripes at the outer sides. Bare feet. Preserve the crisp, clean cel-shaded graphic artwork and angular skin shadow shapes. One full body alone centered, same square canvas, same small margin on all sides, same warm light gray background as the front pose. No face visible, no accessories, no shadow on the floor, no extra characters, no text, no diagrams, no grid, no photorealism.

## Налаштування Tripo Studio

Multiview, HD 3.5, стандартна геометрія з автоматичним вибором кількості граней, текстура 2K. PBR і видалення освітлення вимкнено. Обидва ракурси подано на один запит. Базове тіло в шортах збережено окремо. У робочій копії виправлено темний контур у кольорі шкіри на боках тулуба, ніг та рук. Лампаси шортів збережені. Пізніше на робочій копії розділено з’єднані пальці обох рук. Оригінал Tripo залишився без змін.

## Пустельний комплект «Мандрівник»

Для примірки за першим ескізом підготовлено два аркуші в ImageGen. Кожен подано окремо у Tripo Studio в режимі Image to Model, HD 3.5, стандартна геометрія, автоматичний вибір кількості трикутників, текстура 2K, без PBR та видалення освітлення. Вихідні файли [одягу](tripo-wear.glb) та [спорядження](tripo-gear.glb) містять предмети до поділу й підгонки.

У [робочому GLB](viter-nomad.glb) 12 окремих об’єктів у системі координат [базового тіла](viter-base.glb). Імпортуй обидва файли зі стандартними трансформаціями. У [Blender](viter-nomad.blend) вони вже разом. Плащ, лямки та рукавиці змодельовано локально. Плащ має окремі поверхні тканини та підкладки. Тіло має 75 022 трикутники, комплект має 489 772. Це примірка у Т-позі, скелет відсутній.

У туніці, штанах і черевиках відкрито горловину, низ, рукави, пояс, штанини та халяви. Зовнішню поверхню з’єднано з підкладкою по краях отворів. Для перевірки є [вид на руці](sleeve-fit.jpg) та [наскрізний вид без тіла](sleeve-through.jpg).

### Рукавиці за формою кистей

У примірці натискай **Кисть**, щоб оглянути [накладки](./?view=gloves), [отвори](./?view=fingers) і [долоню](./?view=palm). Перемикач **Рукавиці** знімає обидва предмети. Для перегляду [самих рукавиць](./?view=fingers&solo=gloves) можна увімкнути й вимкнути **Без тіла**.

У робочій копії тіла розділено чотири з’єднані пальці кожної руки. Оболонки `Glove_L` та `Glove_R` повторюють сітку відповідної кисті від зап’ястя до зрізів пальців. Товщину додано вздовж нормалей, між пальцями її зменшено. На кожній рукавиці є підкладка, чотири захисні накладки, підсилення долоні, манжета й застібка. У [Blender](viter-nomad.blend) обидва об’єкти лежать у колекції **03 · Спорядження**.

В ігровій моделі кисті та рукавиці зберігають вихідні перерізи під час спрощення решти сітки. У [грі](../../../three-level-kit?demo=viter) та [Blender](viter-play.blend) обидва комплекти використовують спільні `Guards` та `GuardsLining`. «Розвідник» додає манжети `Cuffs` вище застібки. Коли вдягнено будь-які рукавиці, форма `Tucked` заправляє кінці рукавів `Vest` під манжети. Зняття рукавиць повертає видимість `Palms`.

### Посадка ременя

Відкрий [талію знизу](./?view=waist-low), зніми й поверни **Пояс**. Нижній край ременя притискає верх штанів, а верхній збирає туніку. Друге натискання **Талія** перемикає ракурс. Обидва шари реагують на переодягання за допомогою заздалегідь підігнаних форм.

У [моделі примірки](viter-nomad.blend) вибери річ і відкрий **Object Data Properties → Shape Keys**. Для базової форми залиш усі значення нульовими. В інших випадках встанови вказаний ключ на 1, решту на 0. Сховай зняті речі.

| На герої | Пояс із підсумками | Туніка | Штани |
| --- | --- | --- | --- |
| Туніка та штани під ременем | Базова | Базова | Базова |
| Тільки туніка під ременем | `TunicOnly` | `SingleLayer` | — |
| Тільки штани під ременем | `TrousersOnly` | — | `SingleLayer` |
| Тільки ремінь | `BodyOnly` | — | — |
| Ремінь знятий | — | `Unbelted` | `Unbelted` |

В [ігровій версії Blender](viter-play.blend) перемикай `waist` у **ViterRig → Object Properties → Custom Properties**. Значення 0 знімає ремінь, 1 застібає ремінь «Мандрівника», 2 вмикає польовий пояс. Підкладка і тканина перемикаються разом. Для перевірки примірки запусти `node scripts/level-kit-viter-tripo.test.mjs` з кореня проєкту.

### Лямки рюкзака

У примірці натисни **Лямки** для [огляду збоку](./?view=straps), ще раз для [огляду спереду](./?view=straps-front). Можна також [залишити тільки рюкзак](./?view=straps-front&solo=pack). Кнопка **Рюкзак** перемикає обидві сітки з `slot=pack`. Після зняття рюкзака складки шарфа знову розправляються.

У [Blender](viter-nomad.blend) у колекції **03 · Спорядження → Рюкзак і лямки** сітка **Лямки рюкзака** прив’язана до корпусу. Під час зміни одягу для лямок вибирай ту саму форму, що й для шарфа в таблиці нижче. Щоб зняти рюкзак, сховай колекцію й увімкни на шарфі ще й `Loose`. Ключі лямок `Vest` і `VestOnly` знадобляться для ігрового жилета з плащем і без нього відповідно. В [ігровій копії](viter-play.blend) властивість `back` на `ViterRig` одночасно керує рюкзаком, лямками й петлями для зброї.

### Посадка шарфа

У [примірці](./?view=scarf) перевір верхній край під підборіддям і нижній кут над пряжкою. Перемикай **Туніка** в ракурсі [зі спини без рюкзака](./?view=straps&without=tunic,pack), потім [з лямками спереду](./?view=scarf&without=tunic). Для огляду внутрішньої поверхні можна [залишити тільки шарф](./?view=scarf&solo=scarf).

У [Blender](viter-nomad.blend) вибери потрібну річ і відкрий **Object Data Properties → Shape Keys**. Для повного комплекту всі ключі мають значення 0. Задай 1 для відповідних ключів у таблиці, решту залиш на 0.

| Що під шарфом | Плащ (`Mantle`) | Шарф і лямки | Рюкзак (`RadioPack`) |
| --- | --- | --- | --- |
| Туніка й плащ | Базова форма | Базова форма | Базова форма |
| Тільки туніка | Схований | `TunicOnly` | `WithoutCape` |
| Тільки плащ | `BodyOnly` | `CapeOnly` | `CapeOnly` |
| Тіло | Схований | `BodyOnly` | `WithoutOuterwear` |

Якщо знімаєш шарф, додатково ввімкни `WithoutScarf` на рюкзаку. У переглядачі ці ключі перемикаються автоматично. У [грі](../../../three-level-kit?demo=viter) та [ігровій копії Blender](viter-play.blend) перемикання залежить від речей на герої. На голих плечах без рюкзака `Loose` має вагу 0,22, щоб складки лишалися над плечима, коли герой опускає руки. У Т-позі примірки вага дорівнює 1. Для жилета з плащем і без нього шарф і лямки мають окремі ключі `Vest` та `VestOnly`.

Після заміни GLB запусти `node scripts/level-kit-viter-tripo.test.mjs` з кореня проєкту. Тест вимірює зазор між тілом і тканиною на лопатках та грудях, перевіряє чотири точки кріплення лямок і перетини шарфа, лямок та рюкзака з тілом та одягом у Т-позі.

### [Одяг](wear.png)

Create an isolated 3D costume parts reference for a cel-shaded videogame, a single cohesive set of garments for an adult lean athletic sci-fi desert nomad in a world with two suns. Clean orthographic FRONT view of the EMPTY clothes as if worn on an invisible mannequin, floating in the correct vertical dressing order. Absolutely no visible body parts, no skin, no human, no head, no neck, no hands, no mannequin, no display stands. Four rows of well-separated three-dimensional garment volumes, with clear empty background between pieces. Use all the canvas. Soft off-white background. Crisp stylized sculpt with large angular cloth folds, bold graphic plane breaks, warm directional painted color blocking like a high-end fantasy action game character design. No black contour drawing around the outside, no noise. Colors are ash brown, muted olive sand and dark charcoal, with a few hot orange details.
TOP CENTER one independent voluminous folded asymmetrical dusty khaki triangular scarf-cowl, dark underside, raised folded funnel neck, graphic straight diagonal layered folds tapering to a single off-center point down the chest. No cape attached.
SECOND ROW looking straight from front, one waist-length dusty ochre and stone khaki short-sleeved travel tunic over an integrated fitted charcoal undershirt, wide draped short wide-open sleeves ending well above elbow, clean geometric angular orange deltoid panels. Both sleeves point sideways almost horizontal in a true T pose, the outer silhouette slopes from shoulder to the wide sleeve cuff. A pair of dark umber cross-body straps forming a clear diagonal X on the chest, small bronze diamond clasp. Fitted at waist.
THIRD ROW one separate pair of bulky gathered harem cargo pants, muted dusty medium brown / brown sand with buff lit facets, dark charcoal angular fold shapes on inner legs. A large square flap cargo pocket on one thigh. The crotch is regular height, the legs form a clearly divided inverted V, wide at thighs, baggy to just below the knee then cinched cuffs. Integrated dark brown-black fitted shin gaiters below cuffs tapering to the ankle with a single rectangular bronze guard on the viewer's left shin. No belt, no boots attached.
BOTTOM ROW a separate matched pair of rugged dark brown ankle hiking boots with tan toe shields, thick black soles and one vivid signal orange horizontal strap at the ankle of each boot. Both toes face the camera and same height.
The clothing below the arms has adult proportions with pants and gaiters together about 1.65 times the height of the shirt. NO bare legs. Empty gap between every garment, all disconnected, boots apart. Should read as an exploded vertical outfit for a single person on neutral solid near-white background. Centered, tight framing with clear margin. No words, no layout lines, no shadows on the ground, no props, no weapons, no belt, no backpack.

### [Спорядження](gear.png)

Стиль і палітру взято з аркуша одягу.

Design only the matching set of separate equipment for the attached nomad costume, same cel-shaded game art direction and materials. The attached outfit is purely a style and color guide. Do NOT show any of the clothing in the reference. New image: clean SQUARE layout, stylized 3D model reference sheet of discrete thick well-designed tactical accessory objects on a solid off-white background. No person, no body parts, no mannequin, NO text, no charts, no panels. All objects individually centered in their own space, each separated from all others by a clear wide gap of empty background. Shapes are chunky, beveled with angular planes, broad painterly facets, muted sand and graphite with signal orange details. No black ink silhouette outlines. All accessories are for one adult male. Show these five objects only:
UPPER LEFT. Hero item a compact and rugged rectangular charcoal sci-fi radio BACKPACK, quite tall, thick, hard-shell layered industrial gunmetal plates beveled around the perimeter, facing us straight square on as seen from BEHIND the wearer. A short handle on top, ONE sturdy upright black radio antenna extending straight UP from upper right with an orange ring, dark small blocky equipment pocket modules on both sides, warm weathered ochre top flap. On the main charcoal back plate one striking narrow vertical glowing ember-orange energy cell in a dark inset rectangular frame. No lettering or icons, no shoulder loops visible.
UPPER RIGHT. A single matching set of over-ear headphones, thick dark gunmetal octagonal cushion cups with concentric orange circular inset on outer side. Both cups connected by sturdy thin inverted U arch dark charcoal headband, seen from very slight three-quarter angle so one prominent vermilion-orange disc is visible. No microphone.
MIDDLE TO LOWER RIGHT. A matching mirror PAIR of rugged empty dark brown-charcoal FINGERLESS combat gloves, the backs of the hands visible, side by side, fingers pointing down, thumbs towards each other, open tips for fingers. Each has a long integrated segmented graphite padded gauntlet wrist bracer above it, angular thick protective cuff, a tiny horizontal orange accent. No hands, no skin. Gap between gloves.
LOWER LEFT. One horizontal substantial wide belt as a closed broad brown leather loop in frontal view with bronze square buckle in center and a sand-colored rectangular utility pouch on EACH side. Boxy pouch flaps with tiny orange catch. Pouches face the viewer.
Use the canvas efficiently. The belt can reach into bottom center a little to give the pouches width. All pieces floating in space clearly apart. No shoes, no pants, no jacket, no scarf, no duplicates. High quality focused 3D studio prop render.
