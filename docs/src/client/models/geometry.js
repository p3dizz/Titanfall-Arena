import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const number = (value, fallback = 0) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
export const styleOf = entity => `${entity?.style ?? ''} ${entity?.label ?? ''}`.toLowerCase();

export function readXYZ(value, target, fallback = [0, 0, 0]) {
  if (typeof value === 'number') return target.set(value, value, value);
  return target.set(number(value?.[0] ?? value?.x, fallback[0]), number(value?.[1] ?? value?.y, fallback[1]), number(value?.[2] ?? value?.z, fallback[2]));
}

export function hash(value) {
  const text = String(value);
  let seed = 2166136261;
  for (let i = 0; i < text.length; i++) seed = Math.imul(seed ^ text.charCodeAt(i), 16777619);
  return seed >>> 0;
}

export function rng(value) {
  let seed = typeof value === 'number' ? value : hash(value);
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ seed >>> 15, seed | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const colorCache = new Map();
export function color(value) {
  if (value?.isColor) return value;
  let cached = colorCache.get(value);
  if (!cached) {
    cached = new THREE.Color(value);
    colorCache.set(value, cached);
  }
  return cached;
}

export const tint = (value, amount) => color(value).clone().multiplyScalar(amount);
export const mix = (a, b, amount) => color(a).clone().lerp(color(b), amount);

const outline = [ [.5, -.34], [.5, .34], [.34, .5], [-.34, .5], [-.5, .34], [-.5, -.34], [-.34, -.5], [.34, -.5] ];

function polyhedron(rings, top = true, bottom = true) {
  const vertices = [];
  const sides = rings[0].length;
  for (let h = 0; h < rings.length - 1; h++) {
    for (let i = 0; i < sides; i++) {
      const n = (i + 1) % sides;
      vertices.push(...rings[h][i], ...rings[h + 1][i], ...rings[h + 1][n], ...rings[h][i], ...rings[h + 1][n], ...rings[h][n]);
    }
  }
  const last = rings[rings.length - 1];
  for (let i = 1; i < sides - 1; i++) {
    if (top) vertices.push(...last[0], ...last[i + 1], ...last[i]);
    if (bottom) vertices.push(...rings[0][0], ...rings[0][i], ...rings[0][i + 1]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const shapeBuilders = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  bevel: () => polyhedron([[-.5, .76], [-.32, 1], [.31, 1], [.5, .81]].map(([y, scale]) => outline.map(([x, z]) => [x * scale, y, z * scale]))),
  slab: () => polyhedron([[-.5, .91], [.25, 1], [.5, .91]].map(([y, scale]) => outline.map(([x, z]) => [x * scale, y, z * scale]))),
  crystal: () => {
    const section = Array.from({ length: 6 }, (_, i) => [Math.cos(i * TAU / 6) * .5, Math.sin(i * TAU / 6) * .5]);
    return polyhedron([[-.5, .13, -.07], [-.24, .92, -.02], [.19, 1, 0], [.5, .02, .13]].map(([y, scale, shift]) => section.map(([x, z]) => [x * scale + shift, y, z * scale])));
  },
  ico: () => new THREE.IcosahedronGeometry(.55, 0),
  ico2: () => new THREE.IcosahedronGeometry(.52, 1),
  oct: () => new THREE.OctahedronGeometry(.56, 0),
  hex: () => new THREE.CylinderGeometry(.5, .5, 1, 6, 1),
  taper: () => new THREE.CylinderGeometry(.36, .5, 1, 6, 1),
  pin: () => new THREE.CylinderGeometry(.5, .5, 1, 5, 1),
  cone: () => new THREE.ConeGeometry(.5, 1, 6, 1),
  ring: () => new THREE.TorusGeometry(.45, .036, 4, 36),
  thinRing: () => new THREE.TorusGeometry(.47, .015, 4, 36),
  quadRing: () => new THREE.TorusGeometry(.44, .043, 4, 8),
};

export function makeMaterials() {
  const materials = {
    solid: new THREE.MeshLambertMaterial({ vertexColors: true }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    cloth: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    distant: new THREE.MeshLambertMaterial({ vertexColors: true }),
  };
  return materials;
}

// Build each rigid piece into one draw per surface type. All paint is vertex color,
// so jointed figures can share the finished geometry without sharing their poses.
export class Foundry {
  constructor(materials) {
    this.materials = materials;
    this.shapes = new Map();
  }

  shape(name) {
    if (!this.shapes.has(name)) {
      const source = shapeBuilders[name]();
      const geometry = source.index ? source.toNonIndexed() : source;
      if (source !== geometry) source.dispose();
      this.shapes.set(name, geometry);
    }
    return this.shapes.get(name);
  }

  paint() { return new Paint(this); }

  dispose() {
    for (const geometry of this.shapes.values()) geometry.dispose();
    this.shapes.clear();
  }
}

const p = new THREE.Vector3();
const n = new THREE.Vector3();
const edgeA = new THREE.Vector3();
const edgeB = new THREE.Vector3();
const translation = new THREE.Vector3();
const scale = new THREE.Vector3();
const rotation = new THREE.Euler();
const q = new THREE.Quaternion();
const matrix = new THREE.Matrix4();
const normalMatrix = new THREE.Matrix3();
const up = new THREE.Vector3(0, 1, 0);

class Paint {
  constructor(foundry) {
    this.foundry = foundry;
    this.data = new Map();
  }

  bucket(surface) {
    if (!this.data.has(surface)) this.data.set(surface, { points: [], normals: [], colors: [] });
    return this.data.get(surface);
  }

  part(shape, hue, at, dims, euler = [0, 0, 0], surface = 'solid', variation = 0) {
    rotation.set(euler[0], euler[1], euler[2]);
    q.setFromEuler(rotation);
    translation.fromArray(at);
    scale.fromArray(dims);
    return this.stamp(shape, hue, surface, variation);
  }

  rod(hue, start, end, width, surface = 'solid', shape = 'pin') {
    translation.fromArray(start);
    edgeA.fromArray(end);
    edgeB.subVectors(edgeA, translation);
    const length = edgeB.length();
    if (length < .0001) return this;
    translation.addScaledVector(edgeB, .5);
    q.setFromUnitVectors(up, edgeB.multiplyScalar(1 / length));
    scale.set(width, length, width);
    return this.stamp(shape, hue, surface, 0);
  }

  stamp(shape, hue, surface, variation) {
    matrix.compose(translation, q, scale);
    normalMatrix.getNormalMatrix(matrix);
    const geo = this.foundry.shape(shape);
    const positions = geo.attributes.position;
    const normals = geo.attributes.normal;
    const out = this.bucket(surface);
    const c = color(hue);
    for (let i = 0; i < positions.count; i++) {
      const shade = variation ? 1 + variation * (((Math.floor(i / 3) * 13) % 11) / 5 - 1) : 1;
      p.fromBufferAttribute(positions, i).applyMatrix4(matrix);
      n.fromBufferAttribute(normals, i).applyNormalMatrix(normalMatrix);
      out.points.push(p.x, p.y, p.z);
      out.normals.push(n.x, n.y, n.z);
      out.colors.push(c.r * shade, c.g * shade, c.b * shade);
    }
    return this;
  }

  triangle(hue, a, b, c, surface = 'solid') {
    p.fromArray(a);
    edgeA.fromArray(b).sub(p);
    edgeB.fromArray(c).sub(p);
    n.crossVectors(edgeA, edgeB).normalize();
    const out = this.bucket(surface);
    const tones = Array.isArray(hue) ? hue : [hue, hue, hue];
    for (const [i, point] of [a, b, c].entries()) {
      const tone = color(tones[i]);
      out.points.push(...point);
      out.normals.push(n.x, n.y, n.z);
      out.colors.push(tone.r, tone.g, tone.b);
    }
    return this;
  }

  quad(hue, a, b, c, d, surface = 'solid') {
    return this.triangle(hue, a, b, c, surface).triangle(hue, a, c, d, surface);
  }

  into(group = new THREE.Group(), { shadow = true, receive = true } = {}) {
    for (const [surface, data] of this.data) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.points, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(data.normals, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(data.colors, 3));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, this.foundry.materials[surface]);
      mesh.castShadow = shadow && surface !== 'glow' && surface !== 'distant';
      mesh.receiveShadow = receive && surface !== 'glow' && surface !== 'distant';
      group.add(mesh);
    }
    return group;
  }
}

export function joint(parent, name, at = [0, 0, 0]) {
  const group = new THREE.Group();
  group.name = name;
  group.position.fromArray(at);
  parent.add(group);
  return group;
}

export function disposeGeometry(root, keep) {
  const geometries = new Set();
  root.traverse(obj => { if (obj.geometry && !keep?.has(obj.geometry)) geometries.add(obj.geometry); });
  for (const geo of geometries) geo.dispose();
}
