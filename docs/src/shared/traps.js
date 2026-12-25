const TRAPS = [
  { style: 'spikes', p: [0, 0, 3.5], delay: .65, cooldown: 12, damage: 90 },
  { style: 'ballista', p: [-4, 0, -2.6], delay: .5, cooldown: 15, damage: 110 },
  { style: 'rockfall', p: [4, 0, -2.6], delay: .85, cooldown: 20, damage: 135 },
];

// Offsets of the tips / underside of the boulder, measured behind the leading point.
const CENTER = [[0, 0, 0]];
const WIDE = [...CENTER, [.65, 0, .3], [-.65, 0, .3], [0, .65, .3], [0, -.65, .3]];
const advance = (p, dir, distance) => p.map((v, i) => v + dir[i] * distance);
const target = e => e.hp > 0 && (e.kind === 'plate' || e.kind === 'hand' || e.kind === 'core');

export function createTraps(sim) {
  const levers = TRAPS.map(({ style, p }) => sim.add({
    id: `lever:${style}`, kind: 'lever', style, mode: 'fixed', collide: false,
    p, size: [.9, 1.35, .9], meta: { readyAt: sim.time, cooling: false },
  }));
  const attacks = [];

  function effect(style, p, size, meta, mode = 'kinematic') {
    return sim.add({ kind: 'trap', style, p, size, meta, mode, collide: false });
  }

  function interact(player) {
    const knight = player.entity;
    const core = sim.entities.get('titan:core');
    if (!knight || !player.alive || knight.meta.held || !(core?.hp > 0)) return false;
    const index = levers.findIndex(e => sim.time >= e.meta.readyAt &&
      Math.hypot(...e.p.map((v, i) => v - knight.p[i])) <= 2);
    if (index < 0) return false;

    const lever = levers[index];
    const { style, delay, cooldown, damage } = TRAPS[index];
    lever.meta.readyAt = sim.time + cooldown;
    lever.meta.cooling = true;
    // Lock the line now. Only live colliders along the moving front can take damage.
    const [x, y, z] = core.p;
    const shot = { style, damage, owner: player.id, fireAt: sim.time + delay, distance: 0 };
    if (style === 'spikes') {
      shot.origin = [x, 0, z];
      shot.dir = [0, 1, 0];
      shot.range = y + 1.5;
      shot.fx = effect(style, shot.origin, [2, shot.range, 2], { height: 0 });
    } else if (style === 'ballista') {
      const pivot = [lever.p[0], 2.1, lever.p[2] - 2.2];
      const aim = core.p.map((v, i) => v - pivot[i]);
      const length = Math.hypot(...aim);
      shot.dir = aim.map(v => v / length);
      shot.origin = advance(pivot, shot.dir, 1.25);
      shot.range = length + 4;
      shot.rig = effect(style, pivot, [4.6, 2.1, 3], { dir: shot.dir, fired: false }, 'fixed');
      shot.fx = effect('bolt', pivot, [.32, .32, 2.5], { dir: shot.dir });
    } else {
      shot.origin = [x, y + 6, z];
      shot.dir = [0, -1, 0];
      shot.range = y + 6;
      shot.fx = effect(style, [x, y + 7, z], [2, 2, 2], { falling: false });
    }
    attacks.push(shot);
    return true;
  }

  function sweep(shot, end) {
    const { origin, dir, distance } = shot;
    let first = null;
    for (const [dx, dz, lag] of shot.rig ? CENTER : WIDE) {
      if (end <= lag) continue;
      const start = [origin[0] + dx, origin[1], origin[2] + dz];
      const from = Math.max(distance, lag);
      const hit = sim.ray(advance(start, dir, from - lag), dir, end - from, { filter: target });
      if (hit && (!first || from + hit.distance < first.travel)) {
        first = { ...hit, origin: start, travel: from + hit.distance };
      }
    }
    return first;
  }

  function update(dt) {
    for (const lever of levers) lever.meta.cooling = sim.time < lever.meta.readyAt;
    for (let i = attacks.length - 1; i >= 0; i--) {
      const shot = attacks[i];
      const { fx, rig, dir, origin, range, style } = shot;
      const age = sim.time - shot.fireAt;
      if (age < 0) continue;
      if (shot.doneAt != null) {
        const elapsed = sim.time - shot.doneAt;
        if (style === 'spikes') fx.meta.height = shot.distance * Math.min(1, Math.max(0, (.5 - elapsed) / .3));
        if (elapsed >= .5) {
          sim.remove(fx);
          if (rig) sim.remove(rig);
          attacks.splice(i, 1);
        }
        continue;
      }

      const travel = style === 'rockfall' ? 11 * age * age : age * (rig ? 32 : 24);
      const end = Math.min(range, travel);
      if (end <= shot.distance) continue;
      const hit = sweep(shot, end);
      shot.distance = hit?.travel ?? end;
      if (style === 'spikes') fx.meta.height = shot.distance;
      else {
        if (rig) rig.meta.fired = true;
        else fx.meta.falling = true;
        sim.target(fx, advance(origin, dir, shot.distance - (rig ? fx.size[2] : fx.size[1]) / 2));
      }
      if (hit) {
        sim.damage(hit.entity, shot.damage, {
          source: shot.owner, origin: hit.origin, point: hit.point, direction: dir,
          impulse: dir.map(v => v * shot.damage),
        });
      }
      if (hit || end >= range) {
        shot.doneAt = sim.time;
        fx.meta.stopped = true;
        sim.emit('stone', hit?.point ?? advance(origin, dir, range), { size: rig ? .4 : 1.5 });
      }
    }
  }

  return { update, interact };
}
