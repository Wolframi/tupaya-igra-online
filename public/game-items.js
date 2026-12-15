"use strict";

const ItemView = (() => {
  const layer = document.getElementById("board-items");
  const televisions = document.getElementById("televisions");
  const picker = document.getElementById("crane-picker");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const placed = new Map();
  const assets = {};
  const MONSTERS = ["blue", "red", "yellow", "green", "teal", "orange"];
  const FIGURE_COLORS = ["#639ddf", "#dc685a", "#ddae3b", "#91ae55", "#54ab96", "#dc8b56"];
  const SIZE = 240;
  const TILE = SIZE / 10;
  const miniBoard = document.createElement("canvas");
  miniBoard.width = miniBoard.height = SIZE;
  const miniature = miniBoard.getContext("2d");
  let monitors = [];
  let replayKey;
  let frameRequest;

  function sprite(file) {
    if (!assets[file]) {
      const image = new Image();
      image.src = file;
      assets[file] = image;
    }
    return assets[file];
  }

  function node(tag, name, text) {
    const element = document.createElement(tag);
    element.className = name;
    if (text) element.textContent = text;
    return element;
  }

  function renderCranePicker(stops, picking, last) {
    if (picker.hidden === !picking && stops[1]?.build.hidden === !picking) return;
    picker.hidden = !picking;
    layer.parentElement.classList.toggle("choosing-crane", picking);
    stops.forEach(({ build }, cell) => { build.hidden = !picking || cell === 0 || cell === last; });
  }

  function place(key, className, point, make) {
    let element = placed.get(key);
    if (!element) {
      element = node("div", className);
      make?.(element);
      layer.append(element);
      placed.set(key, element);
    }
    element.style.left = `${point.x}%`;
    element.style.top = `${point.y}%`;
    return element;
  }

  function renderBoardEffects(stops, effects, size, pointOnCell, reward) {
    const bounds = layer.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const seen = new Set();
    const point = cell => pointOnCell(cell, [.5, .5], bounds);
    const holes = new Set();
    if (reward) {
      const key = "turn-reward";
      seen.add(key);
      place(key, "item-reward item-art", point(reward.cell), element => { element.dataset.item = reward.item; });
    }
    for (const [index, { cell, stage, style }] of (effects?.cranes ?? []).entries()) {
      const key = `crane-${index}`;
      seen.add(key);
      const site = place(key, "construction-site", point(cell), element => {
        element.append(node("span", "construction-base"), node("span", "construction-home"), node("span", "construction-crane"));
      });
      site.dataset.stage = stage;
      site.dataset.house = style;
    }
    for (const [index, { cell, flight }] of (effects?.ufos ?? []).entries()) {
      const key = `ufo-${index}`;
      seen.add(key);
      const ship = place(key, "ufo-over-board", point(cell), element => {
        element.append(node("span", "ufo-light"), node("span", "ufo-ship"));
      });
      if (flight) ship.dataset.flight = flight;
      else delete ship.dataset.flight;
    }
    const loads = new Map();
    for (const { id, kind, cell, item, ufo } of effects?.abductions ?? []) {
      if (kind === "cell") holes.add(cell);
      if (kind !== "item") continue;
      const key = `cargo-${id}`;
      seen.add(key);
      const target = effects.ufos[ufo]?.cell ?? cell;
      const position = point(target);
      const load = loads.get(ufo) ?? 0;
      loads.set(ufo, load + 1);
      position.x += (load % 2 === 0 ? 1 : -1) * Math.ceil(load / 2) * 32 / size;
      place(key, "ufo-cargo", position, element => {
        const cargo = node("span", "ufo-cargo-load item-art");
        cargo.dataset.item = item;
        element.append(cargo);
      });
    }
    for (const [key, element] of placed) {
      if (seen.has(key)) continue;
      if (key.startsWith("cargo-")) {
        element.classList.add("returning");
        setTimeout(() => element.remove(), 480);
      } else {
        element.remove();
      }
      placed.delete(key);
    }
    stops.forEach(({ stop }, cell) => stop.classList.toggle("ufo-hole", holes.has(cell)));
    layer.style.setProperty("--item-cell", `${100 / size}%`);
  }

  function tilePoint(cell) {
    const row = Math.floor(cell / 10);
    const index = cell % 10;
    const column = row % 2 ? 9 - index : index;
    return [(column + .5) * TILE, (9.5 - row) * TILE];
  }

  function along(from, to, progress, direct = false) {
    if (direct || from === to) {
      const [x, y] = tilePoint(from);
      const [dx, dy] = tilePoint(to);
      return [x + (dx - x) * progress, y + (dy - y) * progress];
    }
    const distance = Math.abs(to - from);
    const step = Math.sign(to - from);
    const travelled = Math.min(distance, Math.max(0, progress * distance));
    const index = Math.floor(travelled);
    return along(from + step * index, from + step * Math.min(distance, index + 1), travelled - index, true);
  }

  function drawSprite(file, x, y, width, height = width) {
    const image = sprite(file);
    if (!image.complete || !image.naturalWidth) return false;
    const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    miniature.drawImage(image, x - w / 2, y - h / 2, w, h);
    return true;
  }

  function drawPawn(figure, x, y, size, flat) {
    const index = MONSTERS.indexOf(figure);
    if (index < 0) return;
    const image = sprite(flat ? "monsters-pressed-overhead.webp" : "monsters-overhead.webp");
    if (!image.complete || !image.naturalWidth) {
      miniature.fillStyle = FIGURE_COLORS[index];
      miniature.beginPath();
      miniature.arc(x, y, size / 3, 0, Math.PI * 2);
      miniature.fill();
      return;
    }
    const width = image.naturalWidth / 3;
    const height = image.naturalHeight / 2;
    miniature.drawImage(image, index % 3 * width, Math.floor(index / 3) * height, width, height,
      x - size / 2, y - size / 2, size, size);
  }

  function drawCells(replay, effects, revealed, reversed) {
    const holes = new Set(effects.abductions.filter(event => event.kind === "cell").map(event => event.cell));
    const wet = new Set(replay.puddles.map(({ cell }) => cell));
    miniature.fillStyle = "#342c37";
    miniature.fillRect(0, 0, SIZE, SIZE);
    for (let cell = 0; cell < 100; cell++) {
      const [x, y] = tilePoint(cell);
      const start = cell === (reversed ? 99 : 0);
      const goal = cell === (reversed ? 0 : 99);
      if (!holes.has(cell)) {
        miniature.fillStyle = start ? "#9ab976" : goal ? "#db8475" : cell % 2 ? "#cb9c77" : "#e4bd91";
        miniature.fillRect(x - TILE / 2 + 1, y - TILE / 2 + 1, TILE - 2, TILE - 2);
      }
      miniature.textAlign = "center";
      miniature.font = "8px system-ui";
      miniature.fillStyle = "#483734";
      if (!wet.has(cell) && !holes.has(cell)) miniature.fillText(cell, x, y + 3);
    }
    for (const { cell } of replay.puddles) {
      const [x, y] = tilePoint(cell);
      miniature.fillStyle = "#697f9abe";
      miniature.beginPath();
      miniature.ellipse(x, y, TILE * .37, TILE * .25, 0, 0, Math.PI * 2);
      miniature.fill();
    }
    if (revealed && replay.surprise) {
      const [x, y] = tilePoint(replay.surprise.cell);
      miniature.strokeStyle = "#fff1a7";
      miniature.lineWidth = 2;
      miniature.strokeRect(x - TILE / 2 + 2, y - TILE / 2 + 2, TILE - 4, TILE - 4);
    }
  }

  function drawBoardProps(effects, phase, newFlights) {
    for (const { cell, stage, style } of effects.cranes) {
      const [x, y] = tilePoint(cell);
      const house = style === "brick" ? "item-house.webp" : `item-house-${style}.webp`;
      if (stage) drawSprite(house, x, y, TILE * (.7 + stage * .33));
      if (stage < 4) drawSprite("item-crane.webp", x, y, TILE * 1.55);
    }
    for (const { cell, pickup, flight } of effects.ufos) {
      const [x, y] = newFlights.includes(flight) ? along(pickup, cell, phase, true) : tilePoint(cell);
      drawSprite("item-ufo.webp", x, y, TILE * 1.28);
    }
    for (const { kind, cell, item, ufo } of effects.abductions) {
      if (kind !== "item") continue;
      const [x, y] = tilePoint(effects.ufos[ufo]?.cell ?? cell);
      const raised = y - phase * 25;
      drawSprite(item === "water" ? "inventory-water.webp" : `item-${item}.webp`, x, raised, 15);
    }
  }

  function replayDuration(replay, timing) {
    const steps = Math.abs(replay.initialPositions[replay.slot] - replay.landing);
    const launch = replay.firstThrow ? timing.launch : 0;
    const diceEnd = launch + replay.diceDuration;
    const walkStart = diceEnd + timing.result + (replay.recoveries.walk.length ? timing.recovery : 0);
    const taxi = replay.taxis && steps ? timing.taxi : 0;
    const walkEnd = walkStart + steps * timing.step + taxi;
    const effectStart = walkEnd + (replay.surprise ? timing.surprise : 0) +
      (replay.recoveries.effect.length ? timing.recovery : 0);
    const effectEnd = effectStart + replay.effectDuration;
    const blocked = replay.walkBlock || replay.effectBlocks.length ? timing.block : 0;
    const slipped = replay.slips.length ? timing.slip : 0;
    const abductionStart = effectEnd + blocked + slipped;
    const end = abductionStart + (replay.abductions.length ? timing.abduction : 0) + timing.handoff;
    return { launch, diceEnd, walkStart, walkEnd, effectStart, effectEnd, blocked, slipped, abductionStart, end, taxi };
  }

  function renderReplay(replay, timeline, time, timing) {
    const { launch, diceEnd, walkStart, walkEnd, effectStart, effectEnd, blocked, slipped, abductionStart, end, taxi } = timeline;
    const walked = time >= walkEnd;
    const driving = time >= walkStart && !walked && taxi;
    const taxiEntry = taxi * .51;
    const taxiExit = taxi * .49;
    const walkTime = time - walkStart - taxiEntry;
    const walkProgress = Math.max(0, Math.min(1, walkTime / Math.max(1, walkEnd - walkStart - taxi)));
    const effectProgress = Math.max(0, Math.min(1, (time - effectStart) / Math.max(1, effectEnd - effectStart)));
    const effects = time >= end ? replay.finalEffects : time >= abductionStart ? replay.effects : replay.initialEffects;
    drawCells(replay, effects, walked, walked ? replay.finalReversed : replay.reversed);
    const rolling = time < diceEnd;
    const lookup = (time - launch) / Math.max(1, replay.diceDuration);
    const progress = Math.max(0, Math.min(1, lookup));
    const hidden = new Set(effects.abductions.filter(event => event.kind !== "item").map(event => event.slot));
    const settled = time >= effectEnd;
    const stable = time >= end ? replay.finalPositions : settled ? replay.positions : replay.initialPositions;
    const placements = GameShared.pawnLayout(stable, time < end ? replay.initialPins : []);
    const slipPhase = slipped ? (time - effectEnd) / slipped : -1;
    const blockPhase = blocked ? (time - effectEnd - slipped) / blocked : -1;
    replay.figures.forEach((figure, slot) => {
      const from = replay.initialPositions[slot];
      if (from === null || hidden.has(slot)) return;
      const move = replay.moves.find(event => event.slot === slot);
      const taxiRider = driving && slot === replay.slot && walkTime > 0 && time < walkEnd - taxiExit;
      const moving = slot === replay.slot && !walked;
      const [px, py] = settled ? tilePoint(stable[slot])
        : moving ? along(from, replay.landing, walkProgress)
          : move && time >= effectStart ? along(move.from, move.to, effectProgress, move.direct)
            : tilePoint(slot === replay.slot ? replay.landing : from);
      const layout = placements[slot];
      const size = layout.size * TILE;
      const x = px + (layout.x - .5) * TILE;
      const y = py + (layout.y - .5) * TILE;
      const hit = replay.hits.find(event => event.slot === slot && event.progress <= progress);
      const flat = time >= end ? replay.finalFlattened[slot] : (replay.initialFlattened[slot] || hit) && !(
        time >= walkStart && replay.recoveries.walk.includes(slot) ||
        time >= effectStart && replay.recoveries.effect.includes(slot)
      );
      const slip = slipPhase > 0 && slipPhase < 1 && replay.slips.some(event => event.slot === slot);
      const block = blockPhase > 0 && blockPhase < 1 && [replay.walkBlock, ...replay.effectBlocks].find(event => event?.slot === slot);
      miniature.save();
      miniature.translate(x, y);
      if (slip) {
        miniature.rotate(Math.sin(slipPhase * Math.PI) * .75);
        miniature.translate(TILE * .24 * Math.sin(slipPhase * Math.PI * 2), 0);
      }
      if (block) {
        const [tx, ty] = tilePoint(block.cell);
        const ratio = .3 * Math.sin(blockPhase * Math.PI);
        miniature.translate((tx - x) * ratio, (ty - y) * ratio);
      }
      if (!taxiRider) drawPawn(figure, 0, 0, size, flat);
      miniature.restore();
    });

    if (driving) {
      const from = replay.initialPositions[replay.slot];
      const [startX, startY] = tilePoint(from);
      const [lastX, lastY] = tilePoint(replay.landing);
      const [toward] = tilePoint(from + Math.sign(replay.landing - from));
      const east = toward === startX ? replay.landing > from : toward > startX;
      let [x, y] = along(from, replay.landing, walkProgress);
      if (walkTime <= 0) {
        const entry = east ? -TILE : SIZE + TILE;
        x = entry + (startX - entry) * Math.min(1, (time - walkStart) / (taxi * .42));
        y = startY;
      } else if (walkProgress >= 1) {
        const exit = east ? SIZE + TILE : -TILE;
        x = lastX + (exit - lastX) * Math.max(0, 1 - (walkEnd - time) / (taxi * .40));
        y = lastY;
      }
      miniature.save();
      miniature.translate(x, y);
      if (!east) miniature.rotate(Math.PI);
      drawSprite("item-autopilot.webp", 0, 0, TILE * 1.4);
      miniature.restore();
    }

    const pose = replay.dice[Math.round(progress * (replay.dice.length - 1))];
    if (pose) {
      const px = (pose[0] + 5) * TILE;
      const py = (pose[2] + 5) * TILE;
      const height = rolling ? Math.min(TILE, pose[1] * TILE) : 0;
      miniature.save();
      miniature.translate(px, py - height);
      miniature.scale(replay.scale ?? 1, replay.scale ?? 1);
      if (rolling) miniature.rotate(progress * Math.PI * 8);
      miniature.fillStyle = "#fbecd3";
      miniature.fillRect(-7, -7, 14, 14);
      miniature.fillStyle = "#4a3349";
      miniature.textAlign = "center";
      miniature.font = "bold 11px system-ui";
      miniature.fillText(rolling ? 1 + Math.floor(progress * 35) % 6 : replay.roll, 0, 4);
      miniature.restore();
    }
    drawBoardProps(effects, Math.max(0, Math.min(1, (time - abductionStart) / timing.abduction)), replay.abductions);
    if (replay.surprise?.item && walked && time < walkEnd + timing.surprise) {
      const [x, y] = tilePoint(replay.surprise.cell);
      const item = replay.surprise.item;
      drawSprite(item === "water" ? "inventory-water.webp" : `item-${item}.webp`, x, y - TILE * .6, TILE);
    }
  }

  function renderTelevisions(count, replay, serverTime, timing) {
    const changedCount = count !== monitors.length;
    televisions.hidden = count === 0;
    while (monitors.length < count) {
      const body = node("div", "television");
      const canvas = node("canvas", "television-picture");
      canvas.width = canvas.height = SIZE;
      canvas.setAttribute("aria-label", "Повтор предыдущего хода");
      const label = node("span", "television-label");
      body.append(canvas, label);
      televisions.append(body);
      monitors.push({ body, canvas, label });
    }
    while (monitors.length > count) monitors.pop().body.remove();
    if (!count) {
      cancelAnimationFrame(frameRequest);
      replayKey = undefined;
      return;
    }

    const key = replay?.completedAt ?? 0;
    if (key === replayKey && !changedCount) return;
    cancelAnimationFrame(frameRequest);
    replayKey = key;
    for (const { label } of monitors) {
      label.textContent = replay ? `Повтор · ход ${replay.round}` : "Ожидание повтора";
    }
    if (!replay) return;
    const timeline = replayDuration(replay, timing);
    const age = Math.max(0, serverTime - replay.completedAt);
    const start = performance.now() - (changedCount && age >= timeline.end ? 0 : age);
    const paint = now => {
      const elapsed = reducedMotion.matches ? timeline.end : Math.min(timeline.end, now - start);
      renderReplay(replay, timeline, elapsed, timing);
      for (const { canvas } of monitors) canvas.getContext("2d").drawImage(miniBoard, 0, 0);
      if (elapsed < timeline.end) frameRequest = requestAnimationFrame(paint);
    };
    frameRequest = requestAnimationFrame(paint);
  }

  return { renderBoardEffects, renderCranePicker, renderTelevisions };
})();
