# Synthesia Grimoire: Astral Alchemist

**2D Hand-Drawn Action-Platformer / Metroidvania-Lite / Semi-RPG** built with **PixiJS v8 (WebGL 2.0)**, **TypeScript**, and **Vite**, targeting 60 FPS across Desktop Web and Mobile Landscape Multi-Touch browsers.

## Key Features Implemented (Full Production GDD)
- **Tight 60 Hz Action-Platforming (*Hollow Knight* Game Feel):**
  - `345 px/s` run speed (`0.04s` snappy accel), variable-height jump (`-660 px/s`, `1580 px/s²` rise / `2300 px/s²` fall / `920 px/s` max fall), `100 ms` coyote time, `120 ms` jump buffer, double & triple jump, wall-slide (`140 px/s`) + wall-jump, `Aether Dash` (`220 px` in `0.17s`, `0.20s` i-frames, `0.62s` CD), 4-directional `Arcane Slash` (`42 ms` hitstop, `+14 Aether` siphon), `Arcane Pogo` (`-610 px/s` bounce off enemies & crystal hazards resetting Air Jump & Dash), and `Aether Focus` (`0.95s` hold, `30 Aether`, `+25% Max HP`).
- **Aurelius Custom 2D Skeletal & Paperdoll Rig:**
  - Messy dark anime hair + ahoge, rectangular glasses with animated tactical white lens glint, bareheaded (no wizard hat), fluttering physics-driven trench coat tails, real-time 4-slot Equipment visual swap (*Wand, Robe with SSR/UR Galaxy Lining, Ring wrist sigil, Necklace collar gem & cosmic aura*) + **Glamour / Transmog**.
- **6 Elements, 12 Standard Spells, 4-Tier Magic Circles & 15 Magic Fusions:**
  - *Pyro, Hydro, Electro, Aero, Geo, Umbra* with elemental status effects (`Burn, Wet, Shock, Gale, Fracture, Cursed, Freeze, Stun`), procedural rotating **Tier I–IV Magic Circles**, **2-Frame Manga Black/White Impact Flash**, and **Anime Cut-In Banner** powered by **Kling AI Master Video** with live dual-element shader tinting.
- **6 Independent Element Skill Trees (48 Modular Skills):**
  - AP progression, Grimoire Capacity budgeting, instant free reset, and all 6 Tier-4 Keystones (*Spellblade, Blood Mage, Stormlord, Sky Sovereign, Diamond Body, Glass Cannon*) + Tier IV Celestial Astrolabe unlocks.
- **6 Arcane Familiars (Pets) × 3 Evolution Stages:**
  - *Ignis Wyrmling, Lumina Wisp, Aegis Golem, Volt Fox, Umbra Raven, Tide Turtle* evolving via *Soul Dew*.
- **Astral Gacha Equipment System:**
  - `C (48%)`, `R (30%)`, `SR (16% / 10-pull pity)`, `SSR (4.5% / 60-pull pity)`, `UR (1.5% / 120-pull pity)`, duplicate Refinement (`+1` to `+5`), and Glamour Transmog.
- **5 Biomes & 5 Multi-Phase Bosses:**
  - *Sunken Ossuary (Malakor)*, *Glimmering Fungal Spires (Mycelia)*, *Obsidian Astral Citadel (Valerius)*, *Chrono-Clockwork Sanctum (Chronos)*, *Aetherial Abyssal Rift (Nyxara)* with `0.55s` golden telegraphs, Boss Stagger Break (`3.0s`, `+35% DMG`), and Phase II Awakened transitions (`< 50% HP`).
- **Storybook Astral Atelier UI, Web Audio Synth & Persistence:**
  - Warm parchment & antique gold filigree UI, Mobile Landscape *Floating Astral Compass* + *JRPG Action Arc* + Smart Directional Aim-Assist, Object Pooling, Web Audio API Synthesizer, and LocalStorage + IndexedDB auto-save with JSON Export/Import.

## Running Locally
```bash
npm install
npm run dev
```
Open `http://localhost:5173` in a modern desktop or mobile landscape browser.

## Controls
- **Move:** `A / D` or `← / →` (Mobile: *Floating Astral Compass*)
- **Up-Slash / Down-Slash Pogo:** Hold `W / ↑` or `S / ↓` (airborne) + `Z / X / Left Click`
- **Jump / Double-Triple Jump / Wall-Jump:** `Space`
- **Aether Dash:** `Shift` or `L`
- **Spell A / Spell B / Magic Fusion:** `Q` (or `J`) / `E` (or `K`) / `R` (or `U`)
- **Aether Focus (Heal):** Hold `F` while grounded
- **Quick Element Swap:** `1`–`6`
