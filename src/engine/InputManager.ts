/**
 * Unified Cross-Platform Input Manager (Keyboard, Mouse, Touch Twin-Sticks, D-Pad, Gamepad).
 * Cleanly attaches/detaches per active game session and returns per-control unbinders so
 * live Joystick <-> D-Pad switching never leaks duplicate listeners.
 */

import { snap8Direction } from './CombatUtils';
import { isMobilePlatform } from './Platform';

/**
 * Shared HTML markup for the classic 8-way tactile Arcane-Clockwork D-Pad widget.
 * Reuses `data-control-id="moveStick"` so TouchLayoutEditor drags & resizes it seamlessly.
 */
export function createMovePadMarkup(
  id: string,
  controlId = 'moveStick',
  label = 'Directional Pad'
): string {
  return `<div id="${id}" data-control-id="${controlId}" class="touch-dpad" role="group" aria-label="${label}">
    <span class="dpad-arm dpad-up" aria-hidden="true">▲</span>
    <span class="dpad-arm dpad-down" aria-hidden="true">▼</span>
    <span class="dpad-arm dpad-left" aria-hidden="true">◀</span>
    <span class="dpad-arm dpad-right" aria-hidden="true">▶</span>
    <span class="dpad-center" aria-hidden="true"></span>
  </div>`;
}

/**
 * Convenience helper rendering either the virtual thumbstick OR the classic D-Pad
 * based on the user's `settingsStore.getMobileControlStyle()` preference.
 */
export function createMoveControlMarkup(
  style: 'joystick' | 'dpad',
  id: string,
  controlId = 'moveStick',
  label?: string
): string {
  if (style === 'dpad') {
    return createMovePadMarkup(id, controlId, label ?? 'Directional Pad');
  }
  const labelSpan = label ? `<span class="stick-label">${label}</span>` : '';
  return `<div id="${id}" data-control-id="${controlId}" class="touch-stick"><div class="stick-knob"></div>${labelSpan}</div>`;
}

/**
 * Dirty-checked touch action button cooldown visual.
 * - On mobile Android WebView: uses a binary `.on-cooldown` class toggle (zero per-frame CSS
 *   conic-gradient mutations or compositor repaints over the live <canvas>!).
 * - On desktop: smoothly animates `--cd-pct` conic ring when integer percentage changes.
 */
export function setButtonCooldownVisual(btn: HTMLElement | null, readyRatio: number): void {
  if (!btn) return;
  const clamped = Math.max(0, Math.min(1, readyRatio));
  const ready = clamped >= 0.995;

  if (isMobilePlatform()) {
    const state = ready ? '1' : '0';
    if (btn.dataset.cdPct === state) return;
    btn.dataset.cdPct = state;
    btn.classList.toggle('on-cooldown', !ready);
    return;
  }

  const pct = Math.round(clamped * 100);
  const pctStr = String(pct);
  if (btn.dataset.cdPct === pctStr) return;
  btn.dataset.cdPct = pctStr;
  if (pct >= 100) {
    btn.classList.remove('on-cooldown');
    btn.style.removeProperty('--cd-pct');
  } else {
    btn.classList.add('on-cooldown');
    btn.style.setProperty('--cd-pct', `${pct}%`);
  }
}

export class InputManager {
  public keys: Record<string, boolean> = {};
  public mouse = { x: 0, y: 0, leftDown: false, rightDown: false, active: false };
  public touch = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, aiming: false };

  private canvas: HTMLCanvasElement;
  private cleanups = new Set<() => void>();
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
  ): () => void {
    target.addEventListener(type, handler, options);
    const cleanup = () => {
      target.removeEventListener(type, handler, options);
      this.cleanups.delete(cleanup);
    };
    this.cleanups.add(cleanup);
    return cleanup;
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
      this.touch.moveX = 0;
      this.touch.moveY = 0;
      this.touch.aiming = false;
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

  /**
   * Binds a virtual analog thumbstick ('move' or 'aim').
   * For 'move', uses a floating anchor clamped within 18px of the stick center,
   * tight 3px deadzone, and snappy 34px full-speed throw.
   * Returns a clean unbind callback so live control-style changes never leak listeners.
   */
  public bindVirtualStick(
    el: HTMLElement,
    mode: 'move' | 'aim',
    onReleaseAim?: () => void
  ): () => void {
    let sx = 0;
    let sy = 0;
    let centerX = 0;
    let centerY = 0;
    let tid: number | null = null;
    const knob = el.querySelector<HTMLElement>('.stick-knob');
    const maxR = mode === 'move' ? 34 : 40;
    const deadzone = mode === 'move' ? 3 : 7;
    const maxAnchorShift = 18;
    const maxVisualKnobR = 40;

    const updateStick = (cx: number, cy: number) => {
      const dx = cx - sx;
      const dy = cy - sy;
      const len = Math.hypot(dx, dy);
      const clampedR = Math.min(len, maxR);
      const nx = len > deadzone ? dx / len : 0;
      const ny = len > deadzone ? dy / len : 0;

      if (knob) {
        let kx = sx - centerX + nx * clampedR;
        let ky = sy - centerY + ny * clampedR;
        const kLen = Math.hypot(kx, ky);
        if (kLen > maxVisualKnobR) {
          kx = (kx / kLen) * maxVisualKnobR;
          ky = (ky / kLen) * maxVisualKnobR;
        }
        knob.style.transform = `translate(${kx.toFixed(1)}px, ${ky.toFixed(1)}px)`;
      }

      if (mode === 'move') {
        this.touch.moveX = len > deadzone ? dx / Math.max(len, maxR) : 0;
        this.touch.moveY = len > deadzone ? dy / Math.max(len, maxR) : 0;
      } else if (len > deadzone) {
        this.touch.aimX = nx;
        this.touch.aimY = ny;
        this.touch.aiming = true;
        this.mouse.active = false;
      }
    };

    const resetStick = () => {
      tid = null;
      el.classList.remove('active');
      if (knob) knob.style.transform = 'translate(0px, 0px)';
      if (mode === 'move') {
        this.touch.moveX = 0;
        this.touch.moveY = 0;
      } else {
        this.touch.aiming = false;
      }
    };

    const unsubs: Array<() => void> = [];

    unsubs.push(
      this.addListener(
        el,
        'touchstart',
        (e) => {
          if (el.dataset.editing === 'true') return;
          const te = e as TouchEvent;
          te.preventDefault();
          const t = te.changedTouches[0];
          if (!t) return;
          tid = t.identifier;
          const r = el.getBoundingClientRect();
          centerX = r.left + r.width / 2;
          centerY = r.top + r.height / 2;
          if (mode === 'move') {
            const offX = t.clientX - centerX;
            const offY = t.clientY - centerY;
            const offLen = Math.hypot(offX, offY);
            if (offLen > maxAnchorShift) {
              sx = centerX + (offX / offLen) * maxAnchorShift;
              sy = centerY + (offY / offLen) * maxAnchorShift;
            } else {
              sx = t.clientX;
              sy = t.clientY;
            }
          } else {
            sx = centerX;
            sy = centerY;
          }
          el.classList.add('active');
          updateStick(t.clientX, t.clientY);
        },
        { passive: false }
      )
    );

    unsubs.push(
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
      )
    );

    const end = (e: Event) => {
      const te = e as TouchEvent;
      for (const t of Array.from(te.changedTouches)) {
        if (t.identifier === tid) {
          resetStick();
          if (mode === 'aim') {
            onReleaseAim?.();
          }
        }
      }
    };

    unsubs.push(this.addListener(el, 'touchend', end));
    unsubs.push(this.addListener(el, 'touchcancel', end));

    return () => {
      if (tid !== null) resetStick();
      for (const fn of unsubs) fn();
    };
  }

  /**
   * Binds a classic 8-way tactile D-Pad widget (`.touch-dpad`) with smooth thumb-sliding
   * across all 4 directional arms and diagonals. Respects `dataset.editing === 'true'` and
   * returns a clean unbind function.
   */
  public bindDirectionalPad(padEl: HTMLElement): () => void {
    let cx = 0;
    let cy = 0;
    let deadzone = 10;
    let activeTouchId: number | null = null;
    let activePointerId: number | null = null;

    const upArm = padEl.querySelector<HTMLElement>('.dpad-up');
    const downArm = padEl.querySelector<HTMLElement>('.dpad-down');
    const leftArm = padEl.querySelector<HTMLElement>('.dpad-left');
    const rightArm = padEl.querySelector<HTMLElement>('.dpad-right');

    const syncArms = (mx: number, my: number) => {
      upArm?.classList.toggle('pressed', my < -0.25);
      downArm?.classList.toggle('pressed', my > 0.25);
      leftArm?.classList.toggle('pressed', mx < -0.25);
      rightArm?.classList.toggle('pressed', mx > 0.25);
    };

    const updateFromClient = (clientX: number, clientY: number) => {
      const dx = clientX - cx;
      const dy = clientY - cy;
      if (Math.hypot(dx, dy) < deadzone) {
        this.touch.moveX = 0;
        this.touch.moveY = 0;
        syncArms(0, 0);
        return;
      }
      const dir = snap8Direction(dx, dy);
      this.touch.moveX = dir.x;
      this.touch.moveY = dir.y;
      syncArms(dir.x, dir.y);
    };

    const resetPad = () => {
      activeTouchId = null;
      activePointerId = null;
      padEl.classList.remove('active');
      this.touch.moveX = 0;
      this.touch.moveY = 0;
      syncArms(0, 0);
    };

    const measureCenter = () => {
      const r = padEl.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
      deadzone = Math.max(8, Math.min(r.width, r.height) * 0.11);
    };

    const unsubs: Array<() => void> = [];

    // Multi-touch events (native Android WebView & mobile browsers)
    unsubs.push(
      this.addListener(
        padEl,
        'touchstart',
        (e) => {
          if (padEl.dataset.editing === 'true') return;
          const te = e as TouchEvent;
          te.preventDefault();
          const t = te.changedTouches[0];
          if (!t) return;
          activeTouchId = t.identifier;
          measureCenter();
          padEl.classList.add('active');
          updateFromClient(t.clientX, t.clientY);
        },
        { passive: false }
      )
    );

    unsubs.push(
      this.addListener(
        padEl,
        'touchmove',
        (e) => {
          if (padEl.dataset.editing === 'true') return;
          const te = e as TouchEvent;
          te.preventDefault();
          for (const t of Array.from(te.changedTouches)) {
            if (t.identifier === activeTouchId) {
              updateFromClient(t.clientX, t.clientY);
            }
          }
        },
        { passive: false }
      )
    );

    const onTouchEnd = (e: Event) => {
      const te = e as TouchEvent;
      for (const t of Array.from(te.changedTouches)) {
        if (t.identifier === activeTouchId) {
          resetPad();
        }
      }
    };
    unsubs.push(this.addListener(padEl, 'touchend', onTouchEnd));
    unsubs.push(this.addListener(padEl, 'touchcancel', onTouchEnd));

    // Non-touch pointer fallback (mouse/stylus testing in emulators without double-firing on touch)
    unsubs.push(
      this.addListener(padEl, 'pointerdown', (e) => {
        const pe = e as PointerEvent;
        if (pe.pointerType === 'touch' || padEl.dataset.editing === 'true') return;
        pe.preventDefault();
        activePointerId = pe.pointerId;
        padEl.setPointerCapture?.(pe.pointerId);
        measureCenter();
        padEl.classList.add('active');
        updateFromClient(pe.clientX, pe.clientY);
      })
    );

    unsubs.push(
      this.addListener(padEl, 'pointermove', (e) => {
        const pe = e as PointerEvent;
        if (pe.pointerType === 'touch' || pe.pointerId !== activePointerId) return;
        if (padEl.dataset.editing === 'true') return;
        pe.preventDefault();
        updateFromClient(pe.clientX, pe.clientY);
      })
    );

    const onPointerEnd = (e: Event) => {
      const pe = e as PointerEvent;
      if (pe.pointerType === 'touch' || pe.pointerId !== activePointerId) return;
      if (padEl.hasPointerCapture?.(pe.pointerId)) {
        padEl.releasePointerCapture(pe.pointerId);
      }
      resetPad();
    };
    unsubs.push(this.addListener(padEl, 'pointerup', onPointerEnd));
    unsubs.push(this.addListener(padEl, 'pointercancel', onPointerEnd));

    return () => {
      if (activeTouchId !== null || activePointerId !== null) resetPad();
      for (const fn of unsubs) fn();
    };
  }

  public bindHoldButton(el: HTMLElement, onStateChange: (held: boolean) => void): () => void {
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
    const unsubs = [
      this.addListener(el, 'touchstart', start, { passive: false }),
      this.addListener(el, 'touchend', stop, { passive: false }),
      this.addListener(el, 'touchcancel', stop, { passive: false }),
      this.addListener(el, 'pointerdown', start),
      this.addListener(el, 'pointerup', stop),
      this.addListener(el, 'pointerleave', stop),
    ];
    return () => {
      for (const fn of unsubs) fn();
    };
  }

  public bindTapButton(el: HTMLElement, onTap: () => void): () => void {
    const fire = (e: Event) => {
      if (el.dataset.editing === 'true') return;
      e.preventDefault();
      el.classList.add('pressed');
      onTap();
      setTimeout(() => el.classList.remove('pressed'), 120);
    };
    const unsubs = [
      this.addListener(el, 'touchstart', fire, { passive: false }),
      this.addListener(el, 'mousedown', fire),
    ];
    return () => {
      for (const fn of unsubs) fn();
    };
  }

  /**
   * Brawl-Stars-style Auto-Target SHOOT button:
   * - Tap or hold: fires immediately on touch-down at the nearest enemy (no release delay!).
   * - Drag > 22px off center: smoothly switches to manual directional aim override via
   *   `this.touch.aimX / aimY` and sets `this.touch.aiming = true` so players can still
   *   rocket-jump downward or shoot past shields whenever they want.
   */
  public bindShootButton(
    el: HTMLElement,
    callbacks: {
      onPress: () => void;
      onRelease?: () => void;
      onDragStart?: () => void;
    }
  ): () => void {
    const dragThreshold = 22;
    let activeTouchId: number | null = null;
    let activePointerId: number | null = null;
    let cx = 0;
    let cy = 0;
    let dragged = false;

    const measure = () => {
      const r = el.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
    };

    const updateDrag = (clientX: number, clientY: number) => {
      const dx = clientX - cx;
      const dy = clientY - cy;
      const len = Math.hypot(dx, dy);
      if (len >= dragThreshold) {
        if (!dragged) {
          dragged = true;
          el.classList.add('aiming-manual');
          callbacks.onDragStart?.();
        }
        this.touch.aimX = dx / len;
        this.touch.aimY = dy / len;
        this.touch.aiming = true;
        this.mouse.active = false;
      } else if (dragged) {
        this.touch.aimX = dx / Math.max(1, len);
        this.touch.aimY = dy / Math.max(1, len);
        this.touch.aiming = len > 6;
      }
    };

    const finish = () => {
      const wasActive = activeTouchId !== null || activePointerId !== null;
      activeTouchId = null;
      activePointerId = null;
      dragged = false;
      el.classList.remove('pressed', 'aiming-manual');
      this.touch.aiming = false;
      if (wasActive) {
        callbacks.onRelease?.();
      }
    };

    const unsubs: Array<() => void> = [];

    unsubs.push(
      this.addListener(
        el,
        'touchstart',
        (e) => {
          if (el.dataset.editing === 'true') return;
          const te = e as TouchEvent;
          te.preventDefault();
          const t = te.changedTouches[0];
          if (!t) return;
          activeTouchId = t.identifier;
          dragged = false;
          this.mouse.active = false;
          this.touch.aiming = false;
          measure();
          el.classList.add('pressed');
          callbacks.onPress();
        },
        { passive: false }
      )
    );

    unsubs.push(
      this.addListener(
        el,
        'touchmove',
        (e) => {
          if (el.dataset.editing === 'true') return;
          const te = e as TouchEvent;
          te.preventDefault();
          for (const t of Array.from(te.changedTouches)) {
            if (t.identifier === activeTouchId) {
              updateDrag(t.clientX, t.clientY);
            }
          }
        },
        { passive: false }
      )
    );

    const onTouchEnd = (e: Event) => {
      const te = e as TouchEvent;
      for (const t of Array.from(te.changedTouches)) {
        if (t.identifier === activeTouchId) {
          finish();
        }
      }
    };
    unsubs.push(this.addListener(el, 'touchend', onTouchEnd));
    unsubs.push(this.addListener(el, 'touchcancel', onTouchEnd));

    // Non-touch pointer fallback (desktop/emulator testing without double-firing on touch)
    unsubs.push(
      this.addListener(el, 'pointerdown', (e) => {
        const pe = e as PointerEvent;
        if (pe.pointerType === 'touch' || el.dataset.editing === 'true') return;
        pe.preventDefault();
        activePointerId = pe.pointerId;
        dragged = false;
        this.mouse.active = false;
        this.touch.aiming = false;
        el.setPointerCapture?.(pe.pointerId);
        measure();
        el.classList.add('pressed');
        callbacks.onPress();
      })
    );

    unsubs.push(
      this.addListener(el, 'pointermove', (e) => {
        const pe = e as PointerEvent;
        if (pe.pointerType === 'touch' || pe.pointerId !== activePointerId) return;
        if (el.dataset.editing === 'true') return;
        pe.preventDefault();
        updateDrag(pe.clientX, pe.clientY);
      })
    );

    const onPointerEnd = (e: Event) => {
      const pe = e as PointerEvent;
      if (pe.pointerType === 'touch' || pe.pointerId !== activePointerId) return;
      if (el.hasPointerCapture?.(pe.pointerId)) {
        el.releasePointerCapture(pe.pointerId);
      }
      finish();
    };
    unsubs.push(this.addListener(el, 'pointerup', onPointerEnd));
    unsubs.push(this.addListener(el, 'pointercancel', onPointerEnd));

    return () => {
      if (activeTouchId !== null || activePointerId !== null) finish();
      for (const fn of unsubs) fn();
    };
  }

  public destroy(): void {
    for (const fn of Array.from(this.cleanups)) fn();
    this.cleanups.clear();
    this.keyDownHandlers.length = 0;
    this.keyUpHandlers.length = 0;
    this.mouseDownHandlers.length = 0;
  }
}
