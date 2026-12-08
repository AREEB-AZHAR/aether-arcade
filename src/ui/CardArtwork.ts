import { drawClockworkGear } from '../engine/BackgroundRenderer';
import { enemyTileset } from '../engine/EnemyTileset';
import { drawKaelen, drawSeraphina, drawVaelen } from '../engine/SpriteRenderer';

/**
 * Renders live animated procedural preview scenes inside each Game Card thumbnail
 * on the Menu Screen.
 */
export function mountCardArtwork(canvas: HTMLCanvasElement, gameId: string): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const w = 312;
  const h = 176;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  let rafId = 0;
  let visible = true;
  let hidden = document.hidden;

  const schedule = () => {
    if (rafId !== 0 || !visible || hidden) return;
    rafId = requestAnimationFrame(drawFrame);
  };

  const stop = () => {
    if (rafId !== 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const drawFrame = (nowMs: number) => {
    rafId = 0;
    if (!visible || hidden) return;
    const t = nowMs / 1000;
    ctx.clearRect(0, 0, w, h);

    if (gameId === 'runeslinger') {
      drawRuneslingerPreview(ctx, w, h, t);
    } else if (gameId === 'aether-clock') {
      drawAetherClockPreview(ctx, w, h, t);
    } else {
      drawChronoSiegePreview(ctx, w, h, t);
    }

    schedule();
  };

  let observer: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible) schedule();
        else stop();
      },
      { threshold: 0.05 }
    );
    observer.observe(canvas);
  }

  const onVis = () => {
    hidden = document.hidden;
    if (hidden) stop();
    else schedule();
  };
  document.addEventListener('visibilitychange', onVis);

  schedule();
  return () => {
    stop();
    observer?.disconnect();
    document.removeEventListener('visibilitychange', onVis);
  };
}

function drawRuneslingerPreview(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, 220);
  bg.addColorStop(0, '#162447');
  bg.addColorStop(1, '#060a16');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Twinkling stars
  for (let i = 0; i < 24; i++) {
    const sx = (i * 53 + 17) % w;
    const sy = (i * 37 + 13) % h;
    ctx.fillStyle = `rgba(186, 230, 253, ${0.25 + 0.5 * Math.abs(Math.sin(t * 2 + i))})`;
    ctx.beginPath();
    ctx.arc(sx, sy, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Glowing Light-Bridge
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
  ctx.lineWidth = 24;
  ctx.beginPath();
  ctx.moveTo(95, 118);
  ctx.lineTo(245, 76);
  ctx.stroke();

  // Floating Island Platform
  ctx.fillStyle = '#0d1526';
  ctx.beginPath();
  ctx.ellipse(98, 124, 68, 42, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#182542';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(98, 114, 68, 42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Distant Shrine Island + Shrine Warden sprite from tileset
  ctx.fillStyle = '#1f152e';
  ctx.strokeStyle = '#f97316';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(244, 76, 46, 30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  enemyTileset.draw(ctx, 'shrine_warden', { x: 244, y: 66, size: 46, timeSec: t, fps: 6, flipX: true });

  // Spell Bolts flying across
  for (let i = 0; i < 3; i++) {
    const p = (t * 0.75 + i * 0.33) % 1;
    const bx = 115 + p * 125;
    const by = 108 - p * 34 + Math.sin(p * Math.PI) * (i - 1) * 18;
    const col = i === 0 ? '#f97316' : i === 1 ? '#38bdf8' : '#d946ef';
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.arc(bx, by, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hero Vaelen
  const cycleColor = ['#f97316', '#38bdf8', '#d946ef'][Math.floor(t * 0.7) % 3];
  drawVaelen(ctx, 94, 108, 0.94, -0.34, cycleColor, t, { moveSpeed: 40 });
}

function drawAetherClockPreview(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0a0717');
  bg.addColorStop(1, '#1d122c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Rotating Brass Clockwork Gears
  drawClockworkGear(ctx, 245, 58, 56, 12, t * 0.45, 'rgba(251, 191, 36, 0.26)', 'rgba(217, 119, 6, 0.08)');
  drawClockworkGear(ctx, 74, 50, 42, 10, -t * 0.65, 'rgba(192, 132, 252, 0.22)');

  // Gothic Arch
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(110, h);
  ctx.lineTo(110, 62);
  ctx.arc(156, 62, 46, Math.PI, 0);
  ctx.lineTo(202, h);
  ctx.stroke();

  // Stone Floor & Brass Grate
  ctx.fillStyle = '#1e1b2e';
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 2;
  ctx.fillRect(0, 144, w, 34);
  ctx.strokeRect(0, 144, w, 34);

  ctx.fillStyle = 'rgba(217, 119, 6, 0.35)';
  ctx.strokeStyle = '#fbbf24';
  ctx.setLineDash([6, 4]);
  ctx.fillRect(184, 96, 98, 12);
  ctx.strokeRect(184, 96, 98, 12);
  ctx.setLineDash([]);

  // Floating Golden Chrono-Seal
  const bob = Math.sin(t * 3.4) * 5;
  ctx.save();
  ctx.translate(232, 62 + bob);
  ctx.rotate(t);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.3)';
  ctx.lineWidth = 7;
  ctx.strokeRect(-10, -10, 20, 20);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(-10, -10, 20, 20);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(-5, -5, 10, 10);
  ctx.restore();

  // Patrolling Clockwork Sentinel from tileset
  const patrolX = 215 + Math.sin(t * 1.4) * 28;
  enemyTileset.draw(ctx, 'sentinel', {
    x: patrolX,
    y: 124,
    size: 44,
    timeSec: t,
    fps: 7,
    flipX: Math.cos(t * 1.4) < 0,
  });

  // Hero Seraphina mid-recoil hover
  const jumpY = 112 + Math.sin(t * 2.4) * 8;
  drawSeraphina(ctx, 110, jumpY, 26, 42, 1, 0.78, 0.62, t, {
    vx: 110,
    vy: Math.cos(t * 2.4) * 180,
    onGround: false,
    invuln: 0,
    phaseTimer: 0,
    slashTimer: (t % 2.4) < 0.16 ? 0.16 - (t % 2.4) : 0,
    dashTimer: 0,
  });
}

function drawChronoSiegePreview(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, 220);
  bg.addColorStop(0, '#14261c');
  bg.addColorStop(1, '#08100b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Cobblestone road
  ctx.strokeStyle = '#1e2c24';
  ctx.lineWidth = 46;
  ctx.beginPath();
  ctx.moveTo(0, 112);
  ctx.lineTo(w, 86);
  ctx.stroke();

  // Stone Bastion Wall
  ctx.fillStyle = '#1e293b';
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 2;
  ctx.fillRect(236, 36, 26, 100);
  ctx.strokeRect(236, 36, 26, 100);

  // Glowing Tether Bolt + Energy Cord
  const phase = (t * 0.9) % 2;
  const boltT = phase < 1 ? phase : 2 - phase;
  const bx = 94 + boltT * 140;
  const by = 104 - boltT * 24;
  const recalling = phase >= 1;

  ctx.save();
  ctx.strokeStyle = recalling ? '#fbbf24' : 'rgba(52, 211, 153, 0.7)';
  ctx.lineWidth = recalling ? 3 : 2;
  ctx.setLineDash(recalling ? [] : [6, 5]);
  ctx.beginPath();
  ctx.moveTo(88, 106);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.restore();

  // Bolt Arrowhead
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(recalling ? Math.PI - 0.17 : -0.17);
  ctx.fillStyle = recalling ? '#fbbf24' : '#6ee7b7';
  ctx.beginPath();
  ctx.moveTo(12, 0);
  ctx.lineTo(-9, -6);
  ctx.lineTo(-5, 0);
  ctx.lineTo(-9, 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Alchemical Barrel
  ctx.fillStyle = '#dc2626';
  ctx.strokeStyle = '#fca5a5';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(178, 128, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Pine Canopies
  ctx.fillStyle = 'rgba(16, 48, 30, 0.8)';
  ctx.beginPath();
  ctx.arc(32, 34, 24, 0, Math.PI * 2);
  ctx.arc(286, 148, 28, 0, Math.PI * 2);
  ctx.fill();

  // Iron Bulwark Knight guarding the stone wall from tileset
  enemyTileset.draw(ctx, 'bulwark', { x: 196, y: 88, size: 46, timeSec: t, fps: 6, flipX: true });

  // Hero Kaelen
  drawKaelen(ctx, 84, 108, 0.98, -0.17, false, t, { moveSpeed: 30 });
}
