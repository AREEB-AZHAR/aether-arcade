import { drawArchipelagoBackdrop, type StarMote } from '../../engine/BackgroundRenderer';
import { Camera } from '../../engine/Camera';
import { GameLoop } from '../../engine/GameLoop';
import { InputManager } from '../../engine/InputManager';
import { ParticleSystem } from '../../engine/ParticleSystem';
import { distToSegment, resolveCircleObstacles } from '../../engine/Physics';
import { isMobilePlatform } from '../../engine/Platform';
import { drawRuneslingerEnemy, drawVaelen } from '../../engine/SpriteRenderer';
import type { Circle, GameContext, GameMetadata, IGameInstance } from '../../engine/types';
import { applyTouchLayoutToRoot, formatKeyLabel, settingsStore } from '../../storage/SettingsStore';

type ElementKey = 'FIRE' | 'FROST' | 'ARC' | 'STONE';

const ELEMENTS: Record<ElementKey, { name: string; color: string; glow: string; strongVs: ElementKey }> = {
  FIRE: { name: 'FIRE', color: '#f97316', glow: '#fdba74', strongVs: 'FROST' },
  FROST: { name: 'FROST', color: '#38bdf8', glow: '#bae6fd', strongVs: 'FIRE' },
  ARC: { name: 'ARC', color: '#d946ef', glow: '#f5d0fe', strongVs: 'STONE' },
  STONE: { name: 'STONE', color: '#a8a29e', glow: '#e7e5e4', strongVs: 'ARC' },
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

interface Island {
  id: number;
  role: 'SPAWN' | 'SHRINE' | 'ARENA' | 'BOSS';
  x: number;
  y: number;
  rx: number;
  ry: number;
  poly: Array<{ x: number; y: number }>;
  element: ElementKey;
  cleared: boolean;
  obelisks: Circle[];
}

interface Bridge {
  from: number;
  to: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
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
  radius: number;
  hp: number;
  maxHp: number;
  element: ElementKey;
  speed: number;
  facing: number;
  attackCd: number;
  patternStep: number;
  phaseTimer: number;
  chillTimer: number;
  hitFlash: number;
  detectRange: number;
  alerted: boolean;
}

interface Projectile {
  fromPlayer: boolean;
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
  private viewW = window.innerWidth;
  private viewH = window.innerHeight;

  private equipped = { core: 0, form: 0, catalyst: 0 };
  private world!: { islands: Island[]; bridges: Bridge[] };
  private cachedObelisks: Circle[] = [];
  private stars: StarMote[] = [];
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private shrinesDestroyed = 0;
  private over = false;
  private started = false;
  private runElapsed = 0;
  private touchMounted = false;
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
  };

  constructor(context: GameContext) {
    this.gctx = context;
    this.input = new InputManager(context.canvas);
    this.loop = new GameLoop(
      (dt, rawDt) => this.step(dt, rawDt),
      (nowSec) => this.render(nowSec)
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

  public ensureTouchControlsMounted(): void {
    if (this.touchMounted) {
      applyTouchLayoutToRoot(this.gctx.touchRoot, 'runeslinger', this.gctx.hudRoot);
      return;
    }
    this.touchMounted = true;
    this.gctx.touchRoot.innerHTML = `
      <div id="rs-touch-move" data-control-id="moveStick" class="touch-stick"><div class="stick-knob"></div></div>
      <div id="rs-touch-aim" data-control-id="aimStick" class="touch-stick"><div class="stick-knob"></div></div>
      <button id="rs-touch-dash" data-control-id="dash" class="touch-btn round" style="background:linear-gradient(135deg,#059669,#10b981);border-color:#a7f3d0;">DASH</button>
    `;
    const moveStick = this.gctx.touchRoot.querySelector<HTMLElement>('#rs-touch-move');
    const aimStick = this.gctx.touchRoot.querySelector<HTMLElement>('#rs-touch-aim');
    const dashBtn = this.gctx.touchRoot.querySelector<HTMLElement>('#rs-touch-dash');
    if (moveStick) this.input.bindVirtualStick(moveStick, 'move');
    if (aimStick) this.input.bindVirtualStick(aimStick, 'aim');
    if (dashBtn) this.input.bindTapButton(dashBtn, () => this.triggerDash());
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
  }

  private showIntroModal(result?: { won: boolean }): void {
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

  private seedWorld(): void {
    const islands: Island[] = [];
    const bridges: Bridge[] = [];

    const makePoly = (cx: number, cy: number, rx: number, ry: number, pts: number, seed: number) =>
      Array.from({ length: pts }, (_, p) => {
        const a = (p / pts) * Math.PI * 2;
        const j = 0.89 + Math.sin(p * 3.7 + seed) * 0.1;
        return { x: cx + Math.cos(a) * rx * j, y: cy + Math.sin(a) * ry * j };
      });

    islands.push({
      id: 0,
      role: 'SPAWN',
      x: 0,
      y: 0,
      rx: 250,
      ry: 210,
      poly: makePoly(0, 0, 250, 210, 18, 0),
      element: 'ARC',
      cleared: true,
      obelisks: [
        { x: -110, y: -80, r: 24 },
        { x: 110, y: -80, r: 24 },
        { x: -110, y: 80, r: 24 },
        { x: 110, y: 80, r: 24 },
      ],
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
        cleared: false,
        obelisks,
      });

      bridges.push({ from: 0, to: i + 1, x1: 0, y1: 0, x2: 0, y2: 0, width: 94, active: true });
      bridges.push({
        from: i + 1,
        to: ((i + 1) % ringCount) + 1,
        x1: 0,
        y1: 0,
        x2: 0,
        y2: 0,
        width: 94,
        active: true,
      });
    }

    const bossAngle = -Math.PI / 4;
    const bx = Math.cos(bossAngle) * 1360;
    const by = Math.sin(bossAngle) * 1360;
    islands.push({
      id: 7,
      role: 'BOSS',
      x: bx,
      y: by,
      rx: 340,
      ry: 290,
      poly: makePoly(bx, by, 340, 290, 22, 9),
      element: 'ARC',
      cleared: false,
      obelisks: [
        { x: bx - 140, y: by - 110, r: 28 },
        { x: bx + 140, y: by - 110, r: 28 },
        { x: bx - 140, y: by + 110, r: 28 },
        { x: bx + 140, y: by + 110, r: 28 },
      ],
    });
    bridges.push({
      from: 6,
      to: 7,
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      width: 96,
      active: false,
      isBossBridge: true,
    });

    for (const b of bridges) {
      b.x1 = islands[b.from].x;
      b.y1 = islands[b.from].y;
      b.x2 = islands[b.to].x;
      b.y2 = islands[b.to].y;
    }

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
          radius: 26,
          hp: 260,
          maxHp: 260,
          element: isl.element,
          speed: 95,
          facing: 0,
          attackCd: 1.4,
          patternStep: 0,
          phaseTimer: 0,
          chillTimer: 0,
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
            radius: 16,
            hp: 85,
            maxHp: 85,
            element: isl.element,
            speed: 145,
            facing: a,
            attackCd: 1.8,
            patternStep: 0,
            phaseTimer: 0,
            chillTimer: 0,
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
            radius: k === 0 ? 18 : 13,
            hp: k === 0 ? 105 : 55,
            maxHp: k === 0 ? 105 : 55,
            element: isl.element,
            speed: k === 0 ? 105 : 185,
            facing: a,
            attackCd: 1.6,
            patternStep: 0,
            phaseTimer: 0,
            chillTimer: 0,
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
          radius: 36,
          hp: 650,
          maxHp: 650,
          element: 'FIRE',
          speed: 115,
          facing: 0,
          attackCd: 1.2,
          patternStep: 0,
          phaseTimer: 6.5,
          chillTimer: 0,
          hitFlash: 0,
          detectRange: 420,
          alerted: false,
        });
      }
    }

    this.player = {
      x: 0,
      y: 0,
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
    };
    this.projectiles = [];
    this.fx.clear();
    this.shrinesDestroyed = 0;
    this.over = false;
    this.runElapsed = 0;
    this.camera.snapTo(0, 0);
    this.loop.resetEffects();
    this.updateWandHud();
    this.updateObjectiveHud();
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
    } else if (obj) {
      obj.textContent = `Shatter Outer Shrines (${this.shrinesDestroyed}/3)`;
      obj.style.color = '#fbbf24';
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
    this.player.invuln = 0.28;
    this.player.dashCd = 1.12;
    this.fx.spawnBurst(this.player.x, this.player.y, '#34d399', 14, 180);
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

    const baseA = Math.atan2(p.aimY, p.aimX);
    for (let i = 0; i < form.count; i++) {
      let angle = baseA;
      if (form.id === 'volley') {
        angle = baseA + (i - (form.count - 1) / 2) * (form.spread / (form.count - 1));
      } else if (form.id === 'nova') {
        angle = baseA + (i * Math.PI * 2) / form.count;
      }
      this.projectiles.push({
        fromPlayer: true,
        x: p.x + Math.cos(angle) * 22,
        y: p.y + Math.sin(angle) * 22,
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

  private isWalkable(x: number, y: number): boolean {
    for (const isl of this.world.islands) {
      const dx = (x - isl.x) / (isl.rx * 0.92);
      const dy = (y - isl.y) / (isl.ry * 0.92);
      if (dx * dx + dy * dy <= 1) return true;
    }
    for (const b of this.world.bridges) {
      if (!b.active) continue;
      if (distToSegment(x, y, b.x1, b.y1, b.x2, b.y2) <= b.width * 0.5) return true;
    }
    return false;
  }

  private step(dt: number, rawDt: number): void {
    if (!this.started || this.over) return;
    this.runElapsed += rawDt;

    const slowActive = this.loop.isSlowMoActive();
    if (slowActive !== this.lastSlowMoVisible) {
      this.lastSlowMoVisible = slowActive;
      if (this.hudEls.slowmo) this.hudEls.slowmo.style.opacity = slowActive ? '1' : '0';
    }

    const p = this.player;
    p.fireCd = Math.max(0, p.fireCd - dt);
    p.dashCd = Math.max(0, p.dashCd - rawDt);
    p.dashTime = Math.max(0, p.dashTime - rawDt);
    p.invuln = Math.max(0, p.invuln - rawDt);
    p.mana = Math.min(p.maxMana, p.mana + 26 * rawDt);

    const mv = this.input.getMoveVector(this.binds.moveUp, this.binds.moveDown, this.binds.moveLeft, this.binds.moveRight);
    if (p.dashTime <= 0) {
      p.vx += (mv.x * 280 - p.vx) * Math.min(1, rawDt * 14);
      p.vy += (mv.y * 280 - p.vy) * Math.min(1, rawDt * 14);
    } else {
      this.fx.spawnBurst(p.x, p.y, '#34d399', 1, 45);
    }

    const nx = p.x + p.vx * rawDt;
    const ny = p.y + p.vy * rawDt;
    if (this.isWalkable(nx, p.y)) p.x = nx;
    else p.vx = 0;
    if (this.isWalkable(p.x, ny)) p.y = ny;
    else p.vy = 0;

    const obelisks = this.cachedObelisks;
    resolveCircleObstacles(p, obelisks);

    if (this.input.touch.aiming) {
      p.aimX = this.input.touch.aimX;
      p.aimY = this.input.touch.aimY;
    } else if (this.input.mouse.active) {
      const worldM = this.camera.screenToWorld(this.input.mouse.x, this.input.mouse.y, this.viewW, this.viewH);
      const len = Math.hypot(worldM.x - p.x, worldM.y - p.y);
      if (len > 1) {
        p.aimX = (worldM.x - p.x) / len;
        p.aimY = (worldM.y - p.y) / len;
      }
    }

    this.camera.follow(p.x, p.y, p.aimX, p.aimY, 64, rawDt, 8.0);

    if ((this.input.mouse.leftDown || this.input.touch.aiming) && p.fireCd <= 0) {
      this.castPlayerSpell();
    }

    // Enemies (Squared-distance sleep culling so far-off islands run 0 AI/physics!)
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const distSq = dx * dx + dy * dy;
      const sleepRadius = e.detectRange * 1.45;
      if (!e.alerted && distSq > sleepRadius * sleepRadius) {
        continue;
      }

      e.hitFlash = Math.max(0, e.hitFlash - rawDt);
      e.chillTimer = Math.max(0, e.chillTimer - dt);
      const speedMult = e.chillTimer > 0 ? 0.55 : 1;

      const dist = Math.sqrt(distSq);

      const inRange = dist <= e.detectRange;
      if (inRange && !e.alerted) {
        e.alerted = true;
        this.fx.spawnText(e.x, e.y - e.radius - 24, '!', '#fde047', 1.15);
      } else if (!inRange && e.alerted && dist > e.detectRange * 1.2) {
        e.alerted = false;
      }

      if (e.alerted) {
        e.facing = Math.atan2(dy, dx);
        const stopDist = e.type === 'WARDEN' || e.type === 'BOSS' ? 190 : 38;
        if (dist > stopDist && dist > 1) {
          const ex = e.x + (dx / dist) * e.speed * speedMult * dt;
          const ey = e.y + (dy / dist) * e.speed * speedMult * dt;
          if (this.isWalkable(ex, e.y)) e.x = ex;
          if (this.isWalkable(e.x, ey)) e.y = ey;
        }
        const circle = { x: e.x, y: e.y, r: e.radius };
        resolveCircleObstacles(circle, obelisks);
        e.x = circle.x;
        e.y = circle.y;

        if (dist < p.r + e.radius && p.invuln <= 0) {
          this.damagePlayer(14);
        }

        e.attackCd -= dt * speedMult;
        if (e.attackCd <= 0 && dist <= e.detectRange * 1.1) {
          this.fireEnemyPattern(e, Math.atan2(dy, dx));
        }

        if (e.type === 'BOSS') {
          e.phaseTimer -= dt;
          if (e.phaseTimer <= 0) {
            e.phaseTimer = 6.5;
            const els: ElementKey[] = ['FIRE', 'FROST', 'STONE'];
            e.element = els[(els.indexOf(e.element) + 1) % els.length];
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

      if (pr.fromPlayer && pr.catalyst === 'seeker') {
        let nearest: Enemy | null = null;
        let bestD = 330;
        for (const e of this.enemies) {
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

      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;

      let hitWall = false;
      for (const ob of obelisks) {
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
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          if (Math.hypot(e.x - pr.x, e.y - pr.y) < e.radius + pr.radius) {
            this.applyHitToEnemy(e, j, pr);
            if (pr.catalyst === 'shatter' && !pr.isChild) {
              for (let s = 0; s < 3; s++) {
                const sa = Math.random() * Math.PI * 2;
                this.projectiles.push({
                  fromPlayer: true,
                  x: pr.x + Math.cos(sa) * 16,
                  y: pr.y + Math.sin(sa) * 16,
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
            this.projectiles.splice(i, 1);
            break;
          }
        }
      } else if (Math.hypot(p.x - pr.x, p.y - pr.y) < p.r + pr.radius) {
        if (p.invuln <= 0) this.damagePlayer(pr.dmg);
        this.projectiles.splice(i, 1);
      }
    }

    this.fx.update(rawDt);
    this.syncBars();
  }

  private fireEnemyPattern(e: Enemy, baseA: number): void {
    if (e.type === 'WARDEN' || e.type === 'BOSS') {
      e.attackCd = e.type === 'BOSS' ? 1.15 : 1.55;
      e.patternStep++;
      if (e.patternStep % 2 === 0) {
        const count = e.type === 'BOSS' ? 12 : 8;
        for (let k = 0; k < count; k++) {
          const a = (k * Math.PI * 2) / count + e.patternStep * 0.35;
          this.projectiles.push({
            fromPlayer: false,
            x: e.x,
            y: e.y,
            vx: Math.cos(a) * 240,
            vy: Math.sin(a) * 240,
            speed: 240,
            radius: 7,
            dmg: 12,
            element: e.element,
            bounces: 0,
            life: 2.5,
          });
        }
      } else {
        for (let k = -1; k <= 1; k++) {
          const a = baseA + k * 0.24;
          this.projectiles.push({
            fromPlayer: false,
            x: e.x,
            y: e.y,
            vx: Math.cos(a) * 310,
            vy: Math.sin(a) * 310,
            speed: 310,
            radius: 7,
            dmg: 14,
            element: e.element,
            bounces: 0,
            life: 2.2,
          });
        }
      }
    } else {
      e.attackCd = 1.9;
      this.projectiles.push({
        fromPlayer: false,
        x: e.x,
        y: e.y,
        vx: Math.cos(baseA) * 260,
        vy: Math.sin(baseA) * 260,
        speed: 260,
        radius: 6,
        dmg: 10,
        element: e.element,
        bounces: 0,
        life: 2.0,
      });
    }
  }

  private applyHitToEnemy(e: Enemy, index: number, pr: Projectile): void {
    let shieldMult = 1;
    if (e.type === 'AEGIS') {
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

    const finalDmg = Math.round(pr.dmg * elMult * shieldMult);
    e.hp -= finalDmg;
    e.hitFlash = 0.12;
    e.alerted = true;
    if (pr.element === 'FROST') e.chillTimer = 2.5;

    const color = elMult > 1 ? '#fbbf24' : elMult < 1 ? '#94a3b8' : '#ffffff';
    this.fx.spawnText(e.x + (Math.random() * 14 - 7), e.y - 22, elMult > 1 ? `${finalDmg}!` : `${finalDmg}`, color, elMult > 1 ? 1.15 : 1);
    this.fx.spawnBurst(pr.x, pr.y, ELEMENTS[pr.element].color, 8, 140);

    if (e.hp <= 0) {
      this.enemies.splice(index, 1);
      const isMajor = e.type === 'WARDEN' || e.type === 'BOSS';
      this.camera.addShake(isMajor ? 15 : 5);
      if (isMajor) {
        this.fx.spawnRing(e.x, e.y, 130, ELEMENTS[e.element].color, 0.45, 5);
      }
      this.fx.spawnBurst(e.x, e.y, ELEMENTS[e.element].color, 26, 260);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 8);

      if (e.type === 'WARDEN') {
        this.shrinesDestroyed++;
        this.world.islands[e.islandId].cleared = true;
        this.fx.spawnText(e.x, e.y - 38, 'SHRINE SHATTERED!', '#fbbf24', 1.2);
        if (this.shrinesDestroyed >= 3) {
          const bossBridge = this.world.bridges.find((b) => b.isBossBridge);
          if (bossBridge) bossBridge.active = true;
        }
        this.updateObjectiveHud();
      } else if (e.type === 'BOSS') {
        this.endRun(true);
      }
    }
  }

  private damagePlayer(dmg: number): void {
    this.player.hp = Math.max(0, this.player.hp - dmg);
    this.player.invuln = 0.65;
    this.camera.addShake(11);
    this.fx.spawnBurst(this.player.x, this.player.y, '#ef4444', 14, 180);
    if (this.player.hp <= 0) this.endRun(false);
  }

  private endRun(won: boolean): void {
    this.over = true;
    this.loop.setPaused(true);
    this.gctx.recordRunResult(won, won ? `${this.runElapsed.toFixed(1)}s` : undefined, this.runElapsed, true);
    this.showIntroModal({ won });
  }

  private syncBars(): void {
    if (this.hudEls.hp) this.hudEls.hp.style.width = `${Math.max(0, (this.player.hp / this.player.maxHp) * 100)}%`;
    if (this.hudEls.mana) this.hudEls.mana.style.width = `${(this.player.mana / this.player.maxMana) * 100}%`;
    if (this.hudEls.dash) this.hudEls.dash.style.width = `${Math.max(0, (1 - this.player.dashCd / 1.12) * 100)}%`;
  }

  private render(nowSec: number): void {
    const ctx = this.gctx.ctx;
    drawArchipelagoBackdrop(ctx, this.viewW, this.viewH, this.camera.x, this.camera.y, this.stars, nowSec);

    ctx.save();
    this.camera.applyTransform(ctx, this.viewW, this.viewH);

    const bounds = this.camera.getVisibleBounds(this.viewW, this.viewH, 160);

    // 1. Radiant Light-Bridges (frustum culled)
    for (const b of this.world.bridges) {
      if (
        Math.max(b.x1, b.x2) < bounds.minX ||
        Math.min(b.x1, b.x2) > bounds.maxX ||
        Math.max(b.y1, b.y2) < bounds.minY ||
        Math.min(b.y1, b.y2) > bounds.maxY
      ) {
        continue;
      }
      ctx.save();
      ctx.lineCap = 'round';
      if (b.active) {
        ctx.strokeStyle = b.isBossBridge ? 'rgba(244, 63, 94, 0.24)' : 'rgba(56, 189, 248, 0.19)';
        ctx.lineWidth = b.width;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();

        ctx.strokeStyle = b.isBossBridge ? 'rgba(251, 113, 133, 0.72)' : 'rgba(125, 211, 252, 0.56)';
        ctx.lineWidth = 4;
        ctx.setLineDash([14, 10]);
        ctx.lineDashOffset = -nowSec * 36;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
        ctx.lineWidth = 4;
        ctx.setLineDash([8, 14]);
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Floating Islands with Extruded Low-Poly Cliff Base (frustum culled)
    for (const isl of this.world.islands) {
      if (
        isl.x + isl.rx < bounds.minX ||
        isl.x - isl.rx > bounds.maxX ||
        isl.y + isl.ry < bounds.minY ||
        isl.y - isl.ry > bounds.maxY
      ) {
        continue;
      }
      ctx.fillStyle = '#0a1120';
      ctx.beginPath();
      isl.poly.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y + 28) : ctx.lineTo(pt.x, pt.y + 28)));
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = isl.role === 'BOSS' ? '#1f122b' : '#152039';
      ctx.strokeStyle = isl.cleared ? '#334155' : ELEMENTS[isl.element].color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      isl.poly.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (isl.role === 'SHRINE' || isl.role === 'BOSS') {
        ctx.strokeStyle = isl.cleared ? 'rgba(100,116,139,0.22)' : `${ELEMENTS[isl.element].color}60`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(isl.x, isl.y, 74, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Obelisk Cover Pillars
      for (const ob of isl.obelisks) {
        ctx.fillStyle = '#070b15';
        ctx.beginPath();
        ctx.arc(ob.x, ob.y + 7, ob.r, 0, Math.PI * 2);
        ctx.fill();

        const obGrad = ctx.createRadialGradient(ob.x - 6, ob.y - 6, 3, ob.x, ob.y, ob.r);
        obGrad.addColorStop(0, '#475569');
        obGrad.addColorStop(1, '#1e293b');
        ctx.fillStyle = obGrad;
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ob.x, ob.y, ob.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 3. Enemies (frustum culled — zero off-screen sprite draw calls!)
    for (const e of this.enemies) {
      const pad = e.detectRange + 40;
      if (
        e.x + pad < bounds.minX ||
        e.x - pad > bounds.maxX ||
        e.y + pad < bounds.minY ||
        e.y - pad > bounds.maxY
      ) {
        continue;
      }
      drawRuneslingerEnemy(ctx, e, ELEMENTS[e.element].color, nowSec);
    }

    // 4. Hero: Vaelen
    const coreColor = ELEMENTS[RUNE_CATALOG.cores[this.equipped.core].element].color;
    drawVaelen(ctx, this.player.x, this.player.y, this.player.aimX, this.player.aimY, coreColor, nowSec, {
      invuln: this.player.invuln,
      dashing: this.player.dashTime > 0,
      moveSpeed: Math.hypot(this.player.vx, this.player.vy),
    });

    // 5. Projectiles (zero-blur layered glow halos for smooth 60 FPS casting!)
    for (const pr of this.projectiles) {
      const el = ELEMENTS[pr.element];
      ctx.fillStyle = pr.fromPlayer ? el.color : '#f43f5e';
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, pr.radius * 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = pr.fromPlayer ? el.glow : '#fb7185';
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, pr.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Pooled Particles, Shockwaves & Damage Numbers (frustum culled)
    this.fx.render(ctx, bounds);
    ctx.restore();

    // 7. Draggable Island Mini-Radar
    this.drawMiniRadar();
  }

  private drawMiniRadar(): void {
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
    for (const isl of this.world.islands) {
      const dx = (isl.x - this.player.x) * scale;
      const dy = (isl.y - this.player.y) * scale;
      if (Math.hypot(dx, dy) > rr - 5) continue;
      mctx.fillStyle =
        isl.role === 'BOSS'
          ? '#fb7185'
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
    this.seedWorld();
    this.started = true;
    const modal = this.gctx.hudRoot.querySelector<HTMLElement>('#rs-modal');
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
    applyTouchLayoutToRoot(this.gctx.touchRoot, 'runeslinger', this.gctx.hudRoot);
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
