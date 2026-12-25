const PAD = { style: 'trampoline', radius: 1.3, height: .12, hp: 30, limit: 2, life: 30, cooldown: 8 };
const TURRET = { style: 'turret', radius: .56, height: 1.36, hp: 45, limit: 1, life: 22, cooldown: 12 };
const DOWN = [0, -1, 0];
const RANGE = 38;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const surface = e => e.mode === 'fixed' && (e.kind === 'terrain' || e.kind === 'platform');

function placement(sim, knight, yaw, spec, devices) {
  const { radius, height } = spec;
  const reach = radius + .85;
  const dir = [-Math.sin(yaw), 0, -Math.cos(yaw)];
  if (sim.ray(knight.p, dir, reach, { exclude: [knight.id] })) return null;
  const x = knight.p[0] + dir[0] * reach, z = knight.p[2] + dir[2] * reach;
  const floor = sim.ray([x, knight.p[1], z], DOWN, knight.size[1] / 2 + .85);
  if (!floor || !surface(floor.entity) || floor.normal[1] < .99) return null;
  const y = floor.point[1];
  if (devices.some(e => Math.hypot(x - e.p[0], z - e.p[2]) < radius + e.size[0] / 2
    && Math.abs(y + height / 2 - e.p[1]) < (height + e.size[1]) / 2 + .05)) return null;

  // A footprint may straddle several independently destructible floor tiles.
  const supports = new Set([floor.entity]);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const edge = [x + Math.cos(a) * radius * .94, y + height + .05, z + Math.sin(a) * radius * .94];
    const hit = sim.ray(edge, DOWN, height + .09);
    if (!hit || !surface(hit.entity) || hit.normal[1] < .99 || Math.abs(hit.point[1] - y) > .035) return null;
    supports.add(hit.entity);
  }
  const { world, rapier } = sim.physics;
  const center = { x, y: y + height / 2 + .02, z };
  if (world.intersectionWithShape(center, { x: 0, y: 0, z: 0, w: 1 },
    new rapier.Cylinder(height / 2 - .02, radius), rapier.QueryFilterFlags.EXCLUDE_SENSORS)) return null;
  return { p: [x, y + height / 2, z], supports: [...supports] };
}

function deploy(sim, player, spec, devices, cooldownKey) {
  if (player[cooldownKey] > sim.time) return;
  const place = placement(sim, player.entity, player.input.yaw, spec, devices);
  if (!place) return;
  const { style, radius, height, hp } = spec;
  const owned = devices.filter(e => e.meta.owner === player.id && e.style === style);
  if (owned.length >= spec.limit) {
    sim.remove(owned[0]);
    devices.splice(devices.indexOf(owned[0]), 1);
  }
  const device = sim.add({
    kind: 'prop', style, mode: 'fixed', shape: 'cylinder', p: place.p,
    size: [radius * 2, height, radius * 2], hp, maxHp: hp, breakable: true,
    meta: { owner: player.id, team: 'knights', grabbable: false, decoy: spec === TURRET },
  });
  device.supports = place.supports;
  device.expiresAt = sim.time + spec.life;
  device.fireAt = sim.time + .3;
  devices.push(device);
  player[cooldownKey] = sim.time + spec.cooldown;
}

function bounce(sim, pad) {
  for (const player of sim.players.values()) {
    const e = player.entity;
    if (player.role !== 'knight' || !player.alive || !e || e.meta.held || e.meta.ride != null || e.meta.ledge) continue;
    const feet = e.p[1] - e.size[1] / 2 - pad.p[1] - pad.size[1] / 2;
    if (feet < -.18 || feet > .16 || e.v[1] > 2.5 || e.bounceAt > sim.time) continue;
    if (Math.hypot(e.p[0] - pad.p[0], e.p[2] - pad.p[2]) > pad.size[0] / 2 + .12) continue;
    sim.velocity(e, [e.v[0], 23, e.v[2]]);
    e.meta.airborne = true;
    e.bounceAt = sim.time + .4;
    pad.meta.pulse = sim.tick;
    sim.emit('jump', e.p, { id: e.id, trampoline: true });
  }
}

function fire(sim, turret, plates) {
  turret.fireAt = sim.time + .2;
  const origin = [...turret.p];
  origin[1] += turret.size[1] * .25;
  const targets = plates.filter(e => e.hp > 0 && distance(e.p, origin) <= RANGE)
    .sort((a, b) => distance(a.p, origin) - distance(b.p, origin));
  for (const target of targets) {
    const dir = target.p.map((v, i) => v - origin[i]);
    const hit = sim.ray(origin, dir, RANGE, { exclude: [turret.id] });
    if (hit?.entity.kind !== 'plate') continue;
    turret.meta.aim = hit.point.map((v, i) => v - origin[i]);
    turret.meta.pulse = sim.tick;
    turret.fireAt = sim.time + .75;
    sim.damage(hit.entity, 2, { source: turret.id, origin, point: hit.point });
    return;
  }
}

export function updateEngineer(sim) {
  const devices = [], plates = [];
  for (const e of sim.entities.values()) {
    if (e.kind === 'plate') plates.push(e);
    if (e.kind !== 'prop' || (e.style !== 'turret' && e.style !== 'trampoline')) continue;
    if (sim.time >= e.expiresAt || !sim.players.has(e.meta.owner)
      || e.supports.some(tile => sim.entities.get(tile.id) !== tile)) sim.remove(e);
    else devices.push(e);
  }
  for (const p of sim.players.values()) {
    if (p.specialty !== 'engineer' || p.role !== 'knight' || !p.alive || !p.entity || p.stunnedUntil > sim.time) continue;
    const { held, ride, ledge } = p.entity.meta;
    if (held || ride != null || ledge) continue;
    if (p.pressed.skill) deploy(sim, p, PAD, devices, 'skillAt');
    if (p.pressed.secondary) deploy(sim, p, TURRET, devices, 'secondaryAt');
  }
  for (const e of devices) {
    if (e.style === 'trampoline') bounce(sim, e);
    else if (sim.time >= e.fireAt) fire(sim, e, plates);
  }
}
