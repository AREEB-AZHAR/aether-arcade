import { drawCitadelBackdrop, type ClockGear } from '../../engine/BackgroundRenderer';
import { Camera } from '../../engine/Camera';
import {
  ComboTracker,
  drawPixelUrn,
  GhostTrail,
  MagneticOrbPool,
  ScreenPulse,
  triggerHaptic,
  type PickupKind,
} from '../../engine/CombatJuice';
import {
  drawTargetLockReticle,
  findNearestTarget,
  isEnemyEngageable,
  resolveAimAssist,
  snap8Direction,
  type AimCandidate,
  type VisibleBounds,
} from '../../engine/CombatUtils';
import { GameLoop } from '../../engine/GameLoop';
import { HERO_FRAMES } from '../../engine/HeroTileset';
import {
  createMoveControlMarkup,
  InputManager,
  setButtonCooldownVisual,
} from '../../engine/InputManager';
import { ParticleSystem } from '../../engine/ParticleSystem';
import { performanceProfile } from '../../engine/PerformanceProfile';
import { hasLineOfSight, movePlatformerBody, segmentIntersectsRect } from '../../engine/Physics';
import { isMobilePlatform } from '../../engine/Platform';
import { drawCitadelEnemy, drawSeraphina } from '../../engine/SpriteRenderer';
import { StaticChunkCache } from '../../engine/StaticChunkCache';
import type { GameContext, GameMetadata, IGameInstance, Platform, Rect } from '../../engine/types';
import { CITADEL_TILES, worldArt } from '../../engine/WorldArt';
import { formatDurationMs } from '../../firebase/LeaderboardService';
import {
  applyTouchLayoutToRoot,
  formatKeyLabel,
  settingsStore,
  type MobileControlStyle,
} from '../../storage/SettingsStore';
import { runVictorySequence } from '../../ui/VictoryOverlay';

interface Room {
  x: number;
  y: number;
  w: number;
  h: number;
  bg: string;
  tint: string;
  border: string;
  name: string;
  decor: 'nave' | 'foundry' | 'belfry' | 'crypt' | 'observatory';
}

interface SealItem {
  id: 'dash' | 'wall' | 'phase' | 'kronos';
  name: string;
  x: number;
  y: number;
  color: string;
}

interface CitadelEnemy {
  x: number;
  y: number;
  vx: number;
  kbX: number;
  patrolSpeed: number;
  chaseSpeed: number;
  facing: number;
  minX: number;
  maxX: number;
  hp: number;
  maxHp: number;
  type: 'sentinel' | 'automaton';
  hitFlash: number;
  detectRange: number;
  attackRange: number;
  aiState: 'PATROL' | 'CHASE' | 'WINDUP' | 'ATTACK' | 'COOLDOWN';
  stateTimer: number;
  alerted: boolean;
  loseSightTimer: number;
  dealtHit: boolean;
  cachedSeesPlayer: boolean;
}

interface EnemyOrb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  dmg: number;
  life: number;
  friendly?: boolean;
}

interface AetherUrn {
  x: number;
  y: number;
  hp: number;
  hitFlash: number;
}

interface Bullet {
  x: number;
  y: number;
  startX: number;
  startY: number;
  vx: number;
  vy: number;
  life: number;
}

const MAX_BULLET_RANGE = 440;
const BASE_DASH_SPEED = 615;
const BASE_DASH_DURATION = 0.14;
const BASE_DASH_CD = 1.05;
const UPGRADED_DASH_SPEED = 760;
const UPGRADED_DASH_DURATION = 0.19;
const UPGRADED_DASH_CD = 0.55;
const RAPIER_CD = 0.34;
const AIM_ASSIST_CONE_RAD = (22 * Math.PI) / 180;

export const AETHER_CLOCK_META: GameMetadata = {
  id: 'aether-clock',
  pageUrl: './aether-clock.html',
  loadingImage: './assets/loading-aether-clock.png',
  loadingTip:
    'Tip: Use your 8-Way Quick-Dash from the start (hold Up + Dash to soar straight up!), fire your Flintlock downward for recoil-jumps, and Rapier-parry enemy magma orbs for massive counter-crits.',
  title: 'Aether-Clock Citadel',
  subtitle: '120-Second Time-Loop Metroidvania',
  genre: 'Metroidvania',
  heroName: 'Seraphina',
  heroRole: 'Chrono-Dragoon',
  accentColor: '#fbbf24',
  secondaryColor: '#c084fc',
  description:
    'Explore a collapsing clockwork cathedral in 120 seconds. Master instant 8-way dashes, flintlock recoil-jumps, and rapier parries to unlock permanent traversal Seals across loops.',
  highlights: ['Instant 8-Way Dash', 'Rapier Orb Parry', '5 Interconnected Wings'],
  controls: [
    { keys: 'A D / Left-Right', action: 'Run & steer aerial momentum' },
    { keys: 'W / Space / S', action: 'Variable Jump & Drop through Brass Grates' },
    { keys: 'Left Click / Right Click', action: 'Flintlock Recoil-Shot & Rapier Parry/Siphon' },
    { keys: 'Shift / R', action: '8-Way Quick-Dash / Phase-Shift & Manual Rewind' },
  ],
};

export class AetherClockGame implements IGameInstance {
  private gctx: GameContext;
  private loop: GameLoop;
  private camera = new Camera(720);
  private input: InputManager;
  private fx = new ParticleSystem();
  private ghosts = new GhostTrail();
  private orbs = new MagneticOrbPool();
  private combo = new ComboTracker();
  private screenPulse = new ScreenPulse();
  private viewW = window.innerWidth;
  private viewH = window.innerHeight;

  private progression = {
    loopCount: 1,
    seals: { dash: false, wall: false, phase: false, kronos: false },
  };

  private world!: {
    platforms: Platform[];
    rooms: Room[];
    seals: SealItem[];
    enemies: CitadelEnemy[];
    urns: AetherUrn[];
    signposts: Array<{ x: number; y: number; text: string; color: string }>;
  };

  private gears: ClockGear[] = [];
  private bullets: Bullet[] = [];
  private enemyOrbs: EnemyOrb[] = [];
  private solidWalls: Rect[] = [];
  private timeLeft = 120;
  private totalRunElapsed = 0;
  private over = false;
  private started = false;
  private victorySlowMo = false;
  private victoryCleanup: (() => void) | null = null;
  private gateWarnCd = 0;
  private simTick = 0;
  private touchMounted = false;
  private mountedMoveStyle: MobileControlStyle | null = null;
  private touchCleanups: Array<() => void> = [];
  private touchDashBtn: HTMLElement | null = null;
  private touchSlashBtn: HTMLElement | null = null;
  private touchAimWasDragged = false;
  private touchAimHoldTime = 0;
  private touchAimFireCd = 0;
  private touchAimFiredOnHold = false;
  private touchShootHeld = false;
  private lockedTarget: AimCandidate | null = null;
  private aimCandidatePool: AimCandidate[] = Array.from({ length: 12 }, () => ({
    x: 0,
    y: 0,
    priority: 1,
    radius: 26,
  }));
  private aimCandidatesActive: AimCandidate[] = [];
  private tmpEnemyRect: Rect = { x: 0, y: 0, w: 48, h: 56 };
  private tmpUrnRect: Rect = { x: 0, y: 0, w: 26, h: 30 };
  private heroRenderOpts = {
    vx: 0,
    vy: 0,
    onGround: false,
    invuln: 0,
    phaseTimer: 0,
    slashTimer: 0,
    dashTimer: 0,
    attacking: false,
    hitFlash: false,
    scaleX: 1,
    scaleY: 1,
  };
  private smelterHeatGrad: CanvasGradient | null = null;
  private staticChunks = new StaticChunkCache(512, 24);
  private staticAtlasBaked = false;
  private chunkBoundsScratch: VisibleBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private renderBoundsScratch: VisibleBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private chunkTransformScratch = { totalScale: 1, tx: 0, ty: 0 };
  private readonly citadelStaticBounds: VisibleBounds = { minX: -1040, maxX: 1540, minY: -700, maxY: 610 };
  private phaseGates: Platform[] = [];
  private lastMiniPx = -99999;
  private lastMiniPy = -99999;
  private lastHpPct = -1;
  private lastAmmoPct = -1;
  private lastTimerStr = '';
  private lastTimerDanger: boolean | null = null;
  private minimapFrame = 0;
  private minimapDirty = true;
  private binds = settingsStore.getAllKeybinds('aether-clock');
  private lastWingName = '';
  private hudEls: {
    hp: HTMLElement | null;
    ammo: HTMLElement | null;
    timer: HTMLElement | null;
    wing: HTMLElement | null;
    legend: HTMLElement | null;
    miniCanvas: HTMLCanvasElement | null;
    miniCtx: CanvasRenderingContext2D | null;
    miniCard: HTMLElement | null;
  } = { hp: null, ammo: null, timer: null, wing: null, legend: null, miniCanvas: null, miniCtx: null, miniCard: null };

  private player = {
    x: 0,
    y: 70,
    prevX: 0,
    prevY: 70,
    w: 26,
    h: 42,
    vx: 0,
    vy: 0,
    facing: 1,
    aimX: 1,
    aimY: 0,
    dashDirX: 1,
    dashDirY: 0,
    scaleX: 1,
    scaleY: 1,
    hitFlashTimer: 0,
    dashGhostTimer: 0,
    recoilGhostTimer: 0,
    onGround: false,
    onWall: 0,
    coyoteTimer: 0,
    jumpBuffer: 0,
    hp: 100,
    maxHp: 100,
    shells: 3,
    maxShells: 3,
    reloadTimer: 0,
    dashCd: 0,
    dashMaxCd: BASE_DASH_CD,
    dashTimer: 0,
    phaseTimer: 0,
    dropThroughTimer: 0,
    slashTimer: 0,
    slashCd: 0,
    invuln: 0,
  };

  private readonly onCollectOrb = (kind: PickupKind, value: number): void => {
    const p = this.player;
    if (kind === 'hp') {
      p.hp = Math.min(p.maxHp, p.hp + value);
      this.fx.spawnText(p.x, p.y - 36, `+${value} HP`, '#fb7185');
      this.fx.spawnBurst(p.x, p.y, '#fb7185', 6, 120);
      triggerHaptic('light');
    } else if (kind === 'shell') {
      p.shells = Math.min(p.maxShells, p.shells + value);
      this.fx.spawnText(p.x, p.y - 36, `+${value} SHELL`, '#fde047');
      this.fx.spawnBurst(p.x, p.y, '#fbbf24', 6, 120);
      triggerHaptic('light');
    }
  };

  constructor(context: GameContext) {
    this.gctx = context;
    this.input = new InputManager(context.canvas);
    this.loop = new GameLoop(
      (dt) => this.step(dt),
      (nowSec, renderAlpha) => this.render(nowSec, renderAlpha),
      (wallDt) => this.wallTick(wallDt)
    );
    this.mountHud();
    this.setupInputs();
    this.initLoopState();
    this.gctx.setTouchControlsVisible(false);
    this.showModal('INTRO');
  }

  private mountHud(): void {
    this.gctx.hudRoot.innerHTML = `
      <div class="hud-top-row">
        <div class="hud-panel stat-bars" style="border-color:rgba(217,119,6,0.4);">
          <div class="stat-row">
            <span class="stat-label" style="color:#fca5a5;">VITAL</span>
            <div class="stat-track"><div id="ac-hp" class="stat-fill" style="width:100%;background:linear-gradient(90deg,#dc2626,#f97316);"></div></div>
          </div>
          <div class="stat-row">
            <span class="stat-label" style="color:#fde047;">SHELLS</span>
            <div class="stat-track"><div id="ac-ammo" class="stat-fill" style="width:100%;background:linear-gradient(90deg,#f59e0b,#fde047);"></div></div>
          </div>
        </div>

        <div class="hud-panel objective-panel" style="border-color:rgba(245,158,11,0.42);">
          <div id="ac-loop-label" style="font-size:10px;font-weight:800;letter-spacing:0.12em;color:#fbbf24;">TIME LOOP #1 &bull; SEALS PERSIST</div>
          <div id="ac-timer" style="font-family:'Cinzel',serif;font-size:24px;font-weight:900;color:#fef3c7;line-height:1.1;">120.0s</div>
          <div style="display:flex;justify-content:center;gap:5px;margin-top:5px;flex-wrap:wrap;">
            <span id="ac-b-dash" class="mini-tag" style="opacity:0.45;">DASH+</span>
            <span id="ac-b-wall" class="mini-tag" style="opacity:0.45;">WALL-CLING</span>
            <span id="ac-b-phase" class="mini-tag" style="opacity:0.45;">PHASE</span>
            <span id="ac-b-kronos" class="mini-tag" style="opacity:0.45;">APEX</span>
          </div>
        </div>
      </div>

      <div id="ac-wing" style="position:fixed;top:110px;left:50%;transform:translateX(-50%);font-family:'Cinzel',serif;font-size:12px;font-weight:900;letter-spacing:0.14em;color:#fde68a;background:rgba(16,14,28,0.82);border:1px solid rgba(245,158,11,0.34);padding:4px 14px;border-radius:999px;pointer-events:none;white-space:nowrap;">
        GRAND NAVE — CENTRAL SANCTUM
      </div>

      <div class="hud-panel controls-legend" id="ac-legend"></div>

      <div id="ac-minimap-card" data-control-id="minimap" class="hud-panel minimap-draggable" style="padding:6px;border-color:rgba(217,119,6,0.38);">
        <div style="font-size:8.5px;font-weight:800;letter-spacing:0.1em;color:#fbbf24;text-align:center;margin-bottom:3px;">CITADEL MAP</div>
        <canvas id="ac-minimap" width="160" height="98" style="display:block;"></canvas>
      </div>

      <div id="ac-modal" class="game-modal-overlay" style="display:none;"></div>
    `;

    const miniCanvas = this.gctx.hudRoot.querySelector<HTMLCanvasElement>('#ac-minimap');
    const miniCard = this.gctx.hudRoot.querySelector<HTMLElement>('#ac-minimap-card');
    this.hudEls = {
      hp: this.gctx.hudRoot.querySelector<HTMLElement>('#ac-hp'),
      ammo: this.gctx.hudRoot.querySelector<HTMLElement>('#ac-ammo'),
      timer: this.gctx.hudRoot.querySelector<HTMLElement>('#ac-timer'),
      wing: this.gctx.hudRoot.querySelector<HTMLElement>('#ac-wing'),
      legend: this.gctx.hudRoot.querySelector<HTMLElement>('#ac-legend'),
      miniCanvas,
      miniCtx: miniCanvas ? miniCanvas.getContext('2d') : null,
      miniCard,
    };
    this.syncControlsLegend();
    this.syncWingBannerLayout();
    applyTouchLayoutToRoot(this.gctx.touchRoot, 'aether-clock', this.gctx.hudRoot);
    if (isMobilePlatform()) {
      this.ensureTouchControlsMounted();
    }
  }

  private teardownTouchControls(): void {
    for (const fn of this.touchCleanups) fn();
    this.touchCleanups.length = 0;
    this.touchDashBtn = null;
    this.touchSlashBtn = null;
    this.touchMounted = false;
    this.mountedMoveStyle = null;
    this.touchAimWasDragged = false;
    this.touchAimHoldTime = 0;
    this.touchAimFiredOnHold = false;
    this.touchShootHeld = false;
    this.gctx.touchRoot.innerHTML = '';
  }

  public ensureTouchControlsMounted(): void {
    const desiredStyle = settingsStore.getMobileControlStyle();
    if (this.touchMounted && this.mountedMoveStyle === desiredStyle) {
      applyTouchLayoutToRoot(this.gctx.touchRoot, 'aether-clock', this.gctx.hudRoot);
      return;
    }
    if (this.touchMounted) {
      this.teardownTouchControls();
    }
    this.touchMounted = true;
    this.mountedMoveStyle = desiredStyle;
    this.gctx.touchRoot.innerHTML = `
      ${createMoveControlMarkup(desiredStyle, 'ac-t-move', 'moveStick', '8-WAY')}
      <button id="ac-t-shoot" data-control-id="aimStick" class="touch-btn round shoot-btn" aria-label="Shoot Nearest Enemy"><span class="shoot-icon">◎</span><span class="shoot-label">SHOOT</span></button>
      <button id="ac-t-jump" data-control-id="jump" class="touch-btn round" style="background:linear-gradient(135deg,#059669,#10b981);border-color:#a7f3d0;">JUMP</button>
      <button id="ac-t-dash" data-control-id="dash" class="touch-btn round" style="background:linear-gradient(135deg,#0284c7,#38bdf8);border-color:#bae6fd;">DASH</button>
      <button id="ac-t-slash" data-control-id="slash" class="touch-btn round" style="border-color:#fef08a;">RAPIER</button>
    `;
    const moveControl = this.gctx.touchRoot.querySelector<HTMLElement>('#ac-t-move');
    const shootBtn = this.gctx.touchRoot.querySelector<HTMLElement>('#ac-t-shoot');
    const jump = this.gctx.touchRoot.querySelector<HTMLElement>('#ac-t-jump');
    const dash = this.gctx.touchRoot.querySelector<HTMLElement>('#ac-t-dash');
    const slash = this.gctx.touchRoot.querySelector<HTMLElement>('#ac-t-slash');
    this.touchDashBtn = dash;
    this.touchSlashBtn = slash;

    if (moveControl) {
      this.touchCleanups.push(
        desiredStyle === 'dpad'
          ? this.input.bindDirectionalPad(moveControl)
          : this.input.bindVirtualStick(moveControl, 'move')
      );
    }
    if (shootBtn) {
      this.touchCleanups.push(
        this.input.bindShootButton(shootBtn, {
          onPress: () => {
            if (!this.started || this.over || this.loop.isPaused()) return;
            this.touchShootHeld = true;
            this.touchAimWasDragged = false;
            this.touchAimHoldTime = 0;
            this.touchAimFireCd = 0.34;
            this.touchAimFiredOnHold = true;
            this.aimAtNearestEnemy();
            this.fireFlintlock();
          },
          onDragStart: () => {
            this.touchAimWasDragged = true;
          },
          onRelease: () => {
            this.touchShootHeld = false;
            this.touchAimWasDragged = false;
            this.touchAimHoldTime = 0;
            this.touchAimFiredOnHold = false;
          },
        })
      );
    }
    if (jump) {
      this.touchCleanups.push(
        this.input.bindTapButton(jump, () => {
          if (!this.started || this.over || this.loop.isPaused()) return;
          this.bufferJump();
        })
      );
    }
    if (dash) {
      this.touchCleanups.push(
        this.input.bindTapButton(dash, () => {
          if (!this.started || this.over || this.loop.isPaused()) return;
          this.triggerDashOrPhase();
        })
      );
    }
    if (slash) {
      this.touchCleanups.push(
        this.input.bindTapButton(slash, () => {
          if (!this.started || this.over || this.loop.isPaused()) return;
          this.triggerRapierSlash();
        })
      );
    }
    applyTouchLayoutToRoot(this.gctx.touchRoot, 'aether-clock', this.gctx.hudRoot);
  }

  private syncControlsLegend(): void {
    this.binds = settingsStore.getAllKeybinds('aether-clock');
    const b = this.binds;
    if (this.hudEls.legend) {
      this.hudEls.legend.innerHTML = `
        <div><kbd>${formatKeyLabel(b.moveLeft)} ${formatKeyLabel(b.moveRight)}</kbd> Run &nbsp;|&nbsp; <kbd>${formatKeyLabel(b.jump)} / Space</kbd> Jump &nbsp;|&nbsp; <kbd>${formatKeyLabel(b.drop)}</kbd> Drop</div>
        <div><kbd>L-Click</kbd> Flintlock Recoil &nbsp;|&nbsp; <kbd>R-Click / ${formatKeyLabel(b.rapier)}</kbd> Rapier</div>
        <div><kbd>${formatKeyLabel(b.dash)}</kbd> 8-Way Dash / Phase &nbsp;|&nbsp; <kbd>${formatKeyLabel(b.rewind)}</kbd> Rewind Loop</div>
      `;
    }
  }

  private setupInputs(): void {
    this.input.onKeyDown((k) => {
      if (!this.started || this.over || this.loop.isPaused()) return;
      if (k === this.binds.jump || k === ' ' || k === 'arrowup') this.bufferJump();
      if (k === this.binds.drop || k === 'arrowdown') this.player.dropThroughTimer = 0.22;
      if (k === this.binds.dash) this.triggerDashOrPhase();
      if (k === this.binds.rapier) this.triggerRapierSlash();
      if (k === this.binds.rewind) this.triggerLoopCollapse('TIME');
    });

    this.input.onKeyUp((k) => {
      if ((k === this.binds.jump || k === ' ' || k === 'arrowup') && this.player.dashTimer <= 0 && this.player.vy < -180) {
        this.player.vy *= 0.55;
      }
    });

    this.input.onMouseDown((btn) => {
      if (!this.started || this.over || this.loop.isPaused()) return;
      if (btn === 0) this.fireFlintlock();
      if (btn === 2) this.triggerRapierSlash();
    });
  }

  private buildWorld(): void {
    const platforms: Platform[] = [
      // Outer Castle Perimeter
      { x: -1020, y: -680, w: 2540, h: 48, type: 'stone' },
      { x: -1020, y: -680, w: 52, h: 1260, type: 'stone' },
      { x: 1468, y: -680, w: 52, h: 1260, type: 'stone' },
      { x: -1020, y: 540, w: 2540, h: 56, type: 'stone' },

      // Grand Nave
      { x: -360, y: 140, w: 280, h: 36, type: 'stone' },
      { x: 80, y: 140, w: 280, h: 36, type: 'stone' },
      { x: -80, y: 140, w: 160, h: 16, type: 'oneway' },
      { x: -360, y: -260, w: 40, h: 250, type: 'stone' },
      { x: 320, y: -260, w: 40, h: 250, type: 'stone' },
      { x: -240, y: 30, w: 140, h: 16, type: 'oneway' },
      { x: 100, y: 30, w: 140, h: 16, type: 'oneway' },
      { x: -110, y: -75, w: 220, h: 18, type: 'oneway' },
      { x: -270, y: -175, w: 150, h: 18, type: 'oneway' },
      { x: 120, y: -175, w: 150, h: 18, type: 'oneway' },

      // East Wing: Foundry (covers ceiling x: 360..1468 without overlap)
      { x: 360, y: 140, w: 240, h: 36, type: 'bridge' },
      { x: 360, y: -260, w: 1108, h: 32, type: 'stone' },
      { x: 680, y: 110, w: 140, h: 20, type: 'bridge' },
      { x: 910, y: 75, w: 140, h: 20, type: 'bridge' },
      { x: 1140, y: 40, w: 328, h: 36, type: 'stone' },
      { x: 1180, y: -85, w: 220, h: 16, type: 'oneway' },
      { x: 600, y: 176, w: 40, h: 364, type: 'stone' },
      { x: 1140, y: 76, w: 40, h: 464, type: 'stone' },

      // West Wing: Belfry (one-way brass grate hatch at top-right connects shaft to roof Seal!)
      { x: -620, y: 140, w: 260, h: 36, type: 'bridge' },
      { x: -968, y: 140, w: 348, h: 36, type: 'stone' },
      { x: -620, y: 176, w: 40, h: 364, type: 'stone' },
      { x: -620, y: -449, w: 36, h: 449, type: 'stone' },
      { x: -968, y: 15, w: 130, h: 16, type: 'oneway' },
      { x: -750, y: -105, w: 130, h: 16, type: 'oneway' },
      { x: -968, y: -225, w: 130, h: 16, type: 'oneway' },
      { x: -750, y: -345, w: 130, h: 16, type: 'oneway' },
      { x: -968, y: -465, w: 260, h: 28, type: 'stone' },
      { x: -708, y: -465, w: 124, h: 16, type: 'oneway' },

      // Sunken Crypt
      { x: -260, y: 270, w: 160, h: 16, type: 'oneway' },
      { x: 100, y: 270, w: 160, h: 16, type: 'oneway' },
      { x: -90, y: 395, w: 180, h: 18, type: 'oneway' },
      { x: -460, y: 395, w: 150, h: 18, type: 'oneway' },
      { x: 310, y: 395, w: 150, h: 18, type: 'oneway' },

      // Astral Observatory Apex
      { x: -584, y: -260, w: 224, h: 32, type: 'stone' },
      { x: -320, y: -365, w: 160, h: 16, type: 'oneway' },
      { x: 160, y: -365, w: 160, h: 16, type: 'oneway' },
      { x: -160, y: -455, w: 320, h: 26, type: 'stone' },
      { x: -160, y: -632, w: 22, h: 177, type: 'phaseGate' },
      { x: 138, y: -632, w: 22, h: 177, type: 'phaseGate' },
    ];

    const rooms: Room[] = [
      {
        x: -360,
        y: -260,
        w: 720,
        h: 436,
        bg: '#131022',
        tint: 'rgba(14, 11, 30, 0.30)',
        border: '#2e264a',
        name: 'GRAND NAVE',
        decor: 'nave',
      },
      {
        x: 360,
        y: -228,
        w: 1108,
        h: 404,
        bg: '#1a1118',
        tint: 'rgba(38, 12, 10, 0.36)',
        border: '#451a1a',
        name: 'THE FOUNDRY (EAST)',
        decor: 'foundry',
      },
      {
        x: -968,
        y: -632,
        w: 608,
        h: 808,
        bg: '#0f1722',
        tint: 'rgba(10, 22, 36, 0.34)',
        border: '#1e3a4c',
        name: 'THE BELFRY (WEST)',
        decor: 'belfry',
      },
      {
        x: -580,
        y: 176,
        w: 1180,
        h: 364,
        bg: '#0d0c18',
        tint: 'rgba(10, 8, 22, 0.54)',
        border: '#27223d',
        name: 'SUNKEN CRYPT (BELOW)',
        decor: 'crypt',
      },
      {
        x: -360,
        y: -632,
        w: 720,
        h: 372,
        bg: '#16102b',
        tint: 'rgba(24, 12, 48, 0.24)',
        border: '#3b2866',
        name: 'ASTRAL OBSERVATORY (APEX)',
        decor: 'observatory',
      },
    ];

    const seals: SealItem[] = [];
    if (!this.progression.seals.dash) {
      seals.push({ id: 'dash', name: 'SEAL OF ZEPHYR (HYPER-DASH)', x: 1310, y: -15, color: '#38bdf8' });
    }
    if (!this.progression.seals.wall) {
      seals.push({ id: 'wall', name: 'SEAL OF IRONCLAW (WALL-CLING)', x: -820, y: -520, color: '#34d399' });
    }
    if (!this.progression.seals.phase) {
      seals.push({ id: 'phase', name: 'SEAL OF ECLIPSE (PHASE-SHIFT)', x: 0, y: 485, color: '#c084fc' });
    }
    if (!this.progression.seals.kronos) {
      seals.push({ id: 'kronos', name: 'APEX CHRONO-SEAL', x: 0, y: -510, color: '#fbbf24' });
    }

    const makeEnemy = (
      x: number,
      y: number,
      vx: number,
      minX: number,
      maxX: number,
      hp: number,
      type: 'sentinel' | 'automaton'
    ): CitadelEnemy => ({
      x,
      y,
      vx,
      kbX: 0,
      patrolSpeed: Math.abs(vx),
      chaseSpeed: type === 'automaton' ? 136 : 190,
      facing: vx >= 0 ? 1 : -1,
      minX,
      maxX,
      hp,
      maxHp: hp,
      type,
      hitFlash: 0,
      detectRange: type === 'automaton' ? 340 : 300,
      attackRange: type === 'automaton' ? 195 : 84,
      aiState: 'PATROL',
      stateTimer: 0,
      alerted: false,
      loseSightTimer: 0,
      dealtHit: false,
      cachedSeesPlayer: false,
    });

    const enemies: CitadelEnemy[] = [
      makeEnemy(200, 115, 70, 96, 330, 50, 'sentinel'),
      makeEnemy(740, 85, 55, 690, 810, 50, 'sentinel'),
      makeEnemy(1260, 12, 85, 1155, 1430, 90, 'automaton'),
      makeEnemy(-790, 115, 75, -940, -640, 65, 'sentinel'),
      makeEnemy(-800, -492, 65, -940, -615, 90, 'automaton'),
      makeEnemy(-240, 512, 95, -540, 540, 80, 'automaton'),
      makeEnemy(240, 512, -95, -540, 540, 80, 'automaton'),
      makeEnemy(0, -482, 75, -130, 130, 120, 'automaton'),
    ];

    // 8 destructible Aether Urns across all 5 wings (shatter for HP + Shell magnetic orbs)
    const urns: AetherUrn[] = [
      { x: -290, y: 128, hp: 1, hitFlash: 0 },
      { x: -60, y: -87, hp: 1, hitFlash: 0 },
      { x: 520, y: 128, hp: 1, hitFlash: 0 },
      { x: 1410, y: 28, hp: 1, hitFlash: 0 },
      { x: -910, y: 128, hp: 1, hitFlash: 0 },
      { x: -915, y: -477, hp: 1, hitFlash: 0 },
      { x: -420, y: 528, hp: 1, hitFlash: 0 },
      { x: 240, y: -377, hp: 1, hitFlash: 0 },
    ];

    this.solidWalls = platforms.filter((pl) => pl.type !== 'oneway');
    this.phaseGates = platforms.filter((pl) => pl.type === 'phaseGate');

    const signposts = [
      { x: 265, y: 112, text: 'FOUNDRY (HYPER-DASH) ➔', color: '#38bdf8' },
      { x: -265, y: 112, text: '⬅ BELFRY (WALL-CLING)', color: '#34d399' },
      { x: 0, y: 112, text: '⬇ SUNKEN CRYPT (PHASE)', color: '#c084fc' },
      { x: 0, y: -215, text: '⬆ OBSERVATORY (APEX SEAL)', color: '#fbbf24' },
    ];

    this.world = { platforms, rooms, seals, enemies, urns, signposts };
  }

  private initLoopState(): void {
    this.victoryCleanup?.();
    this.victoryCleanup = null;
    this.victorySlowMo = false;
    this.buildWorld();
    this.timeLeft = 120;
    this.over = false;
    this.bullets = [];
    this.enemyOrbs = [];
    this.lockedTarget = null;
    this.touchAimWasDragged = false;
    this.touchAimHoldTime = 0;
    this.touchAimFireCd = 0;
    this.touchAimFiredOnHold = false;
    this.lastHpPct = -1;
    this.lastAmmoPct = -1;
    this.lastTimerStr = '';
    this.lastTimerDanger = null;
    this.minimapFrame = 0;
    this.minimapDirty = true;
    this.lastMiniPx = -99999;
    this.lastMiniPy = -99999;
    this.staticChunks.clear();
    this.staticAtlasBaked = false;
    this.fx.clear();
    this.ghosts.clear();
    this.orbs.clear();
    this.combo.reset();
    this.screenPulse.clear();
    this.player = {
      x: 0,
      y: 70,
      prevX: 0,
      prevY: 70,
      w: 26,
      h: 42,
      vx: 0,
      vy: 0,
      facing: 1,
      aimX: 1,
      aimY: 0,
      dashDirX: 1,
      dashDirY: 0,
      scaleX: 1,
      scaleY: 1,
      hitFlashTimer: 0,
      dashGhostTimer: 0,
      recoilGhostTimer: 0,
      onGround: false,
      onWall: 0,
      coyoteTimer: 0,
      jumpBuffer: 0,
      hp: 100,
      maxHp: 100,
      shells: 3,
      maxShells: 3,
      reloadTimer: 0,
      dashCd: 0,
      dashMaxCd: this.progression.seals.dash ? UPGRADED_DASH_CD : BASE_DASH_CD,
      dashTimer: 0,
      phaseTimer: 0,
      dropThroughTimer: 0,
      slashTimer: 0,
      slashCd: 0,
      invuln: 0,
    };
    setButtonCooldownVisual(this.touchDashBtn, 1);
    setButtonCooldownVisual(this.touchSlashBtn, 1);
    this.camera.snapTo(0, 10);
    this.gears = Array.from({ length: 14 }, (_, i) => ({
      x: ((i * 290) % 2400) - 1200,
      y: ((i * 197) % 1200) - 600,
      r: 50 + (i % 4) * 28,
      teeth: 10 + (i % 5) * 2,
      speed: (i % 2 === 0 ? 1 : -1) * (0.12 + (i % 3) * 0.08),
      angle: i * 0.7,
      depth: 0.28 + (i % 3) * 0.08,
      color: i % 3 === 0 ? 'rgba(251, 191, 36, 0.11)' : 'rgba(192, 132, 252, 0.08)',
    }));
    this.updateSealBadges();
  }

  private updateSealBadges(): void {
    const map: Array<[string, boolean, string]> = [
      ['#ac-b-dash', this.progression.seals.dash, '#38bdf8'],
      ['#ac-b-wall', this.progression.seals.wall, '#34d399'],
      ['#ac-b-phase', this.progression.seals.phase, '#c084fc'],
      ['#ac-b-kronos', this.progression.seals.kronos, '#fbbf24'],
    ];
    for (const [sel, unlocked, col] of map) {
      const el = this.gctx.hudRoot.querySelector<HTMLElement>(sel);
      if (!el) continue;
      el.style.opacity = unlocked ? '1' : '0.42';
      el.style.background = unlocked ? col : 'rgba(30,41,59,0.72)';
      el.style.color = unlocked ? '#080710' : '#94a3b8';
      el.style.borderColor = unlocked ? '#fef08a' : 'rgba(148,163,184,0.2)';
    }
    const loopLbl = this.gctx.hudRoot.querySelector('#ac-loop-label');
    if (loopLbl) loopLbl.textContent = `TIME LOOP #${this.progression.loopCount} • SEALS PERSIST`;
  }

  private showModal(mode: 'INTRO' | 'COLLAPSE_TIME' | 'COLLAPSE_HP' | 'VICTORY'): void {
    this.gctx.setTouchControlsVisible(false);
    const modal = this.gctx.hudRoot.querySelector<HTMLElement>('#ac-modal');
    if (!modal) return;
    const unlockedCount = Object.values(this.progression.seals).filter(Boolean).length;

    let title = 'Aether-Clock Citadel';
    let color = '#fbbf24';
    let sub =
      'Guide <strong>Seraphina</strong> through 5 interconnected wings before the <strong>120-second</strong> clock collapses! You start with an <strong>8-Way Quick-Dash</strong>, Flintlock Recoil, and Rapier Parry—claim Elemental Seals to permanently supercharge your powers across loops.';
    let btnLabel = 'Ignite the Aether-Clock';

    if (mode === 'COLLAPSE_TIME' || mode === 'COLLAPSE_HP') {
      title = mode === 'COLLAPSE_TIME' ? 'The Citadel Collapsed!' : 'Mortally Wounded';
      color = '#fb7185';
      sub = `Rewinding to <strong>Loop #${this.progression.loopCount}</strong>. You retained <strong>${unlockedCount}/4 Elemental Seals</strong>—use your unlocked powers for faster shortcuts!`;
      btnLabel = `Begin Loop #${this.progression.loopCount} (120.0s)`;
    } else if (mode === 'VICTORY') {
      title = 'Aether-Clock Stabilized!';
      color = '#34d399';
      sub = `You claimed the Apex Chrono-Seal in <strong>${this.progression.loopCount} loop(s)</strong> with <strong>${this.timeLeft.toFixed(1)}s</strong> remaining!`;
      btnLabel = 'Play Fresh Run (Reset Seals)';
    }

    modal.innerHTML = `
      <div class="game-modal-card" style="border-color:rgba(245,158,11,0.48);">
        <h2 class="game-modal-title" style="color:${color};">${title}</h2>
        <p class="game-modal-sub">${sub}</p>
        <div class="modal-grid">
          <div class="modal-grid-item"><strong style="color:#fde047;">🔫 Recoil &amp; Parry</strong><br/>Shoot down to rocket-jump; slash magma orbs to <strong>Parry Crit</strong>!</div>
          <div class="modal-grid-item"><strong style="color:#38bdf8;">⚡ Foundry (East)</strong><br/>Supercharges 8-Way Dash into <strong>Hyper-Dash</strong> + reset on kills &amp; slashes!</div>
          <div class="modal-grid-item"><strong style="color:#34d399;">🧗 Belfry (West)</strong><br/>Unlocks <strong>Wall-Cling &amp; Wall-Jump</strong> up towers.</div>
          <div class="modal-grid-item"><strong style="color:#c084fc;">👻 Crypt (Below)</strong><br/>Unlocks <strong>Phase-Shift</strong> through purple Apex gates.</div>
        </div>
        <div class="modal-btn-row">
          <button class="btn btn-primary" id="ac-go-btn">${btnLabel}</button>
          <button class="btn btn-glass" id="ac-exit-btn">← Menu</button>
        </div>
      </div>
    `;
    modal.style.display = 'flex';
    modal.querySelector('#ac-go-btn')?.addEventListener('click', () => {
      modal.style.display = 'none';
      if (mode === 'VICTORY') {
        this.progression = { loopCount: 1, seals: { dash: false, wall: false, phase: false, kronos: false } };
        this.totalRunElapsed = 0;
      } else if (mode === 'INTRO') {
        this.totalRunElapsed = 0;
      }
      this.loop.resetEffects();
      this.initLoopState();
      this.started = true;
      if (isMobilePlatform()) this.ensureTouchControlsMounted();
      this.gctx.setTouchControlsVisible(true);
      this.loop.setPaused(false);
    });
    modal.querySelector('#ac-exit-btn')?.addEventListener('click', () => this.gctx.onExitToMenu());
  }

  private bufferJump(): void {
    this.player.jumpBuffer = 0.14;
  }

  /** Pure nearest-enemy auto-lock with LOS check for the instant 1-tap mobile SHOOT button. */
  private aimAtNearestEnemy(): void {
    const p = this.player;
    const tightBounds = this.camera.getVisibleBounds(this.viewW, this.viewH, 24);
    const candidates = this.aimCandidatesActive;
    candidates.length = 0;
    let count = 0;
    for (let i = 0; i < this.world.enemies.length; i++) {
      const e = this.world.enemies[i];
      if (!isEnemyEngageable(p.x, p.y, e.x, e.y, e.detectRange, e.alerted, tightBounds)) continue;
      if (!hasLineOfSight(p.x, p.y - 2, e.x, e.y - 4, this.solidWalls)) continue;
      let slot = this.aimCandidatePool[count];
      if (!slot) {
        slot = { x: 0, y: 0, priority: 1, radius: 26 };
        this.aimCandidatePool[count] = slot;
      }
      slot.x = e.x;
      slot.y = e.y - 4;
      slot.priority = 1;
      slot.radius = e.type === 'automaton' ? 30 : 24;
      candidates.push(slot);
      count++;
    }

    const nearest = findNearestTarget(p.x, p.y, candidates, MAX_BULLET_RANGE);
    if (nearest) {
      p.aimX = nearest.aimX;
      p.aimY = nearest.aimY;
      this.lockedTarget = nearest.lockedTarget;
      p.facing = p.aimX >= 0 ? 1 : -1;
    } else {
      p.aimX = p.facing;
      p.aimY = 0;
      this.lockedTarget = null;
    }
  }

  private updateAimVector(forceManualStick = false): void {
    const p = this.player;
    if (this.input.mouse.active && !forceManualStick) {
      const wm = this.camera.screenToWorld(this.input.mouse.x, this.input.mouse.y, this.viewW, this.viewH);
      const len = Math.hypot(wm.x - p.x, wm.y - p.y);
      if (len > 1) {
        p.aimX = (wm.x - p.x) / len;
        p.aimY = (wm.y - p.y) / len;
      }
      this.lockedTarget = null;
      return;
    }

    // Mobile / Touch aim with optional Aim Assist & soft auto-lock onto visible engageable foes
    // Reuses pre-allocated AimCandidate pool (zero per-frame GC allocations)
    const tightBounds = this.camera.getVisibleBounds(this.viewW, this.viewH, 24);
    const candidates = this.aimCandidatesActive;
    candidates.length = 0;
    let count = 0;
    for (let i = 0; i < this.world.enemies.length; i++) {
      const e = this.world.enemies[i];
      if (!isEnemyEngageable(p.x, p.y, e.x, e.y, e.detectRange, e.alerted, tightBounds)) continue;
      if (!hasLineOfSight(p.x, p.y - 2, e.x, e.y - 4, this.solidWalls)) continue;
      let slot = this.aimCandidatePool[count];
      if (!slot) {
        slot = { x: 0, y: 0, priority: 1, radius: 26 };
        this.aimCandidatePool[count] = slot;
      }
      slot.x = e.x;
      slot.y = e.y - 4;
      slot.priority = e.aiState === 'WINDUP' || e.aiState === 'ATTACK' ? 1.3 : e.alerted ? 1.15 : 1.0;
      slot.radius = e.type === 'automaton' ? 30 : 24;
      candidates.push(slot);
      count++;
    }

    const manualActive = forceManualStick || this.input.touch.aiming;
    const assistEnabled = settingsStore.getAimAssist();
    const res = resolveAimAssist(
      p.x,
      p.y,
      p.facing,
      0,
      manualActive,
      this.input.touch.aimX,
      this.input.touch.aimY,
      candidates,
      assistEnabled,
      AIM_ASSIST_CONE_RAD
    );

    p.aimX = res.aimX;
    p.aimY = res.aimY;
    this.lockedTarget = assistEnabled ? res.lockedTarget : null;
  }

  private fireFlintlock(): void {
    const p = this.player;
    if (p.shells <= 0) {
      this.fx.spawnText(p.x, p.y - 32, 'RELOADING...', '#fde047');
      return;
    }
    p.shells--;
    p.reloadTimer = 1.02;

    const muzzleX = p.x + p.aimX * 22;
    const muzzleY = p.y + p.aimY * 22;

    // Prevent muzzle spawn from clipping across thin walls or locked 22px phase-gates
    let blockedAtMuzzle = false;
    for (const pl of this.world.platforms) {
      if (pl.type === 'oneway') continue;
      if (pl.type === 'phaseGate' && p.phaseTimer > 0) continue;
      if (segmentIntersectsRect(p.x, p.y, muzzleX, muzzleY, pl)) {
        blockedAtMuzzle = true;
        this.fx.spawnBurst(p.x + p.aimX * 12, p.y + p.aimY * 12, '#fbbf24', 6, 120);
        break;
      }
    }

    if (!blockedAtMuzzle) {
      const speed = 990;
      this.bullets.push({
        x: muzzleX,
        y: muzzleY,
        startX: p.x,
        startY: p.y,
        vx: p.aimX * speed,
        vy: p.aimY * speed,
        life: 0.78,
      });
    }

    // Flintlock Recoil Propulsion + stretch & golden recoil afterimages
    const recoil = 495;
    p.vx -= p.aimX * recoil * 0.85;
    p.vy = Math.max(-680, Math.min(p.vy, 0) - p.aimY * recoil * 1.12);
    p.scaleX = 0.84;
    p.scaleY = 1.18;
    if (!p.onGround || p.aimY > 0.35) {
      p.recoilGhostTimer = 0.14;
      this.ghosts.spawn('seraphina', p.x, p.y - 2, 50, HERO_FRAMES.DASH, p.facing < 0, 'ghost_gold', 0.2);
    }

    triggerHaptic('light');
    this.camera.addShake(7);
    this.fx.spawnDirectionalSparks(
      p.x + p.aimX * 20,
      p.y + p.aimY * 20,
      Math.atan2(p.aimY, p.aimX),
      0.7,
      '#fbbf24',
      12,
      260
    );
  }

  private shatterUrn(u: AetherUrn, idx: number): void {
    this.world.urns.splice(idx, 1);
    triggerHaptic('light');
    this.camera.addShake(4);
    this.fx.spawnBurst(u.x, u.y, '#60a5fa', 10, 150);
    this.fx.spawnBurst(u.x, u.y, '#fbbf24', 8, 125);
    this.orbs.spawn(u.x - 6, u.y - 6, 'hp', 14);
    this.orbs.spawn(u.x + 6, u.y - 6, 'shell', 1);
  }

  private triggerRapierSlash(): void {
    const p = this.player;
    if (p.slashCd > 0) return;
    p.slashTimer = 0.16;
    p.slashCd = RAPIER_CD;
    p.vx += p.facing * 220;

    // 1. Rapier Parry / Deflect against active enemy magma orbs
    const parryX = p.x + p.facing * 42;
    let parried = false;
    for (let i = 0; i < this.enemyOrbs.length; i++) {
      const orb = this.enemyOrbs[i];
      if (orb.friendly) continue;
      if (Math.hypot(orb.x - parryX, orb.y - p.y) <= 68) {
        orb.friendly = true;
        orb.vx = -orb.vx * 2.1;
        orb.vy = -orb.vy * 2.1;
        // Guarantee a brisk counter-projectile speed
        const spd = Math.hypot(orb.vx, orb.vy);
        if (spd < 540) {
          orb.vx = p.facing * 640;
          orb.vy = -45;
        }
        orb.dmg = 80;
        orb.r = 9;
        orb.life = 1.6;
        parried = true;
        this.fx.spawnRing(orb.x, orb.y, 82, '#fbbf24', 0.32, 4);
        this.fx.spawnBurst(orb.x, orb.y, '#fef08a', 18, 250);
        this.fx.spawnText(orb.x, orb.y - 26, 'PARRY CRIT!', '#fde047', 1.15);
      }
    }
    if (parried) {
      this.loop.triggerHitstop(0.042);
      triggerHaptic('crit');
      this.screenPulse.trigger('#fbbf24', 0.28, 0.22);
      this.camera.addShake(12);
      p.shells = Math.min(p.maxShells, p.shells + 1);
      this.fx.spawnText(p.x, p.y - 40, '+1 SHELL', '#fde047');
      if (this.progression.seals.dash) {
        p.dashCd = 0;
      }
    }

    // 2. Rapier vs Enemies (Shell-Siphon + Zephyr Dash Reset + Knockback)
    const hx = p.x + p.facing * 44;
    const rapierDmg = Math.round(35 * this.combo.getDamageMult());
    let hitEnemy = false;
    for (let i = this.world.enemies.length - 1; i >= 0; i--) {
      const e = this.world.enemies[i];
      if (Math.hypot(e.x - hx, e.y - p.y) < 60) {
        hitEnemy = true;
        this.damageEnemy(e, i, rapierDmg, p.facing * 310);
        p.shells = Math.min(p.maxShells, p.shells + 1);
        this.fx.spawnText(p.x, p.y - 38, '+1 SHELL', '#fde047');
        if (this.progression.seals.dash) {
          p.dashCd = 0;
        }
      }
    }

    // 3. Rapier vs Destructible Aether Urns
    for (let i = this.world.urns.length - 1; i >= 0; i--) {
      const u = this.world.urns[i];
      if (Math.hypot(u.x - hx, u.y - p.y) < 58) {
        this.shatterUrn(u, i);
      }
    }

    if (!parried && !hitEnemy) {
      triggerHaptic('light');
    }
  }

  private triggerDashOrPhase(): void {
    const p = this.player;
    if (p.dashCd > 0) return;

    const hasHyperDash = this.progression.seals.dash;
    const hasPhase = this.progression.seals.phase;
    const dashSpeed = hasHyperDash ? UPGRADED_DASH_SPEED : BASE_DASH_SPEED;
    const dashDuration = hasHyperDash ? UPGRADED_DASH_DURATION : BASE_DASH_DURATION;
    const dashCd = hasHyperDash ? UPGRADED_DASH_CD : BASE_DASH_CD;

    // Read full 8-directional input from Desktop Keyboard + Mobile 8-Way Joystick/D-Pad
    const keyX =
      (this.input.isDown(this.binds.moveRight) || this.input.isDown('arrowright') ? 1 : 0) -
      (this.input.isDown(this.binds.moveLeft) || this.input.isDown('arrowleft') ? 1 : 0);
    const keyY =
      (this.input.isDown(this.binds.drop) || this.input.isDown('s') || this.input.isDown('arrowdown') ? 1 : 0) -
      (this.input.isDown(this.binds.jump) || this.input.isDown('w') || this.input.isDown('arrowup') ? 1 : 0);

    const rawX = keyX + this.input.touch.moveX;
    const rawY = keyY + this.input.touch.moveY;
    const dir = Math.hypot(rawX, rawY) >= 0.18 ? snap8Direction(rawX, rawY) : { x: p.facing, y: 0 };

    p.dashTimer = dashDuration;
    p.dashCd = dashCd;
    p.dashMaxCd = dashCd;
    p.dashGhostTimer = 0;
    p.invuln = Math.max(p.invuln, 0.26);
    p.jumpBuffer = 0;
    if (hasPhase) p.phaseTimer = 0.32;
    if (dir.x !== 0) p.facing = dir.x > 0 ? 1 : -1;
    if (dir.y < 0) {
      p.onGround = false;
      p.coyoteTimer = 0;
    }
    if (dir.y > 0.3) {
      p.dropThroughTimer = Math.max(p.dropThroughTimer, 0.22);
    }

    p.dashDirX = dir.x;
    p.dashDirY = dir.y;
    p.vx = dir.x * dashSpeed;
    p.vy = dir.y * dashSpeed;

    const col = hasPhase ? '#c084fc' : '#38bdf8';
    const trailAngle = Math.atan2(-dir.y, -dir.x);
    this.ghosts.spawn(
      'seraphina',
      p.x,
      p.y - 2,
      50,
      HERO_FRAMES.DASH,
      p.facing < 0,
      hasPhase ? 'ghost_violet' : 'ghost_cyan',
      0.22
    );
    triggerHaptic('dash');
    if (hasPhase) {
      this.screenPulse.trigger('#c084fc', 0.18, 0.18);
    }
    this.camera.addShake(hasHyperDash ? 5 : 4);
    this.fx.spawnDirectionalSparks(p.x, p.y, trailAngle, 0.65, col, hasHyperDash ? 18 : 14, 260);
    this.fx.spawnBurst(p.x, p.y, col, 10, 145);
  }

  private triggerLoopCollapse(reason: 'TIME' | 'HP'): void {
    if (this.over) return;
    this.over = true;
    this.loop.setPaused(true);
    this.progression.loopCount++;
    this.showModal(reason === 'TIME' ? 'COLLAPSE_TIME' : 'COLLAPSE_HP');
  }

  private triggerVictory(): void {
    if (this.over) return;
    this.over = true;
    this.victorySlowMo = true;
    const elapsedMs = Math.max(3000, Math.round(this.totalRunElapsed * 1000));
    this.gctx.recordRunResult(true, formatDurationMs(elapsedMs), this.totalRunElapsed, true);

    // Dramatic golden Chrono-Seal victory shockwaves & particle bursts for the 2.4s slow-mo showcase
    const px = this.player.x;
    const py = this.player.y;
    this.camera.addShake(16);
    this.fx.spawnRing(px, py, 165, '#fbbf24', 0.65, 6);
    this.fx.spawnRing(px, py, 115, '#c084fc', 0.52, 4);
    this.fx.spawnRing(px, py, 75, '#fef08a', 0.42, 3);
    this.fx.spawnBurst(px, py, '#fbbf24', 36, 310);
    this.fx.spawnBurst(px, py, '#fef08a', 26, 220);
    this.fx.spawnBurst(px, py, '#c084fc', 20, 250);
    this.fx.spawnText(px, py - 52, 'AETHER-CLOCK STABILIZED!', '#fde047', 1.25);

    this.victoryCleanup?.();
    this.victoryCleanup = runVictorySequence({
      gameId: 'aether-clock',
      realmTitle: 'Aether-Clock Citadel',
      accentColor: '#fbbf24',
      elapsedMs,
      subtitle: `Apex Chrono-Seal claimed in ${this.progression.loopCount} loop(s) (${this.timeLeft.toFixed(1)}s left on clock)`,
      loop: this.loop,
      setTouchVisible: (v) => this.gctx.setTouchControlsVisible(v),
      onPlayAgain: () => {
        this.progression = { loopCount: 1, seals: { dash: false, wall: false, phase: false, kronos: false } };
        this.totalRunElapsed = 0;
        this.restart();
      },
      onExitToMenu: () => this.gctx.onExitToMenu(),
    });
  }

  /** True wall-clock timer update so the 120s countdown & speedrun clock stay 100% accurate at any FPS. */
  private wallTick(wallDt: number): void {
    if (!this.started || this.over || this.victorySlowMo) return;
    this.totalRunElapsed += wallDt;
    this.timeLeft = Math.max(0, this.timeLeft - wallDt);
    const timerStr = `${this.timeLeft.toFixed(1)}s`;
    if (timerStr !== this.lastTimerStr) {
      this.lastTimerStr = timerStr;
      if (this.hudEls.timer) this.hudEls.timer.textContent = timerStr;
    }
    const timerDanger = this.timeLeft <= 20;
    if (timerDanger !== this.lastTimerDanger) {
      this.lastTimerDanger = timerDanger;
      if (this.hudEls.timer) this.hudEls.timer.style.color = timerDanger ? '#fb7185' : '#fef3c7';
    }
    if (this.timeLeft <= 0) {
      this.triggerLoopCollapse('TIME');
    }
  }

  private step(dt: number): void {
    if (this.victorySlowMo) {
      this.player.prevX = this.player.x;
      this.player.prevY = this.player.y;
      this.fx.update(dt);
      this.ghosts.update(dt);
      this.screenPulse.update(dt);
      this.camera.follow(this.player.x, this.player.y - 20, 0, 0, 0, dt, 5.0);
      return;
    }
    if (!this.started || this.over) return;

    const p = this.player;
    p.prevX = p.x;
    p.prevY = p.y;
    const wasDashing = p.dashTimer > 0;
    p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
    p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    p.phaseTimer = Math.max(0, p.phaseTimer - dt);
    p.dropThroughTimer = Math.max(0, p.dropThroughTimer - dt);
    p.slashTimer = Math.max(0, p.slashTimer - dt);
    p.slashCd = Math.max(0, p.slashCd - dt);
    p.invuln = Math.max(0, p.invuln - dt);
    p.hitFlashTimer = Math.max(0, p.hitFlashTimer - dt);
    p.dashGhostTimer = Math.max(0, p.dashGhostTimer - dt);
    p.recoilGhostTimer = Math.max(0, p.recoilGhostTimer - dt);
    this.gateWarnCd = Math.max(0, this.gateWarnCd - dt);
    this.touchAimFireCd = Math.max(0, this.touchAimFireCd - dt);

    // Smooth squash & stretch spring relaxation back to 1.0
    const squashRelax = Math.min(1, dt * 14);
    p.scaleX += (1 - p.scaleX) * squashRelax;
    p.scaleY += (1 - p.scaleY) * squashRelax;

    // Update combat juice timers
    this.combo.update(dt);
    this.ghosts.update(dt);
    this.screenPulse.update(dt);

    // Celeste-style smooth vertical momentum damp when an upward/diagonal dash finishes
    if (wasDashing && p.dashTimer <= 0 && p.vy < -280) {
      p.vy *= 0.62;
    }

    if (p.shells < p.maxShells) {
      p.reloadTimer -= dt;
      if (p.reloadTimer <= 0) {
        p.shells++;
        p.reloadTimer = 0.95;
      }
    }

    this.simTick++;
    const keyMoveX =
      (this.input.isDown(this.binds.moveRight) || this.input.isDown('arrowright') ? 1 : 0) -
      (this.input.isDown(this.binds.moveLeft) || this.input.isDown('arrowleft') ? 1 : 0);
    const rawStickX = this.input.touch.moveX;
    const stickMoveX =
      this.mountedMoveStyle === 'dpad'
        ? Math.abs(rawStickX) > 0.25
          ? Math.sign(rawStickX)
          : 0
        : Math.abs(rawStickX) > 0.16
        ? rawStickX
        : 0;
    const moveDir = Math.max(-1, Math.min(1, keyMoveX + stickMoveX));
    if (Math.abs(moveDir) > 0.16 && p.dashTimer <= 0) {
      p.facing = moveDir > 0 ? 1 : -1;
    }

    // Mobile left joystick downward tilt triggers drop-through brass grates
    if (this.input.touch.moveY > 0.55) {
      p.dropThroughTimer = Math.max(p.dropThroughTimer, 0.2);
    }

    if (p.dashTimer <= 0) {
      const accel = p.onGround ? 18 : 10;
      const maxRunSpeed = 315 * this.combo.getSpeedMult();
      p.vx += (moveDir * maxRunSpeed - p.vx) * Math.min(1, dt * accel);

      let gravity = 1380;
      if (
        !p.onGround &&
        p.onWall !== 0 &&
        this.progression.seals.wall &&
        p.vy > 0 &&
        Math.sign(moveDir) === p.onWall &&
        Math.abs(moveDir) > 0.25
      ) {
        gravity = 240;
        if (Math.random() < 0.32) this.fx.spawnBurst(p.x + p.onWall * 12, p.y, '#34d399', 1, 35);
      }
      p.vy = Math.min(820, p.vy + gravity * dt);
    } else {
      const col = p.phaseTimer > 0 ? '#c084fc' : '#38bdf8';
      this.fx.spawnDirectionalSparks(
        p.x - p.dashDirX * 8,
        p.y - p.dashDirY * 8,
        Math.atan2(-p.dashDirY, -p.dashDirX),
        0.55,
        col,
        2,
        115
      );
    }

    // Spawn pixel-art afterimage ghosts while dashing, phasing, or recoil-boosting
    if ((p.dashTimer > 0 || p.phaseTimer > 0) && p.dashGhostTimer <= 0) {
      p.dashGhostTimer = 0.036;
      this.ghosts.spawn(
        'seraphina',
        p.x,
        p.y - 2,
        50,
        HERO_FRAMES.DASH,
        p.facing < 0,
        p.phaseTimer > 0 ? 'ghost_violet' : 'ghost_cyan',
        0.22
      );
    } else if (p.recoilGhostTimer > 0 && p.dashGhostTimer <= 0) {
      p.dashGhostTimer = 0.045;
      this.ghosts.spawn('seraphina', p.x, p.y - 2, 50, HERO_FRAMES.DASH, p.facing < 0, 'ghost_gold', 0.18);
    }

    if (p.jumpBuffer > 0) {
      if (p.coyoteTimer > 0 && p.dashTimer <= 0) {
        p.vy = -555;
        p.onGround = false;
        p.coyoteTimer = 0;
        p.jumpBuffer = 0;
        p.scaleX = 0.84;
        p.scaleY = 1.18;
        this.fx.spawnBurst(p.x, p.y + p.h / 2, '#cbd5e1', 7, 115);
      } else if (p.onWall !== 0 && this.progression.seals.wall) {
        p.dashTimer = 0;
        p.vy = -525;
        p.vx = -p.onWall * 385;
        p.facing = -p.onWall;
        p.jumpBuffer = 0;
        p.scaleX = 0.84;
        p.scaleY = 1.18;
        triggerHaptic('light');
        this.fx.spawnBurst(p.x + p.onWall * 12, p.y, '#34d399', 10, 155);
      }
    }

    const colResult = movePlatformerBody(p, this.world.platforms, dt);
    if (colResult.landed) {
      p.scaleX = 1.22;
      p.scaleY = 0.78;
      this.fx.spawnBurst(p.x, p.y + p.h / 2, '#94a3b8', 5, 75);
    }
    if (colResult.hitLockedPhaseGate && !this.progression.seals.phase && this.gateWarnCd <= 0) {
      this.gateWarnCd = 0.85;
      this.fx.spawnText(p.x, p.y - 36, 'LOCKED: NEED CRYPT PHASE-SEAL', '#c084fc');
    }

    // Molten Foundry Pit Recovery (sync prevX/prevY so interpolation never streaks across pit)
    if (p.x > 640 && p.x < 1140 && p.y > 495) {
      p.x = 460;
      p.y = 95;
      p.prevX = 460;
      p.prevY = 95;
      p.vx = 0;
      p.vy = 0;
      p.dashTimer = 0;
      p.phaseTimer = 0;
      p.jumpBuffer = 0;
      this.damagePlayer(18);
      this.fx.spawnText(p.x, p.y - 36, 'SCORCHED BY SMELTER PIT!', '#f97316');
    }

    // Update magnetic pickup orbs
    this.orbs.update(dt, p.x, p.y, 145, 26, this.onCollectOrb);

    // Resolve Desktop Manual Aim OR Mobile Aim-Assist (20Hz scan cadence on touch) + Hold-to-Shoot
    if (this.input.mouse.active || this.input.touch.aiming || this.simTick % 3 === 0) {
      this.updateAimVector(false);
    }
    if ((this.touchShootHeld || this.input.touch.aiming) && this.touchAimFireCd <= 0 && p.shells > 0) {
      if (!this.input.touch.aiming) this.aimAtNearestEnemy();
      this.fireFlintlock();
      this.touchAimFiredOnHold = true;
      this.touchAimFireCd = 0.34;
    }

    // 2.5D Platformer Look-Ahead (bias up when grounded, look down when falling)
    const verticalBias = p.vy > 260 ? 55 : -25;
    this.camera.follow(p.x, p.y + verticalBias, p.aimX, 0, 56, dt, 8.0);
    this.updateWingBanner();

    // Claim Seals
    for (let i = this.world.seals.length - 1; i >= 0; i--) {
      const s = this.world.seals[i];
      if (Math.hypot(p.x - s.x, p.y - s.y) < 42) {
        this.progression.seals[s.id] = true;
        this.world.seals.splice(i, 1);
        this.minimapDirty = true;
        this.updateSealBadges();
        this.camera.addShake(12);
        this.loop.triggerHitstop(0.045);
        triggerHaptic('crit');
        this.screenPulse.trigger(s.color, 0.32, 0.28);
        this.fx.spawnRing(s.x, s.y, 110, s.color, 0.45, 5);
        this.fx.spawnBurst(s.x, s.y, s.color, 30, 270);
        this.fx.spawnText(s.x, s.y - 38, `UNLOCKED: ${s.name}!`, s.color, 1.15);
        p.hp = p.maxHp;
        if (s.id === 'dash') {
          p.dashCd = 0;
          p.dashMaxCd = UPGRADED_DASH_CD;
        }
        if (s.id === 'kronos') {
          this.triggerVictory();
          return;
        }
      }
    }

    // Enemies — Squared-distance sleep culling + Staggered 15Hz Line-of-Sight Detection
    for (let i = this.world.enemies.length - 1; i >= 0; i--) {
      const e = this.world.enemies[i];
      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const distSq = dx * dx + dy * dy;
      const activeRange = e.detectRange * 1.55;

      // Far off-screen enemies stay asleep (zero raycasts or AI work!)
      if (!e.alerted && distSq > activeRange * activeRange) {
        continue;
      }

      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.stateTimer = Math.max(0, e.stateTimer - dt);

      // Apply & smoothly damp knockback clamped strictly to enemy platform bounds [minX, maxX]
      if (Math.abs(e.kbX) > 1) {
        e.x = Math.max(e.minX, Math.min(e.maxX, e.x + e.kbX * dt));
        e.kbX *= Math.exp(-12 * dt);
      } else {
        e.kbX = 0;
      }

      const dist = Math.sqrt(distSq);
      const dirToPlayer = dx >= 0 ? 1 : -1;

      // Stagger Line-of-Sight raycasts across frames (15Hz per enemy)
      const inFacingCone = dirToPlayer === e.facing || dist < 120 || e.alerted;
      if (dist <= e.detectRange && inFacingCone) {
        if ((this.simTick + i) % 4 === 0) {
          e.cachedSeesPlayer = hasLineOfSight(e.x, e.y - 8, p.x, p.y - 4, this.solidWalls);
        }
      } else {
        e.cachedSeesPlayer = false;
      }
      const seesPlayer = e.cachedSeesPlayer;

      if (seesPlayer) {
        if (!e.alerted) {
          e.alerted = true;
          this.fx.spawnText(e.x, e.y - 42, 'SPOTTED!', '#fde047', 1.05);
        }
        e.loseSightTimer = 2.6;
      } else if (e.alerted) {
        e.loseSightTimer -= dt;
        if (e.loseSightTimer <= 0 || dist > e.detectRange * 1.45) {
          e.alerted = false;
          e.aiState = 'PATROL';
        }
      }

      if (e.aiState === 'PATROL') {
        if (e.alerted) {
          e.aiState = 'CHASE';
        } else {
          e.x += e.vx * dt;
          if (e.x <= e.minX) {
            e.x = e.minX;
            e.vx = e.patrolSpeed;
          } else if (e.x >= e.maxX) {
            e.x = e.maxX;
            e.vx = -e.patrolSpeed;
          }
          e.facing = e.vx >= 0 ? 1 : -1;
        }
      } else if (e.aiState === 'CHASE') {
        e.facing = dirToPlayer;
        const canStrike =
          seesPlayer &&
          dist <= e.attackRange &&
          Math.abs(dy) < (e.type === 'automaton' ? 128 : 66);

        if (canStrike) {
          e.aiState = 'WINDUP';
          e.stateTimer = e.type === 'automaton' ? 0.46 : 0.34;
          e.dealtHit = false;
          e.vx = 0;
        } else if (Math.abs(dx) > 18) {
          const nextX = e.x + dirToPlayer * e.chaseSpeed * dt;
          if (nextX >= e.minX && nextX <= e.maxX) {
            e.x = nextX;
            e.vx = dirToPlayer * e.chaseSpeed;
          } else {
            e.vx = 0;
          }
        }
      } else if (e.aiState === 'WINDUP') {
        e.facing = dirToPlayer;
        if (e.stateTimer <= 0) {
          e.aiState = 'ATTACK';
          e.stateTimer = 0.22;
          e.dealtHit = false;

          if (e.type === 'sentinel') {
            // Clockwork Sentinel Lunging Halberd Cleave (snappier reach & burst)
            const lungeX = Math.max(e.minX, Math.min(e.maxX, e.x + e.facing * 30));
            e.x = lungeX;
            this.fx.spawnDirectionalSparks(
              e.x + e.facing * 26,
              e.y - 2,
              e.facing > 0 ? 0 : Math.PI,
              1.1,
              '#fb7185',
              12,
              210
            );
          } else {
            // Foundry Automaton Molten Furnace Slam + Ember Orb(s)
            const enraged = e.hp < e.maxHp * 0.5;
            this.camera.addShake(enraged ? 8 : 6);
            this.fx.spawnRing(e.x + e.facing * 18, e.y + 12, enraged ? 82 : 72, '#f97316', 0.32, 4);
            this.fx.spawnBurst(e.x + e.facing * 18, e.y + 6, '#fb923c', enraged ? 18 : 14, 200);
            const aimLen = Math.max(1, dist);
            const nx = dx / aimLen;
            const ny = dy / aimLen;
            const orbX = e.x + e.facing * 18;
            const orbY = e.y - 4;

            if (enraged) {
              // Below 50% HP: 2-orb high/low arc volley!
              this.enemyOrbs.push({
                x: orbX,
                y: orbY - 4,
                vx: nx * 385,
                vy: ny * 385 - 115,
                r: 7.5,
                dmg: 26,
                life: 2.0,
              });
              this.enemyOrbs.push({
                x: orbX,
                y: orbY + 4,
                vx: nx * 395,
                vy: ny * 395 + 18,
                r: 7.5,
                dmg: 26,
                life: 1.9,
              });
            } else {
              this.enemyOrbs.push({
                x: orbX,
                y: orbY,
                vx: nx * 385,
                vy: ny * 385 - 35,
                r: 7.5,
                dmg: 26,
                life: 1.9,
              });
            }
          }
        }
      } else if (e.aiState === 'ATTACK') {
        if (!e.dealtHit && p.invuln <= 0 && p.dashTimer <= 0) {
          const strikeX = e.x + e.facing * (e.type === 'automaton' ? 22 : 38);
          const strikeRadius = e.type === 'automaton' ? 68 : 60;
          if (Math.hypot(p.x - strikeX, p.y - e.y) < strikeRadius) {
            e.dealtHit = true;
            this.damagePlayer(e.type === 'automaton' ? 36 : 30);
            p.vx = e.facing * 355;
            p.vy = -255;
          }
        }
        if (e.stateTimer <= 0) {
          e.aiState = 'COOLDOWN';
          e.stateTimer = e.type === 'automaton' ? (e.hp < e.maxHp * 0.5 ? 0.72 : 0.8) : 0.44;
        }
      } else if (e.aiState === 'COOLDOWN') {
        if (e.stateTimer <= 0) {
          e.aiState = e.alerted ? 'CHASE' : 'PATROL';
          if (!e.alerted) e.vx = e.facing * e.patrolSpeed;
        }
      }

      // Direct body contact knockback
      if (Math.abs(p.x - e.x) < 26 && Math.abs(p.y - e.y) < 32 && p.invuln <= 0 && p.dashTimer <= 0) {
        this.damagePlayer(e.type === 'automaton' ? 24 : 22);
        p.vx = Math.sign(p.x - e.x || 1) * 310;
        p.vy = -245;
      }
    }

    // Automaton Molten Ember Orbs & Rapier-Parried Golden Counter-Orbs
    for (let i = this.enemyOrbs.length - 1; i >= 0; i--) {
      const orb = this.enemyOrbs[i];
      const px = orb.x;
      const py = orb.y;
      orb.life -= dt;
      orb.vy += (orb.friendly ? 60 : 180) * dt;
      orb.x += orb.vx * dt;
      orb.y += orb.vy * dt;

      let remove = orb.life <= 0;
      for (const w of this.solidWalls) {
        if (segmentIntersectsRect(px, py, orb.x, orb.y, w)) {
          remove = true;
          this.fx.spawnBurst(orb.x, orb.y, orb.friendly ? '#fbbf24' : '#f97316', 7, 135);
          break;
        }
      }
      if (!remove && orb.friendly) {
        for (let j = this.world.enemies.length - 1; j >= 0; j--) {
          const e = this.world.enemies[j];
          if (Math.hypot(e.x - orb.x, e.y - orb.y) < 34) {
            this.damageEnemy(e, j, orb.dmg, Math.sign(orb.vx || 1) * 340, true);
            this.fx.spawnRing(orb.x, orb.y, 76, '#fbbf24', 0.3, 4);
            this.fx.spawnBurst(orb.x, orb.y, '#fef08a', 18, 230);
            remove = true;
            break;
          }
        }
      } else if (!remove && Math.hypot(p.x - orb.x, p.y - orb.y) < 22) {
        if (p.invuln <= 0 && p.dashTimer <= 0) {
          this.damagePlayer(orb.dmg);
        }
        remove = true;
      }
      if (remove) this.enemyOrbs.splice(i, 1);
    }

    // Flintlock Bullets — Swept Wall Collision, Destructible Urns, Range Clamp & Anti-Snipe Check
    const tightBounds = this.camera.getVisibleBounds(this.viewW, this.viewH, 24);
    const bulletDmg = Math.round(45 * this.combo.getDamageMult());
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      const prevX = b.x;
      const prevY = b.y;
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      const traveled = Math.hypot(b.x - b.startX, b.y - b.startY);
      const outOfView =
        b.x < tightBounds.minX ||
        b.x > tightBounds.maxX ||
        b.y < tightBounds.minY ||
        b.y > tightBounds.maxY;

      let remove = b.life <= 0 || traveled > MAX_BULLET_RANGE || outOfView;
      if (!remove) {
        for (const pl of this.world.platforms) {
          if (pl.type === 'oneway') continue;
          if (pl.type === 'phaseGate' && p.phaseTimer > 0) continue;
          if (segmentIntersectsRect(prevX, prevY, b.x, b.y, pl)) {
            remove = true;
            this.fx.spawnBurst(b.x, b.y, pl.type === 'phaseGate' ? '#c084fc' : '#fbbf24', 7, 130);
            break;
          }
        }
      }
      if (!remove) {
        const urnRect = this.tmpUrnRect;
        for (let uIdx = this.world.urns.length - 1; uIdx >= 0; uIdx--) {
          const u = this.world.urns[uIdx];
          urnRect.x = u.x - 13;
          urnRect.y = u.y - 16;
          if (segmentIntersectsRect(prevX, prevY, b.x, b.y, urnRect)) {
            this.shatterUrn(u, uIdx);
            remove = true;
            break;
          }
        }
      }
      if (!remove) {
        const enemyRect = this.tmpEnemyRect;
        for (let j = this.world.enemies.length - 1; j >= 0; j--) {
          const e = this.world.enemies[j];
          enemyRect.x = e.x - 24;
          enemyRect.y = e.y - 28;
          if (segmentIntersectsRect(prevX, prevY, b.x, b.y, enemyRect)) {
            if (isEnemyEngageable(p.x, p.y, e.x, e.y, e.detectRange, e.alerted, tightBounds)) {
              this.damageEnemy(e, j, bulletDmg, Math.sign(b.vx || 1) * 260);
            } else {
              this.fx.spawnBurst(b.x, b.y, '#94a3b8', 8, 130);
              this.fx.spawnRing(e.x, e.y, 34, '#94a3b8', 0.22, 2);
              this.fx.spawnText(b.x, b.y - 18, 'OUT OF RANGE', '#94a3b8', 0.85);
            }
            remove = true;
            break;
          }
        }
      }
      if (remove) this.bullets.splice(i, 1);
    }

    this.fx.update(dt);
    const hpPct = Math.round(Math.max(0, (p.hp / p.maxHp) * 100) * 2) * 0.5;
    if (hpPct !== this.lastHpPct) {
      this.lastHpPct = hpPct;
      if (this.hudEls.hp) this.hudEls.hp.style.width = `${hpPct}%`;
    }
    const ammoPct = Math.round((p.shells / p.maxShells) * 1000) / 10;
    if (ammoPct !== this.lastAmmoPct) {
      this.lastAmmoPct = ammoPct;
      if (this.hudEls.ammo) this.hudEls.ammo.style.width = `${ammoPct}%`;
    }
    if (this.touchDashBtn) {
      setButtonCooldownVisual(this.touchDashBtn, 1 - p.dashCd / Math.max(0.01, p.dashMaxCd));
    }
    if (this.touchSlashBtn) {
      setButtonCooldownVisual(this.touchSlashBtn, 1 - p.slashCd / RAPIER_CD);
    }
  }

  private damageEnemy(e: CitadelEnemy, idx: number, dmg: number, knockX = 0, isCrit = false): void {
    e.hp -= dmg;
    e.hitFlash = 0.14;
    e.alerted = true;
    e.loseSightTimer = 3.0;
    if (knockX !== 0) {
      e.kbX = knockX * (e.type === 'automaton' ? 0.65 : 1.0);
    }
    if (e.aiState === 'PATROL') e.aiState = 'CHASE';
    this.fx.spawnText(e.x, e.y - 26, isCrit ? `-${dmg}!` : `-${dmg}`, isCrit ? '#fef08a' : '#fbbf24', isCrit ? 1.12 : 1);
    this.fx.spawnBurst(e.x, e.y, '#f97316', 10, 165);
    if (e.hp <= 0) {
      this.world.enemies.splice(idx, 1);
      this.combo.registerKill();
      this.loop.triggerHitstop(0.035);
      triggerHaptic('crit');
      this.screenPulse.trigger('#fbbf24', 0.2, 0.18);
      this.camera.addShake(9);
      this.fx.spawnRing(e.x, e.y, 58, '#fde047', 0.3, 4);
      this.fx.spawnBurst(e.x, e.y, '#fde047', 22, 240);
      // Drop magnetic HP & Shell orbs
      this.orbs.spawn(e.x - 8, e.y - 4, 'hp', 14);
      this.orbs.spawn(e.x + 8, e.y - 4, 'shell', 1);
      if (e.type === 'automaton') {
        this.orbs.spawn(e.x, e.y - 12, 'hp', 14);
      }
      // Foundry Zephyr Seal resets Dash CD instantly on enemy kill
      if (this.progression.seals.dash) {
        this.player.dashCd = 0;
      }
    } else {
      triggerHaptic(isCrit ? 'crit' : 'hit');
    }
  }

  private damagePlayer(dmg: number): void {
    this.player.hp = Math.max(0, this.player.hp - dmg);
    this.player.invuln = 0.62;
    this.player.hitFlashTimer = 0.14;
    triggerHaptic('damage');
    this.screenPulse.trigger('#ef4444', 0.34, 0.24);
    this.camera.addShake(11);
    this.fx.spawnBurst(this.player.x, this.player.y, '#ef4444', 14, 180);
    if (this.player.hp <= 0) {
      if (this.hudEls.hp) {
        this.lastHpPct = 0;
        this.hudEls.hp.style.width = '0%';
      }
      this.triggerLoopCollapse('HP');
    }
  }

  private updateWingBanner(): void {
    if (!this.hudEls.wing) return;
    const { x, y } = this.player;
    let next: string;
    if (y > 176 && x >= -580 && x <= 600) {
      next = 'SUNKEN CRYPT — DEPTHS';
    } else if (x > 360) {
      next = 'THE FOUNDRY — EAST WING';
    } else if (x < -584 || (x < -360 && y >= -260)) {
      next = 'THE BELFRY — WEST TOWER';
    } else if (y < -260) {
      next = 'ASTRAL OBSERVATORY — APEX SANCTUM';
    } else {
      next = 'GRAND NAVE — CENTRAL SANCTUM';
    }
    if (next !== this.lastWingName) {
      this.lastWingName = next;
      this.hudEls.wing.textContent = next;
    }
  }

  private syncWingBannerLayout(): void {
    const wing = this.hudEls.wing;
    if (!wing) return;
    const objPanel = this.gctx.hudRoot.querySelector<HTMLElement>('.objective-panel');
    const objBottom = objPanel ? objPanel.getBoundingClientRect().bottom : 0;
    const compact = this.viewH <= 520;
    const minTop = compact ? 104 : 110;
    const topPx = objBottom > 40 ? Math.max(minTop, Math.round(objBottom + (compact ? 6 : 10))) : minTop;
    wing.style.top = `${topPx}px`;
    wing.style.fontSize = compact ? '10.5px' : '12px';
    wing.style.padding = compact ? '3px 11px' : '4px 14px';
  }

  /**
   * Bakes ALL static citadel geometry intersecting a 512x512 world chunk ONCE into an offscreen
   * bitmap: room glazes, recessed brick pilasters, arches, banners, stained glass, smelter pit
   * stonework, diegetic signposts, and static stone/foundry/brass-grate platforms.
   */
  private bakeStaticChunk(
    ctx: CanvasRenderingContext2D,
    bounds: { minX: number; maxX: number; minY: number; maxY: number }
  ): void {
    const isLowTier = performanceProfile.getTier() === 'low';
    const interiorPat = worldArt.getPattern(
      ctx,
      'citadel',
      CITADEL_TILES.INTERIOR_BRICK[0],
      CITADEL_TILES.INTERIOR_BRICK[1],
      1
    );

    // 1. Static Room Chambers, Pilasters, Frieze, Arches, Pillar Trim, Banners & Stained Glass
    for (const rm of this.world.rooms) {
      if (rm.x + rm.w < bounds.minX || rm.x > bounds.maxX || rm.y + rm.h < bounds.minY || rm.y > bounds.maxY) {
        continue;
      }
      const visLeft = Math.max(rm.x, bounds.minX);
      const visRight = Math.min(rm.x + rm.w, bounds.maxX);
      const visTop = Math.max(rm.y, bounds.minY);
      const visBottom = Math.min(rm.y + rm.h, bounds.maxY);
      const visW = visRight - visLeft;
      const visH = visBottom - visTop;
      if (visW <= 0 || visH <= 0) continue;

      ctx.fillStyle = rm.tint;
      ctx.fillRect(visLeft, visTop, visW, visH);

      if (rm.decor === 'crypt' && interiorPat) {
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = interiorPat;
        ctx.fillRect(visLeft, visTop, visW, visH);
        ctx.globalAlpha = 1;
      }

      const friezeVisible = rm.y + 31 >= bounds.minY && rm.y <= bounds.maxY;
      const pilTop = Math.max(rm.y + 28, bounds.minY);
      const pilBottom = Math.min(rm.y + rm.h, bounds.maxY);
      const pilH = pilBottom - pilTop;

      if (interiorPat) {
        ctx.fillStyle = interiorPat;
        ctx.globalAlpha = 0.72;
        if (friezeVisible) ctx.fillRect(visLeft, rm.y, visW, 28);
        if (pilH > 0) {
          const firstPilIdx = Math.max(0, Math.floor((bounds.minX - (rm.x + 144) - 32) / 160));
          const maxPilX = Math.min(rm.x + rm.w - 32, bounds.maxX);
          for (let k = firstPilIdx; ; k++) {
            const px = rm.x + 144 + k * 160;
            if (px >= maxPilX) break;
            if (px + 32 < bounds.minX) continue;
            ctx.fillRect(px, pilTop, 32, pilH);
          }
        }
        ctx.globalAlpha = 1;
      } else if (friezeVisible) {
        ctx.fillStyle = 'rgba(16, 13, 28, 0.55)';
        ctx.fillRect(visLeft, rm.y, visW, 28);
      }

      if (friezeVisible) {
        ctx.fillStyle = 'rgba(8, 6, 16, 0.45)';
        ctx.fillRect(visLeft, rm.y + 28, visW, 3);
      }

      const firstBay = Math.max(0, Math.floor((bounds.minX - (rm.x + 80) - 96) / 160));
      const maxBayX = Math.min(rm.x + rm.w - 60, bounds.maxX + 96);
      const showHighDecor = !isLowTier;

      for (let bayIdx = firstBay; ; bayIdx++) {
        const ax = rm.x + 80 + bayIdx * 160;
        if (ax >= maxBayX) break;
        if (ax + 96 < bounds.minX) continue;

        if (showHighDecor) {
          ctx.strokeStyle = 'rgba(186, 178, 224, 0.13)';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(ax - 64, rm.y + rm.h);
          ctx.lineTo(ax - 64, rm.y + 94);
          ctx.arc(ax, rm.y + 94, 64, Math.PI, 0);
          ctx.lineTo(ax + 64, rm.y + rm.h);
          ctx.stroke();

          const pilasterX = ax + 64;
          if (pilasterX + 32 <= rm.x + rm.w - 8 && pilasterX <= bounds.maxX && pilasterX + 32 >= bounds.minX) {
            if (rm.y + 110 >= bounds.minY && rm.y + 78 <= bounds.maxY) {
              worldArt.drawTile(ctx, 'citadel', CITADEL_TILES.PILLAR_TRIM[0], CITADEL_TILES.PILLAR_TRIM[1], pilasterX, rm.y + 78, 32, 32);
            }
            if (
              (rm.decor === 'nave' || rm.decor === 'belfry' || rm.decor === 'foundry' || rm.decor === 'observatory') &&
              bayIdx % 2 === 0 &&
              rm.y + 150 >= bounds.minY &&
              rm.y + 112 <= bounds.maxY
            ) {
              worldArt.drawTile(ctx, 'citadel', CITADEL_TILES.WALL_BANNER[0], CITADEL_TILES.WALL_BANNER[1], pilasterX, rm.y + 112, 32, 38);
            }
          }

          if (rm.decor === 'crypt' && bayIdx % 2 === 0 && rm.y + 92 >= bounds.minY && rm.y + 44 <= bounds.maxY) {
            ctx.globalAlpha = 0.58;
            worldArt.drawTile(ctx, 'citadel', CITADEL_TILES.STAINED_GLASS[0], CITADEL_TILES.STAINED_GLASS[1], ax - 24, rm.y + 44, 48, 48);
            ctx.globalAlpha = 1;
          }
        }
      }

      if (friezeVisible) {
        ctx.font = '900 16px Cinzel, serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(253, 230, 138, 0.22)';
        ctx.fillText(rm.name, rm.x + rm.w / 2, rm.y + 20);
      }
    }

    // 2. Static Smelter Pit Masonry Backdrop & Rising Heat Glow
    const pitX = 640;
    const pitY = 176;
    const pitW = 500;
    const pitH = 364;
    if (!(pitX + pitW < bounds.minX || pitX > bounds.maxX || pitY + pitH < bounds.minY || pitY > bounds.maxY)) {
      const visLeft = Math.max(pitX, bounds.minX);
      const visRight = Math.min(pitX + pitW, bounds.maxX);
      const visTop = Math.max(pitY, bounds.minY);
      const visBottom = Math.min(pitY + pitH, bounds.maxY);
      const visW = visRight - visLeft;
      const visH = visBottom - visTop;
      ctx.fillStyle = 'rgba(34, 10, 8, 0.52)';
      ctx.fillRect(visLeft, visTop, visW, visH);
      if (interiorPat) {
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = interiorPat;
        ctx.fillRect(visLeft, visTop, visW, visH);
        ctx.globalAlpha = 0.66;
        const pilBottom = Math.min(pitY + pitH - 32, bounds.maxY);
        const pilH = pilBottom - visTop;
        if (pilH > 0) {
          if (696 >= bounds.minX && 664 <= bounds.maxX) ctx.fillRect(664, visTop, 32, pilH);
          if (856 >= bounds.minX && 824 <= bounds.maxX) ctx.fillRect(824, visTop, 32, pilH);
          if (1016 >= bounds.minX && 984 <= bounds.maxX) ctx.fillRect(984, visTop, 32, pilH);
        }
        ctx.globalAlpha = 1;
      }
      if (540 >= bounds.minY && 415 <= bounds.maxY) {
        const g = ctx.createLinearGradient(0, 415, 0, 540);
        g.addColorStop(0, 'rgba(234, 88, 12, 0)');
        g.addColorStop(0.65, 'rgba(234, 88, 12, 0.36)');
        g.addColorStop(1, 'rgba(251, 146, 60, 0.82)');
        ctx.fillStyle = g;
        ctx.fillRect(visLeft, 415, visW, 125);
      }
    }

    // 3. Diegetic Signposts (baked once — zero per-frame fillText)
    ctx.font = '800 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    for (const sp of this.world.signposts) {
      if (sp.x + 140 < bounds.minX || sp.x - 140 > bounds.maxX || sp.y + 24 < bounds.minY || sp.y - 24 > bounds.maxY) {
        continue;
      }
      ctx.fillStyle = sp.color;
      ctx.fillText(sp.text, sp.x, sp.y);
    }

    // 4. Static Stone Walls, Foundry Bridges & Brass Grates (baked once — zero per-frame CanvasPattern)
    for (const pl of this.world.platforms) {
      if (pl.type === 'phaseGate') continue;
      if (pl.x + pl.w < bounds.minX || pl.x > bounds.maxX || pl.y + pl.h < bounds.minY || pl.y > bounds.maxY) {
        continue;
      }
      if (pl.type === 'stone') {
        const isCeiling = pl.y <= -680;
        const drew = worldArt.drawTiledWall(
          ctx,
          'citadel',
          pl.x,
          pl.y,
          pl.w,
          pl.h,
          CITADEL_TILES.STONE_BODY,
          isCeiling ? undefined : CITADEL_TILES.STONE_CAP,
          32
        );
        if (!drew) {
          ctx.fillStyle = '#1e1b2e';
          ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
          ctx.fillStyle = '#334155';
          ctx.fillRect(pl.x, pl.y, pl.w, 6);
        }
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(pl.x, pl.y, pl.w, pl.h);
      } else if (pl.type === 'bridge') {
        const drew = worldArt.drawTiledWall(
          ctx,
          'citadel',
          pl.x,
          pl.y,
          pl.w,
          pl.h,
          CITADEL_TILES.FOUNDRY_BODY,
          CITADEL_TILES.FOUNDRY_CAP,
          32
        );
        if (!drew) {
          ctx.fillStyle = '#292524';
          ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
        }
        ctx.strokeStyle = 'rgba(217, 119, 6, 0.72)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(pl.x, pl.y, pl.w, pl.h);
      } else if (pl.type === 'oneway') {
        const grateVisualH = Math.max(pl.h, 22);
        const drew = worldArt.drawTiledWall(
          ctx,
          'citadel',
          pl.x,
          pl.y,
          pl.w,
          grateVisualH,
          CITADEL_TILES.BRASS_GRATE,
          undefined,
          32
        );
        if (!drew) {
          ctx.fillStyle = 'rgba(217, 119, 6, 0.3)';
          ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
          ctx.fillStyle = '#fbbf24';
          ctx.fillRect(pl.x, pl.y, pl.w, 2);
        }
      }
    }
  }

  /** Lightweight dynamic-only pass for animated wall torches & bubbling molten lava (zero ctx.clip). */
  private renderDynamicRoomEffects(
    ctx: CanvasRenderingContext2D,
    bounds: { minX: number; maxX: number; minY: number; maxY: number },
    nowSec: number,
    isLowTier: boolean
  ): void {
    // Animated wall torches (skipped every other bay on 'low' tier for maximum mobile FPS)
    const torchStep = isLowTier ? 2 : 1;
    for (const rm of this.world.rooms) {
      if (rm.x + rm.w < bounds.minX || rm.x > bounds.maxX || rm.y + rm.h < bounds.minY || rm.y > bounds.maxY) {
        continue;
      }
      const firstBay = Math.max(0, Math.floor((bounds.minX - (rm.x + 80) - 96) / 160));
      const maxBayX = Math.min(rm.x + rm.w - 60, bounds.maxX + 96);
      const isTallRoom = rm.h > 480;
      const torchY0 = isTallRoom ? rm.y + 158 : Math.min(rm.y + rm.h - 74, rm.y + 158);
      const torchY1 = isTallRoom ? Math.round(rm.y + rm.h * 0.52) : -99999;
      const torchY2 = isTallRoom ? rm.y + rm.h - 148 : -99999;
      const torchCount = isTallRoom ? 3 : 1;

      for (let bayIdx = firstBay; ; bayIdx++) {
        const ax = rm.x + 80 + bayIdx * 160;
        if (ax >= maxBayX) break;
        if (bayIdx % torchStep !== 0) continue;
        const pilasterX = ax + 64;
        if (pilasterX + 32 > rm.x + rm.w - 8 || pilasterX > bounds.maxX || pilasterX + 32 < bounds.minX) continue;
        for (let ti = 0; ti < torchCount; ti++) {
          const torchY = ti === 0 ? torchY0 : ti === 1 ? torchY1 : torchY2;
          if (torchY <= rm.y + 68 || torchY >= rm.y + rm.h - 38) continue;
          if (torchY + 36 < bounds.minY || torchY - 30 > bounds.maxY) continue;
          const seed = bayIdx + ti * 3;
          const torchTile =
            Math.floor(nowSec * 6.5 + seed) % 2 === 0 ? CITADEL_TILES.TORCH_A : CITADEL_TILES.TORCH_B;
          if (!isLowTier) {
            const flicker = Math.sin(nowSec * 11 + seed * 2.1) * 3;
            ctx.fillStyle = rm.decor === 'crypt' ? 'rgba(192, 132, 252, 0.14)' : 'rgba(251, 146, 60, 0.16)';
            ctx.beginPath();
            ctx.arc(pilasterX + 16, torchY + 8, 28 + flicker, 0, Math.PI * 2);
            ctx.fill();
          }
          worldArt.drawTile(ctx, 'citadel', torchTile[0], torchTile[1], pilasterX, torchY, 32, 32);
        }
      }
    }

    // Animated smelter lava surface (zero ctx.clip — cleanly clamped to pit bounds!)
    const pitX = 640;
    const pitW = 500;
    const lavaY = 508;
    if (
      pitX + pitW >= bounds.minX &&
      pitX <= bounds.maxX &&
      lavaY + 32 >= bounds.minY &&
      lavaY <= bounds.maxY
    ) {
      const tileStep = 32;
      const startCol = Math.max(0, Math.floor((bounds.minX - pitX) / tileStep));
      const pitEndX = pitX + pitW;
      const endX = Math.min(pitEndX, bounds.maxX + tileStep);
      let drewTile = false;
      for (let colIdx = startCol; ; colIdx++) {
        const lx = pitX + colIdx * tileStep;
        if (lx >= endX) break;
        const dw = Math.min(tileStep, pitEndX - lx);
        if (dw <= 0) break;
        const frame = Math.floor(nowSec * 4.2 + colIdx * 0.7) % 2 === 0 ? CITADEL_TILES.LAVA_A : CITADEL_TILES.LAVA_B;
        if (worldArt.drawTile(ctx, 'citadel', frame[0], frame[1], lx, lavaY, dw, 32)) {
          drewTile = true;
        }
      }
      if (!drewTile) {
        ctx.fillStyle = '#ea580c';
        ctx.fillRect(Math.max(pitX, bounds.minX), lavaY, Math.min(pitEndX, bounds.maxX) - Math.max(pitX, bounds.minX), 32);
      }

      if (!isLowTier) {
        for (let e = 0; e < 7; e++) {
          const phase = (nowSec * (0.45 + (e % 3) * 0.12) + e * 0.37) % 1;
          const ex = pitX + 35 + ((e * 73) % (pitW - 70)) + Math.sin(nowSec * 3 + e) * 12;
          const ey = 506 - phase * 110;
          if (ex < bounds.minX || ex > bounds.maxX || ey < bounds.minY || ey > bounds.maxY) continue;
          ctx.fillStyle = `rgba(253, 224, 71, ${(1 - phase) * 0.75})`;
          ctx.fillRect(Math.round(ex), Math.round(ey), 3, 3);
        }
      }
    }
  }

  private render(nowSec: number, renderAlpha = 1): void {
    const ctx = this.gctx.ctx;
    const camX = this.camera.getRenderX(renderAlpha);
    const camY = this.camera.getRenderY(renderAlpha);
    drawCitadelBackdrop(ctx, this.viewW, this.viewH, camX, camY, this.gears, nowSec);

    ctx.save();
    this.camera.applyTransform(ctx, this.viewW, this.viewH, renderAlpha);
    // Batch nearest-neighbor pixel rendering once for the entire world pass
    ctx.imageSmoothingEnabled = false;

    const rawBounds = this.camera.getVisibleBounds(this.viewW, this.viewH, 0, renderAlpha);
    const chunkBounds = this.chunkBoundsScratch;
    chunkBounds.minX = rawBounds.minX;
    chunkBounds.maxX = rawBounds.maxX;
    chunkBounds.minY = rawBounds.minY;
    chunkBounds.maxY = rawBounds.maxY;
    const bounds = this.renderBoundsScratch;
    bounds.minX = rawBounds.minX - 120;
    bounds.maxX = rawBounds.maxX + 120;
    bounds.minY = rawBounds.minY - 120;
    bounds.maxY = rawBounds.maxY + 120;
    const isLowTier = performanceProfile.getTier() === 'low';

    // Re-bake static chunks once when the pixel-art atlas finishes async decode
    if (!this.staticAtlasBaked && worldArt.isAtlasReady('citadel')) {
      this.staticChunks.clear();
      this.staticAtlasBaked = true;
    }

    const chunkTf = this.chunkTransformScratch;
    chunkTf.totalScale = this.camera.lastTotalScale;
    chunkTf.tx = this.camera.lastTx;
    chunkTf.ty = this.camera.lastTy;

    // 1-4. Pre-Baked Static World Chunks (zero thrashing, zero DOMMatrix, zero off-map allocations!)
    this.staticChunks.drawVisible(
      ctx,
      chunkBounds,
      (octx, cb) => this.bakeStaticChunk(octx, cb),
      chunkTf,
      this.citadelStaticBounds
    );

    // Dynamic torches & bubbling smelter lava
    this.renderDynamicRoomEffects(ctx, bounds, nowSec, isLowTier);

    // Dynamic Violet Phase-Gates (only 2-3 in the entire citadel)
    for (let i = 0; i < this.phaseGates.length; i++) {
      const pl = this.phaseGates[i];
      if (pl.x + pl.w < bounds.minX || pl.x > bounds.maxX || pl.y + pl.h < bounds.minY || pl.y > bounds.maxY) {
        continue;
      }
      const phasing = this.player.phaseTimer > 0;
      const pulse = 0.88 + Math.sin(nowSec * 6) * 0.12;
      ctx.globalAlpha = phasing ? 0.26 : pulse;
      ctx.fillStyle = phasing ? 'rgba(192,132,252,0.22)' : 'rgba(168,85,247,0.68)';
      ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
      if (worldArt.isAtlasReady('citadel')) {
        for (let gy = pl.y; gy < pl.y + pl.h; gy += 22) {
          const gh = Math.min(22, pl.y + pl.h - gy);
          worldArt.drawTile(ctx, 'citadel', CITADEL_TILES.PHASE_GATE[0], CITADEL_TILES.PHASE_GATE[1], pl.x, gy, pl.w, gh);
        }
      }
      ctx.strokeStyle = phasing ? 'rgba(232, 121, 249, 0.35)' : '#e879f9';
      ctx.lineWidth = 2;
      ctx.strokeRect(pl.x, pl.y, pl.w, pl.h);
      ctx.globalAlpha = 1;
    }

    // 5. Elemental Seals (frustum culled, zero-blur glow halo)
    for (const s of this.world.seals) {
      if (s.x + 80 < bounds.minX || s.x - 80 > bounds.maxX || s.y + 60 < bounds.minY || s.y - 60 > bounds.maxY) {
        continue;
      }
      const bob = Math.sin(nowSec * 3.5) * 6;
      ctx.save();
      ctx.translate(s.x, s.y + bob);
      ctx.fillStyle = s.color;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 3;
      ctx.rotate(nowSec * 0.8);
      ctx.strokeRect(-14, -14, 28, 28);
      ctx.rotate(-nowSec * 1.6);
      ctx.fillStyle = s.color;
      ctx.fillRect(-8, -8, 16, 16);
      ctx.restore();

      ctx.font = '800 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = s.color;
      ctx.fillText(s.name, s.x, s.y - 26 + bob);
    }

    // 6. Destructible Aether Urns & Magnetic Pickup Orbs (frustum culled)
    for (const u of this.world.urns) {
      if (u.x + 28 < bounds.minX || u.x - 28 > bounds.maxX || u.y + 28 < bounds.minY || u.y - 28 > bounds.maxY) {
        continue;
      }
      drawPixelUrn(ctx, u.x, u.y, u.hitFlash > 0, nowSec);
    }
    this.orbs.render(ctx, nowSec, bounds);

    // 7. Enemies (frustum culled)
    for (const e of this.world.enemies) {
      const pad = e.detectRange + 40;
      if (e.x + pad < bounds.minX || e.x - pad > bounds.maxX || e.y + pad < bounds.minY || e.y - pad > bounds.maxY) {
        continue;
      }
      drawCitadelEnemy(ctx, e, nowSec);
    }

    // 8. Mobile Aim-Assist Target Lock Reticle (zero-blur)
    if (this.lockedTarget && !this.input.mouse.active && settingsStore.getAimAssist()) {
      drawTargetLockReticle(
        ctx,
        this.lockedTarget.x,
        this.lockedTarget.y,
        this.lockedTarget.radius ?? 26,
        '#fbbf24',
        nowSec
      );
    }

    // 9. Dash / Phase / Recoil Ghost Trail + Interpolated Pixel-Art Hero: Seraphina
    this.ghosts.render(ctx);
    const p = this.player;
    const renderPx = p.prevX + (p.x - p.prevX) * renderAlpha;
    const renderPy = p.prevY + (p.y - p.prevY) * renderAlpha;
    const hOpts = this.heroRenderOpts;
    hOpts.vx = p.vx;
    hOpts.vy = p.vy;
    hOpts.onGround = p.onGround;
    hOpts.invuln = p.invuln;
    hOpts.phaseTimer = p.phaseTimer;
    hOpts.slashTimer = p.slashTimer;
    hOpts.dashTimer = p.dashTimer;
    hOpts.attacking = p.slashTimer > 0;
    hOpts.hitFlash = p.hitFlashTimer > 0;
    hOpts.scaleX = p.scaleX;
    hOpts.scaleY = p.scaleY;
    drawSeraphina(ctx, renderPx, renderPy, p.w, p.h, p.facing, p.aimX, p.aimY, nowSec, hOpts);

    // 10. Musket Slugs & Automaton Molten / Parried Counter-Orbs (zero-blur halos)
    for (const b of this.bullets) {
      ctx.fillStyle = 'rgba(245, 158, 11, 0.32)';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const orb of this.enemyOrbs) {
      if (orb.friendly) {
        ctx.fillStyle = 'rgba(251, 191, 36, 0.36)';
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r * 2.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r * 0.52, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(234, 88, 12, 0.32)';
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r * 1.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r * 0.48, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    this.fx.render(ctx, bounds);
    ctx.restore();

    // 11. Screen-Space Impact Pulse & Kill-Streak Combo Badge (positioned cleanly below wing banner)
    this.screenPulse.render(ctx, this.viewW, this.viewH);
    if (this.combo.count >= 2 && this.combo.timer > 0) {
      ctx.save();
      ctx.translate(0, this.viewH <= 520 ? 72 : 68);
      this.combo.renderHud(ctx, this.viewW, this.viewH, nowSec);
      ctx.restore();
    }

    const minimapInterval = performanceProfile.getMinimapInterval();
    if (
      this.minimapDirty ||
      (this.minimapFrame === 0 &&
        (Math.abs(this.player.x - this.lastMiniPx) > 6 || Math.abs(this.player.y - this.lastMiniPy) > 6))
    ) {
      this.lastMiniPx = this.player.x;
      this.lastMiniPy = this.player.y;
      this.renderMinimap();
      this.minimapDirty = false;
    }
    this.minimapFrame = (this.minimapFrame + 1) % minimapInterval;
  }

  private renderMinimap(): void {
    const mini = this.hudEls.miniCanvas;
    const mctx = this.hudEls.miniCtx;
    if (!mini || !mctx) return;

    const mw = mini.width;
    const mh = mini.height;
    mctx.clearRect(0, 0, mw, mh);

    const sx = (mw - 12) / 2540;
    const sy = (mh - 12) / 1276;
    const mx = (wx: number) => 6 + (wx + 1020) * sx;
    const my = (wy: number) => 6 + (wy + 680) * sy;

    for (const rm of this.world.rooms) {
      mctx.fillStyle = 'rgba(255,255,255,0.06)';
      mctx.fillRect(mx(rm.x), my(rm.y), rm.w * sx, rm.h * sy);
    }
    for (const pl of this.world.platforms) {
      mctx.fillStyle = pl.type === 'phaseGate' ? '#c084fc' : pl.type === 'oneway' ? '#d97706' : '#64748b';
      mctx.fillRect(mx(pl.x), my(pl.y), Math.max(2, pl.w * sx), Math.max(2, pl.h * sy));
    }
    for (const s of this.world.seals) {
      mctx.fillStyle = s.color;
      mctx.beginPath();
      mctx.arc(mx(s.x), my(s.y), 3.4, 0, Math.PI * 2);
      mctx.fill();
    }
    mctx.fillStyle = '#ffffff';
    mctx.beginPath();
    mctx.arc(mx(this.player.x), my(this.player.y), 3.5, 0, Math.PI * 2);
    mctx.fill();
  }

  public start(): void {
    this.loop.start();
    if (!this.started) this.loop.setPaused(true);
  }

  public restart(): void {
    this.victoryCleanup?.();
    this.victoryCleanup = null;
    this.victorySlowMo = false;
    this.totalRunElapsed = 0;
    this.loop.resetEffects();
    this.initLoopState();
    this.started = true;
    const modal = this.gctx.hudRoot.querySelector<HTMLElement>('#ac-modal');
    if (modal) modal.style.display = 'none';
    if (isMobilePlatform()) this.ensureTouchControlsMounted();
    this.gctx.setTouchControlsVisible(true);
    this.loop.setPaused(false);
  }

  public setPaused(paused: boolean): void {
    this.loop.setPaused(paused);
  }

  public isPaused(): boolean {
    return this.loop.isPaused();
  }

  public refreshSettings(): void {
    this.staticChunks.clear();
    this.syncControlsLegend();
    this.syncWingBannerLayout();
    if (this.touchMounted && this.mountedMoveStyle !== settingsStore.getMobileControlStyle()) {
      this.teardownTouchControls();
      this.ensureTouchControlsMounted();
    } else {
      applyTouchLayoutToRoot(this.gctx.touchRoot, 'aether-clock', this.gctx.hudRoot);
    }
    if (this.loop.isPaused()) this.loop.renderOnce();
  }

  public resize(viewW: number, viewH: number): void {
    this.viewW = viewW;
    this.viewH = viewH;
    this.minimapDirty = true;
    this.syncWingBannerLayout();
    if (this.loop.isPaused()) this.loop.renderOnce();
  }

  public destroy(): void {
    this.victoryCleanup?.();
    this.victoryCleanup = null;
    this.victorySlowMo = false;
    this.loop.stop();
    this.gctx.setTouchControlsVisible(false);
    this.teardownTouchControls();
    this.ghosts.clear();
    this.orbs.clear();
    this.combo.reset();
    this.screenPulse.clear();
    this.input.destroy();
    this.staticChunks.clear();
    this.smelterHeatGrad = null;
    this.gctx.hudRoot.innerHTML = '';
    this.gctx.touchRoot.innerHTML = '';
  }
}
