const STANDARD = {
  timeLimit: 210,
  knightLives: Infinity,
  teamRespawns: Infinity,
  respawnDelay: 4,
  coreWins: false,
  coreRespawnDelay: 6,
  grapple: true,
  hammer: true,
  shield: true,
  bombs: true,
  scoreGoal: null,
};

const MODE_RULES = {
  brawl: { ...STANDARD, knightLives: 4, teamRespawns: 8, coreWins: true },
  tower: { ...STANDARD, scoreGoal: 30, captureSeconds: 6, controlRadius: 3.8 },
  capture: {
    ...STANDARD, timeLimit: 240, scoreGoal: 3, pickupRadius: 3.2,
    deliveryRadius: 3.2, relicReturnDelay: 14, relicRespawnDelay: 4,
  },
  classic: {
    ...STANDARD, timeLimit: 240, knightLives: 5, teamRespawns: 10,
    respawnDelay: 3, coreWins: true, grapple: false, hammer: false,
  },
  sandbox: { ...STANDARD, timeLimit: null, respawnDelay: 1, coreRespawnDelay: 0 },
};

const RELIC_RADIUS = 0.48;
const isKnight = (player) => player.role === 'knight';
const carryPoint = ([x, y, z]) => [x, y + 1.65, z];
const distance2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const inZone = (a, b, radius, height) => Math.abs(a[1] - b[1]) <= height &&
  (a[0] - b[0]) ** 2 + (a[2] - b[2]) ** 2 <= radius ** 2;
const finiteOrNull = (value) => Number.isFinite(value) ? value : null;

export function createModes(sim) {
  const mode = sim.sandbox ? 'sandbox' : sim.mode;
  const rules = Object.freeze(MODE_RULES[mode] ?? MODE_RULES.brawl);
  const deadline = rules.timeLimit === null ? Infinity : sim.time + rules.timeLimit;
  const points = sim.map.objectives ?? {};
  const joined = new WeakSet();
  let outcome = null;
  let endedAt = null;
  let coreRespawnAt = null;
  let teamRespawns = rules.teamRespawns;
  let towerScore = 0;
  let delivered = 0;

  function marker(kind, p, i, radius, meta) {
    return sim.add({
      id: `${kind}-${i + 1}`, kind, style: kind, mode: 'fixed', shape: 'cylinder',
      p: [...p], radius, size: [radius * 2, 0.16, radius * 2],
      sensor: true, collide: false, meta: { index: i, radius, ...meta },
    });
  }

  const towers = mode === 'tower' ? (points.towers ?? []).map((p, i) =>
    marker('control', p, i, rules.controlRadius, {
      progress: 0, captured: false, contested: false, holding: false, knights: 0, heldSeconds: 0,
    })) : [];
  const deliveries = mode === 'capture' ? (points.deliveries ?? []).map((p, i) =>
    marker('delivery', p, i, rules.deliveryRadius, { delivered: 0 })) : [];
  const relics = mode === 'capture' ? (points.relics ?? []).map((p, i) => ({
    id: `relic-${i + 1}`, index: i, home: [...p], entity: null,
    looseAt: null, respawnAt: null, wasHeld: false,
  })) : [];

  function spawnRelic(relic) {
    relic.entity = sim.add({
      id: relic.id, kind: 'relic', style: 'relic', mode: 'dynamic', shape: 'ball',
      p: [...relic.home], radius: RELIC_RADIUS, mass: 4, collide: true, breakable: false,
      linearDamping: 0.16, angularDamping: 1.15,
      meta: { index: relic.index, carrier: null, held: false, grabbable: true },
    });
    relic.respawnAt = null;
    relic.looseAt = null;
    relic.wasHeld = false;
  }

  for (const relic of relics) spawnRelic(relic);

  function emit(action, p, data = {}) {
    sim.emit('objective', p, { mode, action, ...data });
  }

  function finish(winner, reason) {
    if (outcome || mode === 'sandbox') return;
    outcome = { winner, reason };
    endedAt = sim.time;
    sim.finish(winner, reason);
  }

  function checkElimination(dying = null, leaving = null) {
    if (!Number.isFinite(rules.knightLives)) return;
    let hasKnights = false;
    for (const player of sim.players.values()) {
      if (!isKnight(player) || player === leaving) continue;
      hasKnights = true;
      if ((player !== dying && player.alive) || Number.isFinite(player.respawnAt)) return;
    }
    if (hasKnights) finish('titan', 'knights-eliminated');
  }

  function onPlayerJoin(player) {
    if (joined.has(player)) return;
    joined.add(player);
    player.lives = isKnight(player) ? rules.knightLives : rules.coreWins ? 1 : Infinity;
  }

  for (const player of sim.players.values()) onPlayerJoin(player);

  function resetRelic(relic, cause) {
    const e = relic.entity;
    if (e.meta.held) return;
    e.meta.carrier = null;
    relic.looseAt = null;
    relic.wasHeld = false;
    sim.teleport(e, [...relic.home]);
    sim.velocity(e, [0, 0, 0]);
    emit('relic-returned', relic.home, { id: relic.id, cause });
  }

  function dropRelic(relic, player, point = player?.entity?.p) {
    const e = relic.entity;
    e.meta.carrier = null;
    if (e.meta.held) return;
    const from = point ?? e.p;
    if (from[1] <= sim.map.killY) {
      resetRelic(relic, 'out-of-bounds');
      return;
    }
    relic.looseAt = sim.time;
    const yaw = player?.input?.yaw ?? 0;
    const p = point ? [from[0] - Math.sin(yaw) * 1.1, from[1] + 0.15, from[2] - Math.cos(yaw) * 1.1] : from;
    const v = player?.entity?.v;
    sim.teleport(e, p);
    sim.velocity(e, v ? v.map((component) => component * 0.45) : [0, 0, 0]);
    emit('relic-dropped', p, { id: relic.id, playerId: player?.id ?? null });
  }

  function dropPlayerRelic(player, point) {
    const relic = relics.find(({ entity }) => entity?.meta.carrier === player.id);
    if (relic) dropRelic(relic, player, point);
  }

  function onPlayerLeave(player) {
    if (outcome) return;
    dropPlayerRelic(player);
    checkElimination(null, player);
  }

  function onDeath(player, info = {}) {
    if (outcome) return;
    dropPlayerRelic(player, info.point);
    onPlayerJoin(player);
    if (!isKnight(player)) {
      player.lives = rules.coreWins ? 0 : Infinity;
      player.respawnAt = rules.coreWins ? Infinity : sim.time + rules.respawnDelay;
      return;
    }
    if (Number.isFinite(rules.knightLives)) {
      player.lives = Math.max(0, player.lives - 1);
      if (player.lives === 0 || teamRespawns === 0) {
        player.respawnAt = Infinity;
        checkElimination(player);
        return;
      }
      teamRespawns -= 1;
    }
    player.respawnAt = sim.time + rules.respawnDelay;
  }

  function onCoreDestroyed() {
    if (outcome) return;
    const hasObjectives = towers.length > 0 || (relics.length > 0 && deliveries.length > 0);
    if (rules.coreWins || (mode !== 'sandbox' && !hasObjectives)) {
      finish('knights', 'core-destroyed');
    } else if (sim.titan && coreRespawnAt === null) {
      // Rebuild the rig after the current damage/contact callbacks complete.
      coreRespawnAt = sim.time + rules.coreRespawnDelay;
    }
  }

  function deliveryFor(p) {
    let closest = null;
    let best = Infinity;
    for (const zone of deliveries) {
      if (!inZone(p, zone.p, rules.deliveryRadius, 2.4)) continue;
      const dist = distance2(p, zone.p);
      if (dist < best) {
        best = dist;
        closest = zone;
      }
    }
    return closest;
  }

  function deliverRelic(relic, player, zone) {
    const e = relic.entity;
    if (e.meta.carrier !== player.id || e.meta.held) return false;
    e.meta.carrier = null;
    sim.remove(e);
    relic.entity = null;
    relic.respawnAt = sim.time + rules.relicRespawnDelay;
    zone.meta.delivered += 1;
    delivered += 1;
    emit('relic-delivered', zone.p, {
      id: relic.id, deliveryId: zone.id, playerId: player.id, score: delivered, goal: rules.scoreGoal,
    });
    if (delivered >= rules.scoreGoal) finish('knights', 'relic-deliveries');
    return true;
  }

  function interact(player) {
    if (outcome || mode !== 'capture' || !isKnight(player) || !player.alive ||
        !player.entity?.p || player.entity.meta?.held) return false;
    const carried = relics.find(({ entity }) => entity?.meta.carrier === player.id);
    if (carried) {
      if (carried.entity.meta.held) return false;
      const zone = deliveryFor(player.entity.p);
      if (zone) return deliverRelic(carried, player, zone);
      dropRelic(carried, player);
      return true;
    }

    let nearest = null;
    let best = rules.pickupRadius ** 2;
    for (const relic of relics) {
      const e = relic.entity;
      if (!e || e.meta.held || e.meta.carrier != null || e.p[1] <= sim.map.killY) continue;
      const dist = distance2(player.entity.p, e.p);
      if (dist <= best) {
        best = dist;
        nearest = relic;
      }
    }
    if (!nearest) return false;
    nearest.entity.meta.carrier = player.id;
    nearest.looseAt = null;
    nearest.wasHeld = false;
    emit('relic-picked-up', nearest.entity.p, { id: nearest.id, playerId: player.id });
    return true;
  }

  function updateRelics() {
    for (const relic of relics) {
      const e = relic.entity;
      if (!e) {
        if (sim.time >= relic.respawnAt) spawnRelic(relic);
        continue;
      }
      if (e.meta.held) {
        if (!relic.wasHeld) emit('relic-seized', e.p, { id: relic.id, playerId: e.meta.carrier });
        e.meta.carrier = null;
        relic.wasHeld = true;
        relic.looseAt = null;
        continue;
      }
      if (relic.wasHeld) {
        relic.wasHeld = false;
        relic.looseAt = sim.time;
      }
      if (e.meta.carrier != null) {
        const player = sim.players.get(e.meta.carrier);
        if (!player?.alive || !player.entity?.p || player.entity.meta?.held) {
          dropRelic(relic, player);
          continue;
        }
        const zone = deliveryFor(player.entity.p);
        if (zone) {
          deliverRelic(relic, player, zone);
          if (outcome) return;
        } else {
          sim.teleport(e, carryPoint(player.entity.p));
          sim.velocity(e, [0, 0, 0]);
        }
        continue;
      }
      if (e.p[1] <= sim.map.killY) {
        resetRelic(relic, 'out-of-bounds');
        continue;
      }
      if (relic.looseAt === null && distance2(e.p, relic.home) > 1.8 ** 2) relic.looseAt = sim.time;
      if (relic.looseAt !== null && sim.time - relic.looseAt >= rules.relicReturnDelay) {
        resetRelic(relic, 'unclaimed');
      }
    }
  }

  function updateTowers(dt) {
    const prevScore = Math.floor(towerScore + 1e-8);
    let scoringTower = null;
    const hands = [...sim.entities.values()].filter((e) =>
      e.kind === 'hand' && e.meta?.team === 'titan' && e.hp > 0 && (e.meta.blocking || e.meta.grip >= 0.65));
    for (const tower of towers) {
      const meta = tower.meta;
      let knights = 0;
      let titan = coreRespawnAt === null && hands.some((hand) => inZone(hand.p, tower.p, rules.controlRadius, 2.8));
      for (const player of sim.players.values()) {
        if (!player.alive || !player.entity?.p || player.entity.meta?.held) continue;
        if (isKnight(player) && inZone(player.entity.p, tower.p, rules.controlRadius, 2.8)) knights += 1;
        if (coreRespawnAt === null && player.role === 'titan' && inZone(player.entity.p, tower.p, rules.controlRadius, 5)) titan = true;
      }
      meta.knights = knights;
      meta.contested = knights > 0 && titan;
      meta.holding = false;

      if (knights > 0 && !titan) {
        const rate = (1 + 0.45 * Math.min(3, knights - 1)) / rules.captureSeconds;
        const heldFor = meta.captured ? dt : Math.max(0, dt - (1 - meta.progress) / rate);
        meta.progress = Math.min(1, meta.progress + dt * rate);
        if (meta.progress >= 1 - 1e-8 && !meta.captured) {
          meta.progress = 1;
          meta.captured = true;
          emit('tower-captured', tower.p, { id: tower.id });
        }
        meta.holding = meta.captured;
        if (heldFor > 0) {
          meta.heldSeconds += heldFor;
          towerScore = Math.min(rules.scoreGoal, towerScore + heldFor);
          scoringTower = tower;
        }
      } else if (knights === 0) {
        const decaySeconds = titan ? 4 : 12;
        meta.progress = Math.max(0, meta.progress - dt / decaySeconds);
        if (meta.progress <= 1e-8 && meta.captured) {
          meta.progress = 0;
          meta.captured = false;
          emit('tower-lost', tower.p, { id: tower.id });
        }
      }
    }
    const score = Math.floor(towerScore + 1e-8);
    if (scoringTower && score > prevScore) {
      emit('tower-scored', scoringTower.p, { id: scoringTower.id, score, goal: rules.scoreGoal });
    }
    if (score >= rules.scoreGoal) finish('knights', 'tower-control');
  }

  function update(dt) {
    if (outcome) return;
    if (coreRespawnAt !== null && sim.time >= coreRespawnAt) {
      sim.titan?.reset();
      coreRespawnAt = null;
    }
    const activeDt = Math.max(0, Math.min(dt, deadline - (sim.time - dt)));
    if (mode === 'tower') updateTowers(activeDt);
    if (mode === 'capture') updateRelics();
    if (!outcome && sim.time + 1e-8 >= deadline) finish('titan', 'time-limit');
    if (!outcome) checkElimination();
  }

  function snapshot() {
    const now = endedAt ?? sim.time;
    const until = (time) => time === null ? null : Math.max(0, time - now);
    return {
      mode,
      timeLimit: rules.timeLimit,
      timeLeft: outcome?.reason === 'time-limit' ? 0 : finiteOrNull(until(deadline)),
      score: mode === 'tower' ? Math.floor(towerScore + 1e-8) : mode === 'capture' ? delivered : null,
      goal: rules.scoreGoal,
      knightLives: finiteOrNull(rules.knightLives),
      teamRespawns: finiteOrNull(teamRespawns),
      coreRespawnIn: until(coreRespawnAt),
      outcome: outcome && { ...outcome },
      towers: towers.map((e) => ({ id: e.id, p: [...e.p], ...e.meta })),
      relics: relics.map((relic) => {
        const e = relic.entity;
        return {
          id: relic.id, p: [...(e?.p ?? relic.home)], carrier: e?.meta.carrier ?? null,
          held: !!e?.meta.held,
          respawnIn: until(relic.respawnAt),
          returnIn: relic.looseAt === null ? null : until(relic.looseAt + rules.relicReturnDelay),
        };
      }),
      deliveries: deliveries.map((e) => ({ id: e.id, p: [...e.p], ...e.meta })),
    };
  }

  return { rules, update, onDeath, onCoreDestroyed, interact, snapshot, onPlayerJoin, onPlayerLeave };
}
