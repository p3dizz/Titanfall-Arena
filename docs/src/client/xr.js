import {
  CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion,
  SRGBColorSpace, Vector3,
} from 'three';

const XR_MODE = 'immersive-vr';
const UP = new Vector3(0, 1, 0);
const BUTTON_EVENTS = ['selectstart', 'select', 'selectend', 'squeezestart', 'squeeze', 'squeezeend'];
const PANEL_WIDTH = 0.54;
const PANEL_HEIGHT = 0.17;
const PANEL_OFFSET = new Vector3(0.28, -0.4, -1.02);
const MENU_BUTTONS = [
  { action: 'recenter', label: 'ПО ЦЕНТРУ', x: 16 },
  { action: 'exit', label: 'ВЫЙТИ ИЗ VR', x: 328 },
];

function preferences(settings, previous = { mode: 'standing', handReach: 2.7, height: 1.65, comfort: true }) {
  const requestedMode = settings.xrMode ?? settings.vrMode ?? settings.calibrationMode ?? settings.calibration
    ?? (typeof settings.seated === 'boolean' ? (settings.seated ? 'seated' : 'standing') : settings.mode);
  const reach = Number(settings.handReach ?? settings.reach ?? previous.handReach);
  const height = Number(settings.height ?? previous.height);
  return {
    mode: requestedMode === 'seated' || requestedMode === 'standing' ? requestedMode : previous.mode,
    handReach: Number.isFinite(reach) ? Math.min(3.7, Math.max(1.5, reach)) : previous.handReach,
    height: Number.isFinite(height) ? Math.min(2.05, Math.max(1.05, height)) : previous.height,
    comfort: settings.comfort ?? previous.comfort,
  };
}

function deviceProblem(xr) {
  if (globalThis.isSecureContext === false) return 'Для WebXR нужен HTTPS или localhost.';
  if (!globalThis.navigator?.xr) return 'В этом браузере WebXR недоступен.';
  if (!xr?.setSession || !xr.setReferenceSpaceType) return 'Рендерер не поддерживает WebXR.';
  return '';
}

function failureReason(error) {
  if (error?.name === 'SecurityError' || error?.name === 'NotAllowedError') {
    return 'Браузер не разрешил вход в VR. Подключите гарнитуру и нажмите кнопку входа в VR.';
  }
  return error?.message || 'Не удалось запустить сеанс VR.';
}

function trackedTransform(pose) {
  const transform = pose?.transform;
  const p = transform?.position;
  const q = transform?.orientation;
  return p && q && !pose.emulatedPosition && [p.x, p.y, p.z, q.x, q.y, q.z, q.w].every(Number.isFinite)
    ? transform : null;
}

function getPose(frame, space, referenceSpace) {
  if (!space) return null;
  try {
    return trackedTransform(frame.getPose(space, referenceSpace));
  } catch {
    return null;
  }
}

function quaternion({ x, y, z, w }) {
  return [x, y, z, w];
}

function getOrigin(titan) {
  const origin = titan?.origin;
  const xyz = [origin?.x ?? origin?.[0], origin?.y ?? origin?.[1], origin?.z ?? origin?.[2]];
  return xyz.every(Number.isFinite) ? new Vector3(...xyz) : null;
}

function warpMarker(warp) {
  if (warp && typeof warp === 'object') {
    return warp.seq ?? warp.id ?? warp.startedAt ?? Boolean(warp.active ?? warp.pending);
  }
  return Boolean(warp);
}

function buttonsFor(entry, source) {
  let buttons = entry.buttons.get(source);
  if (!buttons) {
    buttons = { select: {}, squeeze: {}, menuDown: false };
    entry.buttons.set(source, buttons);
  }
  return buttons;
}

function readButton(state, button) {
  const fallback = state.held || state.pulse;
  if (fallback) state.sampled = true;
  state.pulse = false;
  const value = Number.isFinite(button?.value) ? Math.min(1, Math.max(0, button.value)) : 0;
  return value || (button?.pressed || fallback ? 1 : 0);
}

function makePanel(rig, renderOrder) {
  const canvas = globalThis.document?.createElement('canvas');
  if (!canvas) return null;
  canvas.width = 640;
  canvas.height = 202;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const mesh = new Mesh(new PlaneGeometry(PANEL_WIDTH, PANEL_HEIGHT), new MeshBasicMaterial({
    map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  }));
  mesh.renderOrder = renderOrder;
  mesh.visible = false;
  rig.add(mesh);

  const forward = new Vector3();
  const rayOrigin = new Vector3();
  const rayDirection = new Vector3();
  const viewQ = new Quaternion();
  const inverse = new Quaternion();
  let painted;
  return {
    mesh,
    move(view) {
      const { position: p, orientation: q } = view;
      viewQ.set(q.x, q.y, q.z, q.w);
      forward.set(0, 0, -1).applyQuaternion(viewQ);
      if (Math.hypot(forward.x, forward.z) > 0.05) {
        mesh.quaternion.setFromAxisAngle(UP, Math.atan2(-forward.x, -forward.z));
      }
      mesh.position.copy(PANEL_OFFSET).applyQuaternion(mesh.quaternion).add(p);
      inverse.copy(mesh.quaternion).invert();
    },
    aim(ray) {
      if (!ray) return null;
      const { position: p, orientation: q } = ray;
      rayOrigin.set(p.x, p.y, p.z).sub(mesh.position).applyQuaternion(inverse);
      rayDirection.set(0, 0, -1).applyQuaternion(q).applyQuaternion(inverse);
      if (rayDirection.z >= -0.001) return null;
      const distance = -rayOrigin.z / rayDirection.z;
      if (distance <= 0 || distance > 3) return null;
      rayOrigin.addScaledVector(rayDirection, distance);
      const x = (rayOrigin.x / PANEL_WIDTH + 0.5) * canvas.width;
      const y = (0.5 - rayOrigin.y / PANEL_HEIGHT) * canvas.height;
      if (y < 87 || y > 185) return null;
      return MENU_BUTTONS.find(button => x >= button.x && x <= button.x + 296)?.action ?? null;
    },
    draw({ mode, handReach }, hover, alert) {
      const key = `${mode}:${handReach}:${hover}:${alert}`;
      if (key === painted) return;
      painted = key;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'rgba(13, 25, 17, 0.89)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#c5ecac';
      ctx.font = '27px sans-serif';
      const posture = mode === 'seated' ? 'СИДЯ' : 'СТОЯ';
      if (alert) ctx.fillStyle = '#ffbc74';
      ctx.fillText(alert || `${posture}  /  РУКИ ${handReach.toFixed(1)}×  /  НАВЕДИ И НАЖМИ КУРОК`, 22, 54, 596);
      for (const button of MENU_BUTTONS) {
        const focused = hover === button.action;
        ctx.fillStyle = focused ? '#bbef88' : '#294537';
        ctx.fillRect(button.x, 87, 296, 98);
        ctx.fillStyle = focused ? '#142420' : '#ecf7eb';
        ctx.font = 'bold 35px sans-serif';
        ctx.fillText(button.label, button.x + 28, 148);
      }
      texture.needsUpdate = true;
    },
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
      texture.dispose();
    },
  };
}

function makeBlink(rig, camera) {
  const visor = new Group();
  const distance = Math.max(0.2, (camera?.near ?? 0.1) * 1.5);
  const screen = new Mesh(new PlaneGeometry(distance * 10, distance * 10), new MeshBasicMaterial({
    color: 0x000000, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  }));
  screen.frustumCulled = false;
  screen.position.z = -distance;
  screen.renderOrder = 10001;
  screen.visible = false;
  visor.add(screen);
  rig.add(visor);
  return {
    screen,
    draw({ position: p, orientation: q }, elapsed) {
      screen.visible = elapsed < 205;
      if (!screen.visible) return;
      visor.position.set(p.x, p.y, p.z);
      visor.quaternion.set(q.x, q.y, q.z, q.w);
      screen.material.opacity = 1 - Math.max(0, (elapsed - 65) / 140);
    },
    dispose() {
      visor.removeFromParent();
      screen.geometry.dispose();
      screen.material.dispose();
    },
  };
}

// The caller's animation loop must pass the current XRFrame before renderer.render().
// The main camera must be a child of the unrotated, unit-scale rig.
export function createXR(renderer, rig, { onStart, onEnd, onState } = {}) {
  const xr = renderer?.xr;
  let current = null;
  let state = {
    supported: null, reason: '', secure: globalThis.isSecureContext !== false,
    active: false, pending: false, calibrated: false, tracking: false,
    leftTracked: false, rightTracked: false, referenceSpace: null, domOverlay: null,
    mode: 'standing', handReach: 2.7,
  };

  function publish(changes) {
    if (!Object.keys(changes).some(key => changes[key] !== state[key])) return;
    state = { ...state, ...changes };
    onState?.({ ...state });
  }

  async function probe() {
    let reason = deviceProblem(xr);
    let supported = false;
    if (!reason) {
      try {
        supported = await globalThis.navigator.xr.isSessionSupported(XR_MODE);
        if (!supported) reason = 'Гарнитура с поддержкой WebXR не обнаружена.';
      } catch (error) {
        reason = failureReason(error);
      }
    }
    const result = { supported, reason };
    publish({ ...result, secure: globalThis.isSecureContext !== false });
    return result;
  }

  function recenter(entry) {
    if (!entry || entry.ended || !entry.neutral) return;
    entry.neutral = null;
    entry.recentering = true;
    publish({ calibrated: false });
  }

  function listen(entry, target, type, callback) {
    target.addEventListener(type, callback);
    entry.cleanup.push(() => target.removeEventListener(type, callback));
  }

  function restoreAfterEnd(entry) {
    if (entry.ended) return;
    entry.ended = true;
    // Let Three's native session end listener restore its framebuffer first.
    queueMicrotask(() => {
      for (const dispose of entry.cleanup) dispose();
      entry.panel?.dispose();
      entry.blink?.dispose();
      const desktop = entry.desktop;
      if (desktop) {
        xr.enabled = desktop.enabled;
        xr.cameraAutoUpdate = desktop.cameraAutoUpdate;
        rig.position.copy(desktop.origin);
        if (desktop.camera) {
          desktop.camera.position.copy(desktop.position);
          desktop.camera.quaternion.copy(desktop.orientation);
          desktop.camera.scale.copy(desktop.scale);
          if (desktop.fov !== undefined) desktop.camera.fov = desktop.fov;
          desktop.camera.zoom = desktop.zoom;
          desktop.camera.updateProjectionMatrix();
        }
        rig.updateWorldMatrix(true, true);
      }
      if (current === entry) current = null;
      publish({
        active: false, pending: false, calibrated: false, tracking: false,
        leftTracked: false, rightTracked: false, referenceSpace: null, domOverlay: null,
        reason: entry.error ?? '',
      });
      if (entry.started) onEnd?.(entry.session);
    });
  }

  async function close(entry) {
    if (!entry.session || entry.ended) return;
    await entry.session.end();
    restoreAfterEnd(entry);
  }

  async function attach(entry, init) {
    try {
      // Request directly from the user's click, without awaiting probe() first.
      const session = await globalThis.navigator.xr.requestSession(XR_MODE, init);
      entry.session = session;
      listen(entry, session, 'end', () => restoreAfterEnd(entry));
      if (entry.cancelled) return await close(entry);

      let referenceSpace = 'local-floor';
      let space;
      try {
        space = await session.requestReferenceSpace(referenceSpace);
      } catch {
        referenceSpace = 'local';
        space = await session.requestReferenceSpace(referenceSpace);
      }
      if (entry.cancelled || entry.ended) return await close(entry);

      const camera = rig.children.find(child => child.isCamera);
      entry.desktop = {
        enabled: xr.enabled, cameraAutoUpdate: xr.cameraAutoUpdate, origin: rig.position.clone(),
        camera, position: camera?.position.clone(), orientation: camera?.quaternion.clone(),
        scale: camera?.scale.clone(), fov: camera?.fov, zoom: camera?.zoom,
      };
      xr.setReferenceSpaceType(referenceSpace);
      xr.enabled = true;
      xr.cameraAutoUpdate = true;
      await xr.setSession(session); // Three makes the WebGL context XR-compatible and supplies stereo views.
      if (entry.cancelled || entry.ended) return await close(entry);

      entry.space = xr.getReferenceSpace?.() ?? space;
      listen(entry, entry.space, 'reset', () => recenter(entry));
      const action = ({ type, inputSource }) => {
        const key = type.startsWith('select') ? 'select' : 'squeeze';
        const button = buttonsFor(entry, inputSource)[key];
        if (type.endsWith('start')) {
          button.held = true;
          button.sampled = false;
        } else if (type.endsWith('end')) {
          button.held = false;
        } else if (!button.held || !button.sampled) {
          button.pulse = true;
        }
      };
      for (const type of BUTTON_EVENTS) listen(entry, session, type, action);
      listen(entry, session, 'inputsourceschange', ({ removed }) => {
        for (const source of removed) entry.buttons.delete(source);
      });
      listen(entry, session, 'visibilitychange', () => { entry.buttons = new WeakMap(); });
      entry.panel = makePanel(rig, 10000);
      entry.blink = makeBlink(rig, camera);
      entry.started = true;
      publish({
        supported: true, reason: '', active: true, pending: false,
        referenceSpace, domOverlay: session.domOverlayState?.type ?? null,
      });
    } catch (error) {
      if (entry.ended) return;
      entry.error = entry.cancelled ? '' : failureReason(error);
      try { await close(entry); } catch { /* Preserve the cause of the startup failure. */ }
      restoreAfterEnd(entry);
      if (!entry.cancelled) throw error;
      return;
    }
    onStart?.(entry.session);
    return entry.session;
  }

  function start(settings = {}) {
    if (current) return current.task;
    const reason = deviceProblem(xr);
    if (reason) {
      publish({ supported: false, reason });
      return Promise.reject(new Error(reason));
    }
    if (xr.getSession?.()) return Promise.reject(new Error('Сеанс WebXR уже запущен.'));

    const entry = {
      config: preferences(settings), cleanup: [], buttons: new WeakMap(), blinkAt: -Infinity,
    };
    const init = { optionalFeatures: ['local-floor', 'layers'] };
    const root = settings.overlayRoot ?? settings.domOverlayRoot ?? settings.domOverlay?.root ?? settings.domOverlay;
    if (root?.nodeType === 1) {
      init.optionalFeatures.push('dom-overlay');
      init.domOverlay = { root };
    }
    current = entry;
    entry.task = attach(entry, init);
    publish({ pending: true, reason: '', ...entry.config });
    return entry.task;
  }

  async function end() {
    const entry = current;
    if (!entry || entry.ended || entry.cancelled) return;
    entry.cancelled = true;
    if (!entry.started) {
      await entry.task.catch(() => {});
      return;
    }
    try {
      await close(entry);
    } catch (error) {
      entry.cancelled = false;
      publish({ reason: failureReason(error) });
      throw error;
    }
  }

  function loseTracking(entry) {
    if (state.tracking) entry.buttons = new WeakMap();
    if (entry.panel) entry.panel.mesh.visible = false;
    if (entry.blink) entry.blink.screen.visible = false;
    publish({ tracking: false, leftTracked: false, rightTracked: false });
  }

  function sample(frame, titan, settings = {}, alert = '', faceIsland = false) {
    const entry = current;
    if (!entry?.started || entry.ended || entry.cancelled) return;
    frame ??= xr.getFrame?.();
    if (!frame) return loseTracking(entry);
    if (frame.session && frame.session !== entry.session) return;

    let view;
    if (entry.session.visibilityState !== 'hidden') {
      try { view = trackedTransform(frame.getViewerPose(entry.space)); } catch { /* XRFrame expired. */ }
    }
    if (!view) return loseTracking(entry);

    const config = preferences(settings, entry.config);
    if (config.mode !== entry.config.mode) recenter(entry);
    // Use the same yaw-only reference space for both stereo cameras and tracked poses.
    // In a room the XR session can already be running when the first map frame arrives.
    if (faceIsland && (!entry.aligned || !entry.neutral) && entry.space.getOffsetReferenceSpace && globalThis.XRRigidTransform) {
      const forward = new Vector3(0, 0, -1).applyQuaternion(view.orientation);
      if (Math.hypot(forward.x, forward.z) > .1) {
        const yaw = Math.atan2(-forward.x, -forward.z);
        const offset = new XRRigidTransform({}, { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
        const aligned = entry.space.getOffsetReferenceSpace(offset);
        const calibrated = trackedTransform(frame.getViewerPose(aligned));
        if (calibrated) {
          xr.setReferenceSpace(aligned);
          entry.space = aligned;
          entry.aligned = true;
          entry.neutral = null;
          view = calibrated;
        }
      }
    }
    entry.config = config;
    const panel = entry.panel;
    const canInput = entry.session.visibilityState !== 'visible-blurred';
    if (panel) {
      panel.mesh.visible = canInput;
      panel.move(view);
    }

    const rawHands = { left: null, right: null };
    let hover = null;
    let command = null;
    for (const source of canInput ? entry.session.inputSources : []) {
      const side = source.handedness;
      if (side !== 'left' && side !== 'right') continue;
      const buttons = buttonsFor(entry, source);
      // Only xr-standard guarantees which Gamepad buttons are trigger and squeeze.
      const gamepad = source.gamepad?.mapping === 'xr-standard' ? source.gamepad.buttons : null;
      const trigger = readButton(buttons.select, gamepad?.[0]);
      const grip = readButton(buttons.squeeze, gamepad?.[1]);
      const transform = getPose(frame, source.gripSpace, entry.space);
      if (transform && !rawHands[side]) rawHands[side] = { transform, grip, trigger };

      if (panel && source.gripSpace) {
        const target = panel.aim(getPose(frame, source.targetRaySpace, entry.space));
        hover ??= target;
        if (trigger >= 0.72 && !buttons.menuDown) {
          buttons.menuDown = true;
          command ??= target;
        } else if (trigger < 0.32) {
          buttons.menuDown = false;
        }
      }
    }
    if (command === 'exit') { void end().catch(() => {}); return; }
    if (command === 'recenter') recenter(entry);
    panel?.draw(config, hover, alert);

    const now = performance.now();
    const p = view.position;
    if (!entry.neutral) {
      entry.neutral = new Vector3(p.x, p.y, p.z);
      if (entry.recentering) entry.blinkAt = now;
      entry.recentering = false;
    }
    const { x, y, z } = entry.neutral;
    const origin = getOrigin(titan);
    const warp = warpMarker(titan?.warp);
    if (origin) {
      if ((entry.lastOrigin && origin.distanceToSquared(entry.lastOrigin) > 0.9 ** 2)
          || (entry.lastWarp !== undefined && warp && warp !== entry.lastWarp)) entry.blinkAt = now;
      entry.lastOrigin = origin;
      entry.lastWarp = warp;
    }
    // Three applies the unmodified headset camera on top of this translation.
    rig.position.copy(entry.lastOrigin ?? entry.desktop.origin).sub(entry.neutral);
    entry.blink.draw(view, config.comfort ? now - entry.blinkAt : Infinity);

    const handPose = hand => {
      if (!hand) return null;
      const w = hand.transform.position;
      const arm = Math.min(1.14, Math.max(0.85, 1.65 / config.height));
      return {
        // Correct for the player's proportions without changing the physical headset transform.
        p: [p.x - x + (w.x - p.x) * arm, p.y - y + (w.y - p.y) * arm, p.z - z + (w.z - p.z) * arm],
        q: quaternion(hand.transform.orientation), grip: hand.grip, trigger: hand.trigger,
      };
    };
    publish({
      tracking: true, calibrated: true, leftTracked: Boolean(rawHands.left),
      rightTracked: Boolean(rawHands.right), ...config,
    });
    return {
      head: { p: [p.x - x, p.y - y, p.z - z], q: quaternion(view.orientation) },
      hands: { left: handPose(rawHands.left), right: handPose(rawHands.right) },
    };
  }

  return { probe, start, sample, end, calibrate: () => recenter(current), get active() {
    return Boolean(current?.started && !current.ended);
  } };
}
