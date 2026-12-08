import type { Circle, Platform, Rect } from './types';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function normalize(x: number, y: number): { x: number; y: number; len: number } {
  const len = Math.hypot(x, y);
  if (len <= 0.00001) return { x: 0, y: 0, len: 0 };
  return { x: x / len, y: y / len, len };
}

export function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

export function rotateTowards(cur: number, target: number, maxStep: number): number {
  let d = target - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + clamp(d, -maxStep, maxStep);
}

export function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const wx = px - x1;
  const wy = py - y1;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq === 0 ? 0 : clamp((wx * vx + wy * vy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

/**
 * Epsilon-guarded 2D Ray-AABB Slab Method:
 * Returns true if the line segment (x1,y1)->(x2,y2) intersects the given rectangle.
 */
export function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rect: Rect
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let tMin = 0;
  let tMax = 1;

  // X slab
  if (Math.abs(dx) < 1e-8) {
    if (x1 < rect.x || x1 > rect.x + rect.w) return false;
  } else {
    const invX = 1 / dx;
    let t1 = (rect.x - x1) * invX;
    let t2 = (rect.x + rect.w - x1) * invX;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  // Y slab
  if (Math.abs(dy) < 1e-8) {
    if (y1 < rect.y || y1 > rect.y + rect.h) return false;
  } else {
    const invY = 1 / dy;
    let t1 = (rect.y - y1) * invY;
    let t2 = (rect.y + rect.h - y1) * invY;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return tMax >= 0 && tMin <= 1;
}

/**
 * Line-of-Sight occlusion check against solid AABB walls/floors.
 * Returns true when no blocking rectangle lies between (x1,y1) and (x2,y2).
 */
export function hasLineOfSight(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  solidRects: Rect[]
): boolean {
  for (const r of solidRects) {
    if (segmentIntersectsRect(x1, y1, x2, y2, r)) {
      return false;
    }
  }
  return true;
}

export function resolveCircleRects(ent: Circle, walls: Rect[]): boolean {
  let collided = false;
  for (const w of walls) {
    const cx = clamp(ent.x, w.x, w.x + w.w);
    const cy = clamp(ent.y, w.y, w.y + w.h);
    const dx = ent.x - cx;
    const dy = ent.y - cy;
    const d = Math.hypot(dx, dy);
    if (d < ent.r && d > 0.0001) {
      ent.x += (dx / d) * (ent.r - d);
      ent.y += (dy / d) * (ent.r - d);
      collided = true;
    }
  }
  return collided;
}

export function resolveCircleObstacles(ent: Circle, obstacles: Circle[]): boolean {
  let collided = false;
  for (const ob of obstacles) {
    const dx = ent.x - ob.x;
    const dy = ent.y - ob.y;
    const d = Math.hypot(dx, dy);
    const minD = ent.r + ob.r;
    if (d < minD && d > 0.0001) {
      ent.x = ob.x + (dx / d) * minD;
      ent.y = ob.y + (dy / d) * minD;
      collided = true;
    }
  }
  return collided;
}

export interface PlatformerBody {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  onGround: boolean;
  onWall: number; // -1 left wall, 1 right wall, 0 none
  coyoteTimer: number;
  phaseTimer: number;
  dropThroughTimer: number;
}

export interface PlatformerCollisionResult {
  landed: boolean;
  hitLockedPhaseGate: boolean;
}

/**
 * Reusable 2D side-view platformer collision solver supporting:
 * - Solid masonry & bridges
 * - One-way drop-through grates
 * - Phase-Shift barriers
 * - Wall-cling side detection & coyote-time refresh
 */
export function movePlatformerBody(
  body: PlatformerBody,
  platforms: Platform[],
  dt: number
): PlatformerCollisionResult {
  const hw = body.w / 2;
  const hh = body.h / 2;
  const wasGrounded = body.onGround;
  const prevBottom = body.y + hh;
  let hitLockedPhaseGate = false;

  // Horizontal pass
  body.x += body.vx * dt;
  body.onWall = 0;
  for (const pl of platforms) {
    if (pl.type === 'oneway') continue;
    if (pl.type === 'phaseGate' && body.phaseTimer > 0) continue;

    if (
      body.x + hw > pl.x &&
      body.x - hw < pl.x + pl.w &&
      body.y + hh > pl.y + 3 &&
      body.y - hh < pl.y + pl.h - 3
    ) {
      if (body.vx > 0) {
        body.x = pl.x - hw;
        body.vx = 0;
        body.onWall = 1;
      } else if (body.vx < 0) {
        body.x = pl.x + pl.w + hw;
        body.vx = 0;
        body.onWall = -1;
      }
      if (pl.type === 'phaseGate') {
        hitLockedPhaseGate = true;
      }
    }
  }

  // Vertical pass
  body.y += body.vy * dt;
  body.onGround = false;
  for (const pl of platforms) {
    if (pl.type === 'phaseGate' && body.phaseTimer > 0) continue;
    if (pl.type === 'oneway') {
      if (body.vy < 0 || body.dropThroughTimer > 0 || prevBottom > pl.y + 7) continue;
    }

    if (
      body.x + hw > pl.x + 2 &&
      body.x - hw < pl.x + pl.w - 2 &&
      body.y + hh > pl.y &&
      body.y - hh < pl.y + pl.h
    ) {
      if (body.vy > 0) {
        body.y = pl.y - hh;
        body.vy = 0;
        body.onGround = true;
        body.coyoteTimer = 0.12;
      } else if (body.vy < 0 && pl.type !== 'oneway') {
        body.y = pl.y + pl.h + hh;
        body.vy = 0;
      }
    }
  }

  return {
    landed: !wasGrounded && body.onGround,
    hitLockedPhaseGate,
  };
}
