# Aether Arcade — Unified Cross-Platform Game Platform

**One unified codebase. One reusable game engine (`AetherEngine`). Three handcrafted realms playable across Web, Windows, and Android.**

![Aether Arcade Home Screen](docs/screenshots/home-screen.png)

---

## Overview & Highlights

**Aether Arcade** brings together three original action games from the [Master Game Design & 3D Technical Architecture Bible](docs/GAME_DESIGN_BIBLE.md) inside a presentable, studio-grade launcher with custom animated backgrounds, sculpted UI buttons, illustrated procedural characters, synthesized Web Audio SFX, and responsive controls for desktop & touch screens.

### Key Architectural Features
- **Reusable Core Engine (`src/engine/` — `AetherEngine`):**
  - `GameLoop.ts` — Fixed `60Hz` physics simulation loop with spiral-of-death clamping, **Hit-Stop freeze frames** (`28–40ms`), and **Chrono-Forge Bullet-Time** scaling.
  - `Camera.ts` — Decoupled world-space camera with **Aim-Lead interpolation**, **720p virtual viewport scaling** (consistent tactical field-of-view across mobile phones and 4K monitors), and **exponential spring-damper screen shake**.
  - `InputManager.ts` — Unified Keyboard, Mouse, Gamepad API, and auto-activating **Dual Virtual Thumbsticks + Arc Action Buttons** for Android/touch devices.
  - `Physics.ts` — Reusable AABB platformer solver (one-way brass grates, wall-cling, coyote time, jump buffering, phase-gates), circle-vs-rect wall sliding, obstacle deflection, and line-segment raycast intersections.
  - `BackgroundRenderer.ts` & `SpriteRenderer.ts` — Custom procedural parallax worlds (twilit astrolabe observatory, gothic cathedral clockwork gears, astral sky-islands, dusk forest valley) and animated characters with capes, weapons, shields, drop shadows, and telegraphed attack warning rings.
  - `ParticleSystem.ts` & `AudioSynth.ts` — Pooled bursts, shockwave rings, floating damage numbers, and zero-dependency Web Audio sound synthesis.
- **Flexible Fixed-Container Game Grid (`src/ui/MenuScreen.ts`):**
  - Every game card maintains a **fixed container dimension (`312px × 438px`)** clamped safely on narrow phones, while the **column count adapts automatically** via `grid-template-columns: repeat(auto-fill, min(312px, calc(100vw - 32px)))` — scaling cleanly from **1 column (mobile)** → **2 columns (tablet)** → **3 columns (desktop)** → **4+ columns (ultrawide)**.
- **Drop-In Game Registry (`src/games/registry.ts`):**
  - Implement `IGameInstance` and add an entry to `GAME_REGISTRY` to publish a new game automatically across Web, Windows, and Android.

---

## Screenshots

### Flexible Fixed-Card Game Menu (Desktop 3-Column & Mobile 1-Column)
| Desktop (1280×800 — 3 Columns) | Mobile (390×844 — 1 Column) |
| :---: | :---: |
| ![Menu Grid Desktop](docs/screenshots/menu-grid-desktop.png) | ![Menu Grid Mobile](docs/screenshots/menu-grid-mobile.png) |

### Included Games
| Runeslinger: Shattered Isles | Aether-Clock Citadel | Chrono-Siege: The Last Bastion |
| :---: | :---: | :---: |
| ![Runeslinger](docs/screenshots/game-runeslinger.png) | ![Aether-Clock Citadel](docs/screenshots/game-aether-clock.png) | ![Chrono-Siege](docs/screenshots/game-chrono-siege.png) |
| **Hero:** Vaelen *(Oathbound Arcanist)*<br/>3-slot modular spell forge (Core + Form + Catalyst), 25% Bullet-Time rune swapping, procedural sky-islands, Shrine Wardens & Arch-Runesmith boss. | **Hero:** Seraphina *(Chrono-Dragoon)*<br/>120-second time-loop Metroidvania across 5 interconnected castle wings with Flintlock Recoil-Jumps, Rapier Shell-Siphoning & 4 loop-persistent Elemental Seals. | **Hero:** Kaelen *(Valley Tether-Warden)*<br/>Single-bolt enchanted Tether-Crossbow with `1.25x` backstab yank slicing, shielded Bulwark Knights, Alchemical Barrels, Spike Traps & Outpost Blueprints. |

---

## Project Architecture & File Structure

```text
aether-arcade/
├── docs/
│   ├── GAME_DESIGN_BIBLE.md          # Complete design & 3D upgrade blueprint
│   └── screenshots/                  # Verified live screenshots
├── src/
│   ├── engine/                       # Shared reusable AetherEngine
│   │   ├── types.ts                  # IGameInstance, GameMetadata & primitives
│   │   ├── GameLoop.ts               # Fixed 60Hz loop, Hit-Stop & Bullet-Time
│   │   ├── Camera.ts                 # Aim-Lead, 720p virtual scaling & shake
│   │   ├── InputManager.ts           # Keyboard, Mouse, Gamepad & Touch sticks
│   │   ├── Physics.ts                # Platformer & top-down collision utilities
│   │   ├── ParticleSystem.ts         # Sparks, shockwave rings & damage callouts
│   │   ├── AudioSynth.ts             # Procedural Web Audio synthesizer
│   │   ├── BackgroundRenderer.ts     # Animated Hub + 3 world parallax backdrops
│   │   └── SpriteRenderer.ts         # Illustrated heroes, mobs & attack telegraphs
│   ├── games/
│   │   ├── registry.ts               # Pluggable game catalog
│   │   ├── runeslinger/              # Runeslinger: Shattered Isles
│   │   ├── aether-clock/             # Aether-Clock Citadel
│   │   └── chrono-siege/             # Chrono-Siege: The Last Bastion
│   ├── ui/
│   │   ├── HomeScreen.ts             # Hero landing screen
│   │   ├── MenuScreen.ts             # Flexible fixed-card game library grid
│   │   ├── CardArtwork.ts            # Live animated canvas card previews
│   │   ├── GameShell.ts              # Unified HUD, Pause, Audio & Exit shell
│   │   └── styles.css                # Arcane-Clockwork UI & responsive layout
│   ├── storage/
│   │   └── SaveStore.ts              # LocalStorage stats, best runs & mute state
│   └── main.ts                       # SPA screen router
├── src-tauri/                        # Windows Desktop native target (Tauri v2)
├── android/                          # Android Mobile native target (Capacitor 7)
├── .github/workflows/ci.yml          # Automated build + GitHub Pages deployment
├── capacitor.config.ts               # Android Capacitor configuration
├── vite.config.ts                    # Vite bundler configuration
└── package.json
```

---

## Getting Started (Local Setup & Multi-Platform Builds)

### Prerequisites
- **All Platforms (Web):** [Node.js 20+](https://nodejs.org/) & `npm`
- **Windows Desktop (`.exe` / `.msi`):** [Rust & Cargo](https://rustup.rs/) + Visual Studio C++ Build Tools (WebView2 is built into Windows 10/11)
- **Android Mobile (`.apk` / `.aab`):** [Android Studio](https://developer.android.com/studio) with Android SDK 34+ & JDK 17+

### 1. Clone & Install
```bash
git clone https://github.com/AREEB-AZHAR/aether-arcade.git
cd aether-arcade
npm install
```

### 2. Run on Web (Dev Server & Production Build)
```bash
# Start hot-reloading development server at http://localhost:5173
npm run dev

# Type-check and build optimized production bundle into dist/
npm run build

# Preview production build locally
npm run preview
```

### 3. Run / Package for Windows Desktop (Tauri v2)
```bash
# Run native Windows desktop window with hot reload
npm run windows:dev

# Compile standalone Windows .exe / .msi installer
npm run windows:build
```

### 4. Run / Package for Android Mobile (Capacitor)
```bash
# Build latest web bundle and sync assets into android/
npm run android:sync

# Open the native Android project in Android Studio to run or build APK/AAB
npm run android:open
```

---

## Adding a New Game to the Platform

1. Create a new folder `src/games/<your-game>/` implementing `IGameInstance` and exporting a `GameMetadata` object.
2. Reuse `GameLoop`, `Camera`, `InputManager`, `ParticleSystem`, `Physics`, `AudioSynth`, and custom renderers from `src/engine/`.
3. Register your game in `src/games/registry.ts` — it immediately appears in the Home screen and flexible Menu Grid across Web, Windows, and Android.

---

## Recent Updates
- **v1.0.0 — Unified Cross-Platform Launch:**
  - Built reusable `AetherEngine` core (60Hz fixed physics, hit-stop, bullet-time, aim-lead 720p virtual camera, pooled particles, Web Audio synth, procedural backgrounds & animated characters).
  - Created sculpted Home Screen, flexible fixed-card (`312px × 438px`) Menu Screen with live canvas card previews, and unified Pause/Controls Game Shell.
  - Migrated & polished **Runeslinger: Shattered Isles**, **Aether-Clock Citadel**, and **Chrono-Siege: The Last Bastion**.
  - Configured native packaging for **Web (Vite + PWA + GitHub Pages CI)**, **Windows (Tauri v2)**, and **Android (Capacitor 7)**.
