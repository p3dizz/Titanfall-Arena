const UP = [0, 1, 0];
const FORWARD = [0, 0, -1];
const SHIELD_MAX = 100;
const STOCK_MAX = { bomb: 5, rocket: 3 };
const TITAN_PARTS = new Set(['core', 'head', 'plate', 'hand', 'titan']);
const AMMO = {
  bomb:   { speed: 24, radius: 0.30, mass: 1.1, gravity: 1,    fuse: 2.7, blast: 5.2, damage: 47, push: 18 },
  rocket: { speed: 27, radius: 0.31, mass: 1.3, gravity: 0,    fuse: 7.5, blast: 6.4, damage: 68, push: 24 },
  cannon: { speed: 48, radius: 0.48, mass: 3.4, gravity: 0.08, fuse: 7,   blast: 7.8, damage: 98, push: 33 },
};

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, n) => [a[0] * n, a[1] * n, a[2] * n];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = a => Math.hypot(...a);
const unit = (a, fallback = FORWARD) => {
  const n = a && length(a);
  return n > 1e-5 ? scale(a, 1 / n) : fallback.slice();
};
const xyz = value => {
  const p = value?.p ?? value?.position ?? value;
  if (Array.isArray(p) && p.length >= 3) return p.slice(0, 3);
  if (Number.isFinite(p?.x) && Number.isFinite(p?.y) && Number.isFinite(p?.z)) return [p.x, p.y, p.z];
  return null;
};

function heading(player) {
  const yaw = player.input?.yaw || 0;
  return unit(xyz(player.input?.look), [-Math.sin(yaw), 0, -Math.cos(yaw)]);
}

function eye(player) {
  return add(player.entity.p, [0, 0.47, 0]);
}

function isRock(entity) {
  return entity.meta?.rock === true || [entity.kind, entity.style, entity.meta?.weapon].some(
    label => /^(rock|boulder|stone)(?:[-_]|$)/i.test(label ?? ''),
  );
}

function dynamic(entity) {
  return entity.mode === 'dynamic' || entity.body?.isDynamic?.() === true;
}

function isProjectile(entity) {
  return entity.kind === 'projectile' || (isRock(entity) && (dynamic(entity) || !entity.mode));
}

export function createWeapons(sim) {
  const players = new WeakMap();
  const flights = new WeakMap();
  const respawns = [];
  const now = () => sim.time;
  const classic = () => String(sim.mode?.id ?? sim.mode?.name ?? sim.mode ?? '').toLowerCase() === 'classic';
  const enabled = weapon => sim.rules?.[weapon] !== false;
  const assassin = player => player?.specialty === 'assassin';
  const knight = player => player?.alive && player.entity && player.role !== 'titan';
  const current = entity => !!entity && sim.entities.get(entity.id) === entity;
  const byEntity = entity => {
    for (const player of sim.players.values()) if (player.entity === entity) return player;
    return null;
  };

  function playerState(player) {
    let state = players.get(player);
    if (!state || state.entity !== player.entity) {
      state = { entity: player.entity, down: {}, cooldown: {}, rechargeAt: 0, brokenUntil: 0 };
      players.set(player, state);
    }
    if (player.entity) player.entity.meta ??= {};
    const inventory = player.inventory ??= {};
    inventory.bombs ??= classic() ? 4 : 3;
    if (assassin(player)) inventory.rockets = 0;
    else inventory.rockets ??= 1;
    inventory.shield ??= SHIELD_MAX;
    return state;
  }

  function flightState(entity, config = Object.hasOwn(AMMO, entity.meta?.weapon) ? AMMO[entity.meta.weapon] : null) {
    let state = flights.get(entity);
    if (!state) {
      const meta = entity.meta ??= {};
      state = {
        config, remaining: meta.fuse ?? config?.fuse ?? Infinity,
        from: entity.p.slice(), velocity: entity.v?.slice() ?? [0, 0, 0],
        held: !!meta.held, parried: !!meta.parried, team: meta.team,
        ownerUntil: now() + 0.2, graceUntil: 0, impactAt: -Infinity,
      };
      flights.set(entity, state);
    }
    return state;
  }

  function spawnProjectile(weapon, p, dir, options = {}) {
    if (!Object.hasOwn(AMMO, weapon)) return null;
    const base = AMMO[weapon];
    const config = {
      ...base,
      blast: options.blast ?? options.blastRadius ?? base.blast,
      damage: options.damage ?? base.damage,
      push: options.push ?? base.push,
    };
    const direction = unit(xyz(dir));
    const inherited = xyz(options.velocity ?? options.v);
    const velocity = inherited ?? scale(direction, options.speed ?? base.speed);
    const owner = options.owner?.id ?? options.owner ?? options.meta?.owner ?? null;
    if (weapon === 'rocket' && (assassin(options.owner) || assassin(sim.players.get(owner)))) return null;
    const team = options.team ?? options.meta?.team ?? (options.owner?.role === 'titan' || owner === 'titan' ? 'titan' : 'knight');
    const entity = sim.add({
      id: options.id, kind: 'projectile', style: options.style ?? weapon,
      mode: 'dynamic', shape: 'ball', p: p.slice(), v: velocity,
      radius: options.radius ?? base.radius, mass: options.mass ?? base.mass,
      friction: 0.3, restitution: weapon === 'bomb' ? 0.45 : 0.02,
      meta: {
        held: false, parried: false, ...options.meta, owner, weapon, team,
        fuse: options.fuse ?? options.meta?.fuse ?? base.fuse,
        ...(options.originId == null ? {} : { originId: options.originId }),
      },
    });
    if (!entity) return null;
    entity.body?.enableCcd?.(true);
    entity.body?.setGravityScale?.(options.gravity ?? base.gravity, true);
    entity.collider?.setRestitution?.(weapon === 'bomb' ? 0.45 : 0.02);
    flightState(entity, config).velocity = velocity.slice();
    sim.emit('launch', p, { id: entity.id, weapon, owner, team, dir: unit(velocity, direction) });
    return entity;
  }

  function hurt(entity, amount, source, point, push, player = byEntity(entity), info = {}) {
    const titan = TITAN_PARTS.has(entity.kind);
    const impulse = push && scale(push, Math.sqrt(clamp(entity.mass ?? entity.body?.mass?.() ?? 1, 1, 95)));
    const canDamage = amount > 0 && (player || titan || entity.breakable || entity.hp > 0);
    if (impulse && (!titan || !canDamage) && (dynamic(entity) || player)) sim.impulse(entity, impulse);
    if (canDamage) {
      return sim.damage(entity, amount, {
        ...info, source, point, ...(titan && impulse ? { impulse } : {}),
        ...(player ? { impact: true } : {}), // Weapon impacts have already resolved directional blocking.
      });
    }
    return false;
  }

  function shielding(player, from, incoming) {
    if (!knight(player) || !player.input?.buttons?.block || player.stunnedUntil > now()
        || player.entity.meta?.rolling || player.entity.meta?.held) return false;
    const state = playerState(player);
    if (state.brokenUntil > now() || player.inventory.shield <= 0 || !enabled('shield')) return false;
    const approach = incoming && length(incoming) > 0.5 ? scale(incoming, -1) : sub(from, eye(player));
    return dot(heading(player), unit(approach, UP)) >= 0.26;
  }

  function spendShield(player, cost) {
    const state = playerState(player);
    const absorbed = Math.min(player.inventory.shield, cost);
    player.inventory.shield = Math.max(0, player.inventory.shield - absorbed);
    state.rechargeAt = now() + 1.15;
    if (player.inventory.shield <= 0) {
      state.brokenUntil = now() + 1.45;
      player.stunnedUntil = Math.max(player.stunnedUntil ?? 0, now() + 0.24);
      player.entity.meta.block = player.entity.meta.blocking = false;
    }
    return absorbed / cost;
  }

  function rideSensor(rocket, riding) {
    const state = flightState(rocket);
    if (riding && state.rideSensor == null) {
      state.rideSensor = rocket.collider?.isSensor?.() ?? false;
      // The rocket still sweeps the world; its passenger cannot kick it off course.
      rocket.collider?.setSensor?.(true);
    } else if (!riding && state.rideSensor != null) {
      rocket.collider?.setSensor?.(state.rideSensor);
      delete state.rideSensor;
    }
  }

  function detach(player, rocket, velocity, impact = false) {
    if (player?.entity?.meta?.ride == null) return;
    const state = playerState(player);
    if (rocket?.meta?.rider === player.id) {
      delete rocket.meta.rider;
      rideSensor(rocket, false);
    }
    delete player.entity.meta.ride;
    state.mountAfter = now() + 0.4;
    if (knight(player)) {
      const carried = velocity ?? state.rideVelocity ?? player.entity.v ?? [0, 0, 0];
      sim.velocity(player.entity, add(scale(carried, impact ? 0.66 : 0.86), [0, impact ? 8.5 : 5.8, 0]));
    }
  }

  function eject(rocket, velocity, impact = false, surfaceNormal = null) {
    const player = sim.players.get(rocket.meta?.rider);
    if (player?.entity?.meta?.ride === rocket.id) {
      if (impact && surfaceNormal) {
        const normal = unit(surfaceNormal, scale(unit(velocity), -1));
        const intoSurface = Math.min(0, dot(velocity, normal));
        velocity = sub(velocity, scale(normal, 1.22 * intoSurface));
      }
      detach(player, rocket, velocity, impact);
    }
    if (rocket.meta) delete rocket.meta.rider;
    rideSensor(rocket, false);
  }

  function refreshFlight(entity, state) {
    const meta = entity.meta;
    const held = !!meta.held;
    if (meta.rider != null && sim.players.get(meta.rider)?.entity?.meta?.ride !== entity.id) {
      delete meta.rider;
      rideSensor(entity, false);
    }
    if (held) {
      if (meta.rider != null) eject(entity, state.velocity, true);
      state.holder = meta.heldBy;
      state.from = entity.p.slice();
    } else if (state.held || meta.team !== state.team || !!meta.parried !== state.parried) {
      // A Titan catch/release or swat can move a projectile across the hand in one tick.
      if (state.held && isRock(entity) && sim.entities.get(state.holder)?.kind === 'hand' && meta.team === state.team) {
        const pilot = [...sim.players.values()].find(player => player.role === 'titan');
        Object.assign(meta, { owner: pilot?.id ?? 'titan', team: 'titan', parried: false });
      }
      state.graceUntil = now() + (state.held ? 0.13 : 0.08);
      state.ownerUntil = now() + 0.23;
      state.from = entity.p.slice();
      if (meta.rider != null) eject(entity, state.velocity, true);
    }
    state.held = held;
    state.team = meta.team;
    state.parried = !!meta.parried;
  }

  function redirect(entity, player, direction, charge = 0, shield = false) {
    const state = flightState(entity);
    if (entity.meta.held || state.graceUntil > now()) return false;
    const meta = entity.meta;
    if (meta.rider != null && meta.rider !== player.id) eject(entity, state.velocity, true);
    const speed = Math.max(isRock(entity) ? 18 : 16, length(entity.v ?? state.velocity), length(state.velocity));
    const v = scale(unit(add(direction, [0, 0.11, 0])), clamp(speed * (shield ? 0.78 : 1.08 + 0.22 * charge), 12, 62));
    Object.assign(meta, { owner: player.id, team: 'knight', held: false, parried: true });
    Object.assign(state, {
      held: false, team: meta.team, parried: true, from: entity.p.slice(), velocity: v,
      graceUntil: now() + 0.12, ownerUntil: now() + 0.26,
    });
    // A parried bomb keeps its fuse but needs a short window to leave the guard.
    if (state.config && meta.weapon === 'bomb') state.remaining = Math.max(0.32, state.remaining);
    sim.velocity(entity, v);
    sim.emit('parry', entity.p, { id: entity.id, owner: player.id, weapon: meta.weapon ?? 'rock', shield, dir: unit(v), velocity: v });
    if (isRock(entity)) sim.emit('stone', entity.p, { id: entity.id, owner: player.id, dir: unit(v) });
    return true;
  }

  function startSwing(player, state) {
    if ((state.cooldown.hammer ?? 0) > now()) return;
    const charge = clamp((state.charge ?? 0) / 0.72, 0, 1);
    const velocity = player.entity.v ?? [0, 0, 0];
    const speed = Math.hypot(velocity[0], velocity[2]);
    const momentum = clamp(speed / 17, 0, 1);
    const forward = heading(player);
    const right = unit(cross(forward, UP), [1, 0, 0]);
    state.swing = {
      elapsed: 0, sample: -1, hit: new Set(), charge, forward, right,
      up: unit(cross(right, forward), UP), duration: 0.14 + charge * 0.04,
      reach: 2.85 + 0.95 * charge + 0.75 * momentum,
      damage: (25 + 38 * charge + 25 * momentum) * (assassin(player) ? 2 : 1),
      push: 8 + 14 * charge + 12 * momentum,
      arc: 0.82 + 0.2 * charge,
    };
    state.cooldown.hammer = now() + 0.34 + charge * 0.16;
    sim.emit('hammer', eye(player), { id: player.entity.id, owner: player.id, charge, speed, dir: forward, reach: state.swing.reach });
  }

  function tickSwing(player, state, dt) {
    const swing = state.swing;
    if (!swing) return;
    const segments = 12;
    swing.elapsed += dt;
    const last = Math.min(segments, Math.floor(segments * swing.elapsed / swing.duration));
    const origin = eye(player);
    for (let step = swing.sample + 1; step <= last; step++) {
      const angle = (2 * step / segments - 1) * swing.arc;
      const sweep = add(scale(swing.forward, Math.cos(angle)), scale(swing.right, Math.sin(angle)));
      for (const lift of [0, -0.23, 0.24]) {
        const dir = unit(add(sweep, scale(swing.up, lift + 0.12 * Math.sin(angle))));
        const options = {
          exclude: [player.entity.id], sensor: false,
          filter: entity => entity.kind !== 'supply' && entity.kind !== 'knight' && !(isProjectile(entity) && entity.meta?.held),
        };
        const hit = sim.combatRay ? sim.combatRay(player.id, origin, dir, swing.reach, options) : sim.ray(origin, dir, swing.reach, options);
        const entity = hit?.entity;
        if (!entity || swing.hit.has(entity.id)) continue;
        swing.hit.add(entity.id);
        if (isProjectile(entity)) {
          redirect(entity, player, unit(add(scale(swing.forward, 0.75), scale(dir, 0.25))), swing.charge);
          continue;
        }
        const point = hit.point ?? entity.p;
        const push = scale(unit(add(dir, [0, 0.2, 0])), swing.push);
        const damaged = hurt(entity, swing.damage, player.id, point, push, null, { origin, direction: dir });
        if (!damaged && !TITAN_PARTS.has(entity.kind)) sim.emit('stone', point, { id: entity.id, owner: player.id, dir, weapon: 'hammer' });
      }
    }
    swing.sample = last;
    if (last === segments) state.swing = null;
  }

  function throwBomb(player, state) {
    if (!enabled('bombs') || player.inventory.bombs <= 0 || (state.cooldown.bomb ?? 0) > now()) return false;
    const dir = unit(add(heading(player), [0, 0.21, 0]));
    const p = add(eye(player), scale(dir, 1.05));
    // Do not put the bomb on the far side of a wall when throwing at point-blank range.
    const hit = sim.ray(eye(player), dir, 1.2, { exclude: [player.entity.id], sensor: false });
    const start = hit ? add(hit.point, scale(dir, -0.32)) : p;
    if (!spawnProjectile('bomb', start, dir, {
      owner: player.id, velocity: add(scale(dir, AMMO.bomb.speed), scale(player.entity.v ?? [0, 0, 0], 0.33)),
    })) return false;
    player.inventory.bombs--;
    state.cooldown.bomb = now() + 0.46;
    return true;
  }

  function collect(player, entity) {
    const weapon = entity.meta?.weapon ?? entity.style;
    if (!Object.hasOwn(STOCK_MAX, weapon) || !enabled(`${weapon}s`) || !current(entity)) return false;
    playerState(player);
    if (weapon === 'rocket' && assassin(player)) return false;
    const slot = `${weapon}s`;
    const amount = Math.min(STOCK_MAX[weapon] - player.inventory[slot], Math.max(0, entity.meta?.amount ?? (weapon === 'bomb' ? 2 : 1)));
    if (amount <= 0) return false;
    player.inventory[slot] += amount;
    const point = entity.p.slice();
    const delay = entity.meta?.respawn ?? entity.meta?.respawnDelay ?? 9;
    if (typeof delay === 'number' && delay > 0) {
      respawns.push({ at: now() + delay, map: sim.map, world: sim.entities, spec: {
        id: entity.id, kind: 'supply', style: entity.style, mode: entity.mode ?? 'fixed',
        shape: entity.shape ?? 'ball', p: point, q: entity.q?.slice(), size: entity.size?.slice(),
        radius: entity.radius, sensor: true, collide: entity.collide, meta: { ...entity.meta },
      } });
    }
    sim.remove(entity);
    sim.emit('pickup', point, { id: entity.id, owner: player.id, weapon, amount });
    return true;
  }

  function buttonPoint(cannon) {
    return xyz(cannon.meta?.button) ?? cannon.p;
  }

  function onButton(player, cannon, interacting = false) {
    const point = buttonPoint(cannon);
    const delta = sub(player.entity.p, point);
    const foot = delta[1] - (player.entity.size?.[1] ?? 1.9) * 0.5;
    const radius = cannon.meta?.buttonRadius ?? (cannon.meta?.button ? 1.05 : 1.75);
    return Math.hypot(delta[0], delta[2]) <= radius + (interacting ? 0.65 : 0)
      && foot >= -0.85 && foot <= (interacting ? 1.65 : 0.85) && (interacting || (player.entity.v?.[1] ?? 0) < 2.7);
  }

  function titanHead() {
    const titan = sim.titan?.snapshot?.();
    return xyz(titan?.head) ?? xyz(titan?.headOrigin) ?? xyz(titan?.headP);
  }

  function stationShot(station, player, weapon, direction) {
    const meta = station.meta ??= {};
    const muzzle = xyz(meta.muzzle);
    const base = muzzle ?? add(station.p, [0, (station.size?.[1] ?? 1.4) * 0.5 + 0.35, 0]);
    const target = weapon === 'cannon' ? titanHead() : null;
    const dir = target ? unit(sub(target, base)) : unit(direction);
    const p = add(base, scale(dir, muzzle ? 0.36 : (weapon === 'cannon' ? 1.18 : 1.35)));
    return spawnProjectile(weapon, p, dir, { owner: player.id, originId: station.id });
  }

  function fireCannon(cannon, player) {
    if (!enabled('cannon')) return false;
    const meta = cannon.meta ??= {};
    if ((meta.cooldownUntil ?? 0) > now()) return false;
    const projectile = stationShot(cannon, player, 'cannon', xyz(meta.direction) ?? heading(player));
    if (!projectile) return false;
    meta.cooldownUntil = now() + (meta.cooldown ?? 4.8);
    sim.emit('cannon', projectile.p, { id: cannon.id, owner: player.id, button: buttonPoint(cannon), projectile: projectile.id });
    return true;
  }

  function loadLauncher(launcher, player) {
    const meta = launcher.meta ??= {};
    if (assassin(player) || !enabled('rockets') || meta.loaded || player.inventory.rockets <= 0) return false;
    player.inventory.rockets--;
    meta.loaded = true;
    meta.loadedBy = player.id;
    return true;
  }

  function useLauncher(launcher, player) {
    if (assassin(player) || !enabled('rockets')) return false;
    const meta = launcher.meta ??= {};
    if (!meta.loaded) return loadLauncher(launcher, player);
    if ((meta.cooldownUntil ?? 0) > now()) return false;
    const aim = heading(player);
    const dir = xyz(meta.direction) ?? unit([aim[0], Math.max(aim[1], 0.05), aim[2]]);
    const projectile = stationShot(launcher, player, 'rocket', dir);
    if (!projectile) return false;
    meta.loaded = false;
    delete meta.loadedBy;
    meta.cooldownUntil = now() + (meta.cooldown ?? 0.72);
    if (player.input?.buttons?.jump) mount(player, projectile);
    return true;
  }

  function rocketSeat(rocket, velocity) {
    return add(add(rocket.p, [0, (rocket.radius ?? 0.31) + 1.17, 0]), scale(unit(velocity), -0.48));
  }

  function mount(player, rocket = null) {
    const state = playerState(player);
    if (assassin(player) || !enabled('rockets') || player.entity.meta.ride || (state.mountAfter ?? 0) > now()) return false;
    let nearest = null;
    let distance = 4.35;
    for (const candidate of rocket ? [rocket] : sim.entities.values()) {
      if (candidate.kind !== 'projectile' || candidate.meta?.weapon !== 'rocket' || candidate.meta.held
          || candidate.meta.team === 'titan' || candidate.meta.rider != null) continue;
      const velocity = candidate.v ?? flightState(candidate).velocity;
      if (length(velocity) < 7) continue;
      const gap = length(sub(rocketSeat(candidate, velocity), player.entity.p));
      if (gap < distance) {
        nearest = candidate;
        distance = gap;
      }
    }
    if (!nearest) return false;
    player.entity.meta.ride = nearest.id;
    nearest.meta.rider = player.id;
    rideSensor(nearest, true);
    state.mountAfter = now() + 0.26;
    state.rideVelocity = (nearest.v ?? flightState(nearest).velocity).slice();
    return true;
  }

  function followRocket(player, state) {
    const rocket = sim.entities.get(player.entity.meta.ride);
    if (!rocket || rocket.meta.rider !== player.id || rocket.meta.held || rocket.meta.team === 'titan') {
      detach(player, rocket, state.rideVelocity, true);
      return;
    }
    const velocity = rocket.v ?? flightState(rocket).velocity;
    const delta = sub(rocketSeat(rocket, velocity), player.entity.p);
    const gap = length(delta);
    if (gap > 6.6 || length(velocity) < 5) {
      detach(player, rocket, velocity, true);
      return;
    }
    state.rideVelocity = velocity.slice();
    sim.velocity(player.entity, add(velocity, scale(unit(delta), Math.min(26, gap * 10))));
  }

  function nearestLauncher(player) {
    let found = null;
    let distance = 3.5;
    for (const entity of sim.entities.values()) {
      if (entity.kind !== 'launcher') continue;
      const gap = length(sub(entity.p, player.entity.p));
      if (gap < distance) {
        found = entity;
        distance = gap;
      }
    }
    return found;
  }

  function interact(player) {
    if (!knight(player) || player.stunnedUntil > now() || player.entity.meta?.held) return false;
    const state = playerState(player);
    if (player.entity.meta?.ride) {
      if ((state.mountAfter ?? 0) <= now()) detach(player, sim.entities.get(player.entity.meta.ride));
      return true;
    }
    if (mount(player)) return true;
    const targets = [];
    for (const entity of sim.entities.values()) {
      if (entity.kind === 'cannon') {
        if (onButton(player, entity, true)) targets.push([length(sub(buttonPoint(entity), player.entity.p)), entity]);
      } else if (entity.kind === 'launcher' || entity.kind === 'supply') {
        const gap = length(sub(entity.p, player.entity.p));
        if (gap <= (entity.kind === 'launcher' ? 3.5 : 2.4)) targets.push([gap, entity]);
      }
    }
    targets.sort((a, b) => a[0] - b[0]);
    for (const [, entity] of targets) {
      if (entity.kind === 'supply' ? collect(player, entity)
        : entity.kind === 'launcher' ? useLauncher(entity, player) : fireCannon(entity, player)) return true;
    }
    return false;
  }

  function update(dt) {
    for (let i = respawns.length - 1; i >= 0; i--) {
      const spawn = respawns[i];
      const sameArena = spawn.map === sim.map && spawn.world === sim.entities;
      if (sameArena && spawn.at > now()) continue;
      respawns.splice(i, 1);
      if (sameArena && !sim.entities.has(spawn.spec.id)) sim.add(spawn.spec);
    }

    for (const player of sim.players.values()) {
      if (!knight(player)) {
        if (player.entity?.meta?.ride) detach(player, sim.entities.get(player.entity.meta.ride));
        if (player.entity?.meta) player.entity.meta.block = player.entity.meta.blocking = false;
        continue;
      }
      const state = playerState(player);
      const meta = player.entity.meta ??= {};
      const buttons = player.input?.buttons ?? {};
      const pressed = key => !!(player.pressed?.has?.(key) || player.pressed?.[key] || (buttons[key] && !state.down[key]));
      const inhibited = player.stunnedUntil > now() || !!meta.held;
      meta.block = meta.blocking = enabled('shield') && !inhibited && !meta.rolling && !!buttons.block
        && player.inventory.shield > 0 && state.brokenUntil <= now();
      if (!buttons.block && state.rechargeAt <= now()) player.inventory.shield = Math.min(SHIELD_MAX, player.inventory.shield + 24 * dt);

      if (!inhibited) {
        if (pressed('jump')) {
          if (!meta.ride) mount(player);
          else if ((state.mountAfter ?? 0) <= now()) detach(player, sim.entities.get(meta.ride));
        }
        if (pressed('reload')) {
          const launcher = nearestLauncher(player);
          if (launcher) loadLauncher(launcher, player);
        }
        if (pressed('bomb') || (classic() && pressed('attack'))) throwBomb(player, state);
      }
      if (meta.ride) {
        if (meta.held || assassin(player)) {
          const rocket = sim.entities.get(meta.ride);
          if (rocket?.meta.rider === player.id) {
            delete rocket.meta.rider;
            rideSensor(rocket, false);
          }
          delete meta.ride;
        } else followRocket(player, state);
      }

      if (enabled('hammer') && !classic() && !inhibited && !meta.blocking) {
        if (player.released?.attack || !buttons.attack) {
          if ((state.charge ?? 0) > 0 || pressed('attack') || player.released?.attack) startSwing(player, state);
          state.charge = 0;
        }
        if (buttons.attack) state.charge = Math.min(0.72, (state.charge ?? 0) + dt);
        tickSwing(player, state, dt);
      } else {
        state.charge = 0;
        state.swing = null;
      }
      meta.hammerCharge = (state.charge ?? 0) / 0.72;
      for (const key of ['attack', 'bomb', 'reload', 'jump']) state.down[key] = !!buttons[key];
    }

    for (const entity of sim.entities.values()) {
      if (!isProjectile(entity)) continue;
      const state = flightState(entity);
      refreshFlight(entity, state);
      state.from = entity.p.slice();
      state.velocity = entity.v?.slice() ?? state.velocity;
    }
  }

  function canHit(projectile, entity, state) {
    if (!entity || entity === projectile || entity.kind === 'supply' || entity.sensor || entity.collider?.isSensor?.()) return false;
    const meta = projectile.meta;
    if (entity.meta?.ride === projectile.id || (entity.meta?.held && !TITAN_PARTS.has(entity.kind))) return false;
    if (now() < state.ownerUntil) {
      if (entity.id === meta.originId || (meta.owner != null && (entity.id === meta.owner || byEntity(entity)?.id === meta.owner))) return false;
      if (meta.team === 'titan' && TITAN_PARTS.has(entity.kind)) return false;
    }
    return true;
  }

  function sweepHit(projectile, state) {
    const delta = sub(projectile.p, state.from);
    const distance = length(delta);
    if (distance < 0.012) return null;
    const dir = scale(delta, 1 / distance);
    const radius = projectile.radius ?? state.config?.radius ?? 0.27;
    const exclude = [projectile.id];
    const filter = entity => canHit(projectile, entity, state);
    const options = { exclude, sensor: false, filter };
    let hit = sim.ray(state.from, dir, distance + radius * 0.8, options);
    const side = unit(cross(dir, UP), [1, 0, 0]);
    const above = unit(cross(side, dir), UP);
    // The offset rays cover a glancing collision that the center ray can miss.
    for (const axis of [side, above]) {
      for (const sign of [-1, 1]) {
        const edge = sim.ray(add(state.from, scale(axis, sign * radius * 0.65)), dir, distance + radius * 0.45, options);
        if (edge && (!hit || edge.distance < hit.distance)) hit = edge;
      }
    }
    return hit;
  }

  function damagesTeam(projectile, entity, player) {
    const { team, owner } = projectile.meta;
    if (player?.role === 'titan' || TITAN_PARTS.has(entity.kind)) return team !== 'titan';
    if (!player) return true;
    return team !== 'knight' || owner === player.id || sim.rules?.friendlyFire === true;
  }

  function explode(projectile, state, point, hit = null, spent = 0, directResolved = false) {
    if (!current(projectile) || projectile.meta.held) return;
    const { blast, damage, push } = state.config;
    const { owner, team, weapon, parried, rider } = projectile.meta;
    const direct = hit?.entity;
    if (rider != null) eject(projectile, state.velocity, true, hit ? hit.normal ?? scale(unit(state.velocity), -1) : null);
    sim.remove(projectile);
    sim.emit('explosion', point, { id: projectile.id, owner, team, weapon, parried, radius: blast });
    for (const entity of [...sim.entities.values()]) {
      const titan = TITAN_PARTS.has(entity.kind);
      if (!current(entity) || (entity === direct && directResolved) || entity.kind === 'supply' || entity.sensor
          || (entity.meta?.held && !titan)) continue;
      const delta = sub(entity.p, point);
      const distance = length(delta);
      const falloff = entity === direct ? 1 : clamp(1 - distance / blast, 0, 1);
      if (falloff <= 0) continue;
      const player = byEntity(entity);
      const power = 0.13 + falloff * 0.87;
      const hostile = damagesTeam(projectile, entity, player);
      const block = entity === direct && spent > 0 ? spent : hostile && shielding(player, point)
        ? spendShield(player, 24 + 30 * power) : 0;
      const force = scale(unit(add(unit(delta, UP), [0, 0.36, 0]), UP), push * power * (1 - block * 0.68));
      const amount = hostile ? damage * power * (1 - block * 0.84) * (titan ? 0.58 : rider != null && player?.id === rider ? 0.4 : 1) : 0;
      hurt(entity, amount, owner, titan ? entity.p : point, force, player, { origin: point });
    }
  }

  function impact(projectile, state, hit, contactForce = 0) {
    const entity = hit.entity;
    if (!current(entity) || !canHit(projectile, entity, state)) return false;
    const point = hit.point ?? projectile.p;
    const speed = length(state.velocity);
    const weapon = projectile.meta.weapon;
    const rock = !state.config && isRock(projectile);
    const player = byEntity(entity);
    if (rock && (speed < 8 || now() - state.impactAt < 0.32)) return false;
    if (!state.config && !rock) return false;
    let block = 0;
    if (damagesTeam(projectile, entity, player) && shielding(player, point, state.velocity)) {
      block = spendShield(player, rock ? 29 : weapon === 'bomb' ? 24 : weapon === 'rocket' ? 37 : 53);
      if (block >= 1 && redirect(projectile, player, heading(player), 0, true)) return true;
    }
    if (rock) {
      state.impactAt = now();
      if (damagesTeam(projectile, entity, player)) {
        const power = clamp(speed / 21, 0.45, 1.75);
        hurt(entity, 26 * power * (1 - block * 0.85), projectile.meta.owner, point,
          scale(unit(add(state.velocity, [0, 3.2, 0])), 13 * power * (1 - block * 0.68)), player);
      }
      sim.emit('stone', point, { id: projectile.id, owner: projectile.meta.owner, dir: unit(state.velocity) });
      return true;
    }
    if (weapon === 'bomb') {
      const normalSpeed = hit.normal && length(hit.normal) > 0.1 ? Math.abs(dot(state.velocity, hit.normal))
        : length(sub(state.velocity, projectile.v ?? state.velocity));
      const solidHit = player || TITAN_PARTS.has(entity.kind) || normalSpeed >= 15 || contactForce >= 1150;
      if (!solidHit) return false; // A soft hit can bounce; the fuse is still ticking.
    }
    let directResolved = false;
    if (TITAN_PARTS.has(entity.kind) && damagesTeam(projectile, entity, player)) {
      // The Titan resolves a guarded contact against the live projectile, before splash or removal.
      const meta = projectile.meta;
      const team = meta.team;
      const parried = meta.parried;
      hurt(entity, state.config.damage, meta.owner, point, scale(unit(state.velocity), state.config.push), player, {
        projectile: projectile.id, origin: state.from, direction: state.velocity,
      });
      if (!current(projectile)) return true;
      if (meta.held || meta.team !== team || meta.parried !== parried) {
        refreshFlight(projectile, state);
        return true;
      }
      directResolved = true;
    }
    explode(projectile, state, point, hit, block, directResolved);
    return true;
  }

  function afterStep(dt, contacts = []) {
    const byProjectile = new Map();
    for (const { a, b, force, point, normal } of contacts) {
      const e1 = typeof a === 'object' ? a : sim.entities.get(a);
      const e2 = typeof b === 'object' ? b : sim.entities.get(b);
      if (!e1 || !e2) continue;
      for (const [projectile, other] of [[e1, e2], [e2, e1]]) {
        if (!isProjectile(projectile)) continue;
        if (!byProjectile.has(projectile)) byProjectile.set(projectile, []);
        const axis = xyz(normal);
        byProjectile.get(projectile).push({ entity: other, force, point: xyz(point), normal: projectile === e1 ? axis : axis && scale(axis, -1) });
      }
    }
    for (const projectile of [...sim.entities.values()]) {
      if (!current(projectile) || !isProjectile(projectile)) continue;
      const state = flightState(projectile);
      refreshFlight(projectile, state);
      if (state.held) continue;
      state.remaining -= dt;
      if (state.graceUntil <= now()) {
        if (state.config && state.remaining <= 0) {
          explode(projectile, state, projectile.p);
          continue;
        }
        const hit = state.config || length(state.velocity) >= 8 ? sweepHit(projectile, state) : null;
        const handled = hit && impact(projectile, state, hit);
        if (!handled) {
          for (const contact of byProjectile.get(projectile) ?? []) {
            if (impact(projectile, state, contact, contact.force)) break;
          }
        }
      }
      state.from = projectile.p.slice();
      state.velocity = projectile.v?.slice() ?? state.velocity;
    }

    for (const entity of [...sim.entities.values()]) {
      if (!current(entity) || (entity.kind !== 'supply' && entity.kind !== 'cannon')) continue;
      for (const player of sim.players.values()) {
        if (!knight(player) || player.stunnedUntil > now() || player.entity.meta?.held) continue;
        if (entity.kind === 'supply') {
          if (length(sub(entity.p, player.entity.p)) <= 1.25 && collect(player, entity)) break;
        } else if (!player.entity.meta?.ride && onButton(player, entity) && fireCannon(entity, player)) break;
      }
    }
  }

  return { update, afterStep, interact, spawnProjectile };
}
