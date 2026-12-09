import { Assets, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { BossDefinition, StatusEffectId } from '../types';

export type EnemyKind = 'sentinel' | 'wisp' | 'hound' | 'stalker' | 'drone' | 'boss';

export interface StatusInstance {
  id: StatusEffectId;
  timer: number;
  tickTimer: number;
}

export interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  def: number;
  atk: number;
  speed: number;
  flying: boolean;
  isBoss: boolean;
  bossDef?: BossDefinition;
  ascensionRank: number;
  phase: 1 | 2;
  stagger: number;
  maxStagger: number;
  staggerBreakTimer: number;
  telegraphTimer: number;
  telegraphType: 'charge' | 'volley' | 'slam' | 'nova' | 'signature' | null;
  attackCooldown: number;
  chargeTimer: number;
  hurtFlash: number;
  crystalPrisonTimer: number;
  atkDebuffTimer: number;
  reactionCooldown: number;
  parryWindowActive: boolean;
  parryGlintPlayed: boolean;
  statuses: Map<StatusEffectId, StatusInstance>;
  container: Container;
  shadowGraphics: Graphics;
  visualHolder: Container;
  bodyGraphics: Graphics;
  animAccentGraphics: Graphics;
  hpBarGraphics: Graphics;
  telegraphGraphics: Graphics;
  bossSprite?: Sprite;
  enemySprite?: Sprite;
  shardDrop: number;
  dewDrop: number;
  expDrop: number;
}

let nextEnemyId = 1;

export class EnemyFactory {
  private static textureCache = new Map<string, Texture>();

  public static async preloadSprite(url: string): Promise<Texture | null> {
    if (this.textureCache.has(url)) return this.textureCache.get(url)!;
    try {
      const tex = await Assets.load<Texture>(url);
      this.textureCache.set(url, tex);
      return tex;
    } catch {
      return null;
    }
  }

  public static async preloadBossSprite(url: string): Promise<Texture | null> {
    return this.preloadSprite(url);
  }

  public static createRegular(
    kind: Exclude<EnemyKind, 'boss'>,
    x: number,
    y: number,
    biomeTier: number,
    worldScale = 1.0,
  ): EnemyEntity {
    const scale = (1 + (biomeTier - 1) * 0.42) * worldScale;
    const specs: Record<
      Exclude<EnemyKind, 'boss'>,
      { name: string; w: number; h: number; hp: number; def: number; atk: number; speed: number; flying: boolean }
    > = {
      sentinel: { name: 'Arcane Sentinel', w: 54, h: 78, hp: 155, def: 28, atk: 16, speed: 115, flying: false },
      wisp: { name: 'Abyssal Wisp', w: 48, h: 48, hp: 95, def: 14, atk: 14, speed: 125, flying: true },
      hound: { name: 'Cinder Hound', w: 64, h: 46, hp: 115, def: 16, atk: 18, speed: 195, flying: false },
      stalker: { name: 'Spore Stalker', w: 54, h: 64, hp: 130, def: 20, atk: 17, speed: 140, flying: false },
      drone: { name: 'Clockwork Drone', w: 52, h: 52, hp: 125, def: 34, atk: 18, speed: 135, flying: true },
    };

    const sp = specs[kind];
    const container = new Container();
    const shadowGraphics = new Graphics();
    const telegraphGraphics = new Graphics();
    const visualHolder = new Container();
    const bodyGraphics = new Graphics();
    const animAccentGraphics = new Graphics();
    const hpBarGraphics = new Graphics();

    visualHolder.addChild(bodyGraphics, animAccentGraphics);
    container.addChild(shadowGraphics, telegraphGraphics, visualHolder, hpBarGraphics);
    container.position.set(x, y);

    const ink = 0x1b102f;
    if (kind === 'sentinel') {
      // Gothic Armored Obsidian Sentinel with horned helm, glowing visor, cape, shield & blade
      bodyGraphics
        .poly([-18, -56, 14, -56, 22, -4, -22, -4])
        .fill(0x161c2e)
        .stroke({ width: 2.2, color: ink });
      bodyGraphics
        .poly([-16, -62, 16, -62, 19, -20, 0, -10, -19, -20])
        .fill(0x28354a)
        .stroke({ width: 2.4, color: ink });
      // Gold breastplate filigree & horned helmet
      bodyGraphics.poly([0, -56, 9, -42, 0, -26, -9, -42]).stroke({ width: 2, color: 0xd4af37 });
      bodyGraphics
        .poly([-14, -62, -18, -80, -6, -68, 0, -78, 6, -68, 18, -80, 14, -62])
        .fill(0x1e293b)
        .stroke({ width: 2.2, color: 0xd4af37 });
      bodyGraphics.roundRect(-9, -56, 18, 5, 2).fill(0x38bdf8);
      // Rune greatsword held right
      bodyGraphics
        .poly([18, -68, 25, -74, 29, -24, 21, -24])
        .fill(0x475569)
        .stroke({ width: 2, color: 0x38bdf8 });
      bodyGraphics.rect(14, -26, 20, 5).fill(0xd4af37).stroke({ width: 1.5, color: ink });
    } else if (kind === 'wisp') {
      // Hooded Abyssal Phantom Wisp with blazing core eye
      bodyGraphics
        .poly([0, -48, 18, -32, 14, -6, 0, 2, -14, -6, -18, -32])
        .fill(0x2e1065)
        .stroke({ width: 2.4, color: ink });
      bodyGraphics.circle(0, -26, 13).fill(0x6d28d9).stroke({ width: 2, color: 0xf472b6 });
      bodyGraphics.ellipse(0, -26, 7, 4.5).fill(0xfef08a);
      bodyGraphics.circle(0, -26, 2.5).fill(0x1b102f);
    } else if (kind === 'hound') {
      // Sleek Lupine Cinder Hound with molten ember ridge & jagged fangs
      bodyGraphics
        .poly([-28, -28, 14, -34, 26, -24, 20, -10, -22, -10])
        .fill(0x5c190c)
        .stroke({ width: 2.4, color: ink });
      // Legs
      bodyGraphics.rect(-20, -12, 7, 13).fill(0x3b1108).stroke({ width: 1.8, color: ink });
      bodyGraphics.rect(10, -12, 7, 13).fill(0x3b1108).stroke({ width: 1.8, color: ink });
      // Fierce lupine head + flame ears
      bodyGraphics
        .poly([12, -36, 22, -48, 27, -34, 34, -26, 24, -18, 12, -22])
        .fill(0x9a3412)
        .stroke({ width: 2.2, color: ink });
      bodyGraphics.circle(23, -29, 3.2).fill(0xfde047);
      // Glowing ember spine
      bodyGraphics.poly([-18, -30, -8, -42, 0, -32, 8, -42, 14, -32]).fill(0xff5722);
    } else if (kind === 'stalker') {
      // Bioluminescent Fungal Stalker with glowing crystal mushroom cap
      bodyGraphics
        .poly([-12, -38, 12, -38, 15, 0, -15, 0])
        .fill(0x271b4a)
        .stroke({ width: 2.2, color: ink });
      bodyGraphics
        .poly([-30, -36, -20, -58, 0, -66, 20, -58, 30, -36, 0, -30])
        .fill(0x5b21b6)
        .stroke({ width: 2.4, color: 0x22d3ee });
      // Bioluminescent spots on cap
      bodyGraphics.circle(-12, -48, 4).fill(0x22d3ee);
      bodyGraphics.circle(6, -54, 5).fill(0xe879f9);
      bodyGraphics.circle(16, -44, 3.5).fill(0x22d3ee);
      // Glowing eyes underneath gills
      bodyGraphics.circle(-5, -24, 3.2).fill(0x67e8f9);
      bodyGraphics.circle(5, -24, 3.2).fill(0x67e8f9);
    } else {
      // Brass & Gold Chrono Clockwork Drone
      bodyGraphics.circle(0, -26, 20).fill(0x78350f).stroke({ width: 2.6, color: 0xd4af37 });
      bodyGraphics.circle(0, -26, 12).fill(0x1f2937).stroke({ width: 2, color: 0xf59e0b });
      bodyGraphics.circle(0, -26, 5.5).fill(0xfde047);
    }

    const maxHp = Math.round(sp.hp * scale);
    const entity: EnemyEntity = {
      id: nextEnemyId++,
      kind,
      name: sp.name,
      x,
      y,
      vx: 0,
      vy: 0,
      w: sp.w,
      h: sp.h,
      facing: -1,
      hp: maxHp,
      maxHp,
      def: Math.round(sp.def * (1 + (biomeTier - 1) * 0.25)),
      atk: Math.round(sp.atk * scale),
      speed: sp.speed,
      flying: sp.flying,
      isBoss: false,
      ascensionRank: 1,
      phase: 1,
      stagger: 0,
      maxStagger: 100,
      staggerBreakTimer: 0,
      telegraphTimer: 0,
      telegraphType: null,
      attackCooldown: 1.2 + Math.random() * 1.2,
      chargeTimer: 0,
      hurtFlash: 0,
      crystalPrisonTimer: 0,
      atkDebuffTimer: 0,
      reactionCooldown: 0,
      parryWindowActive: false,
      parryGlintPlayed: false,
      statuses: new Map(),
      container,
      shadowGraphics,
      visualHolder,
      bodyGraphics,
      animAccentGraphics,
      hpBarGraphics,
      telegraphGraphics,
      shardDrop: Math.round(45 + biomeTier * 20),
      dewDrop: 2 + biomeTier,
      expDrop: Math.round(52 * scale),
    };

    // Load matching Kling AI transparent Bestiary WebP sprite (faces left by default -> scale.x = -facing)
    const spriteUrl = `./assets/enemies/enemy_${kind}.webp`;
    const targetH = kind === 'sentinel' ? 92 : kind === 'stalker' ? 76 : kind === 'hound' ? 62 : 68;
    const attachEnemySprite = (tex: Texture) => {
      if (container.destroyed) return;
      bodyGraphics.clear();
      const spImg = new Sprite(tex);
      spImg.anchor.set(0.5, 0.96);
      const s = targetH / Math.max(1, tex.height);
      // Since Bestiary sprites face left by default, flip local scale.x so +facing looks right cleanly!
      spImg.scale.set(-s, s);
      visualHolder.addChildAt(spImg, 0);
      entity.enemySprite = spImg;
    };
    const cached = this.textureCache.get(spriteUrl);
    if (cached) {
      attachEnemySprite(cached);
    } else {
      void this.preloadSprite(spriteUrl).then((tex) => {
        if (tex) attachEnemySprite(tex);
      });
    }

    return entity;
  }

  public static createBoss(bossDef: BossDefinition, x: number, y: number, ascensionRank = 1): EnemyEntity {
    const container = new Container();
    const shadowGraphics = new Graphics();
    const telegraphGraphics = new Graphics();
    const visualHolder = new Container();
    const bodyGraphics = new Graphics();
    const animAccentGraphics = new Graphics();
    const hpBarGraphics = new Graphics();

    visualHolder.addChild(bodyGraphics, animAccentGraphics);
    container.addChild(shadowGraphics, telegraphGraphics, visualHolder, hpBarGraphics);
    container.position.set(x, y);

    // Subtle glowing ground-anchored fallback until full-body cutout texture finishes loading
    bodyGraphics.circle(0, -96, 58).fill({ color: bossDef.primaryColor, alpha: 0.7 }).stroke({ width: 3, color: 0xd4af37 });

    const bossTargetHeight = 212; // Towering, majestic Hollow Knight / Anime Boss scale!
    const attachBossSprite = (tex: Texture) => {
      if (container.destroyed) return;
      bodyGraphics.clear();
      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 0.96);
      const scale = bossTargetHeight / Math.max(1, tex.height);
      sp.scale.set(scale);
      visualHolder.addChildAt(sp, 0);
      entity.bossSprite = sp;
    };

    const cachedTex = this.textureCache.get(bossDef.spriteAsset);

    const entity: EnemyEntity = {
      id: nextEnemyId++,
      kind: 'boss',
      name: bossDef.name,
      x,
      y,
      vx: 0,
      vy: 0,
      w: 118,
      h: 196,
      facing: -1,
      hp: bossDef.maxHp,
      maxHp: bossDef.maxHp,
      def: bossDef.def,
      atk: bossDef.atk,
      speed: bossDef.speed,
      flying: bossDef.pattern === 'matriarch' || bossDef.pattern === 'archmage' || bossDef.pattern === 'sovereign',
      isBoss: true,
      bossDef,
      ascensionRank,
      phase: 1,
      stagger: 0,
      maxStagger: bossDef.maxStagger,
      staggerBreakTimer: 0,
      telegraphTimer: 0,
      telegraphType: null,
      attackCooldown: 1.6,
      chargeTimer: 0,
      hurtFlash: 0,
      crystalPrisonTimer: 0,
      atkDebuffTimer: 0,
      reactionCooldown: 0,
      parryWindowActive: false,
      parryGlintPlayed: false,
      statuses: new Map(),
      container,
      shadowGraphics,
      visualHolder,
      bodyGraphics,
      animAccentGraphics,
      hpBarGraphics,
      telegraphGraphics,
      shardDrop: bossDef.shardReward,
      dewDrop: bossDef.dewReward,
      expDrop: bossDef.expReward,
    };

    if (cachedTex) {
      attachBossSprite(cachedTex);
    } else {
      void this.preloadBossSprite(bossDef.spriteAsset).then((tex) => {
        if (tex) attachBossSprite(tex);
      });
    }

    return entity;
  }
}

export function drawEnemyOverlay(e: EnemyEntity, time: number): void {
  // Ground Contact Shadow
  e.shadowGraphics.clear();
  const shadowY = e.flying ? 18 : 2;
  const shadowRx = e.isBoss ? 68 : e.w * 0.48;
  e.shadowGraphics.ellipse(0, shadowY, shadowRx, e.isBoss ? 12 : 6).fill({ color: 0x05020b, alpha: e.flying ? 0.34 : 0.55 });

  // Living breathing, facing flip, charge lunge tilt & hit recoil!
  const breathe = 1 + Math.sin(time * (e.isBoss ? 3.2 : 5) + e.id) * 0.032;
  const lungeTilt = e.chargeTimer > 0 ? 0.14 * e.facing : Math.max(-0.08, Math.min(0.08, e.vx * 0.00025));
  e.visualHolder.scale.set(e.facing * (e.hurtFlash > 0 ? 1.06 : 1), breathe);
  e.visualHolder.rotation = lungeTilt;
  if (e.isBoss && e.bossSprite) {
    e.bossSprite.tint =
      e.hurtFlash > 0
        ? 0xffdddd
        : e.statuses.has('freeze') || e.crystalPrisonTimer > 0
          ? 0xa5f3fc
          : e.staggerBreakTimer > 0
            ? 0xfef08a
            : e.statuses.has('burn')
              ? 0xffd7ba
              : 0xffffff;
  } else if (e.enemySprite) {
    e.enemySprite.tint =
      e.hurtFlash > 0
        ? 0xffcccc
        : e.statuses.has('freeze') || e.crystalPrisonTimer > 0
          ? 0xa5f3fc
          : e.statuses.has('cursed')
            ? 0xe9d5ff
            : 0xffffff;
  }

  // Per-enemy live animated accents (only when fallback procedural body is visible)
  e.animAccentGraphics.clear();
  if (!e.isBoss && !e.enemySprite) {
    if (e.kind === 'wisp') {
      const flap = Math.sin(time * 14 + e.id) * 10;
      e.animAccentGraphics
        .poly([-14, -26, -34, -36 + flap, -24, -14 + flap * 0.5])
        .fill({ color: 0xc084fc, alpha: 0.72 })
        .poly([14, -26, 34, -36 + flap, 24, -14 + flap * 0.5])
        .fill({ color: 0xc084fc, alpha: 0.72 });
    } else if (e.kind === 'drone') {
      // Rotating brass clockwork gear teeth around drone!
      for (let t = 0; t < 8; t++) {
        const a = time * 3.5 + (t / 8) * Math.PI * 2;
        const tx = Math.cos(a) * 23;
        const ty = -26 + Math.sin(a) * 23;
        e.animAccentGraphics.circle(tx, ty, 3.6).fill(0xd4af37);
      }
    } else if (e.kind === 'hound') {
      const flick = Math.sin(time * 22 + e.id) * 5;
      e.animAccentGraphics
        .poly([-24, -24, -44, -34 + flick, -32, -16])
        .fill({ color: 0xff5722, alpha: 0.85 })
        .poly([-26, -24, -38, -30 + flick * 0.5, -30, -19])
        .fill({ color: 0xfde047, alpha: 0.9 });
    }
  }

  // Golden 0.55s Telegraph Warning Sigil + Blazing Sekiro/Nine-Sols Perfect Parry Glint + Phase II Aura
  e.telegraphGraphics.clear();
  const cy = -e.h * 0.52;
  if (e.parryWindowActive) {
    // Unmistakable BLAZING GOLDEN CROSS-STAR PARRY GLINT — press Wand Slash (Z) now!
    const r = (e.isBoss ? 124 : 52) + Math.sin(time * 42) * 8;
    const gx = e.facing * (e.isBoss ? 34 : 18);
    const gy = cy - (e.isBoss ? 18 : 6);
    const starLong = e.isBoss ? 68 : 34;
    const starShort = e.isBoss ? 14 : 8;
    e.telegraphGraphics.circle(0, cy, r).stroke({ width: e.isBoss ? 5.2 : 3.4, color: 0xfef08a, alpha: 0.98 });
    e.telegraphGraphics.circle(0, cy, r * 0.8).stroke({ width: 2.8, color: 0xf59e0b, alpha: 0.9 });
    // Radiant 4-point Golden Cross-Star Flare
    e.telegraphGraphics
      .poly([
        gx, gy - starLong,
        gx + starShort, gy - starShort,
        gx + starLong, gy,
        gx + starShort, gy + starShort,
        gx, gy + starLong,
        gx - starShort, gy + starShort,
        gx - starLong, gy,
        gx - starShort, gy - starShort,
      ])
      .fill({ color: 0xfde047, alpha: 0.88 })
      .stroke({ width: 2, color: 0xffffff, alpha: 0.98 });
    e.telegraphGraphics.circle(gx, gy, e.isBoss ? 15 : 8).fill({ color: 0xffffff, alpha: 0.96 });
  } else if (e.telegraphTimer > 0) {
    const r = (e.isBoss ? 112 : 42) + Math.sin(time * 30) * 6;
    e.telegraphGraphics.circle(0, cy, r).stroke({ width: e.isBoss ? 4.5 : 3, color: 0xfde047, alpha: 0.95 });
    e.telegraphGraphics.circle(0, cy, r * 0.82).stroke({ width: 2.2, color: 0xff5722, alpha: 0.85 });
    for (let k = 0; k < 6; k++) {
      const a = time * 4 + (k / 6) * Math.PI * 2;
      e.telegraphGraphics
        .moveTo(Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8))
        .lineTo(Math.cos(a) * (r + 10), cy + Math.sin(a) * (r + 10))
        .stroke({ width: 2.4, color: 0xfef08a, alpha: 0.9 });
    }
  } else if (e.staggerBreakTimer > 0) {
    e.telegraphGraphics
      .circle(0, cy, e.isBoss ? 104 : 38)
      .fill({ color: 0xfef08a, alpha: 0.14 })
      .stroke({ width: 3.5, color: 0xffffff, alpha: 0.92 });
  } else if (e.phase === 2 && e.isBoss) {
    const pulse = 104 + Math.sin(time * 7) * 6;
    e.telegraphGraphics.circle(0, cy, pulse).fill({ color: 0xf43f5e, alpha: 0.12 });
    e.telegraphGraphics.circle(0, cy, pulse).stroke({ width: 3, color: 0xf43f5e, alpha: 0.85 });
    e.telegraphGraphics.circle(0, cy, pulse - 10).stroke({ width: 1.8, color: 0xfde047, alpha: 0.72 });
  }

  // ==================== VISUAL ELEMENTAL STATUS EFFECTS DIRECTLY ON ENEMY BODY ====================
  const rx = e.w * 0.48;
  const ry = e.h * 0.44;

  // 1. BURN: Flickering crimson-gold flame tongues clinging to body
  if (e.statuses.has('burn')) {
    for (let f = 0; f < 4; f++) {
      const phase = time * 11 + f * 1.7 + e.id;
      const fx = Math.sin(phase * 0.7) * rx * 0.8;
      const fy = -8 - ((phase * 14) % Math.max(24, e.h * 0.75));
      const fh = 12 + Math.sin(phase * 1.8) * 5;
      e.telegraphGraphics
        .poly([fx - 5, fy, fx, fy - fh, fx + 5, fy, fx, fy + 4])
        .fill({ color: 0xff5722, alpha: 0.82 });
      e.telegraphGraphics
        .poly([fx - 2.5, fy - 1, fx, fy - fh * 0.65, fx + 2.5, fy - 1])
        .fill({ color: 0xfef08a, alpha: 0.92 });
    }
  }

  // 2. WET: Falling shimmering sapphire water droplets & aqua halo
  if (e.statuses.has('wet')) {
    e.telegraphGraphics.ellipse(0, 1, rx * 0.95, 5).fill({ color: 0x06b6d4, alpha: 0.34 });
    for (let d = 0; d < 3; d++) {
      const p = ((time * 1.6 + d * 0.33 + e.id * 0.1) % 1);
      const dx = (d - 1) * rx * 0.65;
      const dy = -e.h * 0.85 + p * e.h * 0.82;
      e.telegraphGraphics.circle(dx, dy, 3.2).fill({ color: 0x38bdf8, alpha: 0.85 * (1 - p * 0.4) });
      e.telegraphGraphics.circle(dx - 0.8, dy - 1, 1.2).fill({ color: 0xffffff, alpha: 0.85 });
    }
  }

  // 3. SHOCK: Crackling miniature violet-gold lightning zigzags dancing across body
  if (e.statuses.has('shock')) {
    const seed = Math.floor(time * 16) + e.id;
    const x0 = ((seed * 37) % 21 - 10) * (rx / 10);
    const y0 = cy - ry * 0.6;
    const xm = -x0 * 0.6;
    const ym = cy;
    const x1 = x0 * 0.8;
    const y1 = cy + ry * 0.55;
    e.telegraphGraphics
      .moveTo(x0, y0)
      .lineTo(xm, ym)
      .lineTo(x1, y1)
      .stroke({ width: 3.6, color: 0xa855f7, alpha: 0.72 });
    e.telegraphGraphics
      .moveTo(x0, y0)
      .lineTo(xm, ym)
      .lineTo(x1, y1)
      .stroke({ width: 1.6, color: 0xfef08a, alpha: 0.96 });
  }

  // 4. FRACTURE: Jagged golden-amber armor crack lines
  if (e.statuses.has('fracture')) {
    e.telegraphGraphics
      .moveTo(-rx * 0.55, cy - 12)
      .lineTo(-4, cy - 2)
      .lineTo(rx * 0.5, cy - 14)
      .moveTo(-4, cy - 2)
      .lineTo(8, cy + 16)
      .stroke({ width: 2.6, color: 0xf59e0b, alpha: 0.92 });
    e.telegraphGraphics
      .moveTo(-4, cy - 2)
      .lineTo(8, cy + 16)
      .stroke({ width: 1.2, color: 0xfef08a, alpha: 0.95 });
  }

  // 5. CURSED: Swirling dark violet-magenta eclipse aura
  if (e.statuses.has('cursed')) {
    const ca = time * 4.5 + e.id;
    e.telegraphGraphics.ellipse(0, cy, rx * 1.12, ry * 0.34).stroke({ width: 2.2, color: 0x9333ea, alpha: 0.78 });
    for (let k = 0; k < 3; k++) {
      const a = ca + (k * Math.PI * 2) / 3;
      e.telegraphGraphics
        .circle(Math.cos(a) * rx * 1.12, cy + Math.sin(a) * ry * 0.34, 3.8)
        .fill({ color: 0xf472b6, alpha: 0.92 });
    }
  }

  // 6. FREEZE / CRYSTAL PRISON: Shimmering faceted translucent ice-crystal cage!
  if (e.crystalPrisonTimer > 0 || e.statuses.has('freeze')) {
    const cw = e.w * 0.68;
    const chTop = -e.h - 14;
    e.telegraphGraphics
      .poly([0, chTop, cw, cy - 10, cw * 0.82, 8, -cw * 0.82, 8, -cw, cy - 10])
      .fill({ color: 0x38bdf8, alpha: 0.36 })
      .stroke({ width: 2.8, color: 0xe0f2fe, alpha: 0.96 });
    // Internal glossy crystal facet reflection lines
    e.telegraphGraphics
      .moveTo(0, chTop)
      .lineTo(cw * 0.25, cy)
      .lineTo(-cw * 0.4, 6)
      .moveTo(-cw, cy - 10)
      .lineTo(cw * 0.25, cy)
      .stroke({ width: 1.5, color: 0xffffff, alpha: 0.72 });
  }

  // 7. STUN / STAGGER BREAK: Orbiting golden 4-point stars above enemy head!
  if (e.statuses.has('stun') || e.staggerBreakTimer > 0) {
    const headY = -e.h - 14;
    for (let s = 0; s < 3; s++) {
      const a = time * 5.2 + (s * Math.PI * 2) / 3;
      const sx = Math.cos(a) * (e.isBoss ? 44 : 22);
      const sy = headY + Math.sin(a) * 8;
      e.telegraphGraphics
        .poly([sx, sy - 6, sx + 2, sy - 2, sx + 6, sy, sx + 2, sy + 2, sx, sy + 6, sx - 2, sy + 2, sx - 6, sy, sx - 2, sy - 2])
        .fill({ color: 0xfef08a, alpha: 0.95 })
        .stroke({ width: 1, color: 0xffffff, alpha: 0.9 });
    }
  }

  // Overhead HP bar for regular enemies + active elemental status pips
  e.hpBarGraphics.clear();
  if (!e.isBoss) {
    const barW = 54;
    const yOff = -e.h - 14;
    e.hpBarGraphics.rect(-barW / 2, yOff, barW, 6.5).fill(0x161026).stroke({ width: 1.4, color: 0xd4af37 });
    const ratio = Math.max(0, e.hp / e.maxHp);
    e.hpBarGraphics.rect(-barW / 2 + 1, yOff + 1, (barW - 2) * ratio, 4.5).fill(0xef4444);
  }

  let sx = -((e.statuses.size - 1) * 11) / 2;
  const sy = e.isBoss ? -e.h - 24 : -e.h - 24;
  const statusColors: Record<StatusEffectId, number> = {
    burn: 0xff5722,
    wet: 0x00bcd4,
    shock: 0xfde047,
    gale: 0x10b981,
    fracture: 0xf59e0b,
    cursed: 0xf472b6,
    freeze: 0x67e8f9,
    stun: 0xffffff,
  };
  for (const st of e.statuses.keys()) {
    e.hpBarGraphics.circle(sx, sy, 4.5).fill(statusColors[st]).stroke({ width: 1.4, color: 0x1b102f });
    sx += 11;
  }

  e.container.alpha = e.hurtFlash > 0 && !e.isBoss ? 0.65 : 1;
}
