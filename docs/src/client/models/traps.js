import * as THREE from 'three';
import { joint, mix, TAU } from './geometry.js';

const FLAT = [Math.PI / 2, 0, 0];
const WOOD = '#81422a';
const LIGHTS = { spikes: '#59f5ef', ballista: '#ffbd48', rockfall: '#ff6742' };

export function buildTrap(foundry, e, palette) {
  const root = new THREE.Group();
  const [w, h, d] = e.size;
  const metal = mix(palette.stone, '#142839', .8);
  const steel = mix(palette.stone, '#e2f7ff', .65);
  const gold = palette.amber, light = LIGHTS[e.style] ?? LIGHTS.ballista;
  const base = foundry.paint();

  if (e.kind === 'lever') {
    base.part('bevel', metal, [0, .12, 0], [w, .24, d]);
    base.part('slab', gold, [0, .25, 0], [w * .85, .08, d * .85]);
    for (const side of [-1, 1]) {
      base.part('taper', metal, [side * .21, .47, 0], [.24, .49, .5]);
      base.rod(gold, [0, .65, 0], [side * .36, .65, 0], .18);
    }
    const arm = joint(root, 'handle', [0, .65, 0]);
    const length = h - .75;
    foundry.paint().rod(steel, [0, 0, 0], [0, length, 0], .105)
      .rod(WOOD, [-.27, length, 0], [.27, length, 0], .19).into(arm);
    const lamp = foundry.paint();
    for (const side of [-1, 1]) lamp.rod(light, [side * .21, length, 0], [side * .31, length, 0], .21, 'glow');
    const caps = lamp.into(joint(arm, 'ready'));
    const sign = foundry.paint();
    if (e.style === 'spikes') {
      for (const x of [-.16, 0, .16]) sign.part('cone', light, [x, 0, 0], [.14, x ? .29 : .47, .14], undefined, 'glow');
    } else if (e.style === 'ballista') {
      sign.rod(light, [0, -.23, 0], [0, .14, 0], .055, 'glow');
      sign.part('cone', light, [0, .18, 0], [.18, .18, .18], undefined, 'glow');
      for (const side of [-1, 1]) sign.rod(light, [0, .06, 0], [side * .28, -.07, 0], .055, 'glow');
    } else {
      sign.part('ico', light, [0, .07, 0], [.37, .34, .35], undefined, 'glow');
      for (const side of [-1, 1]) sign.part('ico', light, [side * .15, -.16, 0], [.13, .14, .14], undefined, 'glow');
    }
    const icon = sign.into(joint(root, 'symbol'));
    root.userData.animate = (data, time, dt) => {
      const ready = !data.meta.cooling;
      arm.rotation.x = THREE.MathUtils.damp(arm.rotation.x, ready ? -.46 : .95, 16, dt);
      caps.visible = ready;
      icon.position.y = h + .34 + .055 * Math.sin(time * 3);
      icon.rotation.y = time * 1.4;
      icon.scale.setScalar(ready ? 1 : .48);
    };
  } else if (e.style === 'spikes') {
    const ring = foundry.paint().part('quadRing', light, [0, .09, 0], [w, d, 1], FLAT, 'glow')
      .into(joint(root, 'warning'));
    const tips = [];
    for (const [x, z] of [[0, 0], [.65, 0], [-.65, 0], [0, .65], [0, -.65]]) {
      const r = x || z ? .43 : .64;
      const spike = foundry.paint();
      spike.part('taper', metal, [0, .36, 0], [r, .72, r]);
      spike.part('hex', gold, [0, .68, 0], [r * .94, .055, r * .94]);
      spike.part('hex', light, [0, .72, 0], [r * .85, .025, r * .85], undefined, 'glow');
      spike.part('cone', steel, [0, .86, 0], [r, .28, r]);
      tips.push(spike.into(joint(root, 'spike', [x, 0, z])));
    }
    root.userData.animate = (data, time) => {
      ring.rotation.y = time * 3;
      ring.scale.setScalar(.92 + .1 * Math.sin(time * 19));
      tips.forEach((tip, i) => {
        const height = data.meta.height - (i ? .3 : 0);
        tip.visible = height > 0;
        tip.scale.y = Math.max(.001, height);
      });
    };
  } else if (e.style === 'rockfall') {
    const rock = foundry.paint().part('ico2', palette.stone, [0, 0, 0], [w, h, d], undefined, 'solid', .26);
    for (let i = 0; i < 7; i++) {
      const a = TAU * i / 7;
      const x = Math.cos(a) * w, z = Math.sin(a) * d;
      rock.part('ico', metal, [x * .38, .18 * Math.sin(a * 3), z * .38], [.55, .84, .55], [a, 0, a]);
      rock.rod(light, [x * .24, -h * .46, z * .24], [x * .52, 0, z * .52], .064, 'glow');
    }
    const mass = rock.into(joint(root, 'boulder'));
    root.userData.animate = (data, time, dt) => {
      mass.position.y = data.meta.falling ? 0 : .05 * Math.sin(time * 32);
      if (!data.meta.stopped) mass.rotation.x += dt * (data.meta.falling ? 3 : .45);
      mass.scale.setScalar(data.meta.stopped ? Math.max(.01, mass.scale.x - dt * 3) : 1);
    };
  } else {
    const aim = joint(root, 'aim');
    aim.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...e.meta.dir).normalize());
    if (e.style === 'ballista') {
      base.part('hex', metal, [0, .13 - h, 0], [1.6, .26, 1.6]);
      base.part('taper', WOOD, [0, -h / 2, 0], [.75, h, .75]);
      const bow = foundry.paint();
      bow.part('bevel', WOOD, [0, -.23, 0], [.48, .35, d]);
      bow.part('slab', metal, [0, -.1, 0], [.53, .1, d]);
      const string = foundry.paint();
      for (const side of [-1, 1]) {
        const elbow = [side * w * .28, 0, .77], tip = [side * w * .5, 0, .18];
        bow.rod(WOOD, [0, 0, .91], elbow, .29);
        bow.rod(metal, elbow, tip, .2);
        bow.part('hex', gold, elbow, [.35, .43, .35]);
        bow.part('hex', gold, tip, [.23, .33, .23]);
        string.rod(light, [tip[0], 0, 0], [0, 0, -1.43], .037, 'glow');
      }
      bow.into(aim);
      const cord = string.into(joint(aim, 'string', [0, 0, .18]));
      root.userData.animate = (data, time, dt) => {
        cord.scale.z = THREE.MathUtils.damp(cord.scale.z, data.meta.fired ? .01 : 1, 40, dt);
      };
    } else {
      const bolt = foundry.paint();
      bolt.rod(gold, [0, 0, -d / 2], [0, 0, d * .3], .135);
      bolt.part('cone', steel, [0, 0, d * .4], [w, d * .2, h], FLAT);
      for (const angle of [0, Math.PI / 2]) {
        bolt.part('box', light, [0, 0, -d * .4], [w, .045, d * .2], [0, 0, angle], 'glow');
      }
      bolt.into(aim);
      root.userData.animate = (data, time, dt) => {
        if (!data.meta.stopped) aim.rotateZ(dt * 8);
      };
    }
  }
  return base.into(root);
}
