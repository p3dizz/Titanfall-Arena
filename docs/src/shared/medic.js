function nearest(sim, medic, range, eligible) {
  const [x, y, z] = medic.entity.p;
  let target = null;
  for (const ally of sim.players.values()) {
    if (ally === medic || ally.role !== 'knight' || !eligible(ally)) continue;
    const point = ally.alive ? ally.entity?.p : ally.fallenAt;
    if (!point) continue;
    const distance = Math.hypot(point[0] - x, point[1] - y, point[2] - z);
    if (distance <= range) {
      target = ally;
      range = distance;
    }
  }
  return target;
}

function revivePoint(sim, [x, y, z]) {
  // Use the normal spawn after a fall or if the platform was destroyed.
  if (y <= sim.map.killY) return;
  const ground = sim.ray([x, y, z], [0, -1, 0], 4, {
    filter: e => e.kind === 'terrain' || e.kind === 'platform',
  });
  if (ground?.point[1] > sim.map.killY && ground.normal[1] > 0.6) {
    return [x, ground.point[1] + 1.1, z];
  }
}

function trail(sim, medic, ally, action) {
  sim.emit('heal', ally.entity.p, {
    action, origin: [...medic.entity.p], playerId: ally.id, duration: 0.45,
  });
}

export function updateMedic(sim) {
  if (sim.ended) return;
  for (const p of sim.players.values()) {
    if (p.role !== 'knight' || p.specialty !== 'medic' || !p.alive || !p.entity ||
        p.entity.meta?.held || p.stunnedUntil > sim.time || p.entity.p[1] <= sim.map.killY) continue;

    if (p.pressed.skill && sim.time >= p.skillAt) {
      // onDeath already charged the life and reserved a team respawn.
      const ally = nearest(sim, p, 24, a => !a.alive && a.lives > 0 &&
        Number.isFinite(a.respawnAt) && a.respawnAt > sim.time);
      if (ally && sim.respawn(ally, revivePoint(sim, ally.fallenAt))) {
        p.skillAt = sim.time + 24;
        trail(sim, p, ally, 'revive');
      }
    }

    if (p.pressed.secondary && sim.time >= p.secondaryAt) {
      const shield = sim.rules.shield;
      const ally = nearest(sim, p, 12, a => a.alive && a.entity?.p[1] > sim.map.killY &&
        (a.armor < 30 || (shield && a.inventory?.shield < 100)));
      if (ally) {
        ally.armor = 30;
        if (shield && ally.inventory?.shield < 100) ally.inventory.shield = 100;
        p.secondaryAt = sim.time + 8;
        trail(sim, p, ally, 'repair');
      }
    }
  }
}
