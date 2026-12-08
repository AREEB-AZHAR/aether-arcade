# Master Game Design & 3D Technical Architecture Bible
**Covered Titles:**
1. **Runeslinger: Shattered Isles** *(Top-Down Procedural Spell-Crafting Bullet-Hell RPG)*
2. **Aether-Clock Citadel** *(2.5D/Side-View 120-Second Time-Loop Metroidvania Platformer)*
3. **Chrono-Siege: The Last Bastion** *(Isometric/Top-Down Single-Bolt Tactical Crossbow RPG)*

**Target Platforms:** Web (Browser / PWA), Windows Desktop (Tauri v2), and Mobile (Android via Capacitor) — unified on the reusable **AetherEngine**.

---

## 1. Visual Aesthetic, UI Design & Diegetic HUD Direction

To elevate these prototypes from clean geometric shapes into commercial-grade, visually pleasing games without massive art budgets, unify all three under a **"Stylized Arcane-Clockwork & Painted Low-Poly"** visual direction:

### A. Visual Polish & Lighting Language
* **High-Contrast Color Hierarchies:** Keep environments in desaturated, moody cool tones (deep slate `#0F172A`, midnight indigo `#131022`, moss shadow `#0F1812`) so **interactive entities pop immediately** using high-saturation emissive colors (`#F97316` Fire, `#38BDF8` Aether/Frost, `#34D399` Ranger/Wall, `#FBBF24` Gold/Clockwork).
* **Diegetic World Cues (Show, Don't Just Tell):**
  * Place **glowing floor runes**, **directional brass signposts**, and **tether/aim sightlines** directly in the world space.
  * **Telegraphed Enemy Attacks:** Before any boss or mob strikes, render a `0.4s` expanding warning ring or sightline on the ground so players can react fairly at 60 FPS.
* **Micro-Feedback ("Game Juice"):**
  * **Hit-Stop:** Freeze simulation updates for `25ms–40ms` on heavy impacts (boss kills, barrel detonations, backstab bolt yanks).
  * **Spring-Damper Camera Shake:** Decay trauma exponentially (`shake *= 0.88` per frame) rather than abrupt offsets.

### B. Unified Cross-Platform UI / HUD Layout
Design the UI overlay around the **"Rule of Thumb Zones"** so mobile players never obscure the action with their fingers while desktop players enjoy an unobstructed viewport:

| Screen Region | Desktop / Web Layout | Mobile Touch Layout | Visual Styling |
| :--- | :--- | :--- | :--- |
| **Top-Left** | Vital Health Bar, Mana/Shells/Roll Cooldown Pill | Same (compact `160px` width) | Frosted glass dark card (`rgba(15, 23, 42, 0.84)`), `1px` glowing elemental border, rounded `14px` corners. |
| **Top-Center** | Primary Objective Tracker (Shrines `0/3`, `120.0s` Loop Clock, or Outposts `0/3`) | Same | Serif display header (`Cinzel`) with glowing status pips that pulse when unlocked. |
| **Bottom-Left** | Circular Mini-Radar / Citadel Blueprint Map | Shifted above Left Virtual Thumbstick | Translucent radar showing island silhouettes, unclaimed seals/shrines, and player marker. |
| **Bottom-Center** | **Interactive Action Dock** (3-Slot Rune Wand / Unlocked Seal Badges / Blueprint Upgrades) | Large tappable cards (`minHeight: 54px`) | Tactile beveled cards with keycap badges (`1`, `2`, `3`) on desktop and ripple feedback on mobile. |
| **Bottom-Right** | Minimal Keybind Legend | **Right Aim/Fire Thumbstick** + **Arc Action Buttons** | Semi-transparent radial thumbsticks that brighten on touch contact. |

---

## 2. Game-by-Game Deep Dive: Characters, Mobs, Abilities & Controls

### GAME 1: Runeslinger — Shattered Isles
* **Hero:** **Vaelen, Oathbound Arcanist** — flowing cobalt-and-gold astral cloak, orbiting grimoire orb, tri-socketed Aether Wand whose crystal tip changes color based on the active Core Rune.
* **Abilities:** Modular 3-Slot Wand Cast (Core + Form + Catalyst), Chrono-Forge Swap (`1, 2, 3` triggers 25% Bullet-Time for 1.1s), Aether Dash (`Space`).
* **Mobs & Bosses:** Rift Swarmer, Cinder Knight, Aegis Construct (frontal shield), 3 Shrine Wardens, Arch-Runesmith (multi-phase elemental boss).

### GAME 2: Aether-Clock Citadel
* **Hero:** **Seraphina, Chrono-Dragoon** — clockwork-plated duelist wearing a crimson half-cape, brass greaves with steam vents, silver dueling rapier, and ornate brass flintlock musket.
* **Abilities:** Flintlock Musket & Recoil-Jump (`Left Click`), Rapier Cleave & Shell-Siphon (`Right Click / E`), Drop-Through (`S`), 4 Loop-Persistent Seals (Zephyr Air-Dash, Ironclaw Wall-Cling, Eclipse Phase-Shift, Apex Chrono-Seal).
* **Mobs:** Clockwork Sentinel, Foundry Automaton, Molten Smelting Pit & 120s Collapse.

### GAME 3: Chrono-Siege — The Last Bastion
* **Hero:** **Kaelen, Valley Ranger** — hooded forest warden in emerald-and-leather armor wielding a heavy mechanical Tether-Crossbow linked by a glowing emerald energy filament to a single enchanted broadhead bolt.
* **Abilities:** Tether-Bolt Launch (`Left Click`), Tether-Yank Recall (`Left Click while deployed / Right Click / E`, `1.25x` backstab), Ranger Dodge-Roll (`Space`), Spike Traps (`Q`), Outpost Blueprints (West Watch Lightning Tether, East Mill Detonator Tip).
* **Mobs & Boss:** Valley Raider, Iron Bulwark Knight (slow-turning directional shield), Siege Golem Boss.

---

## 3. View & Camera Control Architecture
1. **Aim-Lead Camera Interpolation:** `camTarget = playerPos + aimDir * lookAhead`, smoothly damped (`dt * 8`).
2. **Virtual Viewport Scaling:** Reference vertical height (`720` world units) so mobile phones and 1440p desktop displays share consistent tactical visibility.
3. **2.5D Platformer Look-Ahead:** Slight upward bias when grounded, downward look-ahead when falling fast.
