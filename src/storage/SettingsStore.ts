import { performanceProfile, type GraphicsQualityMode } from '../engine/PerformanceProfile';
import { isMobilePlatform } from '../engine/Platform';

export type GameId = 'runeslinger' | 'aether-clock' | 'chrono-siege';
export type MobileControlStyle = 'joystick' | 'dpad';
export type { GraphicsQualityMode };

export interface KeybindDefinition {
  action: string;
  label: string;
  defaultKey: string;
}

export interface TouchControlPlacement {
  xPct: number; // 0..1 horizontal screen center percentage
  yPct: number; // 0..1 vertical screen center percentage
  scale: number; // 0.75..1.45
}

export interface TouchControlDefinition {
  id: string;
  label: string;
  defaultPlacement: TouchControlPlacement;
}

export const GAME_KEYBIND_DEFS: Record<GameId, KeybindDefinition[]> = {
  runeslinger: [
    { action: 'moveUp', label: 'Move Up', defaultKey: 'w' },
    { action: 'moveDown', label: 'Move Down', defaultKey: 's' },
    { action: 'moveLeft', label: 'Move Left', defaultKey: 'a' },
    { action: 'moveRight', label: 'Move Right', defaultKey: 'd' },
    { action: 'dash', label: 'Aether Dash', defaultKey: ' ' },
    { action: 'coreSwap', label: 'Swap Core Rune', defaultKey: '1' },
    { action: 'formSwap', label: 'Swap Form Rune', defaultKey: '2' },
    { action: 'catalystSwap', label: 'Swap Catalyst Rune', defaultKey: '3' },
  ],
  'aether-clock': [
    { action: 'moveLeft', label: 'Run Left', defaultKey: 'a' },
    { action: 'moveRight', label: 'Run Right', defaultKey: 'd' },
    { action: 'jump', label: 'Jump / Wall-Jump', defaultKey: 'w' },
    { action: 'drop', label: 'Drop Through Grate', defaultKey: 's' },
    { action: 'rapier', label: 'Rapier Cleave', defaultKey: 'e' },
    { action: 'dash', label: 'Air-Dash / Phase-Shift', defaultKey: 'shift' },
    { action: 'rewind', label: 'Rewind Time Loop', defaultKey: 'r' },
  ],
  'chrono-siege': [
    { action: 'moveUp', label: 'Move Up', defaultKey: 'w' },
    { action: 'moveDown', label: 'Move Down', defaultKey: 's' },
    { action: 'moveLeft', label: 'Move Left', defaultKey: 'a' },
    { action: 'moveRight', label: 'Move Right', defaultKey: 'd' },
    { action: 'roll', label: 'Ranger Dodge-Roll', defaultKey: ' ' },
    { action: 'recall', label: 'Yank Recall Bolt', defaultKey: 'e' },
    { action: 'trap', label: 'Place Spike Trap', defaultKey: 'q' },
  ],
};

export const GAME_TOUCH_DEFS: Record<GameId, TouchControlDefinition[]> = {
  runeslinger: [
    { id: 'moveStick', label: 'Move Stick', defaultPlacement: { xPct: 0.13, yPct: 0.72, scale: 1 } },
    { id: 'aimStick', label: 'Aim & Fire Stick', defaultPlacement: { xPct: 0.87, yPct: 0.72, scale: 1 } },
    { id: 'dash', label: 'Dash Button', defaultPlacement: { xPct: 0.75, yPct: 0.6, scale: 1 } },
    { id: 'minimap', label: 'Island Radar Map', defaultPlacement: { xPct: 0.08, yPct: 0.87, scale: 1 } },
  ],
  'aether-clock': [
    { id: 'moveStick', label: '8-Way Move Stick', defaultPlacement: { xPct: 0.13, yPct: 0.72, scale: 1 } },
    { id: 'aimStick', label: 'Aim & Musket Stick', defaultPlacement: { xPct: 0.87, yPct: 0.72, scale: 1 } },
    { id: 'jump', label: 'Jump', defaultPlacement: { xPct: 0.74, yPct: 0.82, scale: 1.02 } },
    { id: 'dash', label: 'Dash / Phase', defaultPlacement: { xPct: 0.74, yPct: 0.56, scale: 0.96 } },
    { id: 'slash', label: 'Rapier', defaultPlacement: { xPct: 0.625, yPct: 0.76, scale: 0.92 } },
    { id: 'minimap', label: 'Citadel Map', defaultPlacement: { xPct: 0.11, yPct: 0.86, scale: 1 } },
  ],
  'chrono-siege': [
    { id: 'moveStick', label: 'Move Stick', defaultPlacement: { xPct: 0.13, yPct: 0.72, scale: 1 } },
    { id: 'aimStick', label: 'Aim & Launch Stick', defaultPlacement: { xPct: 0.87, yPct: 0.72, scale: 1 } },
    { id: 'yank', label: 'Yank Recall', defaultPlacement: { xPct: 0.725, yPct: 0.77, scale: 1 } },
    { id: 'roll', label: 'Dodge Roll', defaultPlacement: { xPct: 0.735, yPct: 0.5, scale: 0.95 } },
    { id: 'trap', label: 'Spike Trap', defaultPlacement: { xPct: 0.62, yPct: 0.8, scale: 0.9 } },
    { id: 'minimap', label: 'Valley Radar Map', defaultPlacement: { xPct: 0.08, yPct: 0.87, scale: 1 } },
  ],
};

interface StoredSettings {
  playerName: string;
  showEnemyRange: boolean;
  showFpsCounter: boolean;
  aimAssist: boolean;
  hapticsEnabled: boolean;
  graphicsQuality: GraphicsQualityMode;
  mobileControlStyle: MobileControlStyle;
  touchOpacity: number;
  keybinds: Partial<Record<GameId, Record<string, string>>>;
  touchLayouts: Partial<Record<GameId, Record<string, TouchControlPlacement>>>;
}

const VALID_QUALITY_MODES: readonly GraphicsQualityMode[] = ['auto', 'low', 'balanced', 'high'];

export function sanitizePlayerName(raw: string): string {
  const cleaned = raw
    .replace(/[^\p{L}\p{N} _.!#()[\]{}+=@$%^*:;,?/~|-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20);
  if (cleaned.length < 2 || !/[\p{L}\p{N}]/u.test(cleaned)) {
    return '';
  }
  return cleaned;
}

const SETTINGS_KEY = 'aether_arcade_settings_v1';

export function isCompactLandscapeViewport(): boolean {
  return isMobilePlatform() || (typeof window !== 'undefined' && window.innerHeight <= 540);
}

export function formatKeyLabel(key: string): string {
  const k = key.toLowerCase();
  if (k === ' ') return 'SPACE';
  if (k === 'shift') return 'SHIFT';
  if (k === 'control') return 'CTRL';
  if (k === 'alt') return 'ALT';
  if (k === 'arrowup') return '↑';
  if (k === 'arrowdown') return '↓';
  if (k === 'arrowleft') return '←';
  if (k === 'arrowright') return '→';
  if (k === 'enter') return 'ENTER';
  if (k === 'tab') return 'TAB';
  return k.length === 1 ? k.toUpperCase() : k.toUpperCase();
}

class SettingsStore {
  private state: StoredSettings;
  private listeners = new Set<() => void>();

  constructor() {
    this.state = this.load();
    performanceProfile.syncFromSetting(this.state.graphicsQuality);
  }

  private load(): StoredSettings {
    const defaults: StoredSettings = {
      playerName: '',
      showEnemyRange: true,
      showFpsCounter: true,
      aimAssist: true,
      hapticsEnabled: true,
      graphicsQuality: 'auto',
      mobileControlStyle: 'joystick',
      touchOpacity: 0.86,
      keybinds: {},
      touchLayouts: {},
    };
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<StoredSettings>;
      const touchLayouts = { ...(parsed.touchLayouts ?? {}) };
      const acLayout = touchLayouts['aether-clock'];
      // Reset stale pre-twin-stick Aether-Clock touch layouts so returning players get clean non-overlapping defaults
      if (acLayout && ('left' in acLayout || 'right' in acLayout || 'shoot' in acLayout || 'drop' in acLayout)) {
        delete touchLayouts['aether-clock'];
      }
      const graphicsQuality =
        parsed.graphicsQuality && VALID_QUALITY_MODES.includes(parsed.graphicsQuality)
          ? parsed.graphicsQuality
          : 'auto';
      const mobileControlStyle: MobileControlStyle =
        parsed.mobileControlStyle === 'dpad' ? 'dpad' : 'joystick';
      const playerName =
        typeof parsed.playerName === 'string' ? sanitizePlayerName(parsed.playerName) : '';
      return {
        playerName,
        showEnemyRange: parsed.showEnemyRange !== false,
        showFpsCounter: parsed.showFpsCounter !== false,
        aimAssist: parsed.aimAssist !== false,
        hapticsEnabled: parsed.hapticsEnabled !== false,
        graphicsQuality,
        mobileControlStyle,
        touchOpacity: typeof parsed.touchOpacity === 'number' ? parsed.touchOpacity : 0.86,
        keybinds: parsed.keybinds ?? {},
        touchLayouts,
      };
    } catch {
      return defaults;
    }
  }

  private persist(): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota restrictions
    }
    for (const cb of this.listeners) cb();
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public getPlayerName(): string {
    return this.state.playerName;
  }

  public hasPlayerName(): boolean {
    return this.state.playerName.trim().length >= 2;
  }

  public setPlayerName(raw: string): string {
    const clean = sanitizePlayerName(raw);
    if (clean.length < 2) return '';
    if (this.state.playerName !== clean) {
      this.state.playerName = clean;
      this.persist();
    }
    return clean;
  }

  public getShowEnemyRange(): boolean {
    return this.state.showEnemyRange;
  }

  public setShowEnemyRange(show: boolean): void {
    if (this.state.showEnemyRange === show) return;
    this.state.showEnemyRange = show;
    this.persist();
  }

  public getShowFpsCounter(): boolean {
    return this.state.showFpsCounter;
  }

  public setShowFpsCounter(show: boolean): void {
    if (this.state.showFpsCounter === show) return;
    this.state.showFpsCounter = show;
    this.persist();
  }

  public getAimAssist(): boolean {
    return this.state.aimAssist;
  }

  public setAimAssist(enabled: boolean): void {
    if (this.state.aimAssist === enabled) return;
    this.state.aimAssist = enabled;
    this.persist();
  }

  public getHapticsEnabled(): boolean {
    return this.state.hapticsEnabled;
  }

  public setHapticsEnabled(enabled: boolean): void {
    if (this.state.hapticsEnabled === enabled) return;
    this.state.hapticsEnabled = enabled;
    this.persist();
  }

  public getGraphicsQuality(): GraphicsQualityMode {
    return this.state.graphicsQuality;
  }

  public setGraphicsQuality(mode: GraphicsQualityMode): void {
    if (this.state.graphicsQuality === mode) return;
    this.state.graphicsQuality = mode;
    performanceProfile.syncFromSetting(mode);
    this.persist();
  }

  public getMobileControlStyle(): MobileControlStyle {
    return this.state.mobileControlStyle;
  }

  public setMobileControlStyle(style: MobileControlStyle): void {
    if (this.state.mobileControlStyle === style) return;
    this.state.mobileControlStyle = style;
    this.persist();
  }

  public getTouchOpacity(): number {
    return this.state.touchOpacity;
  }

  public setTouchOpacity(opacity: number): void {
    this.state.touchOpacity = Math.max(0.35, Math.min(1, opacity));
    this.persist();
  }

  public getKeybind(gameId: GameId, action: string): string {
    const custom = this.state.keybinds[gameId]?.[action];
    if (custom) return custom;
    const def = GAME_KEYBIND_DEFS[gameId].find((d) => d.action === action);
    return def ? def.defaultKey : '';
  }

  public getAllKeybinds(gameId: GameId): Record<string, string> {
    const out: Record<string, string> = {};
    for (const def of GAME_KEYBIND_DEFS[gameId]) {
      out[def.action] = this.getKeybind(gameId, def.action);
    }
    return out;
  }

  public setKeybind(gameId: GameId, action: string, key: string): void {
    const normalized = key.toLowerCase();
    const map = { ...(this.state.keybinds[gameId] ?? {}) };
    // Avoid duplicate key conflicts within the same game by swapping if already bound
    const prevKey = this.getKeybind(gameId, action);
    for (const def of GAME_KEYBIND_DEFS[gameId]) {
      if (def.action !== action && this.getKeybind(gameId, def.action) === normalized) {
        map[def.action] = prevKey;
      }
    }
    map[action] = normalized;
    this.state.keybinds[gameId] = map;
    this.persist();
  }

  public resetKeybinds(gameId: GameId): void {
    delete this.state.keybinds[gameId];
    this.persist();
  }

  public getDefaultTouchPlacement(gameId: GameId, controlId: string): TouchControlPlacement {
    // On mobile & compact landscape viewports, place the minimap neatly below top-left vitals
    // so it never overlaps the left thumb controls or clips the bottom edge
    if (controlId === 'minimap' && isCompactLandscapeViewport()) {
      return gameId === 'aether-clock'
        ? { xPct: 0.11, yPct: 0.3, scale: 0.72 }
        : { xPct: 0.08, yPct: 0.33, scale: 0.85 };
    }
    const def = GAME_TOUCH_DEFS[gameId].find((d) => d.id === controlId);
    return def ? { ...def.defaultPlacement } : { xPct: 0.5, yPct: 0.75, scale: 1 };
  }

  public getTouchPlacement(gameId: GameId, controlId: string): TouchControlPlacement {
    const custom = this.state.touchLayouts[gameId]?.[controlId];
    if (custom) return { ...custom };
    return this.getDefaultTouchPlacement(gameId, controlId);
  }

  public setTouchLayout(gameId: GameId, layout: Record<string, TouchControlPlacement>): void {
    this.state.touchLayouts[gameId] = { ...layout };
    this.persist();
  }

  public resetTouchLayout(gameId: GameId): void {
    delete this.state.touchLayouts[gameId];
    this.persist();
  }
}

export const settingsStore = new SettingsStore();

/**
 * Applies saved percentage coordinates & scale to mounted mobile touch controls AND the draggable minimap.
 */
export function applyTouchLayoutToRoot(
  touchRoot: HTMLElement,
  gameId: GameId,
  hudRoot?: HTMLElement
): void {
  const opacity = settingsStore.getTouchOpacity();
  touchRoot.style.setProperty('--touch-opacity', String(opacity));
  for (const def of GAME_TOUCH_DEFS[gameId]) {
    const el =
      touchRoot.querySelector<HTMLElement>(`[data-control-id="${def.id}"]`) ??
      hudRoot?.querySelector<HTMLElement>(`[data-control-id="${def.id}"]`) ??
      null;
    if (!el) continue;
    const pl = settingsStore.getTouchPlacement(gameId, def.id);
    el.style.left = `${(pl.xPct * 100).toFixed(2)}%`;
    el.style.top = `${(pl.yPct * 100).toFixed(2)}%`;
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.setProperty('--touch-scale', pl.scale.toFixed(2));
    el.style.transform = `translate(-50%, -50%) scale(${pl.scale.toFixed(2)})`;
    if (def.id !== 'minimap') {
      el.style.opacity = String(opacity);
    }
  }
}
