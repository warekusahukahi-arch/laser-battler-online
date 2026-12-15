import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PLAYER_RADIUS,
  PlayerState,
  TeamId,
  Vec2,
} from './types';

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function distSq(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function normalize(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-8) return { x: 1, y: 0 };
  return { x: v.x / len, y: v.y / len };
}

function closestPointOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-8) return { x: a.x, y: a.y };
  const t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq, 0, 1);
  return { x: a.x + abx * t, y: a.y + aby * t };
}

function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function resolveCircleWalls(
  pos: Vec2,
  radius: number,
  walls: Vec2[][]
): Vec2 {
  let x = clamp(pos.x, radius, ARENA_WIDTH - radius);
  let y = clamp(pos.y, radius, ARENA_HEIGHT - radius);

  // Run 2 iterations to cleanly resolve corners
  for (let iter = 0; iter < 2; iter++) {
    for (const poly of walls) {
      let bestDistSq = Infinity;
      let bestClosest: Vec2 = { x, y };

      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const cp = closestPointOnSegment({ x, y }, a, b);
        const dSq = (x - cp.x) * (x - cp.x) + (y - cp.y) * (y - cp.y);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestClosest = cp;
        }
      }

      const inside = pointInPolygon({ x, y }, poly);
      if (inside) {
        const dx = bestClosest.x - x;
        const dy = bestClosest.y - y;
        const d = Math.hypot(dx, dy);
        if (d > 1e-6) {
          x = bestClosest.x + (dx / d) * radius;
          y = bestClosest.y + (dy / d) * radius;
        } else {
          x += radius;
        }
      } else if (bestDistSq < radius * radius) {
        const d = Math.sqrt(bestDistSq);
        if (d > 1e-6) {
          const nx = (x - bestClosest.x) / d;
          const ny = (y - bestClosest.y) / d;
          x = bestClosest.x + nx * radius;
          y = bestClosest.y + ny * radius;
        }
      }
    }
    x = clamp(x, radius, ARENA_WIDTH - radius);
    y = clamp(y, radius, ARENA_HEIGHT - radius);
  }

  return { x, y };
}

function raySegmentIntersect(
  origin: Vec2,
  dir: Vec2,
  a: Vec2,
  b: Vec2
): { t: number; normal: Vec2 } | null {
  const v1x = origin.x - a.x;
  const v1y = origin.y - a.y;
  const v2x = b.x - a.x;
  const v2y = b.y - a.y;
  const v3x = -dir.y;
  const v3y = dir.x;

  const dot = v2x * v3x + v2y * v3y;
  if (Math.abs(dot) < 1e-8) return null;

  const t1 = (v2x * v1y - v2y * v1x) / dot;
  const t2 = (v1x * v3x + v1y * v3y) / dot;

  if (t1 > 1e-3 && t2 >= 0 && t2 <= 1) {
    // Edge normal
    const len = Math.hypot(v2x, v2y);
    let nx = -v2y / len;
    let ny = v2x / len;
    if (nx * dir.x + ny * dir.y > 0) {
      nx = -nx;
      ny = -ny;
    }
    return { t: t1, normal: { x: nx, y: ny } };
  }
  return null;
}

function rayCircleIntersect(
  origin: Vec2,
  dir: Vec2,
  center: Vec2,
  radius: number
): number | null {
  const ocx = origin.x - center.x;
  const ocy = origin.y - center.y;
  const b = ocx * dir.x + ocy * dir.y;
  const c = ocx * ocx + ocy * ocy - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t1 = -b - sqrtD;
  if (t1 > 1e-3) return t1;
  const t2 = -b + sqrtD;
  if (t2 > 1e-3) return t2;
  return null;
}

const ARENA_BOUNDARY: Vec2[][] = [
  [
    { x: 0, y: 0 },
    { x: ARENA_WIDTH, y: 0 },
    { x: ARENA_WIDTH, y: ARENA_HEIGHT },
    { x: 0, y: ARENA_HEIGHT },
  ],
];

export interface LaserCastResult {
  segments: { x1: number; y1: number; x2: number; y2: number }[];
  hitPlayerId?: string;
  hitPoint?: Vec2;
}

export function castLaserRay(
  origin: Vec2,
  dirInput: Vec2,
  maxReflections: number,
  walls: Vec2[][],
  players: PlayerState[],
  shooterId: string,
  shooterTeam: TeamId,
  teamMode: boolean,
  now: number
): LaserCastResult {
  let currOrigin = { x: origin.x, y: origin.y };
  let currDir = normalize(dirInput);
  const segments: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const allPolys = [...ARENA_BOUNDARY, ...walls];

  for (let bounce = 0; bounce <= maxReflections; bounce++) {
    let minWallT = Infinity;
    let wallNormal: Vec2 = { x: 0, y: -1 };

    for (const poly of allPolys) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const hit = raySegmentIntersect(currOrigin, currDir, a, b);
        if (hit && hit.t < minWallT) {
          minWallT = hit.t;
          wallNormal = hit.normal;
        }
      }
    }

    let minPlayerT = Infinity;
    let hitPlayerId: string | undefined;

    for (const p of players) {
      if (!p.alive) continue;
      if (p.id === shooterId) continue;
      if (teamMode && p.team !== 'none' && p.team === shooterTeam) continue;
      if (p.jumpingUntil > now) continue; // Jumping dodges lasers

      const t = rayCircleIntersect(currOrigin, currDir, p, PLAYER_RADIUS);
      if (t !== null && t < minPlayerT) {
        minPlayerT = t;
        hitPlayerId = p.id;
      }
    }

    if (hitPlayerId && minPlayerT < minWallT) {
      const endX = currOrigin.x + currDir.x * minPlayerT;
      const endY = currOrigin.y + currDir.y * minPlayerT;
      segments.push({
        x1: currOrigin.x,
        y1: currOrigin.y,
        x2: endX,
        y2: endY,
      });
      return {
        segments,
        hitPlayerId,
        hitPoint: { x: endX, y: endY },
      };
    }

    if (!Number.isFinite(minWallT)) {
      break;
    }

    const hitX = currOrigin.x + currDir.x * minWallT;
    const hitY = currOrigin.y + currDir.y * minWallT;
    segments.push({
      x1: currOrigin.x,
      y1: currOrigin.y,
      x2: hitX,
      y2: hitY,
    });

    if (bounce === maxReflections) {
      return {
        segments,
        hitPoint: { x: hitX, y: hitY },
      };
    }

    // Reflect direction: d' = d - 2*(d·n)*n
    const dot = currDir.x * wallNormal.x + currDir.y * wallNormal.y;
    currDir = normalize({
      x: currDir.x - 2 * dot * wallNormal.x,
      y: currDir.y - 2 * dot * wallNormal.y,
    });
    currOrigin = {
      x: hitX + wallNormal.x * 0.5,
      y: hitY + wallNormal.y * 0.5,
    };
  }

  return { segments };
}
