import { Assets, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { BiomeDefinition, PlatformRect } from '../types';
import { VfxAssetKey, VfxAssets } from './VfxAssetBank';

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  color: number;
}

const BIOME_PLATFORM_KEY: Record<BiomeDefinition['id'], VfxAssetKey> = {
  ossuary: 'plat_stone',
  fungal: 'plat_mushroom',
  citadel: 'plat_obsidian',
  clockwork: 'plat_bronze',
  abyss: 'plat_void',
};

const PLATFORM_KIND_KEY: Record<NonNullable<PlatformRect['kind']>, VfxAssetKey> = {
  stone: 'plat_stone',
  mushroom: 'plat_mushroom',
  obsidian: 'plat_obsidian',
  bronze: 'plat_bronze',
  void: 'plat_void',
  wall: 'plat_stone',
};

const PLATFORM_URLS: Record<VfxAssetKey, string> = {
  plat_stone: './assets/world/plat_stone.webp',
  plat_mushroom: './assets/world/plat_mushroom.webp',
  plat_obsidian: './assets/world/plat_obsidian.webp',
  plat_bronze: './assets/world/plat_bronze.webp',
  plat_void: './assets/world/plat_void.webp',
} as Record<VfxAssetKey, string>;

/**
 * AAA Hand-Painted Biome Architecture & Atmospheric Depth Renderer:
 * - Renders Kling AI hand-painted Biome Platforms (Carved Gothic Bridges, Bioluminescent Mushroom
 *   Canopies, Celestial Obsidian Slabs, Riveted Clockwork Brass Gantries, Fractured Void Crystals)
 * - Seamless hand-painted floor trim along the arena ground
 * - Volumetric diagonal God Rays & gentle atmospheric light beams (replacing flat foreground stripes!)
 * - Live spinning Clockwork Gears & twinkling Biome Ambient Particles
 */
export class BiomeArtRenderer {
  public readonly staticRoot = new Container();
  public readonly dynamicRoot = new Container();
  public readonly foregroundRoot = new Container();

  private readonly staticGraphics = new Graphics();
  private readonly platformSpriteLayer = new Container();
  private readonly godRaysGraphics = new Graphics();
  private readonly dynamicGraphics = new Graphics();
  private readonly ambientGraphics = new Graphics();
  private readonly fgGraphics = new Graphics();

  private biome!: BiomeDefinition;
  private activePlatforms: PlatformRect[] = [];
  private motes: AmbientMote[] = [];
  private gearAnchors: { x: number; y: number; r: number; dir: number }[] = [];
  private time = 0;
  private platformTexLoaded = false;

  constructor() {
    VfxAssets.preloadAll();
    this.godRaysGraphics.blendMode = 'add';
    this.staticRoot.addChild(this.godRaysGraphics, this.staticGraphics, this.platformSpriteLayer);
    this.dynamicRoot.addChild(this.dynamicGraphics, this.ambientGraphics);
    this.foregroundRoot.addChild(this.fgGraphics);
    void this.ensurePlatformTextures();
  }

  private async ensurePlatformTextures(): Promise<void> {
    const keys: VfxAssetKey[] = ['plat_stone', 'plat_mushroom', 'plat_obsidian', 'plat_bronze', 'plat_void'];
    await Promise.all(
      keys.map((k) =>
        Assets.load<Texture>(PLATFORM_URLS[k]).catch(() => null),
      ),
    );
    this.platformTexLoaded = true;
    if (this.biome) {
      this.drawStaticArchitecture(this.biome, this.activePlatforms);
    }
  }

  public setupBiome(biome: BiomeDefinition, platformsOverride?: PlatformRect[]): void {
    this.biome = biome;
    this.activePlatforms = platformsOverride ?? biome.platforms;
    this.gearAnchors = [];
    this.drawStaticArchitecture(biome, this.activePlatforms);
    this.drawForegroundFraming(biome);
    this.initAmbientMotes(biome);
    if (!this.platformTexLoaded) {
      void this.ensurePlatformTextures();
    }
  }

  /**
   * Subtle bottom-lip architectural foreground depth without obstructing combat with vertical bars!
   */
  private drawForegroundFraming(b: BiomeDefinition): void {
    const g = this.fgGraphics;
    g.clear();
    const trimCol =
      b.id === 'fungal'
        ? 0x22d3ee
        : b.id === 'citadel'
          ? 0x818cf8
          : b.id === 'clockwork'
            ? 0xf59e0b
            : b.id === 'abyss'
              ? 0xf43f5e
              : 0xd4af37;

    // Subtle shadowed foreground masonry base beneath floor edge (never blocks screen center!)
    const positions = [180, 760, 1460, 2060];
    for (let i = 0; i < positions.length; i++) {
      const fx = positions[i];
      if (b.id === 'fungal') {
        g.ellipse(fx, 738, 92, 22).fill({ color: 0x120624, alpha: 0.65 });
        g.circle(fx - 26, 728, 3.2).fill({ color: 0x22d3ee, alpha: 0.45 });
        g.circle(fx + 22, 732, 2.6).fill({ color: 0xe879f9, alpha: 0.4 });
      } else if (b.id === 'clockwork') {
        g.circle(fx, 768, 72).stroke({ width: 12, color: 0x100804, alpha: 0.55 });
        g.circle(fx, 768, 42).stroke({ width: 4, color: trimCol, alpha: 0.2 });
      } else if (b.id === 'abyss') {
        g.poly([fx - 34, 770, fx, 706, fx + 34, 770]).fill({ color: 0x0b0316, alpha: 0.62 });
        g.moveTo(fx, 708).lineTo(fx + 2, 742).stroke({ width: 1.5, color: 0xd946ef, alpha: 0.32 });
      } else {
        g.poly([fx - 46, 770, fx - 30, 718, fx + 30, 718, fx + 46, 770]).fill({ color: 0x090612, alpha: 0.56 });
        g.moveTo(fx - 26, 720).lineTo(fx + 26, 720).stroke({ width: 1.5, color: trimCol, alpha: 0.24 });
      }
    }
  }

  public updateForegroundParallax(camX: number, camY: number): void {
    this.foregroundRoot.position.set(-camX * 1.18, -camY * 1.04);
  }

  private clearPlatformSprites(): void {
    while (this.platformSpriteLayer.children.length > 0) {
      const ch = this.platformSpriteLayer.removeChildAt(0);
      ch.destroy();
    }
  }

  private getPlatformTexture(key: VfxAssetKey): Texture | null {
    const cached = VfxAssets.get(key);
    if (cached) return cached;
    const url = PLATFORM_URLS[key];
    if (url && Assets.cache.has(url)) {
      return Assets.cache.get<Texture>(url);
    }
    return null;
  }

  private drawStaticArchitecture(b: BiomeDefinition, platforms: PlatformRect[]): void {
    const g = this.staticGraphics;
    g.clear();
    this.clearPlatformSprites();
    const ink = 0x120b20;

    for (const p of platforms) {
      if (p.kind === 'wall') {
        this.drawWallPillar(g, p, b, ink);
        continue;
      }

      if (!p.oneWay) {
        this.drawMainFloor(g, p, b, ink);
        continue;
      }

      // Render Hand-Painted Kling AI Platform Sprite for every floating one-way ledge!
      const key = p.kind ? PLATFORM_KIND_KEY[p.kind] : BIOME_PLATFORM_KEY[b.id];
      const tex = this.getPlatformTexture(key);

      if (tex) {
        // Subtle ambient shadow directly beneath the ledge for crisp platform readability
        g.ellipse(p.x + p.w * 0.5, p.y + p.h + 10, p.w * 0.48, 8).fill({ color: 0x05030b, alpha: 0.34 });

        const sp = new Sprite(tex);
        const targetW = p.w + 18;
        // Preserve beautiful sculpted proportions; cap underside height so stacked ledges stay readable
        const naturalH = targetW * (tex.height / Math.max(1, tex.width));
        const clampedH = Math.max(p.h + 16, Math.min(72, naturalH));
        sp.position.set(p.x - 9, p.y - 4);
        sp.width = targetW;
        sp.height = clampedH;
        this.platformSpriteLayer.addChild(sp);

        // Subtle luminous walkable rim highlight so platform edges are 100% readable mid-combat
        const edgeGlow =
          key === 'plat_mushroom'
            ? 0x67e8f9
            : key === 'plat_obsidian'
              ? 0x818cf8
              : key === 'plat_bronze'
                ? 0xfbbf24
                : key === 'plat_void'
                  ? 0xf472b6
                  : 0xf5d87a;
        g.moveTo(p.x + 6, p.y + 1)
          .lineTo(p.x + p.w - 6, p.y + 1)
          .stroke({ width: 2, color: edgeGlow, alpha: 0.58 });
      } else {
        // Minimal graceful fallback only on frame 0 before texture finishes loading
        g.roundRect(p.x, p.y, p.w, p.h, 4).fill(b.floorColor).stroke({ width: 2, color: ink });
      }
    }
  }

  private drawMainFloor(g: Graphics, p: PlatformRect, b: BiomeDefinition, ink: number): void {
    const depth = 480;
    const trimCol =
      b.id === 'fungal'
        ? 0x22d3ee
        : b.id === 'citadel'
          ? 0x818cf8
          : b.id === 'clockwork'
            ? 0xf59e0b
            : b.id === 'abyss'
              ? 0xf43f5e
              : 0xd4af37;

    // Deep atmospheric masonry foundation
    g.rect(p.x, p.y, p.w, depth).fill({ color: b.floorColor, alpha: 0.9 });
    g.rect(p.x, p.y, p.w, 38).fill({ color: 0x0b0716, alpha: 0.55 });

    // Tile our hand-painted biome ledge texture seamlessly along the top floor edge!
    const floorTex = this.getPlatformTexture(BIOME_PLATFORM_KEY[b.id]);
    if (floorTex) {
      const segW = 420;
      const segH = 66;
      for (let tx = p.x - 10; tx < p.x + p.w + 10; tx += segW - 18) {
        const sp = new Sprite(floorTex);
        sp.position.set(tx, p.y - 3);
        sp.width = segW;
        sp.height = segH;
        sp.alpha = 0.94;
        this.platformSpriteLayer.addChild(sp);
      }
    }

    // Crisp luminous ground line for pinpoint platformer landing clarity
    g.moveTo(p.x, p.y + 1).lineTo(p.x + p.w, p.y + 1).stroke({ width: 2.2, color: trimCol, alpha: 0.72 });
    g.moveTo(p.x, p.y).lineTo(p.x + p.w, p.y).stroke({ width: 1.5, color: ink, alpha: 0.85 });

    // Subtle carved masonry continuation deeper below the painted trim
    const tileW = 72;
    for (let tx = p.x; tx < p.x + p.w; tx += tileW) {
      g.moveTo(tx, p.y + 62).lineTo(tx, p.y + 102).stroke({ width: 1.4, color: ink, alpha: 0.45 });
      if (b.id === 'abyss' && Math.floor(tx / tileW) % 2 === 0) {
        g.moveTo(tx + 24, p.y + 56)
          .lineTo(tx + 32, p.y + 78)
          .lineTo(tx + 26, p.y + 98)
          .stroke({ width: 1.6, color: 0xd946ef, alpha: 0.48 });
      }
    }
  }

  private drawWallPillar(g: Graphics, p: PlatformRect, b: BiomeDefinition, ink: number): void {
    const trimCol =
      b.id === 'fungal'
        ? 0x22d3ee
        : b.id === 'citadel'
          ? 0x818cf8
          : b.id === 'clockwork'
            ? 0xf59e0b
            : b.id === 'abyss'
              ? 0xf43f5e
              : 0xd4af37;

    // Sculpted shadowed bevel stone/metal wall-jump column
    g.roundRect(p.x + 4, p.y + 4, p.w, p.h, 4).fill({ color: 0x05030b, alpha: 0.36 });
    g.roundRect(p.x, p.y, p.w, p.h, 4).fill({ color: 0x191d33, alpha: 0.96 }).stroke({ width: 2.2, color: ink });
    // Left warm highlight bevel & right shadow bevel
    g.rect(p.x + 3, p.y + 6, 4, p.h - 12).fill({ color: trimCol, alpha: 0.22 });
    g.rect(p.x + p.w - 8, p.y + 6, 5, p.h - 12).fill({ color: 0x07050f, alpha: 0.42 });

    // Ornate top & bottom filigree capitals
    g.roundRect(p.x - 5, p.y - 4, p.w + 10, 12, 3).fill(b.floorColor).stroke({ width: 2, color: trimCol });
    g.roundRect(p.x - 4, p.y + p.h - 8, p.w + 8, 10, 3).fill(b.floorColor).stroke({ width: 1.8, color: trimCol });

    // Glowing etched diamond wall-jump rune grips
    const cx = p.x + p.w * 0.5;
    for (let wy = p.y + 28; wy < p.y + p.h - 22; wy += 32) {
      g.poly([cx, wy - 5, cx + 6, wy, cx, wy + 5, cx - 6, wy]).fill({ color: trimCol, alpha: 0.72 });
      g.rect(p.x + 4, wy - 1, p.w - 8, 2).fill({ color: trimCol, alpha: 0.25 });
    }

    if (b.id === 'clockwork' && p.x > 100 && p.x < b.arenaWidth - 100) {
      this.gearAnchors.push({ x: p.x + p.w / 2, y: p.y + p.h + 14, r: 22, dir: 1 });
    }
  }

  private initAmbientMotes(b: BiomeDefinition): void {
    this.motes = [];
    const palette: Record<BiomeDefinition['id'], number[]> = {
      ossuary: [0x93c5fd, 0xfef08a, 0xf43f5e],
      fungal: [0x22d3ee, 0xe879f9, 0xa855f7],
      citadel: [0x818cf8, 0xfef08a, 0x38bdf8],
      clockwork: [0xfde047, 0xf59e0b, 0xffedd5],
      abyss: [0xf43f5e, 0xd946ef, 0x818cf8],
    };
    const colors = palette[b.id];
    for (let i = 0; i < 64; i++) {
      this.motes.push({
        x: Math.random() * b.arenaWidth,
        y: 60 + Math.random() * 635,
        vx: (Math.random() - 0.5) * 24,
        vy: b.id === 'fungal' || b.id === 'clockwork' ? -12 - Math.random() * 20 : -6 + Math.random() * 14,
        size: 1.5 + Math.random() * 3.4,
        alpha: 0.3 + Math.random() * 0.52,
        phase: Math.random() * Math.PI * 2,
        color: colors[i % colors.length],
      });
    }
  }

  public update(dt: number): void {
    this.time += dt;
    if (!this.biome) return;

    // 0. Cinematic Volumetric Diagonal God Rays breathing gently across the arena!
    this.godRaysGraphics.clear();
    const rayCol =
      this.biome.id === 'fungal'
        ? 0x22d3ee
        : this.biome.id === 'citadel'
          ? 0x93c5fd
          : this.biome.id === 'clockwork'
            ? 0xfbbf24
            : this.biome.id === 'abyss'
              ? 0xc084fc
              : 0xbae6fd;
    const rayAnchors = [240, 740, 1340, 1920];
    for (let i = 0; i < rayAnchors.length; i++) {
      const rx = rayAnchors[i];
      const breathe = 0.036 + Math.sin(this.time * 0.75 + i * 1.7) * 0.016;
      const wTop = 64 + (i % 2) * 32;
      const wBot = 175 + (i % 2) * 48;
      this.godRaysGraphics
        .poly([rx, 0, rx + wTop, 0, rx + 240 + wBot, 700, rx + 240, 700])
        .fill({ color: rayCol, alpha: breathe });
    }

    // 1. Live spinning Clockwork Gears underneath Chrono-Clockwork platforms!
    this.dynamicGraphics.clear();
    for (const gear of this.gearAnchors) {
      const rot = this.time * 1.15 * gear.dir;
      const teeth = 8;
      this.dynamicGraphics
        .circle(gear.x, gear.y, gear.r * 0.78)
        .fill({ color: 0x5c3618, alpha: 0.88 })
        .stroke({ width: 2, color: 0xd4af37 });
      this.dynamicGraphics
        .circle(gear.x, gear.y, gear.r * 0.34)
        .fill(0x1f1209)
        .stroke({ width: 1.5, color: 0xf59e0b });
      for (let t = 0; t < teeth; t++) {
        const a = rot + (t / teeth) * Math.PI * 2;
        const tx = gear.x + Math.cos(a) * gear.r;
        const ty = gear.y + Math.sin(a) * gear.r;
        this.dynamicGraphics.circle(tx, ty, 3.2).fill(0xd4af37);
      }
    }

    // 2. Drifting Biome Atmospheric Ambient Particles
    this.ambientGraphics.clear();
    for (const m of this.motes) {
      m.x += (m.vx + Math.sin(this.time * 1.4 + m.phase) * 9) * dt;
      m.y += m.vy * dt;
      if (m.x < 0) m.x += this.biome.arenaWidth;
      if (m.x > this.biome.arenaWidth) m.x -= this.biome.arenaWidth;
      if (m.y < 50) m.y = 690;
      if (m.y > 700) m.y = 70;

      const twinkle = 0.55 + Math.sin(this.time * 3.4 + m.phase) * 0.45;
      const a = m.alpha * twinkle;
      this.ambientGraphics.circle(m.x, m.y, m.size * 2.4).fill({ color: m.color, alpha: a * 0.22 });
      this.ambientGraphics.circle(m.x, m.y, m.size).fill({ color: m.color, alpha: a });
    }
  }
}
