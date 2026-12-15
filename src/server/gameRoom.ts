import { DurableObject } from 'cloudflare:workers';
import { MAPS } from '../shared/maps';
import {
  castLaserRay,
  dist,
  normalize,
  resolveCircleWalls,
} from '../shared/physics';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  BASE_SPEED,
  BombState,
  ClientMessage,
  ExplosionEvent,
  GameMode,
  INVULN_TIME_MS,
  KillFeedItem,
  LASER_COOLDOWN_MS,
  LASER_DAMAGE,
  LaserBeamEvent,
  MAX_HP,
  MAX_PLAYERS,
  PLAYER_RADIUS,
  POWERUP_SPECS,
  PlayerState,
  PowerupItem,
  PowerupType,
  RESPAWN_TIME_MS,
  RoomPhase,
  RoomSettings,
  RoomSnapshot,
  SUB_WEAPONS,
  ServerMessage,
  SubWeaponId,
  TeamId,
  TrapState,
  Vec2,
} from '../shared/types';

export interface Env {
  GAME_ROOM: DurableObjectNamespace;
  LOBBY: DurableObjectNamespace;
  ASSETS: Fetcher;
}

interface PlayerRuntime {
  input: {
    moveX: number;
    moveY: number;
    lockAim: boolean;
    fire: boolean;
    sub1: boolean;
    sub2: boolean;
  };
  dashUntil: number;
  dashDir: Vec2;
  botStrafeDir: number;
  botChangeAt: number;
}

const PLAYER_COLORS = [
  '#38bdf8', // cyan
  '#fb7185', // rose
  '#34d399', // emerald
  '#facc15', // amber
  '#c084fc', // purple
  '#fb923c', // orange
];

const BOT_NAMES = ['ALPHA-BOT', 'BETA-BOT', 'GAMMA-BOT', 'DELTA-BOT', 'SIGMA-BOT'];
const POWERUP_TYPES: PowerupType[] = ['speed', 'rapid', 'reflect', 'triple', 'barrier'];

function stockLimitForMode(mode: GameMode): number | null {
  if (mode === 'stock1') return 1;
  if (mode === 'stock3') return 3;
  if (mode === 'stock5') return 5;
  return null;
}

export class GameRoom extends DurableObject<Env> {
  private roomCode = 'MAIN';
  private hostId = '';
  private phase: RoomPhase = 'waiting';
  private settings: RoomSettings = {
    mode: 'deathmatch',
    mapId: 'arena_mirror',
    targetKills: 15,
    timeLimitSec: 180,
  };
  private matchEndsAt = 0;
  private winnerText = '';
  private teamScores = { red: 0, blue: 0 };

  private players = new Map<string, PlayerState>();
  private runtime = new Map<string, PlayerRuntime>();
  private sockets = new Map<WebSocket, string>(); // ws -> playerId

  private bombs: BombState[] = [];
  private traps: TrapState[] = [];
  private powerups: PowerupItem[] = [];
  private pendingBeams: LaserBeamEvent[] = [];
  private pendingExplosions: ExplosionEvent[] = [];
  private pendingKills: KillFeedItem[] = [];

  private nextId = 1;
  private lastTickAt = Date.now();
  private lastItemSpawnAt = Date.now();
  private lastLobbyReportAt = 0;
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  private uid(prefix: string): string {
    return `${prefix}_${this.nextId++}`;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const code = url.searchParams.get('room');
    if (code) {
      this.roomCode = code.toUpperCase().slice(0, 8);
    }

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    const playerId = this.uid('p');
    this.sockets.set(server, playerId);

    server.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as ClientMessage;
        this.handleClientMessage(server, playerId, msg);
      } catch {
        // Ignore malformed packets
      }
    });

    server.addEventListener('close', () => {
      this.handleDisconnect(server, playerId);
    });

    server.addEventListener('error', () => {
      this.handleDisconnect(server, playerId);
    });

    this.ensureLoopRunning();

    return new Response(null, { status: 101, webSocket: client });
  }

  private ensureLoopRunning(): void {
    if (this.tickTimer !== null) return;
    this.lastTickAt = Date.now();
    this.tickTimer = setInterval(() => {
      this.tick();
    }, 33); // ~30Hz server tick
  }

  private stopLoopIfEmpty(): void {
    const humanCount = this.sockets.size;
    if (humanCount === 0) {
      if (this.tickTimer !== null) {
        clearInterval(this.tickTimer);
        this.tickTimer = null;
      }
      // Remove bots when room becomes empty
      for (const [id, p] of this.players.entries()) {
        if (p.isBot) {
          this.players.delete(id);
          this.runtime.delete(id);
        }
      }
      this.phase = 'waiting';
      void this.reportLobby(true);
    }
  }

  private handleDisconnect(ws: WebSocket, playerId: string): void {
    this.sockets.delete(ws);
    this.players.delete(playerId);
    this.runtime.delete(playerId);

    if (this.hostId === playerId) {
      const nextHuman = Array.from(this.players.values()).find((p) => !p.isBot);
      this.hostId = nextHuman ? nextHuman.id : '';
    }

    this.stopLoopIfEmpty();
  }

  private sendTo(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Ignore closed socket
    }
  }

  private broadcast(msg: ServerMessage): void {
    const payload = JSON.stringify(msg);
    for (const ws of this.sockets.keys()) {
      try {
        ws.send(payload);
      } catch {
        // Ignore
      }
    }
  }

  private getMap() {
    return MAPS[this.settings.mapId] ?? MAPS.arena_mirror;
  }

  private pickSpawn(index: number): Vec2 {
    const map = this.getMap();
    return map.spawns[index % map.spawns.length];
  }

  private assignTeam(_index: number): TeamId {
    if (this.settings.mode !== 'team') return 'none';
    const redCount = Array.from(this.players.values()).filter((p) => p.team === 'red').length;
    const blueCount = Array.from(this.players.values()).filter((p) => p.team === 'blue').length;
    return redCount <= blueCount ? 'red' : 'blue';
  }

  private createPlayer(
    id: string,
    name: string,
    isBot: boolean,
    sub1: SubWeaponId,
    sub2: SubWeaponId
  ): PlayerState {
    const idx = this.players.size;
    const spawn = this.pickSpawn(idx);
    const team = this.assignTeam(idx);
    const color =
      team === 'red'
        ? '#fb7185'
        : team === 'blue'
          ? '#38bdf8'
          : PLAYER_COLORS[idx % PLAYER_COLORS.length];

    return {
      id,
      name: name.trim().slice(0, 14) || 'PLAYER',
      isBot,
      team,
      color,
      x: spawn.x,
      y: spawn.y,
      angle: 0,
      hp: MAX_HP,
      maxHp: MAX_HP,
      alive: true,
      respawnAt: 0,
      invulnUntil: Date.now() + INVULN_TIME_MS,
      jumpingUntil: 0,
      shieldUntil: 0,
      hasBarrier: false,
      kills: 0,
      deaths: 0,
      sub1,
      sub2,
      sub1ReadyAt: 0,
      sub2ReadyAt: 0,
      laserReadyAt: 0,
      buffs: {},
    };
  }

  private handleClientMessage(ws: WebSocket, playerId: string, msg: ClientMessage): void {
    switch (msg.type) {
      case 'ping': {
        this.sendTo(ws, { type: 'pong', t: msg.t });
        return;
      }
      case 'join': {
        if (this.players.size >= MAX_PLAYERS && !this.players.has(playerId)) {
          this.sendTo(ws, { type: 'error', message: 'ルームが満員です (最大6人)' });
          return;
        }
        const player = this.createPlayer(playerId, msg.name, false, msg.sub1, msg.sub2);
        this.players.set(playerId, player);
        this.runtime.set(playerId, {
          input: { moveX: 0, moveY: 0, lockAim: false, fire: false, sub1: false, sub2: false },
          dashUntil: 0,
          dashDir: { x: 1, y: 0 },
          botStrafeDir: 1,
          botChangeAt: 0,
        });
        if (!this.hostId) {
          this.hostId = playerId;
          if (msg.mode && ['deathmatch', 'team', 'stock1', 'stock3', 'stock5'].includes(msg.mode)) {
            this.settings.mode = msg.mode;
            this.rebalanceTeams();
          }
        }
        this.sendTo(ws, {
          type: 'welcome',
          playerId,
          snapshot: this.buildSnapshot(Date.now()),
        });
        void this.reportLobby(true);
        return;
      }
      case 'input': {
        const rt = this.runtime.get(playerId);
        if (!rt) return;
        rt.input = {
          moveX: Math.max(-1, Math.min(1, msg.moveX)),
          moveY: Math.max(-1, Math.min(1, msg.moveY)),
          lockAim: Boolean(msg.lockAim),
          fire: Boolean(msg.fire),
          sub1: Boolean(msg.sub1),
          sub2: Boolean(msg.sub2),
        };
        return;
      }
      case 'update_loadout': {
        const p = this.players.get(playerId);
        if (!p) return;
        p.sub1 = msg.sub1;
        p.sub2 = msg.sub2;
        return;
      }
      case 'switch_team': {
        const p = this.players.get(playerId);
        if (!p || this.phase !== 'waiting') return;
        if (this.settings.mode === 'team' && (msg.team === 'red' || msg.team === 'blue')) {
          p.team = msg.team;
          p.color = msg.team === 'red' ? '#fb7185' : '#38bdf8';
        }
        return;
      }
      case 'update_settings': {
        if (playerId !== this.hostId || this.phase === 'playing') return;
        if (msg.settings.mode && ['deathmatch', 'team', 'stock1', 'stock3', 'stock5'].includes(msg.settings.mode)) {
          this.settings.mode = msg.settings.mode;
          this.rebalanceTeams();
        }
        if (msg.settings.mapId && MAPS[msg.settings.mapId]) {
          this.settings.mapId = msg.settings.mapId;
        }
        if (typeof msg.settings.targetKills === 'number') {
          this.settings.targetKills = Math.max(5, Math.min(30, msg.settings.targetKills));
        }
        if (typeof msg.settings.timeLimitSec === 'number') {
          this.settings.timeLimitSec = Math.max(60, Math.min(300, msg.settings.timeLimitSec));
        }
        return;
      }
      case 'add_bot': {
        if (this.players.size >= MAX_PLAYERS || this.phase === 'playing') return;
        const botIdx = Array.from(this.players.values()).filter((p) => p.isBot).length;
        const botId = this.uid('bot');
        const subOptions: SubWeaponId[] = ['bomb', 'jump', 'dash', 'trap', 'shield'];
        const sub1 = subOptions[botIdx % subOptions.length];
        const sub2 = subOptions[(botIdx + 2) % subOptions.length];
        const bot = this.createPlayer(
          botId,
          BOT_NAMES[botIdx % BOT_NAMES.length],
          true,
          sub1,
          sub2
        );
        this.players.set(botId, bot);
        this.runtime.set(botId, {
          input: { moveX: 0, moveY: 0, lockAim: false, fire: false, sub1: false, sub2: false },
          dashUntil: 0,
          dashDir: { x: 1, y: 0 },
          botStrafeDir: Math.random() < 0.5 ? 1 : -1,
          botChangeAt: 0,
        });
        void this.reportLobby(true);
        return;
      }
      case 'remove_bot': {
        if (this.phase === 'playing') return;
        const bots = Array.from(this.players.values()).filter((p) => p.isBot);
        const lastBot = bots[bots.length - 1];
        if (lastBot) {
          this.players.delete(lastBot.id);
          this.runtime.delete(lastBot.id);
          void this.reportLobby(true);
        }
        return;
      }
      case 'start_match': {
        if (playerId !== this.hostId) return;
        this.startMatch();
        return;
      }
      case 'return_lobby': {
        if (playerId !== this.hostId) return;
        this.phase = 'waiting';
        this.bombs = [];
        this.traps = [];
        this.powerups = [];
        return;
      }
    }
  }

  private rebalanceTeams(): void {
    let i = 0;
    for (const p of this.players.values()) {
      if (this.settings.mode === 'team') {
        p.team = i % 2 === 0 ? 'red' : 'blue';
        p.color = p.team === 'red' ? '#fb7185' : '#38bdf8';
      } else {
        p.team = 'none';
        p.color = PLAYER_COLORS[i % PLAYER_COLORS.length];
      }
      i++;
    }
  }

  private startMatch(): void {
    const now = Date.now();
    this.phase = 'playing';
    this.winnerText = '';
    this.teamScores = { red: 0, blue: 0 };
    this.matchEndsAt = now + this.settings.timeLimitSec * 1000;
    this.bombs = [];
    this.traps = [];
    this.powerups = [];
    this.lastItemSpawnAt = now;

    const map = this.getMap();
    let idx = 0;
    for (const p of this.players.values()) {
      const spawn = map.spawns[idx % map.spawns.length];
      p.x = spawn.x;
      p.y = spawn.y;
      p.hp = MAX_HP;
      p.alive = true;
      p.kills = 0;
      p.deaths = 0;
      p.invulnUntil = now + INVULN_TIME_MS;
      p.jumpingUntil = 0;
      p.shieldUntil = 0;
      p.hasBarrier = false;
      p.sub1ReadyAt = 0;
      p.sub2ReadyAt = 0;
      p.laserReadyAt = 0;
      p.buffs = {};
      idx++;
    }
    void this.reportLobby(true);
  }

  private tick(): void {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTickAt) / 1000);
    this.lastTickAt = now;

    if (this.phase === 'playing') {
      this.updatePlaying(now, dt);
    }

    this.broadcast({
      type: 'state',
      snapshot: this.buildSnapshot(now),
      beams: this.pendingBeams,
      explosions: this.pendingExplosions,
      kills: this.pendingKills,
    });

    this.pendingBeams = [];
    this.pendingExplosions = [];
    this.pendingKills = [];

    if (now - this.lastLobbyReportAt > 5000) {
      void this.reportLobby(false);
    }
  }

  private updatePlaying(now: number, dt: number): void {
    const map = this.getMap();
    const allPlayers = Array.from(this.players.values());

    // Time limit check
    if (this.settings.mode === 'team' && now >= this.matchEndsAt) {
      this.endMatch(
        this.teamScores.red === this.teamScores.blue
          ? '引き分け！'
          : this.teamScores.red > this.teamScores.blue
            ? 'RED TEAM の勝利！'
            : 'BLUE TEAM の勝利！'
      );
      return;
    }

    // Spawn powerups periodically
    if (now - this.lastItemSpawnAt > 7500 && this.powerups.length < 4) {
      this.lastItemSpawnAt = now;
      const freeSpots = map.itemSpots.filter(
        (spot) => !this.powerups.some((item) => dist(spot, item) < 30)
      );
      if (freeSpots.length > 0) {
        const spot = freeSpots[Math.floor(Math.random() * freeSpots.length)];
        const type = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
        this.powerups.push({
          id: this.uid('item'),
          type,
          x: spot.x,
          y: spot.y,
        });
      }
    }

    // Update players & bots
    for (const p of allPlayers) {
      if (!p.alive) {
        const stockLimit = stockLimitForMode(this.settings.mode);
        if (stockLimit !== null && p.deaths >= stockLimit) continue;
        if (now >= p.respawnAt) {
          this.respawnPlayer(p, now);
        }
        continue;
      }

      // Expire buffs
      for (const key of Object.keys(p.buffs) as PowerupType[]) {
        const exp = p.buffs[key];
        if (exp && now >= exp) {
          delete p.buffs[key];
        }
      }

      const rt = this.runtime.get(p.id);
      if (!rt) continue;

      if (p.isBot) {
        this.updateBotAI(p, rt, allPlayers, map.walls, now);
      }

      // Movement
      let speed = BASE_SPEED;
      if (p.buffs.speed) speed *= 1.38;
      if (p.jumpingUntil > now) speed *= 1.45;

      if (rt.dashUntil > now) {
        p.x += rt.dashDir.x * 640 * dt;
        p.y += rt.dashDir.y * 640 * dt;
      } else {
        const mv = rt.input;
        const mag = Math.hypot(mv.moveX, mv.moveY);
        if (mag > 0.05) {
          const nx = mv.moveX / mag;
          const ny = mv.moveY / mag;
          p.x += nx * speed * dt;
          p.y += ny * speed * dt;
          if (!mv.lockAim) {
            p.angle = Math.atan2(ny, nx);
          }
        }
      }

      const resolved = resolveCircleWalls({ x: p.x, y: p.y }, PLAYER_RADIUS, map.walls);
      p.x = resolved.x;
      p.y = resolved.y;

      // Pickup powerups
      for (let i = this.powerups.length - 1; i >= 0; i--) {
        const item = this.powerups[i];
        if (dist(p, item) < PLAYER_RADIUS + 18) {
          if (item.type === 'barrier') {
            p.hasBarrier = true;
          } else {
            p.buffs[item.type] = now + POWERUP_SPECS[item.type].durationMs;
          }
          this.powerups.splice(i, 1);
        }
      }

      // Trigger enemy traps
      if (p.jumpingUntil <= now) {
        for (let i = this.traps.length - 1; i >= 0; i--) {
          const trap = this.traps[i];
          if (trap.ownerId === p.id) continue;
          if (this.settings.mode === 'team' && trap.team === p.team) continue;
          if (dist(p, trap) < PLAYER_RADIUS + 14) {
            this.pendingExplosions.push({
              id: this.uid('exp'),
              x: trap.x,
              y: trap.y,
              radius: 56,
              color: '#facc15',
              createdAt: now,
            });
            this.applyDamage(p, trap.ownerId, 55, 'トラップ', now);
            this.traps.splice(i, 1);
          }
        }
      }

      // Fire main laser
      if (rt.input.fire && now >= p.laserReadyAt && p.jumpingUntil <= now) {
        const cd = p.buffs.rapid ? LASER_COOLDOWN_MS * 0.7 : LASER_COOLDOWN_MS;
        p.laserReadyAt = now + cd;
        this.fireLaser(p, map.walls, allPlayers, now);
      }

      // Sub weapons
      if (rt.input.sub1 && now >= p.sub1ReadyAt) {
        p.sub1ReadyAt = now + SUB_WEAPONS[p.sub1].cooldownMs;
        this.activateSubWeapon(p, rt, p.sub1, now);
      }
      if (rt.input.sub2 && now >= p.sub2ReadyAt) {
        p.sub2ReadyAt = now + SUB_WEAPONS[p.sub2].cooldownMs;
        this.activateSubWeapon(p, rt, p.sub2, now);
      }
    }

    // Update bombs
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      const total = b.detonateAt - b.launchedAt;
      const t = Math.min(1, Math.max(0, (now - b.launchedAt) / total));
      b.x = b.startX + (b.targetX - b.startX) * t;
      b.y = b.startY + (b.targetY - b.startY) * t;

      if (now >= b.detonateAt) {
        const radius = 92;
        this.pendingExplosions.push({
          id: this.uid('exp'),
          x: b.x,
          y: b.y,
          radius,
          color: '#fb923c',
          createdAt: now,
        });
        for (const p of allPlayers) {
          if (!p.alive) continue;
          if (this.settings.mode === 'team' && p.team === b.team && p.id !== b.ownerId) continue;
          if (dist(p, b) <= radius + PLAYER_RADIUS) {
            const dmg = p.id === b.ownerId ? 30 : 60;
            this.applyDamage(p, b.ownerId, dmg, 'ボム', now);
          }
        }
        this.bombs.splice(i, 1);
      }
    }
  }

  private fireLaser(
    shooter: PlayerState,
    walls: Vec2[][],
    allPlayers: PlayerState[],
    now: number
  ): void {
    const maxReflections = shooter.buffs.reflect ? 2 : 1;
    const angles = shooter.buffs.triple
      ? [shooter.angle, shooter.angle - 0.16, shooter.angle + 0.16]
      : [shooter.angle];

    const origin = {
      x: shooter.x + Math.cos(shooter.angle) * (PLAYER_RADIUS + 2),
      y: shooter.y + Math.sin(shooter.angle) * (PLAYER_RADIUS + 2),
    };

    for (const ang of angles) {
      const dir = { x: Math.cos(ang), y: Math.sin(ang) };
      const res = castLaserRay(
        origin,
        dir,
        maxReflections,
        walls,
        allPlayers,
        shooter.id,
        shooter.team,
        this.settings.mode === 'team',
        now
      );

      this.pendingBeams.push({
        id: this.uid('beam'),
        ownerId: shooter.id,
        color: shooter.color,
        segments: res.segments,
        hitPoint: res.hitPoint,
        createdAt: now,
      });

      if (res.hitPlayerId) {
        const target = this.players.get(res.hitPlayerId);
        if (target) {
          const isReflected = res.segments.length > 1;
          const dmg = isReflected ? LASER_DAMAGE + 8 : LASER_DAMAGE;
          this.applyDamage(
            target,
            shooter.id,
            dmg,
            isReflected ? '反射レーザー' : 'レーザー',
            now
          );
        }
      }
    }
  }

  private activateSubWeapon(
    p: PlayerState,
    rt: PlayerRuntime,
    sub: SubWeaponId,
    now: number
  ): void {
    switch (sub) {
      case 'bomb': {
        const range = 230;
        const tx = Math.max(24, Math.min(ARENA_WIDTH - 24, p.x + Math.cos(p.angle) * range));
        const ty = Math.max(24, Math.min(ARENA_HEIGHT - 24, p.y + Math.sin(p.angle) * range));
        this.bombs.push({
          id: this.uid('bomb'),
          ownerId: p.id,
          team: p.team,
          x: p.x,
          y: p.y,
          startX: p.x,
          startY: p.y,
          targetX: tx,
          targetY: ty,
          launchedAt: now,
          detonateAt: now + 750,
        });
        break;
      }
      case 'jump': {
        p.jumpingUntil = now + 520;
        break;
      }
      case 'dash': {
        const mag = Math.hypot(rt.input.moveX, rt.input.moveY);
        rt.dashDir =
          mag > 0.1
            ? normalize({ x: rt.input.moveX, y: rt.input.moveY })
            : { x: Math.cos(p.angle), y: Math.sin(p.angle) };
        rt.dashUntil = now + 180;
        break;
      }
      case 'trap': {
        if (this.traps.filter((t) => t.ownerId === p.id).length >= 3) {
          const idx = this.traps.findIndex((t) => t.ownerId === p.id);
          if (idx >= 0) this.traps.splice(idx, 1);
        }
        this.traps.push({
          id: this.uid('trap'),
          ownerId: p.id,
          team: p.team,
          x: p.x,
          y: p.y,
          createdAt: now,
        });
        break;
      }
      case 'shield': {
        p.shieldUntil = now + 2500;
        break;
      }
    }
  }

  private applyDamage(
    target: PlayerState,
    attackerId: string,
    amount: number,
    weaponLabel: string,
    now: number
  ): void {
    if (!target.alive) return;
    if (target.invulnUntil > now) return;

    if (target.shieldUntil > now) {
      target.shieldUntil = 0;
      return;
    }
    if (target.hasBarrier) {
      target.hasBarrier = false;
      return;
    }

    target.hp -= amount;
    if (target.hp <= 0) {
      target.hp = 0;
      target.alive = false;
      target.deaths += 1;
      target.respawnAt = now + RESPAWN_TIME_MS;

      const attacker = this.players.get(attackerId);
      if (attacker && attacker.id !== target.id) {
        attacker.kills += 1;
        if (this.settings.mode === 'team') {
          if (attacker.team === 'red') this.teamScores.red += 1;
          if (attacker.team === 'blue') this.teamScores.blue += 1;
        }
      }

      this.pendingKills.push({
        id: this.uid('kill'),
        killerName: attacker ? attacker.name : '???',
        victimName: target.name,
        weapon: weaponLabel,
        createdAt: now,
      });

      this.pendingExplosions.push({
        id: this.uid('exp'),
        x: target.x,
        y: target.y,
        radius: 42,
        color: target.color,
        createdAt: now,
      });

      if (
        this.settings.mode === 'deathmatch' &&
        attacker &&
        attacker.kills >= this.settings.targetKills
      ) {
        this.endMatch(`${attacker.name} の勝利！`);
      }

      const stockLimit = stockLimitForMode(this.settings.mode);
      if (stockLimit !== null) {
        const contenders = Array.from(this.players.values()).filter((p) => p.deaths < stockLimit);
        if (contenders.length <= 1) {
          this.endMatch(contenders.length === 1 ? `${contenders[0].name} の勝利！` : '引き分け！');
        }
      }
    }
  }

  private respawnPlayer(p: PlayerState, now: number): void {
    const map = this.getMap();
    const spawn = map.spawns[Math.floor(Math.random() * map.spawns.length)];
    p.x = spawn.x;
    p.y = spawn.y;
    p.hp = MAX_HP;
    p.alive = true;
    p.invulnUntil = now + INVULN_TIME_MS;
    p.jumpingUntil = 0;
    p.shieldUntil = 0;
    p.hasBarrier = false;
    p.buffs = {};
  }

  private endMatch(winnerText: string): void {
    this.phase = 'ended';
    this.winnerText = winnerText;
    void this.reportLobby(true);
  }

  private updateBotAI(
    bot: PlayerState,
    rt: PlayerRuntime,
    allPlayers: PlayerState[],
    walls: Vec2[][],
    now: number
  ): void {
    if (now >= rt.botChangeAt) {
      rt.botStrafeDir = Math.random() < 0.5 ? 1 : -1;
      rt.botChangeAt = now + 900 + Math.random() * 1200;
    }

    const enemies = allPlayers.filter(
      (p) =>
        p.alive &&
        p.id !== bot.id &&
        (this.settings.mode !== 'team' || p.team !== bot.team)
    );

    if (enemies.length === 0) {
      rt.input = { moveX: 0, moveY: 0, lockAim: false, fire: false, sub1: false, sub2: false };
      return;
    }

    let nearest = enemies[0];
    let minD = dist(bot, nearest);
    for (let i = 1; i < enemies.length; i++) {
      const d = dist(bot, enemies[i]);
      if (d < minD) {
        minD = d;
        nearest = enemies[i];
      }
    }

    const dx = nearest.x - bot.x;
    const dy = nearest.y - bot.y;
    const directAngle = Math.atan2(dy, dx);

    // Check direct shot or simple bounce shot
    let aimAngle = directAngle;
    let shouldFire = false;
    const candidateAngles = [
      directAngle,
      directAngle + 0.35,
      directAngle - 0.35,
      directAngle + 0.7,
      directAngle - 0.7,
    ];

    for (const ang of candidateAngles) {
      const res = castLaserRay(
        bot,
        { x: Math.cos(ang), y: Math.sin(ang) },
        bot.buffs.reflect ? 2 : 1,
        walls,
        allPlayers,
        bot.id,
        bot.team,
        this.settings.mode === 'team',
        now
      );
      if (res.hitPlayerId) {
        aimAngle = ang;
        shouldFire = true;
        break;
      }
    }

    bot.angle = aimAngle;

    // Move toward or strafe around enemy
    const dirX = Math.cos(directAngle);
    const dirY = Math.sin(directAngle);
    const strafeX = -dirY * rt.botStrafeDir;
    const strafeY = dirX * rt.botStrafeDir;

    let moveX = strafeX;
    let moveY = strafeY;
    if (minD > 340) {
      moveX += dirX * 0.8;
      moveY += dirY * 0.8;
    } else if (minD < 150) {
      moveX -= dirX * 0.8;
      moveY -= dirY * 0.8;
    }

    rt.input = {
      moveX,
      moveY,
      lockAim: true,
      fire: shouldFire,
      sub1: minD < 260 && Math.random() < 0.04,
      sub2: bot.hp < 50 && Math.random() < 0.05,
    };
  }

  private buildSnapshot(now: number): RoomSnapshot {
    return {
      roomCode: this.roomCode,
      hostId: this.hostId,
      phase: this.phase,
      settings: this.settings,
      now,
      matchEndsAt: this.matchEndsAt,
      winnerText: this.winnerText,
      players: Array.from(this.players.values()),
      bombs: this.bombs,
      traps: this.traps,
      powerups: this.powerups,
      teamScores: this.teamScores,
    };
  }

  private async reportLobby(force: boolean): Promise<void> {
    const now = Date.now();
    if (!force && now - this.lastLobbyReportAt < 4000) return;
    this.lastLobbyReportAt = now;

    try {
      const lobbyId = this.env.LOBBY.idFromName('global');
      const stub = this.env.LOBBY.get(lobbyId);
      await stub.fetch('https://lobby/internal/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomCode: this.roomCode,
          playerCount: this.players.size,
          maxPlayers: MAX_PLAYERS,
          mode: this.settings.mode,
          mapId: this.settings.mapId,
          phase: this.phase,
        }),
      });
    } catch {
      // Ignore lobby report failure
    }
  }
}
