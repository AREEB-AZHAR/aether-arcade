# Aether Arcade — Unified Cross-Platform Game Platform

**One unified codebase. One reusable game engine (`AetherEngine`). Three handcrafted realms playable across Web, Windows, and Android.**

![Aether Arcade Home Screen](docs/screenshots/home-screen.png)

---

## Overview & How It Runs

**Aether Arcade** powers three action games from the [Master Game Design & 3D Technical Architecture Bible](docs/GAME_DESIGN_BIBLE.md) inside a multi-page launcher where each game runs on its own dedicated HTML page with a full-bleed gameplay loading screen, custom animated parallax backgrounds, sculpted UI buttons, illustrated heroes, a pixel-art enemy tileset, and platform-aware desktop + mobile controls.

### Shared Engine Architecture (`src/engine/` — `AetherEngine`)
- **`GameLoop.ts`** — Fixed `60Hz` physics simulation loop with **true `requestAnimationFrame` halting** while paused, inside modals, or when the tab is hidden (`visibilitychange`), plus **Chrono-Forge Bullet-Time** scaling and single-frame repainting for live settings changes.
- **`Camera.ts`** — Decoupled world-space camera with **Aim-Lead interpolation**, **720p virtual viewport scaling**, exponential spring-damper screen shake, and zero-allocation **frustum culling bounds (`getVisibleBounds`)** so off-screen worlds, enemies, projectiles, and particles never waste draw calls.
- **`InputManager.ts` & `Platform.ts`** — Startup desktop vs. mobile detection (`Capacitor.isNativePlatform()` + media pointer queries) plus landscape lock (`sensorLandscape` on Android + rotate-to-landscape guard on mobile browsers). Touch DOM and listeners are **only mounted on mobile** (or on-demand in the Touch Layout Editor).
- **`SettingsStore.ts`, `SettingsModal.ts` & `TouchLayoutEditor.ts`** — Persistent per-game **Keyboard Keybinds** (with dynamic in-game key legends), **Drag-and-Drop HUD, Map & Touch Controls Customizer** (reposition & resize the Minimap/Radar `70%–145%` on Desktop & Mobile plus every virtual stick and button on Mobile, with viewport-edge clamping, button opacity, and percentage-based persistence), and a one-click **Show/Hide Enemy Detection Range** toggle.
- **`Physics.ts`** — Reusable 2D platformer AABB solver (one-way brass grates, wall-cling, coyote time, jump buffering, phase-gates), circle-vs-rect & circle-vs-circle obstacle collision, and an epsilon-guarded **Slab-Method Ray-AABB Line-of-Sight raycaster** (staggered across ticks for active enemies only; distant off-screen enemies sleep via fast squared-distance culling).
- **`EnemyTileset.ts`** — Pixel-art sprite-sheet loader & animator (`public/assets/enemies-tileset.png`, `32×32` tiles, 10 enemy archetypes × 4 animation frames) with nearest-neighbor scaling (`imageSmoothingEnabled = false`), pre-baked offscreen **Hit-Flash** & **Frost-Chill** variants, and `whenReady()` loading synchronization.
- **`BackgroundRenderer.ts` & `SpriteRenderer.ts`** — Multi-layer parallax worlds (twilit astrolabe observatory, gothic cathedral clockwork gears, astral sky-islands, dusk forest valley), illustrated heroes (**Vaelen**, **Seraphina**, **Kaelen**), zero-blur translucent glow halos, and `0.4s` attack telegraph rings.
- **`ParticleSystem.ts`** — Pooled sparks, shockwave rings, and floating damage callouts.
- **Dedicated Multi-Page Game Loader (`src/pages/` & `src/ui/LoadingScreen.ts`)** — Each title runs on its own standalone page (`runeslinger.html`, `aether-clock.html`, `chrono-siege.html`) with a full-bleed gameplay image Loading Screen while preloading the enemy tileset.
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

### Included Games
| Runeslinger: Shattered Isles | Aether-Clock Citadel | Chrono-Siege: The Last Bastion |
| :---: | :---: | :---: |
| ![Runeslinger](docs/screenshots/game-runeslinger.png) | ![Aether-Clock Citadel](docs/screenshots/game-aether-clock.png) | ![Chrono-Siege](docs/screenshots/game-chrono-siege.png) |
| **Hero:** Vaelen *(Oathbound Arcanist)*<br/>3-slot modular spell forge (Core + Form + Catalyst), 25% Bullet-Time rune swapping, procedural sky-islands, Shrine Wardens & Arch-Runesmith boss. | **Hero:** Seraphina *(Chrono-Dragoon)*<br/>120-second time-loop Metroidvania across 5 interconnected castle wings with Flintlock Recoil-Jumps, Rapier Shell-Siphoning & 4 loop-persistent Elemental Seals. | **Hero:** Kaelen *(Valley Tether-Warden)*<br/>Single-bolt enchanted Tether-Crossbow with `1.25x` backstab yank slicing, shielded Bulwark Knights, Alchemical Barrels, Spike Traps & Outpost Blueprints. |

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
│   │   ├── enemies-tileset.png       # 128x320 pixel-art enemy sprite sheet (10x4 @ 32x32)
│   │   ├── enemies-tileset.json      # Sprite atlas metadata
│   │   ├── loading-runeslinger.png   # Full-bleed loading artwork for Runeslinger
│   │   ├── loading-aether-clock.png  # Full-bleed loading artwork for Aether-Clock Citadel
│   │   └── loading-chrono-siege.png  # Full-bleed loading artwork for Chrono-Siege
│   ├── icon.svg                      # App icon
│   └── manifest.webmanifest          # Web app manifest
├── scripts/
│   └── build-enemy-tileset.mjs       # Reproducible pixel-art tileset generator
├── src/
│   ├── engine/                       # Shared reusable AetherEngine
│   │   ├── types.ts                  # IGameInstance, GameMetadata & primitives
│   │   ├── GameLoop.ts               # Fixed 60Hz loop & Bullet-Time scaling
│   │   ├── Camera.ts                 # Aim-Lead, 720p virtual scaling & shake
│   │   ├── InputManager.ts           # Keyboard, Mouse, Gamepad & Touch sticks
│   │   ├── Platform.ts               # Startup Desktop vs. Mobile detection
│   │   ├── Physics.ts                # Platformer, obstacle & Line-of-Sight raycast utilities
│   │   ├── ParticleSystem.ts         # Sparks, shockwave rings & damage callouts
│   │   ├── EnemyTileset.ts           # Pixel-art enemy tileset loader & animator
│   │   ├── BackgroundRenderer.ts     # Animated Hub + 3 world parallax backdrops
│   │   └── SpriteRenderer.ts         # Illustrated heroes, tileset enemies & telegraphs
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
- **Draggable & Resizable Minimap / Radar Across All Three Games:**
  - Converted the **Island Radar** (*Runeslinger*), **Citadel Map** (*Aether-Clock Citadel*), and **Valley Radar** (*Chrono-Siege*) into draggable, resizable (`70%–145%`) HUD cards inside **Customize HUD** (`TouchLayoutEditor.ts` + `SettingsStore.ts`), accessible from both Settings (`⚙`) and the Pause menu (`✋ Move Map` / `✋ Move HUD & Buttons`).
  - Added viewport-edge clamping so neither the map nor touch buttons can clip off-screen, responsive default map placement below top-left vitals on mobile/compact landscape (zero overlap with thumb controls), clean map-only editing on desktop PCs, and percentage-based `localStorage` persistence with one-click **Reset Default**.
- **Landscape Mobile Layout, Customizable Touch HUD, Custom Keybinds, Range Toggle & Zero-Drop Lifecycle:**
  - Locked Android natively to `sensorLandscape` (`AndroidManifest.xml`), added safe-area insets for notched phones, redesigned mobile landscape HUD spacing, and added a portrait rotate guard for mobile browsers.
  - Built an interactive **Drag-and-Drop Touch Controls Customizer** (`TouchLayoutEditor.ts`) letting mobile players move, resize (`75%–145%`), adjust opacity, and save/reset every virtual stick and button per game.
  - Built a **Keyboard Keybind Customizer** (`SettingsModal.ts` + `SettingsStore.ts`) with dynamic live Controls Legends across all 3 games and a one-click **Show/Hide Enemy Detection Range** toggle.
  - Hardened lifecycle & frame pacing: true `requestAnimationFrame` halting while paused/in-modals/tab-hidden, `IntersectionObserver` pausing for off-screen menu cards, lazy platform-gated touch mounting, camera frustum culling for rendering, squared-distance sleep culling for distant enemies, staggered 15Hz Line-of-Sight raycasts, and `pagehide` teardown.
- **Multi-Page Game Architecture, Full-Bleed Loading Screens, Audio Removal & Zero-Lag Optimization:**
  - Removed all Web Audio synthesis (`AudioSynth.ts`) and audio buttons across the entire platform.
  - Split each title onto its own dedicated Vite MPA HTML page (`runeslinger.html`, `aether-clock.html`, `chrono-siege.html`) with isolated code-split bundles and direct `./index.html?view=menu` return navigation.
  - Added a full-bleed **Loading Screen** (`src/ui/LoadingScreen.ts`) displaying each game's gameplay image with Ken Burns zoom motion, progress bar, tip, and `enemyTileset.whenReady()` preloading.
  - Eliminated ability-use lag & frame hiccups by removing all per-draw-call `ctx.shadowBlur` passes, removing `backdrop-filter` blur over the live 60 FPS canvas, removing per-hit movement hit-stop freezes, and caching HUD DOM references & obstacle arrays.
- **Enemy AI, Line-of-Sight Combat, Obstacle Hitboxes & Platform Controls:**
  - Stripped all developer/engine copy from the Home & Menu screens so the in-game UI stays 100% player-facing.
  - Added startup platform detection (`src/engine/Platform.ts`) to hide mobile touch controls on desktop Web/Windows (showing only desktop control keys) while enabling touch controls on Android/mobile devices.
  - Added visible enemy detection range rings & aggro-gated combat across all 3 games.
  - Added solid physical hitboxes for forest tree trunks, explosive barrels, and swept bolt-vs-wall/tree collision in **Chrono-Siege: The Last Bastion**, and cleared the obstructing center entrance walls from the West Watch & East Mill outposts.
  - Added Slab-Method **Line-of-Sight detection**, ledge-aware player chasing, windup telegraphs, and animated **Halberd Cleave** & **Molten Furnace Slam** attacks for enemies in **Aether-Clock Citadel**.
- **Enemy Pixel-Art Tileset (`EnemyTileset.ts`):** Replaced all geometric monster shapes with a unified `32×32` animated pixel-art sprite sheet (`public/assets/enemies-tileset.png`) covering all 10 enemy archetypes across the three games and Menu card previews, complete with pre-baked white hit-flash and frost-chill variants.
- **Unified Cross-Platform Platform (`v1.0.0`):** Shared `AetherEngine`, sculpted Home Screen, flexible fixed-card Menu Grid (`312px × 438px`), unified Pause/Controls Game Shell, and native Web / Windows / Android targets.
