import * as THREE from 'three';

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const EAST = new THREE.Vector3(1, 0, 0);
const FRONT = new THREE.Vector3(0, 0, 1);
const IDENTITY = new THREE.Quaternion();
const RECENT = 1024;
const QUALITY = {
  low:    { ground: 18, chips: 56,  dust: 34, glow: 58,  density: .46, voices: 8,  layers: 2, minor: 12, major: 14, detail: 0 },
  medium: { ground: 30, chips: 104, dust: 56, glow: 104, density: .74, voices: 14, layers: 3, minor: 18, major: 20, detail: 1 },
  high:   { ground: 44, chips: 172, dust: 88, glow: 166, density: 1,   voices: 22, layers: 5, minor: 24, major: 28, detail: 2 },
};
const C = Object.fromEntries(Object.entries({
  chalk: 0xb3a698, clay: 0x897b72, dust: 0xb4a193, smoke: 0x71636b,
  amber: 0xffb477, flame: 0xff6938, ivory: 0xffe9bd,
  lime: 0x5dff80, mint: 0xc7ffb8, jade: 0x22b779,
  cyan: 0x66eaff, blue: 0x5caafb, lilac: 0xb6a0ff,
  mauve: 0xd06d91, cool: 0xa0b6c3,
}).map(([key, hex]) => [key, new THREE.Color(hex)]));

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const number = (v, fallback) => Number.isFinite(v) ? v : fallback;
const mix = (a, b, t) => a + (b - a) * t;

function xyz(value, out) {
  const x = value?.[0] ?? value?.x, y = value?.[1] ?? value?.y, z = value?.[2] ?? value?.z;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;
  out.set(x, y, z);
  return true;
}

function rng(seed) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}

// Two channels give each branching fracture a dark cut and a soft hot edge.
function fractureTexture() {
  const size = 128, center = size * .5;
  const pixels = new Uint8Array(size * size * 4);
  const random = rng(0x2fdae34d);
  function cut(ax, ay, bx, by, width) {
    const dx = bx - ax, dy = by - ay, length2 = dx * dx + dy * dy;
    const fringe = 2 + width;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - fringe));
    const x1 = Math.min(size - 1, Math.ceil(Math.max(ax, bx) + fringe));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - fringe));
    const y1 = Math.min(size - 1, Math.ceil(Math.max(ay, by) + fringe));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + .5 - ax, py = y + .5 - ay;
      const f = clamp((px * dx + py * dy) / length2, 0, 1);
      const d = Math.hypot(px - dx * f, py - dy * f);
      const i = (y * size + x) * 4;
      pixels[i] = Math.max(pixels[i], 255 * clamp(width + .55 - d, 0, 1));
      pixels[i + 1] = Math.max(pixels[i + 1], 220 * clamp(1 - d / fringe, 0, 1));
    }
  }
  for (let ray = 0; ray < 8; ray++) {
    const a = (ray + random() * .65) * TAU / 8, length = 31 + random() * 26;
    const dx = Math.cos(a), dy = Math.sin(a);
    let x = center + dx * 2, y = center + dy * 2;
    for (let joint = 1; joint <= 6; joint++) {
      const distance = (joint - .40 + random() * .62) * length / 6;
      const jog = (random() - .5) * (3 + joint * 1.3);
      const nx = center + dx * distance - dy * jog;
      const ny = center + dy * distance + dx * jog;
      cut(x, y, nx, ny, mix(1.28, .18, joint / 7));
      x = nx; y = ny;
      if (joint === 2 || (joint === 4 && ray % 2 === 0)) {
        let fx = x, fy = y, angle = a + (random() < .5 ? -1 : 1) * (.53 + random() * .4);
        for (let fork = 0; fork < 3; fork++) {
          const step = 3.4 + random() * 4.5;
          const tx = fx + Math.cos(angle) * step, ty = fy + Math.sin(angle) * step;
          cut(fx, fy, tx, ty, .62 - fork * .145);
          fx = tx; fy = ty; angle += (random() - .5) * .68;
        }
      }
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Sharing one batch keeps both surface effects in one draw. Ring instances
// rasterize an annulus instead of running the shader over the whole impact.
function surfaceGeometry() {
  const sides = 44, vertices = 4 + (sides + 1) * 2;
  const positions = new Float32Array(vertices * 3), uvs = new Float32Array(vertices * 2);
  const decal = new Float32Array(vertices);
  const indices = [0, 1, 2, 0, 2, 3];
  function point(i, x, y) {
    positions[i * 3] = x; positions[i * 3 + 1] = y;
    uvs[i * 2] = x * .5 + .5; uvs[i * 2 + 1] = y * .5 + .5;
  }
  point(0, -1, -1); point(1, 1, -1); point(2, 1, 1); point(3, -1, 1);
  decal.fill(1, 0, 4);
  for (let i = 0; i <= sides; i++) {
    const a = TAU * i / sides, x = Math.cos(a), y = Math.sin(a), n = 4 + i * 2;
    point(n, .61 * x, .61 * y); point(n + 1, x, y);
    if (i < sides) indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aDecal', new THREE.BufferAttribute(decal, 1));
  geometry.setIndex(indices);
  return geometry;
}

const VARYINGS = `
  varying vec2 vUvFx;
  varying vec3 vTint;
  varying vec4 vFx;
`;
const OUTPUT = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
const groundMaterial = cracks => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  uniforms: { cracks: { value: cracks } },
  vertexShader: `
    ${VARYINGS}
    attribute vec4 aFx;
    attribute float aDecal;
    void main() {
      vUvFx = uv;
      vTint = instanceColor;
      vFx = aFx;
      if ((aFx.z == 1.0) == (aDecal > 0.5)) {
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      } else gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }
  `,
  fragmentShader: `
    ${VARYINGS}
    uniform sampler2D cracks;
    void main() {
      vec2 p = vUvFx * 2.0 - 1.0;
      float r = length(p);
      float alpha;
      vec3 tint;
      if (vFx.z == 1.0) {
        vec2 coord = vec2(vFx.w > 0.5 ? 1.0 - vUvFx.x : vUvFx.x, vUvFx.y);
        vec2 cut = texture2D(cracks, coord).rg;
        float heat = 1.0 - smoothstep(0.0, 0.37, vFx.y);
        float grow = 1.0 - smoothstep(0.08, 0.32, r - vFx.y * 4.8);
        tint = mix(vec3(0.013, 0.011, 0.014), vTint * (1.05 - cut.r * 0.42), heat);
        alpha = max(cut.r * 0.83, cut.g * heat * 0.55) * grow;
      } else {
        float aa = clamp(fwidth(r) * 0.8, 0.003, 0.067);
        float thin = mix(0.026, 0.012, vFx.y);
        float front = 1.0 - smoothstep(thin, thin + aa, abs(r - 0.87));
        float flank = 1.0 - smoothstep(thin * 1.7, thin * 3.5 + aa, abs(r - 0.847));
        float inner = 1.0 - smoothstep(0.009, 0.009 + aa, abs(r - 0.74));
        float angle = atan(p.y, p.x + 0.000001);
        float roughness = 0.85 + 0.15 * sin(angle * 17.0 + sin(angle * 9.0) + vFx.w * 9.0);
        if (vFx.z == 2.0) inner *= smoothstep(-0.38, 0.4, cos(angle * 8.0 - vFx.y * 5.0));
        alpha = (front * 0.88 + flank * 0.20 + inner * 0.19) * roughness;
        tint = vTint * (0.74 + front * 0.52);
      }
      alpha *= vFx.x;
      if (alpha < 0.008) discard;
      gl_FragColor = vec4(tint, alpha);
      ${OUTPUT}
    }
  `,
});

const chipMaterial = () => new THREE.ShaderMaterial({
  vertexShader: `
    varying vec3 vChip;
    attribute vec4 aFx;
    void main() {
      mat3 body = mat3(instanceMatrix);
      vec3 n = normalize(body * (normal / vec3(dot(body[0], body[0]), dot(body[1], body[1]), dot(body[2], body[2]))));
      float face = 0.53 + 0.48 * max(0.0, dot(n, vec3(0.36, 0.87, 0.34)));
      float edge = pow(1.0 - abs(n.y), 3.0) * aFx.x * 0.28;
      vChip = instanceColor * (face + aFx.x * 0.45) + vec3(0.47, 0.68, 0.52) * edge;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    varying vec3 vChip;
    void main() {
      gl_FragColor = vec4(vChip, 1.0);
      ${OUTPUT}
    }
  `,
});

// Build billboards in view space so particles face each XR eye independently.
const billboard = glow => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
  toneMapped: !glow,
  vertexShader: `
    ${VARYINGS}
    attribute vec4 aFx;
    void main() {
      vUvFx = uv;
      vTint = instanceColor;
      vFx = aFx;
      vec4 center = modelViewMatrix * instanceMatrix[3];
      float width = length(instanceMatrix[0].xyz);
      float height = length(instanceMatrix[1].xyz);
      float a = aFx.w * 6.2831853 + aFx.y * 0.65;
      vec2 axis = vec2(cos(a), sin(a));
      if (aFx.z == 1.0) {
        vec2 along = (modelViewMatrix * vec4(instanceMatrix[0].xyz, 0.0)).xy;
        float projected = length(along);
        if (projected > 0.0001) axis = along / projected;
        width = max(projected, height);
      }
      center.xy += axis * position.x * width + vec2(-axis.y, axis.x) * position.y * height;
      gl_Position = projectionMatrix * center;
    }
  `,
  fragmentShader: glow ? `
    ${VARYINGS}
    void main() {
      vec2 p = vUvFx * 2.0 - 1.0;
      float light;
      float halo;
      if (vFx.z == 1.0) {
        float taper = max(0.0, 1.0 - abs(p.x));
        float ribbon = abs(p.y) / max(0.08, taper);
        light = (1.0 - smoothstep(0.04, 0.45, ribbon)) * sqrt(taper);
        halo = (1.0 - smoothstep(0.16, 1.0, ribbon)) * taper;
      } else {
        float r2 = dot(p, p);
        light = pow(max(0.0, 1.0 - r2 * 2.7), 2.8);
        halo = pow(max(0.0, 1.0 - r2), 2.3);
      }
      float alpha = (light * 0.72 + halo * 0.43) * vFx.x;
      if (alpha < 0.007) discard;
      gl_FragColor = vec4(mix(vTint, vec3(1.0), light * 0.42), alpha);
      ${OUTPUT}
    }
  ` : `
    ${VARYINGS}
    float puff(vec2 p) {
      return 1.0 - smoothstep(0.05, 1.0, dot(p, p));
    }
    void main() {
      vec2 p = vUvFx * 2.0 - 1.0;
      float edge = puff(p);
      float clouds = 0.50 * puff(p * 1.21 + vec2(-0.09, 0.12));
      clouds += 0.31 * puff(p * 1.8 + vec2(0.60, -0.45));
      clouds += 0.33 * puff(p * 1.7 + vec2(-0.48, -0.58));
      float alpha = vFx.x * edge * clouds;
      if (alpha < 0.006) discard;
      gl_FragColor = vec4(vTint * (0.85 + clouds * 0.21), alpha);
      ${OUTPUT}
    }
  `,
});

function makeBatch(parent, name, geometry, material, max, order = 0) {
  const mesh = new THREE.InstancedMesh(geometry, material, max);
  const effects = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aFx', effects);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const dynamic = [mesh.instanceMatrix, mesh.instanceColor, effects];
  mesh.name = `fx:${name}`;
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  mesh.renderOrder = order;
  parent.add(mesh);

  const states = Array.from({ length: max }, () => ({
    p: new THREE.Vector3(), v: new THREE.Vector3(), axis: new THREE.Vector3(), color: new THREE.Color(),
    age: 0, life: 1, size: 1, width: 1, kind: 0, angle: 0, spin: 0, seed: 0, alpha: 1,
    floor: -Infinity, gravity: 0, drift: 0,
  }));
  return {
    states, count: 0, cursor: 0,
    take(limit) { return states[this.count < limit ? this.count++ : this.cursor++ % limit]; },
    remove(i) {
      const expired = states[i];
      states[i] = states[--this.count];
      states[this.count] = expired;
    },
    write(i, matrix, color, alpha, phase, kind, seed) {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color);
      effects.setXYZW(i, alpha, phase, kind, seed);
    },
    sync() {
      mesh.count = this.count;
      mesh.visible = this.count !== 0;
      if (!this.count) return;
      for (const attribute of dynamic) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, this.count * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

const tone = (wave, from, to, time, level, delay = 0, attack = .006) => ({ wave, from, to, time, level, delay, attack });
const noise = (filter, from, to, time, level, delay = 0, attack = .004, q = .9) => ({ filter, from, to, time, level, delay, attack, q });
const sound = (range, rank, ...layers) => ({ range, rank, layers });

// Short, original synth patches. Drops in filter cutoff carry the weight of an
// impact; staggered, inharmonic partials distinguish plate, crystal and air.
const SOUNDS = {
  step: sound(24, 0,
    noise('bandpass', 1140, 360, .12, .19), tone('sine', 116, 57, .10, .14),
    noise('highpass', 2270, 780, .105, .04, .024)),
  stone: sound(58, 1,
    noise('bandpass', 1950, 410, .19, .32, 0, .003, 1.05), tone('triangle', 173, 72, .16, .10),
    noise('bandpass', 2640, 990, .12, .13, .034, .002, 1.8), noise('bandpass', 1350, 590, .19, .09, .081)),
  slam: sound(112, 3,
    tone('sine', 79, 34, .70, .53, 0, .009), noise('lowpass', 1280, 108, .75, .53, 0, .009),
    noise('bandpass', 2290, 420, .27, .34, 0, .003), tone('triangle', 135, 49, .47, .19, .012),
    noise('bandpass', 860, 220, .63, .26, .068, .016)),
  warp: sound(74, 3,
    tone('sine', 164, 898, .44, .21, 0, .048), noise('bandpass', 430, 4250, .47, .23, 0, .075, 1.45),
    tone('triangle', 284, 156, .40, .13, .115, .026), tone('sine', 682, 405, .38, .11, .165, .026),
    noise('lowpass', 490, 137, .46, .19, .065, .039)),
  grab: sound(34, 1,
    noise('bandpass', 1460, 520, .12, .17, 0, .003, 1.65), tone('triangle', 277, 113, .16, .16),
    noise('bandpass', 730, 410, .091, .10, .045)),
  throw: sound(54, 1,
    noise('bandpass', 530, 2020, .26, .32, 0, .036), tone('triangle', 133, 65, .21, .12, .045),
    noise('highpass', 2330, 1130, .13, .11, .041)),
  parry: sound(68, 2,
    tone('triangle', 885, 710, .29, .24, 0, .003), noise('bandpass', 4490, 1340, .16, .32, 0, .002, 1.35),
    tone('sine', 1719, 1508, .24, .13, .012), tone('sine', 2376, 2190, .27, .08, .032),
    tone('triangle', 136, 62, .15, .12)),
  core: sound(92, 3,
    tone('sine', 846, 646, .36, .26), noise('bandpass', 4870, 870, .38, .31, 0, .007, 1.5),
    tone('sine', 1279, 1076, .39, .15, .018), tone('sine', 1947, 1810, .48, .10, .044),
    tone('triangle', 170, 64, .28, .15, .016)),
  death: sound(72, 2,
    tone('triangle', 225, 56, .52, .23, 0, .019), noise('bandpass', 1420, 270, .58, .24, .015, .03),
    tone('sine', 522, 190, .35, .13, .05), tone('sine', 97, 33, .51, .17, .023)),
  jump: sound(31, 0,
    noise('bandpass', 780, 2040, .18, .18, 0, .016), tone('sine', 137, 238, .16, .11),
    noise('lowpass', 820, 150, .12, .11)),
  grapple: sound(43, 1,
    noise('bandpass', 2250, 635, .25, .21, 0, .01, 1.45), tone('triangle', 434, 816, .19, .13),
    tone('sine', 1120, 680, .15, .10, .048)),
  hurt: sound(31, 0,
    noise('bandpass', 1080, 343, .14, .20, 0, .003), tone('sine', 164, 64, .18, .14),
    noise('highpass', 2800, 1400, .08, .08)),
  hammer: sound(50, 1,
    noise('bandpass', 560, 1760, .25, .32, 0, .041, .65), tone('triangle', 157, 69, .18, .14, .033),
    tone('sine', 1273, 830, .17, .10, .051), noise('bandpass', 2910, 1220, .12, .09, .071)),
  launch: sound(66, 2,
    noise('bandpass', 2170, 631, .31, .36, 0, .005, .7), tone('triangle', 126, 323, .25, .16, .009, .016),
    noise('lowpass', 704, 142, .38, .24, .011, .008), tone('sine', 852, 502, .31, .10, .044)),
  explosion: sound(112, 3,
    noise('lowpass', 3170, 135, .70, .65, 0, .006, .66), tone('sine', 101, 29, .75, .53, 0, .009),
    noise('highpass', 1460, 1030, .23, .31, 0, .002), noise('bandpass', 920, 216, .72, .29, .065, .015),
    noise('bandpass', 2350, 830, .34, .15, .17, .008, 2.2)),
  cannon: sound(98, 3,
    tone('sine', 136, 42, .50, .45, 0, .004), noise('lowpass', 4040, 178, .43, .57, 0, .003),
    tone('triangle', 240, 88, .39, .22, .016), noise('bandpass', 1455, 580, .28, .20, .058, .01),
    noise('bandpass', 460, 190, .47, .21, .11, .017)),
  pickup: sound(44, 2,
    tone('sine', 595, 613, .26, .17, 0, .014), tone('triangle', 884, 903, .34, .14, .032, .018),
    tone('sine', 1191, 1155, .38, .14, .074, .015), noise('bandpass', 2480, 4070, .18, .07, .007, .009)),
  objective: sound(102, 3,
    tone('sine', 299, 304, .48, .21, 0, .039), tone('triangle', 450, 451, .50, .19, .070, .036),
    tone('sine', 681, 676, .57, .19, .145, .035), tone('sine', 897, 912, .53, .11, .21, .041),
    noise('bandpass', 1180, 2780, .43, .12, .02, .066)),
  respawn: sound(64, 2,
    tone('triangle', 185, 567, .44, .21, 0, .047), tone('sine', 420, 846, .48, .18, .05, .040),
    noise('bandpass', 640, 3140, .38, .18, 0, .056, 1.5), tone('sine', 1132, 1114, .34, .12, .122, .032)),
};

function createAudio(random, initialVolume, rangeScale) {
  const voices = [];
  let level = initialVolume, context, master, limiter, noiseBuffer, resuming, disposed = false;

  function unlock() {
    if (disposed) return;
    if (!context) {
      const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!Audio) return;
      try {
        context = new Audio();
        master = context.createGain();
        master.gain.value = level * .74;
        limiter = context.createDynamicsCompressor();
        limiter.threshold.value = -18;
        limiter.knee.value = 14;
        limiter.ratio.value = 4.5;
        limiter.attack.value = .004;
        limiter.release.value = .24;
        limiter.connect(master);
        master.connect(context.destination);
      } catch {
        context?.close()?.catch(() => {});
        context = undefined;
        return;
      }
    }
    if (context.state !== 'running' && !resuming) {
      try {
        // resume() itself runs synchronously in the calling user gesture.
        resuming = Promise.resolve(context.resume()).catch(() => {}).finally(() => { resuming = undefined; });
      } catch { return; }
    }
    return resuming;
  }

  function makeNoise() {
    const frames = Math.ceil(context.sampleRate * 1.45);
    const buffer = context.createBuffer(1, frames, context.sampleRate);
    const samples = buffer.getChannelData(0);
    const prng = rng(0xa9129dcf);
    let warm = 0;
    for (let i = 0; i < frames; i++) {
      const white = prng() * 2 - 1;
      warm = warm * .81 + white * .19;
      samples[i] = white * .81 + warm * .19;
    }
    return buffer;
  }

  function release(voice, interrupt = false) {
    if (!voice.until) return;
    for (const layer of voice.layers) {
      if (interrupt) try { layer.source.stop(); } catch { /* Already finished. */ }
      layer.source.disconnect();
      layer.filter?.disconnect();
      layer.envelope.disconnect();
    }
    voice.layers.length = 0;
    voice.pan.disconnect();
    voice.until = 0;
  }

  function nextVoice(now, limit, score) {
    let free, weakest, active = 0;
    for (const voice of voices) {
      if (voice.until && voice.until <= now) release(voice);
      if (!voice.until) free ??= voice;
      else {
        active++;
        if (!weakest || voice.score < weakest.score || (voice.score === weakest.score && voice.until < weakest.until)) weakest = voice;
      }
    }
    if (active >= limit) {
      if (active > limit || weakest.score >= score) return;
      release(weakest, true);
      return weakest;
    }
    if (free) return free;
    const pan = context.createPanner();
    pan.distanceModel = 'inverse';
    pan.rolloffFactor = 1.05;
    const voice = { pan, score, layers: [], until: 0 };
    voices.push(voice);
    return voice;
  }

  function synth(voice, layer, now, pitch, amp, length) {
    const start = now + layer.delay * length;
    const end = start + layer.time * length;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(.0001, start);
    envelope.gain.linearRampToValueAtTime(Math.max(.0002, layer.level * amp), start + layer.attack * length);
    envelope.gain.exponentialRampToValueAtTime(.0001, end);
    envelope.connect(voice.pan);
    let source, filter;
    if (layer.wave) {
      source = context.createOscillator();
      source.type = layer.wave;
      source.frequency.setValueAtTime(layer.from * pitch, start);
      source.frequency.exponentialRampToValueAtTime(layer.to * pitch, end);
      source.connect(envelope);
      source.start(start);
    } else {
      noiseBuffer ??= makeNoise();
      source = context.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;
      filter = context.createBiquadFilter();
      filter.type = layer.filter;
      filter.Q.value = layer.q;
      filter.frequency.setValueAtTime(layer.from * pitch, start);
      filter.frequency.exponentialRampToValueAtTime(layer.to * pitch, end);
      source.connect(filter);
      filter.connect(envelope);
      source.start(start, random() * noiseBuffer.duration);
    }
    source.stop(end + .013);
    voice.until = Math.max(voice.until, end + .019);
    voice.layers.push({ source, filter, envelope });
  }

  function play(type, recipe, p, distance, amp, data, quality, immersive) {
    if (disposed || context?.state !== 'running' || level <= 0.001) return;
    const range = recipe.range * rangeScale;
    if (distance >= range) return;
    const now = context.currentTime;
    const score = recipe.rank * .65 + amp * .35 + (1 - distance / range) * .86;
    const voice = nextVoice(now, quality.voices, score);
    if (!voice) return;
    voice.score = score;
    const { pan } = voice;
    pan.panningModel = quality.detail === 2 && (!immersive || recipe.rank >= 2) ? 'HRTF' : 'equalpower';
    pan.refDistance = clamp(recipe.range * .072, 1.7, 7.5);
    pan.maxDistance = range + 1;
    if (pan.positionX) {
      pan.positionX.value = p.x; pan.positionY.value = p.y; pan.positionZ.value = p.z;
    } else pan.setPosition(p.x, p.y, p.z);
    pan.connect(limiter);
    const melodic = type === 'pickup' || type === 'objective' || type === 'respawn';
    let pitch = melodic ? .984 + random() * .032 : .88 + random() * .24;
    let length = .86 + random() * .28;
    if (type === 'step') {
      pitch *= data.land ? .72 : data.sprint ? 1.11 : 1;
      if (data.surface === 'metal') pitch *= 1.42;
      length *= data.land ? 1.33 : .83;
    } else if (type === 'stone' && data.recovered) {
      pitch *= 1.4; length *= .64;
    } else if (type === 'slam' || type === 'explosion') pitch *= clamp(1.09 - amp * .15, .83, 1.03);
    else if (type === 'hammer') length *= 1 + clamp(number(data.charge, 0), 0, 1) * .18;
    else if (type === 'launch' && data.weapon === 'cannon') { amp *= .27; pitch *= 1.26; length *= .65; }
    else if (type === 'grapple' && data.active === false) { amp *= .53; length *= .55; }
    else if (type === 'death' && data.kind === 'titan') { pitch *= .67; length *= 1.38; }
    else if (type === 'core' && data.hp === 0) { length *= 1.41; pitch *= .82; }
    amp *= clamp((1 - distance / range) * 4, 0, 1);
    const count = Math.min(recipe.layers.length, quality.layers);
    for (let i = 0; i < count; i++) synth(voice, recipe.layers[i], now, pitch, amp, length);
  }

  function update(position, forward, up, ready) {
    if (!context) return;
    const { currentTime, listener } = context;
    for (const voice of voices) if (voice.until && voice.until <= currentTime) release(voice);
    if (!ready || context.state !== 'running') return;
    if (listener.positionX) {
      listener.positionX.value = position.x; listener.positionY.value = position.y; listener.positionZ.value = position.z;
      listener.forwardX.value = forward.x; listener.forwardY.value = forward.y; listener.forwardZ.value = forward.z;
      listener.upX.value = up.x; listener.upY.value = up.y; listener.upZ.value = up.z;
    } else {
      listener.setPosition(position.x, position.y, position.z);
      listener.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
  }

  function setVolume(value) {
    level = value;
    if (!context) return;
    master.gain.cancelScheduledValues(context.currentTime);
    master.gain.setTargetAtTime(level * .74, context.currentTime, .034);
  }

  function reset() { for (const voice of voices) release(voice, true); }

  function dispose() {
    disposed = true;
    reset();
    voices.length = 0;
    limiter?.disconnect();
    master?.disconnect();
    context?.close()?.catch(() => {});
    context = master = limiter = noiseBuffer = undefined;
  }

  return { unlock, play, update, setVolume, reset, dispose };
}

/**
 * update's dt is in seconds. Events can supply a surface point/normal or a
 * groundY; options.surfaceAt(p, type, data) can look up { p, normal } for blasts.
 * Audio is optional and starts only when unlock() is called from a gesture.
 */
export function createPresentation(scene, options = {}) {
  const configFor = key => Object.hasOwn(QUALITY, key) ? QUALITY[key] : QUALITY.medium;
  let quality = configFor(options.quality);
  let disposed = false, viewReady = false, immersive = false;
  let recentCursor = 0, minor = 0, major = 0;
  const recent = new Set(), history = new Array(RECENT);
  const range = clamp(number(options.audioRangeScale, 1), .35, 3);
  const surfaceAt = typeof options.surfaceAt === 'function' ? options.surfaceAt : undefined;
  const audio = createAudio(rng(0xb4ab87c7), clamp(number(options.volume, .75), 0, 1), range);
  const random = rng(0x17aadfe3);
  const root = new THREE.Group();
  root.name = 'Combat presentation';
  scene.add(root);

  const cracks = fractureTexture();
  const ground = makeBatch(root, 'surface', surfaceGeometry(), groundMaterial(cracks), QUALITY.high.ground, 2);
  const chips = makeBatch(root, 'shards', new THREE.IcosahedronGeometry(1, 0), chipMaterial(), QUALITY.high.chips);
  const dust = makeBatch(root, 'dust', new THREE.PlaneGeometry(2, 2), billboard(false), QUALITY.high.dust, 3);
  const glow = makeBatch(root, 'light', new THREE.PlaneGeometry(2, 2), billboard(true), QUALITY.high.glow, 4);
  const pools = { ground, chips, dust, glow };
  const batches = [ground, chips, dust, glow];

  const point = new THREE.Vector3(), surface = new THREE.Vector3(), normal = new THREE.Vector3();
  const dir = new THREE.Vector3(), other = new THREE.Vector3(), temp = new THREE.Vector3();
  const tangent = new THREE.Vector3(), cross = new THREE.Vector3();
  const listenerP = new THREE.Vector3(), listenerF = new THREE.Vector3(), listenerU = new THREE.Vector3();
  const matrix = new THREE.Matrix4(), q = new THREE.Quaternion(), roll = new THREE.Quaternion();
  const rotation = new THREE.Euler(), scale = new THREE.Vector3();

  function remember(id) {
    if (id == null) return true;
    if (recent.has(id)) return false;
    if (recent.size === RECENT) recent.delete(history[recentCursor]);
    history[recentCursor] = id;
    recentCursor = (recentCursor + 1) % RECENT;
    recent.add(id);
    return true;
  }

  function anchor(event, data) {
    surface.copy(point);
    const hint = data.surface;
    const hasSurface = xyz(data.surfacePoint ?? hint?.p ?? hint?.point, surface);
    if (!xyz(data.normal ?? hint?.normal, normal) || normal.lengthSq() < .0001) normal.copy(UP);
    else normal.normalize();
    if (hasSurface) return;
    if (Number.isFinite(data.groundY)) { surface.y = data.groundY; return; }
    if (event.type === 'explosion') {
      const hit = surfaceAt?.(event.p, event.type, data);
      if (hit && xyz(hit.p ?? hit.point, surface)) {
        if (xyz(hit.normal, temp) && temp.lengthSq() > .0001) normal.copy(temp).normalize();
        return;
      }
      const groundY = options.groundY;
      if (Number.isFinite(groundY) && Math.abs(point.y - groundY) < 3) surface.y = groundY;
    } else if (event.type === 'respawn') surface.y -= 1.08;
    else if (event.type === 'warp') surface.y -= 1.24;
  }

  function seed(batch, at, color, size, life, kind = 0) {
    const fx = pools[batch].take(quality[batch]);
    fx.p.copy(at);
    fx.v.set(0, 0, 0);
    fx.axis.copy(UP);
    fx.color.copy(color);
    fx.age = 0; fx.life = life; fx.size = fx.width = size; fx.kind = kind;
    fx.seed = random(); fx.angle = fx.seed * TAU; fx.spin = (random() - .5) * 12;
    fx.alpha = 1; fx.floor = -Infinity; fx.gravity = fx.drift = 0;
    return fx;
  }

  const count = amount => Math.max(1, Math.round(amount * quality.density));

  function stamp(at, axis, color, radius, life, kind = 0, alpha = 1, delay = 0) {
    const fx = seed('ground', at, color, radius, life, kind);
    fx.p.addScaledVector(axis, kind === 1 ? .022 : .042);
    fx.axis.copy(axis);
    fx.alpha = alpha;
    fx.age = -delay;
  }

  function spread(out, axis, lift) {
    out.set(random() - .5, random() - .5, random() - .5);
    out.addScaledVector(axis, -out.dot(axis));
    out.addScaledVector(axis, lift);
    return out.normalize();
  }

  function fragments(at, axis, color, amount, size, speed, crystal = false, floor = -Infinity) {
    for (let i = 0, n = count(amount); i < n; i++) {
      const fx = seed('chips', at, color, size * (.40 + random() * .75), .49 + random() * .54, crystal ? 1 : 0);
      fx.color.multiplyScalar(.70 + random() * .52);
      fx.p.addScaledVector(axis, fx.size * .44 + .024);
      spread(fx.v, axis, .16 + random() * .67).multiplyScalar(speed * (.35 + random() * .81));
      fx.axis.copy(fx.v).normalize();
      fx.width = fx.size * (crystal ? .48 + random() * .30 : .6 + random() * .41);
      fx.gravity = crystal ? 9.6 : 16;
      fx.floor = floor;
    }
  }

  function puffs(at, axis, color, amount, size, speed, opacity, life = .54) {
    for (let i = 0, n = count(amount); i < n; i++) {
      const fx = seed('dust', at, color, size * (.61 + random() * .63), life * (.72 + random() * .57));
      spread(fx.v, axis, .07 + random() * .31);
      fx.p.addScaledVector(fx.v, size * random() * .8);
      fx.p.addScaledVector(axis, fx.size * .2);
      fx.v.multiplyScalar(speed * (.47 + random() * .67));
      fx.alpha = opacity * (.63 + random() * .37);
      fx.color.multiplyScalar(.83 + random() * .31);
    }
  }

  function flash(at, color, size, life = .185, alpha = .75) {
    const fx = seed('glow', at, color, size, life);
    fx.alpha = alpha;
    return fx;
  }

  function line(at, axis, color, length, width, life, alpha = .59) {
    const fx = seed('glow', at, color, length * .5, life, 1);
    fx.p.addScaledVector(axis, length * .5);
    fx.axis.copy(axis);
    fx.width = width;
    fx.alpha = alpha;
    return fx;
  }

  function sparks(at, axis, color, amount, speed, life, heading = null, lift = .49) {
    for (let i = 0, n = count(amount); i < n; i++) {
      const fx = seed('glow', at, color, .105 + speed * (.014 + random() * .029), life * (.58 + random() * .61), 1);
      spread(fx.v, axis, lift * (.36 + random()));
      if (heading) fx.v.addScaledVector(heading, .82).normalize();
      fx.v.multiplyScalar(speed * (.33 + random() * .79));
      fx.p.addScaledVector(axis, .029 + random() * .092);
      fx.axis.copy(fx.v).normalize();
      fx.width = .018 + random() * .034;
      fx.gravity = 4.1;
      fx.alpha = .48 + random() * .5;
    }
  }

  function ionMotes(at, color, amount, radius, height, outward) {
    for (let i = 0, n = count(amount); i < n; i++) {
      const a = (i + random() * .74) * TAU / n;
      const x = Math.cos(a), z = Math.sin(a), r = radius * (.38 + random() * .62);
      const fx = seed('glow', at, color, .14 + random() * .22, .38 + random() * .36, 1);
      fx.p.x += x * r; fx.p.z += z * r; fx.p.y += (random() - .32) * height;
      fx.v.set(x * outward - z * 1.6, (.6 + random() * 1.15) * height, z * outward + x * 1.6);
      fx.axis.copy(fx.v).normalize();
      fx.width = .026 + random() * .045;
      fx.drift = 2.3;
      fx.alpha = .58 + random() * .33;
    }
  }

  function power(type, data) {
    switch (type) {
      case 'step': return data.land ? 1.17 : data.sprint ? .82 : .59;
      case 'stone': return clamp(.66 + number(data.strength, 0) * .28 + number(data.size, 0) * .09 + (data.broken || data.break ? .32 : 0) + number(data.impact, 0) * .009, .52, 1.4);
      case 'slam': return clamp(.69 + number(data.strength ?? data.power, .7) * .34, .66, 1.5);
      case 'explosion': return clamp(.74 + number(data.radius, 4.2) * .072, .78, 1.48);
      case 'hammer': return clamp(.65 + number(data.charge, 0) * .52 + number(data.speed, 0) * .012, .58, 1.32);
      case 'hurt': return data.blocked ? .65 : clamp(.58 + number(data.amount, 20) * .009, .6, 1.06);
      case 'core': return data.hp === 0 ? 1.34 : clamp(.77 + number(data.amount, 12) * .007, .74, 1.15);
      case 'objective': return data.finished ? 1.16 : data.action === 'tower-scored' ? .64 : .85;
      case 'death': return data.kind === 'titan' ? 1.27 : .84;
      case 'grab': return data.transfer ? .63 : .84;
      case 'jump': return data.double ? .89 : .68;
      default: return 1;
    }
  }

  function visual(event, data, strength) {
    const type = event.type;
    anchor(event, data);
    if (!xyz(data.dir ?? data.direction ?? data.velocity, dir) || dir.lengthSq() < .0001) dir.copy(FRONT);
    else dir.normalize();
    const floor = normal.y > .82 ? surface.y : -Infinity;

    switch (type) {
      case 'step': {
        const size = data.land ? .52 : data.sprint ? .29 : .21;
        puffs(surface, normal, C.dust, data.land ? 7 : 3, size, data.land ? 2.15 : .95, data.land ? .43 : .27, .42);
        if (data.land) stamp(surface, normal, C.chalk, .90, .28, 0, .30);
        break;
      }
      case 'stone': {
        if (data.recovered) {
          flash(point, C.chalk, .66, .26, .34);
          puffs(point, normal, C.dust, 4, .38, .92, .33);
          break;
        }
        const big = data.break || data.broken;
        fragments(point, normal, big ? C.chalk : C.clay, big ? 18 : 8, (big ? .26 : .145) * strength, 4.6 * strength, false, floor);
        puffs(point, normal, C.dust, big ? 11 : 5, .49 * strength, 2.15 * strength, big ? .57 : .39, .63);
        if (big || data.weapon === 'hammer') sparks(point, normal, C.amber, big ? 7 : 4, 5, .28, data.dir ? dir : null);
        break;
      }
      case 'slam': {
        const radius = clamp(number(data.radius, 6.8 * strength), 1.8, 15);
        const time = clamp(radius / Math.max(1, number(data.speed, 15)), .25, .83);
        stamp(surface, normal, C.amber, radius, time, 0, .82);
        stamp(surface, normal, C.amber, radius * .84, 2.30, 1, .89);
        if (quality.detail) stamp(surface, normal, C.chalk, radius * .79, time * 1.18, 0, .31, .055);
        temp.copy(surface).addScaledVector(normal, .27);
        flash(temp, C.amber, 1.72 * strength, .18, .72);
        fragments(surface, normal, C.chalk, 24, .275 * strength, 7.1 * strength, false, floor);
        sparks(surface, normal, C.ivory, 12, 12 * strength, .43);
        puffs(surface, normal, C.dust, 17, 1.11 * strength, 4.0 * strength, .53, .90);
        break;
      }
      case 'explosion': {
        const radius = clamp(number(data.radius, 5.0), 1.5, 14);
        const fire = data.parried ? C.cyan : C.amber;
        stamp(surface, normal, fire, radius, clamp(radius * .064 + .16, .27, .73), 0, .8);
        if (quality.detail && radius >= 3.4) stamp(surface, normal, fire, radius * .66, 1.62, 1, .64);
        flash(point, data.parried ? C.blue : C.flame, 1.92 * strength, .28, .72);
        flash(point, data.parried ? C.cyan : C.ivory, .91 * strength, .125, .91);
        fragments(point, normal, C.clay, 13, .20 * strength, 6.4 * strength, false, floor);
        puffs(point, normal, C.smoke, 12, .94 * strength, 3.55 * strength, .60, 1.02);
        sparks(point, normal, fire, 19, 12.2 * strength, .43);
        break;
      }
      case 'core': {
        const shatter = data.hp === 0;
        const size = shatter ? 2.8 : data.exposed && !data.amount ? 1.33 : .87 * strength;
        flash(point, C.lime, size, shatter ? .39 : .23, .94);
        if (quality.detail || shatter) flash(point, C.mint, size * .55, .14, .78);
        fragments(point, normal, C.lime, shatter ? 32 : 13, shatter ? .32 : .17, shatter ? 9.7 : 5.75, true);
        sparks(point, normal, C.mint, shatter ? 26 : 10, shatter ? 11 : 6.6, shatter ? .59 : .36);
        break;
      }
      case 'warp': {
        stamp(surface, normal, C.lilac, 3.15, .71, 2, .82);
        stamp(point, normal, C.cyan, 2.34, .52, 2, .54, .045);
        flash(point, C.lilac, 1.64, .32, .76);
        ionMotes(point, C.cyan, 19, 1.58, 2.44, 1.6);
        if (xyz(data.from, other) && other.distanceToSquared(point) > 2.25) {
          flash(other, C.blue, 1.44, .24, .62);
          stamp(other, UP, C.blue, 2.22, .50, 2, .55);
          if (quality.detail) ionMotes(other, C.lilac, 13, 1.4, 1.88, -1.8);
        }
        break;
      }
      case 'respawn': {
        stamp(surface, normal, C.cyan, 1.77, .62, 2, .77);
        if (quality.detail) stamp(point, normal, C.blue, .91, .43, 2, .54, .065);
        flash(point, C.cyan, .76, .31, .59);
        ionMotes(point, C.lilac, 14, .69, 1.75, .83);
        break;
      }
      case 'grab': {
        const color = data.kind === 'projectile' ? C.amber : C.cyan;
        flash(point, color, data.kind === 'knight' ? .54 : .40, .17, .60);
        sparks(point, normal, color, data.transfer ? 4 : 8, 3.4, .25);
        break;
      }
      case 'throw': {
        const velocity = xyz(data.velocity, temp) ? temp.length() : 18;
        const length = clamp(.65 + velocity * .09, 1.1, 5.3);
        line(point, dir, C.ivory, length, .094, .25, .68).v.copy(dir).multiplyScalar(2.6);
        sparks(point, normal, C.amber, 9, 7.0, .34, dir);
        if (quality.detail) puffs(point, normal, C.cool, 5, .40, 1.6, .29, .37);
        break;
      }
      case 'parry': {
        const color = data.shield ? C.cyan : C.ivory;
        flash(point, color, .77, .165, .88);
        sparks(point, normal, color, 13, 9.4, .36, dir);
        if (data.dir || data.velocity) line(point, dir, color, 2.44, .065, .22, .79);
        break;
      }
      case 'hammer': {
        cross.crossVectors(dir, UP);
        if (cross.lengthSq() < .0001) cross.copy(EAST);
        else cross.normalize();
        const sweep = clamp(number(data.reach, 3.1) * .64, 1.4, 3.6);
        const pieces = quality.detail === 2 ? 7 : quality.detail === 1 ? 5 : 3;
        for (let i = 0; i < pieces; i++) {
          const a = mix(-.74, .79, (i + .5) / pieces);
          const s = Math.sin(a), c = Math.cos(a);
          other.copy(point).addScaledVector(dir, c * sweep).addScaledVector(cross, s * sweep).addScaledVector(UP, -.15 + i * .031);
          tangent.copy(dir).multiplyScalar(-s).addScaledVector(cross, c).normalize();
          line(other, tangent, strength > .94 ? C.amber : C.ivory, sweep * 1.66 / pieces, .073 + strength * .044, .16 + i * .009, .30 + strength * .27);
        }
        break;
      }
      case 'launch': {
        const bomb = data.weapon === 'bomb', cannon = data.weapon === 'cannon';
        const color = bomb ? C.amber : cannon ? C.ivory : C.cyan;
        flash(point, color, bomb ? .52 : .71, .16, .55);
        line(point, dir, color, cannon ? 4.1 : bomb ? 1.61 : 3.22, .084, .25, .70).v.copy(dir).multiplyScalar(4.1);
        sparks(point, normal, color, 8, bomb ? 4.7 : 8.9, .30, dir);
        break;
      }
      case 'cannon':
        flash(point, C.ivory, 1.46, .167, .91);
        puffs(point, normal, C.smoke, 12, .71, 3.68, .52, .73);
        sparks(point, normal, C.amber, 13, 9.9, .35);
        break;
      case 'pickup':
        flash(point, C.mint, .68, .24, .58);
        ionMotes(point, C.lime, 10, .46, .98, .92);
        stamp(point, normal, C.jade, 1.1, .42, 2, .49);
        break;
      case 'objective': {
        const goal = data.finished || data.action === 'relic-delivered' || data.action === 'tower-captured';
        const down = data.action === 'tower-lost' || data.action === 'relic-dropped';
        const color = down ? C.mauve : goal ? C.amber : C.lilac;
        stamp(surface, normal, color, goal ? 4.2 : 1.82, goal ? .84 : .51, 2, goal ? .78 : .56);
        if (goal && quality.detail) stamp(surface, normal, C.ivory, 3.0, .76, 2, .48, .09);
        flash(point, color, goal ? 1.57 : .65, goal ? .34 : .21, .58);
        ionMotes(point, color, goal ? 24 : 9, goal ? 1.51 : .65, goal ? 2.36 : 1.1, .95);
        break;
      }
      case 'death': {
        const titan = data.kind === 'titan';
        const color = titan ? C.lime : C.mauve;
        flash(point, color, titan ? 2.4 : 1.02, .29, .64);
        ionMotes(point, color, titan ? 27 : 13, titan ? 1.53 : .66, titan ? 2.5 : 1.18, titan ? 2.1 : .8);
        if (titan) puffs(point, normal, C.smoke, 14, .92, 3.6, .48, .95);
        break;
      }
      case 'hurt':
        flash(point, data.blocked ? C.blue : C.mauve, .37 * strength, .13, .54);
        if (data.blocked) sparks(point, normal, C.cyan, 5, 4.6, .24);
        break;
      case 'jump':
        temp.copy(point).y -= .86;
        puffs(temp, UP, data.double ? C.cool : C.dust, data.double ? 6 : 4, .39, 1.9, .37, .36);
        if (data.double) stamp(temp, UP, C.cyan, .83, .27, 0, .39);
        break;
      case 'grapple':
        if (data.active !== false) {
          flash(point, C.cyan, .47, .17, .69);
          sparks(point, normal, C.cyan, 7, 4.2, .29);
          if (xyz(data.origin, other)) {
            tangent.subVectors(point, other);
            const length = tangent.length();
            if (length > .12 && length < 85) line(other, tangent.multiplyScalar(1 / length), C.cyan, length, .029, .15, .60);
          }
        }
        break;
    }
  }

  function play(events) {
    if (disposed || !Array.isArray(events)) return;
    for (let i = Math.max(0, events.length - 256); i < events.length; i++) {
      const event = events[i];
      const type = event?.type;
      if (typeof type !== 'string' || !Object.hasOwn(SOUNDS, type) || !xyz(event.p, point) || !remember(event.id)) continue;
      const data = event.data ?? {};
      const distance = viewReady ? point.distanceTo(listenerP) : 0;
      const recipe = SOUNDS[type];
      const important = recipe.rank >= 2 || data.land || data.break || data.broken;
      if (important ? major >= quality.major : minor >= quality.minor) continue;
      if (important) major++;
      else minor++;
      const strength = power(type, data);
      if (distance < (important ? 165 : 41 + 12 * quality.detail)) visual(event, data, strength);
      audio.play(type, recipe, point, distance, strength, data, quality, immersive);
    }
  }

  function advance(batch, elapsed, motion) {
    for (let i = 0; i < batch.count;) {
      const fx = batch.states[i];
      fx.age += elapsed;
      if (fx.age >= fx.life) { batch.remove(i); continue; }
      const t = Math.max(0, fx.age / fx.life), tail = 1 - t;
      let alpha = fx.alpha;
      if (batch === ground) {
        const ring = fx.kind === 2 ? 1 - tail * tail : t;
        const size = fx.kind === 1 ? fx.size : fx.size * (.09 + .91 * ring) / .87;
        alpha *= fx.age < 0 ? 0 : fx.kind === 1 ? Math.min(1, tail * 2.7) : Math.pow(tail, .92) * Math.min(1, .54 + t * 7);
        q.setFromUnitVectors(FRONT, fx.axis).multiply(roll.setFromAxisAngle(FRONT, fx.angle));
        matrix.compose(fx.p, q, scale.set(size, size, 1));
      } else if (batch === chips) {
        fx.v.y -= fx.gravity * motion;
        fx.p.addScaledVector(fx.v, motion);
        if (fx.p.y < fx.floor + fx.width * .55 && fx.v.y < 0) {
          fx.p.y = fx.floor + fx.width * .55;
          fx.v.multiplyScalar(.52); fx.v.y *= -.54;
        }
        const shrink = Math.min(1, tail * 2.65);
        fx.angle += fx.spin * motion;
        rotation.set(fx.angle, fx.seed * TAU - fx.angle * .7, fx.angle * .57);
        q.setFromEuler(rotation);
        matrix.compose(fx.p, q, scale.set(fx.width * shrink, fx.size * shrink * (fx.kind ? 1.62 : 1), fx.width * shrink * .84));
        alpha = fx.kind ? .89 - t * .52 : 0;
      } else if (batch === dust) {
        fx.p.addScaledVector(fx.v, motion * (.36 + tail * .64));
        const size = fx.size * (.43 + t * 1.16);
        alpha *= Math.pow(tail, 1.65) * Math.min(1, .46 + 7 * t);
        matrix.compose(fx.p, IDENTITY, scale.set(size, size * .76, 1));
      } else {
        if (fx.drift) {
          const a = fx.drift * motion, c = Math.cos(a), s = Math.sin(a);
          const vx = fx.v.x, vz = fx.v.z;
          fx.v.x = vx * c - vz * s; fx.v.z = vx * s + vz * c;
        }
        if (fx.gravity) fx.v.y -= fx.gravity * motion;
        fx.p.addScaledVector(fx.v, motion);
        if (fx.kind) {
          if (fx.v.lengthSq() > .001) fx.axis.copy(fx.v).normalize();
          q.setFromUnitVectors(EAST, fx.axis);
          matrix.compose(fx.p, q, scale.set(fx.size * (.69 + tail * .31), fx.width * (.49 + tail * .51), 1));
          alpha *= Math.pow(tail, 1.13);
        } else {
          const size = fx.size * (.71 + t * .67);
          matrix.compose(fx.p, IDENTITY, scale.set(size, size, 1));
          alpha *= Math.pow(tail, 2.26);
        }
      }
      batch.write(i++, matrix, fx.color, alpha, t, fx.kind, fx.seed);
    }
    batch.sync();
  }

  function update(dt, camera, immersion = false) {
    if (disposed) return;
    minor = major = 0;
    immersive = immersion;
    if (camera?.isCamera) {
      const eyes = immersion && camera.isArrayCamera && camera.cameras;
      if (!eyes?.length) camera.updateWorldMatrix(true, false);
      const pose = eyes?.length ? eyes[0].matrixWorld : camera.matrixWorld;
      const e = pose.elements;
      listenerP.setFromMatrixPosition(pose);
      if (eyes?.length > 1) listenerP.lerp(temp.setFromMatrixPosition(eyes[1].matrixWorld), .5);
      listenerF.set(-e[8], -e[9], -e[10]).normalize();
      listenerU.set(e[4], e[5], e[6]).normalize();
      viewReady = true;
    }
    audio.update(listenerP, listenerF, listenerU, viewReady);
    const elapsed = Math.max(0, number(dt, 0));
    const motion = Math.min(elapsed, .067);
    for (const batch of batches) if (batch.count) advance(batch, elapsed, motion);
  }

  function setVolume(value) {
    if (!disposed && Number.isFinite(value)) audio.setVolume(clamp(value, 0, 1));
  }

  function setQuality(value) {
    if (disposed) return;
    quality = configFor(value);
    for (const key of Object.keys(pools)) {
      const batch = pools[key];
      if (batch.count > quality[key]) { batch.count = quality[key]; batch.sync(); }
    }
  }

  function reset() {
    if (disposed) return;
    recent.clear(); history.fill(undefined); recentCursor = minor = major = 0;
    viewReady = false;
    for (const batch of batches) { batch.count = batch.cursor = 0; batch.sync(); }
    audio.reset();
  }

  function dispose() {
    if (disposed) return;
    reset();
    disposed = true;
    audio.dispose();
    for (const batch of batches) batch.dispose();
    cracks.dispose();
    root.removeFromParent();
  }

  return { unlock: audio.unlock, play, update, setVolume, setQuality, reset, dispose };
}
