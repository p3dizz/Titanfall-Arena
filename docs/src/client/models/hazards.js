import * as THREE from 'three';
import { TAU, mix, rng } from './geometry.js';

export function buildHazard(foundry, e, palette) {
  const group = new THREE.Group();
  const paint = foundry.paint();
  const random = rng(e.id);
  const [w, , d] = e.size;

  if (e.style === 'target') {
    const disc = new THREE.MeshBasicMaterial({ color: 0xff2600, transparent: true, opacity: .32, depthWrite: false });
    disc.userData.sceneOwned = true;
    const zone = new THREE.Mesh(new THREE.CircleGeometry(w / 2, 48), disc);
    zone.rotation.x = -Math.PI / 2;
    group.add(zone);
    paint.part('ring', '#ff3c12', [0, .025, 0], [w, w, .9], [Math.PI / 2, 0, 0], 'glow');
    paint.part('thinRing', '#ffdf62', [0, .04, 0], [w, w, 1], [Math.PI / 2, 0, 0], 'glow');
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8;
      paint.part('box', '#ffed9c', [Math.sin(a) * w * .4, .05, Math.cos(a) * w * .4], [.09, .04, .4], [0, a, 0], 'glow');
    }
  } else if (e.style === 'meteor') {
    paint.part('ico2', '#ff8b16', [0, 0, 0], [w, w, w], [0, 0, 0], 'glow', .4);
    paint.part('ico', mix(palette.shadow, '#421118', .8), [0, 0, 0], [w * 1.18, w * 1.22, w * 1.18], [.2, .4, .7], 'solid', .6);
    paint.part('cone', '#ff5115', [0, 1.8, 0], [w, 3.5, w], [0, 0, 0], 'glow');
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12;
      const h = .6 + random() * 1.9;
      paint.part('cone', i % 2 ? '#ffad18' : '#ffe777', [.5 * Math.cos(a), h / 2, .5 * Math.sin(a)], [.24, h, .24], [0, 0, 0], 'glow');
    }
  } else if (e.style === 'lava') {
    paint.part('box', '#fa4711', [0, -.05, 0], [w, .1, d], [0, 0, 0], 'glow');
    // Broken crust leaves bright seams between the plates.
    for (let x = -20; x <= 20; x += 2) {
      for (let z = -20; z <= 20; z += 2) {
        const at = [x + random() * .6, .012, z + random() * .6];
        const hue = mix('#7e1718', '#ef3911', random());
        paint.part('hex', hue, at, [1.4 + random(), .04, 1.2 + random()], [0, random() * TAU, 0], 'glow', .35);
        if (random() < .45) paint.part('ico', '#ffca35', [x + 1, .035, z], [.6, .11, .18], [0, random() * TAU, 0], 'glow');
      }
    }
  }
  return paint.into(group, { shadow: false, receive: false });
}
