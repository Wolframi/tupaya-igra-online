# Тупая игра

Онлайн-настолка для 2–6 игроков. Каждый игрок выбирает пластилинового монстрика. Выигрывает тот, чья фишка первой добралась до финиша. Остальные посетители могут смотреть партию.

## Запуск на Windows

Нужен Node.js 18 или новее. Запустите `start-game.cmd` или выполните команды в папке проекта:

```powershell
npm.cmd ci
npm.cmd start
```

Откройте [http://localhost:5000](http://localhost:5000). На каждом устройстве откройте один и тот же адрес сервера. В локальной сети подойдёт IP-адрес этого компьютера с портом 5000.

## Игра через CloudPub

Для игры через интернет запустите сервер на порте 5000 и включите его публикацию в CloudPub. Если публикация уже сохранена в аккаунте, запустите агент командой `clo run`. Для новой публикации используйте `start-cloudpub.cmd` с установленной и авторизованной утилитой `clo.exe`. Оба игрока открывают один адрес HTTPS, который показывает CloudPub.

## Правила

На поле 10×10 ровно 100 игровых клеток, от старта на клетке 0 до финиша на клетке 99.

- Первый бросок новой партии происходит автоматически после короткого отсчёта. В следующие ходы нажимайте на кубик на поле или оттягивайте и отпускайте его. Ведро можно использовать в свой ход до броска.
- В начале партии сервер перемешивает сюрпризы внутри каждого ряда и выбирает 20 случайных клеток, на которых при остановке выпадает предмет вместо сюрприза. Старт и финиш сохраняют свои эффекты.
- После броска фишка открывает сюрприз на клетке, где завершает ход. Если этот сюрприз переместил фишку ещё раз, новая клетка второй сюрприз не запускает.
- На четыре следующих броска кубик может стать гигантом, крошкой, попрыгуном, быстрым, мягким, удачливым или удваивать шаг. Кубик-гигант тяжелее и блокирует каждую клетку, на которую заметно заходит. Мягкий кубик не сбивает фишки и не мешает им пройти, а кубик-везунчик выбрасывает только 4, 5 или 6.
- Сюрприз «Ещё бросок!» оставляет ход у того же игрока. Если он открывает такой сюрприз дополнительным броском, включается кубик-удвоитель.
- При броске фишка проходит клетки по очереди. Сюрпризы могут перемещать её вдоль маршрута или сразу на клетку в соседнем ряду по тому же столбцу. В карточке «Итог хода» и в истории указаны бросок, итоговая клетка и последствия сюрприза.
- Кубик иногда падает на фишку любого игрока или останавливается на случайной клетке на пути. Если выпало 6, а кубик занял шестую клетку, фишка проходит пять и останавливается перед кубиком.
- Если кубик придавил бросающего, его фишка остаётся на месте. Каждый придавленный соперник пропускает свой следующий ход. Если все соперники пропускают ход, очередь возвращается к бросившему.
- Сплющенная фишка собирается обратно после следующего хода соперника или раньше, если ей предстоит двигаться или бросать. Сюрприз для соперника затрагивает следующего игрока по порядку. Даже при обмене местами фишки проходят маршрут по клеткам.
- Первый, кто доберётся до финиша, выигрывает. Переворот маршрута меняет старт и финиш местами, а броски ведут в обратную сторону. Маршрут может перевернуться дважды за партию, с паузой в 12 бросков. Если переворот пока недоступен или на новом финише уже стоит фишка, срабатывает турбокубик.

Поле `cell` в списке `SURPRISES` файла `board-rules.js` задаёт ряд сюрприза. При перемешивании сервер выбирает для него свободную клетку этого ряда.

## Предметы

Инвентарь в начале партии пуст. При каждой обычной остановке на клетке с предметом сервер выбирает один из пяти предметов с равной вероятностью. Нажмите на предмет под полем в свой ход до броска, чтобы потратить его. Повторные активации складываются.

- **Ведро с водой** оставляет лужу на текущей клетке. Она действует на других игроков, которые проходят через неё.
- **Автопилот** вызывает такси на всех следующих ходах владельца. Машина въезжает из-за края поля, забирает фишку, везёт её на число выпавших клеток и уезжает через противоположный край. Такси проезжает лужи, кубик и временные пробелы. После высадки клетка назначения раскрывается как обычно.
- **Телевизор** добавляет экран над полем и до конца партии показывает анимированный повтор предыдущего хода. На основном поле при этом идёт текущий ход.
- **Строительный кран** позволяет выбрать клетку. С каждым завершённым ходом дом растёт и через четыре хода закрывает часть соседних клеток и фигурок. Эффект визуальный, ходить можно как обычно.
- **НЛО** патрулирует поле. Если фигурка проходит через подсвеченную клетку или останавливается на ней, тарелка может унести фигурку, один из её предметов или фигурку вместе с клеткой. Фигурка скрывается внутри тарелки, пропускает ход и высаживается на случайной клетке минимум в четырёх шагах от места захвата и по маршруту, и по сетке. Старт и финиш исключены из высадки. Пропавшая клетка временно перекрывает путь, а предмет возвращается после следующего хода владельца.

## Игроки и обновление страницы

Введите имя, выберите одного из шести персонажей и нажмите «Войти в комнату». Каждый участник нажимает «Подтвердить готовность». Как только готовы все и в комнате не меньше двух игроков, партия начинается автоматически. Одного персонажа могут выбрать несколько человек.

После закрытия или обновления страницы место освобождается, а фигурка исчезает с поля. Если в партии осталось меньше двух игроков, комната возвращается к подготовке. Кнопка «Начать заново» тоже возвращает участников к подготовке с теми же именами и персонажами. После обновления страницы нужно снова ввести имя. Тема сохраняется в браузере.

## Темы

Светлая тема использует песочную палитру, тёмная — коричневую. Обе берут цвета из игрового поля. Терракотовое поле сохранено под `data-theme="terracotta"` в `public/styles.css`. Чтобы вернуть его в меню, добавьте `terracotta` в список тем в `public/theme.js` и кнопку `.theme-option` с `data-theme-value="terracotta"` в `#theme` в `public/index.html`.

Новые изображения созданы встроенным ImageGen и сохранены в `public/` в формате WebP.

| Изображения | Запросы к ImageGen |
| --- | --- |
| `clay-page-sand.webp`, `clay-page-cocoa.webp` | Снимки сверху раскатанного матового пластилина во весь кадр. Светлый песочный пласт с отпечатками пальцев и тёмный коричневый пласт цвета какао с неглубокими складками. |
| `clay-button-teal.webp`, `clay-button-honey.webp` | Пустые широкие полоски матового пластилина с неровными скруглёнными краями и лёгким рельефом. Тёмная сине-зелёная и медовая версии с прозрачным фоном. |
| `clay-surface.webp` | Нейтральная серая фактура размятого пластилина с мелкими вмятинами и равномерным освещением для карточек и полей. |
| `clay-character-background.webp` | Generate a square, full-bleed overhead macro photograph of a single slab of real hand-kneaded matte plasticine. This is the background texture for a small character-selection tile in a claymation board game. Use a light warm biscuit-beige color around #E6C089 throughout. Fill the image with clay edge to edge. Make the physical relief obvious even at 50×50 pixels: several broad smooth thumb dents in the center and just off center, overlapping curved hand-pressed ridges, a couple of large recognizable fingerprints, and low rounded kneading folds. Soft directional lighting from the upper left should visibly model the raised ridges and gently shaded dents. It should look like clay pressed by a hand, soft, slightly waxy, solid, and tactile. Keep the shapes broad and the shadows in the same beige color family so colorful game figures will stand out when overlaid. Top-down camera, square crop, clay only. No borders, edges of the slab, props, fingers, lettering, yellow-orange saturation, or dark cracks. |
| `clay-figure-frame.webp` | Квадратная рамка из медово-абрикосового пластилина с узким рельефным краем, отпечатками пальцев и прозрачной серединой. |
| `clay-figure-frame-selected.webp` | Та же рамка в кораллово-терракотовом цвете, с маленьким круглым медальоном и кремовой пластилиновой галочкой в верхнем правом углу. |
| `clay-title-sand.webp`, `clay-title-cocoa.webp` | Надпись «ТУПАЯ ИГРА» в одну строку из объёмных матовых пластилиновых букв на прозрачном фоне. Коричневые и сине-зелёные буквы для светлой темы, кремовые и медовые для тёмной. |
| `clay-banner.webp` | Сине-зелёный и охристый пластилиновые кубики и терракотовый знак вопроса, в цветах игрового поля, на прозрачном фоне. |
| `clay-brand-die.webp` | Сине-зелёный пластилиновый кубик с пятью песочными точками, почти анфас, на прозрачном фоне. |

## Графика

Фигурки в меню и на поле используют общие листы спрайтов. Порядок кадров, шаблон запроса и подключение нового монстрика описаны в [инструкции по генерации персонажей](docs/character-generation.md). Иллюстрация баннера сохранена в `public/clay-pieces.webp` и создана встроенным ImageGen.

Запрос к ImageGen

> Game website hero asset, stylized 3D stop-motion claymation. A compact group of real-looking hand-sculpted colorful plasticine board game objects: one oversized ivory rounded cube die with deep plum pips tilted at center, a lilac pawn on the left and coral-orange pawn on the right with two tiny clay balls and a soft yellow star. Tactile fingerprints and slightly uneven soft handmade shapes, matte waxy clay, soft warm upper-left studio lighting. Isolated transparent background; leave the margins fully transparent and keep all the objects fully inside the canvas. Landscape 3:2, objects arranged wider than tall with no scenery or stand. Simple art-directed silhouette, no text, logos, framing, or graphic panel.

Фактура клеток и рамки использует `public/clay-tile.webp`. Текстура и рисунки змей и лестниц для предыдущей версии созданы встроенным ImageGen.

> Game asset for a board game, 1:1 square image, single off-white pale ivory plasticine pressed tile, photographed perfectly overhead. The tile occupies about 90% of the square, its edges are just slightly uneven with small rounded corners. This is humble handmade kneaded modeling clay, visible subtle fingerprints and irregular minute folds, matte. The flat surface is empty for a number to be layered over it by a CSS frontend. Soft light from upper left with complex texture subtle enough for labels, even brightness overall, tiny relief shadow at bottom edge. Absolutely no text, numbers, colored marks, borders, surrounding material, objects, perspective, checkerboard or extra tiles. Isolated transparent background.

> Game asset for a handmade stop-motion Snakes and Ladders board game: one playful green plasticine snake with yellow polka dots, big cream clay eyeballs and a tiny red tongue, head at the top of frame facing upper left, small tapered tail at bottom. Straight overhead camera, flattened vertically oriented short narrow S-shaped path. Width at widest point is at most 40 percent of snake's total height. Textured kneaded matte modeling clay with fingerprints, photographed soft top-left light, rich green and sunny ocher. Entire snake fits in frame, isolated on transparent background, no other objects or text, no board. Portrait orientation.

> A single toy ladder made out of hand rolled warm burnt ocher modeling clay, 5 rungs and two uneven round plump rails. Viewed straight from above, vertically oriented, long narrow rectangle silhouette, no tilt and no perspective. Clear small open gaps between rungs should be transparent. Subtle fingerprints and dented handmade texture, stop motion clay animation game asset, warmly lit from upper left. Keep entire ladder with margin in the image. Transparent background, no other objects, no floor, no letters, no border.

Коралловая и фиолетовая змейки сохранены как `public/clay-snake-coral.webp` и `public/clay-snake-purple.webp`.

> Single mischievous coral-red snake for a plasticine board game, cream and golden round clay spots, bulging eyes and a tiny forked tongue, squeezed into a long slender S curve from top to bottom. Head at top facing left, tail at bottom. Top-down stop-motion modeling clay, handmade fingerprint texture, soft overhead studio lighting. Isolate entire long slender body with margins in a portrait canvas, real transparent background, no shadows around it, no floor, board, other snake or writing.

> Single purple plasticine snake for a handmade stop-motion tabletop game, bright yellow spots, funny white eyes, tiny pink tongue and a gentle S-curve. Head at top looking left, tail tapered end at bottom. Long slender game-object silhouette, straight overhead view, light from upper left, fingerprints and soft clay texture. Isolate entire long body with transparent background and margins in portrait canvas. No board, text, other objects, or ground shadows.

Грани кубика используют текстуру `public/clay-die-faces.webp`, а значки событий — лист `public/dice-sheet.webp`. Cannon-es рассчитывает бросок на сервере, а Three.js показывает всем игрокам одну траекторию и нужную верхнюю грань. В браузере без WebGL остаётся CSS-анимация броска.

Файлы `public/item-*.webp` созданы встроенным ImageGen. Общий запрос для спрайтов задаёт ортографический вид строго сверху под углом 90°, пластилин со следами пальцев и прозрачный фон. Отдельные запросы описывают горчичное такси с фонарём на крыше, экран телевизора, лежащий горизонтально, охристый кран с бирюзовым основанием, круглое бирюзовое НЛО с сиреневым куполом и три крыши домов. Для вариаций крыши указаны бордовая черепица с трубой, сливовая черепица с плоскими мансардными окнами и охристая двойная крыша с мятными световыми окнами.
