import { MapDef, Vec2 } from './types';

function rect(x: number, y: number, w: number, h: number): Vec2[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

function diamond(cx: number, cy: number, rx: number, ry: number): Vec2[] {
  return [
    { x: cx, y: cy - ry },
    { x: cx + rx, y: cy },
    { x: cx, y: cy + ry },
    { x: cx - rx, y: cy },
  ];
}

function octagon(cx: number, cy: number, r: number): Vec2[] {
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

export const MAPS: Record<string, MapDef> = {
  arena_mirror: {
    id: 'arena_mirror',
    name: 'ミラー・アリーナ',
    description: '中央のダイヤモンド反射板と4つの遮蔽物がある標準マップ',
    walls: [
      // 中央ダイヤモンド
      diamond(600, 400, 75, 75),
      // 4象限のL字・ブロック
      rect(240, 180, 120, 40),
      rect(240, 180, 40, 120),
      rect(840, 180, 120, 40),
      rect(920, 180, 40, 120),
      rect(240, 580, 120, 40),
      rect(240, 500, 40, 120),
      rect(840, 580, 120, 40),
      rect(920, 500, 40, 120),
      // 左右の反射バンパー
      diamond(150, 400, 35, 55),
      diamond(1050, 400, 35, 55),
      // 上下のカバー
      rect(540, 110, 120, 32),
      rect(540, 658, 120, 32),
    ],
    spawns: [
      { x: 90, y: 90 },
      { x: 1110, y: 710 },
      { x: 1110, y: 90 },
      { x: 90, y: 710 },
      { x: 600, y: 65 },
      { x: 600, y: 735 },
    ],
    itemSpots: [
      { x: 600, y: 240 },
      { x: 600, y: 560 },
      { x: 380, y: 400 },
      { x: 820, y: 400 },
    ],
  },
  corridor_cross: {
    id: 'corridor_cross',
    name: 'クロス・コリドー',
    description: '斜め壁が多く、反射ショットが飛び交うテクニカルマップ',
    walls: [
      // 中央の4つの斜め反射板
      diamond(480, 290, 55, 55),
      diamond(720, 290, 55, 55),
      diamond(480, 510, 55, 55),
      diamond(720, 510, 55, 55),
      // 外周寄りの縦長・横長壁
      rect(200, 320, 36, 160),
      rect(964, 320, 36, 160),
      rect(500, 100, 200, 32),
      rect(500, 668, 200, 32),
      // コーナーの斜め壁
      [
        { x: 0, y: 150 },
        { x: 150, y: 0 },
        { x: 0, y: 0 },
      ],
      [
        { x: 1200, y: 150 },
        { x: 1200, y: 0 },
        { x: 1050, y: 0 },
      ],
      [
        { x: 0, y: 650 },
        { x: 0, y: 800 },
        { x: 150, y: 800 },
      ],
      [
        { x: 1200, y: 650 },
        { x: 1050, y: 800 },
        { x: 1200, y: 800 },
      ],
    ],
    spawns: [
      { x: 110, y: 400 },
      { x: 1090, y: 400 },
      { x: 260, y: 120 },
      { x: 940, y: 680 },
      { x: 940, y: 120 },
      { x: 260, y: 680 },
    ],
    itemSpots: [
      { x: 600, y: 400 },
      { x: 330, y: 400 },
      { x: 870, y: 400 },
      { x: 600, y: 190 },
      { x: 600, y: 610 },
    ],
  },
  cyber_pillars: {
    id: 'cyber_pillars',
    name: 'サイバー・ピラーズ',
    description: '八角形の柱が並び、近〜中距離戦が熱い乱戦マップ',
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
    spawns: [
      { x: 80, y: 80 },
      { x: 1120, y: 720 },
      { x: 1120, y: 80 },
      { x: 80, y: 720 },
      { x: 460, y: 400 },
      { x: 740, y: 400 },
    ],
    itemSpots: [
      { x: 600, y: 240 },
      { x: 600, y: 560 },
      { x: 220, y: 400 },
      { x: 980, y: 400 },
    ],
  },
};

export const MAP_LIST = Object.values(MAPS);
