const lift = ([x, y, z], height) => [x, y + height, z];
const KNIGHT_CENTER = 1.1;
const spawns = (...points) => points.map(p => lift(p, KNIGHT_CENTER));
const relics = (...points) => points.map(p => lift(p, 0.54));
const colors = palette => ({ ...palette, land: palette.top });

export const MAPS = {
  altar: {
    id: 'altar', name: 'Altar', label: 'Altar',
    summary: 'Circle the ember dais through split basalt terraces and a shattered causeway.',
    palette: colors({
      sky: '#362e43', fog: '#63515d', top: '#776667', stone: '#4e414a',
      accent: '#ffa25d', foliage: '#8c524f', shadow: '#2d2534',
    }),
    killY: -19, titan: [0, 8.1, -0.45],
    spawns: spawns(
      [-4.2, 0, 2.9], [4.8, 0, 2.2], [-11.6, 1.8, 1.55], [-16.3, 1.8, -2.8],
      [12.15, 0, -1], [2.15, 2.2, -12.6], [-2.1, -1.6, 13.8], [3.2, -1.6, 12.8],
    ),
    objectives: {
      towers: [[0, 0.78, -1.25], [-14, 1.8, -4.45], [15.8, 1.25, -3.35]],
      relics: relics([0, 2.2, -15.1], [12.18, 0, 2.72]),
      deliveries: [[-13.75, 1.8, 1.4], [-1.38, -1.6, 16.25]],
    },
  },
  summit: {
    id: 'summit', name: 'Summit', label: 'Summit',
    summary: 'Climb the switchbacks to a wind-scoured peak above the scree and the lee basin.',
    palette: colors({
      sky: '#68889d', fog: '#aebacb', top: '#a6babb', stone: '#596c7e',
      accent: '#70e8d9', foliage: '#4c746e', shadow: '#354c60',
    }),
    killY: -21, titan: [0.6, 8.55, 0.4],
    spawns: spawns(
      [-2.5, 0, 5.3], [0.8, 0, -3.75], [-11.65, -0.65, -2.1], [10, 2.55, -3.55],
      [13.2, 4.3, -12.55], [-0.8, 5.85, -12], [-11.3, 4.25, -12.9], [-1.6, -2.35, 14.8],
    ),
    objectives: {
      towers: [[0.2, 0, 1.55], [12.65, 2.55, 1.9], [0.5, 5.85, -16.65]],
      relics: relics([-7.9, 4.25, -12], [-2.75, -2.35, 15.8]),
      deliveries: [[-18.1, 1.05, -3.7], [12.35, 4.3, -11.25]],
    },
  },
  islands: {
    id: 'islands', name: 'Floating Islands', label: 'Floating Islands',
    summary: 'A cluster of floating skerries linked by narrow skyways and two pairs of Warp Points.',
    palette: colors({
      sky: '#343464', fog: '#7775a9', top: '#8384a0', stone: '#55577e',
      accent: '#c0a1ff', foliage: '#7777a5', shadow: '#332f57',
    }),
    killY: -23, titan: [0, 8.2, -0.5],
    spawns: spawns(
      [-3.75, 0, 3.65], [1.9, 0, 1.55], [-13.4, 1.65, -2.15], [11.65, 2.85, -0.55],
      [-5.9, 4.2, -13.65], [0.65, -1.65, 12.6], [-6.4, -2.9, 10.65], [7.25, 1.55, -10.95],
    ),
    objectives: {
      towers: [[0, 0, 0.5], [15.05, 3.85, -5.8], [-16.6, 1.65, -1.35]],
      relics: relics([-6.35, 4.2, -15.5], [-8.35, -2.9, 10.8]),
      deliveries: [[5, -1.65, 16], [13.95, 2.85, -0.05]],
    },
  },
  temple: {
    id: 'temple', name: 'Ruined Temple', label: 'Ruined Temple',
    summary: 'Fight through the roofless nave, then flank through the cloister or descend into the crypt.',
    palette: colors({
      sky: '#465e57', fog: '#758a74', top: '#989879', stone: '#666952',
      accent: '#f5ce7e', foliage: '#67784d', shadow: '#404b3c',
    }),
    killY: -19, titan: [0, 8.55, -0.35],
    spawns: spawns(
      [-3.15, 0, 3.45], [3.15, 0, -0.4], [-11.2, 1.35, 3.4], [11.05, 0.75, 2.8],
      [-3.15, 2.35, -11.95], [1.2, -2.1, 12.25], [18.6, -0.7, -5.9], [-17.2, 1.35, -3],
    ),
    objectives: {
      towers: [[0, 0, 0.25], [-12.6, 1.35, -3.4], [3.3, 3.7, -16]],
      relics: relics([-2.45, 2.35, -14.3], [-0.85, -2.1, 16.85]),
      deliveries: [[-12, 1.35, 4.15], [20.85, -0.7, -4.35]],
    },
  },
  island: {
    id: 'island', name: 'Island', label: 'Island',
    summary: 'Defend the palm court, climb the basalt refuges or cross the broken sea wall to the cliff cannon.',
    palette: colors({
      sky: '#69cbd8', fog: '#b1e6dd', top: '#a3bc68', stone: '#607e7d',
      accent: '#4fffe0', foliage: '#56ae70', shadow: '#244c59', amber: '#ffb75e',
    }),
    ocean: true, killY: -1.6, titan: [0, 6.6, 9.4],
    spawns: spawns(
      [0, 0, -2.6], [-1.95, 0, -2.3], [1.95, 0, -2.3], [-1.3, 0, 0.05],
      [1.25, 0, 0.85], [-1.65, 0, 2.95], [1.65, 0, 2.95], [-5.6, 0, -0.05],
    ),
    objectives: {
      towers: [[-5.55, 0, -2.45], [5.55, 0, -2.45], [2.85, 0, 3.3]],
      relics: relics([-5.55, 0, -2.45], [-5.55, 0, 3.15]),
      deliveries: [[5.55, 0, -2.45], [5.55, 0, 3.15]],
    },
  },
};

const yaw = (x, z) => Math.atan2(x, z) / 2;
const facing = (x, z) => {
  const h = yaw(x, z);
  return [0, Math.sin(h), 0, Math.cos(h)];
};
const unit = v => {
  const length = Math.hypot(...v);
  return v.map(n => n / length);
};
const mix = (a, b, t) => a.map((n, i) => n + (b[i] - n) * t);
const readable = key => key.replaceAll('-', ' ').replace(/^./, ch => ch.toUpperCase());

// Layout calls use the walking surface for terrain and the base for props/stations.
// Only the collider spec passed to add() uses the geometric center.
function layoutAPI(sim, map) {
  const id = key => `${map.id}:${key}`;
  function add(key, kind, style, p, size, spec = {}) {
    const hp = spec.hp ?? 0;
    return sim.add({
      id: id(key), kind, style, label: readable(key), mode: 'fixed', shape: 'box',
      p, size, q: [0, 0, 0, 1], v: [0, 0, 0],
      collide: true, sensor: false, hp, maxHp: hp, breakable: hp > 0, meta: {}, ...spec,
    });
  }

  function deck(key, top, [width, depth], thickness, style = 'island', hp = 0) {
    add(key, 'terrain', style, lift(top, -thickness / 2), [width, thickness, depth], { hp });
  }

  function disc(key, top, radius, thickness, style = 'island') {
    add(key, 'terrain', style, lift(top, -thickness / 2), [2 * radius, thickness, 2 * radius], {
      shape: 'cylinder', radius,
    });
  }

  function root(key, underside, radius, height) {
    add(key, 'scenery', 'hanging-rock', lift(underside, -height / 2 + 0.35), [2 * radius, height, 2 * radius], {
      label: 'Underside rock', shape: 'cylinder', radius, collide: false,
    });
  }

  // Endpoints describe the top face, so the slabs meet the island tops without a step.
  // A breakable crossing is made of these exact slabs, with no hidden support underneath.
  function slope(key, from, to, width, thickness, style, hp = 0) {
    const [dx, dy, dz] = to.map((n, i) => n - from[i]);
    const run = Math.hypot(dx, dz);
    const length = Math.hypot(run, dy);
    const h = yaw(dx, dz);
    const pitch = -Math.atan2(dy, run) / 2;
    const sh = Math.sin(h), ch = Math.cos(h), sp = Math.sin(pitch), cp = Math.cos(pitch);
    const q = [ch * sp, sh * cp, -sh * sp, ch * cp];
    const up = [-dx * dy / (run * length), run / length, -dz * dy / (run * length)];
    const p = mix(from, to, 0.5).map((n, i) => n - up[i] * thickness / 2);
    add(key, 'terrain', style, p, [width, thickness, length], { q, hp });
  }

  const ramp = (key, from, to, width) => slope(key, from, to, width, 0.56, 'ramp');
  function bridge(key, from, to, width, hp, spans = 1) {
    for (let i = 0; i < spans; i++) {
      const part = spans === 1 ? key : `${key}-${i + 1}`;
      slope(part, mix(from, to, i / spans), mix(from, to, (i + 1) / spans), width, 0.48, 'bridge', hp);
    }
  }

  const ground = (key, top, size, hp = 94) => deck(key, top, size, 1.25, 'ground', hp);
  function prop(key, style, foot, radius, height, mass, hp, variant) {
    add(key, 'prop', style, lift(foot, height / 2 + 0.02), [2 * radius, height, 2 * radius], {
      shape: style === 'boulder' ? 'ball' : 'cylinder', radius, mode: 'dynamic', mass, hp,
      meta: { grabbable: true, ...(variant ? { variant } : {}) },
    });
  }
  const tree = (key, foot, variant = 'broadleaf') => prop(key, 'tree', foot, 0.46, 3.35, 19, 43, variant);
  const column = (key, foot, height = 2.65) => prop(key, 'column', foot, 0.53, height, 36, 58);
  const boulder = (key, foot, radius = 0.71) => prop(key, 'boulder', foot, radius, radius * 2, 28, 54);

  function wall(key, foot, size, hp = 105, variant) {
    add(key, 'prop', 'wall', lift(foot, size[1] / 2), size, {
      hp, meta: { grabbable: false, ...(variant ? { variant } : {}) },
    });
  }

  function arch(key, [x, y, z], opening, depth, headroom = 2.52) {
    const pier = 0.86;
    const side = (opening + pier) / 2;
    wall(`${key}-left`, [x - side, y, z], [pier, headroom, depth], 0, 'arch-pier');
    wall(`${key}-right`, [x + side, y, z], [pier, headroom, depth], 0, 'arch-pier');
    wall(`${key}-lintel`, [x, y + headroom, z], [opening + 2 * pier, 0.6, depth], 0, 'lintel');
  }

  // The visible sensor floats in Titan hand reach. destination is an XR head
  // position; base and target provide the ground anchor and a clear knight exit.
  function warpPair(key, a, b, inA, inB) {
    const label = `${readable(key)} Warp Point`;
    function gate(suffix, point, inward, otherSuffix, otherPoint, otherInward) {
      const [dx, dz] = inward;
      const [tx, ty, tz] = otherPoint;
      const [ex, ez] = otherInward;
      const x = tx + 2.45 * ex;
      const z = tz + 2.45 * ez;
      const head = Math.max(ty + 4.65, Math.min(map.titan[1], ty + 7.7));
      add(`${key}-${suffix}`, 'warp', 'warp', lift(point, 5.2), [2.08, 2.2, 2.08], {
        label, shape: 'cylinder', radius: 1.04, sensor: true, q: facing(dx, dz),
        meta: {
          pair: id(key), base: [...point], targetId: id(`${key}-${otherSuffix}`), scale: 0.69,
          destination: [x, head, z], target: [x, ty + KNIGHT_CENTER, z],
        },
      });
    }
    gate('a', a, inA, 'b', b, inB);
    gate('b', b, inB, 'a', a, inA);
  }

  function station(key, kind, [x, y, z]) {
    const [tx, , tz] = map.titan;
    const [dx, dz] = unit([tx - x, tz - z]);
    const muzzle = [x + dx * 1.28, y + 1.2, z + dz * 1.28];
    const direction = unit(map.titan.map((n, i) => n - muzzle[i]));
    const meta = { muzzle, direction };
    if (kind === 'cannon') {
      meta.button = [x + dz * 1.5 - dx * 0.25, y + 0.18, z - dx * 1.5 - dz * 0.25];
    } else {
      meta.loaded = true;
    }
    add(key, kind, kind, [x, y + 0.55, z], [1.6, 1.1, 2.12], { q: facing(dx, dz), meta });
  }

  function supply(key, style, foot) {
    add(key, 'supply', style, lift(foot, 0.52), [0.76, 0.76, 0.76], {
      shape: 'ball', radius: 0.38, sensor: true, meta: { weapon: style, amount: style === 'bomb' ? 2 : 1, respawn: 9 },
    });
  }

  return { deck, disc, root, ramp, bridge, ground, tree, column, boulder, wall, arch, warpPair, station, supply };
}

const LAYOUTS = {
  altar({ deck, disc, root, ramp, bridge, ground, tree, column, boulder, wall, warpPair, station, supply }) {
    deck('altar-court', [0, 0, 0], [15, 13], 3.4, 'altar');
    disc('ember-dais', [0, 0.78, -1.25], 2.85, 0.78, 'cliff');
    ramp('dais-steps', [0, 0, 3.5], [0, 0.78, 1.05], 2.6);
    deck('west-terrace', [-13.5, 1.8, -1.7], [8, 10], 3.4);
    deck('west-balcony', [-15, 0.4, 4.5], [6, 3], 1.8, 'cliff');
    ramp('west-climb', [-5.8, 0, -2.5], [-9.85, 1.8, -2.5], 3.3);
    ramp('balcony-climb', [-15, 0.4, 5.7], [-15, 1.8, 3.02], 2.7);
    deck('east-approach', [14.4, 0, 1.1], [7.4, 9.6], 2.8);
    deck('cinder-perch', [15.65, 1.25, -2.65], [4.8, 4.8], 1.75, 'cliff');
    ramp('cinder-ascent', [15, 0, 2.58], [15, 1.25, -0.85], 2.5);
    bridge('cinder-crossing', [7.36, 0, 1.05], [10.84, 0, 1.05], 3.35, 91);
    ground('charred-shelf', [20, 0, 2.5], [4.1, 5], 95);
    disc('votive-islet', [0, 2.2, -14.2], 4.8, 3.8);
    ramp('votive-ascent', [0, 0, -5.9], [0, 2.2, -9.72], 3.2);
    disc('procession-ring', [0.45, -1.6, 13.85], 4.8, 2.8);
    ramp('procession-causeway', [0.2, 0, 5.9], [0.25, -1.6, 10.15], 3);

    root('court-root', [0.4, -3.4, 0.25], 4.6, 6.6);
    root('west-root', [-13.9, -1.6, -1.8], 3.2, 5.4);
    root('east-root', [14.6, -2.8, 0.6], 2.9, 5.9);
    root('votive-root', [-0.45, -1.6, -14.4], 3.2, 6.8);
    root('procession-root', [0.9, -4.4, 13.6], 3.1, 4.6);

    column('west-votive-pillar', [-4.3, 0, -4.7]);
    column('east-votive-pillar', [4.15, 0, -3.85], 2.3);
    column('cinder-obelisk', [13.8, 1.25, -3.3], 2.45);
    tree('terrace-ash', [-16.15, 1.8, -4.25]);
    tree('votive-ash', [-2.8, 2.2, -13.75]);
    tree('procession-ash', [-2.8, -1.6, 15.2]);
    boulder('balcony-stone', [-17.15, 0.4, 4.8]);
    boulder('votive-stone', [1.75, 2.2, -17]);
    boulder('shelf-boulder', [20.1, 0, 2.45], 0.84);
    wall('court-parapet', [4.55, 0, 3.75], [3.9, 1.2, 0.85]);
    wall('west-screen', [-13.1, 1.8, -0.55], [0.85, 1.45, 2.3]);

    warpPair('ember', [2.65, 0.78, -1.15], [16.75, 0, 3.72], [-1, 0], [-1, 0]);
    station('procession-cannon', 'cannon', [1.7, -1.6, 15.2]);
    station('west-rocket-launcher', 'launcher', [-12.2, 1.8, -3.75]);
    supply('court-bombs', 'bomb', [-4.6, 0, 4.75]);
    supply('procession-rockets', 'rocket', [3.5, -1.6, 14.9]);
    supply('votive-rockets', 'rocket', [2.55, 2.2, -15.9]);
    supply('east-bombs', 'bomb', [12.25, 0, 4.5]);
  },

  summit({ deck, disc, root, ramp, bridge, ground, tree, column, boulder, wall, warpPair, station, supply }) {
    disc('base-camp', [0, 0, 1.6], 7.4, 4.1);
    deck('scree-bank', [4.8, 0.9, -1.75], [5.2, 7.3], 2.3, 'cliff');
    ramp('scree-ascent', [4.65, 0, 4.55], [4.65, 0.9, 1.45], 2.55);
    deck('east-switchback', [11.95, 2.55, -1.1], [6.8, 8.5], 3.45);
    ramp('switchback-saddle', [5.75, 0.9, -1.35], [8.83, 2.55, -1.35], 3.1);
    deck('upper-shelf', [10.7, 4.3, -10.65], [8, 6.3], 3.15);
    ramp('upper-switchback', [11.85, 2.55, -4.3], [11.85, 4.3, -7.77], 3.1);
    disc('summit-cap', [0.5, 5.85, -14.4], 5.25, 4.25);
    ramp('summit-traverse', [8.3, 4.3, -12.45], [5.29, 5.85, -13.2], 3.2);
    deck('west-respite', [-12.45, -0.65, -1.75], [7.7, 9.4], 2.9);
    ramp('respite-path', [-6.15, 0, 0.45], [-9.2, -0.65, 0.45], 3.4);
    deck('ice-ledge', [-17.5, 1.05, -3.2], [4.3, 5.5], 2.4, 'cliff');
    ramp('ice-scramble', [-12.25, -0.65, -3.4], [-15.59, 1.05, -3.4], 2.35);
    deck('northwest-cornice', [-10.25, 4.25, -13.3], [7.4, 6.8], 2.9);
    bridge('cornice-bridge', [-4.48, 5.85, -14.25], [-6.83, 4.25, -14.25], 2.6, 94);
    ground('unstable-ice-shelf', [-10.8, 4.25, -18.1], [5.8, 3], 87);
    disc('lee-basin', [-1.55, -2.35, 14.05], 4.8, 2.7);
    ramp('leeward-descent', [-0.97, 0, 8.7], [-1.55, -2.35, 13], 3.2);

    root('base-root', [0.65, -4.1, 2.3], 5.2, 6.5);
    root('switchback-root', [12.35, -0.9, -1.6], 2.7, 7.4);
    root('upper-root', [10.65, 1.15, -10.8], 2.6, 7.9);
    root('summit-root', [0.1, 1.6, -14.35], 3.7, 9.5);
    root('cornice-root', [-10.65, 1.35, -13.1], 2.7, 6.3);
    root('respite-root', [-12.9, -3.55, -1.7], 3, 4.8);
    root('lee-root', [-1.25, -5.05, 14.55], 3.15, 5.2);

    tree('base-fir', [-3.7, 0, 3.5], 'fir');
    tree('cornice-fir', [-12.35, 4.25, -11.4], 'fir');
    tree('lee-fir', [0.55, -2.35, 16.5], 'fir');
    column('switchback-marker', [14.05, 2.55, -3.75], 2.2);
    column('summit-marker', [-1.9, 5.85, -15.3], 2.3);
    boulder('base-granite', [-3.45, 0, -2.9]);
    boulder('upper-granite', [8.1, 4.3, -9.7]);
    boulder('shelf-granite', [-10.75, 4.25, -18], 0.8);
    wall('base-windbreak', [0.1, 0, -2.65], [2.9, 1.45, 0.86]);
    wall('west-windbreak', [-14.2, -0.65, 2.22], [3.2, 1.2, 0.65]);

    warpPair('rime', [-2.55, 0, 0.25], [-12, 4.25, -14.85], [0, 1], [1, 0]);
    station('switchback-cannon', 'cannon', [13.35, 2.55, -1.25]);
    station('lee-rocket-launcher', 'launcher', [0.6, -2.35, 13.6]);
    supply('west-bombs', 'bomb', [-12.55, -0.65, -5.35]);
    supply('summit-rockets', 'rocket', [3.3, 5.85, -15.65]);
    supply('base-bombs', 'bomb', [1.75, 0, 5]);
    supply('upper-rockets', 'rocket', [13.65, 4.3, -10.6]);
  },

  islands({ deck, disc, root, ramp, bridge, ground, tree, column, boulder, wall, warpPair, station, supply }) {
    disc('drift-hub', [0, 0, 0], 6.55, 2.4);
    disc('aurora-west', [-15.25, 1.65, -0.45], 5.1, 2.6);
    disc('aurora-east', [13.65, 2.85, -3.3], 5.25, 2.85);
    disc('east-crest', [14.9, 3.85, -5.65], 2.6, 1.45, 'cliff');
    ramp('crest-access', [13.5, 2.85, -1.3], [14, 3.85, -3.95], 2.1);
    deck('kite-north', [-4, 4.2, -14.5], [8.6, 7.8], 2.7);
    deck('kite-south', [3, -1.65, 13.45], [9.4, 7.1], 2.5);
    disc('windstep', [6.3, 1.55, -10.55], 2.85, 2.15);
    disc('keel', [-7.6, -2.9, 9.05], 3.3, 2.35);

    bridge('west-threadbridge', [-5.76, 0, -0.35], [-10.95, 1.65, -0.35], 2.95, 76, 2);
    bridge('east-threadbridge', [4.65, 0, -2.25], [8.68, 2.85, -2.72], 2.85, 84, 2);
    ramp('leeward-walk', [2.25, 0, 5.04], [2.25, -1.65, 10.6], 2.9);
    ramp('windstep-walk', [10.05, 2.85, -6.76], [7.35, 1.55, -9.35], 2.8);
    ramp('kite-ascent', [4.75, 1.55, -11.15], [-0.13, 4.2, -12.7], 2.75);
    ramp('keel-walk', [-5.4, -2.9, 9.7], [-1.1, -1.65, 11.75], 2.5);
    ground('flyout-spur', [6.9, -1.65, 17.98], [4.4, 2.25], 78);

    root('hub-root', [0.4, -2.4, -0.3], 4.25, 7.7);
    root('west-skerry-root', [-15.85, -0.95, -0.25], 3.65, 8.3);
    root('east-skerry-root', [14.05, 0, -3.45], 3.75, 8.8);
    root('north-kite-root', [-4.55, 1.5, -14.9], 3.05, 9.1);
    root('south-kite-root', [3.45, -4.15, 13.65], 3, 6.3);
    root('windstep-root', [6.3, -0.6, -10.75], 1.9, 6.4);
    root('keel-root', [-8, -5.25, 9.25], 2.4, 5.4);

    tree('hub-windwood', [3.05, 0, 3.15], 'wind');
    tree('south-windwood', [6.12, -1.65, 11.55], 'wind');
    column('hub-mooring', [-3.95, 0, 1.9], 2.45);
    column('east-mooring', [15.9, 2.85, 0.1], 2.55);
    column('crest-mooring', [16.6, 3.85, -6.55], 2);
    boulder('west-driftstone', [-14.1, 1.65, -3.4]);
    boulder('windstep-driftstone', [6.4, 1.55, -12], 0.63);
    boulder('spur-driftstone', [7.45, -1.65, 17.9], 0.78);
    wall('north-windwall', [-4.65, 4.2, -13.1], [0.8, 1.45, 2.4]);
    wall('hub-windwall', [2.9, 0, -3.2], [2.4, 1.25, 0.85]);

    warpPair('zenith', [-2.35, 0, -2.65], [-3.35, 4.2, -15.95], [1, 0], [0, 1]);
    warpPair('drift', [2.85, 0, 1], [-13.1, 1.65, 2.25], [0, -1], [-1, 0]);
    station('aurora-cannon', 'cannon', [-17.8, 1.65, 1.2]);
    station('keel-rocket-launcher', 'launcher', [-7.85, -2.9, 9.15]);
    station('kite-rocket-launcher', 'launcher', [-0.95, 4.2, -16.05]);
    supply('north-rockets', 'rocket', [-6.7, 4.2, -12.9]);
    supply('west-bombs', 'bomb', [-17.9, 1.65, -2.95]);
    supply('east-rockets', 'rocket', [16.35, 2.85, -1.8]);
    supply('south-bombs', 'bomb', [0.1, -1.65, 14.9]);
  },

  temple({ deck, disc, root, ramp, bridge, ground, tree, column, boulder, wall, arch, warpPair, station, supply }) {
    deck('nave-floor', [0, 0, 0], [14.6, 15.6], 3.3, 'temple');
    deck('north-chancel', [0, 2.35, -13.3], [11.8, 7.2], 3.5, 'temple');
    deck('clerestory', [3.55, 3.7, -15.55], [5.15, 4.5], 1.7, 'cliff');
    ramp('chancel-ascent', [0, 0, -6.05], [0, 2.35, -9.97], 3.9);
    ramp('clerestory-ascent', [3.15, 2.35, -10.78], [3.15, 3.7, -13.62], 2.25);
    deck('west-cloister', [-13.95, 1.35, 0.1], [8.35, 11], 3.1);
    bridge('cloister-drawbridge', [-7.18, 0, 1.9], [-10.25, 1.35, 1.9], 3.4, 98);
    deck('east-vestry', [13.55, 0.75, 1.05], [8.4, 10.2], 3);
    ramp('vestry-walk', [6.45, 0, 0.1], [9.8, 0.75, 0.1], 3.05);
    disc('tomb-garden', [18.85, -0.7, -4.6], 3.8, 2.3);
    ramp('garden-descent', [17.48, 0.75, -2.75], [20.45, -0.7, -2.75], 2.4);
    disc('undertemple', [0, -2.1, 14.7], 5.45, 3.75);
    ramp('crypt-descent', [0, 0, 7.55], [0, -2.1, 11.1], 3.45);
    ground('vestry-flagstones', [10.95, 0.75, 7.55], [3.35, 3], 102);

    root('nave-root', [-0.9, -3.3, 0.5], 5.55, 6.4);
    root('chancel-root', [-0.45, -1.15, -13.4], 3.35, 6.9);
    root('cloister-root', [-14.2, -1.75, 0.25], 3.35, 5.5);
    root('vestry-root', [13.8, -2.25, 0.6], 3.3, 5.7);
    root('garden-root', [19, -3, -4.55], 2.65, 4.7);
    root('crypt-root', [0.35, -5.85, 14.9], 3.95, 5.2);

    arch('south-nave-arch', [0, 0, 4.85], 4.25, 1.05);
    arch('north-nave-arch', [0, 0, -5], 4.25, 1.05);
    arch('cloister-arch', [-13.9, 1.35, -0.85], 3.15, 0.92);
    arch('crypt-arch', [0, -2.1, 13.75], 3.1, 1, 2.45);
    wall('west-aisle-screen', [-4.75, 0, 0.2], [0.9, 1.65, 4.5]);
    wall('east-aisle-screen', [4.65, 0, -2.55], [0.9, 1.55, 3.8]);
    wall('transept-wall', [-5.55, 0, 4.35], [2.4, 1.55, 0.7]);
    wall('apse-rail', [-3.85, 2.35, -14.8], [0.75, 1.4, 2.4]);
    wall('vestry-screen', [12.2, 0.75, -1.45], [0.85, 1.4, 3.75]);
    wall('crypt-screen', [-2.8, -2.1, 15.9], [0.75, 1.35, 2.6]);
    tree('cloister-tree', [-16.85, 1.35, 0.45]);
    tree('garden-tree', [19.6, -0.7, -5.95]);
    column('scarred-column', [-3.55, 0, 1.65], 2.75);
    column('transept-column', [4.95, 0, 3.5], 2.55);
    column('clerestory-column', [4.55, 3.7, -16.2], 2.35);
    boulder('crypt-rubble', [1.85, -2.1, 16.6]);
    boulder('vestry-rubble', [10.9, 0.75, 8], 0.78);

    warpPair('incense', [-16, 1.35, 3.5], [3.05, 0, 0.65], [1, 0], [1, 0]);
    station('cloister-cannon', 'cannon', [-15.5, 1.35, -3.11]);
    station('crypt-rocket-launcher', 'launcher', [2.7, -2.1, 14.45]);
    supply('nave-bombs', 'bomb', [-6.05, 0, -5.7]);
    supply('chancel-rockets', 'rocket', [0.12, 2.35, -15.7]);
    supply('crypt-bombs', 'bomb', [-3.7, -2.1, 16.85]);
    supply('vestry-rockets', 'rocket', [16.7, 0.75, 2.25]);
  },

  island({ deck, disc, bridge, tree, column, boulder, wall, arch, warpPair, station, supply }) {
    deck('palm-court', [0, 0, 0], [14, 9], 2.6, 'island');

    // The shore meets the court edge to edge. Each slab is the sole support for its props.
    for (const side of [-1, 1]) {
      const flank = side < 0 ? 'west' : 'east';
      const end = side < 0 ? 'rear' : 'front';
      for (const lane of [-1, 0, 1]) {
        deck(`${flank}-shore-${lane + 2}`, [side * 8.4, 0, lane * 3], [2.8, 3], 1.6, 'shore');
        deck(`${end}-shore-${lane + 2}`, [lane * 5, 0, side * 5.9], [lane ? 4 : 6, 2.8], 1.6, 'shore');
      }
    }

    // Keep the camera lane down the middle and the three lever sites clear.
    disc('west-refuge', [-3.55, 1.3, -0.1], 1.3, 1.3, 'cliff');
    disc('east-refuge', [3.05, 1.3, 0.15], 1.25, 1.3, 'cliff');
    arch('tide-gate', [-4.8, 0, 1.95], 2.35, 0.72);
    wall('west-battlement', [-6.55, 0, -0.1], [0.56, 1.35, 2.4]);
    wall('east-parapet', [4.25, 0, 1.95], [2.45, 1.15, 0.55]);
    tree('west-court-tree', [-6.3, 0, -3.8]);
    tree('east-court-tree', [6.3, 0, -3.8]);
    column('sun-pillar', [4, 0, 3.65], 2.35);
    boulder('gate-rubble', [-3.55, 0, 3.6], 0.65);

    tree('windward-tree', [-8.45, 0, 2.95], 'wind');
    tree('leeward-tree', [8.35, 0, -2.8], 'wind');
    tree('lagoon-tree', [5.9, 0, 5.95]);
    column('west-tide-marker', [-5, 0, 5.8], 2.1);
    column('east-tide-marker', [8.35, 0, 2.9], 1.6);
    boulder('west-breaker', [-8.3, 0, -2.55], 0.82);
    boulder('east-breaker', [8.5, 0, 0.2]);
    boulder('surf-stone', [2, 0, 5.85], 0.78);

    disc('signal-crag', [0, 1.3, -16.2], 3.4, 3.9, 'cliff');
    bridge('signal-bridge', [0, 0, -7.3], [0, 1.3, -13.2], 2.8, 82, 2);
    station('signal-cannon', 'cannon', [0, 1.3, -16.35]);
    station('court-launcher', 'launcher', [5.65, 0, 0]);
    supply('crag-rockets', 'rocket', [-1.95, 1.3, -16.5]);
    supply('west-bombs', 'bomb', [-2.65, 0, -3.75]);
    supply('east-rockets', 'rocket', [2.65, 0, -3.75]);

    // Outward exits keep both head positions over the water, level with the Titan.
    warpPair('lagoon', [-3.1, 0, 9.4], [3.1, 0, 9.4], [-1, 0], [1, 0]);
  },
};

/** Add fresh, deterministic, map-local entities to a simulation. */
export function buildMap(sim, map) {
  const id = typeof map === 'string' ? map : map?.id;
  if (!Object.hasOwn(LAYOUTS, id)) throw new RangeError(`Unknown arena: ${id}`);
  LAYOUTS[id](layoutAPI(sim, MAPS[id]));
}
