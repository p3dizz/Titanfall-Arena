export function createNetwork({ onStatus, onRoom, onSnapshot, onError, onStart, onLatency, url } = {}) {
  const endpoint = new URL(url ?? '/ws', globalThis.location?.href);
  if (endpoint.protocol === 'http:') endpoint.protocol = 'ws:';
  if (endpoint.protocol === 'https:') endpoint.protocol = 'wss:';
  if (!['ws:', 'wss:'].includes(endpoint.protocol) || endpoint.hash) throw new Error('Invalid game WebSocket URL.');

  const storageKey = `titanfall-arena:session:${endpoint.href}`;
  let token = null;
  try { token = globalThis.sessionStorage?.getItem(storageKey) ?? null; } catch { /* Storage is optional. */ }

  let socket = null;
  let status = 'disconnected';
  let room = null;
  let playerId = null;
  let matchId = null;
  let latency = null;
  let pingAt = null;
  let lastPongAt = 0;
  let pingTimer = null;
  let retryTimer = null;
  let retries = 0;
  let enabled = false;
  let reportedConnectionError = false;
  let awaitingResume = false;
  let pendingEntry = null;
  let leaving = false;
  let xrActive = false;
  let handReach = 2.7;
  let inputAt = -Infinity;
  let snapshotEntities = new Map();
  let snapshotTick = null;
  let syncAt = -Infinity;

  function updateStatus(value) {
    if (status === value) return;
    status = value;
    onStatus?.(value);
  }

  function saveToken(value) {
    token = value;
    try {
      if (value) globalThis.sessionStorage?.setItem(storageKey, value);
      else globalThis.sessionStorage?.removeItem(storageKey);
    } catch { /* The in-memory token still enables reconnects. */ }
  }

  function updateRoom(value) {
    room = value;
    if (room?.phase === 'lobby' || !room) {
      matchId = null;
      snapshotTick = null;
      snapshotEntities.clear();
    }
    onRoom?.(room);
  }

  function clearPlayer() {
    playerId = null;
    matchId = null;
    if (room) updateRoom(null);
  }

  function send(message, input = false) {
    if (socket?.readyState !== WebSocket.OPEN || (input && socket.bufferedAmount > 32 * 1024)) return false;
    try { socket.send(JSON.stringify(message)); return true; } catch { return false; }
  }

  function ping() {
    const time = performance.now();
    if (socket && time - lastPongAt > 12_000) {
      const stalled = socket;
      socket = null;
      awaitingResume = false;
      clearPing();
      stalled.close();
      retry();
      return;
    }
    if (send({ type: 'ping', time })) pingAt = time;
  }

  function clearPing() {
    clearInterval(pingTimer);
    pingTimer = null;
    pingAt = null;
    latency = null;
  }

  function enterWhenReady() {
    if (!pendingEntry || leaving || awaitingResume || status !== 'connected') return;
    if (send(pendingEntry)) pendingEntry = null;
  }

  function receive(event) {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (!message) return;
    switch (message.type) {
      case 'joined':
        awaitingResume = false;
        saveToken(message.token);
        if (leaving) {
          send({ type: 'leave' });
          updateStatus('connected');
          break;
        }
        playerId = message.playerId;
        send({ type: 'xr', active: xrActive, handReach });
        updateStatus('connected');
        updateRoom(message.room);
        enterWhenReady();
        break;
      case 'room':
        if (playerId && !leaving) updateRoom(message.room);
        break;
      case 'left':
        awaitingResume = false;
        leaving = false;
        saveToken(null);
        clearPlayer();
        updateStatus('connected');
        enterWhenReady();
        break;
      case 'start':
        if (playerId && !leaving && message.matchId !== matchId) {
          matchId = message.matchId;
          inputAt = -Infinity;
          snapshotTick = null;
          snapshotEntities.clear();
          onStart?.({ matchId, room, playerId });
        }
        break;
      case 'snapshot':
        if (playerId && !leaving && Array.isArray(message.snapshot?.entities)) {
          snapshotTick = message.snapshot.tick;
          snapshotEntities = new Map(message.snapshot.entities.map(e => [e.id, e]));
          onSnapshot?.(message.snapshot);
        }
        break;
      case 'delta':
        if (!playerId || leaving) break;
        if (snapshotTick !== message.base) {
          const now = performance.now();
          if (now - syncAt >= 350 && send({ type: 'sync' })) syncAt = now;
          break;
        }
        for (const id of message.removed) snapshotEntities.delete(id);
        for (const e of message.changed) snapshotEntities.set(e.id, e);
        snapshotTick = message.frame.tick;
        onSnapshot?.({ ...message.frame, entities: [...snapshotEntities.values()] });
        break;
      case 'pong':
        if (pingAt !== null && pingAt === message.time) {
          lastPongAt = performance.now();
          latency = Math.round(Math.max(0, lastPongAt - pingAt));
          onLatency?.(latency);
        }
        break;
      case 'error':
        if (message.code === 'RESUME_EXPIRED') {
          awaitingResume = false;
          saveToken(null);
          clearPlayer();
          if (!pendingEntry && !leaving) onError?.(message.message, message.code);
          leaving = false;
          updateStatus('connected');
          enterWhenReady();
        } else {
          onError?.(message.message, message.code);
        }
        break;
    }
  }

  function retry() {
    if (!enabled || retryTimer !== null) return;
    const delay = Math.min(4000, 250 * 2 ** Math.min(4, retries++));
    retryTimer = setTimeout(() => {
      retryTimer = null;
      openSocket();
    }, delay);
    updateStatus('reconnecting');
  }

  function connectionError() {
    if (reportedConnectionError) return;
    reportedConnectionError = true;
    onError?.('Could not reach the game server.', 'CONNECTION');
  }

  function openSocket() {
    if (!enabled || socket) return;
    let current;
    try { current = new WebSocket(endpoint.href); } catch { connectionError(); retry(); return; }
    socket = current;
    current.addEventListener('open', () => {
      if (socket !== current) return;
      retries = 0;
      reportedConnectionError = false;
      awaitingResume = Boolean(token);
      if (awaitingResume) send({ type: 'resume', token });
      else {
        leaving = false;
        updateStatus('connected');
        enterWhenReady();
      }
      if (socket === current) {
        lastPongAt = performance.now();
        ping();
        pingTimer = setInterval(ping, 3000);
      }
    });
    current.addEventListener('message', event => { if (socket === current) receive(event); });
    current.addEventListener('error', () => { if (socket === current && status === 'connecting') connectionError(); });
    current.addEventListener('close', event => {
      if (socket !== current) return;
      socket = null;
      awaitingResume = false;
      clearPing();
      if (event.code === 4001) {
        enabled = false;
        pendingEntry = null;
        leaving = false;
        saveToken(null);
        clearPlayer();
        updateStatus('disconnected');
        onError?.('This room session was opened by another connection.', 'SESSION_MOVED');
      } else {
        retry();
      }
    });
  }

  function connect() {
    enabled = true;
    if (socket || retryTimer !== null) return;
    updateStatus(token ? 'reconnecting' : 'connecting');
    openSocket();
  }

  function requestEntry(message) {
    if (room && !leaving) { onError?.('Leave your current room first.', 'IN_ROOM'); return; }
    pendingEntry = message;
    connect();
    enterWhenReady();
  }

  function roomAction(message) {
    if (playerId && !leaving && status === 'connected') send(message);
  }

  function leave() {
    pendingEntry = null;
    leaving = true;
    clearPlayer();
    if (socket?.readyState === WebSocket.OPEN) send({ type: 'leave' });
    else if (token) connect();
    else leaving = false;
  }

  function disconnect() {
    enabled = false;
    clearTimeout(retryTimer);
    retryTimer = null;
    clearPing();
    retries = 0;
    pendingEntry = null;
    awaitingResume = false;
    const current = socket;
    socket = null;
    current?.close();
    updateStatus('disconnected');
  }

  return {
    connect,
    create: ({ name, map, mode, role } = {}) => requestEntry({ type: 'create', name, map, mode, role }),
    join: ({ code, name, role } = {}) => requestEntry({ type: 'join', code, name, role }),
    setRole: role => roomAction({ type: 'role', role }),
    setReady: ready => roomAction({ type: 'ready', ready: Boolean(ready) }),
    setXR(active, options = {}) {
      xrActive = Boolean(active);
      if (Number.isFinite(options.handReach)) handReach = options.handReach;
      roomAction({ type: 'xr', active: xrActive, handReach });
    },
    start: () => roomAction({ type: 'start' }),
    leave,
    sendInput(input) {
      if (!playerId || leaving || status !== 'connected' || room?.phase !== 'playing') return;
      const now = performance.now();
      if (now - inputAt >= 10 && send({ type: 'input', input }, true)) inputAt = now;
    },
    returnToLobby: () => roomAction({ type: 'return' }),
    disconnect,
    get status() { return status; },
    get room() { return room; },
    get playerId() { return playerId; },
    get latency() { return latency; },
  };
}
