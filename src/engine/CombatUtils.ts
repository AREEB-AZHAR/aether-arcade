/**
 * Shared Combat, Visibility Engagement, Mobile Aim-Assist, Target Reticle,
 * and 8-Directional Input Snapping utilities for AetherEngine.
 */

export interface VisibleBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface AimCandidate {
  x: number;
  y: number;
  priority?: number;
  radius?: number;
}

export interface AimAssistResult {
  aimX: number;
  aimY: number;
  lockedTarget: AimCandidate | null;
}

/**
 * Returns true ONLY if an enemy is inside the visible screen `bounds`
 * AND either already alerted OR within active engagement range.
 * Prevents off-screen and out-of-aggro sniping across all three games.
 */
export function isEnemyEngageable(
  px: number,
  py: number,
  ex: number,
  ey: number,
  detectRange: number,
  alerted: boolean,
  bounds: VisibleBounds,
  rangeMult = 1.2
): boolean {
  if (ex < bounds.minX || ex > bounds.maxX || ey < bounds.minY || ey > bounds.maxY) {
    return false;
  }
  if (alerted) return true;
  const maxDist = Math.max(detectRange * rangeMult, 340);
  const dx = ex - px;
  const dy = ey - py;
  return dx * dx + dy * dy <= maxDist * maxDist;
}

/**
 * Resolves touch/mobile aim-assist against visible engageable candidates:
 * - assistEnabled === false: pure manual stick if active, else preserves currentAim.
 * - assistEnabled && manualStickActive: magnetizes smoothly toward the best angular+distance
 *   match within ±maxConeRad (~23°), leaving deliberate aim outside the cone 100% untouched.
 * - assistEnabled && !manualStickActive: soft auto-locks onto the closest high-priority
 *   engageable candidate, returning the normalized aim vector and lockedTarget.
 */
export function resolveAimAssist(
  px: number,
  py: number,
  currentAimX: number,
  currentAimY: number,
  manualStickActive: boolean,
  stickX: number,
  stickY: number,
  candidates: AimCandidate[],
  assistEnabled: boolean,
  maxConeRad = 0.4
): AimAssistResult {
  const curLen = Math.hypot(currentAimX, currentAimY);
  const curX = curLen > 1e-4 ? currentAimX / curLen : 1;
  const curY = curLen > 1e-4 ? currentAimY / curLen : 0;

  const stickLen = manualStickActive ? Math.hypot(stickX, stickY) : 0;
  const hasStick = manualStickActive && stickLen > 1e-4;
  const sX = hasStick ? stickX / stickLen : curX;
  const sY = hasStick ? stickY / stickLen : curY;

  if (!assistEnabled) {
    return {
      aimX: hasStick ? sX : curX,
      aimY: hasStick ? sY : curY,
      lockedTarget: null,
    };
  }

  if (hasStick) {
    let best: AimCandidate | null = null;
    let bestScore = Infinity;
    let bestTx = sX;
    let bestTy = sY;
    let bestAngle = maxConeRad;
    const safeCone = Math.max(0.05, maxConeRad);

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const dx = c.x - px;
      const dy = c.y - py;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-3) continue;

      const tx = dx / dist;
      const ty = dy / dist;
      const dot = Math.max(-1, Math.min(1, sX * tx + sY * ty));
      const angle = Math.acos(dot);
      if (angle > maxConeRad) continue;

      const prio = Math.max(0.1, c.priority ?? 1);
      const angleNorm = angle / safeCone;
      const distNorm = Math.min(1.5, dist / 420);
      const score = (angleNorm * 0.65 + distNorm * 0.35) / prio;

      if (score < bestScore) {
        bestScore = score;
        best = c;
        bestTx = tx;
        bestTy = ty;
        bestAngle = angle;
      }
    }

    if (!best) {
      return { aimX: sX, aimY: sY, lockedTarget: null };
    }

    // Strong magnetic lock near center of cone; tapers smoothly at outer edge so manual aim stays fluid.
    const edgeT = bestAngle / safeCone;
    const magnet = edgeT <= 0.6 ? 0.92 : 0.92 - ((edgeT - 0.6) / 0.4) * 0.47;
    const bx = sX * (1 - magnet) + bestTx * magnet;
    const by = sY * (1 - magnet) + bestTy * magnet;
    const blen = Math.hypot(bx, by) || 1;
    return {
      aimX: bx / blen,
      aimY: by / blen,
      lockedTarget: best,
    };
  }

  // Soft auto-lock onto closest high-priority engageable target when right stick is idle.
  let best: AimCandidate | null = null;
  let bestScore = Infinity;
  let bestDx = 0;
  let bestDy = 0;
  let bestDist = 0;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const dx = c.x - px;
    const dy = c.y - py;
    const dist = Math.hypot(dx, dy);
    const prio = Math.max(0.1, c.priority ?? 1);
    const score = dist / prio;
    if (score < bestScore) {
      bestScore = score;
      best = c;
      bestDx = dx;
      bestDy = dy;
      bestDist = dist;
    }
  }

  if (!best) {
    return { aimX: curX, aimY: curY, lockedTarget: null };
  }

  if (bestDist > 1e-3) {
    return {
      aimX: bestDx / bestDist,
      aimY: bestDy / bestDist,
      lockedTarget: best,
    };
  }

  return { aimX: curX, aimY: curY, lockedTarget: best };
}

/**
 * Pure closest-distance target selector for the mobile 1-tap SHOOT button.
 * Returns normalized aim vector pointing straight at the nearest candidate (or null if empty).
 */
export function findNearestTarget(
  px: number,
  py: number,
  candidates: readonly AimCandidate[],
  maxRange = Infinity
): AimAssistResult | null {
  let best: AimCandidate | null = null;
  let bestDistSq = Number.isFinite(maxRange) ? maxRange * maxRange : Infinity;
  let bestDx = 0;
  let bestDy = 0;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const dx = c.x - px;
    const dy = c.y - py;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = c;
      bestDx = dx;
      bestDy = dy;
    }
  }

  if (!best) return null;
  const dist = Math.sqrt(bestDistSq);
  if (dist < 1e-3) {
    return { aimX: 1, aimY: 0, lockedTarget: best };
  }
  return {
    aimX: bestDx / dist,
    aimY: bestDy / dist,
    lockedTarget: best,
  };
}

/**
 * Draws a crisp, zero-blur animated corner-bracket target-lock reticle + center pip
 * around the auto-locked enemy.
 */
export function drawTargetLockReticle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  nowSec: number
): void {
  const pulse = 1 + Math.sin(nowSec * 6.5) * 0.08;
  const r = Math.max(14, radius + 8) * pulse;
  const arm = Math.max(6, Math.min(12, r * 0.36));

  ctx.save();
  ctx.translate(x, y);

  // Subtle dashed tracking ring
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2);
  ctx.stroke();

  const traceBrackets = () => {
    ctx.beginPath();
    // Top-left
    ctx.moveTo(-r, -r + arm);
    ctx.lineTo(-r, -r);
    ctx.lineTo(-r + arm, -r);
    // Top-right
    ctx.moveTo(r - arm, -r);
    ctx.lineTo(r, -r);
    ctx.lineTo(r, -r + arm);
    // Bottom-right
    ctx.moveTo(r, r - arm);
    ctx.lineTo(r, r);
    ctx.lineTo(r - arm, r);
    // Bottom-left
    ctx.moveTo(-r + arm, r);
    ctx.lineTo(-r, r);
    ctx.lineTo(-r, r - arm);
    ctx.stroke();
  };

  // High-contrast dark outline backing for readability on bright or dark tiles
  ctx.globalAlpha = 0.82;
  ctx.strokeStyle = '#060a14';
  ctx.lineWidth = 4;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  traceBrackets();

  // Crisp colored corner brackets
  ctx.globalAlpha = 0.96;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  traceBrackets();

  // Rotating diamond center pip
  ctx.rotate(nowSec * 1.8);
  ctx.fillStyle = '#060a14';
  ctx.fillRect(-3.5, -3.5, 7, 7);
  ctx.fillStyle = color;
  ctx.fillRect(-2.2, -2.2, 4.4, 4.4);

  ctx.restore();
}

const DIAG = Math.SQRT1_2;
const CARDINAL_HALF_RAD = (25 * Math.PI) / 180; // 50° cardinal cones
const DIAG_END_RAD = (65 * Math.PI) / 180; // 40° diagonal cones (25°..65°)
const LEFT_START_RAD = (155 * Math.PI) / 180;
const DOWN_END_RAD = (115 * Math.PI) / 180;

/**
 * Snaps any non-zero 2D vector into crisp 8 directions with wider 50° cardinal cones
 * (Up, Down, Left, Right) and 40° diagonal cones so Up + Dash reliably dashes straight UP.
 */
export function snap8Direction(dx: number, dy: number): { x: number; y: number } {
  if (Math.hypot(dx, dy) < 1e-4) {
    return { x: 0, y: 0 };
  }

  const angle = Math.atan2(dy, dx);
  const absAngle = Math.abs(angle);

  if (absAngle <= CARDINAL_HALF_RAD) {
    return { x: 1, y: 0 };
  }
  if (absAngle >= LEFT_START_RAD) {
    return { x: -1, y: 0 };
  }
  if (absAngle >= DIAG_END_RAD && absAngle <= DOWN_END_RAD) {
    return { x: 0, y: angle > 0 ? 1 : -1 };
  }
  if (absAngle < DIAG_END_RAD) {
    return { x: DIAG, y: angle > 0 ? DIAG : -DIAG };
  }
  return { x: -DIAG, y: angle > 0 ? DIAG : -DIAG };
}
