const RADIUS = 0.44;
const HALF = 1.04;
const DUCK_DROP = 0.66;
const MASS = 72;
const HP = 100;
const GRAVITY_SCALE = 2.2;
const COYOTE = 0.12;
const JUMP_BUFFER = 0.14;
const HOOK_RANGE = 62;
const HOOK_COOLDOWN = 0.65;
const ROPE_MIN = 2.3;

const UP = [0, 1, 0];
const DOWN = [0, -1, 0];
const IDENTITY = [0, 0, 0, 1];
const ROTATION = { x: 0, y: 0, z: 0, w: 1 };
const TERRAIN = new Set(['terrain', 'platform', 'prop']);
const TITAN = new Set(['head', 'hand', 'core', 'plate']);
const isSupport = e => TERRAIN.has(e.kind) || TITAN.has(e.kind);
const canHook = e => isSupport(e) && e.meta?.grappleable !== false;
const isSolid = e => e && e.kind !== 'projectile';
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = a => Math.hypot(...a);
const unit = a => mul(a, 1 / (length(a) || 1));
const horizontal = a => [a[0], 0, a[2]];
const offset = (p, y) => [p[0], p[1] + y, p[2]];
const forward = yaw => [-Math.sin(yaw), 0, -Math.cos(yaw)];
const xyz = v => ({ x: v[0], y: v[1], z: v[2] });
const arr = v => [v.x, v.y, v.z];
const inverse = ([x, y, z, w]) => [-x, -y, -z, w];

function rotate(v, [x, y, z, w]) {
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}

const position = e => e.body?.translation ? arr(e.body.translation()) : e.p;
const velocity = e => e.body?.linvel ? arr(e.body.linvel()) : e.v;
function rotation(e) {
  const q = e.body?.rotation?.();
  return q ? [q.x, q.y, q.z, q.w] : (e.q ?? IDENTITY);
}
const toLocal = (e, p) => rotate(sub(p, position(e)), inverse(rotation(e)));
const toWorld = (e, p) => add(position(e), rotate(p, rotation(e)));
const pointVelocity = (e, point) => e.body?.velocityAtPoint ? arr(e.body.velocityAtPoint(xyz(point))) : velocity(e);

// The head is a tracked pose root without a solid collider. Its bounds still give the hook a pick target.
function headEntry(e, origin, dir, max) {
  const p = toLocal(e, origin);
  const v = rotate(dir, inverse(rotation(e)));
  let from = 0;
  let to = max;
  for (let i = 0; i < 3; i++) {
    const h = e.size[i] * 0.5;
    if (Math.abs(v[i]) < 1e-6) {
      if (Math.abs(p[i]) > h) return null;
      continue;
    }
    const a = (-h - p[i]) / v[i];
    const b = (h - p[i]) / v[i];
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
    if (from > to) return null;
  }
  return from;
}

export function createKnights(sim) {
  const states = new WeakMap();
  const { world, rapier } = sim.physics ?? {};
  const headroomShape = rapier && new rapier.Capsule(DUCK_DROP * 0.5, RADIUS - 0.025);
  const clearanceShape = rapier && new rapier.Capsule(HALF - RADIUS, RADIUS - 0.025);
  const gravity = () => Math.abs(world?.gravity?.y ?? 9.81) * GRAVITY_SCALE;
  const jumpSpeed = height => Math.sqrt(2 * gravity() * height);
  const entityOf = player => typeof player.entity === 'object' ? player.entity : sim.entities.get(player.entity);

  function spawn(player, p) {
    if (entityOf(player)) despawn(player);
    const at = p ?? sim.map.spawns?.[0] ?? [0, HALF + 0.1, 0];
    const e = sim.add({
      id: `knight:${player.id}`, kind: 'knight', style: 'knight', mode: 'dynamic', shape: 'capsule',
      p: [...at], size: [2 * RADIUS, 2 * HALF, 2 * RADIUS], radius: RADIUS, mass: MASS,
      meta: { playerId: player.id, skin: player.skin, yaw: player.input?.yaw ?? 0, grapple: null, ropeLength: null, rolling: false,
        ducking: false, block: false, damage: 0, airborne: true, ledge: false },
    });
    e.body.enableCcd(true);
    e.body.lockRotations(true, true);
    e.body.setGravityScale(GRAVITY_SCALE, true);
    e.collider.setFriction(0.045);
    e.collider.setFrictionCombineRule(rapier?.CoefficientCombineRule?.Min ?? 1);
    e.collider.setRestitution(0);
    e.hp = e.maxHp = HP;
    player.entity = e;
    player.alive = true;
    player.stunnedUntil = 0;
    player.grappleCooldown = 0;
    states.set(e, {
      player, groundAt: -Infinity, noGroundUntil: 0, airJump: true, jumpUntil: -Infinity,
      rollUntil: 0, rollReady: 0, hookReady: 0, rope: null, ledge: null, ledgeReady: 0,
      stride: 0, held: null, thrown: null, preStepV: null, nextAttack: 0, nextBomb: 0,
      aiPhase: Array.from(String(player.id), ch => ch.charCodeAt(0) * 0.51).reduce((a, b) => a + b, 0),
    });
    return e;
  }

  function despawn(player) {
    const e = entityOf(player);
    if (e && sim.entities.get(e.id) === e) sim.remove(e);
    if (e) states.delete(e);
    player.entity = null;
    player.alive = false;
    player.grappleCooldown = 0;
  }

  function ray(e, p, dir, range, filter) {
    return sim.ray(p, dir, range, { exclude: [e.id], sensor: false, filter });
  }

  function support(e, v) {
    const p = offset(e.p, -HALF + 0.34);
    const r = RADIUS * 0.67;
    for (const [x, z] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      const hit = ray(e, [p[0] + x, p[1], p[2] + z], DOWN, 0.47, isSupport);
      if (!hit || hit.normal[1] < 0.53) continue;
      const vel = pointVelocity(hit.entity, hit.point);
      const normalSpeed = dot(sub(v, vel), hit.normal);
      if (normalSpeed > 2.5 || (normalSpeed < -7 && hit.distance > 0.36)) continue;
      return { hit, vel };
    }
    return null;
  }

  function markGround(e, s, ground) {
    e.meta.airborne = !ground;
    if (ground) {
      s.groundAt = sim.time;
      s.airJump = true;
    }
  }

  function overlaps(e, p, shape) {
    return shape && world?.intersectionWithShape(xyz(p), ROTATION, shape, rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined, e.collider, e.body);
  }

  function hasHeadroom(e, p) {
    if (overlaps(e, offset(p, HALF - RADIUS - DUCK_DROP * 0.5), headroomShape)) return false;
    const bottom = offset(p, HALF - DUCK_DROP - 0.08);
    const r = RADIUS * 0.79;
    for (const [x, z] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      if (ray(e, [bottom[0] + x, bottom[1], bottom[2] + z], UP, DUCK_DROP + 0.1, isSolid)) return false;
    }
    return true;
  }

  function duck(e, down) {
    if (down === e.meta.ducking || (!down && !hasHeadroom(e, e.p))) return;
    e.collider.setHalfHeight(HALF - RADIUS - (down ? DUCK_DROP * 0.5 : 0));
    e.collider.setTranslationWrtParent({ x: 0, y: down ? -DUCK_DROP * 0.5 : 0, z: 0 });
    e.meta.ducking = down;
  }

  function releaseHook(e, s, reason) {
    if (!s.rope) return;
    s.rope = null;
    e.meta.grapple = null;
    e.meta.ropeLength = null;
    s.hookReady = sim.time + HOOK_COOLDOWN;
    s.player.grappleCooldown = HOOK_COOLDOWN;
    sim.emit('grapple', e.p, { id: e.id, active: false, reason });
  }

  function shootHook(e, s, input, facing) {
    const aim = input.look;
    const dir = Array.isArray(aim) && aim.length === 3 && aim.every(Number.isFinite) && length(aim) > 0.01 ? unit(aim) : facing;
    const origin = offset(e.p, 0.55);
    let hit = ray(e, origin, dir, HOOK_RANGE, isSolid);
    let head = null;
    for (const anchor of sim.entities.values()) {
      if (anchor.kind !== 'head' || !canHook(anchor)) continue;
      head ??= anchor;
      if (anchor.collider && !anchor.collider.isSensor?.()) continue;
      const distance = headEntry(anchor, origin, dir, hit?.distance ?? HOOK_RANGE);
      if (distance != null) hit = { entity: anchor, point: add(origin, mul(dir, distance)), distance };
    }
    if (!hit || !canHook(hit.entity) || hit.distance < 0.4) {
      s.hookReady = sim.time + 0.25;
      s.player.grappleCooldown = 0.25;
      sim.emit('grapple', origin, { id: e.id, active: false, reason: 'miss' });
      return;
    }
    const rigSurface = hit.entity.kind === 'plate' || hit.entity.kind === 'core';
    const anchor = rigSurface && head && length(sub(position(head), hit.point)) < 2.5 ? head : hit.entity;
    const ropeLength = Math.max(ROPE_MIN, hit.distance - clamp(hit.distance * 0.16, 0.85, 4.5));
    s.rope = { anchor, local: toLocal(anchor, hit.point), length: ropeLength, blockedFor: 0, attachedAt: sim.time };
    e.meta.grapple = [...hit.point];
    e.meta.ropeLength = ropeLength;
    s.ledge = null;
    e.meta.ledge = false;
    sim.emit('grapple', hit.point, { id: e.id, target: anchor.id, origin, active: true });
  }

  function pullRope(e, s, v, reeling, dt) {
    const rope = s.rope;
    const anchor = rope.anchor;
    if (sim.entities.get(anchor.id) !== anchor || !canHook(anchor)) { releaseHook(e, s, 'anchor'); return v; }
    const point = toWorld(anchor, rope.local);
    const origin = offset(e.p, 0.55);
    const delta = sub(point, origin);
    const distance = length(delta);
    if (distance > HOOK_RANGE + 18) { releaseHook(e, s, 'range'); return v; }
    e.meta.grapple = point;
    if (distance < 0.05) return v;
    const dir = mul(delta, 1 / distance);
    const obstruction = distance > 1 ? ray(e, origin, dir, distance - 0.55, isSolid) : null;
    rope.blockedFor = obstruction ? rope.blockedFor + dt : 0;
    if (rope.blockedFor > 0.13) { releaseHook(e, s, 'obstructed'); return v; }

    if (reeling) rope.length = Math.max(ROPE_MIN, rope.length - 12 * dt);
    e.meta.ropeLength = rope.length;
    const extension = distance - rope.length;
    const outwardSpeed = -dot(sub(v, pointVelocity(anchor, point)), dir);
    if (extension < 0 && extension + outwardSpeed * dt <= 0) return v;
    // A unilateral spring-damper: apply only radial tension, leaving swing momentum intact.
    const tension = clamp(30 * Math.max(0, extension) + 8 * outwardSpeed, 0, 105);
    return add(v, mul(dir, tension * dt));
  }

  function tryLedge(e, s, dir, v) {
    if (sim.time < s.ledgeReady || sim.time - s.groundAt < COYOTE || v[1] > 2.5 || v[1] < -16) return false;
    const wall = ray(e, offset(e.p, 0.42), dir, RADIUS + 0.52, target => TERRAIN.has(target.kind));
    if (!wall || Math.abs(wall.normal[1]) > 0.32 || dot(dir, wall.normal) > -0.38) return false;
    const outward = unit(horizontal(wall.normal));
    const lip = add(wall.point, mul(outward, -0.46));
    const top = ray(e, [lip[0], e.p[1] + 1.52, lip[2]], DOWN, 1.08, isSupport);
    if (!top || top.entity !== wall.entity || top.normal[1] < 0.63) return false;
    const hang = add([wall.point[0], top.point[1] - 0.69, wall.point[2]], mul(outward, RADIUS + 0.055));
    const landing = offset(top.point, HALF + 0.06);
    if (overlaps(e, landing, clearanceShape) || !hasHeadroom(e, landing) ||
      ray(e, offset(top.point, 0.06), UP, 2 * HALF - DUCK_DROP, isSolid)) return false;
    s.ledge = { anchor: top.entity, at: sim.time, from: toLocal(top.entity, hang), to: toLocal(top.entity, landing) };
    s.jumpUntil = -Infinity;
    s.airJump = true;
    e.meta.ledge = true;
    sim.teleport(e, hang);
    sim.velocity(e, pointVelocity(top.entity, hang));
    sim.emit('ledge', top.point, { id: e.id });
    return true;
  }

  function useLedge(e, s, pressed, move, dt) {
    const ledge = s.ledge;
    const anchor = sim.entities.get(ledge.anchor.id) === ledge.anchor ? ledge.anchor : null;
    const age = sim.time - ledge.at;
    const climb = pressed.jump || (move[1] > 0.3 && age > 0.20);
    if (!anchor || pressed.roll || move[1] < -0.25 || age > 1.4 || climb) {
      s.ledge = null;
      e.meta.ledge = false;
      s.ledgeReady = sim.time + 0.38;
      s.noGroundUntil = sim.time + 0.1;
      if (!anchor || !climb || pressed.roll || move[1] < -0.25) return false;
      const hang = toWorld(anchor, ledge.from);
      const into = unit(horizontal(sub(toWorld(anchor, ledge.to), hang)));
      const jump = jumpSpeed(2.78);
      sim.velocity(e, add(pointVelocity(anchor, hang), [into[0] * 5, jump, into[2] * 5]));
      s.jumpUntil = -Infinity;
      sim.emit('jump', e.p, { id: e.id, ledge: true });
      return true;
    }
    const hang = toWorld(anchor, ledge.from);
    const carry = pointVelocity(anchor, hang);
    sim.teleport(e, hang);
    sim.velocity(e, add(carry, [0, gravity() * dt, 0]));
    return true;
  }

  function drive(v, move, speed, acceleration, dt, carry) {
    const desired = add(mul(move, speed), horizontal(carry));
    const change = sub(desired, horizontal(v));
    return add(v, mul(change, Math.min(1, acceleration * dt / (length(change) || 1))));
  }

  function airSteer(v, move, speed, dt) {
    const magnitude = length(move);
    if (magnitude < 0.01) return v;
    const direction = mul(move, 1 / magnitude);
    const gain = clamp(speed * magnitude - dot(v, direction), 0, 17 * dt * magnitude);
    const next = add(v, mul(direction, gain));
    const limit = Math.max(Math.hypot(v[0], v[2]), speed * 1.55);
    const scale = Math.min(1, limit / (Math.hypot(next[0], next[2]) || 1));
    return [next[0] * scale, next[1], next[2] * scale];
  }

  function suspend(e, s) {
    if (e.meta.held) s.held = e.meta.heldBy ?? e.meta.held;
    s.thrown = null;
    s.ledge = null;
    s.rollUntil = 0;
    s.groundAt = s.jumpUntil = -Infinity;
    e.meta.block = e.meta.rolling = e.meta.ledge = false;
    e.meta.airborne = true;
    releaseHook(e, s, e.meta.held ? 'held' : 'ride');
    s.player.grappleCooldown = Math.max(0, s.hookReady - sim.time);
  }

  function update(dt) {
    for (const player of sim.players.values()) {
      const e = entityOf(player);
      const s = e && states.get(e);
      if (!s || !player.alive) continue;
      if (belowMap(e, s)) continue;
      if (player.specialty === 'assassin') e.meta.invisible = sim.time < player.hiddenUntil;
      if (player.ai) think(e, s);
      const input = player.input ?? {};
      const buttons = input.buttons ?? {};
      const pressed = player.pressed ?? {};
      const yaw = Number.isFinite(input.yaw) ? input.yaw : e.meta.yaw;
      e.meta.yaw = yaw;
      const facing = forward(yaw);
      const [side, ahead] = input.move ?? [0, 0];
      const rawMove = add(mul(facing, clamp(ahead || 0, -1, 1)), mul([Math.cos(yaw), 0, -Math.sin(yaw)], clamp(side || 0, -1, 1)));
      const move = mul(rawMove, 1 / Math.max(1, length(rawMove)));
      let v = velocity(e);

      if (e.meta.held || e.meta.ride != null) {
        suspend(e, s);
        continue;
      }
      if (s.held || e.meta.throwSource != null) {
        if (length(v) >= 5.5) {
          const pilot = [...sim.players.values()].find(p => p.role === 'titan');
          s.thrown = { until: sim.time + 2.4, source: e.meta.throwSource ?? pilot?.id ?? s.held };
          player.stunnedUntil = Math.max(player.stunnedUntil || 0, sim.time + 0.32);
        }
        delete e.meta.throwSource;
        s.held = null;
      }
      if (s.thrown?.until <= sim.time) s.thrown = null;

      const stunned = player.stunnedUntil > sim.time;
      if (stunned) {
        s.ledge = null;
        e.meta.ledge = false;
        s.jumpUntil = -Infinity;
        s.rollUntil = 0;
      }
      const ground = sim.time >= s.noGroundUntil && !s.ledge ? support(e, v) : null;
      markGround(e, s, ground);
      if (ground && !stunned && length(sub(v, ground.vel)) < 7) s.thrown = null;
      if (sim.rules?.grapple === false || stunned) releaseHook(e, s, stunned ? 'stunned' : 'disabled');
      else if (pressed.grapple) {
        if (s.rope) releaseHook(e, s, 'released');
        else if (sim.time >= s.hookReady) shootHook(e, s, input, facing);
      }
      player.grappleCooldown = Math.max(0, s.hookReady - sim.time);
      if (s.ledge && useLedge(e, s, pressed, [side, ahead], dt)) continue;
      if (pressed.jump && !stunned) {
        if (s.rope?.attachedAt < sim.time) releaseHook(e, s, 'jump');
        s.jumpUntil = sim.time + JUMP_BUFFER;
      }

      if (!stunned && !s.thrown && pressed.roll && ground && sim.time >= s.rollReady) {
        const dir = length(move) > 0.1 ? unit(move) : facing;
        const rollV = add(mul(dir, 17), horizontal(ground.vel));
        v = [rollV[0], v[1], rollV[2]];
        s.rollUntil = sim.time + 0.34;
        s.rollReady = sim.time + 0.79;
        if (player.specialty === 'assassin' && sim.time >= player.skillAt) {
          player.hiddenUntil = sim.time + 2;
          player.skillAt = sim.time + 6;
          e.meta.invisible = true;
        }
        releaseHook(e, s, 'roll');
        sim.emit('roll', e.p, { id: e.id });
      }
      e.meta.rolling = sim.time < s.rollUntil;
      e.meta.block = sim.rules?.shield !== false && !!buttons.block && !stunned && !e.meta.rolling && (player.inventory?.shield ?? 100) > 0;
      duck(e, !stunned && (e.meta.rolling || !!buttons.roll));

      let jumped = false;
      if (s.jumpUntil >= sim.time && !e.meta.rolling) {
        const canCoyote = sim.time - s.groundAt <= COYOTE;
        if (canCoyote || (s.airJump && sim.time >= s.noGroundUntil - 0.05)) {
          if (!canCoyote) s.airJump = false;
          v[1] = Math.max(v[1], jumpSpeed(canCoyote ? 2.7 : 2.25) + Math.max(0, ground?.vel[1] ?? 0));
          s.groundAt = s.jumpUntil = -Infinity;
          s.noGroundUntil = sim.time + 0.125;
          e.meta.airborne = jumped = true;
          sim.emit('jump', e.p, { id: e.id, double: !canCoyote });
        }
      }

      const speed = e.meta.block || e.meta.ducking ? 4.5 : buttons.sprint ? 13.4 : 8.4;
      if (ground && !jumped && !stunned && !e.meta.rolling && !s.thrown && !s.rope) {
        v = drive(v, move, speed, length(move) > 0.01 ? 74 : 96, dt, ground.vel);
        const relativeV = length(horizontal(sub(v, ground.vel)));
        s.stride += relativeV * dt;
        if (s.stride >= (buttons.sprint ? 2.35 : 1.95) && relativeV > 2.5 && !e.meta.ducking) {
          s.stride = 0;
          sim.emit('step', ground.hit.point, { id: e.id, sprint: !!buttons.sprint });
        }
      } else if (!stunned && !e.meta.rolling) {
        v = airSteer(v, move, speed, s.thrown ? dt * 0.65 : dt);
        if (!jumped && !s.rope && !s.thrown && !e.meta.ducking && length(move) > 0.25 && tryLedge(e, s, unit(move), v)) continue;
      }
      if (s.rope) v = pullRope(e, s, v, !!buttons.sprint, dt);
      sim.velocity(e, v);
      s.preStepV = v;
    }
  }

  function belowMap(e, s) {
    if (!(e.p[1] < sim.map.killY)) return false;
    const source = s.thrown?.source;
    s.player.grappleCooldown = 0;
    sim.killKnight(s.player, { reason: 'fall', point: [...e.p], source });
    return true;
  }

  function afterStep(dt, contacts = []) {
    for (const player of sim.players.values()) {
      const e = entityOf(player);
      const s = e && states.get(e);
      if (!s || !player.alive || belowMap(e, s)) continue;
      if (e.meta.held || e.meta.ride != null) { suspend(e, s); continue; }
      const v = velocity(e);
      if (s.rope) {
        const anchor = s.rope.anchor;
        if (sim.entities.get(anchor.id) === anchor) e.meta.grapple = toWorld(anchor, s.rope.local);
        else releaseHook(e, s, 'anchor');
      }
      if (s.thrown && s.preStepV) {
        const incoming = length(s.preStepV);
        const change = sub(s.preStepV, v);
        const slowdown = dot(change, unit(s.preStepV));
        const impactSpeed = length(change);
        if (incoming >= 8.5 && slowdown >= 3 && impactSpeed >= 8) {
          const contact = contacts.some(({ a, b }) => a === e ? isSolid(b) : b === e && isSolid(a));
          const dir = unit(change);
          const capReach = RADIUS + (HALF - RADIUS) * Math.abs(dir[1]);
          const hit = !contact && ray(e, e.p, dir, capReach + 0.18, isSolid);
          if (contact || hit) {
            const thrown = s.thrown;
            s.thrown = null;
            const point = hit?.point ?? add(e.p, mul(dir, capReach));
            sim.emit('stone', point, { id: e.id, impact: impactSpeed, size: 0.8 });
            damage(e, Math.min(110, (impactSpeed - 5.2) * 3.6), { point, source: thrown.source, reason: 'throw-impact', impact: true });
            if (!player.alive) continue;
          }
        }
      }
      if (e.meta.airborne && !s.ledge && sim.time >= s.noGroundUntil && v[1] > -6) {
        const ground = support(e, v);
        if (ground) {
          markGround(e, s, ground);
          if ((s.preStepV?.[1] ?? 0) < -8) sim.emit('step', ground.hit.point, { id: e.id, land: true });
        }
      }
    }
  }

  function damage(e, amount, info = {}) {
    const s = states.get(e);
    if (!s?.player.alive || !Number.isFinite(amount) || amount <= 0 || e.hp <= 0) return 0;
    let scale = 1;
    // Projectile damage already goes through the weapons system's shield check and charge meter.
    if (e.meta.block && !info.impact) {
      const source = typeof info.source === 'object' ? info.source : sim.entities.get(info.source) ?? sim.players.get(info.source);
      const p = source?.p ?? (source && entityOf(source)?.p) ?? info.point;
      const toward = p && length(horizontal(sub(p, e.p))) > 0.18 ? unit(horizontal(sub(p, e.p))) :
        info.impulse && length(horizontal(info.impulse)) > 0.01 ? unit(horizontal(mul(info.impulse, -1))) : null;
      if (!toward || dot(forward(e.meta.yaw), toward) >= -0.05) scale = 0.37;
    }
    const absorbed = Math.min(s.player.armor, amount * scale);
    s.player.armor -= absorbed;
    const applied = Math.min(e.hp, amount * scale - absorbed);
    e.hp -= applied;
    e.meta.damage = Math.min(4, Math.floor(5 * (1 - e.hp / e.maxHp)));
    if (Array.isArray(info.impulse) && info.impulse.every(Number.isFinite)) sim.impulse(e, mul(info.impulse, scale));
    sim.emit('hurt', info.point ?? e.p, { id: e.id, amount: applied + absorbed, blocked: scale < 1 });
    if (e.hp <= 0) {
      s.player.grappleCooldown = 0;
      sim.killKnight(s.player, info);
    }
    return applied + absorbed;
  }

  function think(e, s) {
    let target = null;
    let score = Infinity;
    let fallback = null;
    let nearest = Infinity;
    const eye = offset(e.p, 0.55);
    for (const part of sim.entities.values()) {
      if (!TITAN.has(part.kind) || part.hp === 0 || part.meta?.broken) continue;
      const delta = sub(part.p, eye);
      const dist = length(delta);
      if (dist < nearest) { fallback = part; nearest = dist; }
      const priority = dist - (part.kind === 'head' ? 15 : part.kind === 'hand' ? 5 : 0);
      if (priority >= score || dist > HOOK_RANGE) continue;
      const hit = ray(e, eye, unit(delta), dist + 0.1, isSolid);
      if (hit?.entity !== part) continue;
      score = priority;
      target = part;
    }
    const goal = target ?? fallback;
    const delta = goal ? sub(goal.p, eye) : forward(e.meta.yaw);
    const aim = unit(delta);
    const dist = length(horizontal(delta));
    const yaw = dist > 0.01 ? Math.atan2(-delta[0], -delta[2]) : e.meta.yaw;
    const dir = forward(yaw);
    const strafe = Math.sin(sim.time * 0.85 + s.aiPhase) > 0 ? 1 : -1;
    const right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const walkable = heading => {
      const sample = add(offset(e.p, 0.3), mul(heading, 2.7));
      return !!ray(e, sample, DOWN, HALF + 1.8, isSupport);
    };
    const ammo = sim.rules?.bombs !== false && (s.player.inventory?.bombs ?? 3) > 0;
    const preferredRange = ammo ? 7.5 : 2.55;
    const v = velocity(e);
    let move = goal ? (dist > preferredRange ? [0.18 * strafe, 1] : [0.60 * strafe, dist < preferredRange * 0.59 ? -0.4 : 0.22]) : [0, 0];
    if (s.rope && Math.hypot(v[0], v[2]) > 8) {
      const steer = unit(add(mul(dir, 4), mul(horizontal(v), -0.7)));
      move = [dot(steer, right), dot(steer, dir)];
    }
    let jump = false;
    if (goal && !e.meta.airborne && !walkable(unit(add(mul(dir, move[1]), mul(right, move[0]))))) {
      const detour = walkable(mul(right, strafe)) ? strafe : walkable(mul(right, -strafe)) ? -strafe : 0;
      if (detour) move = [detour * 0.7, 0];
      else if (walkable(dir)) move = [0, 0.65];
      else if (dist > 6 && ray(e, add(offset(e.p, 2), mul(dir, 6)), DOWN, 6.2, isSupport)) {
        move = [0, 1];
        jump = true;
      } else move = [detour, 0];
    }
    const range = length(delta);
    const bomb = ammo && !!target && range > 5 && range < 21 && sim.time >= s.nextBomb;
    if (bomb) s.nextBomb = sim.time + 1.65;
    const attack = !!target && range < 3.35 && sim.rules?.hammer !== false && sim.time >= s.nextAttack;
    if (attack) s.nextAttack = sim.time + 0.52;
    const needsRescue = e.meta.airborne && v[1] < -4 && dist > 4 && dist < 36;
    const needsHeight = !ammo && delta[1] > 2.7 && dist < 9;
    const grapple = !bomb && !!target && !s.rope && sim.rules?.grapple !== false && sim.time >= s.hookReady && (needsRescue || needsHeight);
    const look = bomb ? unit(offset(delta, 4.9 * (range / 24) ** 2 - range * 0.21)) : aim;
    s.player.input = { move, yaw, look, buttons: { sprint: dist > 20 || !!s.rope, jump, attack, bomb, grapple } };
    s.player.pressed = { jump, attack, bomb, grapple };
  }

  return { spawn, update, afterStep, damage, despawn };
}
