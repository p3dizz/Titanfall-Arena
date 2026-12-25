import { Quaternion } from 'three';
import { createSimulation, STEP } from '../shared/simulation.js';
import { createScene } from './scene.js';
import { createXR } from './xr.js';
import { arenaAlert } from './alerts.js';
import { createPresentation } from './presentation.js';
import { createInput } from './input.js';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const qa = new Quaternion(), qb = new Quaternion();

function remoteBuffer() {
  const frames = [];
  const delay = 0.085;
  return {
    push(snapshot) {
      if (!snapshot || !Array.isArray(snapshot.entities)) return;
      if (frames.length && snapshot.tick < frames.at(-1).snapshot.tick) return;
      if (frames.length && snapshot.tick === frames.at(-1).snapshot.tick) frames.pop();
      frames.push({ snapshot, byId: new Map(snapshot.entities.map(e => [e.id, e])), received: performance.now() });
      if (frames.length > 12) frames.shift();
    },
    sample(localId, move, yaw, now) {
      const last = frames.at(-1);
      if (!last) return null;
      const head = last.snapshot;
      if (frames.length === 1 || head.ended) return head;
      const time = head.time - delay + Math.min(0.125, (now - last.received) / 1000);
      const i = frames.findIndex(f => f.snapshot.time > time);
      const left = i <= 0 ? (i === 0 ? frames[0] : frames.at(-2)) : frames[i - 1];
      const right = i <= 0 ? (i === 0 ? frames[0] : last) : frames[i];
      const weight = clamp((time - left.snapshot.time) / Math.max(0.001, right.snapshot.time - left.snapshot.time), 0, 1);
      const self = head.players.find(p => p.id === localId)?.entityId;
      return { ...head, entities: head.entities.map(e => {
        if (e.mode === 'fixed') return e;
        const prior = left.byId.get(e.id), next = right.byId.get(e.id);
        if (!prior || !next) return e;
        // The local camera gets a short predicted translation while the server remains authoritative.
        if (e.id === self && !e.meta?.held && !e.meta?.ride) {
          const lookAhead = clamp((now - last.received) / 1000 + 0.022, 0, 0.07);
          const dx = Math.cos(yaw) * move[0] - Math.sin(yaw) * move[1];
          const dz = -Math.sin(yaw) * move[0] - Math.cos(yaw) * move[1];
          return { ...e, p: [e.p[0] + e.v[0] * lookAhead + dx * 0.09, e.p[1] + clamp(e.v[1] * lookAhead, -0.35, 0.35), e.p[2] + e.v[2] * lookAhead + dz * 0.09], meta: { ...e.meta, yaw } };
        }
        const q = qa.fromArray(prior.q).slerp(qb.fromArray(next.q), weight).toArray();
        return { ...e, p: mix(prior.p, next.p, weight), q };
      }) };
    },
    reset() { frames.length = 0; },
  };
}

export function createGame(canvas, opts) {
  const view = createScene(canvas, { quality: opts.settings().quality });
  const fx = createPresentation(view.scene, { quality: opts.settings().quality, volume: opts.settings().volume });
  const xr = createXR(view.renderer, view.rig, { onStart: opts.onXRStart, onEnd: opts.onXREnd, onState: opts.onXRState });
  let sim = null, network = null, current = null, running = false, inRound = false;
  let localId = 'local', role = 'knight', last = 0, accumulator = 0, lastSend = 0, lastHud = 0, needsAim = true;
  let inputFrame = { move: [0, 0], yaw: 0 };
  let roundVersion = 0;
  const buffer = remoteBuffer();
  const input = createInput(canvas, {
    settings: opts.settings, allowed: () => inRound && role === 'knight' && !opts.blocked(),
    onPointer: opts.onPointer, onMenu: opts.onMenu,
  });

  function pointCamera(snap) {
    const player = snap.players.find(p => p.id === localId);
    const entity = snap.entities.find(e => e.id === player?.entityId);
    const head = snap.titan?.head ?? snap.titan?.origin;
    if (!entity || !head) return;
    const [x, y, z] = head.map((n, i) => n - entity.p[i]);
    input.aim(Math.atan2(-x, -z), clamp(Math.atan2(y * 0.39, Math.hypot(x, z)), -0.34, 0.42));
    needsAim = false;
  }

  function loop(time, frame) {
    if (!running) return;
    const dt = last ? clamp((time - last) / 1000, 0, 0.09) : 1 / 60;
    last = time;
    const blocked = opts.blocked();
    let pose;
    if (xr.active && frame) pose = xr.sample(frame, current?.titan ?? { origin: [0, 4, 8], head: [0, 4, 8] }, opts.settings(), arenaAlert(current), current?.map === 'island');
    if (sim) {
      if (!blocked || xr.active) accumulator = Math.min(accumulator + dt, 0.12);
      if (accumulator >= STEP) {
        const data = role === 'titan' ? { pose } : input.read(blocked);
        sim.setInput(localId, data);
        inputFrame = data;
        while (accumulator >= STEP) { sim.step(STEP); accumulator -= STEP; }
      }
      current = sim.snapshot();
    } else if (network) {
      if (inRound && time - lastSend >= 31) {
        const data = role === 'titan' ? { pose } : input.read(blocked);
        network.sendInput(data);
        inputFrame = data;
        lastSend = time;
      }
      current = buffer.sample(localId, inputFrame.move ?? [0, 0], input.yaw, performance.now()) ?? current;
    }
    if (current) {
      if (needsAim && role === 'knight') pointCamera(current);
      const mine = current.players.find(p => p.id === localId);
      view.update(current, dt, {
        playerId: localId, entityId: mine?.entityId, yaw: input.yaw, pitch: input.pitch,
        overview: !mine?.entityId && !xr.active, immersive: xr.active,
      });
      fx.play(current.events);
      if (time - lastHud > 75) { opts.onHud?.(current, mine, input.locked); lastHud = time; }
    }
    fx.update(dt, view.camera, xr.active);
    view.renderer.render(view.scene, view.camera);
  }

  function startLoop() {
    view.resize();
    if (!running) {
      running = true;
      last = 0;
      view.renderer.setAnimationLoop(loop);
    }
  }

  function clearRound() {
    sim?.dispose();
    sim = null;
    inRound = false;
    current = null;
    needsAim = true;
    accumulator = 0;
    lastSend = 0;
    lastHud = 0;
    input.release();
    inputFrame = { move: [0, 0], yaw: 0 };
    buffer.reset();
    fx.reset();
    view.reset();
  }

  const result = {
    get active() { return inRound; }, get role() { return role; }, get snapshot() { return current; }, get immersive() { return xr.active; },
    get sim() { return sim; },
    async offline({ map, mode, playerRole = 'knight', simulationSettings, selection }) {
      const epoch = ++roundVersion;
      clearRound();
      network = null;
      role = playerRole;
      localId = 'local';
      const players = role === 'titan' ? [
        { id: localId, name: 'Титан', role: 'titan' }, { id: 'training-knight', name: 'Дозорный', role: 'knight', ai: true },
      ] : [
        { id: localId, name: 'Боец', role: 'knight' }, { id: 'training-titan', name: 'Морской монстр', role: 'titan', ai: true },
      ];
      Object.assign(players[0], selection);
      const world = await createSimulation({ map, mode, sandbox: mode === 'sandbox', players, settings: simulationSettings });
      if (epoch !== roundVersion) { world.dispose(); return false; }
      sim = world;
      current = sim.snapshot();
      inRound = true;
      startLoop();
      return true;
    },
    online(client, playerId, playerRole, waiting = false) {
      ++roundVersion;
      clearRound();
      network = client;
      role = playerRole ?? 'knight';
      localId = playerId;
      inRound = !waiting;
      startLoop();
    },
    receive(snap) {
      if (!network) return;
      inRound = true;
      buffer.push(snap);
      if (!current) current = snap;
    },
    unlock() { return fx.unlock(); },
    probeXR() { return xr.probe(); },
    beginXR() { fx.unlock(); return xr.start(opts.settings()); },
    endXR() { return xr.end(); },
    calibrate() { return xr.calibrate(); },
    releasePointer() { input.release(); },
    configure() {
      view.setQuality(opts.settings().quality);
      fx.setQuality(opts.settings().quality);
      fx.setVolume(opts.settings().volume);
    },
    stop() {
      ++roundVersion;
      clearRound();
      network = null;
      running = false;
      view.renderer.setAnimationLoop(null);
      if (xr.active) xr.end().catch(() => {});
    },
    dispose() {
      this.stop();
      window.removeEventListener('resize', resize);
      input.dispose();
      fx.dispose();
      view.dispose();
    },
  };
  const resize = () => view.resize();
  window.addEventListener('resize', resize);
  return result;
}
