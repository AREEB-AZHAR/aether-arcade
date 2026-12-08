import { drawValleyScreenBackdrop } from '../../engine/BackgroundRenderer';
import { Camera } from '../../engine/Camera';
import { GameLoop } from '../../engine/GameLoop';
import { InputManager } from '../../engine/InputManager';
import { ParticleSystem } from '../../engine/ParticleSystem';
import {
  angleDiff,
  distToSegment,
  resolveCircleObstacles,
  resolveCircleRects,
  rotateTowards,
  segmentIntersectsRect,
} from '../../engine/Physics';
import { isMobilePlatform } from '../../engine/Platform';
import { drawKaelen, drawSiegeEnemy } from '../../engine/SpriteRenderer';
import type { Circle, GameContext, GameMetadata, IGameInstance, Rect } from '../../engine/types';
import { applyTouchLayoutToRoot, formatKeyLabel, settingsStore } from '../../storage/SettingsStore';

interface Outpost {
  id: number;
  name: string;
  x: number;
  y: number;
  radius: number;
  liberated: boolean;
  reward: 'lightning' | 'explosive' | 'victory';
}

interface SiegeEnemy {
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  type: 'raider' | 'bulwark' | 'golem';
  facing: number;
  hitCd: number;
  attackCd: number;
  flash: number;
  detectRange: number;
  alerted: boolean;
}

export const CHRONO_SIEGE_META: GameMetadata = {
  id: 'chrono-siege',
  pageUrl: './chrono-siege.html',
  loadingImage: './assets/loading-chrono-siege.png',
  loadingTip: 'Tip: Shoot past shielded Iron Bulwark Knights, roll behind them with Space, and yank your Tether-Bolt back for 1.25x backstab damage.',
  title: 'Chrono-Siege: The Last Bastion',
  subtitle: 'Tactical Single-Bolt Tether Crossbow RPG',
  genre: 'Tactical Action',
  heroName: 'Kaelen',
  heroRole: 'Valley Tether-Warden',
  accentColor: '#34d399',
  secondaryColor: '#fbbf24',
  description:
    'Wield a single enchanted Tether-Crossbow across a besieged valley. Pin your bolt behind shielded knights, roll to flank, and yank it back for devastating backstabs.',
  highlights: ['Single-Bolt Tether', '1.25x Backstab Yank', 'Outpost Blueprints'],
  controls: [
    { keys: 'W A S D', action: 'Navigate valley roads & ruin cover' },
    { keys: 'Left Click', action: 'Launch Tether-Bolt (Click again to Yank!)' },
    { keys: 'Right Click / E', action: 'Recall pinned bolt through enemy backs' },
    { keys: 'Space / Q', action: 'Ranger Dodge-Roll & Deploy Spike Trap' },
  ],
};

export class ChronoSiegeGame implements IGameInstance {
  private gctx: GameContext;
  private loop: GameLoop;
  private camera = new Camera(740);
  private input: InputManager;
  private fx = new ParticleSystem();
  private viewW = window.innerWidth;
  private viewH = window.innerHeight;

  private world!: {
    walls: Rect[];
    outposts: Outpost[];
    barrels: Array<{ x: number; y: number; r: number }>;
    enemies: SiegeEnemy[];
    trees: Array<{ x: number; y: number; r: number; trunkR: number }>;
  };
  private treeTrunks: Circle[] = [];
  private touchMounted = false;
  private binds = settingsStore.getAllKeybinds('chrono-siege');
  private hudEls: {
    hp: HTMLElement | null;
    dash: HTMLElement | null;
    legend: HTMLElement | null;
    miniCanvas: HTMLCanvasElement | null;
    miniCtx: CanvasRenderingContext2D | null;
  } = {
    hp: null,
    dash: null,
    legend: null,
    miniCanvas: null,
    miniCtx: null,
  };

  private over = false;
  private started = false;
  private elapsed = 0;

  private player = {
    x: 0,
    y: 260,
    r: 16,
    vx: 0,
    vy: 0,
    aimX: 0,
    aimY: -1,
    hp: 100,
    maxHp: 100,
    dashCd: 0,
    dashTime: 0,
    invuln: 0,
    traps: 2,
    upgrades: { lightning: false, explosive: false },
  };

  private bolt = {
    state: 'LOADED' as 'LOADED' | 'FLYING' | 'PINNED' | 'RECALLING',
    x: 0,
    y: 260,
    vx: 0,
    vy: 0,
    angle: -Math.PI / 2,
    pinnedTime: 0,
  };

  private placedTraps: Array<{ x: number; y: number; r: number; armed: number }> = [];
  private enemyProjectiles: Array<{ x: number; y: number; vx: number; vy: number; r: number; dmg: number; life: number }> = [];

  constructor(context: GameContext) {
    this.gctx = context;
    this.input = new InputManager(context.canvas);
    this.loop = new GameLoop(
      (dt) => this.step(dt),
      (nowSec) => this.render(nowSec)
    );
    this.mountHud();
    this.setupInputs();
    this.initRun();
    this.showModal();
  }

  private mountHud(): void {
    this.gctx.hudRoot.innerHTML = `
      <div class="hud-top-row">
        <div class="hud-panel stat-bars" style="border-color:rgba(52,211,153,0.38);">
          <div class="stat-row">
            <span class="stat-label" style="color:#fca5a5;">VITAL</span>
            <div class="stat-track"><div id="cs-hp" class="stat-fill" style="width:100%;background:linear-gradient(90deg,#dc2626,#f97316);"></div></div>
          </div>
          <div class="stat-row">
            <span class="stat-label" style="color:#6ee7b7;">ROLL</span>
            <div class="stat-track"><div id="cs-dash" class="stat-fill" style="width:100%;background:linear-gradient(90deg,#10b981,#6ee7b7);"></div></div>
          </div>
          <div style="margin-top:2px;">
            <span id="cs-bolt-pill" style="display:inline-flex;font-size:10px;font-weight:800;padding:3px 9px;border-radius:999px;background:rgba(16,185,129,0.2);border:1px solid #34d399;color:#a7f3d0;">
              🏹 TETHER-BOLT LOADED
            </span>
          </div>
        </div>

        <div class="hud-panel objective-panel" style="border-color:rgba(52,211,153,0.35);">
          <div class="objective-heading" style="color:#6ee7b7;">Liberate 3 Valley Outposts</div>
          <div style="display:flex;justify-content:center;gap:6px;margin-top:6px;flex-wrap:wrap;">
            <span id="cs-op-0" class="mini-tag">WEST WATCH</span>
            <span id="cs-op-1" class="mini-tag">EAST MILL</span>
            <span id="cs-op-2" class="mini-tag">NORTH KEEP</span>
          </div>
        </div>
      </div>

      <div class="hud-panel controls-legend" id="cs-legend"></div>

      <div class="hud-panel" style="position:fixed;bottom:10px;left:50%;transform:translateX(-50%);display:flex;gap:12px;font-size:10.5px;font-weight:800;border-color:rgba(52,211,153,0.32);">
        <span id="cs-upg-light" style="color:#64748b;">⚡ LIGHTNING TETHER</span>
        <span id="cs-upg-exp" style="color:#64748b;">💥 DETONATOR YANK</span>
        <span style="color:#6ee7b7;">🪤 TRAPS: <span id="cs-traps">2</span></span>
      </div>

      <div id="cs-minimap-card" data-control-id="minimap" class="hud-panel minimap-draggable radar-card" style="border-color:rgba(52,211,153,0.45);background:rgba(11,20,15,0.88);">
        <canvas id="cs-minimap" width="92" height="92" style="display:block;"></canvas>
      </div>

      <div id="cs-modal" class="game-modal-overlay" style="display:none;"></div>
    `;

    const miniCanvas = this.gctx.hudRoot.querySelector<HTMLCanvasElement>('#cs-minimap');
    this.hudEls = {
      hp: this.gctx.hudRoot.querySelector<HTMLElement>('#cs-hp'),
      dash: this.gctx.hudRoot.querySelector<HTMLElement>('#cs-dash'),
      legend: this.gctx.hudRoot.querySelector<HTMLElement>('#cs-legend'),
      miniCanvas,
      miniCtx: miniCanvas ? miniCanvas.getContext('2d') : null,
    };
    this.syncControlsLegend();
    applyTouchLayoutToRoot(this.gctx.touchRoot, 'chrono-siege', this.gctx.hudRoot);
    if (isMobilePlatform()) {
      this.ensureTouchControlsMounted();
    }
  }

  public ensureTouchControlsMounted(): void {
    if (this.touchMounted) {
      applyTouchLayoutToRoot(this.gctx.touchRoot, 'chrono-siege', this.gctx.hudRoot);
      return;
    }
    this.touchMounted = true;
    this.gctx.touchRoot.innerHTML = `
      <div id="cs-t-move" data-control-id="moveStick" class="touch-stick"><div class="stick-knob"></div></div>
      <div id="cs-t-aim" data-control-id="aimStick" class="touch-stick"><div class="stick-knob"></div></div>
      <button id="cs-t-yank" data-control-id="yank" class="touch-btn round" style="background:linear-gradient(135deg,#d97706,#f59e0b);color:#090d16;border-color:#fef3c7;">YANK</button>
      <button id="cs-t-roll" data-control-id="roll" class="touch-btn round" style="background:linear-gradient(135deg,#059669,#10b981);border-color:#a7f3d0;">ROLL</button>
      <button id="cs-t-trap" data-control-id="trap" class="touch-btn round" style="border-color:#34d399;">TRAP</button>
    `;
    const moveStick = this.gctx.touchRoot.querySelector<HTMLElement>('#cs-t-move');
    const aimStick = this.gctx.touchRoot.querySelector<HTMLElement>('#cs-t-aim');
    const yankBtn = this.gctx.touchRoot.querySelector<HTMLElement>('#cs-t-yank');
    const rollBtn = this.gctx.touchRoot.querySelector<HTMLElement>('#cs-t-roll');
    const trapBtn = this.gctx.touchRoot.querySelector<HTMLElement>('#cs-t-trap');

    if (moveStick) this.input.bindVirtualStick(moveStick, 'move');
    if (aimStick) {
      this.input.bindVirtualStick(aimStick, 'aim', () => {
        if (this.started && !this.over && this.bolt.state === 'LOADED') this.fireBolt();
      });
    }
    if (yankBtn) this.input.bindTapButton(yankBtn, () => this.recallBolt());
    if (rollBtn) this.input.bindTapButton(rollBtn, () => this.triggerDash());
    if (trapBtn) this.input.bindTapButton(trapBtn, () => this.placeSpikeTrap());
    applyTouchLayoutToRoot(this.gctx.touchRoot, 'chrono-siege', this.gctx.hudRoot);
  }

  private syncControlsLegend(): void {
    this.binds = settingsStore.getAllKeybinds('chrono-siege');
    const b = this.binds;
    if (this.hudEls.legend) {
      const mv = `${formatKeyLabel(b.moveUp)} ${formatKeyLabel(b.moveLeft)} ${formatKeyLabel(b.moveDown)} ${formatKeyLabel(b.moveRight)}`;
      this.hudEls.legend.innerHTML = `
        <div><kbd>${mv}</kbd> Move &nbsp;|&nbsp; <kbd>${formatKeyLabel(b.roll)}</kbd> Ranger Roll</div>
        <div><kbd>L-Click</kbd> Fire / Yank &nbsp;|&nbsp; <kbd>R-Click / ${formatKeyLabel(b.recall)}</kbd> Recall Bolt</div>
        <div><kbd>${formatKeyLabel(b.trap)}</kbd> Drop Spike Trap (Crafts on Kills)</div>
      `;
    }
  }

  private setupInputs(): void {
    this.input.onKeyDown((k) => {
      if (!this.started || this.over || this.loop.isPaused()) return;
      if (k === this.binds.roll) this.triggerDash();
      if (k === this.binds.recall) this.recallBolt();
      if (k === this.binds.trap) this.placeSpikeTrap();
    });

    this.input.onMouseDown((btn) => {
      if (!this.started || this.over || this.loop.isPaused()) return;
      if (btn === 0) {
        if (this.bolt.state === 'LOADED') this.fireBolt();
        else this.recallBolt();
      } else if (btn === 2) {
        this.recallBolt();
      }
    });
  }

  private initRun(): void {
    const walls: Rect[] = [
      { x: -1350, y: -1150, w: 2700, h: 60 },
      { x: -1350, y: 1090, w: 2700, h: 60 },
      { x: -1350, y: -1150, w: 60, h: 2300 },
      { x: 1290, y: -1150, w: 60, h: 2300 },
      // Crossroads Ruins
      { x: -210, y: -160, w: 90, h: 36 },
      { x: 120, y: -160, w: 90, h: 36 },
      { x: -210, y: 130, w: 90, h: 36 },
      { x: 120, y: 130, w: 90, h: 36 },
      // West Watch
      { x: -1040, y: -120, w: 380, h: 36 },
      { x: -1040, y: 260, w: 380, h: 36 },
      { x: -1040, y: -120, w: 36, h: 416 },
      // East Mill
      { x: 660, y: -120, w: 380, h: 36 },
      { x: 660, y: 260, w: 380, h: 36 },
      { x: 1004, y: -120, w: 36, h: 416 },
      // North Keep
      { x: -280, y: -960, w: 560, h: 40 },
      { x: -280, y: -960, w: 40, h: 360 },
      { x: 240, y: -960, w: 40, h: 360 },
      { x: -280, y: -600, w: 180, h: 36 },
      { x: 100, y: -600, w: 180, h: 36 },
    ];

    const outposts: Outpost[] = [
      { id: 0, name: 'WEST WATCH', x: -870, y: 80, radius: 175, liberated: false, reward: 'lightning' },
      { id: 1, name: 'EAST MILL', x: 870, y: 80, radius: 175, liberated: false, reward: 'explosive' },
      { id: 2, name: 'NORTH KEEP', x: 0, y: -770, radius: 210, liberated: false, reward: 'victory' },
    ];

    const barrels = [
      { x: -340, y: 20, r: 16 },
      { x: 340, y: 20, r: 16 },
      { x: -860, y: -30, r: 16 },
      { x: -860, y: 190, r: 16 },
      { x: 860, y: -30, r: 16 },
      { x: 860, y: 190, r: 16 },
      { x: -110, y: -750, r: 16 },
      { x: 110, y: -750, r: 16 },
      { x: 0, y: -460, r: 16 },
    ];

    const enemies: SiegeEnemy[] = [
      { x: -310, y: -40, r: 16, hp: 60, maxHp: 60, type: 'raider', facing: 0, hitCd: 0, attackCd: 1.5, flash: 0, detectRange: 260, alerted: false },
      { x: 310, y: 60, r: 18, hp: 90, maxHp: 90, type: 'bulwark', facing: Math.PI, hitCd: 0, attackCd: 1.8, flash: 0, detectRange: 270, alerted: false },
      { x: -860, y: 80, r: 18, hp: 95, maxHp: 95, type: 'bulwark', facing: 0, hitCd: 0, attackCd: 1.6, flash: 0, detectRange: 280, alerted: false },
      { x: -930, y: 10, r: 15, hp: 55, maxHp: 55, type: 'raider', facing: 0, hitCd: 0, attackCd: 1.4, flash: 0, detectRange: 250, alerted: false },
      { x: -930, y: 150, r: 15, hp: 55, maxHp: 55, type: 'raider', facing: 0, hitCd: 0, attackCd: 1.4, flash: 0, detectRange: 250, alerted: false },
      { x: 860, y: 80, r: 18, hp: 95, maxHp: 95, type: 'bulwark', facing: Math.PI, hitCd: 0, attackCd: 1.6, flash: 0, detectRange: 280, alerted: false },
      { x: 920, y: 10, r: 18, hp: 95, maxHp: 95, type: 'bulwark', facing: Math.PI, hitCd: 0, attackCd: 1.7, flash: 0, detectRange: 280, alerted: false },
      { x: 840, y: 165, r: 15, hp: 55, maxHp: 55, type: 'raider', facing: Math.PI, hitCd: 0, attackCd: 1.3, flash: 0, detectRange: 250, alerted: false },
      { x: -90, y: -440, r: 18, hp: 95, maxHp: 95, type: 'bulwark', facing: Math.PI / 2, hitCd: 0, attackCd: 1.6, flash: 0, detectRange: 270, alerted: false },
      { x: 90, y: -440, r: 15, hp: 60, maxHp: 60, type: 'raider', facing: Math.PI / 2, hitCd: 0, attackCd: 1.4, flash: 0, detectRange: 255, alerted: false },
      { x: 0, y: -820, r: 28, hp: 280, maxHp: 280, type: 'golem', facing: Math.PI / 2, hitCd: 0, attackCd: 1.4, flash: 0, detectRange: 380, alerted: false },
      { x: -140, y: -760, r: 18, hp: 100, maxHp: 100, type: 'bulwark', facing: Math.PI / 2, hitCd: 0, attackCd: 1.6, flash: 0, detectRange: 290, alerted: false },
      { x: 140, y: -760, r: 18, hp: 100, maxHp: 100, type: 'bulwark', facing: Math.PI / 2, hitCd: 0, attackCd: 1.6, flash: 0, detectRange: 290, alerted: false },
    ];

    // Place solid forest trees strictly clear of cobblestone roads, walls, outposts, barrels & spawn
    const trees: Array<{ x: number; y: number; r: number; trunkR: number }> = [];
    for (let i = 0; i < 64; i++) {
      const a = i * 2.39996;
      const d = 290 + ((i * 29) % 940);
      const tx = Math.cos(a) * d;
      const ty = Math.sin(a) * d;
      const r = 24 + (i % 4) * 6;
      const trunkR = Math.round(r * 0.54);

      // Keep roads clear
      if (Math.abs(tx) < 115 && ty > -820 && ty < 390) continue;
      if (Math.abs(ty - 80) < 110 && Math.abs(tx) < 920) continue;
      // Keep outposts clear
      if (outposts.some((op) => Math.hypot(tx - op.x, ty - op.y) < op.radius + r + 26)) continue;
      // Keep walls clear
      if (walls.some((w) => tx + r > w.x - 16 && tx - r < w.x + w.w + 16 && ty + r > w.y - 16 && ty - r < w.y + w.h + 16)) continue;
      // Keep barrels & enemies clear
      if (barrels.some((br) => Math.hypot(tx - br.x, ty - br.y) < r + br.r + 18)) continue;
      if (enemies.some((en) => Math.hypot(tx - en.x, ty - en.y) < r + en.r + 22)) continue;

      trees.push({ x: tx, y: ty, r, trunkR });
    }

    this.world = { walls, outposts, barrels, enemies, trees };
    this.treeTrunks = trees.map((tr) => ({ x: tr.x, y: tr.y, r: tr.trunkR }));
    this.player = {
      x: 0,
      y: 260,
      r: 16,
      vx: 0,
      vy: 0,
      aimX: 0,
      aimY: -1,
      hp: 100,
      maxHp: 100,
      dashCd: 0,
      dashTime: 0,
      invuln: 0,
      traps: 2,
      upgrades: { lightning: false, explosive: false },
    };
    this.bolt = { state: 'LOADED', x: 0, y: 260, vx: 0, vy: 0, angle: -Math.PI / 2, pinnedTime: 0 };
    this.placedTraps = [];
    this.enemyProjectiles = [];
    this.fx.clear();
    this.over = false;
    this.elapsed = 0;
    this.camera.snapTo(0, 200);
    this.syncHud();
  }

  private showModal(result?: { won: boolean }): void {
    const modal = this.gctx.hudRoot.querySelector<HTMLElement>('#cs-modal');
    if (!modal) return;
    const title = result
      ? result.won
        ? 'The Bastion Is Liberated!'
        : 'Fallen In The Valley'
      : 'Chrono-Siege: The Last Bastion';
    const color = result ? (result.won ? '#34d399' : '#fb7185') : '#34d399';
    const sub = result
      ? result.won
        ? `All 3 Outposts freed and the Siege Golem vanquished in <strong>${this.elapsed.toFixed(1)}s</strong>!`
        : 'Tip: Shoot past shielded Bulwark Knights, roll behind them with <strong>Space</strong>, and yank your bolt into their unguarded backs!'
      : 'Guide <strong>Kaelen</strong> with a single enchanted <strong>Tether-Crossbow</strong>. Fire your bolt into stone walls or foes, then <strong>yank it back</strong> to slice enemy lines from behind!';

    modal.innerHTML = `
      <div class="game-modal-card" style="border-color:rgba(52,211,153,0.45);">
        <h2 class="game-modal-title" style="color:${color};">${title}</h2>
        <p class="game-modal-sub">${sub}</p>
        <div class="modal-grid">
          <div class="modal-grid-item"><strong style="color:#34d399;">🏹 One-Bolt Geometry</strong><br/>Pierces on launch &amp; slices for 1.25x on yank recall!</div>
          <div class="modal-grid-item"><strong style="color:#fbbf24;">🛡️ Outflank Shields</strong><br/>Bulwark Knights block frontal bolts—flank &amp; yank!</div>
          <div class="modal-grid-item"><strong style="color:#f97316;">🛢️ Alchemical Barrels</strong><br/>Detonate entire siege squads with your tether path.</div>
          <div class="modal-grid-item"><strong style="color:#38bdf8;">🏰 Outpost Blueprints</strong><br/>Unlock Lightning Tether &amp; Detonator Shockwaves.</div>
        </div>
        <div class="modal-btn-row">
          <button class="btn btn-primary" id="cs-go-btn">${result ? 'Play New Siege' : 'Enter the Siege Valley'}</button>
          <button class="btn btn-glass" id="cs-exit-btn">← Menu</button>
        </div>
      </div>
    `;
    modal.style.display = 'flex';
    modal.querySelector('#cs-go-btn')?.addEventListener('click', () => {
      modal.style.display = 'none';
      this.restart();
    });
    modal.querySelector('#cs-exit-btn')?.addEventListener('click', () => this.gctx.onExitToMenu());
  }

  private fireBolt(): void {
    if (this.bolt.state !== 'LOADED') return;
    const p = this.player;
    this.bolt.state = 'FLYING';
    this.bolt.x = p.x + p.aimX * 22;
    this.bolt.y = p.y + p.aimY * 22;
    this.bolt.vx = p.aimX * 1120;
    this.bolt.vy = p.aimY * 1120;
    this.bolt.angle = Math.atan2(p.aimY, p.aimX);
    for (const e of this.world.enemies) e.hitCd = 0;
    this.camera.addShake(5);
    this.fx.spawnBurst(this.bolt.x, this.bolt.y, '#34d399', 10, 160);
    this.syncHud();
  }

  private recallBolt(): void {
    if (this.bolt.state !== 'FLYING' && this.bolt.state !== 'PINNED') return;
    if (this.player.upgrades.explosive && this.bolt.state === 'PINNED') {
      this.triggerShockwave(this.bolt.x, this.bolt.y, 118, 45, '#fbbf24');
    }
    this.bolt.state = 'RECALLING';
    for (const e of this.world.enemies) e.hitCd = 0;
    this.fx.spawnBurst(this.bolt.x, this.bolt.y, '#fbbf24', 12, 180);
    this.syncHud();
  }

  private placeSpikeTrap(): void {
    if (this.player.traps <= 0) {
      this.fx.spawnText(this.player.x, this.player.y - 28, 'SLAY FOES TO CRAFT TRAPS', '#94a3b8');
      return;
    }
    this.player.traps--;
    this.placedTraps.push({ x: this.player.x, y: this.player.y, r: 22, armed: 0.35 });
    this.fx.spawnText(this.player.x, this.player.y - 26, 'SPIKE TRAP SET!', '#34d399');
    this.syncHud();
  }

  private triggerDash(): void {
    if (this.player.dashCd > 0) return;
    const mv = this.input.getMoveVector(this.binds.moveUp, this.binds.moveDown, this.binds.moveLeft, this.binds.moveRight);
    const len = Math.hypot(mv.x, mv.y);
    const dx = len > 0.05 ? mv.x / len : this.player.aimX;
    const dy = len > 0.05 ? mv.y / len : this.player.aimY;

    this.player.vx = dx * 760;
    this.player.vy = dy * 760;
    this.player.dashTime = 0.16;
    this.player.invuln = 0.28;
    this.player.dashCd = 1.1;
    this.fx.spawnBurst(this.player.x, this.player.y, '#6ee7b7', 12, 170);
  }

  private syncHud(): void {
    const pill = this.gctx.hudRoot.querySelector<HTMLElement>('#cs-bolt-pill');
    if (pill) {
      if (this.bolt.state === 'LOADED') {
        pill.textContent = '🏹 TETHER-BOLT LOADED';
        pill.style.borderColor = '#34d399';
        pill.style.color = '#a7f3d0';
      } else if (this.bolt.state === 'PINNED') {
        pill.textContent = '⚡ PINNED — CLICK / E TO YANK!';
        pill.style.borderColor = '#fbbf24';
        pill.style.color = '#fde68a';
      } else {
        pill.textContent = '🌪️ BOLT IN FLIGHT...';
        pill.style.borderColor = '#fbbf24';
        pill.style.color = '#fde68a';
      }
    }

    for (let i = 0; i < 3; i++) {
      const el = this.gctx.hudRoot.querySelector<HTMLElement>(`#cs-op-${i}`);
      const lib = this.world.outposts[i].liberated;
      if (el) {
        el.style.background = lib ? '#10b981' : 'rgba(30,41,59,0.75)';
        el.style.color = lib ? '#051f15' : '#94a3b8';
        el.style.borderColor = lib ? '#d1fae5' : 'rgba(148,163,184,0.22)';
      }
    }

    const uLight = this.gctx.hudRoot.querySelector<HTMLElement>('#cs-upg-light');
    const uExp = this.gctx.hudRoot.querySelector<HTMLElement>('#cs-upg-exp');
    const traps = this.gctx.hudRoot.querySelector<HTMLElement>('#cs-traps');
    if (uLight) {
      uLight.textContent = this.player.upgrades.lightning ? '⚡ LIGHTNING TETHER (ACTIVE)' : '⚡ LIGHTNING (West Watch)';
      uLight.style.color = this.player.upgrades.lightning ? '#38bdf8' : '#64748b';
    }
    if (uExp) {
      uExp.textContent = this.player.upgrades.explosive ? '💥 DETONATOR YANK (ACTIVE)' : '💥 DETONATOR (East Mill)';
      uExp.style.color = this.player.upgrades.explosive ? '#fbbf24' : '#64748b';
    }
    if (traps) traps.textContent = String(this.player.traps);
  }

  private step(dt: number): void {
    if (!this.started || this.over) return;
    this.elapsed += dt;

    const p = this.player;
    const b = this.bolt;
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.dashTime = Math.max(0, p.dashTime - dt);
    p.invuln = Math.max(0, p.invuln - dt);

    const mv = this.input.getMoveVector(this.binds.moveUp, this.binds.moveDown, this.binds.moveLeft, this.binds.moveRight);
    if (p.dashTime <= 0) {
      p.vx += (mv.x * 285 - p.vx) * Math.min(1, dt * 15);
      p.vy += (mv.y * 285 - p.vy) * Math.min(1, dt * 15);
    } else {
      this.fx.spawnBurst(p.x, p.y, '#10b981', 1, 35);
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    resolveCircleRects(p, this.world.walls);
    resolveCircleObstacles(p, this.treeTrunks);
    resolveCircleObstacles(p, this.world.barrels);
    resolveCircleRects(p, this.world.walls);

    if (this.input.touch.aiming) {
      p.aimX = this.input.touch.aimX;
      p.aimY = this.input.touch.aimY;
    } else if (this.input.mouse.active) {
      const wm = this.camera.screenToWorld(this.input.mouse.x, this.input.mouse.y, this.viewW, this.viewH);
      const len = Math.hypot(wm.x - p.x, wm.y - p.y);
      if (len > 1) {
        p.aimX = (wm.x - p.x) / len;
        p.aimY = (wm.y - p.y) / len;
      }
    }

    this.camera.follow(p.x, p.y, p.aimX, p.aimY, 62, dt, 8.0);

    // Tether-Bolt State Machine
    if (b.state === 'LOADED') {
      b.x = p.x + p.aimX * 20;
      b.y = p.y + p.aimY * 20;
      b.angle = Math.atan2(p.aimY, p.aimX);
    } else if (b.state === 'FLYING') {
      const px = b.x;
      const py = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      let hitObstacle = false;
      for (const w of this.world.walls) {
        if (segmentIntersectsRect(px, py, b.x, b.y, w)) {
          hitObstacle = true;
          break;
        }
      }
      if (!hitObstacle) {
        for (const tr of this.world.trees) {
          if (distToSegment(tr.x, tr.y, px, py, b.x, b.y) < tr.trunkR + 4) {
            hitObstacle = true;
            break;
          }
        }
      }
      if (hitObstacle || Math.hypot(b.x - p.x, b.y - p.y) > 780) {
        b.state = 'PINNED';
        b.pinnedTime = 0;
        this.fx.spawnBurst(b.x, b.y, '#fbbf24', 10, 140);
        this.syncHud();
      } else {
        this.checkBoltLineHits(px, py, b.x, b.y, 45, false);
      }
    } else if (b.state === 'PINNED') {
      b.pinnedTime += dt;
      if (Math.hypot(p.x - b.x, p.y - b.y) < 34 && b.pinnedTime > 0.2) {
        b.state = 'LOADED';
        this.fx.spawnText(p.x, p.y - 26, 'BOLT RETRIEVED', '#34d399');
        this.syncHud();
      }
    } else if (b.state === 'RECALLING') {
      const px = b.x;
      const py = b.y;
      const dx = p.x - b.x;
      const dy = p.y - b.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 32) {
        b.state = 'LOADED';
        this.fx.spawnBurst(p.x, p.y, '#34d399', 8, 120);
        this.syncHud();
      } else {
        b.angle = Math.atan2(dy, dx);
        b.x += (dx / dist) * 1340 * dt;
        b.y += (dy / dist) * 1340 * dt;
        this.checkBoltLineHits(px, py, b.x, b.y, 55, true);

        if (p.upgrades.lightning && Math.random() < 0.45) {
          for (let i = this.world.enemies.length - 1; i >= 0; i--) {
            const e = this.world.enemies[i];
            if (e.hitCd <= 0 && Math.hypot(e.x - b.x, e.y - b.y) < 98) {
              this.damageEnemy(e, i, 24, true, '#38bdf8');
              e.hitCd = 0.25;
            }
          }
        }
      }
    }

    // Traps
    for (let i = this.placedTraps.length - 1; i >= 0; i--) {
      const tr = this.placedTraps[i];
      tr.armed = Math.max(0, tr.armed - dt);
      if (tr.armed <= 0) {
        for (let j = this.world.enemies.length - 1; j >= 0; j--) {
          const e = this.world.enemies[j];
          if (Math.hypot(e.x - tr.x, e.y - tr.y) < e.r + tr.r) {
            this.damageEnemy(e, j, 75, true, '#34d399');
            this.fx.spawnRing(tr.x, tr.y, 55, '#34d399', 0.3, 4);
            this.fx.spawnBurst(tr.x, tr.y, '#34d399', 18, 200);
            this.placedTraps.splice(i, 1);
            break;
          }
        }
      }
    }

    // Enemies (Squared-distance sleep culling + visible range aggro gating!)
    for (let i = this.world.enemies.length - 1; i >= 0; i--) {
      const e = this.world.enemies[i];
      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const distSq = dx * dx + dy * dy;
      const sleepR = e.detectRange * 1.45;
      if (!e.alerted && distSq > sleepR * sleepR) {
        continue;
      }

      e.hitCd = Math.max(0, e.hitCd - dt);
      e.flash = Math.max(0, e.flash - dt);

      const dist = Math.sqrt(distSq);

      if (dist <= e.detectRange && !e.alerted) {
        e.alerted = true;
        this.fx.spawnText(e.x, e.y - e.r - 22, '!', '#fde047', 1.15);
      } else if (e.alerted && dist > e.detectRange * 1.3) {
        e.alerted = false;
      }

      if (e.alerted) {
        const targetA = Math.atan2(dy, dx);
        const turnRate = e.type === 'bulwark' ? 1.65 : 4.5;
        e.facing = rotateTowards(e.facing, targetA, turnRate * dt);

        const spd = e.type === 'golem' ? 75 : e.type === 'bulwark' ? 92 : 155;
        const stopD = e.type === 'golem' ? 150 : 38;
        if (dist > stopD) {
          e.x += Math.cos(e.facing) * spd * dt;
          e.y += Math.sin(e.facing) * spd * dt;
        }
        resolveCircleRects(e, this.world.walls);
        resolveCircleObstacles(e, this.treeTrunks);
        resolveCircleObstacles(e, this.world.barrels);
        resolveCircleRects(e, this.world.walls);

        if (dist < p.r + e.r && p.invuln <= 0 && p.dashTime <= 0) {
          this.damagePlayer(e.type === 'golem' ? 20 : 14);
        }

        if (e.type === 'golem') {
          e.attackCd -= dt;
          if (e.attackCd <= 0 && dist <= e.detectRange * 1.15) {
            e.attackCd = 1.85;
            for (let k = -1; k <= 1; k++) {
              const a = e.facing + k * 0.28;
              this.enemyProjectiles.push({
                x: e.x,
                y: e.y,
                vx: Math.cos(a) * 290,
                vy: Math.sin(a) * 290,
                r: 8,
                dmg: 15,
                life: 2.3,
              });
            }
          }
        }
      }
    }

    // Enemy Projectiles
    for (let i = this.enemyProjectiles.length - 1; i >= 0; i--) {
      const ep = this.enemyProjectiles[i];
      const prevX = ep.x;
      const prevY = ep.y;
      ep.life -= dt;
      ep.x += ep.vx * dt;
      ep.y += ep.vy * dt;
      let dead = ep.life <= 0;
      for (const w of this.world.walls) {
        if (segmentIntersectsRect(prevX, prevY, ep.x, ep.y, w)) {
          dead = true;
          break;
        }
      }
      if (!dead) {
        for (const tr of this.world.trees) {
          if (Math.hypot(ep.x - tr.x, ep.y - tr.y) < tr.trunkR + ep.r) {
            dead = true;
            break;
          }
        }
      }
      if (!dead && Math.hypot(p.x - ep.x, p.y - ep.y) < p.r + ep.r) {
        if (p.invuln <= 0 && p.dashTime <= 0) this.damagePlayer(ep.dmg);
        dead = true;
      }
      if (dead) this.enemyProjectiles.splice(i, 1);
    }

    // Outpost Liberation
    for (const op of this.world.outposts) {
      if (op.liberated) continue;
      const defenders = this.world.enemies.some((e) => Math.hypot(e.x - op.x, e.y - op.y) < op.radius + 45);
      if (!defenders) {
        op.liberated = true;
        p.hp = p.maxHp;
        p.traps = Math.min(5, p.traps + 2);
        this.camera.addShake(14);
        this.fx.spawnRing(op.x, op.y, 170, '#34d399', 0.5, 5);
        this.fx.spawnBurst(op.x, op.y, '#34d399', 36, 290);

        if (op.reward === 'lightning') {
          p.upgrades.lightning = true;
          this.fx.spawnText(op.x, op.y - 32, 'WEST WATCH FREED! +LIGHTNING TETHER', '#38bdf8', 1.15);
        } else if (op.reward === 'explosive') {
          p.upgrades.explosive = true;
          this.fx.spawnText(op.x, op.y - 32, 'EAST MILL FREED! +DETONATOR YANK', '#fbbf24', 1.15);
        } else {
          this.syncHud();
          this.endRun(true);
          return;
        }
        this.syncHud();
      }
    }

    this.fx.update(dt);
    if (this.hudEls.hp) this.hudEls.hp.style.width = `${Math.max(0, (p.hp / p.maxHp) * 100)}%`;
    if (this.hudEls.dash) this.hudEls.dash.style.width = `${Math.max(0, (1 - p.dashCd / 1.1) * 100)}%`;
  }

  private checkBoltLineHits(x1: number, y1: number, x2: number, y2: number, baseDmg: number, isRecall: boolean): void {
    for (let i = this.world.barrels.length - 1; i >= 0; i--) {
      const br = this.world.barrels[i];
      if (distToSegment(br.x, br.y, x1, y1, x2, y2) < 24) {
        this.world.barrels.splice(i, 1);
        this.triggerShockwave(br.x, br.y, 148, 95, '#f97316');
      }
    }

    for (let i = this.world.enemies.length - 1; i >= 0; i--) {
      const e = this.world.enemies[i];
      if (e.hitCd > 0) continue;
      if (distToSegment(e.x, e.y, x1, y1, x2, y2) < e.r + 10) {
        e.hitCd = 0.25;

        let blocked = false;
        if (e.type === 'bulwark') {
          const boltAngle = Math.atan2(y2 - y1, x2 - x1);
          if (angleDiff(boltAngle + Math.PI, e.facing) < 1.05) blocked = true;
        }

        if (blocked) {
          this.fx.spawnText(e.x, e.y - 26, 'SHIELD BLOCK! FLANK & YANK', '#94a3b8');
          this.fx.spawnBurst(e.x, e.y, '#e2e8f0', 8, 130);
          if (!isRecall) {
            this.bolt.state = 'PINNED';
            this.bolt.pinnedTime = 0;
            this.syncHud();
          }
        } else {
          const dmg = isRecall ? Math.round(baseDmg * 1.25) : baseDmg;
          this.damageEnemy(e, i, dmg, isRecall, isRecall ? '#fbbf24' : '#34d399');
        }
      }
    }
  }

  private triggerShockwave(cx: number, cy: number, radius: number, dmg: number, color: string): void {
    this.camera.addShake(15);
    this.fx.spawnRing(cx, cy, radius, color, 0.38, 6);
    this.fx.spawnBurst(cx, cy, color, 30, 280);
    this.fx.spawnText(cx, cy - 22, 'DETONATED!', color, 1.2);
    for (let i = this.world.enemies.length - 1; i >= 0; i--) {
      const e = this.world.enemies[i];
      if (Math.hypot(e.x - cx, e.y - cy) <= radius + e.r) {
        this.damageEnemy(e, i, dmg, true, color);
      }
    }
  }

  private damageEnemy(e: SiegeEnemy, idx: number, dmg: number, isBackstab: boolean, color: string): void {
    e.hp -= dmg;
    e.flash = 0.12;
    e.alerted = true;
    this.fx.spawnText(e.x, e.y - 24, isBackstab ? `${dmg}!` : `${dmg}`, color, isBackstab ? 1.15 : 1);
    this.fx.spawnBurst(e.x, e.y, color, 9, 150);
    if (e.hp <= 0) {
      this.world.enemies.splice(idx, 1);
      this.camera.addShake(e.type === 'golem' ? 14 : 7);
      this.fx.spawnBurst(e.x, e.y, '#ef4444', 20, 220);
      if (Math.random() < 0.55) {
        this.player.traps = Math.min(5, this.player.traps + 1);
        this.syncHud();
      }
    }
  }

  private damagePlayer(dmg: number): void {
    this.player.hp = Math.max(0, this.player.hp - dmg);
    this.player.invuln = 0.75;
    this.camera.addShake(11);
    this.fx.spawnBurst(this.player.x, this.player.y, '#ef4444', 14, 180);
    if (this.player.hp <= 0) this.endRun(false);
  }

  private endRun(won: boolean): void {
    this.over = true;
    this.loop.setPaused(true);
    this.gctx.recordRunResult(won, won ? `${this.elapsed.toFixed(1)}s` : undefined, this.elapsed, true);
    this.showModal({ won });
  }

  private render(nowSec: number): void {
    const ctx = this.gctx.ctx;
    drawValleyScreenBackdrop(ctx, this.viewW, this.viewH);

    ctx.save();
    this.camera.applyTransform(ctx, this.viewW, this.viewH);

    const bounds = this.camera.getVisibleBounds(this.viewW, this.viewH, 160);

    // 1. Cobblestone Valley Roads
    ctx.strokeStyle = '#1d2b22';
    ctx.lineWidth = 82;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-870, 80);
    ctx.lineTo(870, 80);
    ctx.moveTo(0, 340);
    ctx.lineTo(0, -770);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 4;
    ctx.setLineDash([18, 22]);
    ctx.beginPath();
    ctx.moveTo(-870, 80);
    ctx.lineTo(870, 80);
    ctx.moveTo(0, 340);
    ctx.lineTo(0, -770);
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Outpost Sanctuaries
    for (const op of this.world.outposts) {
      ctx.save();
      ctx.strokeStyle = op.liberated ? 'rgba(52,211,153,0.58)' : 'rgba(245,158,11,0.38)';
      ctx.fillStyle = op.liberated ? 'rgba(16,185,129,0.09)' : 'rgba(245,158,11,0.05)';
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.arc(op.x, op.y, op.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = '900 14px Cinzel, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = op.liberated ? '#6ee7b7' : '#fde68a';
      ctx.fillText(op.liberated ? `${op.name} — LIBERATED` : `${op.name} OUTPOST`, op.x, op.y - op.radius - 10);
      ctx.restore();
    }

    // 3. Spike Traps
    for (const tr of this.placedTraps) {
      ctx.strokeStyle = tr.armed > 0 ? '#64748b' : '#34d399';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, tr.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(52,211,153,0.22)';
      ctx.fill();
    }

    // 4. Explosive Alchemical Barrels (frustum culled)
    for (const br of this.world.barrels) {
      if (br.x + 20 < bounds.minX || br.x - 20 > bounds.maxX || br.y + 20 < bounds.minY || br.y - 20 > bounds.maxY) {
        continue;
      }
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#fca5a5';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(br.x, br.y, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.font = '900 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('!', br.x, br.y + 4);
    }

    // 5. Stone Bastion Walls with Bevel Depth (frustum culled)
    for (const w of this.world.walls) {
      if (w.x + w.w < bounds.minX || w.x > bounds.maxX || w.y + w.h < bounds.minY || w.y > bounds.maxY) {
        continue;
      }
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(w.x + 3, w.y + 5, w.w, w.h);
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeRect(w.x, w.y, w.w, w.h);
    }

    // 6. Enemies (Pixel-Art Tileset, frustum culled)
    for (const e of this.world.enemies) {
      const pad = e.detectRange + 40;
      if (e.x + pad < bounds.minX || e.x - pad > bounds.maxX || e.y + pad < bounds.minY || e.y - pad > bounds.maxY) {
        continue;
      }
      drawSiegeEnemy(ctx, e, nowSec);
    }

    // 7. Hero: Kaelen
    drawKaelen(
      ctx,
      this.player.x,
      this.player.y,
      this.player.aimX,
      this.player.aimY,
      this.bolt.state === 'LOADED',
      nowSec,
      {
        invuln: this.player.invuln,
        rolling: this.player.dashTime > 0,
        moveSpeed: Math.hypot(this.player.vx, this.player.vy),
      }
    );

    // 8. Glowing Tether Filament & Bolt
    const b = this.bolt;
    if (b.state !== 'LOADED') {
      ctx.save();
      ctx.strokeStyle = b.state === 'RECALLING' ? '#fbbf24' : 'rgba(52,211,153,0.6)';
      ctx.lineWidth = b.state === 'RECALLING' ? 3.5 : 2;
      ctx.setLineDash(b.state === 'RECALLING' ? [] : [8, 6]);
      ctx.beginPath();
      ctx.moveTo(this.player.x, this.player.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }

    // Bolt with fast zero-blur halo
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);
    ctx.fillStyle = b.state === 'RECALLING' ? 'rgba(245,158,11,0.32)' : 'rgba(16,185,129,0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = b.state === 'RECALLING' ? '#fbbf24' : '#6ee7b7';
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-10, -7);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-10, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 9. Enemy Boulders & Swaying Pine Canopies (zero-blur glow)
    for (const ep of this.enemyProjectiles) {
      ctx.fillStyle = 'rgba(234, 88, 12, 0.3)';
      ctx.beginPath();
      ctx.arc(ep.x, ep.y, ep.r * 1.75, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(ep.x, ep.y, ep.r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const tr of this.world.trees) {
      if (tr.x + tr.r < bounds.minX || tr.x - tr.r > bounds.maxX || tr.y + tr.r < bounds.minY || tr.y - tr.r > bounds.maxY) {
        continue;
      }
      const sway = Math.sin(nowSec * 1.4 + tr.x * 0.01) * 1.6;
      // Solid tree trunk hitbox base
      ctx.fillStyle = '#3b2415';
      ctx.strokeStyle = '#5c3a21';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, tr.trunkR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Pine canopy overhead
      ctx.fillStyle = 'rgba(15, 44, 27, 0.84)';
      ctx.beginPath();
      ctx.arc(tr.x + sway, tr.y - 3, tr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(26, 72, 44, 0.62)';
      ctx.beginPath();
      ctx.arc(tr.x + sway - 3, tr.y - 6, tr.r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }

    this.fx.render(ctx, bounds);
    ctx.restore();

    this.drawValleyRadar();
  }

  private drawValleyRadar(): void {
    const mini = this.hudEls.miniCanvas;
    const mctx = this.hudEls.miniCtx;
    if (!mini || !mctx) return;

    const w = mini.width;
    const h = mini.height;
    const rx = w / 2;
    const ry = h / 2;
    const rr = w / 2 - 4;
    mctx.clearRect(0, 0, w, h);

    const scale = rr / 1350;
    for (const op of this.world.outposts) {
      const dx = (op.x - this.player.x) * scale;
      const dy = (op.y - this.player.y) * scale;
      if (Math.hypot(dx, dy) > rr - 5) continue;
      mctx.fillStyle = op.liberated ? '#10b981' : '#fbbf24';
      mctx.beginPath();
      mctx.arc(rx + dx, ry + dy, 4.5, 0, Math.PI * 2);
      mctx.fill();
    }
    mctx.fillStyle = '#ffffff';
    mctx.beginPath();
    mctx.arc(rx, ry, 3, 0, Math.PI * 2);
    mctx.fill();
  }

  public start(): void {
    this.loop.start();
    if (!this.started) this.loop.setPaused(true);
  }

  public restart(): void {
    this.initRun();
    this.started = true;
    const modal = this.gctx.hudRoot.querySelector<HTMLElement>('#cs-modal');
    if (modal) modal.style.display = 'none';
    this.loop.setPaused(false);
  }

  public setPaused(paused: boolean): void {
    this.loop.setPaused(paused);
  }

  public isPaused(): boolean {
    return this.loop.isPaused();
  }

  public refreshSettings(): void {
    this.syncControlsLegend();
    applyTouchLayoutToRoot(this.gctx.touchRoot, 'chrono-siege', this.gctx.hudRoot);
    if (this.loop.isPaused()) this.loop.renderOnce();
  }

  public resize(viewW: number, viewH: number): void {
    this.viewW = viewW;
    this.viewH = viewH;
    if (this.loop.isPaused()) this.loop.renderOnce();
  }

  public destroy(): void {
    this.loop.stop();
    this.input.destroy();
    this.gctx.hudRoot.innerHTML = '';
    this.gctx.touchRoot.innerHTML = '';
  }
}
