import {
  applyTouchLayoutToRoot,
  GAME_TOUCH_DEFS,
  isCompactLandscapeViewport,
  settingsStore,
  type GameId,
  type TouchControlPlacement,
} from '../storage/SettingsStore';

/**
 * Interactive Drag-and-Drop HUD & Touch Controls Customizer.
 * Lets players drag, reposition, and resize the Minimap/Radar (Desktop & Mobile)
 * plus every virtual thumbstick and touch button (Mobile / compact landscape) to their ideal screen spots.
 */
export function openTouchLayoutEditor(
  gameId: GameId,
  touchRoot: HTMLElement,
  hudRoot: HTMLElement,
  onClose: () => void
): () => void {
  const showTouchControls = isCompactLandscapeViewport();
  const defs = GAME_TOUCH_DEFS[gameId];
  const draft: Record<string, TouchControlPlacement> = {};
  for (const def of defs) {
    draft[def.id] = settingsStore.getTouchPlacement(gameId, def.id);
  }
  let draftOpacity = settingsStore.getTouchOpacity();

  // Only show touch controls on mobile / compact landscape so desktop PC screens stay uncluttered
  const prevForceShow = touchRoot.dataset.forceShow;
  if (showTouchControls) {
    touchRoot.dataset.forceShow = 'true';
    touchRoot.classList.add('editing-layout');
  }
  hudRoot.classList.add('editing-hud-layout');

  const controls: HTMLElement[] = [];
  for (const def of defs) {
    if (!showTouchControls && def.id !== 'minimap') continue;
    const el =
      touchRoot.querySelector<HTMLElement>(`[data-control-id="${def.id}"]`) ??
      hudRoot.querySelector<HTMLElement>(`[data-control-id="${def.id}"]`);
    if (el) controls.push(el);
  }

  let selectedId = 'minimap';
  const cleanups: Array<() => void> = [];

  const overlay = document.createElement('div');
  overlay.className = 'touch-editor-bar';
  overlay.innerHTML = `
    <div class="touch-editor-header">
      <strong>${showTouchControls ? 'Customize HUD &amp; Map Layout' : 'Customize Map Layout'}</strong>
      <span id="te-selected-label" style="color:#fde68a;font-size:11px;font-weight:700;">Drag map${showTouchControls ? ' or buttons' : ''} to move</span>
    </div>
    <div class="touch-editor-sliders">
      <label class="te-slider-row">
        <span>Size</span>
        <input id="te-scale" type="range" min="70" max="145" step="5" value="100" />
        <span id="te-scale-val">100%</span>
      </label>
      ${
        showTouchControls
          ? `
          <label class="te-slider-row">
            <span>Button Opacity</span>
            <input id="te-opacity" type="range" min="35" max="100" step="5" value="${Math.round(draftOpacity * 100)}" />
            <span id="te-opacity-val">${Math.round(draftOpacity * 100)}%</span>
          </label>
          `
          : ''
      }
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
  const opacityInput = overlay.querySelector<HTMLInputElement>('#te-opacity');
  const opacityValEl = overlay.querySelector<HTMLElement>('#te-opacity-val');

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
      if (id !== 'minimap') {
        el.style.opacity = String(draftOpacity);
      }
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
    if (opacityInput && opacityValEl) {
      const opPct = Math.round(draftOpacity * 100);
      opacityInput.value = String(opPct);
      opacityValEl.textContent = `${opPct}%`;
    }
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
      const rect = el.getBoundingClientRect();
      const marginX = Math.min(0.42, (rect.width * 0.5 + 8) / vw);
      const marginY = Math.min(0.42, (rect.height * 0.5 + 8) / vh);
      const cx = e.clientX - startOffsetX;
      const cy = e.clientY - startOffsetY;
      draft[id].xPct = Math.max(marginX, Math.min(1 - marginX, cx / vw));
      draft[id].yPct = Math.max(marginY, Math.min(1 - marginY, cy / vh));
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

  opacityInput?.addEventListener('input', () => {
    draftOpacity = Number(opacityInput.value) / 100;
    syncVisuals();
  });

  overlay.querySelector('#te-reset')?.addEventListener('click', () => {
    for (const def of defs) {
      draft[def.id] = settingsStore.getDefaultTouchPlacement(gameId, def.id);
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
      const customOnly: Record<string, TouchControlPlacement> = {};
      for (const def of defs) {
        const pl = draft[def.id];
        const base = settingsStore.getDefaultTouchPlacement(gameId, def.id);
        if (
          pl &&
          (Math.abs(pl.xPct - base.xPct) > 0.002 ||
            Math.abs(pl.yPct - base.yPct) > 0.002 ||
            Math.abs(pl.scale - base.scale) > 0.005)
        ) {
          customOnly[def.id] = { ...pl };
        }
      }
      if (Object.keys(customOnly).length > 0) {
        settingsStore.setTouchLayout(gameId, customOnly);
      } else {
        settingsStore.resetTouchLayout(gameId);
      }
      settingsStore.setTouchOpacity(draftOpacity);
    }
    for (const fn of cleanups) fn();
    touchRoot.classList.remove('editing-layout');
    hudRoot.classList.remove('editing-hud-layout');
    if (prevForceShow) touchRoot.dataset.forceShow = prevForceShow;
    else delete touchRoot.dataset.forceShow;
    applyTouchLayoutToRoot(touchRoot, gameId, hudRoot);
    overlay.remove();
    onClose();
  };

  overlay.querySelector('#te-save')?.addEventListener('click', () => finish(true));
  syncVisuals();

  return () => finish(false);
}
