import * as THREE from 'three';
import { MAPS } from '../shared/maps.js';
import {
  Foundry, TAU, clamp, color, joint, makeMaterials, mix,
  number, readXYZ, rng, styleOf, tint,
} from './models/geometry.js';
import { buildHorizon, buildProp, buildTerrain, paletteFor } from './models/environment.js';
import { buildDevice } from './models/engineer.js';
import { buildTrap } from './models/traps.js';
import { buildHazard } from './models/hazards.js';
import { giantColors, decoratePlate, buildTorso } from './models/giants.js';

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, -1);
const UNIT = new THREE.Vector3(1, 1, 1);
const QUALITY = {
  low: { pixelRatio: 1, shadow: false, shadowSize: 512, fog: .016, horizon: 0 },
  medium: { pixelRatio: 1.35, shadow: true, shadowSize: 1024, fog: .012, horizon: 1 },
  high: { pixelRatio: 1.8, shadow: true, shadowSize: 2048, fog: .009, horizon: 2 },
};

const DEFAULT_PALETTE = paletteFor();
const V = new THREE.Vector3();
const W = new THREE.Vector3();
const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const Z = new THREE.Vector3();
const Q = new THREE.Quaternion();
const Q2 = new THREE.Quaternion();
const M = new THREE.Matrix4();
const E = new THREE.Euler();

function xyz(value, fallback = [0, 0, 0]) {
  const x = value?.[0] ?? value?.x;
  const y = value?.[1] ?? value?.y;
  const z = value?.[2] ?? value?.z;
  return [Number.isFinite(x) ? x : fallback[0], Number.isFinite(y) ? y : fallback[1], Number.isFinite(z) ? z : fallback[2]];
}

const SIZE_DEFAULTS = { terrain: [8, 1, 8], knight: [.88, 2.08, .88], head: [1.18, 1.03, .83], core: [.9, .9, .9], hand: [.76, .79, .96], warp: [1.84, 4.9, 1.84], projectile: [.6, .6, .6] };
function sizeOf(entity, fallback = SIZE_DEFAULTS[entity?.kind] ?? [1, 1, 1]) {
  const size = entity?.size;
  const dims = typeof size === 'number' ? [size, size, size] : size ? xyz(size, fallback) : Number.isFinite(entity?.radius) ? [entity.radius * 2, entity.radius * 2, entity.radius * 2] : fallback;
  return dims.map(value => Math.max(.025, value));
}

function setQuaternion(target, value) {
  const q = value;
  if (q) target.set(number(q[0] ?? q.x), number(q[1] ?? q.y), number(q[2] ?? q.z), number(q[3] ?? q.w, 1)).normalize();
  else target.identity();
  return target;
}

function euler(target, x = 0, y = 0, z = 0) {
  target.set(x, y, z, 'XYZ');
  return target;
}

function mapData(snapshot, mapId) {
  const source = snapshot?.mapData ?? snapshot?.mapInfo ?? (typeof snapshot?.map === 'object' ? snapshot.map : null);
  const shared = MAPS?.[mapId] ?? {};
  return { ...shared, ...source, palette: { ...shared.palette, ...source?.palette, ...snapshot?.palette } };
}

function addMesh(root, geometry, material, { rotation, ownedMaterial = false, ...options } = {}) {
  const mesh = new THREE.Mesh(geometry, material);
  Object.assign(mesh, options);
  if (rotation) mesh.rotation.copy(rotation);
  if (ownedMaterial) mesh.userData.ownedMaterial = true;
  root.add(mesh);
  return mesh;
}

function glowMaterial(value, opacity = 1, options = {}) {
  const material = new THREE.MeshBasicMaterial({ color: value, transparent: opacity < 1, opacity, toneMapped: false, ...options });
  material.userData.sceneOwned = true;
  return material;
}

function addCracks(foundry, root, size, palette, random = rng(root.name || 'fracture'), offset = .507) {
  const [w, h, d] = size;
  const crackRoot = joint(root, 'cracks');
  const stages = [];
  for (let stage = 1; stage <= 4; stage++) {
    const paint = foundry.paint();
    const rays = stage % 2 + 1;
    const width = Math.min(w, h) * (.016 + stage * .008);
    for (let ray = 0; ray < rays; ray++) {
      const angle = (stage + ray * 3.5) * 1.8 + random() * .9;
      let x = (random() - .5) * w * .42;
      let y = (random() - .5) * h * .37;
      const z = -d * offset;
      for (let segment = 0; segment < 3 + stage % 2; segment++) {
        const kink = angle + (random() - .5) * 2.25;
        const nx = clamp(x + Math.cos(kink) * w * (.079 + random() * .085), -w * .46, w * .46);
        const ny = clamp(y + Math.sin(kink) * h * (.090 + random() * .080), -h * .43, h * .43);
        paint.rod('#182d29', [x, y, z], [nx, ny, z], width);
        if (stage + segment > 2) paint.rod(mix(palette.crystal, '#fbffdc', stage * .11), [x, y, z - width * .40], [nx, ny, z - width * .40], width * .31, 'glow');
        if (segment === 1 && stage > 1) {
          paint.rod('#203c31', [x, y, z], [clamp(x - Math.sin(kink) * w * .14, -w * .47, w * .47), clamp(y + Math.cos(kink) * h * .16, -h * .44, h * .44), z], width * .49);
        }
        x = nx; y = ny;
      }
    }
    const engraving = paint.into(undefined, { shadow: false });
    engraving.visible = false;
    crackRoot.add(engraving);
    stages.push(engraving);
  }
  crackRoot.userData.setStage = stage => stages.forEach((part, index) => { part.visible = index < stage; });
  return crackRoot;
}

function addFragments(foundry, root, size, palette, random = rng(`${root.name}/fragments`)) {
  const [w, h, d] = size;
  const stages = [];
  for (let stage = 2; stage <= 4; stage++) {
    const fragmentRoot = new THREE.Group();
    fragmentRoot.name = `fragment-stage-${stage}`;
    const paint = foundry.paint();
    const count = stage === 4 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const side = random() < .5 ? -1 : 1;
      const s = Math.min(w, h) * (.10 + random() * .13);
      paint.part('crystal', mix(palette.crystal, palette.shadow, .24 + random() * .40), [side * w * (.35 + random() * .14), (random() - .44) * h * .85, -d * (.56 + random() * .08)], [s * .54, s * (1.25 + random() * .9), s * .47], [random() * .8, random() * TAU, random() * .8], 'solid', .35);
    }
    paint.into(fragmentRoot);
    fragmentRoot.visible = false;
    root.add(fragmentRoot);
    stages.push(fragmentRoot);
  }
  return (stage, time) => stages.forEach((fragment, index) => {
    fragment.visible = stage > index + 1;
    if (fragment.visible) fragment.position.z = Math.sin(time * 2.1 + index * 1.5) * d * .032 - index * d * .054;
  });
}

function stageFrom(entity) {
  if (!entity) return 0;
  const stage = entity.meta?.damageStage ?? entity.meta?.stage ?? entity.meta?.damage;
  if (Number.isFinite(stage)) return clamp(Math.round(stage), 0, 4);
  if (Number.isFinite(entity.hp) && Number.isFinite(entity.maxHp) && entity.maxHp > 0) return clamp(Math.ceil(4 * (1 - entity.hp / entity.maxHp) - 1e-8), 0, 4);
  return 0;
}

const geode = palette => ({
  deep: '#182f2f', jade: mix('#426b54', palette.stone, .31),
  sage: mix('#819765', palette.land, .31), border: mix('#9eb986', palette.land, .39),
  alloy: '#bd985a', emerald: '#7ed576', lit: palette.crystal, hot: '#e0ffb2',
});

function buildTitanHead(foundry, e, palette) {
  const root = new THREE.Group();
  root.name = 'head';
  const [w, h, d] = sizeOf(e, [1.18, 1.03, .83]);
  const c = giantColors(e.meta.skin, geode(palette));
  const paint = foundry.paint();
  paint.part('bevel', c.deep, [0, -.08 * h, .12 * d], [w * 1.19, h * 1.06, d * 1.19], [0, 0, 0], 'solid', .21);
  paint.part('slab', c.jade, [0, h * .31, .14 * d], [w * 1.04, h * .27, d], [0, 0, 0], 'solid', .23);
  paint.part('slab', c.alloy, [0, -.42 * h, d * .09], [w * 1.11, h * .08, d * .88]);
  for (const side of [-1, 1]) {
    paint.part('ico', c.jade, [side * w * .50, -.16 * h, .04 * d], [w * .35, h * .48, d * .62], [0, side * .19, side * .28], 'solid', .29);
    paint.part('crystal', c.lit, [side * w * .18, h * .23, -d * .48], [w * .143, h * .21, d * .24], [.20, side * .35, .64 * side], 'glow');
  }
  paint.into(root);
  // Remnants of an erased solar disc float in separate orbital planes behind the shell.
  if (e.meta.skin !== 'golem') return root;
  const orrery = joint(root, 'broken-orrery', [0, .05 * h, .94 * d]);
  const gold = foundry.paint();
  for (let i = 0; i < 32; i++) {
    const a = i * TAU / 32, b = a + .14;
    const relief = (angle, radius) => [Math.cos(angle) * w * radius, Math.sin(angle) * w * radius, .041 * d * Math.cos(angle * 2)];
    if (i % 8 !== 4 && i % 8 !== 5) {
      gold.rod(i % 3 ? c.alloy : '#bbc889', relief(a, 1.17), relief(b, 1.17), w * .019, i % 3 ? 'solid' : 'glow');
      gold.rod(c.emerald, relief(a, 1.11), relief(b, 1.11), w * .009, 'glow');
    }
    if (i % 4 === 0) {
      gold.part('crystal', c.lit, relief(a, 1.24), [w * .076, w * .19, w * .066], [0, .23, a - Math.PI / 2], 'solid', .26);
      gold.part('oct', c.hot, relief(a, 1.34), [w * .036, w * .053, w * .037], [0, .23, a - Math.PI / 2], 'glow');
    }
  }
  gold.into(orrery, { shadow: false });
  root.userData.animate = (_data, time, dt, record) => {
    orrery.rotation.z += dt * (record.exposed ? .46 : .13);
    orrery.rotation.y = Math.sin(time * .62) * .16;
    orrery.position.y = Math.sin(time * 1.04) * h * .06;
  };
  return root;
}

function buildTitanHand(foundry, e, palette) {
  const root = new THREE.Group();
  const side = e.meta?.side ?? e.meta?.hand ?? (String(e.id).includes('right') ? 'right' : 'left');
  const sign = side === 'right' ? -1 : 1;
  root.name = `hand-${side}`;
  const [w, h, d] = sizeOf(e, [.76, .79, .96]);
  const c = giantColors(e.meta.skin, geode(palette));
  const palmPaint = foundry.paint();
  palmPaint.part('bevel', c.deep, [0, -.04 * h, .023 * d], [w * .91, h * .66, d * .64], [0, 0, 0], 'solid', .27);
  palmPaint.part('bevel', c.jade, [0, h * .135, .055 * d], [w, h * .37, d * .57], [0, 0, 0], 'solid', .25);
  palmPaint.part('bevel', c.sage, [0, h * .279, .026 * d], [w * .69, h * .15, d * .44], [0, .07, 0], 'solid', .23);
  palmPaint.part('slab', c.alloy, [0, .012 * h, d * .335], [w * .74, h * .58, d * .12], [0, 0, 0], 'solid', .11);
  palmPaint.part('hex', c.deep, [0, -.015 * h, d * .392], [w * .62, d * .27, h * .56], [Math.PI / 2, 0, .16], 'solid', .19);
  palmPaint.part('quadRing', c.border, [0, .01 * h, d * .477], [w * .63, h * .67, .65], [0, 0, .16]);
  palmPaint.part('oct', c.lit, [0, h * .354, .044 * d], [w * .22, h * .064, d * .23], [0, .21, 0], 'glow');
  palmPaint.part('bevel', c.jade, [0, -.294 * h, -.028 * d], [w * .69, h * .202, d * .48], [0, 0, 0], 'solid', .23);
  palmPaint.part('quadRing', c.alloy, [0, -.386 * h, -.048 * d], [w * .52, d * .36, h * .67], [Math.PI / 2, 0, .17], 'solid');
  palmPaint.part('oct', c.lit, [0, -.396 * h, -.052 * d], [w * .17, h * .060, d * .17], [0, .31, 0], 'glow');
  for (const x of [-1, 1]) {
    palmPaint.part('crystal', c.sage, [x * .34 * w, h * .24, d * .15], [w * .24, h * .44, d * .21], [.29, .44, x * -.51], 'solid', .20);
    palmPaint.part('crystal', c.emerald, [x * .328 * w, h * .29, -d * .13], [w * .15, h * .25, d * .14], [-.33, .69, x * .42], 'solid', .16);
  }
  palmPaint.into(root);
  const fingers = [];
  for (let i = 0; i < 4; i++) {
    const finger = joint(root, `finger-${i}`, [(i - 1.5) * w * .225, h * .105, -d * .219]);
    const segments = [finger];
    const fingerLength = [.30, .366, .347, .272][sign > 0 ? 3 - i : i] * d;
    for (let s = 0; s < 3; s++) {
      const length = fingerLength * [.43, .32, .25][s];
      const width = w * (.187 - s * .017);
      const paint = foundry.paint();
      paint.part('ico', c.deep, [0, 0, 0], [width * .93, h * .135, length], [0, 0, 0], 'solid', .16);
      paint.part('bevel', s === 2 ? c.sage : c.jade, [0, 0, -length * .49], [width, h * (.216 - s * .028), length * 1.12], [0, 0, 0], 'solid', .31);
      paint.part('slab', s === 0 ? c.alloy : c.border, [0, h * (.108 - s * .014), -length * .63], [width * .84, h * .038, length * .62], [0, 0, 0], 'solid', .12);
      if (s === 0) paint.part('oct', c.lit, [0, h * .132, -length * .51], [width * .38, h * .05, length * .41], [0, 0, 0], 'glow');
      paint.into(segments[s]);
      if (s < 2) segments.push(joint(segments[s], `knuckle-${i}-${s + 1}`, [0, 0, -length]));
    }
    fingers.push(segments);
  }
  const thumb = joint(root, 'thumb', [sign * w * .389, -.104 * h, -d * .02]);
  const thumbPaint = foundry.paint();
  thumbPaint.part('bevel', c.jade, [0, 0, -d * .067], [w * .26, h * .26, d * .24], [0, 0, 0], 'solid', .23);
  thumbPaint.part('slab', c.sage, [0, h * .112, -d * .11], [w * .225, h * .071, d * .15], [0, 0, 0], 'solid', .17);
  thumbPaint.into(thumb);
  const thumbTip = joint(thumb, 'thumb-tip', [0, 0, -d * .155]);
  const tipPaint = foundry.paint();
  tipPaint.part('bevel', c.sage, [0, 0, -d * .074], [w * .22, h * .21, d * .193], [0, 0, 0], 'solid', .21);
  tipPaint.part('oct', c.lit, [0, h * .092, -d * .069], [w * .111, h * .074, d * .084], [0, 0, 0], 'glow');
  tipPaint.into(thumbTip);
  const dorsal = joint(root, 'dorsal-damage', [0, .352 * h, .061 * d]);
  dorsal.rotation.x = Math.PI / 2;
  const cracks = addCracks(foundry, dorsal, [w * .75, d * .51, .013], palette, rng(`${e.id}/dorsal`));
  const fragments = addFragments(foundry, dorsal, [w * .76, d * .52, .075], palette, rng(`${e.id}/hand-fragments`));
  let grip = 0, trigger = 0;
  root.userData.animate = (data, time, dt) => {
    const meta = data.meta ?? {};
    const disabled = meta.disabled || data.hp === 0;
    const desiredGrip = disabled ? .19 : Math.max(meta.blocking ? .83 : 0, meta.held ? .83 : 0, clamp(number(meta.grip, meta.grip ? 1 : 0), 0, 1));
    grip = THREE.MathUtils.damp(grip, desiredGrip, 21, dt);
    trigger = THREE.MathUtils.damp(trigger, clamp(number(meta.trigger, meta.trigger ? 1 : 0), 0, 1), 27, dt);
    for (let i = 0; i < fingers.length; i++) {
      const [base, middle, tip] = fingers[i];
      const isIndex = (sign > 0 ? i === 3 : i === 0);
      const curl = isIndex ? Math.max(grip, trigger * .68) : grip;
      base.rotation.set(-curl * 1.31 + Math.sin(time * 2.3 + i) * .023, (1.5 - i) * (.14 - curl * .105), 0);
      middle.rotation.x = -.12 - curl * 1.07;
      tip.rotation.x = -.09 - curl * .67;
    }
    thumb.rotation.set(-.17 - .39 * grip, -sign * (.79 - grip * .62), sign * (.17 - grip * .26));
    thumbTip.rotation.y = sign * (.16 + .71 * grip);
    thumbTip.rotation.x = -.17 - .52 * grip;
    const stage = stageFrom(data);
    cracks.userData.setStage(stage);
    fragments(stage, time);
  };
  return root;
}

function buildTitanCore(foundry, e, palette) {
  const root = new THREE.Group();
  root.name = 'core';
  const [w, h, d] = sizeOf(e, [.9, .9, .9]);
  const c = geode(palette);
  if (e.meta.offshore) {
    // The core follows body yaw; the head also tilts when a VR player looks down.
    const torso = buildTorso(foundry, e.meta.skin, giantColors(e.meta.skin, c));
    const scale = w / .9;
    torso.position.set(0, .04 * scale, .39 * scale);
    torso.scale.set(scale, Math.max(1, scale), scale);
    root.add(torso);
  }
  const paint = foundry.paint();
  paint.part('ico', c.deep, [0, 0, 0], [w * .74, h * .73, d * .72], [.11, .22, -.05], 'solid', .29);
  for (let i = 0; i < 6; i++) {
    const a = (i + .5) * TAU / 6;
    paint.part('slab', i % 2 ? c.jade : c.alloy, [Math.cos(a) * w * .437, Math.sin(a) * h * .437, -d * .08], [w * .24, h * .15, d * .58], [0, 0, a + Math.PI / 2], 'solid', .24);
  }
  paint.into(root);
  const heart = joint(root, 'heart');
  const heartPaint = foundry.paint();
  heartPaint.part('crystal', c.lit, [0, 0, -d * .07], [w * .57, h * .96, d * .62], [.13, .12, -.16], 'glow', .23);
  heartPaint.part('crystal', c.hot, [0, -.08 * h, -d * .18], [w * .31, h * .67, d * .44], [.21, .13, -.18], 'glow', .16);
  heartPaint.part('thinRing', c.emerald, [0, 0, 0], [w, h, d], [.91, .32, .24], 'glow');
  heartPaint.into(heart, { shadow: false });
  const outer = joint(root, 'core-orbit');
  const orbitPaint = foundry.paint();
  orbitPaint.part('quadRing', c.alloy, [0, 0, 0], [w * 1.21, h * 1.21, d], [.19, .21, 0], 'solid');
  orbitPaint.part('thinRing', c.lit, [0, 0, 0], [w * 1.29, h * 1.29, d], [0, 0, 0], 'glow');
  orbitPaint.into(outer, { shadow: false });
  root.userData.animate = (data, time, dt, record) => {
    const exposed = Boolean(data.meta?.exposed || record.exposed);
    const stage = stageFrom(data);
    const spin = exposed ? 1.3 + stage * .44 : .49;
    heart.rotation.y += dt * spin;
    heart.rotation.z = Math.sin(time * 2.2) * .29;
    heart.scale.setScalar(1 + Math.sin(time * (4.1 + stage * 1.14)) * (exposed ? .14 : .052));
    outer.visible = exposed;
    outer.rotation.set(Math.sin(time * .83) * .51, time * .63, time * -.97);
  };
  return root;
}

function buildTitanPlate(foundry, e, palette) {
  const root = new THREE.Group();
  const segment = String(e.meta?.segment ?? e.id);
  root.name = `plate-${segment}`;
  const [width, h, depth] = sizeOf(e);
  const flank = segment.includes('temple');
  const left = segment.includes('left');
  const sign = left ? -1 : 1;
  const face = joint(root, 'plate-stone');
  if (flank) face.rotation.y = left ? Math.PI / 2 : -Math.PI / 2;
  else if (segment.includes('nape')) face.rotation.y = Math.PI;
  const w = flank ? depth : width;
  const d = flank ? width : depth;
  const dims = [w, h, d];
  const c = giantColors(e.meta.skin, geode(palette));
  const paint = foundry.paint();
  const random = rng(`${e.id}/plate`);
  paint.part('bevel', c.deep, [0, 0, .04 * d], [w * .965, h * .99, d * .94], [0, 0, 0], 'solid', .18);
  paint.part('bevel', c.jade, [0, .015 * h, -.142 * d], [w * .946, h * .96, d * .76], [0, 0, 0], 'solid', .29);
  paint.part('slab', c.sage, [0, .38 * h, -.27 * d], [w * .80, h * .206, d * .51], [0, 0, 0], 'solid', .19);
  paint.part('slab', c.border, [0, -.43 * h, -.27 * d], [w * .77, h * .068, d * .47], [0, 0, 0], 'solid', .12);
  if (e.meta.skin !== 'golem') {
    decoratePlate(paint, segment, dims, c, e.meta.skin);
  } else if (segment.includes('face-upper')) {
    const z = -d * .57;
    const a = [-sign * w * .426, -.093 * h, z];
    const b = [sign * w * .375, h * .15, z];
    const c0 = [sign * w * .418, h * .036, z - .006];
    const d0 = [-sign * w * .319, -.216 * h, z - .006];
    const quad = left ? [b, a, d0, c0] : [a, b, c0, d0];
    paint.quad(c.hot, ...quad, 'glow');
    paint.rod(c.deep, [-sign * w * .441, -.052 * h, z - .004], [sign * w * .419, h * .192, z - .004], h * .084);
    paint.rod(c.sage, [-sign * w * .325, -.276 * h, z], [sign * w * .384, -h * .025, z], h * .10);
    paint.part('bevel', c.sage, [sign * w * .361, h * .23, -d * .47], [w * .23, h * .365, d * .39], [-.20, .17 * sign, .31 * sign], 'solid', .22);
    paint.part('crystal', c.emerald, [sign * w * .390, h * .53, -.24 * d], [w * .29, h * .63, d * .65], [-.32, .4, -sign * .46], 'solid', .28);
  } else if (segment.includes('face-lower')) {
    paint.part('bevel', c.sage, [sign * w * .14, h * .11, -.37 * d], [w * .60, h * .48, d * .43], [.24, .23 * sign, .64 * sign], 'solid', .21);
    paint.rod(c.deep, [-sign * w * .438, -.22 * h, -d * .56], [sign * w * .287, -.065 * h, -d * .56], h * .069);
    paint.rod(c.emerald, [-sign * w * .40, -.258 * h, -d * .58], [sign * w * .24, -.124 * h, -d * .58], h * .034, 'glow');
    for (let i = 0; i < 3; i++) {
      paint.part('slab', c.alloy, [(i - 1) * w * .16, -h * (.335 + .028 * i * sign), -d * .54], [w * .054, h * .145, d * .17], [0, 0, sign * .18]);
    }
  } else if (segment.includes('crown')) {
    for (let i = -2; i <= 2; i++) {
      const scale = 1 - Math.abs(i) * .23;
      const point = [i * w * .209, h * .59 + d * scale * .092, -d * (.20 + scale * .10)];
      paint.part('crystal', i === 0 ? c.lit : c.emerald, point, [w * .247 * scale, d * .52 * scale, d * .217 * scale], [-.40 + i * .051, .32 + i, -i * .34], 'solid', .30);
      paint.part('ico', c.jade, [point[0], h * .453, point[2]], [w * .271 * scale, h * .56, d * .22], [0, .23 + i, 0], 'solid', .26);
    }
    paint.part('oct', c.hot, [0, .08 * h, -d * .547], [w * .15, h * .60, d * .064], [0, 0, 0], 'glow');
  } else if (segment.includes('jaw')) {
    paint.part('bevel', c.sage, [0, -.028 * h, -.42 * d], [w * .64, h * 1.23, d * .28], [0, 0, 0], 'solid', .22);
    paint.part('bevel', c.sage, [0, -.49 * h, -.065 * d], [w * .85, h * .64, d * .58], [0, 0, 0], 'solid', .19);
    for (const sign of [-1, 1]) {
      const lower = [sign * w * .40, -.55 * h, -.36 * d];
      const chin = [sign * w * .075, -.86 * h, -.16 * d];
      paint.rod(c.emerald, lower, chin, w * .019, 'glow');
      paint.part('crystal', c.jade, [sign * w * .273, -.39 * h, -.225 * d], [w * .32, h * 1.51, d * .28], [.34, sign * .27, sign * .35], 'solid', .21);
      paint.part('crystal', c.lit, [sign * w * .293, -.73 * h, -.27 * d], [w * .088, h * 1.10, d * .071], [.47, sign * .12, sign * .35], 'glow', .09);
    }
    paint.part('oct', c.lit, [0, -.844 * h, -.09 * d], [w * .144, h * .51, d * .216], [0, .07, 0], 'glow');
    for (let i = -2; i <= 2; i++) paint.part('oct', i === 0 ? c.lit : c.alloy, [i * w * .101, -.01 * h, -d * .564], [w * .071, h * .575, d * .041], [0, 0, 0], i === 0 ? 'glow' : 'solid');
  } else {
    paint.part('quadRing', c.alloy, [0, 0, -d * .54], [w * .53, h * .57, .59], [0, 0, Math.PI / 4], 'solid');
    paint.part('crystal', c.emerald, [0, .015 * h, -d * .572], [w * .17, h * .35, d * .31], [.01, .37, .29], 'glow', .24);
    for (const x of [-1, 1]) paint.rod(c.sage, [x * w * .352, h * .31, -d * .54], [x * w * .366, -h * .31, -d * .54], h * .054);
    if (flank) paint.part('crystal', c.emerald, [w * .15, h * .44, -.24 * d], [w * .30, h * .46, d * 1.56], [-.23, .18, .56 * sign], 'solid', .21);
  }
  paint.into(face);
  const cracks = addCracks(foundry, face, dims, palette, random, .552);
  const fragment = addFragments(foundry, face, dims, palette, random);
  root.userData.animate = (data, time, _dt, record) => {
    const stage = stageFrom(data);
    cracks.userData.setStage(stage);
    fragment(stage, time);
    face.position.y = record.hit * Math.sin(time * 49) * Math.min(.026, h * .095);
  };
  return root;
}

function buildKnight(foundry, e, palette) {
  const root = new THREE.Group();
  root.name = `knight-${e.meta?.playerId ?? e.id}`;
  const skin = e.meta?.skin;
  const pirate = skin === 'pirate', astronaut = skin === 'astronaut', viking = skin === 'viking';
  const [armor, brass, edge, dark, seam, linen, stitch, bearing] =
    pirate ? ['#a92339', '#ffcc61', '#70382b', '#22223a', '#100f20', '#791830', '#fff0ca', '#ffae45'] :
    astronaut ? ['#eaf6ff', '#ff792d', '#8195af', '#354b6a', '#101d38', '#2165b7', '#cbeeff', '#52faff'] :
    viking ? ['#647d95', '#e1b164', '#79442b', '#402821', '#251a1b', '#345185', '#e7d4ae', '#9debff'] :
    ['#cb9656', '#f1ca83', '#93654b', '#20363b', '#101f26', '#3d7774', '#8cb8a5', '#acead5'];
  const body = joint(root, 'body');
  body.rotation.order = 'YXZ';
  const [bodyWidth, bodyHeight, bodyDepth] = sizeOf(e);
  root.scale.set(bodyWidth / .88, bodyHeight * .934, bodyDepth / .88);
  root.position.y = -.045 * bodyHeight;
  const bodyPaint = foundry.paint();
  bodyPaint.part('bevel', dark, [0, .071, 0], [.660, .335, .501], [0, 0, 0], 'solid', .22);
  bodyPaint.part('bevel', armor, [0, .13, -.071], [.664, .236, .442], [0, 0, 0], 'solid', .22);
  if (pirate) {
    bodyPaint.part('slab', stitch, [0, .143, -.29], [.195, .192, .045]);
    for (const s of [-1, 1]) {
      bodyPaint.rod(brass, [s * .17, .233, -.31], [s * .046, .032, -.31], .032);
      for (const y of [.046, .115, .184]) bodyPaint.part('ico', brass, [s * .205, y, -.299], [.045, .029, .041]);
    }
    bodyPaint.part('slab', edge, [0, .096, -.33], [.63, .054, .04], [0, 0, .34]);
  } else if (astronaut) {
    bodyPaint.part('bevel', seam, [0, .116, -.294], [.388, .167, .082]);
    bodyPaint.part('slab', linen, [0, .129, -.335], [.322, .105, .022]);
    bodyPaint.part('bevel', edge, [0, .076, .309], [.556, .43, .234]);
    bodyPaint.part('bevel', armor, [0, .085, .413], [.388, .39, .14]);
    bodyPaint.part('slab', brass, [0, .183, .482], [.338, .062, .025]);
    for (const y of [-.044, .006, .056]) bodyPaint.part('slab', dark, [0, y, .483], [.249, .024, .025]);
    for (const s of [-1, 1]) {
      bodyPaint.part('hex', armor, [s * .273, .071, .353], [.168, .366, .17]);
      bodyPaint.part('hex', brass, [s * .273, .151, .353], [.178, .058, .18]);
      bodyPaint.part('taper', seam, [s * .273, -.136, .353], [.166, .077, .167]);
      bodyPaint.part('hex', bearing, [s * .273, -.177, .353], [.12, .016, .12], [0, 0, 0], 'glow');
      bodyPaint.rod(edge, [s * .14, .084, -.325], [s * .294, -.042, -.215], .053);
    }
  } else if (viking) {
    for (const s of [-1, 1]) {
      bodyPaint.part('slab', edge, [0, .108, -.304], [.603, .067, .042], [0, 0, s * .406]);
      bodyPaint.part('ico2', stitch, [s * .26, .215, -.105], [.282, .166, .392]);
      bodyPaint.part('hex', brass, [s * .238, .19, -.295], [.117, .046, .117], [Math.PI / 2, 0, 0]);
    }
  } else {
    bodyPaint.part('slab', brass, [0, .164, -.278], [.490, .123, .075], [0, 0, 0], 'solid', .14);
    bodyPaint.part('slab', edge, [0, .046, -.285], [.402, .089, .079], [0, 0, 0], 'solid', .18);
  }
  bodyPaint.part('slab', seam, [0, -.080, -.017], [.571, .059, .490]);
  bodyPaint.part('slab', brass, [0, -.067, -.271], [.153, .057, .061]);
  if (!pirate) bodyPaint.part('oct', bearing, [0, viking ? .108 : .153, astronaut ? -.353 : -.323], [.132, .071, .046], [0, 0, 0], 'glow');
  bodyPaint.part('hex', seam, [0, .252, 0], [.354, .063, .315], [0, .25, 0]);
  for (const side of [-1, 1]) {
    bodyPaint.part('slab', edge, [side * .247, -.122, -.087], [.201, .102, .386], [0, 0, -.57 * side], 'solid', .15);
    bodyPaint.part('slab', armor, [side * .254, -.13, -.109], [.205, .079, .367], [0, 0, -.49 * side], 'solid', .12);
  }
  bodyPaint.into(body);
  const legs = [];
  for (const side of [-1, 1]) {
    const leg = joint(body, `thigh-${side}`, [side * .156, -.11, .006]);
    const legPaint = foundry.paint();
    legPaint.part('bevel', dark, [0, -.077, 0], [.237, .175, .264], [0, 0, 0], 'solid', .18);
    legPaint.part('slab', armor, [0, -.073, -.126], [.224, .125, .075], [-.06, 0, .08 * side], 'solid', .17);
    legPaint.into(leg);
    const knee = joint(leg, `knee-${side}`, [0, -.160, -.010]);
    const lower = foundry.paint();
    lower.part('slab', dark, [0, -.076, .008], [.201, .167, .236], [0, 0, 0], 'solid', .21);
    lower.part('bevel', armor, [0, -.096, -.087], [.206, .139, .175], [0, 0, 0], 'solid', .18);
    lower.part('bevel', brass, [0, -.011, -.143], [.231, .078, .118], [0, 0, 0], 'solid', .14);
    lower.part('slab', seam, [0, -.182, -.066], [.264, .060, .364], [0, 0, 0], 'solid', .22);
    lower.part('slab', edge, [0, -.164, -.092], [.261, .041, .358], [0, 0, 0], 'solid', .14);
    lower.part('bevel', armor, [0, -.161, -.194], [.21, .050, .127]);
    lower.into(knee);
    legs.push({ leg, knee });
  }
  const head = joint(body, 'helmet', [0, .346, -.022]);
  const headPaint = foundry.paint();
  if (pirate) {
    headPaint.part('bevel', edge, [0, -.006, .023], [.459, .221, .396]);
    headPaint.part('bevel', '#db8957', [0, -.021, -.126], [.379, .172, .196]);
    headPaint.part('slab', armor, [0, .046, 0], [.48, .054, .469]);
    headPaint.part('slab', seam, [-.086, -.014, -.23], [.033, .036, .022]);
    headPaint.rod(seam, [-.168, .035, -.236], [.192, -.043, -.236], .019);
    headPaint.part('bevel', seam, [.088, -.016, -.242], [.125, .082, .029]);
    headPaint.part('bevel', dark, [0, .124, 0], [.465, .135, .378]);
    // Three turned-up brim panels with a gold rim.
    const corners = [[0, .17, -.353], [.416, .157, .213], [-.416, .157, .213]];
    for (let i = 0; i < 3; i++) {
      const a = corners[i], b = corners[(i + 1) % 3];
      const dip = [(a[0] + b[0]) * .55, .092, (a[2] + b[2]) * .55];
      headPaint.quad(seam, a, dip, b, [0, .051, 0], 'cloth');
      headPaint.rod(brass, a, dip, .022);
      headPaint.rod(brass, dip, b, .022);
    }
    headPaint.part('ico2', stitch, [0, .133, -.317], [.099, .071, .088]);
    for (const s of [-1, 1]) {
      headPaint.part('ico', seam, [s * .021, .134, -.355], [.024, .02, .019]);
      headPaint.rod(stitch, [s * .06, .078, -.325], [-s * .06, .106, -.325], .015);
      headPaint.part('slab', armor, [.168 + s * .049, -.048, .243], [.078, .222, .037], [-.36, 0, s * .43]);
    }
    headPaint.part('ico', armor, [.168, .042, .237], [.122, .077, .097]);
  } else if (astronaut) {
    headPaint.part('ico2', armor, [0, .016, 0], [.576, .334, .544]);
    headPaint.part('ico2', seam, [0, .014, -.127], [.548, .275, .395]);
    headPaint.part('ico2', '#ffab32', [0, .016, -.157], [.492, .224, .375]);
    headPaint.part('slab', '#fff5bd', [-.07, .066, -.314], [.169, .017, .026], [0, -.15, .065], 'glow');
    headPaint.part('slab', linen, [0, .022, .263], [.213, .052, .038]);
    headPaint.part('slab', bearing, [0, .022, .284], [.134, .016, .012], [0, 0, 0], 'glow');
    for (const s of [-1, 1]) {
      headPaint.part('hex', dark, [s * .263, .008, 0], [.183, .078, .183], [0, 0, Math.PI / 2]);
      headPaint.part('hex', brass, [s * .305, .008, 0], [.122, .026, .122], [0, 0, Math.PI / 2]);
    }
  } else if (viking) {
    headPaint.part('bevel', '#e5a06a', [0, -.026, -.056], [.398, .153, .344]);
    headPaint.part('ico2', armor, [0, .052, 0], [.521, .222, .47]);
    headPaint.part('bevel', brass, [0, .027, 0], [.498, .048, .477]);
    headPaint.part('slab', armor, [0, .008, -.244], [.056, .108, .043]);
    headPaint.part('bevel', '#9c3c1c', [0, -.064, .136], [.444, .171, .218]);
    for (const s of [-1, 1]) {
      headPaint.part('slab', seam, [s * .093, -.014, -.23], [.081, .022, .024], [0, 0, s * .12]);
      headPaint.rod(brass, [s * .194, .047, 0], [s * .277, .032, 0], .16);
      headPaint.rod('#fff1ce', [s * .264, .033, 0], [s * .385, .075, .01], .133, 'solid', 'taper');
      headPaint.rod('#fff1ce', [s * .363, .06, .01], [s * .442, .224, .04], .114, 'solid', 'cone');
    }
    for (let i = -2; i <= 2; i++) {
      const y = -.223 + Math.abs(i) * .042;
      headPaint.rod(i % 2 ? '#b44519' : '#dc6622', [i * .077, -.053, -.231], [i * .056, y, -.363], .117, 'solid', 'taper');
      headPaint.part('hex', brass, [i * .056, y, -.363], [.072, .024, .073], [.52, 0, 0]);
    }
  } else {
    headPaint.part('bevel', armor, [0, 0, 0], [.453, .226, .427], [0, 0, 0], 'solid', .19);
    headPaint.part('bevel', seam, [0, -.018, -.149], [.403, .134, .232], [0, 0, 0], 'solid', .13);
    headPaint.part('slab', brass, [0, .051, -.133], [.444, .058, .241], [.12, 0, 0], 'solid', .14);
    headPaint.part('bevel', brass, [0, -.092, -.143], [.379, .053, .190], [0, 0, 0], 'solid', .13);
    headPaint.part('slab', bearing, [0, .012, -.267], [.311, .017, .020], [0, 0, 0], 'glow');
    headPaint.part('slab', armor, [0, -.018, -.273], [.066, .086, .062], [.19, 0, 0], 'solid', .19);
    headPaint.part('oct', armor, [0, .132, .021], [.115, .136, .363], [.21, 0, 0], 'solid', .20);
    headPaint.part('bevel', linen, [0, .161, .172], [.097, .092, .414], [.25, 0, -.095], 'solid', .18);
    headPaint.part('slab', edge, [0, -.033, .197], [.359, .047, .055], [0, 0, 0], 'solid', .15);
    headPaint.part('slab', brass, [0, -.018, .225], [.306, .019, .037]);
    headPaint.part('oct', stitch, [0, -.025, .257], [.069, .073, .038], [0, 0, 0], 'glow');
    for (const side of [-1, 1]) {
      headPaint.part('hex', edge, [side * .227, .001, .019], [.143, .036, .152], [0, 0, Math.PI / 2]);
      headPaint.part('hex', brass, [side * .246, .001, .019], [.083, .028, .092], [0, 0, Math.PI / 2]);
    }
  }
  headPaint.into(head);
  const arms = [];
  for (const side of [-1, 1]) {
    const arm = joint(body, `arm-${side}`, [side * .344, .185, -.003]);
    const armPaint = foundry.paint();
    armPaint.part('bevel', dark, [side * .045, -.073, 0], [.218, .167, .266], [0, 0, side * .13], 'solid', .21);
    armPaint.part('bevel', armor, [side * .040, .012, .003], [.313, .119, .354], [0, side * .225, side * -.31], 'solid', .19);
    armPaint.part('slab', brass, [side * .056, .062, -.019], [.257, .040, .285], [0, side * .225, side * -.28], 'solid', .15);
    if (viking) {
      for (const z of [-.12, 0, .12]) {
        armPaint.part('ico', stitch, [side * .065, .058, z], [.326, .137, .204]);
        armPaint.part('cone', '#ba9978', [side * .174, -.012, z], [.124, .137, .158], [0, 0, Math.PI + side * .4]);
      }
    }
    armPaint.into(arm);
    const elbow = joint(arm, `elbow-${side}`, [side * .048, -.130, -.005]);
    const handPaint = foundry.paint();
    handPaint.part('bevel', edge, [0, -.053, 0], [.208, .151, .216], [0, 0, 0], 'solid', .17);
    handPaint.part('slab', armor, [0, -.043, -.095], [.197, .102, .094], [0, 0, 0], 'solid', .18);
    handPaint.part('bevel', seam, [0, -.132, -.021], [.162, .057, .183], [0, 0, 0], 'solid', .20);
    handPaint.part('oct', brass, [0, -.082, -.151], [.078, .063, .030], [0, 0, 0], 'glow');
    handPaint.into(elbow);
    const hand = joint(elbow, 'gauntlet', [0, -.138, -.049]);
    arms.push({ arm, elbow, hand });
  }
  const cloak = joint(body, 'cloak', [0, .224, .244]);
  const hem = joint(cloak, 'cloak-hem', [0, -.208, .086]);
  const cloakPaint = foundry.paint();
  const cloth = foundry.paint();
  if (pirate) {
    cloakPaint.quad(armor, [-.31, 0, 0], [.31, 0, 0], [.295, -.208, .086], [-.295, -.208, .086], 'cloth');
    cloakPaint.part('ico2', stitch, [0, -.071, .046], [.147, .084, .063]);
    for (const s of [-1, 1]) {
      cloakPaint.part('ico', seam, [s * .031, -.068, .074], [.037, .024, .018]);
      cloakPaint.rod(stitch, [s * .104, -.105, .058], [-s * .104, -.166, .081], .021);
      const tip = [s * .302, -.252, .159];
      cloth.quad(linen, [s * .013, 0, 0], [s * .295, 0, 0], [s * .389, -.193, .114], tip, 'cloth');
      cloth.rod(brass, [s * .013, 0, 0], tip, .021, 'cloth');
    }
  } else if (!astronaut) {
    cloakPaint.quad(linen, [-.314, 0, 0], [.314, 0, 0], [.376, -.208, .083], [-.398, -.208, .085], 'cloth');
    cloakPaint.triangle([stitch, linen, dark], [-.286, -.018, .018], [0, -.207, .115], [.26, -.021, .018], 'cloth');
    if (viking) {
      for (let i = -3; i <= 3; i++) {
        const y = -.055 + Math.abs(i) * .017;
        cloakPaint.part('ico', stitch, [i * .105, y, .048], [.212, .14, .176]);
        cloakPaint.part('cone', i % 2 ? '#ba9978' : stitch, [i * .105, y - .069, .086], [.157, .139, .13], [Math.PI - .26, 0, i * .09]);
      }
    } else {
      cloakPaint.rod(brass, [-.298, .002, .015], [.298, .002, .015], .031);
      cloakPaint.rod(brass, [-.225, -.021, .037], [0, -.153, .103], .016);
      cloakPaint.rod(brass, [.225, -.021, .037], [0, -.153, .103], .016);
      cloakPaint.part('oct', dark, [0, -.071, .087], [.114, .091, .037]);
      cloakPaint.part('oct', brass, [0, -.071, .103], [.069, .055, .031]);
    }
    const folds = [[-.398, -.47, .147, -.233], [-.183, -.222, .210, -.261], [0, .006, .16, -.235], [.19, .223, .232, -.283], [.376, .458, .137, -.224]];
    for (let i = 0; i < folds.length - 1; i++) {
      const [a, b, c, d] = folds[i], [x, y, z, h] = folds[i + 1];
      cloth.quad(i % 2 ? linen : mix(linen, dark, .46), [a, 0, 0], [x, 0, 0], [y, h, z], [b, d, c], 'cloth');
      cloth.rod(i % 2 ? stitch : brass, [b, d + .007, c], [y, h + .007, z], .021, 'cloth');
    }
    cloth.part('oct', brass, [0, -.095, .101], [.099, .055, .033], [.31, 0, .08]);
    for (const side of [-1, 1]) {
      cloth.rod(stitch, [side * .040, -.095, .109], [side * .143, -.127, .142], .019);
      cloth.rod(brass, [side * .143, -.127, .142], [side * .036, -.187, .198], .015);
    }
  }
  if (!astronaut) {
    cloakPaint.into(cloak);
    cloth.into(hem);
  }
  const hammer = joint(arms[1].hand, 'hammer', [0, 0, -.039]);
  const hammerPaint = foundry.paint();
  hammerPaint.part('pin', dark, [0, .118, 0], [.087, .458, .078], [0, 0, 0], 'solid');
  for (const h of [-.094, .025, .108, .209, .299]) hammerPaint.part('hex', edge, [0, h, 0], [.092, .025, .092]);
  hammerPaint.part('bevel', tint(linen, .68), [0, .306, 0], [.236, .150, .451], [0, 0, 0], 'solid', .23);
  hammerPaint.part('bevel', brass, [0, .303, -.217], [.255, .161, .097], [0, 0, 0], 'solid', .17);
  hammerPaint.part('bevel', armor, [0, .302, .198], [.250, .146, .107], [0, 0, 0], 'solid', .20);
  hammerPaint.part('oct', bearing, [.124, .318, -.018], [.048, .078, .173], [0, 0, 0], 'glow');
  hammerPaint.into(hammer);
  const guard = joint(arms[0].elbow, 'guard', [-.118, -.040, 0]);
  const guardPaint = foundry.paint();
  guardPaint.part('bevel', edge, [0, 0, 0], [.098, .175, .315], [0, 0, 0], 'solid', .19);
  guardPaint.part('slab', brass, [-.051, 0, 0], [.053, .144, .275], [0, 0, 0], 'solid', .17);
  guardPaint.part('oct', bearing, [-.090, .009, 0], [.031, .074, .183], [0, 0, .25], 'glow');
  guardPaint.into(guard);
  const guardEdge = joint(guard, 'shield-rune', [-.117, 0, 0]);
  const shield = foundry.paint();
  shield.part('quadRing', bearing, [0, 0, 0], [.561, .283, 1], [0, Math.PI / 2, 0], 'glow');
  shield.part('thinRing', palette.crystal, [0, 0, 0], [.651, .347, 1], [0, Math.PI / 2, .26], 'glow');
  shield.into(guardEdge, { shadow: false });
  root.userData.arms = arms;
  let phase = rng(e.id)() * TAU;
  let roll = 0, stride = 0, crouch = 0, thrust = 0;
  root.userData.animate = (data, time, dt, record, attack) => {
    const meta = data.meta ?? {};
    const rolling = Boolean(meta.rolling);
    const airborne = Boolean(meta.airborne);
    const block = Boolean(meta.blocking ?? meta.block);
    const tether = Boolean(meta.grapple);
    const speed = Math.hypot(data.v?.[0] ?? 0, data.v?.[2] ?? 0);
    const sway = clamp(speed / 11, 0, 1);
    const hit = record.hit;
    stride = THREE.MathUtils.damp(stride, (airborne || rolling ? 0 : Math.min(speed / 6.3, 1)), 14, dt);
    crouch = THREE.MathUtils.damp(crouch, meta.ducking ? 1 : 0, 18, dt);
    thrust = THREE.MathUtils.damp(thrust, Math.max(block ? 1 : 0, tether ? .78 : 0), 18, dt);
    phase += dt * (2.9 + Math.min(speed, 12) * 1.14);
    roll = rolling ? Math.min(roll + dt / .342, 1) : 0;
    const charge = clamp(number(meta.hammerCharge, 0), 0, 1);
    const action = attack ? clamp((time - attack.start) / (.36 + .08 * attack.charge), 0, 1) : clamp(number(meta.swing?.progress ?? meta.swing?.t ?? meta.swing, meta.swing ? .48 : 0), 0, 1);
    const swing = Math.sin(action * Math.PI);
    const recoil = hit * .33;
    const running = Math.sin(phase);
    body.position.y = -(rolling ? .16 : .113 * crouch) + Math.abs(running) * stride * .018 + Math.sin(time * 3.4) * .008;
    body.rotation.x = rolling ? -roll * TAU : .16 * sway + crouch * .46 - recoil + (meta.ride ? .22 : 0);
    body.rotation.z = (rolling ? .05 : .027 * running * stride) - hit * Math.sin(time * 25) * .13;
    body.rotation.y = number(meta.yaw) + swing * Math.cos(Math.max(0, action) * 3.35) * .91 - charge * .11;
    head.rotation.set(Math.sin(time * 1.6) * .051 - body.rotation.x * (rolling ? 0 : .42) - recoil * .5, (number(meta.yaw) - body.rotation.y) * .29, .025 * running);
    for (let i = 0; i < 2; i++) {
      const gait = (i === 0 ? running : -running) * stride;
      const { leg, knee } = legs[i];
      leg.rotation.set(rolling ? -1.48 : airborne ? -.24 + i * .62 : .62 * gait + crouch * .71, 0, (i === 0 ? -1 : 1) * .07);
      knee.rotation.x = rolling ? 1.55 : airborne ? .98 - i * .52 : .14 + Math.max(0, -gait) * .81 + crouch * .63;
    }
    arms[0].arm.rotation.set(.11 + thrust * 1.56 + running * stride * .58 + (airborne ? .18 : 0), -.20 * thrust, -.15 - thrust * .49 - (airborne ? .23 : 0));
    arms[0].elbow.rotation.x = .18 + .63 * thrust;
    arms[1].arm.rotation.set(.28 - running * stride * .46 + charge * 1.34 + swing * 1.73, .12 + swing * .24, .39 + swing * Math.cos(action * Math.PI) * .86);
    arms[1].elbow.rotation.x = .37 + charge * .41 - swing * .31;
    hammer.rotation.set(.18 + Math.sin(phase) * .07 - swing * .67, .34 - swing * .64, -.78 - swing * .84);
    if (rolling) {
      arms[0].arm.rotation.x = arms[1].arm.rotation.x = 1.31;
      arms[0].elbow.rotation.x = arms[1].elbow.rotation.x = .93;
    }
    guardEdge.visible = block;
    guardEdge.scale.setScalar(.91 + Math.sin(time * 10) * .065);
    cloak.rotation.x = -.10 - .44 * sway - (airborne ? .36 : 0) + Math.sin(time * 5.3 + phase * .22) * .10;
    cloak.rotation.z = .055 * running * stride + Math.sin(time * 2.2) * .047;
    hem.rotation.x = -.07 - sway * .29 + Math.sin(time * 5.3 + phase * .22 + 1.1) * .19;
    hem.rotation.z = Math.sin(time * 3.7 + .3) * .047;
  };
  return root;
}

function buildProjectile(foundry, e, palette) {
  const root = new THREE.Group();
  root.name = `projectile-${e.meta?.weapon ?? e.style ?? e.id}`;
  const style = `${e.meta?.weapon ?? ''} ${styleOf(e)}`;
  const [w, h, d] = sizeOf(e);
  const s = clamp(Math.max(w, h, d), .13, 2.8);
  const paint = foundry.paint();
  let flame = null;
  let trail = null;
  if (/rocket|missile/i.test(style)) {
    paint.part('hex', '#3b5356', [0, 0, 0], [s * .51, s * 1.34, s * .51], [Math.PI / 2, 0, 0], 'solid', .19);
    paint.part('cone', '#e3aa65', [0, 0, -s * .84], [s * .53, s * .43, s * .53], [-Math.PI / 2, 0, 0], 'solid', .20);
    paint.part('hex', '#69917b', [0, 0, -.345 * s], [s * .552, s * .14, s * .552], [Math.PI / 2, 0, 0]);
    paint.part('ring', '#ffeeae', [0, 0, -.46 * s], [s * .58, s * .58, s * .58], [0, 0, 0], 'glow');
    paint.part('hex', '#242f34', [0, 0, s * .62], [s * .571, s * .25, s * .571], [Math.PI / 2, 0, 0], 'solid', .17);
    for (let i = 0; i < 4; i++) {
      const fin = joint(root, `fin-${i}`);
      fin.rotation.z = i * TAU / 4;
      const finPaint = foundry.paint();
      finPaint.part('slab', palette.amber, [s * .31, 0, s * .38], [s * .34, s * .082, s * .47], [0, -.32, 0], 'solid', .22);
      finPaint.into(fin, { shadow: false });
    }
    const firePaint = foundry.paint();
    flame = joint(root, 'flame', [0, 0, s * .68]);
    firePaint.part('crystal', '#ff9a54', [0, 0, s * .363], [s * .40, s * 1.31, s * .40], [Math.PI / 2, 0, 0], 'glow', .21);
    firePaint.part('crystal', '#fff6c5', [0, 0, s * .212], [s * .235, s * .74, s * .235], [Math.PI / 2, 0, 0], 'glow');
    firePaint.into(flame, { shadow: false });
    trail = buildRocketTrail(root, s);
  } else if (/cannon|energy/i.test(style)) {
    paint.part('ico2', '#b38355', [0, 0, 0], [s * .91, s * .91, s * .91], [0, .2, 0], 'solid', .25);
    paint.part('ring', '#ffd47d', [0, 0, -s * .204], [s * .82, s * .82, s * .78], [0, 0, 0], 'glow');
    paint.part('ring', '#ffc275', [0, 0, s * .17], [s * .87, s * .87, s * .78], [0, 0, 0], 'glow');
    paint.part('crystal', '#ffdf9d', [0, 0, -s * .415], [s * .43, s * .43, s * .33], [0, .18, 0], 'glow');
  } else {
    paint.part('ico2', mix(palette.stone, palette.amber, .22), [0, 0, 0], [w, h, d], [.2, .4, .08], 'solid', .26);
    paint.part('ring', palette.amber, [0, 0, 0], [w * .95, h * .95, d * .88], [.18, .51, .47]);
    paint.part('thinRing', '#ffa465', [0, 0, 0], [w * 1.05, h * 1.05, d], [.23, .56, .52], 'glow');
    paint.part('bevel', '#3e4943', [0, h * .43, 0], [w * .33, h * .17, d * .34]);
    paint.part('oct', '#ffc27a', [0, h * .55, 0], [w * .137, h * .17, d * .16], [0, 0, 0], 'glow');
  }
  paint.into(root);
  root.userData.animate = (data, time) => {
    if (flame) {
      const pulse = .80 + Math.sin(time * 38 + 1.3) * .20;
      const speed = Math.hypot(...xyz(data.v));
      flame.scale.set(pulse, pulse, .8 + pulse * .27 + speed * .013);
      flame.visible = !data.meta?.held && speed > .25;
      trail.group.visible = flame.visible;
      trail.group.scale.z = clamp(speed * .045, .4, 2.82);
      trail.group.rotation.z = time * 2.9;
      trail.material.uniforms.uTime.value = time;
      trail.material.uniforms.uTint.value.set(data.meta?.parried ? '#beffba' : '#ffc47e');
    }
  };
  root.userData.orientToVelocity = !/bomb/i.test(style);
  return root;
}

function buildRocketTrail(root, s) {
  const group = joint(root, 'rocket-contrail', [0, 0, s * .73]);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uTime: { value: 0 }, uTint: { value: color('#ffc47e').clone() } },
    vertexShader: `varying vec2 vTrail; void main(){ vTrail = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec2 vTrail; uniform float uTime; uniform vec3 uTint;
      void main() {
        float phase = vTrail.y;
        float band = abs(vTrail.x - .5 + sin(phase * 22.0 - uTime * 31.0) * .045 * phase);
        float body = 1.0 - smoothstep(.013,.49 - phase * .37,band);
        float streak = .64 + .36 * sin(phase * 28.0 - uTime * 38.0);
        gl_FragColor = vec4(uTint, pow(1.0 - phase, 1.48) * body * streak * .69);
        #include <colorspace_fragment>
      }`,
  });
  const length = s * 2.06;
  const geometry = new THREE.PlaneGeometry(s * .62, length);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0, length / 2);
  for (let i = 0; i < 2; i++) addMesh(group, geometry, material, { rotation: euler(E, 0, 0, i * Math.PI / 2), ownedMaterial: true });
  return { group, material };
}

function buildDebris(foundry, e, palette) {
  const root = new THREE.Group();
  const s = sizeOf(e, [.35, .35, .35]);
  const random = rng(e.id);
  const paint = foundry.paint();
  const crystal = /titan|armor|plate|geode|crystal/i.test(`${e.meta?.team ?? ''} ${styleOf(e)}`);
  paint.part('ico', mix(palette.stone, palette.land, random() * .63), [0, 0, 0], s, [.22, random() * TAU, -.18], 'solid', .35);
  paint.part('crystal', crystal ? palette.crystal : palette.land, [s[0] * .12, s[1] * .19, -s[2] * .38], [s[0] * .47, s[1] * .81, s[2] * .31], [.5, random() * TAU, -.1], crystal ? 'glow' : 'solid', .20);
  paint.into(root);
  const spin = [(.5 + random()) * 1.7, (.4 + random()) * 1.4, (.4 + random()) * 1.3];
  root.userData.animate = (data, _time, dt) => {
    if (data.q) return;
    root.rotation.x += spin[0] * dt; root.rotation.y += spin[1] * dt; root.rotation.z += spin[2] * dt;
  };
  return root;
}

function buildWarpGate(foundry, e, palette) {
  const root = new THREE.Group();
  const [w, h, d] = sizeOf(e);
  const scale = clamp(number(e.meta?.scale, Math.min(w / 1.84, h / 4.9, d / 1.84)), .37, 2.2);
  const teal = palette.portal;
  const pale = '#b7f1d7';
  const leaf = '#527e6e';
  const slate = '#304d50';
  const wide = joint(root, 'architectural-collar');
  const frame = foundry.paint();
  frame.part('hex', '#6b826e', [0, -1.59 * scale, 0], [1.80 * scale, .36 * scale, 1.74 * scale]);
  frame.part('hex', '#4b6c60', [0, -1.39 * scale, 0], [1.53 * scale, .12 * scale, 1.49 * scale]);
  frame.part('hex', '#758d73', [0, 1.86 * scale, 0], [1.79 * scale, .32 * scale, 1.71 * scale]);
  frame.part('hex', '#425d59', [0, 2.04 * scale, 0], [1.51 * scale, .095 * scale, 1.46 * scale]);
  frame.part('thinRing', teal, [0, -1.766 * scale, 0], [1.55 * scale, 1.55 * scale, .76 * scale], [Math.PI / 2, 0, 0], 'glow');
  frame.part('crystal', pale, [0, -1.937 * scale, 0], [.37 * scale, .66 * scale, .33 * scale], [.17, .19, .03], 'glow');
  frame.part('crystal', teal, [0, 2.235 * scale, 0], [.35 * scale, .70 * scale, .37 * scale], [.18, .34, -.12], 'solid', .19);
  frame.into(wide);
  for (const side of [-1, 1]) {
    const member = joint(wide, `pilaster-${side}`);
    member.position.set(side * .742 * scale, .10 * scale, 0);
    member.rotation.z = side * -.065;
    const metal = foundry.paint();
    metal.part('bevel', slate, [0, 0, 0], [.42 * scale, 3.04 * scale, .41 * scale], [0, 0, 0], 'solid', .16);
    metal.part('bevel', '#788872', [side * .022 * scale, .012 * scale, -side * .202 * scale], [.379 * scale, 2.92 * scale, .086 * scale], [0, 0, 0], 'solid', .14);
    metal.part('slab', '#d1c08f', [side * .010 * scale, .14 * scale, -side * .25 * scale], [.35 * scale, 2.54 * scale, .049 * scale]);
    for (const y of [-1.12, -.48, .18, .79, 1.42]) {
      metal.part('slab', '#b49b6e', [0, y * scale, -side * .28 * scale], [.31 * scale, .071 * scale, .079 * scale]);
      metal.part('slab', '#536b5f', [0, (y - .081) * scale, -side * .282 * scale], [.29 * scale, .044 * scale, .082 * scale]);
    }
    metal.part('slab', '#d8cda2', [side * .025 * scale, -.51 * scale, -side * .259 * scale], [.362 * scale, .043 * scale, .047 * scale]);
    metal.part('oct', '#87ad8c', [side * .072 * scale, .22 * scale, -side * .296 * scale], [.20 * scale, .073 * scale, .030 * scale], [0, 0, .1 * side], 'solid');
    for (const y of [-.97, -.24, .49, 1.21]) {
      const position = [.122 * side * scale, y * scale, -side * .31 * scale];
      metal.part('crystal', y === -.24 ? teal : pale, position, [.153 * scale, .42 * scale, .085 * scale], [0, 0, -side * .53], 'solid', .25);
      metal.part('crystal', y === -.24 ? '#d4ffe6' : '#7bbda4', [position[0], position[1], position[2] - .047 * scale], [.082 * scale, .25 * scale, .05 * scale], [0, 0, -side * .53], 'glow');
    }
    metal.part('oct', leaf, [0, 0, -side * .31 * scale], [.27 * scale, .33 * scale, .085 * scale]);
    for (const y of [-1.37, 1.67]) {
      metal.part('quadRing', '#b8bc86', [0, y * scale, -side * .289 * scale], [.27 * scale, .27 * scale, 1]);
      metal.part('oct', '#f2dfae', [0, y * scale, -side * .316 * scale], [.057 * scale, .057 * scale, .04 * scale], [0, 0, 0], 'glow');
    }
    metal.into(member);
  }
  const gate = joint(root, 'live-gate');
  gate.position.set(0, .047 * scale, -.029 * scale);
  const outer = new THREE.Group();
  outer.name = 'stone-ring';
  const haloPaint = foundry.paint();
  haloPaint.part('quadRing', '#3f625b', [0, 0, 0], [1.47 * scale, 2.71 * scale, 1]);
  haloPaint.part('quadRing', '#bdc19a', [0, 0, -.024 * scale], [1.39 * scale, 2.59 * scale, 1]);
  haloPaint.part('quadRing', '#708675', [0, 0, -.047 * scale], [1.24 * scale, 2.43 * scale, 1]);
  haloPaint.part('quadRing', '#2d514c', [0, 0, -.075 * scale], [1.14 * scale, 2.31 * scale, 1], [0, 0, 0], 'solid', .11);
  haloPaint.into(outer);
  gate.add(outer);
  const portal = new THREE.Group();
  portal.position.z = -.088 * scale;
  gate.add(portal);
  const shader = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { uTime: { value: 0 }, uTint: { value: color(palette.portal).clone() }, uOpacity: { value: .88 }, uWarp: { value: .20 } },
    vertexShader: `varying vec2 v; void main(){v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `uniform float uTime;uniform float uOpacity;uniform float uWarp;uniform vec3 uTint;varying vec2 v;
      void main(){
        vec2 p=v*2.0-1.0;
        float a=atan(p.y,p.x);
        float radius=length(p*vec2(.72,1.0));
        float edge=1.0-smoothstep(.67,.95,radius);
        float crystal=sin(a*13.0+uTime*2.1+sin(radius*14.0-uTime*3.2)*1.3)*.5+.5;
        float liquid=sin(radius*17.0-a*2.0-uTime*(3.1+uWarp*4.5))*.5+.5;
        float center=1.0-smoothstep(.03,.43,radius);
        vec3 dark=vec3(.045,.18,.20);
        vec3 light=mix(uTint,vec3(.78,.95,.70),crystal*.47+liquid*.23);
        vec3 col=mix(dark,light,.20+crystal*.39+liquid*.19+center*.16);
        float alpha=edge*(uOpacity+crystal*.055+liquid*.065);
        gl_FragColor=vec4(col,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const disc = addMesh(portal, new THREE.CircleGeometry(1, 36), shader, { ownedMaterial: true, renderOrder: -2 });
  disc.scale.set(.572 * scale, 1.16 * scale, 1);
  const loops = [];
  for (let i = 0; i < 3; i++) {
    const ellipse = addMesh(portal, new THREE.TorusGeometry(.77 + i * .10, .012 + i * .003, 5, 40), glowMaterial(i === 1 ? '#d3ffd8' : teal, .70 - i * .09), { ownedMaterial: true });
    ellipse.scale.set(.72 * scale, 1.37 * scale, scale);
    ellipse.rotation.set((i - 1) * .10, (i - 1) * .08, (i - 1) * .13);
    loops.push(ellipse);
  }
  const field = [];
  for (let i = 0; i < 3; i++) {
    const point = joint(portal, `floating-flake-${i}`);
    const frost = foundry.paint();
    const hue = i === 1 ? '#d2f0c9' : '#79d3be';
    frost.part('crystal', hue, [0, 0, 0], [.109 * scale, .241 * scale, .071 * scale], [.17 * i, .37 * i, .10 * i], 'glow', .16);
    frost.into(point, { shadow: false });
    field.push(point);
  }
  const ground = joint(root, 'warp-anchor');
  if (e.meta?.base) {
    readXYZ(e.meta.base, ground.position).sub(readXYZ(e.p, V)).applyQuaternion(setQuaternion(Q, e.q).invert());
  } else ground.position.y = -h / 2;
  const anchor = foundry.paint();
  const r = Math.min(w, d) * .47;
  anchor.part('hex', slate, [0, .04, 0], [r * 1.27, .098, r * 1.27]);
  anchor.part('hex', '#769884', [0, .104, 0], [r * 1.03, .077, r * 1.03]);
  anchor.part('thinRing', teal, [0, .087, 0], [r * 1.73, r * 1.73, r], [Math.PI / 2, 0, 0], 'glow');
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6;
    const x = Math.cos(a) * r * .74, z = Math.sin(a) * r * .74;
    anchor.part('oct', '#cadfb0', [x, .101, z], [.171, .217, .169], [0, a, 0], 'glow');
  }
  anchor.into(ground, { shadow: false });
  const height = -ground.position.y - 1.956 * scale;
  let beam = null;
  if (height > .12) {
    const beamMaterial = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      uniforms: { uTime: shader.uniforms.uTime, uTint: shader.uniforms.uTint },
      vertexShader: `varying vec2 vUV; void main(){vUV = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);}`,
      fragmentShader: `varying vec2 vUV; uniform float uTime; uniform vec3 uTint;
        void main(){
          float swirl = sin(vUV.x * 18.85 + vUV.y * 4.82 - uTime * 1.7);
          float charge = pow(.5 + .5 * swirl, 12.0);
          gl_FragColor = vec4(uTint,(.040 + .115 * charge) * (.44 + .56 * vUV.y));
          #include <colorspace_fragment>
        }`,
    });
    beam = addMesh(ground, new THREE.CylinderGeometry(.12, .36, height, 12, 1, true), beamMaterial, { ownedMaterial: true });
    beam.position.y = .14 + height / 2;
  }
  root.userData.animate = (data, time) => {
    const live = data.meta?.active !== false && data.meta?.enabled !== false && data.meta?.open !== false;
    portal.visible = live;
    if (beam) beam.visible = live;
    shader.uniforms.uTime.value = time;
    shader.uniforms.uWarp.value = data.meta?.wave ? 1 : .20;
    shader.uniforms.uOpacity.value = .81 + Math.sin(time * 2.2) * .045;
    disc.rotation.z = .035 * Math.sin(time * .77);
    loops.forEach((loop, i) => { loop.rotation.z = Math.cos(time * 1.13) * (i - 1) * .14; loop.rotation.y = Math.sin(time * (.53 + i * .12)) * .15; });
    field.forEach((flake, i) => {
      const a = time * (.49 + i * .07) + i * TAU / 3;
      flake.position.set(Math.cos(a) * .29 * scale, Math.sin(time * 1.5 + i * 2.1) * .52 * scale, -.11 * scale);
      flake.rotation.set(time * (.31 + i * .1), a, Math.cos(time * .47 + i) * .2);
    });
    outer.scale.setScalar(1 + Math.sin(time * 2.1) * .009);
  };
  return root;
}

function buildStation(foundry, e, palette) {
  const root = new THREE.Group();
  const [w, h, d] = sizeOf(e, [1.8, 1.5, 2]);
  const style = styleOf(e);
  const armor = '#354c4e';
  const brass = '#daaa70';
  const dark = '#26383b';
  const blue = palette.portal;
  const isLauncher = e.kind === 'launcher' || /launcher|rocket/i.test(style);
  const paint = foundry.paint();
  paint.part('slab', dark, [0, -h * .426, 0], [w * 1.05, h * .146, d * 1.04]);
  paint.part('bevel', armor, [0, -h * .188, d * .027], [w, h * .60, d * .89], [0, 0, 0], 'solid', .22);
  paint.part('bevel', mix(armor, '#66806c', .34), [0, -h * .164, -d * .063], [w * .85, h * .47, d * .73], [.025, 0, 0], 'solid', .19);
  paint.part('slab', brass, [0, h * .12, -d * .444], [w * .79, h * .13, d * .073], [0, 0, 0], 'solid', .12);
  paint.part('slab', '#161f25', [0, -h * .07, -d * .441], [w * .69, h * .059, d * .072]);
  paint.part('ring', blue, [0, -h * .05, -d * .49], [w * .39, w * .39, 1], [0, 0, 0], 'glow');
  paint.part('oct', '#e7ffbc', [0, -h * .05, -d * .51], [w * .18, w * .18, d * .06], [0, 0, 0], 'glow');
  paint.part('hex', brass, [0, -h * .44, 0], [w * 1.15, h * .10, d * 1.08], [0, Math.PI / 6, 0]);
  for (const across of [-1, 1]) {
    for (let z = 0; z < 3; z++) {
      paint.part('slab', z === 1 ? blue : '#ac956a', [across * w * .438, -h * .168, -d * (.29 - z * .18)], [.085 * w, h * .12, d * .112], [0, 0, 0], z === 1 ? 'glow' : 'solid');
    }
  }
  if (e.meta?.button) {
    const [x, y, z] = readXYZ(e.meta.button, X).sub(readXYZ(e.p, V)).applyQuaternion(setQuaternion(Q, e.q).invert()).toArray();
    paint.part('hex', dark, [x, y - .124, z], [.64, .172, .64]);
    paint.part('hex', brass, [x, y - .03, z], [.53, .107, .53]);
    paint.part('hex', blue, [x, y + .032, z], [.40, .049, .40], [0, 0, 0], 'glow');
  }
  const barrel = joint(root, 'barrel', [0, h * .34, d * .07]);
  barrel.rotation.order = 'YXZ';
  const barrelPaint = foundry.paint();
  barrelPaint.part('hex', dark, [0, 0, -d * .235], [w * .355, d * .647, w * .355], [Math.PI / 2, 0, 0], 'solid', .19);
  barrelPaint.part('bevel', '#495850', [0, .005, -d * .43], [w * .442, h * .565, d * .24], [0, 0, 0], 'solid', .19);
  for (const z of [-.51, -.43, -.35, -.27]) barrelPaint.part('ring', brass, [0, 0, d * z], [w * .42, h * .61, 1], [0, 0, 0], 'solid');
  barrelPaint.part('hex', blue, [0, 0, -d * .553], [w * .283, .038, w * .283], [Math.PI / 2, 0, 0], 'glow');
  barrelPaint.part('hex', dark, [0, 0, -d * .559], [w * .201, .038, w * .201], [Math.PI / 2, 0, 0]);
  barrelPaint.into(barrel);
  const ammunition = joint(barrel, 'loaded-ordnance');
  if (isLauncher) {
    const casing = foundry.paint(), load = foundry.paint();
    for (const across of [-1, 1]) {
      const x = across * w * .292;
      casing.part('hex', dark, [x, 0, -d * .22], [.245 * w, .55 * d, .245 * w], [Math.PI / 2, 0, 0]);
      casing.part('ring', brass, [x, 0, -.469 * d], [.26 * w, .26 * w, 1]);
      load.part('cone', '#e9af71', [x, 0, -.549 * d], [.19 * w, .16 * d, .19 * w], [-Math.PI / 2, 0, 0]);
      load.part('ring', blue, [x, 0, -.476 * d], [.201 * w, .201 * w, 1], [0, 0, 0], 'glow');
    }
    casing.into(barrel);
    load.into(ammunition);
  }
  paint.into(root);
  root.userData.barrel = barrel;
  const baffle = joint(barrel, 'muzzle-glow', [0, 0, -d * .60]);
  const blast = glowMaterial(blue, .40);
  addMesh(baffle, new THREE.ConeGeometry(.20, .55, 6, 1, true), blast, { rotation: euler(E, Math.PI / 2, 0, 0), ownedMaterial: true });
  baffle.visible = false;
  root.userData.animate = (data, time, _dt, record) => {
    const local = readXYZ(data.meta?.direction, X, [0, .12, -1]);
    Q2.copy(record.root.quaternion).invert();
    local.applyQuaternion(Q2);
    if (local.lengthSq() > .0001) {
      local.normalize();
      barrel.rotation.y = -Math.atan2(local.x, -local.z);
      barrel.rotation.x = Math.asin(clamp(local.y, -.72, .72));
    }
    ammunition.visible = isLauncher && Boolean(data.meta?.loaded);
    const fired = (record.last.meta?.cooldownUntil ?? 0) !== (data.meta?.cooldownUntil ?? 0) && (data.meta?.cooldownUntil ?? 0) > 0;
    baffle.visible = fired || record.flashUntil > time;
    if (fired) record.flashUntil = time + .14;
    baffle.scale.setScalar(.79 + Math.sin(time * 57) * .13);
    barrel.position.z = d * .07 - Math.max(0, (record.flashUntil ?? 0) - time) * .84;
  };
  return root;
}

function buildSupply(foundry, e, palette) {
  const root = new THREE.Group();
  const style = styleOf(e);
  const [w, h, d] = sizeOf(e, [.72, .72, .72]);
  const paint = foundry.paint();
  paint.part('bevel', mix(palette.shadow, palette.stone, .48), [0, 0, 0], [w, h, d], [0, .1, 0], 'solid', .17);
  paint.part('slab', palette.amber, [0, 0, -d * .51], [w * .65, h * .67, .045], [0, 0, 0], 'solid');
  if (/rocket|missile/i.test(style)) {
    paint.part('hex', palette.amber, [0, .02, 0], [.18, h * .72, .18], [Math.PI / 2, 0, 0], 'solid');
    paint.part('crystal', palette.crystal, [0, .02, -d * .51], [.16, .19, .04], [0, 0, 0], 'glow');
  } else {
    paint.part('ico2', palette.amber, [0, 0, -.18], [.26, .30, .11], [.2, .1, 0], 'solid');
    paint.part('crystal', palette.crystal, [0, 0, -.27], [.13, .15, .04], [0, 0, 0], 'glow');
  }
  paint.into(root);
  root.userData.animate = (_data, time) => { root.rotation.y = Math.sin(time * .8) * .12; root.position.y = Math.sin(time * 2.8) * .038; };
  return root;
}

function buildObjective(foundry, e, palette) {
  const root = new THREE.Group();
  const [w, h, d] = sizeOf(e, [7, .16, 7]);
  const control = e.kind === 'control';
  const radius = Math.max(.72, number(e.meta?.radius, Math.min(w, d) * .5));
  const y = Math.max(.083, h / 2);
  const metal = mix(palette.stone, '#374c4e', .57);
  const light = control ? '#90dbc8' : '#ffcd82';
  const stone = foundry.paint();
  const at = (a, dist, elevation = 0) => [Math.cos(a) * dist, y + elevation, Math.sin(a) * dist];
  for (let i = 0; i < 40; i++) {
    const a = i * TAU / 40;
    const b = a + .136;
    const r = radius - .053;
    stone.rod(metal, at(a, r), at(b, r), .097);
    stone.rod(i % 5 === 0 ? '#fff7d5' : light, at(a, r, .047), at(b, r, .047), i % 5 === 0 ? .069 : .031, 'glow');
    if (i % 5 !== 0) continue;
    const t = a + .066;
    stone.part('bevel', metal, at(t, r * .924), [.34, .10, .25], [0, -t, 0], 'solid', .15);
    stone.part('oct', palette.amber, at(t, r * .924, .055), [.25, .056, .19], [0, -t, 0]);
    stone.rod(light, at(t, r * .779), at(t, r * .66), .038, 'glow');
    if (!control) {
      for (const s of [-1, 1]) stone.rod(light, at(t + s * .05, r * .72), at(t, r * .66), .034, 'glow');
    }
  }
  stone.part('hex', metal, [0, y + .042, 0], [1.20, .16, 1.20], [0, .35, 0]);
  stone.part('hex', '#d5ad76', [0, y + .119, 0], [1.07, .060, 1.07], [0, .35, 0]);
  stone.part('hex', metal, [0, y + .161, 0], [.87, .040, .87], [0, .35, 0]);
  stone.part('thinRing', light, [0, y + .192, 0], [.72, .72, .47], [Math.PI / 2, 0, 0], 'glow');
  if (control) {
    stone.part('taper', metal, [0, y + .86, 0], [.21, 1.47, .21], [0, .27, 0]);
    for (const dy of [.24, .52, 1.32, 1.53]) stone.part('hex', palette.amber, [0, y + dy, 0], [.22, .074, .22]);
    for (let j = 0; j < 3; j++) {
      const a = j * TAU / 3;
      stone.rod(metal, at(a, .11, 1.14), at(a, .27, 1.73), .083);
      stone.part('oct', light, at(a, .27, 1.77), [.124, .22, .125], [0, .13, .07], 'glow');
    }
  }
  stone.into(root);
  const beacon = joint(root, 'objective-rune');
  const rune = foundry.paint();
  rune.part('quadRing', palette.amber, [0, 0, 0], [.69, .85, .53], [0, 0, .40]);
  rune.part('quadRing', light, [0, 0, 0], [.52, .63, .48], [0, Math.PI / 2, .40], 'glow');
  rune.part('oct', control ? '#ebfff4' : '#ffda9e', [0, 0, 0], [.21, .541, .21], [0, .18, -.10], 'glow');
  rune.into(beacon, { shadow: false });
  const ring = addMesh(root, new THREE.RingGeometry(radius - .23, radius - .12, 72, 1, .05, TAU), glowMaterial(light, .83), { rotation: euler(E, -Math.PI / 2, 0, 0) });
  ring.position.y = y + .037;
  ring.name = 'capture-progress';
  root.userData.animate = (data, time) => {
    const meta = data.meta ?? {};
    const progress = control && !meta.captured ? clamp(number(meta.progress), 0, 1) : 1;
    ring.geometry.setDrawRange(0, 6 * Math.round(progress * 72));
    ring.material.color.set(meta.contested ? '#fa9a6a' : meta.captured ? palette.crystal : light);
    ring.material.opacity = (control ? .74 : .39) + Math.sin(time * (meta.contested ? 11 : 3)) * .15;
    beacon.position.y = y + (control ? 2.14 : 1.11) + Math.sin(time * 2.4) * .099;
    beacon.rotation.y = time * (control ? .62 : -.56);
  };
  return root;
}

function buildRelic(foundry, e, palette) {
  const root = new THREE.Group();
  const paint = foundry.paint();
  paint.part('hex', '#ae804b', [0, .13, .01], [.51, .117, .53], [.14, .08, -.09], 'solid', .14);
  paint.part('hex', '#d0ac70', [0, -.14, -.019], [.46, .117, .48], [.14, .08, -.09], 'solid');
  paint.part('crystal', '#6e9b69', [0, 0, 0], [.63, .78, .62], [.18, .5, -.10], 'solid', .34);
  paint.part('crystal', '#a4d284', [0, .02, -.17], [.38, .59, .35], [.15, .5, -.10], 'solid', .24);
  paint.part('crystal', '#e6ffc2', [0, -.03, -.312], [.22, .49, .12], [.15, .5, -.10], 'glow');
  paint.part('quadRing', palette.amber, [0, -.145, 0], [.52, .52, 1], [Math.PI / 2, 0, 0], 'solid');
  paint.part('quadRing', palette.amber, [0, .14, 0], [.46, .46, 1], [Math.PI / 2, 0, 0], 'solid');
  paint.into(root);
  root.userData.animate = (_data, time) => { root.rotation.y = time * .63; root.rotation.z = Math.sin(time * 1.7) * .08; };
  return root;
}

function buildGeneric(foundry, e, palette) {
  const root = new THREE.Group();
  const size = sizeOf(e);
  const paint = foundry.paint();
  paint.part(e.shape === 'box' ? 'bevel' : e.shape === 'cylinder' ? 'hex' : 'ico2', mix(palette.stone, palette.land, .38), [0, 0, 0], size, [0, .2, 0], 'solid', .25);
  paint.part('crystal', palette.crystal, [0, 0, -size[2] * .51], [size[0] * .20, size[1] * .22, size[2] * .06], [0, 0, 0], 'glow');
  paint.into(root);
  return root;
}

export function buildEntity(foundry, e, palette) {
  if (e.kind === 'lever' || e.kind === 'trap') return { model: buildTrap(foundry, e, palette), scale: UNIT };
  if (e.kind === 'hazard') return { model: buildHazard(foundry, e, palette), scale: UNIT };
  if (e.kind === 'prop' && ['trampoline', 'turret'].includes(e.style)) return { model: buildDevice(foundry, e, palette), scale: UNIT };
  const kind = String(e?.kind ?? '').toLowerCase();
  if (kind === 'head') return { model: buildTitanHead(foundry, e, palette), scale: UNIT };
  if (kind === 'plate' || (kind === 'prop' && e.meta?.titanDebris && e.style === 'plate')) return { model: buildTitanPlate(foundry, e, palette), scale: UNIT };
  if (kind === 'core') return { model: buildTitanCore(foundry, e, palette), scale: UNIT };
  if (kind === 'hand') return { model: buildTitanHand(foundry, e, palette), scale: UNIT };
  if (kind === 'knight') return { model: buildKnight(foundry, e, palette), scale: UNIT };
  if (kind === 'warp') return { model: buildWarpGate(foundry, e, palette), scale: UNIT };
  if (kind === 'projectile') return { model: buildProjectile(foundry, e, palette), scale: UNIT };
  if (kind === 'debris') return { model: buildDebris(foundry, e, palette), scale: UNIT };
  if (kind === 'cannon' || kind === 'launcher') return { model: buildStation(foundry, e, palette), scale: UNIT };
  if (kind === 'supply') return { model: buildSupply(foundry, e, palette), scale: UNIT };
  if (kind === 'control' || kind === 'delivery') return { model: buildObjective(foundry, e, palette), scale: UNIT };
  if (kind === 'relic') return { model: buildRelic(foundry, e, palette), scale: UNIT };
  if (kind === 'terrain') return { model: buildTerrain(foundry, e, sizeOf(e, [8, 1, 8]), palette), scale: UNIT };
  if (kind === 'prop' || kind === 'scenery') return { model: buildProp(foundry, e, palette), scale: new THREE.Vector3(...sizeOf(e)) };
  return { model: buildGeneric(foundry, e, palette), scale: UNIT };
}

function disposeModel(root) {
  const geometries = new Set();
  const materials = new Set();
  root.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material?.userData?.sceneOwned || object.userData?.ownedMaterial) materials.add(object.material);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  root.removeFromParent();
}

const ROPE_SEGMENTS = 12;
const ROPE_SIDES = 5;
function makeRope() {
  const geometry = new THREE.BufferGeometry();
  const count = (ROPE_SEGMENTS + 1) * ROPE_SIDES;
  const vertices = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  vertices.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', vertices);
  const hues = ['#634c29', '#ad8354', '#e0b77d', '#f6dba0', '#f1edae'].map(color);
  const colors = new Float32Array(count * 3);
  const indices = [];
  for (let i = 0; i <= ROPE_SEGMENTS; i++) {
    for (let j = 0; j < ROPE_SIDES; j++) {
      const a = i * ROPE_SIDES + j;
      const b = i * ROPE_SIDES + (j + 1) % ROPE_SIDES;
      const hue = hues[(j + i) % hues.length];
      colors.set([hue.r, hue.g, hue.b], a * 3);
      if (i < ROPE_SEGMENTS) indices.push(a, b, b + ROPE_SIDES, a, b + ROPE_SIDES, a + ROPE_SIDES);
    }
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const line = new THREE.Mesh(geometry, glowMaterial('#ffffff', 1, { vertexColors: true, side: THREE.DoubleSide }));
  line.frustumCulled = false;
  const tip = new THREE.Mesh(new THREE.OctahedronGeometry(.096, 0), glowMaterial('#d6ffad', .95));
  tip.userData.ownedMaterial = true;
  tip.renderOrder = 18;
  const root = new THREE.Group();
  root.add(line, tip);
  return { root, line, tip, from: new THREE.Vector3(), to: new THREE.Vector3(), axis: new THREE.Vector3(), u: new THREE.Vector3(), v: new THREE.Vector3() };
}

function updateRope(rope, from, to, time, rest) {
  const axis = rope.axis.subVectors(to, from);
  const length = axis.length();
  if (length < .1) { rope.root.visible = false; return; }
  axis.multiplyScalar(1 / length);
  rope.u.crossVectors(axis, Math.abs(axis.y) > .94 ? X.set(1, 0, 0) : UP).normalize();
  rope.v.crossVectors(axis, rope.u).normalize();
  const position = rope.line.geometry.attributes.position;
  const sag = Math.min(.48, length * .009 + Math.max(0, number(rest, length) - length) * .13);
  const radius = clamp(.034 + length * .0007, .036, .061);
  for (let i = 0; i <= ROPE_SEGMENTS; i++) {
    const s = i / ROPE_SEGMENTS;
    const taper = Math.sin(s * Math.PI);
    const center = Y.copy(from).lerp(to, s).addScaledVector(UP, -sag * taper);
    center.addScaledVector(rope.u, Math.sin(s * 8.2 - time * 7) * .023 * taper);
    for (let j = 0; j < ROPE_SIDES; j++) {
      const a = j * TAU / ROPE_SIDES + i * .55;
      const p = Z.copy(center).addScaledVector(rope.u, Math.cos(a) * radius).addScaledVector(rope.v, Math.sin(a) * radius);
      position.setXYZ(i * ROPE_SIDES + j, p.x, p.y, p.z);
    }
  }
  position.needsUpdate = true;
  rope.tip.position.copy(to).addScaledVector(axis, -.035);
  rope.tip.rotation.y = time * 4;
  rope.tip.rotation.x = time * 2.7;
  rope.root.visible = true;
}

function createLighting(scene, palette) {
  const hemi = new THREE.HemisphereLight('#d5ede2', '#86a79c', 2.35);
  hemi.name = 'sage-ambient';
  scene.add(hemi);
  const key = new THREE.DirectionalLight('#eaf4d1', 2.85);
  key.name = 'sun-key';
  key.position.set(-15, 25, 12);
  key.castShadow = true;
  key.shadow.bias = -.00018;
  key.shadow.normalBias = .028;
  key.shadow.camera.left = -45;
  key.shadow.camera.right = 45;
  key.shadow.camera.top = 45;
  key.shadow.camera.bottom = -45;
  key.shadow.camera.near = .5;
  key.shadow.camera.far = 120;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight('#7dced3', 1.2);
  rim.name = 'teal-rim';
  rim.position.set(18, 10, -22);
  scene.add(rim);
  const crystalLight = new THREE.PointLight(palette.crystal, 4.2, 12, 2);
  crystalLight.name = 'crystal-fill';
  crystalLight.position.set(0, 3, -3);
  scene.add(crystalLight);
  return { hemi, key, rim, crystalLight };
}

export function createScene(canvas, { quality = 'high' } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.sortObjects = true;
  renderer.xr.enabled = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(66, 1, .045, 700);
  camera.name = 'arena-camera';
  camera.position.set(0, 6, 14);
  camera.lookAt(0, 2, 0);
  const rig = new THREE.Group();
  rig.name = 'xr-camera-rig';
  rig.add(camera);
  scene.add(rig);

  let currentQuality = QUALITY[quality] ? quality : 'high';
  let settings = QUALITY[currentQuality];
  let palette = DEFAULT_PALETTE;
  let mapId = null;
  let horizon = null;
  const lights = createLighting(scene, palette);
  const foundry = new Foundry(makeMaterials());
  const entityRoot = new THREE.Group();
  entityRoot.name = 'arena-entities';
  scene.add(entityRoot);
  const ropeRoot = new THREE.Group();
  ropeRoot.name = 'grapple-ropes';
  scene.add(ropeRoot);

  const records = new Map();
  const ropes = new Map();
  const heals = new Map();
  const seenEvents = new Set();
  const seenEventOrder = [];
  const attacks = new Map();
  let elapsed = 0;
  let lastTick, lastTime, lastMode;
  let shakeEnergy = 0;
  let disposed = false;
  let cameraFocus = null;
  let wasImmersive = false;
  const cameraPosition = new THREE.Vector3();
  const cameraLook = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const orbitEye = new THREE.Vector3();
  const mapCenter = new THREE.Vector3();
  const mapBounds = new THREE.Box3();
  let arenaSpan = 46;
  const ray = new THREE.Ray();
  const desiredQuaternion = new THREE.Quaternion();

  function applyMap(snapshot) {
    const nextId = String(snapshot?.map?.id ?? snapshot?.map ?? 'altar');
    if (nextId === mapId && horizon) return;
    if (mapId !== null) reset();
    mapId = nextId;
    if (horizon) horizon.dispose();
    const data = mapData(snapshot, mapId);
    palette = paletteFor(data.palette);
    scene.fog = new THREE.FogExp2(color(palette.fog), settings.fog);
    scene.background = color(palette.sky);
    lights.hemi.color.copy(mix(palette.sky, '#d2f1e2', .85));
    lights.hemi.groundColor.copy(mix(palette.shadow, '#86ada3', .77));
    lights.rim.color.copy(mix(palette.fog, '#81d5d7', .75));
    lights.crystalLight.color.set(palette.crystal);
    mapBounds.makeEmpty();
    for (const e of snapshot.entities ?? []) {
      if (e.kind !== 'terrain' || !e.p) continue;
      const size = sizeOf(e);
      readXYZ(e.p, V);
      W.set(size[0], size[1], size[2]).multiplyScalar(.5);
      mapBounds.expandByPoint(X.copy(V).sub(W));
      mapBounds.expandByPoint(X.copy(V).add(W));
    }
    if (mapBounds.isEmpty()) readXYZ(data.center ?? data.origin ?? data.bounds?.center, mapCenter);
    else mapBounds.getCenter(mapCenter);
    if (mapBounds.isEmpty()) readXYZ(data.bounds?.size ?? data.size, W, [46, 14, 46]);
    else mapBounds.getSize(W);
    arenaSpan = clamp(Math.max(W.x, W.z), 25, 190);
    const viewRadius = Math.max(26, arenaSpan * .59);
    const bound = Math.max(18, arenaSpan * .64);
    Object.assign(lights.key.shadow.camera, { left: -bound, right: bound, top: bound, bottom: -bound, far: bound * 5 });
    lights.key.shadow.camera.updateProjectionMatrix();
    lights.key.target.position.copy(mapCenter);
    lights.key.position.copy(mapCenter).addScaledVector(X.set(-.54, .83, .41), bound * 2.0);
    horizon = buildHorizon(foundry, palette, mapCenter, viewRadius, mapId);
    scene.add(horizon.root);
    horizon.root.renderOrder = -90;
  }

  function setQuality(next) {
    currentQuality = QUALITY[next] ? next : currentQuality;
    settings = QUALITY[currentQuality];
    if (!renderer.xr.isPresenting) renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, settings.pixelRatio));
    renderer.shadowMap.enabled = settings.shadow;
    lights.key.castShadow = settings.shadow;
    if (lights.key.shadow.mapSize.x !== settings.shadowSize) {
      lights.key.shadow.map?.dispose();
      lights.key.shadow.map = null;
      lights.key.shadow.mapSize.setScalar(settings.shadowSize);
    }
    if (scene.fog) scene.fog.density = settings.fog;
    for (const record of records.values()) {
      const lush = record.model.getObjectByName('lush');
      if (lush) lush.visible = currentQuality !== 'low';
    }
    horizon?.update(elapsed, camera.getWorldPosition(V), settings.horizon, renderer.getPixelRatio());
    return currentQuality;
  }

  function createRecord(entity, size) {
    const root = new THREE.Group();
    root.name = `entity:${entity.id}`;
    const built = buildEntity(foundry, entity, palette);
    root.add(built.model);
    root.scale.copy(built.scale);
    root.userData.kind = entity.kind;
    root.userData.style = entity.style;
    root.userData.model = built.model;
    root.position.fromArray(xyz(entity.p));
    setQuaternion(root.quaternion, entity.q);
    entityRoot.add(root);
    const half = new THREE.Vector3(...size).multiplyScalar(.5).addScalar(.11);
    const bounds = new THREE.Box3(half.clone().negate(), half);
    const record = { id: entity.id, kind: entity.kind, style: entity.style, shape: entity.shape, root, model: built.model, size, bounds,
      static: entity.mode === 'fixed' || entity.mode === 'static' || ['terrain', 'scenery', 'control', 'delivery'].includes(entity.kind), last: entity };
    const lush = record.model.getObjectByName('lush');
    if (lush) lush.visible = currentQuality !== 'low';
    records.set(entity.id, record);
    return record;
  }

  function removeRecord(record) {
    records.delete(record.id);
    disposeModel(record.root);
  }

  function updateRecord(record, entity, dt) {
    const root = record.root;
    readXYZ(entity.p, W);
    const snap = record.static || record.kind === 'projectile' || entity.meta?.tracked || W.distanceToSquared(root.position) > 20;
    if (snap) root.position.copy(W);
    else root.position.lerp(W, 1 - Math.exp(-Math.max(dt, .012) * 30));
    setQuaternion(Q, entity.q);
    if (snap) root.quaternion.copy(Q);
    else root.quaternion.slerp(Q, 1 - Math.exp(-Math.max(dt, .001) * 22));
    if (record.model.userData.orientToVelocity) {
      readXYZ(entity.v, X);
      if (X.lengthSq() > .0016 && !entity.meta?.held) {
        root.quaternion.copy(Q2.setFromUnitVectors(FORWARD, X.normalize()));
      }
    }
    const attack = attacks.get(entity.meta?.playerId ?? entity.id);
    if (entity.meta?.collapseAt && !record.warning) {
      const [w, h, d] = record.size;
      record.warning = new THREE.Mesh(new THREE.BoxGeometry(w, .035, d), glowMaterial('#ff571f', .5, { depthWrite: false }));
      record.warning.position.y = h / 2 + .045;
      root.add(record.warning);
    }
    if (record.warning) {
      record.warning.visible = Boolean(entity.meta?.collapseAt);
      record.warning.material.opacity = .42 + .22 * Math.sin(elapsed * 15);
    }
    record.hit = Number.isFinite(entity.hp) && Number.isFinite(record.last.hp) && entity.hp < record.last.hp ? 1 : Math.max(0, (record.hit ?? 0) - dt * 4.5);
    record.model.userData.animate?.(entity, elapsed, dt, record, attack);
    record.last = entity;
  }

  function updateRopes(entities) {
    const current = new Set();
    for (const entity of entities) {
      if (entity.kind !== 'knight' || !records.get(entity.id)?.root.visible) continue;
      const data = entity.meta?.grapple;
      const grapple = data?.anchor ?? data?.point ?? data?.p ?? data;
      if (!grapple || !xyz(grapple, [NaN, NaN, NaN]).every(Number.isFinite)) continue;
      current.add(entity.id);
      let rope = ropes.get(entity.id);
      if (!rope) {
        rope = makeRope();
        ropes.set(entity.id, rope);
        ropeRoot.add(rope.root);
      }
      const hand = records.get(entity.id)?.model.userData.arms?.[0]?.hand;
      if (hand) hand.getWorldPosition(rope.from);
      else readXYZ(entity.p, rope.from).addScaledVector(UP, .55);
      updateRope(rope, rope.from, readXYZ(grapple, rope.to), elapsed, entity.meta?.ropeLength);
    }
    for (const [id, rope] of ropes) {
      if (current.has(id)) continue;
      rope.root.visible = false;
      if (!records.has(id)) {
        disposeModel(rope.root);
        ropes.delete(id);
      }
    }
  }

  function processEvents(snapshot, view, focus) {
    for (const [beam, until] of heals) {
      beam.material.opacity = Math.min(1, (until - elapsed) * 4);
      if (elapsed >= until) { disposeModel(beam); heals.delete(beam); }
    }
    for (const event of snapshot?.events ?? []) {
      const key = event.id ?? `${event.tick}:${event.type}:${xyz(event.p).join(',')}`;
      if (seenEvents.has(key)) continue;
      seenEvents.add(key);
      seenEventOrder.push(key);
      if (Number.isFinite(event.tick) && Number.isFinite(snapshot.tick) && snapshot.tick - event.tick > 15) continue;
      if (event.type === 'heal') {
        const from = new THREE.Vector3(...event.data.origin), to = new THREE.Vector3(...event.p);
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, from.distanceTo(to), 6), glowMaterial('#63ffac', .9));
        beam.position.lerpVectors(from, to, .5);
        beam.quaternion.setFromUnitVectors(UP, to.sub(from).normalize());
        heals.set(beam, elapsed + event.data.duration);
        scene.add(beam);
      }
      if (event.type === 'hammer' && event.data?.owner != null) attacks.set(event.data.owner, { start: elapsed, charge: number(event.data.charge, 0) });
      if (!view.immersive && focus?.p && event.p) {
        const strength = { slam: .42, blast: .26, explosion: .30, hurt: .19, impact: .23, parry: .13, hammer: .11, stone: .085 }[event.type] ?? 0;
        if (strength > 0) {
          const distance = readXYZ(event.p, V).distanceTo(readXYZ(focus.p, W));
          if (distance < 11) signalImpact(strength * (1 - distance / 11) ** 2);
        }
      }
    }
    while (seenEventOrder.length > 384) seenEvents.delete(seenEventOrder.shift());
    for (const [key, attack] of attacks) if (elapsed - attack.start > .62) attacks.delete(key);
  }

  function focusTarget(snapshot, view) {
    const entityList = snapshot.entities ?? [];
    const player = snapshot.players?.find(item => item.id === view.playerId);
    const entityId = view.entityId ?? player?.entityId;
    const target = entityId == null ? null : entityList.find(entity => entity.id === entityId);
    if (target) return target;
    if (player?.role === 'titan' || view.immersive) return entityList.find(e => e.kind === 'head') ?? { id: 'titan:head', kind: 'head', p: snapshot.titan?.head ?? snapshot.titan?.origin, q: snapshot.titan?.q };
    if (player || view.overview) return null;
    return entityList.find(e => e.meta?.playerId != null && e.meta.playerId === view.playerId) ?? entityList.find(e => e.kind === 'knight') ?? null;
  }

  function avoidWalls(start, end, exclude) {
    Z.subVectors(end, start);
    const length = Z.length();
    if (length < .5) return;
    Z.multiplyScalar(1 / length);
    let nearest = length;
    for (const record of records.values()) {
      if (record.id === exclude || !record.root.visible || !['terrain', 'prop', 'plate'].includes(record.kind)) continue;
      const node = record.root;
      if (node.position.distanceToSquared(start) > (record.bounds.max.length() + length) ** 2) continue;
      Q.copy(node.quaternion).invert();
      ray.origin.copy(start).sub(node.position).applyQuaternion(Q);
      if (record.bounds.containsPoint(ray.origin)) continue;
      ray.direction.copy(Z).applyQuaternion(Q);
      if (ray.intersectBox(record.bounds, X)) {
        const distance = X.distanceTo(ray.origin);
        if (distance < nearest) nearest = distance;
      }
    }
    if (nearest < length) end.copy(start).addScaledVector(Z, clamp(nearest - .19, .10, length));
  }

  function updateCamera(snapshot, view, focus, dt) {
    if (view.immersive) {
      // XR owns rig translation and headset pose through xr.sample().
      rig.quaternion.identity();
      if (!renderer.xr.isPresenting) {
        readXYZ(snapshot.titan?.head ?? focus?.p ?? snapshot.titan?.origin, camera.position);
        camera.position.sub(rig.position);
        setQuaternion(camera.quaternion, snapshot.titan?.q ?? focus?.q);
      }
      wasImmersive = true;
      shakeEnergy = 0;
      return;
    }
    const overview = view.overview || !focus?.p;
    const focusId = overview ? 'overview' : focus.id;
    const yaw = overview ? number(view.overviewYaw, .48) : number(view.yaw, number(focus?.meta?.yaw));
    const pitch = clamp(number(view.pitch, .14), -1.15, 1.30);
    const titan = focus?.kind === 'head';
    const height = focus ? sizeOf(focus)[1] : 2.08;
    const horizontal = V.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    const shoulder = W.set(Math.cos(yaw), 0, -Math.sin(yaw));
    if (overview) {
      cameraLook.copy(mapCenter).addScaledVector(UP, 2.2);
      cameraPosition.copy(cameraLook).addScaledVector(horizontal, -clamp(arenaSpan * .83, 21, 84));
      cameraPosition.y += clamp(arenaSpan * .45, 12, 37);
    } else {
      readXYZ(focus.p, eye);
      eye.y += height * .245;
      const back = titan ? 5.6 : clamp(6.34 + (height - 2.08) * 1.25, 4.4, 7.2);
      orbitEye.copy(eye).addScaledVector(UP, .24);
      cameraPosition.copy(orbitEye).addScaledVector(horizontal, -back).addScaledVector(shoulder, titan ? 1.70 : 1.40);
      cameraPosition.y += titan ? 1.13 : .29 + Math.max(0, -Math.sin(pitch)) * 1.58;
      cameraLook.copy(eye).addScaledVector(horizontal, Math.cos(pitch) * 8.8).addScaledVector(UP, Math.sin(pitch) * 8.8);
      avoidWalls(orbitEye, cameraPosition, focus.id);
    }
    rig.position.set(0, 0, 0);
    rig.quaternion.identity();
    camera.scale.set(1, 1, 1);
    const snap = cameraFocus !== focusId || wasImmersive || camera.position.distanceToSquared(cameraPosition) > 84;
    camera.position.lerp(cameraPosition, snap ? 1 : 1 - Math.exp(-dt * 19));
    if (!overview) avoidWalls(orbitEye, camera.position, focus.id);
    desiredQuaternion.setFromRotationMatrix(M.lookAt(camera.position, cameraLook, UP));
    camera.quaternion.copy(desiredQuaternion);
    shakeEnergy *= Math.exp(-dt * 9);
    if (shakeEnergy > .002) {
      camera.position.x += Math.sin(elapsed * 56.2) * shakeEnergy * .22;
      camera.position.y += Math.cos(elapsed * 65.9) * shakeEnergy * .16;
    }
    cameraFocus = focusId;
    wasImmersive = false;
  }

  function update(snapshot, dt = .016, view = {}) {
    if (disposed || !snapshot) return;
    if ((Number.isFinite(snapshot.tick) && Number.isFinite(lastTick) && snapshot.tick < lastTick) ||
        (Number.isFinite(snapshot.time) && Number.isFinite(lastTime) && snapshot.time < lastTime) ||
        (lastMode != null && lastMode !== snapshot.mode)) reset();
    dt = clamp(number(dt, .016), 0, .1);
    elapsed += dt;
    applyMap(snapshot);
    lastTick = snapshot.tick;
    lastTime = snapshot.time;
    lastMode = snapshot.mode;
    const entities = Array.isArray(snapshot.entities) ? snapshot.entities : [];
    const focus = focusTarget(snapshot, view);
    const immersive = view.immersive || renderer.xr.isPresenting;
    const localHead = immersive && focus?.kind !== 'knight';
    const live = new Set();
    processEvents(snapshot, immersive === view.immersive ? view : { ...view, immersive }, focus);
    let core = null;
    for (const entity of entities) {
      if (entity?.id == null) continue;
      live.add(entity.id);
      const size = sizeOf(entity);
      let record = records.get(entity.id);
      if (!record || record.kind !== entity.kind || record.last.meta?.skin !== entity.meta?.skin || record.style !== entity.style || record.shape !== entity.shape || size.some((v, i) => v !== record.size[i])) {
        if (record) removeRecord(record);
        record = createRecord(entity, size);
      }
      record.root.visible = !(localHead && (entity.kind === 'head' || entity.kind === 'core' || entity.kind === 'plate'))
        && !(entity.meta?.invisible && entity.meta.playerId !== view.playerId);
      record.exposed = Boolean(snapshot.titan?.exposed);
      updateRecord(record, entity, dt);
      if (entity.kind === 'core') core = record.root;
    }
    for (const [id, record] of records) if (!live.has(id)) removeRecord(record);
    lights.crystalLight.visible = Boolean(core);
    if (core) core.getWorldPosition(lights.crystalLight.position);
    lights.crystalLight.intensity = snapshot.titan?.exposed ? 6.8 + Math.sin(elapsed * 5) * 1.3 : 3.2;
    updateRopes(entities);
    updateCamera(snapshot, immersive === view.immersive ? view : { ...view, immersive }, focus, dt);
    horizon?.update(elapsed, camera.getWorldPosition(V), settings.horizon, renderer.getPixelRatio());
  }

  function resize(width, height) {
    const w = width ?? (canvas?.clientWidth || canvas?.parentElement?.clientWidth || canvas?.width || 1);
    const h = height ?? (canvas?.clientHeight || canvas?.parentElement?.clientHeight || canvas?.height || 1);
    if (renderer.xr.isPresenting) return;
    const safeW = Math.max(1, w), safeH = Math.max(1, h);
    renderer.setSize(safeW, safeH, false);
    camera.aspect = safeW / safeH;
    camera.updateProjectionMatrix();
  }

  function signalImpact(amount = 1) { shakeEnergy = Math.min(1.2, shakeEnergy + Math.max(0, number(amount, 0))); }

  function reset() {
    for (const record of records.values()) disposeModel(record.root);
    records.clear();
    for (const rope of ropes.values()) disposeModel(rope.root);
    ropes.clear();
    for (const beam of heals.keys()) disposeModel(beam);
    heals.clear();
    seenEvents.clear();
    seenEventOrder.length = 0;
    attacks.clear();
    cameraFocus = null;
    lights.crystalLight.visible = false;
    lastTick = lastTime = lastMode = undefined;
    elapsed = shakeEnergy = 0;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    reset();
    horizon?.dispose();
    for (const material of Object.values(foundry.materials)) material.dispose();
    foundry.dispose();
    lights.key.shadow.dispose();
    renderer.setAnimationLoop(null);
    renderer.dispose();
  }

  setQuality(currentQuality);
  resize();
  return { renderer, scene, camera, rig, update, resize, setQuality, dispose, reset, signalImpact };
}
