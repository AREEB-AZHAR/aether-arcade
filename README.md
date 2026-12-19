# Aether Arcade — Unified Cross-Platform Game Platform

**One unified codebase. One reusable game engine (`AetherEngine`). Three handcrafted realms playable across Web, Windows, and Android — with live global speedrun leaderboards powered by Firebase.**

**Play Live on Firebase Hosting:** **[https://aether-arcade-realms.web.app](https://aether-arcade-realms.web.app)** · **Current Release:** `v1.6.3`

![Aether Arcade Minimalist Home Screen](docs/screenshots/home-screen.png)

---

## Overview & How It Runs

**Aether Arcade** (`v1.6.3`) powers three action games from the [Master Game Design & 3D Technical Architecture Bible](docs/GAME_DESIGN_BIBLE.md) inside a multi-page launcher hosted live at **[https://aether-arcade-realms.web.app](https://aether-arcade-realms.web.app)**. Each realm runs on its own dedicated HTML page with a full-bleed gameplay loading screen, compact horizontal Realm Selection cards with short objectives, pre-baked zero-thrash static world chunk caching & single-pass pixel-art parallax, animated pixel-art hero & enemy tilesets, wall-clock accurate stage timers, 60Hz/90Hz/120Hz interpolated camera & hero rendering, instant 1-tap auto-target mobile `SHOOT` controls, visceral combat juice, sculpted UI controls, platform-aware desktop + mobile inputs, a two-phase slow-motion Victory & FLIP rank-up celebration, and real-time Cloud Firestore leaderboards shared across Web and Android.

### Compact Horizontal Realm Selection Cards (`v1.6.3`)
- **Single-Row Horizontal Card Strip (`MenuScreen.ts`, `styles.css`)** — Redesigned the Realm Selection grid into small, side-by-side horizontal cards that fit all three games above the fold on both `1280×720` desktop and `844×390` mobile landscape with zero vertical scrolling.
- **Short Objectives & Zero Tag Clutter (`RuneslingerGame.ts`, `AetherClockGame.ts`, `ChronoSiegeGame.ts`)** — Removed all feature-tag chips (e.g., *3-Slot Spell Forge*, *Bullet-Time Swap*, *Instant 8-Way Dash*) and replaced long paragraphs with crisp 1-line objectives (`versionCode 6` / `versionName "1.6.3"`).

### Zero-Thrash Mobile 60 FPS Fix & Instant Auto-Target `SHOOT` Button (`v1.6.2`)
- **Static Chunk Cache LRU Thrashing Eliminated (`StaticChunkCache.ts`, `ChronoSiegeGame.ts`, `AetherClockGame.ts`)** — Raised `maxChunks` from `8` → `24` with a dynamic `effectiveMax = Math.max(maxChunks, visibleCount + 6)` safety floor, canvas recycling pool, tight `padding = 0` bounds, and `worldBounds` culling so off-map chunks allocate 0 bytes and mobile landscape viewports stop re-baking chunks every frame.
- **Zero Per-Tile `DOMMatrix` Allocations (`Camera.ts`, `WorldArt.ts`, `RuneslingerGame.ts`)** — Replaced all `ctx.getTransform()` calls inside hot render loops with scalar transform fields (`lastTotalScale`, `lastTx`, `lastTy`), cutting JS heap churn and dropping frame work times to **`0.5–1.1ms`** across all 3 games (**4.5×–8× faster** in Chrono-Siege & Aether-Clock!).
- **Slashed Mobile Alpha-Circle Overdraw (`SpriteRenderer.ts`, `ChronoSiegeGame.ts`)** — Skips giant semi-transparent interior circle fills on `drawDetectionRange()` and Outpost Liberation Rings on `low` tier (preserving crisp rings & cardinal ticks) and removes per-frame compass text labels on mobile `low` tier.
- **Brawl-Style 1-Tap/Hold `SHOOT` Button (`CombatUtils.ts`, `InputManager.ts`, `styles.css`, all 3 games)** — Replaced the awkward right aim stick with a big, responsive **`SHOOT`** button (`78×78`) that **fires immediately on touch-down at the nearest visible enemy** (`findNearestTarget`), repeats cleanly while held, recalls a pinned bolt on tap in Chrono-Siege, and still supports optional thumb-drag (`> 22px`) manual aim override for rocket-jumps or flanking shields (`versionCode 5` / `versionName "1.6.2"`).

### Shimmer-Free Floor Textures & Zero-Overlap Chunk Blitting (`v1.6.1`)
- **Device-Pixel Camera Snapping (`Camera.ts`)** — Snaps the world-to-device-pixel translation to exact whole physical pixels (`Math.round`), eliminating subpixel floor brick/cobblestone crawling during smooth movement.
- **Mip-Filtered Chunk Baking & Shared Integer-Edge Blitting (`StaticChunkCache.ts`, `WorldArt.ts`, `RuneslingerGame.ts`)** — Downscaled (`< 1×`) static chunks and Runeslinger island sprites now bake with mip-filtered smoothing, blit onto shared integer device-pixel edges (`dx0..dx1`) with **0px gaps and 0px overlaps**, and apply hardware bilinear filtering at fractional device ratios while keeping foreground sprites razor-sharp.
- **Seamless Fortress Walls (`ChronoSiegeGame.ts`)** — Renders fortress wall borders using full wall bounds clipped cleanly by chunk canvases so walls never show mid-wall seam lines across `512px` boundaries (`versionCode 4` / `versionName "1.6.1"`).

### Ultra-Lean 60 FPS Android Engine, Static Chunk Caching & Wall-Clock Timer Fix (`v1.6.0`)
- **Android WebView Double-FBO Elimination (`MainActivity.java`)** — Switched Capacitor's `WebView` to `View.LAYER_TYPE_NONE` (while keeping `android:hardwareAccelerated="true"` in `AndroidManifest.xml`), eliminating the redundant full-screen offscreen FBO texture copy that caused severe GPU bandwidth stalls on budget/mid Android devices.
- **Wall-Clock Decoupled Stage Timers & Anti-Spiral Loop (`GameLoop.ts`)** — Added `onWallTick(wallDt)` so stage countdowns (`Aether-Clock` 120s timer) and speedrun clocks always tick at exact `1.00×` real-world speed regardless of frame rate, paired with an adaptive physics substep cap (`<= 2` normally, `1` when rolling frame time exceeds `35ms`) to prevent the physics spiral of death.
- **Bounded LRU Static World Chunk & Island Caching (`StaticChunkCache.ts`, all 3 games)** — Pre-bakes static citadel rooms/walls/pilasters/signposts, siege meadows/cobblestone roads/clipped flagstone courtyards/fortress walls, and Runeslinger's 8 floating islands into compact offscreen chunk/island bitmaps (`256×256` on mobile `low` tier, `~2 MB` VRAM cap), eliminating per-frame `CanvasPattern` churn, `ctx.clip()`, and `measureText()` calls so static terrain renders in 2–4 `drawImage()` blits.
- **Mobile-First `Performance` Default, `0.75×` Pixel-Art DPR & Single-Layer Parallax (`PerformanceProfile.ts`, `WorldArt.ts`)** — Defaults all mobile devices in `Auto` mode to `Performance` (`low`) with `0.75×` DPR + CSS `image-rendering: pixelated` + `transform: translateZ(0)` (cutting GPU fill-rate by up to 64%), blits directly from `320×180` parallax images (removing `6.3 MB` of offscreen parallax canvases) with 1 opaque far layer on `low` tier, and tightens auto-step-down to 24 frames.
- **Zero-Blur Mobile CSS & Throttled Enemy/Aim CPU Loops (`styles.css`, `InputManager.ts`, all 3 games)** — Strips blurred `box-shadow`, `backdrop-filter`, `filter`, and animated `conic-gradient` cooldown mutations over the live mobile `<canvas>`, staggers enemy separation & mobile auto-aim scans to `20 Hz`, adds an `O(1)` walkable island fast-path in Runeslinger, skips stationary minimap redraws, and adds a toggleable **Show FPS Counter** readout in **Settings** (`#shell-fps-badge`, `versionCode 3` / `versionName "1.6.0"`).

### Smoothness, Pixel-Art Heroes, Combat Juice & Android Game Mode (`v1.5.0`)
- **60Hz / 90Hz / 120Hz Render Interpolation (`GameLoop.ts`, `Camera.ts`)** — Fixed `60Hz` physics simulation emits normalized `renderAlpha` to smooth camera tracking (`prevX/prevY` -> `getRenderX/Y(renderAlpha)`) and hero/projectile positions across all three games, eliminating double-frame judder on high-refresh displays.
- **Animated Pixel-Art Heroes (`HeroTileset.ts`, `public/assets/heroes-tileset.png`, `SpriteRenderer.ts`)** — Handcrafted `192×96` 6-frame `32×32` sprite sheet for **Vaelen**, **Seraphina**, and **Kaelen** (`idle_0`, `idle_1`, `run_0`, `run_1`, `attack`, `dash`) with pre-baked flash/phase/ghost variants, landing & jump squash-and-stretch, zero per-frame `CanvasGradient` calls, and solid cardinal-tick detection rings (no giant CPU-tessellated `setLineDash` arcs).
- **Shared Combat Juice (`CombatJuice.ts`)** — Zero-GC `GhostTrail` dash/roll afterimages, `32–42ms` micro-hitstop on kills/crits/parries, damped enemy knockback, `ComboTracker` momentum streak HUD (`×2`–`×8` damage & speed aura), `MagneticOrbPool` HP/Mana/Shell/Trap drops, zero-blur `ScreenPulse` edge vignettes, pixel destructible props (`drawPixelUrn`, `drawPixelCrate`), and toggleable Android **Haptic Feedback**.
- **Signature Realm Gameplay Upgrades** — *Aether-Clock Citadel*: instant Second-1 baseline 8-way Quick-Dash (Foundry Seal upgrades to Hyper-Dash + instant CD reset on Rapier hit/kill), Rapier Orb Parry (`80` crit dmg), and 8 destructible Aether Urns; *Runeslinger*: Elemental Combo Reactions (**Thermal Shatter**, **Overload** chain lightning, **Superconduct** shield break) + tapered spell comet trails; *Chrono-Siege*: live golden **`⚡ YANK CRIT!`** tether gleam, **`1.5×`** backstab crits, 6 destructible Supply Crates, and Rim Outpost Compass Chevrons.
- **Mobile Controls & Native Android Game Mode (`InputManager.ts`, `MainActivity.java`, `AndroidManifest.xml`)** — Floating-anchor left thumbstick (`18px` max anchor shift, `3px` deadzone, `34px` full-speed throw), dirty-checked radial cooldown rings on mobile action buttons (`DASH`, `ROLL`, `RAPIER`, `YANK`), `android:appCategory="game"`, `FLAG_KEEP_SCREEN_ON`, `OVER_SCROLL_NEVER`, disabled WebView long-click selection, and `versionCode 2` / `versionName "1.5.0"`.

### Cloud Leaderboards, Minimalist Hub & Victory Experience (`v1.4.0`)
- **Cloud Firestore Leaderboard & Anonymous Auth (`src/firebase/LeaderboardService.ts`, `src/firebase/firebaseConfig.ts`, `firestore.rules`, `firestore.indexes.json`)** — Shared live between the Firebase Hosting web app and the Android APK. Signs players in transparently via Firebase Anonymous Auth, records each realm's fastest stage completion time (`bestTimeMs` ascending, `leaderboards/{gameId}/entries/{uid}`), computes exact global rank via `getCountFromServer()`, enforces monotonic best-time & schema validation in `firestore.rules`, and falls back gracefully to local cache when offline.
- **Minimalist Main Menu & Player Game ID (`HomeScreen.ts`, `PlayerNameModal.ts`, `SettingsModal.ts`, `version.ts`)** — Focused entry menu featuring **`▶ Play`**, **`🏆 Leaderboard`**, **`⚙ Settings`**, a subtle player Game ID pill, and a corner version badge (`v1.5.0`). New players pick or randomize their arcade handle once in the startup **Choose Your Game ID** modal (and can rename it anytime in **Settings**), eliminating name-input clutter on game-end modals.
- **Dedicated Global Realm Leaderboard Tab (`LeaderboardScreen.ts`)** — Hub screen with realm tabs (**Runeslinger**, **Aether-Clock Citadel**, **Chrono-Siege**), live cloud standings, top-3 podium badges, current player highlight, and personal best summary card.
- **Two-Phase Slow-Motion Victory & FLIP Rank-Up Sequence (`VictoryOverlay.ts`, `public/assets/victory-conquered.png`)** — Winning any realm triggers a **2.4s 20% slow-motion** celebration (`triggerSlowMo(2.4, 0.2)`) showcasing the handcrafted nearest-neighbor pixel-art **CONQUERED** crest over the live battlefield, followed by the Victory modal displaying total completion time, personal best status, exact global cloud rank, and a smooth **FLIP** (`First -> Last -> Invert -> Play`) moving-up-the-leaderboard animation listing surpassed rivals.

### Shared Engine Architecture (`src/engine/` — `AetherEngine`)
- **`PerformanceProfile.ts`** — Adaptive mobile & desktop quality manager (`Auto` | `Performance` | `Balanced` | `High`) that defaults mobile devices to `Performance` (`0.75×` crisp pixel-art DPR, 1 parallax layer, `0.5×` static chunks, 55-particle cap, 5 Hz minimap), tracks rolling frame-time over a 24-frame ring buffer, and steps down cleanly if average frame time exceeds `23ms`.
- **`StaticChunkCache.ts`** — Bounded LRU static world chunk cache (`512×512` world units, max 8 chunks) that pre-bakes static tile geometry once and releases 100% of VRAM on exit/resize.
- **`GameLoop.ts`** — Fixed `60Hz` physics simulation loop with **true wall-clock `onWallTick` timer decoupling**, **anti-spiral substep capping (`<= 2` / `1` on slow frames)**, **60Hz/90Hz/120Hz `renderAlpha` interpolation**, **true `requestAnimationFrame` halting** while paused or hidden, **Chrono-Forge Bullet-Time**, micro-hitstop, and zero-GC `livePerfTelemetry` for the optional Settings FPS readout.
- **`Camera.ts`** — Decoupled world-space camera with **Aim-Lead & `renderAlpha` sub-frame interpolation (`prevX/prevY`, `getRenderX/Y`)**, **720p virtual viewport scaling**, exponential spring-damper screen shake, and zero-allocation **frustum culling bounds (`getVisibleBounds`)** so off-screen worlds, enemies, projectiles, and particles never waste draw calls.
- **`InputManager.ts` & `Platform.ts`** — Startup desktop vs. mobile detection (`Capacitor.isNativePlatform()` + media pointer queries), landscape lock (`sensorLandscape` on Android + rotate-to-landscape guard on mobile browsers), **floating-anchor left thumbstick** (`18px` clamp, `3px` deadzone, `34px` throw), **dirty-checked radial cooldown rings** (`setButtonCooldownVisual`), and classic 8-way **Tactile D-Pad** (`bindDirectionalPad` + `createMoveControlMarkup`). Touch controls stay **hidden on Intro, Pause, Settings, Victory, and Defeat modals** and appear strictly during active gameplay or Customize HUD.
- **`SettingsStore.ts`, `SettingsModal.ts` & `TouchLayoutEditor.ts`** — Persistent **Player Game ID**, **Graphics Quality** selector (`Auto` | `Performance` | `Balanced` | `High`), live **Mobile Movement Controls** toggle (**Joystick ↔ D-Pad**), **Mobile Aim Assist** & **Haptic Feedback** toggles, per-game **Keyboard Keybinds**, **Drag-and-Drop HUD, Map & Touch Controls Customizer** (reposition & resize the Minimap/Radar `70%–145%` plus every virtual stick, D-Pad, and button with viewport-edge clamping), and a one-click **Show/Hide Enemy Detection Range** toggle.
- **`CombatUtils.ts` & `CombatJuice.ts`** — Shared visibility-gated combat rules (`isEnemyEngageable` blocking off-screen sniping), magnetic mobile aim-assist (`resolveAimAssist`), crisp animated target reticle (`drawTargetLockReticle`), 8-way snapping (`snap8Direction`), zero-GC `GhostTrail` afterimages, `MagneticOrbPool` pickups, `ComboTracker` HUD & damage/speed multiplier, `ScreenPulse` edge vignettes, `triggerHaptic`, and pixel destructible props (`drawPixelUrn`, `drawPixelCrate`).
- **`Physics.ts`** — Reusable 2D platformer AABB solver (one-way brass grates, wall-cling, coyote time, jump buffering, phase-gates), circle-vs-rect & circle-vs-circle obstacle collision, swept segment-vs-rect projectile checks, and an epsilon-guarded **Slab-Method Ray-AABB Line-of-Sight raycaster** (staggered across ticks for active enemies only; distant off-screen enemies sleep via fast squared-distance culling).
- **`WorldArt.ts`** — Strictly lazy per-game pixel-art world loader (`loadTheme(theme)` loads ONLY the active game's 4 PNGs — 3 seamless `320×180` parallax layers + 1 `256×64` tile atlas — and `unloadAll()` frees GPU VRAM on exit), with cached integer pre-scaled parallax canvases cropped strictly to the visible viewport, exact-bounds tiled walls (`drawTiledWall`), single-tile blits (`drawTile`), and `WeakMap`-cached offscreen `CanvasPattern` fills (`getPattern`).
- **`HeroTileset.ts` & `EnemyTileset.ts`** — Pixel-art sprite-sheet loaders & animators (`public/assets/heroes-tileset.png`, `192×96`, 3 heroes × 6 frames @ `32×32` with pre-baked flash, phase, and cyan/gold/emerald/violet ghost variants; `public/assets/enemies-tileset.png`, `128×320`, 10 enemy archetypes × 4 frames @ `32×32` with hit-flash & frost-chill variants), nearest-neighbor scaling (`imageSmoothingEnabled = false`), and `whenReady()` loading synchronization.
- **`BackgroundRenderer.ts` & `SpriteRenderer.ts`** — Zero-per-frame-gradient scaling pixel-art parallax worlds, cached static vignettes & Hub sky layers (DPR capped to `1` and `30 FPS` throttled on mobile), animated pixel-art heroes (**Vaelen**, **Seraphina**, **Kaelen**) with layered weapon/aim cues, lightweight solid detection rings with cardinal ticks, zero-blur translucent glow halos, and crisp attack windup telegraphs.
- **`ParticleSystem.ts`** — Zero-GC fixed-capacity pre-allocated pools (`300` particles / `48` rings / `40` floating texts) with O(1) swap-pop removal, integer `fillRect` particles, frustum culling, and `PerformanceProfile`-scaled burst caps.
- **Opaque Hardware-Accelerated Rendering & Android Game Mode (`GameShell.ts`, `MainActivity.java`, `AndroidManifest.xml`)** — Acquires an opaque `2d` canvas (`{ alpha: false }`), renders crisp pixel-art via `image-rendering: pixelated; transform: translateZ(0)`, strips blurred CSS shadows/filters over the live mobile canvas, declares `android:appCategory="game"`, keeps the screen awake (`FLAG_KEEP_SCREEN_ON`), disables WebView overscroll & long-press selection, and uses `View.LAYER_TYPE_NONE` with `android:hardwareAccelerated="true"` for direct HWUI GPU compositing without double-FBO overhead.
- **Dedicated Multi-Page Game Loader (`src/pages/` & `src/ui/LoadingScreen.ts`)** — Each title runs on its own standalone page (`runeslinger.html`, `aether-clock.html`, `chrono-siege.html`) with a full-bleed gameplay image Loading Screen while lazily preloading `heroTileset`, `enemyTileset`, `victory-conquered.png`, and the active game's `worldArt` theme.
- **Flexible Fixed-Container Game Grid (`src/ui/MenuScreen.ts`)** — Every game card keeps a fixed container size (`312px × 438px`, clamped safely on narrow phones) while the column count scales automatically from 1 column on phones to 3+ columns on desktop/ultrawide screens.

---

## Hero Pixel-Art Tileset (`public/assets/heroes-tileset.png`)

All three playable heroes animate from a handcrafted `192×96` transparent RGBA sprite sheet (`32×32` per tile, 6 animation frames per row: `idle_0`, `idle_1`, `run_0`, `run_1`, `attack`, `dash`) with crisp 1px dark outlines and pre-baked hit-flash, phase-shift, and tinted dash-ghost variants:

| Row | Key | Hero | Realm |
| :---: | :--- | :--- | :--- |
| 0 | `vaelen` | **Vaelen**, Oathbound Arcanist | Runeslinger: Shattered Isles |
| 1 | `seraphina` | **Seraphina**, Chrono-Dragoon | Aether-Clock Citadel |
| 2 | `kaelen` | **Kaelen**, Valley Ranger | Chrono-Siege: The Last Bastion |

<p align="center">
  <img src="docs/screenshots/heroes-tileset-sheet.png" alt="Aether Arcade Hero Pixel-Art Tileset Sheet (Vaelen, Seraphina, Kaelen)" width="576" />
</p>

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

### Minimalist Main Menu & Global Realm Leaderboards (`v1.4.0`)
| Minimalist Home Screen (`▶ Play` · `🏆 Leaderboard` · `⚙ Settings`) | Global Realm Leaderboards (Cloud Firestore) |
| :---: | :---: |
| ![Minimalist Home Screen](docs/screenshots/home-screen.png) | ![Global Realm Leaderboards](docs/screenshots/leaderboard-screen.png) |

### Two-Phase Slow-Motion Victory & FLIP Rank-Up Sequence (`v1.4.0`)
| Phase 1 — Pixel-Art CONQUERED Crest (20% Slow-Mo Battlefield) | Phase 2 — Completion Time, Cloud Rank & FLIP Rank-Up |
| :---: | :---: |
| ![CONQUERED Slow-Motion Banner](docs/screenshots/victory-conquered.png) | ![Victory Modal FLIP Rank-Up](docs/screenshots/victory-rankup.png) |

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
| **Hero:** Vaelen *(Oathbound Arcanist)*<br/>3-slot modular spell forge (Core + Form + Catalyst), Elemental Combo Reactions (**Thermal Shatter**, **Overload**, **Superconduct**), tapered comet trails, 25% Bullet-Time rune swapping, pixel-art astral sky-islands & Arch-Runesmith boss. | **Hero:** Seraphina *(Chrono-Dragoon)*<br/>120-second time-loop Metroidvania across 5 gothic cathedral wings with instant Second-1 8-way Quick-Dash (upgraded to reset-on-kill Hyper-Dash), Rapier Orb Parry (`80` crit dmg), destructible Aether Urns, Flintlock Recoil-Jumps & 4 loop-persistent Seals. | **Hero:** Kaelen *(Valley Tether-Warden)*<br/>Highland fortress bastion with enchanted Tether-Crossbow, golden **`⚡ YANK CRIT!`** `1.5×` backstab slicing, destructible Supply Crates, Rim Outpost Compass Chevrons, telegraphed Raider & Bulwark combat, Alchemical Barrels & Spike Traps. |

### Mobile Landscape Controls — Joystick vs. D-Pad & Performance Mode (844×390)
| Virtual Twin-Stick (Joystick Mode) | Classic 8-Way D-Pad (Performance Mode) |
| :---: | :---: |
| ![Aether-Clock Mobile Landscape Twin-Stick HUD](docs/screenshots/mobile-citadel-landscape.png) | ![Aether-Clock Mobile Landscape D-Pad HUD](docs/screenshots/mobile-citadel-dpad.png) |

---

## Project Architecture & File Structure

```text
aether-arcade/
├── index.html                        # Minimalist Home, Leaderboard & Realm Menu Hub
├── runeslinger.html                  # Standalone page: Runeslinger
├── aether-clock.html                 # Standalone page: Aether-Clock Citadel
├── chrono-siege.html                 # Standalone page: Chrono-Siege
├── firebase.json                     # Firebase Hosting (aether-arcade-realms), Firestore & Auth config
├── firestore.rules                   # Strict owner-scoped monotonic leaderboard security rules
├── firestore.indexes.json            # Composite index (bestTimeMs ASC, updatedAt ASC)
├── .firebaserc                       # Firebase project alias (gravipop-mobile)
├── docs/
│   ├── GAME_DESIGN_BIBLE.md          # Complete design & 3D upgrade blueprint
│   └── screenshots/                  # Verified UI, leaderboard, victory, tileset & gameplay screenshots
├── public/
│   ├── assets/
│   │   ├── bg-runeslinger-{far,mid,near}.png  # 320x180 seamless astral parallax layers
│   │   ├── bg-citadel-{far,mid,near}.png      # 320x180 seamless gothic cathedral parallax layers
│   │   ├── bg-siege-{far,mid,near}.png        # 320x180 seamless dusk highland valley parallax layers
│   │   ├── tiles-runeslinger.png              # 256x64 (8x2 @ 32x32) sky-isle, bridge & obelisk atlas
│   │   ├── tiles-citadel.png                  # 256x64 (8x2 @ 32x32) cathedral wall, grate, torch & lava atlas
│   │   ├── tiles-siege.png                    # 256x64 (8x2 @ 32x32) bastion wall, road, tree & barrel atlas
│   │   ├── world-art.json                     # Manifest indexing all 12 world PNGs & 48 named tiles
│   │   ├── heroes-tileset.png                 # 192x96 pixel-art hero sprite sheet (3x6 @ 32x32)
│   │   ├── heroes-tileset.json                # Hero sprite atlas metadata
│   │   ├── enemies-tileset.png                # 128x320 pixel-art enemy sprite sheet (10x4 @ 32x32)
│   │   ├── enemies-tileset.json               # Sprite atlas metadata
│   │   ├── victory-conquered.png              # 320x112 handcrafted pixel-art CONQUERED crest banner
│   │   ├── loading-runeslinger.png            # Full-bleed loading artwork for Runeslinger
│   │   ├── loading-aether-clock.png           # Full-bleed loading artwork for Aether-Clock Citadel
│   │   └── loading-chrono-siege.png           # Full-bleed loading artwork for Chrono-Siege
│   ├── icon.svg                               # App icon
│   └── manifest.webmanifest                   # Web app manifest
├── scripts/
│   ├── build-hero-tileset.mjs                 # Reproducible pixel-art hero sprite sheet generator
│   ├── build-enemy-tileset.mjs                # Reproducible pixel-art enemy tileset generator
│   ├── build-world-art.mjs                    # Reproducible pixel-art parallax & tile atlas compiler
│   └── build-victory-banner.mjs               # Reproducible pixel-art CONQUERED crest generator
├── src/
│   ├── version.ts                             # App release version constant (v1.6.3)
│   ├── firebase/
│   │   ├── firebaseConfig.ts                  # Firebase Web SDK config (reads VITE_FIREBASE_* env only)
│   │   └── LeaderboardService.ts              # Anonymous Auth, Firestore standings, rank count & cache
│   ├── engine/                                # Shared reusable AetherEngine
│   │   ├── types.ts                           # IGameInstance, GameMetadata & GameContext primitives
│   │   ├── PerformanceProfile.ts              # Mobile-first quality tiers, 0.75x pixel DPR & 24-frame monitor
│   │   ├── StaticChunkCache.ts                # Bounded LRU static world chunk cache (2MB mobile VRAM cap)
│   │   ├── GameLoop.ts                        # Fixed 60Hz loop, wall-clock timers, anti-spiral cap & FPS telemetry
│   │   ├── Camera.ts                          # Aim-Lead, sub-frame interpolation, 720p scaling & shake
│   │   ├── InputManager.ts                    # Floating-anchor stick, cooldown rings, D-Pad & Gamepad
│   │   ├── Platform.ts                        # Startup Desktop vs. Mobile detection
│   │   ├── Physics.ts                         # Platformer, obstacle & Line-of-Sight raycast utilities
│   │   ├── CombatUtils.ts                     # Engagement range guard, mobile aim-assist, reticle & 8-way snap
│   │   ├── CombatJuice.ts                     # GhostTrail, MagneticOrbPool, ComboTracker, ScreenPulse, haptics
│   │   ├── ParticleSystem.ts                  # Zero-GC pooled sparks, shockwaves & floating callouts
│   │   ├── WorldArt.ts                        # Lazy theme loader, cropped pre-scaled parallax & tile atlas
│   │   ├── HeroTileset.ts                     # Pixel-art hero tileset loader & pre-baked tint/ghost variants
│   │   ├── EnemyTileset.ts                    # Pixel-art enemy tileset loader & animator
│   │   ├── BackgroundRenderer.ts              # Pre-baked Hub + 3 zero-gradient scaling parallax backdrops
│   │   └── SpriteRenderer.ts                  # Zero-gradient pixel-art heroes, enemies & solid range rings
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
│   │   ├── HomeScreen.ts             # Minimalist Main Menu (Play, Leaderboard, Settings + version)
│   │   ├── LeaderboardScreen.ts      # Dedicated Global Realm Leaderboard Hub tab
│   │   ├── PlayerNameModal.ts        # First-launch Player Game ID setup modal
│   │   ├── VictoryOverlay.ts         # Two-phase slow-mo CONQUERED banner & FLIP rank-up modal
│   │   ├── MenuScreen.ts             # Flexible fixed-card game library grid
│   │   ├── LoadingScreen.ts          # Full-bleed gameplay image loading screen
│   │   ├── SettingsModal.ts          # Player Game ID editor, graphics, controls & keybinds
│   │   ├── TouchLayoutEditor.ts      # Drag-and-drop HUD, minimap & touch customizer
│   │   ├── CardArtwork.ts            # Visibility-gated live canvas card previews
│   │   ├── GameShell.ts              # Unified HUD, Pause, Settings & Rotate guard
│   │   └── styles.css                # Arcane-Clockwork UI & landscape mobile layout
│   ├── storage/
│   │   ├── SaveStore.ts              # LocalStorage stats & best runs
│   │   └── SettingsStore.ts          # Player Game ID, keybinds, touch layouts & visual settings
│   └── main.ts                       # Hub router (Home <-> Menu <-> Leaderboard)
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

### 2. Run on Web & Deploy to Firebase Hosting
```bash
# Start live development server at http://localhost:5173
npm run dev

# Type-check and build production bundle into dist/
npm run build

# Preview production build locally
npm run preview

# Build and deploy Firestore rules/indexes + live site to https://aether-arcade-realms.web.app
npm run firebase:deploy

# Regenerate the pixel-art hero tileset (if editing scripts/build-hero-tileset.mjs)
npm run build:heroes

# Regenerate the pixel-art enemy tileset (if editing scripts/build-enemy-tileset.mjs)
npm run build:tileset

# Regenerate the 9 pixel-art parallax layers & 3 world tile atlases (if editing scripts/build-world-art.mjs)
npm run build:world-art

# Regenerate the pixel-art CONQUERED victory crest (if editing scripts/build-victory-banner.mjs)
node scripts/build-victory-banner.mjs
```

> **Live Hosting & Firebase Configuration:** The production web build is deployed to **[https://aether-arcade-realms.web.app](https://aether-arcade-realms.web.app)** (Firebase project `gravipop-mobile`, hosting site `aether-arcade-realms`). Copy `.env.example` to `.env.local` and fill in your `VITE_FIREBASE_*` keys before building (`.env.local` is gitignored so no API keys are committed to Git). When unset, the app runs safely in offline local-cache mode.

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
- **Pixel-Art Animated Heroes, 60/90/120Hz Interpolation, Combat Juice, Signature Gameplay Upgrades & Native Android Game Mode (`v1.5.0`):**
  - **60Hz / 90Hz / 120Hz Sub-Frame Render Interpolation (`GameLoop.ts`, `Camera.ts` & all 3 games):** Added fixed-timestep `renderAlpha` interpolation across `GameLoop.ts`, `Camera.ts` (`prevX/prevY`, `getRenderX/Y(alpha)`), and all three realms to eliminate 60Hz/90Hz/120Hz frame-skip judder completely.
  - **Zero-Gradient Sprite Pipeline & Animated Pixel-Art Heroes (`HeroTileset.ts`, `SpriteRenderer.ts`, `scripts/build-hero-tileset.mjs`):** Replaced flat vector hero bodies with a handcrafted `192×96` 6-frame `32×32` pixel-art sprite sheet (`public/assets/heroes-tileset.png`) for **Vaelen**, **Seraphina**, and **Kaelen** (`idle_0/1`, `run_0/1`, `attack`, `dash`), complete with pre-baked flash/phase/ghost variants, landing & jump squash-and-stretch, zero per-frame `createRadialGradient`/`createLinearGradient` calls, and lightweight solid cardinal-tick detection rings (removing giant CPU-tessellated `setLineDash` circles).
  - **Shared Combat Juice & Mobile Feel (`CombatJuice.ts`, `InputManager.ts`, `SettingsModal.ts`, `styles.css`):** Added `32–42ms` micro-hitstop on kills/crits/parries, smoothly damped enemy knockback, `GhostTrail` tinted dash afterimages, `ComboTracker` momentum streak HUD (`×2`–`×8` damage & speed aura), `MagneticOrbPool` HP/Mana/Shell/Trap drops, zero-blur `ScreenPulse` edge vignettes, floating-anchor left thumbstick (`18px` clamp, `3px` deadzone, `34px` throw), live radial cooldown rings (`setButtonCooldownVisual`) on mobile action buttons (`DASH`, `ROLL`, `RAPIER`, `YANK`), and a toggleable **Haptic Feedback** setting.
  - **Signature Realm Gameplay Upgrades:**
    * *Aether-Clock Citadel:* Instant Second-1 baseline 8-way Quick-Dash (upgraded by the Foundry Seal to Hyper-Dash with instant CD reset on Rapier hit/kill), Rapier Orb Parry (`80` crit dmg), and 8 destructible pixel Aether Urns.
    * *Runeslinger: Shattered Isles:* Elemental Combo Reactions (**Thermal Shatter** Frost+Ember AoE blast, **Overload** Burning+Volt chain lightning, **Superconduct** Frost+Volt Aegis shield break) and tapered glowing spell comet trails.
    * *Chrono-Siege: The Last Bastion:* Live golden **`⚡ YANK CRIT!`** tether gleam when flanking enemies, upgraded **`1.5×`** backstab crits, 6 destructible Supply Crates, and off-screen Rim Outpost Compass Chevrons.
  - **Native Android Game Mode (`AndroidManifest.xml`, `MainActivity.java`, `android/app/build.gradle`):** Added `android:appCategory="game"`, `FLAG_KEEP_SCREEN_ON`, `OVER_SCROLL_NEVER`, disabled WebView long-click selection, and bumped Android metadata to `versionCode 2` / `versionName "1.5.0"`.
- **Firebase Hosting, Live Cloud Firestore Leaderboards, Minimalist Main Menu & Two-Phase Slow-Mo Victory Sequence (`v1.4.0`):**
  - **Live Firebase Hosting & Shared Cloud Firestore Leaderboard (`src/firebase/`, `firebase.json`, `firestore.rules`, `firestore.indexes.json`):** Deployed the multi-page web build live to **[https://aether-arcade-realms.web.app](https://aether-arcade-realms.web.app)** with Firebase Anonymous Auth and Cloud Firestore (`leaderboards/{gameId}/entries/{uid}`), shared in real time between the web build and the Android APK. Tracks fastest stage completion time (`bestTimeMs` ascending) with exact cloud rank via `getCountFromServer()`, owner-scoped monotonic best-time security rules, composite indexing (`bestTimeMs ASC, updatedAt ASC`), and seamless offline local fallback.
  - **Minimalist Main Menu, Player Game ID & Dedicated Leaderboard Tab (`HomeScreen.ts`, `PlayerNameModal.ts`, `SettingsModal.ts`, `LeaderboardScreen.ts`, `version.ts`):** Streamlined the landing screen to **`▶ Play`**, **`🏆 Leaderboard`**, **`⚙ Settings`**, a subtle player Game ID pill, and a corner `v1.4.0` version badge. Added a first-launch **Choose Your Game ID** modal (with validation & random heroic handle generator) plus a Settings rename editor so game-end screens stay completely free of name input boxes. Added the dedicated **`🏆 Leaderboard`** Hub tab for browsing live global standings across all three realms.
  - **Two-Phase Slow-Motion Victory & FLIP Rank-Up Animation (`VictoryOverlay.ts`, `scripts/build-victory-banner.mjs`, `public/assets/victory-conquered.png`):** Integrated a cinematic victory finale across **Runeslinger**, **Aether-Clock Citadel** (with cumulative multi-loop completion timer), and **Chrono-Siege**: Phase 1 runs a **2.4s 20% slow-motion** celebration (`triggerSlowMo(2.4, 0.2)`) over the live battlefield with a handcrafted nearest-neighbor pixel-art **CONQUERED** crest (`image-rendering: pixelated`), followed by Phase 2 revealing total completion time, personal best status, exact global cloud rank, and a smooth **FLIP** moving-up-the-leaderboard animation highlighting surpassed rivals.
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
