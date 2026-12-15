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
  const pawnSize = .68;

  function pawnLayout(positions, pinned = []) {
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
      const columnGap = columns === 3 ? .37 : .52;
      const rowGap = .50;
      if (pinned[slot]) return pinned[slot];
      const x = .5 + (index % columns - (inRow - 1) / 2) * columnGap;
      const y = .5 + (row - (rows - 1) / 2) * rowGap;
      const occupied = group.flatMap(member => pinned[member] ? [pinned[member]] : []);
      const overlap = occupied.find(point => Math.hypot(point.x - x, point.y - y) < .33);
      return {
        x: overlap ? Math.max(.10, Math.min(.90, overlap.x + (x >= overlap.x ? .40 : -.40))) : x,
        y,
        size: pawnSize
      };
    });
  }

  return { figures, minPlayers, maxPlayers, items, diceEffectNames, pawnLayout, pawnSize };
})();

if (typeof module !== "undefined") module.exports = GameShared;
