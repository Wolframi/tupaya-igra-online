const { diceEffectNames, pawnLayout } = require("./public/game-shared");

const BOARD_SIZE = 10;
const DICE_EFFECT_TURNS = 4;
const FINISH = BOARD_SIZE ** 2 - 1;
const START_SURPRISE = { name: "Стартовый заряд", description: "Первый бросок будет турбоброском!", diceEffect: "turbo", diceTurns: 1 };
const FINISH_SURPRISE = { name: "Финишный фейерверк", description: "Фишка на финише. Победа!" };
const DICE_EFFECT_DESCRIPTIONS = {
  large: "Кубик вырастает и легче сбивает фишки.",
  tiny: "Кубик уменьшается, и ему труднее задеть фишки.",
  bouncy: "Кубик выше прыгает и сильнее отскакивает от поля и бортиков.",
  turbo: "Кубик летит быстрее, а бросок заканчивается раньше.",
  lucky: "На кубике выпадают только 4, 5 или 6.",
  soft: "Кубик не сбивает фишки и не перекрывает путь.",
  double: "Фишка идёт вдвое дальше, чем показывает кубик."
};

function diceSurprise(cell, diceEffect) {
  return {
    cell,
    name: diceEffectNames[diceEffect],
    description: `${DICE_EFFECT_DESCRIPTIONS[diceEffect]} Действует на следующие ${DICE_EFFECT_TURNS} броска.`,
    diceEffect
  };
}

function routeSurprise(cell) {
  return { cell, name: "Переворот маршрута", description: "Старт и финиш меняются местами.", reverseRoute: true };
}

function extraThrowSurprise(cell) {
  return { cell, name: "Ещё бросок!", description: "Тот же игрок бросает кубик ещё раз.", extraThrow: true };
}

const SURPRISES = [
  diceSurprise(1, "large"),
  diceSurprise(2, "tiny"),
  diceSurprise(3, "bouncy"),
  diceSurprise(4, "turbo"),
  diceSurprise(5, "lucky"),
  { cell: 6, name: "Парламентский сквозняк", description: "Игроки меняются местами.", swap: true },
  diceSurprise(7, "soft"),
  { cell: 8, name: "Пинок удачи", description: "Бросивший идёт на две клетки вперёд.", changes: [2, 0] },
  extraThrowSurprise(9),

  { cell: 10, name: "Монетка с тремя сторонами", description: "Случайно: на три клетки вперёд или назад.", coin: true },
  diceSurprise(11, "large"),
  diceSurprise(12, "turbo"),
  diceSurprise(13, "lucky"),
  diceSurprise(14, "bouncy"),
  { cell: 15, name: "Вызов к директору попугаев", description: "Соперника перемещают на клетку 12.", opponentCell: 12 },
  diceSurprise(16, "double"),
  diceSurprise(17, "soft"),
  extraThrowSurprise(18),
  diceSurprise(19, "tiny"),

  { cell: 20, name: "Поддельный пропуск", description: "Бросивший идёт на три клетки вперёд, соперник отступает на одну.", changes: [3, -1] },
  { cell: 21, name: "Лифт для монстров", description: "Фишка бросившего поднимается на ряд выше в том же столбце.", rowStep: 1 },
  diceSurprise(22, "tiny"),
  routeSurprise(23),
  diceSurprise(24, "turbo"),
  diceSurprise(25, "lucky"),
  diceSurprise(26, "bouncy"),
  diceSurprise(27, "large"),
  extraThrowSurprise(28),
  diceSurprise(29, "double"),

  { cell: 30, name: "Обмен тапочками", description: "Игроки меняются местами.", swap: true },
  diceSurprise(31, "large"),
  diceSurprise(32, "tiny"),
  routeSurprise(33),
  diceSurprise(34, "bouncy"),
  diceSurprise(35, "soft"),
  diceSurprise(36, "double"),
  { cell: 37, name: "Тапочки с колёсами", description: "Бросивший идёт на три клетки вперёд.", changes: [3, 0] },
  extraThrowSurprise(38),
  { cell: 39, name: "Монетка с тремя сторонами", description: "Случайно: на три клетки вперёд или назад.", coin: true },

  diceSurprise(40, "lucky"),
  { cell: 41, name: "Карман с дыркой", description: "Бросивший отступает на две клетки.", changes: [-2, 0] },
  { cell: 42, name: "Пластилиновый лифт", description: "Фишка бросившего поднимается на ряд выше в том же столбце.", rowStep: 1 },
  routeSurprise(43),
  diceSurprise(44, "turbo"),
  diceSurprise(45, "tiny"),
  diceSurprise(46, "soft"),
  diceSurprise(47, "bouncy"),
  extraThrowSurprise(48),
  diceSurprise(49, "double"),

  diceSurprise(50, "large"),
  { cell: 51, name: "Поезд на двоих", description: "Обе фишки идут на две клетки вперёд.", changes: [2, 2] },
  diceSurprise(52, "turbo"),
  routeSurprise(53),
  { cell: 54, name: "Люк в кладовку", description: "Фишка бросившего спускается на ряд ниже в том же столбце.", rowStep: -1 },
  diceSurprise(55, "lucky"),
  diceSurprise(56, "soft"),
  diceSurprise(57, "double"),
  extraThrowSurprise(58),
  diceSurprise(59, "tiny"),

  diceSurprise(60, "tiny"),
  diceSurprise(61, "bouncy"),
  diceSurprise(62, "lucky"),
  routeSurprise(63),
  { cell: 64, name: "Перепутанные билеты", description: "Игроки меняются местами.", swap: true },
  diceSurprise(65, "large"),
  { cell: 66, name: "Такси на двоих", description: "Бросивший идёт на две клетки вперёд, соперник — на одну.", changes: [2, 1] },
  diceSurprise(67, "turbo"),
  extraThrowSurprise(68),
  diceSurprise(69, "double"),

  diceSurprise(70, "soft"),
  diceSurprise(71, "large"),
  diceSurprise(72, "turbo"),
  routeSurprise(73),
  { cell: 74, name: "Забытый зонтик", description: "Бросивший возвращается на клетку, с которой начал ход.", rewind: true },
  diceSurprise(75, "bouncy"),
  diceSurprise(76, "double"),
  diceSurprise(77, "lucky"),
  extraThrowSurprise(78),
  { cell: 79, name: "Батут на крышу", description: "Фишка бросившего поднимается на ряд выше в том же столбце.", rowStep: 1 },

  diceSurprise(80, "tiny"),
  { cell: 81, name: "Обгон в тапочках", description: "Бросивший идёт на три клетки вперёд, соперник отступает на одну.", changes: [3, -1] },
  diceSurprise(82, "lucky"),
  routeSurprise(83),
  diceSurprise(84, "soft"),
  diceSurprise(85, "bouncy"),
  { cell: 86, name: "Скользкая ступенька", description: "Фишка бросившего спускается на ряд ниже в том же столбце.", rowStep: -1 },
  diceSurprise(87, "turbo"),
  extraThrowSurprise(88),
  diceSurprise(89, "double"),

  diceSurprise(90, "large"),
  diceSurprise(91, "tiny"),
  { cell: 92, name: "Монетка в кроссовке", description: "Случайно: на три клетки вперёд или назад.", coin: true },
  diceSurprise(93, "lucky"),
  diceSurprise(94, "turbo"),
  diceSurprise(95, "soft"),
  diceSurprise(96, "bouncy"),
  { cell: 97, name: "Финишный рывок", description: "Бросивший идёт на две клетки вперёд.", changes: [2, 0] },
  diceSurprise(98, "double")
];

function clampCell(cell) {
  return Math.max(0, Math.min(FINISH, cell));
}

function cellColumn(cell) {
  const offset = cell % BOARD_SIZE;
  return Math.floor(cell / BOARD_SIZE) % 2 === 0 ? offset : BOARD_SIZE - 1 - offset;
}

function cellCenter(cell) {
  return {
    x: cellColumn(cell) + .5 - BOARD_SIZE / 2,
    z: BOARD_SIZE / 2 - Math.floor(cell / BOARD_SIZE) - .5
  };
}

function pawnLocations(positions, pinned) {
  return pawnLayout(positions, pinned).flatMap((placement, slot) => {
    if (!placement) return [];
    const { x, z } = cellCenter(positions[slot]);
    return [{ slot, x: x + placement.x - .5, z: z + placement.y - .5, scale: placement.size / .72 }];
  });
}

function chooseThrowTarget(positions, slot, intended, random = Math.random) {
  const chance = random();
  if (chance < .03) return { slot };
  if (chance < .06) {
    const opponents = positions.flatMap((cell, index) => cell !== null && index !== slot ? [index] : []);
    return opponents.length ? { slot: opponents[Math.floor(random() * opponents.length)] } : null;
  }
  if (chance >= .14) return null;

  const origin = positions[slot];
  const step = Math.sign(intended - origin);
  const route = Array.from({ length: Math.abs(intended - origin) }, (_, index) =>
    origin + (index + 1) * step
  ).filter(cell => !positions.includes(cell));
  return route.length ? { cell: route[Math.floor(random() * route.length)] } : null;
}

function dieCell(pose) {
  const halfBoard = BOARD_SIZE / 2;
  const column = Math.floor(pose[0] + halfBoard);
  const row = Math.floor(halfBoard - pose[2]);
  if (column < 0 || column >= BOARD_SIZE || row < 0 || row >= BOARD_SIZE) return null;
  return row * BOARD_SIZE + (row % 2 === 0 ? column : BOARD_SIZE - 1 - column);
}

function blockedStep(slot, from, to, occupied, direct = false) {
  if (occupied === null || from === to || from === occupied) return null;
  if (direct) return to === occupied ? { slot, from, cell: occupied } : null;
  const step = Math.sign(to - from);
  return (occupied - from) * step > 0 && (to - occupied) * step >= 0
    ? { slot, from: occupied - step, cell: occupied }
    : null;
}

function resolveMove(slot, from, to, occupied, puddles, direct = false, missingCells = []) {
  let block = null;
  for (const cell of Array.isArray(occupied) ? occupied : [occupied]) {
    const obstacle = blockedStep(slot, from, to, cell, direct);
    if (obstacle && (!block || Math.abs(cell - from) < Math.abs(block.cell - from))) block = obstacle;
  }
  for (const cell of missingCells) {
    const gap = blockedStep(slot, from, to, cell, direct);
    if (gap && (!block || Math.abs(gap.cell - from) <= Math.abs(block.cell - from))) {
      block = { ...gap, reason: "ufo" };
    }
  }
  const end = block?.from ?? to;
  const direction = Math.sign(end - from);
  let slip = null;
  for (const { cell, owner } of puddles) {
    if (owner === slot || (cell - from) * direction <= 0 ||
        (end - cell) * direction < 0 || (direct && cell !== end)) continue;
    if (slip === null || (cell - slip) * direction < 0) slip = cell;
  }
  return slip === null ? { to: end, block, slip } : { to: slip, block: null, slip };
}

function nextOccupiedSlot(positions, slot) {
  for (let offset = 1; offset <= positions.length; offset++) {
    const candidate = (slot + offset) % positions.length;
    if (positions[candidate] !== null) return candidate;
  }
  return -1;
}

function turnAfterThrow(slot, hits, positions, skipped = new Set(), extraThrow = false, extraSkips = new Map()) {
  for (const hit of hits) {
    if (hit.slot !== slot) skipped.add(hit.slot);
  }

  if (extraThrow) return slot;
  let next = nextOccupiedSlot(positions, slot);
  while (next >= 0) {
    const remaining = extraSkips.get(next) ?? 0;
    if (skipped.delete(next)) {
      next = nextOccupiedSlot(positions, next);
    } else if (remaining > 0) {
      if (remaining === 1) extraSkips.delete(next);
      else extraSkips.set(next, remaining - 1);
      next = nextOccupiedSlot(positions, next);
    } else {
      break;
    }
  }
  return next;
}

function shuffleSurprises(random = Math.random) {
  const rows = Array.from({ length: BOARD_SIZE }, (_, row) =>
    Array.from({ length: BOARD_SIZE }, (_, column) => row * BOARD_SIZE + column)
      .filter(cell => cell !== 0 && cell !== FINISH)
  );
  return SURPRISES.map(surprise => {
    const row = rows[Math.floor(surprise.cell / BOARD_SIZE)];
    const [cell] = row.splice(Math.floor(random() * row.length), 1);
    return { ...surprise, cell };
  });
}

function applySurprise(positions, slot, origin, reversed = false, occupied = null, surprises = SURPRISES,
  { canReverse = true, canRepeat = true, puddles = [], missingCells = [], carried = new Set() } = {}) {
  const cell = positions[slot];
  const goal = reversed ? 0 : FINISH;
  const start = reversed ? FINISH : 0;
  const rule = cell === goal ? FINISH_SURPRISE : cell === start ? START_SURPRISE : surprises.find(item => item.cell === cell);
  if (!rule) return null;
  let surprise = rule;
  if (rule.reverseRoute && !canReverse) surprise = diceSurprise(cell, "turbo");
  if (rule.extraThrow && !canRepeat) surprise = diceSurprise(cell, "double");

  const before = positions.slice();
  const opponent = nextOccupiedSlot(positions.map((position, index) =>
    index === slot || carried.has(index) ? null : position), slot);
  if (surprise.swap && opponent >= 0) {
    [positions[slot], positions[opponent]] = [positions[opponent], positions[slot]];
  } else if (surprise.rewind) {
    positions[slot] = origin;
  } else if (surprise.opponentCell !== undefined && opponent >= 0) {
    positions[opponent] = surprise.opponentCell;
  } else if (surprise.rowStep) {
    const row = Math.floor(cell / BOARD_SIZE) + surprise.rowStep;
    if (row >= 0 && row < BOARD_SIZE) {
      positions[slot] = row * BOARD_SIZE + BOARD_SIZE - 1 - cell % BOARD_SIZE;
    }
  } else if (surprise.coin || surprise.changes) {
    const [own, other] = surprise.coin ? [Math.random() < 0.5 ? -3 : 3, 0] : surprise.changes;
    const direction = reversed ? -1 : 1;
    positions[slot] = clampCell(cell + own * direction);
    if (opponent >= 0) positions[opponent] = clampCell(positions[opponent] + other * direction);
  }
  const { name, reverseRoute, diceEffect, diceTurns, extraThrow } = surprise;
  const description = reverseRoute
    ? `Старт и финиш поменялись местами. Новый финиш на клетке ${reversed ? FINISH : 0}.`
    : cell === start ? "Старт заряжает кубик. Следующий бросок будет турбоброском!" : surprise.description;
  const direct = Boolean(surprise.rowStep);
  const blocks = [];
  const slips = [];
  const moves = positions.flatMap((destination, slot) => {
    const from = before[slot];
    const { to, block, slip } = resolveMove(slot, from, destination, occupied, puddles, direct, missingCells);
    positions[slot] = to;
    if (block) blocks.push(block);
    if (slip !== null) slips.push({ slot, cell: slip });
    return to === from ? [] : [{ slot, from, to, direct }];
  });
  return { cell, name, description, positions: positions.slice(), moves, blocks, slips, reverseRoute, diceEffect, diceTurns, extraThrow, finish: cell === goal };
}

const surpriseGuide = [{ cell: 0, ...START_SURPRISE }, ...SURPRISES, { cell: FINISH, ...FINISH_SURPRISE }]
  .map(({ cell, name, description, reverseRoute }) => ({ cell, name, description, reverseRoute }));
module.exports = { BOARD_SIZE, FINISH, DICE_EFFECT_TURNS, START_SURPRISE, clampCell, cellCenter, pawnLocations, chooseThrowTarget, dieCell, blockedStep, resolveMove, nextOccupiedSlot, turnAfterThrow, applySurprise, shuffleSurprises, surpriseGuide };
