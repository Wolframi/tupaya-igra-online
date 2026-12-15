const { randomInt } = require("node:crypto");
const { FINISH, cellCenter } = require("./board-rules");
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
    state.ufos.push({ cell: randomCell([...excluded, ...state.positions]) ?? randomCell(excluded) ?? randomCell([]) });
  } else if (item === "autopilot") {
    player.taxis += 1;
  } else if (item === "television") {
    state.televisions += 1;
  } else if (item === "water") {
    state.puddles.push({ cell: state.positions[slot], owner: slot });
  }
  state.log = item === "water"
    ? `Лужа · ${state.positions[slot]}`
    : `${items[item]}${item === "crane" ? ` · ${cell}` : ""}`;
  return null;
}

function crossedCell({ from, to, direct }, cell) {
  if (direct) return cell === to && cell !== from;
  return from < to ? cell > from && cell <= to : cell < from && cell >= to;
}

function abductionDestination(cell, blocked) {
  const origin = cellCenter(cell);
  const available = Array.from({ length: FINISH - 1 }, (_, index) => index + 1).filter(candidate => {
    const point = cellCenter(candidate);
    return Math.abs(candidate - cell) >= 4 &&
      Math.abs(point.x - origin.x) + Math.abs(point.z - origin.z) >= 4;
  });
  const empty = available.filter(candidate => !blocked.includes(candidate));
  const choices = empty.length ? empty : available;
  return choices[randomInt(choices.length)];
}

function abductAlongRoutes(state, routes) {
  const abductions = [];
  const carried = liftedSlots(state);
  const flying = new Set(state.abductions.filter(event => event.kind !== "item").map(event => event.ufo));
  for (const route of routes) {
    const { slot, from } = route;
    const player = state.players[slot];
    if (!player || carried.has(slot)) continue;
    const crossings = state.ufos.map(({ cell }, ufo) => ({ cell, ufo }))
      .filter(({ cell }) => crossedCell(route, cell))
      .sort((a, b) => Math.abs(a.cell - from) - Math.abs(b.cell - from));
    for (const { cell, ufo } of crossings) {
      if (flying.has(ufo)) continue;
      const outcomes = player.items.length ? ["pawn", "cell", "item"] : ["pawn", "cell"];
      const kind = outcomes[randomInt(outcomes.length)];
      const item = kind === "item" ? player.items.splice(randomInt(player.items.length), 1)[0] : null;
      const destination = kind === "item" ? null : abductionDestination(cell, blockedCells(state));
      const target = kind === "item" ? `«${items[item]}» у игрока ${player.name}`
        : kind === "cell" ? `фишку игрока ${player.name} вместе с клеткой ${cell}`
          : `игрока ${player.name}`;
      const transfer = kind === "item" ? "" : ` Высадка на клетке ${destination}.`;
      abductions.push({
        id: `${state.round}-${state.abductions.length + abductions.length}`, ufo, slot, cell, kind, item, destination,
        playerToken: player.token, returnAfter: state.round + 1, message: `НЛО похищает ${target}.${transfer}`
      });
      if (destination !== null) {
        carried.add(slot);
        flying.add(ufo);
        break;
      }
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
    if (event.kind !== "item" && event.slot === next) return true;
    if (event.returnAfter > state.round) return false;
    return event.kind !== "item" || state.turn === event.slot;
  });
  for (const { slot, item, playerToken, destination } of returning) {
    const player = state.players[slot];
    if (player?.token !== playerToken) continue;
    if (item) player.items.push(item);
    if (destination !== null) state.positions[slot] = destination;
  }
  state.abductions = state.abductions.filter(event => !returning.includes(event));
  state.cranes = state.cranes.map(crane => ({
    ...crane, stage: Math.min(CONSTRUCTION_TURNS, state.round - crane.started + 1)
  }));
  const assigned = [];
  state.ufos = state.ufos.map(({ cell }, index) => {
    const flight = state.abductions.find(event => event.destination !== null && event.ufo === index);
    if (flight) {
      assigned.push(flight.destination);
      return { cell: flight.destination };
    }
    const next = randomCell([cell, ...assigned, ...state.positions]) ?? randomCell([cell, ...assigned]) ?? randomCell([cell]);
    assigned.push(next);
    return { cell: next };
  });
}

function blockedCells(state) {
  return state.abductions.filter(event => event.kind === "cell").map(event => event.cell);
}

function liftedSlots(state) {
  return new Set(state.abductions.filter(event => event.kind !== "item").map(event => event.slot));
}

function itemEffects(state) {
  return {
    cranes: state.cranes.slice(),
    ufos: state.ufos.map((ufo, index) => {
      const flight = state.abductions.find(event => event.destination !== null && event.ufo === index);
      return flight ? { cell: flight.destination, pickup: flight.cell, flight: flight.id } : ufo;
    }),
    televisions: state.televisions,
    abductions: state.abductions.map(({ id, ufo, kind, slot, cell, item, destination, message }) =>
      ({ id, ufo, kind, slot, cell, item, destination, message }))
  };
}

module.exports = { createItemState, drawItem, useItem, abductAlongRoutes, advanceItems, blockedCells, liftedSlots, itemEffects };
