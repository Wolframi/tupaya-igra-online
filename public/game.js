"use strict";

const byId = id => document.getElementById(id);
const { figures, maxPlayers, items, diceEffectNames, pawnLayout } = GameShared;
let boardSize;
let lastCell;
let stops = [];
const initialPlayers = Array(maxPlayers).fill(null);
const nameInput = byId("my-name");
const socket = io({ autoConnect: false });
let state;
let slot = -1;
let joinPending = false;
let figurePending;
let itemPending;
let selectingCrane = false;
let toastTimer;

let registration;

const token = crypto.randomUUID?.() ?? Array.from(
  crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")
).join("");
nameInput.value = "";

const diceSounds = ["dice-impact", "dice-bounce", "dice-tap"];
const soundLevels = {
  "lobby-join": .46,
  "name-letter": .40,
  "figure-change": .52,
  "button-click": .65,
  "pawn-crushed": .72,
  "dice-impact": 1,
  "dice-bounce": 1,
  "dice-tap": 1
};
const audioDecoder = window.OfflineAudioContext ? new OfflineAudioContext(1, 1, 44100) : null;
const sounds = new Map();
if (audioDecoder) {
  for (const name of Object.keys(soundLevels)) {
    sounds.set(name, fetch(`/audio/${name}.mp3`)
      .then(response => response.ok ? response.arrayBuffer() : null)
      .then(bytes => bytes && audioDecoder.decodeAudioData(bytes))
      .catch(() => null));
  }
}
let audioContext;
let audioResume;

function enableSound(event) {
  if (!event.isTrusted || !audioDecoder || !window.AudioContext) return;
  audioContext ??= new AudioContext();
  if (audioContext.state !== "running") {
    audioResume ??= audioContext.resume().catch(() => {}).finally(() => { audioResume = undefined; });
  }
}

for (const event of ["pointerup", "keydown", "click"]) {
  document.addEventListener(event, enableSound, { capture: true });
}

async function playSound(name, { volume = 1, signal, at = performance.now(), maxDuration = Infinity } = {}) {
  if (!audioContext || document.hidden || signal?.aborted) return;
  const buffer = await sounds.get(name);
  if (audioContext.state !== "running") await audioResume;
  if (!buffer || audioContext.state !== "running" || document.hidden ||
      signal?.aborted || performance.now() - at > 300) return;
  const output = audioContext.getOutputTimestamp?.();
  const time = output?.performanceTime > 0
    ? output.contextTime + (at - output.performanceTime) / 1000
    : audioContext.currentTime + (at - performance.now()) / 1000;
  const start = Math.max(audioContext.currentTime, time);
  const end = time + maxDuration;
  if (end <= start) return;

  const source = audioContext.createBufferSource();
  const gain = audioContext.createGain();
  source.buffer = buffer;
  const level = volume * soundLevels[name];
  gain.gain.value = level;
  source.connect(gain).connect(audioContext.destination);
  if (signal) {
    const stop = () => source.stop();
    signal.addEventListener("abort", stop, { once: true });
    source.onended = () => signal.removeEventListener("abort", stop);
  }

  source.start(start);
  if (end < start + buffer.duration) {
    gain.gain.setValueAtTime(level, end - Math.min(.008, (end - start) / 2));
    gain.gain.linearRampToValueAtTime(0, end);
    source.stop(end);
  }
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function monster(figure) {
  const image = element("span", "monster");
  image.dataset.monster = figure;
  image.setAttribute("aria-hidden", "true");
  return image;
}

function renderFigureChoices() {
  const choices = Object.entries(figures).map(([figure, label]) => {
    const option = element("label", "figure-option");
    const radio = element("input");
    radio.type = "radio";
    radio.name = "figure";
    radio.value = figure;
    radio.setAttribute("aria-label", label);
    const choice = element("span", "figure-choice");
    choice.append(monster(figure));
    option.append(radio, choice);
    return option;
  });
  byId("figures").append(...choices);
}
renderFigureChoices();

const boardTiles = byId("trail-stops");
const boardPieces = Array(maxPlayers).fill(null);
const pawnHeadings = Array(maxPlayers).fill(0);
function columnOf(cell, size) {
  const band = Math.floor(cell / size);
  const offset = cell % size;
  return band % 2 === 0 ? offset : size - 1 - offset;
}

function createBoard(size) {
  boardSize = size;
  lastCell = size ** 2 - 1;
  const board = byId("board");
  board.dataset.boardSize = size;
  board.style.setProperty("--board-size", size);
  stops = Array.from({ length: lastCell + 1 }, (_, cell) => {
    const band = Math.floor(cell / size);
    const column = columnOf(cell, size);
    const row = size - band;
    const stop = element("li", "stop");
    stop.style.gridArea = row + " / " + (column + 1);
    stop.dataset.cell = cell;
    if ((row + column) % 2 === 0) stop.classList.add("alternate-tile");
    stop.append(element("span", "stop-face"), element("span", "stop-number", cell));
    const label = cell === 0 || cell === lastCell ? element("span", "stop-label") : null;
    if (label) {
      const confetti = element("span", "finish-confetti");
      confetti.setAttribute("aria-hidden", "true");
      stop.append(label, confetti);
    }
    const puddle = element("span", "water-puddle");
    puddle.hidden = true;
    puddle.setAttribute("role", "img");
    puddle.setAttribute("aria-label", `Лужа на клетке ${cell}`);
    const pieces = element("div", "stop-pieces");
    const build = element("button", "crane-cell");
    build.type = "button";
    build.setAttribute("aria-label", `Строить на клетке ${cell}`);
    build.hidden = true;
    stop.append(puddle, pieces, build);
    return { stop, pieces, puddle, label, build };
  });
  boardTiles.replaceChildren(...stops.map(({ stop }) => stop));
}

function renderPuddles(puddles, animate) {
  const counts = new Map();
  for (const { cell } of puddles) counts.set(cell, (counts.get(cell) ?? 0) + 1);
  stops.forEach(({ stop, puddle }, cell) => {
    const count = counts.get(cell) ?? 0;
    const newSpill = count > Number(puddle.dataset.spills ?? 0);
    puddle.hidden = count === 0;
    stop.classList.toggle("is-wet", count > 0);
    puddle.dataset.spills = count;
    if (!newSpill || !animate || reduction.matches || typeof puddle.animate !== "function") return;
    for (const animation of puddle.getAnimations()) animation.cancel();
    puddle.animate([
      { backgroundPosition: "0 0", offset: 0, easing: "steps(1, jump-end)" },
      { backgroundPosition: "50% 0", offset: .24, easing: "steps(1, jump-end)" },
      { backgroundPosition: "100% 0", offset: .47, easing: "steps(1, jump-end)" },
      { backgroundPosition: "0 100%", offset: .74 },
      { backgroundPosition: "0 100%", offset: 1 }
    ], { duration: 520 });
  });
}

function pointOnCell(cell, [x, y], bounds) {
  const box = stops[cell].stop.getBoundingClientRect();
  return {
    x: (box.left + box.width * x - bounds.left) * 100 / bounds.width,
    y: (box.top + box.height * y - bounds.top) * 100 / bounds.height
  };
}

function createPiece(players, index) {
  const player = players[index];
  const piece = element("span", "piece");
  piece.dataset.figure = player.figure;
  piece.style.setProperty("--pawn-heading", `${pawnHeadings[index]}deg`);
  const description = "Фигурка игрока " + player.name;
  piece.title = description;
  piece.setAttribute("role", "img");
  piece.setAttribute("aria-label", description);
  piece.append(monster(player.figure));
  return piece;
}

function visiblePositions(positions, passengers) {
  return positions.map((cell, slot) => passengers.has(slot) ? null : cell);
}

function renderBoard(players, positions, event, moving, flattened, pins, reversed, winner) {
  const layout = pawnLayout(positions, pins);
  stops.forEach(({ stop, label }, cell) => {
    if (label) {
      const start = cell === (reversed ? lastCell : 0);
      stop.classList.toggle("start", start);
      stop.classList.toggle("finish", !start);
      stop.classList.toggle("route-flipped", Boolean(event?.reverseRoute));
      stop.classList.toggle("victory", !start && winner !== null);
      label.textContent = start ? "Старт" : "Финиш";
    }
  });
  players.forEach((player, index) => {
    if (!player || positions[index] === null || moving?.has(index)) {
      boardPieces[index]?.remove();
      if (!player) pawnHeadings[index] = 0;
      return;
    }
    const tile = stops[positions[index]]?.pieces;
    if (!tile) return;
    const key = JSON.stringify([player.name, player.figure]);
    if (boardPieces[index]?.dataset.player !== key) {
      boardPieces[index]?.remove();
      boardPieces[index] = createPiece(players, index);
      boardPieces[index].dataset.player = key;
    }
    const piece = boardPieces[index];
    const { x, y, size } = layout[index];
    piece.style.left = x * 100 + "%";
    piece.style.top = y * 100 + "%";
    piece.style.width = size * 100 + "%";
    piece.style.setProperty("--piece-depth", Math.round(y * 100));
    if (!pins?.[index]) pawnHeadings[index] = forwardHeading(positions[index], reversed, pawnHeadings[index]);
    piece.style.setProperty("--pawn-heading", `${pawnHeadings[index]}deg`);
    piece.classList.toggle("is-crushed", Boolean(flattened?.[index]));
    if (piece.parentNode !== tile) tile.append(piece);
  });
}

function renderPlayers(players, positions, active, started) {
  const rows = players.flatMap((player, index) => {
    if (!player) return [];
    const isActive = index === active;
    const row = element("li", isActive ? "player active" : "player");
    const avatar = element("span", "player-avatar");
    avatar.setAttribute("role", "img");
    avatar.setAttribute("aria-label", figures[player.figure]);
    avatar.append(monster(player.figure));
    const name = element("strong", "player-name", player.name);
    if (slot === index) name.append(" ", element("span", "player-self", "· вы"));
    if (started && player.taxis) {
      const taxi = element("span", "player-taxi item-art");
      taxi.dataset.item = "autopilot";
      taxi.setAttribute("role", "img");
      taxi.setAttribute("aria-label", `Автопилот · машин ${player.taxis}`);
      taxi.title = "Автопилот включён";
      name.append(taxi);
    }
    row.append(avatar, name);

    if (!player.connected || !started || isActive) {
      const status = !player.connected ? "Не в сети" : started ? "Ходит" : player.ready ? "Готов к игре" : "Ждём подтверждения";
      const badge = element("span", "player-status", status);
      badge.classList.toggle("confirmed", player.connected && (isActive || (!started && player.ready)));
      row.append(badge);
    }
    if (started) row.append(element("span", "position", "Клетка " + positions[index]));
    return [row];
  });
  setText("player-count", `${rows.length} / ${maxPlayers}`);
  byId("players-empty").hidden = Boolean(rows.length);
  byId("players").replaceChildren(...rows);
}

const die = byId("die");
const diceLaunch = byId("dice-launch");
const launchSurface = diceLaunch.querySelector(".launch-die-surface");
const launchDie = launchSurface.querySelector(".die");
launchDie.append(...Array.from(die.children, face => face.cloneNode()));
const boardRoll = byId("board-roll");
const boardDice = byId("board-dice");
const diceStage = byId("dice-stage");
const dieShadow = byId("die-shadow");
const diceCanvas = byId("dice-canvas");
const reduction = matchMedia("(prefers-reduced-motion: reduce)");
const minimumFearLead = 175;
const launchPose = [0, 0, 0, 0, 0, 0, 1];
let preparingDiceScene = false;
let diceScene;
let diceResize;
let lastHistory;
let rollDeadline = 0;
let countdownTimer;
let rollRequested = false;
let diceGesture;
let turnPlayback = null;
let presentedState;

function prepareDiceScene() {
  if (reduction.matches || preparingDiceScene) return;
  preparingDiceScene = true;
  import("./dice-scene.mjs")
    .then(({ createDiceScene }) => createDiceScene(diceCanvas))
    .then(scene => {
      diceScene = scene;
      if (!turnPlayback) render();
    })
    .catch(() => { preparingDiceScene = false; });
}

function hidePhysicalDie() {
  diceCanvas.hidden = true;
  diceScene?.clearHighlight();
  diceCanvas.parentElement?.removeAttribute("data-renderer");
}

function showPhysicalDie(container) {
  if (diceCanvas.parentElement !== container) {
    diceCanvas.parentElement?.removeAttribute("data-renderer");
    container.prepend(diceCanvas);
  }
  container.dataset.renderer = "webgl";
  diceCanvas.hidden = false;
}

function diceOffset([x, , z]) {
  return [x / boardSize, z / boardSize];
}

function restingDiePoint(pose) {
  const board = boardDice.getBoundingClientRect();
  const [x, y] = diceOffset(pose);
  return { x: board.left + board.width * (.5 + x), y: board.top + board.height * (.5 + y) };
}

function diceTravel([x, y]) {
  return `translate3d(calc(-50% + var(--dice-area) * ${x}), calc(-50% + var(--dice-area) * ${y}), 0)`;
}

function diceGroundClearance([, height, , x, y, z, w], scale) {
  // Project the beveled collider onto the board normal to find its lowest point.
  const a = Math.abs(2 * (x * y + z * w));
  const b = Math.abs(1 - 2 * (x * x + z * z));
  const c = Math.abs(2 * (y * z - x * w));
  const reach = .28 * (a + b + c) + .06 * Math.max(a, b, c);
  return Math.max(0, height - reach * scale);
}

function diceAirScale(pose, scale) {
  return 1 + Math.min(.25, diceGroundClearance(pose, scale) * .2);
}

function diceTurn([, , , x, y, z, w]) {
  // Convert Cannon's up axis and face orientation to CSS's screen coordinates.
  const axisLength = Math.hypot(x, y, z);
  const angle = 2 * Math.atan2(axisLength, w);
  return axisLength ? `rotate3d(${-x}, ${-z}, ${-y}, ${angle}rad) rotateZ(90deg)` : "rotateZ(90deg)";
}

function placeDice(pose, scale) {
  const [x, y] = diceOffset(pose);
  boardDice.style.setProperty("--dice-scale", scale);
  boardDice.style.setProperty("--die-x", `${50 + x * 100}%`);
  boardDice.style.setProperty("--die-y", `${50 + y * 100}%`);
  diceStage.style.transform = `${diceTravel([x, y])} scale(${diceAirScale(pose, scale)})`;
  die.style.transform = diceTurn(pose);
}

function cancelDiceResize() {
  const animation = diceResize;
  diceResize = undefined;
  animation?.cancel();
}

function showBoardDie(pose, active = false, scale = 1) {
  const previousScale = Number(boardDice.style.getPropertyValue("--dice-scale"));
  const previousTransform = diceStage.style.transform;
  const resizing = !boardDice.hidden && previousScale > 0 && previousScale !== scale &&
    !reduction.matches && !document.hidden && typeof diceStage.animate === "function";
  boardDice.hidden = !pose;
  if (!pose) {
    cancelDiceResize();
    boardDice.removeAttribute("data-active");
    if (diceCanvas.parentElement === diceStage) hidePhysicalDie();
    return;
  }
  placeDice(pose, scale);
  if (resizing) {
    cancelDiceResize();
    // Both renderers and the shadow inherit the change on their shared stage.
    const animation = diceStage.animate([
      { transform: `${previousTransform} scale(${previousScale / scale})` },
      { transform: `${diceStage.style.transform} scale(1)` }
    ], { duration: state?.timing?.resize ?? 520, easing: "ease-in-out", fill: "backwards" });
    diceResize = animation;
    animation.onfinish = () => {
      if (diceResize !== animation) return;
      diceResize = undefined;
      if (!turnPlayback) render();
    };
  }
  active = active && !diceResize;
  boardDice.toggleAttribute("data-active", active);
  if (!reduction.matches && diceScene?.available) {
    showPhysicalDie(diceStage);
    if (diceScene.show(pose, active)) return;
  }
  hidePhysicalDie();
}

function spinPhysicalDie(playback, container, poses, movement) {
  showPhysicalDie(container);
  return diceScene.play(poses, movement, playback.controller.signal).then(completed => {
    if (!completed && turnPlayback === playback && diceCanvas.parentElement === container) hidePhysicalDie();
    return completed;
  });
}

async function launchDice(playback, frames) {
  const duration = playback.timing.launch;
  const source = launchSurface.getBoundingClientRect();
  if (!playback.motion || !source.width) {
    await pause(playback, duration);
    return false;
  }
  const [pose, nextPose] = frames;
  const board = boardTiles.getBoundingClientRect();
  const [targetX, targetY] = diceOffset(pose);
  const size = source.width;
  const x = source.left + source.width / 2;
  const y = source.top + source.height / 2;
  const dx = board.left + 2 + (board.width - 4) * (.5 + targetX) - x;
  const dy = board.top + 2 + (board.height - 4) * (.5 + targetY) - y;
  const pixelsPerUnit = (board.width - 4) / boardSize;
  const dieScale = playback.diceScale;
  const scale = pixelsPerUnit * .68 * dieScale * diceAirScale(pose, dieScale) / size;
  const distance = Math.hypot(dx, dy);
  const lift = Math.min(80, distance * .35);
  const handoff = pixelsPerUnit * duration * (frames.length - 1) / playback.timing.dice;
  const driftX = (nextPose[0] - pose[0]) * handoff;
  const driftY = (nextPose[2] - pose[2]) * handoff;
  const carry = Math.min(1, distance / (2 * Math.hypot(driftX, driftY) || 1));
  // Follow the initial simulated velocity into the board without a long detour.
  const flight = Array.from({ length: 19 }, (_, index) => {
    const progress = index / 18;
    const remaining = 1 - progress;
    const start = 3 * remaining * remaining * progress;
    const end = 3 * remaining * progress * progress;
    const arrival = progress ** 3;
    const x = start * (dx * .35 - Math.min(35, Math.abs(dy) * .12)) +
      end * (dx - driftX * carry / 3) + arrival * dx;
    const y = start * (dy * .35 - lift) + end * (dy - driftY * carry / 3) + arrival * dy;
    return {
      transform: `translate3d(${x}px, ${y}px, 0) scale(${.7 + (scale - .7) * progress})`,
      opacity: Math.min(1, progress * 7)
    };
  });
  const flightPoses = [launchPose, pose];
  const useWebGL = diceScene?.available;
  const options = { duration, fill: "both" };
  const movement = launchSurface.animate(flight, options);
  const rotation = launchDie.animate(flightPoses.map(pose => ({ transform: diceTurn(pose) })), options);
  try {
    const [, , completed] = await Promise.all([
      waitForAnimation(playback, movement),
      waitForAnimation(playback, rotation),
      useWebGL && spinPhysicalDie(playback, launchSurface, flightPoses, movement)
    ]);
    return completed;
  } finally {
    movement.cancel();
    rotation.cancel();
  }
}

function playDiceSounds(playback, floorSounds, duration, startedAt) {
  const impacts = [];
  for (const { progress, volume } of floorSounds) {
    const time = duration * progress;
    // Contacts a few frames apart can come from the same landing.
    if (impacts.length && time - impacts.at(-1).time < 40) continue;
    impacts.push({ time, volume });
    if (impacts.length === diceSounds.length) break;
  }
  for (const [index, { time, volume }] of impacts.entries()) {
    const next = impacts[index + 1];
    playSound(diceSounds[index], {
      volume: Math.sqrt(volume),
      signal: playback.controller.signal,
      at: startedAt + time,
      maxDuration: next ? (next.time - time) / 1000 : Infinity
    });
  }
}

async function animateDice(playback, frames, floorSounds, useWebGL = true) {
  const duration = playback.timing.dice - playback.diceDelay;
  const scale = playback.diceScale;
  if (playback.motion && playback.diceDelay) {
    showBoardDie(frames[0], false, scale);
    await pause(playback, playback.diceDelay);
    if (turnPlayback !== playback) return;
  }

  if (!playback.motion) {
    playDiceSounds(playback, floorSounds, duration, performance.now());
    return pause(playback, duration);
  }

  boardDice.hidden = false;
  placeDice(frames.at(-1), scale);
  const samples = frames.length > 1 ? frames : [frames[0], frames[0]];
  const options = { duration, fill: "backwards" };
  const movement = diceStage.animate(samples.map(pose => ({
    transform: `${diceTravel(diceOffset(pose))} scale(${diceAirScale(pose, scale)})`
  })), options);
  movement.ready.then(() => playDiceSounds(playback, floorSounds, duration, movement.startTime), () => {});
  const moving = waitForAnimation(playback, movement);
  const rotating = playFrames(playback, die, samples.map(pose => ({ transform: diceTurn(pose) })), options);
  const shadow = playFrames(playback, dieShadow, samples.map(pose => {
    const gap = diceGroundClearance(pose, scale);
    return {
      translate: `calc(var(--die-size) * ${gap * .24}) calc(var(--die-size) * ${gap * .18})`,
      scale: 1 + gap * .33,
      opacity: 1 / (1 + gap * 1.8)
    };
  }), options);
  const physical = useWebGL && diceScene?.available;
  if (!physical) hidePhysicalDie();
  return Promise.all([
    moving, rotating, shadow,
    physical && spinPhysicalDie(playback, diceStage, frames, movement)
  ]);
}

function renderRollHistory(visible) {
  const history = visible?.history.slice(0, 4) ?? [];
  byId("roll-history").hidden = !history.length;

  const signature = JSON.stringify(history);
  if (signature === lastHistory) return;
  lastHistory = signature;
  const list = byId("recent-turns");
  list.hidden = !history.length;
  list.replaceChildren(...history.map(({ name, roll, landing, destination, dropCell, surprise, abduction }) => {
    const row = element("li", "recent-turn");
    const number = element("span", "recent-number", roll);
    number.title = "Выпало " + roll;
    const nameLabel = element("strong", "recent-name", name);
    nameLabel.title = abduction || surprise?.description || surprise?.name || name;
    row.append(number, nameLabel, element("span", "recent-cell", `→ ${dropCell ?? destination ?? landing}`));
    return row;
  }));
}

function describeRoll(roll, stride) {
  return stride ? `${roll} (×2)` : String(roll);
}

function renderLastSurprise(surprise) {
  const note = byId("surprise-note");
  if (!surprise) {
    note.hidden = true;
    return;
  }
  setText("surprise-title", surprise.item ? items[surprise.item] : surprise.name);
  const moves = surprise.moves.map(({ name, from, to }) => `${name}: ${from} → ${to}.`);
  setText("surprise-outcome", surprise.description ?? (moves.join(" ") || "Фишки остались на месте."));
  note.hidden = false;
}

function pawnPoint(cell, placement, bounds) {
  const tile = stops[cell].pieces.getBoundingClientRect();
  const x = tile.left + tile.width * placement.x;
  const y = tile.top + tile.height * placement.y;
  return {
    x: (x - bounds.left) * 100 / bounds.width,
    y: (y - bounds.top) * 100 / bounds.height,
    width: tile.width * placement.size * 100 / bounds.width
  };
}

function pawnFrame(point) {
  return { left: point.x + "%", top: point.y + "%", width: point.width + "%" };
}

function walkDetour(start, end, obstacle) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (!length) return [];
  const x = obstacle.x - start.x;
  const y = obstacle.y - start.y;
  const along = (x * dx + y * dy) / (length * length);
  const side = (dx * y - dy * x) / length;
  const cellSize = 100 / boardSize;
  const clearance = obstacle.width ? end.width * .53 + obstacle.width * .49 : cellSize * .82;
  if (along <= .1 || along >= .9 || Math.abs(side) >= clearance) return [];

  const limit = cellSize * (obstacle.width ? .42 : .2);
  const nudge = Math.min(limit, (clearance - Math.abs(side)) * (obstacle.width ? 1 : .7)) * (side < 0 ? -1 : 1);
  const closest = Math.max(.24, Math.min(.76, along));
  const edge = cellSize * .22;
  const withinBoard = coordinate => Math.max(edge, Math.min(100 - edge, coordinate));
  return [[closest / 2, .35], [closest, 1], [(closest + 1) / 2, .35]].map(([offset, bend]) => ({
    ...pawnFrame({
      x: withinBoard(start.x + dx * offset + dy / length * nudge * bend),
      y: withinBoard(start.y + dy * offset - dx / length * nudge * bend),
      width: start.width + (end.width - start.width) * offset
    }),
    offset
  }));
}

function pawnHeading(from, to) {
  const dx = columnOf(to, boardSize) - columnOf(from, boardSize);
  const dy = Math.floor(from / boardSize) - Math.floor(to / boardSize);
  // The sprites face toward the bottom edge at zero degrees.
  return Math.atan2(-dx, dy) * 180 / Math.PI;
}

function forwardHeading(cell, reversed, heading) {
  const next = cell + (reversed ? -1 : 1);
  return next < 0 || next > lastCell ? heading : nearestHeading(heading, pawnHeading(cell, next));
}

function nearestHeading(heading, next) {
  return next + 360 * Math.round((heading - next) / 360);
}

function walkFrames(playback, to, index, bounds, direct, diePoint, distances) {
  const from = visiblePositions(playback.positions, playback.passengers);
  to = visiblePositions(to, playback.passengers);
  const start = from[index];
  const change = to[index] - start;
  const distance = direct ? 1 : Math.abs(change);
  const step = direct ? change : Math.sign(change);
  let heading = pawnHeadings[index];
  const originalLayout = pawnLayout(from, playback.pins);
  let startPoint = pawnPoint(start, originalLayout[index], bounds);
  const movement = [{ ...pawnFrame(startPoint), offset: 0 }];
  const endLayout = pawnLayout(to, playback.pins);
  const frozen = from.flatMap((position, slot) => slot !== index && playback.flattened[slot] && position !== null
    ? [pawnPoint(position, originalLayout[slot], bounds)] : []);
  const sprites = [];
  const ready = 'url("monsters-overhead.webp")';
  const stepLeft = 'url("monsters-step-left.webp")';
  const stepRight = 'url("monsters-step-right.webp")';

  for (let stride = 0; stride < distance; stride++) {
    const previous = start + step * stride;
    const cell = previous + step;
    const landing = from.slice();
    landing[index] = cell;
    const finalStep = cell === to[index];
    const endPoint = pawnPoint(cell, (finalStep ? endLayout : pawnLayout(landing, playback.pins))[index], bounds);
    const crossing = from.some((position, slot) => {
      if (slot === index || position === null || playback.flattened[slot]) return false;
      if (distances[slot]) return Math.sign(to[slot] - position) === -Math.sign(step) &&
        Math.min(position, to[slot]) <= Math.max(previous, cell) && Math.max(position, to[slot]) >= Math.min(previous, cell);
      return position === cell || position === previous;
    });
    const detour = frozen.map(point => walkDetour(startPoint, endPoint, point)).find(frames => frames.length) ??
      (diePoint ? walkDetour(startPoint, endPoint, diePoint) : []);
    if (crossing && !detour.length) {
      const dx = endPoint.x - startPoint.x;
      const dy = endPoint.y - startPoint.y;
      const length = Math.hypot(dx, dy) || 1;
      const clearance = endPoint.width * .35 / length;
      detour.push({ ...pawnFrame({
        x: (startPoint.x + endPoint.x) / 2 - dy * clearance,
        y: (startPoint.y + endPoint.y) / 2 + dx * clearance,
        width: endPoint.width
      }), offset: .5 });
    }
    for (const frame of detour) {
      movement.push({ ...frame, offset: (stride + frame.offset) / distance });
    }
    movement.push({ ...pawnFrame(endPoint), offset: (stride + 1) / distance });
    startPoint = endPoint;

    const next = pawnHeading(previous, cell);
    const original = `${heading}deg`;
    // Choose the closest equivalent angle so each pivot takes the shorter route.
    heading = nearestHeading(heading, next);
    const rotate = `${heading}deg`;
    sprites.push(
      { backgroundImage: ready, rotate: original, transform: "none", offset: stride / distance, easing: "ease-out" },
      { backgroundImage: ready, rotate, transform: "none", offset: (stride + .14) / distance, easing: "ease-out" },
      { backgroundImage: stepLeft, rotate, transform: "rotate(-4deg)", offset: (stride + .29) / distance, easing: "ease-in" },
      { backgroundImage: ready, rotate, transform: "none", offset: (stride + .52) / distance, easing: "ease-out" },
      { backgroundImage: stepRight, rotate, transform: "rotate(4deg)", offset: (stride + .77) / distance, easing: "ease-in" }
    );
  }

  sprites.push({ backgroundImage: ready, rotate: `${heading}deg`, transform: "none", offset: 1 });
  return { movement, sprites, heading };
}

function waitForAnimation(playback, animation) {
  playback.animations.add(animation);
  return animation.finished.catch(() => {}).finally(() => playback.animations.delete(animation));
}

function playFrames(playback, node, frames, options) {
  return waitForAnimation(playback, node.animate(frames, options));
}

function pause(playback, duration) {
  return new Promise(resolve => {
    const signal = playback.controller.signal;
    if (signal.aborted) return resolve();
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    const timer = setTimeout(done, duration);
    signal.addEventListener("abort", done, { once: true });
  });
}

async function animatePawns(playback, target, duration, { directSlot = null, diePose = null, slips = [] } = {}) {
  const layer = byId("moving-pieces");
  const bounds = layer.getBoundingClientRect();
  const from = visiblePositions(playback.positions, playback.passengers);
  const arrival = visiblePositions(target, playback.passengers);
  const previousStep = index => index === directSlot ? from[index] : target[index] - Math.sign(target[index] - from[index]);
  if (!playback.motion || !bounds.width || !bounds.height) {
    await pause(playback, duration);
    if (turnPlayback !== playback) return;
    if (!slips.length) return;
    playback.positions = target;
    return Promise.all(slips.map(slip => animateSlip(playback, slip)));
  }
  const dieCenter = diePose && restingDiePoint(diePose);
  const diePoint = dieCenter && {
    x: (dieCenter.x - bounds.left) * 100 / bounds.width,
    y: (dieCenter.y - bounds.top) * 100 / bounds.height
  };
  const startLayout = pawnLayout(from, playback.pins);
  const endLayout = pawnLayout(arrival, playback.pins);
  const distances = from.map((cell, index) => {
    if (cell === arrival[index] || cell === null) return 0;
    return index === directSlot ? 1 : Math.abs(target[index] - cell);
  });
  const longest = Math.max(...distances);
  const stepDuration = longest ? duration / longest : 0;
  const passing = new Map();
  from.forEach((cell, index) => {
    if (cell === null || distances[index] || playback.flattened[index]) return;
    from.forEach((origin, other) => {
      const distance = Math.abs(cell - origin);
      if (!distances[other] || other === directSlot || !distance ||
          Math.sign(cell - origin) !== Math.sign(target[other] - origin) || distance >= distances[other]) return;
      const previous = cell - Math.sign(cell - origin);
      const start = pointOnCell(previous, [.5, .5], bounds);
      const end = pointOnCell(cell, [.5, .5], bounds);
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const length = Math.hypot(dx, dy) || 1;
      const offset = (distance - .12) / longest;
      const sidestep = pawnPoint(cell, startLayout[index], bounds).width * .53;
      const pass = { offset, x: dy / length * sidestep, y: -dx / length * sidestep };
      if (!passing.has(index) || passing.get(index).offset > offset) passing.set(index, pass);
    });
  });
  const moving = playback.players.flatMap((player, index) => {
    if (!player || from[index] === null || playback.flattened[index]) return [];
    const start = startLayout[index];
    const end = endLayout[index];
    return distances[index] || passing.has(index) || start.x !== end.x || start.y !== end.y ? [index] : [];
  });
  playback.moving = new Set(moving);
  render();

  await Promise.all(moving.map(async index => {
    const piece = createPiece(playback.players, index);
    piece.classList.toggle("is-crushed", playback.flattened[index]);
    layer.append(piece);
    const first = pawnPoint(from[index], startLayout[index], bounds);
    const last = pawnPoint(target[index], endLayout[index], bounds);
    let frames;
    let sprites;
    let heading = pawnHeadings[index];
    let easing = "ease-in-out";
    let moveDuration = stepDuration;
    let delay = 0;
    if (distances[index]) {
      ({ movement: frames, sprites, heading } = walkFrames(playback, target, index, bounds, index === directSlot, diePoint, distances));
      easing = "linear";
      moveDuration *= distances[index];
    } else if (passing.has(index)) {
      const { offset, x, y } = passing.get(index);
      const delta = .55 / longest;
      frames = [
        { ...pawnFrame(first), offset: 0 },
        { ...pawnFrame(first), offset: Math.max(0, offset - delta) },
        { ...pawnFrame({ ...first, x: first.x + x, y: first.y + y }), offset },
        { ...pawnFrame(first), offset: Math.min(1, offset + delta) },
        { ...pawnFrame(last), offset: 1 }
      ];
      moveDuration = duration;
    } else {
      frames = [pawnFrame(first), pawnFrame(last)];
      const morePawns = target.filter(cell => cell === target[index]).length > from.filter(cell => cell === from[index]).length;
      if (morePawns) delay = Math.max(0, duration - stepDuration);
      if (stepDuration) {
        const lean = Math.sign(last.x - first.x) * 9;
        sprites = [
          { transform: "none", offset: 0 },
          { transform: `rotate(${-lean / 2}deg)`, offset: .19 },
          { transform: `translateY(-9%) rotate(${lean}deg)`, offset: .47 },
          { transform: "none", offset: 1 }
        ];
      }
    }
    const animations = [playFrames(playback, piece, frames, { duration: moveDuration, delay, fill: "both", easing })];
    if (sprites && !playback.flattened[index]) {
      animations.push(playFrames(playback, piece.firstElementChild, sprites, { duration: moveDuration, delay }));
    }
    await Promise.all(animations);
    if (turnPlayback !== playback) return;
    piece.style.setProperty("--pawn-heading", `${heading}deg`);
    const slip = slips.find(entry => entry.slot === index);
    if (slip) await animateSlip(playback, slip, piece.firstElementChild, previousStep(index));
    if (turnPlayback !== playback) return;
    const forward = forwardHeading(target[index], playback.reversed, heading);
    if (forward !== heading) {
      await playFrames(playback, piece.firstElementChild, [{ rotate: `${heading}deg` }, { rotate: `${forward}deg` }],
        { duration: playback.timing.face, easing: "ease-out", fill: "forwards" });
    }
    if (turnPlayback !== playback) return;
    pawnHeadings[index] = forward;
    piece.style.setProperty("--pawn-heading", `${forward}deg`);
  }));
  if (turnPlayback === playback) layer.replaceChildren();
}

function tryMovingDie(playback, piece, { from, slot }, pose) {
  const tile = stops[from].pieces.getBoundingClientRect();
  const pawn = piece.getBoundingClientRect();
  const dieCenter = restingDiePoint(pose);
  const dx = dieCenter.x - pawn.left - pawn.width / 2;
  const dy = dieCenter.y - pawn.top - pawn.height / 2;
  const distance = Math.hypot(dx, dy);
  const dieWidth = diceStage.getBoundingClientRect().width;
  const gap = dieWidth * .48 + pawn.width * .44;
  const reach = Math.min(tile.width * .78, Math.max(0, distance - gap));
  const unitX = dx / Math.max(distance, 1);
  const unitY = dy / Math.max(distance, 1);
  const start = pawnHeadings[slot];
  const original = `${start}deg`;
  const faceDie = `${nearestHeading(start, Math.atan2(-dx, dy) * 180 / Math.PI)}deg`;
  const ready = 'url("monsters-overhead.webp")';
  const step = 'url("monsters-step-left.webp")';
  const push = 'url("monsters-push-overhead.webp")';
  const spriteFrames = [
    { backgroundImage: ready, rotate: original, transform: "none", offset: 0 },
    { backgroundImage: ready, rotate: faceDie, transform: "none", offset: .14 },
    { backgroundImage: step, rotate: faceDie, transform: "scale(1.05)", offset: .25 },
    { backgroundImage: push, rotate: faceDie, transform: "scale(.94, 1.09)", offset: .43 },
    { backgroundImage: push, rotate: faceDie, transform: "scale(1.03, .96)", offset: .53 },
    { backgroundImage: push, rotate: faceDie, transform: "scale(.92, 1.12)", offset: .65 },
    { backgroundImage: ready, rotate: faceDie, transform: "scale(1.08, .94)", offset: .77 },
    { backgroundImage: step, rotate: faceDie, transform: "none", offset: .86 },
    { backgroundImage: ready, rotate: original, transform: "none", offset: 1 }
  ];
  const movement = [[0, 0], [0, .14], [.83, .33], [1, .43], [.93, .53], [1, .65], [.7, .77], [0, 1]]
    .map(([amount, offset]) => ({ translate: `${unitX * reach * amount}px ${unitY * reach * amount}px`, offset, easing: "ease-in-out" }));
  const options = { duration: playback.timing.block };
  const animation = Promise.all([
    playFrames(playback, piece, movement, options),
    playFrames(playback, piece.firstElementChild, spriteFrames, options)
  ]);
  const nudge = distance - reach <= gap + tile.width * .06
    ? { x: unitX * dieWidth * .08, y: unitY * dieWidth * .08 } : null;
  return { animation, nudge };
}

function animateBlocked(playback, blocks, pose) {
  playback.phase = "blocked";
  playback.blocks = blocks;
  render();
  if (!playback.motion) return pause(playback, playback.timing.block);
  const attempts = blocks.flatMap(block => {
    const piece = boardPieces[block.slot];
    if (block.reason === "ufo") {
      if (!piece?.isConnected) return [];
      const animation = playFrames(playback, piece, [{ scale: "1" }, { scale: ".87 1.12" }, { scale: "1" }],
        { duration: playback.timing.block, easing: "ease-in-out" });
      return [{ animation }];
    }
    return piece?.isConnected ? [tryMovingDie(playback, piece, block, pose)] : [];
  });
  if (!attempts.length) return pause(playback, playback.timing.block);
  const animations = attempts.map(({ animation }) => animation);
  const nudge = attempts.find(attempt => attempt.nudge)?.nudge;
  if (nudge) {
    const jolts = [[0, 0], [0, .41], [.72, .46], [0, .55], [0, .63], [1, .68], [-.2, .75], [0, .83], [0, 1]]
      .map(([amount, offset]) => ({ translate: `${amount * nudge.x}px ${amount * nudge.y}px`, offset, easing: "ease-out" }));
    animations.push(playFrames(playback, diceStage, jolts, { duration: playback.timing.block }));
  }
  return Promise.all(animations);
}

async function recoverPawns(playback, slots) {
  for (const slot of slots) playback.flattened[slot] = false;
  playback.phase = "recover";
  render();
  await pause(playback, playback.timing.recovery);
  if (turnPlayback === playback) for (const slot of slots) playback.pins[slot] = null;
}

function clearTurnLayers() {
  byId("moving-pieces").replaceChildren();
}

function cancelPlayback() {
  if (!turnPlayback) return;
  const interrupted = turnPlayback;
  turnPlayback = null;
  interrupted.controller.abort();
  for (const animation of interrupted.animations) animation.cancel();
  clearTurnLayers();
}

function animateFear(playback, piece, pose, lead, hit) {
  const duckAt = hit ? lead * .86 : lead + 30;
  const releaseAt = lead + 560;
  const duration = hit ? lead + 155 : releaseAt + 310;
  const sprite = piece.firstElementChild;

  const [x, y] = diceOffset(pose);
  const board = boardDice.getBoundingClientRect();
  const bounds = piece.getBoundingClientRect();
  const dx = bounds.left + bounds.width / 2 - (board.left + board.width * (.5 + x));
  const dy = bounds.top + bounds.height / 2 - (board.top + board.height * (.5 + y));
  const distance = Math.max(bounds.width / 2, Math.hypot(dx, dy), 1);
  const awayX = dx / distance;
  const awayY = dy / distance;
  const neutral = { translate: "0 0", rotate: "var(--pawn-heading)", scale: "1" };
  const tucked = {
    translate: `${awayX * 8}% ${awayY * 8}%`,
    rotate: `calc(var(--pawn-heading) + ${awayX * 5}deg)`,
    scale: ".87"
  };
  const movement = [
    { ...neutral, offset: 0, easing: "ease-out" },
    { translate: `${awayX * 5}% ${awayY * 3 - 3}%`, rotate: `calc(var(--pawn-heading) + ${awayX * 9}deg)`,
      scale: "1.12", offset: duckAt * .32 / duration, easing: "ease-in-out" },
    { ...tucked, offset: duckAt / duration, easing: "ease-out" }
  ];
  if (!hit) {
    movement.push({ ...tucked, offset: releaseAt / duration, easing: "ease-in-out" });
  }
  movement.push({ ...neutral, offset: 1 });
  playFrames(playback, sprite, movement, { duration });
}

async function reactToDie(playback, rollFrames, { slot, progress, warningProgress = progress }, hit) {
  const showFear = playback.motion && !playback.flattened[slot];
  if (!hit && !showFear) return;
  const duration = playback.timing.dice - playback.diceDelay;
  const at = playback.diceDelay + duration * progress;
  const available = duration * (progress - warningProgress);
  const lead = showFear
    ? Math.min(at, Math.max(minimumFearLead, Math.min(available, hit ? 260 : 230)))
    : 0;
  if (at > lead) await pause(playback, at - lead);
  if (turnPlayback !== playback) return;

  const piece = boardPieces[slot];
  if (showFear && piece) {
    const pose = rollFrames[Math.round(progress * (rollFrames.length - 1))];
    animateFear(playback, piece, pose, lead, hit);
  }
  if (!hit) return;

  if (lead) await pause(playback, lead);
  if (turnPlayback !== playback) return;
  if (!playback.flattened[slot]) playSound("pawn-crushed", { signal: playback.controller.signal });
  playback.pins[slot] ??= pawnLayout(playback.positions, playback.pins)[slot];
  playback.flattened[slot] = true;
  boardPieces[slot]?.classList.add("is-crushed");
}

function visibleNearMisses(rollFrames, handledSlots) {
  const board = boardDice.getBoundingClientRect();
  const path = rollFrames.map(diceOffset);
  return boardPieces.flatMap((piece, slot) => {
    if (!piece?.isConnected || handledSlots.has(slot)) return [];

    const pawn = piece.getBoundingClientRect();
    const pawnX = (pawn.left + pawn.width / 2 - board.left) / board.width - .5;
    const pawnY = (pawn.top + pawn.height / 2 - board.top) / board.height - .5;
    const distances = path.map(([x, y]) => Math.hypot(x - pawnX, y - pawnY));
    // The projected cube can pass within roughly one tile of the pawn while airborne.
    let closestDistance = 1.05 / boardSize;
    let closestFrame = 0;
    for (let frame = 1; frame < path.length; frame++) {
      const distance = distances[frame];
      if (distance < closestDistance && distance < distances[frame - 1]) {
        closestDistance = distance;
        closestFrame = frame;
      }
    }
    return closestFrame ? [{ slot, progress: closestFrame / (path.length - 1) }] : [];
  });
}

function animateDiceReactions(playback, rollFrames, hits, nearMisses) {
  if (playback.diceEffects?.soft) return;
  const handledSlots = new Set([...hits, ...nearMisses].map(({ slot }) => slot));
  const visibleMisses = playback.motion ? visibleNearMisses(rollFrames, handledSlots) : [];
  return Promise.all([
    ...hits.map(hit => reactToDie(playback, rollFrames, hit, true)),
    ...[...nearMisses, ...visibleMisses].map(miss => reactToDie(playback, rollFrames, miss, false))
  ]);
}

async function playSurprise(playback, snapshot, event) {
  playback.phase = "surprise";
  playback.event = event;
  playback.surprise = snapshot.lastSurprise;
  playback.reversed = Boolean(snapshot.reversed);
  if (event.diceEffect) {
    playback.diceEffects = snapshot.diceEffects;
    playback.diceScale = snapshot.diceScale ?? 1;
    showBoardDie(snapshot.dicePose, false, playback.diceScale);
  }
  render();
  await pause(playback, playback.timing.surprise);
  if (turnPlayback !== playback || (!event.moves.length && !event.blocks?.length)) return;

  const effectRecovery = snapshot.recoveries?.effect ?? [];
  if (effectRecovery.length) {
    await recoverPawns(playback, effectRecovery);
    if (turnPlayback !== playback) return;
  }
  playback.phase = "effect";
  render();
  const directSlot = event.moves.find(move => move.direct)?.slot;
  await animatePawns(playback, snapshot.positions, playback.timing.effect, {
    directSlot,
    diePose: playback.diceEffects?.soft ? null : snapshot.dicePose,
    slips: snapshot.slips
  });
  if (turnPlayback !== playback) return;
  playback.positions = snapshot.positions;
  playback.moving.clear();
  if (event.blocks?.length) await animateBlocked(playback, event.blocks, snapshot.dicePose);
}

async function animateSlip(playback, slip, sprite, previous) {
  playback.phase = "slip";
  playback.slips.push(slip);
  render();
  const duration = playback.timing.slip;
  if (!playback.motion || !sprite) return pause(playback, duration);
  const layer = byId("moving-pieces");
  const bounds = layer.getBoundingClientRect();
  const tile = stops[slip.cell].stop.getBoundingClientRect();
  const contact = pointOnCell(slip.cell, [.5, .5], bounds);
  const approach = pointOnCell(previous, [.5, .5], bounds);
  const dx = contact.x - approach.x;
  const dy = contact.y - approach.y;
  const distance = Math.hypot(dx, dy) || 1;
  const slide = (amount, tilt, scale) => ({
    translate: `${dx * amount / distance}% ${dy * amount / distance}%`,
    rotate: `calc(var(--pawn-heading) + ${tilt * (dx < 0 ? -1 : 1)}deg)`,
    scale
  });
  const splash = element("span", "puddle-splash");
  Object.assign(splash.style, pawnFrame({ ...contact, width: tile.width * 108 / bounds.width }));
  layer.append(splash);
  try {
    await Promise.all([
      playFrames(playback, sprite, [
        { ...slide(0, 0, "1"), offset: 0, easing: "ease-out" },
        { ...slide(10, -16, "1.13"), offset: .2, easing: "ease-in" },
        { ...slide(27, 38, ".91"), offset: .38, easing: "ease-out" },
        { ...slide(30, 48, ".89"), offset: .65, easing: "ease-in-out" },
        { ...slide(0, -6, "1.08"), offset: .9, easing: "ease-out" },
        { ...slide(0, 0, "1"), offset: 1 }
      ], { duration }),
      playFrames(playback, splash, [
        { opacity: 0, scale: ".65", backgroundPosition: "50% 100%", offset: 0 },
        { opacity: 0, scale: ".65", offset: .24 },
        { opacity: 1, scale: "1", backgroundPosition: "50% 100%", offset: .38, easing: "steps(1, jump-end)" },
        { opacity: .8, scale: "1", backgroundPosition: "100% 100%", offset: .55 },
        { opacity: 0, scale: "1.15", backgroundPosition: "100% 100%", offset: .96 }
      ], { duration })
    ]);
  } finally {
    splash.remove();
  }
}

async function animateTaxi(playback, slot, destination, walkDuration) {
  const from = playback.positions[slot];
  if (from === destination) return;
  const duration = walkDuration + playback.timing.taxi;
  const layer = byId("moving-pieces");
  const bounds = layer.getBoundingClientRect();
  if (!playback.motion || !bounds.width) return pause(playback, duration);

  const step = Math.sign(destination - from);
  const distance = Math.abs(destination - from);
  const route = Array.from({ length: distance + 1 }, (_, index) =>
    pointOnCell(from + step * index, [.5, .5], bounds));
  const first = route[0];
  const last = route.at(-1);
  const horizontal = route[1].x - first.x;
  const entryLeft = horizontal ? horizontal > 0 : step > 0;
  const approach = entryLeft ? 0 : 180;
  const enterTime = playback.timing.taxi * .42;
  const boardTime = playback.timing.taxi * .09;
  const exitTime = playback.timing.taxi - enterTime - 2 * boardTime;
  const outside = 12 + playback.players[slot].taxis * 5;
  const entry = { x: entryLeft ? -outside : 100 + outside, y: first.y };
  const exit = { x: entryLeft ? 100 + outside : -outside, y: last.y };
  const heading = (start, end) => Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI;
  const frame = (point, angle, offset) => ({
    left: `${point.x}%`, top: `${point.y}%`, rotate: `${angle}deg`, ...(offset === undefined ? {} : { offset })
  });
  let angle = approach;
  const drive = route.map((point, index) => {
    if (index > 0) angle = nearestHeading(angle, heading(route[index - 1], point));
    return frame(point, angle, index / distance);
  });
  const tray = element("div", "taxi-run");
  const taxi = element("span", "board-taxi");
  for (let car = 1; car < Math.min(playback.players[slot].taxis, 4); car++) {
    const tail = element("span", "taxi-convoy");
    tail.style.left = `${-76 * car}%`;
    taxi.append(tail);
  }
  tray.append(taxi);
  layer.append(tray);
  try {
    await playFrames(playback, taxi, [frame(entry, approach), frame(first, approach)],
      { duration: enterTime, fill: "forwards", easing: "ease-out" });
    if (turnPlayback !== playback) return;
    const pawn = boardPieces[slot];
    if (pawn?.isConnected) {
      await playFrames(playback, pawn, [{ opacity: 1 }, { opacity: 0 }], { duration: boardTime });
    } else await pause(playback, boardTime);
    if (turnPlayback !== playback) return;
    playback.moving.add(slot);
    render();
    await playFrames(playback, taxi, drive, { duration: walkDuration, fill: "forwards", easing: "linear" });
    if (turnPlayback !== playback) return;
    playback.positions[slot] = destination;
    playback.moving.delete(slot);
    render();
    await pause(playback, boardTime);
    if (turnPlayback !== playback) return;
    await playFrames(playback, taxi, [frame(last, angle), frame(exit, nearestHeading(angle, approach))],
      { duration: exitTime, fill: "forwards", easing: "ease-in" });
  } finally {
    tray.remove();
  }
}

async function playTurn(previous, snapshot) {
  cancelDiceResize();
  const active = snapshot.turn;
  const event = snapshot.lastEvent;
  const summary = snapshot.history[0];
  const landing = previous.positions.slice();
  landing[active] = summary.landing;
  const firstThrow = !previous.dicePose;
  const restingPose = snapshot.rollFrames.at(-1);
  const playback = {
    players: snapshot.players,
    summary,
    timing: snapshot.timing,
    diceScale: snapshot.rollScale ?? previous.diceScale ?? 1,
    diceEffects: previous.diceEffects,
    reversed: Boolean(previous.reversed),
    positions: previous.positions.slice(),
    landing: landing[active],
    animations: new Set(),
    controller: new AbortController(),
    motion: !reduction.matches && typeof die.animate === "function",
    moving: new Set(),
    slips: [],
    flattened: previous.flattened.slice(),
    pins: (previous.flattenedAt ?? initialPlayers).slice(),
    passengers: new Set((previous.effects?.abductions ?? []).filter(event => event.kind !== "item").map(event => event.slot)),
    crushed: snapshot.hits.some(hit => hit.slot === active),
    phase: firstThrow ? "launch" : "dice",
    roll: snapshot.lastRoll,
    event: null
  };
  playback.effects = previous.effects;
  const firstHit = playback.motion ? snapshot.hits.find(hit => !playback.flattened[hit.slot]) : null;
  const firstImpact = firstHit ? playback.timing.dice * firstHit.progress : playback.timing.dice;
  // Hold the opening pose for an early hit and fit the roll into the same phase.
  playback.diceDelay = firstImpact < minimumFearLead && firstHit && firstHit.progress < 1
    ? (minimumFearLead - firstImpact) / (1 - firstHit.progress)
    : 0;
  turnPlayback = playback;
  showBoardDie(previous.dicePose, false, previous.diceScale);
  render();

  try {
    let useWebGL = true;
    if (firstThrow) {
      useWebGL = await launchDice(playback, snapshot.rollFrames);
      if (turnPlayback !== playback) return;
      playback.phase = "dice";
      diceLaunch.hidden = true;
    }
    await Promise.all([
      animateDice(playback, snapshot.rollFrames, snapshot.floorSounds ?? [], useWebGL),
      animateDiceReactions(playback, snapshot.rollFrames, snapshot.hits, snapshot.nearMisses ?? [])
    ]);
    if (turnPlayback !== playback) return;
    playback.phase = "result";
    die.dataset.value = playback.roll;
    showBoardDie(restingPose, false, playback.diceScale);
    render();
    await pause(playback, playback.timing.result);
    if (turnPlayback !== playback || playback.crushed) return;
    const walkRecovery = snapshot.recoveries?.walk ?? [];
    if (walkRecovery.length) {
      await recoverPawns(playback, walkRecovery);
      if (turnPlayback !== playback) return;
    }
    const taxis = playback.players[active]?.taxis;
    playback.phase = taxis ? "taxi" : "walk";
    render();
    const walkDuration = Math.abs(landing[active] - playback.positions[active]) * playback.timing.step;
    if (taxis) await animateTaxi(playback, active, landing[active], walkDuration);
    else await animatePawns(playback, landing, walkDuration, {
      diePose: playback.diceEffects?.soft ? null : restingPose,
      slips: event ? [] : snapshot.slips
    });
    if (turnPlayback !== playback) return;
    playback.positions = landing;
    playback.moving.clear();
    if (snapshot.walkBlock) {
      await animateBlocked(playback, [snapshot.walkBlock], restingPose);
    } else if (event) {
      await playSurprise(playback, snapshot, event);
    }
    if (turnPlayback !== playback || !summary.abduction) return;
    playback.positions = snapshot.positions;
    playback.moving.clear();
    playback.phase = "abduction";
    playback.effects = snapshot.effects;
    render();
    await pause(playback, playback.timing.abduction);
  } finally {
    if (turnPlayback === playback) {
      turnPlayback = null;
      clearTurnLayers();
      render();
    }
  }
}

function receiveState(snapshot, mayAnimate) {
  const size = snapshot.boardSize ?? 7;
  const layoutChanged = size !== boardSize;
  if (layoutChanged) {
    cancelPlayback();
    createBoard(size);
  }
  const previous = state;
  state = snapshot;
  rollDeadline = snapshot.rollAt ? performance.now() + Math.max(0, snapshot.rollAt - snapshot.serverTime) : 0;
  renderPuddles(snapshot.puddles ?? [], mayAnimate && previous?.started && !layoutChanged && !document.hidden);
  const player = state.players[slot];
  if (registration && player) registration.figure = player.figure;
  if (state.started) prepareDiceScene();
  const sameTurn = previous?.round === snapshot.round;
  const newRoll = !layoutChanged && sameTurn && !previous.rolled && snapshot.rolled && snapshot.lastRoll;
  const reset = previous && (snapshot.round < previous.round || (sameTurn && previous.rolled && !snapshot.rolled));
  const departed = previous?.players.some((player, index) => player && !snapshot.players[index]);
  if (!snapshot.started || snapshot.turn !== slot || snapshot.rolled) selectingCrane = false;
  ItemView.renderTelevisions(snapshot.effects?.televisions ?? 0, snapshot.replay, snapshot.serverTime, snapshot.timing);
  if (turnPlayback && (reset || newRoll || departed)) cancelPlayback();
  if (layoutChanged || (previous?.started && !snapshot.started)) pawnHeadings.fill(0);
  if (snapshot.rolled || reset || !snapshot.started) rollRequested = false;
  if (mayAnimate && newRoll && !document.hidden) {
    presentedState = previous;
    playTurn(previous, snapshot).catch(console.error);
  } else {
    render();
  }
}

function turnMessage({ phase, summary, landing }) {
  switch (phase) {
    case "launch":
    case "dice": return "";
    case "taxi": return `Такси → ${landing}`;
    case "abduction": return summary.ufoCells?.length ? `НЛО → ${summary.ufoCells.join(", ")}` : "НЛО забрало предмет";
    case "slip": return "Лужа";
    case "blocked": return `Преграда · ${turnPlayback.blocks[0].cell}`;
    default: return `${summary.origin} → ${phase === "effect" ? summary.destination : landing}`;
  }
}

function renderTurnResult(visible) {
  const summary = turnPlayback?.summary ?? visible?.history[0];
  const rolling = ["launch", "dice"].includes(turnPlayback?.phase);
  const title = rolling ? `${summary.name} · бросок` : summary
    ? `${summary.name} · ${describeRoll(summary.roll, summary.stride)}` : "Первый бросок";
  setText("turn-result", title);
  setText("log", turnPlayback ? turnMessage(turnPlayback) : summary ? `${summary.origin} → ${summary.destination}` : "");
  renderLastSurprise(turnPlayback ? turnPlayback.surprise : visible?.lastSurprise);

  const notes = byId("turn-notes");
  const messages = turnPlayback || !summary ? [] : [summary.impact, summary.slip, summary.blocked, summary.abduction].filter(Boolean);
  notes.hidden = !messages.length;
  const signature = messages.join("\n");
  if (notes.dataset.messages !== signature) {
    notes.dataset.messages = signature;
    notes.replaceChildren(...messages.map(message => element("li", null, message)));
  }
  const itemNotice = byId("item-notice");
  itemNotice.hidden = Boolean(turnPlayback || !visible?.log);
  setText("item-notice", visible?.log ?? "");
}

function renderRollPrompt() {
  clearTimeout(countdownTimer);
  const prompt = byId("roll-prompt");
  const opening = rollDeadline && socket.connected && !turnPlayback;
  prompt.hidden = !opening && boardRoll.disabled && !rollRequested;
  if (prompt.hidden) return;
  if (!opening) {
    setText("roll-prompt", rollRequested ? "Бросок…" : "Бросьте кубик");
    return;
  }
  const remaining = rollDeadline - performance.now();
  const seconds = Math.ceil(remaining / 1000);
  setText("roll-prompt", seconds > 0 ? `Первый бросок через ${seconds} с` : "Кубик готовится к броску…");
  if (seconds > 0) countdownTimer = setTimeout(renderRollPrompt, remaining - (seconds - 1) * 1000 + 15);
}

function setText(id, value) {
  const node = byId(id);
  if (node.textContent !== value) node.textContent = value;
}

function renderLobby(players, started) {
  const player = players[slot];
  const count = players.filter(Boolean).length;
  const spectator = !player && (started || count === maxPlayers);
  const readyCount = players.filter(member => member?.connected && member.ready).length;
  const lobby = byId("lobby");
  const ready = byId("ready");
  const joinButton = byId("join");
  lobby.hidden = Boolean(player && started);
  byId("join-form").hidden = spectator;
  byId("join-name").hidden = Boolean(player);
  joinButton.hidden = Boolean(player);
  ready.hidden = !player || started;
  ready.disabled = !socket.connected || joinPending || Boolean(figurePending);
  ready.classList.toggle("is-ready", Boolean(player?.ready));
  byId("figure-fieldset").disabled = joinPending || Boolean(player && !socket.connected);

  setText("lobby-title", spectator ? "Вы зритель" : player ? "Подготовка к партии" : "Выберите персонажа");
  const hint = spectator ? (started ? "Партия уже идёт." : "Все шесть мест заняты.")
    : player ? `Готовы ${readyCount} из ${count}.` : "";
  setText("lobby-hint", hint);
  byId("lobby-hint").hidden = !hint;
  setText("ready", player?.ready ? "Отменить готовность" : "Подтвердить готовность");

  const radios = byId("join-form").elements.namedItem("figure");
  const selection = figurePending?.figure ?? player?.figure;
  if (selection && radios.value !== selection) radios.value = selection;
  joinButton.disabled = !socket.connected || joinPending || !radios.value;
}

function renderInventory(player, visible, canUse) {
  const inventory = byId("inventory");
  const available = player?.items ?? [];
  inventory.hidden = !visible || !available.length;
  const signature = available.join(",");
  if (inventory.dataset.items !== signature) {
    inventory.dataset.items = signature;
    inventory.replaceChildren(...available.map(item => {
      const button = element("button", "inventory-slot");
      button.type = "button";
      button.dataset.item = item;
      button.setAttribute("aria-label", items[item]);
      button.title = items[item];
      return button;
    }));
  }
  for (const button of inventory.children) button.disabled = !canUse;
}

function render() {
  if (!turnPlayback) presentedState = state;
  const visible = presentedState;
  const busy = rollRequested || Boolean(turnPlayback);
  const players = visible?.players ?? initialPlayers;
  const positions = turnPlayback?.positions ?? visible?.positions ?? initialPlayers;
  const reversed = turnPlayback?.reversed ?? Boolean(visible?.reversed);
  const current = visible?.turn ?? -1;
  const started = Boolean(visible?.started);
  const winner = visible?.winner ?? null;
  const isPlayer = Boolean(players[slot]);
  const yourTurn = isPlayer && current === slot;
  const extraThrow = started && !visible.rolled && current === visible.bonusPlayer;
  const canUseItem = yourTurn && socket.connected && started && winner === null && !visible.rolled && !busy && !itemPending;
  const choosingCell = canUseItem && selectingCrane;
  const canRoll = canUseItem && !choosingCell && Boolean(visible.dicePose);
  const launching = turnPlayback?.phase === "launch";

  renderLobby(state?.players ?? initialPlayers, Boolean(state?.started));
  renderInventory(state?.players[slot], started && winner === null, canUseItem && !choosingCell);
  ItemView.renderCranePicker(stops, choosingCell, lastCell);
  byId("match-status").hidden = !started;
  byId("restart").hidden = !isPlayer || !started;
  byId("restart").disabled = !socket.connected || busy;

  byId("round").textContent = visible?.round ?? 1;
  byId("route-label").hidden = !reversed;
  const diceEffects = turnPlayback?.diceEffects ?? visible?.diceEffects ?? {};
  const effects = Object.entries(diceEffectNames).flatMap(([effect, name]) => {
    const remaining = diceEffects[effect];
    return remaining ? [`${name} · ${remaining}`] : [];
  });
  const diceStatus = byId("dice-effects");
  diceStatus.hidden = !effects.length || winner !== null;
  setText("dice-effects", effects.join(" · "));
  setText("turn-label", winner !== null
    ? "Победитель — " + visible.winnerName
    : extraThrow && players[current] ? (yourTurn ? "Ваш дополнительный бросок" : "Ещё бросок у игрока " + players[current].name)
      : started ? (yourTurn ? "Ваш ход" : players[current]?.connected === false && !visible.rolled
        ? `Ждём подключения игрока ${players[current].name}`
        : players[current] ? "Ходит " + players[current].name : "Завершаем ход…")
        : "Ждём готовности игроков");
  const world = turnPlayback?.effects ?? visible?.effects;
  const passengers = new Set((world?.abductions ?? []).filter(event => event.kind !== "item").map(event => event.slot));
  renderBoard(players, visiblePositions(positions, passengers), turnPlayback ? turnPlayback.event : visible?.lastEvent, turnPlayback?.moving,
    turnPlayback?.flattened ?? visible?.flattened, turnPlayback?.pins ?? visible?.flattenedAt, reversed, winner);
  const reward = turnPlayback?.phase === "surprise" && turnPlayback.event?.item ? turnPlayback.event : null;
  ItemView.renderBoardEffects(stops, world, boardSize, pointOnCell, reward);
  renderPlayers(players, positions, started && winner === null ? current : -1, started);

  diceLaunch.hidden = !launching || !turnPlayback.motion;
  if (!turnPlayback) {
    die.dataset.value = visible?.lastRoll ?? 1;
    showBoardDie(visible?.dicePose, canRoll, visible?.diceScale);
  }
  boardRoll.disabled = !canRoll || Boolean(diceResize);
  if (boardRoll.disabled) clearDiceAim();
  renderRollPrompt();
  renderTurnResult(visible);
  renderRollHistory(visible);
}

function notify(message) {
  const toast = byId("toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
}

function join(name, figure) {
  joinPending = true;
  renderLobby(state?.players ?? initialPlayers, Boolean(state?.started));
  socket.emit("game:join", { name, figure, pageId: token });
}

socket.on("connect", () => {
  const status = byId("connection");
  status.dataset.status = "online";
  status.hidden = true;
  if (registration) join(registration.name, registration.figure);
  else render();
});
reduction.addEventListener("change", () => {
  if (reduction.matches) cancelDiceResize();
  if (state?.started) prepareDiceScene();
  if (!turnPlayback) render();
});

function offline() {
  const status = byId("connection");
  status.dataset.status = "offline";
  status.textContent = "Нет связи";
  status.hidden = false;
  joinPending = false;
  figurePending = undefined;
  itemPending = undefined;
  rollRequested = false;
  cancelPlayback();
  render();
}
socket.on("disconnect", offline);
socket.on("connect_error", offline);

diceCanvas.addEventListener("webglcontextlost", () => {
  if (!turnPlayback) render();
});
diceCanvas.addEventListener("webglcontextrestored", () => {
  if (!turnPlayback) render();
});

socket.on("game:joined", info => {
  slot = info.slot;
  joinPending = false;
  if (slot < 0) registration = undefined;
  receiveState(info.state, false);
});
socket.on("game:state", snapshot => receiveState(snapshot, true));
socket.on("game:lobby-join", () => playSound("lobby-join"));
socket.on("game:error", message => {
  rollRequested = false;
  if (joinPending && slot < 0) registration = undefined;
  joinPending = false;
  render();
  notify(message);
});
const site = document.querySelector(".site");
for (const type of ["contextmenu", "dragstart"]) {
  site.addEventListener(type, event => {
    if (!event.target.closest('input:not([type="radio"]), textarea')) event.preventDefault();
  });
}
site.addEventListener("click", event => {
  const control = event.target.closest("button:enabled, summary[role=button]");
  if (control && control !== boardRoll) playSound("button-click");
}, { capture: true });

byId("page-title").addEventListener("click", event => {
  const letter = event.target.closest(".title-letter");
  if (!letter || reduction.matches || typeof letter.animate !== "function") return;
  for (const animation of letter.getAnimations()) animation.cancel();
  letter.animate({
    rotate: ["0deg", "-4deg", "3deg", "-1deg", "0deg"],
    translate: ["0 0", "0 -2px", "0 -1px", "0 0", "0 0"],
    zIndex: [2, 2]
  }, { duration: 360, easing: "ease-in-out" });
});

byId("join-form").addEventListener("submit", event => {
  event.preventDefault();
  if (byId("join").disabled || state?.players[slot]) return;
  const name = nameInput.value.trim() || "Игрок";
  const figure = new FormData(event.currentTarget).get("figure");
  registration = { name, figure };
  join(name, figure);
});
let nameShake;
nameInput.addEventListener("input", event => {
  const typed = event.inputType === "insertText" || event.inputType === "insertCompositionText";
  if (!typed && !event.inputType?.startsWith("delete")) return;
  playSound("name-letter");
  if (reduction.matches || typeof nameInput.animate !== "function") return;
  nameShake?.cancel();
  nameShake = nameInput.animate(
    { textIndent: ["0px", "0.8px", "-0.6px", "0px"] },
    { duration: 110, easing: "ease-out" }
  );
});
byId("figures").addEventListener("change", event => {
  if (!state?.started) playSound("figure-change");
  if (!state?.players[slot]) {
    byId("join").disabled = !socket.connected || joinPending;
    return;
  }
  if (!socket.connected || joinPending || state.started) return;

  const selection = { figure: event.target.value };
  figurePending = selection;
  byId("ready").disabled = true;
  socket.timeout(5000).emit("game:figure", selection.figure, (error, message) => {
    if (figurePending !== selection) return;
    figurePending = undefined;
    renderLobby(state.players, state.started);
    if (error || message) notify(message ?? "Сервер не подтвердил выбор персонажа.");
  });
});
byId("ready").addEventListener("click", () => {
  const player = state?.players[slot];
  if (player && !state.started) socket.emit("game:ready", !player.ready);
});
function requestItem(request) {
  itemPending = request;
  render();
  socket.timeout(5000).emit("game:use-item", request, (error, message) => {
    if (itemPending !== request) return;
    itemPending = undefined;
    render();
    if (error || message) notify(message ?? "Сервер не подтвердил использование предмета.");
  });
}

byId("inventory").addEventListener("click", event => {
  const button = event.target.closest("button:enabled");
  if (!button || itemPending || !socket.connected) return;
  if (button.dataset.item !== "crane") {
    requestItem({ item: button.dataset.item });
    return;
  }
  selectingCrane = true;
  render();
  byId("cancel-crane").focus();
});

byId("cancel-crane").addEventListener("click", () => {
  selectingCrane = false;
  render();
  byId("inventory").querySelector('[data-item="crane"]')?.focus();
});

boardTiles.addEventListener("click", event => {
  const button = event.target.closest(".crane-cell");
  if (!button || !selectingCrane || itemPending || !socket.connected) return;
  const cell = Number(button.parentElement.dataset.cell);
  selectingCrane = false;
  requestItem({ item: "crane", cell });
});

function requestRoll(aim = null) {
  if (boardRoll.disabled || rollRequested || !socket.connected) return;
  playSound("button-click");
  rollRequested = true;
  render();
  socket.emit("game:roll", aim);
}

function clearDiceAim() {
  if (!diceGesture) return;
  const { pointerId } = diceGesture;
  diceGesture = undefined;
  boardRoll.classList.remove("is-aiming");
  if (boardRoll.hasPointerCapture(pointerId)) boardRoll.releasePointerCapture(pointerId);
}

boardRoll.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0 || boardRoll.disabled || diceGesture) return;
  diceGesture = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  boardRoll.setPointerCapture(event.pointerId);
  boardRoll.classList.add("is-aiming");
});

boardRoll.addEventListener("pointerup", event => {
  if (diceGesture?.pointerId !== event.pointerId) return;
  const x = diceGesture.x - event.clientX;
  const z = diceGesture.y - event.clientY;
  clearDiceAim();
  const distance = Math.hypot(x, z);
  const fullPull = Math.max(60, Math.min(155, boardTiles.clientWidth * .23));
  requestRoll(distance < 10 ? null : { x: x / distance, z: z / distance, power: Math.min(1, (distance - 10) / (fullPull - 10)) });
});

for (const type of ["pointercancel", "lostpointercapture"]) {
  boardRoll.addEventListener(type, event => {
    if (diceGesture?.pointerId === event.pointerId) clearDiceAim();
  });
}
boardRoll.addEventListener("click", event => {
  if (event.detail === 0 && !event.pointerType) requestRoll();
});
window.addEventListener("blur", clearDiceAim);

const restartDialog = byId("restart-dialog");
byId("restart").addEventListener("click", () => {
  restartDialog.returnValue = "";
  restartDialog.showModal();
});
restartDialog.addEventListener("close", () => {
  if (restartDialog.returnValue === "restart") socket.emit("game:restart");
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  clearDiceAim();
  if (!turnPlayback && !diceResize) return;
  cancelDiceResize();
  cancelPlayback();
  render();
});

window.addEventListener("pagehide", () => {
  if (slot >= 0 && !navigator.sendBeacon?.("/game/leave", token)) {
    fetch("/game/leave", { method: "POST", body: token, keepalive: true }).catch(() => {});
  }
  registration = undefined;
  slot = -1;
  byId("join-form").reset();
  nameInput.value = "";
  socket.disconnect();
});

window.addEventListener("pageshow", event => {
  if (registration === undefined && !nameInput.matches(":focus")) nameInput.value = "";
  if (event.persisted) socket.connect();
});

render();
socket.connect();
