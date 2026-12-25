import { createPhysics, initPhysics } from './physics.js';
import { MAPS, buildMap } from './maps.js';
import { createTitan } from './titan.js';
import { createKnights } from './knights.js';
import { createWeapons } from './weapons.js';
import { createModes } from './modes.js';
import { loadout } from './loadout.js';
import { updateEngineer } from './engineer.js';
import { updateMedic } from './medic.js';
import { createCoast } from './coast.js';
import { createTraps } from './traps.js';
import { createHazards } from './hazards.js';

export const STEP = 1 / 60;
export const MODES = ['brawl', 'tower', 'capture', 'classic', 'sandbox'];
export const SETTINGS = Object.freeze({ titanScale: 1, armor: 1, impact: 1, destruction: true, handReach: 2.7 });
const BUTTONS = ['jump', 'sprint', 'roll', 'attack', 'block', 'interact', 'grapple', 'reload', 'bomb', 'alt', 'skill', 'secondary'];
const REWIND_KINDS = new Set(['core', 'plate', 'hand']);
const clamp = (n, lo, hi, fallback = 0) => Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
const vector = (a, size, limit) => Array.isArray(a) && a.length === size && a.every(Number.isFinite)
  ? a.map(n => clamp(n, -limit, limit)) : null;
const unit = (a, fallback) => {
  const n = a ? Math.hypot(...a) : 0;
  return n > 0.0001 ? a.map(x => x / n) : fallback;
};
const inputBlank = () => ({ move: [0, 0], yaw: 0, look: [0, 0, -1], buttons: {}, pose: null });

function cleanPose(raw, hand = false) {
  if (!raw || typeof raw !== 'object') return null;
  const p = vector(raw.p, 3, hand ? 3 : 1.8);
  const q = unit(vector(raw.q, 4, 1), null);
  if (!p || !q) return null;
  return hand ? { p, q, grip: clamp(Number(raw.grip), 0, 1), trigger: clamp(Number(raw.trigger), 0, 1) } : { p, q };
}

function applySettings(out, patch) {
  const limits = { titanScale: [0.65, 1.45], armor: [0.35, 3], impact: [0.45, 2.5], handReach: [1.5, 3.7] };
  for (const [key, [lo, hi]] of Object.entries(limits)) {
    if (Number.isFinite(patch?.[key])) out[key] = clamp(patch[key], lo, hi, out[key]);
  }
  if (typeof patch?.destruction === 'boolean') out.destruction = patch.destruction;
  return out;
}

export async function createSimulation({ map: mapId = 'altar', mode = 'brawl', sandbox = false, players = [], settings = {} } = {}) {
  await initPhysics();
  const map = Object.hasOwn(MAPS, mapId) ? MAPS[mapId] : MAPS.altar;
  const validMode = MODES.includes(mode) ? mode : 'brawl';
  const physics = createPhysics();
  const events = [];
  const hitHistory = [];
  const inputBuffer = new Map();
  let rewindEnabled = false;
  let serial = 0;
  let sandboxSerial = 0;
  let disposed = false;

  const sim = {
    map, mode: sandbox ? 'sandbox' : validMode, sandbox: sandbox || validMode === 'sandbox',
    settings: applySettings({ ...SETTINGS }, settings), physics, entities: physics.entities, players: new Map(),
    time: 0, tick: 0, ended: null,
    add: spec => physics.add(spec),
    remove: item => physics.remove(item),
    ray: (...args) => physics.ray(...args),
    setLatency(id, rtt) {
      const p = sim.players.get(id);
      if (p?.role !== 'knight' || !Number.isFinite(rtt)) return;
      rewindEnabled = true;
      p.rewind = clamp(0.065 + rtt / 2000, 0.065, 0.14);
    },
    combatRay(id, origin, dir, range, options = {}) {
      const lag = sim.players.get(id)?.rewind;
      const frame = lag && hitHistory.findLast(f => f.time <= sim.time - lag);
      if (!frame) return sim.ray(origin, dir, range, options);
      const eligible = e => !options.exclude?.includes(e.id) && (options.filter?.(e) ?? true);
      let best = sim.ray(origin, dir, range, { ...options, filter: e => !REWIND_KINDS.has(e.kind) && eligible(e) });
      const d = unit(dir, null);
      if (!d) return best;
      const ray = new physics.rapier.Ray({ x: origin[0], y: origin[1], z: origin[2] }, { x: d[0], y: d[1], z: d[2] });
      for (const part of frame.parts) {
        const e = part.entity;
        if (sim.entities.get(e.id) !== e || !e.collider || !eligible(e)) continue;
        const h = e.collider.shape.castRayAndGetNormal(ray, part.p, part.q, best?.distance ?? range, true);
        if (!h || !Number.isFinite(h.timeOfImpact) || h.timeOfImpact < 0) continue;
        const distance = h.timeOfImpact;
        best = { entity: e, distance, point: origin.map((v, i) => v + d[i] * distance), normal: [h.normal.x, h.normal.y, h.normal.z] };
      }
      return best;
    },
    teleport: (...args) => physics.teleport(...args),
    target: (...args) => (physics.target ?? physics.teleport)(...args),
    velocity: (...args) => physics.velocity(...args),
    impulse: (...args) => physics.impulse(...args),
    emit(type, p, data = {}) {
      if (!Array.isArray(p) || !p.every(Number.isFinite)) return;
      events.push({ id: ++serial, tick: sim.tick, type, p: [...p], data: { ...data } });
      if (events.length > 125) events.shift();
    },
    breakProp(item, info = {}) {
      const e = typeof item === 'string' ? sim.entities.get(item) : item;
      if (!e || !sim.entities.has(e.id) || (!sim.settings.destruction && ['prop', 'terrain'].includes(e.kind))) return false;
      sim.emit('stone', info.point ?? e.p, { break: true, size: Math.min(3, Math.max(...e.size)) });
      physics.breakProp(e, info);
      return true;
    },
    damage(item, amount, info = {}) {
      const e = typeof item === 'string' ? sim.entities.get(item) : item;
      if (!e || !sim.entities.has(e.id) || !(amount > 0) || sim.ended) return false;
      amount = Math.min(amount, 500);
      if (['plate', 'core', 'hand', 'head'].includes(e.kind)) return sim.titan.damage(e, amount, info);
      if (e.kind === 'knight') return sim.knights.damage(e, amount, info);
      if (!e.breakable || !sim.settings.destruction) return false;
      e.hp = Math.max(0, (e.hp ?? e.maxHp ?? 35) - amount);
      e.meta.damage = Math.min(4, Math.floor(5 * (1 - e.hp / (e.maxHp ?? 35))));
      if (!e.hp) return sim.breakProp(e, info);
      if (info.impulse && e.mode === 'dynamic') sim.impulse(e, info.impulse);
      sim.emit('stone', info.point ?? e.p, { size: 0.6 });
      return true;
    },
    finish(winner, reason) {
      if (!sim.sandbox && !sim.ended) {
        sim.ended = { winner, reason, time: sim.time };
        sim.emit('objective', map.titan, { finished: true, winner });
      }
    },
    onCoreDestroyed() { sim.modes.onCoreDestroyed(); },
    killKnight(player, info = {}) {
      if (!player?.alive) return;
      const p = player.entity?.p ?? map.spawns[0];
      player.alive = false;
      player.fallenAt = [...p];
      player.deaths++;
      player.respawnAt = Infinity;
      if (player.entity) sim.remove(player.entity);
      player.entity = null;
      const source = typeof info.source === 'string' ? info.source : info.source?.id;
      if (source && source !== player.id && sim.players.has(source)) sim.players.get(source).kills++;
      sim.emit('death', p, { playerId: player.id, reason: info.reason });
      sim.modes.onDeath(player, { ...info, point: p });
    },
    respawn(player, position) {
      if (!player || player.role !== 'knight' || sim.ended) return;
      if (player.entity) sim.remove(player.entity);
      const i = [...sim.players.values()].filter(x => x.role === 'knight').indexOf(player);
      const p = position ?? map.spawns[(Math.max(0, i) + player.deaths) % map.spawns.length];
      player.alive = true;
      player.fallenAt = null;
      player.armor = 30;
      player.hiddenUntil = 0;
      player.stunnedUntil = 0;
      player.respawnAt = Infinity;
      player.inventory = null;
      const spawned = sim.knights.spawn(player, [...p]);
      if (spawned?.id && !player.entity) player.entity = spawned;
      sim.emit('respawn', p, { playerId: player.id });
      return player.entity;
    },
    addPlayer(descriptor) {
      if (sim.players.has(descriptor.id)) return sim.players.get(descriptor.id);
      const p = {
        id: descriptor.id, name: descriptor.name ?? 'Рыцарь', ai: Boolean(descriptor.ai),
        role: descriptor.role === 'titan' ? 'titan' : 'knight', entity: null,
        ...loadout(descriptor.role, descriptor), skillAt: 0, secondaryAt: 0,
        alive: true, respawnAt: Infinity, lives: 3, kills: 0, deaths: 0,
        input: inputBlank(), pressed: {}, released: {}, stunnedUntil: 0, inventory: null,
      };
      sim.players.set(p.id, p);
      sim.modes.onPlayerJoin?.(p);
      if (p.role === 'knight') sim.respawn(p);
      return p;
    },
    removePlayer(id) {
      const p = sim.players.get(id);
      if (!p) return;
      if (p.entity) sim.remove(p.entity);
      sim.players.delete(id);
      inputBuffer.delete(id);
      sim.modes.onPlayerLeave?.(p);
    },
    setInput(id, raw) {
      const player = sim.players.get(id);
      if (!player || player.ai || !raw || typeof raw !== 'object') return;
      const prior = inputBuffer.get(id) ?? { next: player.input, pressed: {}, released: {} };
      const buttons = Object.fromEntries(BUTTONS.map(key => [key, raw.buttons?.[key] === true]));
      for (const k of BUTTONS) {
        if (buttons[k] && !prior.next.buttons?.[k]) prior.pressed[k] = true;
        if (!buttons[k] && prior.next.buttons?.[k]) prior.released[k] = true;
      }
      const yaw = clamp(raw.yaw, -Math.PI * 2, Math.PI * 2, player.input.yaw);
      const head = player.role === 'titan' ? cleanPose(raw.pose?.head) : null;
      const pose = head && { head, hands: {
        left: cleanPose(raw.pose?.hands?.left, true), right: cleanPose(raw.pose?.hands?.right, true),
      } };
      prior.next = {
        move: vector(raw.move, 2, 1) ?? [0, 0], yaw,
        look: unit(vector(raw.look, 3, 1), [-Math.sin(yaw), 0, -Math.cos(yaw)]), buttons, pose,
      };
      inputBuffer.set(id, prior);
    },
    step(dt = STEP) {
      if (disposed || sim.ended) return;
      sim.tick++;
      sim.time += dt;
      for (const p of sim.players.values()) {
        if (!p.ai) {
          const buffered = inputBuffer.get(p.id);
          p.pressed = buffered?.pressed ?? {};
          p.released = buffered?.released ?? {};
          if (buffered) p.input = buffered.next;
        }
        if (p.role === 'knight' && !p.alive && p.respawnAt <= sim.time) sim.respawn(p);
      }
      inputBuffer.clear();
      const controller = [...sim.players.values()].find(p => p.role === 'titan' && !p.ai)
        ?? [...sim.players.values()].find(p => p.role === 'titan');
      sim.titan.update(dt, controller ?? null);
      sim.coast?.update();
      sim.traps?.update(dt);
      sim.hazards?.update(dt);
      sim.knights.update(dt);
      updateEngineer(sim);
      updateMedic(sim);
      for (const p of sim.players.values()) {
        if (p.role === 'knight' && p.alive && p.pressed.interact && !p.entity?.meta?.held && !sim.traps?.interact(p) && !sim.modes.interact(p)) {
          sim.weapons.interact?.(p);
        }
      }
      sim.weapons.update(dt);
      const contacts = physics.step(dt);
      sim.titan.afterStep?.(dt, contacts);
      sim.weapons.afterStep?.(dt, contacts);
      sim.knights.afterStep?.(dt, contacts);
      for (const p of sim.players.values()) {
        if (p.role === 'knight' && p.alive && p.entity?.p[1] < map.killY) sim.killKnight(p, { reason: 'fall' });
      }
      for (const e of sim.entities.values()) {
        if (e.mode === 'dynamic' && e.p[1] < map.killY - 9 && ['prop', 'debris', 'projectile'].includes(e.kind)) sim.remove(e);
      }
      sim.modes.update(dt);
      if (rewindEnabled) {
        hitHistory.push({ time: sim.time, parts: [...sim.entities.values()].filter(e => e.collider && REWIND_KINDS.has(e.kind)).map(entity => {
          const { p, q } = entity;
          return { entity, p: { x: p[0], y: p[1], z: p[2] }, q: { x: q[0], y: q[1], z: q[2], w: q[3] } };
        }) });
        if (hitHistory.length > 13) hitHistory.shift();
      }
      while (events[0] && events[0].tick < sim.tick - 64) events.shift();
    },
    configure(patch) {
      if (!sim.sandbox) return;
      const before = { ...sim.settings };
      applySettings(sim.settings, patch);
      if (before.titanScale !== sim.settings.titanScale || before.armor !== sim.settings.armor) {
        if (sim.titan.configure) sim.titan.configure(sim.settings);
        else sim.titan.reset();
      }
    },
    sandboxSpawn(type, playerId = 'local') {
      if (!sim.sandbox) return null;
      const p = sim.players.get(playerId);
      const base = p?.entity?.p ?? map.spawns[0];
      const yaw = p?.input.yaw ?? 0;
      let where = [base[0] - Math.sin(yaw) * 3.7, base[1] + 1.6, base[2] - Math.cos(yaw) * 3.7];
      const support = sim.ray([where[0], where[1] + 2.8, where[2]], [0, -1, 0], 8, { filter: e => e.kind === 'terrain' });
      const ground = support?.point ?? [base[0] + 1.4, base[1] - 1.1, base[2]];
      where = [ground[0], ground[1] + 2.05, ground[2]];
      if (type === 'titan') {
        if (![...sim.players.values()].some(a => a.role === 'titan')) sim.addPlayer({ id: 'training-titan', name: 'Ядро', role: 'titan', ai: true });
        sim.titan.reset();
        return true;
      }
      if (type === 'knight') {
        if ([...sim.players.values()].filter(a => a.role === 'knight').length >= 8) return null;
        const bot = sim.addPlayer({ id: `sandbox-${++sandboxSerial}`, name: `Рыцарь ${sandboxSerial}`, role: 'knight', ai: true });
        if (bot.entity) sim.teleport(bot.entity, where);
        return bot.entity;
      }
      if (type === 'live-bomb' || type === 'live-rocket') {
        const weapon = type === 'live-bomb' ? 'bomb' : 'rocket';
        const head = sim.titan.snapshot().head;
        return sim.weapons.spawnProjectile(weapon, where, head.map((value, index) => value - where[index]), { owner: p?.id ?? 'sandbox' });
      }
      if (['bomb', 'rocket'].includes(type)) {
        if ([...sim.entities.values()].filter(e => e.meta?.sandbox).length >= 44) return null;
        const e = sim.add({ kind: 'supply', style: type, mode: 'fixed', shape: 'ball', p: [where[0], ground[1] + 0.48, where[2]], size: [0.72, 0.72, 0.72], sensor: true, meta: { sandbox: true, weapon: type, respawn: 0 } });
        return e;
      }
      if (type === 'launcher' || type === 'cannon') {
        if (sandboxSerial >= 44) return null;
        return sim.add({ id: `sandbox-kit-${++sandboxSerial}`, kind: type, style: type, mode: 'fixed', shape: 'box', p: [where[0], ground[1] + 0.75, where[2]], size: [1.8, 1.5, 2], meta: { sandbox: true, button: [where[0], ground[1] + 0.05, where[2] + 1.7] } });
      }
      const stats = { boulder: [1.5, 1.5, 1.5, 28], tree: [1.1, 4.2, 1.1, 19], column: [1.3, 3.3, 1.3, 46], earth: [2.8, 1.4, 2.3, 68] }[type];
      if (!stats || [...sim.entities.values()].filter(e => e.meta?.sandbox).length >= 44) return null;
      return sim.add({ kind: 'prop', style: type, mode: 'dynamic', shape: type === 'boulder' ? 'ball' : 'box', p: where, size: stats.slice(0, 3), mass: stats[3], hp: 52, maxHp: 52, breakable: true, meta: { sandbox: true, grabbable: true } });
    },
    snapshot() {
      const giant = [...sim.players.values()].find(p => p.role === 'titan');
      const skin = giant?.skin ?? 'sea';
      return {
        tick: sim.tick, time: sim.time, map: map.id ?? mapId, mode: sim.mode, sandbox: sim.sandbox,
        settings: { ...sim.settings }, ended: sim.ended,
        hazard: sim.hazards?.snapshot() ?? null,
        titan: sim.titan.snapshot(), objective: sim.modes.snapshot(), events: [...events],
        players: [...sim.players.values()].map(p => ({
          id: p.id, name: p.name, role: p.role, ai: p.ai, alive: p.alive, deaths: p.deaths, kills: p.kills,
          specialty: p.specialty, skin: p.skin, skillAt: p.skillAt, secondaryAt: p.secondaryAt, armor: p.armor, fallenAt: p.fallenAt,
          entityId: p.entity?.id ?? null, lives: Number.isFinite(p.lives) ? p.lives : null,
          respawnAt: Number.isFinite(p.respawnAt) ? p.respawnAt : null,
          stunnedUntil: p.stunnedUntil ?? 0, inventory: { ...p.inventory }, grappleCooldown: p.grappleCooldown ?? 0,
        })),
        entities: [...sim.entities.values()].map(e => ({
          id: e.id, kind: e.kind, style: e.style, label: e.label, p: [...e.p], q: [...e.q], v: [...e.v],
          size: [...e.size], shape: e.shape, mode: e.mode, hp: e.hp, maxHp: e.maxHp,
          meta: String(e.id).startsWith('titan:') ? { ...e.meta, skin, ...(e.kind === 'core' && map.ocean ? { offshore: true } : {}) } : { ...e.meta },
        })),
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      physics.dispose();
      inputBuffer.clear();
      sim.players.clear();
      hitHistory.length = 0;
    },
  };

  buildMap(sim, map);
  sim.titan = createTitan(sim);
  sim.knights = createKnights(sim);
  sim.weapons = createWeapons(sim);
  sim.modes = createModes(sim);
  sim.rules = sim.modes.rules;
  if (map.ocean) {
    sim.coast = createCoast(sim);
    sim.traps = createTraps(sim);
    sim.hazards = createHazards(sim);
  }
  players.forEach(sim.addPlayer);
  return sim;
}
