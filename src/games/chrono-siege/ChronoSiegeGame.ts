import { drawValleyScreenBackdrop } from '../../engine/BackgroundRenderer';
import { Camera } from '../../engine/Camera';
import {
  ComboTracker,
  drawPixelCrate,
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
import {
  angleDiff,
  clamp,
  distToSegment,
  hasLineOfSight,
  resolveCircleObstacles,
  resolveCircleRects,
  rotateTowards,
  segmentIntersectsRect,
} from '../../engine/Physics';
import { isMobilePlatform } from '../../engine/Platform';
import { drawKaelen, drawSiegeEnemy, drawTelegraphRing } from '../../engine/SpriteRenderer';
import { StaticChunkCache } from '../../engine/StaticChunkCache';
import { SIEGE_TILES, worldArt } from '../../engine/WorldArt';
import type { Circle, GameContext, GameMetadata, IGameInstance, Rect } from '../../engine/types';
import { formatDurationMs } from '../../firebase/LeaderboardService';
import {
  applyTouchLayoutToRoot,
  formatKeyLabel,
  settingsStore,
  type MobileControlStyle,
} from '../../storage/SettingsStore';
import { runVictorySequence } from '../../ui/VictoryOverlay';

type EnemyAIState = 'CHASE' | 'WINDUP' | 'STRIKE' | 'COOLDOWN';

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
  outpostId: number | null;
  aiState: EnemyAIState;
  stateTimer: number;
  strikeAngle: number;
  strikeHit: boolean;
  volleyHeavy: boolean;
  kbX: number;
  kbY: number;
}

interface SupplyCrate {
  x: number;
  y: number;
  r: number;
  hp: number;
  hitFlash: number;
}

interface TreeProp {
  x: number;
  y: number;
  r: number;
  trunkR: number;
  variant: 0 | 1;
}

interface CornerTower {
  x: number;
  y: number;
  size: number;
}

interface BrazierProp {
  x: number;
  y: number;
  outpostId: number;
}

interface BannerProp {
  x: number;
  y: number;
  outpostId: number;
}

interface GroundDecorProp {
  x: number;
  y: number;
  kind: 'rubble' | 'fern';
}

interface PendingExplosion {
  x: number;
  y: number;
  radius: number;
  dmg: number;
  color: string;
  timer: number;
}

interface LightningArc {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
}

const MAX_BOLT_FLIGHT_DIST = 440;
const AIM_ASSIST_CONE_RAD = (22 * Math.PI) / 180;
const MELEE_WINDUP_SEC = 0.38;
const RAIDER_STRIKE_SEC = 0.18;
const BULWARK_STRIKE_SEC = 0.22;
const SIEGE_STATIC_BOUNDS: VisibleBounds = {
  minX: -1180,
  maxX: 1180,
  minY: -1080,
  maxY: 510,
};
const PLATEAU_RECTS: readonly Rect[] = [
  { x: -1160, y: -280, w: 2320, h: 750 }, // Main East-West Valley Wing
  { x: -440, y: -1060, w: 880, h: 780 }, // North Causeway & Keep Plateau
];
const CLIFF_SIDE_SHADOW_RECTS: readonly Rect[] = [
  { x: -1168, y: -280, w: 10, h: 754 },
  { x: 1158, y: -280, w: 10, h: 754 },
  { x: -448, y: -1060, w: 10, h: 780 },
  { x: 438, y: -1060, w: 10, h: 780 },
];
const ROAD_SHADOW_RECTS: readonly Rect[] = [
  { x: -876, y: 34, w: 1752, h: 92 },
  { x: -46, y: -776, w: 92, h: 1122 },
  { x: -59, y: 21, w: 118, h: 118 },
];
const ROAD_RIM_RECTS: readonly Rect[] = [
  { x: -872, y: 37, w: 1744, h: 86 },
  { x: -43, y: -772, w: 86, h: 1114 },
  { x: -54, y: 26, w: 108, h: 108 },
];
const ROAD_COBBLE_RECTS: readonly Rect[] = [
  { x: -870, y: 39, w: 1740, h: 82 },
  { x: -41, y: -770, w: 82, h: 1110 },
  { x: -52, y: 28, w: 104, h: 104 },
];

export const CHRONO_SIEGE_META: GameMetadata = {
  id: 'chrono-siege',
  pageUrl: './chrono-siege.html',
  loadingImage: './assets/loading-chrono-siege.png',
  loadingTip: 'Tip: Shoot past shielded Iron Bulwark Knights, roll behind them with Space, and yank your Tether-Bolt back for 1.5x backstab damage.',
  title: 'Chrono-Siege: The Last Bastion',
  subtitle: 'Tactical Single-Bolt Tether Crossbow RPG',
  genre: 'Tactical Action',
  heroName: 'Kaelen',
  heroRole: 'Valley Tether-Warden',
  accentColor: '#34d399',
  secondaryColor: '#fbbf24',
  description:
    'Wield a single enchanted Tether-Crossbow across a besieged valley. Pin your bolt behind shielded knights, roll to flank, and yank it back for devastating backstabs.',
  highlights: ['Single-Bolt Tether', '1.5x Backstab Yank', 'Outpost Blueprints'],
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
    cornerTowers: CornerTower[];
    outposts: Outpost[];
    braziers: BrazierProp[];
    banners: BannerProp[];
    props: GroundDecorProp[];
    barrels: Array<{ x: number; y: number; r: number }>;
    crates: SupplyCrate[];
    enemies: SiegeEnemy[];
    trees: TreeProp[];
  };
  private treeTrunks: Circle[] = [];
  private touchMounted = false;
  private touchCleanups: Array<() => void> = [];
  private mountedMoveStyle: MobileControlStyle | null = null;
  private touchRollBtn: HTMLElement | null = null;
  private touchYankBtn: HTMLElement | null = null;
  private lastYankHighlight: 'idle' | 'pinned' | 'crit' = 'idle';
  private binds = settingsStore.getAllKeybinds('chrono-siege');
  private hudEls: {
    hp: HTMLElement | null;
    dash: HTMLElement | null;
    legend: HTMLElement | null;
    boltPill: HTMLElement | null;
    opTags: Array<HTMLElement | null>;
    upgLight: HTMLElement | null;
    upgExp: HTMLElement | null;
    traps: HTMLElement | null;
    miniCanvas: HTMLCanvasElement | null;
    miniCtx: CanvasRenderingContext2D | null;
  } = {
    hp: null,
    dash: null,
    legend: null,
    boltPill: null,
    opTags: [null, null, null],
    upgLight: null,
    upgExp: null,
    traps: null,
    miniCanvas: null,
    miniCtx: null,
  };
  private lastHpPct = -1;
  private lastDashPct = -1;
  private minimapFrameCount = 0;
  private minimapDirty = true;
  private lastMiniPx = -99999;
  private lastMiniPy = -99999;
  private simTick = 0;
  private yankCritReady = false;
  private staticChunks = new StaticChunkCache(512, 24);
  private staticAtlasBaked = false;
  private touchShootHeld = false;
  private touchShootDragged = false;
  private touchShootFired = false;
  private chunkBoundsScratch: VisibleBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private chunkTransformScratch = { totalScale: 1, tx: 0, ty: 0 };

  // Reusable zero-GC scratch containers for 60 FPS hot loops
  private tightBoundsScratch: VisibleBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private stepBoundsScratch: VisibleBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private renderBoundsScratch: VisibleBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private aimCandidatesScratch: AimCandidate[] = [];
  private boltHitsScratch: Array<{ enemy: SiegeEnemy; projDist: number }> = [];
  private kaelenOptsScratch = {
    invuln: 0,
    rolling: false,
    moveSpeed: 0,
    attacking: false,
    hitFlash: false,
  };

  // v1.5.0 Combat Juice systems (zero-GC)
  private ghostTrail = new GhostTrail();
  private orbPool = new MagneticOrbPool();
  private combo = new ComboTracker();
  private screenPulse = new ScreenPulse();
  private rollGhostTimer = 0;
  private readonly onCollectOrbBound: (kind: PickupKind, value: number) => void;

  private over = false;
  private started = false;
  private elapsed = 0;
  private victorySlowMo = false;
  private victoryCleanup: (() => void) | null = null;

  private player = {
    x: 0,
    y: 260,
    prevX: 0,
    prevY: 260,
    r: 16,
    vx: 0,
    vy: 0,
    aimX: 0,
    aimY: -1,
    hp: 100,
    maxHp: 100,
    dashCd: 0,
    dashTime: 0,
    knockbackTimer: 0,
    invuln: 0,
    attackAnimTimer: 0,
    hitFlashTimer: 0,
    traps: 2,
    upgrades: { lightning: false, explosive: false },
  };

  private bolt = {
    state: 'LOADED' as 'LOADED' | 'FLYING' | 'PINNED' | 'RECALLING',
    x: 0,
    y: 260,
    prevX: 0,
    prevY: 260,
    startX: 0,
    startY: 260,
    vx: 0,
    vy: 0,
    angle: -Math.PI / 2,
    pinnedTime: 0,
  };

  private placedTraps: Array<{ x: number; y: number; r: number; armed: number }> = [];
  private enemyProjectiles: Array<{ x: number; y: number; vx: number; vy: number; r: number; dmg: number; life: number }> = [];
  private pendingExplosions: PendingExplosion[] = [];
  private lightningArcs: LightningArc[] = [];
  private lockedTarget: AimCandidate | null = null;
  private lockedTargetScratch: AimCandidate = { x: 0, y: 0, priority: 1, radius: 18 };
  private aimCandidatePool: AimCandidate[] = [];

  constructor(context: GameContext) {
    this.gctx = context;
    this.input = new InputManager(context.canvas);
    this.onCollectOrbBound = (kind, value) => this.handleCollectOrb(kind, value);
    this.loop = new GameLoop(
      (dt) => this.step(dt),
      (nowSec, renderAlpha) => this.render(nowSec, renderAlpha),
      (wallDt) => {
        if (this.started && !this.over && !this.victorySlowMo) {
          this.elapsed += wallDt;
        }
      }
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
      boltPill: this.gctx.hudRoot.querySelector<HTMLElement>('#cs-bolt-pill'),
      opTags: [
        this.gctx.hudRoot.querySelector<HTMLElement>('#cs-op-0'),
        this.gctx.hudRoot.querySelector<HTMLElement>('#cs-op-1'),
        this.gctx.hudRoot.querySelector<HTMLElement>('#cs-op-2'),
      ],
      upgLight: this.gctx.hudRoot.querySelector<HTMLElement>('#cs-upg-light'),
      upgExp: this.gctx.hudRoot.querySelector<HTMLElement>('#cs-upg-exp'),
      traps: this.gctx.hudRoot.querySelector<HTMLElement>('#cs-traps'),
      miniCanvas,
      miniCtx: miniCanvas ? miniCanvas.getContext('2d') : null,
    };
    this.gctx.setTouchControlsVisible(false);
    this.syncControlsLegend();
    applyTouchLayoutToRoot(this.gctx.touchRoot, 'chrono-siege', this.gctx.hudRoot);
    if (isMobilePlatform()) {
      this.ensureTouchControlsMounted();
    }
  }

  private teardownTouchControls(): void {
    for (let i = 0; i < this.touchCleanups.length; i++) {
      this.touchCleanups[i]();
    }
    this.touchCleanups.length = 0;
    this.touchRollBtn = null;
    this.touchYankBtn = null;
    this.touchShootHeld = false;
    this.touchShootDragged = false;
    this.touchShootFired = false;
    this.lastYankHighlight = 'idle';
  }

  public ensureTouchControlsMounted(): void {
    const desiredStyle = settingsStore.getMobileControlStyle();
    if (this.touchMounted && this.mountedMoveStyle === desiredStyle) {
      applyTouchLayoutToRoot(this.gctx.touchRoot, 'chrono-siege', this.gctx.hudRoot);
      return;
    }

    this.teardownTouchControls();
    this.touchMounted = true;
    this.mountedMoveStyle = desiredStyle;

    const moveMarkup = createMoveControlMarkup(desiredStyle, 'cs-touch-move', 'moveStick');
    this.gctx.touchRoot.innerHTML = `
      ${moveMarkup}
      <button id="cs-t-shoot" data-control-id="aimStick" class="touch-btn round shoot-btn" aria-label="Shoot Nearest Enemy"><span class="shoot-icon">◎</span><span class="shoot-label">SHOOT</span></button>
      <button id="cs-t-yank" data-control-id="yank" class="touch-btn round" style="background:linear-gradient(135deg,#d97706,#f59e0b);color:#090d16;border-color:#fef3c7;">YANK</button>
      <button id="cs-t-roll" data-control-id="roll" class="touch-btn round" style="background:linear-gradient(135deg,#059669,#10b981);border-color:#a7f3d0;">ROLL</button>
      <button id="cs-t-trap" data-control-id="trap" class="touch-btn round" style="border-color:#34d399;">TRAP</button>
    `;
    const moveControl = this.gctx.touchRoot.querySelector<HTMLElement>('#cs-touch-move');
    const shootBtn = this.gctx.touchRoot.querySelector<HTMLElement>('#cs-t-shoot');
    const yankBtn = this.gctx.touchRoot.querySelector<HTMLElement>('#cs-t-yank');
    const rollBtn = this.gctx.touchRoot.querySelector<HTMLElement>('#cs-t-roll');
    const trapBtn = this.gctx.touchRoot.querySelector<HTMLElement>('#cs-t-trap');
    this.touchRollBtn = rollBtn;
    this.touchYankBtn = yankBtn;
    this.lastYankHighlight = 'idle';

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
            this.touchShootDragged = false;
            this.touchShootFired = false;
            if (this.bolt.state === 'LOADED') {
              const tightBounds = this.getTightVisibleBounds(this.tightBoundsScratch);
              this.aimAtNearestEnemy(tightBounds);
              this.fireBolt();
              this.touchShootFired = true;
            } else if (this.bolt.state === 'PINNED' && this.bolt.pinnedTime > 0.16) {
              this.recallBolt();
              this.touchShootFired = true;
            }
          },
          onDragStart: () => {
            this.touchShootDragged = true;
          },
          onRelease: () => {
            if (
              this.touchShootDragged &&
              !this.touchShootFired &&
              this.started &&
              !this.over &&
              !this.loop.isPaused() &&
              this.bolt.state === 'LOADED'
            ) {
              const tightBounds = this.getTightVisibleBounds(this.tightBoundsScratch);
              this.updateAiming(tightBounds);
              this.fireBolt();
            }
            this.touchShootHeld = false;
            this.touchShootDragged = false;
            this.touchShootFired = false;
          },
        })
      );
    }
    if (yankBtn) {
      this.touchCleanups.push(
        this.input.bindTapButton(yankBtn, () => {
          if (this.started && !this.over && !this.loop.isPaused()) this.recallBolt();
        })
      );
    }
    if (rollBtn) {
      this.touchCleanups.push(
        this.input.bindTapButton(rollBtn, () => {
          if (this.started && !this.over && !this.loop.isPaused()) this.triggerDash();
        })
      );
    }
    if (trapBtn) {
      this.touchCleanups.push(
        this.input.bindTapButton(trapBtn, () => {
          if (this.started && !this.over && !this.loop.isPaused()) this.placeSpikeTrap();
        })
      );
    }
    applyTouchLayoutToRoot(this.gctx.touchRoot, 'chrono-siege', this.gctx.hudRoot);
    this.syncBars(true);
    this.syncYankButton(false);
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

  private createEnemy(
    x: number,
    y: number,
    r: number,
    hp: number,
    type: 'raider' | 'bulwark' | 'golem',
    facing: number,
    attackCd: number,
    detectRange: number,
    outpostId: number | null
  ): SiegeEnemy {
    return {
      x,
      y,
      r,
      hp,
      maxHp: hp,
      type,
      facing,
      hitCd: 0,
      attackCd,
      flash: 0,
      detectRange,
      alerted: false,
      outpostId,
      aiState: 'CHASE',
      stateTimer: 0,
      strikeAngle: facing,
      strikeHit: false,
      volleyHeavy: false,
      kbX: 0,
      kbY: 0,
    };
  }

  private initRun(): void {
    const walls: Rect[] = [
      // Highland Bastion Cliff Perimeter (inverted-T plateau framing dusk valley parallax)
      { x: -1160, y: 426, w: 2320, h: 44 }, // South cliff parapet
      { x: -1160, y: -280, w: 44, h: 750 }, // West cliff parapet
      { x: 1116, y: -280, w: 44, h: 750 }, // East cliff parapet
      { x: -1160, y: -280, w: 764, h: 44 }, // Northwest wing cliff parapet
      { x: 396, y: -280, w: 764, h: 44 }, // Northeast wing cliff parapet
      { x: -440, y: -1060, w: 44, h: 824 }, // North causeway west cliff parapet
      { x: 396, y: -1060, w: 44, h: 824 }, // North causeway east cliff parapet
      { x: -440, y: -1060, w: 880, h: 44 }, // North bastion cliff parapet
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

    const cornerTowers: CornerTower[] = [
      // Outer cliff perimeter corner & elbow bastions
      { x: -1160, y: 426, size: 44 },
      { x: 1116, y: 426, size: 44 },
      { x: -1160, y: -280, size: 44 },
      { x: 1116, y: -280, size: 44 },
      { x: -440, y: -280, size: 44 },
      { x: 396, y: -280, size: 44 },
      { x: -440, y: -1060, size: 44 },
      { x: 396, y: -1060, size: 44 },
      // West Watch corners & gateposts
      { x: -1040, y: -120, size: 36 },
      { x: -1040, y: 260, size: 36 },
      { x: -696, y: -120, size: 36 },
      { x: -696, y: 260, size: 36 },
      // East Mill corners & gateposts
      { x: 1004, y: -120, size: 36 },
      { x: 1004, y: 260, size: 36 },
      { x: 660, y: -120, size: 36 },
      { x: 660, y: 260, size: 36 },
      // North Keep corners & gatehouse pillars
      { x: -280, y: -960, size: 40 },
      { x: 240, y: -960, size: 40 },
      { x: -280, y: -600, size: 40 },
      { x: 240, y: -600, size: 40 },
      { x: -136, y: -600, size: 36 },
      { x: 100, y: -600, size: 36 },
    ];

    const outposts: Outpost[] = [
      { id: 0, name: 'WEST WATCH', x: -870, y: 80, radius: 175, liberated: false, reward: 'lightning' },
      { id: 1, name: 'EAST MILL', x: 870, y: 80, radius: 175, liberated: false, reward: 'explosive' },
      { id: 2, name: 'NORTH KEEP', x: 0, y: -770, radius: 210, liberated: false, reward: 'victory' },
    ];

    const braziers: BrazierProp[] = [
      // West Watch courtyard braziers
      { x: -695, y: -68, outpostId: 0 },
      { x: -695, y: 236, outpostId: 0 },
      { x: -984, y: -68, outpostId: 0 },
      { x: -984, y: 236, outpostId: 0 },
      // East Mill courtyard braziers
      { x: 695, y: -68, outpostId: 1 },
      { x: 695, y: 236, outpostId: 1 },
      { x: 984, y: -68, outpostId: 1 },
      { x: 984, y: 236, outpostId: 1 },
      // North Keep gatehouse & sanctum braziers
      { x: -116, y: -544, outpostId: 2 },
      { x: 116, y: -544, outpostId: 2 },
      { x: -214, y: -896, outpostId: 2 },
      { x: 214, y: -896, outpostId: 2 },
    ];

    const banners: BannerProp[] = [
      // West Watch rampart banners
      { x: -678, y: -102, outpostId: 0 },
      { x: -678, y: 278, outpostId: 0 },
      { x: -1022, y: 80, outpostId: 0 },
      // East Mill rampart banners
      { x: 678, y: -102, outpostId: 1 },
      { x: 678, y: 278, outpostId: 1 },
      { x: 1022, y: 80, outpostId: 1 },
      // North Keep gate & bastion banners
      { x: -118, y: -582, outpostId: 2 },
      { x: 118, y: -582, outpostId: 2 },
      { x: 0, y: -940, outpostId: 2 },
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

    const crates: SupplyCrate[] = [
      { x: -245, y: -75, r: 14, hp: 1, hitFlash: 0 },
      { x: 245, y: -75, r: 14, hp: 1, hitFlash: 0 },
      { x: -610, y: -25, r: 14, hp: 1, hitFlash: 0 },
      { x: 610, y: 185, r: 14, hp: 1, hitFlash: 0 },
      { x: -220, y: -390, r: 14, hp: 1, hitFlash: 0 },
      { x: 220, y: -510, r: 14, hp: 1, hitFlash: 0 },
    ];

    const enemies: SiegeEnemy[] = [
      // Road patrol scouts
      this.createEnemy(-310, -40, 16, 60, 'raider', 0, 0.9, 260, null),
      this.createEnemy(310, 60, 18, 90, 'bulwark', Math.PI, 1.1, 270, null),
      // West Watch garrison (outpostId = 0)
      this.createEnemy(-860, 80, 18, 95, 'bulwark', 0, 1.0, 280, 0),
      this.createEnemy(-930, 10, 15, 55, 'raider', 0, 0.85, 250, 0),
      this.createEnemy(-930, 150, 15, 55, 'raider', 0, 0.85, 250, 0),
      // East Mill garrison (outpostId = 1)
      this.createEnemy(860, 80, 18, 95, 'bulwark', Math.PI, 1.0, 280, 1),
      this.createEnemy(920, 10, 18, 95, 'bulwark', Math.PI, 1.1, 280, 1),
      this.createEnemy(840, 165, 15, 55, 'raider', Math.PI, 0.85, 250, 1),
      // North Approach vanguard
      this.createEnemy(-90, -440, 18, 95, 'bulwark', Math.PI / 2, 1.0, 270, null),
      this.createEnemy(90, -440, 15, 60, 'raider', Math.PI / 2, 0.85, 255, null),
      // North Keep garrison + Boss (outpostId = 2)
      this.createEnemy(0, -820, 28, 280, 'golem', Math.PI / 2, 1.45, 380, 2),
      this.createEnemy(-140, -760, 18, 100, 'bulwark', Math.PI / 2, 1.05, 290, 2),
      this.createEnemy(140, -760, 18, 100, 'bulwark', Math.PI / 2, 1.05, 290, 2),
    ];

    const isInsidePlateau = (x: number, y: number, margin: number): boolean => {
      const inMain =
        x >= -1116 + margin && x <= 1116 - margin && y >= -236 + margin && y <= 426 - margin;
      const inNorth =
        x >= -396 + margin && x <= 396 - margin && y >= -1016 + margin && y <= -200;
      return inMain || inNorth;
    };

    // Place solid forest trees strictly inside the highland plateau & clear of roads, walls, outposts, barrels & spawn
    const trees: TreeProp[] = [];
    for (let i = 0; i < 140 && trees.length < 36; i++) {
      const a = i * 2.39996;
      const d = 240 + ((i * 37) % 860);
      const tx = Math.cos(a) * d;
      const ty = Math.sin(a) * d - 120;
      const r = 24 + (i % 4) * 5;
      const trunkR = Math.round(r * 0.54);

      if (!isInsidePlateau(tx, ty, r + 10)) continue;
      if (Math.abs(tx) < 115 && ty > -820 && ty < 390) continue;
      if (Math.abs(ty - 80) < 110 && Math.abs(tx) < 920) continue;
      if (outposts.some((op) => Math.hypot(tx - op.x, ty - op.y) < op.radius + r + 26)) continue;
      if (walls.some((w) => tx + r > w.x - 16 && tx - r < w.x + w.w + 16 && ty + r > w.y - 16 && ty - r < w.y + w.h + 16)) continue;
      if (barrels.some((br) => Math.hypot(tx - br.x, ty - br.y) < r + br.r + 18)) continue;
      if (crates.some((cr) => Math.hypot(tx - cr.x, ty - cr.y) < r + cr.r + 18)) continue;
      if (enemies.some((en) => Math.hypot(tx - en.x, ty - en.y) < r + en.r + 22)) continue;
      if (trees.some((other) => Math.hypot(tx - other.x, ty - other.y) < r + other.r + 14)) continue;

      trees.push({ x: tx, y: ty, r, trunkR, variant: i % 3 === 0 ? 1 : 0 });
    }

    // Subtle decorative ferns & stone rubble strictly inside the highland plateau
    const props: GroundDecorProp[] = [];
    for (let i = 0; i < 90 && props.length < 34; i++) {
      const a = i * 1.91 + 0.4;
      const d = 175 + ((i * 47) % 880);
      const px = Math.cos(a) * d;
      const py = Math.sin(a) * d - 100;
      if (!isInsidePlateau(px, py, 24)) continue;
      if (Math.abs(px) < 70 && py > -780 && py < 360) continue;
      if (Math.abs(py - 80) < 70 && Math.abs(px) < 890) continue;
      if (outposts.some((op) => Math.hypot(px - op.x, py - op.y) < op.radius + 18)) continue;
      if (walls.some((w) => px + 18 > w.x && px - 18 < w.x + w.w && py + 18 > w.y && py - 18 < w.y + w.h)) continue;
      if (trees.some((tr) => Math.hypot(px - tr.x, py - tr.y) < tr.r + 12)) continue;
      if (crates.some((cr) => Math.hypot(px - cr.x, py - cr.y) < cr.r + 16)) continue;
      props.push({ x: px, y: py, kind: i % 4 === 0 ? 'rubble' : 'fern' });
    }

    this.world = { walls, cornerTowers, outposts, braziers, banners, props, barrels, crates, enemies, trees };
    this.treeTrunks = trees.map((tr) => ({ x: tr.x, y: tr.y, r: tr.trunkR }));
    this.player = {
      x: 0,
      y: 260,
      prevX: 0,
      prevY: 260,
      r: 16,
      vx: 0,
      vy: 0,
      aimX: 0,
      aimY: -1,
      hp: 100,
      maxHp: 100,
      dashCd: 0,
      dashTime: 0,
      knockbackTimer: 0,
      invuln: 0,
      attackAnimTimer: 0,
      hitFlashTimer: 0,
      traps: 2,
      upgrades: { lightning: false, explosive: false },
    };
    this.bolt = {
      state: 'LOADED',
      x: 0,
      y: 260,
      prevX: 0,
      prevY: 260,
      startX: 0,
      startY: 260,
      vx: 0,
      vy: 0,
      angle: -Math.PI / 2,
      pinnedTime: 0,
    };
    this.placedTraps = [];
    this.enemyProjectiles = [];
    this.pendingExplosions = [];
    this.lightningArcs = [];
    this.lockedTarget = null;
    this.lastHpPct = -1;
    this.lastDashPct = -1;
    this.minimapFrameCount = 0;
    this.minimapDirty = true;
    this.lastMiniPx = -99999;
    this.lastMiniPy = -99999;
    this.simTick = 0;
    this.yankCritReady = false;
    this.staticChunks.clear();
    this.staticAtlasBaked = false;
    this.rollGhostTimer = 0;
    this.ghostTrail.clear();
    this.orbPool.clear();
    this.combo.reset();
    this.screenPulse.clear();
    this.fx.clear();
    this.over = false;
    this.elapsed = 0;
    this.camera.snapTo(0, 200);
    this.syncHud();
  }

  private getTightVisibleBounds(out: VisibleBounds = this.tightBoundsScratch, alpha = 1): VisibleBounds {
    const raw = this.camera.getVisibleBounds(this.viewW, this.viewH, 24, alpha);
    out.minX = raw.minX;
    out.maxX = raw.maxX;
    out.minY = raw.minY;
    out.maxY = raw.maxY;
    return out;
  }

  private isInsideBounds(x: number, y: number, bounds: VisibleBounds): boolean {
    return x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY;
  }

  private showModal(result?: { won: boolean }): void {
    this.gctx.setTouchControlsVisible(false);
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
          <div class="modal-grid-item"><strong style="color:#34d399;">🏹 One-Bolt Geometry</strong><br/>Pierces on launch &amp; slices for 1.5x crit on yank recall!</div>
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

  /**
   * Computes earliest obstacle hit fraction t in [0, 1] along segment (x1,y1)->(x2,y2)
   * against solid fortress walls and tree trunks so bolts pin cleanly on surface faces.
   */
  private raycastObstacleT(x1: number, y1: number, x2: number, y2: number): number | null {
    const dx = x2 - x1;
    const dy = y2 - y1;
    let bestT: number | null = null;

    for (const rect of this.world.walls) {
      let tMin = 0;
      let tMax = 1;

      if (Math.abs(dx) < 1e-8) {
        if (x1 < rect.x || x1 > rect.x + rect.w) continue;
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
        if (tMin > tMax) continue;
      }

      if (Math.abs(dy) < 1e-8) {
        if (y1 < rect.y || y1 > rect.y + rect.h) continue;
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
        if (tMin > tMax) continue;
      }

      if (tMax >= 0 && tMin <= 1) {
        const hitT = Math.max(0, tMin);
        if (bestT === null || hitT < bestT) bestT = hitT;
      }
    }

    const segLenSq = dx * dx + dy * dy;
    if (segLenSq > 1e-6) {
      for (const tr of this.world.trees) {
        const rad = tr.trunkR + 3;
        const fx = x1 - tr.x;
        const fy = y1 - tr.y;
        const b = 2 * (fx * dx + fy * dy);
        const c = fx * fx + fy * fy - rad * rad;
        const disc = b * b - 4 * segLenSq * c;
        if (disc < 0) continue;
        const sqrtD = Math.sqrt(disc);
        const t1 = (-b - sqrtD) / (2 * segLenSq);
        const t2 = (-b + sqrtD) / (2 * segLenSq);
        if (t2 >= 0 && t1 <= 1) {
          const hitT = Math.max(0, t1);
          if (bestT === null || hitT < bestT) bestT = hitT;
        }
      }
    }

    return bestT;
  }

  private fireBolt(): void {
    if (this.bolt.state !== 'LOADED') return;
    const p = this.player;
    const tightBounds = this.getTightVisibleBounds();
    const spawnDist = 20;
    const targetX = p.x + p.aimX * spawnDist;
    const targetY = p.y + p.aimY * spawnDist;
    const hitT = this.raycastObstacleT(p.x, p.y, targetX, targetY);

    this.bolt.startX = p.x;
    this.bolt.startY = p.y;
    this.bolt.vx = p.aimX * 1120;
    this.bolt.vy = p.aimY * 1120;
    this.bolt.angle = Math.atan2(p.aimY, p.aimX);
    p.attackAnimTimer = 0.18;
    for (const e of this.world.enemies) e.hitCd = 0;

    if (hitT !== null) {
      const safeDist = Math.max(4, hitT * spawnDist - 2);
      this.bolt.x = p.x + p.aimX * safeDist;
      this.bolt.y = p.y + p.aimY * safeDist;
      this.bolt.prevX = this.bolt.x;
      this.bolt.prevY = this.bolt.y;
      this.bolt.state = 'FLYING';
      this.checkBoltLineHits(p.x, p.y, this.bolt.x, this.bolt.y, 45, false, tightBounds);
      if (this.bolt.state === 'FLYING') {
        this.bolt.state = 'PINNED';
        this.bolt.pinnedTime = 0;
        this.fx.spawnBurst(this.bolt.x, this.bolt.y, '#fbbf24', 10, 140);
      }
    } else {
      this.bolt.x = targetX;
      this.bolt.y = targetY;
      this.bolt.prevX = this.bolt.x;
      this.bolt.prevY = this.bolt.y;
      this.bolt.state = 'FLYING';
      // Ensure point-blank lunging foes between Kaelen and muzzle tip are never skipped
      this.checkBoltLineHits(p.x, p.y, this.bolt.x, this.bolt.y, 45, false, tightBounds);
    }

    this.camera.addShake(5);
    triggerHaptic('light');
    this.fx.spawnBurst(this.bolt.x, this.bolt.y, '#34d399', 10, 160);
    this.syncHud();
  }

  private recallBolt(): void {
    if (this.bolt.state !== 'FLYING' && this.bolt.state !== 'PINNED') return;
    this.player.attackAnimTimer = 0.18;
    if (this.player.upgrades.explosive && this.bolt.state === 'PINNED') {
      const tightBounds = this.getTightVisibleBounds();
      this.triggerShockwave(this.bolt.x, this.bolt.y, 118, 45, '#fbbf24', tightBounds);
    }
    this.bolt.state = 'RECALLING';
    this.bolt.prevX = this.bolt.x;
    this.bolt.prevY = this.bolt.y;
    for (const e of this.world.enemies) e.hitCd = 0;
    triggerHaptic('light');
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
    triggerHaptic('light');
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
    this.player.knockbackTimer = 0;
    this.player.invuln = Math.max(this.player.invuln, 0.28);
    this.player.dashCd = 1.1;
    this.rollGhostTimer = 0.036;
    this.ghostTrail.spawn(
      'kaelen',
      this.player.x,
      this.player.y - 3,
      48,
      HERO_FRAMES.DASH,
      this.player.aimX < -0.02,
      'ghost_emerald',
      0.22
    );
    triggerHaptic('dash');
    this.fx.spawnBurst(this.player.x, this.player.y, '#6ee7b7', 12, 170);
    this.syncBars();
  }

  private handleCollectOrb(kind: PickupKind, value: number): void {
    const p = this.player;
    if (kind === 'hp') {
      const before = p.hp;
      p.hp = Math.min(p.maxHp, p.hp + value);
      const gained = Math.round(p.hp - before);
      this.fx.spawnText(p.x, p.y - 26, gained > 0 ? `+${gained} HP` : 'FULL HP', '#fb7185', 0.95);
      this.syncBars();
    } else if (kind === 'trap') {
      p.traps = Math.min(5, p.traps + value);
      this.fx.spawnText(p.x, p.y - 26, `+${value} TRAP`, '#34d399', 0.95);
      this.syncHud();
    }
    triggerHaptic('light');
  }

  private smashCrate(index: number): void {
    const cr = this.world.crates[index];
    if (!cr) return;
    this.world.crates.splice(index, 1);
    this.camera.addShake(4);
    triggerHaptic('light');
    this.fx.spawnBurst(cr.x, cr.y, '#d97706', 12, 180);
    this.fx.spawnBurst(cr.x, cr.y, '#fde68a', 6, 130);
    this.fx.spawnText(cr.x, cr.y - 20, 'SUPPLIES!', '#fde68a', 0.95);
    this.orbPool.spawn(cr.x - 6, cr.y, 'hp', 18);
    this.orbPool.spawn(cr.x + 6, cr.y, 'trap', 1);
  }

  private hasYankCritLineup(
    px: number,
    py: number,
    bx: number,
    by: number,
    tightBounds: VisibleBounds
  ): boolean {
    if (this.bolt.state !== 'PINNED' && this.bolt.state !== 'FLYING') return false;
    const dx = px - bx;
    const dy = py - by;
    if (dx * dx + dy * dy < 64) return false;
    const recallAngle = Math.atan2(dy, dx);

    for (let i = 0; i < this.world.enemies.length; i++) {
      const e = this.world.enemies[i];
      if (!isEnemyEngageable(this.player.x, this.player.y, e.x, e.y, e.detectRange, e.alerted, tightBounds)) {
        continue;
      }
      if (distToSegment(e.x, e.y, bx, by, px, py) < e.r + 12) {
        if (e.type === 'bulwark' && angleDiff(recallAngle + Math.PI, e.facing) < 0.96) {
          continue;
        }
        return true;
      }
    }
    return false;
  }

  private syncYankButton(critLinedUp: boolean): void {
    const btn = this.touchYankBtn;
    if (!btn) return;
    const state: 'idle' | 'pinned' | 'crit' =
      this.bolt.state === 'PINNED'
        ? critLinedUp
          ? 'crit'
          : 'pinned'
        : this.bolt.state === 'FLYING' && critLinedUp
        ? 'crit'
        : 'idle';
    if (state === this.lastYankHighlight) return;
    this.lastYankHighlight = state;
    btn.classList.toggle('yank-crit', state === 'crit');
    btn.classList.toggle('yank-pinned', state === 'pinned');
  }

  private syncBars(force = false): void {
    const p = this.player;
    const hpPct = Math.round(clamp((p.hp / p.maxHp) * 100, 0, 100) * 2) * 0.5;
    if (force || hpPct !== this.lastHpPct) {
      this.lastHpPct = hpPct;
      if (this.hudEls.hp) this.hudEls.hp.style.width = `${hpPct}%`;
    }
    const dashReady = clamp(1 - p.dashCd / 1.1, 0, 1);
    const dashPct = Math.round(dashReady * 100 * 2) * 0.5;
    if (force || dashPct !== this.lastDashPct) {
      this.lastDashPct = dashPct;
      if (this.hudEls.dash) this.hudEls.dash.style.width = `${dashPct}%`;
    }
    setButtonCooldownVisual(this.touchRollBtn, dashReady);
  }

  private syncHud(): void {
    const pill = this.hudEls.boltPill;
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
      const el = this.hudEls.opTags[i];
      const lib = this.world.outposts[i].liberated;
      if (el) {
        el.style.background = lib ? '#10b981' : 'rgba(30,41,59,0.75)';
        el.style.color = lib ? '#051f15' : '#94a3b8';
        el.style.borderColor = lib ? '#d1fae5' : 'rgba(148,163,184,0.22)';
      }
    }

    const uLight = this.hudEls.upgLight;
    const uExp = this.hudEls.upgExp;
    const traps = this.hudEls.traps;
    if (uLight) {
      uLight.textContent = this.player.upgrades.lightning ? '⚡ LIGHTNING TETHER (ACTIVE)' : '⚡ LIGHTNING (West Watch)';
      uLight.style.color = this.player.upgrades.lightning ? '#38bdf8' : '#64748b';
    }
    if (uExp) {
      uExp.textContent = this.player.upgrades.explosive ? '💥 DETONATOR YANK (ACTIVE)' : '💥 DETONATOR (East Mill)';
      uExp.style.color = this.player.upgrades.explosive ? '#fbbf24' : '#64748b';
    }
    if (traps) traps.textContent = String(this.player.traps);
    this.syncBars(true);
  }

  private alertNearbyEnemies(cx: number, cy: number, radius = 180): void {
    const rSq = radius * radius;
    for (const ally of this.world.enemies) {
      if (ally.alerted) continue;
      const dx = ally.x - cx;
      const dy = ally.y - cy;
      if (dx * dx + dy * dy <= rSq) {
        ally.alerted = true;
        this.fx.spawnText(ally.x, ally.y - ally.r - 22, '!', '#fde047', 1.1);
      }
    }
  }

  private pushAimCandidate(x: number, y: number, priority: number, radius: number): void {
    const idx = this.aimCandidatesScratch.length;
    let c = this.aimCandidatePool[idx];
    if (!c) {
      c = { x, y, priority, radius };
      this.aimCandidatePool[idx] = c;
    } else {
      c.x = x;
      c.y = y;
      c.priority = priority;
      c.radius = radius;
    }
    this.aimCandidatesScratch.push(c);
  }

  /** Pure nearest-enemy auto-lock for the instant 1-tap mobile SHOOT button. */
  private aimAtNearestEnemy(tightBounds: VisibleBounds): void {
    const p = this.player;
    const candidates = this.aimCandidatesScratch;
    candidates.length = 0;

    for (let i = 0; i < this.world.enemies.length; i++) {
      const e = this.world.enemies[i];
      if (!isEnemyEngageable(p.x, p.y, e.x, e.y, e.detectRange, e.alerted, tightBounds)) continue;
      this.pushAimCandidate(e.x, e.y, 1, e.r);
    }
    if (candidates.length === 0) {
      for (let i = 0; i < this.world.barrels.length; i++) {
        const br = this.world.barrels[i];
        if (!this.isInsideBounds(br.x, br.y, tightBounds)) continue;
        this.pushAimCandidate(br.x, br.y, 0.5, br.r);
      }
    }

    const nearest = findNearestTarget(p.x, p.y, candidates, MAX_BOLT_FLIGHT_DIST);
    if (nearest) {
      p.aimX = nearest.aimX;
      p.aimY = nearest.aimY;
      this.lockedTargetScratch.x = nearest.lockedTarget!.x;
      this.lockedTargetScratch.y = nearest.lockedTarget!.y;
      this.lockedTargetScratch.priority = nearest.lockedTarget!.priority ?? 1;
      this.lockedTargetScratch.radius = nearest.lockedTarget!.radius ?? 18;
      this.lockedTarget = this.lockedTargetScratch;
    } else {
      const mv = this.input.touch;
      const mLen = Math.hypot(mv.moveX, mv.moveY);
      if (mLen > 0.2) {
        p.aimX = mv.moveX / mLen;
        p.aimY = mv.moveY / mLen;
      }
      this.lockedTarget = null;
    }
  }

  private updateAiming(tightBounds: VisibleBounds): void {
    const p = this.player;
    const useMobileAim = (isMobilePlatform() || this.touchMounted) && !this.input.mouse.active;

    if (!useMobileAim) {
      // Desktop mouse aiming: 100% pure manual cursor aim
      this.lockedTarget = null;
      if (this.input.mouse.active) {
        const wm = this.camera.screenToWorld(this.input.mouse.x, this.input.mouse.y, this.viewW, this.viewH);
        const len = Math.hypot(wm.x - p.x, wm.y - p.y);
        if (len > 1) {
          p.aimX = (wm.x - p.x) / len;
          p.aimY = (wm.y - p.y) / len;
        }
      }
      return;
    }

    const assistEnabled = settingsStore.getAimAssist();
    const stickActive = this.input.touch.aiming;
    const stickX = this.input.touch.aimX;
    const stickY = this.input.touch.aimY;
    const candidates = this.aimCandidatesScratch;
    candidates.length = 0;

    let hasEngageableEnemy = false;
    for (const e of this.world.enemies) {
      if (!isEnemyEngageable(p.x, p.y, e.x, e.y, e.detectRange, e.alerted, tightBounds)) continue;
      hasEngageableEnemy = true;

      let priority = e.type === 'golem' ? 1.15 : 1.0;

      // Preserve manual override when dragging aimStick PAST a Bulwark's frontal shield to pin a wall behind them
      if (stickActive && e.type === 'bulwark') {
        const angleToPlayer = Math.atan2(p.y - e.y, p.x - e.x);
        const shieldFacingPlayer = angleDiff(angleToPlayer, e.facing) < 1.0;
        if (shieldFacingPlayer) {
          const toEnemyX = e.x - p.x;
          const toEnemyY = e.y - p.y;
          const dist = Math.hypot(toEnemyX, toEnemyY);
          if (dist > 1) {
            const stickDot = clamp((stickX * toEnemyX + stickY * toEnemyY) / dist, -1, 1);
            const stickOffAngle = Math.acos(stickDot);
            // If aiming slightly past the Bulwark's edge (> ~8.5°), let manual aim slip past the shield cleanly
            if (stickOffAngle > 0.15) continue;
          }
          priority = 0.72;
        } else {
          // Exposed Bulwark back is a prime target!
          priority = 1.2;
        }
      }

      this.pushAimCandidate(e.x, e.y, priority, e.r);
    }

    // Include visible nearby explosive barrels at lower priority (and on idle auto-lock only if no enemy is locked)
    if (stickActive || !hasEngageableEnemy) {
      for (const br of this.world.barrels) {
        if (!this.isInsideBounds(br.x, br.y, tightBounds)) continue;
        if (Math.hypot(br.x - p.x, br.y - p.y) > MAX_BOLT_FLIGHT_DIST) continue;
        this.pushAimCandidate(br.x, br.y, 0.55, br.r);
      }
    }

    const res = resolveAimAssist(
      p.x,
      p.y,
      p.aimX,
      p.aimY,
      stickActive,
      stickX,
      stickY,
      candidates,
      assistEnabled,
      AIM_ASSIST_CONE_RAD
    );
    p.aimX = res.aimX;
    p.aimY = res.aimY;
    if (res.lockedTarget) {
      this.lockedTargetScratch.x = res.lockedTarget.x;
      this.lockedTargetScratch.y = res.lockedTarget.y;
      this.lockedTargetScratch.priority = res.lockedTarget.priority;
      this.lockedTargetScratch.radius = res.lockedTarget.radius;
      this.lockedTarget = this.lockedTargetScratch;
    } else {
      this.lockedTarget = null;
    }
  }

  private step(dt: number): void {
    const p = this.player;
    const b = this.bolt;
    if (this.victorySlowMo) {
      p.prevX = p.x;
      p.prevY = p.y;
      b.prevX = b.x;
      b.prevY = b.y;
      for (let i = this.lightningArcs.length - 1; i >= 0; i--) {
        this.lightningArcs[i].life -= dt;
        if (this.lightningArcs[i].life <= 0) this.lightningArcs.splice(i, 1);
      }
      this.ghostTrail.update(dt);
      this.screenPulse.update(dt);
      this.combo.update(dt);
      this.fx.update(dt);
      this.camera.follow(p.x, p.y, 0, 0, 0, dt, 5.0);
      return;
    }
    if (!this.started || this.over) return;
    this.simTick++;

    // Capture previous-tick positions for smooth 60/90/120Hz render interpolation
    p.prevX = p.x;
    p.prevY = p.y;
    b.prevX = b.x;
    b.prevY = b.y;

    p.dashCd = Math.max(0, p.dashCd - dt);
    p.dashTime = Math.max(0, p.dashTime - dt);
    p.knockbackTimer = Math.max(0, p.knockbackTimer - dt);
    p.invuln = Math.max(0, p.invuln - dt);
    p.attackAnimTimer = Math.max(0, p.attackAnimTimer - dt);
    p.hitFlashTimer = Math.max(0, p.hitFlashTimer - dt);

    this.ghostTrail.update(dt);
    this.combo.update(dt);
    this.screenPulse.update(dt);

    const mv = this.input.getMoveVector(this.binds.moveUp, this.binds.moveDown, this.binds.moveLeft, this.binds.moveRight);
    const maxMoveSpeed = 285 * this.combo.getSpeedMult();
    if (p.dashTime <= 0) {
      const accel = p.knockbackTimer > 0 ? 5.5 : 15;
      p.vx += (mv.x * maxMoveSpeed - p.vx) * Math.min(1, dt * accel);
      p.vy += (mv.y * maxMoveSpeed - p.vy) * Math.min(1, dt * accel);
    } else {
      this.rollGhostTimer -= dt;
      if (this.rollGhostTimer <= 0) {
        this.rollGhostTimer = 0.036;
        this.ghostTrail.spawn(
          'kaelen',
          p.x,
          p.y - 3,
          48,
          HERO_FRAMES.DASH,
          p.aimX < -0.02,
          'ghost_emerald',
          0.22
        );
      }
      this.fx.spawnBurst(p.x, p.y, '#10b981', 1, 35);
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    resolveCircleRects(p, this.world.walls);
    resolveCircleObstacles(p, this.treeTrunks);
    resolveCircleObstacles(p, this.world.barrels);
    resolveCircleObstacles(p, this.world.crates);
    resolveCircleRects(p, this.world.walls);

    // Update destructible crate flash timers & magnetic pickup orbs
    for (let i = 0; i < this.world.crates.length; i++) {
      const cr = this.world.crates[i];
      if (cr.hitFlash > 0) cr.hitFlash = Math.max(0, cr.hitFlash - dt);
    }
    this.orbPool.update(dt, p.x, p.y, 175, p.r + 14, this.onCollectOrbBound);

    const tightBounds = this.getTightVisibleBounds(this.tightBoundsScratch);
    if (this.input.mouse.active || this.input.touch.aiming || this.simTick % 3 === 0) {
      this.updateAiming(tightBounds);
    }
    this.camera.follow(p.x, p.y, p.aimX, p.aimY, 62, dt, 8.0);
    const stepBounds = this.getTightVisibleBounds(this.stepBoundsScratch);

    // Throttled 10Hz yank-crit lineup check (moved out of render() hot path)
    if (b.state === 'LOADED' || b.state === 'RECALLING') {
      this.yankCritReady = false;
      this.syncYankButton(false);
    } else if (this.simTick % 6 === 0) {
      this.yankCritReady = this.hasYankCritLineup(p.x, p.y, b.x, b.y, stepBounds);
      this.syncYankButton(this.yankCritReady);
    }

    // Update short-lived lightning tether visual arcs
    for (let i = this.lightningArcs.length - 1; i >= 0; i--) {
      this.lightningArcs[i].life -= dt;
      if (this.lightningArcs[i].life <= 0) this.lightningArcs.splice(i, 1);
    }

    // Staggered barrel chain-reaction detonations
    for (let i = this.pendingExplosions.length - 1; i >= 0; i--) {
      const pe = this.pendingExplosions[i];
      pe.timer -= dt;
      if (pe.timer <= 0) {
        this.pendingExplosions.splice(i, 1);
        this.triggerShockwave(pe.x, pe.y, pe.radius, pe.dmg, pe.color, stepBounds);
      }
    }

    // Tether-Bolt State Machine
    if (b.state === 'LOADED') {
      b.x = p.x + p.aimX * 20;
      b.y = p.y + p.aimY * 20;
      b.angle = Math.atan2(p.aimY, p.aimX);
    } else if (b.state === 'FLYING') {
      const px = b.x;
      const py = b.y;
      let nx = b.x + b.vx * dt;
      let ny = b.y + b.vy * dt;
      let shouldPin = false;

      // Clamp flight to MAX_BOLT_FLIGHT_DIST (440px) from launch point
      const fromStartDist = Math.hypot(nx - b.startX, ny - b.startY);
      if (fromStartDist >= MAX_BOLT_FLIGHT_DIST) {
        const segLen = Math.hypot(nx - px, ny - py);
        if (segLen > 1e-4) {
          const prevDist = Math.hypot(px - b.startX, py - b.startY);
          const remain = Math.max(0, MAX_BOLT_FLIGHT_DIST - prevDist);
          const ratio = Math.min(1, remain / segLen);
          nx = px + (nx - px) * ratio;
          ny = py + (ny - py) * ratio;
        }
        shouldPin = true;
      }

      // Pin early along exact ray if bolt exits visible screen bounds (+24px margin)
      if (!this.isInsideBounds(nx, ny, stepBounds)) {
        const sdx = nx - px;
        const sdy = ny - py;
        let tMax = 1;
        if (sdx > 1e-6 && nx > stepBounds.maxX) tMax = Math.min(tMax, (stepBounds.maxX - px) / sdx);
        else if (sdx < -1e-6 && nx < stepBounds.minX) tMax = Math.min(tMax, (stepBounds.minX - px) / sdx);
        if (sdy > 1e-6 && ny > stepBounds.maxY) tMax = Math.min(tMax, (stepBounds.maxY - py) / sdy);
        else if (sdy < -1e-6 && ny < stepBounds.minY) tMax = Math.min(tMax, (stepBounds.minY - py) / sdy);
        tMax = clamp(tMax, 0, 1);
        nx = clamp(px + sdx * tMax, stepBounds.minX, stepBounds.maxX);
        ny = clamp(py + sdy * tMax, stepBounds.minY, stepBounds.maxY);
        shouldPin = true;
      }

      // Exact wall/tree surface raycast so bolts pin cleanly on surface faces & never tunnel
      const hitT = this.raycastObstacleT(px, py, nx, ny);
      if (hitT !== null) {
        const segLen = Math.hypot(nx - px, ny - py);
        const backOff = segLen > 1 ? Math.min(hitT, 2.5 / segLen) : 0;
        const safeT = Math.max(0, hitT - backOff);
        nx = px + (nx - px) * safeT;
        ny = py + (ny - py) * safeT;
        shouldPin = true;
      }

      b.x = nx;
      b.y = ny;

      // Check barrel/enemy collisions along the unobstructed flight segment first
      this.checkBoltLineHits(px, py, b.x, b.y, 45, false, stepBounds);

      if (b.state === 'FLYING' && shouldPin) {
        b.state = 'PINNED';
        b.pinnedTime = 0;
        this.fx.spawnBurst(b.x, b.y, '#fbbf24', 10, 140);
        this.syncHud();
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
      const stepDist = 1340 * dt;

      if (dist <= Math.max(32, stepDist)) {
        // Final catch sweep ensures foes right in front of Kaelen are sliced before catch
        if (dist > 1) {
          b.angle = Math.atan2(dy, dx);
          this.checkBoltLineHits(px, py, p.x, p.y, 55, true, stepBounds);
        }
        b.x = p.x;
        b.y = p.y;
        b.state = 'LOADED';
        this.fx.spawnBurst(p.x, p.y, '#34d399', 8, 120);
        this.syncHud();
      } else {
        b.angle = Math.atan2(dy, dx);
        b.x += (dx / dist) * stepDist;
        b.y += (dy / dist) * stepDist;
        this.checkBoltLineHits(px, py, b.x, b.y, 55, true, stepBounds);

        if (p.upgrades.lightning && Math.random() < 0.45) {
          for (let i = this.world.enemies.length - 1; i >= 0; i--) {
            const e = this.world.enemies[i];
            if (e.hitCd <= 0 && Math.hypot(e.x - b.x, e.y - b.y) < 98) {
              if (!isEnemyEngageable(p.x, p.y, e.x, e.y, e.detectRange, e.alerted, stepBounds)) {
                e.hitCd = 0.35;
                this.spawnOutOfRangeWard(e);
                continue;
              }
              this.lightningArcs.push({
                x1: b.x,
                y1: b.y,
                x2: e.x,
                y2: e.y,
                life: 0.16,
                maxLife: 0.16,
              });
              const arcDmg = Math.round(24 * this.combo.getDamageMult());
              this.damageEnemy(e, i, arcDmg, false, '#38bdf8');
              e.hitCd = 0.25;
            }
          }
        }
      }
    }

    // Spike Traps
    for (let i = this.placedTraps.length - 1; i >= 0; i--) {
      const tr = this.placedTraps[i];
      tr.armed = Math.max(0, tr.armed - dt);
      if (tr.armed <= 0) {
        for (let j = this.world.enemies.length - 1; j >= 0; j--) {
          const e = this.world.enemies[j];
          if (Math.hypot(e.x - tr.x, e.y - tr.y) < e.r + tr.r) {
            const trapDmg = Math.round(75 * this.combo.getDamageMult());
            this.damageEnemy(e, j, trapDmg, false, '#34d399');
            this.fx.spawnRing(tr.x, tr.y, 55, '#34d399', 0.3, 4);
            this.fx.spawnBurst(tr.x, tr.y, '#34d399', 18, 200);
            triggerHaptic('hit');
            this.placedTraps.splice(i, 1);
            break;
          }
        }
      }
    }

    // Enemies AI & Active Telegraphed Melee / Boss Combat
    const kbDamp = Math.exp(-12 * dt);
    for (let i = this.world.enemies.length - 1; i >= 0; i--) {
      const e = this.world.enemies[i];
      if (Math.abs(e.kbX) > 1 || Math.abs(e.kbY) > 1) {
        e.x += e.kbX * dt;
        e.y += e.kbY * dt;
        e.kbX *= kbDamp;
        e.kbY *= kbDamp;
      } else {
        e.kbX = 0;
        e.kbY = 0;
      }

      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const distSq = dx * dx + dy * dy;
      const sleepR = e.detectRange * 1.65;
      if (!e.alerted && distSq > sleepR * sleepR) {
        continue;
      }

      e.hitCd = Math.max(0, e.hitCd - dt);
      e.flash = Math.max(0, e.flash - dt);
      e.attackCd = Math.max(0, e.attackCd - dt);

      const dist = Math.sqrt(distSq);
      const deaggroDist = Math.max(e.detectRange * 2.0, 560);

      if (dist <= e.detectRange && !e.alerted) {
        e.alerted = true;
        this.fx.spawnText(e.x, e.y - e.r - 22, '!', '#fde047', 1.15);
      } else if (e.alerted && dist > deaggroDist) {
        e.alerted = false;
        e.aiState = 'CHASE';
        e.stateTimer = 0;
        e.strikeHit = false;
      }

      if (!e.alerted) continue;

      const targetA = Math.atan2(dy, dx);

      if (e.type === 'raider') {
        if (e.aiState === 'CHASE') {
          e.facing = rotateTowards(e.facing, targetA, 5.2 * dt);
          if (dist > 34) {
            e.x += Math.cos(e.facing) * 172 * dt;
            e.y += Math.sin(e.facing) * 172 * dt;
          }
          if (dist <= 92 && e.attackCd <= 0 && hasLineOfSight(e.x, e.y, p.x, p.y, this.world.walls)) {
            e.aiState = 'WINDUP';
            e.stateTimer = MELEE_WINDUP_SEC;
            e.strikeAngle = targetA;
            e.facing = targetA;
            e.strikeHit = false;
          }
        } else if (e.aiState === 'WINDUP') {
          if (e.stateTimer > MELEE_WINDUP_SEC * 0.5) {
            e.strikeAngle = rotateTowards(e.strikeAngle, targetA, 2.0 * dt);
            e.facing = e.strikeAngle;
          }
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.aiState = 'STRIKE';
            e.stateTimer = RAIDER_STRIKE_SEC;
            e.strikeHit = false;
            this.fx.spawnDirectionalSparks(e.x, e.y, e.strikeAngle, 1.0, '#fb7185', 10, 220);
          }
        } else if (e.aiState === 'STRIKE') {
          e.facing = e.strikeAngle;
          e.x += Math.cos(e.strikeAngle) * 440 * dt;
          e.y += Math.sin(e.strikeAngle) * 440 * dt;
          if (!e.strikeHit && p.invuln <= 0 && p.dashTime <= 0) {
            const sx = e.x + Math.cos(e.strikeAngle) * 18;
            const sy = e.y + Math.sin(e.strikeAngle) * 18;
            const dSlash = Math.hypot(p.x - sx, p.y - sy);
            const dCenter = Math.hypot(p.x - e.x, p.y - e.y);
            const angToP = Math.atan2(p.y - e.y, p.x - e.x);
            if (
              ((dSlash < p.r + e.r + 18 && angleDiff(angToP, e.strikeAngle) < 1.15) || dCenter < p.r + e.r + 6) &&
              hasLineOfSight(e.x, e.y, p.x, p.y, this.world.walls)
            ) {
              e.strikeHit = true;
              this.damagePlayer(24, Math.cos(e.strikeAngle) * 260, Math.sin(e.strikeAngle) * 260);
              this.fx.spawnDirectionalSparks(p.x, p.y, e.strikeAngle, 0.8, '#fef08a', 10, 200);
            }
          }
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.aiState = 'COOLDOWN';
            e.stateTimer = 0.5;
            e.attackCd = 0.85;
          }
        } else {
          // COOLDOWN recovery
          e.facing = rotateTowards(e.facing, targetA, 2.2 * dt);
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) e.aiState = 'CHASE';
        }
      } else if (e.type === 'bulwark') {
        if (e.aiState === 'CHASE') {
          e.facing = rotateTowards(e.facing, targetA, 1.65 * dt);
          if (dist > 44) {
            e.x += Math.cos(e.facing) * 96 * dt;
            e.y += Math.sin(e.facing) * 96 * dt;
          }
          // Only trigger shield-bash when player is in front of shield, preserving rear-flank feel!
          if (
            dist <= 80 &&
            e.attackCd <= 0 &&
            angleDiff(e.facing, targetA) < 1.05 &&
            hasLineOfSight(e.x, e.y, p.x, p.y, this.world.walls)
          ) {
            e.aiState = 'WINDUP';
            e.stateTimer = MELEE_WINDUP_SEC;
            e.strikeAngle = e.facing;
            e.strikeHit = false;
          }
        } else if (e.aiState === 'WINDUP') {
          if (e.stateTimer > MELEE_WINDUP_SEC * 0.55) {
            e.facing = rotateTowards(e.facing, targetA, 0.55 * dt);
            e.strikeAngle = e.facing;
          }
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.aiState = 'STRIKE';
            e.stateTimer = BULWARK_STRIKE_SEC;
            e.strikeHit = false;
            const slamX = e.x + Math.cos(e.strikeAngle) * 24;
            const slamY = e.y + Math.sin(e.strikeAngle) * 24;
            this.fx.spawnRing(slamX, slamY, 64, '#fbbf24', 0.36, 5);
            this.fx.spawnBurst(slamX, slamY, '#f59e0b', 16, 220);
            this.camera.addShake(8);
          }
        } else if (e.aiState === 'STRIKE') {
          if (e.stateTimer > BULWARK_STRIKE_SEC * 0.45) {
            e.x += Math.cos(e.strikeAngle) * 185 * dt;
            e.y += Math.sin(e.strikeAngle) * 185 * dt;
          }
          if (!e.strikeHit && p.invuln <= 0 && p.dashTime <= 0) {
            const slamX = e.x + Math.cos(e.strikeAngle) * 24;
            const slamY = e.y + Math.sin(e.strikeAngle) * 24;
            if (
              Math.hypot(p.x - slamX, p.y - slamY) < 56 + p.r &&
              hasLineOfSight(e.x, e.y, p.x, p.y, this.world.walls)
            ) {
              e.strikeHit = true;
              const kdx = p.x - e.x;
              const kdy = p.y - e.y;
              const klen = Math.hypot(kdx, kdy);
              const kx = klen > 1 ? kdx / klen : Math.cos(e.strikeAngle);
              const ky = klen > 1 ? kdy / klen : Math.sin(e.strikeAngle);
              this.damagePlayer(30, kx * 640, ky * 640, 0.16);
              this.fx.spawnText(p.x, p.y - 34, 'SHIELD BASH!', '#fbbf24', 1.0);
            }
          }
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.aiState = 'COOLDOWN';
            e.stateTimer = 0.62;
            e.attackCd = 1.25;
          }
        } else {
          // COOLDOWN: slow turn creates crisp backstab flanking window
          e.facing = rotateTowards(e.facing, targetA, 0.85 * dt);
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) e.aiState = 'CHASE';
        }
      } else {
        // Siege Golem (Boss)
        e.facing = rotateTowards(e.facing, targetA, 3.8 * dt);
        if (dist > 145) {
          e.x += Math.cos(e.facing) * 78 * dt;
          e.y += Math.sin(e.facing) * 78 * dt;
        }
        if (e.attackCd <= 0 && dist <= e.detectRange * 1.25) {
          e.attackCd = 1.45;
          // Alternating 3-boulder / 5-boulder volley dealing 26 dmg per boulder at speed 335
          const halfCount = e.volleyHeavy ? 2 : 1;
          const stepAngle = e.volleyHeavy ? 0.21 : 0.27;
          e.volleyHeavy = !e.volleyHeavy;
          for (let k = -halfCount; k <= halfCount; k++) {
            const a = e.facing + k * stepAngle;
            this.enemyProjectiles.push({
              x: e.x,
              y: e.y,
              vx: Math.cos(a) * 335,
              vy: Math.sin(a) * 335,
              r: 9,
              dmg: 26,
              life: 2.4,
            });
          }
          this.fx.spawnBurst(e.x + Math.cos(e.facing) * 20, e.y + Math.sin(e.facing) * 20, '#f97316', 14, 190);
          // Close-range seismic slam if player hugs the Boss
          if (dist < 84) {
            this.fx.spawnRing(e.x, e.y, 92, '#f97316', 0.4, 6);
            this.camera.addShake(11);
            if (p.invuln <= 0 && p.dashTime <= 0 && hasLineOfSight(e.x, e.y, p.x, p.y, this.world.walls)) {
              const klen = Math.max(1, dist);
              this.damagePlayer(34, ((p.x - e.x) / klen) * 620, ((p.y - e.y) / klen) * 620, 0.16);
            }
          }
        }
      }

      // Soft squad separation staggered at 20Hz with squared-distance fast reject
      if ((this.simTick + i) % 3 === 0) {
        for (let j = 0; j < this.world.enemies.length; j++) {
          if (j === i) continue;
          const other = this.world.enemies[j];
          const sdx = e.x - other.x;
          const sdy = e.y - other.y;
          const minSep = e.r + other.r + 2;
          const sdSq = sdx * sdx + sdy * sdy;
          if (sdSq > 0.0001 && sdSq < minSep * minSep) {
            const sd = Math.sqrt(sdSq);
            const push = (minSep - sd) * 0.45;
            e.x += (sdx / sd) * push;
            e.y += (sdy / sd) * push;
          }
        }
      }

      resolveCircleRects(e, this.world.walls);
      resolveCircleObstacles(e, this.treeTrunks);
      resolveCircleObstacles(e, this.world.barrels);
      resolveCircleObstacles(e, this.world.crates);

      // Re-measure post-movement distance for accurate contact damage
      const postDist = Math.hypot(p.x - e.x, p.y - e.y);
      if (postDist < p.r + e.r && p.invuln <= 0 && p.dashTime <= 0) {
        const contactDmg = e.type === 'golem' ? 34 : e.type === 'bulwark' ? 22 : 20;
        const klen = Math.max(1, postDist);
        const knock = e.type === 'golem' ? 560 : e.type === 'bulwark' ? 360 : 220;
        if (e.type === 'golem') {
          this.fx.spawnRing(e.x, e.y, 76, '#f97316', 0.34, 5);
        }
        this.damagePlayer(contactDmg, ((p.x - e.x) / klen) * knock, ((p.y - e.y) / klen) * knock, e.type === 'golem' ? 0.14 : 0.06);
      }
    }

    // Enemy Boulders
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
          this.fx.spawnBurst(ep.x, ep.y, '#fb923c', 6, 120);
          break;
        }
      }
      if (!dead) {
        for (const tr of this.world.trees) {
          if (Math.hypot(ep.x - tr.x, ep.y - tr.y) < tr.trunkR + ep.r) {
            dead = true;
            this.fx.spawnBurst(ep.x, ep.y, '#fb923c', 6, 120);
            break;
          }
        }
      }
      if (!dead && Math.hypot(p.x - ep.x, p.y - ep.y) < p.r + ep.r) {
        if (p.invuln <= 0 && p.dashTime <= 0) {
          const blen = Math.max(1, Math.hypot(ep.vx, ep.vy));
          this.damagePlayer(ep.dmg, (ep.vx / blen) * 280, (ep.vy / blen) * 280, 0.08);
        }
        dead = true;
      }
      if (dead) this.enemyProjectiles.splice(i, 1);
    }

    // Outpost Liberation (tied strictly to outpost garrison elimination so kiting cannot cheese liberation!)
    for (const op of this.world.outposts) {
      if (op.liberated) continue;
      const garrisonAlive = this.world.enemies.some((e) => e.outpostId === op.id);
      if (!garrisonAlive) {
        op.liberated = true;
        p.hp = p.maxHp;
        p.traps = Math.min(5, p.traps + 2);
        this.camera.addShake(14);
        triggerHaptic('crit');
        this.screenPulse.trigger('#34d399', 0.36, 0.34);
        this.fx.spawnRing(op.x, op.y, 170, '#34d399', 0.5, 5);
        this.fx.spawnBurst(op.x, op.y, '#34d399', 36, 290);

        if (op.reward === 'lightning') {
          p.upgrades.lightning = true;
          this.fx.spawnText(op.x, op.y - 32, 'WEST WATCH FREED! +LIGHTNING TETHER', '#38bdf8', 1.15);
        } else if (op.reward === 'explosive') {
          p.upgrades.explosive = true;
          this.fx.spawnText(op.x, op.y - 32, 'EAST MILL FREED! +DETONATOR YANK', '#fbbf24', 1.15);
        } else {
          this.fx.spawnText(op.x, op.y - 32, 'NORTH KEEP FREED!', '#34d399', 1.2);
        }

        this.minimapDirty = true;
        this.syncHud();
        if (this.world.outposts.every((o) => o.liberated)) {
          this.endRun(true);
          return;
        }
      }
    }

    this.fx.update(dt);
    this.syncBars();
  }

  private spawnOutOfRangeWard(e: SiegeEnemy): void {
    this.fx.spawnText(e.x, e.y - e.r - 12, 'OUT OF RANGE', '#93c5fd', 0.95);
    this.fx.spawnBurst(e.x, e.y, '#7dd3fc', 10, 140);
    this.fx.spawnRing(e.x, e.y, e.r + 14, '#7dd3fc', 0.25, 2.5);
  }

  private checkBoltLineHits(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    baseDmg: number,
    isRecall: boolean,
    tightBounds: VisibleBounds
  ): void {
    // 1. Check Alchemical Barrels & Destructible Supply Crates inside visible bounds
    for (let i = this.world.barrels.length - 1; i >= 0; i--) {
      const br = this.world.barrels[i];
      if (!this.isInsideBounds(br.x, br.y, tightBounds)) continue;
      if (distToSegment(br.x, br.y, x1, y1, x2, y2) < 24) {
        this.world.barrels.splice(i, 1);
        this.triggerShockwave(br.x, br.y, 148, 95, '#f97316', tightBounds);
      }
    }

    for (let i = this.world.crates.length - 1; i >= 0; i--) {
      const cr = this.world.crates[i];
      if (!this.isInsideBounds(cr.x, cr.y, tightBounds)) continue;
      if (distToSegment(cr.x, cr.y, x1, y1, x2, y2) < cr.r + 10) {
        this.smashCrate(i);
      }
    }

    // 2. Collect enemy hits sorted by travel distance from (x1, y1) so front shields/wards block before piercing
    const hits = this.boltHitsScratch;
    hits.length = 0;
    const segDx = x2 - x1;
    const segDy = y2 - y1;
    const segLen = Math.hypot(segDx, segDy);
    const boltAngle = segLen > 1e-4 ? Math.atan2(segDy, segDx) : this.bolt.angle;

    for (const e of this.world.enemies) {
      if (e.hitCd > 0) continue;
      if (distToSegment(e.x, e.y, x1, y1, x2, y2) < e.r + 10) {
        const proj = segLen > 1e-4 ? ((e.x - x1) * segDx + (e.y - y1) * segDy) / segLen : 0;
        hits.push({ enemy: e, projDist: proj });
      }
    }
    hits.sort((a, b) => a.projDist - b.projDist);

    const p = this.player;
    for (const hit of hits) {
      const e = hit.enemy;
      const idx = this.world.enemies.indexOf(e);
      if (idx === -1 || e.hitCd > 0) continue;

      if (!isEnemyEngageable(p.x, p.y, e.x, e.y, e.detectRange, e.alerted, tightBounds)) {
        e.hitCd = 0.28;
        this.spawnOutOfRangeWard(e);
        if (!isRecall) {
          this.bolt.x = x1;
          this.bolt.y = y1;
          this.bolt.state = 'PINNED';
          this.bolt.pinnedTime = 0;
          this.syncHud();
          break;
        }
        continue;
      }

      e.hitCd = 0.25;

      let blocked = false;
      if (e.type === 'bulwark') {
        if (angleDiff(boltAngle + Math.PI, e.facing) < 0.96) blocked = true;
      }

      if (blocked) {
        e.alerted = true;
        this.alertNearbyEnemies(e.x, e.y, 180);
        this.fx.spawnText(e.x, e.y - 26, 'SHIELD BLOCK! FLANK & YANK', '#94a3b8');
        this.fx.spawnBurst(e.x, e.y, '#e2e8f0', 8, 130);
        if (!isRecall) {
          const pinX = e.x + Math.cos(e.facing) * (e.r + 10);
          const pinY = e.y + Math.sin(e.facing) * (e.r + 10);
          const blockedByWall = this.raycastObstacleT(e.x, e.y, pinX, pinY) !== null;
          this.bolt.x = blockedByWall ? x1 : pinX;
          this.bolt.y = blockedByWall ? y1 : pinY;
          this.bolt.state = 'PINNED';
          this.bolt.pinnedTime = 0;
          this.syncHud();
          break;
        }
      } else {
        const comboMult = this.combo.getDamageMult();
        const dmg = isRecall ? Math.round(baseDmg * 1.5 * comboMult) : Math.round(baseDmg * comboMult);
        const kbMag = isRecall ? 380 : 250;
        this.damageEnemy(
          e,
          idx,
          dmg,
          isRecall,
          isRecall ? '#fbbf24' : '#34d399',
          Math.cos(boltAngle) * kbMag,
          Math.sin(boltAngle) * kbMag
        );
      }
    }
  }

  private triggerShockwave(
    cx: number,
    cy: number,
    radius: number,
    dmg: number,
    color: string,
    tightBounds: VisibleBounds
  ): void {
    this.camera.addShake(15);
    triggerHaptic('crit');
    this.screenPulse.trigger(color, 0.28, 0.24);
    this.fx.spawnRing(cx, cy, radius, color, 0.38, 6);
    this.fx.spawnBurst(cx, cy, color, 30, 280);
    this.fx.spawnText(cx, cy - 22, 'DETONATED!', color, 1.2);

    // Chain-detonate nearby visible alchemical barrels safely via staggered queue
    for (let i = this.world.barrels.length - 1; i >= 0; i--) {
      const br = this.world.barrels[i];
      if (!this.isInsideBounds(br.x, br.y, tightBounds)) continue;
      if (Math.hypot(br.x - cx, br.y - cy) <= radius + br.r) {
        this.world.barrels.splice(i, 1);
        this.pendingExplosions.push({
          x: br.x,
          y: br.y,
          radius: 148,
          dmg: 95,
          color: '#f97316',
          timer: 0.1,
        });
      }
    }

    // Smash nearby visible supply crates caught in the blast
    for (let i = this.world.crates.length - 1; i >= 0; i--) {
      const cr = this.world.crates[i];
      if (!this.isInsideBounds(cr.x, cr.y, tightBounds)) continue;
      if (Math.hypot(cr.x - cx, cr.y - cy) <= radius + cr.r) {
        this.smashCrate(i);
      }
    }

    // Damage only visible engageable enemies (ward off-screen/out-of-aggro foes)
    const p = this.player;
    const scaledDmg = Math.round(dmg * this.combo.getDamageMult());
    for (let i = this.world.enemies.length - 1; i >= 0; i--) {
      const e = this.world.enemies[i];
      const dist = Math.hypot(e.x - cx, e.y - cy);
      if (dist <= radius + e.r) {
        if (!isEnemyEngageable(p.x, p.y, e.x, e.y, e.detectRange, e.alerted, tightBounds)) {
          this.spawnOutOfRangeWard(e);
          continue;
        }
        const nx = dist > 1 ? (e.x - cx) / dist : 0;
        const ny = dist > 1 ? (e.y - cy) / dist : -1;
        this.damageEnemy(e, i, scaledDmg, false, color, nx * 420, ny * 420);
      }
    }
  }

  private damageEnemy(
    e: SiegeEnemy,
    idx: number,
    dmg: number,
    isBackstab: boolean,
    color: string,
    kbX = 0,
    kbY = 0
  ): void {
    e.hp -= dmg;
    e.flash = 0.14;
    e.alerted = true;
    if (kbX !== 0 || kbY !== 0) {
      const kbResist = e.type === 'golem' ? 0.42 : e.type === 'bulwark' ? 0.78 : 1.0;
      e.kbX += kbX * kbResist;
      e.kbY += kbY * kbResist;
    }
    this.alertNearbyEnemies(e.x, e.y, 180);
    this.fx.spawnText(e.x, e.y - 24, isBackstab ? `CRIT ${dmg}!` : `${dmg}`, color, isBackstab ? 1.24 : 1);
    this.fx.spawnBurst(e.x, e.y, color, isBackstab ? 14 : 9, isBackstab ? 210 : 150);

    if (e.hp <= 0) {
      this.world.enemies.splice(idx, 1);
      this.minimapDirty = true;
      this.combo.registerKill();
      this.loop.triggerHitstop(e.type === 'golem' ? 0.048 : 0.036);
      triggerHaptic('crit');
      this.screenPulse.trigger('#fbbf24', e.type === 'golem' ? 0.34 : 0.22, 0.22);
      this.camera.addShake(e.type === 'golem' ? 14 : 7);
      this.fx.spawnBurst(e.x, e.y, '#ef4444', 20, 220);

      // Slain foes drop glowing magnetic HP & trap orbs!
      if (e.type === 'golem') {
        this.orbPool.spawn(e.x - 14, e.y, 'hp', 14);
        this.orbPool.spawn(e.x + 14, e.y, 'hp', 14);
        this.orbPool.spawn(e.x, e.y - 12, 'trap', 1);
      } else {
        this.orbPool.spawn(e.x, e.y, 'hp', 10);
        if (Math.random() < 0.55) {
          this.orbPool.spawn(e.x + 8, e.y - 6, 'trap', 1);
        }
      }
    } else if (isBackstab) {
      this.loop.triggerHitstop(0.036);
      triggerHaptic('crit');
      this.screenPulse.trigger('#fbbf24', 0.22, 0.18);
    } else {
      triggerHaptic('hit');
    }
  }

  private damagePlayer(dmg: number, knockVx = 0, knockVy = 0, knockDuration = 0): void {
    this.player.hp = Math.max(0, this.player.hp - dmg);
    this.player.invuln = 0.6;
    this.player.hitFlashTimer = 0.14;
    if (knockVx !== 0 || knockVy !== 0) {
      this.player.vx = knockVx;
      this.player.vy = knockVy;
      this.player.knockbackTimer = Math.max(this.player.knockbackTimer, knockDuration);
    }
    this.camera.addShake(11);
    triggerHaptic('damage');
    this.screenPulse.trigger('#fb7185', 0.34, 0.24);
    this.fx.spawnText(this.player.x, this.player.y - 26, `-${dmg}`, '#fb7185', 1.1);
    this.fx.spawnBurst(this.player.x, this.player.y, '#ef4444', 14, 180);
    this.syncBars();
    if (this.player.hp <= 0) this.endRun(false);
  }

  private endRun(won: boolean): void {
    if (this.over) return;
    this.over = true;
    this.lockedTarget = null;
    this.gctx.setTouchControlsVisible(false);

    if (!won) {
      this.loop.setPaused(true);
      this.gctx.recordRunResult(false, undefined, this.elapsed, true);
      this.showModal({ won: false });
      return;
    }

    this.victorySlowMo = true;
    this.enemyProjectiles.length = 0;
    this.pendingExplosions.length = 0;
    const elapsedMs = Math.max(3000, Math.round(this.elapsed * 1000));
    this.gctx.recordRunResult(true, formatDurationMs(elapsedMs), this.elapsed, true);

    // Triumphant emerald & gold Bastion liberation shockwaves & bursts for the 2.4s slow-mo showcase
    this.camera.addShake(16);
    this.fx.spawnRing(this.player.x, this.player.y, 220, '#34d399', 0.65, 6);
    this.fx.spawnRing(this.player.x, this.player.y, 155, '#fbbf24', 0.52, 5);
    this.fx.spawnBurst(this.player.x, this.player.y, '#34d399', 42, 310);
    this.fx.spawnBurst(this.player.x, this.player.y, '#fbbf24', 32, 260);
    this.fx.spawnText(this.player.x, this.player.y - 42, 'BASTION LIBERATED!', '#fde68a', 1.35);

    this.victoryCleanup?.();
    this.victoryCleanup = runVictorySequence({
      gameId: 'chrono-siege',
      realmTitle: 'Chrono-Siege: The Last Bastion',
      accentColor: '#34d399',
      elapsedMs,
      subtitle: 'All 3 Valley Outposts liberated and the Siege Golem vanquished!',
      loop: this.loop,
      setTouchVisible: (v) => this.gctx.setTouchControlsVisible(v),
      onPlayAgain: () => this.restart(),
      onExitToMenu: () => this.gctx.onExitToMenu(),
    });
  }

  private drawEnemyMeleeTelegraph(ctx: CanvasRenderingContext2D, e: SiegeEnemy): void {
    if (!e.alerted || e.type === 'golem') return;

    if (e.aiState === 'WINDUP') {
      const prog = clamp(1 - e.stateTimer / MELEE_WINDUP_SEC, 0, 1);
      if (e.type === 'raider') {
        drawTelegraphRing(ctx, e.x, e.y, e.r + 22, prog, '#fb7185');
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(e.strikeAngle);
        ctx.fillStyle = `rgba(251, 113, 133, ${0.14 + prog * 0.22})`;
        ctx.strokeStyle = `rgba(254, 240, 138, ${0.35 + prog * 0.55})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(8, 0);
        ctx.arc(0, 0, 26 + prog * 52, -0.58, 0.58);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        // Bulwark heavy shield-bash slam ground telegraph
        const slamX = e.x + Math.cos(e.strikeAngle) * 24;
        const slamY = e.y + Math.sin(e.strikeAngle) * 24;
        drawTelegraphRing(ctx, slamX, slamY, 56, prog, '#fbbf24');
        ctx.save();
        ctx.fillStyle = `rgba(245, 158, 11, ${0.09 + prog * 0.18})`;
        ctx.beginPath();
        ctx.arc(slamX, slamY, 18 + prog * 38, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private drawEnemyMeleeStrikeFx(ctx: CanvasRenderingContext2D, e: SiegeEnemy): void {
    if (!e.alerted || e.aiState !== 'STRIKE') return;

    if (e.type === 'raider') {
      const prog = clamp(1 - e.stateTimer / RAIDER_STRIKE_SEC, 0, 1);
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.strikeAngle);
      ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(251, 113, 133, ${0.42 * (1 - prog * 0.45)})`;
      ctx.lineWidth = 13 * (1 - prog * 0.4);
      ctx.beginPath();
      ctx.arc(14, 0, 34 + prog * 8, -1.1, 1.1);
      ctx.stroke();

      ctx.strokeStyle = `rgba(254, 240, 138, ${0.95 * (1 - prog * 0.35)})`;
      ctx.lineWidth = 4.5 * (1 - prog * 0.35);
      ctx.beginPath();
      ctx.arc(14, 0, 34 + prog * 8, -1.05, 1.05);
      ctx.stroke();
      ctx.restore();
    } else if (e.type === 'bulwark') {
      const prog = clamp(1 - e.stateTimer / BULWARK_STRIKE_SEC, 0, 1);
      const slamX = e.x + Math.cos(e.strikeAngle) * 24;
      const slamY = e.y + Math.sin(e.strikeAngle) * 24;
      ctx.save();
      ctx.strokeStyle = `rgba(251, 191, 36, ${0.65 * (1 - prog)})`;
      ctx.lineWidth = 7 * (1 - prog * 0.5);
      ctx.beginPath();
      ctx.arc(slamX, slamY, 22 + prog * 40, e.strikeAngle - 1.35, e.strikeAngle + 1.35);
      ctx.stroke();
      ctx.restore();
    }
  }

  private fillClippedRects(
    ctx: CanvasRenderingContext2D,
    rects: readonly Rect[],
    bounds: VisibleBounds
  ): void {
    const minX = Math.floor(bounds.minX);
    const minY = Math.floor(bounds.minY);
    const maxX = Math.ceil(bounds.maxX);
    const maxY = Math.ceil(bounds.maxY);
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      const x0 = r.x > minX ? r.x : minX;
      const y0 = r.y > minY ? r.y : minY;
      const rx1 = r.x + r.w;
      const ry1 = r.y + r.h;
      const x1 = rx1 < maxX ? rx1 : maxX;
      const y1 = ry1 < maxY ? ry1 : maxY;
      if (x1 > x0 && y1 > y0) {
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
    }
  }

  private drawOutpostCompass(
    ctx: CanvasRenderingContext2D,
    camRx: number,
    camRy: number,
    nowSec: number
  ): void {
    const viewW = this.viewW;
    const viewH = this.viewH;
    const scale = this.camera.computeScale(viewW, viewH);
    const cx = viewW * 0.5;
    const cy = viewH * 0.5;
    const padX = 46;
    const padTop = viewH <= 520 ? 82 : 98;
    const padBottom = viewH <= 520 ? 52 : 56;
    const pulse = 1 + Math.sin(nowSec * 5.2) * 0.1;

    ctx.save();
    ctx.font = '900 9.5px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < this.world.outposts.length; i++) {
      const op = this.world.outposts[i];
      if (op.liberated) continue;

      const sx = (op.x - camRx) * scale + cx;
      const sy = (op.y - camRy) * scale + cy;
      if (sx >= 28 && sx <= viewW - 28 && sy >= 28 && sy <= viewH - 28) {
        continue;
      }

      const dx = sx - cx;
      const dy = sy - cy;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;

      const maxDx = Math.max(20, cx - padX);
      const maxDyTop = Math.max(20, cy - padTop);
      const maxDyBot = Math.max(20, viewH - padBottom - cy);

      let t = 1;
      if (Math.abs(dx) > 1e-4) t = Math.min(t, maxDx / Math.abs(dx));
      if (dy < -1e-4) t = Math.min(t, maxDyTop / -dy);
      else if (dy > 1e-4) t = Math.min(t, maxDyBot / dy);

      const ix = cx + dx * t;
      const iy = cy + dy * t;
      const ang = Math.atan2(dy, dx);

      // Crisp directional chevron arrow (zero shadowBlur)
      ctx.save();
      ctx.translate(Math.round(ix), Math.round(iy));
      ctx.rotate(ang);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#090b12';
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-7, -8);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-7, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.moveTo(6, 0);
      ctx.lineTo(-2, -3.2);
      ctx.lineTo(0, 0);
      ctx.lineTo(-2, 3.2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Compact inward-offset label (skipped on mobile 'low' tier to avoid per-frame fillText)
      if (performanceProfile.getTier() !== 'low') {
        const lx = Math.round(ix - (dx / len) * 26);
        const ly = Math.round(iy - (dy / len) * 18);
        const tag = op.id === 0 ? 'WEST' : op.id === 1 ? 'EAST' : 'KEEP';
        ctx.fillStyle = 'rgba(6, 13, 10, 0.82)';
        ctx.fillRect(lx - 20, ly - 7, 40, 14);
        ctx.fillStyle = '#fde68a';
        ctx.fillText(tag, lx, ly + 0.5);
      }
    }

    ctx.restore();
  }

  /**
   * Bakes ALL static valley terrain, cobblestone roads, clipped flagstone courtyards,
   * ferns/rubble, stone fortress walls, and corner towers ONCE per 512x512 chunk.
   * Eliminates per-frame CanvasPattern churn, ctx.clip(), and dozens of wall strokeRects!
   */
  private bakeStaticChunk(ctx: CanvasRenderingContext2D, bounds: VisibleBounds): void {
    const lowPerf = performanceProfile.getTier() === 'low';

    // 1. Highland Bastion Meadow Plateau & Cliff Skirts
    const meadowPat = worldArt.getPattern(ctx, 'siege', SIEGE_TILES.MEADOW_GRASS[0], SIEGE_TILES.MEADOW_GRASS[1], 1);
    if (494 >= bounds.minY && 470 <= bounds.maxY) {
      const cliffSkip = Math.max(0, Math.floor((bounds.minX + 1160) / 32) * 32);
      const cx0 = -1160 + cliffSkip;
      const cx1 = Math.min(1160, Math.ceil(bounds.maxX));
      if (cx1 > cx0) {
        worldArt.drawTiledWall(ctx, 'siege', cx0, 470, cx1 - cx0, 22, SIEGE_TILES.WALL_BODY, undefined, 32);
        ctx.fillStyle = 'rgba(4, 10, 8, 0.56)';
        ctx.fillRect(cx0, 470, cx1 - cx0, 24);
      }
    }
    ctx.fillStyle = 'rgba(4, 10, 8, 0.62)';
    this.fillClippedRects(ctx, CLIFF_SIDE_SHADOW_RECTS, bounds);
    ctx.fillStyle = meadowPat ?? '#122217';
    this.fillClippedRects(ctx, PLATEAU_RECTS, bounds);

    // 2. Cobblestone Valley Roads
    const cobblePat = worldArt.getPattern(ctx, 'siege', SIEGE_TILES.COBBLESTONE[0], SIEGE_TILES.COBBLESTONE[1], 1);
    ctx.fillStyle = 'rgba(8, 15, 11, 0.65)';
    this.fillClippedRects(ctx, ROAD_SHADOW_RECTS, bounds);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.18)';
    this.fillClippedRects(ctx, ROAD_RIM_RECTS, bounds);
    ctx.fillStyle = cobblePat ?? '#1d2b22';
    this.fillClippedRects(ctx, ROAD_COBBLE_RECTS, bounds);

    // 3. Static Outpost Flagstone Courtyards (clipped ONCE during bake — zero per-frame ctx.clip!)
    const flagstonePat = worldArt.getPattern(ctx, 'siege', SIEGE_TILES.FLAGSTONE[0], SIEGE_TILES.FLAGSTONE[1], 1);
    for (const op of this.world.outposts) {
      if (
        op.x + op.radius + 16 < bounds.minX ||
        op.x - op.radius - 16 > bounds.maxX ||
        op.y + op.radius + 16 < bounds.minY ||
        op.y - op.radius - 16 > bounds.maxY
      ) {
        continue;
      }
      const fx0 = Math.max(op.x - op.radius, Math.floor(bounds.minX));
      const fy0 = Math.max(op.y - op.radius, Math.floor(bounds.minY));
      const fx1 = Math.min(op.x + op.radius, Math.ceil(bounds.maxX));
      const fy1 = Math.min(op.y + op.radius, Math.ceil(bounds.maxY));
      const fw = fx1 - fx0;
      const fh = fy1 - fy0;
      if (fw > 0 && fh > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(op.x, op.y, op.radius, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = flagstonePat ?? '#1e2924';
        ctx.fillRect(fx0, fy0, fw, fh);
        ctx.restore();
      }
    }

    // 4. Decorative Valley Ferns & Ruin Rubble (skipped on 'low' tier)
    if (!lowPerf) {
      for (const pr of this.world.props) {
        if (pr.x + 18 < bounds.minX || pr.x - 18 > bounds.maxX || pr.y + 18 < bounds.minY || pr.y - 18 > bounds.maxY) {
          continue;
        }
        const tile = pr.kind === 'rubble' ? SIEGE_TILES.STONE_RUBBLE : SIEGE_TILES.FERN_CLUSTER;
        worldArt.drawTile(ctx, 'siege', tile[0], tile[1], pr.x - 16, pr.y - 16, 32, 32);
      }
    }

    // 5. Static Fortress Walls & Corner Towers (full bounds clipped cleanly by chunk canvas — zero mid-wall seams!)
    for (const w of this.world.walls) {
      if (w.x + w.w + 8 < bounds.minX || w.x - 8 > bounds.maxX || w.y + w.h + 8 < bounds.minY || w.y - 8 > bounds.maxY) {
        continue;
      }
      ctx.fillStyle = 'rgba(5, 10, 8, 0.58)';
      ctx.fillRect(w.x + 4, w.y + 6, w.w, w.h);

      const drewWall = worldArt.drawTiledWall(
        ctx,
        'siege',
        w.x,
        w.y,
        w.w,
        w.h,
        SIEGE_TILES.WALL_BODY,
        SIEGE_TILES.WALL_CAP,
        32
      );
      if (!drewWall) {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(w.x, w.y, w.w, w.h);
      }
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect(w.x + 0.5, w.y + 0.5, w.w - 1, w.h - 1);
    }

    for (const ct of this.world.cornerTowers) {
      if (ct.x + ct.size < bounds.minX || ct.x > bounds.maxX || ct.y + ct.size < bounds.minY || ct.y > bounds.maxY) {
        continue;
      }
      worldArt.drawTile(ctx, 'siege', SIEGE_TILES.TOWER_CAP[0], SIEGE_TILES.TOWER_CAP[1], ct.x, ct.y, ct.size, ct.size);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(ct.x + 0.5, ct.y + 0.5, ct.size - 1, ct.size - 1);
    }
  }

  private render(nowSec: number, renderAlpha = 1): void {
    const ctx = this.gctx.ctx;
    const lowPerf = performanceProfile.getTier() === 'low';
    const camRx = this.camera.getRenderX(renderAlpha);
    const camRy = this.camera.getRenderY(renderAlpha);
    drawValleyScreenBackdrop(ctx, this.viewW, this.viewH, camRx, camRy, nowSec);

    ctx.save();
    this.camera.applyTransform(ctx, this.viewW, this.viewH, renderAlpha);

    // Batch nearest-neighbor pixel-art state once across the entire world tile/sprite pass
    ctx.imageSmoothingEnabled = false;

    const rawBounds = this.camera.getVisibleBounds(this.viewW, this.viewH, 0, renderAlpha);
    const chunkBounds = this.chunkBoundsScratch;
    chunkBounds.minX = rawBounds.minX;
    chunkBounds.maxX = rawBounds.maxX;
    chunkBounds.minY = rawBounds.minY;
    chunkBounds.maxY = rawBounds.maxY;
    const bounds = this.renderBoundsScratch;
    bounds.minX = rawBounds.minX - 96;
    bounds.maxX = rawBounds.maxX + 96;
    bounds.minY = rawBounds.minY - 96;
    bounds.maxY = rawBounds.maxY + 96;

    if (!this.staticAtlasBaked && worldArt.isAtlasReady('siege')) {
      this.staticChunks.clear();
      this.staticAtlasBaked = true;
    }

    const chunkTf = this.chunkTransformScratch;
    chunkTf.totalScale = this.camera.lastTotalScale;
    chunkTf.tx = this.camera.lastTx;
    chunkTf.ty = this.camera.lastTy;

    // 1-4 & 8. Pre-Baked Static World Chunks (zero thrashing, zero DOMMatrix, zero off-map allocations!)
    this.staticChunks.drawVisible(
      ctx,
      chunkBounds,
      (octx, cb) => this.bakeStaticChunk(octx, cb),
      chunkTf,
      SIEGE_STATIC_BOUNDS
    );

    // Dynamic Outpost Liberation Ring (flat stroke on 'low' tier to eliminate huge alpha-circle overdraw)
    for (const op of this.world.outposts) {
      if (
        op.x + op.radius + 16 < bounds.minX ||
        op.x - op.radius - 16 > bounds.maxX ||
        op.y + op.radius + 16 < bounds.minY ||
        op.y - op.radius - 16 > bounds.maxY
      ) {
        continue;
      }
      ctx.beginPath();
      ctx.arc(op.x, op.y, op.radius, 0, Math.PI * 2);
      if (!lowPerf) {
        ctx.fillStyle = op.liberated ? 'rgba(16, 185, 129, 0.14)' : 'rgba(245, 158, 11, 0.08)';
        ctx.fill();
      }
      ctx.strokeStyle = op.liberated ? 'rgba(52, 211, 153, 0.72)' : 'rgba(245, 158, 11, 0.48)';
      ctx.lineWidth = 3;
      if (!lowPerf) ctx.setLineDash([12, 8]);
      ctx.stroke();
      if (!lowPerf) ctx.setLineDash([]);
    }

    // 5. Armed Spike Traps (pixel-art sprite + status ring)
    for (const tr of this.placedTraps) {
      if (tr.x + 30 < bounds.minX || tr.x - 30 > bounds.maxX || tr.y + 30 < bounds.minY || tr.y - 30 > bounds.maxY) {
        continue;
      }
      const isArmed = tr.armed <= 0;
      ctx.strokeStyle = isArmed ? '#34d399' : '#64748b';
      ctx.fillStyle = isArmed ? 'rgba(52, 211, 153, 0.18)' : 'rgba(100, 116, 139, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, tr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const drewTrap = worldArt.drawTile(
        ctx,
        'siege',
        SIEGE_TILES.SPIKE_TRAP[0],
        SIEGE_TILES.SPIKE_TRAP[1],
        tr.x - 20,
        tr.y - 20,
        40,
        40
      );
      if (!drewTrap) {
        ctx.fillStyle = isArmed ? '#a7f3d0' : '#94a3b8';
        ctx.fillRect(tr.x - 5, tr.y - 5, 10, 10);
      }
    }

    // 6. Animated Outpost Flaming Stone Braziers (tiles-siege.png col 1 & 2, row 1)
    for (let i = 0; i < this.world.braziers.length; i++) {
      const bz = this.world.braziers[i];
      if (bz.x + 36 < bounds.minX || bz.x - 36 > bounds.maxX || bz.y + 36 < bounds.minY || bz.y - 36 > bounds.maxY) {
        continue;
      }
      const lib = this.world.outposts[bz.outpostId]?.liberated ?? false;
      const flicker = 0.88 + Math.sin(nowSec * 9 + i * 1.9) * 0.12;
      ctx.fillStyle = lib ? 'rgba(52, 211, 153, 0.18)' : 'rgba(249, 115, 22, 0.2)';
      ctx.beginPath();
      ctx.arc(bz.x, bz.y - 2, 24 * flicker, 0, Math.PI * 2);
      ctx.fill();

      const frameTile = Math.floor(nowSec * 6 + i) % 2 === 0 ? SIEGE_TILES.BRAZIER_A : SIEGE_TILES.BRAZIER_B;
      const drewBrazier = worldArt.drawTile(ctx, 'siege', frameTile[0], frameTile[1], bz.x - 16, bz.y - 18, 32, 32);
      if (!drewBrazier) {
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.arc(bz.x, bz.y, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = lib ? '#34d399' : '#fb923c';
        ctx.beginPath();
        ctx.arc(bz.x, bz.y - 3, 6 * flicker, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 7. Explosive Alchemical Barrels (pixel-art sprite, exact circular hitbox r=16)
    for (const br of this.world.barrels) {
      if (br.x + 28 < bounds.minX || br.x - 28 > bounds.maxX || br.y + 28 < bounds.minY || br.y - 28 > bounds.maxY) {
        continue;
      }
      const pulse = 0.5 + 0.5 * Math.sin(nowSec * 4.5 + br.x * 0.02);
      if (!lowPerf) {
        ctx.fillStyle = 'rgba(4, 8, 6, 0.48)';
        ctx.beginPath();
        ctx.ellipse(br.x, br.y + 12, 15, 8, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = `rgba(249, 115, 22, ${0.24 + pulse * 0.26})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(br.x, br.y, br.r + 3, 0, Math.PI * 2);
      ctx.stroke();

      const drewBarrel = worldArt.drawTile(
        ctx,
        'siege',
        SIEGE_TILES.BARREL[0],
        SIEGE_TILES.BARREL[1],
        br.x - 18,
        br.y - 19,
        36,
        36
      );
      if (!drewBarrel) {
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
    }

    // 7b. Destructible Supply Crates (frustum culled, zero-blur pixel art)
    for (let i = 0; i < this.world.crates.length; i++) {
      const cr = this.world.crates[i];
      if (cr.x + 24 < bounds.minX || cr.x - 24 > bounds.maxX || cr.y + 24 < bounds.minY || cr.y - 24 > bounds.maxY) {
        continue;
      }
      drawPixelCrate(ctx, cr.x, cr.y, cr.hitFlash > 0);
    }

    // 8. Siege Outpost Banners (walls & corner towers are pre-baked inside StaticChunkCache!)
    for (const bn of this.world.banners) {
      if (bn.x + 24 < bounds.minX || bn.x - 24 > bounds.maxX || bn.y + 24 < bounds.minY || bn.y - 24 > bounds.maxY) {
        continue;
      }
      const lib = this.world.outposts[bn.outpostId]?.liberated ?? false;
      if (lib) {
        ctx.fillStyle = 'rgba(52, 211, 153, 0.22)';
        ctx.beginPath();
        ctx.arc(bn.x, bn.y, 17, 0, Math.PI * 2);
        ctx.fill();
      }
      const drewBanner = worldArt.drawTile(
        ctx,
        'siege',
        SIEGE_TILES.SIEGE_BANNER[0],
        SIEGE_TILES.SIEGE_BANNER[1],
        bn.x - 16,
        bn.y - 16,
        32,
        32
      );
      if (!drewBanner) {
        ctx.fillStyle = lib ? '#10b981' : '#d97706';
        ctx.fillRect(bn.x - 6, bn.y - 10, 12, 20);
      }
    }

    // 9. Enemies + Melee Telegraph Zones + Strike Arcs (frustum culled)
    for (const e of this.world.enemies) {
      const pad = e.detectRange + 48;
      if (e.x + pad < bounds.minX || e.x - pad > bounds.maxX || e.y + pad < bounds.minY || e.y - pad > bounds.maxY) {
        continue;
      }
      this.drawEnemyMeleeTelegraph(ctx, e);
      drawSiegeEnemy(ctx, e, nowSec);
      this.drawEnemyMeleeStrikeFx(ctx, e);
    }

    // Mobile Aim-Assist / Auto-Lock Target Reticle
    if (this.lockedTarget) {
      drawTargetLockReticle(
        ctx,
        this.lockedTarget.x,
        this.lockedTarget.y,
        this.lockedTarget.radius ?? 18,
        '#34d399',
        nowSec
      );
    }

    // 10. Magnetic Pickup Orbs, Ranger Dodge-Roll Ghosts & Interpolated Hero Kaelen
    this.orbPool.render(ctx, nowSec, bounds);
    this.ghostTrail.render(ctx);

    const pRx = this.player.prevX + (this.player.x - this.player.prevX) * renderAlpha;
    const pRy = this.player.prevY + (this.player.y - this.player.prevY) * renderAlpha;

    const kOpts = this.kaelenOptsScratch;
    kOpts.invuln = this.player.invuln;
    kOpts.rolling = this.player.dashTime > 0;
    kOpts.moveSpeed = Math.hypot(this.player.vx, this.player.vy);
    kOpts.attacking = this.player.attackAnimTimer > 0;
    kOpts.hitFlash = this.player.hitFlashTimer > 0;
    drawKaelen(
      ctx,
      pRx,
      pRy,
      this.player.aimX,
      this.player.aimY,
      this.bolt.state === 'LOADED',
      nowSec,
      kOpts
    );

    // 11. Glowing Tether Filament (Golden "YANK CRIT!" Line Gleam), Lightning Tether Arcs & Bolt
    const b = this.bolt;
    const bRx =
      b.state === 'LOADED'
        ? pRx + this.player.aimX * 20
        : b.prevX + (b.x - b.prevX) * renderAlpha;
    const bRy =
      b.state === 'LOADED'
        ? pRy + this.player.aimY * 20
        : b.prevY + (b.y - b.prevY) * renderAlpha;

    const yankCritReady = this.yankCritReady;

    if (b.state !== 'LOADED') {
      ctx.save();
      if (yankCritReady) {
        // Golden "YANK CRIT!" elastic tether gleam with crisp white-gold core (zero shadowBlur)
        const gleamPulse = 0.78 + Math.sin(nowSec * 14) * 0.22;
        ctx.strokeStyle = `rgba(251, 191, 36, ${(0.34 * gleamPulse).toFixed(2)})`;
        ctx.lineWidth = 8.5;
        ctx.beginPath();
        ctx.moveTo(pRx, pRy);
        ctx.lineTo(bRx, bRy);
        ctx.stroke();

        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 3.4;
        ctx.stroke();

        ctx.strokeStyle = '#fefce8';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else {
        ctx.strokeStyle =
          b.state === 'RECALLING'
            ? this.player.upgrades.lightning
              ? '#38bdf8'
              : '#fbbf24'
            : 'rgba(52,211,153,0.62)';
        ctx.lineWidth = b.state === 'RECALLING' ? 3.5 : 2;
        ctx.setLineDash(b.state === 'RECALLING' ? [] : [8, 6]);
        ctx.beginPath();
        ctx.moveTo(pRx, pRy);
        ctx.lineTo(bRx, bRy);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const arc of this.lightningArcs) {
      const alpha = clamp(arc.life / arc.maxLife, 0, 1);
      const midX = (arc.x1 + arc.x2) * 0.5 + (Math.sin(nowSec * 70 + arc.x2) * 14);
      const midY = (arc.y1 + arc.y2) * 0.5 + (Math.cos(nowSec * 70 + arc.y2) * 14);
      ctx.save();
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.45 * alpha})`;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      ctx.lineTo(midX, midY);
      ctx.lineTo(arc.x2, arc.y2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(224, 242, 254, ${0.95 * alpha})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Pinned bolt beacon ring + pulsing "⚡ YANK CRIT!" callout badge when an engageable foe is lined up
    if (b.state === 'PINNED' || yankCritReady) {
      const beaconR = (yankCritReady ? 16 : 13) + Math.sin(nowSec * (yankCritReady ? 12 : 8)) * 3.5;
      ctx.save();
      ctx.strokeStyle = yankCritReady ? '#fef08a' : 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = yankCritReady ? 2.6 : 2;
      ctx.beginPath();
      ctx.arc(bRx, bRy, beaconR, 0, Math.PI * 2);
      ctx.stroke();

      if (yankCritReady) {
        const tagY = bRy - 25 + Math.sin(nowSec * 10) * 2;
        ctx.font = '900 10.5px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(9, 13, 22, 0.88)';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(bRx - 44, tagY - 9, 88, 18, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.fillText('⚡ YANK CRIT!', bRx, tagY + 0.5);
      }
      ctx.restore();
    }

    // Bolt with fast zero-blur halo
    ctx.save();
    ctx.translate(bRx, bRy);
    ctx.rotate(b.angle);
    ctx.fillStyle =
      b.state === 'RECALLING' || yankCritReady ? 'rgba(245,158,11,0.36)' : 'rgba(16,185,129,0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = b.state === 'RECALLING' || yankCritReady ? '#fbbf24' : '#6ee7b7';
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-10, -7);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-10, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 12. Enemy Boulders (zero-blur layered glow)
    for (const ep of this.enemyProjectiles) {
      if (ep.x + 24 < bounds.minX || ep.x - 24 > bounds.maxX || ep.y + 24 < bounds.minY || ep.y - 24 > bounds.maxY) {
        continue;
      }
      ctx.fillStyle = 'rgba(234, 88, 12, 0.32)';
      ctx.beginPath();
      ctx.arc(ep.x, ep.y, ep.r * 1.75, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(ep.x, ep.y, ep.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(ep.x - 2, ep.y - 2, ep.r * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }

    // 13. Crisp Pixel-Art Pine & Ancient Trees (exact circular trunk hitbox preserved)
    ctx.imageSmoothingEnabled = false;
    for (const tr of this.world.trees) {
      const cullR = tr.r * 1.45;
      if (
        tr.x + cullR < bounds.minX ||
        tr.x - cullR > bounds.maxX ||
        tr.y + cullR < bounds.minY ||
        tr.y - cullR > bounds.maxY
      ) {
        continue;
      }
      const sway = Math.sin(nowSec * 1.4 + tr.x * 0.01) * 1.5;

      // Ground contact shadow anchored at trunk hitbox (skipped on 'low' tier for crisp mobile FPS)
      if (!lowPerf) {
        ctx.fillStyle = 'rgba(4, 10, 7, 0.48)';
        ctx.beginPath();
        ctx.ellipse(tr.x + 2, tr.y + tr.trunkR * 0.55, tr.r * 0.78, tr.r * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      const treeTile = tr.variant === 0 ? SIEGE_TILES.PINE_TREE : SIEGE_TILES.ANCIENT_TREE;
      const drawSize = Math.round(tr.r * 2.35);
      const drewTree = worldArt.drawTile(
        ctx,
        'siege',
        treeTile[0],
        treeTile[1],
        tr.x - drawSize * 0.5 + sway,
        tr.y - drawSize * 0.64,
        drawSize,
        drawSize
      );

      if (!drewTree) {
        ctx.fillStyle = '#3b2415';
        ctx.strokeStyle = '#5c3a21';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, tr.trunkR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = 'rgba(15, 44, 27, 0.88)';
        ctx.beginPath();
        ctx.arc(tr.x + sway, tr.y - 3, tr.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(26, 72, 44, 0.68)';
        ctx.beginPath();
        ctx.arc(tr.x + sway - 3, tr.y - 6, tr.r * 0.62, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 14. Outpost Nameplate Banners (rendered ABOVE walls & canopies, zero per-frame measureText)
    ctx.save();
    ctx.font = '900 13px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const op of this.world.outposts) {
      const labelY = op.id === 2 ? -982 : -140;
      if (
        op.x + 160 < bounds.minX ||
        op.x - 160 > bounds.maxX ||
        labelY + 30 < bounds.minY ||
        labelY - 30 > bounds.maxY
      ) {
        continue;
      }
      const label = op.liberated ? `${op.name} — LIBERATED` : `${op.name} OUTPOST`;
      const pw = Math.round(label.length * 8.6 + 22);
      const ph = 24;
      ctx.fillStyle = 'rgba(6, 13, 10, 0.84)';
      ctx.fillRect(Math.round(op.x - pw * 0.5), Math.round(labelY - ph * 0.5), pw, ph);
      ctx.strokeStyle = op.liberated ? 'rgba(52, 211, 153, 0.78)' : 'rgba(251, 191, 36, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(Math.round(op.x - pw * 0.5), Math.round(labelY - ph * 0.5), pw, ph);
      ctx.fillStyle = op.liberated ? '#6ee7b7' : '#fde68a';
      ctx.fillText(label, op.x, labelY + 0.5);
    }
    ctx.restore();

    this.fx.render(ctx, bounds);
    ctx.restore();

    // Screen-space Rim Compass Chevrons, Combo HUD & Impact Pulse (zero shadowBlur)
    this.drawOutpostCompass(ctx, camRx, camRy, nowSec);
    this.combo.renderHud(ctx, this.viewW, this.viewH, nowSec);
    this.screenPulse.render(ctx, this.viewW, this.viewH);

    const radarInterval = performanceProfile.getMinimapInterval();
    if (
      this.minimapDirty ||
      this.minimapFrameCount === 0 ||
      (this.minimapFrameCount % radarInterval === 0 &&
        (Math.abs(this.player.x - this.lastMiniPx) > 6 || Math.abs(this.player.y - this.lastMiniPy) > 6))
    ) {
      this.lastMiniPx = this.player.x;
      this.lastMiniPy = this.player.y;
      this.drawValleyRadar();
      this.minimapDirty = false;
    }
    this.minimapFrameCount++;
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

    // Alerted/nearby enemies on radar
    mctx.fillStyle = '#fb7185';
    for (const e of this.world.enemies) {
      const dx = (e.x - this.player.x) * scale;
      const dy = (e.y - this.player.y) * scale;
      if (Math.hypot(dx, dy) > rr - 6) continue;
      mctx.beginPath();
      mctx.arc(rx + dx, ry + dy, e.type === 'golem' ? 3 : 1.9, 0, Math.PI * 2);
      mctx.fill();
    }

    // Clamp outpost beacons to radar rim so all 3 outposts remain navigable from anywhere in the valley
    for (const op of this.world.outposts) {
      let dx = (op.x - this.player.x) * scale;
      let dy = (op.y - this.player.y) * scale;
      const d = Math.hypot(dx, dy);
      if (d > rr - 6) {
        dx = (dx / d) * (rr - 6);
        dy = (dy / d) * (rr - 6);
      }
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
    this.victoryCleanup?.();
    this.victoryCleanup = null;
    this.victorySlowMo = false;
    this.initRun();
    this.started = true;
    const modal = this.gctx.hudRoot.querySelector<HTMLElement>('#cs-modal');
    if (modal) modal.style.display = 'none';
    if (isMobilePlatform()) {
      this.ensureTouchControlsMounted();
    }
    this.gctx.setTouchControlsVisible(true);
    this.loop.resetEffects();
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
    if (this.touchMounted && this.mountedMoveStyle !== settingsStore.getMobileControlStyle()) {
      this.ensureTouchControlsMounted();
    } else {
      applyTouchLayoutToRoot(this.gctx.touchRoot, 'chrono-siege', this.gctx.hudRoot);
    }
    if (this.loop.isPaused()) this.loop.renderOnce();
  }

  public resize(viewW: number, viewH: number): void {
    this.viewW = viewW;
    this.viewH = viewH;
    this.minimapDirty = true;
    if (this.loop.isPaused()) this.loop.renderOnce();
  }

  public destroy(): void {
    this.victoryCleanup?.();
    this.victoryCleanup = null;
    this.victorySlowMo = false;
    this.teardownTouchControls();
    this.touchMounted = false;
    this.mountedMoveStyle = null;
    this.gctx.setTouchControlsVisible(false);
    this.loop.stop();
    this.staticChunks.clear();
    this.input.destroy();
    this.gctx.hudRoot.innerHTML = '';
    this.gctx.touchRoot.innerHTML = '';
  }
}
