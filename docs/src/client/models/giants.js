const palettes = {
  sea: {
    deep: '#102337', jade: '#22606c', sage: '#438e8b', border: '#84cdb0',
    alloy: '#ecd6a1', emerald: '#12bfba', lit: '#48fff1', hot: '#e2ffce',
  },
  golem: {
    deep: '#252d32', jade: '#535e58', sage: '#849177', border: '#b1bc90',
    alloy: '#c69552', emerald: '#82da67', lit: '#bcff74', hot: '#f1ffd6',
  },
  lava: {
    deep: '#190f21', jade: '#392637', sage: '#73333a', border: '#b34a30',
    alloy: '#e68842', emerald: '#ff4115', lit: '#ff9a19', hot: '#fff3a3',
  },
  ice: {
    deep: '#182e59', jade: '#386e9e', sage: '#74badd', border: '#ccecff',
    alloy: '#abb8ed', emerald: '#52ddff', lit: '#a2faff', hot: '#ffffff',
  },
  robot: {
    deep: '#24252b', jade: '#824032', sage: '#be6036', border: '#e49a51',
    alloy: '#879493', emerald: '#ffc247', lit: '#ffe581', hot: '#fffbd7',
  },
};

export function giantColors(skin, fallback) {
  return Object.hasOwn(palettes, skin) ? palettes[skin] : fallback;
}

const sides = [-1, 1];
const forward = [Math.PI / 2, 0, 0];

// Local face coordinates: +x towards the ear, +z out of the plate. Each half
// carries its own relief so the silhouette breaks apart with the armour.
function relief(paint, [w, h, d], side) {
  const point = (x, y, z) => [side * x * w, y * h, -z * d];
  function part(shape, hue, x, y, z, width, height, depth, roll = 0, surface = 'solid') {
    paint.part(shape, hue, point(x, y, z), [w * width, h * height, d * depth],
      [0, 0, side * roll], surface, surface === 'solid' ? .12 : 0);
  }
  function line(hue, a, b, width, surface = 'solid', shape = 'pin') {
    paint.rod(hue, point(...a), point(...b), width * w, surface, shape);
  }
  return { point, part, line };
}

function upperFace(paint, frame, c, skin, w) {
  const { point, part, line } = frame;
  if (skin === 'robot') {
    // A split blast visor with recessed, concentric optical barrels.
    part('slab', c.deep, -.02, -.035, .64, .94, .55, .55);
    part('box', c.sage, -.03, .265, .85, .97, .17, .85, .07);
    part('box', c.border, -.035, .198, 1.27, .91, .037, .08, .07);
    for (const [z, size, hue, surface] of [[.98, .45, c.alloy], [1.1, .37, c.deep], [1.22, .26, c.emerald, 'glow'], [1.32, .12, c.hot, 'glow']]) {
      paint.part('hex', hue, point(-.09, -.047, z), [w * size, w * .068, w * size], forward, surface);
    }
    for (let i = 0; i < 3; i++) part('box', i ? c.alloy : c.lit, .32, .058 - i * .11, .94, .14, .044, .1, 0, i ? 'solid' : 'glow');
    part('box', c.alloy, -.397, -.205, .92, .13, .49, .62);
    return;
  }

  const lava = skin === 'lava', ice = skin === 'ice';
  const tilt = lava ? .38 : .21;
  part('slab', c.deep, -.015, -.085, .65, .91, .38, .65, tilt);
  part('oct', c.emerald, -.038, -.092, 1, .69, .24, .29, tilt, 'glow');
  part('oct', c.hot, -.06, -.097, 1.1, .50, .135, .18, tilt, 'glow');
  part('oct', lava ? c.lit : c.deep, -.09, -.10, 1.19, .056, .195, .09);
  part('slab', c.sage, -.006, .154, .89, 1.01, .30, 1.04, tilt);
  part('oct', c.border, .09, .218, 1.39, .78, .12, .26, tilt);
  part('slab', c.jade, .114, -.305, .69, .70, .17, .64, tilt + .08);
  // The plates yaw away from the centre, so the bridge extends past the inner edge.
  part('slab', ice ? c.border : c.sage, -.425, -.105, 1.04, .195, .78, 1.12);
  if (lava) {
    line(c.emerald, [-.33, .44, 1.01], [-.21, .17, 1.46], .035, 'glow');
    line(c.lit, [-.21, .17, 1.46], [-.055, .09, 1.46], .022, 'glow');
    part('oct', c.lit, .30, -.147, 1.04, .25, .084, .18, tilt, 'glow');
  } else if (ice) {
    part('crystal', c.border, .34, .29, .89, .26, .76, .93, -.67);
    part('oct', c.lit, .24, -.32, 1.03, .105, .38, .34, -.23, 'glow');
  } else {
    for (let i = 0; i < 3; i++) {
      part('oct', i === 1 ? c.emerald : c.jade, -.27 + i * .195, .33 + i * .04, .87, .24, .26, .57, -.25);
      part('oct', c.lit, .18 + i * .09, -.246 + i * .037, 1.04, .046, .044, .08, 0, 'glow');
    }
  }
}

function lowerFace({ part, line }, c, skin) {
  if (skin === 'robot') {
    part('slab', c.alloy, -.235, -.025, .82, .53, .84, .85);
    part('box', c.deep, -.246, -.055, 1.27, .46, .59, .19);
    for (let i = 0; i < 4; i++) part('box', c.alloy, -.24, .16 - i * .14, 1.4, .43, .058, .22);
    part('slab', c.sage, .235, .059, .75, .44, .76, .6, -.19);
    line(c.deep, [.36, .24, 1.01], [.18, -.41, 1.16], .14);
    line(c.border, [.31, .16, 1.2], [.21, -.22, 1.28], .072);
    return;
  }

  const lava = skin === 'lava', ice = skin === 'ice';
  part('slab', c.deep, -.115, -.226, .95, .81, .39, .79, .11);
  if (lava) part('oct', c.emerald, -.12, -.235, 1.39, .79, .26, .27, .14, 'glow');
  part('slab', c.sage, -.168, .046, 1, .70, .30, 1.04, .10);
  part('slab', ice ? c.border : c.sage, -.423, .316, 1.12, .21, .47, 1.26);
  part('ico', c.jade, -.345, .161, 1.42, .273, .243, .81);
  part('oct', c.deep, -.317, .124, 1.777, .125, .068, .136, .32);
  for (let i = 0; i < 3; i++) {
    const x = -.392 + .147 * i;
    line(ice ? c.lit : c.alloy, [x, -.072 + .02 * i, 1.42], [x + .016, -.255 + .024 * i, 1.50], .096, 'solid', 'cone');
  }
  line(ice ? c.hot : c.alloy, [.09, -.049, 1.36], [.045, lava ? -.59 : -.49, 1.66], .169, 'solid', 'cone');
  part('ico', c.jade, .27, .12, .74, .50, .62, .87, .4);
  if (lava) {
    line(c.deep, [.22, -.32, .89], [.56, .28, 1.34], .24, 'solid', 'cone');
    line(c.emerald, [.12, .4, 1.07], [.31, .13, 1.23], .044, 'glow');
    line(c.lit, [.31, .13, 1.23], [.25, -.12, 1.26], .021, 'glow');
  } else if (ice) {
    for (let i = 0; i < 3; i++) part('crystal', i === 1 ? c.sage : c.border, .19 + .119 * i, -.12 + i * .12, 1.12, .18, 1.23 - .21 * i, .63, -.2);
  } else {
    // Overlapping cheek scales and three swept gill slits.
    for (let i = 0; i < 3; i++) {
      part('oct', i === 1 ? c.border : c.sage, .205 + .091 * i, .259 + .05 * i, 1.08, .25, .33, .47, -.54);
      part('oct', c.deep, .277, .079 - i * .144, 1.10, .338, .111, .27, .43);
      part('oct', c.emerald, .277, .069 - i * .144, 1.19, .253, .041, .12, .43, 'glow');
    }
  }
}

function crown(paint, [w, h, d], c, skin) {
  if (skin === 'ice') {
    for (let i = -3; i <= 3; i++) {
      const height = w * (.69 - Math.abs(i) * .106);
      paint.part('crystal', i % 2 ? c.sage : c.border, [w * i * .132, h * .25 + height * .32, -d * (.22 + .042 * (i % 2))],
        [w * .205, height, d * .23], [.19, .18, -i * .228], 'solid', .16);
    }
    paint.part('oct', c.lit, [0, .54 * h, -.53 * d], [.132 * w, .30 * w, .123 * d], undefined, 'glow');
    return;
  }
  for (const s of sides) {
    if (skin === 'robot') {
      const x = s * w * .378, z = .19 * d;
      paint.part('hex', c.deep, [x, h * .92, z], [.218 * w, .31 * w, .218 * w]);
      paint.part('hex', c.alloy, [x, h + .14 * w, z], [.244 * w, .052 * w, .244 * w]);
      paint.part('hex', c.deep, [x, h + .17 * w, z], [.16 * w, .023 * w, .16 * w]);
      paint.part('box', c.sage, [s * .24 * w, .58 * h, -.27 * d], [.31 * w, .78 * h, .43 * d]);
      continue;
    }
    const lava = skin === 'lava';
    const base = [s * w * .34, h * .19, -d * .15];
    const bend = [s * w * (lava ? .69 : .55), h * .36 + w * .26, -d * .056];
    const tip = [s * w * (lava ? .50 : .63), h * .4 + w * (lava ? .71 : .51), d * (lava ? -.21 : .21)];
    paint.part('ico', c.sage, base, [w * .39, w * .34, d * .4]);
    paint.rod(lava ? c.deep : c.border, base, bend, w * .236, 'solid', 'taper');
    paint.part('ico', lava ? c.emerald : c.sage, bend, [w * .184, w * .185, w * .182], undefined, lava ? 'glow' : 'solid');
    paint.rod(lava ? c.deep : c.alloy, bend, tip, w * .184, 'solid', 'cone');
    if (lava) paint.rod(c.border, [s * w * .17, 0, -.34 * d], [s * w * .28, .394 * w, -.48 * d], .144 * w, 'solid', 'cone');
  }
  if (skin === 'robot') {
    paint.part('hex', c.deep, [0, .65 * h, -.316 * d], [w * .23, h * .78, w * .23]);
    paint.part('hex', c.emerald, [0, 1.26 * h, -.316 * d], [w * .144, .55 * h, w * .144], undefined, 'glow');
  } else if (skin === 'sea') {
    for (let i = 0; i < 6; i++) {
      paint.part('oct', c.deep, [0, .49 * h, d * (-.419 + i * .157)], [w * .226, w * (.36 - .03 * i), .306 * d], [.48, 0, 0]);
    }
  } else {
    paint.part('oct', c.deep, [0, .38 * h, -.43 * d], [.37 * w, .39 * w, .28 * d]);
    paint.part('oct', c.lit, [0, .39 * h, -.56 * d], [.085 * w, .226 * w, .065 * d], undefined, 'glow');
  }
}

function jaw(paint, [w, h, d], c, skin) {
  paint.part('slab', c.jade, [0, -.19 * h, -.525 * d], [w * .79, h * 1.39, .37 * d]);
  if (skin === 'robot') {
    paint.part('box', c.deep, [0, -.30 * h, -.72 * d], [.57 * w, .82 * h, .066 * d]);
    for (let i = -2; i <= 2; i++) paint.part('box', c.border, [.106 * w * i, -.30 * h, -.758 * d], [.047 * w, .76 * h, .025 * d], [0, 0, -.42]);
    return;
  }
  for (const s of sides) {
    paint.rod(skin === 'ice' ? c.hot : c.alloy, [s * .314 * w, 0, -.625 * d], [s * .358 * w, 1.53 * h, -.735 * d], .108 * w, 'solid', 'cone');
    paint.part('oct', c.sage, [s * .208 * w, -.34 * h, -.678 * d], [.403 * w, 1.21 * h, .164 * d], [0, 0, .24 * s]);
  }
  if (skin === 'ice') {
    for (let i = -2; i <= 2; i++) paint.rod(i % 2 ? c.sage : c.border, [i * w * .116, 0, -.665 * d], [i * w * .087, (-.51 + Math.abs(i) * .104) * w, -.59 * d], .164 * w, 'solid', 'cone');
  } else {
    paint.part('oct', c.deep, [0, -.48 * h, -.675 * d], [.343 * w, .317 * w, .178 * d]);
    paint.part('oct', c.emerald, [0, -.47 * h, -.762 * d], [.13 * w, .17 * w, .05 * d], undefined, 'glow');
  }
}

function flank(paint, frame, c, skin, temple, w) {
  const { part, line, point } = frame;
  if (skin === 'sea' && temple) {
    // The temple joint already turns local -Z outwards. Sweep the fin aft.
    const root = point(-.26, .065, .65);
    let last = point(-.19, .391, .56);
    for (const [x, y, z] of [[.45, .58, 2.18], [.59, .19, 2.96], [.61, -.19, 2.54], [.35, -.39, 1.68]]) {
      const tip = point(x, y, z);
      paint.triangle([c.deep, c.emerald, c.sage], root, last, tip, 'cloth');
      paint.rod(c.border, root, tip, .055 * w, 'solid', 'cone');
      last = tip;
    }
    part('ico', c.sage, -.227, .04, .72, .32, .51, 1.46);
  } else if (skin === 'robot') {
    part('slab', c.deep, 0, 0, .65, .77, .77, .54);
    for (let i = -2; i <= 2; i++) part('box', i === 2 ? c.border : c.alloy, 0, i * .124, .96, .61, .055, .35);
    for (const s of sides) part('box', c.sage, s * .335, 0, 1, .069, .69, .39);
  } else if (skin === 'lava') {
    for (const s of sides) {
      line(c.emerald, [0, -.23, .59], [.28 * s, .07, .59], .048, 'glow');
      line(c.lit, [.28 * s, .07, .59], [.20 * s, .33, .59], .024, 'glow');
    }
    part('oct', c.deep, 0, .159, .58, .42, .79, 2.6, -.15);
  } else {
    for (let i = -1; i <= 1; i++) {
      part(skin === 'ice' ? 'crystal' : 'oct', i ? c.sage : c.border, i * .249, .089, .67, .35, .85 - .22 * Math.abs(i), 1.38, -.31 * i);
      part('oct', c.emerald, i * .24, -.244, .77, .23, .34, .72);
    }
  }
}

export function decoratePlate(paint, segment, dims, c, skin) {
  if (skin === 'golem') return; // Its carved mask and orrery are built in scene.js.
  const frame = relief(paint, dims, segment.includes('left') ? -1 : 1);
  if (segment.includes('face-upper')) upperFace(paint, frame, c, skin, dims[0]);
  else if (segment.includes('face-lower')) lowerFace(frame, c, skin);
  else if (segment.includes('crown')) crown(paint, dims, c, skin);
  else if (segment.includes('jaw')) jaw(paint, dims, c, skin);
  else flank(paint, frame, c, skin, segment.includes('temple'), dims[0]);
}

function shoulder(paint, s, c, skin) {
  const at = (x, y, z) => [s * x, y, z];
  const mechanical = skin === 'robot';
  paint.part(mechanical ? 'bevel' : 'ico', c.jade, at(2.16, -2.83, .17), [2.67, 2.42, 2.86], [.04, s * .13, -s * .21], 'solid', .17);
  paint.part(mechanical ? 'slab' : 'ico', c.sage, at(1.27, -3.18, -.86), [2.53, 1.76, 1.35], [.06, -s * .16, s * .21], 'solid', .13);
  if (mechanical) {
    paint.part('slab', c.sage, at(2.34, -2.25, .08), [2.16, 1.1, 2.74], [0, 0, -.12 * s]);
    paint.part('box', c.deep, at(2.42, -2.26, -1.28), [1.42, .51, .14]);
    for (let i = -1; i <= 1; i++) paint.part('box', c.border, at(2.42 + .38 * i, -2.26, -1.36), [.19, .47, .08], [0, 0, -.46 * s]);
    paint.rod(c.alloy, at(.51, -2.12, -.85), at(1.83, -2.72, -1.47), .22);
    paint.rod(c.deep, at(.41, -2.21, -.85), at(1.73, -2.84, -1.47), .13);
  } else if (skin === 'golem') {
    for (let i = 0; i < 3; i++) paint.part('slab', i === 1 ? c.sage : c.jade, at(1.66 + .57 * i, -2.01 - .17 * i, -.22), [1.16, 1.16, 2.23], [.13, s * .24, -s * (.17 + .13 * i)], 'solid', .27);
    paint.part('quadRing', c.alloy, at(1.21, -3.19, -1.55), [1.02, 1.02, .59], [0, 0, .39]);
    paint.part('oct', c.lit, at(1.21, -3.19, -1.54), [.29, .66, .21], undefined, 'glow');
  } else if (skin === 'sea') {
    for (let i = 0; i < 4; i++) {
      const root = at(1.51 + i * .37, -2.31 - i * .09, .12);
      const tip = at(2.23 + i * .55, -1.18 - i * .23, .68);
      paint.rod(c.sage, root, tip, .66, 'solid', 'cone');
      paint.part('oct', i % 2 ? c.sage : c.jade, at(1.72 + i * .39, -2.29 - i * .18, -.83), [1.22, 1.17, .83], [0, .14, -.48 * s]);
    }
    for (let i = 0; i < 3; i++) {
      paint.part('oct', c.jade, at(.93 + i * .42, -3.4 + i * .15, -1.39), [.74, 1.08, .4], [0, 0, -.52 * s]);
      paint.part('oct', c.emerald, at(.93 + i * .42, -3.45 + i * .15, -1.56), [.51, .09, .09], [0, 0, .46 * s], 'glow');
    }
  } else if (skin === 'ice') {
    for (let i = 0; i < 4; i++) {
      paint.part('crystal', i % 2 ? c.sage : c.border, at(1.64 + i * .46, -2.13 - .14 * i, -.16), [1.12, 2.04, 1.41], [.13, 0, -s * (.32 + i * .2)], 'solid', .18);
      paint.rod(c.border, at(.73 + .41 * i, -2.86, -1.31), at(.64 + .42 * i, -4.41 + i * .23, -1.61), .46, 'solid', 'cone');
    }
  } else {
    for (let i = 0; i < 3; i++) {
      paint.rod(c.deep, at(1.69 + i * .49, -2.48 - .19 * i, -.1), at(2.24 + i * .74, -1.09 - .41 * i, .134), .91, 'solid', 'cone');
      paint.part('ico', c.sage, at(1.89 + i * .53, -2.56 - .23 * i, -.78), [1.16, 1.24, 1.1], [.19, .31, .26], 'solid', .28);
    }
    const crack = [at(.22, -3.94, -1.44), at(.88, -3.31, -1.58), at(1.53, -3.43, -1.56), at(2.18, -2.52, -1.33)];
    for (let i = 1; i < crack.length; i++) paint.rod(i === 2 ? c.lit : c.emerald, crack[i - 1], crack[i], .108, 'glow');
  }
}

export function buildTorso(foundry, skin, c) {
  const paint = foundry.paint();
  // Head-local units: neck from -1.02 to -2.84, waist submerged at -8.
  paint.part('taper', c.deep, [0, -1.93, .12], [2.24, 1.82, 2.08]);
  paint.part('hex', skin === 'robot' ? c.alloy : c.jade, [0, -1.49, .12], [1.98, .31, 1.92]);
  paint.part('taper', c.deep, [0, -5.28, .24], [5.51, 5.44, 3.36], [Math.PI, 0, 0]);
  paint.part('bevel', c.jade, [0, -3.57, .23], [5.23, 3.24, 2.84], undefined, 'solid', .12);
  for (const s of sides) {
    shoulder(paint, s, c, skin);
    for (let i = 0; i < 3; i++) {
      paint.part(skin === 'robot' ? 'box' : 'oct', i % 2 ? c.jade : c.sage, [s * (.93 - .07 * i), -4.49 - .79 * i, -1.15 + .09 * i],
        [1.85 - .13 * i, .91, .62], [0, -.12 * s, .27 * s], 'solid', .14);
    }
  }
  if (skin === 'robot') {
    paint.part('hex', c.deep, [0, -3.38, -1.41], [1.23, .49, 1.23], forward);
    paint.part('hex', c.alloy, [0, -3.38, -1.68], [.93, .15, .93], forward);
    for (let i = -1; i <= 1; i++) paint.part('box', c.lit, [0, -3.38 + i * .18, -1.77], [.59, .073, .048], undefined, 'glow');
  } else {
    paint.part('oct', c.deep, [0, -3.61, -1.36], [1.49, 2.82, .93]);
    paint.part('oct', c.emerald, [0, -3.61, -1.72], [.74, 1.88, .41], undefined, 'glow');
    paint.part('oct', c.hot, [0, -3.53, -1.91], [.215, .98, .12], undefined, 'glow');
  }
  const torso = paint.into();
  torso.name = `giant-torso-${skin}`;
  return torso;
}
