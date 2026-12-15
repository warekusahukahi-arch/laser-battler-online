const API_ORIGIN = (window.GAME_API_ORIGIN || '').replace(/\/+$/, '');
const ARENA_WIDTH = 1200;
const ARENA_HEIGHT = 800;
const PLAYER_RADIUS = 18;

const SUB_WEAPONS = {
  bomb: { name: 'ボム', cooldownMs: 4200, desc: '壁を越える爆弾' },
  jump: { name: 'ジャンプ', cooldownMs: 3200, desc: '無敵跳躍回避' },
  dash: { name: 'ダッシュ', cooldownMs: 2400, desc: '高速ブースト' },
  trap: { name: 'トラップ', cooldownMs: 5500, desc: 'ステルス地雷' },
  shield: { name: 'シールド', cooldownMs: 6500, desc: '2.5秒バリア' },
};

function modeLabel(mode) {
  return ({
    deathmatch: 'デスマッチ',
    team: 'チーム戦',
    stock1: '残機戦 1機',
    stock3: '残機戦 3機',
    stock5: '残機戦 5機',
  })[mode] || 'デスマッチ';
}

function stockLimitForMode(mode) {
  if (mode === 'stock1') return 1;
  if (mode === 'stock3') return 3;
  if (mode === 'stock5') return 5;
  return null;
}

const POWERUP_META = {
  speed: { label: 'SPD', color: '#38bdf8' },
  rapid: { label: 'RPD', color: '#facc15' },
  reflect: { label: 'REF+', color: '#c084fc' },
  triple: { label: '3WAY', color: '#fb7185' },
  barrier: { label: 'BAR', color: '#34d399' },
};

function rect(x, y, w, h) {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}
function diamond(cx, cy, rx, ry) {
  return [
    { x: cx, y: cy - ry },
    { x: cx + rx, y: cy },
    { x: cx, y: cy + ry },
    { x: cx - rx, y: cy },
  ];
}
function octagon(cx, cy, r) {
  const k = r * 0.414;
  return [
    { x: cx - k, y: cy - r },
    { x: cx + k, y: cy - r },
    { x: cx + r, y: cy - k },
    { x: cx + r, y: cy + k },
    { x: cx + k, y: cy + r },
    { x: cx - k, y: cy + r },
    { x: cx - r, y: cy + k },
    { x: cx - r, y: cy - k },
  ];
}

const MAPS = {
  arena_mirror: {
    id: 'arena_mirror',
    name: 'ミラー・アリーナ',
    walls: [
      diamond(600, 400, 75, 75),
      rect(240, 180, 120, 40),
      rect(240, 180, 40, 120),
      rect(840, 180, 120, 40),
      rect(920, 180, 40, 120),
      rect(240, 580, 120, 40),
      rect(240, 500, 40, 120),
      rect(840, 580, 120, 40),
      rect(920, 500, 40, 120),
      diamond(150, 400, 35, 55),
      diamond(1050, 400, 35, 55),
      rect(540, 110, 120, 32),
      rect(540, 658, 120, 32),
    ],
  },
  corridor_cross: {
    id: 'corridor_cross',
    name: 'クロス・コリドー',
    walls: [
      diamond(480, 290, 55, 55),
      diamond(720, 290, 55, 55),
      diamond(480, 510, 55, 55),
      diamond(720, 510, 55, 55),
      rect(200, 320, 36, 160),
      rect(964, 320, 36, 160),
      rect(500, 100, 200, 32),
      rect(500, 668, 200, 32),
      [{ x: 0, y: 150 }, { x: 150, y: 0 }, { x: 0, y: 0 }],
      [{ x: 1200, y: 150 }, { x: 1200, y: 0 }, { x: 1050, y: 0 }],
      [{ x: 0, y: 650 }, { x: 0, y: 800 }, { x: 150, y: 800 }],
      [{ x: 1200, y: 650 }, { x: 1050, y: 800 }, { x: 1200, y: 800 }],
    ],
  },
  cyber_pillars: {
    id: 'cyber_pillars',
    name: 'サイバー・ピラーズ',
    walls: [
      octagon(600, 400, 62),
      octagon(320, 220, 48),
      octagon(880, 220, 48),
      octagon(320, 580, 48),
      octagon(880, 580, 48),
      rect(140, 360, 34, 80),
      rect(1026, 360, 34, 80),
      rect(560, 120, 80, 30),
      rect(560, 650, 80, 30),
    ],
  },
};

// Web Audio SFX
class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }
  ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }
  laser(reflected = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(reflected ? 980 : 760, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.14);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }
  explosion() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.28);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.31);
  }
  kill() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.05);
      gain.gain.setValueAtTime(0.1, now + i * 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.05 + 0.15);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.05);
      osc.stop(now + i * 0.05 + 0.16);
    });
  }
}

const sfx = new SoundFX();

// DOM refs
const $ = (id) => document.getElementById(id);
const screenTitle = $('screen-title');
const screenGame = $('screen-game');
const canvas = $('game-canvas');
const ctx = canvas.getContext('2d');
const arenaBackground = document.createElement('canvas');
arenaBackground.width = ARENA_WIDTH;
arenaBackground.height = ARENA_HEIGHT;
const arenaBackgroundCtx = arenaBackground.getContext('2d');
arenaBackgroundCtx.fillStyle = '#060a14';
arenaBackgroundCtx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
arenaBackgroundCtx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
arenaBackgroundCtx.lineWidth = 1;
for (let x = 0; x <= ARENA_WIDTH; x += 40) {
  arenaBackgroundCtx.beginPath();
  arenaBackgroundCtx.moveTo(x, 0);
  arenaBackgroundCtx.lineTo(x, ARENA_HEIGHT);
  arenaBackgroundCtx.stroke();
}
for (let y = 0; y <= ARENA_HEIGHT; y += 40) {
  arenaBackgroundCtx.beginPath();
  arenaBackgroundCtx.moveTo(0, y);
  arenaBackgroundCtx.lineTo(ARENA_WIDTH, y);
  arenaBackgroundCtx.stroke();
}

// State
let ws = null;
let myId = null;
let snapshot = null;
let serverOffsetMs = 0;
const playerRenderPositions = new Map();
let lastPlayerSnapshotAt = 0;
let seq = 0;
let pingTimer = null;
let inputTimer = null;

const activeBeams = [];
const activeExplosions = [];
const particles = [];
const killFeed = [];

const keys = new Set();

function updatePlayerRenderPositions(players, now) {
  const duration = lastPlayerSnapshotAt
    ? Math.max(16, Math.min(100, now - lastPlayerSnapshotAt))
    : 0;
  const presentIds = new Set();

  for (const player of players) {
    presentIds.add(player.id);
    const previous = playerRenderPositions.get(player.id);
    let from = previous ? getPlayerRenderPosition(player.id, now) : { x: player.x, y: player.y };
    const jumped = previous && Math.hypot(player.x - from.x, player.y - from.y) > 120;
    if (!previous || !player.alive || !previous.alive || jumped) {
      from = { x: player.x, y: player.y };
    }
    playerRenderPositions.set(player.id, {
      fromX: from.x,
      fromY: from.y,
      toX: player.x,
      toY: player.y,
      startAt: now,
      duration: !player.alive || jumped ? 0 : duration,
      alive: player.alive,
    });
  }

  for (const id of playerRenderPositions.keys()) {
    if (!presentIds.has(id)) playerRenderPositions.delete(id);
  }
  lastPlayerSnapshotAt = now;
}

function getPlayerRenderPosition(playerId, now) {
  const position = playerRenderPositions.get(playerId);
  if (!position || position.duration <= 0) {
    return position ? { x: position.toX, y: position.toY } : null;
  }
  const t = Math.min(1, Math.max(0, (now - position.startAt) / position.duration));
  return {
    x: position.fromX + (position.toX - position.fromX) * t,
    y: position.fromY + (position.toY - position.fromY) * t,
  };
}

function populateSubSelect(el, defaultVal) {
  el.innerHTML = '';
  for (const [id, spec] of Object.entries(SUB_WEAPONS)) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = `${spec.name} (${spec.desc})`;
    if (id === defaultVal) opt.selected = true;
    el.appendChild(opt);
  }
}

function populateMapSelect(el) {
  el.innerHTML = '';
  for (const m of Object.values(MAPS)) {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.name;
    el.appendChild(opt);
  }
}

populateSubSelect($('select-sub1'), 'bomb');
populateSubSelect($('select-sub2'), 'dash');
populateSubSelect($('lobby-sub1'), 'bomb');
populateSubSelect($('lobby-sub2'), 'dash');
populateMapSelect($('cfg-map'));

async function refreshRooms() {
  const listEl = $('room-list');
  try {
    const res = await fetch(`${API_ORIGIN}/api/rooms`);
    const data = await res.json();
    const rooms = data.rooms || [];
    if (rooms.length === 0) {
      listEl.innerHTML = '<div class="room-empty">現在アクティブなルームはありません。新しく作成できます！</div>';
      return;
    }
    listEl.innerHTML = '';
    for (const r of rooms) {
      const div = document.createElement('div');
      div.className = 'room-item';
      const mapName = MAPS[r.mapId]?.name || r.mapId;
      const modeName = modeLabel(r.mode);
      const phaseName = r.phase === 'playing' ? '対戦中' : '待機中';
      div.innerHTML = `
        <span><strong>${r.roomCode}</strong> · ${modeName} · ${mapName}</span>
        <span>${r.playerCount}/${r.maxPlayers}人 (${phaseName})</span>
      `;
      div.addEventListener('click', () => {
        $('input-room').value = r.roomCode;
        connectRoom();
      });
      listEl.appendChild(div);
    }
  } catch {
    listEl.innerHTML = '<div class="room-empty">ルーム一覧の取得に失敗しました</div>';
  }
}

refreshRooms();
$('btn-refresh-rooms').addEventListener('click', refreshRooms);

$('btn-random-room').addEventListener('click', () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  $('input-room').value = code;
});

$('btn-join').addEventListener('click', connectRoom);

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function connectRoom() {
  const name = $('input-name').value.trim() || 'BATTLER';
  const roomCode = ($('input-room').value.trim() || 'MAIN').toUpperCase();
  const sub1 = $('select-sub1').value;
  const sub2 = $('select-sub2').value;
  const mode = $('input-mode').value;

  $('lobby-sub1').value = sub1;
  $('lobby-sub2').value = sub2;

  const wsBase = API_ORIGIN
    ? API_ORIGIN.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:')
    : `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`;
  const url = `${wsBase}/ws?room=${encodeURIComponent(roomCode)}`;

  if (ws) ws.close();
  clearInterval(pingTimer);
  clearInterval(inputTimer);
  playerRenderPositions.clear();
  lastPlayerSnapshotAt = 0;
  ws = new WebSocket(url);

  ws.addEventListener('open', () => {
    send({ type: 'join', name, sub1, sub2, mode });
    screenTitle.classList.remove('active');
    screenGame.classList.add('active');
    $('hud-room').textContent = roomCode;

    pingTimer = setInterval(() => send({ type: 'ping', t: Date.now() }), 2000);
    inputTimer = setInterval(sendInput, 33);
  });

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'welcome') {
      myId = msg.playerId;
      updatePlayerRenderPositions(msg.snapshot.players, performance.now());
      snapshot = msg.snapshot;
      serverOffsetMs = msg.snapshot.now - Date.now();
      syncUI();
    } else if (msg.type === 'state') {
      const now = performance.now();
      updatePlayerRenderPositions(msg.snapshot.players, now);
      snapshot = msg.snapshot;
      serverOffsetMs = msg.snapshot.now - Date.now();
      for (const b of msg.beams) {
        activeBeams.push({ ...b, spawnAt: now });
        sfx.laser(b.segments.length > 1);
        if (b.hitPoint) {
          spawnSparks(b.hitPoint.x, b.hitPoint.y, b.color, 8);
        }
      }
      for (const e of msg.explosions) {
        activeExplosions.push({ ...e, spawnAt: now });
        sfx.explosion();
        spawnSparks(e.x, e.y, e.color, 18);
      }
      for (const k of msg.kills) {
        killFeed.unshift({ ...k, spawnAt: now });
        if (killFeed.length > 4) killFeed.pop();
        sfx.kill();
      }
      syncUI();
    } else if (msg.type === 'pong') {
      $('hud-ping').textContent = `${Date.now() - msg.t} ms`;
    } else if (msg.type === 'error') {
      alert(msg.message);
      leaveRoom();
    }
  });

  ws.addEventListener('close', () => {
    clearInterval(pingTimer);
    clearInterval(inputTimer);
  });
}

function leaveRoom() {
  if (ws) ws.close();
  ws = null;
  myId = null;
  snapshot = null;
  screenGame.classList.remove('active');
  screenTitle.classList.add('active');
  refreshRooms();
}

$('btn-leave').addEventListener('click', leaveRoom);

$('btn-mute').addEventListener('click', () => {
  sfx.muted = !sfx.muted;
  $('btn-mute').textContent = sfx.muted ? '🔇 ミュート' : '🔊 音ON';
});

// Lobby Controls
$('btn-start-match').addEventListener('click', () => send({ type: 'start_match' }));
$('btn-return-lobby').addEventListener('click', () => send({ type: 'return_lobby' }));
$('btn-team-red').addEventListener('click', () => send({ type: 'switch_team', team: 'red' }));
$('btn-team-blue').addEventListener('click', () => send({ type: 'switch_team', team: 'blue' }));

$('cfg-mode').addEventListener('change', () => {
  send({ type: 'update_settings', settings: { mode: $('cfg-mode').value } });
});
$('cfg-map').addEventListener('change', () => {
  send({ type: 'update_settings', settings: { mapId: $('cfg-map').value } });
});
$('cfg-kills').addEventListener('change', () => {
  send({ type: 'update_settings', settings: { targetKills: Number($('cfg-kills').value) } });
});
$('cfg-time').addEventListener('change', () => {
  send({ type: 'update_settings', settings: { timeLimitSec: Number($('cfg-time').value) } });
});

$('lobby-sub1').addEventListener('change', () => {
  send({
    type: 'update_loadout',
    sub1: $('lobby-sub1').value,
    sub2: $('lobby-sub2').value,
  });
});
$('lobby-sub2').addEventListener('change', () => {
  send({
    type: 'update_loadout',
    sub1: $('lobby-sub1').value,
    sub2: $('lobby-sub2').value,
  });
});

// Input Handling
window.addEventListener('keydown', (e) => {
  if (document.activeElement && ['INPUT', 'SELECT'].includes(document.activeElement.tagName)) {
    return;
  }
  keys.add(e.code);
  if (e.code === 'Tab') {
    e.preventDefault();
    if (snapshot && snapshot.phase === 'playing') {
      $('overlay-scoreboard').classList.remove('hidden');
    }
  }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Tab') {
    $('overlay-scoreboard').classList.add('hidden');
  }
});

function releaseAllControls() {
  keys.clear();
  if (snapshot?.phase === 'playing') {
    send({
      type: 'input',
      seq: ++seq,
      moveX: 0,
      moveY: 0,
      lockAim: false,
      fire: false,
      sub1: false,
      sub2: false,
    });
  }
}

window.addEventListener('blur', releaseAllControls);
window.addEventListener('pagehide', releaseAllControls);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseAllControls();
});
document.addEventListener('focusin', (event) => {
  if (['INPUT', 'SELECT'].includes(event.target?.tagName)) releaseAllControls();
});

function sendInput() {
  if (!snapshot || snapshot.phase !== 'playing') return;
  let moveX = 0;
  let moveY = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) moveX -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) moveX += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) moveY -= 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) moveY += 1;

  send({
    type: 'input',
    seq: ++seq,
    moveX,
    moveY,
    lockAim: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    fire: keys.has('KeyZ') || keys.has('Space'),
    sub1: keys.has('KeyX'),
    sub2: keys.has('KeyC'),
  });
}

function syncUI() {
  if (!snapshot) return;
  const isHost = snapshot.hostId === myId;
  const serverNow = Date.now() + serverOffsetMs;

  // Mode & Timer
  const mode = snapshot.settings.mode;
  const isTeam = mode === 'team';
  const stockLimit = stockLimitForMode(mode);
  const localPlayer = snapshot.players.find((p) => p.id === myId);
  $('hud-mode').textContent = isTeam
    ? `チーム戦 (${MAPS[snapshot.settings.mapId]?.name || ''})`
    : stockLimit !== null
      ? `残機戦 ${stockLimit}機${localPlayer ? ` · 残り ${Math.max(0, stockLimit - localPlayer.deaths)}機` : ''}`
      : `デスマッチ (${snapshot.settings.targetKills}キル先取)`;

  $('hud-team-scores').classList.toggle('hidden', !isTeam);
  $('score-red').textContent = snapshot.teamScores.red;
  $('score-blue').textContent = snapshot.teamScores.blue;

  if (snapshot.phase === 'playing' && isTeam) {
    const rem = Math.max(0, Math.ceil((snapshot.matchEndsAt - serverNow) / 1000));
    const m = String(Math.floor(rem / 60)).padStart(2, '0');
    const s = String(rem % 60).padStart(2, '0');
    $('hud-timer').textContent = `${m}:${s}`;
    $('hud-timer').classList.remove('hidden');
  } else {
    $('hud-timer').classList.add('hidden');
  }

  // Overlays
  $('overlay-waiting').classList.toggle('hidden', snapshot.phase !== 'waiting');
  $('overlay-ended').classList.toggle('hidden', snapshot.phase !== 'ended');

  if (snapshot.phase === 'waiting') {
    $('lobby-room-code').textContent = `(${snapshot.roomCode})`;
    $('lobby-player-count').textContent = snapshot.players.length;
    const ul = $('lobby-player-list');
    ul.innerHTML = '';
    for (const p of snapshot.players) {
      const li = document.createElement('li');
      const teamTag = isTeam ? `[${p.team.toUpperCase()}] ` : '';
      const hostTag = p.id === snapshot.hostId ? '👑 ' : '';
      li.innerHTML = `
        <span style="color:${p.color};font-weight:700">${hostTag}${teamTag}${p.name}</span>
        <span>${SUB_WEAPONS[p.sub1]?.name} / ${SUB_WEAPONS[p.sub2]?.name}</span>
      `;
      ul.appendChild(li);
    }

    $('cfg-mode').value = snapshot.settings.mode;
    $('cfg-map').value = snapshot.settings.mapId;
    $('cfg-kills').value = String(snapshot.settings.targetKills);
    $('cfg-time').value = String(snapshot.settings.timeLimitSec);

    $('cfg-kills-wrap').classList.toggle('hidden', mode !== 'deathmatch');
    $('cfg-time-wrap').classList.toggle('hidden', !isTeam);
    $('team-switch-wrap').classList.toggle('hidden', !isTeam);

    ['cfg-mode', 'cfg-map', 'cfg-kills', 'cfg-time', 'btn-start-match'].forEach((id) => {
      $(id).disabled = !isHost;
    });
    $('host-hint').textContent = isHost
      ? 'ホストとしてルール変更・バトル開始ができます'
      : 'ホストがバトルを開始するのを待っています...';
  }

  if (snapshot.phase === 'ended') {
    $('result-winner').textContent = snapshot.winnerText;
    renderScoreTable($('result-tbody'));
    $('btn-return-lobby').disabled = !isHost;
  }

  if (!$('overlay-scoreboard').classList.contains('hidden')) {
    renderScoreTable($('tab-tbody'));
  }

  // Bottom HUD
  const me = snapshot.players.find((p) => p.id === myId);
  if (me) {
    const pct = Math.max(0, Math.min(100, (me.hp / me.maxHp) * 100));
    $('hud-hp-fill').style.width = `${pct}%`;
    $('hud-hp-text').textContent = Math.ceil(me.hp);

    $('hud-sub1-name').textContent = SUB_WEAPONS[me.sub1]?.name || me.sub1;
    $('hud-sub2-name').textContent = SUB_WEAPONS[me.sub2]?.name || me.sub2;

    const laserCd = me.buffs.rapid ? 600 * 0.7 : 600;
    const sub1Cd = SUB_WEAPONS[me.sub1]?.cooldownMs || 3000;
    const sub2Cd = SUB_WEAPONS[me.sub2]?.cooldownMs || 3000;

    $('cd-laser').style.width = `${calcReadyPct(me.laserReadyAt, laserCd, serverNow)}%`;
    $('cd-sub1').style.width = `${calcReadyPct(me.sub1ReadyAt, sub1Cd, serverNow)}%`;
    $('cd-sub2').style.width = `${calcReadyPct(me.sub2ReadyAt, sub2Cd, serverNow)}%`;

    const buffsEl = $('hud-buffs');
    buffsEl.innerHTML = '';
    if (me.hasBarrier) {
      buffsEl.innerHTML += `<span class="buff-badge" style="color:#34d399">BARRIER</span>`;
    }
    for (const [k, exp] of Object.entries(me.buffs || {})) {
      if (exp > serverNow) {
        const meta = POWERUP_META[k];
        if (meta) {
          buffsEl.innerHTML += `<span class="buff-badge" style="color:${meta.color}">${meta.label}</span>`;
        }
      }
    }
  }

  // Kill feed DOM
  const nowPerf = performance.now();
  const kfEl = $('kill-feed');
  kfEl.innerHTML = '';
  for (const k of killFeed) {
    if (nowPerf - k.spawnAt > 4500) continue;
    const div = document.createElement('div');
    div.className = 'kill-item';
    div.textContent = `${k.killerName} [${k.weapon}] ➔ ${k.victimName}`;
    kfEl.appendChild(div);
  }
}

function calcReadyPct(readyAt, cd, now) {
  if (now >= readyAt) return 100;
  return Math.max(0, Math.min(100, (1 - (readyAt - now) / cd) * 100));
}

function renderScoreTable(tbody) {
  tbody.innerHTML = '';
  const stockLimit = stockLimitForMode(snapshot.settings.mode);
  document.querySelectorAll('.score-death-heading').forEach((heading) => {
    heading.textContent = stockLimit === null ? 'DEATH' : '残機';
  });
  const sorted = [...snapshot.players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  for (const p of sorted) {
    const tr = document.createElement('tr');
    const thirdScore = stockLimit === null ? p.deaths : Math.max(0, stockLimit - p.deaths);
    tr.innerHTML = `
      <td style="color:${p.color};font-weight:700">${p.name}</td>
      <td>${p.kills}</td>
      <td>${thirdScore}</td>
    `;
    tbody.appendChild(tr);
  }
}

function spawnSparks(x, y, color, count) {
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 60 + Math.random() * 190;
    particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      color,
      life: 0.35 + Math.random() * 0.25,
      maxLife: 0.5,
    });
  }
}

// Client-side aim guide raycast
function castGuideRay(origin, dir, walls, maxBounces = 1) {
  const segs = [];
  let currO = { ...origin };
  let currD = { ...dir };
  const boundary = [[
    { x: 0, y: 0 }, { x: ARENA_WIDTH, y: 0 },
    { x: ARENA_WIDTH, y: ARENA_HEIGHT }, { x: 0, y: ARENA_HEIGHT },
  ]];
  const polys = [...boundary, ...walls];

  for (let b = 0; b <= maxBounces; b++) {
    let minT = Infinity;
    let bestN = { x: 0, y: -1 };
    for (const poly of polys) {
      for (let i = 0; i < poly.length; i++) {
        const p1 = poly[i];
        const p2 = poly[(i + 1) % poly.length];
        const v1x = currO.x - p1.x;
        const v1y = currO.y - p1.y;
        const v2x = p2.x - p1.x;
        const v2y = p2.y - p1.y;
        const v3x = -currD.y;
        const v3y = currD.x;
        const dot = v2x * v3x + v2y * v3y;
        if (Math.abs(dot) < 1e-8) continue;
        const t1 = (v2x * v1y - v2y * v1x) / dot;
        const t2 = (v1x * v3x + v1y * v3y) / dot;
        if (t1 > 1e-2 && t2 >= 0 && t2 <= 1 && t1 < minT) {
          minT = t1;
          const len = Math.hypot(v2x, v2y);
          let nx = -v2y / len;
          let ny = v2x / len;
          if (nx * currD.x + ny * currD.y > 0) { nx = -nx; ny = -ny; }
          bestN = { x: nx, y: ny };
        }
      }
    }
    if (!Number.isFinite(minT)) break;
    const hx = currO.x + currD.x * minT;
    const hy = currO.y + currD.y * minT;
    segs.push({ x1: currO.x, y1: currO.y, x2: hx, y2: hy });
    const dDot = currD.x * bestN.x + currD.y * bestN.y;
    currD = { x: currD.x - 2 * dDot * bestN.x, y: currD.y - 2 * dDot * bestN.y };
    currO = { x: hx + bestN.x * 0.5, y: hy + bestN.y * 0.5 };
  }
  return segs;
}

// Render Loop
let lastFrameAt = performance.now();
function render(nowPerf) {
  const dt = Math.min(0.05, (nowPerf - lastFrameAt) / 1000);
  lastFrameAt = nowPerf;

  ctx.drawImage(arenaBackground, 0, 0);

  if (snapshot) {
    const serverNow = Date.now() + serverOffsetMs;
    const map = MAPS[snapshot.settings.mapId] || MAPS.arena_mirror;

    // Walls
    for (const poly of map.walls) {
      ctx.beginPath();
      poly.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.closePath();
      ctx.fillStyle = '#111c33';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#38bdf8';
      ctx.stroke();
    }

    // Powerups
    for (const item of snapshot.powerups) {
      const meta = POWERUP_META[item.type] || { label: '?', color: '#fff' };
      const pulse = 1 + Math.sin(nowPerf * 0.006) * 0.12;
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = meta.color;
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(meta.label, 0, 1);
      ctx.restore();
    }

    // Traps
    const me = snapshot.players.find((p) => p.id === myId);
    for (const trap of snapshot.traps) {
      const isFriendly =
        trap.ownerId === myId ||
        (snapshot.settings.mode === 'team' && me && trap.team === me.team);
      ctx.save();
      ctx.globalAlpha = isFriendly ? 0.85 : 0.22;
      ctx.strokeStyle = isFriendly ? '#34d399' : '#fb7185';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(trap.x, trap.y, 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(trap.x, trap.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
      ctx.restore();
    }

    // Aim guide for local player
    if (me && me.alive && snapshot.phase === 'playing') {
      const mePosition = getPlayerRenderPosition(me.id, nowPerf) || me;
      const maxBounces = me.buffs && me.buffs.reflect > serverNow ? 2 : 1;
      const guideSegs = castGuideRay(
        mePosition,
        { x: Math.cos(me.angle), y: Math.sin(me.angle) },
        map.walls,
        maxBounces
      );
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = 1.5;
      for (const s of guideSegs) {
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Players
    for (const p of snapshot.players) {
      if (!p.alive) continue;
      const isInvuln = p.invulnUntil > serverNow;
      if (isInvuln && Math.floor(nowPerf / 80) % 2 === 0) continue;

      const jumping = p.jumpingUntil > serverNow;
      const scale = jumping ? 1.28 : 1;
      const position = getPlayerRenderPosition(p.id, nowPerf) || p;

      ctx.save();
      ctx.translate(position.x, position.y);

      // Shadow when jumping
      if (jumping) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.beginPath();
        ctx.arc(0, 12, PLAYER_RADIUS, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.scale(scale, scale);

      // Shield / Barrier
      if (p.shieldUntil > serverNow || p.hasBarrier) {
        ctx.strokeStyle = p.shieldUntil > serverNow ? '#38bdf8' : '#34d399';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, PLAYER_RADIUS + 6, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Body
      ctx.rotate(p.angle);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Cannon barrel
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(PLAYER_RADIUS - 4, -4, 12, 8);
      ctx.restore();

      // Name & HP bar above player
      ctx.save();
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(p.name, position.x, position.y - 28);

      const bw = 36;
      ctx.fillStyle = '#090e1a';
      ctx.fillRect(position.x - bw / 2, position.y - 24, bw, 4);
      ctx.fillStyle = p.hp / p.maxHp > 0.4 ? '#34d399' : '#fb7185';
      ctx.fillRect(position.x - bw / 2, position.y - 24, bw * (p.hp / p.maxHp), 4);
      ctx.restore();
    }

    // Bombs
    for (const b of snapshot.bombs) {
      const total = b.detonateAt - b.launchedAt;
      const t = Math.min(1, Math.max(0, (serverNow - b.launchedAt) / total));
      const arc = Math.sin(t * Math.PI) * 14;
      // Target ring
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.4)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(b.targetX, b.targetY, 92 * t, 0, Math.PI * 2);
      ctx.stroke();

      // Bomb body
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(b.x, b.y - arc, 8 + arc * 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Beams
    for (let i = activeBeams.length - 1; i >= 0; i--) {
      const b = activeBeams[i];
      const age = nowPerf - b.spawnAt;
      if (age > 260) {
        activeBeams.splice(i, 1);
        continue;
      }
      const alpha = 1 - age / 260;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      // Outer glow
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 8 * alpha;
      for (const s of b.segments) {
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
      }
      // Inner core
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5 * alpha;
      for (const s of b.segments) {
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Explosions
    for (let i = activeExplosions.length - 1; i >= 0; i--) {
      const e = activeExplosions[i];
      const age = nowPerf - e.spawnAt;
      if (age > 320) {
        activeExplosions.splice(i, 1);
        continue;
      }
      const t = age / 320;
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = e.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius * (0.3 + 0.7 * t), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      ctx.save();
      ctx.globalAlpha = pt.life / pt.maxLife;
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
      ctx.restore();
    }
  }

  requestAnimationFrame(render);
}

requestAnimationFrame(render);
