const express = require("express");
const http = require("node:http");
const { Server } = require("socket.io");
const path = require("node:path");
const { readFileSync } = require("node:fs");
const { gzipSync } = require("node:zlib");
const { randomInt } = require("node:crypto");
const { BOARD_SIZE, FINISH, DICE_EFFECT_TURNS, START_SURPRISE, clampCell, pawnLocations, chooseThrowTarget, resolveMove, nextOccupiedSlot, turnAfterThrow, applySurprise, shuffleSurprises } = require("./board-rules");
const { rollDice, resizeDicePose, occupiedDiceCells } = require("./dice-physics");
const { figures, items, minPlayers, maxPlayers, pawnLayout } = require("./public/game-shared");
const { createItemState, drawItem, useItem, abductAlongRoutes, advanceItems, blockedCells, liftedSlots, itemEffects } = require("./item-rules");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = Number(process.env.PORT || 5000);
const HISTORY_LIMIT = 6;
const OPENING_ROLL_DELAY = 3600;
const TURN_TIMING = { launch: 440, dice: 1900, result: 650, recovery: 540, step: 320, face: 160, block: 920, surprise: 850, slip: 720, resize: 520, handoff: 400, taxi: 1950, abduction: 1120 };
const TURBO_DICE_TIME = 1150;
const LARGE_DIE_SCALE = 1.55;
const TINY_DIE_SCALE = .62;
const ROUTE_CHANGE_LIMIT = 2;
const ROUTE_CHANGE_COOLDOWN = 12;
const SURPRISE_CELLS = Array.from({ length: FINISH + 1 }, (_, cell) => ({ cell }));
const RECONNECT_MS = 5000;
const reconnectTimers = new Map();
let turnTimer;

function initialState(players = Array(maxPlayers).fill(null)) {
  return {
    players: players.map(player => player && { ...player, ready: false, items: [], taxis: 0 }),
    positions: players.map(player => player ? 0 : null),
    puddles: [],
    ...createItemState(),
    lastAbductions: [],
    activeReplay: null,
    previousReplay: null,
    started: false,
    skipped: new Set(),
    turn: null,
    bonusPlayer: null,
    round: 1,
    surprises: shuffleSurprises(),
    reversed: false,
    routeChanges: 0,
    nextRouteChange: 1,
    rolled: false,
    rollAt: null,
    lastRoll: null,
    dicePose: null,
    rollScale: 1,
    diceEffectsUntil: { large: 0, tiny: 0, bouncy: 0, turbo: 0, lucky: 0, soft: 0, double: 0 },
    diceDuration: TURN_TIMING.dice,
    rollFrames: null,
    floorSounds: [],
    walkBlock: null,
    hits: [],
    nearMisses: [],
    flattened: Array(maxPlayers).fill(null),
    flattenedAt: Array(maxPlayers).fill(null),
    recoveries: { walk: [], effect: [] },
    effectDuration: 0,
    lastEvent: null,
    slips: [],
    lastSurprise: null,
    history: [],
    log: "",
    winner: null,
    winnerName: null
  };
}

let state = initialState();

function onlinePlayers() {
  return new Set([...io.sockets.sockets.values()].map(socket => socket.data.token));
}

function remainingDiceEffects() {
  // The turn that revealed the surprise may still be playing.
  return Object.fromEntries(Object.entries(state.diceEffectsUntil).map(([effect, lastRound]) =>
    [effect, Math.min(DICE_EFFECT_TURNS, Math.max(0, lastRound - state.round + 1))]
  ));
}

function dieScale({ large, tiny }) {
  if (large) return LARGE_DIE_SCALE;
  return tiny ? TINY_DIE_SCALE : 1;
}

function activateDiceEffect(effect, turns = DICE_EFFECT_TURNS) {
  const replaced = { large: "tiny", tiny: "large", bouncy: "turbo", turbo: "bouncy" }[effect];
  if (replaced) state.diceEffectsUntil[replaced] = 0;
  state.diceEffectsUntil[effect] = state.round + turns;
}

function publicState() {
  const online = onlinePlayers();
  const players = state.players.map(player => player && ({
    name: player.name,
    figure: player.figure,
    ready: player.ready,
    items: player.items,
    taxis: player.taxis,
    connected: online.has(player.token)
  }));
  const { started, positions, puddles, turn, bonusPlayer, round, reversed, rolled, rollAt, lastRoll, rollFrames, floorSounds, walkBlock, hits, nearMisses, recoveries, lastEvent, slips, lastSurprise, history, log, winner, winnerName } = state;
  const diceEffects = remainingDiceEffects();
  const diceScale = dieScale(diceEffects);
  const dicePose = resizeDicePose(state.dicePose, diceScale);
  const flattened = state.flattened.map(hitRound => hitRound !== null);
  const timing = { ...TURN_TIMING, dice: state.diceDuration, effect: state.effectDuration };
  const effects = itemEffects(state);
  const replay = effects.televisions ? state.previousReplay : null;
  return { boardSize: BOARD_SIZE, started, players, positions, puddles, turn, bonusPlayer, round, reversed, rolled, rollAt, serverTime: Date.now(), lastRoll, dicePose, diceScale, rollScale: state.rollScale, diceEffects, rollFrames, floorSounds, walkBlock, hits, nearMisses, flattened, flattenedAt: state.flattenedAt, recoveries, lastEvent, slips, lastSurprise, history, log, winner, winnerName, surprises: SURPRISE_CELLS, timing, effects, replay };
}

function startIfReady() {
  if (state.started) return;
  const players = state.players.filter(Boolean);
  const online = onlinePlayers();
  if (players.length < minPlayers || !players.every(player => player.ready && online.has(player.token))) return;

  state.started = true;
  state.turn = nextOccupiedSlot(state.positions, -1);
  const { name, description, diceEffect, diceTurns } = START_SURPRISE;
  state.diceEffectsUntil[diceEffect] = diceTurns;
  state.lastSurprise = { cell: 0, name, description, moves: [] };
  scheduleOpeningRoll();
}

function broadcast() {
  io.emit("game:state", publicState());
}

function clearTurnTimer() {
  clearTimeout(turnTimer);
  turnTimer = undefined;
  state.rollAt = null;
}

function scheduleOpeningRoll() {
  if (turnTimer || !state.started || state.rolled || state.dicePose || state.winner !== null) return;
  const slot = state.turn;
  const player = state.players[slot];
  if (!player || !onlinePlayers().has(player.token)) return;

  state.rollAt = Date.now() + OPENING_ROLL_DELAY;
  turnTimer = setTimeout(() => {
    clearTurnTimer();
    if (!onlinePlayers().has(player.token)) return broadcast();
    rollTurn(slot);
  }, OPENING_ROLL_DELAY);
}

function scheduleTurn(origin, landing, firstThrow, next) {
  clearTurnTimer();
  const recovering = state.flattened.flatMap((hitRound, slot) => {
    if (hitRound === null) return [];
    const shouldRecover = slot === next || (slot !== state.turn && hitRound < state.round);
    return shouldRecover ? [slot] : [];
  });
  const steps = Math.abs(landing - origin) * TURN_TIMING.step;
  const facing = (Number(steps > 0) + Number(state.effectDuration > 0)) * TURN_TIMING.face;
  const surprise = state.lastEvent ? TURN_TIMING.surprise : 0;
  const slip = state.slips.length ? TURN_TIMING.slip : 0;
  const recoveryPhases = Object.values(state.recoveries).filter(slots => slots.length).length;
  const blockTime = state.walkBlock || state.lastEvent?.blocks.length ? TURN_TIMING.block : 0;
  const launch = firstThrow ? TURN_TIMING.launch : 0;
  const taxi = state.players[state.turn].taxis && steps ? TURN_TIMING.taxi : 0;
  const abduction = state.lastAbductions.length ? TURN_TIMING.abduction : 0;
  const duration = launch + state.diceDuration + TURN_TIMING.result + steps + surprise +
    state.effectDuration + facing + blockTime + slip + recoveryPhases * TURN_TIMING.recovery +
    TURN_TIMING.handoff + taxi + abduction;
  function finishTurn() {
    turnTimer = undefined;
    if (state.winner === null) {
      const endingSize = ["large", "tiny"].find(effect => state.diceEffectsUntil[effect] === state.round);
      if (endingSize) {
        state.diceEffectsUntil[endingSize] = 0;
        // Let all clients see the die return to normal size before the next throw.
        turnTimer = setTimeout(finishTurn, TURN_TIMING.resize + TURN_TIMING.handoff / 4);
        broadcast();
        return;
      }
    }
    const nextSlot = state.winner !== null ? null : state.players[next] ? next
      : turnAfterThrow(next, [], state.positions, state.skipped, false, state.ufoSkips);
    advanceItems(state, nextSlot);
    state.flattenedAt = state.flattenedAt.map((point, slot) => state.flattened[slot] === null ? null : point);
    if (state.winner === null) {
      state.previousReplay = {
        ...state.activeReplay, completedAt: Date.now(), finalEffects: itemEffects(state),
        finalFlattened: state.flattened.map(hit => hit !== null), finalPositions: state.positions.slice()
      };
      state.turn = nextSlot;
      state.round += 1;
      state.rolled = false;
      state.rollFrames = null;
      state.floorSounds = [];
      state.walkBlock = null;
      state.nearMisses = [];
      state.slips = [];
    }
    broadcast();
  }

  turnTimer = setTimeout(() => {
    const present = recovering.filter(slot => state.players[slot]);
    if (!present.length) {
      finishTurn();
      return;
    }

    for (const slot of present) state.flattened[slot] = null;
    if (state.winner !== null) {
      finishTurn();
      return;
    }

    turnTimer = setTimeout(finishTurn, TURN_TIMING.recovery);
    broadcast();
  }, duration);
}

function clearReconnectTimer(token) {
  clearTimeout(reconnectTimers.get(token));
  reconnectTimers.delete(token);
}

function releasePlayer(token) {
  clearReconnectTimer(token);
  const slot = state.players.findIndex(player => player?.token === token);
  if (slot < 0) return;

  state.players[slot] = null;
  state.positions[slot] = null;
  state.flattened[slot] = null;
  state.flattenedAt[slot] = null;
  state.skipped.delete(slot);
  state.ufoSkips.delete(slot);
  if (state.bonusPlayer === slot) state.bonusPlayer = null;
  const count = state.players.filter(Boolean).length;
  if (state.started && count < minPlayers) {
    clearTurnTimer();
    state = initialState(state.players);
  } else if (state.started && state.turn === slot && !state.rolled) {
    clearTurnTimer();
    state.turn = turnAfterThrow(slot, [], state.positions, state.skipped, false, state.ufoSkips);
    scheduleOpeningRoll();
  }
  startIfReady();
  broadcast();
}

function fail(socket, message) {
  socket.emit("game:error", message);
}

function validFigure(figure) {
  return typeof figure === "string" && Object.hasOwn(figures, figure);
}

function getPlayer(socket) {
  if (!socket.data.token) return -1;
  return state.players.findIndex(player => player?.token === socket.data.token);
}

function cleanName(name) {
  return typeof name === "string" ? name.trim().slice(0, 18) || "Игрок" : "Игрок";
}

function parseAim(payload) {
  const { x, z, power } = payload ?? {};
  if (![x, z, power].every(Number.isFinite)) return null;
  const length = Math.hypot(x, z);
  if (length < .5 || length > 1.5) return null;
  return { x: x / length, z: z / length, power: Math.max(0, Math.min(1, power)) };
}

function rememberTurn(slot, roll, stride, origin, landing, blocks) {
  const entry = { round: state.round, name: state.players[slot].name, roll, origin, landing, destination: state.positions[slot] };
  if (stride !== roll) entry.stride = stride;
  if (state.hits.length) entry.impact = impactMessage(slot, state.hits);
  if (state.slips.length) entry.slip = state.slips.map(slip => slip.message).join(" ");
  if (blocks.length) {
    entry.blocked = blocks.map(({ slot, from, cell, reason }) => reason === "ufo"
      ? `НЛО унесло клетку ${cell}. Фигурка останавливается на клетке ${from}.`
      : `Кубик мешает игроку ${state.players[slot].name} пройти на клетку ${cell}. Фигурка останавливается на клетке ${from}.`
    ).join(" ");
  }
  const event = state.lastEvent;
  if (event) {
    entry.surprise = {
      cell: event.cell,
      name: event.name,
      ...(event.item && { item: event.item }),
      ...((event.diceEffect || event.reverseRoute || event.extraThrow || event.finish || event.item) && { description: event.description }),
      moves: event.moves.map(({ slot, from, to }) => ({ name: state.players[slot].name, from, to }))
    };
  }
  if (state.lastAbductions.length) {
    entry.abduction = state.lastAbductions.map(event => event.message).join(" ");
    entry.ufoCells = state.lastAbductions.flatMap(event => event.destination === null ? [] : [event.destination]);
    entry.dropCell = state.lastAbductions.find(event => event.slot === slot && event.destination !== null)?.destination;
  }
  state.lastSurprise = entry.surprise ?? null;
  state.history.unshift(entry);
  if (state.history.length > HISTORY_LIMIT) state.history.pop();
}

function impactMessage(slot, hits) {
  return hits.map(hit => {
    const name = state.players[hit.slot].name;
    const skipped = hit.slot === slot ? "не двигается в этот ход" : "пропускает следующий ход";
    return `Кубик придавил фишку игрока ${name}. ${name} ${skipped}.`;
  }).join(" ");
}

function rollTurn(slot, aim = null) {
  const origin = state.positions[slot];
  const initialPositions = state.positions.slice();
  const initialEffects = itemEffects(state);
  const initialFlattened = state.flattened.map(hit => hit !== null);
  const initialPins = state.flattenedAt.slice();
  const taxis = state.players[slot].taxis;
  const carried = liftedSlots(state);
  const physicalPositions = initialPositions.map((cell, index) => carried.has(index) ? null : cell);
  const impactLayout = pawnLayout(physicalPositions, initialPins);
  const targets = initialPositions.map((cell, index) =>
    carried.has(index) || initialFlattened[index] && index !== slot || taxis && index === slot ? null : cell);
  const diceEffects = remainingDiceEffects();
  const { lucky, bouncy, turbo, soft, double } = diceEffects;
  const roll = randomInt(lucky ? 4 : 1, 7);
  const stride = double && !taxis ? roll * 2 : roll;
  const firstThrow = state.dicePose === null;
  const direction = state.reversed ? -1 : 1;
  const intended = clampCell(origin + stride * direction);
  const target = soft || targets[slot] === null ? null : chooseThrowTarget(targets, slot, intended);
  const pawns = soft ? [] : pawnLocations(physicalPositions, initialPins).filter(({ slot: pawn }) => targets[pawn] !== null);
  const scale = dieScale(diceEffects);
  const { frames, floorSounds, hits, nearMisses } = rollDice(roll, state.dicePose, pawns, aim, {
    target, scale, bouncy: Boolean(bouncy), turbo: Boolean(turbo)
  });
  const crushed = hits.some(hit => hit.slot === slot);
  const restingPose = frames.at(-1);
  const occupied = soft ? [] : occupiedDiceCells(restingPose, scale);
  const missingCells = blockedCells(state);
  let { to: landing, block: walkBlock, slip: walkSlip } =
    taxis ? { to: intended, block: null, slip: null }
      : resolveMove(slot, origin, crushed ? origin : intended, occupied, state.puddles, false, missingCells);
  const walkAbductions = abductAlongRoutes(state, [{ slot, from: origin, to: landing }]);
  const pickup = walkAbductions.find(event => event.destination !== null);
  if (pickup) {
    landing = pickup.cell;
    walkBlock = null;
    walkSlip = null;
  }
  state.lastRoll = roll;
  state.diceDuration = turbo ? TURBO_DICE_TIME : TURN_TIMING.dice;
  state.rollScale = scale;
  state.rollFrames = frames;
  state.floorSounds = floorSounds;
  state.dicePose = restingPose;
  state.walkBlock = walkBlock;
  state.hits = hits;
  state.nearMisses = nearMisses;
  for (const hit of hits) {
    state.flattened[hit.slot] = state.round;
    state.flattenedAt[hit.slot] = impactLayout[hit.slot];
  }
  state.rolled = true;
  state.positions[slot] = landing;
  const nextGoal = state.reversed ? FINISH : 0;
  const canReverse = state.routeChanges < ROUTE_CHANGE_LIMIT && state.round >= state.nextRouteChange &&
    !state.positions.includes(nextGoal);
  const canRepeat = state.bonusPlayer !== slot;
  state.lastEvent = pickup || crushed || walkBlock || walkSlip !== null ? null
    : drawItem(state, slot, landing) ??
      applySurprise(state.positions, slot, origin, state.reversed, occupied, state.surprises, {
        canReverse, canRepeat, puddles: state.puddles, missingCells, carried
      });
  if (state.lastEvent?.reverseRoute) {
    state.reversed = !state.reversed;
    state.routeChanges += 1;
    state.nextRouteChange = state.round + ROUTE_CHANGE_COOLDOWN + 1;
  }
  const diceEffect = state.lastEvent?.diceEffect;
  if (diceEffect) activateDiceEffect(diceEffect, state.lastEvent.diceTurns);
  const effectMoves = state.lastEvent?.moves ?? [];
  const effectAbductions = abductAlongRoutes(state, effectMoves);
  for (const event of effectAbductions) {
    if (event.destination === null) continue;
    const move = effectMoves.find(entry => entry.slot === event.slot);
    move.to = state.positions[event.slot] = event.cell;
    state.lastEvent.positions[event.slot] = event.cell;
    state.lastEvent.slips = state.lastEvent.slips.filter(slip => slip.slot !== event.slot);
  }
  const effectBlocks = state.lastEvent?.blocks ?? [];
  const walkRecovery = (landing !== origin || walkBlock) && state.flattened[slot] !== null ? [slot] : [];
  for (const index of walkRecovery) state.flattened[index] = null;
  const effectSlots = new Set([...effectMoves, ...effectBlocks].map(move => move.slot));
  const effectRecovery = [...effectSlots].filter(index => state.flattened[index] !== null);
  for (const index of effectRecovery) state.flattened[index] = null;
  state.recoveries = { walk: walkRecovery, effect: effectRecovery };
  const effectDistance = Math.max(0, ...effectMoves.map(({ from, to, direct }) => direct ? 1 : Math.abs(to - from)));
  state.effectDuration = effectDistance * TURN_TIMING.step;
  const blocks = walkBlock ? [walkBlock] : effectBlocks;
  const slips = walkSlip !== null ? [{ slot, cell: walkSlip }] : state.lastEvent?.slips ?? [];
  state.slips = slips.map(({ slot, cell }) => ({
    slot, cell,
    message: `${state.players[slot].name} поскальзывается на клетке ${cell} и пропускает следующий ход.`
  }));
  const earnedExtraThrow = state.lastEvent?.extraThrow;
  state.lastAbductions = [...walkAbductions, ...effectAbductions];
  const passengers = liftedSlots(state);
  for (const { slot: passenger, destination } of state.lastAbductions) {
    if (destination === null) continue;
    state.flattened[passenger] = null;
    state.flattenedAt[passenger] = null;
  }
  const extraThrow = earnedExtraThrow && !passengers.has(slot) && !slips.some(slip => slip.slot === slot);
  for (const slip of slips) {
    if (slip.slot !== slot || !earnedExtraThrow) state.skipped.add(slip.slot);
  }
  state.bonusPlayer = extraThrow ? slot : null;
  const next = turnAfterThrow(slot, hits, state.positions, state.skipped, extraThrow, state.ufoSkips);
  rememberTurn(slot, roll, stride, origin, landing, blocks);
  state.activeReplay = {
    round: state.round, slot, roll, scale, taxis, initialPositions, initialEffects, initialFlattened, initialPins,
    landing, positions: state.positions.slice(), moves: effectMoves, hits, slips: state.slips,
    effects: itemEffects(state), abductions: state.lastAbductions.map(event => event.id),
    figures: state.players.map(player => player?.figure ?? null), reversed: direction < 0,
    finalReversed: state.reversed, puddles: state.puddles.slice(), walkBlock, effectBlocks,
    surprise: state.lastSurprise, recoveries: state.recoveries,
    diceDuration: state.diceDuration, effectDuration: state.effectDuration, firstThrow,
    dice: frames.filter((_, index) => index % 4 === 0 || index === frames.length - 1)
  };
  state.log = "";

  const goal = state.reversed ? 0 : FINISH;
  if (!crushed && !passengers.has(slot) && state.positions[slot] === goal) {
    state.winner = slot;
  } else {
    state.winner = effectMoves.find(move => move.slot !== slot && move.to === goal && !passengers.has(move.slot))?.slot ?? null;
  }
  if (state.winner !== null) state.winnerName = state.players[state.winner].name;
  scheduleTurn(origin, landing, firstThrow, next);
  broadcast();
}

app.use(express.static(path.join(__dirname, "public")));

const threeBuild = path.dirname(require.resolve("three"));
for (const file of ["three.module.js", "three.core.js"]) {
  const source = readFileSync(path.join(threeBuild, file));
  const compressed = gzipSync(source);
  app.get(`/vendor/three/${file}`, (request, response) => {
    response.type("js").vary("Accept-Encoding");
    if (request.acceptsEncodings("gzip", "identity") === "gzip") {
      response.set("Content-Encoding", "gzip").send(compressed);
    } else {
      response.send(source);
    }
  });
}
app.get("/vendor/three/RoundedBoxGeometry.js", (_request, response) => {
  response.sendFile(require.resolve("three/addons/geometries/RoundedBoxGeometry.js"));
});

app.get("/health", (_request, response) => response.json({ ok: true, game: "ТУПАЯ ИГРА" }));
app.post("/game/leave", express.text({ limit: "120b" }), (request, response) => {
  if (typeof request.body === "string" && request.body.length >= 8) releasePlayer(request.body);
  response.sendStatus(204);
});

io.on("connection", socket => {
  socket.emit("game:state", publicState());

  socket.on("game:join", payload => {
    const { pageId: token, name, figure } = payload || {};
    if (typeof token !== "string" || token.length < 8 || token.length > 100) {
      return fail(socket, "Обновите страницу, чтобы занять место.");
    }
    if (socket.data.token && socket.data.token !== token) {
      return fail(socket, "Этот браузер уже подключён к игре.");
    }

    socket.data.token = token;
    const previousSlot = getPlayer(socket);
    const slot = previousSlot >= 0 ? previousSlot : state.players.indexOf(null);
    if (slot < 0 || (previousSlot < 0 && state.started)) {
      socket.emit("game:joined", { slot: -1, state: publicState(), spectator: true });
      return;
    }

    if (previousSlot < 0) {
      if (!validFigure(figure)) return fail(socket, "Выберите фигурку.");
      state.players[slot] = { token, name: cleanName(name), figure, ready: false, items: [], taxis: 0 };
      state.positions[slot] = 0;
    }
    clearReconnectTimer(token);
    startIfReady();
    scheduleOpeningRoll();
    socket.emit("game:joined", { slot, state: publicState(), spectator: false });
    if (previousSlot < 0 && !state.started) io.emit("game:lobby-join");
    broadcast();
  });

  socket.on("game:figure", (figure, acknowledge) => {
    const reply = typeof acknowledge === "function" ? acknowledge : message => {
      if (message) fail(socket, message);
    };
    const slot = getPlayer(socket);
    if (slot < 0 || state.started) return reply("Фигурку можно выбрать в комнате до начала партии.");
    if (!validFigure(figure)) return reply("Выберите фигурку.");

    const player = state.players[slot];
    if (player.figure !== figure) {
      player.figure = figure;
      player.ready = false;
      broadcast();
    }
    reply();
  });

  socket.on("game:ready", ready => {
    const slot = getPlayer(socket);
    if (slot < 0 || state.started || typeof ready !== "boolean") return;
    state.players[slot].ready = ready;
    startIfReady();
    broadcast();
  });

  socket.on("game:rename", name => {
    const slot = getPlayer(socket);
    if (slot < 0) return;
    state.players[slot].name = cleanName(name);
    broadcast();
  });

  socket.on("game:use-item", (request, acknowledge) => {
    const reply = typeof acknowledge === "function" ? acknowledge : message => {
      if (message) fail(socket, message);
    };
    const slot = getPlayer(socket);
    if (slot < 0 || !state.started || state.winner !== null || state.turn !== slot || state.rolled) {
      return reply("Предмет можно использовать в свой ход до броска.");
    }
    const { item, cell } = typeof request === "string" ? { item: request } : request ?? {};
    if (typeof item !== "string" || !Object.hasOwn(items, item)) return reply("Этот предмет недоступен.");
    const inventory = state.players[slot].items;
    const index = inventory.indexOf(item);
    if (index < 0) return reply("Предмет уже использован.");
    const message = useItem(state, slot, item, cell);
    if (message) return reply(message);
    inventory.splice(index, 1);
    broadcast();
    reply();
  });

  socket.on("game:roll", aim => {
    const slot = getPlayer(socket);
    if (slot < 0) return fail(socket, "Сначала подключитесь к игре.");
    if (!state.started) return fail(socket, "Дождитесь, пока все игроки подтвердят готовность.");
    if (state.winner !== null) return fail(socket, "Партия закончилась. Начните заново.");
    if (slot !== state.turn) return fail(socket, "Сейчас ход другого игрока.");
    if (state.rolled) return fail(socket, "Кубик уже брошен. Дождитесь следующего хода.");
    if (!state.dicePose) return fail(socket, "Первый бросок начнётся автоматически.");
    rollTurn(slot, parseAim(aim));
  });

  socket.on("game:restart", () => {
    if (getPlayer(socket) < 0) return fail(socket, "Только игрок может перезапустить игру.");
    if (!state.started) return;
    clearTurnTimer();
    state = initialState(state.players);
    broadcast();
  });

  socket.on("disconnect", () => {
    const token = socket.data.token;
    const slot = getPlayer(socket);
    if (slot < 0 || [...io.sockets.sockets.values()].some(other => other.data.token === token)) return;
    if (state.turn === slot && !state.rolled) clearTurnTimer();
    clearReconnectTimer(token);
    reconnectTimers.set(token, setTimeout(() => releasePlayer(token), RECONNECT_MS));
    broadcast();
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`ТУПАЯ ИГРА запущена: http://localhost:${server.address().port}`);
});
