const { Body, Box, ContactMaterial, ConvexPolyhedron, Material, Plane, Quaternion, Vec3, World } = require("cannon-es");
const { BOARD_SIZE, cellCenter, dieCell } = require("./board-rules");

const halfSize = .34;
const roundRadius = .09;
const tableEdge = BOARD_SIZE / 2;
const step = 1 / 180;
const ticksPerFrame = 3;
const maxSteps = 600;
const pawnRadius = .27;
const nearClearance = .32;
const warningClearance = .52;
const faceNormals = [
  new Vec3(0, 1, 0), new Vec3(1, 0, 0), new Vec3(0, 0, 1),
  new Vec3(0, 0, -1), new Vec3(-1, 0, 0), new Vec3(0, -1, 0)
];

function resizeDicePose(pose, scale) {
  if (!pose) return null;
  const [x, , z, ...rotation] = pose;
  const height = halfSize * scale;
  const edge = tableEdge - height;
  return [Math.max(-edge, Math.min(edge, x)), height, Math.max(-edge, Math.min(edge, z)), ...rotation];
}

function occupiedDiceCells(pose, scale) {
  const center = dieCell(pose);
  if (scale <= 1) return center === null ? [] : [center];
  const [x, , z, ...rotation] = pose;
  const orientation = new Quaternion(...rotation);
  const edge = orientation.vmult(new Vec3(1, 0, 0));
  const other = orientation.vmult(new Vec3(0, 1, 0));
  const axis = Math.hypot(edge.x, edge.z) > .5 ? edge : other;
  const length = Math.hypot(axis.x, axis.z) || 1;
  const ux = axis.x / length;
  const uz = axis.z / length;
  const reach = halfSize * scale;
  // Ignore a die only grazing a tile's rim.
  const core = .30;
  const tileProjection = core * (Math.abs(ux) + Math.abs(uz));
  const dieProjection = reach * (Math.abs(ux) + Math.abs(uz));
  return Array.from({ length: BOARD_SIZE ** 2 }, (_, cell) => cell).filter(cell => {
    const point = cellCenter(cell);
    const dx = point.x - x;
    const dz = point.z - z;
    return Math.abs(dx) < dieProjection + core && Math.abs(dz) < dieProjection + core &&
      Math.abs(dx * ux + dz * uz) < reach + tileProjection &&
      Math.abs(dx * uz - dz * ux) < reach + tileProjection;
  });
}

function makeDieShape(scale) {
  const extent = halfSize * scale;
  const inset = extent - roundRadius * scale * (2 / 3);
  const vertices = [];
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      for (const z of [-1, 1]) {
        vertices.push(new Vec3(x * extent, y * inset, z * inset),
          new Vec3(x * inset, y * extent, z * inset), new Vec3(x * inset, y * inset, z * extent));
      }
    }
  }
  // Six flat faces, twelve bevels and eight clipped corners.
  const faces = [
    [6, 0, 3, 9], [4, 1, 13, 16], [14, 2, 8, 20], [11, 5, 17, 23], [19, 7, 10, 22], [15, 12, 18, 21],
    [3, 0, 1, 4], [2, 0, 6, 8], [9, 3, 5, 11], [7, 6, 9, 10], [13, 1, 2, 14], [5, 4, 16, 17],
    [8, 7, 19, 20], [22, 10, 11, 23], [13, 12, 15, 16], [18, 12, 14, 20], [17, 15, 21, 23], [21, 18, 19, 22],
    [1, 0, 2], [5, 3, 4], [8, 6, 7], [10, 9, 11], [14, 12, 13], [16, 15, 17], [19, 18, 20], [23, 21, 22]
  ];
  return new ConvexPolyhedron({ vertices, faces });
}

function pawnReactions(frames, pawns, scale) {
  // Match the footprint and upper body of the upright pawn on the board.
  const sensors = pawns.map(({ slot, x, z, scale = 1 }) => ({
    slot,
    centers: [.24, .48].map(y => new Vec3(x, y * scale, z)),
    radius: pawnRadius * scale,
    clearance: null,
    warningTick: null,
    near: null,
    hit: false
  }));
  const hits = [];
  const position = new Vec3();
  const orientation = new Quaternion();
  const from = new Quaternion();
  const to = new Quaternion();
  const inverse = new Quaternion();
  const local = new Vec3();
  const core = (halfSize - roundRadius) * scale;
  const radius = roundRadius * scale;
  const duration = (frames.length - 1) * ticksPerFrame;

  for (let tick = 0; tick <= duration; tick++) {
    const index = Math.floor(tick / ticksPerFrame);
    const start = frames[index];
    const end = frames[index + 1] ?? start;
    const share = (tick % ticksPerFrame) / ticksPerFrame;
    position.set(
      start[0] + (end[0] - start[0]) * share,
      start[1] + (end[1] - start[1]) * share,
      start[2] + (end[2] - start[2]) * share
    );
    from.set(...start.slice(3));
    to.set(...end.slice(3));
    from.slerp(to, share, orientation);
    orientation.conjugate(inverse);

    const contacts = [];
    for (const sensor of sensors) {
      if (sensor.hit) continue;
      const previous = sensor.clearance;
      sensor.clearance = Math.min(...sensor.centers.map(center => {
        center.vsub(position, local);
        inverse.vmult(local, local);
        return Math.hypot(
          Math.max(0, Math.abs(local.x) - core),
          Math.max(0, Math.abs(local.y) - core),
          Math.max(0, Math.abs(local.z) - core)
        ) - radius - sensor.radius;
      }));
      if (sensor.clearance > warningClearance) sensor.warningTick = null;
      if (previous === null || previous <= 0 || sensor.clearance >= previous || sensor.clearance > warningClearance) continue;

      sensor.warningTick ??= tick;
      if (sensor.clearance > nearClearance) continue;
      const reaction = { slot: sensor.slot, progress: tick / duration, warningProgress: sensor.warningTick / duration };
      if (sensor.clearance <= 0) {
        sensor.hit = true;
        contacts.push({ ...reaction, distance: sensor.centers[0].distanceSquared(position) });
      } else if (!sensor.near || sensor.clearance < sensor.near.clearance) {
        sensor.near = { ...reaction, clearance: sensor.clearance };
      }
    }
    contacts.sort((a, b) => a.distance - b.distance);
    for (const { distance, ...hit } of contacts) hits.push(hit);
  }

  const nearMisses = sensors.flatMap(({ hit, near }) => {
    if (hit || !near) return [];
    const { clearance, ...reaction } = near;
    return [reaction];
  });
  return { hits, nearMisses };
}

function launchAngle(position, restingPose, aim, target, random) {
  if (aim) return Math.atan2(aim.z, aim.x) + (random() * 2 - 1) * (.24 + .16 * (1 - aim.power));
  if (target) return Math.atan2(target.z - position.z, target.x - position.x) + (random() - .5) * .8;
  return restingPose ? random() * Math.PI * 2 : Math.PI * (.67 + random() * .19);
}

function simulateThrow(roll, restingPose, pawns, aim, { random, scale, bouncy, turbo }, acceptShortThrow, target = null) {
  const large = scale > 1;
  const speedBoost = turbo ? 1.9 : bouncy ? 1.65 : large ? .92 : 1;
  const liftBoost = bouncy ? 1.15 : large ? .9 : 1;
  const wallBounce = bouncy ? .88 : large ? .40 : .48;
  const landingBounce = bouncy ? .62 : large ? .32 : .39;
  const world = new World({ gravity: new Vec3(0, -19, 0), allowSleep: true });
  world.solver.iterations = 16;
  const clay = new Material("clay");
  const floor = new Material("floor");
  const rim = new Material("rim");
  const floorContact = new ContactMaterial(clay, floor, { friction: bouncy ? .26 : .40 });
  world.addContactMaterial(floorContact);
  world.addContactMaterial(new ContactMaterial(clay, rim, { friction: .16, restitution: wallBounce }));

  const ground = new Body({ mass: 0, shape: new Plane(), material: floor });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(ground);
  const walls = [];
  for (const side of [-1, 1]) {
    const edge = side * (tableEdge + .08);
    walls.push(
      [new Vec3(edge, 2, 0), new Vec3(.08, 2, tableEdge + .16)],
      [new Vec3(0, 2, edge), new Vec3(tableEdge + .16, 2, .08)]
    );
  }
  for (const [position, size] of walls) {
    world.addBody(new Body({ mass: 0, position, shape: new Box(size), material: rim }));
  }

  const position = restingPose
    ? new Vec3(...restingPose.slice(0, 3))
    : new Vec3(tableEdge - .86, 1.64, -tableEdge + 1.25 + random() * 2);
  const angle = launchAngle(position, restingPose, aim, target, random);
  const speed = ((restingPose ? 3.95 : 4.9) + random() * .75 + (aim ? .74 * (aim.power - .5) : 0)) * speedBoost;
  const lift = restingPose ? (7.65 + random() * .65) * liftBoost : -1.65 - random() * .6;
  const edgeMargin = halfSize * scale + .24;
  function edgeSafeVelocity(velocity, coordinate) {
    if (velocity * coordinate <= 0) return velocity;
    if (Math.abs(coordinate) > tableEdge - edgeMargin) return -velocity;
    const headsOut = Math.abs(coordinate + velocity * .55) > tableEdge - edgeMargin;
    return headsOut && (!aim || acceptShortThrow) ? -velocity : velocity;
  }
  const velocity = new Vec3(
    edgeSafeVelocity(Math.cos(angle) * speed, position.x),
    lift,
    edgeSafeVelocity(Math.sin(angle) * speed, position.z)
  );
  const spin = new Vec3(velocity.z * 2.5, -3 + random() * 6, -velocity.x * 2.5);
  const die = new Body({
    mass: scale ** 3,
    shape: makeDieShape(scale),
    material: clay,
    position,
    velocity,
    angularVelocity: restingPose ? new Vec3() : spin,
    linearDamping: .33, angularDamping: .34, sleepSpeedLimit: .14, sleepTimeLimit: .12
  });
  if (restingPose) die.quaternion.set(...restingPose.slice(3));
  else die.quaternion.setFromEuler(random() * 6, random() * 6, random() * 6);
  world.addBody(die);

  const poses = [];
  const floorImpacts = [];
  const spinStart = 12;
  let apex = position.y;
  let tick = 0;
  let floorSpeed = 0;
  die.addEventListener("collide", ({ body, contact }) => {
    if (body === ground) {
      floorSpeed = Math.max(floorSpeed, contact.getImpactVelocityAlongNormal());
    }
  });
  for (; tick < maxSteps; tick++) {
    if (tick % ticksPerFrame === 0) poses.push([die.position.clone(), die.quaternion.clone()]);
    // Let the die clear the floor before it starts spinning.
    if (restingPose && tick === spinStart) die.angularVelocity.copy(spin);
    // Let the first hard landing rebound and damp the small contacts as the die settles.
    const impact = Math.min(1, Math.max(0, -die.velocity.y / 5.4));
    floorContact.restitution = .31 + landingBounce * impact;
    floorSpeed = 0;
    world.step(step);
    // Keep one sound per landing, even when several corners hit on the same step.
    if (floorSpeed >= .45) floorImpacts.push({ tick: tick + 1, speed: floorSpeed });
    apex = Math.max(apex, die.position.y);
    if (die.sleepState === Body.SLEEPING) break;
  }

  const elevations = faceNormals.map(normal => die.quaternion.vmult(normal).y);
  const highest = Math.max(...elevations);
  const moved = Math.hypot(die.position.x - position.x, die.position.z - position.z);
  if (!acceptShortThrow && (highest < .999 || die.sleepState !== Body.SLEEPING || moved < .85 || (restingPose && apex < 1.4))) return null;

  const upperFace = faceNormals[elevations.indexOf(highest)];
  const faceRotation = new Quaternion();
  faceRotation.setFromVectors(faceNormals[roll - 1], upperFace);
  const flatten = new Quaternion();
  flatten.setFromVectors(die.quaternion.vmult(upperFace), new Vec3(0, 1, 0));
  const finalPosition = new Vec3(die.position.x, halfSize * scale, die.position.z);
  const finalSpin = flatten.mult(die.quaternion);
  const settleFrames = highest < .999 ? 8 : 3;
  for (let frame = 1; frame <= settleFrames; frame++) {
    const share = frame / settleFrames;
    const center = new Vec3();
    die.position.lerp(finalPosition, share, center);
    poses.push([center, die.quaternion.slerp(finalSpin, share, new Quaternion())]);
  }

  const identity = new Quaternion();
  const frames = poses.map(([center, orientation], index) => {
    // Change the face during the spin so the die lifts off in its resting orientation.
    const progress = Math.min(1, Math.max(0, (index - spinStart / ticksPerFrame) / 12));
    const blend = progress * progress * (3 - 2 * progress);
    const rotation = restingPose ? identity.slerp(faceRotation, blend, new Quaternion()) : faceRotation;
    return [...center.toArray(), ...orientation.mult(rotation).toArray()].map(value => Math.round(value * 10000) / 10000);
  });
  if (restingPose) frames[0] = restingPose;
  const floorSounds = floorImpacts.map(({ tick, speed }) => ({
    progress: Math.min(1, tick / (ticksPerFrame * (frames.length - 1))),
    volume: .06 + .94 * Math.min(1, speed / 11) ** 1.35
  }));
  return { frames, floorSounds, ...pawnReactions(frames, pawns, scale) };
}

function rollDice(roll, restingPose, pawns, aim = null, { target = null, random = Math.random, scale = 1, bouncy = false, turbo = false } = {}) {
  restingPose = resizeDicePose(restingPose, scale);
  const physics = { random, scale, bouncy, turbo };
  if (target && (Number.isInteger(target.cell) || pawns.some(({ slot }) => slot === target.slot))) {
    const pawn = pawns.find(({ slot }) => slot === target.slot);
    const center = pawn ? { x: pawn.x, z: pawn.z } : cellCenter(target.cell);
    // Keep an aimed result only when the simulated throw actually reaches the target.
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = simulateThrow(roll, restingPose, pawns, aim, physics, false, center);
      if (!result) continue;
      if (pawn ? result.hits.some(({ slot }) => slot === pawn.slot)
        : !result.hits.length && dieCell(result.frames.at(-1)) === target.cell) return result;
    }
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = simulateThrow(roll, restingPose, pawns, aim, physics, false);
    if (result) return result;
  }
  return simulateThrow(roll, restingPose, pawns, aim, physics, true);
}

module.exports = { rollDice, resizeDicePose, occupiedDiceCells };
