const GameShared = (() => {
  const figures = Object.freeze({
    blue: "Синий персонаж",
    red: "Красный персонаж",
    yellow: "Жёлтый персонаж",
    green: "Зелёный персонаж",
    teal: "Бирюзовый персонаж",
    orange: "Оранжевый персонаж"
  });
  const maxPlayers = 6;
  const minPlayers = 2;
  const items = Object.freeze({
    water: "Ведро с водой",
    autopilot: "Автопилот",
    television: "Телевизор",
    crane: "Строительный кран",
    ufo: "НЛО"
  });
  const diceEffectNames = Object.freeze({
    large: "Кубик-гигант",
    tiny: "Кубик-крошка",
    bouncy: "Кубик-попрыгун",
    turbo: "Турбокубик",
    lucky: "Кубик-везунчик",
    soft: "Мягкий кубик",
    double: "Кубик-удвоитель"
  });
  // Keep the same spacing when a flattened pawn stands back up.
  const pawnSizes = [.72, .46, .43, .43, .30, .30];

  function pawnLayout(positions) {
    const groups = new Map();
    positions.forEach((cell, slot) => {
      if (cell === null) return;
      if (!groups.has(cell)) groups.set(cell, []);
      groups.get(cell).push(slot);
    });
    return positions.map((cell, slot) => {
      if (cell === null) return null;
      const group = groups.get(cell);
      const index = group.indexOf(slot);
      const count = group.length;
      const rows = count > 2 ? 2 : 1;
      const columns = Math.ceil(count / rows);
      const row = Math.floor(index / columns);
      const inRow = Math.min(columns, count - row * columns);
      const columnGap = columns === 3 ? .33 : .49;
      const rowGap = .47;
      return {
        x: .5 + (index % columns - (inRow - 1) / 2) * columnGap,
        y: .5 + (row - (rows - 1) / 2) * rowGap,
        size: pawnSizes[count - 1]
      };
    });
  }

  return { figures, minPlayers, maxPlayers, items, diceEffectNames, pawnLayout };
})();

if (typeof module !== "undefined") module.exports = GameShared;
