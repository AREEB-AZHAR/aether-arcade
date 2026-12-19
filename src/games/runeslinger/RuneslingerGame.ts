import { drawArchipelagoBackdrop, type StarMote } from '../../engine/BackgroundRenderer';
import { Camera } from '../../engine/Camera';
import {
  ComboTracker,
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
import { clamp, distToSegment, resolveCircleObstacles } from '../../engine/Physics';
import { isMobilePlatform } from '../../engine/Platform';
import { drawRuneslingerEnemy, drawVaelen } from '../../engine/SpriteRenderer';
import type { Circle, GameContext, GameMetadata, IGameInstance } from '../../engine/types';
import { RUNESLINGER_TILES, worldArt, type TileCoord } from '../../engine/WorldArt';
import { formatDurationMs } from '../../firebase/LeaderboardService';
import {
  applyTouchLayoutToRoot,
  formatKeyLabel,
  settingsStore,
  type MobileControlStyle,
} from '../../storage/SettingsStore';
import { runVictorySequence } from '../../ui/VictoryOverlay';

type ElementKey = 'FIRE' | 'FROST' | 'ARC' | 'STONE';

const MAX_PLAYER_PROJ_DIST = 460;
const MAX_PLAYER_PROJ_DIST_SQ = MAX_PLAYER_PROJ_DIST * MAX_PLAYER_PROJ_DIST;
const AIM_ASSIST_CONE_RAD = (22 * Math.PI) / 180;
const BOSS_WINDUP_SEC = 0.35;
const BOSS_ELEMENTS: readonly ElementKey[] = ['FIRE', 'FROST', 'STONE'];

const ELEMENTS: Record<
  ElementKey,
  { name: string; color: string; glow: string; ringAlpha: string; strongVs: ElementKey; obeliskTile: TileCoord }
> = {
  FIRE: {
    name: 'FIRE',
    color: '#f97316',
    glow: '#fdba74',
    ringAlpha: 'rgba(249, 115, 22, 0.38)',
    strongVs: 'FROST',
    obeliskTile: RUNESLINGER_TILES.OBELISK_FIRE,
  },
  FROST: {
    name: 'FROST',
    color: '#38bdf8',
    glow: '#bae6fd',
    ringAlpha: 'rgba(56, 189, 248, 0.38)',
    strongVs: 'FIRE',
    obeliskTile: RUNESLINGER_TILES.OBELISK_FROST,
  },
  ARC: {
    name: 'ARC',
    color: '#d946ef',
    glow: '#f5d0fe',
    ringAlpha: 'rgba(217, 70, 239, 0.38)',
    strongVs: 'STONE',
    obeliskTile: RUNESLINGER_TILES.OBELISK_ARCANE,
  },
  STONE: {
    name: 'STONE',
    color: '#a8a29e',
    glow: '#e7e5e4',
    ringAlpha: 'rgba(168, 162, 158, 0.38)',
    strongVs: 'ARC',
    obeliskTile: RUNESLINGER_TILES.OBELISK_STONE,
  },
};

const RUNE_CATALOG = {
  cores: [
    { id: 'ember', name: 'Ember', element: 'FIRE' as ElementKey, dmg: 22, speed: 650, radius: 7, mana: 4, desc: '2x vs Frost Foes' },
    { id: 'frost', name: 'Frostbite', element: 'FROST' as ElementKey, dmg: 20, speed: 610, radius: 7, mana: 4, desc: 'Chills & 2x vs Fire' },
    { id: 'volt', name: 'Volt', element: 'ARC' as ElementKey, dmg: 18, speed: 850, radius: 6, mana: 4, desc: 'Fast & 2x vs Stone' },
    { id: 'stone', name: 'Boulder', element: 'STONE' as ElementKey, dmg: 30, speed: 510, radius: 10, mana: 6, desc: 'Heavy Stagger' },
  ],
  forms: [
    { id: 'volley', name: 'Split Volley', count: 3, spread: 0.34, mana: 5, cooldown: 0.28, desc: '3-Way Spread' },
    { id: 'bolt', name: 'Focused Lance', count: 1, spread: 0, mana: 0, cooldown: 0.17, desc: 'Rapid Bolt' },
    { id: 'nova', name: 'Arcane Nova', count: 6, spread: Math.PI * 2, mana: 10, cooldown: 0.44, desc: '6-Way Ring' },
  ],
  catalysts: [
    { id: 'seeker', name: 'Seeker', mana: 4, desc: 'Homing Curve' },
    { id: 'ricochet', name: 'Ricochet', mana: 3, desc: '3 Pillar Bounces' },
    { id: 'shatter', name: 'Cluster Split', mana: 6, desc: 'Splits on Hit' },
  ],
};

interface IslandProp {
  x: number;
  y: number;
  tile: TileCoord;
  size: number;
}

interface Island {
  id: number;
  role: 'SPAWN' | 'SHRINE' | 'ARENA' | 'BOSS';
  x: number;
  y: number;
  rx: number;
  ry: number;
  poly: Array<{ x: number; y: number }>;
  element: ElementKey;
  floorTile: TileCoord;
  cleared: boolean;
  obelisks: Circle[];
  props: IslandProp[];
}

interface Bridge {
  from: number;
  to: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  angle: number;
  length: number;
  width: number;
  active: boolean;
  isBossBridge?: boolean;
}

interface Enemy {
  id: number;
  type: 'WARDEN' | 'KNIGHT' | 'AEGIS' | 'SWARMER' | 'BOSS';
  islandId: number;
  x: number;
  y: number;
  kbX: number;
  kbY: number;
  radius: number;
  hp: number;
  maxHp: number;
  element: ElementKey;
  speed: number;
  facing: number;
  attackCd: number;
  windupActive: boolean;
  windupAngle: number;
  patternStep: number;
  phaseTimer: number;
  chillTimer: number;
  burnTimer: number;
  burnSparkCd: number;
  shieldBrokenTimer: number;
  hitFlash: number;
  detectRange: number;
  alerted: boolean;
}

interface Projectile {
  fromPlayer: boolean;
  startX: number;
  startY: number;
  prevX: number;
  prevY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  radius: number;
  dmg: number;
  element: ElementKey;
  catalyst?: string;
  bounces: number;
  life: number;
  isChild?: boolean;
}

interface ChainArc {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  seed: number;
}

interface PooledAimCandidate extends AimCandidate {
  enemy: Enemy | null;
}

export const RUNESLINGER_META: GameMetadata = {
  id: 'runeslinger',
  pageUrl: './runeslinger.html',
  loadingImage: './assets/loading-runeslinger.png',
  loadingTip: 'Tip: Press 1, 2, or 3 mid-fight to trigger Chrono-Forge slow-motion and match elemental weaknesses for 2x damage.',
  title: 'Runeslinger: Shattered Isles',
  subtitle: 'Procedural Spell-Forging Bullet-Hell RPG',
  genre: 'Action RPG',
  heroName: 'Vaelen',
  heroRole: 'Oathbound Arcanist',
  accentColor: '#38bdf8',
  secondaryColor: '#f97316',
  description:
    'Traverse floating sky-islands across radiant light-bridges. Forge 3-slot elemental spells mid-fight in Chrono-Forge bullet-time and slay the Arch-Runesmith.',
  highlights: ['3-Slot Spell Forge', 'Bullet-Time Swap', 'Procedural Isles'],
  controls: [
    { keys: 'W A S D', action: 'Strafe across floating islands' },
    { keys: 'Mouse Aim & Click', action: 'Aim & fire compiled spell wand' },
    { keys: 'Space', action: 'Aether Dash with invulnerability frames' },
    { keys: '1 • 2 • 3', action: 'Swap Core, Form & Catalyst (25% Slow-Mo)' },
  ],
};

export class RuneslingerGame implements IGameInstance {
  private gctx: GameContext;
  private loop: GameLoop;
  private camera = new Camera(740);
  private input: InputManager;
  private fx = new ParticleSystem();
  private ghostTrail = new GhostTrail();
  private orbPool = new MagneticOrbPool();
  private combo = new ComboTracker();
  private screenPulse = new ScreenPulse();
  private activeArcs: ChainArc[] = [];
  private viewW = window.innerWidth;
  private viewH = window.innerHeight;

  private equipped = { core: 0, form: 0, catalyst: 0 };
  private world!: { islands: Island[]; bridges: Bridge[] };
  private worldBounds: VisibleBounds = { minX: -1200, maxX: 1400, minY: -1350, maxY: 1200 };
  private cachedObelisks: Circle[] = [];
  private stars: StarMote[] = [];
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private shrinesDestroyed = 0;
  private over = false;
  private started = false;
  private victorySlowMo = false;
  private victoryCleanup: (() => void) | null = null;
  private runElapsed = 0;
  private touchMounted = false;
  private mountedMoveStyle: MobileControlStyle | null = null;
  private touchCleanups: Array<() => void> = [];
  private touchDashBtn: HTMLElement | null = null;
  private touchAimStickHeld = false;
  private touchTapCastTimer = 0;
  private dashGhostTimer = 0;
  private outOfRangeTextCd = 0;
  private bossBridgeUnlockFlash = 0;
  private lockedEnemy: Enemy | null = null;
  private extraCleanups: Array<() => void> = [];
  private lastHpPct = -1;
  private lastManaPct = -1;
  private lastDashPct = -1;
  private minimapFrame = 0;
  private lastMiniPx = -99999;
  private lastMiniPy = -99999;
  private simTick = 0;
  private lastWalkableIslandIdx = 0;
  private islandSpriteCache = new Map<
    number,
    { canvas: HTMLCanvasElement; cleared: boolean; scale: number; ox: number; oy: number; w: number; h: number }
  >();
  private islandAtlasBaked = false;
  private engageBounds: VisibleBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private renderBounds: VisibleBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private scratchCircle: Circle = { x: 0, y: 0, r: 0 };
  private vaelenDrawOpts = {
    invuln: 0,
    dashing: false,
    moveSpeed: 0,
    attacking: false,
    hitFlash: false,
  };
  private aimCandidatePool: PooledAimCandidate[] = Array.from({ length: 48 }, () => ({
    x: 0,
    y: 0,
    priority: 1,
    radius: 16,
    enemy: null,
  }));
  private aimCandidates: PooledAimCandidate[] = [];
  private binds = settingsStore.getAllKeybinds('runeslinger');
  private hudEls: {
    hp: HTMLElement | null;
    mana: HTMLElement | null;
    dash: HTMLElement | null;
    slowmo: HTMLElement | null;
    legend: HTMLElement | null;
    coreKey: HTMLElement | null;
    formKey: HTMLElement | null;
    catKey: HTMLElement | null;
    miniCanvas: HTMLCanvasElement | null;
    miniCtx: CanvasRenderingContext2D | null;
  } = {
    hp: null,
    mana: null,
    dash: null,
    slowmo: null,
    legend: null,
    coreKey: null,
    formKey: null,
    catKey: null,
    miniCanvas: null,
    miniCtx: null,
  };
  private lastSlowMoVisible = false;

  private player = {
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    vx: 0,
    vy: 0,
    r: 16,
    aimX: 1,
    aimY: 0,
    hp: 100,
    maxHp: 100,
    mana: 100,
    maxMana: 100,
    fireCd: 0,
    dashCd: 0,
    dashTime: 0,
    invuln: 0,
    attackAnimTimer: 0,
    hitFlashTimer: 0,
  };

  private readonly onOrbCollectedBound = (kind: PickupKind, value: number): void => {
    this.handleOrbCollect(kind, value);
  };

  constructor(context: GameContext) {
    this.gctx = context;
    this.input = new InputManager(context.canvas);
    this.loop = new GameLoop(
      (dt, rawDt) => this.step(dt, rawDt),
      (nowSec, renderAlpha) => this.render(nowSec, renderAlpha),
      (wallDt) => {
        if (this.started && !this.over && !this.victorySlowMo) {
          this.runElapsed += wallDt;
        }
      }
    );
    this.mountHud();
    this.setupInputs();
    this.seedWorld();
    this.showIntroModal();
  }

  private mountHud(): void {
    this.gctx.hudRoot.innerHTML = `
      <div class="hud-top-row">
        <div class="hud-panel stat-bars" style="border-color: rgba(56, 189, 248, 0.36);">
          <div class="stat-row">
            <span class="stat-label" style="color:#fca5a5;">VITAL</span>
            <div class="stat-track"><div id="rs-hp" class="stat-fill" style="width:100%;background:linear-gradient(90deg,#ef4444,#f97316);"></div></div>
          </div>
          <div class="stat-row">
            <span class="stat-label" style="color:#7dd3fc;">MANA</span>
            <div class="stat-track"><div id="rs-mana" class="stat-fill" style="width:100%;background:linear-gradient(90deg,#38bdf8,#818cf8);"></div></div>
          </div>
          <div class="stat-row">
            <span class="stat-label" style="color:#6ee7b7;">DASH</span>
            <div class="stat-track"><div id="rs-dash" class="stat-fill" style="width:100%;background:linear-gradient(90deg,#10b981,#34d399);"></div></div>
          </div>
        </div>

        <div class="hud-panel objective-panel" style="border-color: rgba(251, 191, 36, 0.35);">
          <div id="rs-obj-text" class="objective-heading" style="color:#fbbf24;">Shatter Outer Shrines (0/3)</div>
          <div style="display:flex;justify-content:center;gap:8px;margin-top:6px;">
            <span id="rs-pip-0" style="width:13px;height:13px;border-radius:50%;border:2px solid #64748b;display:inline-block;"></span>
            <span id="rs-pip-1" style="width:13px;height:13px;border-radius:50%;border:2px solid #64748b;display:inline-block;"></span>
            <span id="rs-pip-2" style="width:13px;height:13px;border-radius:50%;border:2px solid #64748b;display:inline-block;"></span>
            <span id="rs-pip-boss" style="width:13px;height:13px;border-radius:50%;border:2px solid #64748b;display:inline-block;" title="Arch-Runesmith Sanctum"></span>
          </div>
        </div>
      </div>

      <div class="hud-panel controls-legend" id="rs-legend"></div>

      <div id="rs-slowmo" style="position:fixed;bottom:98px;left:50%;transform:translateX(-50%);background:rgba(56,189,248,0.22);border:1px solid #38bdf8;color:#bae6fd;font-size:11px;font-weight:800;letter-spacing:0.1em;padding:4px 14px;border-radius:999px;opacity:0;transition:opacity 0.15s;pointer-events:none;">
        CHRONO-FORGE ACTIVE (25% TIME)
      </div>

      <div id="rs-wand-dock" style="position:fixed;bottom:10px;left:50%;transform:translateX(-50%);display:flex;gap:8px;pointer-events:auto;">
        <button class="hud-panel" id="rs-slot-core" style="min-width:106px;cursor:pointer;text-align:left;color:#f8fafc;border:1.5px solid rgba(251,191,36,0.4);">
          <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:800;color:#94a3b8;text-transform:uppercase;"><span>Core</span><span id="rs-key-core" style="color:#fde68a;">1</span></div>
          <div id="rs-core-name" style="font-size:12.5px;font-weight:800;margin-top:2px;"></div>
          <div id="rs-core-desc" style="font-size:10px;color:#cbd5e1;"></div>
        </button>
        <button class="hud-panel" id="rs-slot-form" style="min-width:106px;cursor:pointer;text-align:left;color:#f8fafc;border:1.5px solid rgba(56,189,248,0.35);">
          <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:800;color:#94a3b8;text-transform:uppercase;"><span>Form</span><span id="rs-key-form" style="color:#fde68a;">2</span></div>
          <div id="rs-form-name" style="font-size:12.5px;font-weight:800;margin-top:2px;"></div>
          <div id="rs-form-desc" style="font-size:10px;color:#cbd5e1;"></div>
        </button>
        <button class="hud-panel" id="rs-slot-cat" style="min-width:106px;cursor:pointer;text-align:left;color:#f8fafc;border:1.5px solid rgba(192,132,252,0.35);">
          <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:800;color:#94a3b8;text-transform:uppercase;"><span>Catalyst</span><span id="rs-key-cat" style="color:#fde68a;">3</span></div>
          <div id="rs-cat-name" style="font-size:12.5px;font-weight:800;margin-top:2px;"></div>
          <div id="rs-cat-desc" style="font-size:10px;color:#cbd5e1;"></div>
        </button>
      </div>

      <div id="rs-minimap-card" data-control-id="minimap" class="hud-panel minimap-draggable radar-card" style="border-color:rgba(56,189,248,0.42);">
        <canvas id="rs-minimap" width="92" height="92" style="display:block;"></canvas>
      </div>

      <div id="rs-modal" class="game-modal-overlay" style="display:none;"></div>
    `;

    this.gctx.hudRoot.querySelector('#rs-slot-core')?.addEventListener('click', () => this.cycleRune('core'));
    this.gctx.hudRoot.querySelector('#rs-slot-form')?.addEventListener('click', () => this.cycleRune('form'));
    this.gctx.hudRoot.querySelector('#rs-slot-cat')?.addEventListener('click', () => this.cycleRune('catalyst'));
    const miniCanvas = this.gctx.hudRoot.querySelector<HTMLCanvasElement>('#rs-minimap');
    this.hudEls = {
      hp: this.gctx.hudRoot.querySelector<HTMLElement>('#rs-hp'),
      mana: this.gctx.hudRoot.querySelector<HTMLElement>('#rs-mana'),
      dash: this.gctx.hudRoot.querySelector<HTMLElement>('#rs-dash'),
      slowmo: this.gctx.hudRoot.querySelector<HTMLElement>('#rs-slowmo'),
      legend: this.gctx.hudRoot.querySelector<HTMLElement>('#rs-legend'),
      coreKey: this.gctx.hudRoot.querySelector<HTMLElement>('#rs-key-core'),
      formKey: this.gctx.hudRoot.querySelector<HTMLElement>('#rs-key-form'),
      catKey: this.gctx.hudRoot.querySelector<HTMLElement>('#rs-key-cat'),
      miniCanvas,
      miniCtx: miniCanvas ? miniCanvas.getContext('2d') : null,
    };
    this.syncControlsLegend();
    applyTouchLayoutToRoot(this.gctx.touchRoot, 'runeslinger', this.gctx.hudRoot);
    if (isMobilePlatform()) {
      this.ensureTouchControlsMounted();
    }
  }

  private clearTouchControlBindings(): void {
    for (let i = 0; i < this.touchCleanups.length; i++) {
      this.touchCleanups[i]();
    }
    this.touchCleanups.length = 0;
    this.touchAimStickHeld = false;
    this.touchDashBtn = null;
  }

  public ensureTouchControlsMounted(): void {
    const moveStyle = settingsStore.getMobileControlStyle();
    if (this.touchMounted && this.mountedMoveStyle === moveStyle) {
      applyTouchLayoutToRoot(this.gctx.touchRoot, 'runeslinger', this.gctx.hudRoot);
      return;
    }

    this.clearTouchControlBindings();
    this.touchMounted = true;
    this.mountedMoveStyle = moveStyle;

    this.gctx.touchRoot.innerHTML = `
      ${createMoveControlMarkup(moveStyle, 'rs-touch-move', 'moveStick')}
      <button id="rs-touch-shoot" data-control-id="aimStick" class="touch-btn round shoot-btn" aria-label="Shoot Nearest Enemy"><span class="shoot-icon">◎</span><span class="shoot-label">SHOOT</span></button>
      <button id="rs-touch-dash" data-control-id="dash" class="touch-btn round" style="background:linear-gradient(135deg,#059669,#10b981);border-color:#a7f3d0;">DASH</button>
    `;
    const moveControl = this.gctx.touchRoot.querySelector<HTMLElement>('#rs-touch-move');
    const shootBtn = this.gctx.touchRoot.querySelector<HTMLElement>('#rs-touch-shoot');
    const dashBtn = this.gctx.touchRoot.querySelector<HTMLElement>('#rs-touch-dash');

    if (moveControl) {
      const unbindMove =
        moveStyle === 'dpad'
          ? this.input.bindDirectionalPad(moveControl)
          : this.input.bindVirtualStick(moveControl, 'move');
      this.touchCleanups.push(unbindMove);
    }

    if (shootBtn) {
      this.touchCleanups.push(
        this.input.bindShootButton(shootBtn, {
          onPress: () => {
            if (!this.started || this.over || this.loop.isPaused()) return;
            this.touchAimStickHeld = true;
            this.touchTapCastTimer = 0.16;
            this.aimAtNearestEnemy();
            if (this.player.fireCd <= 0) {
              this.castPlayerSpell();
              this.touchTapCastTimer = 0;
            }
          },
          onRelease: () => {
            this.touchAimStickHeld = false;
          },
        })
      );
    }

    this.touchDashBtn = dashBtn;
    if (dashBtn) {
      this.touchCleanups.push(this.input.bindTapButton(dashBtn, () => this.triggerDash()));
      setButtonCooldownVisual(dashBtn, 1 - this.player.dashCd / 1.12);
    }
    applyTouchLayoutToRoot(this.gctx.touchRoot, 'runeslinger', this.gctx.hudRoot);
  }

  private syncControlsLegend(): void {
    this.binds = settingsStore.getAllKeybinds('runeslinger');
    const b = this.binds;
    if (this.hudEls.coreKey) this.hudEls.coreKey.textContent = formatKeyLabel(b.coreSwap);
    if (this.hudEls.formKey) this.hudEls.formKey.textContent = formatKeyLabel(b.formSwap);
    if (this.hudEls.catKey) this.hudEls.catKey.textContent = formatKeyLabel(b.catalystSwap);
    if (this.hudEls.legend) {
      const mv = `${formatKeyLabel(b.moveUp)} ${formatKeyLabel(b.moveLeft)} ${formatKeyLabel(b.moveDown)} ${formatKeyLabel(b.moveRight)}`;
      this.hudEls.legend.innerHTML = `
        <div><kbd>${mv}</kbd> Move &nbsp;|&nbsp; <kbd>Mouse</kbd> Aim &amp; Cast</div>
        <div><kbd>${formatKeyLabel(b.dash)}</kbd> Dash &nbsp;|&nbsp; <kbd>${formatKeyLabel(b.coreSwap)}</kbd> <kbd>${formatKeyLabel(b.formSwap)}</kbd> <kbd>${formatKeyLabel(b.catalystSwap)}</kbd> Forge Runes</div>
      `;
    }
  }

  private setupInputs(): void {
    this.input.onKeyDown((k) => {
      if (!this.started || this.over || this.loop.isPaused()) return;
      if (k === this.binds.dash) this.triggerDash();
      if (k === this.binds.coreSwap) this.cycleRune('core');
      if (k === this.binds.formSwap) this.cycleRune('form');
      if (k === this.binds.catalystSwap) this.cycleRune('catalyst');
    });

    // Quick tap-to-cast on open playfield canvas for touch/mobile players
    const onCanvasTouchStart = () => {
      if (!this.started || this.over || this.loop.isPaused()) return;
      if (!isMobilePlatform() && !this.touchMounted) return;
      this.input.mouse.active = false;
      this.touchTapCastTimer = 0.16;
    };
    this.gctx.canvas.addEventListener('touchstart', onCanvasTouchStart, { passive: true });
    this.extraCleanups.push(() => {
      this.gctx.canvas.removeEventListener('touchstart', onCanvasTouchStart);
    });
  }

  private showIntroModal(result?: { won: boolean }): void {
    this.gctx.setTouchControlsVisible(false);
    const modal = this.gctx.hudRoot.querySelector<HTMLElement>('#rs-modal');
    if (!modal) return;
    const title = result
      ? result.won
        ? 'Arch-Runesmith Vanquished!'
        : 'Cast Into The Aether Void'
      : 'Runeslinger: Shattered Isles';
    const titleColor = result ? (result.won ? '#34d399' : '#fb7185') : '#38bdf8';
    const sub = result
      ? result.won
        ? `You mastered the elemental runes and conquered the Archipelago in <strong>${this.runElapsed.toFixed(1)}s</strong>!`
        : 'Tip: Tap <strong>1, 2, 3</strong> mid-combat to activate 25% Chrono-Forge slow-motion and match elemental weaknesses!'
      : 'Guide <strong>Vaelen</strong> across floating ruins linked by light-bridges. Swap your <strong>3 Spell Runes</strong> mid-combat to exploit elemental weaknesses, shatter the <strong>3 Outer Shrines</strong>, and slay the <strong>Arch-Runesmith</strong>.';

    modal.innerHTML = `
      <div class="game-modal-card" style="border-color:rgba(56,189,248,0.45);">
        <h2 class="game-modal-title" style="color:${titleColor};">${title}</h2>
        <p class="game-modal-sub">${sub}</p>
        <div class="modal-grid">
          <div class="modal-grid-item"><strong style="color:#fb923c;">🔥 Ember Core</strong><br/>2x DMG vs Frost foes</div>
          <div class="modal-grid-item"><strong style="color:#38bdf8;">❄️ Frostbite Core</strong><br/>Chills &amp; 2x DMG vs Fire</div>
          <div class="modal-grid-item"><strong style="color:#e879f9;">⚡ Volt Core</strong><br/>High speed &amp; 2x vs Stone</div>
          <div class="modal-grid-item"><strong style="color:#34d399;">✨ Catalysts</strong><br/>Seeker curves past shields; Cluster splits</div>
        </div>
        <div class="modal-btn-row">
          <button class="btn btn-primary" id="rs-start-btn">${result ? 'Forge New Archipelago' : 'Forge Wand & Enter Isles'}</button>
          <button class="btn btn-glass" id="rs-back-menu">← Menu</button>
        </div>
      </div>
    `;
    modal.style.display = 'flex';
    modal.querySelector('#rs-start-btn')?.addEventListener('click', () => {
      modal.style.display = 'none';
      this.restart();
    });
    modal.querySelector('#rs-back-menu')?.addEventListener('click', () => this.gctx.onExitToMenu());
  }

  private pickIslandFloorTile(role: Island['role'], element: ElementKey): TileCoord {
    if (role === 'BOSS') return RUNESLINGER_TILES.SANCTUM_STONE;
    if (role === 'SPAWN') return RUNESLINGER_TILES.STARLIGHT_FLAGSTONE;
    if (element === 'FIRE') return RUNESLINGER_TILES.VOLCANIC_STONE;
    if (element === 'FROST') return RUNESLINGER_TILES.FROST_STONE;
    if (element === 'STONE') return RUNESLINGER_TILES.ISLAND_STONE;
    return RUNESLINGER_TILES.ASTRAL_FLOOR;
  }

  private buildIslandProps(
    ix: number,
    iy: number,
    rx: number,
    ry: number,
    role: Island['role'],
    obelisks: Circle[],
    seed: number
  ): IslandProp[] {
    const props: IslandProp[] = [];
    const count = role === 'BOSS' ? 6 : role === 'SHRINE' ? 4 : 3;
    const candidates: TileCoord[] = [
      RUNESLINGER_TILES.CRYSTAL_A,
      RUNESLINGER_TILES.CRYSTAL_B,
      RUNESLINGER_TILES.BROKEN_COLUMN,
    ];
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + seed * 0.85 + 0.35;
      const px = ix + Math.cos(a) * rx * 0.72;
      const py = iy + Math.sin(a) * ry * 0.72;
      let tooClose = false;
      for (let o = 0; o < obelisks.length; o++) {
        const ob = obelisks[o];
        if (Math.hypot(px - ob.x, py - ob.y) < ob.r + 34) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const tile = candidates[(k + seed) % candidates.length];
      props.push({
        x: px,
        y: py,
        tile,
        size: tile === RUNESLINGER_TILES.BROKEN_COLUMN ? 34 : 30,
      });
    }
    return props;
  }

  private seedWorld(): void {
    const islands: Island[] = [];
    const bridges: Bridge[] = [];

    const makePoly = (cx: number, cy: number, rx: number, ry: number, pts: number, seed: number) =>
      Array.from({ length: pts }, (_, p) => {
        const a = (p / pts) * Math.PI * 2;
        const j = 0.93 + Math.sin(p * 3.7 + seed) * 0.06;
        return { x: cx + Math.cos(a) * rx * j, y: cy + Math.sin(a) * ry * j };
      });

    const spawnObelisks: Circle[] = [
      { x: -110, y: -80, r: 24 },
      { x: 110, y: -80, r: 24 },
      { x: -110, y: 80, r: 24 },
      { x: 110, y: 80, r: 24 },
    ];
    islands.push({
      id: 0,
      role: 'SPAWN',
      x: 0,
      y: 0,
      rx: 250,
      ry: 210,
      poly: makePoly(0, 0, 250, 210, 18, 0),
      element: 'ARC',
      floorTile: this.pickIslandFloorTile('SPAWN', 'ARC'),
      cleared: true,
      obelisks: spawnObelisks,
      props: this.buildIslandProps(0, 0, 250, 210, 'SPAWN', spawnObelisks, 0),
    });

    const ringCount = 6;
    const ringRadius = 740;
    const shrineElements: ElementKey[] = ['FIRE', 'FROST', 'STONE'];
    let shrineIdx = 0;

    for (let i = 0; i < ringCount; i++) {
      const angle = (i * Math.PI * 2) / ringCount + (Math.random() * 0.22 - 0.11);
      const dist = ringRadius + (Math.random() * 90 - 45);
      const isShrine = i % 2 === 0;
      const role = isShrine ? 'SHRINE' : 'ARENA';
      const element: ElementKey = isShrine
        ? shrineElements[shrineIdx++ % shrineElements.length]
        : (['FIRE', 'FROST', 'ARC'][i % 3] as ElementKey);
      const ix = Math.cos(angle) * dist;
      const iy = Math.sin(angle) * dist;
      const rx = isShrine ? 290 : 230;
      const ry = isShrine ? 250 : 200;

      const obelisks: Circle[] = isShrine
        ? [
            { x: ix - 115, y: iy - 85, r: 26 },
            { x: ix + 115, y: iy - 85, r: 26 },
            { x: ix - 115, y: iy + 85, r: 26 },
            { x: ix + 115, y: iy + 85, r: 26 },
          ]
        : [{ x: ix, y: iy, r: 30 }];

      islands.push({
        id: i + 1,
        role,
        x: ix,
        y: iy,
        rx,
        ry,
        poly: makePoly(ix, iy, rx, ry, 18, i + 1),
        element,
        floorTile: this.pickIslandFloorTile(role, element),
        cleared: false,
        obelisks,
        props: this.buildIslandProps(ix, iy, rx, ry, role, obelisks, i + 1),
      });

      bridges.push({
        from: 0,
        to: i + 1,
        x1: 0,
        y1: 0,
        x2: 0,
        y2: 0,
        angle: 0,
        length: 0,
        width: 94,
        active: true,
      });
      bridges.push({
        from: i + 1,
        to: ((i + 1) % ringCount) + 1,
        x1: 0,
        y1: 0,
        x2: 0,
        y2: 0,
        angle: 0,
        length: 0,
        width: 94,
        active: true,
      });
    }

    const bossAngle = -Math.PI / 4;
    const bx = Math.cos(bossAngle) * 1360;
    const by = Math.sin(bossAngle) * 1360;
    const bossObelisks: Circle[] = [
      { x: bx - 140, y: by - 110, r: 28 },
      { x: bx + 140, y: by - 110, r: 28 },
      { x: bx - 140, y: by + 110, r: 28 },
      { x: bx + 140, y: by + 110, r: 28 },
    ];
    islands.push({
      id: 7,
      role: 'BOSS',
      x: bx,
      y: by,
      rx: 340,
      ry: 290,
      poly: makePoly(bx, by, 340, 290, 22, 9),
      element: 'ARC',
      floorTile: this.pickIslandFloorTile('BOSS', 'ARC'),
      cleared: false,
      obelisks: bossObelisks,
      props: this.buildIslandProps(bx, by, 340, 290, 'BOSS', bossObelisks, 9),
    });
    bridges.push({
      from: 6,
      to: 7,
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      angle: 0,
      length: 0,
      width: 96,
      active: false,
      isBossBridge: true,
    });

    for (const b of bridges) {
      b.x1 = islands[b.from].x;
      b.y1 = islands[b.from].y;
      b.x2 = islands[b.to].x;
      b.y2 = islands[b.to].y;
      b.angle = Math.atan2(b.y2 - b.y1, b.x2 - b.x1);
      b.length = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
    }

    // Compute exact archipelago bounds for smooth camera clamping
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const isl of islands) {
      if (isl.x - isl.rx < minX) minX = isl.x - isl.rx;
      if (isl.x + isl.rx > maxX) maxX = isl.x + isl.rx;
      if (isl.y - isl.ry < minY) minY = isl.y - isl.ry;
      if (isl.y + isl.ry > maxY) maxY = isl.y + isl.ry;
    }
    this.worldBounds.minX = minX - 80;
    this.worldBounds.maxX = maxX + 80;
    this.worldBounds.minY = minY - 80;
    this.worldBounds.maxY = maxY + 80;

    this.world = { islands, bridges };
    this.cachedObelisks = islands.flatMap((isl) => isl.obelisks);

    const starPalette = ['#bae6fd', '#fde68a', '#f5d0fe', '#ffffff'];
    this.stars = Array.from({ length: 140 }, (_, i) => ({
      x: (Math.random() - 0.5) * 3200,
      y: (Math.random() - 0.5) * 3200,
      size: Math.random() * 2.1 + 0.6,
      alpha: Math.random() * 0.6 + 0.2,
      twinkleOffset: Math.random() * Math.PI * 2,
      color: starPalette[i % starPalette.length],
    }));

    this.enemies = [];
    let eid = 1;
    for (const isl of islands) {
      if (isl.role === 'SPAWN') continue;
      if (isl.role === 'SHRINE') {
        this.enemies.push({
          id: eid++,
          type: 'WARDEN',
          islandId: isl.id,
          x: isl.x,
          y: isl.y,
          kbX: 0,
          kbY: 0,
          radius: 26,
          hp: 260,
          maxHp: 260,
          element: isl.element,
          speed: 98,
          facing: 0,
          attackCd: 1.22,
          windupActive: false,
          windupAngle: 0,
          patternStep: 0,
          phaseTimer: 0,
          chillTimer: 0,
          burnTimer: 0,
          burnSparkCd: 0,
          shieldBrokenTimer: 0,
          hitFlash: 0,
          detectRange: 340,
          alerted: false,
        });
        for (let k = 0; k < 2; k++) {
          const a = k * Math.PI + 0.5;
          this.enemies.push({
            id: eid++,
            type: 'KNIGHT',
            islandId: isl.id,
            x: isl.x + Math.cos(a) * 95,
            y: isl.y + Math.sin(a) * 95,
            kbX: 0,
            kbY: 0,
            radius: 16,
            hp: 85,
            maxHp: 85,
            element: isl.element,
            speed: 148,
            facing: a,
            attackCd: 1.35,
            windupActive: false,
            windupAngle: a,
            patternStep: 0,
            phaseTimer: 0,
            chillTimer: 0,
            burnTimer: 0,
            burnSparkCd: 0,
            shieldBrokenTimer: 0,
            hitFlash: 0,
            detectRange: 270,
            alerted: false,
          });
        }
      } else if (isl.role === 'ARENA') {
        for (let k = 0; k < 3; k++) {
          const a = (k * Math.PI * 2) / 3;
          this.enemies.push({
            id: eid++,
            type: k === 0 ? 'AEGIS' : 'SWARMER',
            islandId: isl.id,
            x: isl.x + Math.cos(a) * 85,
            y: isl.y + Math.sin(a) * 85,
            kbX: 0,
            kbY: 0,
            radius: k === 0 ? 18 : 13,
            hp: k === 0 ? 105 : 55,
            maxHp: k === 0 ? 105 : 55,
            element: isl.element,
            speed: k === 0 ? 108 : 190,
            facing: a,
            attackCd: 1.35,
            windupActive: false,
            windupAngle: a,
            patternStep: 0,
            phaseTimer: 0,
            chillTimer: 0,
            burnTimer: 0,
            burnSparkCd: 0,
            shieldBrokenTimer: 0,
            hitFlash: 0,
            detectRange: k === 0 ? 280 : 250,
            alerted: false,
          });
        }
      } else if (isl.role === 'BOSS') {
        this.enemies.push({
          id: eid++,
          type: 'BOSS',
          islandId: isl.id,
          x: isl.x,
          y: isl.y,
          kbX: 0,
          kbY: 0,
          radius: 36,
          hp: 650,
          maxHp: 650,
          element: 'FIRE',
          speed: 118,
          facing: 0,
          attackCd: 0.96,
          windupActive: false,
          windupAngle: 0,
          patternStep: 0,
          phaseTimer: 6.5,
          chillTimer: 0,
          burnTimer: 0,
          burnSparkCd: 0,
          shieldBrokenTimer: 0,
          hitFlash: 0,
          detectRange: 420,
          alerted: false,
        });
      }
    }

    this.player = {
      x: 0,
      y: 0,
      prevX: 0,
      prevY: 0,
      vx: 0,
      vy: 0,
      r: 16,
      aimX: 1,
      aimY: 0,
      hp: 100,
      maxHp: 100,
      mana: 100,
      maxMana: 100,
      fireCd: 0,
      dashCd: 0,
      dashTime: 0,
      invuln: 0,
      attackAnimTimer: 0,
      hitFlashTimer: 0,
    };
    this.projectiles = [];
    this.activeArcs.length = 0;
    this.fx.clear();
    this.ghostTrail.clear();
    this.orbPool.clear();
    this.combo.reset();
    this.screenPulse.clear();
    this.shrinesDestroyed = 0;
    this.over = false;
    this.victorySlowMo = false;
    this.runElapsed = 0;
    this.dashGhostTimer = 0;
    this.outOfRangeTextCd = 0;
    this.bossBridgeUnlockFlash = 0;
    this.touchTapCastTimer = 0;
    this.touchAimStickHeld = false;
    this.lockedEnemy = null;
    this.lastHpPct = -1;
    this.lastManaPct = -1;
    this.lastDashPct = -1;
    this.minimapFrame = 0;
    this.lastMiniPx = -99999;
    this.lastMiniPy = -99999;
    this.simTick = 0;
    this.lastWalkableIslandIdx = 0;
    this.clearIslandCache();
    this.islandAtlasBaked = false;
    this.camera.snapTo(0, 0);
    this.loop.resetEffects();
    this.updateWandHud();
    this.updateObjectiveHud();
    this.syncBars();
  }

  private cycleRune(slot: 'core' | 'form' | 'catalyst'): void {
    if (!this.started || this.over) return;
    const len =
      slot === 'core'
        ? RUNE_CATALOG.cores.length
        : slot === 'form'
        ? RUNE_CATALOG.forms.length
        : RUNE_CATALOG.catalysts.length;
    this.equipped[slot] = (this.equipped[slot] + 1) % len;
    this.loop.triggerSlowMo(1.1, 0.25);
    this.updateWandHud();
    this.fx.spawnRing(this.player.x, this.player.y, 64, '#38bdf8', 0.3, 3);
    this.fx.spawnText(this.player.x, this.player.y - 34, 'CHRONO-FORGE!', '#38bdf8', 1.05);
  }

  private updateWandHud(): void {
    const c = RUNE_CATALOG.cores[this.equipped.core];
    const f = RUNE_CATALOG.forms[this.equipped.form];
    const cat = RUNE_CATALOG.catalysts[this.equipped.catalyst];
    const col = ELEMENTS[c.element].color;
    const coreEl = this.gctx.hudRoot.querySelector('#rs-core-name');
    const coreDesc = this.gctx.hudRoot.querySelector('#rs-core-desc');
    const formEl = this.gctx.hudRoot.querySelector('#rs-form-name');
    const formDesc = this.gctx.hudRoot.querySelector('#rs-form-desc');
    const catEl = this.gctx.hudRoot.querySelector('#rs-cat-name');
    const catDesc = this.gctx.hudRoot.querySelector('#rs-cat-desc');
    if (coreEl) coreEl.innerHTML = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${col};margin-right:6px;box-shadow:0 0 8px ${col};"></span>${c.name}`;
    if (coreDesc) coreDesc.textContent = c.desc;
    if (formEl) formEl.textContent = f.name;
    if (formDesc) formDesc.textContent = f.desc;
    if (catEl) catEl.textContent = cat.name;
    if (catDesc) catDesc.textContent = cat.desc;
  }

  private updateObjectiveHud(): void {
    for (let i = 0; i < 3; i++) {
      const pip = this.gctx.hudRoot.querySelector<HTMLElement>(`#rs-pip-${i}`);
      if (pip) {
        const lit = i < this.shrinesDestroyed;
        pip.style.background = lit ? '#fbbf24' : 'transparent';
        pip.style.borderColor = lit ? '#fef08a' : '#64748b';
        pip.style.boxShadow = lit ? '0 0 10px #f59e0b' : 'none';
      }
    }
    const bossPip = this.gctx.hudRoot.querySelector<HTMLElement>('#rs-pip-boss');
    const obj = this.gctx.hudRoot.querySelector<HTMLElement>('#rs-obj-text');
    if (this.shrinesDestroyed >= 3) {
      if (bossPip) {
        bossPip.style.borderColor = '#fb7185';
        bossPip.style.boxShadow = '0 0 12px #f43f5e';
      }
      if (obj) {
        obj.textContent = 'NE Bridge Open: Slay Arch-Runesmith!';
        obj.style.color = '#fb7185';
      }
    } else {
      if (bossPip) {
        bossPip.style.borderColor = '#64748b';
        bossPip.style.boxShadow = 'none';
      }
      if (obj) {
        obj.textContent = `Shatter Outer Shrines (${this.shrinesDestroyed}/3)`;
        obj.style.color = '#fbbf24';
      }
    }
  }

  private triggerDash(): void {
    if (!this.started || this.over || this.player.dashCd > 0) return;
    const mv = this.input.getMoveVector(this.binds.moveUp, this.binds.moveDown, this.binds.moveLeft, this.binds.moveRight);
    const len = Math.hypot(mv.x, mv.y);
    const dx = len > 0.05 ? mv.x / len : this.player.aimX;
    const dy = len > 0.05 ? mv.y / len : this.player.aimY;

    this.player.vx = dx * 770;
    this.player.vy = dy * 770;
    this.player.dashTime = 0.16;
    this.player.invuln = Math.max(this.player.invuln, 0.28);
    this.player.dashCd = 1.12;
    this.dashGhostTimer = 0;
    const ghostVariant = this.combo.count >= 4 ? 'ghost_gold' : 'ghost_cyan';
    this.ghostTrail.spawn(
      'vaelen',
      this.player.x,
      this.player.y - 3,
      48,
      HERO_FRAMES.DASH,
      this.player.aimX < -0.02,
      ghostVariant,
      0.22
    );
    triggerHaptic('dash');
    this.fx.spawnBurst(this.player.x, this.player.y, '#34d399', 14, 180);
  }

  private handleOrbCollect(kind: PickupKind, value: number): void {
    if (kind === 'hp') {
      const before = this.player.hp;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + value);
      const gained = Math.round(this.player.hp - before);
      if (gained > 0) {
        this.fx.spawnText(this.player.x, this.player.y - 30, `+${gained} HP`, '#fb7185', 0.92);
      }
      this.fx.spawnBurst(this.player.x, this.player.y, '#fb7185', 5, 95);
    } else if (kind === 'mana') {
      this.player.mana = Math.min(this.player.maxMana, this.player.mana + value);
      this.fx.spawnBurst(this.player.x, this.player.y, '#38bdf8', 5, 95);
    }
    triggerHaptic('light');
  }

  private castPlayerSpell(): void {
    const p = this.player;
    const core = RUNE_CATALOG.cores[this.equipped.core];
    const form = RUNE_CATALOG.forms[this.equipped.form];
    const cat = RUNE_CATALOG.catalysts[this.equipped.catalyst];
    const manaCost = core.mana + form.mana + cat.mana;
    if (p.mana < manaCost) return;

    p.mana -= manaCost;
    p.fireCd = form.cooldown;
    p.attackAnimTimer = 0.18;

    const baseA = Math.atan2(p.aimY, p.aimX);
    for (let i = 0; i < form.count; i++) {
      let angle = baseA;
      if (form.id === 'volley') {
        angle = baseA + (i - (form.count - 1) / 2) * (form.spread / (form.count - 1));
      } else if (form.id === 'nova') {
        angle = baseA + (i * Math.PI * 2) / form.count;
      }
      const sx = p.x + Math.cos(angle) * 22;
      const sy = p.y + Math.sin(angle) * 22;
      this.projectiles.push({
        fromPlayer: true,
        startX: sx,
        startY: sy,
        prevX: sx,
        prevY: sy,
        x: sx,
        y: sy,
        vx: Math.cos(angle) * core.speed,
        vy: Math.sin(angle) * core.speed,
        speed: core.speed,
        radius: core.radius,
        dmg: core.dmg,
        element: core.element,
        catalyst: cat.id,
        bounces: cat.id === 'ricochet' ? 3 : 0,
        life: 1.65,
      });
    }
  }

  private clearIslandCache(): void {
    for (const entry of this.islandSpriteCache.values()) {
      entry.canvas.width = 0;
      entry.canvas.height = 0;
    }
    this.islandSpriteCache.clear();
  }

  private getOrBakeIslandSprite(
    isl: Island,
    scale: number
  ): { canvas: HTMLCanvasElement; cleared: boolean; scale: number; ox: number; oy: number; w: number; h: number } | null {
    const existing = this.islandSpriteCache.get(isl.id);
    if (existing && existing.cleared === isl.cleared && existing.scale === scale) {
      return existing;
    }
    if (existing) {
      existing.canvas.width = 0;
      existing.canvas.height = 0;
      this.islandSpriteCache.delete(isl.id);
    }
    if (typeof document === 'undefined') return null;

    const padX = 24;
    const padTop = 24;
    const padBottom = 56;
    const worldW = Math.ceil(isl.rx * 2 + padX * 2);
    const worldH = Math.ceil(isl.ry * 2 + padTop + padBottom);
    const ox = isl.x - isl.rx - padX;
    const oy = isl.y - isl.ry - padTop;

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(64, Math.round(worldW * scale));
    canvas.height = Math.max(64, Math.round(worldH * scale));
    const octx = canvas.getContext('2d');
    if (!octx) return null;

    octx.setTransform(scale, 0, 0, scale, -ox * scale, -oy * scale);
    const downscaling = scale < 0.99;
    octx.imageSmoothingEnabled = downscaling;
    if (downscaling) {
      octx.imageSmoothingQuality = 'medium';
    }

    const cliffPat = worldArt.getPattern(
      octx,
      'runeslinger',
      RUNESLINGER_TILES.CLIFF_RIM[0],
      RUNESLINGER_TILES.CLIFF_RIM[1],
      1.25
    );
    const rimPat = worldArt.getPattern(
      octx,
      'runeslinger',
      RUNESLINGER_TILES.CLIFF_RIM[0],
      RUNESLINGER_TILES.CLIFF_RIM[1],
      1
    );
    const floorPat = worldArt.getPattern(octx, 'runeslinger', isl.floorTile[0], isl.floorTile[1], 1.5);

    this.tracePoly(octx, isl.poly, 30);
    octx.fillStyle = cliffPat ?? '#0a1120';
    octx.fill();
    octx.fillStyle = 'rgba(5, 8, 18, 0.62)';
    octx.fill();
    octx.strokeStyle = '#040710';
    octx.lineWidth = 4;
    octx.lineJoin = 'round';
    octx.stroke();

    this.tracePoly(octx, isl.poly, 0);
    octx.fillStyle = floorPat ?? (isl.role === 'BOSS' ? '#1f122b' : '#152039');
    octx.fill();

    octx.strokeStyle = '#070b16';
    octx.lineWidth = 12;
    octx.lineJoin = 'round';
    octx.stroke();

    if (rimPat) {
      octx.strokeStyle = rimPat;
      octx.lineWidth = 8;
      octx.stroke();
    }

    octx.strokeStyle = isl.cleared ? '#475569' : ELEMENTS[isl.element].color;
    octx.lineWidth = 2.5;
    octx.stroke();

    const entry = { canvas, cleared: isl.cleared, scale, ox, oy, w: worldW, h: worldH };
    this.islandSpriteCache.set(isl.id, entry);
    return entry;
  }

  private isWalkable(x: number, y: number): boolean {
    const islands = this.world.islands;
    // O(1) fast-path: test the most recently occupied island first
    const hint = islands[this.lastWalkableIslandIdx];
    if (hint) {
      const hdx = (x - hint.x) / (hint.rx * 0.91);
      const hdy = (y - hint.y) / (hint.ry * 0.91);
      if (hdx * hdx + hdy * hdy <= 1) return true;
    }
    for (let i = 0; i < islands.length; i++) {
      if (i === this.lastWalkableIslandIdx) continue;
      const isl = islands[i];
      const dx = (x - isl.x) / (isl.rx * 0.91);
      const dy = (y - isl.y) / (isl.ry * 0.91);
      if (dx * dx + dy * dy <= 1) {
        this.lastWalkableIslandIdx = i;
        return true;
      }
    }
    const bridges = this.world.bridges;
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i];
      if (!b.active) continue;
      if (distToSegment(x, y, b.x1, b.y1, b.x2, b.y2) <= b.width * 0.5) return true;
    }
    return false;
  }

  /**
   * Moves an entity cleanly across islands and diagonal bridges without snagging on
   * angled bridge edges (tests full diagonal vector first, then axis slides, then bridge tangent).
   */
  private moveWalkable(ent: { x: number; y: number }, dx: number, dy: number, zeroBlockedVel?: { vx: number; vy: number }): void {
    const nx = ent.x + dx;
    const ny = ent.y + dy;
    if (this.isWalkable(nx, ny)) {
      ent.x = nx;
      ent.y = ny;
      return;
    }

    let movedX = false;
    let movedY = false;
    if (this.isWalkable(nx, ent.y)) {
      ent.x = nx;
      movedX = true;
    }
    if (this.isWalkable(ent.x, ny)) {
      ent.y = ny;
      movedY = true;
    }

    if (!movedX && !movedY) {
      // Slide cleanly along active diagonal bridge tangents if pressed into a bridge railing
      const bridges = this.world.bridges;
      for (let i = 0; i < bridges.length; i++) {
        const b = bridges[i];
        if (!b.active || b.length <= 1) continue;
        if (distToSegment(ent.x, ent.y, b.x1, b.y1, b.x2, b.y2) <= b.width * 0.55) {
          const tx = (b.x2 - b.x1) / b.length;
          const ty = (b.y2 - b.y1) / b.length;
          const proj = dx * tx + dy * ty;
          const sx = ent.x + tx * proj;
          const sy = ent.y + ty * proj;
          if (this.isWalkable(sx, sy)) {
            ent.x = sx;
            ent.y = sy;
            return;
          }
        }
      }
    }

    if (zeroBlockedVel) {
      if (!movedX) zeroBlockedVel.vx = 0;
      if (!movedY) zeroBlockedVel.vy = 0;
    }
  }

  /** Pure nearest-enemy auto-lock for the instant 1-tap/hold mobile SHOOT button. */
  private aimAtNearestEnemy(): void {
    const p = this.player;
    this.aimCandidates.length = 0;
    let count = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!isEnemyEngageable(p.x, p.y, e.x, e.y, e.detectRange, e.alerted, this.engageBounds)) continue;
      let slot: PooledAimCandidate;
      if (count < this.aimCandidatePool.length) {
        slot = this.aimCandidatePool[count];
      } else {
        slot = { x: 0, y: 0, priority: 1, radius: 16, enemy: null };
        this.aimCandidatePool.push(slot);
      }
      slot.x = e.x;
      slot.y = e.y;
      slot.radius = e.radius;
      slot.priority = 1;
      slot.enemy = e;
      this.aimCandidates.push(slot);
      count++;
    }
    const nearest = findNearestTarget(p.x, p.y, this.aimCandidates, MAX_PLAYER_PROJ_DIST);
    if (nearest) {
      p.aimX = nearest.aimX;
      p.aimY = nearest.aimY;
      this.lockedEnemy = nearest.lockedTarget ? (nearest.lockedTarget as PooledAimCandidate).enemy : null;
    } else {
      this.lockedEnemy = null;
    }
  }

  private getEnemyContactDamage(type: Enemy['type']): number {
    if (type === 'BOSS') return 30;
    if (type === 'WARDEN') return 28;
    return 22;
  }

  private step(dt: number, rawDt: number): void {
    const p = this.player;
    p.prevX = p.x;
    p.prevY = p.y;

    if (this.victorySlowMo) {
      this.fx.update(dt);
      this.ghostTrail.update(dt);
      this.screenPulse.update(dt);
      this.orbPool.update(dt, p.x, p.y, 160, p.r + 16, this.onOrbCollectedBound);
      for (let i = this.activeArcs.length - 1; i >= 0; i--) {
        this.activeArcs[i].life -= dt;
        if (this.activeArcs[i].life <= 0) this.activeArcs.splice(i, 1);
      }
      this.camera.follow(p.x, p.y, 0, 0, 0, dt, 5.0);
      this.camera.x = clamp(this.camera.x, this.worldBounds.minX, this.worldBounds.maxX);
      this.camera.y = clamp(this.camera.y, this.worldBounds.minY, this.worldBounds.maxY);
      return;
    }
    if (!this.started || this.over) return;
    this.simTick++;
    this.outOfRangeTextCd = Math.max(0, this.outOfRangeTextCd - rawDt);
    this.bossBridgeUnlockFlash = Math.max(0, this.bossBridgeUnlockFlash - rawDt);
    this.touchTapCastTimer = Math.max(0, this.touchTapCastTimer - rawDt);

    this.combo.update(rawDt);
    this.ghostTrail.update(rawDt);
    this.screenPulse.update(rawDt);

    for (let i = this.activeArcs.length - 1; i >= 0; i--) {
      this.activeArcs[i].life -= rawDt;
      if (this.activeArcs[i].life <= 0) {
        this.activeArcs.splice(i, 1);
      }
    }

    const slowActive = this.loop.isSlowMoActive();
    if (slowActive !== this.lastSlowMoVisible) {
      this.lastSlowMoVisible = slowActive;
      if (this.hudEls.slowmo) this.hudEls.slowmo.style.opacity = slowActive ? '1' : '0';
    }

    p.fireCd = Math.max(0, p.fireCd - dt);
    p.dashCd = Math.max(0, p.dashCd - rawDt);
    p.dashTime = Math.max(0, p.dashTime - rawDt);
    p.invuln = Math.max(0, p.invuln - rawDt);
    p.attackAnimTimer = Math.max(0, p.attackAnimTimer - rawDt);
    p.hitFlashTimer = Math.max(0, p.hitFlashTimer - rawDt);
    p.mana = Math.min(p.maxMana, p.mana + 26 * rawDt);

    const mv = this.input.getMoveVector(this.binds.moveUp, this.binds.moveDown, this.binds.moveLeft, this.binds.moveRight);
    const moveSpeed = 280 * this.combo.getSpeedMult();
    if (p.dashTime <= 0) {
      p.vx += (mv.x * moveSpeed - p.vx) * Math.min(1, rawDt * 14);
      p.vy += (mv.y * moveSpeed - p.vy) * Math.min(1, rawDt * 14);
    } else {
      this.dashGhostTimer -= rawDt;
      if (this.dashGhostTimer <= 0) {
        this.dashGhostTimer = 0.038;
        const ghostVariant = this.combo.count >= 4 ? 'ghost_gold' : 'ghost_cyan';
        this.ghostTrail.spawn(
          'vaelen',
          p.x,
          p.y - 3,
          48,
          HERO_FRAMES.DASH,
          p.aimX < -0.02,
          ghostVariant,
          0.22
        );
      }
      this.fx.spawnBurst(p.x, p.y, '#34d399', 1, 45);
    }

    const prevPx = p.x;
    const prevPy = p.y;
    this.moveWalkable(p, p.vx * rawDt, p.vy * rawDt, p);

    const obelisks = this.cachedObelisks;
    if (resolveCircleObstacles(p, obelisks) && !this.isWalkable(p.x, p.y)) {
      p.x = prevPx;
      p.y = prevPy;
    }

    // Update camera and clamp within archipelago bounds
    this.camera.follow(p.x, p.y, p.aimX, p.aimY, 64, rawDt, 8.0);
    this.camera.x = clamp(this.camera.x, this.worldBounds.minX, this.worldBounds.maxX);
    this.camera.y = clamp(this.camera.y, this.worldBounds.minY, this.worldBounds.maxY);

    // Snapshot tight visible camera bounds (24px margin) for anti-sniping & mobile aim-assist
    const rawEngage = this.camera.getVisibleBounds(this.viewW, this.viewH, 24);
    this.engageBounds.minX = rawEngage.minX;
    this.engageBounds.maxX = rawEngage.maxX;
    this.engageBounds.minY = rawEngage.minY;
    this.engageBounds.maxY = rawEngage.maxY;

    // Resolve Aim: desktop mouse stays 100% pure manual cursor aim; mobile uses Aim Assist + soft auto-lock
    const usingTouchInput =
      isMobilePlatform() ||
      this.input.touch.aiming ||
      this.touchAimStickHeld ||
      (this.touchMounted && !this.input.mouse.active);

    if (usingTouchInput) {
      if (this.input.touch.aiming || this.simTick % 3 === 0) {
        const assistEnabled = settingsStore.getAimAssist();
        this.aimCandidates.length = 0;
        if (assistEnabled) {
          let count = 0;
          for (let i = 0; i < this.enemies.length; i++) {
            const e = this.enemies[i];
            if (!isEnemyEngageable(p.x, p.y, e.x, e.y, e.detectRange, e.alerted, this.engageBounds)) {
              continue;
            }
            let slot: PooledAimCandidate;
            if (count < this.aimCandidatePool.length) {
              slot = this.aimCandidatePool[count];
            } else {
              slot = { x: 0, y: 0, priority: 1, radius: 16, enemy: null };
              this.aimCandidatePool.push(slot);
            }
            slot.x = e.x;
            slot.y = e.y;
            slot.radius = e.radius;
            slot.priority = e.type === 'BOSS' ? 1.25 : e.type === 'WARDEN' ? 1.15 : 1.0;
            slot.enemy = e;
            this.aimCandidates.push(slot);
            count++;
          }
        }

        const aimRes = resolveAimAssist(
          p.x,
          p.y,
          p.aimX,
          p.aimY,
          this.input.touch.aiming,
          this.input.touch.aimX,
          this.input.touch.aimY,
          this.aimCandidates,
          assistEnabled,
          AIM_ASSIST_CONE_RAD
        );
        p.aimX = aimRes.aimX;
        p.aimY = aimRes.aimY;
        this.lockedEnemy = aimRes.lockedTarget ? (aimRes.lockedTarget as PooledAimCandidate).enemy : null;
      }
    } else {
      this.lockedEnemy = null;
      if (this.input.mouse.active) {
        const camScale = this.camera.computeScale(this.viewW, this.viewH);
        const worldMx = (this.input.mouse.x - this.viewW / 2) / camScale + this.camera.x;
        const worldMy = (this.input.mouse.y - this.viewH / 2) / camScale + this.camera.y;
        const len = Math.hypot(worldMx - p.x, worldMy - p.y);
        if (len > 1) {
          p.aimX = (worldMx - p.x) / len;
          p.aimY = (worldMy - p.y) / len;
        }
      }
    }

    const wantsCast = usingTouchInput
      ? this.input.touch.aiming || this.touchAimStickHeld || this.touchTapCastTimer > 0
      : this.input.mouse.leftDown;
    if (wantsCast && p.fireCd <= 0) {
      if (usingTouchInput && !this.input.touch.aiming) {
        this.aimAtNearestEnemy();
      }
      this.castPlayerSpell();
      this.touchTapCastTimer = 0;
    }

    // Enemies (Squared-distance sleep culling so far-off islands run 0 AI/physics!)
    const kbDamp = Math.exp(-12 * dt);
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const distSq = dx * dx + dy * dy;
      const sleepRadius = Math.max(e.detectRange * 1.45, 460);
      if (!e.alerted && distSq > sleepRadius * sleepRadius) {
        continue;
      }

      e.hitFlash = Math.max(0, e.hitFlash - rawDt);
      e.chillTimer = Math.max(0, e.chillTimer - dt);
      e.burnTimer = Math.max(0, e.burnTimer - dt);
      e.shieldBrokenTimer = Math.max(0, e.shieldBrokenTimer - dt);
      if (e.burnTimer > 0) {
        e.burnSparkCd -= dt;
        if (e.burnSparkCd <= 0) {
          e.burnSparkCd = 0.22;
          this.fx.spawnBurst(e.x, e.y - e.radius * 0.35, '#fb923c', 2, 55);
        }
      }
      const speedMult = e.chillTimer > 0 ? 0.55 : 1;

      // Smoothly apply & damp spell knockback impulse
      if (e.kbX * e.kbX + e.kbY * e.kbY > 9) {
        const preKbX = e.x;
        const preKbY = e.y;
        this.moveWalkable(e, e.kbX * dt, e.kbY * dt);
        this.scratchCircle.x = e.x;
        this.scratchCircle.y = e.y;
        this.scratchCircle.r = e.radius;
        if (resolveCircleObstacles(this.scratchCircle, obelisks)) {
          if (this.isWalkable(this.scratchCircle.x, this.scratchCircle.y)) {
            e.x = this.scratchCircle.x;
            e.y = this.scratchCircle.y;
          } else {
            e.x = preKbX;
            e.y = preKbY;
          }
        }
        e.kbX *= kbDamp;
        e.kbY *= kbDamp;
      } else {
        e.kbX = 0;
        e.kbY = 0;
      }

      const dist = Math.sqrt(distSq);
      const inRange = dist <= e.detectRange;
      const leashRange = Math.max(e.detectRange * 1.4, 420);
      if (inRange && !e.alerted) {
        e.alerted = true;
        e.attackCd = Math.max(e.attackCd, 0.52);
        e.windupActive = false;
        this.fx.spawnText(e.x, e.y - e.radius - 24, '!', '#fde047', 1.15);
      } else if (!inRange && e.alerted && dist > leashRange) {
        e.alerted = false;
        e.windupActive = false;
      }

      if (e.alerted) {
        const aimToPlayer = Math.atan2(dy, dx);
        e.facing = aimToPlayer;
        const isMajor = e.type === 'WARDEN' || e.type === 'BOSS';
        const stopDist = isMajor ? 190 : 38;
        const moveScale = isMajor && e.windupActive ? 0.35 : 1;
        if (dist > stopDist && dist > 1) {
          const prevEx = e.x;
          const prevEy = e.y;
          const stepX = (dx / dist) * e.speed * speedMult * moveScale * dt;
          const stepY = (dy / dist) * e.speed * speedMult * moveScale * dt;
          this.moveWalkable(e, stepX, stepY);

          this.scratchCircle.x = e.x;
          this.scratchCircle.y = e.y;
          this.scratchCircle.r = e.radius;
          if (resolveCircleObstacles(this.scratchCircle, obelisks)) {
            if (this.isWalkable(this.scratchCircle.x, this.scratchCircle.y)) {
              e.x = this.scratchCircle.x;
              e.y = this.scratchCircle.y;
            } else {
              e.x = prevEx;
              e.y = prevEy;
            }
          }
        } else {
          this.scratchCircle.x = e.x;
          this.scratchCircle.y = e.y;
          this.scratchCircle.r = e.radius;
          if (resolveCircleObstacles(this.scratchCircle, obelisks) && this.isWalkable(this.scratchCircle.x, this.scratchCircle.y)) {
            e.x = this.scratchCircle.x;
            e.y = this.scratchCircle.y;
          }
        }

        if (dist < p.r + e.radius && p.invuln <= 0) {
          this.damagePlayer(this.getEnemyContactDamage(e.type));
        }

        const fireRange = Math.max(e.detectRange * 1.18, 360);
        if (dist <= fireRange) {
          e.attackCd -= dt * speedMult;
          if (isMajor && e.attackCd > 0 && e.attackCd <= BOSS_WINDUP_SEC) {
            const windupProg = 1 - e.attackCd / BOSS_WINDUP_SEC;
            if (!e.windupActive || windupProg < 0.65) {
              e.windupAngle = aimToPlayer;
            }
            e.windupActive = true;
          }
          if (e.attackCd <= 0) {
            const fireAngle = isMajor && e.windupActive ? e.windupAngle : aimToPlayer;
            e.windupActive = false;
            this.fireEnemyPattern(e, fireAngle);
          }
        } else {
          // Hold cooldown just above windup threshold so re-entering range always telegraphs cleanly
          e.attackCd = Math.max(BOSS_WINDUP_SEC + 0.05, e.attackCd - dt * speedMult);
          e.windupActive = false;
        }

        if (e.type === 'BOSS') {
          e.phaseTimer -= dt;
          if (e.phaseTimer <= 0) {
            e.phaseTimer = 6.5;
            e.element = BOSS_ELEMENTS[(BOSS_ELEMENTS.indexOf(e.element) + 1) % BOSS_ELEMENTS.length];
            this.fx.spawnRing(e.x, e.y, 110, ELEMENTS[e.element].color, 0.45, 4);
            this.fx.spawnText(e.x, e.y - 48, `SHIFTED: ${e.element}!`, ELEMENTS[e.element].color, 1.1);
          }
        }
      }
    }

    // Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      if (pr.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // Seeker catalyst ONLY homes onto visible engageable enemies!
      if (pr.fromPlayer && pr.catalyst === 'seeker') {
        let nearest: Enemy | null = null;
        let bestD = 330;
        for (let k = 0; k < this.enemies.length; k++) {
          const e = this.enemies[k];
          if (!isEnemyEngageable(p.x, p.y, e.x, e.y, e.detectRange, e.alerted, this.engageBounds)) {
            continue;
          }
          const d = Math.hypot(e.x - pr.x, e.y - pr.y);
          if (d < bestD) {
            bestD = d;
            nearest = e;
          }
        }
        if (nearest) {
          const curA = Math.atan2(pr.vy, pr.vx);
          const tarA = Math.atan2(nearest.y - pr.y, nearest.x - pr.x);
          let diff = tarA - curA;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const nextA = curA + Math.max(-5.2 * dt, Math.min(5.2 * dt, diff));
          pr.vx = Math.cos(nextA) * pr.speed;
          pr.vy = Math.sin(nextA) * pr.speed;
        }
      }

      pr.prevX = pr.x;
      pr.prevY = pr.y;
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;

      let hitWall = false;
      for (let o = 0; o < obelisks.length; o++) {
        const ob = obelisks[o];
        const dx = pr.x - ob.x;
        const dy = pr.y - ob.y;
        const d = Math.hypot(dx, dy);
        if (d < pr.radius + ob.r) {
          if (pr.bounces > 0 && d > 0.001) {
            pr.bounces--;
            const nx = dx / d;
            const ny = dy / d;
            const dot = pr.vx * nx + pr.vy * ny;
            pr.vx -= 2 * dot * nx;
            pr.vy -= 2 * dot * ny;
            pr.x = ob.x + nx * (ob.r + pr.radius + 2);
            pr.y = ob.y + ny * (ob.r + pr.radius + 2);
            pr.prevX = pr.x;
            pr.prevY = pr.y;
            this.fx.spawnBurst(pr.x, pr.y, '#e2e8f0', 6, 100);
          } else {
            hitWall = true;
          }
          break;
        }
      }
      if (hitWall) {
        this.fx.spawnBurst(pr.x, pr.y, ELEMENTS[pr.element].color, 6, 100);
        this.projectiles.splice(i, 1);
        continue;
      }

      if (pr.fromPlayer) {
        let consumed = false;
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          if (Math.hypot(e.x - pr.x, e.y - pr.y) < e.radius + pr.radius) {
            if (!isEnemyEngageable(p.x, p.y, e.x, e.y, e.detectRange, e.alerted, this.engageBounds)) {
              // Out-of-range / off-screen enemy: ward off shot cleanly instead of allowing sniping!
              this.fx.spawnBurst(pr.x, pr.y, '#38bdf8', 6, 95);
              this.fx.spawnRing(pr.x, pr.y, 18, '#38bdf8', 0.22, 2);
              if (this.outOfRangeTextCd <= 0) {
                this.fx.spawnText(e.x, e.y - e.radius - 18, 'OUT OF RANGE', '#7dd3fc', 0.85);
                this.outOfRangeTextCd = 0.75;
              }
              this.projectiles.splice(i, 1);
              consumed = true;
              break;
            }

            this.applyHitToEnemy(e, j, pr);
            if (!this.over && pr.catalyst === 'shatter' && !pr.isChild) {
              for (let s = 0; s < 3; s++) {
                const sa = Math.random() * Math.PI * 2;
                const cx = pr.x + Math.cos(sa) * 16;
                const cy = pr.y + Math.sin(sa) * 16;
                this.projectiles.push({
                  fromPlayer: true,
                  startX: cx,
                  startY: cy,
                  prevX: cx,
                  prevY: cy,
                  x: cx,
                  y: cy,
                  vx: Math.cos(sa) * pr.speed * 0.85,
                  vy: Math.sin(sa) * pr.speed * 0.85,
                  speed: pr.speed * 0.85,
                  radius: 4.5,
                  dmg: pr.dmg * 0.45,
                  element: pr.element,
                  bounces: 0,
                  life: 0.45,
                  isChild: true,
                });
              }
            }
            if (!this.over) {
              this.projectiles.splice(i, 1);
            }
            consumed = true;
            break;
          }
        }
        if (this.over) break;
        if (consumed) continue;

        // Clamp player projectile max travel distance (460px) or off-screen boundary
        const tdx = pr.x - pr.startX;
        const tdy = pr.y - pr.startY;
        const outOfBounds =
          pr.x < this.engageBounds.minX ||
          pr.x > this.engageBounds.maxX ||
          pr.y < this.engageBounds.minY ||
          pr.y > this.engageBounds.maxY;
        if (tdx * tdx + tdy * tdy > MAX_PLAYER_PROJ_DIST_SQ || outOfBounds) {
          this.fx.spawnBurst(pr.x, pr.y, ELEMENTS[pr.element].glow, 4, 65);
          this.projectiles.splice(i, 1);
          continue;
        }
      } else if (Math.hypot(p.x - pr.x, p.y - pr.y) < p.r + pr.radius) {
        if (p.invuln <= 0) this.damagePlayer(pr.dmg);
        this.projectiles.splice(i, 1);
      }
    }

    this.orbPool.update(rawDt, p.x, p.y, 145, p.r + 14, this.onOrbCollectedBound);
    this.fx.update(rawDt);
    this.syncBars();
  }

  private fireEnemyPattern(e: Enemy, baseA: number): void {
    if (e.type === 'WARDEN' || e.type === 'BOSS') {
      const isBoss = e.type === 'BOSS';
      e.attackCd = isBoss ? 0.96 : 1.22;
      e.patternStep++;
      if (e.patternStep % 2 === 0) {
        const count = isBoss ? 12 : 8;
        const speed = isBoss ? 295 : 285;
        const dmg = isBoss ? 26 : 24;
        for (let k = 0; k < count; k++) {
          const a = (k * Math.PI * 2) / count + e.patternStep * 0.35;
          this.projectiles.push({
            fromPlayer: false,
            startX: e.x,
            startY: e.y,
            prevX: e.x,
            prevY: e.y,
            x: e.x,
            y: e.y,
            vx: Math.cos(a) * speed,
            vy: Math.sin(a) * speed,
            speed,
            radius: 7,
            dmg,
            element: e.element,
            bounces: 0,
            life: 2.5,
          });
        }
      } else {
        const halfSpreadCount = isBoss ? 2 : 1; // Boss: 5-way burst; Warden: 3-way burst
        const stepRad = isBoss ? 0.17 : 0.24;
        const speed = 350;
        const dmg = isBoss ? 28 : 26;
        for (let k = -halfSpreadCount; k <= halfSpreadCount; k++) {
          const a = baseA + k * stepRad;
          this.projectiles.push({
            fromPlayer: false,
            startX: e.x,
            startY: e.y,
            prevX: e.x,
            prevY: e.y,
            x: e.x,
            y: e.y,
            vx: Math.cos(a) * speed,
            vy: Math.sin(a) * speed,
            speed,
            radius: 7,
            dmg,
            element: e.element,
            bounces: 0,
            life: 2.2,
          });
        }
      }
      this.fx.spawnRing(e.x, e.y, e.radius + 36, ELEMENTS[e.element].color, 0.22, 3);
    } else {
      e.attackCd = 1.35;
      const speed = 315;
      this.projectiles.push({
        fromPlayer: false,
        startX: e.x,
        startY: e.y,
        prevX: e.x,
        prevY: e.y,
        x: e.x,
        y: e.y,
        vx: Math.cos(baseA) * speed,
        vy: Math.sin(baseA) * speed,
        speed,
        radius: 6,
        dmg: 20,
        element: e.element,
        bounces: 0,
        life: 2.0,
      });
    }
  }

  private handleEnemyDeath(e: Enemy, index: number): void {
    if (this.lockedEnemy === e) this.lockedEnemy = null;
    this.enemies.splice(index, 1);

    const isMajor = e.type === 'WARDEN' || e.type === 'BOSS';
    this.combo.registerKill();
    this.camera.addShake(isMajor ? 15 : 5);
    if (isMajor) {
      this.loop.triggerHitstop(0.034);
      triggerHaptic('crit');
      this.screenPulse.trigger('#fbbf24', 0.26, 0.24);
      this.fx.spawnRing(e.x, e.y, 130, ELEMENTS[e.element].color, 0.45, 5);
    } else {
      triggerHaptic('hit');
    }
    this.fx.spawnBurst(e.x, e.y, ELEMENTS[e.element].color, 26, 260);

    // Subtle instant sustain + magnetic HP & Mana orbs that zip into Vaelen
    if (e.type !== 'BOSS') {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + (isMajor ? 4 : 2));
      if (isMajor) {
        this.orbPool.spawn(e.x - 10, e.y, 'hp', 6);
        this.orbPool.spawn(e.x + 10, e.y, 'hp', 6);
        this.orbPool.spawn(e.x, e.y - 10, 'mana', 24);
        this.orbPool.spawn(e.x, e.y + 10, 'mana', 24);
      } else {
        this.orbPool.spawn(e.x - 6, e.y, 'hp', 4);
        this.orbPool.spawn(e.x + 6, e.y, 'mana', 18);
      }
    }

    if (e.type === 'WARDEN') {
      this.shrinesDestroyed++;
      this.world.islands[e.islandId].cleared = true;
      this.fx.spawnText(e.x, e.y - 38, 'SHRINE SHATTERED!', '#fbbf24', 1.2);
      if (this.shrinesDestroyed >= 3) {
        const bossBridge = this.world.bridges.find((b) => b.isBossBridge);
        if (bossBridge && !bossBridge.active) {
          bossBridge.active = true;
          this.bossBridgeUnlockFlash = 2.8;
          this.camera.addShake(16);
          const mx = (bossBridge.x1 + bossBridge.x2) * 0.5;
          const my = (bossBridge.y1 + bossBridge.y2) * 0.5;
          this.fx.spawnRing(this.player.x, this.player.y, 150, '#fb7185', 0.65, 5);
          this.fx.spawnRing(mx, my, 180, '#fbbf24', 0.75, 5);
          this.fx.spawnBurst(mx, my, '#fb7185', 24, 220);
          this.fx.spawnText(this.player.x, this.player.y - 54, 'NE BOSS BRIDGE UNLOCKED!', '#fb7185', 1.3);
        }
      }
      this.updateObjectiveHud();
    } else if (e.type === 'BOSS') {
      this.world.islands[e.islandId].cleared = true;
      this.endRun(true, e.x, e.y);
    }
  }

  private applyHitToEnemy(e: Enemy, index: number, pr: Projectile): void {
    let shieldMult = 1;
    if (e.type === 'AEGIS' && e.shieldBrokenTimer <= 0) {
      const hitA = Math.atan2(pr.y - e.y, pr.x - e.x);
      let diff = hitA - e.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 1.05) {
        shieldMult = 0.25;
        this.fx.spawnText(e.x, e.y - 26, 'SHIELDED!', '#94a3b8');
      }
    }

    let elMult = 1;
    if (ELEMENTS[pr.element].strongVs === e.element) elMult = 2.0;
    else if (pr.element === e.element && pr.element !== 'ARC') elMult = 0.45;

    const comboMult = this.combo.getDamageMult();
    let finalDmg = Math.round(pr.dmg * elMult * shieldMult * comboMult);

    // Check Elemental Combo Reactions before applying new primer timers
    const ex = e.x;
    const ey = e.y;
    let triggerThermalShatter = false;
    let triggerOverload = false;
    let triggerSuperconduct = false;

    if (e.chillTimer > 0 && pr.element === 'FIRE') {
      triggerThermalShatter = true;
      e.chillTimer = 0;
      finalDmg += Math.round(65 * comboMult);
    } else if (e.burnTimer > 0 && pr.element === 'ARC') {
      triggerOverload = true;
      e.burnTimer = 0;
    } else if (e.chillTimer > 0 && pr.element === 'ARC') {
      triggerSuperconduct = true;
      e.chillTimer = 0;
      e.shieldBrokenTimer = 4.0;
      finalDmg += Math.round(45 * comboMult);
    }

    e.hp -= finalDmg;
    e.hitFlash = 0.12;
    if (!e.alerted) {
      e.alerted = true;
      e.attackCd = Math.max(e.attackCd, 0.48);
      e.windupActive = false;
      this.fx.spawnText(ex, ey - e.radius - 26, '!', '#fde047', 1.15);
    }

    // Apply primer states (when not consumed by a reaction)
    if (pr.element === 'FROST') {
      e.chillTimer = 3.0;
    } else if (pr.element === 'FIRE' && !triggerThermalShatter) {
      e.burnTimer = 3.5;
      e.burnSparkCd = 0.12;
    }

    // Apply directional knockback along projectile vector
    const pSpd = Math.hypot(pr.vx, pr.vy) || 1;
    const kbBase = pr.element === 'STONE' ? 275 : 175;
    const kbWeight = e.type === 'BOSS' ? 0.42 : e.type === 'WARDEN' ? 0.65 : 1.0;
    const kbBoost = triggerThermalShatter ? 2.1 : 1.0;
    const kbForce = kbBase * kbWeight * shieldMult * kbBoost;
    e.kbX += (pr.vx / pSpd) * kbForce;
    e.kbY += (pr.vy / pSpd) * kbForce;

    const color =
      triggerThermalShatter
        ? '#fb923c'
        : triggerSuperconduct
        ? '#7dd3fc'
        : elMult > 1
        ? '#fbbf24'
        : elMult < 1
        ? '#94a3b8'
        : '#ffffff';
    this.fx.spawnText(
      ex + (Math.random() * 14 - 7),
      ey - 22,
      elMult > 1 || triggerThermalShatter || triggerSuperconduct ? `${finalDmg}!` : `${finalDmg}`,
      color,
      triggerThermalShatter || triggerSuperconduct ? 1.25 : elMult > 1 ? 1.15 : 1
    );
    this.fx.spawnBurst(pr.x, pr.y, ELEMENTS[pr.element].color, 8, 140);

    if (triggerThermalShatter) {
      this.fx.spawnRing(ex, ey, 115, '#38bdf8', 0.34, 4);
      this.fx.spawnRing(ex, ey, 100, '#f97316', 0.28, 3);
      this.fx.spawnBurst(ex, ey, '#38bdf8', 14, 240);
      this.fx.spawnBurst(ex, ey, '#f97316', 16, 260);
      this.fx.spawnText(ex, ey - e.radius - 34, 'THERMAL SHATTER!', '#fb923c', 1.28);
      this.camera.addShake(11);
      this.loop.triggerHitstop(0.038);
      triggerHaptic('crit');
      this.screenPulse.trigger('#fbbf24', 0.26, 0.22);
    } else if (triggerOverload) {
      this.fx.spawnRing(ex, ey, 84, '#d946ef', 0.28, 4);
      this.fx.spawnBurst(ex, ey, '#e879f9', 14, 220);
      this.fx.spawnText(ex, ey - e.radius - 34, 'OVERLOAD!', '#e879f9', 1.24);
      this.camera.addShake(9);
      this.loop.triggerHitstop(0.034);
      triggerHaptic('crit');
      this.screenPulse.trigger('#d946ef', 0.24, 0.2);
    } else if (triggerSuperconduct) {
      this.fx.spawnRing(ex, ey, 94, '#7dd3fc', 0.32, 4);
      this.fx.spawnBurst(ex, ey, '#7dd3fc', 14, 220);
      this.fx.spawnBurst(ex, ey, '#d946ef', 10, 190);
      this.fx.spawnText(ex, ey - e.radius - 34, 'SUPERCONDUCT!', '#7dd3fc', 1.24);
      this.camera.addShake(8);
      this.loop.triggerHitstop(0.032);
      triggerHaptic('crit');
      this.screenPulse.trigger('#38bdf8', 0.22, 0.2);
    } else {
      triggerHaptic('light');
    }

    const primaryRef = e;
    if (e.hp <= 0) {
      this.handleEnemyDeath(e, index);
    }
    if (this.over) return;

    // Secondary Reaction AoE & Chain Lightning (executed safely after primary death splice)
    if (triggerThermalShatter) {
      const aoeDmg = Math.round(65 * comboMult);
      const aoeRadiusSq = 115 * 115;
      for (let k = this.enemies.length - 1; k >= 0; k--) {
        const other = this.enemies[k];
        if (other === primaryRef) continue;
        if (!isEnemyEngageable(this.player.x, this.player.y, other.x, other.y, other.detectRange, other.alerted, this.engageBounds)) {
          continue;
        }
        const odx = other.x - ex;
        const ody = other.y - ey;
        const dSq = odx * odx + ody * ody;
        if (dSq <= aoeRadiusSq) {
          const d = Math.sqrt(dSq) || 1;
          const oWeight = other.type === 'BOSS' ? 0.45 : other.type === 'WARDEN' ? 0.65 : 1.0;
          other.kbX += (odx / d) * 340 * oWeight;
          other.kbY += (ody / d) * 340 * oWeight;
          other.hp -= aoeDmg;
          other.hitFlash = 0.14;
          other.alerted = true;
          this.fx.spawnText(other.x, other.y - 20, `${aoeDmg}!`, '#fb923c', 1.15);
          this.fx.spawnBurst(other.x, other.y, '#f97316', 8, 160);
          if (other.hp <= 0) {
            this.handleEnemyDeath(other, k);
            if (this.over) return;
          }
        }
      }
    } else if (triggerOverload) {
      const chainDmg = Math.round(42 * comboMult);
      const maxRangeSq = 220 * 220;
      let firstTarget: Enemy | null = null;
      let firstDistSq = maxRangeSq;
      let secondTarget: Enemy | null = null;
      let secondDistSq = maxRangeSq;

      for (let k = 0; k < this.enemies.length; k++) {
        const other = this.enemies[k];
        if (other === primaryRef) continue;
        if (!isEnemyEngageable(this.player.x, this.player.y, other.x, other.y, other.detectRange, other.alerted, this.engageBounds)) {
          continue;
        }
        const odx = other.x - ex;
        const ody = other.y - ey;
        const dSq = odx * odx + ody * ody;
        if (dSq <= firstDistSq) {
          secondTarget = firstTarget;
          secondDistSq = firstDistSq;
          firstTarget = other;
          firstDistSq = dSq;
        } else if (dSq <= secondDistSq) {
          secondTarget = other;
          secondDistSq = dSq;
        }
      }

      let prevX = ex;
      let prevY = ey;
      for (let stepIdx = 0; stepIdx < 2; stepIdx++) {
        const target = stepIdx === 0 ? firstTarget : secondTarget;
        if (!target) continue;
        const tIdx = this.enemies.indexOf(target);
        if (tIdx === -1) continue;

        this.activeArcs.push({
          x1: prevX,
          y1: prevY,
          x2: target.x,
          y2: target.y,
          life: 0.18,
          maxLife: 0.18,
          seed: Math.random() * 100,
        });
        prevX = target.x;
        prevY = target.y;

        const cdx = target.x - ex;
        const cdy = target.y - ey;
        const cd = Math.hypot(cdx, cdy) || 1;
        const tWeight = target.type === 'BOSS' ? 0.45 : target.type === 'WARDEN' ? 0.65 : 1.0;
        target.kbX += (cdx / cd) * 210 * tWeight;
        target.kbY += (cdy / cd) * 210 * tWeight;
        target.hp -= chainDmg;
        target.hitFlash = 0.14;
        target.alerted = true;
        this.fx.spawnText(target.x, target.y - 22, `${chainDmg}!`, '#e879f9', 1.15);
        this.fx.spawnBurst(target.x, target.y, '#d946ef', 8, 160);
        if (target.hp <= 0) {
          this.handleEnemyDeath(target, tIdx);
          if (this.over) return;
        }
      }
    }
  }

  private damagePlayer(dmg: number): void {
    this.player.hp = Math.max(0, this.player.hp - dmg);
    this.player.invuln = 0.58;
    this.player.hitFlashTimer = 0.14;
    this.camera.addShake(11);
    triggerHaptic('damage');
    this.screenPulse.trigger('#ef4444', 0.34, 0.24);
    this.fx.spawnBurst(this.player.x, this.player.y, '#ef4444', 14, 180);
    if (this.player.hp <= 0) this.endRun(false);
  }

  private endRun(won: boolean, victoryX?: number, victoryY?: number): void {
    this.over = true;
    this.lockedEnemy = null;
    this.lastSlowMoVisible = false;
    if (this.hudEls.slowmo) this.hudEls.slowmo.style.opacity = '0';

    if (!won) {
      this.victorySlowMo = false;
      this.gctx.setTouchControlsVisible(false);
      this.loop.setPaused(true);
      this.gctx.recordRunResult(false, undefined, this.runElapsed, true);
      this.showIntroModal({ won: false });
      return;
    }

    this.victorySlowMo = true;
    this.projectiles.length = 0;
    const elapsedMs = Math.max(3000, Math.round(this.runElapsed * 1000));
    this.gctx.recordRunResult(true, formatDurationMs(elapsedMs), this.runElapsed, true);

    // Triumphant boss-defeat showcase bursts & shockwave rings for the 2.4s slow-motion finale
    const bx = victoryX ?? this.player.x;
    const by = victoryY ?? this.player.y;
    this.camera.addShake(18);
    this.fx.spawnRing(bx, by, 210, '#fbbf24', 0.72, 6);
    this.fx.spawnRing(bx, by, 145, '#38bdf8', 0.56, 4);
    this.fx.spawnBurst(bx, by, '#fbbf24', 36, 320);
    this.fx.spawnBurst(bx, by, '#38bdf8', 28, 260);
    this.fx.spawnRing(this.player.x, this.player.y, 130, '#34d399', 0.6, 4);
    this.fx.spawnBurst(this.player.x, this.player.y, '#fef08a', 20, 210);

    this.victoryCleanup?.();
    this.victoryCleanup = runVictorySequence({
      gameId: 'runeslinger',
      realmTitle: 'Runeslinger: Shattered Isles',
      accentColor: '#38bdf8',
      elapsedMs,
      subtitle: 'The Arch-Runesmith has fallen and the Shattered Isles are free!',
      loop: this.loop,
      setTouchVisible: (v) => this.gctx.setTouchControlsVisible(v),
      onPlayAgain: () => this.restart(),
      onExitToMenu: () => this.gctx.onExitToMenu(),
    });
  }

  private syncBars(): void {
    const step = performanceProfile.getTier() === 'low' ? 1 : 0.5;
    const hpPct = Math.round(clamp((this.player.hp / this.player.maxHp) * 100, 0, 100) / step) * step;
    if (hpPct !== this.lastHpPct) {
      this.lastHpPct = hpPct;
      if (this.hudEls.hp) this.hudEls.hp.style.width = `${hpPct}%`;
    }

    const manaPct = Math.round(clamp((this.player.mana / this.player.maxMana) * 100, 0, 100) / step) * step;
    if (manaPct !== this.lastManaPct) {
      this.lastManaPct = manaPct;
      if (this.hudEls.mana) this.hudEls.mana.style.width = `${manaPct}%`;
    }

    const dashReady = clamp(1 - this.player.dashCd / 1.12, 0, 1);
    const dashPct = Math.round((dashReady * 100) / step) * step;
    if (dashPct !== this.lastDashPct) {
      this.lastDashPct = dashPct;
      if (this.hudEls.dash) this.hudEls.dash.style.width = `${dashPct}%`;
    }
    setButtonCooldownVisual(this.touchDashBtn, dashReady);
  }

  private tracePoly(ctx: CanvasRenderingContext2D, poly: Array<{ x: number; y: number }>, offsetY = 0): void {
    ctx.beginPath();
    for (let k = 0; k < poly.length; k++) {
      const pt = poly[k];
      if (k === 0) ctx.moveTo(pt.x, pt.y + offsetY);
      else ctx.lineTo(pt.x, pt.y + offsetY);
    }
    ctx.closePath();
  }

  private drawEnemyWindupTelegraph(ctx: CanvasRenderingContext2D, e: Enemy): void {
    const prog = clamp(1 - e.attackCd / BOSS_WINDUP_SEC, 0, 1);
    const el = ELEMENTS[e.element];
    const nextIsRing = (e.patternStep + 1) % 2 === 0;
    const isBoss = e.type === 'BOSS';

    ctx.save();
    ctx.translate(e.x, e.y);

    // Layered zero-blur radiant windup glow aura
    ctx.globalAlpha = 0.16 + prog * 0.28;
    ctx.fillStyle = el.color;
    ctx.beginPath();
    ctx.arc(0, 0, e.radius * (1.25 + prog * 0.65), 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.35 + prog * 0.55;
    ctx.strokeStyle = el.glow;
    ctx.lineWidth = 2 + prog * 2;
    ctx.beginPath();
    ctx.arc(0, 0, e.radius * (1.05 + (1 - prog) * 0.7), 0, Math.PI * 2);
    ctx.stroke();

    if (nextIsRing) {
      // Radial burst spokes showing imminent ring volley
      const spokes = isBoss ? 12 : 8;
      const innerR = e.radius + 6;
      const outerR = e.radius + 22 + prog * 26;
      ctx.globalAlpha = 0.38 + prog * 0.52;
      ctx.strokeStyle = el.glow;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let k = 0; k < spokes; k++) {
        const a = (k * Math.PI * 2) / spokes + (e.patternStep + 1) * 0.35;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        ctx.moveTo(ca * innerR, sa * innerR);
        ctx.lineTo(ca * outerR, sa * outerR);
      }
      ctx.stroke();
    } else {
      // Crisp aimed burst rays (3-way for Warden, 5-way for Boss)
      const halfCount = isBoss ? 2 : 1;
      const stepRad = isBoss ? 0.17 : 0.24;
      const rayLen = 88 + prog * 72;
      ctx.globalAlpha = 0.3 + prog * 0.55;
      ctx.strokeStyle = el.glow;
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      for (let k = -halfCount; k <= halfCount; k++) {
        const a = e.windupAngle + k * stepRad;
        ctx.moveTo(Math.cos(a) * (e.radius + 4), Math.sin(a) * (e.radius + 4));
        ctx.lineTo(Math.cos(a) * rayLen, Math.sin(a) * rayLen);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  private drawBossWaypoint(ctx: CanvasRenderingContext2D, nowSec: number): void {
    if (this.shrinesDestroyed < 3 || this.over) return;
    const bossIsland = this.world.islands[7];
    if (!bossIsland || bossIsland.cleared) return;

    // Only draw compass arrow if Boss Sanctum center is off-screen
    if (
      bossIsland.x >= this.renderBounds.minX + 120 &&
      bossIsland.x <= this.renderBounds.maxX - 120 &&
      bossIsland.y >= this.renderBounds.minY + 120 &&
      bossIsland.y <= this.renderBounds.maxY - 120
    ) {
      return;
    }

    const dx = bossIsland.x - this.player.x;
    const dy = bossIsland.y - this.player.y;
    const ang = Math.atan2(dy, dx);
    const pulse = 1 + Math.sin(nowSec * 7.5) * 0.14;
    const cx = this.viewW * 0.5;
    const cy = this.viewH * 0.5;
    const marginX = Math.max(96, this.viewW * 0.5 - 64);
    const marginY = Math.max(76, this.viewH * 0.5 - 64);
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const tX = Math.abs(cos) > 0.001 ? marginX / Math.abs(cos) : 9999;
    const tY = Math.abs(sin) > 0.001 ? marginY / Math.abs(sin) : 9999;
    const edgeD = Math.min(tX, tY);
    const ax = cx + cos * edgeD;
    const ay = cy + sin * edgeD;

    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.scale(pulse, pulse);

    ctx.fillStyle = 'rgba(244, 63, 94, 0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fb7185';
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-9, -9);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-9, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private render(nowSec: number, renderAlpha = 1): void {
    const ctx = this.gctx.ctx;
    const alpha = clamp(renderAlpha, 0, 1);
    const camRx = this.camera.getRenderX(alpha);
    const camRy = this.camera.getRenderY(alpha);
    drawArchipelagoBackdrop(ctx, this.viewW, this.viewH, camRx, camRy, this.stars, nowSec);

    ctx.save();
    this.camera.applyTransform(ctx, this.viewW, this.viewH, alpha);
    ctx.imageSmoothingEnabled = false;

    const rawRenderBounds = this.camera.getVisibleBounds(this.viewW, this.viewH, 96, alpha);
    this.renderBounds.minX = rawRenderBounds.minX;
    this.renderBounds.maxX = rawRenderBounds.maxX;
    this.renderBounds.minY = rawRenderBounds.minY;
    this.renderBounds.maxY = rawRenderBounds.maxY;
    const bounds = this.renderBounds;
    const lowTier = performanceProfile.getTier() === 'low';
    const islandScale = performanceProfile.getChunkScale();

    if (!this.islandAtlasBaked && worldArt.isAtlasReady('runeslinger')) {
      this.clearIslandCache();
      this.islandAtlasBaked = true;
    }

    const bridgePat = lowTier
      ? null
      : worldArt.getPattern(
          ctx,
          'runeslinger',
          RUNESLINGER_TILES.LIGHT_BRIDGE[0],
          RUNESLINGER_TILES.LIGHT_BRIDGE[1],
          1
        );

    // 1. Pixel-Art Radiant Light-Bridges (tightly frustum culled, zero CanvasPattern/dash on 'low' tier)
    const bridges = this.world.bridges;
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i];
      const bPad = b.width * 0.65;
      if (
        Math.max(b.x1, b.x2) + bPad < bounds.minX ||
        Math.min(b.x1, b.x2) - bPad > bounds.maxX ||
        Math.max(b.y1, b.y2) + bPad < bounds.minY ||
        Math.min(b.y1, b.y2) - bPad > bounds.maxY
      ) {
        continue;
      }

      ctx.save();
      if (b.active) {
        const halfW = b.width * 0.5;
        const bossSurge = b.isBossBridge && this.bossBridgeUnlockFlash > 0
          ? 0.25 + Math.sin(nowSec * 16) * 0.15
          : 0;

        ctx.translate(b.x1, b.y1);
        ctx.rotate(b.angle);
        const bandH = b.width * 0.92;
        const bandTop = -bandH * 0.5;
        if (bridgePat) {
          const flow = (nowSec * (b.isBossBridge ? 42 : 24)) % 32;
          ctx.save();
          ctx.translate(flow, bandTop);
          ctx.globalAlpha = 0.88;
          ctx.fillStyle = bridgePat;
          ctx.fillRect(-flow, 0, b.length, bandH);
          ctx.restore();
        } else {
          ctx.fillStyle = b.isBossBridge ? 'rgba(244, 63, 94, 0.34)' : 'rgba(56, 189, 248, 0.28)';
          ctx.fillRect(0, bandTop, b.length, bandH);
          ctx.fillStyle = b.isBossBridge ? 'rgba(253, 224, 71, 0.22)' : 'rgba(186, 230, 253, 0.18)';
          ctx.fillRect(0, -bandH * 0.24, b.length, bandH * 0.48);
        }

        if (b.isBossBridge && !lowTier) {
          ctx.fillStyle = 'rgba(244, 63, 94, 0.28)';
          ctx.globalAlpha = Math.min(0.85, 0.45 + bossSurge);
          ctx.fillRect(0, bandTop, b.length, bandH);
          ctx.globalAlpha = 1;
        }

        ctx.strokeStyle = b.isBossBridge ? '#fb7185' : '#7dd3fc';
        ctx.lineWidth = b.isBossBridge ? 3 : 2.2;
        ctx.globalAlpha = b.isBossBridge ? 0.85 : 0.68;
        ctx.beginPath();
        ctx.moveTo(0, -halfW + 3);
        ctx.lineTo(b.length, -halfW + 3);
        ctx.moveTo(0, halfW - 3);
        ctx.lineTo(b.length, halfW - 3);
        ctx.stroke();

        if (!lowTier) {
          ctx.strokeStyle = b.isBossBridge ? '#fde047' : '#e0f2fe';
          ctx.lineWidth = 3;
          ctx.globalAlpha = b.isBossBridge ? 0.78 : 0.46;
          ctx.setLineDash([14, 14]);
          ctx.lineDashOffset = -nowSec * (b.isBossBridge ? 54 : 36);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(b.length, 0);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else {
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.28)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Pre-Baked Pixel-Art Floating Islands (zero DOMMatrix getTransform() allocation!)
    const islandTexelRatio = (this.camera.lastTotalScale || 1) / islandScale;
    const smoothIslands = Math.abs(islandTexelRatio - Math.round(islandTexelRatio)) > 0.015;
    const islands = this.world.islands;
    for (let i = 0; i < islands.length; i++) {
      const isl = islands[i];
      if (
        isl.x + isl.rx + 24 < bounds.minX ||
        isl.x - isl.rx - 24 > bounds.maxX ||
        isl.y + isl.ry + 56 < bounds.minY ||
        isl.y - isl.ry - 24 > bounds.maxY
      ) {
        continue;
      }

      const baked = this.getOrBakeIslandSprite(isl, islandScale);
      if (baked) {
        ctx.imageSmoothingEnabled = smoothIslands;
        ctx.drawImage(baked.canvas, baked.ox, baked.oy, baked.w, baked.h);
        ctx.imageSmoothingEnabled = false;
      } else {
        this.tracePoly(ctx, isl.poly, 0);
        ctx.fillStyle = isl.role === 'BOSS' ? '#1f122b' : '#152039';
        ctx.fill();
      }

      // 2d. Pixel-Art Shrine / Boss Sanctum Center Pedestal
      if (isl.role === 'SHRINE' || isl.role === 'BOSS') {
        const ringR = isl.role === 'BOSS' ? 86 : 74;
        if (
          isl.x + ringR >= bounds.minX &&
          isl.x - ringR <= bounds.maxX &&
          isl.y + ringR >= bounds.minY &&
          isl.y - ringR <= bounds.maxY
        ) {
          const altarSize = isl.role === 'BOSS' ? 76 : 64;
          const altarDrawn = worldArt.drawTile(
            ctx,
            'runeslinger',
            RUNESLINGER_TILES.SHRINE_ALTAR[0],
            RUNESLINGER_TILES.SHRINE_ALTAR[1],
            isl.x - altarSize * 0.5,
            isl.y - altarSize * 0.5,
            altarSize,
            altarSize
          );
          if (!altarDrawn) {
            ctx.fillStyle = '#1e293b';
            ctx.beginPath();
            ctx.arc(isl.x, isl.y, 26, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.strokeStyle = isl.cleared ? 'rgba(100,116,139,0.24)' : ELEMENTS[isl.element].ringAlpha;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(isl.x, isl.y, ringR, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 2e. Decorative Pixel-Art Crystal Clusters & Weathered Columns (skipped on 'low' tier)
      if (!lowTier) {
        const props = isl.props;
        for (let pIdx = 0; pIdx < props.length; pIdx++) {
          const prop = props[pIdx];
          const halfS = prop.size * 0.65;
          if (
            prop.x + halfS < bounds.minX ||
            prop.x - halfS > bounds.maxX ||
            prop.y + halfS < bounds.minY ||
            prop.y - halfS > bounds.maxY
          ) {
            continue;
          }
          worldArt.drawTile(
            ctx,
            'runeslinger',
            prop.tile[0],
            prop.tile[1],
            prop.x - prop.size * 0.5,
            prop.y - prop.size * 0.65,
            prop.size,
            prop.size
          );
        }
      }

      // 2f. Pixel-Art Obelisk Cover Pillars (tightly frustum culled, nearest-neighbor, zero shadowBlur)
      const obTile = ELEMENTS[isl.element].obeliskTile;
      const islObelisks = isl.obelisks;
      for (let oIdx = 0; oIdx < islObelisks.length; oIdx++) {
        const ob = islObelisks[oIdx];
        const drawSize = Math.round(ob.r * 2.55);
        const obPad = drawSize * 0.7;
        if (
          ob.x + obPad < bounds.minX ||
          ob.x - obPad > bounds.maxX ||
          ob.y + obPad < bounds.minY ||
          ob.y - obPad > bounds.maxY
        ) {
          continue;
        }
        // Crisp dark ground shadow beneath obelisk base
        ctx.fillStyle = 'rgba(4, 7, 16, 0.58)';
        ctx.beginPath();
        ctx.ellipse(ob.x, ob.y + ob.r * 0.45, ob.r * 1.05, ob.r * 0.58, 0, 0, Math.PI * 2);
        ctx.fill();

        const drawn = worldArt.drawTile(
          ctx,
          'runeslinger',
          obTile[0],
          obTile[1],
          ob.x - drawSize * 0.5,
          ob.y - drawSize * 0.64,
          drawSize,
          drawSize
        );
        if (!drawn) {
          ctx.fillStyle = '#1e293b';
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ob.x, ob.y, ob.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    // 3. Enemies + Warden/Boss 0.35s Windup Telegraph Glow (tightly frustum culled)
    const showEnemyRange = settingsStore.getShowEnemyRange();
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      const pad = showEnemyRange ? e.detectRange + 16 : e.radius + 56;
      if (
        e.x + pad < bounds.minX ||
        e.x - pad > bounds.maxX ||
        e.y + pad < bounds.minY ||
        e.y - pad > bounds.maxY
      ) {
        continue;
      }
      if (
        e.alerted &&
        e.windupActive &&
        (e.type === 'WARDEN' || e.type === 'BOSS') &&
        e.attackCd > 0 &&
        e.attackCd <= BOSS_WINDUP_SEC
      ) {
        this.drawEnemyWindupTelegraph(ctx, e);
      }
      drawRuneslingerEnemy(ctx, e, ELEMENTS[e.element].color, nowSec);

      // Subtle elemental primer / shield-broken cues (zero shadowBlur)
      if (e.burnTimer > 0) {
        ctx.save();
        ctx.strokeStyle = '#fb923c';
        ctx.globalAlpha = 0.45 + Math.sin(nowSec * 14 + e.id) * 0.2;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (e.shieldBrokenTimer > 0) {
        ctx.save();
        ctx.strokeStyle = '#7dd3fc';
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // 3b. Magnetic HP / Mana Pickup Orbs (frustum culled)
    this.orbPool.render(ctx, nowSec, bounds);

    // 3c. Mobile Auto-Lock / Aim-Assist Target Reticle
    if (this.lockedEnemy) {
      drawTargetLockReticle(
        ctx,
        this.lockedEnemy.x,
        this.lockedEnemy.y,
        this.lockedEnemy.radius,
        ELEMENTS[RUNE_CATALOG.cores[this.equipped.core].element].glow,
        nowSec
      );
    }

    // 4. Dash Afterimage Ghost Trail + Hero: Vaelen (interpolated for 60/90/120Hz smoothness!)
    this.ghostTrail.render(ctx);
    const pRx = this.player.prevX + (this.player.x - this.player.prevX) * alpha;
    const pRy = this.player.prevY + (this.player.y - this.player.prevY) * alpha;
    const coreColor = ELEMENTS[RUNE_CATALOG.cores[this.equipped.core].element].color;
    this.vaelenDrawOpts.invuln = this.player.invuln;
    this.vaelenDrawOpts.dashing = this.player.dashTime > 0;
    this.vaelenDrawOpts.moveSpeed = Math.hypot(this.player.vx, this.player.vy);
    this.vaelenDrawOpts.attacking = this.player.attackAnimTimer > 0;
    this.vaelenDrawOpts.hitFlash = this.player.hitFlashTimer > 0;
    drawVaelen(ctx, pRx, pRy, this.player.aimX, this.player.aimY, coreColor, nowSec, this.vaelenDrawOpts);

    // 5. Projectiles + Tapered Glowing Spell Comet Trails (zero shadowBlur!)
    for (let i = 0; i < this.projectiles.length; i++) {
      const pr = this.projectiles[i];
      const rx = pr.prevX + (pr.x - pr.prevX) * alpha;
      const ry = pr.prevY + (pr.y - pr.prevY) * alpha;
      if (
        rx + 42 < bounds.minX ||
        rx - 42 > bounds.maxX ||
        ry + 42 < bounds.minY ||
        ry - 42 > bounds.maxY
      ) {
        continue;
      }
      const el = ELEMENTS[pr.element];
      if (pr.fromPlayer) {
        const vx = pr.vx;
        const vy = pr.vy;
        const spd = pr.speed || Math.hypot(vx, vy) || 1;
        const dirX = vx / spd;
        const dirY = vy / spd;
        const distFromStart = Math.hypot(rx - pr.startX, ry - pr.startY);
        const tailLen = Math.min(distFromStart, clamp(spd * 0.045, 22, 38));
        if (tailLen > 3) {
          const tx = rx - dirX * tailLen;
          const ty = ry - dirY * tailLen;
          const perpX = -dirY * pr.radius * 0.85;
          const perpY = dirX * pr.radius * 0.85;

          // Tapered outer comet wake
          ctx.fillStyle = el.color;
          ctx.globalAlpha = 0.36;
          ctx.beginPath();
          ctx.moveTo(rx + perpX, ry + perpY);
          ctx.lineTo(tx, ty);
          ctx.lineTo(rx - perpX, ry - perpY);
          ctx.closePath();
          ctx.fill();

          // Crisp inner core streak
          ctx.strokeStyle = el.glow;
          ctx.globalAlpha = 0.82;
          ctx.lineWidth = Math.max(1.8, pr.radius * 0.48);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - dirX * (tailLen * 0.68), ry - dirY * (tailLen * 0.68));
          ctx.stroke();
        }
      }

      ctx.fillStyle = pr.fromPlayer ? el.color : '#f43f5e';
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.arc(rx, ry, pr.radius * 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = pr.fromPlayer ? el.glow : '#fb7185';
      ctx.beginPath();
      ctx.arc(rx, ry, pr.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5b. Overload Chain Lightning Arcs (jagged cyan-violet bolts, zero shadowBlur)
    if (this.activeArcs.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < this.activeArcs.length; i++) {
        const arc = this.activeArcs[i];
        const t = clamp(arc.life / arc.maxLife, 0, 1);
        const adx = arc.x2 - arc.x1;
        const ady = arc.y2 - arc.y1;
        const alen = Math.hypot(adx, ady) || 1;
        const nx = -ady / alen;
        const ny = adx / alen;
        const segs = 5;

        ctx.beginPath();
        ctx.moveTo(arc.x1, arc.y1);
        for (let s = 1; s < segs; s++) {
          const frac = s / segs;
          const jitter = Math.sin(arc.seed + s * 4.7 + nowSec * 55) * 14 * (1 - Math.abs(frac - 0.5));
          ctx.lineTo(arc.x1 + adx * frac + nx * jitter, arc.y1 + ady * frac + ny * jitter);
        }
        ctx.lineTo(arc.x2, arc.y2);

        ctx.strokeStyle = '#d946ef';
        ctx.globalAlpha = t * 0.55;
        ctx.lineWidth = 6 * t + 1;
        ctx.stroke();

        ctx.strokeStyle = '#e0f2fe';
        ctx.globalAlpha = t * 0.95;
        ctx.lineWidth = 2.2 * t + 0.6;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6. Pooled Particles, Shockwaves & Damage Numbers (frustum culled)
    this.fx.render(ctx, bounds);
    ctx.restore();

    // 7. Screen-Space Impact Pulse Vignette & Momentum Combo HUD Badge
    this.screenPulse.render(ctx, this.viewW, this.viewH);
    this.combo.renderHud(ctx, this.viewW, this.viewH, nowSec);

    // 8. Boss Sanctum Off-Screen Edge Waypoint (once NE Boss Bridge unlocks)
    this.drawBossWaypoint(ctx, nowSec);

    // 9. Draggable Island Mini-Radar (throttled & skipped when stationary)
    const minimapInterval = performanceProfile.getMinimapInterval();
    if (
      this.minimapFrame === 0 ||
      (this.minimapFrame % minimapInterval === 0 &&
        (this.shrinesDestroyed >= 3 ||
          Math.abs(this.player.x - this.lastMiniPx) > 6 ||
          Math.abs(this.player.y - this.lastMiniPy) > 6))
    ) {
      this.lastMiniPx = this.player.x;
      this.lastMiniPy = this.player.y;
      this.drawMiniRadar(nowSec);
    }
    this.minimapFrame++;
  }

  private drawMiniRadar(nowSec: number): void {
    const mini = this.hudEls.miniCanvas;
    const mctx = this.hudEls.miniCtx;
    if (!mini || !mctx) return;

    const w = mini.width;
    const h = mini.height;
    const rx = w / 2;
    const ry = h / 2;
    const rr = w / 2 - 4;
    mctx.clearRect(0, 0, w, h);

    const scale = rr / 1650;

    // Draw bridge connections (with glowing pulsing crimson-gold highlight on active Boss Bridge)
    const bridges = this.world.bridges;
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i];
      const x1 = rx + (b.x1 - this.player.x) * scale;
      const y1 = ry + (b.y1 - this.player.y) * scale;
      const x2 = rx + (b.x2 - this.player.x) * scale;
      const y2 = ry + (b.y2 - this.player.y) * scale;
      if (b.isBossBridge) {
        mctx.strokeStyle = b.active
          ? Math.floor(nowSec * 5) % 2 === 0
            ? '#fb7185'
            : '#fde047'
          : 'rgba(148, 163, 184, 0.25)';
        mctx.lineWidth = b.active ? 2 : 1;
      } else {
        mctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
        mctx.lineWidth = 1;
      }
      mctx.beginPath();
      mctx.moveTo(x1, y1);
      mctx.lineTo(x2, y2);
      mctx.stroke();
    }

    const islands = this.world.islands;
    for (let i = 0; i < islands.length; i++) {
      const isl = islands[i];
      const dx = (isl.x - this.player.x) * scale;
      const dy = (isl.y - this.player.y) * scale;
      if (Math.hypot(dx, dy) > rr - 4) continue;
      mctx.fillStyle =
        isl.role === 'BOSS'
          ? this.shrinesDestroyed >= 3
            ? '#fb7185'
            : '#9f1239'
          : isl.role === 'SHRINE' && !isl.cleared
          ? ELEMENTS[isl.element].color
          : '#475569';
      mctx.beginPath();
      mctx.arc(rx + dx, ry + dy, isl.role === 'SHRINE' || isl.role === 'BOSS' ? 4.5 : 2.5, 0, Math.PI * 2);
      mctx.fill();
    }
    mctx.fillStyle = '#38bdf8';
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
    this.seedWorld();
    this.started = true;
    const modal = this.gctx.hudRoot.querySelector<HTMLElement>('#rs-modal');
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
    this.clearIslandCache();
    this.syncControlsLegend();
    if (this.touchMounted && this.mountedMoveStyle !== settingsStore.getMobileControlStyle()) {
      this.ensureTouchControlsMounted();
    } else {
      applyTouchLayoutToRoot(this.gctx.touchRoot, 'runeslinger', this.gctx.hudRoot);
    }
    this.minimapFrame = 0;
    this.lastMiniPx = -99999;
    this.lastMiniPy = -99999;
    this.simTick = 0;
    this.lastWalkableIslandIdx = 0;
    this.clearIslandCache();
    this.islandAtlasBaked = false;
    if (this.loop.isPaused()) this.loop.renderOnce();
  }

  public resize(viewW: number, viewH: number): void {
    this.viewW = viewW;
    this.viewH = viewH;
    this.minimapFrame = 0;
    this.lastMiniPx = -99999;
    this.lastMiniPy = -99999;
    this.simTick = 0;
    this.lastWalkableIslandIdx = 0;
    this.clearIslandCache();
    this.islandAtlasBaked = false;
    if (this.loop.isPaused()) this.loop.renderOnce();
  }

  public destroy(): void {
    this.victoryCleanup?.();
    this.victoryCleanup = null;
    this.victorySlowMo = false;
    this.loop.stop();
    this.clearIslandCache();
    this.gctx.setTouchControlsVisible(false);
    this.clearTouchControlBindings();
    this.input.destroy();
    for (let i = 0; i < this.extraCleanups.length; i++) {
      this.extraCleanups[i]();
    }
    this.extraCleanups.length = 0;
    this.touchMounted = false;
    this.mountedMoveStyle = null;
    this.gctx.hudRoot.innerHTML = '';
    this.gctx.touchRoot.innerHTML = '';
  }
}
