# Графика

## Сцена

Чаша, подушка, пестик, вода, капли, струя, деревья у настила, птицы и молитвенные флажки строятся в коде. Профиль чаши задан в радиусах обода. На дне каждой чаши оставлен один лотос. Под водой его видно через преломляющую поверхность. На флажках изображены дракон, конь ветра, лотос, снежный лев и узел.

В `scene.js` функция `headCamera` поворачивает взгляд вокруг основания головы. При наклоне и повороте глаза описывают дугу. Начальный угол к ободу составляет 20° вниз и зависит от выбранной высоты посадки. Поворот головы сохраняет фокусное расстояние. Для настила, чаши, пейзажа и попадания по ободу используется одна прямолинейная перспектива. Тесты в `checks/scene.test.cjs` проверяют положение глаз, горизонт, прямые линии досок и совпадение точки касания с ободом.

Для озера Фева и Аннапурны подготовлены художественные дневные, утренние и ночные панорамы. Закат и сумерки получают дополнительную цветокоррекцию. Свет меняется непрерывно, об этом раздел «Свет в течение суток». Монастырь справа, ступа слева, лес и дальние хребты собраны из отдельных изображений на разном расстоянии от зрителя. Архитектура вымышленная. Здания видны с веранды с одной стороны. Ближние стволы, ветви, листья и ткань имеют объёмную геометрию.

В `materials.js` луч взгляда пересекает горизонтальную поверхность озера. Наклон волн меняет отражения берега, неба и солнца. У дальнего берега мелкие волны сглаживаются с учётом расстояния между соседними лучами. Отдельные слои облаков и тумана смещаются с разными скоростями. В светлое время над долиной парят две птицы.

Всё дальнее, что не движется само, шейдер `far` рисует один раз для каждого состояния света в две широкие карты. В `vista` лежат небо и хребты по бокам, в `forest` лесистые склоны. Между ними каждый кадр проходят туман и озеро, поэтому карт две. Из тех же карт берётся отражение в воде чаш. Облака, туман, волны, звёзды и блеск у берега остаются живыми. Монастырь и ступа в карты не входят: их проекция зависит от положения глаз, иначе флажки у ступы разошлись бы со снимком.

Склоны из `spurs.webp` поставлены почти без наклона, снижение гребня уже есть на самом снимке. Уровень детализации выбирается по производным с анизотропной фильтрацией. Раньше координаты были сильно скошены, и деревья по краям кадра расплывались в диагональные полосы. Снимки озера заканчиваются справа высокими соснами. Над водой переход к дальнему хребту начинается перед ними.

Направление света задано относительно гор. На фасаде монастыря в сумерках светятся отдельные стёкла за резными переплётами. В `scene.js` функция `hillsideMap` задаёт проёмы по координатам оригинала 2172 × 724. При замене `gompa.webp` нужно заново измерить рамы. Перед созданием уменьшенных копий текстур шейдер `matte` убирает примесь старого неба между ветками. Цвет по краям сохраняется с учётом прозрачности.

Ветер сгибает ветви и поворачивает листву у основания каждого побега. Для ближних флажков `Cloth` рассчитывает движение ткани с шагом 1/60 секунды. Верхний шов закреплён, длина нитей ограничена. Три дальних ряда у ступы построены по точкам подвеса `prayerLines` на `chorten.webp`. Для них достаточно упрощённого поворота и изгиба свободного края. Все движения используют общие часы ветра, которые можно остановить в «Пространстве».

Шейдер настила рассчитывает пересечения луча с кедровыми досками, низким брусом по краям и ковриком. Детали древесины, швы, фаски и тени привязаны к настилу. При обычной игре этот слой хранится в текстуре. Резервный Canvas 2D использует два готовых ракурса из `assets/still/`. Для совмещения со снимком модели наклон в нижнем ракурсе Canvas остаётся 21°.

## Свет в течение суток

В `scene.js` пять названных состояний света: рассвет, день, закат, сумерки, ночь. Их цвета заданы в `sunlight`. Таблица `daylight` хранит часы, в которые каждое состояние наступило полностью. Между ними «Авто» плавно смешивает числа света, направление солнца и два соседних снимка неба. Название меняется на середине пути, в 5, 8, 17, 19 и 20 часов. Страница сверяется с часами раз в десять секунд и перерисовывает дальний план, только если изменился хотя бы один оттенок. Выбор в меню занимает 1,2 секунды и начинается с того, что сейчас на экране. Если в системе включено уменьшение движения, свет меняется сразу.

В шейдерах нет порогов по `day` и `twilight`. У каждого вида цветокоррекции есть вес (`atDusk`, `atSunset`, `starlight`, `moonlit`). В названные часы ровно один из них равен единице, поэтому прежние палитры сохранены.

Ночью перед чашей нет лампы. Кромку, блики на воде и края стенок рисует луна за озером (`sunDir`). Переднюю стенку освещает широкое холодное небо с той же стороны, откуда днём идёт основной свет. Блики окрашены самой бронзой, поэтому металл не становится оловянным. Небо в отражении ночью взято размытым, иначе огни деревни выглядели бы на стенке царапинами. Доски и коврик немного светлее прежнего. Ночной вид начинается после сумерек, сами сумерки не изменились.

## Вода

### Что наблюдали в опытах

У [Terwagne и Bush, 2011, рис. 7–9](https://thales.mit.edu/bush/wp-content/uploads/2012/04/TibetanBowls.pdf#page=11) при слабой раскачке от стенки идут волны частоты $f$. С ростом ускорения у пучностей появляются поперечные стоячие волны частоты $f/2$, затем разрушаются гребни и вылетают капли. При акустическом возбуждении разных мод одной чаши получались разные рисунки. Пороги зависят от жидкости и условий возбуждения. В частности, в серии измерений порога отрыва капель применяли силиконовое масло.

[Inácio, Henrique и Antunes, 2006, рис. 8](https://iypt.ru/wp-content/uploads/2024/10/The-dynamics-of-Tibetan-singing-bowls.pdf#page=9) описывают синхронизацию при трении около узла радиального смещения металла. Для идеальной моды $n$ ближайшие пучности отстоят на $±π/(2n)$, для основной это ±45°. Выбор конкретного узора воды, шкала силы жеста и времена отклика подушки в приложении остаются модельными.

### Что рассчитывается

- **Свободная поверхность.** В `water.js` радиус чаши равен 85 мм, радиус зеркала $R$ следует профилю стенки. Глубина $h$ отсчитывается от дна над лотосом. Для воды приняты $g=9{,}81$ м/с², $σ/ρ=7{,}28·10^{-5}$ м³/с² и $ν=10^{-6}$ м²/с. Обе частоты растут с волновым числом по закону $ω²=(gk+σk³/ρ)\tanh(kh)$. В затухание $γ$ входят объёмный член $2νk²$, трение у дна и поправка на плёнку.
- **Медленные волны.** При текущем уровне берётся цилиндр с плоским дном. Формы $J_m(αr/R)$ удовлетворяют $J'_m(α)=0$, оставлены корни $α<40$. Струя и капли передают локальные импульсы. Удар изгибает стенку с весами $9/(n²-1)²$. Отдача чаши на подушке задаётся тремя изменениями скорости $+V,-2V,+V$ через равные интервалы. Чаша возвращается на место с нулевой скоростью. Для малой частоты остаток пропорционален $(ωΔt)²$. Шаг каждой моды аналитический, включая пропущенные между кадрами события. Для ансамбля высота между рядами текстуры восстанавливается кубической интерполяцией Эрмита по значениям и радиальным производным. Время роста быстрой ряби и меняющееся давление отсчитываются отдельными подшагами.
- **Входящая волна.** `Pond.incoming` хранит историю трёх компонент Стокса для каждой из пяти мод. До точки на расстоянии $d$ от кромки пакет доходит за $d/c_g$, где $c_g=dω/dk$ при $ω=2πf$. Наклон убывает как $\exp(-γd/c_g)$ с поправкой на сужение кольца. Фаза несущей в шейдере меняется с частотой стенки. История хранит мощность, поэтому знаки противоположных пучностей и фазы отдельных голосов внутри пакета не восстанавливаются.
- **Волны Фарадея.** Отдельно решается дисперсия при $ω=πf$. В приближении малого затухания ускорение стенки растёт как $ω²A$, порог параметрического возбуждения имеет масштаб $γω/k$. Поэтому накачка на единицу смещения пропорциональна $ωk/γ$. В объёмном капиллярном пределе это даёт рост как $f^{1/3}$. На каждую точку действует поле стенки `reachOf` с поправкой на вязкий пробег. Только при $Γ>1$ возникает затравка. Далее за подшаг с постоянной накачкой точно интегрируется выбранное уравнение $da/dt=γ[(Γ-1)a-\min(3Γ,Γ+2)a³]$. При выключении накачки остаётся экспоненциальное затухание.
- **Круговая геометрия.** В `materials.js` есть радиальная семья и две встречные косые составляющие с фазами $S(r)±m(θ-θ_0)$. Производная $S'(r)=\sqrt{k²-m²/r²}$ задаёт локальное направление по приближению ВКБ. У точки поворота косые лучи плавно исчезают. Целое $m$ замыкает окружность. Первый контакт задаёт $θ_0$ до успокоения воды. При повторных ударах и пении меняются огибающие. Отсутствие биений позволяет проверять поворот всего поля. При расщеплённом дублете закреплённые на металле оси мод влияют на биения.
- **Оптика.** В четырёх состояниях поверхности складываются наклоны и гессианы всех порядков. Неразличимая в пикселе часть наклонов переходит в шероховатость. На каждом состоянии вычисляются отражение неба и обода, френелевская доля и смещение рисунка дна. Луч прямого солнца преломляется в воде. Для дневной каустики используется якобиан $|\det(I+H)|$ с общим масштабированным гессианом. Вклад быстрых волн нормируется локально по восьми сдвигам пространственной фазы. Критерий среднего 1 ± 0,03 относится к коэффициенту фокусировки до наложения теней и бликов. При низком солнце и ночью прямой свет не достигает дна. В покое при выключенном ветре поверхность неподвижна.

При уровне 0,76 расчёт даёт следующие величины в миллиметрах. Пробег обозначает $c_g/γ$ без геометрической поправки.

| Частота стенки, Гц | Длина при $f$ | Пробег при $f$ | Длина при $f/2$ | Пробег при $f/2$ |
|---:|---:|---:|---:|---:|
| 108 | 3,44 | 40,6 | 5,58 | 77,3 |
| 146,83 | 2,79 | 30,5 | 4,49 | 58,0 |
| 288 | 1,77 | 16,4 | 2,83 | 31,1 |
| 528 | 1,18 | 9,3 | 1,88 | 17,8 |

### Что выбрано для модели и изображения

- Подушка меняет направление через 6 мс и останавливает чашу через 12 мс. При полном ударе $V=0{,}01$ м/с, масштаб изгиба 1,15 мм. Это параметры эффективного импульса. Измерений конкретной подушки нет.
- В `BowlState.read` акустические веса переводятся в оценки смещения через `coupling`. Для удара с силой $F$, временем контакта $T$ в секундах и отношением частот $q$ множитель равен $F^{0,65}(0{,}006/T)^{0,62}/\sqrt{1+[0{,}20 T f_0(q-1)]²}$. При пении он равен единице. При наложении используется среднеквадратичный множитель с весами по энергии голосов. За единицу амплитуды основной моды при единичной связи взято 9,6 порога. Калибровка сделана по переходам режимов, звук этих коэффициентов не использует. Точные времена и число возбуждённых обертонов конкретной чаши требуют измерений смещения обода.
- Доля плёнки 0,4, трение у кромки 0,6 с⁻¹, затравка 0,065, переход от поля стенки к накачке через квадратный корень, ограничение фокусировки внутри 0,32 радиуса, предельные наклоны и сила струи подобраны. Амплитуда проходящей волны мягко ограничена.
- `closeUp = 3` увеличивает обе видимые длины волн. Групповая скорость, вязкость, задержка и пороги используют настоящий $k$. Угол косых волн выбирается через $m≈0{,}60kR$ с округлением до кратного $n$. Вдали от точки поворота они несут 85% дисперсии стоячих наклонов. Это лучевая аппроксимация, производные медленной огибающей в быстром гессиане опущены. Четыре узла Чебышёва для стоячей волны и две противоположные пары фаз для бегущей приближают экспозицию. На частотах выше кадровой возможен стробоскопический эффект. Ширина блика, предел резкости и размытие каустики выбраны при просмотре кадров.
- Отрыв капель моделируется по силе основной моды и росту прибрежной ряби. Вероятности, размеры, начальная скорость и повторный отскок подобраны. Полёт баллистический с ускорением $9{,}81/0{,}085≈115{,}4$ радиусов/с². У короткого прыжка горизонтальная скорость ограничена 2,5 радиуса/с. За 7 мс экспозиции горизонтальный след умещается в 0,0175 радиуса даже при почти нулевой высоте. При падении капля возбуждает круговую волну через `Pond.tap`. Одним вызовом рисуются до 24 капель, включая корону струи. Разрушение гребней и воздух внутри воды явно не решаются.

## Монастырь, ступа и деревья

Шесть материалов ниже созданы встроенным ImageGen и сохранены в WebP. Здесь приведены точные запросы для итоговых изображений. Предыдущие варианты `assets/hills.webp`, `assets/lake.webp`, `assets/garden.webp`, `assets/flags.webp`, `assets/rug.webp`, `assets/stone.webp` и файлы PNG в корне остаются вне сборки.

### assets/gompa.webp

```text
Use case: photorealistic-natural. A very wide horizontal 3:1 panoramic nature photograph cutout for a 3D landscape. True transparent alpha for everything behind the land and trees, including all sky. Single unbroken strip of real terrain across the ENTIRE bottom edge, cropped on bottom and both sides. Looking horizontally across a small ravine near a remote Sherpa Buddhist monastery in the hills of Nepal. At x=42 percent of the width, in the middle distance, is an instantly recognizable, exquisite old Nepal Himalayan gompa, one small complex about 28 percent of image width. Traditional Tengboche-inspired main assembly hall viewed three-quarter on with distinctive deep oxblood-red walls, warm ochre borders, rows of dark carved wooden windows, gilded copper double-tiered shallow pitched golden roofs with precise finials, whitewashed side wings of varying heights with deep red bands below eaves, one little white chorten beside the stone steps, a few lines of tiny prayer flags. The roofs and golden finials stand in clear silhouette against transparency, completely visible and below the top by a generous margin. A steep rocky green Himalayan forested bank rises from very low bottom LEFT into this monastery hill, continues as a dense forest of tall slender wild conifers up the RIGHT edge. At the very left edge make only the bottom 12% ground, all the rest transparent, so it reads like a headland rising up from the left. Some dark foliage in front at the base of the walls for depth, rough stone terraces. Soft clear natural late afternoon side lighting from LEFT, rich natural muted colors, deep photographic detail. Level camera, straight verticals, distant but extremely crisp like a large format travel photograph, no lens distortion. No distant landscape or mountains, no sky, no gradient or backdrop, no water, no plain floating miniature or diorama, no outline, no white halo, no writing or text, no people, no other houses. Entire background behind just this one forested ridge is transparent.
```

### assets/chorten.webp

```text
Use case: photorealistic-natural. A VERY WIDE 3:1 telephoto panoramic landscape photograph from Nepal, a forested hill with a small traditional beautiful whitewashed Himalayan Buddhist chorten stupa on a mossy stone plinth with gold finial, set amid small clusters of wild pink rhododendron flowers and prayer flags, rough stone steps among green thickets. Level camera looking across a narrow valley. A mix of tall tapering dark fir trees with finely defined sharp needles and branches, deciduous montane broadleaf forest, and flowering bushes. The foliage is lush, dense, opaque, detailed to the highest resolution. The trees form a continuous unbroken ascending green ridge. Interesting layered natural lighting, amber late afternoon rim light coming from camera right. Keep the stupa just left of centre at 47% of the width and almost half of the height of the frame. Make a sharp, rich, believable, heavily textured real grove, no blur. No mountains or distant landscape. COMPOSITION — the terrain rises dramatically from RIGHT TO LEFT. It is high at the left where dense, fully solid wooded hills and tall trees fill 80% of the height, descends gradually to the right past the stupa till it ends with shrubs and mossy rocks at the bottom right edge. Show the full silhouettes of all treetops against transparent empty sky. Do not crop off the top of any tree. A continuous wide horizontal strip of terrain covering and cut off by the ENTIRE bottom edge and both the left and right edges. The treeline should be irregular with an open area around the stupa. The rightmost 10% is mostly transparent apart from the low ground and bushes touching the bottom edge. Completely TRANSPARENT background wherever there would be sky above the tree line. Detailed natural cutout without any border. No sky, no vignette, no mist, no distant mountains, no other buildings, no people, no lake, no writing.
```

### assets/range.webp

```text
Use case: photorealistic-natural. Extremely wide 3:1 cinematic panoramic PHOTOGRAPH, a single unbroken distant Nepal Himalayan high alpine skyline seen from a low valley in the Annapurna region. Telephoto stitched level horizon. A long thin row of many distinct ultra-detailed jagged snow-covered Himalayan peaks lit by weak side light. The most magnificent high peaks are near the left third and right quarter, with distinct attractive shapes on each side. Pale glacial-blue snow shadows, very subtle warm ivory highlights on the peaks, atmospheric perspective, quiet silvery blue desaturated aerial haze. Long delicate ribbons of mist in the deep folds of the blue foothills. A chain of progressively darker indigo blue hills below with fine detail and a low forested ridge along the entire bottom edge. The ground must extend to touch both left and right edges and the full bottom edge. No foreground, no buildings, no water, no people. The top 30 percent of image must be TRANSPARENT SKY. Only the complete snow ridge and the hills beneath it, every summit fully visible against transparency, highest points stretch to about one third from the top edge. Photoreal weathered rock texture, no exaggerated contrast or saturation. Alpha cutout, transparent background above the peaks, no clouds in the transparent sky, no white stroke around edges, no vignette, no text.
```

### assets/spurs.webp

```text
Use case: photorealistic-natural. A wide HORIZONTAL 3:1 panoramic photography cutout. Two forested mountain ridges at the edge of a Himalayan lake in Nepal. Two asymmetrical spurs of densely wooded land extending in silhouette inwards from the far left and far right. Composition like a deep V: very high at the outer LEFT and RIGHT edges, gradually dipping towards the CENTRE. The central valley at x=50% of the picture must dip COMPLETELY DOWN to the very bottom edge there. Both slopes continue and are cropped at the left and right sides and the bottom edge. Only transparent empty background between and above their silhouettes. No visible water and no other scenery. View from across the valley, from about 400 metres away. Lots of intricately defined deep green forest of Himalayan conifers and some broadleaf trees, varied sizes, with isolated exposed ledges of rock at the bottom of the forest. The outlines against the transparency show fine irregular branches and individual tree crowns, a few taller trees. Uppermost tree tips no higher than 80 percent of the height from the bottom, entirely visible. A strip of atmospheric, quietly beautiful forested Nepalese foothill terrain, hills very solid, occasional soft afternoon sunlight on parts of the dark canopy. Neutral natural muted cool greens. True photographic realistic scale and detail, crisp sharp focus. Everything behind this solid vegetated strip should be transparent with clean alpha edges. No sky, no peaks, no distant hill, no buildings, no fields, no people, no flowers, no text. No water, no reflection, no outlines, no floating diorama.
```

### assets/bark.webp

```text
Use case: photorealistic-natural. Square 1:1 seamless tileable diffuse albedo texture photograph. Weathered dark bark of an old Himalayan broadleaf tree in a forest in Nepal. Perfectly flat high detail cross-polarized scan from a straight front orthographic viewpoint covering an area about 65 cm x 65 cm of real tree bark. Rich subtly mottled charcoal and chocolate grey-brown colors, naturally irregular lengthwise VERTICAL weathered fine fissures and branching narrow cracks with a scatter of pale grey-green lichen and delicate tufts of olive moss in some crevices. Some quiet areas and rich fine texture for light to rake across. Completely even diffuse overcast light, fine dimensional relief, deep focus, no perspective, seamless game environment material. No ambient gradients, no border, no distractions, no major scars, no big knots, no leaves, no branches, no labels. Fill frame with one repeated surface, tiles seamlessly in both axes.
```

### assets/ficus.webp

```text
Use case: photorealistic-natural. A single isolated photograph on a fully TRANSPARENT background for a three dimensional botanical rendering. Square 1:1 image of ONE fresh fine, irregular sprig of a sacred fig tree in Nepal with a loose dense mass of about 28 overlapping deep olive and fresh fern-green natural heart-shaped leaves, truly delicate thin tips, fine branching vein detail. A main narrow woody brown stem coming in exactly at BOTTOM CENTRE and growing UP, branching into multiple thin twigs as an asymmetrical rounded spray with many leaves across almost the whole width, many different orientations in 3 dimensions, some of the leaves are edge-on, some lighter, some darker, little gaps of transparency between the irregular groupings of leaves. A small new bronze leaf or two at the tips. It is one natural branch of a mature tree photographed precisely against the bright light of a clear morning, realistic tonal variety of slightly translucent leaves. Natural unstyled foliage from a Himalayan forest. Full sprig fits tightly in the square, no cut off leaves, short stem base centered at the bottom edge. Very finely detailed photoreal cutout with true transparency between the leaves and through all gaps. No shadow on the background, no ground, no sky, no flowers, no fruit, no water, no ornamental frame, no type, no white halo.
```

## Предыдущие материалы веранды

### assets/cedar.webp

```text
Use case: photorealistic-natural. A professional PBR albedo scan filling the frame of a single incredibly broad section of antique Himalayan cedar, 1.5:1 horizontal landscape aspect. Diffuse, cross-polarized overhead photograph, camera 90 degrees straight down. Smooth hand-planed aged timber from a sheltered veranda at a Nepalese mountain monastery, fine close straight left-to-right horizontal parallel fibres flowing around occasional tiny knots, subtle adze marks, very fine hairline cracks, dark flecks, tiny traces of wear and old wax. Real old dense mountain wood. Beautiful quiet weathered medium smoked tea brown, ashy faded brown with warm muted tobacco tones, low saturation, no orange, no glossy speculars or white sheen. Seamless horizontally tileable, ultra realistic crisp micrograin and varied grain density across the board. NO planks or seams or joins or visible board boundaries (the renderer will cut the surface), no end grain, no nails, no decorations, no border. Uniform soft shadowless flat lighting all the way to the edges, no perspective, no background or objects or text, only the full bleed natural subtly figured surface of the wood.
```

### assets/khaden.webp

```text
Use case: photorealistic-natural. Exact orthographic top-down scan of one old, unusually fine and quiet Tibetan khaden wool sitting mat from a mountain hermitage in Nepal. The entire RECTANGULAR landscape 3:2 picture IS the carpet, perfectly parallel undistorted edges, no perspective, head-on. Binding exactly at the four edges of the picture, no floor, no margin or fringe beyond the carpet. Subtle worn hand knotted short dense fuzzy wool fibres, uneven thread, a soft abraded patina. About 80 percent of the carpet is absolutely PLAIN muted smoky earthy dark clay-brown faded madder, taupe shot with dusky aubergine, very desaturated, quiet and warm, with irregular fine heathered abrash from the natural dye. No central motif. One graceful narrow subtle border along all four edges, small traditional Tibetan angular stepped cloud and endless knot motifs hand woven in muted indigo charcoal and faded oatmeal flax with a little tarnished dark ochre, an exquisite quiet little stripe either side. Border only about 7% of width. Antique subdued natural vegetable dye palette, avoid bright reds or pinks, no saturated colour, no bright gold. Extremely tactile believable close-up wool yarn texture. Even diffuse softbox lighting shadowless albedo texture for 3D, no gradients or vignette. No text, no figures, no other objects. Horizontal full bleed.
```

### assets/hills.webp

```text
Use case: photorealistic-natural. Very wide aspect ratio 3:1 panoramic photograph. A quiet rural Himalayan lakeshore in the middle hills of Nepal with majestic, very natural, slender fully visible Himalayan cedar trees, viewed from a mountain veranda at eye level looking SIDEWAYS towards a forested hillside. Do NOT show the veranda. This is a game environment cylindrical panorama for a detailed musical instrument. IMPORTANT COMPOSITION, exact coordinates: The outside 17% of the image AT BOTH LEFT AND RIGHT has only wild green woodland with varied upright slender needle trees, leafy wild vegetation, gray boulders and shrubs, no buildings. The tops of the trees at the far left and right are BELOW the top 15% of the image so that a clean strip of sky extends across the entire top. About one quarter of the way from the LEFT of the image centered at x=26% and y=51%, among the trees is one prominent but modest whitewashed stone traditional Nepali Gurung house with dark old wood windows, eaves and a slate roof, a narrow footpath with mossy stone garden walls and shrubs in front. House width is only 8% of whole image width. A few similar smaller houses further away behind. At x=74% to 87%, one elegant group of fully visible dark Himalayan cedars with delicately branching tops and vertical trunks. In the middle and seen through gaps in the trees is a grand view of layered misty alpine foothills with a few hazy white Annapurna snow peaks above. Low on far right a few wild small red rhododendrons among the lush plants. The bottom edge is all natural green undergrowth and ground. Clear, hazy, pale sky in the top quarter. Soft slanting afternoon light from the left filtered through thin cloud. Gentle warm accents on the upper boughs, soft cool woodland shadows at ground level. Restrained balanced and muted natural colors, quiet authentic detailed documentary landscape photography, crisp deep focus. No artificial symmetry, no distortion, level horizon, straight verticals, no roads, wires, people, animals, signs, flags, text or frame. Full bleed 3:1 wide landscape.
```

## Терраса и свет

### assets/prayer.webp

Исходное изображение — `assets/flags.webp`.

```text
Use case: precise-object-edit. Game texture atlas for five small Himalayan prayer flags. Edit target is the supplied flat reference. Keep this exact 3:1 composition, same five equal rectangles side-by-side, filling the whole canvas, exactly touching at 20%, 40%, 60%, 80%, with these same faded woven cotton pigments blue, ivory, red, green, yellow, and delicate dark woodcut double line borders. Preserve the existing classic wind horse carrying a jewel on the IVORY second panel. Change ONLY the central woodblock ornament on each of the other four flags. From left to right show: a finely detailed celestial dragon on the blue, original lungta horse on ivory, a blossoming elegant lotus on the red, a leaping snow lion on green and an ornate endless knot on the yellow. Large recognizable shapes, finely hatched detailed vintage dark ink, crisp silhouettes and beautiful light weathering, subtle repeating tiny diamonds and cloud motifs. No letters, words, pseudo-text or writing, no strings, no folds, no gaps, no margin, no perspective, no extra objects. Diffuse flat albedo, authentic handmade textile photograph. Ultra wide 3:1 aspect ratio.
```

### assets/rug.webp

```text
Use case: photorealistic-natural. One seamless full-bleed square PBR albedo photograph of the entire surface of an understated aged Tibetan handwoven yak wool meditation rug, laid flat, shot perpendicularly from directly overhead, no perspective. The very quiet central field is mostly SOLID, softly variegated dark warm aubergine-maroon, ancient wine-brown and soft oxblood red wool with fine visible irregular yarn strands, richly tactile worn low pile and subtle subtle horizontal abrash. The only decoration is a beautiful narrow border running along all four edges of the image occupying the outermost 10 percent: a traditional intricate fine Himalayan meander of interlocking hooked geometric motifs in subdued antique gold, madder, warm flax beige and midnight indigo, between fine parallel pinstripes, handknotted into the wool. The inner 80 percent is completely plain! No medallion. Very high resolution photoreal textile, 2048x2048, even diffuse lighting. Frame filled edge to edge by this rug, crop just inside the hem. No surrounding surface, no tassels or fringe, no shadows, no highlights, no vignette, no other objects, no text.
```

### assets/stone.webp

```text
Use case: photorealistic-natural. Square seamless albedo texture for a real time 3D environment. Directly overhead photograph looking perfectly vertically straight down at a square section of an old stone terrace floor at a Himalayan monastery. Large broad and roughly rectangular irregular hand-hewn slabs of weathered Himalayan schist, staggered rows of natural paving with thin dark irregular joints. Only 3-4 large subtly different stones across the whole image. Tactile thin flaky edges, traces of sand, tiny moss in a few crevices and pale lichen, fine surface detail. Soft varied slate grey with hints of earth, taupe and muted sage, realistic rugged Himalayan stone, quiet, natural, organic, sun worn. Perfectly diffuse ambient illumination without bright highlights, cast shadows or gradients. Fill the entire frame from edge to edge with this surface. No scenery, perspective, objects, people, path, plants sticking out, no text. Orthographic square 1:1 material scan.
```

### assets/noon.webp

Исходное изображение — `assets/himalaya.webp`.

```text
Use case: lighting-weather. Exact same landscape photograph, relit for sunny midmorning in Nepal. Edit target is this 3:1 nocturnal panorama. Keep the entire composition and camera, all mountain silhouettes and the lake horizon pixel aligned. Change only lighting, sky, weather and time. Bright, clear, fresh daylight. The moon and all moonlight and lights in the village are gone. Sky is now a rich clear alpine blue with a handful of wispy high white clouds. Snow caps are brilliant white in the sunshine, natural craggy detail, the more distant layers are pale blue in light haze, closer ridges are covered in wooded green pine forests. The still lake is a rich natural deep turquoise with gentle ripples and dappled light. Serene, true to life, high-end travel photography, fine details, natural colors, no heavy postprocessing. No people or foreground objects or lettering. Keep EXACT 3:1 panoramic aspect ratio and framing.
```

### assets/alpenglow.webp

Исходное изображение — `assets/himalaya.webp`.

```text
Use case: lighting-weather. Keep pixel-accurate framing of this entire 3:1 panorama of the Nepalese Himalayan mountains reflected in the water of Phewa lake. A golden hour relight. Change the moon into a small bright warm low sun emerging through a thin band of soft misty clouds above the dark hills. Replace nighttime with lyrical sunrise lighting. Soft rose, pale ivory and apricot light hitting the snow caps, graduating through sky blue at the top of frame. Bright golden reflection rippling on still water. Deep blue and mauve forested foothills in dawn haze. Gentle feathery morning clouds. Warm natural photography with incredibly fine realistic detail, soft and meditative, no lens flare. No added figures or objects, no boats, no lettering. Keep every silhouette and shoreline in the reference position. Wide 3:1.
```

### assets/clear.webp

Исходное изображение — `assets/annapurna.webp`.

```text
Use case: lighting-weather. Edit target is this exact 3:1 wide panoramic photograph of the Annapurna mountain range from a hillside village with stupa. Change only time of day and illumination, perfectly align the silhouettes and details and framing. Turn golden sunrise into clear fresh daylight in the late morning. A luminous azure blue sky with a few wisps of feathery white cloud above the peaks; crisp white snow in sunlight, detailed mountain ridges, pale atmospheric haze in the blue distance, fresh spring greens in the valley, intimate soft light on the stupa, stone steps and distant village, soft pink rhododendron flowers, true to life. No sun in the frame. Ultra-real natural daylight photography, sharp details, natural colors and lighting. No people, no added objects, no text, exact same 3:1 panorama.
```

### assets/moonlit.webp

Исходное изображение — `assets/annapurna.webp`.

```text
Use case: lighting-weather. Edit target is the supplied photograph of a valley in Nepal. Create a moonlit version of this EXACT Himalayan valley. Match the entire scene pixel for pixel, preserve the shapes, mountains, composition, stupa, village and forests. Change only sky and lighting. Blue nocturne, quiet midnight high in the mountains. Deep indigo night sky with sparse tiny pinpricks of stars, a small luminous full moon high left of center above the mountains, silvery highlights illuminating the snowy peaks, soft blue haze in the valley, warmly glowing tiny amber lights shining in some village windows including near the stupa. No daylight, no sun. High resolution, beautiful natural detail and depth, subtle atmospheric perspective. No added people, no letters, no graphic elements, no frames, no new foreground objects. Exact original 3:1 aspect ratio.
```

## Гималаи

### assets/himalaya.webp

Photorealistic natural, beautiful exceptionally wide panoramic environment texture. THREE TO ONE aspect ratio wide landscape photograph at the blue hour on a quiet lake in the Nepalese Himalayas, inspired by Phewa lake in Pokhara. Spectacular snowcapped Annapurna massif with the iconic twin fishtail profile of Machhapuchhre, seen towering through very fine blue high-altitude mist, layered dark slate foothills, snowy ridges illuminated by cool moonlight, very tactile and real. A tranquil sapphire night sky with wispy streaks of silver cirrus and faint sparse stars. One small sharp warm ivory full moon, diameter 4% of image HEIGHT, at 38% from the left edge and 46% from the top, low in a gap left of the central mountain peaks, reflected as shimmering broken silver light in the dark water below. Place the most spectacular distinctive peak at 55% width and about 29% from the top. The entire bottom 34 percent of the image is still indigo lake with delicate horizontal ripples. On the far shore at 62% width and 63% from top a very small mountain village with a few warmly glowing amber windows in the haze reflected in the water. Dark cedar silhouettes at very far left and far right. Mood of sacred stillness. Natural subdued hues, excellent shadow detail, nuanced gradations and fine film grain, not oversaturated. Looking level across the water. No boats, no humans, no nearby ground, no foreground objects, no flags, no terrace, no text or watermark. Extra wide 3:1 panoramic photograph filling the entire image.

### assets/annapurna.webp

Extra-wide 3:1 panoramic landscape photograph of Nepal's Annapurna Himalayan mountains, from high on the hillside above a traditional Gurung mountain village in Nepal. A golden misty sunrise, soft pure morning sky, warm rays from the left kissing the magnificent glowing snow-capped Himalaya. Realistic mountain photography at golden hour. Dramatic Himalayan snow peaks situated at 35-55% width and starting at 27% height below the sky. Mid-ground layers of forested mountains with wafts of peach mist in valleys. On the right third of the panorama on a green terraced hillside an authentic small white hilltop stupa with a gilded tower and a few small warmly lit ochre and terracotta monastery buildings, centered at 62% from the left and at 61% height from the top. Bottom 32% is a steep nearby grass covered hillside descending away over misty valley with terraced fields, lush foliage and rhododendrons. Tree branches framing distant edges, wide calm view down into valley. Very natural color and light, nuanced shadow detail, warm sunlit rocks and cold blue shadows, real depth and extraordinary photographic detail. A peaceful Nepali mountain morning. No close foreground objects or foreground deck or rails, no prayer flags over the sky as they will be added in front separately. No people, no text, no frame, no watermark. Full bleed realistic natural 3 to 1 aspect panorama for use as a panoramic environment texture.

### assets/bronze-silk.webp

A single 2:1 horizontal PBR material texture atlas, two perfectly square photographic texture tiles butt joined vertically at exactly 50% width. The LEFT half is entirely warm brushed and hand-hammered bronze metal, patinated antique Tibetan bell bronze seen very close. About 13-15 small irregular overlapping shallow hammer facets across the left square, fine horizontal polishing scratches, slight irregular patina, tarnished darker golden brown and rubbed lighter honey gold, natural varied mottling, subtle fine scuffs and microscopic pits. The RIGHT half is entirely a macro photograph of woven deep oxblood red and muted old gold silk brocade cushion fabric, repeating small antique Tibetan lozenge motifs and a continuous fine gold geometric lattice about 7 diamonds across, individual woven threads and slight fuzz, tactile dense fabric. Both are flat, directly overhead, evenly lit diffuse orthographic scanned surfaces filling their squares edge to edge, sharp, designed for seamless repeat. One perfectly straight central join. No borders, no shadows or light gradient, no outer edges, no folds, no objects, no text, no graphic overlays, no frame, no writing, no watermarks.

### assets/flags.webp

A single photorealistic textile texture atlas for 3D rendering, 3 to 1 extra-wide landscape aspect. FIVE equal straight rectangular vertical strips of weathered traditional Nepalese cotton prayer flag fabric side by side with NO gaps, filling entire image edge to edge, all five panels equal width. Exact colors left to right faded indigo BLUE, natural off WHITE, faded vermilion RED, pine GREEN, deep saffron YELLOW. Each panel has one subtle old, faded dark woodblock line illustration of a Tibetan wind horse at its center, with tiny geometric repetitive block printed ornaments, thin dark border around each motif, worn fibers, gentle crinkles. No lettering or readable text. Front-facing perpendicular flat albedo color scan with even diffuse illumination, natural fine sharp woven thread texture with some rubbed-off print. Do not show sky, landscape, string, background, space, gaps or edges around the cloth. No large wrinkles, shadows, perspective, borders around the photo, words or watermarks.

## Первые панорамы и дерево

### assets/lake.webp

Use case: photorealistic-natural, full bleed wide landscape panoramic environment for a high-end, realistic musical instrument. A cinematic photograph with exquisite gradations and atmospheric depth of a silent alpine lake by moonlight in a remote Japanese mountain valley. 2.5:1 extra WIDE ASPECT RATIO, panoramic composition. The cold silvery warm white full moon at 29 percent from LEFT, 33 percent from top, diameter about 6% of picture height, subtle soft glow through wisps of gauzy clouds. Moonlight path of liquid silver reflections across the lake below the moon. A handful of stars in a deep midnight prussian blue and ultramarine sky. Beautiful layered silhouettes of pine-covered dark mountains slope gently towards the center, streaks of mist drifting amongst the receding layers. A few tiny warmly lit windows of a single exquisite secluded wooden Japanese mountain ryokan, very distant and low on the RIGHT shore at 79 percent x, amongst black pine trees, with faint gold reflections. The distant shore crosses the image at about 60 percent down from top. Bottom 40 percent is nothing but quiet open inky lake water with subtle rippling wavelets on it, almost black at bottom. In the extreme left edge and top right corner beautiful sparse pine boughs hanging over the water in silhouette create a natural asymmetrical frame. Calm, sophisticated, minimal, wide, crisp near textures and believable atmospheric perspective. Cinematic film still shot on location. Retain detail in shadows, luminous blue mist behind mountain silhouettes. NO deck, NO indoor objects, NO foreground land, NO musical instrument, NO artificial lights other than the tiny distant warm windows, no boats, no people, no typography, no text, no illustration, no logos.

### assets/garden.webp

Use case: photorealistic-natural. Extremely wide 2.5:1 cinema panorama for a realistic 3D environment backdrop. A photograph from inside a traditional minimalist Japanese instrument maker's workshop looking out of a wide open wooden sliding window into a tranquil Japanese mountain garden in early autumn. Low morning sunlight streams through the window from upper left through fine gold and green Japanese maple branches. Out of focus garden, distant layers of misty cedar forests receding into a warm honey glow. Dark silhouette of aged wooden window posts only at the edges framing the image, soft warm soji glow at the far right. A calm unfocused little stone garden lantern and some rounded mossy rocks to the right, serene air, beautifully restrained. Lower quarter a broad dark shadowed sill. Luminous rich colors, beautiful light play, premium tactile analog photography with moderate shallow depth of field, everything softly in the background behind a main subject that will be added later. Symmetry broken by foliage. No table, no dishes, no bowl, no people, no utensils, no tools, no foreground objects, no text, no signs. Full bleed.

### assets/walnut.webp

Full bleed seamless photographic game material texture, 3:2 landscape. Real, richly detailed antique dark French walnut hardwood slab from a very old Japanese meditation hall. Grain runs horizontally from left to right. Perfect straight down overhead orthographic even diffuse light albedo scan. The area covered is 90 centimeters by 60 centimeters. Pronounced varied golden oak brown medium to dark grain with a few organic swirls, darker flowing streaks in the long dark brown fibers, small natural imperfections, nicks and a few scratches on a well-used very tactile satin surface. Exquisite natural wood micro detail across the area. Flat texture, one continuous piece of wood, uniform lighting, rich detail, no planks or seams, no edge, no shading, no cast shadow, no vignette, no objects, no text.

## Первая версия

### bronze.png

Создано встроенным инструментом imagegen по запросу

A square hyperreal studio macro photograph perfectly perpendicular overhead top view of ONE magnificent circular antique hand hammered singing bowl of heavy golden bronze, large in frame. 100% perfectly round, centered, exactly overhead. Isolated against pure uniform pitch black #000 background, with narrow 5 percent black margin around rim, no shadow outside bowl. A thick bright hand-polished gold rolled lip around the circular rim. Inside you see the full inner walls and bottom of the singing bowl, broad concentric lathe grooves and individual artisanal dimpled hammer marks gleaming in rich glints of burnished gold and darker honey umber patina, an understated intricate geometric eight-petal engraved mandala rosette about 23 percent of bowl diameter in center bottom surrounded by delicate incised concentric circular lines. A single broad warm studio light from upper left, dramatic highlights, very rich contrast, real heavy aged metal. Beautiful, tactile, photographic detail. No lettering or writing of any kind, no mallet or other objects. No hands, no stand, no fabric.

### dusk.png

Встроенный инструмент imagegen. Запрос

An elegant, meditative, widescreen Japanese nocturne painted in hand applied deep indigo sumi ink and subtle antique gold, full bleed 16:9 wallpaper. Atmospheric mountain landscape at night, misty still lake with thin broken horizontal moonlight reflections in muted brushed gold and soft silver blue in lower quarter. On the far left and far right sides only, a few exquisite silhouetted Japanese pine branches, delicate needles rendered in calligraphic ink, descending layered hazy indigo mountain ridges receding in layers into a misty muted slate blue horizon near two-thirds of the way down. The center half of the image is nearly empty and softly dark, just deep air. A small warm golden full moon with subtle halo far to the upper LEFT at 18 percent from left and 33 percent down. Tiny faint flecks of gilding on the lake. Top 20% deep midnight navy sky, bottom 12% dark ink. Quiet, luxurious restraint, antiquarian print on fine-grain washi paper, dark overall. A backdrop for a musical instrument. NO typography, seals, text, symbols, architecture, birds, people, no bowl, no instrument, no border.

### copper.png

Встроенный инструмент imagegen, исходное изображение bronze.png. Запрос

Edit the reference singing bowl. Preserve the perfectly centered round overhead bowl shape, scale and framing EXACTLY, the full outer rim occupying 97% of the image diameter against pure black, and same lighting direction and tactile hammered metal. Change the golden material into rich burnished warm rose copper, softly polished, gleaming pale pink-peach copper highlights, cinnamon and dark old brown patina. REPLACE the entire central flower with an elegantly engraved traditional Japanese design of TWO KOI FISH chasing one another in a circular composition, curved bodies and finely detailed flowing tails and scales. Deeply incised dark lines filled with dark patina. Ensure the two fish engraving is bold and readable and takes up the center 36% of the bowl diameter. Fine incised concentric line border. No flowers, no text, no other objects, beautiful real product photography, square image.

### silver.png

Встроенный инструмент imagegen, исходное изображение bronze.png. Запрос

Edit this single reference singing bowl. Preserve EXACTLY the same shape, PERFECTLY ROUND, overhead centering and framing, the full outer rim of the bowl occupying 97% of the image diameter against pure black, same lighting and rich hammered metal texture. Change the metal to burnished antique SILVER with champagne-white highlights, subtle hints of warm gold in the reflections and darker oxidized slate patina in the shadows. At bottom center REPLACE the entire engraved flower with exquisite engraving of a single Japanese crane in flight, soaring with wings widely spread in a circular medallion surrounded by a few traditional curved wisps of clouds. Bold and clear graceful crane bird, highly readable patinated dark engraved lines, finely detailed sculpted feathers, taking up the center 36 percent of bowl diameter. No flowers, no text or letters. A restrained elegant masterpiece. Square studio photograph.

### lotus.png

Прежняя версия. Встроенный инструмент imagegen, исходное изображение copper.png. Запрос

A localized edit to the attached overhead photograph of a hammered copper singing bowl. Preserve the existing square photo, exact 97 percent rim diameter and placement, black corners, rich rose copper material, lighting, texture and perspective unchanged. Remove the two fish and all figurative art completely, restore the warm hammered patina underneath. In their place, centered precisely on the bottom, engrave a SMALL understated classical twelve-petalled lotus rosette, exactly radial symmetry seen directly from above. Simple, graceful pointed double-lined petals of equal length radiating from a tiny circle of stamens. Delicate dark incised copper outlines only. Surround it with two hairline lathe rings. Keep this ornament around 26% of the entire bowl diameter. Very restrained elegant authentic metalwork, quiet and traditional. No additional ornament, no figures, no animals, no lettering, no text. Keep the bowl entirely visible as in the reference.

### knot.png

Прежняя версия. Встроенный инструмент imagegen, исходное изображение silver.png. Запрос

Perform a strictly localized edit of this top-down square photograph of an antique silver singing bowl. Perfectly preserve framing, black corners, centered rim diameter of 97 percent of image width, overhead perspective, ivory-silver hammered metallic texture and light. Erase the entire crane bird, clouds and all old etching; leave the bottom in the same burnished silver patina as its surrounds. Instead engrave a small classical Tibetan endless knot, a perfectly symmetric traditional continuous interlaced ribbon pattern of clean rectangular loops rotated by 45 degrees, diamond-shaped overall. Thin dark incised contours with the silver showing through the ribbon, not heavy. Enclose it in two fine concentric lathe rings. The knot should only be about 23% of the bowl diameter, a restrained exquisite traditional engraved detail. NO figurative art, no animals, no flowers, no type or text. Keep the whole vessel visible. 


### wheel.png

Встроенный инструмент imagegen. Изменена lotus.png с образцом размера bronze.png.

Image 1 (rose copper bowl) is the target, Image 2 (yellow bronze bowl) is ONLY a size guide for the center engraving. Edit image 1 in place. Keep the overhead copper bowl identical in shape, scale, position, warm copper color, light, rim and black corners. Do not crop. Replace its flower and enclosing tiny rings with a LARGE classic Tibetan eight-spoked Dharma wheel incised in copper. A distinct wheel with 8 strong straight radial spokes reaching from a small circular central hub, crossing one thick round outer wheel rim and protruding beyond as short ornate traditional capped handles. Open spaces between straight spokes. NO petals or floral forms whatsoever. Fine dark engraved outlines in the same patinated metal, very legible, flat subtly incised craftsmanship. Match the flower size of the SECOND image: the wheel including handles should span 30 percent of the entire image width, roughly 370 pixels across a 1254px image, centered on (627,627). Surround this with two delicate engraved concentric lathe rings spanning 37 percent of the image width. No additional engravings, no lettering. Photorealistic square image.

### large-knot.png

Встроенный инструмент imagegen. Изменена knot.png с образцом размера bronze.png.

Image 1 is the target silver bowl, image 2 is only a reference for the desired engraving size. Edit the FIRST photo of the antique silver singing bowl. Preserve the whole bowl exactly as-is, including the outer rim position, hammered texture, silver metal, lighting, black margins and overhead framing. The ONLY change is to make the central engraved traditional Tibetan endless knot MUCH LARGER. Keep its same interlaced angular rectangular ribbon style with fine patinated contours and dark incisions, but its overall shape should be as wide as it is tall. The knot itself should be approximately 32% of the entire image width from tip to tip, a bit bigger than the central flower in the second image. It should nearly fill a pair of delicate concentric incised lathe rings which are 39% of the entire image width. On a 1254px wide image, center on (627,627) and make the knot itself 400px high and 400px wide, and lathe rings 490px wide. No other embellishment, no text, no flowers. Square, photorealistic.


### moon.png

Для второй чаши. Встроенный инструмент imagegen, исходная фотография wheel.png. Запрос

Make a precise local edit to the supplied overhead photograph of a round copper singing bowl. Replace ONLY the central wheel engraving. Completely remove the wheel including all spokes and handles. Retain the same fine double incised circular framing lines surrounding the motif, together with the exact scale, center and position of this medallion. Inside this circle engrave a beautiful antique celestial motif, an elegantly tilted crescent moon cradling one slender four-pointed luminous star and three tiny specks of starlight. The crescent sweeps along the bottom left of the circle, cusps facing upper right, with the gleaming diamond-shaped north star nestled in the hollow. Thin dark outline, an inner contour echoing the arc, a delicate dotted line along the inner edge of the crescent, fine hatch marks engraved in copper, extremely simple and legible silhouette. Fill about 84% of the inner diameter vertically. Refined, restrained classic celestial etching. A small piece of traditional metalcraft. No five pointed star, no face, no text or writing, no flowers or wheel, no other designs. Keep the existing warm burnished rose copper color, texture, lighting, dimpled hammer marks, exactly overhead centered circular bowl framing and diameter, square format with narrow black margins and the entire rim visible. Photorealistic.

### waves.png

Орнамент второй чаши. Создан встроенным инструментом imagegen из moon.png. Запрос

Edit only the center engraving inside the innermost double circle on this copper singing bowl photo. Remove the entire moon, star, and dots. Replace them with a traditional classical running-wave border engraved in a circle. This ornament is a circular band of a dozen identical elegant curling ocean waves chasing each other around the circumference in a single unbroken rhythm, like the classic Greek running wave, fine dark curved incisions with bright bevels on burnished copper. Keep each curl clear and simple enough to read in a small image. Leave the center disk completely plain polished copper with natural fine concentric lathe marks, no central icon at all. The open area is half the ornament diameter. The wave band should span 410 pixels across at the outer diameter, just inside the existing double incised circle. Understated, beautifully executed artisan metalwork. NO figures, emblems, flowers, religious motifs, characters, writing or symbols. Keep the rest of the square photograph exactly as provided, the same material, same lighting, same hammered sides, the centered exact top-down perfectly round bowl, complete uncut rim with same narrow black margin, 1:1 image.

### rings.png

Тонкая чеканка второй чаши. Встроенный инструмент imagegen, исходное изображение waves.png. Запрос

A subtle, highly localized restoration of this reference overhead photograph of a copper singing bowl. Replace ONLY the ornamental waves at the center base of the bowl with the restrained traditional lathe-turned finishing of an old artisan copper vessel. Fully remove every curling wave and its relief. At the same center (approximately x625 y595), make a narrow, perfectly circular border composed of two fine incised concentric grooves, then one row of very small evenly spaced recessed round punch dots, then another pair of fine incised concentric grooves. The band is about 410 pixels in outer diameter on a 1254px image, and only 35 px thick. Dots are tiny subtle dimples in the SAME copper material, dark recesses with glinting edges, understated, no raised beads. Within these concentric circles, leave the copper bare, smooth and burnished with beautiful natural variation in patina and near-invisible circular lathe marks catching the light. Unadorned traditional metalwork. No other decorative motifs, no central symbols, no moon, no flowers, lettering, animals or waves. Preserve the warm natural aged copper color, hand-hammered texture, highlights, shape and framing of the original vessel precisely. Photoreal, orthographic overhead, perfect circle, full rim, black corners, same square framing.
