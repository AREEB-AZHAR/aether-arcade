import {
  applyTouchLayoutToRoot,
  GAME_TOUCH_DEFS,
  settingsStore,
  type GameId,
  type TouchControlPlacement,
} from '../storage/SettingsStore';

/**
 * Interactive Drag-and-Drop Touch Controls Customizer.
 * Lets mobile players reposition any virtual stick or action button anywhere on screen,
 * resize individual controls (0.75x - 1.45x), tune opacity, and save per game.
 */
export function openTouchLayoutEditor(
  gameId: GameId,
  touchRoot: HTMLElement,
  onClose: () => void
): () => void {
  const defs = GAME_TOUCH_DEFS[gameId];
  const draft: Record<string, TouchControlPlacement> = {};
  for (const def of defs) {
    draft[def.id] = settingsStore.getTouchPlacement(gameId, def.id);
  }
  let draftOpacity = settingsStore.getTouchOpacity();
  let selectedId = defs[0]?.id ?? '';

  // Ensure touch controls exist & are visible even if previewing from desktop
  const prevForceShow = touchRoot.dataset.forceShow;
  touchRoot.dataset.forceShow = 'true';
  touchRoot.classList.add('editing-layout');

  const controls = Array.from(touchRoot.querySelectorAll<HTMLElement>('[data-control-id]'));
  const cleanups: Array<() => void> = [];

  const overlay = document.createElement('div');
  overlay.className = 'touch-editor-bar';
  overlay.innerHTML = `
    <div class="touch-editor-header">
      <strong>Customize Touch Layout</strong>
      <span id="te-selected-label" style="color:#fde68a;font-size:11px;font-weight:700;">Drag any button to move</span>
    </div>
    <div class="touch-editor-sliders">
      <label class="te-slider-row">
        <span>Size</span>
        <input id="te-scale" type="range" min="75" max="145" step="5" value="100" />
        <span id="te-scale-val">100%</span>
      </label>
      <label class="te-slider-row">
        <span>Opacity</span>
        <input id="te-opacity" type="range" min="35" max="100" step="5" value="${Math.round(draftOpacity * 100)}" />
        <span id="te-opacity-val">${Math.round(draftOpacity * 100)}%</span>
      </label>
    </div>
    <div class="touch-editor-actions">
      <button class="btn btn-glass btn-sm" id="te-reset">Reset Default</button>
      <button class="btn btn-primary btn-sm" id="te-save">Save &amp; Done</button>
    </div>
  `;
  document.body.appendChild(overlay);

  const selectedLabelEl = overlay.querySelector<HTMLElement>('#te-selected-label')!;
  const scaleInput = overlay.querySelector<HTMLInputElement>('#te-scale')!;
  const scaleValEl = overlay.querySelector<HTMLElement>('#te-scale-val')!;
  const opacityInput = overlay.querySelector<HTMLInputElement>('#te-opacity')!;
  const opacityValEl = overlay.querySelector<HTMLElement>('#te-opacity-val')!;

  const syncVisuals = () => {
    for (const el of controls) {
      const id = el.dataset.controlId!;
      const pl = draft[id];
      if (!pl) continue;
      el.style.left = `${(pl.xPct * 100).toFixed(2)}%`;
      el.style.top = `${(pl.yPct * 100).toFixed(2)}%`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      el.style.transform = `translate(-50%, -50%) scale(${pl.scale.toFixed(2)})`;
      el.style.opacity = String(draftOpacity);
      el.classList.toggle('te-selected', id === selectedId);
    }

    const activeDef = defs.find((d) => d.id === selectedId);
    const activePl = draft[selectedId];
    if (activeDef && activePl) {
      selectedLabelEl.textContent = `Selected: ${activeDef.label}`;
      const pct = Math.round(activePl.scale * 100);
      scaleInput.value = String(pct);
      scaleValEl.textContent = `${pct}%`;
    }
    const opPct = Math.round(draftOpacity * 100);
    opacityInput.value = String(opPct);
    opacityValEl.textContent = `${opPct}%`;
  };

  for (const el of controls) {
    el.dataset.editing = 'true';
    const id = el.dataset.controlId!;
    let dragging = false;
    let pointerId: number | null = null;
    let startOffsetX = 0;
    let startOffsetY = 0;

    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      selectedId = id;
      dragging = true;
      pointerId = e.pointerId;
      el.setPointerCapture(e.pointerId);
      const rect = el.getBoundingClientRect();
      startOffsetX = e.clientX - (rect.left + rect.width / 2);
      startOffsetY = e.clientY - (rect.top + rect.height / 2);
      syncVisuals();
    };

    const onMove = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== pointerId) return;
      e.preventDefault();
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const cx = e.clientX - startOffsetX;
      const cy = e.clientY - startOffsetY;
      draft[id].xPct = Math.max(0.05, Math.min(0.95, cx / vw));
      draft[id].yPct = Math.max(0.14, Math.min(0.92, cy / vh));
      syncVisuals();
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      dragging = false;
      pointerId = null;
      if (el.hasPointerCapture(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);

    cleanups.push(() => {
      delete el.dataset.editing;
      el.classList.remove('te-selected');
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    });
  }

  scaleInput.addEventListener('input', () => {
    if (!draft[selectedId]) return;
    draft[selectedId].scale = Number(scaleInput.value) / 100;
    syncVisuals();
  });

  opacityInput.addEventListener('input', () => {
    draftOpacity = Number(opacityInput.value) / 100;
    syncVisuals();
  });

  overlay.querySelector('#te-reset')?.addEventListener('click', () => {
    for (const def of defs) {
      draft[def.id] = { ...def.defaultPlacement };
    }
    draftOpacity = 0.86;
    settingsStore.resetTouchLayout(gameId);
    settingsStore.setTouchOpacity(draftOpacity);
    syncVisuals();
  });

  let closed = false;
  const finish = (save: boolean) => {
    if (closed) return;
    closed = true;
    if (save) {
      settingsStore.setTouchLayout(gameId, draft);
      settingsStore.setTouchOpacity(draftOpacity);
    }
    for (const fn of cleanups) fn();
    touchRoot.classList.remove('editing-layout');
    if (prevForceShow) touchRoot.dataset.forceShow = prevForceShow;
    else delete touchRoot.dataset.forceShow;
    applyTouchLayoutToRoot(touchRoot, gameId);
    overlay.remove();
    onClose();
  };

  overlay.querySelector('#te-save')?.addEventListener('click', () => finish(true));
  syncVisuals();

  return () => finish(false);
}
