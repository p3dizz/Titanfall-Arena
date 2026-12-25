import * as THREE from 'three';
import { TAU, clamp, disposeGeometry, mix, rng, styleOf, tint } from './geometry.js';

const DEFAULT_PALETTE = {
  sky: '#112b34', fog: '#46696e', stone: '#536c64', shadow: '#304942',
  land: '#728b67', grass: '#a7bb77', crystal: '#b3ed86', amber: '#e7ae6d',
};

export function paletteFor(source = {}) {
  source ??= {};
  const sharedSky = source.sky ?? source.background ?? DEFAULT_PALETTE.sky;
  const sharedAccent = source.accent ?? source.portal ?? '#92dad0';
  return {
    sky: mix('#0b2630', sharedSky, .10),
    fog: mix('#3c6c70', source.fog ?? source.haze ?? DEFAULT_PALETTE.fog, .24),
    stone: mix(DEFAULT_PALETTE.stone, source.stone ?? source.rock ?? DEFAULT_PALETTE.stone, .40),
    shadow: mix(DEFAULT_PALETTE.shadow, source.shadow ?? source.darkRock ?? DEFAULT_PALETTE.shadow, .46),
    land: mix(DEFAULT_PALETTE.land, source.land ?? source.top ?? source.ground ?? source.moss ?? source.grass ?? DEFAULT_PALETTE.land, .50),
    grass: mix(DEFAULT_PALETTE.grass, source.blade ?? source.foliage ?? source.grass ?? DEFAULT_PALETTE.grass, .34),
    crystal: source.crystal ?? DEFAULT_PALETTE.crystal,
    portal: mix('#91ecd3', sharedAccent, .26),
    amber: source.amber ?? source.trim ?? DEFAULT_PALETTE.amber,
  };
}

const CHAMFER = [[.5, -.35], [.5, -.08], [.5, .29], [.36, .5], [.02, .5], [-.34, .5], [-.5, .35], [-.5, .01], [-.5, -.32], [-.37, -.5], [-.01, -.5], [.34, -.5]];
const SEA_LEVEL = -.85;

// The keep and each section of its seawall meet at full box corners.
function seawall(paint, palette, [w, h, d], random) {
  const points = [[.5, -.5], [.5, -.16], [.5, .18], [.5, .5], [.19, .5], [-.17, .5], [-.5, .5], [-.5, .13], [-.5, -.2], [-.5, -.5], [-.13, -.5], [.2, -.5]];
  const top = h * .5;
  const rim = top - Math.min(.18, h * .2);
  const cap = mix(palette.land, palette.stone, .45);
  const center = [w * (random() - .5) * .28, top, d * (random() - .5) * .28];
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i];
    const [u, v] = points[(i + 1) % points.length];
    const a = [x * w, top, z * d], b = [u * w, top, v * d];
    const c = [x * w, rim, z * d], e = [u * w, rim, v * d];
    paint.triangle(tint(palette.land, .89 + random() * .24), center, b, a);
    paint.quad(tint(cap, .93 + random() * .25), c, a, b, e);
    paint.quad(tint(palette.stone, .72 + random() * .36), [a[0], -top, a[2]], c, e, [b[0], -top, b[2]]);
  }
  paint.quad(palette.shadow, [w / 2, -top, -d / 2], [w / 2, -top, d / 2], [-w / 2, -top, d / 2], [-w / 2, -top, -d / 2]);
  return { points, skirt: 0 };
}

function islandRings(paint, palette, size, random, { radial = false, distant = false, shelf = true } = {}) {
  const [w, h, d] = size;
  const short = Math.min(w, d);
  const top = h / 2;
  const skirt = shelf ? Math.max(h * .35, short * .39) : 0;
  const points = radial ? CHAMFER.map((_, i) => [Math.cos(i * TAU / 12) * .5, Math.sin(i * TAU / 12) * .5]) : CHAMFER;
  const tooth = points.map(() => random() - .5);
  const offsets = points.map(() => random() - .5);
  const layers = [
    // The summit follows the collider; the hanging mineral shelves only extend below it.
    [top, 1, 0, 0, 0, palette.land],
    [top - Math.min(short * .043, h * .17), 1, 0, 0, .018, mix(palette.land, palette.stone, .58)],
    [top - h * .46, .93, -.018, .02, .085, palette.stone],
    [-top + h * .10, .79, .014, .045, .14, mix(palette.stone, palette.shadow, .28)],
  ];
  if (shelf) {
    layers.push([-top - skirt * .16, .66, .012, .023, .21, mix(palette.stone, palette.shadow, .70)]);
    layers.push([-top - skirt * .50, .42, .07, -.035, .25, palette.shadow]);
    layers.push([-top - skirt * .80, .24, .047, -.09, .22, tint(palette.shadow, .70)]);
    layers.push([-top - skirt, .074, .071, -.095, .14, tint(palette.shadow, .58)]);
  } else {
    layers.push([-top, .85, 0, 0, 0, palette.shadow]);
  }
  const bands = layers.map(([y, radius, dx, dz, jagged], level) => points.map(([x, z], i) => [
    (x * radius + dx + tooth[i] * jagged * .24) * w,
    y + (tooth[i] + Math.sin(i * .97 + level * .84) * .31) * (h + skirt * .75) * jagged,
    (z * radius + dz + offsets[i] * jagged * .22) * d,
  ]));
  const surface = distant ? 'distant' : 'solid';
  const inner = points.map(([x, z]) => [x * w * (.34 + random() * .39), top, z * d * (.32 + random() * .38)]);
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    paint.triangle(tint(palette.land, .85 + random() * .19), [w * .07, top, -d * .08], inner[j], inner[i], surface);
    paint.triangle(tint(palette.land, .92 + random() * .27), inner[i], bands[0][j], bands[0][i], surface);
    paint.triangle(tint(palette.land, .86 + random() * .31), inner[i], inner[j], bands[0][j], surface);
    for (let k = 0; k < bands.length - 1; k++) {
      const upper = bands[k];
      const lower = bands[k + 1];
      paint.triangle(tint(layers[k][5], .78 + random() * .40), lower[i], upper[i], upper[j], surface);
      paint.triangle(tint(layers[k][5], .90 + random() * .48), lower[i], upper[j], lower[j], surface);
    }
    const foot = bands.at(-1);
    paint.triangle(tint(palette.shadow, .61), [0, foot[i][1], 0], foot[i], foot[j], surface);
  }
  return { points, top, skirt };
}

function rockGarden(paint, palette, at, scale, random, crystals = false) {
  const [x, y, z] = at;
  for (let i = 0; i < 4; i++) {
    const s = (.22 + random() * .63) * scale;
    paint.part('ico', i % 2 ? palette.stone : mix(palette.land, palette.shadow, .46), [x + (random() - .5) * scale * 1.7, y + s * .08, z + (random() - .5) * scale * 1.7], [s * 1.5, s * .61, s * .85], [0, random() * TAU, .16], 'solid', .13);
  }
  if (crystals) {
    for (let i = 0; i < 3; i++) {
      const a = random() * TAU;
      const s = (.31 + random() * .44) * scale;
      paint.part('crystal', mix(palette.crystal, palette.stone, random() * .52), [x + Math.cos(a) * scale * .38, y + s * .39, z + Math.sin(a) * scale * .38], [s * .29, s * 1.07, s * .38], [Math.sin(a) * .47, a, Math.cos(a) * .46], 'solid', .24);
    }
  }
}

function meadow(paint, palette, at, space, random) {
  const [x, y, z] = at;
  const count = 6 + Math.floor(random() * 9);
  const low = mix(palette.land, palette.shadow, .26);
  for (let i = 0; i < count; i++) {
    const az = random() * TAU;
    const ax = Math.cos(az), azz = Math.sin(az);
    const bx = x + (random() - .5) * space;
    const bz = z + (random() - .5) * space;
    const h = (.16 + random() * .58) * space;
    const w = (.026 + random() * .050) * space;
    const footA = [bx - ax * w, y, bz - azz * w];
    const footB = [bx + ax * w, y, bz + azz * w];
    const mid = [bx - azz * h * .16, y + h * .57, bz + ax * h * .16];
    const tip = [bx - azz * h * .40, y + h, bz + ax * h * .40];
    const leaf = tint(palette.grass, .63 + random() * .49);
    paint.triangle([low, low, leaf], footA, footB, mid, 'cloth');
    paint.triangle([low, leaf, palette.grass], footA, mid, tip, 'cloth');
  }
}

function ancientDeck(paint, palette, w, d, top, random, rail) {
  const xLong = w > d;
  const span = xLong ? w : d;
  const width = xLong ? d : w;
  const guide = (x, y, z) => xLong ? [z, y, x] : [x, y, z];
  const axis = (x, y, z) => xLong ? [z, y, x] : [x, y, z];
  const tiles = clamp(Math.ceil(span / 1.8), 2, 34);
  for (let i = 0; i < tiles; i++) {
    const z = (i + .5) * span / tiles - span * .5;
    for (const side of [-1, 1]) {
      paint.part('slab', tint(palette.stone, .9 + random() * .35), guide(width * .22 * side, top + .022, z), axis(width * .427, .051, (span / tiles) * .96));
    }
  }
  for (const side of [-1, 1]) {
    paint.part('box', mix(palette.amber, palette.land, .60), guide(width * .415 * side, top + .061, 0), axis(.045, .033, span * .91));
    if (!rail) continue;
    const count = clamp(Math.floor(span / 3), 2, 15);
    const postH = clamp(width * .22, .45, .84);
    for (let i = 0; i < count; i++) {
      if (i === count - 2 && side === 1 && count > 5) continue;
      const z = (i / (count - 1) - .5) * span * .87;
      const x = width * .452 * side;
      paint.part('bevel', palette.shadow, guide(x, top + postH * .38, z), axis(.26, postH * .76, .30));
      paint.part('bevel', palette.stone, guide(x, top + postH * .78, z), axis(.33, .16, .33));
      paint.part('oct', palette.crystal, guide(x, top + postH * .92, z), [ .116, .16, .116 ]);
      if (i + 1 < count && (i + 1 !== count - 2 || side < 0 || count <= 5)) {
        const next = ((i + 1) / (count - 1) - .5) * span * .87;
        paint.rod(mix(palette.stone, palette.amber, .46), guide(x, top + postH * .55, z), guide(x, top + postH * .55, next), .071);
      }
    }
  }
}

function compass(paint, palette, short, top, random) {
  const r = short * .425;
  const brass = mix(palette.amber, palette.stone, .32);
  const stone = mix(palette.stone, '#2a494a', .42);
  const position = (a, radius, lift) => [Math.cos(a) * radius * r, top + lift, Math.sin(a) * radius * r];
  for (let i = 0; i < 24; i++) {
    const a = i * TAU / 24, b = a + .23;
    const dark = i % 4 === 0 ? brass : tint(stone, .87 + random() * .35);
    paint.rod(dark, position(a, 1, .074), position(b, 1, .074), .074);
    paint.rod(brass, position(a, .904, .071), position(b, .904, .071), .033);
    if (i % 3 !== 0) continue;
    const angle = a + .117;
    paint.quad(stone, position(angle, .84, .070), position(angle - .071, .66, .070), position(angle, .21, .070), position(angle + .071, .66, .070));
    paint.part('oct', brass, position(angle, .698, .084), [r * .146, .058, r * .062], [0, -angle, 0]);
    paint.part('oct', palette.crystal, position(angle, .95, .085), [r * .066, .040, r * .032], [0, -angle, 0], 'glow');
  }
  paint.part('hex', stone, [0, top + .073, 0], [r * .37, .046, r * .37]);
  paint.part('hex', brass, [0, top + .092, 0], [r * .28, .037, r * .28]);
  paint.part('oct', palette.crystal, [0, top + .11, 0], [r * .176, .047, r * .154], [0, .34, 0], 'glow');
}

export function buildTerrain(foundry, entity, size, palette) {
  const paint = foundry.paint();
  const random = rng(entity.id);
  const style = styleOf(entity);
  const [w, h, d] = size;
  const short = Math.min(w, d);
  const bridge = /bridge|causeway|walkway|catwalk/i.test(style) || (!/island|ledge/i.test(style) && Math.max(w, d) / short > 3.5 && h < 2);
  const temple = /altar|temple|court|plaza|stair|ramp|ring|dais/i.test(style);
  const radial = /cylinder|ball|sphere/i.test(entity.shape);
  const quay = /^island:/.test(entity.id) && (entity.style === 'island' || entity.style === 'shore');
  const top = h * .5;
  if (!quay && (bridge || /ramp|stairs/i.test(style) || short < 2.25)) {
    paint.part('slab', palette.shadow, [0, -h * .06, 0], [w, h * .86, d], [0, 0, 0], 'solid', .21);
    paint.part('slab', palette.stone, [0, h * .36, 0], [w, h * .28, d], [0, 0, 0], 'solid', .12);
    if (bridge && short > 1.4) ancientDeck(paint, palette, w, d, top, random, !/narrow|broken/i.test(style));
    else if (/ramp|stairs/i.test(style)) {
      const count = clamp(Math.ceil(d / .90), 3, 18);
      for (let i = 0; i < count; i++) {
        const z = ((i + .5) / count - .5) * d;
        paint.part('slab', tint(palette.stone, .97 + random() * .28), [0, top + .010, z], [w * .86, .048, d / count * .92], [0, (random() - .5) * .031, 0], 'solid', .13);
      }
      for (const side of [-1, 1]) {
        const x = w * side * .396;
        paint.rod(mix(palette.stone, palette.amber, .52), [x, top + .035, -d * .378], [x, top + .035, d * .378], .038);
      }
    }
    return paint.into();
  }
  const summit = temple ? { ...palette, land: mix(palette.stone, palette.land, .29) } : palette;
  const { points, skirt } = quay ? seawall(paint, summit, size, random) : islandRings(paint, summit, size, random, { radial, shelf: h > .34 });
  if ((temple || /platform/i.test(style)) && !/dais/.test(style)) {
    const stride = clamp(short * .13, .85, 3);
    const strip = Math.min(8, Math.floor(d / stride));
    const rows = Math.min(6, Math.floor(w * .67 / stride));
    for (let i = 0; i < strip; i++) {
      for (let j = 0; j < rows; j++) {
        if (random() < .22) continue;
        const x = (j - (rows - 1) / 2) * stride;
        const z = (i - (strip - 1) / 2) * stride;
        if (radial && Math.hypot(Math.abs(x) + stride * .45, Math.abs(z) + stride * .45) > short * .49) continue;
        paint.part('slab', tint(palette.stone, .95 + random() * .45), [x, top + .027, z], [stride * .94, .057, stride * .94], [0, (random() - .5) * .034, 0]);
      }
    }
  }
  if (/dais|hub|nave|summit cap|base camp|chancel|undertemple/i.test(style) && short > 4) {
    compass(paint, palette, short * (short > 10 ? .55 : 1), top, random);
  }
  // Exposed mineral fins on the lower cliffs echo the Titan's crown.
  if (skirt > .6 && short > 4.5) {
    for (let i = 0; i < 3 + Math.floor(random() * 4); i++) {
      const index = Math.floor(random() * points.length);
      const [x, z] = points[index];
      const scale = (.12 + random() * .26) * short;
      paint.part('crystal', mix(palette.shadow, palette.land, .17 + random() * .24), [x * w * .69, -top - skirt * .36, z * d * .76], [scale * .24, scale * 1.4, scale * .28], [z * 1.12, random() * TAU, -x * .94], 'solid', .27);
    }
  }
  const root = paint.into();
  if (short >= 3.5) {
    const plants = foundry.paint();
    const n = clamp(Math.round((w + d) * 1.26), 9, 72);
    const grassSize = clamp(short * .067, .45, .98);
    for (let i = 0; i < n; i++) {
      const index = Math.floor(random() * points.length);
      const next = (index + 1) % points.length;
      const along = random();
      const inset = (.73 + random() * .22);
      const x = (points[index][0] * along + points[next][0] * (1 - along)) * w * inset;
      const z = (points[index][1] * along + points[next][1] * (1 - along)) * d * inset;
      if (i % 8 === 0 && !temple) rockGarden(plants, palette, [x, top, z], grassSize * 1.1, random, i % 16 === 0);
      else {
        meadow(plants, palette, [x, top + .009, z], grassSize * (.74 + random() * .53), random);
        if (i % 5 === 0) {
          const s = grassSize * (.60 + random() * .5);
          const sprig = [x + .126 * s, top + .57 * s, z + .061 * s];
          plants.rod(mix(palette.land, palette.grass, .45), [x, top, z], sprig, s * .025);
          plants.part('oct', i % 10 ? '#ecd090' : '#d8e4a3', sprig, [.16 * s, .11 * s, .16 * s], [0, random() * TAU, .37], 'solid', .18);
        }
      }
    }
    const cover = plants.into(undefined, { shadow: false });
    cover.name = 'lush';
    root.add(cover);
  }
  return root;
}

function tree(paint, palette, random, willow) {
  const bark = mix(palette.shadow, palette.amber, .21);
  const buds = mix(palette.grass, palette.crystal, .21);
  const stem = [[-.07, -.48, 0], [-.12, -.22, -.04], [-.02, .05, .013], [.11, .25, .05], [.27, .40, .085]];
  const widths = [.29, .22, .16, .091];
  stem.slice(0, -1).forEach((point, i) => paint.rod(tint(bark, 1 + i * .08), point, stem[i + 1], widths[i], 'solid', 'taper'));
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6 + random() * .25;
    paint.rod(bark, [-.08, -.32, 0], [Math.cos(a) * .42, -.48, Math.sin(a) * .40], .13, 'solid', 'taper');
  }
  for (let i = 0; i < 9; i++) {
    const a = i * 2.399 + .20;
    const reach = .51 + random() * .53;
    const x = Math.cos(a) * reach + .09;
    const z = Math.sin(a) * reach * .77 + .05;
    const y = .18 + random() * .24;
    const twig = [x * .73 + .04, y - .08, z * .84];
    paint.rod(bark, stem[i % 3 + 1], twig, .083, 'solid', 'taper');
    paint.rod(palette.shadow, twig, [x, y, z], .047, 'solid', 'taper');
    paint.part('ico2', mix(palette.land, buds, .19 + random() * .56), [x, y, z], [reach * 1.32, .23 + random() * .15, reach * 1.11], [.13, random() * TAU, (random() - .5) * .21], 'solid', .30);
    paint.part('ico', tint(buds, .87 + random() * .39), [x + .12, y + .093, z + .033], [reach * .54, .14, reach * .51], [.14, a, .16], 'solid', .20);
    if (willow || i % 3 === 1) {
      const strand = [x + .123, y - .22, z - .09];
      paint.rod(tint(palette.land, .78), [x, y - .049, z], strand, .022);
      paint.part('oct', palette.grass, strand, [.11, .076, .081], [.27, a, -.16]);
    }
  }
}

function fir(paint, palette, random) {
  paint.rod(mix(palette.shadow, palette.amber, .22), [0, -.5, 0], [.09, .45, .064], .18, 'solid', 'taper');
  for (let i = 0; i < 5; i++) {
    const s = 1 - i * .158;
    const hue = mix(palette.shadow, palette.grass, .30 + i * .085);
    paint.part('cone', hue, [i * .018, -.20 + i * .14, i * .013], [1.32 * s, .37 - i * .007, 1.23 * s], [.06, i * 1.47, -.12], 'solid', .19);
    paint.part('ico', tint(hue, 1.15), [random() * .33, -.20 + i * .14, -.12], [.67 * s, .10, .43 * s], [0, .7 * i, .18], 'solid', .22);
  }
}

function pillar(paint, palette, at, dimensions, ruined = false) {
  const [x, y, z] = at;
  const [w, h, d] = dimensions;
  const step = palette.shadow;
  const brass = mix(palette.stone, palette.amber, .47);
  const part = (shape, hue, dy, sx, sy, sz, spin = 0) => paint.part(shape, hue, [x, y + h * dy, z], [w * sx, h * sy, d * sz], [0, spin, 0], 'solid', .17);
  part('slab', step, -.446, 1, .108, 1);
  part('slab', palette.stone, -.366, .90, .06, .90);
  part('hex', brass, -.309, .82, .048, .82, Math.PI / 6);
  part('hex', palette.stone, -.04, .73, .50, .73, Math.PI / 6);
  part('hex', mix(palette.stone, palette.land, .46), .232, .72, .038, .72, Math.PI / 6);
  part('hex', palette.stone, .283, .76, .065, .76, Math.PI / 6);
  if (!ruined) {
    part('bevel', palette.stone, .364, .94, .101, .94);
    part('slab', brass, .444, .98, .060, .98);
    part('slab', tint(palette.stone, 1.21), .483, .96, .034, .96);
  } else {
    paint.part('ico', mix(palette.stone, palette.fog, .27), [x - w * .045, y + h * .357, z], [w * .76, h * .28, d * .67], [.31, .27, -.21], 'solid', .23);
  }
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6;
    const dx = Math.cos(a) * w * .345, dz = Math.sin(a) * d * .345;
    paint.rod(step, [x + dx, y - h * .287, z + dz], [x + dx, y + h * .186, z + dz], .029 * w);
  }
  paint.part('oct', palette.crystal, [x, y + h * .114, z - d * .365], [.17 * w, .14 * h, .10 * d], [0, 0, 0], 'glow');
}

function temple(paint, palette, random, ruined) {
  paint.part('slab', palette.shadow, [0, -.457, 0], [1, .086, 1]);
  paint.part('slab', palette.stone, [0, -.387, 0], [.91, .060, .89]);
  paint.part('slab', tint(palette.stone, 1.32), [0, -.333, 0], [.86, .046, .84]);
  for (const x of [-.38, .38]) {
    for (const z of [-.27, .27]) {
      pillar(paint, palette, [x, .002 - (ruined && x > 0 ? .119 : 0), z], [.192, ruined && x > 0 ? .416 : .665, .20], ruined && x > 0);
    }
  }
  paint.part('bevel', palette.shadow, [0, .353, 0], [.97, .084, .79]);
  paint.part('slab', palette.stone, [0, .412, 0], [.94, .054, .73]);
  paint.part('bevel', mix(palette.stone, palette.amber, .28), [0, .475, 0], [.66, .052, .56]);
  for (let i = 0; i < 9; i++) {
    const x = (i - 4) * .09;
    paint.part('oct', i === 4 ? palette.crystal : palette.amber, [x, .348, -.401], [.036, .06, .020], [0, 0, .25], i === 4 ? 'glow' : 'solid');
  }
  const gem = mix(palette.crystal, palette.grass, .26);
  paint.part('hex', palette.shadow, [0, -.243, 0], [.32, .184, .36], [0, .3, 0]);
  paint.part('crystal', gem, [0, -.042, 0], [.155, .318, .163], [.13, random() * TAU, -.15], 'solid', .27);
}

function ashlar(paint, palette, variant, random) {
  const stone = palette.stone;
  const brass = mix(palette.stone, palette.amber, .31);
  if (variant === 'arch-pier') return pillar(paint, palette, [0, 0, 0], [1, 1, 1]);
  const lintel = variant === 'lintel';
  paint.part('slab', palette.shadow, [0, -.018, 0], [1, .96, .96], [0, 0, 0], 'solid', .15);
  for (const side of [-1, 1]) {
    const rows = lintel ? 2 : 4;
    const bricks = lintel ? 8 : 5;
    for (let row = 0; row < rows; row++) {
      const y = -.41 + .82 * (row + .5) / rows;
      for (let i = 0; i < bricks; i++) {
        const x = -.482 + .964 * (i + .5) / bricks + (row % 2 - .5) * .13 / bricks;
        paint.part('slab', tint(stone, .86 + random() * .41), [x, y, .471 * side], [.929 / bricks, (.83 / rows) * .936, .060 + random() * .043], [(random() - .5) * .08, 0, 0], 'solid', .09);
      }
    }
    if (lintel) {
      paint.part('bevel', brass, [0, .072, side * .516], [.15, .82, .107]);
      paint.part('oct', palette.crystal, [0, .068, side * .577], [.048, .30, .036], [0, 0, 0], 'glow');
    }
  }
  paint.part('slab', tint(brass, 1.12), [0, .462, 0], [1, .075, 1.02]);
  paint.part('slab', stone, [0, -.456, 0], [1, .077, 1.02]);
}

export function buildProp(foundry, entity, palette) {
  const random = rng(entity.id);
  const paint = foundry.paint();
  const style = styleOf(entity);
  const variant = entity.meta?.variant;
  if (/tree|willow|root|wood|oak|pine|cedar|fern/i.test(style)) {
    if (/fir|pine/i.test(variant ?? style)) fir(paint, palette, random);
    else tree(paint, palette, random, /willow|fern/i.test(variant ?? style));
  } else if (entity.style === 'wall' || variant === 'arch-pier' || variant === 'lintel') {
    ashlar(paint, palette, variant, random);
  } else if (/temple|shrine|arch|sanctuary/i.test(style)) {
    temple(paint, palette, random, /ruin|fallen|broken/i.test(style));
  } else if (/column|pillar|statue|obelisk|monolith|tower/i.test(style)) {
    pillar(paint, palette, [0, 0, 0], [1, 1, 1], /ruin|fallen|broken/i.test(style));
  } else if (/crate|chest|box|barrel|cache/i.test(style)) {
    paint.part('bevel', mix(palette.shadow, palette.amber, .23), [0, 0, 0], [.93, .91, .91], [0, 0, 0], 'solid', .19);
    for (const x of [-.42, .42]) {
      paint.part('slab', mix(palette.stone, palette.amber, .62), [x, 0, 0], [.139, .98, .99]);
      for (const y of [-.38, .38]) paint.part('hex', palette.amber, [x, y, -.504], [.072, .032, .072], [Math.PI / 2, 0, 0]);
    }
    paint.part('oct', palette.crystal, [0, .11, -.482], [.16, .26, .094], [0, 0, 0], 'glow');
  } else if (/crystal|spire|shard|geode/i.test(style)) {
    paint.part('ico', palette.shadow, [0, -.26, 0], [1.01, .46, .90], [0, .3, .22], 'solid', .36);
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5;
      const s = i === 0 ? 1 : .48 + random() * .28;
      paint.part('crystal', tint(palette.crystal, .59 + random() * .66), [Math.cos(a) * .23, -.25 + s * .28, Math.sin(a) * .26], [.36 * s, .93 * s, .32 * s], [Math.sin(a) * .37, a, Math.cos(a) * .44], 'solid', .30);
    }
  } else if (/hanging-rock|underside/i.test(style)) {
    const strata = { ...palette, land: palette.shadow, stone: mix(palette.stone, palette.shadow, .58), shadow: tint(palette.shadow, .76) };
    islandRings(paint, strata, [1, .66, 1], random, { radial: true });
  } else if (/earth|island|floating|soil|isle/i.test(style)) {
    islandRings(paint, palette, [1, 1, 1], random, { radial: true });
  } else {
    paint.part('ico2', palette.stone, [0, -.011, 0], [.96, .96, .96], [.12, random() * TAU, .19], 'solid', .29);
    paint.part('ico', mix(palette.stone, palette.land, .70), [.16, .234, -.116], [.65, .51, .65], [.26, random() * TAU, .29], 'solid', .22);
    paint.part('crystal', palette.shadow, [-.26, -.104, -.11], [.44, .68, .40], [.21, random() * TAU, -.27], 'solid', .18);
  }
  return paint.into(undefined, { shadow: entity.kind !== 'scenery' });
}

const skyVertex = `
varying vec3 ray;
void main() {
  ray = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const skyFragment = `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uNadir;
varying vec3 ray;
void main() {
  vec3 d = normalize(ray);
  float upper = smoothstep(-0.11, 0.69, d.y);
  float lower = smoothstep(0.04, 0.96, -d.y);
  vec3 result = mix(mix(uHorizon, uZenith, upper), uNadir, lower);
  vec3 sunDirection = normalize(vec3(0.64, 0.57, -0.55));
  float sun = max(dot(sunDirection, d), 0.0);
  float bloom = pow(sun, 24.0) * 0.077 + pow(sun, 126.0) * 0.106;
  float disk = smoothstep(0.9992, 0.99956, sun) * 0.65;
  float arc = exp(-abs(d.y - 0.12 + sin(d.x * 4.0 + d.z * 3.1) * 0.11) * 12.0) * 0.029;
  float belt = d.y - .39 + .09 * sin(d.x * 5.7 - d.z * 3.2) + d.z * .12;
  float ribbon = .041 * exp(-abs(belt) * 29.0) + .011 * exp(-abs(belt + .026) * 67.0);
  float curtain = pow(.5 + .5 * cos(d.x * 31.0 - d.z * 17.0), 1.7) * .012 * exp(-abs(belt + .035) * 8.0);
  result += (bloom + disk) * vec3(0.61, 0.78, 0.51) + arc * vec3(0.25, 0.84, 0.89) + (ribbon + curtain) * vec3(.23, .97, .73);
  gl_FragColor = vec4(result, 1.0);
  #include <colorspace_fragment>
}`;

const starVertex = `
attribute float aScale;
attribute vec3 aTint;
varying vec3 vTint;
uniform float uPixel;
void main() {
  vTint = aTint;
  gl_PointSize = aScale * uPixel;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const starFragment = `
varying vec3 vTint;
void main() {
  vec2 p = abs(gl_PointCoord - vec2(0.5));
  float c = 1.0 - smoothstep(0.08, 0.50, length(p));
  gl_FragColor = vec4(vTint, c * 0.79);
  #include <colorspace_fragment>
}`;

const mistVertex = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const mistFragment = `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uTint;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float sway = sin(p.x * 6.0 + uTime * 0.18) * 0.21 + sin(p.x * 14.0 - uTime * 0.09) * 0.11;
  float inner = 1.0 - smoothstep(0.05, 1.0, abs(p.y + sway));
  float outer = (1.0 - smoothstep(0.12, 1.0, abs(p.x))) * (1.0 - smoothstep(0.62, 1.0, abs(p.y)));
  float ripples = 0.65 + 0.35 * sin(p.x * 13.0 + p.y * 4.0 + uTime * 0.24);
  gl_FragColor = vec4(uTint, inner * outer * ripples * 0.14);
  #include <colorspace_fragment>
}`;

const seaVertex = `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const seaFragment = `
uniform float uTime;
uniform vec3 uHorizon;
varying vec3 vWorld;
void main() {
  vec2 p = vWorld.xz;
  vec3 view = cameraPosition - vWorld;
  float range = length(view);
  view /= max(range, 0.001);
  float t = uTime;
  // Cross swells bend the shorter wind streaks. Filter them out at grazing angles.
  float swell = sin(dot(p, vec2(0.46, 0.73)) - t * 1.07);
  float crossSea = sin(dot(p, vec2(-0.91, 0.34)) + t * 0.83 + 0.6 * swell);
  float wave = sin(p.y * 3.7 + p.x * 0.65 + swell * 1.6 + crossSea - t * 1.85);
  float fine = 1.0 - smoothstep(0.08, 0.5, length(fwidth(p)));
  float ripple = sin(p.y * 10.4 - p.x * 2.2 + 2.1 * wave + crossSea + t * 2.6) * fine;
  float height = 0.32 * swell + 0.23 * crossSea + 0.29 * wave + 0.16 * ripple;

  // The two overlapping rectangles follow the twelve quays, including the four coves.
  float shore = min(length(max(abs(p) - vec2(7.0, 7.3), 0.0)),
                    length(max(abs(p) - vec2(9.8, 4.5), 0.0)));
  shore = min(shore, abs(length(p - vec2(0.0, -16.2)) - 3.0));
  float wake = length((p - vec2(0.0, 9.4)) * vec2(0.83, 1.0));
  float shelf = 1.0 - smoothstep(0.4, 5.2, shore + height * 0.6);
  float surf = sin(shore * 5.1 + t * 2.2 + wave + ripple * 0.5);
  float rings = sin(wake * 4.8 - t * 2.6 + height * 2.4);
  float foam = shelf * smoothstep(0.75, 1.12, surf + height * 0.43);
  foam += 1.0 - smoothstep(0.0, 0.28 + wave * 0.11, shore);
  foam += (1.0 - smoothstep(1.2, 4.6, wake)) * smoothstep(0.78, 1.1, rings + ripple * 0.23);

  vec3 water = mix(vec3(0.006, 0.067, 0.119), vec3(0.017, 0.32, 0.34),
                   clamp(0.29 + height * 0.36 + shelf * 0.56, 0.0, 1.0));
  water *= 0.65 + 0.35 * smoothstep(0.8, 3.2, wake);
  float fresnel = 1.0 - clamp(view.y + height * 0.16, 0.0, 1.0);
  water = mix(water, uHorizon, 0.55 * fresnel * fresnel);
  float sun = max(dot(-view.xz, vec2(0.758, -0.652)), 0.0);
  float glint = smoothstep(0.67, 0.96, ripple * 0.48 + wave * 0.34 + height * 0.4);
  water += vec3(0.95, 0.92, 0.62) * glint * (0.1 + 0.9 * pow(sun, 14.0));
  float crest = smoothstep(0.61, 0.82, height + 0.11 * ripple);
  water = mix(water, vec3(0.64, 0.96, 0.88), fine * min(0.86, foam * 0.85 + crest * 0.68));
  gl_FragColor = vec4(mix(water, uHorizon, smoothstep(24.0, 138.0, range)), 1.0);
  #include <colorspace_fragment>
}`;

function watchtower(paint, palette, w, top) {
  const tower = (shape, color, y, width, height) => paint.part(shape, color, [0, top + y * w, 0], [width * w, height * w, width * w], [0, 0, 0], 'distant', .12);
  tower('taper', palette.stone, .23, .32, .52);
  tower('hex', palette.land, .48, .33, .065);
  tower('hex', palette.shadow, .56, .18, .12);
  tower('cone', palette.stone, .69, .33, .16);
  paint.part('hex', '#ffd595', [0, top + .56 * w, 0], [.20 * w, .074 * w, .20 * w], [0, 0, 0], 'glow');
  for (const side of [-1, 1]) {
    paint.part('box', palette.stone, [side * .22 * w, top + .09 * w, 0], [.26 * w, .2 * w, .19 * w], [0, 0, 0], 'distant');
    paint.part('hex', palette.land, [side * .31 * w, top + .13 * w, 0], [.15 * w, .28 * w, .15 * w], [0, 0, 0], 'distant');
  }
}

export function buildHorizon(foundry, palette, center, radius, mapId) {
  const random = rng(`${mapId}/far-banks`);
  const coastal = mapId === 'island';
  const root = new THREE.Group();
  const dome = new THREE.Group();
  root.add(dome);
  const horizon = coastal ? mix(palette.fog, '#9ccec7', .38) : mix(palette.sky, palette.fog, .85);
  const skyMaterial = new THREE.ShaderMaterial({
    vertexShader: skyVertex, fragmentShader: skyFragment, side: THREE.BackSide,
    depthWrite: false, depthTest: false, toneMapped: false,
    uniforms: { uZenith: { value: tint(palette.sky, .72) }, uHorizon: { value: horizon }, uNadir: { value: tint(palette.sky, 1.05) } },
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(520, 40, 20), skyMaterial);
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  dome.add(sky);

  let sea;
  if (coastal) {
    sea = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.ShaderMaterial({
      vertexShader: seaVertex, fragmentShader: seaFragment, toneMapped: false,
      uniforms: { uTime: { value: 0 }, uHorizon: { value: horizon } },
    }));
    sea.name = 'sea';
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = SEA_LEVEL;
    // Reset the horizon group's negative sort order: the depthless sky must draw first.
    sea.renderOrder = 1;
    root.add(new THREE.Group().add(sea));
  }

  const starGeometry = new THREE.BufferGeometry();
  const positions = [], scales = [], colors = [];
  for (let i = 0; i < 940; i++) {
    const a = random() * TAU;
    const y = -.06 + random() * 1.06;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    positions.push(r * Math.cos(a) * 472, y * 472, r * Math.sin(a) * 472);
    scales.push(1.13 + Math.pow(random(), 6) * 2.83);
    const c = tint(i % 5 === 0 ? '#d9edbd' : '#b5dae5', (.16 + random() * .53) * clamp(y * 1.8 + .18, .12, 1));
    colors.push(c.r, c.g, c.b);
  }
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  starGeometry.setAttribute('aTint', new THREE.Float32BufferAttribute(colors, 3));
  starGeometry.setAttribute('aScale', new THREE.Float32BufferAttribute(scales, 1));
  const starMaterial = new THREE.ShaderMaterial({ vertexShader: starVertex, fragmentShader: starFragment, uniforms: { uPixel: { value: 1 } }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const stars = new THREE.Points(starGeometry, starMaterial);
  dome.add(stars);

  const silhouettes = new THREE.Group();
  silhouettes.position.copy(center);
  root.add(silhouettes);
  const layerRadius = Math.max(radius * 1.47, 50);
  const backdrop = { ...palette, land: mix(palette.stone, palette.fog, .33), stone: mix(palette.shadow, palette.fog, .42), shadow: mix(palette.sky, palette.shadow, .59) };
  for (let i = 0; i < 19; i++) {
    const a = TAU * (i / 19 + random() * .037);
    const distance = layerRadius * (1.01 + random() * .99);
    const w = layerRadius * (.106 + random() * .30);
    const h = .19 * w + random() * 3;
    const group = new THREE.Group();
    group.name = `far-${i}`;
    const level = coastal ? SEA_LEVEL + h * .13 - center.y : (random() - .48) * radius * 1.06;
    group.position.set(Math.cos(a) * distance, level, Math.sin(a) * distance);
    group.rotation.y = a;
    const paint = foundry.paint();
    islandRings(paint, backdrop, [w, h, w * (.52 + random() * .33)], random, { radial: true, distant: true, shelf: !coastal });
    const beacon = coastal && i % 4 === 0;
    if (beacon) watchtower(paint, backdrop, w, h * .5);
    else for (let j = 0; j < 2 + i % 4; j++) {
      const s = w * (.18 + random() * .26);
      const p = [(random() - .5) * w * .48, h * .53 + s * .25, (random() - .5) * w * .29];
      paint.part(i % 5 === 0 ? 'taper' : 'crystal', tint(backdrop.stone, .82 + random() * .40), p, [s * .52, s * (i % 3 === 0 ? 2.7 : 1.4), s * .58], [.10, a, random() * .33], 'distant', .18);
    }
    if (!coastal && i % 3 === 1) {
      const tall = w * .48;
      for (let k = -1; k <= 1; k++) {
        const y = h * .5 + tall * .5;
        paint.part('hex', backdrop.stone, [w * k * .20, y, 0], [w * .093, tall, w * .109], [0, .12, k * .053], 'distant', .17);
        paint.part('slab', backdrop.land, [w * k * .206, y + tall * .5, 0], [w * .147, w * .043, w * .18], [0, .11, k * .06], 'distant', .20);
      }
      paint.part('slab', backdrop.stone, [-w * .097, h * .5 + tall + w * .055, 0], [w * .467, w * .069, w * .155], [0, .1, -.027], 'distant', .20);
      paint.part('thinRing', backdrop.stone, [w * .11, h * .5 + tall + w * .19, 0], [w * .265, w * .265, w * .24], [0, .17, .23], 'distant');
    }
    if (!coastal) for (let k = 0; k < 5; k++) {
      const s = (.031 + random() * .082) * w;
      paint.part('ico', backdrop.shadow, [(random() - .5) * w * 1.39, -h * (.71 + random() * 1.96), (random() - .5) * w * .81], [s, s * 1.42, s * .71], [.36, a, -.21], 'distant', .28);
    }
    paint.into(group, { shadow: false, receive: false });
    silhouettes.add(group);
  }

  const mistMaterial = new THREE.ShaderMaterial({
    vertexShader: mistVertex, fragmentShader: mistFragment, transparent: true,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { uTime: { value: 0 }, uTint: { value: mix(palette.fog, '#9db8ad', .24) } },
  });
  const mistGeometry = new THREE.PlaneGeometry(1, 1);
  const wisps = new THREE.Group();
  const drift = [];
  for (let i = 0; i < 10; i++) {
    const a = i * TAU / 10 + random() * .18;
    const d = layerRadius * (.89 + random() * .67);
    const mesh = new THREE.Mesh(mistGeometry, mistMaterial);
    const baseX = center.x + Math.cos(a) * d;
    const baseZ = center.z + Math.sin(a) * d;
    const mistY = coastal ? SEA_LEVEL + random() * 1.6 : center.y - radius * (.19 + random() * .48);
    mesh.position.set(baseX, mistY, baseZ);
    mesh.rotation.y = a + Math.PI / 2;
    mesh.scale.set(layerRadius * (.82 + random() * .66), layerRadius * (.085 + random() * .083), 1);
    drift.push([mesh, baseX, baseZ, a]);
    wisps.add(mesh);
  }
  root.add(wisps);

  return {
    root,
    update(time, eye, quality, pixel) {
      dome.position.copy(eye);
      if (sea) sea.material.uniforms.uTime.value = time;
      starGeometry.setDrawRange(0, quality === 0 ? 320 : quality === 1 ? 590 : 940);
      starMaterial.uniforms.uPixel.value = pixel;
      wisps.visible = quality > 0;
      for (let i = 0; i < silhouettes.children.length; i++) silhouettes.children[i].visible = quality !== 0 || i % 3 !== 1;
      mistMaterial.uniforms.uTime.value = time;
      if (wisps.visible) for (const [mesh, x, z, a] of drift) {
        mesh.position.x = x + Math.sin(time * .047 + a) * 4.1;
        mesh.position.z = z + Math.cos(time * .039 + a) * 4.1;
      }
    },
    dispose() {
      root.removeFromParent();
      disposeGeometry(root);
      sea?.material.dispose();
      skyMaterial.dispose(); starMaterial.dispose(); mistMaterial.dispose();
    },
  };
}
