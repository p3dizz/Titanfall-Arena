const PERIOD = 60;
const WARNING = 8;
const DURATION = 14;
const SEA = -0.85;
const RADIUS = 2.1;
const FLIGHT = 1.6;

export function createHazards(sim) {
  let event = null;
  let lava = null;
  let nextWave = 0;
  let nextBurn = 0;
  const strikes = [];

  function visual(style, p, size, mode = 'kinematic') {
    return sim.add({ kind: 'hazard', style, p, size, mode, collide: false });
  }

  function clear() {
    if (lava) sim.remove(lava);
    lava = null;
    for (const { mark, rock } of strikes) {
      sim.remove(mark);
      sim.remove(rock);
    }
    strikes.length = 0;
    event = null;
  }

  function aim(x, z, at) {
    const ground = sim.ray([x, 10, z], [0, -1, 0], 12, { filter: e => e.kind === 'terrain' });
    const y = ground?.point[1] ?? SEA;
    const mark = visual('target', [x, y + 0.07, z], [RADIUS * 2, 0.1, RADIUS * 2], 'fixed');
    const rock = visual('meteor', [x, y + 17, z], [1.2, 1.2, 1.2]);
    strikes.push({ mark, rock, at: at + FLIGHT });
  }

  function meteors(now, knights) {
    const wave = Math.floor((now - event.startsAt) / 1.5);
    const at = event.startsAt + wave * 1.5;
    if (wave >= nextWave && at + FLIGHT < event.endsAt) {
      nextWave = wave + 1;
      // Lock onto the current position only once so a sidestep clears the blast.
      const target = knights.length ? knights[wave % knights.length] : null;
      if (target) aim(target.p[0], target.p[2], at);
      const angle = wave * 2.4 + event.startsAt;
      const x = 7 * Math.cos(angle), z = 5 * Math.sin(angle);
      if (!target || Math.hypot(target.p[0] - x, target.p[2] - z) > RADIUS * 2) aim(x, z, at);
      else aim(-x, -z, at);
    }

    for (let i = strikes.length - 1; i >= 0; i--) {
      const { mark, rock, at } = strikes[i];
      const [x, y, z] = mark.p;
      if (now < at) {
        const t = (at - now) / FLIGHT;
        sim.target(rock, [x, y + 0.5 + 16.5 * t * (1.5 - 0.5 * t), z]);
        continue;
      }
      sim.emit('explosion', mark.p, { id: rock.id, radius: RADIUS });
      for (const e of knights) {
        const distance = Math.hypot(e.p[0] - x, e.p[2] - z);
        if (distance <= RADIUS && Math.abs(e.p[1] - e.size[1] / 2 - y) < 2.5) {
          sim.damage(e, 75 - 35 * distance / RADIUS, { reason: 'meteor', point: mark.p, impact: true });
        }
      }
      sim.remove(mark);
      sim.remove(rock);
      strikes.splice(i, 1);
    }
  }

  function flood(now, knights) {
    // Both basalt refuges and the cannon crag stand at 1.3 m.
    const rise = Math.min(1, (now - event.startsAt) / 4, (event.endsAt - now) / 3);
    const level = SEA + 1.75 * rise;
    if (!lava) lava = visual('lava', [0, SEA, -5], [96, 0.1, 96]);
    sim.target(lava, [0, level, -5]);
    if (now < nextBurn) return;
    nextBurn = now + 0.5;
    for (const e of knights) {
      if (e.p[1] - e.size[1] / 2 <= level) sim.damage(e, 10, { reason: 'lava', impact: true });
    }
  }

  function update(dt) {
    const now = sim.time;
    if (event && now >= event.endsAt) clear();
    if (!event) {
      const cycle = Math.floor((now + WARNING) / PERIOD);
      const startsAt = cycle * PERIOD;
      if (!cycle || now >= startsAt + DURATION) return;
      event = { type: cycle % 2 ? 'meteors' : 'lava', startsAt, endsAt: startsAt + DURATION };
      nextWave = 0;
      nextBurn = startsAt;
    }
    if (now < event.startsAt) return;
    const knights = [];
    for (const p of sim.players.values()) {
      if (p.role === 'knight' && p.alive && p.entity) knights.push(p.entity);
    }
    if (event.type === 'meteors') meteors(now, knights);
    else flood(now, knights);
  }

  return { update, snapshot: () => event && { ...event } };
}
