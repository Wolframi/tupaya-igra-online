const { randomInt } = require("node:crypto");
const { FINISH } = require("./board-rules");
const { items } = require("./public/game-shared");

const itemTypes = Object.keys(items);
const HOUSE_STYLES = ["brick", "plum", "mint"];
const CONSTRUCTION_TURNS = 4;
const ITEM_CELL_COUNT = 20;

function randomCell(excluded) {
  const available = Array.from({ length: FINISH - 1 }, (_, index) => index + 1)
    .filter(cell => !excluded.includes(cell));
  return available.length ? available[randomInt(available.length)] : null;
}

function createItemState() {
  const cells = [];
  while (cells.length < ITEM_CELL_COUNT) cells.push(randomCell(cells));
  return { itemCells: new Set(cells), cranes: [], ufos: [], abductions: [], televisions: 0, ufoSkips: new Map() };
}

function drawItem(state, slot, cell) {
  if (!state.itemCells.has(cell)) return null;
  const item = itemTypes[randomInt(itemTypes.length)];
  state.players[slot].items.push(item);
  return {
    cell, item, name: "Предмет в инвентаре", description: `${state.players[slot].name} получает «${items[item]}».`,
    moves: [], blocks: [], slips: []
  };
}

function useItem(state, slot, item, cell) {
  const player = state.players[slot];
  if (item === "crane") {
    if (!Number.isInteger(cell) || cell <= 0 || cell >= FINISH) return "Выберите клетку для стройки.";
    state.cranes.push({
      cell, stage: 0, style: HOUSE_STYLES[randomInt(HOUSE_STYLES.length)], started: state.round
    });
  } else if (item === "ufo") {
    const excluded = state.ufos.map(ufo => ufo.cell);
    state.ufos.push({ cell: randomCell(excluded) ?? randomCell([]) });
  } else if (item === "autopilot") {
    player.taxis += 1;
  } else if (item === "television") {
    state.televisions += 1;
  } else if (item === "water") {
    state.puddles.push({ cell: state.positions[slot], owner: slot });
  }
  state.log = item === "water"
    ? `${player.name} выливает воду на клетке ${state.positions[slot]}.`
    : `${player.name} использует «${items[item]}»${item === "crane" ? ` на клетке ${cell}` : ""}.`;
  return null;
}

function crossedCell({ from, to, direct }, cell) {
  if (direct) return cell === to && cell !== from;
  return from < to ? cell > from && cell <= to : cell < from && cell >= to;
}

function abductAlongRoutes(state, routes) {
  const abductions = [];
  for (const route of routes) {
    const { slot, from } = route;
    const player = state.players[slot];
    if (!player) continue;
    const crossings = state.ufos.map(({ cell }, ufo) => ({ cell, ufo }))
      .filter(({ cell }) => crossedCell(route, cell))
      .sort((a, b) => Math.abs(a.cell - from) - Math.abs(b.cell - from));
    for (const { cell, ufo } of crossings) {
      const outcomes = player.items.length ? ["pawn", "cell", "item"] : ["pawn", "cell"];
      const kind = outcomes[randomInt(outcomes.length)];
      const item = kind === "item" ? player.items.splice(randomInt(player.items.length), 1)[0] : null;
      const target = kind === "item" ? `«${items[item]}» у игрока ${player.name}`
        : kind === "cell" ? `фишку игрока ${player.name} вместе с клеткой ${cell}`
          : `игрока ${player.name}`;
      const skip = kind === "item" ? "" : ` Игрок ${player.name} пропускает следующий ход.`;
      abductions.push({
        id: `${state.round}-${abductions.length}`, ufo, slot, cell, kind, item, figure: player.figure,
        playerToken: player.token, returnAfter: state.round + 1, message: `НЛО похищает ${target}.${skip}`
      });
    }
  }
  state.abductions.push(...abductions);
  for (const { slot, kind } of abductions) {
    if (kind !== "item") state.ufoSkips.set(slot, (state.ufoSkips.get(slot) ?? 0) + 1);
  }
  return abductions;
}

function advanceItems(state, next) {
  const returning = state.abductions.filter(event => {
    if (state.winner !== null || state.players[event.slot]?.token !== event.playerToken) return true;
    if (event.returnAfter > state.round) return false;
    return event.kind !== "item" || state.turn === event.slot;
  });
  for (const { slot, item, playerToken } of returning) {
    const player = state.players[slot];
    if (item && player?.token === playerToken) player.items.push(item);
  }
  state.abductions = state.abductions.filter(event => !returning.includes(event)).map(event =>
    event.slot === next && event.kind !== "item" ? { ...event, pawnReturned: true } : event
  );
  state.cranes = state.cranes.map(crane => ({
    ...crane, stage: Math.min(CONSTRUCTION_TURNS, state.round - crane.started + 1)
  }));
  const assigned = [];
  state.ufos = state.ufos.map(({ cell }) => {
    const next = randomCell([cell, ...assigned]) ?? randomCell([cell]);
    assigned.push(next);
    return { cell: next };
  });
}

function blockedCells(state) {
  return state.abductions.filter(event => event.kind === "cell").map(event => event.cell);
}

function liftedSlots(state) {
  return new Set(state.abductions.filter(event => event.kind !== "item" && !event.pawnReturned).map(event => event.slot));
}

function itemEffects(state) {
  return {
    cranes: state.cranes,
    ufos: state.ufos,
    televisions: state.televisions,
    abductions: state.abductions.map(({ id, ufo, kind, slot, cell, item, figure, message, pawnReturned }) =>
      ({ id, ufo, kind, slot, cell, item, figure, message, pawnReturned }))
  };
}

module.exports = { createItemState, drawItem, useItem, abductAlongRoutes, advanceItems, blockedCells, liftedSlots, itemEffects };
