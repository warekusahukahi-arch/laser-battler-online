export interface Vec2 {
  x: number;
  y: number;
}

export type GameMode = 'deathmatch' | 'team' | 'stock1' | 'stock3' | 'stock5';
export type TeamId = 'red' | 'blue' | 'none';
export type SubWeaponId = 'bomb' | 'jump' | 'dash' | 'trap' | 'shield';
export type PowerupType = 'speed' | 'rapid' | 'reflect' | 'triple' | 'barrier';

export const ARENA_WIDTH = 1200;
export const ARENA_HEIGHT = 800;
export const PLAYER_RADIUS = 18;
export const MAX_PLAYERS = 6;

export const BASE_SPEED = 240; // px/sec
export const LASER_COOLDOWN_MS = 600;
export const LASER_DAMAGE = 38;
export const MAX_HP = 100;
export const RESPAWN_TIME_MS = 1800;
export const INVULN_TIME_MS = 1500;

export interface SubWeaponSpec {
  id: SubWeaponId;
  name: string;
  cooldownMs: number;
  description: string;
}

export const SUB_WEAPONS: Record<SubWeaponId, SubWeaponSpec> = {
  bomb: {
    id: 'bomb',
    name: 'ボム',
    cooldownMs: 4200,
    description: '壁を越えて飛ぶ爆弾を投げる (範囲60ダメージ)',
  },
  jump: {
    id: 'jump',
    name: 'ジャンプ',
    cooldownMs: 3200,
    description: '短時間無敵になりつつ前方へ跳躍する',
  },
  dash: {
    id: 'dash',
    name: 'ダッシュ',
    cooldownMs: 2400,
    description: '移動方向へ高速ブースト移動する',
  },
  trap: {
    id: 'trap',
    name: 'トラップ',
    cooldownMs: 5500,
    description: '足元にステルス地雷を設置する (55ダメージ)',
  },
  shield: {
    id: 'shield',
    name: 'シールド',
    cooldownMs: 6500,
    description: '2.5秒間レーザーを1回防ぐバリアを展開',
  },
};

export interface PowerupSpec {
  type: PowerupType;
  label: string;
  color: string;
  durationMs: number;
}

export const POWERUP_SPECS: Record<PowerupType, PowerupSpec> = {
  speed: { type: 'speed', label: 'SPD', color: '#38bdf8', durationMs: 9000 },
  rapid: { type: 'rapid', label: 'RPD', color: '#facc15', durationMs: 8000 },
  reflect: { type: 'reflect', label: 'REF+', color: '#c084fc', durationMs: 10000 },
  triple: { type: 'triple', label: '3WAY', color: '#fb7185', durationMs: 7000 },
  barrier: { type: 'barrier', label: 'BAR', color: '#34d399', durationMs: 12000 },
};

export interface MapDef {
  id: string;
  name: string;
  description: string;
  walls: Vec2[][];
  spawns: Vec2[];
  itemSpots: Vec2[];
}

export interface PlayerState {
  id: string;
  name: string;
  isBot: boolean;
  team: TeamId;
  color: string;
  x: number;
  y: number;
  angle: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnAt: number;
  invulnUntil: number;
  jumpingUntil: number;
  shieldUntil: number;
  hasBarrier: boolean;
  kills: number;
  deaths: number;
  sub1: SubWeaponId;
  sub2: SubWeaponId;
  sub1ReadyAt: number;
  sub2ReadyAt: number;
  laserReadyAt: number;
  buffs: Partial<Record<PowerupType, number>>; // expiresAt timestamp
}

export interface BombState {
  id: string;
  ownerId: string;
  team: TeamId;
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  launchedAt: number;
  detonateAt: number;
}

export interface TrapState {
  id: string;
  ownerId: string;
  team: TeamId;
  x: number;
  y: number;
  createdAt: number;
}

export interface PowerupItem {
  id: string;
  type: PowerupType;
  x: number;
  y: number;
}

export interface LaserBeamEvent {
  id: string;
  ownerId: string;
  color: string;
  segments: { x1: number; y1: number; x2: number; y2: number }[];
  hitPoint?: Vec2;
  createdAt: number;
}

export interface ExplosionEvent {
  id: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  createdAt: number;
}

export interface KillFeedItem {
  id: string;
  killerName: string;
  victimName: string;
  weapon: string;
  createdAt: number;
}

export type RoomPhase = 'waiting' | 'playing' | 'ended';

export interface RoomSettings {
  mode: GameMode;
  mapId: string;
  targetKills: number;
  timeLimitSec: number;
}

export interface RoomSnapshot {
  roomCode: string;
  hostId: string;
  phase: RoomPhase;
  settings: RoomSettings;
  now: number;
  matchEndsAt: number;
  winnerText: string;
  players: PlayerState[];
  bombs: BombState[];
  traps: TrapState[];
  powerups: PowerupItem[];
  teamScores: { red: number; blue: number };
}

export interface PublicRoomSummary {
  roomCode: string;
  playerCount: number;
  maxPlayers: number;
  mode: GameMode;
  mapId: string;
  phase: RoomPhase;
}

// Client -> Server Messages
export type ClientMessage =
  | {
      type: 'join';
      name: string;
      sub1: SubWeaponId;
      sub2: SubWeaponId;
      mode?: GameMode;
    }
  | {
      type: 'input';
      seq: number;
      moveX: number;
      moveY: number;
      lockAim: boolean;
      fire: boolean;
      sub1: boolean;
      sub2: boolean;
    }
  | {
      type: 'update_loadout';
      sub1: SubWeaponId;
      sub2: SubWeaponId;
    }
  | {
      type: 'update_settings';
      settings: Partial<RoomSettings>;
    }
  | {
      type: 'switch_team';
      team: TeamId;
    }
  | {
      type: 'add_bot';
    }
  | {
      type: 'remove_bot';
    }
  | {
      type: 'start_match';
    }
  | {
      type: 'return_lobby';
    }
  | {
      type: 'ping';
      t: number;
    };

// Server -> Client Messages
export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      snapshot: RoomSnapshot;
    }
  | {
      type: 'state';
      snapshot: RoomSnapshot;
      beams: LaserBeamEvent[];
      explosions: ExplosionEvent[];
      kills: KillFeedItem[];
    }
  | {
      type: 'pong';
      t: number;
    }
  | {
      type: 'error';
      message: string;
    };
