# Aether Arcade — Unified Cross-Platform Game Platform

**One unified codebase. One reusable game engine (`AetherEngine`). Three handcrafted realms playable across Web, Windows, and Android.**

![Aether Arcade Home Screen](docs/screenshots/home-screen.png)

---

## Overview & How It Runs

**Aether Arcade** powers three action games from the [Master Game Design & 3D Technical Architecture Bible](docs/GAME_DESIGN_BIBLE.md) inside a multi-page launcher where each game runs on its own dedicated HTML page with a full-bleed gameplay loading screen, custom animated parallax backgrounds, sculpted UI buttons, illustrated heroes, a pixel-art enemy tileset, and platform-aware desktop + mobile controls.

### Shared Engine Architecture (`src/engine/` — `AetherEngine`)
- **`PerformanceProfile.ts`** — Adaptive mobile & desktop quality manager (`Auto` | `Performance` | `Balanced` | `High`) with hardware detection, a zero-allocation 90-frame rolling frame-time monitor that steps down cleanly if average frame time exceeds `22ms` (`< 45 FPS`), dynamic canvas DPR caps (`1.0x` on Performance, `1.25x` on mobile Balanced, `1.5x` on desktop Balanced, `<= 2.0x` on High), parallax layer budgets, particle scaling, and ~`10–20 Hz` minimap cadence intervals.
- **`GameLoop.ts`** — Fixed `60Hz` physics simulation loop with **true `requestAnimationFrame` halting** while paused, inside modals, or when the tab is hidden (`visibilitychange`), **Chrono-Forge Bullet-Time** scaling, single-frame repainting, and post-resume warmed frame-time reporting to `PerformanceProfile`.
- **`Camera.ts`** — Decoupled world-space camera with **Aim-Lead interpolation**, **720p virtual viewport scaling**, exponential spring-damper screen shake, and zero-allocation **frustum culling bounds (`getVisibleBounds`)** so off-screen worlds, enemies, projectiles, and particles never waste draw calls.
- **`InputManager.ts` & `Platform.ts`** — Startup desktop vs. mobile detection (`Capacitor.isNativePlatform()` + media pointer queries), landscape lock (`sensorLandscape` on Android + rotate-to-landscape guard on mobile browsers), and clean per-control unbinders supporting both **Analog Thumbstick** and classic 8-way **Tactile D-Pad** (`bindDirectionalPad` + `createMoveControlMarkup`) with smooth thumb-sliding. Touch controls stay **hidden on Intro, Pause, Settings, Victory, and Defeat modals** and appear strictly during active gameplay or Customize HUD.
- **`SettingsStore.ts`, `SettingsModal.ts` & `TouchLayoutEditor.ts`** — Persistent **Graphics Quality** selector (`Auto` | `Performance` | `Balanced` | `High`), live **Mobile Movement Controls** toggle (**Joystick ↔ D-Pad**), **Mobile Aim Assist** toggle, per-game **Keyboard Keybinds** (with dynamic in-game key legends), **Drag-and-Drop HUD, Map & Touch Controls Customizer** (reposition & resize the Minimap/Radar `70%–145%` plus every virtual stick, D-Pad, and button with viewport-edge clamping), and a one-click **Show/Hide Enemy Detection Range** toggle.
- **`CombatUtils.ts`** — Shared visibility-gated combat rules (`isEnemyEngageable` blocking off-screen and out-of-aggro sniping), magnetic mobile aim-assist & idle target auto-lock (`resolveAimAssist`), crisp zero-blur animated corner-bracket target reticle (`drawTargetLockReticle`), and 8-directional input snapping (`snap8Direction` with wider `50°` cardinal cones and `40°` diagonals).
- **`Physics.ts`** — Reusable 2D platformer AABB solver (one-way brass grates, wall-cling, coyote time, jump buffering, phase-gates), circle-vs-rect & circle-vs-circle obstacle collision, swept segment-vs-rect projectile checks, and an epsilon-guarded **Slab-Method Ray-AABB Line-of-Sight raycaster** (staggered across ticks for active enemies only; distant off-screen enemies sleep via fast squared-distance culling).
- **`WorldArt.ts`** — Strictly lazy per-game pixel-art world loader (`loadTheme(theme)` loads ONLY the active game's 4 PNGs — 3 seamless `320×180` parallax layers + 1 `256×64` tile atlas — and `unloadAll()` frees GPU VRAM on exit), with cached integer pre-scaled parallax canvases cropped strictly to the visible viewport, exact-bounds tiled walls (`drawTiledWall`), single-tile blits (`drawTile`), and `WeakMap`-cached offscreen `CanvasPattern` fills (`getPattern`).
- **`EnemyTileset.ts`** — Pixel-art sprite-sheet loader & animator (`public/assets/enemies-tileset.png`, `32×32` tiles, 10 enemy archetypes × 4 animation frames) with nearest-neighbor scaling (`imageSmoothingEnabled = false`), pre-baked offscreen **Hit-Flash** & **Frost-Chill** variants, and `whenReady()` loading synchronization.
- **`BackgroundRenderer.ts` & `SpriteRenderer.ts`** — Zero-per-frame-gradient scaling pixel-art parallax worlds, cached static vignettes & Hub sky layers (DPR capped to `1` and `30 FPS` throttled on mobile), illustrated heroes (**Vaelen**, **Seraphina**, **Kaelen**), zero-blur translucent glow halos, and crisp attack windup telegraphs.
- **`ParticleSystem.ts`** — Zero-GC fixed-capacity pre-allocated pools (`300` particles / `48` rings / `40` floating texts) with O(1) swap-pop removal, integer `fillRect` particles, frustum culling, and `PerformanceProfile`-scaled burst caps.
- **Opaque Hardware-Accelerated Rendering (`GameShell.ts` & `MainActivity.java`)** — Acquires an opaque `2d` canvas (`{ alpha: false }`), dynamically rescales canvas DPR on quality shifts, dirty-checks HUD DOM writes, throttles minimap/radar redraws to ~`10–20 Hz`, and locks `View.LAYER_TYPE_HARDWARE` on Android's Capacitor `WebView`.
- **Dedicated Multi-Page Game Loader (`src/pages/` & `src/ui/LoadingScreen.ts`)** — Each title runs on its own standalone page (`runeslinger.html`, `aether-clock.html`, `chrono-siege.html`) with a full-bleed gameplay image Loading Screen while lazily preloading `enemyTileset` + the active game's `worldArt` theme.
- **Flexible Fixed-Container Game Grid (`src/ui/MenuScreen.ts`)** — Every game card keeps a fixed container size (`312px × 438px`, clamped safely on narrow phones) while the column count scales automatically from 1 column on phones to 3+ columns on desktop/ultrawide screens.

---

## Enemy Pixel-Art Tileset (`public/assets/enemies-tileset.png`)

All 10 monster archetypes across the three games animate from a single `128×320` transparent RGBA sprite sheet (`32×32` per tile, 4 animation frames per row):

| Row | Key | Monster | Game |
| :---: | :--- | :--- | :--- |
| 0 | `swarmer` | Rift Swarmer | Runeslinger |
| 1 | `cinder_knight` | Cinder Knight | Runeslinger |
| 2 | `aegis_construct` | Aegis Construct | Runeslinger |
| 3 | `shrine_warden` | Shrine Warden | Runeslinger |
| 4 | `arch_runesmith` | Arch-Runesmith (Boss) | Runeslinger |
| 5 | `sentinel` | Clockwork Sentinel | Aether-Clock Citadel |
| 6 | `automaton` | Foundry Automaton | Aether-Clock Citadel |
| 7 | `raider` | Valley Raider | Chrono-Siege |
| 8 | `bulwark` | Iron Bulwark Knight | Chrono-Siege |
| 9 | `siege_golem` | Siege Golem (Boss) | Chrono-Siege |

<p align="center">
  <img src="docs/screenshots/enemies-tileset-sheet.png" alt="Aether Arcade Enemy Tileset Sheet" width="384" />
</p>

---

## Screenshots

### Flexible Fixed-Card Game Menu (Desktop 3-Column & Mobile 1-Column)
| Desktop (1280×800 — 3 Columns) | Mobile (390×844 — 1 Column) |
| :---: | :---: |
| ![Menu Grid Desktop](docs/screenshots/menu-grid-desktop.png) | ![Menu Grid Mobile](docs/screenshots/menu-grid-mobile.png) |

### Settings, Keybinds & Draggable HUD / Map Customizer
| Settings & Keyboard Keybinds | Drag-and-Drop Landscape HUD & Map Editor |
| :---: | :---: |
| ![Settings & Keybinds](docs/screenshots/settings-keybinds.png) | ![Landscape HUD & Map Editor](docs/screenshots/touch-editor-landscape.png) |

### Dedicated Game Loading Screen
![Game Loading Screen](docs/screenshots/loading-screen.png)

### Included Games (Desktop 1280×800)
| Runeslinger: Shattered Isles | Aether-Clock Citadel | Chrono-Siege: The Last Bastion |
| :---: | :---: | :---: |
| ![Runeslinger](docs/screenshots/game-runeslinger.png) | ![Aether-Clock Citadel](docs/screenshots/game-aether-clock.png) | ![Chrono-Siege](docs/screenshots/game-chrono-siege.png) |
| **Hero:** Vaelen *(Oathbound Arcanist)*<br/>3-slot modular spell forge (Core + Form + Catalyst), 25% Bullet-Time rune swapping, pixel-art astral sky-islands, light bridges, telegraphed Shrine Wardens & Arch-Runesmith boss. | **Hero:** Seraphina *(Chrono-Dragoon)*<br/>120-second time-loop Metroidvania across 5 gothic cathedral wings with full 8-directional Air-Dash/Phase-Shift, Flintlock Recoil-Jumps, dual-stick mobile aiming, Rapier Shell-Siphoning & 4 loop-persistent Seals. | **Hero:** Kaelen *(Valley Tether-Warden)*<br/>Highland fortress bastion with enchanted Tether-Crossbow, `1.25x` backstab yank slicing, active telegraphed Raider lunges & Bulwark shield-bash slams, Alchemical Barrels, Spike Traps & Outpost liberation. |

### Mobile Landscape Controls — Joystick vs. D-Pad & Performance Mode (844×390)
| Virtual Twin-Stick (Joystick Mode) | Classic 8-Way D-Pad (Performance Mode) |
| :---: | :---: |
| ![Aether-Clock Mobile Landscape Twin-Stick HUD](docs/screenshots/mobile-citadel-landscape.png) | ![Aether-Clock Mobile Landscape D-Pad HUD](docs/screenshots/mobile-citadel-dpad.png) |

---

## Project Architecture & File Structure

```text
aether-arcade/
├── index.html                        # Home & Game Menu Hub
├── runeslinger.html                  # Standalone page: Runeslinger
├── aether-clock.html                 # Standalone page: Aether-Clock Citadel
├── chrono-siege.html                 # Standalone page: Chrono-Siege
├── docs/
│   ├── GAME_DESIGN_BIBLE.md          # Complete design & 3D upgrade blueprint
│   └── screenshots/                  # Verified UI, loading, tileset & gameplay screenshots
├── public/
│   ├── assets/
│   │   ├── bg-runeslinger-{far,mid,near}.png  # 320x180 seamless astral parallax layers
│   │   ├── bg-citadel-{far,mid,near}.png      # 320x180 seamless gothic cathedral parallax layers
│   │   ├── bg-siege-{far,mid,near}.png        # 320x180 seamless dusk highland valley parallax layers
│   │   ├── tiles-runeslinger.png              # 256x64 (8x2 @ 32x32) sky-isle, bridge & obelisk atlas
│   │   ├── tiles-citadel.png                  # 256x64 (8x2 @ 32x32) cathedral wall, grate, torch & lava atlas
│   │   ├── tiles-siege.png                    # 256x64 (8x2 @ 32x32) bastion wall, road, tree & barrel atlas
│   │   ├── world-art.json                     # Manifest indexing all 12 world PNGs & 48 named tiles
│   │   ├── enemies-tileset.png                # 128x320 pixel-art enemy sprite sheet (10x4 @ 32x32)
│   │   ├── enemies-tileset.json               # Sprite atlas metadata
│   │   ├── loading-runeslinger.png            # Full-bleed loading artwork for Runeslinger
│   │   ├── loading-aether-clock.png           # Full-bleed loading artwork for Aether-Clock Citadel
│   │   └── loading-chrono-siege.png           # Full-bleed loading artwork for Chrono-Siege
│   ├── icon.svg                               # App icon
│   └── manifest.webmanifest                   # Web app manifest
├── scripts/
│   ├── build-enemy-tileset.mjs                # Reproducible pixel-art enemy tileset generator
│   └── build-world-art.mjs                    # Reproducible pixel-art parallax & tile atlas compiler
├── src/
│   ├── engine/                                # Shared reusable AetherEngine
│   │   ├── types.ts                           # IGameInstance, GameMetadata & GameContext primitives
│   │   ├── PerformanceProfile.ts              # Adaptive mobile/desktop quality tiers, DPR & frame monitor
│   │   ├── GameLoop.ts                        # Fixed 60Hz loop, Bullet-Time & frame-time telemetry
│   │   ├── Camera.ts                          # Aim-Lead, 720p virtual scaling & shake
│   │   ├── InputManager.ts                    # Keyboard, Mouse, Gamepad, Twin-Sticks & 8-way D-Pad
│   │   ├── Platform.ts                        # Startup Desktop vs. Mobile detection
│   │   ├── Physics.ts                         # Platformer, obstacle & Line-of-Sight raycast utilities
│   │   ├── CombatUtils.ts                     # Engagement range guard, mobile aim-assist, reticle & 8-way snap
│   │   ├── ParticleSystem.ts                  # Zero-GC pooled sparks, shockwaves & floating callouts
│   │   ├── WorldArt.ts                        # Lazy theme loader, cropped pre-scaled parallax & tile atlas
│   │   ├── EnemyTileset.ts                    # Pixel-art enemy tileset loader & animator
│   │   ├── BackgroundRenderer.ts              # Pre-baked Hub + 3 zero-gradient scaling parallax backdrops
│   │   └── SpriteRenderer.ts                  # Illustrated heroes, tileset enemies & telegraphs
│   ├── pages/                        # Standalone game page bootstraps
│   │   ├── bootGamePage.ts           # Shared loading-screen & GameShell bootstrapper
│   │   ├── runeslinger.ts
│   │   ├── aether-clock.ts
│   │   └── chrono-siege.ts
│   ├── games/
│   │   ├── registry.ts               # Pluggable game catalog
│   │   ├── runeslinger/              # Runeslinger: Shattered Isles
│   │   ├── aether-clock/             # Aether-Clock Citadel
│   │   └── chrono-siege/             # Chrono-Siege: The Last Bastion
│   ├── ui/
│   │   ├── HomeScreen.ts             # Hero landing screen
│   │   ├── MenuScreen.ts             # Flexible fixed-card game library grid
│   │   ├── LoadingScreen.ts          # Full-bleed gameplay image loading screen
│   │   ├── SettingsModal.ts          # Detection range toggle & per-game keybind editor
│   │   ├── TouchLayoutEditor.ts      # Drag-and-drop HUD, minimap & touch customizer
│   │   ├── CardArtwork.ts            # Visibility-gated live canvas card previews
│   │   ├── GameShell.ts              # Unified HUD, Pause, Settings & Rotate guard
│   │   └── styles.css                # Arcane-Clockwork UI & landscape mobile layout
│   ├── storage/
│   │   ├── SaveStore.ts              # LocalStorage stats & best runs
│   │   └── SettingsStore.ts          # Keybinds, touch button layouts & visual settings
│   └── main.ts                       # Hub router (Home <-> Menu)
├── src-tauri/                        # Windows Desktop native wrapper (Tauri v2)
├── android/                          # Android Mobile native project (Capacitor 7)
├── capacitor.config.ts               # Android Capacitor configuration
├── vite.config.ts                    # Vite bundler configuration
└── package.json
```

---

## Running Locally (Web, Windows & Android)

### Prerequisites
- **Web:** [Node.js 20+](https://nodejs.org/) & `npm`
- **Windows Desktop (`.exe` / `.msi`):** [Rust & Cargo](https://rustup.rs/) + Visual Studio C++ Build Tools (WebView2 is included on Windows 10/11)
- **Android Mobile (`.apk` / `.aab`):** [Android Studio](https://developer.android.com/studio) with Android SDK 34+ & JDK 17+

### 1. Install Dependencies
```bash
npm install
```

### 2. Run on Web
```bash
# Start live development server at http://localhost:5173
npm run dev

# Type-check and build production bundle into dist/
npm run build

# Preview production build locally
npm run preview

# Regenerate the pixel-art enemy tileset (if editing scripts/build-enemy-tileset.mjs)
npm run build:tileset

# Regenerate the 9 pixel-art parallax layers & 3 world tile atlases (if editing scripts/build-world-art.mjs)
npm run build:world-art
```

### 3. Run / Build on Windows Desktop (Tauri v2)
```bash
# Launch native Windows app window with hot reload
npm run windows:dev

# Package standalone Windows .exe / .msi installer
npm run windows:build
```

### 4. Run / Build on Android Mobile (Capacitor)
```bash
# Build web bundle and sync latest assets & tileset into android/
npm run android:sync

# Compile an installable Android debug APK (requires JDK 17/21 + Android SDK)
npm run android:apk

# Or open the Android project in Android Studio to run on emulator/device or build release AAB
npm run android:open
```

The compiled debug APK outputs to `android/app/build/outputs/apk/debug/app-debug.apk` (hardware-accelerated with immersive fullscreen mode). Transfer it to your Android device and tap to install, or run `adb install -r android/app/build/outputs/apk/debug/app-debug.apk` over USB.

---

## Adding a New Game to the Platform

1. Create a folder `src/games/<your-game>/` implementing `IGameInstance` and exporting a `GameMetadata` descriptor.
2. Reuse `GameLoop`, `Camera`, `InputManager`, `Physics`, `ParticleSystem`, and `EnemyTileset` from `src/engine/`.
3. Register your entry in `src/games/registry.ts` — it immediately appears in the Home screen and flexible Menu Grid across Web, Windows, and Android.

---

## Recent Updates
- **Low-to-Mid Mobile Performance Optimization, Gameplay-Only Mobile Controls & Live Joystick ↔ D-Pad Toggle:**
  - **Adaptive Performance Profile (`src/engine/PerformanceProfile.ts`):** Added **Graphics Quality** settings (`Auto` | `Performance` | `Balanced` | `High`) with hardware detection on budget Android devices, dynamic canvas DPR caps (`1.0x` Performance / `1.25x` mobile Balanced / `<= 2.0x` High), an opaque `{ alpha: false }` canvas context in `GameShell.ts`, and a zero-allocation 90-frame rolling frame-time monitor in `GameLoop.ts` that smoothly steps down if average frame time exceeds `22ms` (`< 45 FPS`).
  - **Lazy Per-Game Asset Loading & Zero-GC Rendering (`WorldArt.ts`, `BackgroundRenderer.ts`, `ParticleSystem.ts`):** Switched `WorldArt` to strictly lazy `loadTheme(theme)` loading ONLY the active game's 4 PNGs (+ `unloadAll()` on `pagehide`), baked integer pre-scaled parallax layers cropped strictly to the visible viewport, eliminated per-frame `CanvasGradient` calls, refactored `ParticleSystem` into pre-allocated O(1) swap-pop pools with integer `fillRect` rendering, dirty-checked HUD DOM updates, throttled minimap/radar repaints to ~`10–20 Hz`, and enabled native `View.LAYER_TYPE_HARDWARE` in `MainActivity.java`.
  - **Gameplay-Only Mobile Controls Visibility (`GameShell.ts`, `types.ts`, `styles.css`):** Mobile touch controls now stay completely hidden on Intro, Pause, Settings, Victory, and Defeat modals, appearing exclusively during active gameplay (`setTouchControlsVisible(true)`) or inside **Customize HUD**.
  - **Live Joystick ↔ D-Pad Movement Selector (`InputManager.ts`, `SettingsModal.ts`, `SettingsStore.ts`):** Added a **Mobile Movement Controls** selector (`Joystick` | `D-Pad`) in Settings that live-swaps the left movement control across all three games between an analog virtual thumbstick and a responsive 8-way thumb-sliding Arcane-Clockwork D-Pad (fully compatible with **Customize HUD** drag/resize and Aether-Clock's 8-way upward Air-Dash & grate drops).
- **Handcrafted Pixel-Art Parallax Worlds, Tile Atlases, Stronger Combat, Anti-Sniping, Mobile Aim-Assist & 8-Way Dash:**
  - **Pixel-Art World Scenery & Scaling Parallax (`scripts/build-world-art.mjs`, `src/engine/WorldArt.ts`):** Compiled 9 seamless `320×180` parallax backgrounds (`bg-{runeslinger,citadel,siege}-{far,mid,near}.png`) and 3 `256×64` (`8×2` @ `32×32`) tile atlases (`tiles-{citadel,siege,runeslinger}.png`) indexed in `public/assets/world-art.json`. Upgraded all three realms to render crisp nearest-neighbor integer-scaled parallax, beveled tiled walls (`drawTiledWall`), cached `CanvasPattern` floors (`getPattern`), animated torches/braziers/molten lava, gothic pilaster arch bays, highland bastion cliffs, and elemental pixel obelisks.
  - **Shared Combat & Aim-Assist Engine (`src/engine/CombatUtils.ts`):** Added `isEnemyEngageable()` + max projectile/bolt range clamps (`440px`–`460px`) across all three games to block off-screen and out-of-aggro sniping (deflecting with `"OUT OF RANGE"` ward sparks), `resolveAimAssist()` for mobile `±22°` magnetic stick aiming and idle auto-lock with animated corner-bracket `drawTargetLockReticle()`, and `snap8Direction()` (`50°` cardinal / `40°` diagonal cones).
  - **Aether-Clock Citadel 8-Way Air-Dash & Mobile Dual-Stick Overhaul:** Upgraded `triggerDashOrPhase()` to full 8-directional dashing (including straight UP and upward diagonals on both keyboard and left joystick with smooth post-dash momentum damping), added swept bullet-vs-wall collision to stop phase-gate tunneling, upgraded mobile touch controls to an ergonomic non-overlapping twin-stick layout (`8-Way Move Stick` + golden `Aim & Musket Stick` + `JUMP`/`DASH`/`RAPIER` + `CITADEL MAP`), and strengthened Clockwork Sentinel (`30` cleave / `22` contact) and Foundry Automaton (`36` slam / `26` orbs + 2-orb low-HP volley) combat.
  - **Stronger Enemy Combat in Chrono-Siege & Runeslinger:** Added full `CHASE -> WINDUP (0.38s) -> STRIKE -> COOLDOWN` telegraphed melee combat to Chrono-Siege Valley Raiders (`24` blade-lunge slash) and Iron Bulwark Knights (`30` shield-bash slam), boosted Siege Golem volleys (`26` boulders, `34` slam), and increased Runeslinger threat across basic enemies (`20`–`22`), telegraphed Shrine Wardens (`24`–`28`), and the Arch-Runesmith boss (`26`–`30`) while tightening player post-hit invulnerability.
  - **Settings & Mobile HUD Refinements:** Added a persistent **Mobile Aim Assist** toggle (`SettingsStore.ts` + `SettingsModal.ts`, default ON), repositioned Runeslinger's mobile `DASH` button cleanly above the Wand Dock, and refined the compact landscape **Customize HUD** toolbar so all controls stay overlap-free on `844×390` and `667×375`.
- **Draggable & Resizable Minimap / Radar Across All Three Games:**
  - Converted the **Island Radar** (*Runeslinger*), **Citadel Map** (*Aether-Clock Citadel*), and **Valley Radar** (*Chrono-Siege*) into draggable, resizable (`70%–145%`) HUD cards inside **Customize HUD** (`TouchLayoutEditor.ts` + `SettingsStore.ts`), accessible from both Settings (`⚙`) and the Pause menu (`✋ Move Map` / `✋ Move HUD & Buttons`).
  - Added viewport-edge clamping so neither the map nor touch buttons can clip off-screen, responsive default map placement below top-left vitals on mobile/compact landscape (zero overlap with thumb controls), clean map-only editing on desktop PCs, and percentage-based `localStorage` persistence with one-click **Reset Default**.
- **Landscape Mobile Layout, Customizable Touch HUD, Custom Keybinds, Range Toggle & Zero-Drop Lifecycle:**
  - Locked Android natively to `sensorLandscape` (`AndroidManifest.xml`), added safe-area insets for notched phones, redesigned mobile landscape HUD spacing, and added a portrait rotate guard for mobile browsers.
  - Built an interactive **Drag-and-Drop Touch Controls Customizer** (`TouchLayoutEditor.ts`) letting mobile players move, resize (`75%–145%`), adjust opacity, and save/reset every virtual stick and button per game.
  - Built a **Keyboard Keybind Customizer** (`SettingsModal.ts` + `SettingsStore.ts`) with dynamic live Controls Legends across all 3 games and a one-click **Show/Hide Enemy Detection Range** toggle.
  - Hardened lifecycle & frame pacing: true `requestAnimationFrame` halting while paused/in-modals/tab-hidden, `IntersectionObserver` pausing for off-screen menu cards, lazy platform-gated touch mounting, camera frustum culling for rendering, squared-distance sleep culling for distant enemies, staggered 15Hz Line-of-Sight raycasts, and `pagehide` teardown.
- **Multi-Page Game Architecture, Full-Bleed Loading Screens & Zero-Lag Optimization:**
  - Split each title onto its own dedicated Vite MPA HTML page (`runeslinger.html`, `aether-clock.html`, `chrono-siege.html`) with isolated code-split bundles and direct `./index.html?view=menu` return navigation.
  - Added a full-bleed **Loading Screen** (`src/ui/LoadingScreen.ts`) displaying each game's gameplay image with Ken Burns zoom motion, progress bar, tip, and `enemyTileset.whenReady()` + `worldArt.whenReady()` preloading.
  - Eliminated ability-use lag & frame hiccups by removing all per-draw-call `ctx.shadowBlur` passes, removing `backdrop-filter` blur over the live 60 FPS canvas, removing per-hit movement hit-stop freezes, and caching HUD DOM references & obstacle arrays.
- **Enemy AI, Line-of-Sight Combat, Obstacle Hitboxes & Platform Controls:**
  - Stripped all developer/engine copy from the Home & Menu screens so the in-game UI stays 100% player-facing.
  - Added startup platform detection (`src/engine/Platform.ts`) to hide mobile touch controls on desktop Web/Windows (showing only desktop control keys) while enabling touch controls on Android/mobile devices.
  - Added visible enemy detection range rings & aggro-gated combat across all 3 games.
  - Added solid physical hitboxes for forest tree trunks, explosive barrels, and swept bolt-vs-wall/tree collision in **Chrono-Siege: The Last Bastion**, and cleared the obstructing center entrance walls from the West Watch & East Mill outposts.
  - Added Slab-Method **Line-of-Sight detection**, ledge-aware player chasing, windup telegraphs, and animated **Halberd Cleave** & **Molten Furnace Slam** attacks for enemies in **Aether-Clock Citadel**.
- **Enemy Pixel-Art Tileset (`EnemyTileset.ts`):** Replaced all geometric monster shapes with a unified `32×32` animated pixel-art sprite sheet (`public/assets/enemies-tileset.png`) covering all 10 enemy archetypes across the three games and Menu card previews, complete with pre-baked white hit-flash and frost-chill variants.
- **Unified Cross-Platform Platform (`v1.0.0`):** Shared `AetherEngine`, sculpted Home Screen, flexible fixed-card Menu Grid (`312px × 438px`), unified Pause/Controls Game Shell, and native Web / Windows / Android targets.
