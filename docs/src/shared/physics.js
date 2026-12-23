import RAPIER from '@dimforge/rapier3d-compat';

const SOLVER_DT = 1 / 60;
const MAX_FRAME_DT = 6 * SOLVER_DT;
const FORCE_EVENT_FLOOR = 16;
const IMPACT_FORCE_FLOOR = 55;
const MAX_DEBRIS = 48;
const MAX_DEBRIS_PER_PROP = 8;
const WORLD_GROUP = 1;
const DEBRIS_GROUP = 2;
const OCTANTS = [0, 7, 3, 4, 5, 2, 6, 1];

let initialization;
let initialized = false;

export function initPhysics() {
  return initialization ??= RAPIER.init().then(() => {
    initialized = true;
    return RAPIER;
  }, (error) => {
    initialization = undefined;
    throw error;
  });
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const vec = ([x, y, z]) => ({ x, y, z });
const quat = ([x, y, z, w]) => ({ x, y, z, w });
const numeric = (x) => Number.isFinite(x) && Number.isFinite(Math.fround(x));
const indexed = (v) => Array.isArray(v) || ArrayBuffer.isView(v);
const pairKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;

function readVec(v, name) {
  const out = indexed(v) ? [v[0], v[1], v[2]] : [v?.x, v?.y, v?.z];
  if (!out.every(numeric)) throw new TypeError(`${name} must contain three finite numbers`);
  return out;
}

function readQuat(q) {
  const out = indexed(q) ? [q[0], q[1], q[2], q[3]] : [q?.x, q?.y, q?.z, q?.w];
  if (!out.every(numeric)) throw new TypeError('q must contain four finite numbers');
  const length = Math.hypot(...out);
  return length > 0 ? out.map((n) => n / length) : [0, 0, 0, 1];
}

function unit(v, fallback = null) {
  const length = Math.hypot(...v);
  return length > 1e-8 ? v.map((n) => n / length) : fallback;
}

function writeVec(out, v) {
  out[0] = v.x;
  out[1] = v.y;
  out[2] = v.z;
  return out;
}

function rotate([x, y, z], [qx, qy, qz, qw]) {
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [
    x + qw * tx + qy * tz - qz * ty,
    y + qw * ty + qz * tx - qx * tz,
    z + qw * tz + qx * ty - qy * tx,
  ];
}

function blendRotation(from, to, t) {
  const sign = from.x * to.x + from.y * to.y + from.z * to.z + from.w * to.w < 0 ? -1 : 1;
  const a = 1 - t;
  const b = t * sign;
  const x = a * from.x + b * to.x;
  const y = a * from.y + b * to.y;
  const z = a * from.z + b * to.z;
  const w = a * from.w + b * to.w;
  const len = Math.hypot(x, y, z, w);
  return { x: x / len, y: y / len, z: z / len, w: w / len };
}

function makeCollider(shape, size, radius) {
  const [x, y, z] = size.map((n) => Math.max(0.0005, n * 0.5));
  const r = Math.max(0.0005, radius ?? (shape === 'ball' ? Math.min(x, y, z) : Math.min(x, z)));
  switch (shape) {
    case 'box': return RAPIER.ColliderDesc.cuboid(x, y, z);
    case 'ball': return RAPIER.ColliderDesc.ball(r);
    case 'capsule': return RAPIER.ColliderDesc.capsule(Math.max(0, y - r), r);
    case 'cylinder': return RAPIER.ColliderDesc.cylinder(y, r);
    default: throw new TypeError(`Unknown physics shape: ${shape}`);
  }
}

/** Create an independent simulation. Positions are meters and time is seconds. */
export function createPhysics() {
  if (!initialized) throw new Error('Call and await initPhysics() before createPhysics()');

  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.maxCcdSubsteps = 2;
  const queue = new RAPIER.EventQueue(true);
  const entities = new Map();
  const colliderEntities = new Map();
  const dirtyColliders = new Set();
  const kinematics = new Set();
  const drives = new Map();
  const debris = new Map();
  const scratchVec = { x: 0, y: 0, z: 0 };
  const scratchQuat = { x: 0, y: 0, z: 0, w: 1 };
  let lastForces = new Map();
  let nextForces = new Map();
  let nextId = 0;
  let breakNumber = 0;
  let clock = 0;
  let needsPropagation = false;
  let disposed = false;

  function resolve(idOrEntity) {
    return entities.get(idOrEntity) ?? (idOrEntity && typeof idOrEntity === 'object'
      && entities.get(idOrEntity.id) === idOrEntity ? idOrEntity : undefined);
  }

  function sync(e) {
    writeVec(e.p, e.body.translation(scratchVec));
    writeVec(e.v, e.body.linvel(scratchVec));
    const q = e.body.rotation(scratchQuat);
    writeVec(e.q, q);
    e.q[3] = q.w;
  }

  function add(spec = {}) {
    if (disposed) throw new Error('Physics has been disposed');
    const { radius, mass } = spec;
    const mode = spec.mode === 'static' ? 'fixed' : (spec.mode ?? 'fixed');
    const shape = spec.shape === 'sphere' ? 'ball' : (spec.shape ?? 'box');
    let id = spec.id;
    if (id == null) {
      do { id = `body:${++nextId}`; } while (entities.has(id));
    } else if (entities.has(id)) {
      throw new Error(`Duplicate physics entity id: ${id}`);
    }

    const p = readVec(spec.p ?? [0, 0, 0], 'p');
    const q = readQuat(spec.q ?? [0, 0, 0, 1]);
    const v = readVec(spec.v ?? [0, 0, 0], 'v');
    for (const [name, value] of [['radius', radius], ['mass', mass]]) {
      if (value != null && (!numeric(value) || value < 0)) {
        throw new TypeError(`${name} must be a nonnegative finite number`);
      }
    }
    const d = (radius ?? 0.5) * 2;
    const size = readVec(spec.size ?? (shape === 'box' ? [1, 1, 1] : [d, shape === 'capsule' ? d * 2 : d, d]), 'size');
    if (size.some((n) => n < 0)) throw new TypeError('size must contain nonnegative dimensions');

    let bodyDesc;
    if (mode === 'fixed') bodyDesc = RAPIER.RigidBodyDesc.fixed();
    else if (mode === 'dynamic') bodyDesc = RAPIER.RigidBodyDesc.dynamic();
    else if (mode === 'kinematic') bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased();
    else throw new TypeError(`Unknown physics mode: ${mode}`);
    bodyDesc.setTranslation(...p).setRotation(quat(q));
    if (mode !== 'fixed') bodyDesc.setLinvel(...v);
    if (mode === 'dynamic') {
      bodyDesc.setCcdEnabled(spec.ccd ?? (spec.kind !== 'debris'))
        .setGravityScale(spec.gravityScale ?? 1)
        .setLinearDamping(spec.linearDamping ?? 0)
        .setAngularDamping(spec.angularDamping ?? 0.55);
      if (spec.lockRotations) bodyDesc.lockRotations();
      if (spec.collide === false) bodyDesc.setAdditionalMass(mass ?? 1);
    }

    let colliderDesc;
    if (spec.collide !== false) {
      const isDebris = spec.kind === 'debris';
      const defaultGroups = isDebris
        ? (DEBRIS_GROUP << 16) | WORLD_GROUP
        : (WORLD_GROUP << 16) | (WORLD_GROUP | DEBRIS_GROUP);
      const events = spec.sensor ? RAPIER.ActiveEvents.NONE : RAPIER.ActiveEvents.COLLISION_EVENTS
        | (mode === 'dynamic' ? RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS : 0);
      colliderDesc = makeCollider(shape, size, radius)
        .setSensor(Boolean(spec.sensor))
        .setFriction(spec.friction ?? 0.65)
        .setRestitution(spec.restitution ?? 0.06)
        .setCollisionGroups(spec.collisionGroups ?? defaultGroups)
        .setActiveEvents(events)
        .setContactForceEventThreshold(FORCE_EVENT_FLOOR);
      if (mode === 'kinematic') {
        const types = RAPIER.ActiveCollisionTypes;
        colliderDesc.setActiveCollisionTypes(types.DEFAULT | types.KINEMATIC_FIXED | types.KINEMATIC_KINEMATIC);
      }
      if (mass != null) colliderDesc.setMass(mass);
    }

    const body = world.createRigidBody(bodyDesc);
    const collider = colliderDesc ? world.createCollider(colliderDesc, body) : null;
    if (!collider && mode === 'dynamic') body.recomputeMassPropertiesFromColliders();
    const e = { ...spec, id, mode, shape, size, p, q, v, meta: spec.meta ?? {}, body, collider };
    sync(e);
    entities.set(id, e);
    if (collider) {
      colliderEntities.set(collider.handle, e);
      dirtyColliders.add(e);
    }
    if (mode === 'kinematic') {
      kinematics.add(e);
      if (v.some((n) => n !== 0)) drives.set(e, vec(v));
    }
    return e;
  }

  function remove(idOrEntity) {
    const e = resolve(idOrEntity);
    if (!e) return false;
    world.removeRigidBody(e.body);
    if (e.collider) colliderEntities.delete(e.collider.handle);
    entities.delete(e.id);
    kinematics.delete(e);
    drives.delete(e);
    dirtyColliders.delete(e);
    debris.delete(e);
    e.body = e.collider = null;
    return true;
  }

  function teleport(entity, p, q) {
    const e = resolve(entity);
    if (!e) return false;
    const position = vec(readVec(p, 'p'));
    const rotation = q == null ? null : quat(readQuat(q));
    e.body.setTranslation(position, true);
    if (rotation) e.body.setRotation(rotation, true);
    if (e.mode === 'kinematic') {
      e.body.setNextKinematicTranslation(position);
      e.body.setNextKinematicRotation(rotation ?? e.body.rotation(scratchQuat));
    }
    sync(e);
    if (e.collider) {
      dirtyColliders.add(e);
      needsPropagation = true;
    }
    return true;
  }

  /** Set the next pose of a position-driven kinematic body, in world space. */
  function setKinematicTarget(entity, p, q) {
    const e = resolve(entity);
    if (!e || e.mode !== 'kinematic') return false;
    const position = vec(readVec(p, 'p'));
    const rotation = q == null ? null : quat(readQuat(q));
    drives.delete(e);
    e.body.setNextKinematicTranslation(position);
    if (rotation) e.body.setNextKinematicRotation(rotation);
    return true;
  }

  /** Set m/s. Kinematics without a pose target keep driving at this velocity. */
  function velocity(entity, v) {
    const e = resolve(entity);
    if (!e || e.mode === 'fixed') return false;
    const linear = vec(readVec(v, 'v'));
    if (e.mode === 'kinematic') {
      e.body.setNextKinematicTranslation(e.body.translation(scratchVec));
      if (linear.x || linear.y || linear.z) drives.set(e, linear);
      else drives.delete(e);
    }
    e.body.setLinvel(linear, true);
    writeVec(e.v, e.body.linvel(scratchVec));
    return true;
  }

  function impulse(entity, v) {
    const e = resolve(entity);
    if (!e || e.mode !== 'dynamic') return false;
    e.body.applyImpulse(vec(readVec(v, 'impulse')), true);
    writeVec(e.v, e.body.linvel(scratchVec));
    return true;
  }

  function step(dt) {
    if (disposed || !Number.isFinite(dt) || dt <= 0) return [];
    const elapsed = Math.min(dt, MAX_FRAME_DT);
    const slices = Math.ceil(elapsed / SOLVER_DT);
    const tick = elapsed / slices;
    if (Math.fround(tick) === 0) return [];
    const contacts = new Map();
    const targets = [];
    if (slices > 1) {
      for (const e of kinematics) {
        targets.push([e, e.body.translation(), e.body.nextTranslation(), e.body.rotation(), e.body.nextRotation()]);
      }
    }

    world.timestep = tick;
    for (let i = 0; i < slices; i++) {
      const t = (i + 1) / slices;
      for (const [e, from, to, q, r] of targets) {
        if (!drives.has(e)) e.body.setNextKinematicTranslation({
          x: from.x + (to.x - from.x) * t,
          y: from.y + (to.y - from.y) * t,
          z: from.z + (to.z - from.z) * t,
        });
        e.body.setNextKinematicRotation(blendRotation(q, r, t));
      }
      for (const [e, v] of drives) {
        const p = e.body.translation(scratchVec);
        p.x += v.x * tick;
        p.y += v.y * tick;
        p.z += v.z * tick;
        e.body.setNextKinematicTranslation(p);
      }

      world.step(queue);
      queue.drainCollisionEvents((h1, h2, started) => {
        if (!started) return;
        const a = colliderEntities.get(h1);
        const b = colliderEntities.get(h2);
        if (!a || !b || a.collider.isSensor() || b.collider.isSensor()) return;
        const key = pairKey(h1, h2);
        if (!contacts.has(key)) contacts.set(key, { a, b, force: 0 });
      });
      nextForces.clear();
      queue.drainContactForceEvents((event) => {
        const h1 = event.collider1();
        const h2 = event.collider2();
        const a = colliderEntities.get(h1);
        const b = colliderEntities.get(h2);
        if (!a || !b) return;
        const key = pairKey(h1, h2);
        const force = event.totalForceMagnitude();
        if (!Number.isFinite(force)) return;
        nextForces.set(key, force);
        const existing = contacts.get(key);
        if (existing) existing.force = Math.max(existing.force, force);
        // A sharp increase is an impact; steady support forces aren't new hits.
        else if (force >= IMPACT_FORCE_FLOOR && force > 15 + (lastForces.get(key) ?? 0) * 1.6) {
          contacts.set(key, { a, b, force });
        }
      });
      [lastForces, nextForces] = [nextForces, lastForces];
    }

    dirtyColliders.clear();
    needsPropagation = false;
    for (const e of entities.values()) sync(e);
    clock += dt;
    for (const [e, expiry] of debris) if (clock + 1e-8 >= expiry) remove(e);
    return Array.from(contacts.values()).filter(({ a, b }) => a.body && b.body);
  }

  /** Closest collider hit; dir need not be unit length. sensor:true includes sensors. */
  function ray(origin, dir, max, opts = {}) {
    if (disposed || !numeric(max) || max < 0) return null;
    const d = unit(readVec(dir, 'ray direction'));
    if (!d) return null;
    const query = new RAPIER.Ray(vec(readVec(origin, 'ray origin')), vec(d));
    const excluded = opts.exclude?.length ? new Set(opts.exclude) : null;
    const accept = (e) => e && !excluded?.has(e.id) && (!opts.filter || opts.filter(e));
    const flags = opts.sensor ? undefined : RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;

    // Rapier 0.21 updates the world's query tree during a step. The narrow-phase
    // cast below covers only newly added/teleported colliders until that happens.
    if (needsPropagation) {
      world.propagateModifiedBodyPositionsToColliders();
      needsPropagation = false;
    }
    const hit = world.castRayAndGetNormal(query, max, true, flags, undefined, undefined, undefined, (c) => {
      const e = colliderEntities.get(c.handle);
      return !dirtyColliders.has(e) && accept(e);
    });
    let entity = hit ? colliderEntities.get(hit.collider.handle) : null;
    let distance = hit?.timeOfImpact ?? max;
    let normal = hit?.normal;
    for (const e of dirtyColliders) {
      const c = e.collider;
      if (!c.isEnabled() || (!opts.sensor && c.isSensor()) || !accept(e)) continue;
      const fresh = c.castRayAndGetNormal(query, distance, true);
      if (!fresh || (entity && fresh.timeOfImpact >= distance)) continue;
      entity = e;
      distance = fresh.timeOfImpact;
      normal = fresh.normal;
    }
    return entity ? { entity, point: writeVec([], query.pointAt(distance)), normal: writeVec([], normal), distance } : null;
  }

  /** Remove a prop and return the short-lived dynamic fragments. The caller handles FX. */
  function breakProp(entity, info = {}) {
    const e = resolve(entity);
    if (!e || e.breakable === false || e.kind === 'debris') return [];
    const count = clamp(Math.trunc(info.count ?? 6) || 0, 0, MAX_DEBRIS_PER_PROP);
    const ttl = clamp(numeric(info.ttl) ? info.ttl : 3.25, 0.2, 5);
    const point = info.point == null ? null : readVec(info.point, 'impact point');
    const hitImpulse = info.impulse == null ? null : readVec(info.impulse, 'impact impulse');
    const guide = info.direction ?? info.dir ?? info.normal ?? hitImpulse;
    const direction = guide == null ? [0, 0, 0] : unit(readVec(guide, 'impact direction'), [0, 0, 0]);
    const hitForce = numeric(info.force) ? Math.max(0, info.force) : hitImpulse ? Math.hypot(...hitImpulse) : 0;
    const extraKick = Math.sqrt(hitForce) * 0.08;
    const strength = clamp(numeric(info.strength) ? info.strength : 5 + extraKick, 0, 15);
    sync(e);
    const inherited = Math.min(1, 12 / Math.max(1, Math.hypot(...e.v)));
    const originalMass = e.mass ?? e.body.mass();
    remove(e);

    const pieces = [];
    while (debris.size + count > MAX_DEBRIS) remove(debris.keys().next().value);
    let seed = (0x9e3779b9 ^ ++breakNumber) || 1;
    const random = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const offset = rotate(e.size.map((n, axis) => n * (0.18 + random() * 0.055)
        * (OCTANTS[i] & (1 << axis) ? 1 : -1)), e.q);
      const p = e.p.map((n, axis) => n + offset[axis]);
      const out = unit(offset, [0, 1, 0]);
      const away = point ? unit(p.map((n, axis) => n - point[axis]), out) : out;
      const kick = strength * (0.7 + random() * 0.6);
      const v = e.v.map((n, axis) => n * inherited + kick * (out[axis] * 0.6 + away[axis] * 0.4 + direction[axis] * 0.65));
      v[1] += 1.6 + random() * 1.8;
      const size = e.size.map((n) => clamp(n * (0.25 + random() * 0.17), 0.03, 1.35));
      const mass = clamp((originalMass || e.size[0] * e.size[1] * e.size[2]) / Math.max(1, count), 0.06, 2.5);
      const shard = add({
        kind: 'debris', style: e.style, mode: 'dynamic', shape: 'box', breakable: false,
        p, q: e.q, v, size, mass, restitution: 0.24, linearDamping: 0.18, angularDamping: 0.85,
        meta: { sourceId: e.id, ttl },
      });
      shard.body.setAngvel({ x: random() * 14 - 7, y: random() * 14 - 7, z: random() * 14 - 7 }, true);
      debris.set(shard, clock + ttl);
      pieces.push(shard);
    }
    return pieces;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const e of entities.values()) e.body = e.collider = null;
    entities.clear();
    colliderEntities.clear();
    dirtyColliders.clear();
    debris.clear();
    kinematics.clear();
    drives.clear();
    lastForces.clear();
    nextForces.clear();
    queue.free();
    world.free();
  }

  return {
    entities, add, remove, step, ray, teleport, velocity, impulse,
    setKinematicTarget, target: setKinematicTarget, breakProp, dispose, world, rapier: RAPIER,
  };
}
