export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Circle {
  x: number;
  y: number;
  r: number;
}

export type PlatformKind = 'stone' | 'bridge' | 'oneway' | 'phaseGate';

export interface Platform extends Rect {
  type: PlatformKind;
}

export interface GameControlHint {
  keys: string;
  action: string;
}

export interface GameMetadata {
  id: string;
  pageUrl: string;
  loadingImage: string;
  loadingTip: string;
  title: string;
  subtitle: string;
  genre: string;
  heroName: string;
  heroRole: string;
  accentColor: string;
  secondaryColor: string;
  description: string;
  highlights: string[];
  controls: GameControlHint[];
}

export interface GameSaveRecord {
  plays: number;
  wins: number;
  bestScoreLabel?: string;
  bestNumeric?: number;
  lastPlayedAt?: number;
}

export interface GameContext {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  hudRoot: HTMLElement;
  touchRoot: HTMLElement;
  onExitToMenu: () => void;
  recordRunResult: (won: boolean, bestLabel?: string, numericValue?: number, lowerIsBetter?: boolean) => void;
  setTouchControlsVisible: (visible: boolean) => void;
}

export interface IGameInstance {
  start(): void;
  restart(): void;
  setPaused(paused: boolean): void;
  isPaused(): boolean;
  refreshSettings(): void;
  ensureTouchControlsMounted(): void;
  resize(viewW: number, viewH: number): void;
  destroy(): void;
}

export interface GameRegistryEntry {
  meta: GameMetadata;
  create: (context: GameContext) => IGameInstance;
}
