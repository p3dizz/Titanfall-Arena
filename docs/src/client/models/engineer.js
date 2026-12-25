import * as THREE from 'three';
import { joint, mix, TAU } from './geometry.js';

export function buildDevice(foundry, e, palette) {
  const root = new THREE.Group();
  const [width, height] = e.size;
  const metal = mix(palette.stone, '#203840', .75);
  const trim = palette.amber, light = palette.crystal;
  const base = foundry.paint();
  const flat = [Math.PI / 2, 0, 0];
  let lastPulse, pulseTime = -Infinity;
  function pulse(entity, time) {
    if (entity.meta.pulse !== lastPulse) {
      lastPulse = entity.meta.pulse;
      pulseTime = time;
    }
    return time - pulseTime;
  }

  if (e.style === 'trampoline') {
    base.part('hex', metal, [0, -.015, 0], [width, height - .03, width]);
    base.part('ring', trim, [0, 0, 0], [width, width, height * 8], flat);
    base.part('thinRing', light, [0, .035, 0], [width * .85, width * .85, 1], flat, 'glow');
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6, x = Math.sin(a), z = Math.cos(a);
      base.part('bevel', trim, [x * 1.17, 0, z * 1.17], [.32, height, .26], [0, a, 0]);
      base.part('oct', light, [x * 1.17, .06, z * 1.17], [.14, .055, .14], [0, a, 0], 'glow');
    }
    const mat = foundry.paint();
    mat.part('hex', '#162e38', [0, .03, 0], [2, .05, 2]);
    for (const z of [-.23, .16, .55]) for (const side of [-1, 1]) {
      mat.rod(light, [0, .06, z - .29], [side * .46, .06, z], .085, 'glow');
    }
    const deck = mat.into(joint(root, 'spring'));
    root.userData.animate = (entity, time) => {
      const age = pulse(entity, time);
      deck.position.y = age < .35 ? .15 * Math.sin(age * 18) * (1 - age / .35) : 0;
    };
  } else {
    const bottom = -height / 2;
    base.part('taper', metal, [0, bottom + .12, 0], [width, .24, width]);
    base.part('hex', trim, [0, bottom + .25, 0], [.74, .08, .74]);
    base.part('hex', metal, [0, -.13, 0], [.36, .64, .36]);
    base.part('hex', light, [0, -.18, 0], [.39, .07, .39], undefined, 'glow');
    for (const side of [-1, 1]) {
      base.rod(trim, [side * .4, bottom + .1, 0], [side * .16, .1, 0], .12);
    }
    const pivot = joint(root, 'aim', [0, height * .25, 0]);
    const gun = foundry.paint();
    gun.part('bevel', metal, [0, 0, .06], [.65, .57, .64]);
    gun.part('slab', trim, [0, .23, .06], [.69, .15, .57]);
    gun.part('hex', metal, [0, 0, -.38], [.28, .44, .28], flat);
    gun.part('hex', trim, [0, 0, -.56], [.35, .14, .35], flat);
    gun.part('hex', light, [0, 0, -.635], [.22, .025, .22], flat, 'glow');
    for (const side of [-1, 1]) {
      gun.part('oct', light, [side * .325, 0, .06], [.09, .26, .26], undefined, 'glow');
    }
    const casing = gun.into(joint(pivot, 'barrel'));
    const beam = foundry.paint().rod('#d8ffff', [0, 0, 0], [0, 0, -1], .055, 'glow')
      .into(joint(pivot, 'beam'), { shadow: false, receive: false });
    beam.visible = false;
    const forward = new THREE.Vector3(0, 0, -1), aim = new THREE.Vector3();
    root.userData.animate = (entity, time) => {
      const age = pulse(entity, time);
      if (entity.meta.aim) {
        aim.fromArray(entity.meta.aim);
        beam.scale.z = aim.length();
        pivot.quaternion.setFromUnitVectors(forward, aim.normalize());
      } else pivot.rotation.y = Math.sin(time * 1.7) * 1.1;
      beam.visible = age < .14 && !!entity.meta.aim;
      casing.position.z = Math.max(0, .1 - age * .5);
    };
  }
  return base.into(root);
}
