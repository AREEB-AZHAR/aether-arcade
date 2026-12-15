/**
 * Shared Combat Juice & Game-Feel Toolkit for AetherEngine (zero-GC, zero-gradient, zero-shadowBlur):
 * - triggerHaptic: subtle cross-platform vibration pulses gated by SettingsStore
 * - GhostTrail: fixed 18-slot pre-allocated ring buffer for dash/roll/phase afterimages
 * - MagneticOrbPool: fixed 32-slot pre-allocated pool for collectible combat pickup orbs
 * - ComboTracker: momentum kill-streak multiplier + crisp canvas-rendered combo badge
 * - ScreenPulse: lightweight translucent screen-edge impact vignette
 * - drawPixelUrn / drawPixelCrate: nearest-neighbor pixel-styled destructible arena props
 */

import { settingsStore } from '../storage/SettingsStore';
import type { VisibleBounds } from './Camera';
import {
  heroTileset,
  type HeroSpriteKey,
  type HeroSpriteVariant,
} from './HeroTileset';

export type HapticKind = 'light' | 'hit' | 'crit' | 'dash' | 'damage';

const HAPTIC_PATTERNS: Record<HapticKind, number | number[]> = {
  light: 8,
  hit: 14,
  crit: [18, 22, 26],
  dash: 12,
  damage: [24, 24, 32],
};

export function triggerHaptic(kind: HapticKind): void {
  if (!settingsStore.getHapticsEnabled()) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(HAPTIC_PATTERNS[kind]);
  } catch {
    // Ignore restricted/unsupported vibration contexts
  }
}

interface GhostSlot {
  active: boolean;
  hero: HeroSpriteKey;
  x: number;
  y: number;
  size: number;
  frame: number;
  flipX: boolean;
  variant: HeroSpriteVariant;
  life: number;
  maxLife: number;
}

const GHOST_POOL_CAPACITY = 18;

const GHOST_FALLBACK_COLORS: Record<HeroSpriteVariant, string> = {
  normal: '#94a3b8',
  flash: '#ffffff',
  phase: '#c084fc',
  ghost_cyan: '#38bdf8',
  ghost_gold: '#fbbf24',
  ghost_emerald: '#34d399',
  ghost_violet: '#c084fc',
};

/**
 * Fixed 18-slot pre-allocated ring buffer for hero dash, dodge-roll, and phase-shift afterimages.
 */
export class GhostTrail {
  private readonly slots: GhostSlot[];
  private cursor = 0;

  constructor() {
    this.slots = new Array<GhostSlot>(GHOST_POOL_CAPACITY);
    for (let i = 0; i < GHOST_POOL_CAPACITY; i++) {
      this.slots[i] = {
        active: false,
        hero: 'vaelen',
        x: 0,
        y: 0,
        size: 48,
        frame: 5,
        flipX: false,
        variant: 'ghost_cyan',
        life: 0,
        maxLife: 0.22,
      };
    }
  }

  public spawn(
    hero: HeroSpriteKey,
    x: number,
    y: number,
    size: number,
    frame: number,
    flipX: boolean,
    variant: HeroSpriteVariant = 'ghost_cyan',
    duration = 0.22
  ): void {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % GHOST_POOL_CAPACITY;
    slot.active = true;
    slot.hero = hero;
    slot.x = x;
    slot.y = y;
    slot.size = size;
    slot.frame = frame;
    slot.flipX = flipX;
    slot.variant = variant;
    slot.life = duration;
    slot.maxLife = Math.max(0.01, duration);
  }

  public update(dt: number): void {
    for (let i = 0; i < GHOST_POOL_CAPACITY; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D): void {
    const spritesReady = heroTileset.isReady();
    for (let offset = 0; offset < GHOST_POOL_CAPACITY; offset++) {
      const idx = (this.cursor + offset) % GHOST_POOL_CAPACITY;
      const s = this.slots[idx];
      if (!s.active) continue;

      const t = s.life / s.maxLife;
      const alpha = t * 0.56;
      if (alpha <= 0.01) continue;

      if (spritesReady) {
        heroTileset.draw(ctx, s.hero, {
          x: s.x,
          y: s.y,
          size: s.size,
          frame: s.frame,
          flipX: s.flipX,
          alpha,
          variant: s.variant,
        });
      } else {
        ctx.save();
        ctx.globalAlpha = alpha * 0.8;
        ctx.fillStyle = GHOST_FALLBACK_COLORS[s.variant];
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  public clear(): void {
    for (let i = 0; i < GHOST_POOL_CAPACITY; i++) {
      this.slots[i].active = false;
    }
    this.cursor = 0;
  }
}

export type PickupKind = 'hp' | 'mana' | 'shell' | 'trap';

interface OrbSlot {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: PickupKind;
  value: number;
  life: number;
  maxLife: number;
  age: number;
  phase: number;
}

const ORB_POOL_CAPACITY = 32;

const ORB_PALETTE: Record<
  PickupKind,
  { outer: string; core: string; outline: string; glow: string }
> = {
  hp: {
    outer: '#fb7185',
    core: '#ffe4e6',
    outline: '#881337',
    glow: 'rgba(251, 113, 133, 0.24)',
  },
  mana: {
    outer: '#38bdf8',
    core: '#e0f2fe',
    outline: '#0c4a6e',
    glow: 'rgba(56, 189, 248, 0.24)',
  },
  shell: {
    outer: '#fbbf24',
    core: '#fef9c3',
    outline: '#78350f',
    glow: 'rgba(251, 191, 36, 0.24)',
  },
  trap: {
    outer: '#34d399',
    core: '#d1fae5',
    outline: '#064e3b',
    glow: 'rgba(52, 211, 153, 0.24)',
  },
};

/**
 * Fixed 32-slot pre-allocated pool for magnetized combat pickups (HP, Mana, Shells, Traps).
 * Zero GC allocations, zero shadowBlur, frustum-culled pixel-diamond rendering.
 */
export class MagneticOrbPool {
  private readonly slots: OrbSlot[];
  private cursor = 0;

  constructor() {
    this.slots = new Array<OrbSlot>(ORB_POOL_CAPACITY);
    for (let i = 0; i < ORB_POOL_CAPACITY; i++) {
      this.slots[i] = {
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        kind: 'hp',
        value: 1,
        life: 0,
        maxLife: 12,
        age: 0,
        phase: 0,
      };
    }
  }

  public spawn(x: number, y: number, kind: PickupKind, value: number): void {
    // Prefer an inactive slot before overwriting the oldest ring slot
    let slot: OrbSlot | null = null;
    for (let i = 0; i < ORB_POOL_CAPACITY; i++) {
      const candidate = this.slots[(this.cursor + i) % ORB_POOL_CAPACITY];
      if (!candidate.active) {
        slot = candidate;
        this.cursor = (this.cursor + i + 1) % ORB_POOL_CAPACITY;
        break;
      }
    }
    if (!slot) {
      slot = this.slots[this.cursor];
      this.cursor = (this.cursor + 1) % ORB_POOL_CAPACITY;
    }

    const angle = Math.random() * Math.PI * 2;
    const speed = 75 + Math.random() * 65;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = Math.cos(angle) * speed;
    slot.vy = Math.sin(angle) * speed - 22;
    slot.kind = kind;
    slot.value = value;
    slot.life = 12;
    slot.maxLife = 12;
    slot.age = 0;
    slot.phase = Math.random() * Math.PI * 2;
  }

  public update(
    dt: number,
    playerX: number,
    playerY: number,
    magnetRadius: number,
    pickupRadius: number,
    onCollect: (kind: PickupKind, value: number) => void
  ): void {
    const magnetSq = magnetRadius * magnetRadius;
    const pickupSq = pickupRadius * pickupRadius;
    const damp = Math.pow(0.06, dt);

    for (let i = 0; i < ORB_POOL_CAPACITY; i++) {
      const s = this.slots[i];
      if (!s.active) continue;

      s.age += dt;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        continue;
      }

      const dx = playerX - s.x;
      const dy = playerY - s.y;
      const distSq = dx * dx + dy * dy;

      if (distSq <= pickupSq) {
        s.active = false;
        onCollect(s.kind, s.value);
        continue;
      }

      if (s.age > 0.12 && distSq <= magnetSq && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const closeness = 1 - dist / Math.max(1, magnetRadius);
        const pullSpeed = 380 + closeness * 640;
        const targetVx = (dx / dist) * pullSpeed;
        const targetVy = (dy / dist) * pullSpeed;
        const blend = Math.min(1, dt * 14);
        s.vx += (targetVx - s.vx) * blend;
        s.vy += (targetVy - s.vy) * blend;
      } else {
        s.vx *= damp;
        s.vy *= damp;
      }

      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    nowSec: number,
    bounds?: VisibleBounds
  ): void {
    ctx.save();
    for (let i = 0; i < ORB_POOL_CAPACITY; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      if (
        bounds &&
        (s.x < bounds.minX || s.x > bounds.maxX || s.y < bounds.minY || s.y > bounds.maxY)
      ) {
        continue;
      }
      // Subtle blink warning during final 2 seconds before despawn
      if (s.life < 2 && Math.floor(nowSec * 14) % 2 === 0) continue;

      const pal = ORB_PALETTE[s.kind];
      const bob = Math.sin(nowSec * 6.5 + s.phase) * 2.5;
      const rx = Math.round(s.x);
      const ry = Math.round(s.y + bob);

      // Soft zero-blur halo
      ctx.fillStyle = pal.glow;
      ctx.fillRect(rx - 9, ry - 9, 18, 18);

      // Crisp pixel-diamond body
      ctx.fillStyle = pal.outline;
      ctx.fillRect(rx - 6, ry - 4, 12, 8);
      ctx.fillRect(rx - 4, ry - 6, 8, 12);

      ctx.fillStyle = pal.outer;
      ctx.fillRect(rx - 4, ry - 3, 8, 6);
      ctx.fillRect(rx - 3, ry - 4, 6, 8);

      // Specular pixel core
      ctx.fillStyle = pal.core;
      ctx.fillRect(rx - 2, ry - 2, 4, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(rx - 2, ry - 2, 2, 2);
    }
    ctx.restore();
  }

  public clear(): void {
    for (let i = 0; i < ORB_POOL_CAPACITY; i++) {
      this.slots[i].active = false;
    }
    this.cursor = 0;
  }
}

/**
 * Momentum kill-streak combo tracker with damage/speed scaling and zero-DOM canvas HUD badge.
 */
export class ComboTracker {
  public static readonly DECAY_WINDOW = 4.5;

  public count = 0;
  public timer = 0;
  public bestCombo = 0;
  private popTimer = 0;

  public registerKill(): number {
    this.count += 1;
    if (this.count > this.bestCombo) {
      this.bestCombo = this.count;
    }
    this.timer = ComboTracker.DECAY_WINDOW;
    this.popTimer = 0.24;
    return this.count;
  }

  public update(dt: number): void {
    if (this.popTimer > 0) {
      this.popTimer = Math.max(0, this.popTimer - dt);
    }
    if (this.count <= 0) return;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.count = 0;
      this.timer = 0;
    }
  }

  public reset(): void {
    this.count = 0;
    this.timer = 0;
    this.bestCombo = 0;
    this.popTimer = 0;
  }

  public getDamageMult(): number {
    return 1 + Math.min(0.25, Math.max(0, this.count - 1) * 0.05);
  }

  public getSpeedMult(): number {
    return 1 + Math.min(0.12, Math.max(0, this.count - 1) * 0.025);
  }

  public renderHud(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    nowSec: number
  ): void {
    if (this.count < 2 || this.timer <= 0) return;

    const accent =
      this.count >= 7 ? '#fb7185' : this.count >= 4 ? '#fbbf24' : '#38bdf8';
    const ratio = Math.max(0, Math.min(1, this.timer / ComboTracker.DECAY_WINDOW));
    const popScale =
      this.popTimer > 0 ? 1 + Math.sin((this.popTimer / 0.24) * Math.PI) * 0.16 : 1;
    const pulse = 0.92 + Math.sin(nowSec * 10) * 0.08;

    const badgeW = 152;
    const badgeH = 38;
    const cx = Math.round(viewW * 0.5);
    const cy = viewH <= 520 ? 74 : 88;
    const dmgPct = Math.round((this.getDamageMult() - 1) * 100);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(popScale, popScale);

    // Panel backdrop (flat solid fill + crisp accent border, zero shadowBlur/gradients)
    ctx.fillStyle = 'rgba(9, 13, 26, 0.88)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-badgeW / 2, -badgeH / 2, badgeW, badgeH, 10);
    ctx.fill();
    ctx.stroke();

    // Combo count & bonus label
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = '900 14px Inter, sans-serif';
    ctx.fillStyle = accent;
    ctx.fillText(`${this.count}x COMBO`, -badgeW / 2 + 11, -3);

    ctx.textAlign = 'right';
    ctx.font = '800 10px Inter, sans-serif';
    ctx.fillStyle = `rgba(248, 250, 252, ${pulse.toFixed(2)})`;
    ctx.fillText(`+${dmgPct}% DMG`, badgeW / 2 - 11, -3);

    // Decay progress track
    const trackX = -badgeW / 2 + 10;
    const trackY = badgeH / 2 - 9;
    const trackW = badgeW - 20;
    ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
    ctx.fillRect(trackX, trackY, trackW, 4);
    ctx.fillStyle = accent;
    ctx.fillRect(trackX, trackY, Math.round(trackW * ratio), 4);

    ctx.restore();
  }
}

/**
 * Zero-blur, zero-gradient translucent screen-edge impact vignette (damage, crit, phase).
 */
export class ScreenPulse {
  private color = '#fb7185';
  private peakAlpha = 0.32;
  private life = 0;
  private maxLife = 0.22;

  public trigger(color: string, alpha = 0.32, duration = 0.22): void {
    this.color = color;
    this.peakAlpha = Math.max(0.02, Math.min(0.85, alpha));
    this.maxLife = Math.max(0.02, duration);
    this.life = this.maxLife;
  }

  public update(dt: number): void {
    if (this.life > 0) {
      this.life = Math.max(0, this.life - dt);
    }
  }

  public render(ctx: CanvasRenderingContext2D, viewW: number, viewH: number): void {
    if (this.life <= 0) return;

    const a = (this.life / this.maxLife) * this.peakAlpha;
    if (a <= 0.005) return;

    const outerThick = Math.max(12, Math.round(Math.min(viewW, viewH) * 0.032));
    const innerThick = Math.max(8, Math.round(outerThick * 0.65));

    ctx.save();
    ctx.fillStyle = this.color;

    // Outer edge strips
    ctx.globalAlpha = a;
    ctx.fillRect(0, 0, viewW, outerThick);
    ctx.fillRect(0, viewH - outerThick, viewW, outerThick);
    ctx.fillRect(0, outerThick, outerThick, Math.max(0, viewH - outerThick * 2));
    ctx.fillRect(
      viewW - outerThick,
      outerThick,
      outerThick,
      Math.max(0, viewH - outerThick * 2)
    );

    // Softer inner border halo (zero gradients)
    ctx.globalAlpha = a * 0.42;
    const innerW = Math.max(0, viewW - outerThick * 2);
    const innerH = Math.max(0, viewH - (outerThick + innerThick) * 2);
    ctx.fillRect(outerThick, outerThick, innerW, innerThick);
    ctx.fillRect(outerThick, viewH - outerThick - innerThick, innerW, innerThick);
    ctx.fillRect(outerThick, outerThick + innerThick, innerThick, innerH);
    ctx.fillRect(
      viewW - outerThick - innerThick,
      outerThick + innerThick,
      innerThick,
      innerH
    );

    ctx.restore();
  }

  public clear(): void {
    this.life = 0;
  }
}

/**
 * Crisp pixel-styled arcane amphora urn prop (destructible cover/loot).
 * Zero gradients, zero shadowBlur.
 */
export function drawPixelUrn(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  hitFlash: boolean,
  nowSec: number
): void {
  const px = Math.round(x);
  const py = Math.round(y);
  ctx.save();

  // Ground shadow
  ctx.fillStyle = 'rgba(3, 6, 14, 0.48)';
  ctx.fillRect(px - 10, py + 9, 20, 5);

  if (hitFlash) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px - 8, py - 14, 16, 4);
    ctx.fillRect(px - 6, py - 10, 12, 4);
    ctx.fillRect(px - 10, py - 6, 20, 14);
    ctx.fillRect(px - 8, py + 8, 16, 4);
    ctx.restore();
    return;
  }

  // Dark 2px silhouette outline
  ctx.fillStyle = '#090b12';
  ctx.fillRect(px - 8, py - 15, 16, 5);
  ctx.fillRect(px - 6, py - 10, 12, 4);
  ctx.fillRect(px - 11, py - 6, 22, 15);
  ctx.fillRect(px - 8, py + 9, 16, 4);

  // Gold lip & neck collar
  ctx.fillStyle = '#d97706';
  ctx.fillRect(px - 6, py - 13, 12, 3);
  ctx.fillStyle = '#fde68a';
  ctx.fillRect(px - 5, py - 13, 6, 1);

  // Cobalt glazed ceramic body
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(px - 9, py - 5, 18, 13);
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(px - 7, py - 5, 10, 11);
  ctx.fillStyle = '#60a5fa';
  ctx.fillRect(px - 6, py - 4, 3, 7);

  // Neck & base rim
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(px - 4, py - 10, 8, 5);
  ctx.fillStyle = '#b45309';
  ctx.fillRect(px - 6, py + 8, 12, 3);

  // Decorative gold belt & pulsing arcane rune glyph
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(px - 9, py - 2, 18, 2);
  ctx.fillStyle = Math.sin(nowSec * 5 + x * 0.1) > 0 ? '#7dd3fc' : '#38bdf8';
  ctx.fillRect(px - 2, py + 2, 4, 4);
  ctx.fillStyle = '#e0f2fe';
  ctx.fillRect(px - 1, py + 3, 2, 2);

  ctx.restore();
}

/**
 * Crisp pixel-styled reinforced supply crate prop (destructible cover/loot).
 * Zero gradients, zero shadowBlur.
 */
export function drawPixelCrate(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  hitFlash: boolean
): void {
  const px = Math.round(x);
  const py = Math.round(y);
  ctx.save();

  // Ground shadow
  ctx.fillStyle = 'rgba(3, 6, 14, 0.48)';
  ctx.fillRect(px - 13, py + 10, 26, 5);

  if (hitFlash) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px - 12, py - 12, 24, 24);
    ctx.restore();
    return;
  }

  // Dark silhouette outline
  ctx.fillStyle = '#090b12';
  ctx.fillRect(px - 13, py - 13, 26, 26);

  // Outer oak frame
  ctx.fillStyle = '#92400e';
  ctx.fillRect(px - 11, py - 11, 22, 22);

  // Top & left highlight bevel
  ctx.fillStyle = '#d97706';
  ctx.fillRect(px - 11, py - 11, 22, 3);
  ctx.fillRect(px - 11, py - 11, 3, 22);

  // Inner recessed planks
  ctx.fillStyle = '#78350f';
  ctx.fillRect(px - 8, py - 8, 16, 16);

  // Plank seams
  ctx.fillStyle = '#451a03';
  ctx.fillRect(px - 8, py - 3, 16, 2);
  ctx.fillRect(px - 8, py + 2, 16, 2);

  // Stepped pixel diagonal brace
  ctx.fillStyle = '#b45309';
  ctx.fillRect(px - 7, py - 7, 4, 4);
  ctx.fillRect(px - 4, py - 4, 4, 4);
  ctx.fillRect(px - 1, py - 1, 4, 4);
  ctx.fillRect(px + 2, py + 2, 4, 4);
  ctx.fillRect(px + 4, py + 4, 4, 4);

  // Iron corner rivets
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(px - 10, py - 10, 2, 2);
  ctx.fillRect(px + 8, py - 10, 2, 2);
  ctx.fillRect(px - 10, py + 8, 2, 2);
  ctx.fillRect(px + 8, py + 8, 2, 2);

  ctx.restore();
}
