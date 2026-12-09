import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { ElementId } from '../types';
import { VfxAssetKey, VfxAssets } from './VfxAssetBank';

export type ProjectileShape =
  | 'orb'
  | 'lance'
  | 'wave'
  | 'bolt'
  | 'cutter'
  | 'spike'
  | 'tendril'
  | 'scythe'
  | 'monolith'
  | 'vortex'
  | 'zone';

interface LightningArc {
  points: { x: number; y: number }[];
  branches: { x: number; y: number }[][];
  color: number;
  glow: number;
  life: number;
  maxLife: number;
  width: number;
}

interface BeamEffect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  colA: number;
  colB: number;
  life: number;
  maxLife: number;
}

interface DashGhost {
  x: number;
  y: number;
  facing: 1 | -1;
  color: number;
  life: number;
  maxLife: number;
}

interface HitSpark {
  x: number;
  y: number;
  angle: number;
  length: number;
  color: number;
  life: number;
  maxLife: number;
}

interface SmokePuff {
  sprite: Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotSpeed: number;
  startScale: number;
  endScale: number;
  startAlpha: number;
  life: number;
  maxLife: number;
}

interface PaintedBurst {
  sprite: Sprite;
  shockSprite: Sprite | null;
  flareSprite: Sprite | null;
  x: number;
  y: number;
  baseScale: number;
  rotSpeed: number;
  life: number;
  maxLife: number;
}

interface CataclysmEffect {
  element: ElementId;
  container: Container;
  sprite: Sprite;
  blackCore: Graphics | null;
  x: number;
  y: number;
  startX: number;
  startY: number;
  facing: 1 | -1;
  baseScale: number;
  life: number;
  maxLife: number;
  impactTriggered: boolean;
  smokeAccum: number;
}

export interface RenderableBossHazard {
  kind: 'delayed_blast' | 'black_hole' | 'time_slow' | 'clock_beam';
  x: number;
  y: number;
  radius: number;
  angle: number;
  timer: number;
  maxTimer: number;
  color: number;
}

export interface RenderableShadowClone {
  x: number;
  y: number;
  timer: number;
}

export interface RenderableProjectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: number;
  glowColor: number;
  shape: ProjectileShape;
  isZone: boolean;
  isVortex: boolean;
}

const FLOOR_Y = 700;

/**
 * AAA Hand-Painted Anime Combat VFX Engine:
 * - Layered Ground Shadow & Reflected Elemental Light Pools underneath projectiles & explosions
 * - Real volumetric billowing anime Smoke, Ash, Mist & Spore Puffs (vfx_smoke.webp)
 * - Hand-painted additive Sprite Projectiles (Pyro Lance, Hydro Wave, Electro Bolt, Aero Crescent, Umbra Orb, Fusion Vortex)
 * - Hand-painted Anime Fire/Energy Explosions, Shockwave Rings & Prismatic Starbursts on impact
 * - Forked branching lightning bolts & helical Plasma Railgun beams
 */
export class SpellVfxRenderer {
  public readonly root = new Container();
  private readonly shadowLayer = new Graphics();
  private readonly smokeLayer = new Container();
  private readonly hazardSolidLayer = new Container();
  private readonly hazardAddLayer = new Container();
  private readonly solidProjLayer = new Container();
  private readonly additiveProjLayer = new Container();
  private readonly cataclysmLayer = new Container();
  private readonly burstLayer = new Container();
  private readonly fxOverlay = new Graphics();

  private lightnings: LightningArc[] = [];
  private beams: BeamEffect[] = [];
  private ghosts: DashGhost[] = [];
  private sparks: HitSpark[] = [];
  private smokes: SmokePuff[] = [];
  private bursts: PaintedBurst[] = [];
  private cataclysms: CataclysmEffect[] = [];

  // Reusable sprite pools for active projectiles & boss hazards (zero GC churn at 60 FPS!)
  private additiveSpritePool: Sprite[] = [];
  private solidSpritePool: Sprite[] = [];
  private hazardAddPool: Sprite[] = [];
  private hazardDarkOverlay = new Graphics();
  private smokeEmitAccum = 0;

  constructor() {
    this.fxOverlay.blendMode = 'add';
    this.hazardSolidLayer.addChild(this.hazardDarkOverlay);
    this.root.addChild(
      this.shadowLayer,
      this.smokeLayer,
      this.hazardSolidLayer,
      this.hazardAddLayer,
      this.solidProjLayer,
      this.additiveProjLayer,
      this.cataclysmLayer,
      this.burstLayer,
      this.fxOverlay,
    );
  }

  public spawnSmokePuff(
    x: number,
    y: number,
    tint = 0x2a243d,
    size = 46,
    alpha = 0.56,
    vx = 0,
    vy = -38,
    duration = 0.55,
  ): void {
    if (this.smokes.length > 72) return;
    const tex = VfxAssets.get('vfx_smoke');
    if (!tex) return;
    const sp = new Sprite(tex);
    sp.anchor.set(0.5);
    sp.position.set(x, y);
    sp.tint = tint;
    sp.rotation = Math.random() * Math.PI * 2;
    const startScale = (size * 0.52) / Math.max(1, tex.width);
    const endScale = (size * 1.45) / Math.max(1, tex.width);
    sp.scale.set(startScale);
    sp.alpha = alpha;
    this.smokeLayer.addChild(sp);
    this.smokes.push({
      sprite: sp,
      x,
      y,
      vx,
      vy,
      rotSpeed: (Math.random() - 0.5) * 2.2,
      startScale,
      endScale,
      startAlpha: alpha,
      life: duration,
      maxLife: duration,
    });
  }

  public spawnLightning(x1: number, y1: number, x2: number, y2: number, color = 0xa855f7, glow = 0xfde047, width = 3.8): void {
    const segs = 9;
    const pts: { x: number; y: number }[] = [{ x: x1, y: y1 }];
    const branches: { x: number; y: number }[][] = [];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      const jitter = (Math.random() - 0.5) * Math.min(54, len * 0.2);
      const px = x1 + dx * t + nx * jitter;
      const py = y1 + dy * t + ny * jitter;
      pts.push({ x: px, y: py });
      if (i > 1 && i < segs - 1 && Math.random() < 0.6) {
        const side = Math.random() < 0.5 ? 1 : -1;
        const bLen = 18 + Math.random() * 30;
        const mx = px + (dx / len) * bLen * 0.45 + nx * side * bLen * 0.6;
        const my = py + (dy / len) * bLen * 0.45 + ny * side * bLen * 0.6;
        const ex = mx + (dx / len) * bLen * 0.5 + nx * side * bLen * 0.45;
        const ey = my + (dy / len) * bLen * 0.5 + ny * side * bLen * 0.45;
        branches.push([{ x: px, y: py }, { x: mx, y: my }, { x: ex, y: ey }]);
      }
    }
    pts.push({ x: x2, y: y2 });
    this.lightnings.push({ points: pts, branches, color, glow, life: 0.26, maxLife: 0.26, width });
    this.spawnImpactBurst(x2, y2, color, glow, 52);
  }

  public spawnBeam(x1: number, y1: number, x2: number, y2: number, colA = 0xff5722, colB = 0xfde047): void {
    this.beams.push({ x1, y1, x2, y2, colA, colB, life: 0.5, maxLife: 0.5 });
    this.spawnImpactBurst(x1, y1, colA, colB, 86);
    for (let i = 0; i < 4; i++) {
      const t = i * 0.22;
      this.spawnSmokePuff(
        x1 + (x2 - x1) * t,
        y1 + (y2 - y1) * t + (Math.random() - 0.5) * 24,
        0x2a243d,
        64,
        0.48,
        (Math.random() - 0.5) * 40,
        -35 - Math.random() * 25,
        0.65,
      );
    }
  }

  public spawnDashGhost(x: number, y: number, facing: 1 | -1, color = 0x38bdf8): void {
    this.ghosts.push({ x, y, facing, color, life: 0.25, maxLife: 0.25 });
    // Kick up soft anime dust-smoke at Aurelius's boots!
    this.spawnSmokePuff(
      x - facing * 14,
      y - 4,
      0x475569,
      36,
      0.42,
      -facing * (45 + Math.random() * 35),
      -18 - Math.random() * 18,
      0.38,
    );
  }

  public spawnImpactBurst(x: number, y: number, color = 0xfef08a, glow = 0xffffff, radius = 56): void {
    if (this.bursts.length > 26) return;
    const expTex = VfxAssets.get('vfx_explosion');
    const shockTex = VfxAssets.get('vfx_shockwave');
    const flareTex = VfxAssets.get('vfx_starburst');

    // Billowing dark ash/smoke cloud behind the bright explosion for realistic depth & contrast!
    const smokeCount = radius >= 65 ? 3 : 2;
    for (let i = 0; i < smokeCount; i++) {
      this.spawnSmokePuff(
        x + (Math.random() - 0.5) * radius * 0.45,
        y + (Math.random() - 0.5) * radius * 0.35,
        0x221d33,
        radius * (0.9 + Math.random() * 0.45),
        0.58,
        (Math.random() - 0.5) * 65,
        -32 - Math.random() * 44,
        0.55 + Math.random() * 0.25,
      );
    }

    if (!expTex) return;
    const sp = new Sprite(expTex);
    sp.anchor.set(0.5);
    sp.position.set(x, y);
    sp.blendMode = 'add';
    sp.rotation = Math.random() * Math.PI * 2;
    // Keep natural fiery orange-gold on Pyro; tint gracefully for other elements!
    sp.tint = color === 0xff5722 || color === 0xf97316 ? 0xffffff : color;
    const baseScale = (radius * 2.15) / Math.max(1, expTex.width);
    sp.scale.set(baseScale * 0.35);
    this.burstLayer.addChild(sp);

    let shockSprite: Sprite | null = null;
    if (shockTex) {
      shockSprite = new Sprite(shockTex);
      shockSprite.anchor.set(0.5);
      shockSprite.position.set(x, y);
      shockSprite.blendMode = 'add';
      shockSprite.tint = glow;
      shockSprite.scale.set((radius * 0.8) / Math.max(1, shockTex.width));
      this.burstLayer.addChild(shockSprite);
    }

    let flareSprite: Sprite | null = null;
    if (flareTex) {
      flareSprite = new Sprite(flareTex);
      flareSprite.anchor.set(0.5);
      flareSprite.position.set(x, y);
      flareSprite.blendMode = 'add';
      flareSprite.tint = 0xffffff;
      flareSprite.rotation = Math.random() * Math.PI;
      flareSprite.scale.set((radius * 1.45) / Math.max(1, flareTex.width));
      this.burstLayer.addChild(flareSprite);
    }

    this.bursts.push({
      sprite: sp,
      shockSprite,
      flareSprite,
      x,
      y,
      baseScale,
      rotSpeed: (Math.random() - 0.5) * 2.5,
      life: 0.34,
      maxLife: 0.34,
    });
  }

  public spawnHitSparks(x: number, y: number, color = 0xfef08a, count = 6): void {
    this.spawnImpactBurst(x, y, color, 0xffffff, 38 + count * 3.5);
    for (let i = 0; i < count; i++) {
      this.sparks.push({
        x,
        y,
        angle: Math.random() * Math.PI * 2,
        length: 26 + Math.random() * 38,
        color: i % 2 === 0 ? 0xffffff : color,
        life: 0.19,
        maxLife: 0.19,
      });
    }
  }

  /**
   * Manifest a Colossal Hand-Painted Tier IV Elemental Cataclysm VFX:
   * - Pyro:    Crimson Inferno towering spiral fire pillar
   * - Hydro:   Leviathan Deluge surging coiled water geyser
   * - Electro: Judgement Tempest blinding sky-to-ground lightning pillar
   * - Aero:    Tempest Requiem emerald razor-blade cyclone
   * - Geo:     Meteor Shatter plummeting molten golden crystal meteor
   * - Umbra:   Void Singularity cosmic black-hole accretion vortex
   */
  public spawnCataclysm(
    element: ElementId,
    targetX: number,
    targetY: number,
    facing: 1 | -1 = 1,
    scale = 1.0,
    duration?: number,
  ): void {
    VfxAssets.preloadAll();
    const keyMap: Record<ElementId, VfxAssetKey> = {
      pyro: 'vfx_t4_pyro',
      hydro: 'vfx_t4_hydro',
      electro: 'vfx_t4_electro',
      aero: 'vfx_t4_aero',
      geo: 'vfx_t4_geo',
      umbra: 'vfx_t4_umbra',
    };
    const tex = VfxAssets.get(keyMap[element]);
    if (!tex) return;

    const container = new Container();
    let blackCore: Graphics | null = null;
    if (element === 'umbra') {
      blackCore = new Graphics();
      blackCore.circle(0, 0, 62 * scale).fill({ color: 0x05020d, alpha: 0.94 });
      blackCore.circle(0, 0, 74 * scale).stroke({ width: 4, color: 0xf472b6, alpha: 0.6 });
      container.addChild(blackCore);
    }

    const sp = new Sprite(tex);
    sp.blendMode = 'add';

    let desiredSize = 420 * scale;
    let startX = targetX;
    let startY = targetY;
    let maxLife = duration ?? 1.45;

    if (element === 'pyro' || element === 'hydro' || element === 'aero') {
      sp.anchor.set(0.5, 0.94);
      desiredSize = (element === 'pyro' ? 460 : element === 'hydro' ? 430 : 410) * scale;
      maxLife = duration ?? 1.5;
    } else if (element === 'electro') {
      sp.anchor.set(0.5, 0.95);
      desiredSize = 540 * scale;
      maxLife = duration ?? 1.15;
    } else if (element === 'geo') {
      sp.anchor.set(0.58, 0.72);
      desiredSize = 440 * scale;
      // Meteor art streaks downward-right natively; flip X when facing left!
      startX = targetX - facing * 280;
      startY = targetY - 380;
      maxLife = duration ?? 1.28;
    } else {
      // Umbra Void Singularity suspended in mid-air
      sp.anchor.set(0.5, 0.5);
      desiredSize = 360 * scale;
      maxLife = duration ?? 1.7;
    }

    const baseScale = desiredSize / Math.max(1, tex.width);
    sp.scale.set(baseScale * (element === 'geo' ? facing : 1), baseScale);
    container.addChild(sp);
    container.position.set(startX, startY);
    this.cataclysmLayer.addChild(container);

    this.cataclysms.push({
      element,
      container,
      sprite: sp,
      blackCore,
      x: targetX,
      y: targetY,
      startX,
      startY,
      facing,
      baseScale,
      life: maxLife,
      maxLife,
      impactTriggered: false,
      smokeAccum: 0,
    });
  }

  public clear(): void {
    this.lightnings = [];
    this.beams = [];
    this.ghosts = [];
    this.sparks = [];
    for (const s of this.smokes) {
      this.smokeLayer.removeChild(s.sprite);
      s.sprite.destroy();
    }
    this.smokes = [];
    for (const b of this.bursts) {
      this.burstLayer.removeChild(b.sprite);
      b.sprite.destroy();
      if (b.shockSprite) {
        this.burstLayer.removeChild(b.shockSprite);
        b.shockSprite.destroy();
      }
      if (b.flareSprite) {
        this.burstLayer.removeChild(b.flareSprite);
        b.flareSprite.destroy();
      }
    }
    this.bursts = [];
    for (const cat of this.cataclysms) {
      this.cataclysmLayer.removeChild(cat.container);
      cat.container.destroy({ children: true });
    }
    this.cataclysms = [];
    for (const sp of this.additiveSpritePool) sp.visible = false;
    for (const sp of this.solidSpritePool) sp.visible = false;
    for (const sp of this.hazardAddPool) sp.visible = false;
    this.hazardDarkOverlay.clear();
  }

  private getPooledSprite(pool: Sprite[], parent: Container, additive: boolean, idx: number): Sprite {
    while (pool.length <= idx) {
      const s = new Sprite();
      s.anchor.set(0.5);
      if (additive) s.blendMode = 'add';
      s.visible = false;
      parent.addChild(s);
      pool.push(s);
    }
    const sp = pool[idx];
    sp.visible = true;
    return sp;
  }

  private resolveProjectileTexture(p: RenderableProjectile): { tex: Texture | null; solid: boolean; key: VfxAssetKey } {
    let key: VfxAssetKey = 'vfx_starburst';
    let solid = false;
    if (p.isVortex || p.shape === 'vortex') {
      key = 'vfx_vortex';
    } else if (p.isZone || p.shape === 'zone') {
      key = 'vfx_magic_circle';
    } else if (p.shape === 'lance') {
      key = 'vfx_pyro_lance';
    } else if (p.shape === 'wave') {
      key = 'vfx_hydro_wave';
    } else if (p.shape === 'bolt') {
      key = 'vfx_electro_bolt';
    } else if (p.shape === 'cutter') {
      key = 'vfx_aero_cutter';
    } else if (p.shape === 'tendril' || p.shape === 'scythe') {
      key = 'vfx_umbra_orb';
    } else if (p.shape === 'spike' || p.shape === 'monolith') {
      key = 'prop_geo_monolith';
      solid = true;
    } else {
      key = 'vfx_umbra_orb';
    }
    return { tex: VfxAssets.get(key), solid, key };
  }

  public updateAndDraw(
    dt: number,
    time: number,
    projectiles: RenderableProjectile[],
    bossHazards: RenderableBossHazard[] = [],
    shadowClones: RenderableShadowClone[] = [],
  ): void {
    this.shadowLayer.clear();
    this.hazardDarkOverlay.clear();
    this.fxOverlay.clear();
    this.smokeEmitAccum += dt;
    const emitTrailSmoke = this.smokeEmitAccum >= 0.055;
    if (emitTrailSmoke) this.smokeEmitAccum = 0;

    // 1. Update Volumetric Billowing Smoke / Ash / Mist Puffs
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const sm = this.smokes[i];
      sm.life -= dt;
      if (sm.life <= 0) {
        this.smokeLayer.removeChild(sm.sprite);
        sm.sprite.destroy();
        this.smokes.splice(i, 1);
        continue;
      }
      const prog = 1 - sm.life / sm.maxLife;
      const ease = 1 - Math.pow(1 - prog, 2.2);
      sm.x += sm.vx * dt;
      sm.y += sm.vy * dt;
      sm.vx *= 0.94;
      sm.vy *= 0.96;
      sm.sprite.position.set(sm.x, sm.y);
      sm.sprite.rotation += sm.rotSpeed * dt;
      const sc = sm.startScale + (sm.endScale - sm.startScale) * ease;
      sm.sprite.scale.set(sc);
      sm.sprite.alpha = sm.startAlpha * (1 - prog * prog);
    }

    // 2. Update Hand-Painted Anime Explosion Bursts & Shockwaves
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.burstLayer.removeChild(b.sprite);
        b.sprite.destroy();
        if (b.shockSprite) {
          this.burstLayer.removeChild(b.shockSprite);
          b.shockSprite.destroy();
        }
        if (b.flareSprite) {
          this.burstLayer.removeChild(b.flareSprite);
          b.flareSprite.destroy();
        }
        this.bursts.splice(i, 1);
        continue;
      }
      const p = 1 - b.life / b.maxLife;
      const ease = 1 - Math.pow(1 - p, 3);
      b.sprite.scale.set(b.baseScale * (0.42 + ease * 0.85));
      b.sprite.alpha = Math.min(1, (1 - p) * 1.45);
      b.sprite.rotation += b.rotSpeed * dt;

      // Ground light splash under explosion!
      const hAbove = Math.max(0, FLOOR_Y - b.y);
      if (hAbove < 280) {
        const gScale = 1 - hAbove / 280;
        this.shadowLayer
          .ellipse(b.x, FLOOR_Y - 2, 72 * gScale * (0.6 + ease * 0.7), 12 * gScale)
          .fill({ color: b.sprite.tint === 0xffffff ? 0xf97316 : (b.sprite.tint as number), alpha: 0.28 * (1 - p) * gScale });
      }

      if (b.shockSprite) {
        const sc = b.baseScale * (0.55 + ease * 1.35);
        b.shockSprite.scale.set(sc);
        b.shockSprite.alpha = Math.max(0, (1 - p) * 0.9);
      }
      if (b.flareSprite) {
        b.flareSprite.scale.set(b.baseScale * (0.85 - p * 0.35));
        b.flareSprite.alpha = Math.max(0, (1 - p * 1.6));
      }
    }

    // 2B. Update Colossal Tier IV Cataclysm Manifestations!
    for (let i = this.cataclysms.length - 1; i >= 0; i--) {
      const cat = this.cataclysms[i];
      cat.life -= dt;
      if (cat.life <= 0) {
        this.cataclysmLayer.removeChild(cat.container);
        cat.container.destroy({ children: true });
        this.cataclysms.splice(i, 1);
        continue;
      }

      const prog = 1 - cat.life / cat.maxLife;
      const fadeOut = prog > 0.72 ? Math.max(0, (1 - prog) / 0.28) : 1;
      cat.smokeAccum += dt;

      if (cat.element === 'pyro') {
        const rise = Math.min(1, prog * 5.8);
        const ease = 1 - Math.pow(1 - rise, 3);
        const flicker = 1 + Math.sin(time * 38 + i) * 0.06;
        cat.container.position.set(cat.x, cat.y);
        cat.sprite.scale.set(cat.baseScale * (0.72 + ease * 0.36) * flicker, cat.baseScale * (0.2 + ease * 0.92));
        cat.container.alpha = fadeOut;
        this.shadowLayer
          .ellipse(cat.x, FLOOR_Y - 2, 165 * ease, 24 * ease)
          .fill({ color: 0xff5722, alpha: 0.42 * fadeOut });
        if (cat.smokeAccum >= 0.08 && prog < 0.78) {
          cat.smokeAccum = 0;
          this.spawnSmokePuff(
            cat.x + (Math.random() - 0.5) * 140,
            cat.y - 25 - Math.random() * 140,
            0x29171c,
            88,
            0.52,
            (Math.random() - 0.5) * 70,
            -95 - Math.random() * 65,
            0.68,
          );
        }
      } else if (cat.element === 'hydro') {
        const surge = Math.min(1, prog * 5.2);
        const ease = 1 - Math.pow(1 - surge, 3);
        const wave = 1 + Math.sin(time * 24) * 0.05;
        cat.container.position.set(cat.x, cat.y);
        cat.sprite.scale.set(cat.baseScale * (0.68 + ease * 0.42) * wave, cat.baseScale * (0.18 + ease * 0.94));
        cat.container.alpha = fadeOut;
        this.shadowLayer
          .ellipse(cat.x, FLOOR_Y - 2, 180 * ease, 26 * ease)
          .fill({ color: 0x06b6d4, alpha: 0.38 * fadeOut });
        if (cat.smokeAccum >= 0.09 && prog < 0.75) {
          cat.smokeAccum = 0;
          this.spawnSmokePuff(
            cat.x + (Math.random() - 0.5) * 150,
            cat.y - 24,
            0xbae6fd,
            78,
            0.44,
            (Math.random() - 0.5) * 130,
            -55 - Math.random() * 45,
            0.62,
          );
        }
      } else if (cat.element === 'electro') {
        const flash = 0.78 + Math.abs(Math.sin(time * 58)) * 0.25;
        const widen = 0.85 + Math.min(1, prog * 8) * 0.35;
        cat.container.position.set(cat.x, cat.y);
        cat.sprite.scale.set(cat.baseScale * widen * (0.9 + Math.sin(time * 45) * 0.1), cat.baseScale * 1.15);
        cat.container.alpha = fadeOut * flash;
        this.shadowLayer
          .ellipse(cat.x, FLOOR_Y - 2, 195 * widen, 28)
          .fill({ color: 0xa855f7, alpha: 0.46 * fadeOut });
        this.shadowLayer
          .ellipse(cat.x, FLOOR_Y - 2, 110 * widen, 16)
          .fill({ color: 0xfef08a, alpha: 0.5 * fadeOut });
        if (cat.smokeAccum >= 0.14 && prog < 0.65) {
          cat.smokeAccum = 0;
          this.spawnLightning(
            cat.x + (Math.random() - 0.5) * 40,
            cat.y - 420,
            cat.x + (Math.random() - 0.5) * 190,
            cat.y - 8,
            0xa855f7,
            0xfde047,
            4.2,
          );
        }
      } else if (cat.element === 'aero') {
        const rise = Math.min(1, prog * 5.0);
        const ease = 1 - Math.pow(1 - rise, 3);
        const sway = Math.sin(time * 22) * 0.08;
        cat.container.position.set(cat.x + Math.sin(time * 16) * 12, cat.y);
        cat.sprite.scale.set(cat.baseScale * (0.7 + ease * 0.44) * (1 + sway), cat.baseScale * (0.35 + ease * 0.76));
        cat.container.alpha = fadeOut;
        this.shadowLayer
          .ellipse(cat.x, FLOOR_Y - 2, 170 * ease, 22 * ease)
          .fill({ color: 0x10b981, alpha: 0.34 * fadeOut });
        if (cat.smokeAccum >= 0.08 && prog < 0.76) {
          cat.smokeAccum = 0;
          this.spawnSmokePuff(
            cat.x + (Math.random() - 0.5) * 160,
            cat.y - 35 - Math.random() * 140,
            0xa7f3d0,
            72,
            0.38,
            (Math.random() - 0.5) * 160,
            -75 - Math.random() * 55,
            0.55,
          );
        }
      } else if (cat.element === 'geo') {
        const impactAt = 0.34;
        if (prog < impactAt) {
          const t = prog / impactAt;
          const easeIn = t * t;
          const cx = cat.startX + (cat.x - cat.startX) * easeIn;
          const cy = cat.startY + (cat.y - cat.startY) * easeIn;
          cat.container.position.set(cx, cy);
          cat.sprite.scale.set(cat.baseScale * cat.facing * (0.78 + t * 0.34), cat.baseScale * (0.78 + t * 0.34));
          cat.container.alpha = Math.min(1, t * 4);
          this.shadowLayer
            .ellipse(cat.x, FLOOR_Y - 2, 50 + t * 145, 10 + t * 20)
            .fill({ color: 0xf59e0b, alpha: 0.16 + t * 0.3 });
        } else {
          if (!cat.impactTriggered) {
            cat.impactTriggered = true;
            this.spawnImpactBurst(cat.x, cat.y - 18, 0xf59e0b, 0xfef08a, 145);
            for (let k = 0; k < 7; k++) {
              this.spawnSmokePuff(
                cat.x + (Math.random() - 0.5) * 160,
                cat.y - 12,
                0x6b4c26,
                110,
                0.62,
                (Math.random() - 0.5) * 210,
                -65 - Math.random() * 85,
                0.82,
              );
            }
          }
          const post = (prog - impactAt) / (1 - impactAt);
          cat.container.position.set(cat.x, cat.y);
          cat.sprite.scale.set(
            cat.baseScale * cat.facing * (1.12 + post * 0.22),
            cat.baseScale * (1.12 - post * 0.25),
          );
          cat.container.alpha = Math.max(0, 1 - post * 1.15);
          this.shadowLayer
            .ellipse(cat.x, FLOOR_Y - 2, 200 * (1 - post * 0.3), 28)
            .fill({ color: 0xf59e0b, alpha: 0.45 * (1 - post) });
        }
      } else {
        // Umbra Void Singularity: accelerates rotation & expands, then implodes in cosmic burst!
        const grow = Math.min(1, prog * 3.8);
        const ease = 1 - Math.pow(1 - grow, 3);
        const implode = prog > 0.82 ? Math.max(0.08, 1 - (prog - 0.82) / 0.18) : 1;
        cat.container.position.set(cat.x, cat.y);
        cat.sprite.rotation += dt * (2.6 + prog * 7.5);
        const sc = cat.baseScale * (0.45 + ease * 0.72) * implode;
        cat.sprite.scale.set(sc);
        if (cat.blackCore) {
          cat.blackCore.scale.set((0.45 + ease * 0.72) * implode);
        }
        cat.container.alpha = prog > 0.9 ? Math.max(0, (1 - prog) / 0.1) : 0.98;
        this.shadowLayer
          .ellipse(cat.x, FLOOR_Y - 2, 160 * ease * implode, 22 * ease)
          .fill({ color: 0x6366f1, alpha: 0.4 * implode });
        if (!cat.impactTriggered && prog >= 0.82) {
          cat.impactTriggered = true;
          this.spawnImpactBurst(cat.x, cat.y, 0x6366f1, 0xf472b6, 138);
        }
      }
    }

    // 3. Render Hand-Painted Projectiles + Dynamic Floor Shadow/Glow + Organic Trail Smoke!
    let addIdx = 0;
    let solIdx = 0;
    for (const p of projectiles) {
      const ang = Math.atan2(p.vy, p.vx);
      const { tex, solid, key } = this.resolveProjectileTexture(p);

      // Floor Shadow + Elemental Reflected Light Pool directly below projectile!
      const hAbove = Math.max(0, FLOOR_Y - p.y);
      if (hAbove < 320) {
        const factor = Math.max(0.15, 1 - hAbove / 320);
        const rw = Math.max(22, p.radius * 1.75) * factor;
        const rh = Math.max(5, p.radius * 0.32) * factor;
        this.shadowLayer.ellipse(p.x, FLOOR_Y - 1, rw * 1.15, rh * 1.25).fill({ color: 0x05030d, alpha: 0.34 * factor });
        this.shadowLayer.ellipse(p.x, FLOOR_Y - 2, rw, rh).fill({ color: p.color, alpha: 0.26 * factor });
      }

      // Organic Trailing Smoke / Mist / Shadow Wisps!
      if (emitTrailSmoke) {
        const smokeCol =
          p.shape === 'wave'
            ? 0x93c5fd
            : p.shape === 'cutter'
              ? 0x6ee7b7
              : p.shape === 'tendril' || p.shape === 'scythe'
                ? 0x3b0764
                : p.shape === 'spike' || p.shape === 'monolith'
                  ? 0x78552b
                  : 0x262038;
        const smAlpha = p.shape === 'wave' || p.shape === 'cutter' ? 0.36 : 0.44;
        this.spawnSmokePuff(
          p.x - Math.cos(ang) * p.radius * 0.7 + (Math.random() - 0.5) * 10,
          p.y - Math.sin(ang) * p.radius * 0.7 + (Math.random() - 0.5) * 10,
          smokeCol,
          Math.max(26, p.radius * 1.35),
          smAlpha,
          -p.vx * 0.08 + (Math.random() - 0.5) * 24,
          -22 - Math.random() * 22,
          0.36,
        );
      }

      if (tex) {
        const sp = solid
          ? this.getPooledSprite(this.solidSpritePool, this.solidProjLayer, false, solIdx++)
          : this.getPooledSprite(this.additiveSpritePool, this.additiveProjLayer, true, addIdx++);
        if (sp.texture !== tex) sp.texture = tex;
        sp.position.set(p.x, p.y);

        const pulse = 1 + Math.sin(time * 18 + p.x * 0.04) * 0.07;
        if (p.isVortex || p.shape === 'vortex') {
          const d = p.radius * 2.55 * pulse;
          sp.scale.set(d / Math.max(1, tex.width));
          sp.rotation = time * 6.5;
          sp.tint = 0xffffff;
          sp.alpha = 0.94;
        } else if (p.isZone || p.shape === 'zone') {
          const d = p.radius * 2.35 * pulse;
          sp.scale.set(d / Math.max(1, tex.width));
          sp.rotation = time * 2.4;
          sp.tint = p.color;
          sp.alpha = 0.88;
        } else if (solid) {
          const h = p.shape === 'monolith' ? p.radius * 3.4 : p.radius * 2.8;
          const sc = h / Math.max(1, tex.height);
          sp.scale.set(sc);
          sp.rotation = 0;
          sp.tint = 0xffffff;
          sp.alpha = 0.98;
        } else if (p.shape === 'scythe') {
          const d = p.radius * 2.85;
          sp.scale.set(d / Math.max(1, tex.width));
          sp.rotation = time * 14;
          sp.tint = 0xffffff;
          sp.alpha = 0.96;
        } else if (p.shape === 'wave') {
          const d = p.radius * 3.4 * pulse;
          const dir = p.vx >= 0 ? 1 : -1;
          sp.scale.set((d / Math.max(1, tex.width)) * dir, d / Math.max(1, tex.width));
          sp.rotation = 0;
          sp.tint = 0xffffff;
          sp.alpha = 0.96;
        } else if (p.shape === 'lance' || p.shape === 'bolt' || p.shape === 'cutter' || p.shape === 'tendril') {
          const len = p.radius * (p.shape === 'bolt' ? 4.4 : 3.9) * pulse;
          sp.scale.set(len / Math.max(1, tex.width));
          sp.rotation = ang;
          // Natural full painted colors for dedicated element textures!
          const keepNatural =
            key === 'vfx_pyro_lance' ||
            key === 'vfx_hydro_wave' ||
            key === 'vfx_electro_bolt' ||
            key === 'vfx_aero_cutter' ||
            key === 'vfx_umbra_orb';
          sp.tint = keepNatural ? 0xffffff : p.color;
          sp.alpha = 0.98;
        } else {
          // Energy Orbs (Enemy & Friendly) — glowing spinning orb tinted cleanly to projectile color!
          const d = p.radius * 2.8 * pulse;
          sp.scale.set(d / Math.max(1, tex.width));
          sp.rotation = ang + time * 5;
          sp.tint = p.color;
          sp.alpha = 0.95;
        }

        // Secondary blazing white core gleam on bright projectiles
        const flareTex = VfxAssets.get('vfx_starburst');
        if (flareTex && !solid && !p.isZone && !p.isVortex) {
          const core = this.getPooledSprite(this.additiveSpritePool, this.additiveProjLayer, true, addIdx++);
          if (core.texture !== flareTex) core.texture = flareTex;
          core.position.set(p.x + Math.cos(ang) * p.radius * 0.45, p.y + Math.sin(ang) * p.radius * 0.45);
          core.scale.set((p.radius * 1.45) / Math.max(1, flareTex.width));
          core.rotation = time * 4;
          core.tint = p.glowColor;
          core.alpha = 0.72;
        }
      }
    }

    // Hide unused pooled sprites
    for (let i = addIdx; i < this.additiveSpritePool.length; i++) this.additiveSpritePool[i].visible = false;
    for (let i = solIdx; i < this.solidSpritePool.length; i++) this.solidSpritePool[i].visible = false;

    const g = this.fxOverlay;

    // 3B. Hand-Painted Boss Signature Hazards & Shadow Clones (Replaces ALL stiff wireframe lasers/circles!)
    let hazIdx = 0;
    const placeHazSprite = (
      key: VfxAssetKey,
      x: number,
      y: number,
      scaleX: number,
      scaleY: number,
      rot: number,
      tint: number,
      alpha: number,
      ax = 0.5,
      ay = 0.5,
    ) => {
      const tex = VfxAssets.get(key);
      if (!tex) return;
      const sp = this.getPooledSprite(this.hazardAddPool, this.hazardAddLayer, true, hazIdx++);
      if (sp.texture !== tex) sp.texture = tex;
      sp.anchor.set(ax, ay);
      sp.position.set(x, y);
      sp.scale.set(scaleX / Math.max(1, tex.width), scaleY / Math.max(1, tex.height));
      sp.rotation = rot;
      sp.tint = tint;
      sp.alpha = alpha;
    };

    for (const cl of shadowClones) {
      const pulse = 1 + Math.sin(time * 22) * 0.1;
      placeHazSprite('vfx_umbra_orb', cl.x, cl.y - 28, 72 * pulse, 72 * pulse, time * 5, 0xffffff, 0.92);
      placeHazSprite('vfx_circle_t1', cl.x, cl.y - 28, 86 * pulse, 86 * pulse, -time * 4, 0xf472b6, 0.78);
      if (emitTrailSmoke && Math.random() < 0.45) {
        this.spawnSmokePuff(cl.x, cl.y - 24, 0x3b0764, 42, 0.42, (Math.random() - 0.5) * 24, -36, 0.42);
      }
    }

    for (const bh of bossHazards) {
      const prog = 1 - bh.timer / Math.max(0.01, bh.maxTimer);

      if (bh.kind === 'clock_beam') {
        // CHRONOS: Ornate Golden Temporal Energy Beam — Painted Astrolabe Emitter + Energy Stream + Tapered Helices + Impact Smoke!
        const len = 480;
        const cosA = Math.cos(bh.angle);
        const sinA = Math.sin(bh.angle);
        const bx = bh.x + cosA * len;
        const by = bh.y + sinA * len;
        const nx = -sinA;
        const ny = cosA;
        const fade = Math.min(1, prog * 8) * Math.min(1, bh.timer * 4.5);
        const pulse = 1 + Math.sin(time * 34) * 0.12;

        // 1) Spinning Golden Astrolabe Emitter right at Chronos's core
        placeHazSprite('vfx_circle_t4', bh.x, bh.y, 132 * pulse, 132 * pulse, time * 3.8, 0xffffff, 0.88 * fade);
        placeHazSprite('vfx_starburst', bh.x, bh.y, 118 * pulse, 118 * pulse, -time * 5.2, 0xfef08a, 0.95 * fade);

        // 2) Flowing hand-painted additive energy lance streams tiled & pulsing along the beam!
        const segs = 3;
        for (let s = 0; s < segs; s++) {
          const frac = ((s / segs) + (time * 1.9) % (1 / segs));
          const sx = bh.x + cosA * (frac * len);
          const sy = bh.y + sinA * (frac * len);
          const segAlpha = Math.sin(Math.min(1, frac) * Math.PI) * 0.92 * fade;
          placeHazSprite(
            s % 2 === 0 ? 'vfx_electro_bolt' : 'vfx_pyro_lance',
            sx,
            sy,
            235,
            (54 + Math.sin(time * 26 + s) * 10) * pulse,
            bh.angle,
            0xfde047,
            segAlpha,
          );
        }

        // 3) Soft tapered radiant plasma core (polygon beam tapers cleanly from emitter to fiery tip — never a flat box!)
        const wStart = 18 * pulse;
        const wMid = 13 * pulse;
        const wTip = 4;
        const mx = bh.x + cosA * (len * 0.55);
        const my = bh.y + sinA * (len * 0.55);
        g.poly([
          bh.x + nx * wStart * 1.9, bh.y + ny * wStart * 1.9,
          mx + nx * wMid * 1.7, my + ny * wMid * 1.7,
          bx + nx * wTip, by + ny * wTip,
          bx - nx * wTip, by - ny * wTip,
          mx - nx * wMid * 1.7, my - ny * wMid * 1.7,
          bh.x - nx * wStart * 1.9, bh.y - ny * wStart * 1.9,
        ]).fill({ color: 0xf59e0b, alpha: 0.24 * fade });

        g.poly([
          bh.x + nx * wStart * 0.52, bh.y + ny * wStart * 0.52,
          mx + nx * wMid * 0.45, my + ny * wMid * 0.45,
          bx, by,
          mx - nx * wMid * 0.45, my - ny * wMid * 0.45,
          bh.x - nx * wStart * 0.52, bh.y - ny * wStart * 0.52,
        ]).fill({ color: 0xffffff, alpha: 0.88 * fade });

        // 4) Dual undulating golden temporal plasma helices coiling around the beam
        const steps = 18;
        for (const phaseOff of [0, Math.PI]) {
          g.moveTo(bh.x, bh.y);
          for (let s = 1; s <= steps; s++) {
            const t = s / steps;
            const env = Math.sin(t * Math.PI);
            const amp = Math.sin(t * Math.PI * 5 - time * 28 + phaseOff) * 18 * env * pulse;
            g.lineTo(bh.x + cosA * (t * len) + nx * amp, bh.y + sinA * (t * len) + ny * amp);
          }
          g.stroke({ width: phaseOff === 0 ? 3.2 : 2.0, color: phaseOff === 0 ? 0xfef08a : 0xf59e0b, alpha: 0.82 * fade });
        }

        // 5) Glowing starburst tip + billowing sparks/smoke along floor sweep!
        placeHazSprite('vfx_starburst', bx, by, 72 * pulse, 72 * pulse, time * 8, 0xfde047, 0.86 * fade);
        if (emitTrailSmoke) {
          const rFrac = 0.25 + Math.random() * 0.7;
          this.spawnSmokePuff(
            bh.x + cosA * (len * rFrac),
            bh.y + sinA * (len * rFrac),
            0x784414,
            44,
            0.34 * fade,
            nx * (Math.random() - 0.5) * 45,
            -30 - Math.random() * 25,
            0.42,
          );
        }
      } else if (bh.kind === 'time_slow') {
        // CHRONOS: Counter-Rotating Golden Clockwork Mandala Temporal Field (no plain wireframe circle!)
        const pulse = 1 + Math.sin(time * 5.5) * 0.04;
        const d = bh.radius * 2.18 * pulse;
        const fade = Math.min(1, prog * 5) * Math.min(1, bh.timer * 2.5);
        this.shadowLayer
          .ellipse(bh.x, FLOOR_Y - 2, bh.radius * 1.05, 18)
          .fill({ color: 0xf59e0b, alpha: 0.26 * fade });
        placeHazSprite('vfx_circle_t3', bh.x, bh.y, d, d, time * 0.85, 0xf59e0b, 0.62 * fade);
        placeHazSprite('vfx_circle_t2', bh.x, bh.y, d * 0.68, d * 0.68, -time * 1.35, 0xfef08a, 0.56 * fade);
        if (emitTrailSmoke && Math.random() < 0.35) {
          this.spawnSmokePuff(
            bh.x + (Math.random() - 0.5) * bh.radius * 1.2,
            bh.y + (Math.random() - 0.5) * bh.radius * 0.6,
            0xb45309,
            56,
            0.22 * fade,
            (Math.random() - 0.5) * 18,
            -18,
            0.65,
          );
        }
      } else if (bh.kind === 'delayed_blast') {
        // VALERIUS: Painted Spinning Astral Detonation Seal intensifying toward blast!
        const d = bh.radius * 2.25;
        const spin = time * (2.2 + prog * 6);
        this.shadowLayer
          .ellipse(bh.x, FLOOR_Y - 2, bh.radius * 1.05, 16)
          .fill({ color: bh.color, alpha: 0.24 + prog * 0.28 });
        placeHazSprite('vfx_circle_t3', bh.x, bh.y, d, d * 0.36, spin, bh.color, 0.88);
        placeHazSprite('vfx_circle_t1', bh.x, bh.y, d * (0.25 + prog * 0.78), d * 0.36 * (0.25 + prog * 0.78), -spin * 1.5, 0xfef08a, 0.94);
        placeHazSprite('vfx_starburst', bh.x, bh.y, 44 + prog * 76, 44 + prog * 76, spin * 2, 0xffffff, 0.65 + prog * 0.35);
      } else if (bh.kind === 'black_hole') {
        // NYXARA: Real Kling AI Cosmic Singularity Black Hole Vortex (vfx_t4_umbra)!
        const pulse = 1 + Math.sin(time * 9) * 0.06;
        const fade = Math.min(1, prog * 6) * Math.min(1, bh.timer * 3);
        const coreR = bh.radius * 0.62 * pulse;
        this.hazardDarkOverlay.circle(bh.x, bh.y, coreR).fill({ color: 0x05020d, alpha: 0.94 * fade });
        this.shadowLayer
          .ellipse(bh.x, FLOOR_Y - 2, bh.radius * 1.6, 18)
          .fill({ color: 0x9333ea, alpha: 0.3 * fade });
        const d = bh.radius * 3.4 * pulse;
        placeHazSprite('vfx_t4_umbra', bh.x, bh.y, d, d, time * 3.6, 0xffffff, 0.95 * fade);
        placeHazSprite('vfx_shockwave', bh.x, bh.y, d * 0.78, d * 0.78, -time * 2.2, 0xf43f5e, 0.55 * fade);
        if (emitTrailSmoke && Math.random() < 0.45) {
          const ang = Math.random() * Math.PI * 2;
          const dist = bh.radius * 1.5;
          this.spawnSmokePuff(
            bh.x + Math.cos(ang) * dist,
            bh.y + Math.sin(ang) * dist,
            0x4c1d95,
            48,
            0.4 * fade,
            -Math.cos(ang) * 75,
            -Math.sin(ang) * 75,
            0.42,
          );
        }
      }
    }

    // 4. Organic Tapered Dash Wind-Crescent Smears (replaces stiff horizontal white/purple lines!)
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const gh = this.ghosts[i];
      gh.life -= dt;
      if (gh.life <= 0) {
        this.ghosts.splice(i, 1);
        continue;
      }
      const p = gh.life / gh.maxLife;
      const f = gh.facing;
      // Soft glowing tapered comet wisps instead of rigid rectangular lines!
      for (let s = 0; s < 3; s++) {
        const sy = gh.y - 54 + s * 16;
        const tail = (36 + s * 10) * (1.25 - p * 0.4);
        const halfH = (4.5 - s * 0.8) * p;
        g.poly([
          gh.x + 12 * f, sy,
          gh.x - 4 * f, sy - halfH,
          gh.x - tail * f, sy,
          gh.x - 4 * f, sy + halfH,
        ]).fill({ color: s === 1 ? 0xffffff : gh.color, alpha: p * 0.42 });
      }
    }

    // 5. Forked Branching Lightning Bolts
    for (let i = this.lightnings.length - 1; i >= 0; i--) {
      const l = this.lightnings[i];
      l.life -= dt;
      if (l.life <= 0) {
        this.lightnings.splice(i, 1);
        continue;
      }
      const a = l.life / l.maxLife;
      const drawPath = (pts: { x: number; y: number }[], w: number, col: number, alpha: number) => {
        if (pts.length < 2) return;
        g.moveTo(pts[0].x, pts[0].y);
        for (let k = 1; k < pts.length; k++) g.lineTo(pts[k].x, pts[k].y);
        g.stroke({ width: w, color: col, alpha });
      };
      drawPath(l.points, l.width * 4.2, l.color, a * 0.42);
      drawPath(l.points, l.width * 1.7, l.glow, a * 0.95);
      drawPath(l.points, Math.max(1.8, l.width * 0.78), 0xffffff, a);
      for (const br of l.branches) {
        drawPath(br, l.width * 1.9, l.color, a * 0.48);
        drawPath(br, Math.max(1.2, l.width * 0.7), 0xffffff, a * 0.88);
      }
    }

    // 6. Tapered Painted Plasma Railgun & Dimensional Cross-Slash Beams (zero rigid boxy lines!)
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.beams.splice(i, 1);
        continue;
      }
      const a = b.life / b.maxLife;
      const dx = b.x2 - b.x1;
      const dy = b.y2 - b.y1;
      const len = Math.max(1, Math.hypot(dx, dy));
      const ang = Math.atan2(dy, dx);
      const nx = -dy / len;
      const ny = dx / len;
      const mx = (b.x1 + b.x2) * 0.5;
      const my = (b.y1 + b.y2) * 0.5;

      // Painted plasma burst streams along beam
      placeHazSprite('vfx_starburst', b.x1, b.y1, 130 * a, 130 * a, time * 7, b.colB, a * 0.95);
      placeHazSprite('vfx_electro_bolt', mx, my, len * 0.95, 92 * a, ang, b.colB, a * 0.92);
      placeHazSprite('vfx_pyro_lance', mx, my, len * 0.85, 68 * a, ang, b.colA, a * 0.78);

      // Tapered outer plasma halo & blazing white core ribbon
      const wOuter = 36 * a;
      const wCore = 12 * a;
      g.poly([
        b.x1, b.y1,
        mx + nx * wOuter, my + ny * wOuter,
        b.x2, b.y2,
        mx - nx * wOuter, my - ny * wOuter,
      ]).fill({ color: b.colA, alpha: a * 0.34 });
      g.poly([
        b.x1, b.y1,
        mx + nx * wCore, my + ny * wCore,
        b.x2, b.y2,
        mx - nx * wCore, my - ny * wCore,
      ]).fill({ color: 0xffffff, alpha: a * 0.94 });

      // Dual swirling plasma helices
      const steps = 20;
      for (const phaseOff of [0, Math.PI]) {
        g.moveTo(b.x1, b.y1);
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const env = Math.sin(t * Math.PI);
          const amp = Math.sin(t * Math.PI * 6 - time * 36 + phaseOff) * (20 * a * env);
          g.lineTo(b.x1 + dx * t + nx * amp, b.y1 + dy * t + ny * amp);
        }
        g.stroke({ width: 3.4 * a, color: phaseOff === 0 ? 0xffffff : b.colB, alpha: a * 0.9 });
      }
    }

    // Hide unused boss-hazard pooled sprites
    for (let i = hazIdx; i < this.hazardAddPool.length; i++) this.hazardAddPool[i].visible = false;

    // 7. Directional Anime Hit Sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      const p = 1 - sp.life / sp.maxLife;
      const r0 = p * 22;
      const r1 = r0 + sp.length * (1 - p * 0.42);
      g.moveTo(sp.x + Math.cos(sp.angle) * r0, sp.y + Math.sin(sp.angle) * r0)
        .lineTo(sp.x + Math.cos(sp.angle) * r1, sp.y + Math.sin(sp.angle) * r1)
        .stroke({ width: 3.4 * (1 - p * 0.5), color: sp.color, alpha: 1 - p });
    }
  }
}
