import { ARENAS, RULESETS, INPUTS, arenaById, modeById, shortCode } from './catalog.js';
import { SPECIALTIES, SKINS, loadout } from '../shared/loadout.js';
import { arenaAlert } from './alerts.js';

const $ = id => document.getElementById(id);
const icon = (name, cls = '') => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const kbd = action => `<kbd>${escapeHTML(shortCode(prefs.bindings[action]))}</kbd>`;
const baseBindings = Object.fromEntries(Object.entries(INPUTS).map(([k, v]) => [k, v[1]]));
const defaults = { quality: 'high', volume: 0.72, sensitivity: 1, seated: false, comfort: true, height: 1.65, handReach: 2.7, bindings: baseBindings };
function loadPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem('titan-arena-settings')) ?? {};
    return { ...defaults, ...raw, bindings: { ...baseBindings, ...raw.bindings } };
  } catch { return { ...defaults, bindings: { ...baseBindings } }; }
}
let prefs = loadPrefs();
const save = () => { try { localStorage.setItem('titan-arena-settings', JSON.stringify(prefs)); } catch { /* session settings still work */ } };
const urlParams = new URLSearchParams(location.search);
const invite = (urlParams.get('room') ?? '').slice(0, 10).toUpperCase().replace(/[^A-Z0-9]/g, '');
let wsOverride = '';
try {
  const candidate = new URL(urlParams.get('ws') ?? '');
  if (['ws:', 'wss:'].includes(candidate.protocol)) wsOverride = candidate.href;
} catch { /* no custom WebSocket server */ }
// GitHub Pages is static: offer the real offline game and explain that rooms need our Node server.
const staticHost = location.hostname.endsWith('.github.io') && !wsOverride;
let selectedMap = 'island', selectedMode = 'brawl', playerRole = 'knight', userName = '', joinCode = invite;
let overlay = '', returnPanel = '', detailMap = null, game = null, gameImport = null, net = null, netImport = null;
let match = null, room = null, networkState = '', bindAction = '', toastTimer, endedShown = false, preflightError = '';
let autoHostVR = false, starting = false, latestRoomSnapshot = null, startKey = 0;
let capabilities = { supported: false, reason: '' };
const panel = $('panel');

const pick = (on, text) => `<option value="${escapeHTML(on)}">${escapeHTML(text)}</option>`;
const mapOptions = () => ARENAS.map(m => pick(m.id, `${m.label} · ${m.english}`)).join('');
const modeOptions = () => RULESETS.filter(m => m.id !== 'sandbox').map(m => pick(m.id, m.label)).join('');
const button = (text, action, type = 'primary', glyph = '') => `<button class="button ${type}" type="button" data-act="${action}">${glyph ? icon(glyph) : ''}${text}</button>`;
const heading = (type, title, desc = '') => `<div class="eyebrow"><span class="ornament"></span> ${type}</div><h2 id="panel-title">${title}</h2>${desc ? `<p class="panel-intro">${desc}</p>` : ''}`;
let headset = false, desktopInput = false;
async function detectDevice() {
  try { headset = Boolean(await navigator.xr?.isSessionSupported('immersive-vr')); }
  catch { headset = false; }
  if (match || room || starting) return;
  playerRole = headset && !desktopInput ? 'titan' : 'knight';
  if (['play', 'sandbox', 'online'].includes(overlay)) renderPanel();
}
let deviceReady = detectDevice();
navigator.xr?.addEventListener?.('devicechange', () => { deviceReady = detectDevice(); });
const selection = () => loadout(playerRole, { specialty: prefs.specialty, skin: prefs[`${playerRole}Skin`] });
function roleButtons() {
  const { specialty } = selection();
  const locked = room?.players.find(p => p.id === net?.playerId)?.ready ? 'disabled' : '';
  const device = `<div class="device-line">${playerRole === 'titan' ? `${icon('vr')} VR · Гигант` : `${icon('swords')} ПК · Боец`}
    ${headset && !room ? `<button type="button" class="text-button" data-act="device">${desktopInput ? 'Использовать шлем' : 'Играть с клавиатуры'}</button>` : ''}</div>`;
  const roles = specialty ? `<select data-kit="specialty" aria-label="Роль бойца" ${locked}>${Object.entries(SPECIALTIES).map(([id, r]) => pick(id, r.name)).join('')}</select>` : '';
  const outfits = `<select data-kit="skin" aria-label="Костюм" ${locked}>${Object.entries(SKINS[playerRole]).map(([id, name]) => pick(id, name)).join('')}</select>`;
  return `${device}<div class="field kit-field">${roles ? `<label>Роль${roles}</label>` : ''}<label>Костюм${outfits}</label></div><p class="kit-help">${specialty ? SPECIALTIES[specialty].help : 'Костюм меняет только облик гиганта.'}</p>`;
}
const range = (name, title, lo, hi, step, value, sandbox = false) => `<div class="range-row"><label for="${name}">${title}</label><input type="range" id="${name}" ${sandbox ? 'data-sim-setting' : 'data-setting'}="${name}" min="${lo}" max="${hi}" step="${step}" value="${value}"><output for="${name}">${Number(value).toFixed(2)}</output></div>`;

function notify(text) {
  (panel.open ? panel : document.body).append($('toast'));
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500);
}

function mapCards() {
  $('map-grid').innerHTML = ARENAS.map((m, i) => `<article class="map-card" tabindex="0" role="button" aria-label="Арена ${m.label}" data-map-detail="${m.id}"><div class="map-art ${m.id}"></div><span class="map-corner">0${i + 1} / 05</span><div class="map-info"><span class="map-index">${m.tag}</span><h3>${m.label}</h3><span class="map-arrow">${icon('up-right')}</span></div></article>`).join('');
  $('mode-grid').innerHTML = RULESETS.map((m, i) => `<article class="mode-card" tabindex="0" role="button" data-mode="${m.id}" aria-label="Режим ${m.label}"><span class="mode-index">0${i + 1}</span>${icon(m.icon, 'mode-icon')}<h3>${m.label}</h3><p>${m.summary}</p></article>`).join('');
}

function panelContent(type) {
  if (type === 'play' || type === 'sandbox') {
    const box = type === 'sandbox';
    return heading(box ? 'СВОБОДНАЯ ИГРА' : 'ЛОКАЛЬНЫЙ МАТЧ', box ? 'Песочница' : 'Начать игру', box ? 'Настрой физику арены, добавляй объекты и пробуй приёмы без ограничений матча.' : 'Тренировочный матч с ИИ-противником. Для игры с друзьями открой мультиплеер.') + roleButtons() +
      `<div class="panel-divider"></div><label class="field"><select data-pick="map" aria-label="Арена">${mapOptions()}</select></label>${box ? '' : `<label class="field"><select data-pick="mode" aria-label="Режим">${modeOptions()}</select></label>`}` +
      `<div class="panel-actions">${button(playerRole === 'titan' ? 'Подготовить VR' : 'Войти на арену', box ? 'sandbox-local' : 'play-local', 'primary', playerRole === 'titan' ? 'vr' : 'play')}</div>`;
  }
  if (type === 'online') {
    if (!room && staticHost) return heading('СЕТЕВАЯ ИГРА', 'Нужен сервер комнат', 'Сайт на GitHub Pages статический, поэтому WebSocket-комнаты здесь не запускаются. Локальная игра, Sandbox и все пять арен доступны прямо сейчас.') +
      `<div class="notice-card"><b>Как играть с друзьями</b><span>Запусти <code>npm start</code> из папки проекта на компьютере, где установлен Node.js, и открой <code>http://localhost:3000</code>. Полный сервер комнат уже входит в проект.</span><span>Или укажи адрес развёрнутого сервера: <code>?ws=wss://твой-сервер/ws</code></span></div>
      <div class="panel-actions">${button('Sandbox', 'open-sandbox', 'light', 'flask')}${button('Локальная игра', 'open-play', 'primary', 'play')}</div>`;
    if (!room) return heading('СЕТЕВАЯ ИГРА', 'Мультиплеер', 'Создай комнату или введи код друга. Для матча нужны один гигант в VR и минимум один боец на ПК.') +
      `<label class="field"><input id="nickname" type="text" maxlength="24" placeholder="Имя игрока" aria-label="Имя игрока" value="${escapeHTML(userName)}" autocomplete="nickname"></label>${roleButtons()}<div class="panel-divider"></div>
      <div class="field"><select data-pick="map" aria-label="Арена новой комнаты">${mapOptions()}</select><select data-pick="mode" aria-label="Режим новой комнаты">${modeOptions()}</select></div>
      <div class="panel-actions align-right">${button('Создать комнату', 'room-create', 'primary', 'users')}</div>
      <div class="join-row"><input id="join-code" aria-label="Код комнаты" placeholder="КОД КОМНАТЫ" maxlength="10" value="${escapeHTML(joinCode)}" spellcheck="false" autocomplete="off">${button('Подключиться', 'room-join', 'light', 'arrow')}</div>
      <p class="inline-status" id="net-state">${escapeHTML(networkState)}</p>`;
    const me = room.players.find(p => p.id === net?.playerId);
    const allReady = readyToStart(room);
    return heading('СЕТЕВАЯ КОМНАТА', 'Лобби') + `<div class="room-code"><div><small>КОД КОМНАТЫ</small><strong>${escapeHTML(room.code)}</strong></div><button class="icon-btn" data-act="copy-room" type="button" aria-label="Копировать код">${icon('copy')}</button></div>
      <div class="room-meta">${arenaById(room.map).label} <span>·</span> ${modeById(room.mode).label}</div><div class="player-list">${room.players.map(p => `<div class="player-row"><div class="player-name"><i class="ready-dot ${p.ready && p.connected !== false ? 'on' : ''}"></i><b>${escapeHTML(p.name)}</b>${p.id === net.playerId ? '<small>ВЫ</small>' : ''}</div><span class="role">${p.connected === false ? 'НЕТ СВЯЗИ' : p.role === 'titan' ? 'VR-ГИГАНТ' : SPECIALTIES[p.specialty]?.name ?? 'Боец'} · ${SKINS[p.role][p.skin]}</span></div>`).join('')}</div>
      ${roleButtons()}${me?.role === 'titan' && !me.xr ? `<p class="inline-status">${escapeHTML(preflightError || 'Для готовности титана подключи шлем в браузере.')}</p>` : ''}
      <div class="panel-actions wrap"><button class="text-button push-left" type="button" data-act="room-leave">Покинуть комнату</button>${me?.role === 'titan' && !me.xr ? button(game ? 'Войти в VR' : 'Подготовить VR', 'room-xr', 'primary', 'vr') : button(me?.ready ? 'Отменить готовность' : 'Готов', 'room-ready', 'light', 'check')}
      ${room.hostId === net.playerId ? `<button class="button primary" type="button" data-act="room-start" ${!allReady ? 'disabled' : ''}>${icon('play')} Начать</button>` : ''}</div>`;
  }
  if (type === 'settings') return heading('ПАРАМЕТРЫ', 'Настройки') +
    `<h3>Графика и звук</h3><label class="field"><select data-setting="quality" aria-label="Качество графики">${pick('high', 'Высокое качество')}${pick('medium', 'Среднее качество')}${pick('low', 'Низкое качество')}</select></label>
    ${range('volume', 'Громкость', 0, 1, 0.05, prefs.volume)}${range('sensitivity', 'Мышь', 0.35, 2.5, 0.05, prefs.sensitivity)}
    <h3>VR и комфорт</h3><label class="check-row"><input type="checkbox" data-setting="seated" ${prefs.seated ? 'checked' : ''}> Игра сидя</label>
    <label class="check-row"><input type="checkbox" data-setting="comfort" ${prefs.comfort ? 'checked' : ''}> Затемнение при перемещении</label>
    ${range('height', 'Высота (м)', 1.05, 2.05, 0.01, prefs.height)}${range('handReach', 'Размах рук', 1.5, 3.7, 0.1, prefs.handReach)}
    <div class="panel-actions align-left">${button('Перекалибровать VR', 'recenter', 'light', 'target')}</div>
    <h3>Управление</h3><p class="panel-intro">Нажми назначение, затем новую клавишу или кнопку мыши.</p>
    ${Object.entries(INPUTS).map(([action, [label]]) => `<div class="key-row"><span>${label}</span><button class="key-button" type="button" data-bind="${action}" aria-label="Сменить клавишу: ${label}"><kbd>${bindAction === action ? '…' : escapeHTML(shortCode(prefs.bindings[action]))}</kbd></button></div>`).join('')}
    <div class="panel-actions">${button('Сбросить клавиши', 'default-keys', 'light')}${button('Готово', 'back')}</div>`;
  if (type === 'map') {
    const m = arenaById(detailMap);
    return heading(`0${ARENAS.indexOf(m) + 1} / 05 · ${m.english}`, 'Досье арены') + `<div class="arena-detail"><div class="arena-detail-art ${m.id}"></div><div class="arena-detail-copy"><small>${m.tag}</small><h3>${m.label}</h3></div></div><p class="panel-intro">${m.summary}</p><div class="panel-actions">${button('В Sandbox', 'map-sandbox', 'light', 'flask')}${button('Играть здесь', 'map-play', 'primary', 'play')}</div>`;
  }
  if (type === 'credits') return heading('О ПРОЕКТЕ', 'Titanfall Arena', 'Асимметричная браузерная арена, вдохновлённая идеей DAVIGO. Модели, карты, графика и звуки созданы для этого проекта.') + `<div class="credit-list"><span>3D-графика</span><b>Three.js</b><span>Физика</span><b>Rapier.js</b><span>Отслеживание VR</span><b>WebXR</b><span>Мультиплеер</span><b>WebSocket</b></div><div class="panel-actions">${button('Закрыть', 'back')}</div>`;
  if (type === 'exit') return heading('ГЛАВНОЕ МЕНЮ', 'Завершить сессию?', 'После выхода вкладку можно закрыть обычным способом.') + `<div class="panel-actions">${button('Отмена', 'back', 'light')}${button('Завершить', 'exit-confirm')}</div>`;
  if (type === 'exited') return heading('TITANFALL ARENA', 'Сессия завершена', 'Можно закрыть вкладку или вернуться в главное меню.') + `<div class="panel-actions">${button('Главное меню', 'back')}</div>`;
  if (type === 'loading') return heading('TITANFALL ARENA', 'Собираем арену', 'Загружаем физику и трёхмерную сцену…') + '<div class="loading-line"></div>';
  if (type === 'vr-launch') return heading('WEBXR', 'Подключение титана', escapeHTML(preflightError || (capabilities.supported ? 'Надень шлем и возьми оба контроллера. После входа в VR сохрани нейтральную позу на первую секунду.' : capabilities.reason || 'Проверяем, доступен ли шлем.'))) + `<div class="panel-actions">${button('В меню', 'quit', 'light')}${capabilities.supported ? button('Войти в VR', 'enter-vr', 'primary', 'vr') : button('Проверить снова', 'probe-vr', 'light', 'target')}</div>`;
  if (type === 'pause') return heading(match?.online ? 'СЕТЕВОЙ МАТЧ' : 'ЛОКАЛЬНАЯ ИГРА', 'Меню матча', match?.online ? 'Сетевой матч продолжается.' : 'Матч на паузе.') + `<div class="panel-actions wrap">${button('Выйти', 'quit', 'light')}${button('Настройки', 'options-in-game', 'light', 'settings')}${match?.role === 'titan' && !game?.immersive ? button('Вернуться в VR', 'enter-vr', 'primary', 'vr') : button('Продолжить', 'back', 'primary', 'play')}</div>`;
  if (type === 'tools') {
    const s = game?.sim?.settings ?? {};
    const items = { titan: ['Титан', 'mark'], knight: ['Рыцарь', 'swords'], boulder: ['Валун', 'gem'], tree: ['Дерево', 'map'], column: ['Колонна', 'tower'], earth: ['Участок земли', 'target'], bomb: ['Подбор бомб', 'flask'], rocket: ['Подбор ракет', 'arrow'], launcher: ['Установка', 'target'], cannon: ['Пушка', 'shield'], 'live-bomb': ['Поджечь бомбу', 'flask'], 'live-rocket': ['Запустить ракету', 'arrow'] };
    return heading('SANDBOX / ИНСТРУМЕНТЫ', 'Песочница', 'Новый объект появится перед рыцарем или у точки старта.') + `<div class="option-grid">${Object.entries(items).map(([id, [name, glyph]]) => `<button class="option compact" type="button" data-spawn="${id}">${icon(glyph)}<b>${name}</b></button>`).join('')}</div><h3>Физика титана</h3>` +
      range('titanScale', 'Масштаб', 0.65, 1.45, 0.05, s.titanScale ?? 1, true) + range('armor', 'Броня', 0.35, 3, 0.05, s.armor ?? 1, true) + range('impact', 'Сила удара', 0.45, 2.5, 0.05, s.impact ?? 1, true) +
      `<label class="check-row"><input type="checkbox" data-sim-setting="destruction" ${s.destruction ? 'checked' : ''}> Разрушения арены</label><div class="panel-actions">${button('Сбросить арену', 'restart', 'light')}${button('Продолжить', 'back')}</div>`;
  }
  if (type === 'result') {
    const info = game?.snapshot?.ended;
    const title = info?.winner === 'knights' ? 'Рыцари победили' : 'Титан победил';
    const reason = { 'core-destroyed': 'Кристалл титана разрушен.', 'knights-eliminated': 'У рыцарей закончились возрождения.', 'time-limit': 'Время матча истекло.', 'tower-control': 'Рыцари удержали башни.', 'relic-deliveries': 'Артефакты доставлены.', 'player-left': 'Одна из сторон покинула комнату.' }[info?.reason];
    return heading('МАТЧ ЗАВЕРШЁН', title, reason ?? 'Арена ждёт следующего боя.') + `<div class="panel-actions">${button(match?.online ? 'Выйти из комнаты' : 'В главное меню', 'quit', 'light')}${button(match?.online ? 'В лобби комнаты' : 'Ещё матч', match?.online ? 'room-return' : 'restart', 'primary', 'play')}</div>`;
  }
  return '';
}

function renderPanel() {
  $('panel-body').innerHTML = panelContent(overlay);
  $('panel-body').querySelectorAll('[data-kit]').forEach(el => { el.value = selection()[el.dataset.kit]; });
  $('panel-body').querySelectorAll('[data-pick]').forEach(el => { el.value = el.dataset.pick === 'map' ? selectedMap : selectedMode; });
  $('panel-body').querySelectorAll('select[data-setting]').forEach(el => { el.value = prefs[el.dataset.setting]; });
}

function open(type) {
  game?.releasePointer();
  overlay = type;
  bindAction = '';
  renderPanel();
  if (!panel.open) panel.showModal();
  if (type === 'online' && !staticHost) initializeNet().then(client => client.connect()).catch(err => notify(err.message));
}

function close() {
  bindAction = '';
  if (overlay === 'settings' && returnPanel) {
    const back = returnPanel;
    returnPanel = '';
    open(back);
    return;
  }
  overlay = '';
  if ($('toast').parentElement === panel) document.body.append($('toast'));
  if (panel.open) panel.close();
}

function revealGame(visible) {
  $('game').hidden = !visible;
  $('lobby').hidden = visible;
  document.documentElement.classList.toggle('playing', visible);
}

async function initializeGame() {
  if (game) return game;
  gameImport ??= import('./game-client.js');
  const { createGame } = await gameImport;
  if (game) return game;
  game = createGame($('game-canvas'), {
    settings: () => prefs,
    blocked: () => Boolean(overlay),
    onHud: drawHUD,
    onPointer: () => {},
    onMenu: (key, event) => {
      if (key === 'Escape') { event.preventDefault(); open('pause'); }
      if (key === 'Tab' && match?.mode === 'sandbox') { event.preventDefault(); open('tools'); }
    },
    onXRStart: () => {
      preflightError = '';
      if (match?.online || room) {
        net?.setXR(true, prefs);
        if (room?.phase !== 'playing') net?.setReady(true);
        if (overlay === 'online') renderPanel();
      }
      if (overlay === 'vr-launch' || overlay === 'pause') close();
    },
    onXREnd: () => {
      net?.setXR(false);
      autoHostVR = false;
      if (match?.role === 'titan' && !match.online && !overlay) open('vr-launch');
      else if (room && !match) { game?.stop(); revealGame(false); net?.setReady(false); open('online'); }
      else if (match?.role === 'titan' && match.online && !overlay) open('pause');
    },
    onXRState: () => {},
  });
  game.configure();
  return game;
}

function readyToStart(lobby) {
  const knights = lobby.players.filter(p => p.role === 'knight');
  const titans = lobby.players.filter(p => p.role === 'titan');
  return knights.length >= 1 && knights.length <= 4 && titans.length === 1 && titans[0].xr && lobby.players.every(p => p.ready && p.connected !== false);
}

async function initializeNet() {
  if (net) return net;
  if (staticHost) throw new Error('На GitHub Pages нет WebSocket-сервера. Запусти npm start локально.');
  netImport ??= import('./net.js');
  const { createNetwork } = await netImport;
  if (net) return net;
  net = createNetwork({
    url: wsOverride || undefined,
    onStatus: state => {
      const kind = typeof state === 'string' ? state : state?.status;
      networkState = { connecting: 'Подключение к серверу…', reconnecting: 'Восстанавливаем соединение…', connected: '', open: '', disconnected: 'Связь с сервером потеряна.', closed: 'Нет подключения.' }[kind] ?? '';
      if ($('net-state')) $('net-state').textContent = networkState;
      if (kind === 'reconnecting' && match?.online) notify('Восстанавливаем соединение…');
    },
    onError: (error, code) => {
      starting = false;
      const labels = { CONNECTION: 'Не удалось подключиться к серверу.', RESUME_EXPIRED: 'Время на переподключение истекло.', ROOM_NOT_FOUND: 'Комната не найдена. Проверь код.', ROLE_FULL: 'Для этой роли нет свободного места.', TITAN_XR: 'Титан ещё не подключил шлем.', NOT_READY: 'Не все игроки готовы.', SESSION_MOVED: 'Эта сессия открыта в другой вкладке.' };
      notify(labels[code] ?? error?.message ?? String(error));
    },
    onRoom: next => {
      room = next;
      const me = room?.players?.find(p => p.id === net?.playerId);
      playerRole = me?.role ?? (headset && !desktopInput ? 'titan' : 'knight');
      if (me?.specialty) prefs.specialty = me.specialty;
      if (me?.skin) prefs[`${me.role}Skin`] = me.skin;
      if (me?.role !== 'titan' && !match && game?.immersive) game.endXR();
      if (overlay === 'online') renderPanel();
      if (room?.phase === 'lobby' && match?.online && !starting) {
        stopGame(false, true);
        open('online');
      }
      if (!room && match?.online) { stopGame(false, true); open('online'); }
      if (room && autoHostVR && !starting && room.phase === 'lobby' && room.hostId === net.playerId && readyToStart(room)) {
        starting = true;
        net.start();
      }
    },
    onStart: payload => startNetworkRound(payload),
    onSnapshot: snap => {
      latestRoomSnapshot = snap;
      if (!match?.online && room && !starting) startNetworkRound();
      if (match?.online) game?.receive(snap);
    },
  });
  return net;
}

async function startOffline(mode, again = false) {
  await deviceReady;
  const map = again ? match.map : selectedMap;
  const role = again ? match.role : playerRole;
  const settings = again ? { ...game?.sim?.settings, handReach: prefs.handReach } : { handReach: prefs.handReach };
  const epoch = ++startKey;
  open('loading');
  try {
    const client = await initializeGame();
    if (epoch !== startKey) return;
    client.unlock();
    revealGame(true);
    match = { map, mode, role, online: false };
    endedShown = false;
    if (!await client.offline({ map, mode, playerRole: role, simulationSettings: settings, selection: selection() }) || epoch !== startKey) return;
    $('sandbox-tools').hidden = mode !== 'sandbox' || role !== 'knight';
    if (role === 'titan' && !client.immersive) {
      capabilities = await client.probeXR();
      open('vr-launch');
    } else close();
  } catch (error) {
    console.error(error);
    stopGame();
    notify(`Не удалось запустить арену: ${error.message}`);
  }
}

async function startNetworkRound(payload = {}) {
  if (match?.online) return;
  starting = true;
  const epoch = ++startKey;
  const me = room?.players.find(p => p.id === net?.playerId);
  const next = { map: payload?.map ?? room?.map ?? selectedMap, mode: payload?.mode ?? room?.mode ?? selectedMode, role: me?.role ?? playerRole, online: true };
  try {
    const client = await initializeGame();
    if (epoch !== startKey) return;
    match = next;
    endedShown = false;
    revealGame(true);
    $('sandbox-tools').hidden = true;
    client.online(net, net.playerId, next.role);
    if (latestRoomSnapshot) client.receive(latestRoomSnapshot);
    close();
    client.unlock();
  } catch (error) {
    console.error(error);
    notify(`Не удалось запустить матч: ${error.message}`);
  } finally { starting = false; }
}

function stopGame(leave = false, keepPanel = false) {
  ++startKey;
  const wasOnline = match?.online;
  match = null;
  game?.stop();
  latestRoomSnapshot = null;
  starting = false;
  revealGame(false);
  endedShown = false;
  $('game-center').hidden = true;
  $('game-hint').hidden = true;
  if (leave && (wasOnline || room)) net?.leave();
  if (!keepPanel) close();
}

async function prepareRoomXR() {
  const alreadyPrepared = game;
  try {
    if (!alreadyPrepared) {
      await initializeGame();
      preflightError = 'Готово к проверке шлема. Нажми «Войти в VR».';
      renderPanel();
      return;
    }
    const me = room?.players.find(p => p.id === net.playerId);
    if (me?.role !== 'titan') return;
    $('game').hidden = false;
    if (!match) game.online(net, net.playerId, 'titan', true);
    autoHostVR = room?.hostId === net.playerId;
    await game.beginXR();
  } catch (error) {
    if (!match) { game?.stop(); revealGame(false); }
    autoHostVR = false;
    preflightError = error.message;
    notify(preflightError);
    renderPanel();
  }
}

function drawHUD(snap, mine, locked) {
  if (!match) return;
  const o = snap.objective ?? {};
  const inv = mine?.inventory ?? {};
  const key = mine?.entityId;
  const knight = snap.entities.find(e => e.id === key);
  const isTitan = mine?.role === 'titan' || match.role === 'titan';
  const objectives = { brawl: ['Разбей броню. Уничтожь ядро.', 'Защищай ядро. Останови рыцарей.'], tower: ['Захватывай и удерживай башни.', 'Не позволяй занять башни.'], capture: ['Доставляй артефакты к точкам.', 'Помешай доставить артефакты.'], classic: ['Разрушь ядро бомбами и пушками.', 'Защищай ядро от бомб.'], sandbox: ['Свободная практика', 'Свободная практика'] };
  const desc = objectives[snap.mode]?.[Number(isTitan)] ?? '';
  const timer = o.remaining ?? o.timeLeft ?? o.remainingTime;
  const number = typeof timer === 'number' && Number.isFinite(timer) ? Math.max(0, Math.ceil(timer)) : null;
  const clock = number === null ? '' : `${Math.floor(number / 60)}:${String(number % 60).padStart(2, '0')}`;
  const score = o.score ?? o.points ?? o.delivered;
  const teamLives = o.teamLives ?? o.teamRespawns;
  const scoreline = [clock, typeof score === 'number' ? `${Math.floor(score)}${o.target ?? o.goal ? ` / ${o.target ?? o.goal}` : ''}` : null, typeof teamLives === 'number' ? `Возрождения: ${teamLives}` : null].filter(Boolean).join(' · ');
  $('hud-map').textContent = arenaById(snap.map).label;
  const alert = arenaAlert(snap, knight);
  $('arena-alert').hidden = !alert;
  if ($('arena-alert').textContent !== alert) $('arena-alert').textContent = alert;
  $('hud-mode').textContent = modeById(snap.mode).english;
  $('hud-objective').innerHTML = `<b>${desc}</b>${scoreline ? `<small>${escapeHTML(scoreline)}</small>` : ''}${snap.titan?.exposed ? '<small class="exposed">Ядро открыто</small>' : ''}`;
  const slots = isTitan ? [['vr', 'Правая рука / левая рука', 'Контроллеры'], ['gem', 'Ядро', snap.titan?.exposed ? 'Открыто' : 'Под бронёй']] : [
    ['flask', 'Бомбы', `${inv.bombs ?? 0}`], ...(mine?.specialty === 'assassin' ? [] : [['arrow', 'Ракеты', `${inv.rockets ?? 0}`]]),
    ['shield', 'ОЗ / Броня', `${Math.ceil(knight?.hp ?? 0)} / ${Math.ceil(mine?.armor ?? 0)}`], ['swords', 'Жизни', mine?.lives === null ? '∞' : `${Math.max(0, mine?.lives ?? 0)}`],
  ];
  $('hud-loadout').innerHTML = slots.map(([glyph, label, value]) => `<div class="loadout-slot">${icon(glyph)}<span><small>${label}</small><b>${escapeHTML(value)}</b></span></div>`).join('');
  const specialty = SPECIALTIES[mine?.specialty];
  const cooldown = at => at > snap.time ? ` (${Math.ceil(at - snap.time)} с)` : '';
  const skills = specialty?.skills?.map((label, i) => `${kbd(i ? 'secondary' : 'skill')} ${label}${cooldown(i ? mine.secondaryAt : mine.skillAt)}`).join(' ') ?? `${kbd('roll')} ${knight?.meta.invisible ? 'Невидим' : 'Маскировка' + cooldown(mine?.skillAt)}`;
  $('hud-keys').innerHTML = isTitan ? 'Хват — захват · Триггер — парирование' : `${kbd('jump')} Прыжок ${snap.mode === 'classic' ? '' : `${kbd('grapple')} Крюк`} ${kbd('interact')} Действие<br>${skills}`;
  $('crosshair').hidden = isTitan || !mine?.alive;
  let hint = '';
  if (!isTitan && knight && mine?.alive) {
    const nearby = snap.entities.filter(e => ['supply', 'launcher', 'relic', 'projectile'].includes(e.kind) && Math.hypot(...e.p.map((n, i) => n - knight.p[i])) < 3.2);
    const item = nearby.find(e => (mine.specialty !== 'assassin' || (e.kind !== 'launcher' && e.meta.weapon !== 'rocket')) && (e.kind !== 'projectile' || e.meta.weapon === 'rocket'));
    const lever = snap.entities.find(e => e.kind === 'lever' && Math.hypot(...e.p.map((n, i) => n - knight.p[i])) <= 2);
    if (lever) hint = `${kbd('interact')} ${ { spikes: 'Шипы', ballista: 'Арбалет', rockfall: 'Обвал скалы' }[lever.style]}${cooldown(lever.meta.readyAt)}`;
    else if (item) hint = item.kind === 'launcher' ? `${kbd('reload')} Зарядить ${kbd('interact')} Запустить` : `${kbd('interact')} ${item.kind === 'relic' ? 'Артефакт' : item.kind === 'projectile' ? 'Оседлать ракету' : 'Подобрать боеприпас'}`;
    else if (knight.meta.held) hint = `${kbd('jump')} ${kbd('interact')} Вырваться из захвата`;
    else if (!locked && !overlay) hint = `${icon('target')} Кликни на арену, чтобы управлять камерой`;
  }
  $('game-hint').hidden = !hint;
  if (hint && $('game-hint').innerHTML !== hint) $('game-hint').innerHTML = hint;
  $('game-center').hidden = isTitan || mine?.alive !== false || Boolean(snap.ended);
  if (!$('game-center').hidden) {
    const wait = mine.respawnAt === null ? null : Math.max(0, Math.ceil(mine.respawnAt - snap.time));
    $('game-center').innerHTML = `<h2>${wait === null ? 'Пал в бою' : `Возрождение: ${wait}`}</h2><p>${wait === null ? 'Наблюдение за матчем' : 'Приготовься снова выйти на арену'}</p>`;
  }
  if (snap.ended && !endedShown) {
    endedShown = true;
    if (game.immersive) game.endXR();
    open('result');
  }
}

async function operate(action) {
  switch (action) {
    case 'device':
      desktopInput = !desktopInput;
      playerRole = headset && !desktopInput ? 'titan' : 'knight';
      renderPanel();
      break;
    case 'back': close(); break;
    case 'play-local': await startOffline(selectedMode); break;
    case 'open-play': open('play'); break;
    case 'open-sandbox': open('sandbox'); break;
    case 'sandbox-local': await startOffline('sandbox'); break;
    case 'map-play': selectedMap = detailMap; open('play'); break;
    case 'map-sandbox': selectedMap = detailMap; open('sandbox'); break;
    case 'options-in-game': returnPanel = 'pause'; open('settings'); break;
    case 'exit-confirm': stopGame(true); net?.disconnect(); open('exited'); break;
    case 'quit': stopGame(true); break;
    case 'restart': if (match && !match.online) await startOffline(match.mode, true); break;
    case 'probe-vr': capabilities = await game.probeXR(); preflightError = ''; renderPanel(); break;
    case 'enter-vr':
      try { await game.beginXR(); } catch (err) { preflightError = err.message; notify(preflightError); renderPanel(); }
      break;
    case 'recenter': if (game?.immersive) { game.calibrate(); notify('Калибровка запрошена.'); } else notify('В VR калибровка доступна в меню контроллера.'); break;
    case 'default-keys': prefs.bindings = { ...baseBindings }; save(); renderPanel(); break;
    case 'room-create':
    case 'room-join': {
      if (action === 'room-join' && !joinCode.trim()) { notify('Введи код комнаты.'); break; }
      const client = await initializeNet();
      await deviceReady;
      const device = playerRole === 'titan' ? 'vr' : 'pc';
      const name = userName.trim() || (device === 'vr' ? 'Гигант' : 'Боец');
      if (action === 'room-create') await client.create({ name, device, ...selection(), map: selectedMap, mode: selectedMode });
      else await client.join({ name, device, ...selection(), code: joinCode });
      break;
    }
    case 'room-leave': net?.leave(); if (!match) { game?.stop(); revealGame(false); } break;
    case 'room-ready': net?.setReady(!room?.players.find(p => p.id === net.playerId)?.ready); break;
    case 'room-xr': await prepareRoomXR(); break;
    case 'room-start': if (!starting && room && readyToStart(room)) { starting = true; net?.start(); } break;
    case 'room-return': net?.returnToLobby(); break;
    case 'copy-room':
      try { await navigator.clipboard.writeText(room.code); notify(`Код ${room.code} скопирован.`); }
      catch { notify(`Код комнаты: ${room.code}`); }
      break;
  }
}

document.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return;
  const el = event.target.closest('[data-open],[data-close],[data-act],[data-map-detail],[data-mode],[data-bind],[data-spawn]');
  if (!el) return;
  const d = el.dataset;
  if (d.open) open(d.open);
  else if ('close' in d) { if (overlay === 'vr-launch' && !game?.immersive) stopGame(); else close(); }
  else if (d.act) operate(d.act).catch(err => notify(err.message));
  else if (d.mapDetail) { detailMap = d.mapDetail; open('map'); }
  else if (d.mode) { if (d.mode === 'sandbox') open('sandbox'); else { selectedMode = d.mode; open('play'); } }
  else if (d.bind) { bindAction = d.bind; renderPanel(); }
  else if (d.spawn) {
    if (game?.sim?.sandboxSpawn(d.spawn)) notify('Объект добавлен.');
    else notify('Достигнут лимит объектов.');
  }
});

document.addEventListener('keydown', event => {
  if (bindAction) {
    if (event.code === 'Escape') { bindAction = ''; renderPanel(); }
    else if (event.code && !['Tab', 'MetaLeft', 'MetaRight'].includes(event.code)) bind(event.code);
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (['Enter', 'Space'].includes(event.code) && event.target.matches?.('article[role="button"]')) {
    event.preventDefault();
    event.target.click();
  }
  if (event.code === 'Enter' && event.target.id === 'join-code') operate('room-join').catch(err => notify(err.message));
  if (event.code === 'Tab' && overlay === 'tools') { event.preventDefault(); close(); }
}, true);
document.addEventListener('mousedown', event => {
  if (bindAction) { event.preventDefault(); event.stopPropagation(); bind(`Mouse${event.button}`); }
}, true);
document.addEventListener('contextmenu', event => { if (overlay === 'settings') event.preventDefault(); });

function bind(code) {
  const action = bindAction;
  const duplicate = Object.keys(prefs.bindings).find(k => prefs.bindings[k] === code && k !== action);
  if (duplicate) prefs.bindings[duplicate] = prefs.bindings[action];
  prefs.bindings[action] = code;
  save();
  bindAction = '';
  renderPanel();
}

document.addEventListener('input', event => {
  const el = event.target;
  if (el.id === 'nickname') userName = el.value;
  if (el.id === 'join-code') { joinCode = el.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); el.value = joinCode; }
  if (el.type === 'range') {
    const out = el.parentNode.querySelector('output');
    if (out) out.value = Number(el.value).toFixed(2);
  }
});

document.addEventListener('change', event => {
  const el = event.target;
  if (el.dataset.kit) {
    prefs[el.dataset.kit === 'skin' ? `${playerRole}Skin` : 'specialty'] = el.value;
    save();
    if (room && overlay === 'online') net.setLoadout(selection());
    renderPanel();
  }
  if (el.dataset.pick === 'map') selectedMap = el.value;
  if (el.dataset.pick === 'mode') selectedMode = el.value;
  const value = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
  if (el.dataset.setting) {
    prefs[el.dataset.setting] = value;
    game?.configure();
    if (el.dataset.setting === 'handReach') {
      game?.sim?.configure({ handReach: value });
      if (game?.immersive && room) net?.setXR(true, prefs);
    }
    save();
  }
  if (el.dataset.simSetting) game?.sim?.configure({ [el.dataset.simSetting]: value });
});

panel.addEventListener('cancel', event => {
  event.preventDefault();
  if (overlay === 'loading') return;
  if (overlay === 'vr-launch' && !game?.immersive) stopGame();
  else close();
});
$('pause').addEventListener('click', () => open('pause'));
$('sandbox-tools').addEventListener('click', () => open('tools'));
$('game-canvas').addEventListener('pointerdown', () => game?.unlock());
window.addEventListener('keydown', () => { if (match && !overlay) game?.unlock(); });
window.addEventListener('hashchange', () => {
  document.querySelectorAll('.nav a').forEach(el => el.classList.toggle('active', el.hash === (location.hash || '#home')));
});
document.addEventListener('visibilitychange', () => { if (document.hidden) game?.releasePointer(); });
mapCards();
try {
  if (invite || Object.keys(sessionStorage).some(key => key.startsWith('titanfall-arena:session:'))) open('online');
} catch { if (invite) open('online'); }
