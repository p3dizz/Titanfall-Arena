// Server-owned mechanics. Pose inputs are calibrated XR-space transforms, not world targets.
const SIDES = ['left', 'right'];
const ZERO = [0, 0, 0], UP = [0, 1, 0], DOWN = [0, -1, 0], FORWARD = [0, 0, -1];
const IDENTITY = [0, 0, 0, 1];
const CORE_HP = 320, HAND_HP = 125;

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, n) => [a[0] * n, a[1] * n, a[2] * n];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = a => Math.hypot(...a);
const unit = (a, otherwise = ZERO) => { const n = length(a); return n > 1e-6 ? mul(a, 1 / n) : otherwise; };
const limit = (a, max) => { const n = length(a); return n > max ? mul(a, max / n) : a; };
const lerp = (a, b, f) => add(a, mul(sub(b, a), f));
const ease = f => { const x = clamp(f, 0, 1); return x * x * (3 - 2 * x); };
const v3 = a => {
  const v = Array.isArray(a) || ArrayBuffer.isView(a) ? [a[0], a[1], a[2]] : a && [a.x, a.y, a.z];
  return v?.every(Number.isFinite) ? v : null;
};
const q4 = a => {
  const q = Array.isArray(a) || ArrayBuffer.isView(a) ? [a[0], a[1], a[2], a[3]] : a && [a.x, a.y, a.z, a.w];
  const n = q?.every(Number.isFinite) && Math.hypot(...q);
  return n > 1e-6 ? q.map(x => x / n) : IDENTITY;
};
const inv = ([x, y, z, w]) => [-x, -y, -z, w];
const quatMul = (a, b) => {
  const [x, y, z] = add(cross(a, b), add(mul(a, b[3]), mul(b, a[3])));
  return [x, y, z, a[3] * b[3] - dot(a, b)];
};
const rotate = (q, v) => { const t = mul(cross(q, v), 2); return add(v, add(mul(t, q[3]), cross(q, t))); };
const axisQ = (axis, rad) => [...mul(axis, Math.sin(rad / 2)), Math.cos(rad / 2)];
const yawQ = rad => axisQ(UP, rad);
const pointQ = (from, to) => {
  const a = unit(from, FORWARD), b = unit(to, FORWARD);
  const d = dot(a, b);
  if (d < -0.9999) return [...unit(cross(a, Math.abs(a[1]) < 0.9 ? UP : [1, 0, 0])), 0];
  return q4([...cross(a, b), 1 + d]);
};
const angularDelta = (a, b) => {
  let error = quatMul(b, inv(a));
  if (error[3] < 0) error = error.map(x => -x);
  const axis = error.slice(0, 3);
  return mul(unit(axis), 2 * Math.atan2(length(axis), error[3]));
};
const obj = ([x, y, z]) => ({ x, y, z });
const rotObj = ([x, y, z, w]) => ({ x, y, z, w });
const number = (v, fallback) => Number.isFinite(v) ? v : v === true ? 1 : v === false ? 0 : fallback;
const initialP = sim => v3(sim.map?.titan?.p ?? sim.map?.titan) ?? [0, 4.4, 0];
const initialQ = sim => q4(sim.map?.titan?.q);
const button = (buttons, names) => names.some(key => buttons?.has?.(key) || buttons?.includes?.(key) || buttons?.[key] === true || buttons?.[key] === 1);

// Closed box facets around the core. The same dimensions are sent to physics and the renderer.
function plateSpecs() {
  const plates = [];
  for (const row of [-1, 1]) for (const side of [-1, 1]) {
    plates.push({
      name: `face-${row < 0 ? 'lower' : 'upper'}-${side < 0 ? 'left' : 'right'}`,
      p: [side * 0.42, row * 0.35 - 0.04, -0.94], size: [0.91, 0.77, 0.24],
      q: quatMul(yawQ(-side * 0.15), axisQ([1, 0, 0], row * 0.12)), hp: row > 0 ? 80 : 70,
    });
  }
  for (const side of [-1, 1]) plates.push({
    name: `temple-${side < 0 ? 'left' : 'right'}`, p: [side * 0.84, -0.035, -0.14],
    size: [0.28, 1.41, 1.56], q: yawQ(-side * 0.10), hp: 92,
  });
  plates.push(
    { name: 'crown', p: [0, 0.71, -0.14], size: [1.72, 0.25, 1.62], q: IDENTITY, hp: 95 },
    { name: 'jaw', p: [0, -0.79, -0.15], size: [1.74, 0.25, 1.61], q: IDENTITY, hp: 88 },
    { name: 'nape', p: [0, -0.04, 0.65], size: [1.72, 1.50, 0.30], q: IDENTITY, hp: 105 },
  );
  return plates;
}
const PLATES = plateSpecs();

function halfSize(e) {
  const size = v3(e.size), radius = e.radius ?? 0.3;
  return size ? mul(size, 0.5) : [radius, radius, radius];
}

function nearest(e, point) {
  const half = halfSize(e), r = e.radius ?? half[0], q = q4(e.q);
  const p = rotate(inv(q), sub(point, e.p));
  let local;
  if (e.shape === 'ball') local = limit(p, r);
  else if (e.shape === 'capsule') {
    const segment = Math.max(0, half[1] - r);
    const center = [0, clamp(p[1], -segment, segment), 0];
    local = add(center, limit(sub(p, center), r));
  } else if (e.shape === 'cylinder') {
    const [x, , z] = limit([p[0], 0, p[2]], r);
    local = [x, clamp(p[1], -half[1], half[1]), z];
  } else local = p.map((x, i) => clamp(x, -half[i], half[i]));
  return add(e.p, rotate(q, local));
}

function extent(e, dir) {
  const [x, y, z] = rotate(inv(q4(e.q)), dir).map(Math.abs);
  const half = halfSize(e), r = e.radius ?? half[0];
  if (e.shape === 'ball') return r;
  if (e.shape === 'capsule') return r + Math.max(0, half[1] - r) * y;
  if (e.shape === 'cylinder') return Math.hypot(x, z) * r + y * half[1];
  return dot([x, y, z], half);
}

// Slab intersection against an oriented box; t is in units of the supplied delta.
function boxEntry(e, start, delta, padding = 0, end = 1) {
  const q = inv(q4(e.q)), half = halfSize(e);
  const p = rotate(q, sub(start, e.p)), v = rotate(q, delta);
  let lo = 0, hi = end;
  for (let i = 0; i < 3; i++) {
    const h = half[i] + padding;
    if (Math.abs(v[i]) < 1e-7) { if (Math.abs(p[i]) > h) return null; continue; }
    const a = (-h - p[i]) / v[i], b = (h - p[i]) / v[i];
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
    if (lo > hi) return null;
  }
  return lo;
}

export function createTitan(sim) {
  const ocean = sim.map?.ocean === true;
  const structure = [], hands = {}, carries = new Map(), debris = new Map(), waves = [];
  const preStepVelocities = new Map();
  let core, origin, headP, headQ, bodyQ, localHead, scale, armor, downReach, dead;
  let mode, pilot, owner, lastWarp, warpCooldown, warpSequence, waveSequence, ai;

  const now = () => sim.time ?? 0;
  const live = e => e != null && sim.entities.get(e.id) === e;
  const wear = e => clamp(Math.ceil((1 - e.hp / e.maxHp) * 4 - 1e-8), 0, 4);
  const exposed = () => armor <= 0 || structure.some(part => part.e.kind === 'plate' && !live(part.e));
  const impact = () => clamp(number(sim.settings?.impact, 1), 0, 3);
  const getScale = () => clamp(number(sim.settings?.titanScale, 1), 0.55, 3);
  const getArmor = () => clamp(number(sim.settings?.armor, 1), 0, 3);
  const maxReach = () => ocean ? 16.8
    : (4.55 + Math.max(0, scale - 1) * 1.7) * clamp(number(sim.settings?.handReach, 2.65) / 2.65, 0.7, 1.45);
  const mass = e => e.body?.mass?.() || e.mass || 16;
  const resting = side => add(headP, rotate(bodyQ, mul([side === 'left' ? -1.56 : 1.56, -1.05, -1.05], scale)));
  const show = (type, p, data) => sim.emit(type, p, data);
  const team = { team: 'titan' };
  const surface = e => !e.sensor && (e.kind === 'terrain' || e.kind === 'platform' || e.kind === 'prop' && e.mode === 'fixed');
  const barrier = e => surface(e) || e.kind === 'plate' || (e.kind === 'prop' && !e.sensor && !e.meta?.held);
  const attackTarget = e => (e.kind === 'knight' || e.kind === 'prop') && !e.meta?.held && !e.sensor && (e.hp == null || e.hp > 0);

  function playerFor(e) {
    for (const player of sim.players?.values() ?? []) if (player.entity === e || player.entity?.id === e.id) return player;
    return null;
  }

  function findEntity(ref) {
    if (ref == null) return null;
    if (typeof ref === 'object') return ref.entity ?? ref;
    return sim.entities.get(ref) ?? sim.players?.get(ref)?.entity ?? null;
  }

  function rayBetween(from, to, filter, exclude = []) {
    const d = sub(to, from), n = length(d);
    return n > 0.05 ? sim.ray(from, mul(d, 1 / n), n - 0.025, { exclude, sensor: false, filter }) : null;
  }

  function calibrateDownReach(anchor) {
    // The head can float high above the deck. Extend a downward reach into the
    // arena while keeping natural head motion and the horizontal hand span.
    let depth = 0;
    for (const [x, z] of [[0, 0], [3.3, 0], [-3.3, 0], [0, 3.3], [0, -3.3]]) {
      const floor = sim.ray(add(anchor, [x, 0, z]), DOWN, 10.8, {
        sensor: false, filter: e => e.kind === 'terrain' || e.kind === 'platform',
      });
      const point = v3(floor?.point);
      if (point && (v3(floor.normal)?.[1] ?? 1) > 0.48) depth = Math.max(depth, anchor[1] - point[1]);
    }
    downReach = clamp(depth - 1.92, 0, 7.2);
  }

  function setVelocity(e, v) {
    sim.velocity(e, v);
    // Rocket prediction and a second grab in the same tick need the new value immediately.
    e.v = [...v];
  }

  function positionPart(part, teleport = false) {
    if (!live(part.e)) return;
    const p = add(headP, rotate(bodyQ, mul(part.offset, scale)));
    const q = part.e.kind === 'head' ? headQ : quatMul(bodyQ, part.q);
    if (teleport) sim.teleport(part.e, p, q);
    else sim.target(part.e, p, q);
  }

  function makeRig(previous) {
    const part = (id, kind, offset, q, spec) => {
      const p = add(headP, rotate(bodyQ, mul(offset, scale)));
      const e = sim.add({ id, kind, style: kind, mode: 'kinematic', p, q: quatMul(bodyQ, q), ...spec });
      structure.push({ e, offset, q });
      return e;
    };
    part('titan:head', 'head', ZERO, IDENTITY, {
      shape: 'box', size: mul([1.18, 1.03, 0.83], scale), collide: false, sensor: true, meta: { ...team, root: true },
    });
    const r = 0.45 * scale;
    core = part('titan:core', 'core', [0, -0.04, -0.39], IDENTITY, {
      shape: 'ball', radius: r, size: [2 * r, 2 * r, 2 * r], hp: CORE_HP * (previous?.core ?? 1), maxHp: CORE_HP,
      meta: { ...team, damage: 0, exposed: armor <= 0 },
    });
    if (armor > 0) for (const plate of PLATES) {
      const id = `titan:plate:${plate.name}`, hp = Math.max(1, Math.round(plate.hp * armor));
      const fraction = previous?.plates.get(id) ?? 1;
      const e = part(id, 'plate', plate.p, plate.q, {
        shape: 'box', size: mul(plate.size, scale), hp: hp * fraction, maxHp: hp,
        meta: { ...team, damage: 0, segment: plate.name },
      });
      e.meta.damage = wear(e);
      if (fraction <= 0) sim.remove(e);
    }
    core.meta.exposed = exposed();
    core.meta.damage = wear(core);
    for (const side of SIDES) {
      const size = mul([0.76, 0.79, 0.96], scale), p = resting(side), q = bodyQ;
      const e = sim.add({
        id: `titan:hand:${side}`, kind: 'hand', style: 'hand',
        mode: sim.physics?.world ? 'dynamic' : 'kinematic', shape: 'box', size, p, q,
        mass: 95 * scale ** 2, hp: HAND_HP * (previous?.hands[side] ?? 1), maxHp: HAND_HP,
        meta: { ...team, side, hand: side, damage: 0, tracked: false, grip: 0, trigger: 0, blocking: false, held: null },
      });
      e.meta.damage = wear(e);
      e.body?.setGravityScale?.(0, true);
      e.body?.setLinearDamping?.(0.65);
      e.body?.setAngularDamping?.(1.1);
      e.body?.setAdditionalSolverIterations?.(4);
      e.body?.enableCcd?.(true);
      hands[side] = {
        side, e, q, goal: p, v: ZERO, stepP: p, stepV: ZERO, history: [], hits: new Map(),
        carry: null, tracked: false, readyAt: now() + 0.18, grip: false, guard: false, latch: false,
        parryUntil: 0, slamUntil: 0, slamReady: true, strikeUntil: 0,
        downUntil: e.hp <= 0 ? now() + 6 : 0, warp: null, warpSince: 0,
      };
    }
    for (const part of structure) positionPart(part, true);
  }

  function forgetJoint(anchor) {
    const joint = anchor.joint;
    if (joint?.isValid?.() && sim.physics?.world) sim.physics.world.removeImpulseJoint(joint, true);
    anchor.joint = null;
  }

  function recentVelocity(hand) {
    const samples = hand.history, end = samples.at(-1);
    if (!end || samples.length < 3) return ZERO;
    // Fit a short trajectory, and reject direction changes that mostly cancel out.
    const first = samples[0];
    if (end.t - first.t < 0.045) return ZERO;
    let path = 0, mean = ZERO, time = 0, weight = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i], w = 1 + i / samples.length;
      mean = add(mean, mul(s.p, w)); time += (s.t - first.t) * w; weight += w;
      if (i) path += length(sub(s.p, samples[i - 1].p));
    }
    const net = length(sub(end.p, first.p)), coherence = net / Math.max(path, 0.001);
    if (net < 0.09 * scale || coherence < 0.53) return ZERO;
    mean = mul(mean, 1 / weight); time /= weight;
    let numerator = ZERO, denom = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i], dt = s.t - first.t - time, w = 1 + i / samples.length;
      numerator = add(numerator, mul(sub(s.p, mean), dt * w)); denom += dt * dt * w;
    }
    return denom > 1e-7 ? limit(mul(numerator, coherence / denom), 17 * scale) : ZERO;
  }

  function removeGrips(carry, departing, reason) {
    const e = carry.e;
    const momentum = departing.reduce((v, hand) => add(v, recentVelocity(hand)), ZERO);
    for (const hand of departing) {
      const anchor = carry.anchors.get(hand);
      if (!anchor) continue;
      forgetJoint(anchor);
      carry.anchors.delete(hand);
      hand.carry = null;
      hand.e.meta.held = null;
      if (reason !== 'open') hand.latch = hand.grip;
    }
    const primary = carry.anchors.keys().next().value;
    if (primary && live(e)) {
      e.meta.heldBy = primary.e.id;
      e.meta.grips = carry.anchors.size;
      return;
    }
    carries.delete(e.id);
    e.meta.held = false;
    delete e.meta.heldBy;
    delete e.meta.grips;
    if (carry.player?.grabbed === carry.marker) carry.player.grabbed = null;
    if (!live(e)) return;
    if (carry.gravity != null) e.body?.setGravityScale?.(carry.gravity, true);
    e.meta.titanGrabUntil = now() + (reason === 'escape' ? 0.85 : 0.27);
    if (reason === 'redirected') return;
    const gesture = reason === 'open' && now() - carry.at >= 0.09 ? mul(momentum, 1 / Math.max(1, departing.length)) : ZERO;
    const throwing = length(gesture) > 1.2 * scale;
    let v = ZERO;
    if (throwing) {
      const boost = e.kind === 'projectile' ? 1.65 : e.kind === 'knight' ? 1.00 : 1.17;
      const inherited = limit(v3(e.v) ?? ZERO, length(gesture));
      v = limit(mul(lerp(gesture, inherited, 0.18), boost), (e.kind === 'projectile' ? 27 : 18) * Math.max(1, scale));
      if (e.kind === 'knight') e.meta.throwSource = owner;
      if (e.kind === 'prop') Object.assign(e.meta, { owner, team: 'titan' });
      if (carry.player) carry.player.stunnedUntil = Math.max(carry.player.stunnedUntil ?? 0, now() + 0.36);
    } else if (reason === 'escape') {
      v = add(mul(unit(sub(e.p, headP), FORWARD), 3.0), [0, 1.25, 0]);
    } else if (reason === 'open' && e.kind !== 'projectile') v = mul(limit(v3(e.v) ?? ZERO, 2.3), 0.3);
    setVelocity(e, v);
    const spin = v3(e.body?.angvel?.()) ?? ZERO;
    e.body?.setAngvel?.(obj(throwing && e.kind === 'prop' ? limit(spin, 8) : ZERO), true);
    if (e.kind === 'projectile') {
      const hand = departing[0];
      const away = unit(v, rotate(q4(hand?.e.q), FORWARD));
      const clear = hand ? add(hand.e.p, mul(away, extent(hand.e, away) + (e.radius ?? 0.15) + 0.10 * scale)) : e.p;
      sim.teleport(e, clear, e.q);
      setVelocity(e, v);
    }
    if (throwing || reason === 'escape') {
      show('throw', e.p, { id: e.id, entity: e.id, hand: departing.map(h => h.side).join('+'), velocity: v, escaped: reason === 'escape' });
    }
  }

  function dropAll(reason) {
    for (const carry of carries.values()) removeGrips(carry, [...carry.anchors.keys()], reason);
  }

  function disposeRig() {
    dropAll('reset');
    for (const part of structure) if (live(part.e)) sim.remove(part.e);
    for (const hand of Object.values(hands)) if (live(hand.e)) sim.remove(hand.e);
    for (const e of debris.keys()) if (live(e)) sim.remove(e);
    structure.length = 0;
    debris.clear();
    waves.length = 0;
    preStepVelocities.clear();
  }

  function reset() {
    disposeRig();
    origin = initialP(sim); headP = [...origin]; headQ = initialQ(sim); bodyQ = headQ; localHead = ZERO;
    scale = getScale(); armor = getArmor(); dead = false;
    pilot = null; owner = 'titan'; mode = 'idle';
    lastWarp = null; warpCooldown = 0; warpSequence = 0; waveSequence = 0;
    ai = { side: 'right', start: now() + 0.8, plan: null };
    calibrateDownReach(headP);
    makeRig();
  }

  function configure() {
    const nextScale = getScale(), nextArmor = getArmor();
    if (nextScale === scale && nextArmor === armor) return;
    const previous = {
      core: core.hp / core.maxHp,
      plates: new Map(structure.filter(part => part.e.kind === 'plate').map(({ e }) => [e.id, live(e) ? e.hp / e.maxHp : 0])),
      hands: Object.fromEntries(SIDES.map(side => [side, hands[side].e.hp / hands[side].e.maxHp])),
    };
    disposeRig();
    scale = nextScale; armor = nextArmor;
    makeRig(previous);
  }

  function claimRocket(e) {
    const meta = e.meta ??= {};
    meta.originalOwner ??= meta.owner;
    Object.assign(meta, { owner, team: 'titan', parried: true });
  }

  function attach(hand, e, point) {
    if (!live(e) || hand.carry) return false;
    let carry = carries.get(e.id);
    if (carry?.e !== e && carry) return false;
    const transfer = Boolean(carry);
    if (!carry) {
      const player = e.kind === 'knight' ? playerFor(e) : null;
      carry = { e, player, at: now(), resistance: 0, marker: hand.e.id, anchors: new Map(), gravity: e.body?.gravityScale?.() };
      carries.set(e.id, carry);
      if (player) player.grabbed = carry.marker;
      const dynamic = sim.physics?.rapier?.RigidBodyType?.Dynamic;
      if (dynamic != null && e.body?.isDynamic?.() === false && e.mode === 'fixed') {
        e.body.setBodyType(dynamic, true);
        e.mode = 'dynamic';
      }
      e.body?.setGravityScale?.(e.kind === 'prop' || e.kind === 'relic' ? 0.48 : 0, true);
      if (e.kind === 'projectile') {
        claimRocket(e);
        setVelocity(e, ZERO);
        if (point) sim.teleport(e, point, e.q);
      }
    }
    const handQ = q4(hand.e.q), targetQ = q4(e.q);
    const gripP = nearest(e, hand.e.p);
    let palm = rotate(inv(handQ), sub(gripP, hand.e.p));
    const h = halfSize(hand.e);
    palm = palm.map((x, i) => clamp(x, -h[i] * 0.93, h[i] * 0.93));
    if (e.kind === 'projectile') palm = [0, 0, -(h[2] + (e.radius ?? 0.15) + 0.05 * scale)];
    const local = e.kind === 'projectile' ? ZERO : rotate(inv(targetQ), sub(gripP, e.p));
    const grip = { local, palm, relativeQ: quatMul(inv(handQ), targetQ), joint: null };
    const { world, rapier } = sim.physics ?? {};
    if (world && rapier?.JointData && hand.e.body && e.body?.isDynamic?.()) {
      const effectiveMass = 1 / (1 / mass(e) + 1 / mass(hand.e));
      const spring = rapier.JointData.spring(0, Math.min(18500, effectiveMass * 460), effectiveMass * 34, obj(palm), obj(local));
      grip.joint = world.createImpulseJoint(spring, hand.e.body, e.body, true);
      grip.joint.setContactsEnabled(false);
    }
    carry.anchors.set(hand, grip);
    hand.carry = carry;
    hand.e.meta.held = e.id;
    e.meta ??= {};
    e.meta.held = true;
    e.meta.heldBy = carry.anchors.keys().next().value.e.id;
    e.meta.grips = carry.anchors.size;
    show('grab', e.p, { id: e.id, entity: e.id, hand: hand.side, transfer, grips: carry.anchors.size, kind: e.kind });
    return true;
  }

  function updateCarries(dt) {
    for (const carry of carries.values()) {
      const { e, player, anchors } = carry;
      const joined = [...anchors.keys()];
      if (!live(e) || (e.hp != null && e.hp <= 0)) { removeGrips(carry, joined, 'removed'); continue; }
      if (!e.meta.held) { removeGrips(carry, joined, player ? 'escape' : 'redirected'); continue; }
      if (player && now() - carry.at > 0.17) {
        const keys = ['resist', 'interact', 'use', 'jump', 'KeyE', 'Space', 'e', 'E', 'space'];
        const pushed = button(player.pressed, keys), pushing = button(player.input?.buttons, keys);
        carry.resistance = Math.max(0, carry.resistance + (pushing ? dt : -dt * 0.65) + (pushed ? 0.31 : 0));
        if (carry.resistance >= (joined.length === 2 ? 0.52 : 0.28) || !player.grabbed || now() - carry.at > 3.3) {
          removeGrips(carry, joined, 'escape'); continue;
        }
      }
      const eQ = q4(e.q), v = v3(e.v) ?? ZERO, stretching = [];
      const palms = joined.map(hand => add(hand.e.p, rotate(q4(hand.e.q), anchors.get(hand).palm)));
      for (const [i, hand] of joined.entries()) {
        const grip = anchors.get(hand), target = palms[i], arm = rotate(eQ, grip.local);
        const contact = add(e.p, arm), error = sub(target, contact);
        const leash = (joined.length === 2 ? 1.95 : 1.38) * scale;
        if (now() - carry.at > 0.24 && length(error) > leash) { stretching.push(hand); continue; }
        if (!grip.joint?.isValid?.()) {
          const gripV = v3(hand.e.v) ?? ZERO;
          const accel = limit(add(mul(error, 116), mul(sub(gripV, v), 18)), 105 * scale);
          if (e.body?.isDynamic?.() || !e.body && e.mode === 'dynamic') {
            const j = mul(accel, dt * mass(e) / joined.length);
            if (e.body?.applyImpulseAtPoint) e.body.applyImpulseAtPoint(obj(j), obj(contact), true);
            else sim.impulse(e, j);
          } else {
            const nextV = limit(add(v, mul(accel, dt)), 13 * scale);
            sim.target(e, add(e.p, mul(nextV, dt)), quatMul(q4(hand.e.q), grip.relativeQ));
            e.v = nextV;
          }
        }
      }
      if (stretching.length) { removeGrips(carry, stretching, 'slip'); continue; }
      const [first, second] = joined;
      if (!first || !e.body?.isDynamic?.()) continue;
      let targetQ = quatMul(q4(first.e.q), anchors.get(first).relativeQ);
      if (second) {
        const attachment = rotate(targetQ, sub(anchors.get(second).local, anchors.get(first).local));
        const axis = sub(palms[1], palms[0]);
        if (length(attachment) > 0.15 && length(axis) > 0.15) targetQ = quatMul(pointQ(attachment, axis), targetQ);
      }
      const error = angularDelta(eQ, targetQ), angular = v3(e.body.angvel?.()) ?? ZERO;
      const gain = e.kind === 'knight' ? 3 : second ? 11 : 7;
      e.body.setAngvel?.(obj(lerp(angular, limit(mul(error, gain), 10), 1 - Math.exp(-dt * 12))), true);
    }
  }

  function nearestGrab(hand) {
    let best, distance = 0.31 * scale;
    for (const e of sim.entities.values()) {
      if (e.kind !== 'knight' && e.kind !== 'prop' && !(e.kind === 'relic' && e.mode === 'dynamic')) continue;
      if (e.sensor || (e.hp != null && e.hp <= 0) || (e.meta?.held && !carries.has(e.id))) continue;
      if (e.meta?.grabbable === false || e.mode === 'fixed' && e.meta?.grabbable !== true) continue;
      if (now() < (e.meta?.titanGrabUntil ?? 0)) continue;
      if (e.kind === 'prop' && mass(e) > mass(hand.e) * 3.2) continue;
      const point = nearest(e, hand.e.p), ray = sub(point, hand.e.p);
      const d = length(ray) - extent(hand.e, unit(ray));
      if (d >= distance || rayBetween(hand.e.p, point, barrier, [hand.e.id, e.id])) continue;
      distance = d;
      best = e;
    }
    return best;
  }

  function guardFaces(hand, threat) {
    return dot(rotate(q4(hand.e.q), FORWARD), threat) >= 0.24;
  }

  function ready(hand) {
    return !dead && live(hand.e) && hand.e.hp > 0 && hand.tracked && now() >= hand.readyAt;
  }

  function parryRocket(hand, projectile, point, threat, incoming = v3(projectile.v) ?? ZERO) {
    const v = sub(incoming, mul(hand.stepV, 0.58));
    const normal = guardFaces(hand, threat) ? unit(add(rotate(q4(hand.e.q), FORWARD), threat)) : threat;
    let direction = unit(add(sub(v, mul(normal, 2 * dot(v, normal))), mul(hand.stepV, 0.64)), threat);
    if (dot(direction, threat) < 0.3) direction = unit(add(direction, mul(threat, 1.15)), threat);
    const speed = clamp(length(incoming) * 1.06 + Math.max(0, dot(hand.stepV, threat)) * 0.65, 9, 38 * scale);
    const velocity = mul(direction, speed);
    claimRocket(projectile);
    projectile.meta.held = false;
    const clearance = extent(hand.e, direction) + (projectile.radius ?? 0.15) + 0.13 * scale;
    sim.teleport(projectile, add(hand.e.p, mul(direction, clearance)), projectile.q);
    setVelocity(projectile, velocity);
    show('parry', point, { id: projectile.id, entity: projectile.id, hand: hand.side, owner, weapon: projectile.meta.weapon, dir: direction, velocity });
  }

  function canCatch(e) {
    return e.kind === 'projectile' && !e.meta?.held && e.meta?.team !== 'titan' && e.meta?.catchable !== false && now() >= (e.meta?.titanGrabUntil ?? 0);
  }

  function parryMotion(hand, threat) {
    return hand.guard && now() <= hand.parryUntil && guardFaces(hand, threat) || dot(hand.stepV, threat) > 5.2 * scale && !hand.grip;
  }

  function interceptProjectiles(dt) {
    const free = SIDES.map(s => hands[s]).filter(h => ready(h) && !h.latch && !h.carry && (h.grip || h.guard || length(h.stepV) > 5 * scale));
    if (!free.length) return;
    for (const e of sim.entities.values()) {
      if (!canCatch(e)) continue;
      const v = v3(e.v);
      if (!v) continue;
      let first = null;
      for (const hand of free) {
        if (hand.carry) continue;
        const d = sub(e.p, hand.e.p), threat = unit(d, unit(mul(v, -1), FORWARD));
        const dv = sub(v, hand.stepV);
        const t = boxEntry(hand.e, e.p, dv, (e.radius ?? 0.14) + 0.10 * scale, dt + 0.012);
        if (t == null || first && t >= first.t || dot(d, dv) > 0.35) continue;
        const point = add(e.p, mul(v, t));
        const target = add(hand.e.p, mul(hand.stepV, t));
        if (rayBetween(e.p, point, barrier, [hand.e.id, e.id]) || rayBetween(point, target, barrier, [hand.e.id, e.id])) continue;
        const parry = parryMotion(hand, threat);
        if (!parry && !hand.grip) continue;
        first = { t, hand, threat, point, parry };
      }
      if (first?.parry) parryRocket(first.hand, e, first.point, first.threat);
      else if (first) attach(first.hand, e, first.point);
    }
  }

  function warpDestination(e) {
    const m = e.meta ?? {};
    const spec = Array.isArray(sim.map?.warps) ? sim.map.warps.find(w => w.id === e.id) : null;
    const target = m.origin ?? m.destination ?? m.dest ?? m.to ?? e.destination ?? e.to ?? spec?.origin ?? spec?.destination ?? spec?.to;
    if (typeof target === 'string') return v3(sim.entities.get(target)?.p);
    return v3(target?.p ?? target) ?? v3(e.p);
  }

  function nearWarp(hand) {
    if (now() < warpCooldown || mode !== 'xr' || hand.carry) return null;
    let best, distance = 0.31 * scale;
    for (const e of sim.entities.values()) {
      if (e.kind !== 'warp' || e.meta?.enabled === false) continue;
      const d = sub(nearest(e, hand.e.p), hand.e.p), gap = length(d) - extent(hand.e, unit(d));
      if (gap >= distance || !warpDestination(e) || rayBetween(hand.e.p, add(hand.e.p, d), barrier, [hand.e.id, e.id])) continue;
      best = e; distance = gap;
    }
    return best;
  }

  function warp(hand, e, targets) {
    const to = warpDestination(e);
    if (!to) return false;
    const from = [...headP], delta = sub(to, from);
    dropAll('warp');
    origin = sub(to, localHead);
    headP = to;
    const previousReach = downReach;
    calibrateDownReach(to);
    lastWarp = { id: e.id, seq: ++warpSequence, hand: hand.side, from, to: [...to], origin: [...origin], at: now() };
    warpCooldown = now() + 1.30;
    for (const part of structure) positionPart(part, true);
    for (const side of SIDES) {
      const h = hands[side], target = targets[side];
      const p = add(target.p, delta);
      p[1] += (previousReach - downReach) * target.extension;
      if (p[1] < to[1]) {
        const floor = sim.ray([p[0], to[1], p[2]], DOWN, to[1] - p[1] + scale, { filter: surface, sensor: false });
        const foot = v3(floor?.point);
        if (foot) p[1] = Math.max(p[1], foot[1] + extent({ ...h.e, q: target.q }, DOWN) + 0.06 * scale);
      }
      sim.teleport(h.e, p, target.q);
      setVelocity(h.e, ZERO);
      h.e.body?.setAngvel?.(obj(ZERO), true);
      h.goal = h.stepP = p; h.v = h.stepV = ZERO; h.history.length = 0;
      h.readyAt = now() + 0.24; h.latch = h.grip; h.warp = null;
      h.e.meta.warpProgress = 0;
    }
    show('warp', to, lastWarp);
    return true;
  }

  function aiTargets() {
    const home = origin, t = now();
    headP = add(home, [Math.sin(t * 0.95) * 0.24 * scale, Math.sin(t * 1.25) * 0.15 * scale, Math.cos(t * 0.87) * 0.18 * scale]);
    const range = ocean ? Math.hypot(maxReach(), headP[1]) : 13 * Math.max(1, scale);
    let opponent, distance = range;
    for (const e of sim.entities.values()) {
      if ((e.kind !== 'knight' && !e.meta?.decoy) || e.hp <= 0 || e.meta?.held || e.meta?.invisible) continue;
      const gap = length(sub(e.p, headP));
      if (gap > range) continue;
      const d = e.meta?.decoy ? gap - range : gap;
      if (d < distance) { distance = d; opponent = e; }
    }
    if (opponent) {
      const dir = unit(sub(opponent.p, headP), FORWARD);
      const bearing = yawQ(Math.atan2(-dir[0], -dir[2]));
      headQ = quatMul(headQ, axisQ(UP, clamp(angularDelta(headQ, bearing)[1], -0.075, 0.075)));
    }
    bodyQ = headQ;
    const targets = {};
    for (const side of SIDES) targets[side] = { p: resting(side), q: bodyQ, tracked: true, grip: 0, trigger: 0, phase: 'idle' };
    if (opponent && !ai.plan && t >= ai.start) {
      const v = limit(v3(opponent.v) ?? ZERO, 5.5), aim = add(opponent.p, mul(v, 0.24));
      const flat = limit([aim[0] - headP[0], 0, aim[2] - headP[2]], ocean ? maxReach() : (maxReach() - 0.75) * 0.72);
      const at = add(headP, flat);
      const ground = sim.ray(add(at, [0, 1, 0]), DOWN, maxReach() + downReach + 1.6, { filter: surface, sensor: false });
      const floor = v3(ground?.point);
      const strike = floor ? add(floor, [0, 0.05 * scale, 0]) : sub(aim, [0, 0.1, 0]);
      ai.side = ai.side === 'left' ? 'right' : 'left';
      const reachable = add(headP, limit(sub(strike, headP), maxReach() + downReach + 0.35));
      // Allow the speed-limited fist to cross the water before it starts recovering.
      const descent = ocean ? Math.max(0.38, length(sub(reachable, resting(ai.side))) / 18)
        : clamp(0.28 + (headP[1] - reachable[1] - 2.0) * 0.043, 0.28, 0.62);
      ai.plan = { t, side: ai.side, strike: reachable, slam: Boolean(floor), descent };
    }
    if (ai.plan) {
      const { side, t: start, strike, slam, descent } = ai.plan, age = t - start, rest = resting(side);
      const windup = add(rest, rotate(bodyQ, mul([side === 'left' ? -0.38 : 0.38, 1.15, 0.14], scale)));
      const recovery = 0.48 + descent + 0.22;
      const phase = age < 0.48 ? 'windup' : age < recovery ? slam ? 'slam' : 'strike' : 'recover';
      const p = age < 0.48 ? lerp(rest, windup, ease(age / 0.48))
        : age < recovery ? lerp(windup, strike, ease((age - 0.48) / descent))
          : lerp(strike, rest, ease((age - recovery) / 0.56));
      targets[side] = { p, q: bodyQ, tracked: true, grip: phase === 'recover' ? 0 : 1, trigger: 0, phase };
      if (age > recovery + 0.57) { ai.plan = null; ai.start = t + 0.95; }
    }
    return targets;
  }

  function readTargets(dt, player) {
    const pose = player?.input?.pose, trackedHead = !pose?.head?.emulatedPosition && v3(pose?.head?.p);
    const useAI = player?.ai || (!player && (sim.settings?.aiTitan || sim.settings?.titanAI));
    const nextMode = useAI ? 'ai' : trackedHead ? 'xr' : 'idle';
    const nextPilot = player?.id ?? player ?? null;
    if (nextMode !== mode || nextPilot !== pilot) {
      dropAll('tracking');
      for (const hand of Object.values(hands)) {
        hand.tracked = false; hand.grip = false; hand.guard = false; hand.latch = false;
        hand.parryUntil = 0; hand.history.length = 0; hand.readyAt = now() + 0.18;
      }
      ai.plan = null; ai.start = now() + 0.62;
      pilot = nextPilot; mode = nextMode;
    }
    owner = player?.id ?? player?.entity?.id ?? 'titan';
    if (mode === 'ai') return aiTargets();
    if (mode === 'xr') {
      localHead = limit(trackedHead, 4.75);
      const desired = add(origin, localHead);
      headP = add(headP, limit(sub(desired, headP), Math.max(0.20, 22 * dt)));
      headQ = q4(pose.head.q);
      const f = rotate(headQ, FORWARD);
      if (Math.hypot(f[0], f[2]) > 0.08) bodyQ = yawQ(Math.atan2(-f[0], -f[2]));
    }
    const targets = {}, reach = clamp(number(sim.settings?.handReach, 2.65), 1.5, 4);
    for (const side of SIDES) {
      const data = pose?.hands?.[side], local = v3(data?.p), tracked = mode === 'xr' && Boolean(local) && !data?.emulatedPosition;
      let p = resting(side);
      let extension = 0;
      if (tracked) {
        const delta = sub(local, trackedHead);
        let offset = limit(mul(delta, reach), maxReach());
        extension = ease((-delta[1] - 0.30) / 0.48);
        const span = ocean ? Math.hypot(delta[0], delta[2]) : 0;
        if (span > 0.30) {
          // Preserve close gestures. Stretch only the horizontal radius so lowering
          // the controller to strike doesn't move the fist past its target.
          const far = ease((span - 0.30) * reach / 1.30);
          const gain = reach + (maxReach() / span - reach) * far;
          offset[0] = delta[0] * gain;
          offset[2] = delta[2] * gain;
          // Blend from the local floor probes to the island deck at y=0.
          // At arm's length a 40 cm dip should put the knuckles on the deck.
          const out = ease((span - 0.30) / 0.15);
          const dip = ease((-delta[1] - 0.10) / 0.36);
          extension *= 1 - out;
          offset[1] -= (headP[1] - 1) * dip * out;
        }
        offset[1] -= downReach * extension;
        // Keep the controller's palm outside its own helmet even if the user touches their headset.
        const min = 1.39 * scale;
        if (length(offset) < min) offset = mul(unit(offset, unit(sub(p, headP))), min);
        p = add(headP, offset);
      }
      targets[side] = { p, q: tracked ? q4(data.q) : bodyQ, tracked, extension, grip: tracked ? clamp(number(data.grip, 0), 0, 1) : 0, trigger: tracked ? clamp(number(data.trigger, 0), 0, 1) : 0 };
    }
    return targets;
  }

  function updateHand(hand, target, dt) {
    const { e } = hand, t = now();
    if (!live(e)) return;
    if (e.hp <= 0 && t >= hand.downUntil) {
      e.hp = e.maxHp * 0.45;
      e.meta.damage = wear(e); e.meta.disabled = false;
      hand.readyAt = t + 0.18;
      show('stone', e.p, { id: e.id, hand: hand.side, stage: e.meta.damage, recovered: true });
    }
    if (target.tracked && !hand.tracked) hand.readyAt = t + 0.18;
    hand.tracked = target.tracked;
    const grip = e.hp > 0 && target.grip >= (hand.grip ? 0.41 : 0.65);
    const guard = e.hp > 0 && target.trigger >= (hand.guard ? 0.40 : 0.63);
    if (!grip) hand.latch = false;
    if (guard && !hand.guard) hand.parryUntil = t + 0.21;
    hand.grip = grip; hand.guard = guard && !hand.carry;
    Object.assign(e.meta, {
      tracked: target.tracked && mode === 'xr', ai: mode === 'ai', phase: target.phase ?? null,
      owner, grip: target.grip, trigger: target.trigger, blocking: ready(hand) && hand.guard, parrying: ready(hand) && hand.guard && t <= hand.parryUntil,
    });
    hand.history.push({ p: [...e.p], t });
    while (hand.history.length > 15 || hand.history[0].t < t - 0.15) hand.history.shift();
    const disabled = e.hp <= 0;
    const desired = disabled ? add(resting(hand.side), [0, -0.38 * scale, 0]) : target.p;
    const filtered = lerp(hand.goal, desired, 1 - Math.exp(-dt * (mode === 'ai' ? 24 : 31)));
    const feed = limit(mul(sub(filtered, hand.goal), 0.5 / dt), 13 * scale);
    hand.goal = filtered;
    const worn = disabled ? 0.41 : 0.64 + 0.36 * e.hp / e.maxHp;
    const v = v3(e.v) ?? hand.v;
    const accel = limit(add(mul(sub(filtered, e.p), 385 * worn), mul(sub(feed, v), 26)), 175 * worn * scale);
    const next = limit(add(v, mul(accel, dt)), 20 * Math.max(1, scale) * worn);
    hand.stepP = [...e.p]; hand.stepV = next; hand.v = next; hand.q = target.q;
    if (e.body?.isDynamic?.()) {
      sim.impulse(e, mul(sub(next, v), mass(e)));
      const error = angularDelta(q4(e.q), target.q);
      const prev = v3(e.body.angvel?.()) ?? ZERO;
      e.body.setAngvel?.(obj(lerp(prev, limit(mul(error, 22), 14), 1 - Math.exp(-20 * dt))), true);
    } else sim.target(e, add(e.p, mul(next, dt)), target.q);
  }

  function update(dt, playerOrNull) {
    if (dead) return;
    dt = clamp(number(dt, 1 / 60), 0.001, 0.06);
    for (const carry of carries.values()) {
      if (!live(carry.e)) removeGrips(carry, [...carry.anchors.keys()], 'removed');
      else if (!carry.e.meta.held) removeGrips(carry, [...carry.anchors.keys()], carry.player ? 'escape' : 'redirected');
    }
    const targets = readTargets(dt, playerOrNull);
    for (const part of structure) positionPart(part);
    for (const side of SIDES) updateHand(hands[side], targets[side], dt);
    for (const hand of Object.values(hands)) {
      if (!live(hand.e)) continue;
      const portal = ready(hand) && hand.grip && !hand.latch ? nearWarp(hand) : null;
      if (portal !== hand.warp) { hand.warp = portal; hand.warpSince = now(); }
      hand.e.meta.warpProgress = portal ? clamp((now() - hand.warpSince) / 0.20, 0, 1) : 0;
      if (portal && hand.e.meta.warpProgress >= 1 && warp(hand, portal, targets)) return;
    }
    interceptProjectiles(dt);
    // Acquire both hands before releasing either: passing an object never resets its velocity or carry state.
    for (const hand of Object.values(hands)) {
      if (!ready(hand) || !hand.grip || hand.latch || hand.carry || hand.warp || length(hand.stepV) > 4.8 * scale) continue;
      const e = nearestGrab(hand);
      if (e && (mode !== 'ai' || e.kind !== 'knight')) attach(hand, e);
    }
    for (const carry of carries.values()) {
      const joined = [...carry.anchors.keys()];
      if (!live(carry.e)) { removeGrips(carry, joined, 'removed'); continue; }
      const lost = joined.filter(h => !h.tracked || !live(h.e) || h.e.hp <= 0);
      if (lost.length) removeGrips(carry, lost, 'tracking');
      const opened = [...carry.anchors.keys()].filter(h => !h.grip);
      if (opened.length) removeGrips(carry, opened, 'open');
    }
    updateCarries(dt);
    preStepVelocities.clear();
    if (Object.values(hands).some(h => ready(h) && !h.carry && (h.grip || h.guard || length(h.stepV) > 4.5 * scale))) {
      for (const e of sim.entities.values()) if (attackTarget(e) || canCatch(e)) preStepVelocities.set(e, v3(e.v) ?? ZERO);
    }
    for (const [e, expiry] of debris) {
      if (!live(e) || (now() >= expiry && !e.meta?.held)) { if (live(e)) sim.remove(e); debris.delete(e); }
    }
  }

  function slam(hand, point, normal, speed, support) {
    const multiplier = impact();
    if (!multiplier || !hand.slamReady || now() < hand.slamUntil) return;
    hand.slamUntil = now() + 0.78;
    hand.slamReady = false;
    const strength = clamp((speed / scale - 4.4) / 11, 0.18, 1) * multiplier * (0.60 + 0.40 * hand.e.hp / hand.e.maxHp);
    const radius = scale * (4.0 + 3.5 * Math.sqrt(strength)), waveSpeed = scale * (12 + 5 * Math.sqrt(strength));
    const wave = { id: ++waveSequence, p: point, normal, radius, speed: waveSpeed, front: 0, strength, hit: new Set(), hand };
    waves.push(wave);
    sim.coast?.slam(point, strength);
    show('slam', point, { id: wave.id, hand: hand.side, strength, power: strength, radius, speed: waveSpeed, normal });
    if (support?.breakable && strength > 0.47) {
      damageTarget(support, 18 + 38 * strength, hand.e, point, mul(normal, -36 * strength));
    }
  }

  function traceGround(from, to, target) {
    const count = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[2] - from[2]) / (0.94 * scale)));
    let floor = from;
    for (let i = 1; i <= count; i++) {
      const p = lerp(from, to, i / count);
      const rayStart = [p[0], floor[1] + 0.69 * scale, p[2]];
      const hit = sim.ray(rayStart, DOWN, 1.45 * scale, { filter: surface, exclude: [target.id], sensor: false });
      const next = v3(hit?.point), normal = v3(hit?.normal);
      if (!next || (normal?.[1] ?? 1) < 0.48 || Math.abs(next[1] - floor[1]) > 0.65 * scale) return null;
      const lift = [0, 0.29 * scale, 0];
      if (rayBetween(add(floor, lift), add(next, lift), e => e !== hit.entity && barrier(e), [target.id])) return null;
      floor = next;
    }
    return floor;
  }

  function damageTarget(e, amount, source, point, impulse) {
    // Damage carries the impulse for events and breakage; core/plate/hand damage is handled separately.
    sim.damage(e, amount, { source: { id: owner, p: source.p, kind: source.kind }, point, impulse });
  }

  function advanceWaves(dt) {
    for (let i = waves.length - 1; i >= 0; i--) {
      const wave = waves[i];
      wave.front = Math.min(wave.radius, wave.front + wave.speed * dt);
      for (const e of sim.entities.values()) {
        if (!attackTarget(e) || wave.hit.has(e.id) || e.meta?.titanDebris) continue;
        const offset = sub(e.p, wave.p), d = Math.hypot(offset[0], offset[2]);
        if (d > wave.front || d > wave.radius) continue;
        wave.hit.add(e.id);
        const foot = traceGround(wave.p, e.p, e);
        if (!foot || e.p[1] - extent(e, UP) - foot[1] > 0.91 * scale) continue;
        if (rayBetween(add(foot, [0, 0.28 * scale, 0]), e.p, barrier, [e.id])) continue;
        const force = (0.20 + 0.80 * Math.max(0, 1 - d / wave.radius)) * wave.strength;
        const direction = unit([offset[0], 0, offset[2]], rotate(bodyQ, FORWARD));
        const impulse = mul(add(direction, [0, 0.58, 0]), Math.min(mass(e), 85) * (1.8 + 5.3 * force));
        if (e.kind === 'knight') {
          const player = playerFor(e);
          if (player) player.stunnedUntil = Math.max(player.stunnedUntil ?? 0, now() + Math.min(1, 0.19 + force * 0.55));
          damageTarget(e, 6 + 36 * force, wave.hand.e, foot, impulse);
        } else if (e.breakable) {
          damageTarget(e, 7 + 44 * force, wave.hand.e, foot, impulse);
        } else if (e.mode === 'dynamic') sim.impulse(e, impulse);
      }
      if (wave.front >= wave.radius) waves.splice(i, 1);
    }
  }

  function strike(hand, e, point, normal) {
    if (!attackTarget(e) || now() < hand.strikeUntil || now() < (hand.hits.get(e.id) ?? 0)) return;
    const rel = sub(hand.stepV, preStepVelocities.get(e) ?? v3(e.v) ?? ZERO);
    const speed = -dot(rel, normal);
    if (speed < 4.5 * scale || !impact()) return;
    const strength = clamp((speed / scale - 4.2) / 10, 0.16, 1.1) * impact() * (0.58 + 0.42 * hand.e.hp / hand.e.maxHp);
    hand.strikeUntil = now() + 0.14;
    hand.hits.set(e.id, now() + 0.40);
    const impulse = mul(add(unit(hand.stepV, mul(normal, -1)), [0, 0.21, 0]), Math.min(mass(e), 95) * (2 + 5 * strength));
    const hit = v3(point) ?? nearest(e, hand.e.p);
    if (e.kind === 'knight') {
      const player = playerFor(e);
      if (player) player.stunnedUntil = Math.max(player.stunnedUntil ?? 0, now() + Math.min(0.92, 0.14 + strength * 0.43));
      damageTarget(e, 9 + 48 * strength, hand.e, hit, impulse);
    } else {
      if (e.breakable) damageTarget(e, 8 + 56 * strength, hand.e, hit, impulse);
      else if (e.mode === 'dynamic') sim.impulse(e, impulse);
      show('stone', hit, { id: e.id, hand: hand.side, strength, normal });
    }
  }

  function contactGeometry(hand, other, contact) {
    let point = v3(contact.point), normal = v3(contact.normal);
    const world = sim.physics?.world;
    const a = hand.e.collider, b = other.collider;
    if ((!point || !normal) && a && b && world?.contactPair) {
      let deepest = Infinity;
      world.contactPair(a, b, (manifold, flipped) => {
        for (let i = 0; i < manifold.numSolverContacts(); i++) {
          const depth = manifold.solverContactDist(i);
          if (depth >= deepest) continue;
          deepest = depth;
          point = v3(manifold.solverContactPoint(i));
          const n = v3(manifold.normal());
          normal = n && mul(n, flipped ? 1 : -1);
        }
      });
    }
    point ??= nearest(other, hand.e.p);
    const away = unit(sub(hand.e.p, point), unit(mul(hand.stepV, -1), UP));
    normal = normal && length(normal) > 0.1 ? mul(unit(normal), dot(normal, away) < 0 ? -1 : 1) : away;
    return { point, normal };
  }

  function afterStep(dt, contacts = []) {
    if (dead) return;
    dt = clamp(number(dt, 1 / 60), 0.001, 0.06);
    for (const carry of carries.values()) {
      const removed = [...carry.anchors.keys()].filter(h => !live(carry.e) || !live(h.e));
      if (removed.length) removeGrips(carry, removed, 'removed');
    }
    const hits = contacts?.contacts ?? contacts;
    for (const hand of Object.values(hands)) {
      if (!live(hand.e)) continue;
      for (const [id, until] of hand.hits) if (until < now()) hand.hits.delete(id);
      const downExtent = extent(hand.e, DOWN);
      if (!hand.slamReady && now() >= hand.slamUntil) {
        const floor = sim.ray(hand.e.p, DOWN, downExtent + 0.42 * scale, { filter: surface, exclude: [hand.e.id], sensor: false });
        if (!floor) hand.slamReady = true;
      }
      if (!ready(hand) || hand.carry || hand.warp || hand.latch) continue;
      const punching = hand.grip && length(hand.stepV) >= 4.5 * scale;
      if ((punching || hand.grip || hand.guard || length(hand.stepV) > 5.2 * scale) && hits?.[Symbol.iterator]) for (const contact of hits) {
        const a = findEntity(contact.a ?? contact[0]), b = findEntity(contact.b ?? contact[1]);
        const other = a === hand.e ? b : b === hand.e ? a : null;
        if (!live(other)) continue;
        if (canCatch(other)) {
          const current = preStepVelocities.get(other) ?? v3(other.v) ?? ZERO;
          const threat = unit(sub(other.p, hand.e.p), unit(mul(current, -1), FORWARD));
          if (parryMotion(hand, threat)) {
            const incoming = dot(current, threat) < 0 ? current : mul(threat, -Math.max(9, length(current)));
            parryRocket(hand, other, other.p, threat, incoming);
          } else if (hand.grip && attach(hand, other, other.p)) break;
          continue;
        }
        if (!punching) continue;
        const { point, normal } = contactGeometry(hand, other, contact);
        const speed = -dot(hand.stepV, normal);
        if (surface(other) && normal[1] >= 0.53 && speed >= 4.8 * scale) slam(hand, point, normal, speed, other);
        else strike(hand, other, point, normal);
      }
      if (!punching || hand.carry) continue;
      // A persistent Rapier contact need not emit another collision-start event. Probe
      // below an actual moving fist and sweep the traveled distance as a second contact path.
      if (hand.slamReady && hand.stepV[1] < -4.8 * scale) {
        const hit = sim.ray(hand.e.p, DOWN, downExtent + 0.13 * scale, { filter: surface, exclude: [hand.e.id], sensor: false });
        const normal = v3(hit?.normal) ?? UP;
        if (hit && normal[1] >= 0.53 && -dot(hand.stepV, normal) >= 4.8 * scale) slam(hand, v3(hit.point) ?? hand.e.p, normal, -dot(hand.stepV, normal), hit.entity);
      }
      if (now() >= hand.strikeUntil) {
        const direction = unit(hand.stepV), reach = extent(hand.e, direction);
        const travel = Math.max(0, dot(sub(hand.e.p, hand.stepP), direction));
        const hit = sim.ray(hand.stepP, direction, travel + reach + 0.045 * scale, {
          exclude: [hand.e.id], sensor: false, filter: e => attackTarget(e) || surface(e) || e.kind === 'plate',
        });
        if (hit?.entity && live(hit.entity)) strike(hand, hit.entity, v3(hit.point), v3(hit.normal) ?? mul(direction, -1));
      }
    }
    advanceWaves(dt);
  }

  function threatDirection(e, info, source, p) {
    const rayOrigin = v3(info.origin ?? info.from);
    const src = rayOrigin ?? v3(source?.p);
    const velocity = v3(info.direction ?? info.incoming ?? (source?.kind === 'projectile' ? source.v : null) ?? info.impulse);
    if (src && length(sub(src, p)) > 0.12 * scale) return { dir: unit(sub(src, p)), src };
    if (velocity && length(velocity) > 0.01) return { dir: unit(mul(velocity, -1)), src: null };
    if (v3(info.point) && length(sub(p, e.p)) > 0.055 * scale) return { dir: unit(sub(p, e.p)), src: null };
    return { dir: null, src: null };
  }

  function guarded(e, hand, amount, info, source, p, threat) {
    if (!hand || !ready(hand) || hand.carry || !threat || !guardFaces(hand, threat)) return null;
    const projectile = findEntity(info.projectile) ?? (source?.kind === 'projectile' ? source : null);
    if (hand.guard && now() <= hand.parryUntil && live(projectile) && canCatch(projectile)) {
      parryRocket(hand, projectile, p, threat);
      return 0;
    }
    if (hand.grip && !hand.latch && live(projectile) && canCatch(projectile) && attach(hand, projectile, p)) return 0;
    if (!hand.guard) return null;
    const parry = now() <= hand.parryUntil;
    const taken = amount * (parry ? 0.17 : 0.39);
    damageHand(hand, taken, p, info);
    if (parry) show('parry', p, { id: e.id, hand: hand.side, blocked: amount - taken, owner });
    return taken;
  }

  function damageHand(hand, amount, p, info) {
    if (!hand || hand.e.hp <= 0) return 0;
    const e = hand.e, before = e.hp, stage = e.meta.damage;
    e.hp = Math.max(0, e.hp - amount);
    e.meta.damage = wear(e);
    const impulse = v3(info.impulse);
    if (impulse) sim.impulse(e, limit(impulse, mass(e) * 2));
    if (!e.hp) {
      hand.downUntil = now() + 6;
      e.meta.disabled = true; e.meta.blocking = false; e.meta.parrying = false;
      if (hand.carry) removeGrips(hand.carry, [hand], 'damaged');
    }
    if (stage !== e.meta.damage) show('stone', p, { id: e.id, hand: hand.side, stage: e.meta.damage, broken: !e.hp });
    return before - e.hp;
  }

  function damagePlate(e, amount, p, info) {
    const before = e.hp, stage = e.meta.damage, wasExposed = exposed();
    e.hp = Math.max(0, e.hp - amount);
    e.meta.damage = wear(e);
    const broken = e.hp <= 0;
    if (stage !== e.meta.damage || broken) show('stone', p, { id: e.id, segment: e.meta.segment, stage: e.meta.damage, broken });
    if (broken) {
      const plateP = [...e.p], plateQ = q4(e.q), size = [...e.size];
      sim.remove(e);
      if (number(sim.settings?.destruction, 1) > 0) {
        const direction = unit(sub(plateP, headP), FORWARD);
        const piece = sim.add({
          id: `${e.id}:debris`, kind: 'prop', style: 'plate', mode: 'dynamic', shape: 'box',
          p: add(plateP, mul(direction, 0.14 * scale)), q: plateQ, size, mass: 18 * scale ** 2,
          v: add(mul(direction, 2.7 * scale), [0, 0.8, 0]), hp: 20, maxHp: 20, breakable: true,
          meta: { segment: e.meta.segment, damage: 4, detached: true, titanDebris: true },
        });
        debris.set(piece, now() + 8);
        const j = v3(info.impulse);
        if (j) sim.impulse(piece, limit(mul(j, 0.25), mass(piece) * 4.5));
        piece.body?.setAngvel?.({ x: direction[2] * 2.1, y: 1.75, z: direction[0] * 2.1 }, true);
      }
      core.meta.exposed = exposed();
      if (!wasExposed && core.meta.exposed) show('core', core.p, { id: core.id, hp: core.hp, maxHp: core.maxHp, exposed: true });
    }
    return before - e.hp;
  }

  function cover(p, { dir, src }) {
    const plates = structure.map(part => part.e).filter(part => part.kind === 'plate' && live(part));
    if (!dir) return exposed() ? null : plates[0];
    const start = src ?? add(p, mul(dir, 3.5 * scale)), delta = sub(p, start);
    let first = null, t = 1;
    for (const plate of plates) {
      const hit = boxEntry(plate, start, delta, 0.005 * scale);
      if (hit != null && hit < t) { t = hit; first = plate; }
    }
    return first;
  }

  function damage(e, amount, info = {}) {
    if (dead || !live(e) || !Number.isFinite(amount) || amount <= 0) return 0;
    if (e.kind !== 'hand' && e.kind !== 'plate' && e.kind !== 'core' && e.kind !== 'head') return 0;
    const target = e.kind === 'head' ? core : e;
    const impactPoint = v3(info.point);
    const externalImpact = impactPoint && length(sub(impactPoint, nearest(target, impactPoint))) > 0.10 * scale;
    const p = !externalImpact && impactPoint || target.p;
    const source = findEntity(info.source);
    if (source?.meta?.team === 'titan' && !info.friendlyFire) return 0;
    const threat = threatDirection(target, externalImpact && !info.origin && !info.from ? { ...info, origin: impactPoint } : info, source, p);
    if (target.kind === 'hand') {
      const hand = hands[target.meta.side];
      return guarded(target, hand, amount, info, source, p, threat.dir) ?? damageHand(hand, amount, p, info);
    }
    if (threat.dir) {
      const start = threat.src ?? add(p, mul(threat.dir, 3.5 * scale)), delta = sub(p, start);
      const blockers = [];
      for (const hand of Object.values(hands)) {
        if (!ready(hand) || hand.carry || (!hand.guard && !hand.grip)) continue;
        const t = boxEntry(hand.e, start, delta);
        if (t != null && t < 1) blockers.push({ hand, t, p: add(start, mul(delta, t)) });
      }
      blockers.sort((a, b) => a.t - b.t);
      for (const blocker of blockers) {
        const blocked = guarded(target, blocker.hand, amount, info, source, blocker.p, threat.dir);
        if (blocked != null) return blocked;
      }
    }
    if (target.kind === 'plate') return damagePlate(target, amount, p, info);
    const armorHit = cover(p, threat);
    if (armorHit) return damagePlate(armorHit, amount, p, info);
    const before = core.hp;
    core.hp = Math.max(0, core.hp - amount);
    core.meta.damage = wear(core);
    const applied = before - core.hp;
    show('core', p, { id: core.id, hp: core.hp, maxHp: core.maxHp, exposed: exposed(), amount: applied });
    if (core.hp <= 0) {
      dead = true;
      dropAll('death');
      waves.length = 0;
      for (const hand of Object.values(hands)) {
        hand.e.meta.blocking = false; hand.e.meta.parrying = false;
        if (live(hand.e)) { setVelocity(hand.e, ZERO); hand.e.body?.setAngvel?.(obj(ZERO), true); }
      }
      show('death', p, { id: core.id, kind: 'titan', source: source?.id ?? null });
      sim.onCoreDestroyed?.();
    }
    return applied;
  }

  function snapshot() {
    return {
      origin: [...origin], head: [...headP], q: [...headQ], exposed: exposed(),
      core: core.hp, coreHp: core.hp, coreMaxHp: core.maxHp,
      warp: lastWarp, warpCooldown: Math.max(0, warpCooldown - now()), mode, ai: mode === 'ai', dead,
      hands: Object.fromEntries(SIDES.map(side => {
        const { e } = hands[side];
        return [side, { id: e.id, hp: e.hp, maxHp: e.maxHp, damage: e.meta.damage, held: e.meta.held,
          blocking: e.meta.blocking, disabled: e.hp <= 0, warpProgress: e.meta.warpProgress ?? 0 }];
      })),
    };
  }

  reset();
  return { update, afterStep, damage, snapshot, reset, configure };
}
