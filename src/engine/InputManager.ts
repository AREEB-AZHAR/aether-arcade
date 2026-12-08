/**
 * Unified Cross-Platform Input Manager (Keyboard, Mouse, Touch Twin-Sticks, Gamepad).
 * Cleanly attaches/detaches per active game session so no listeners ever leak between games.
 */
export class InputManager {
  public keys: Record<string, boolean> = {};
  public mouse = { x: 0, y: 0, leftDown: false, rightDown: false, active: false };
  public touch = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, aiming: false };

  private canvas: HTMLCanvasElement;
  private cleanups: Array<() => void> = [];
  private keyDownHandlers: Array<(key: string, ev: KeyboardEvent) => void> = [];
  private keyUpHandlers: Array<(key: string, ev: KeyboardEvent) => void> = [];
  private mouseDownHandlers: Array<(button: number, ev: MouseEvent) => void> = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.mouse.x = window.innerWidth / 2;
    this.mouse.y = window.innerHeight / 2;
    this.attachCoreListeners();
  }

  private addListener<T extends EventTarget>(
    target: T,
    type: string,
    handler: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions
  ): void {
    target.addEventListener(type, handler, options);
    this.cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  private attachCoreListeners(): void {
    this.addListener(window, 'keydown', (e) => {
      const ke = e as KeyboardEvent;
      const k = ke.key.toLowerCase();
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        ke.preventDefault();
      }
      this.keys[k] = true;
      for (const cb of this.keyDownHandlers) cb(k, ke);
    });

    this.addListener(window, 'keyup', (e) => {
      const ke = e as KeyboardEvent;
      const k = ke.key.toLowerCase();
      this.keys[k] = false;
      for (const cb of this.keyUpHandlers) cb(k, ke);
    });

    this.addListener(this.canvas, 'mousemove', (e) => {
      const me = e as MouseEvent;
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = me.clientX - rect.left;
      this.mouse.y = me.clientY - rect.top;
      this.mouse.active = true;
    });

    this.addListener(this.canvas, 'mousedown', (e) => {
      const me = e as MouseEvent;
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = me.clientX - rect.left;
      this.mouse.y = me.clientY - rect.top;
      this.mouse.active = true;
      if (me.button === 0) this.mouse.leftDown = true;
      if (me.button === 2) this.mouse.rightDown = true;
      for (const cb of this.mouseDownHandlers) cb(me.button, me);
    });

    this.addListener(window, 'mouseup', (e) => {
      const me = e as MouseEvent;
      if (me.button === 0) this.mouse.leftDown = false;
      if (me.button === 2) this.mouse.rightDown = false;
    });

    this.addListener(this.canvas, 'contextmenu', (e) => e.preventDefault());
    this.addListener(window, 'blur', () => {
      this.keys = {};
      this.mouse.leftDown = false;
      this.mouse.rightDown = false;
    });
  }

  public onKeyDown(cb: (key: string, ev: KeyboardEvent) => void): void {
    this.keyDownHandlers.push(cb);
  }

  public onKeyUp(cb: (key: string, ev: KeyboardEvent) => void): void {
    this.keyUpHandlers.push(cb);
  }

  public onMouseDown(cb: (button: number, ev: MouseEvent) => void): void {
    this.mouseDownHandlers.push(cb);
  }

  public isDown(key: string): boolean {
    return !!this.keys[key.toLowerCase()];
  }

  public getMoveVector(
    upKey = 'w',
    downKey = 's',
    leftKey = 'a',
    rightKey = 'd'
  ): { x: number; y: number } {
    let mx =
      (this.isDown(rightKey) || this.isDown('arrowright') ? 1 : 0) -
      (this.isDown(leftKey) || this.isDown('arrowleft') ? 1 : 0) +
      this.touch.moveX;
    let my =
      (this.isDown(downKey) || this.isDown('arrowdown') ? 1 : 0) -
      (this.isDown(upKey) || this.isDown('arrowup') ? 1 : 0) +
      this.touch.moveY;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && pads[0];
    if (pad) {
      if (Math.abs(pad.axes[0]) > 0.18) mx += pad.axes[0];
      if (Math.abs(pad.axes[1]) > 0.18) my += pad.axes[1];
    }

    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    return { x: mx, y: my };
  }

  public bindVirtualStick(
    el: HTMLElement,
    mode: 'move' | 'aim',
    onReleaseAim?: () => void
  ): void {
    let sx = 0;
    let sy = 0;
    let tid: number | null = null;
    const knob = el.querySelector<HTMLElement>('.stick-knob');

    const updateStick = (cx: number, cy: number) => {
      const dx = cx - sx;
      const dy = cy - sy;
      const len = Math.hypot(dx, dy);
      const maxR = 40;
      const clampedR = Math.min(len, maxR);
      const nx = len > 5 ? dx / len : 0;
      const ny = len > 5 ? dy / len : 0;

      if (knob) {
        knob.style.transform = `translate(${nx * clampedR}px, ${ny * clampedR}px)`;
      }

      if (mode === 'move') {
        this.touch.moveX = len > 5 ? dx / Math.max(len, maxR) : 0;
        this.touch.moveY = len > 5 ? dy / Math.max(len, maxR) : 0;
      } else if (len > 7) {
        this.touch.aimX = nx;
        this.touch.aimY = ny;
        this.touch.aiming = true;
        this.mouse.active = false;
      }
    };

    this.addListener(
      el,
      'touchstart',
      (e) => {
        if (el.dataset.editing === 'true') return;
        const te = e as TouchEvent;
        te.preventDefault();
        const t = te.changedTouches[0];
        tid = t.identifier;
        const r = el.getBoundingClientRect();
        sx = r.left + r.width / 2;
        sy = r.top + r.height / 2;
        el.classList.add('active');
        updateStick(t.clientX, t.clientY);
      },
      { passive: false }
    );

    this.addListener(
      el,
      'touchmove',
      (e) => {
        if (el.dataset.editing === 'true') return;
        const te = e as TouchEvent;
        te.preventDefault();
        for (const t of Array.from(te.changedTouches)) {
          if (t.identifier === tid) updateStick(t.clientX, t.clientY);
        }
      },
      { passive: false }
    );

    const end = (e: Event) => {
      const te = e as TouchEvent;
      for (const t of Array.from(te.changedTouches)) {
        if (t.identifier === tid) {
          tid = null;
          el.classList.remove('active');
          if (knob) knob.style.transform = 'translate(0px, 0px)';
          if (mode === 'move') {
            this.touch.moveX = 0;
            this.touch.moveY = 0;
          } else {
            this.touch.aiming = false;
            onReleaseAim?.();
          }
        }
      }
    };

    this.addListener(el, 'touchend', end);
    this.addListener(el, 'touchcancel', end);
  }

  public bindHoldButton(el: HTMLElement, onStateChange: (held: boolean) => void): void {
    const start = (e: Event) => {
      if (el.dataset.editing === 'true') return;
      e.preventDefault();
      onStateChange(true);
      el.classList.add('pressed');
    };
    const stop = (e: Event) => {
      if (el.dataset.editing === 'true') return;
      e.preventDefault();
      onStateChange(false);
      el.classList.remove('pressed');
    };
    this.addListener(el, 'touchstart', start, { passive: false });
    this.addListener(el, 'touchend', stop, { passive: false });
    this.addListener(el, 'touchcancel', stop, { passive: false });
    this.addListener(el, 'pointerdown', start);
    this.addListener(el, 'pointerup', stop);
    this.addListener(el, 'pointerleave', stop);
  }

  public bindTapButton(el: HTMLElement, onTap: () => void): void {
    const fire = (e: Event) => {
      if (el.dataset.editing === 'true') return;
      e.preventDefault();
      el.classList.add('pressed');
      onTap();
      setTimeout(() => el.classList.remove('pressed'), 120);
    };
    this.addListener(el, 'touchstart', fire, { passive: false });
    this.addListener(el, 'mousedown', fire);
  }

  public destroy(): void {
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
    this.keyDownHandlers.length = 0;
    this.keyUpHandlers.length = 0;
    this.mouseDownHandlers.length = 0;
  }
}
