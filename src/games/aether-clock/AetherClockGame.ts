import { drawCitadelBackdrop, type ClockGear } from '../../engine/BackgroundRenderer';
import { Camera } from '../../engine/Camera';
import { GameLoop } from '../../engine/GameLoop';
import { InputManager } from '../../engine/InputManager';
import { ParticleSystem } from '../../engine/ParticleSystem';
import { hasLineOfSight, movePlatformerBody, segmentIntersectsRect } from '../../engine/Physics';
import { isMobilePlatform } from '../../engine/Platform';
import { drawCitadelEnemy, drawSeraphina } from '../../engine/SpriteRenderer';
import type { GameContext, GameMetadata, IGameInstance, Platform, Rect } from '../../engine/types';
import { applyTouchLayoutToRoot, formatKeyLabel, settingsStore } from '../../storage/SettingsStore';

interface Room {
  x: number;
  y: number;
  w: number;
  h: number;
  bg: string;
  border: string;
  name: string;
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
}

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

export const AETHER_CLOCK_META: GameMetadata = {
  id: 'aether-clock',
  pageUrl: './aether-clock.html',
  loadingImage: './assets/loading-aether-clock.png',
  loadingTip: 'Tip: Fire your Flintlock downward mid-air to rocket across high ledges, and strike foes with your Rapier to siphon +1 Shell instantly.',
  title: 'Aether-Clock Citadel',
  subtitle: '120-Second Time-Loop Metroidvania',
  genre: 'Metroidvania',
  heroName: 'Seraphina',
  heroRole: 'Chrono-Dragoon',
  accentColor: '#fbbf24',
  secondaryColor: '#c084fc',
  description:
    'Explore a collapsing clockwork cathedral in 120 seconds. Master flintlock recoil-jumps and rapier shell-siphoning to unlock permanent traversal Seals across loops.',
  highlights: ['Flintlock Recoil-Jump', '4 Persistent Seals', '5 Interconnected Wings'],
  controls: [
    { keys: 'A D / Left-Right', action: 'Run & steer aerial momentum' },
    { keys: 'W / Space / S', action: 'Variable Jump & Drop through Brass Grates' },
    { keys: 'Left Click / Right Click', action: 'Flintlock Recoil-Shot & Rapier Shell-Siphon' },
    { keys: 'Shift / R', action: 'Air-Dash / Phase-Shift & Manual Time Rewind' },
  ],
};

export class AetherClockGame implements IGameInstance {
  private gctx: GameContext;
  private loop: GameLoop;
  private camera = new Camera(720);
  private input: InputManager;
  private fx = new ParticleSystem();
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
    signposts: Array<{ x: number; y: number; text: string; color: string }>;
  };

  private gears: ClockGear[] = [];
  private bullets: Bullet[] = [];
  private enemyOrbs: EnemyOrb[] = [];
  private solidWalls: Rect[] = [];
  private timeLeft = 120;
  private over = false;
  private started = false;
  private gateWarnCd = 0;
  private simTick = 0;
  private touchMounted = false;
  private touchHoldLeft = false;
  private touchHoldRight = false;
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
    w: 26,
    h: 42,
    vx: 0,
    vy: 0,
    facing: 1,
    aimX: 1,
    aimY: 0,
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
    dashTimer: 0,
    phaseTimer: 0,
    dropThroughTimer: 0,
    slashTimer: 0,
    slashCd: 0,
    invuln: 0,
  };

  constructor(context: GameContext) {
    this.gctx = context;
    this.input = new InputManager(context.canvas);
    this.loop = new GameLoop(
      (dt) => this.step(dt),
      (nowSec) => this.render(nowSec)
    );
    this.mountHud();
    this.setupInputs();
    this.initLoopState();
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
            <span id="ac-b-dash" class="mini-tag" style="opacity:0.45;">AIR-DASH</span>
            <span id="ac-b-wall" class="mini-tag" style="opacity:0.45;">WALL-CLING</span>
            <span id="ac-b-phase" class="mini-tag" style="opacity:0.45;">PHASE</span>
            <span id="ac-b-kronos" class="mini-tag" style="opacity:0.45;">APEX</span>
          </div>
        </div>
      </div>

      <div id="ac-wing" style="position:fixed;top:98px;left:50%;transform:translateX(-50%);font-family:'Cinzel',serif;font-size:12px;font-weight:900;letter-spacing:0.14em;color:#fde68a;background:rgba(16,14,28,0.78);border:1px solid rgba(245,158,11,0.3);padding:4px 14px;border-radius:999px;">
        GRAND NAVE — CENTRAL SANCTUM
      </div>

      <div class="hud-panel controls-legend" id="ac-legend"></div>

      <div id="ac-minimap-card" class="hud-panel" style="position:fixed;bottom:14px;left:14px;padding:6px;border-color:rgba(217,119,6,0.38);">
        <div style="font-size:8.5px;font-weight:800;letter-spacing:0.1em;color:#fbbf24;text-align:center;margin-bottom:3px;">CITADEL MAP</div>
        <canvas id="ac-minimap" width="160" height="98" style="display:block;"></canvas>
      </div>

      <div id="ac-modal" class="game-modal-overlay" style="display:none;"></div>
    `;

    const miniCanvas = this.gctx.hudRoot.querySelector<HTMLCanvasElement>('#ac-minimap');
    const miniCard = this.gctx.hudRoot.querySelector<HTMLElement>('#ac-minimap-card');
    if (miniCard && isMobilePlatform()) {
      miniCard.style.bottom = 'auto';
      miniCard.style.top = '78px';
      miniCard.style.left = '12px';
      if (miniCanvas) {
        miniCanvas.width = 116;
        miniCanvas.height = 70;
      }
    }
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
    if (isMobilePlatform()) {
      this.ensureTouchControlsMounted();
    }
  }

  public ensureTouchControlsMounted(): void {
    if (this.touchMounted) {
      applyTouchLayoutToRoot(this.gctx.touchRoot, 'aether-clock');
      return;
    }
    this.touchMounted = true;
    this.gctx.touchRoot.innerHTML = `
      <button id="ac-t-left" data-control-id="left" class="touch-btn">◀</button>
      <button id="ac-t-right" data-control-id="right" class="touch-btn">▶</button>
      <button id="ac-t-drop" data-control-id="drop" class="touch-btn" style="height:44px;">DROP</button>
      <button id="ac-t-slash" data-control-id="slash" class="touch-btn" style="border-color:#fef08a;">RAPIER</button>
      <button id="ac-t-shoot" data-control-id="shoot" class="touch-btn" style="border-color:#f59e0b;">MUSKET</button>
      <button id="ac-t-dash" data-control-id="dash" class="touch-btn" style="border-color:#38bdf8;">DASH</button>
      <button id="ac-t-jump" data-control-id="jump" class="touch-btn" style="border-color:#34d399;">JUMP</button>
    `;
    const left = this.gctx.touchRoot.querySelector<HTMLElement>('#ac-t-left');
    const right = this.gctx.touchRoot.querySelector<HTMLElement>('#ac-t-right');
    const drop = this.gctx.touchRoot.querySelector<HTMLElement>('#ac-t-drop');
    const slash = this.gctx.touchRoot.querySelector<HTMLElement>('#ac-t-slash');
    const shoot = this.gctx.touchRoot.querySelector<HTMLElement>('#ac-t-shoot');
    const dash = this.gctx.touchRoot.querySelector<HTMLElement>('#ac-t-dash');
    const jump = this.gctx.touchRoot.querySelector<HTMLElement>('#ac-t-jump');

    if (left) this.input.bindHoldButton(left, (held) => { this.touchHoldLeft = held; });
    if (right) this.input.bindHoldButton(right, (held) => { this.touchHoldRight = held; });
    if (drop) this.input.bindTapButton(drop, () => { this.player.dropThroughTimer = 0.24; });
    if (slash) this.input.bindTapButton(slash, () => this.triggerRapierSlash());
    if (shoot) this.input.bindTapButton(shoot, () => this.fireFlintlock());
    if (dash) this.input.bindTapButton(dash, () => this.triggerDashOrPhase());
    if (jump) this.input.bindTapButton(jump, () => this.bufferJump());
    applyTouchLayoutToRoot(this.gctx.touchRoot, 'aether-clock');
  }

  private syncControlsLegend(): void {
    this.binds = settingsStore.getAllKeybinds('aether-clock');
    const b = this.binds;
    if (this.hudEls.legend) {
      this.hudEls.legend.innerHTML = `
        <div><kbd>${formatKeyLabel(b.moveLeft)} ${formatKeyLabel(b.moveRight)}</kbd> Run &nbsp;|&nbsp; <kbd>${formatKeyLabel(b.jump)} / Space</kbd> Jump &nbsp;|&nbsp; <kbd>${formatKeyLabel(b.drop)}</kbd> Drop</div>
        <div><kbd>L-Click</kbd> Flintlock Recoil &nbsp;|&nbsp; <kbd>R-Click / ${formatKeyLabel(b.rapier)}</kbd> Rapier</div>
        <div><kbd>${formatKeyLabel(b.dash)}</kbd> Dash / Phase &nbsp;|&nbsp; <kbd>${formatKeyLabel(b.rewind)}</kbd> Rewind Loop</div>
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
      if ((k === this.binds.jump || k === ' ' || k === 'arrowup') && this.player.vy < -180) {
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

      // East Wing: Foundry
      { x: 360, y: 140, w: 240, h: 36, type: 'bridge' },
      { x: 360, y: -260, w: 1108, h: 32, type: 'stone' },
      { x: 680, y: 110, w: 140, h: 20, type: 'bridge' },
      { x: 910, y: 75, w: 140, h: 20, type: 'bridge' },
      { x: 1140, y: 40, w: 328, h: 36, type: 'stone' },
      { x: 1180, y: -85, w: 220, h: 16, type: 'oneway' },
      { x: 600, y: 176, w: 40, h: 364, type: 'stone' },
      { x: 1140, y: 76, w: 40, h: 464, type: 'stone' },

      // West Wing: Belfry
      { x: -620, y: 140, w: 260, h: 36, type: 'bridge' },
      { x: -968, y: 140, w: 348, h: 36, type: 'stone' },
      { x: -620, y: 176, w: 40, h: 364, type: 'stone' },
      { x: -620, y: -420, w: 36, h: 420, type: 'stone' },
      { x: -968, y: 15, w: 130, h: 16, type: 'oneway' },
      { x: -750, y: -105, w: 130, h: 16, type: 'oneway' },
      { x: -968, y: -225, w: 130, h: 16, type: 'oneway' },
      { x: -750, y: -345, w: 130, h: 16, type: 'oneway' },
      { x: -968, y: -465, w: 384, h: 28, type: 'stone' },

      // Sunken Crypt
      { x: -260, y: 270, w: 160, h: 16, type: 'oneway' },
      { x: 100, y: 270, w: 160, h: 16, type: 'oneway' },
      { x: -90, y: 395, w: 180, h: 18, type: 'oneway' },
      { x: -460, y: 395, w: 150, h: 18, type: 'oneway' },
      { x: 310, y: 395, w: 150, h: 18, type: 'oneway' },

      // Astral Observatory Apex
      { x: -584, y: -260, w: 224, h: 32, type: 'stone' },
      { x: 360, y: -260, w: 224, h: 32, type: 'stone' },
      { x: -320, y: -365, w: 160, h: 16, type: 'oneway' },
      { x: 160, y: -365, w: 160, h: 16, type: 'oneway' },
      { x: -160, y: -455, w: 320, h: 26, type: 'stone' },
      { x: -160, y: -632, w: 22, h: 177, type: 'phaseGate' },
      { x: 138, y: -632, w: 22, h: 177, type: 'phaseGate' },
    ];

    const rooms: Room[] = [
      { x: -360, y: -260, w: 720, h: 400, bg: '#131022', border: '#2e264a', name: 'GRAND NAVE' },
      { x: 360, y: -228, w: 1108, h: 368, bg: '#1a1118', border: '#451a1a', name: 'THE FOUNDRY (EAST)' },
      { x: -968, y: -632, w: 608, h: 772, bg: '#0f1722', border: '#1e3a4c', name: 'THE BELFRY (WEST)' },
      { x: -580, y: 176, w: 1180, h: 364, bg: '#0d0c18', border: '#27223d', name: 'SUNKEN CRYPT (BELOW)' },
      { x: -360, y: -632, w: 720, h: 372, bg: '#16102b', border: '#3b2866', name: 'ASTRAL OBSERVATORY (APEX)' },
    ];

    const seals: SealItem[] = [];
    if (!this.progression.seals.dash) seals.push({ id: 'dash', name: 'SEAL OF ZEPHYR (AIR-DASH)', x: 1310, y: -15, color: '#38bdf8' });
    if (!this.progression.seals.wall) seals.push({ id: 'wall', name: 'SEAL OF IRONCLAW (WALL-CLING)', x: -820, y: -520, color: '#34d399' });
    if (!this.progression.seals.phase) seals.push({ id: 'phase', name: 'SEAL OF ECLIPSE (PHASE-SHIFT)', x: 0, y: 485, color: '#c084fc' });
    if (!this.progression.seals.kronos) seals.push({ id: 'kronos', name: 'APEX CHRONO-SEAL', x: 0, y: -510, color: '#fbbf24' });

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
      patrolSpeed: Math.abs(vx),
      chaseSpeed: type === 'automaton' ? 128 : 165,
      facing: vx >= 0 ? 1 : -1,
      minX,
      maxX,
      hp,
      maxHp: hp,
      type,
      hitFlash: 0,
      detectRange: type === 'automaton' ? 340 : 295,
      attackRange: type === 'automaton' ? 185 : 74,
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

    this.solidWalls = platforms.filter((pl) => pl.type !== 'oneway');

    const signposts = [
      { x: 265, y: 112, text: 'FOUNDRY (AIR-DASH) ➔', color: '#38bdf8' },
      { x: -265, y: 112, text: '⬅ BELFRY (WALL-CLING)', color: '#34d399' },
      { x: 0, y: 112, text: '⬇ SUNKEN CRYPT (PHASE)', color: '#c084fc' },
      { x: 0, y: -215, text: '⬆ OBSERVATORY (APEX SEAL)', color: '#fbbf24' },
    ];

    this.world = { platforms, rooms, seals, enemies, signposts };
  }

  private initLoopState(): void {
    this.buildWorld();
    this.timeLeft = 120;
    this.over = false;
    this.bullets = [];
    this.enemyOrbs = [];
    this.fx.clear();
    this.player = {
      x: 0,
      y: 70,
      w: 26,
      h: 42,
      vx: 0,
      vy: 0,
      facing: 1,
      aimX: 1,
      aimY: 0,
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
      dashTimer: 0,
      phaseTimer: 0,
      dropThroughTimer: 0,
      slashTimer: 0,
      slashCd: 0,
      invuln: 0,
    };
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
    const modal = this.gctx.hudRoot.querySelector<HTMLElement>('#ac-modal');
    if (!modal) return;
    const unlockedCount = Object.values(this.progression.seals).filter(Boolean).length;

    let title = 'Aether-Clock Citadel';
    let color = '#fbbf24';
    let sub =
      'Guide <strong>Seraphina</strong> through 5 interconnected wings before the <strong>120-second</strong> clock collapses! Every Elemental Seal unlocks a permanent traversal power that survives time rewinds.';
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
          <div class="modal-grid-item"><strong style="color:#fde047;">🔫 Flintlock Recoil</strong><br/>Shoot downward mid-air to rocket across high ledges!</div>
          <div class="modal-grid-item"><strong style="color:#38bdf8;">⚡ Foundry (East)</strong><br/>Unlocks <strong>Air-Dash</strong> across wide smelter gaps.</div>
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
      }
      this.initLoopState();
      this.started = true;
      this.loop.setPaused(false);
    });
    modal.querySelector('#ac-exit-btn')?.addEventListener('click', () => this.gctx.onExitToMenu());
  }

  private bufferJump(): void {
    this.player.jumpBuffer = 0.14;
  }

  private fireFlintlock(): void {
    const p = this.player;
    if (p.shells <= 0) {
      this.fx.spawnText(p.x, p.y - 32, 'RELOADING...', '#fde047');
      return;
    }
    p.shells--;
    p.reloadTimer = 1.02;

    const speed = 990;
    this.bullets.push({
      x: p.x + p.aimX * 22,
      y: p.y + p.aimY * 22,
      vx: p.aimX * speed,
      vy: p.aimY * speed,
      life: 0.78,
    });

    // Flintlock Recoil Propulsion
    const recoil = 495;
    p.vx -= p.aimX * recoil * 0.85;
    p.vy = Math.max(-680, Math.min(p.vy, 0) - p.aimY * recoil * 1.12);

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

  private triggerRapierSlash(): void {
    const p = this.player;
    if (p.slashCd > 0) return;
    p.slashTimer = 0.16;
    p.slashCd = 0.34;
    p.vx += p.facing * 220;

    const hx = p.x + p.facing * 44;
    for (let i = this.world.enemies.length - 1; i >= 0; i--) {
      const e = this.world.enemies[i];
      if (Math.hypot(e.x - hx, e.y - p.y) < 60) {
        this.damageEnemy(e, i, 35);
        p.shells = Math.min(p.maxShells, p.shells + 1);
        this.fx.spawnText(p.x, p.y - 38, '+1 SHELL', '#fde047');
      }
    }
  }

  private triggerDashOrPhase(): void {
    const p = this.player;
    if (!this.progression.seals.dash && !this.progression.seals.phase) {
      this.fx.spawnText(p.x, p.y - 34, 'NEED FOUNDRY OR CRYPT SEAL', '#94a3b8');
      return;
    }
    if (p.dashCd > 0) return;

    p.dashTimer = 0.18;
    p.dashCd = 0.85;
    p.invuln = 0.26;
    if (this.progression.seals.phase) p.phaseTimer = 0.3;
    p.vx = p.facing * 750;
    p.vy = 0;

    const col = this.progression.seals.phase ? '#c084fc' : '#38bdf8';
    this.fx.spawnBurst(p.x, p.y, col, 16, 210);
  }

  private triggerLoopCollapse(reason: 'TIME' | 'HP'): void {
    if (this.over) return;
    this.over = true;
    this.loop.setPaused(true);
    this.progression.loopCount++;
    this.showModal(reason === 'TIME' ? 'COLLAPSE_TIME' : 'COLLAPSE_HP');
  }

  private triggerVictory(): void {
    this.over = true;
    this.loop.setPaused(true);
    this.gctx.recordRunResult(true, `${this.progression.loopCount} loop(s)`, this.progression.loopCount, true);
    this.showModal('VICTORY');
  }

  private step(dt: number): void {
    if (!this.started || this.over) return;

    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.hudEls.timer) {
      this.hudEls.timer.textContent = `${this.timeLeft.toFixed(1)}s`;
      this.hudEls.timer.style.color = this.timeLeft <= 20 ? '#fb7185' : '#fef3c7';
    }
    if (this.timeLeft <= 0) {
      this.triggerLoopCollapse('TIME');
      return;
    }

    const p = this.player;
    p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
    p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    p.phaseTimer = Math.max(0, p.phaseTimer - dt);
    p.dropThroughTimer = Math.max(0, p.dropThroughTimer - dt);
    p.slashTimer = Math.max(0, p.slashTimer - dt);
    p.slashCd = Math.max(0, p.slashCd - dt);
    p.invuln = Math.max(0, p.invuln - dt);
    this.gateWarnCd = Math.max(0, this.gateWarnCd - dt);

    if (p.shells < p.maxShells) {
      p.reloadTimer -= dt;
      if (p.reloadTimer <= 0) {
        p.shells++;
        p.reloadTimer = 0.95;
      }
    }

    this.simTick++;
    const moveDir =
      (this.input.isDown(this.binds.moveRight) || this.input.isDown('arrowright') || this.touchHoldRight ? 1 : 0) -
      (this.input.isDown(this.binds.moveLeft) || this.input.isDown('arrowleft') || this.touchHoldLeft ? 1 : 0);
    if (moveDir !== 0 && p.dashTimer <= 0) p.facing = moveDir;

    if (p.dashTimer <= 0) {
      const accel = p.onGround ? 18 : 10;
      p.vx += (moveDir * 315 - p.vx) * Math.min(1, dt * accel);

      let gravity = 1380;
      if (!p.onGround && p.onWall !== 0 && this.progression.seals.wall && p.vy > 0 && moveDir === p.onWall) {
        gravity = 240;
        if (Math.random() < 0.32) this.fx.spawnBurst(p.x + p.onWall * 12, p.y, '#34d399', 1, 35);
      }
      p.vy = Math.min(820, p.vy + gravity * dt);
    } else {
      this.fx.spawnBurst(p.x, p.y, p.phaseTimer > 0 ? '#c084fc' : '#38bdf8', 1, 55);
    }

    if (p.jumpBuffer > 0) {
      if (p.coyoteTimer > 0) {
        p.vy = -545;
        p.onGround = false;
        p.coyoteTimer = 0;
        p.jumpBuffer = 0;
        this.fx.spawnBurst(p.x, p.y + p.h / 2, '#cbd5e1', 7, 115);
      } else if (p.onWall !== 0 && this.progression.seals.wall) {
        p.vy = -525;
        p.vx = -p.onWall * 385;
        p.facing = -p.onWall;
        p.jumpBuffer = 0;
        this.fx.spawnBurst(p.x + p.onWall * 12, p.y, '#34d399', 10, 155);
      }
    }

    const colResult = movePlatformerBody(p, this.world.platforms, dt);
    if (colResult.landed) {
      this.fx.spawnBurst(p.x, p.y + p.h / 2, '#94a3b8', 5, 75);
    }
    if (colResult.hitLockedPhaseGate && !this.progression.seals.phase && this.gateWarnCd <= 0) {
      this.gateWarnCd = 0.85;
      this.fx.spawnText(p.x, p.y - 36, 'LOCKED: NEED CRYPT PHASE-SEAL', '#c084fc');
    }

    // Molten Foundry Pit Check
    if (p.x > 640 && p.x < 1140 && p.y > 495) {
      p.x = 460;
      p.y = 95;
      p.vx = 0;
      p.vy = 0;
      this.damagePlayer(18);
      this.fx.spawnText(p.x, p.y - 36, 'SCORCHED BY SMELTER PIT!', '#f97316');
    }

    // Aim Vector
    if (this.input.mouse.active) {
      const wm = this.camera.screenToWorld(this.input.mouse.x, this.input.mouse.y, this.viewW, this.viewH);
      const len = Math.hypot(wm.x - p.x, wm.y - p.y);
      if (len > 1) {
        p.aimX = (wm.x - p.x) / len;
        p.aimY = (wm.y - p.y) / len;
      }
    } else {
      p.aimX = p.facing;
      p.aimY = 0;
    }

    // 2.5D Platformer Look-Ahead from Design Bible (bias up when grounded, look down when falling)
    const verticalBias = p.vy > 260 ? 55 : -25;
    this.camera.follow(p.x, p.y + verticalBias, p.aimX, 0, 56, dt, 8.0);
    this.updateWingBanner();

    // Claim Seals
    for (let i = this.world.seals.length - 1; i >= 0; i--) {
      const s = this.world.seals[i];
      if (Math.hypot(p.x - s.x, p.y - s.y) < 42) {
        this.progression.seals[s.id] = true;
        this.world.seals.splice(i, 1);
        this.updateSealBadges();
        this.camera.addShake(12);
        this.fx.spawnRing(s.x, s.y, 110, s.color, 0.45, 5);
        this.fx.spawnBurst(s.x, s.y, s.color, 30, 270);
        this.fx.spawnText(s.x, s.y - 38, `UNLOCKED: ${s.name}!`, s.color, 1.15);
        p.hp = p.maxHp;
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

      const dist = Math.sqrt(distSq);
      const dirToPlayer = dx >= 0 ? 1 : -1;

      // Stagger Line-of-Sight raycasts across frames (15Hz per enemy — never all on one tick!)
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
          Math.abs(dy) < (e.type === 'automaton' ? 120 : 62);

        if (canStrike) {
          e.aiState = 'WINDUP';
          e.stateTimer = e.type === 'automaton' ? 0.48 : 0.36;
          e.dealtHit = false;
          e.vx = 0;
        } else if (Math.abs(dx) > 18) {
          // Follow player smoothly along the enemy's platform ledge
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
            // Clockwork Sentinel Lunging Halberd Cleave
            const lungeX = Math.max(e.minX, Math.min(e.maxX, e.x + e.facing * 24));
            e.x = lungeX;
            this.fx.spawnDirectionalSparks(
              e.x + e.facing * 24,
              e.y - 2,
              e.facing > 0 ? 0 : Math.PI,
              1.1,
              '#fb7185',
              10,
              190
            );
          } else {
            // Foundry Automaton Molten Furnace Slam + Ember Orb
            this.camera.addShake(6);
            this.fx.spawnRing(e.x + e.facing * 18, e.y + 12, 72, '#f97316', 0.32, 4);
            this.fx.spawnBurst(e.x + e.facing * 18, e.y + 6, '#fb923c', 14, 190);
            const aimLen = Math.max(1, dist);
            this.enemyOrbs.push({
              x: e.x + e.facing * 18,
              y: e.y - 4,
              vx: (dx / aimLen) * 330,
              vy: (dy / aimLen) * 330 - 35,
              r: 7,
              dmg: 16,
              life: 1.9,
            });
          }
        }
      } else if (e.aiState === 'ATTACK') {
        if (!e.dealtHit && p.invuln <= 0 && p.dashTimer <= 0) {
          const strikeX = e.x + e.facing * (e.type === 'automaton' ? 22 : 34);
          const strikeRadius = e.type === 'automaton' ? 66 : 56;
          if (Math.hypot(p.x - strikeX, p.y - e.y) < strikeRadius) {
            e.dealtHit = true;
            this.damagePlayer(e.type === 'automaton' ? 22 : 18);
            p.vx = e.facing * 340;
            p.vy = -250;
          }
        }
        if (e.stateTimer <= 0) {
          e.aiState = 'COOLDOWN';
          e.stateTimer = e.type === 'automaton' ? 0.85 : 0.58;
        }
      } else if (e.aiState === 'COOLDOWN') {
        if (e.stateTimer <= 0) {
          e.aiState = e.alerted ? 'CHASE' : 'PATROL';
          if (!e.alerted) e.vx = e.facing * e.patrolSpeed;
        }
      }

      // Direct body contact knockback
      if (Math.abs(p.x - e.x) < 26 && Math.abs(p.y - e.y) < 32 && p.invuln <= 0 && p.dashTimer <= 0) {
        this.damagePlayer(14);
        p.vx = Math.sign(p.x - e.x || 1) * 300;
        p.vy = -240;
      }
    }

    // Automaton Molten Ember Orbs
    for (let i = this.enemyOrbs.length - 1; i >= 0; i--) {
      const orb = this.enemyOrbs[i];
      const px = orb.x;
      const py = orb.y;
      orb.life -= dt;
      orb.vy += 180 * dt;
      orb.x += orb.vx * dt;
      orb.y += orb.vy * dt;

      let remove = orb.life <= 0;
      for (const w of this.solidWalls) {
        if (segmentIntersectsRect(px, py, orb.x, orb.y, w)) {
          remove = true;
          this.fx.spawnBurst(orb.x, orb.y, '#f97316', 6, 120);
          break;
        }
      }
      if (!remove && Math.hypot(p.x - orb.x, p.y - orb.y) < 22) {
        if (p.invuln <= 0 && p.dashTimer <= 0) {
          this.damagePlayer(orb.dmg);
        }
        remove = true;
      }
      if (remove) this.enemyOrbs.splice(i, 1);
    }

    // Bullets
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      let remove = b.life <= 0;
      for (const pl of this.world.platforms) {
        if (pl.type === 'oneway') continue;
        if (pl.type === 'phaseGate' && p.phaseTimer > 0) continue;
        if (b.x > pl.x && b.x < pl.x + pl.w && b.y > pl.y && b.y < pl.y + pl.h) {
          remove = true;
          this.fx.spawnBurst(b.x, b.y, '#fbbf24', 6, 120);
          break;
        }
      }
      if (!remove) {
        for (let j = this.world.enemies.length - 1; j >= 0; j--) {
          const e = this.world.enemies[j];
          if (Math.abs(b.x - e.x) < 24 && Math.abs(b.y - e.y) < 28) {
            this.damageEnemy(e, j, 45);
            remove = true;
            break;
          }
        }
      }
      if (remove) this.bullets.splice(i, 1);
    }

    this.fx.update(dt);
    if (this.hudEls.hp) this.hudEls.hp.style.width = `${Math.max(0, (p.hp / p.maxHp) * 100)}%`;
    if (this.hudEls.ammo) this.hudEls.ammo.style.width = `${(p.shells / p.maxShells) * 100}%`;
  }

  private damageEnemy(e: CitadelEnemy, idx: number, dmg: number): void {
    e.hp -= dmg;
    e.hitFlash = 0.12;
    e.alerted = true;
    e.loseSightTimer = 3.0;
    if (e.aiState === 'PATROL') e.aiState = 'CHASE';
    this.fx.spawnText(e.x, e.y - 26, `-${dmg}`, '#fbbf24');
    this.fx.spawnBurst(e.x, e.y, '#f97316', 10, 165);
    if (e.hp <= 0) {
      this.world.enemies.splice(idx, 1);
      this.camera.addShake(9);
      this.fx.spawnRing(e.x, e.y, 58, '#fde047', 0.3, 4);
      this.fx.spawnBurst(e.x, e.y, '#fde047', 22, 240);
    }
  }

  private damagePlayer(dmg: number): void {
    this.player.hp = Math.max(0, this.player.hp - dmg);
    this.player.invuln = 0.85;
    this.camera.addShake(11);
    this.fx.spawnBurst(this.player.x, this.player.y, '#ef4444', 14, 180);
    if (this.player.hp <= 0) this.triggerLoopCollapse('HP');
  }

  private updateWingBanner(): void {
    if (!this.hudEls.wing) return;
    const { x, y } = this.player;
    const next =
      y < -300
        ? 'ASTRAL OBSERVATORY — APEX SANCTUM'
        : y > 220
        ? 'SUNKEN CRYPT — DEPTHS'
        : x > 420
        ? 'THE FOUNDRY — EAST WING'
        : x < -420
        ? 'THE BELFRY — WEST TOWER'
        : 'GRAND NAVE — CENTRAL SANCTUM';
    if (next !== this.lastWingName) {
      this.lastWingName = next;
      this.hudEls.wing.textContent = next;
    }
  }

  private render(nowSec: number): void {
    const ctx = this.gctx.ctx;
    drawCitadelBackdrop(ctx, this.viewW, this.viewH, this.camera.x, this.camera.y, this.gears, nowSec);

    ctx.save();
    this.camera.applyTransform(ctx, this.viewW, this.viewH);

    const bounds = this.camera.getVisibleBounds(this.viewW, this.viewH, 160);

    // 1. Gothic Wing Chambers & Arches (frustum culled)
    for (const rm of this.world.rooms) {
      if (rm.x + rm.w < bounds.minX || rm.x > bounds.maxX || rm.y + rm.h < bounds.minY || rm.y > bounds.maxY) {
        continue;
      }
      ctx.fillStyle = rm.bg;
      ctx.fillRect(rm.x, rm.y, rm.w, rm.h);
      ctx.strokeStyle = rm.border;
      ctx.lineWidth = 2;
      ctx.strokeRect(rm.x, rm.y, rm.w, rm.h);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.lineWidth = 3;
      for (let ax = rm.x + 80; ax < rm.x + rm.w - 60; ax += 160) {
        ctx.beginPath();
        ctx.moveTo(ax - 55, rm.y + rm.h);
        ctx.lineTo(ax - 55, rm.y + 95);
        ctx.arc(ax, rm.y + 95, 55, Math.PI, 0);
        ctx.lineTo(ax + 55, rm.y + rm.h);
        ctx.stroke();
      }

      ctx.font = '900 18px Cinzel, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(253, 230, 138, 0.14)';
      ctx.fillText(rm.name, rm.x + rm.w / 2, rm.y + 42);
    }

    // Molten Smelter Pit Glow
    const lavaGrad = ctx.createLinearGradient(0, 470, 0, 540);
    lavaGrad.addColorStop(0, 'rgba(234, 88, 12, 0)');
    lavaGrad.addColorStop(1, 'rgba(234, 88, 12, 0.72)');
    ctx.fillStyle = lavaGrad;
    ctx.fillRect(640, 460, 500, 80);

    // 2. Diegetic Signposts
    ctx.font = '800 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    for (const sp of this.world.signposts) {
      ctx.fillStyle = sp.color;
      ctx.fillText(sp.text, sp.x, sp.y);
    }

    // 3. Platforms & Phase Gates (frustum culled)
    for (const pl of this.world.platforms) {
      if (pl.x + pl.w < bounds.minX || pl.x > bounds.maxX || pl.y + pl.h < bounds.minY || pl.y > bounds.maxY) {
        continue;
      }
      if (pl.type === 'stone') {
        ctx.fillStyle = '#1e1b2e';
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 2;
        ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
        ctx.strokeRect(pl.x, pl.y, pl.w, pl.h);
        ctx.fillStyle = '#334155';
        ctx.fillRect(pl.x, pl.y, pl.w, 6);
      } else if (pl.type === 'bridge') {
        ctx.fillStyle = '#292524';
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = 2;
        ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
        ctx.strokeRect(pl.x, pl.y, pl.w, pl.h);
      } else if (pl.type === 'oneway') {
        ctx.fillStyle = 'rgba(217, 119, 6, 0.3)';
        ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 5]);
        ctx.strokeRect(pl.x, pl.y, pl.w, pl.h);
        ctx.setLineDash([]);
      } else if (pl.type === 'phaseGate') {
        const phasing = this.player.phaseTimer > 0;
        ctx.fillStyle = phasing ? 'rgba(192,132,252,0.14)' : 'rgba(168,85,247,0.58)';
        ctx.strokeStyle = '#e879f9';
        ctx.lineWidth = 2;
        ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
        ctx.strokeRect(pl.x, pl.y, pl.w, pl.h);
      }
    }

    // 4. Elemental Seals (zero-blur glow halo)
    for (const s of this.world.seals) {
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

    // 5. Enemies (frustum culled)
    for (const e of this.world.enemies) {
      const pad = e.detectRange + 40;
      if (e.x + pad < bounds.minX || e.x - pad > bounds.maxX || e.y + pad < bounds.minY || e.y - pad > bounds.maxY) {
        continue;
      }
      drawCitadelEnemy(ctx, e, nowSec);
    }

    // 6. Hero: Seraphina
    drawSeraphina(
      ctx,
      this.player.x,
      this.player.y,
      this.player.w,
      this.player.h,
      this.player.facing,
      this.player.aimX,
      this.player.aimY,
      nowSec,
      this.player
    );

    // 7. Musket Slugs & Automaton Molten Ember Orbs (zero-blur halos)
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

    this.fx.render(ctx, bounds);
    ctx.restore();

    this.renderMinimap();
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
    this.initLoopState();
    this.started = true;
    const modal = this.gctx.hudRoot.querySelector<HTMLElement>('#ac-modal');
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
    if (this.touchMounted) applyTouchLayoutToRoot(this.gctx.touchRoot, 'aether-clock');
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
