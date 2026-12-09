import { Container, Graphics, Sprite } from 'pixi.js';
import { VfxAssetKey, VfxAssets } from './VfxAssetBank';

export interface ActiveMagicCircle {
  container: Container;
  outerSprite: Sprite | null;
  innerSprite: Sprite | null;
  shockSprite: Sprite | null;
  flareSprite: Sprite | null;
  fallbackGlow: Graphics;
  x: number;
  y: number;
  radius: number;
  tier: 1 | 2 | 3 | 4;
  life: number;
  maxLife: number;
  followPlayer: boolean;
  scaleYRatio: number;
}

const CIRCLE_KEY_BY_TIER: Record<1 | 2 | 3 | 4, VfxAssetKey> = {
  1: 'vfx_circle_t1',
  2: 'vfx_circle_t2',
  3: 'vfx_circle_t3',
  4: 'vfx_circle_t4',
};

/**
 * Hand-Painted Escalating Tier I – IV Magic Circle Renderer:
 * - Dedicated Kling AI artwork per tier:
 *   Tier I:   Slender Initiate Sigil (vfx_circle_t1)
 *   Tier II:  Double Concentric Alchemical Hexagram (vfx_circle_t2)
 *   Tier III: Triple Archmage Mandala with Crescent Moons & Spikes (vfx_circle_t3)
 *   Tier IV:  Grand Golden Celestial Astrolabe with Compass Wings (vfx_circle_t4)
 * - Supports flat ground-projected perspective rune ellipses (scaleYRatio < 1)
 * - Includes a live continuous Hold-to-Chant Aura rig that visibly morphs & expands from Tier I -> IV!
 */
export class MagicCircleRenderer {
  public readonly root = new Container();
  private circles: ActiveMagicCircle[] = [];

  // Continuous Hold-to-Chant Aura Rig
  private readonly chantGroup = new Container();
  private readonly chantGroundGroup = new Container();
  private readonly chantAuraGlow = new Graphics();
  private readonly chantBackOuter = new Sprite();
  private readonly chantBackInner = new Sprite();
  private readonly chantBackFlare = new Sprite();
  private readonly chantGroundOuter = new Sprite();
  private readonly chantGroundInner = new Sprite();
  private chantAlpha = 0;
  private chantSpin = 0;

  constructor() {
    this.chantGroup.visible = false;
    this.chantAuraGlow.blendMode = 'add';

    for (const sp of [
      this.chantBackOuter,
      this.chantBackInner,
      this.chantBackFlare,
      this.chantGroundOuter,
      this.chantGroundInner,
    ]) {
      sp.anchor.set(0.5);
      sp.blendMode = 'add';
    }

    this.chantGroundGroup.scale.set(1, 0.26);
    this.chantGroundGroup.addChild(this.chantGroundOuter, this.chantGroundInner);

    this.chantGroup.addChild(
      this.chantAuraGlow,
      this.chantGroundGroup,
      this.chantBackOuter,
      this.chantBackInner,
      this.chantBackFlare,
    );
    this.root.addChild(this.chantGroup);
  }

  public spawn(
    x: number,
    y: number,
    tier: 1 | 2 | 3 | 4,
    primaryColor: number,
    secondaryColor: number,
    radius = 54,
    duration = 0.82,
    followPlayer = false,
    scaleYRatio = 1,
  ): ActiveMagicCircle {
    VfxAssets.preloadAll();
    const container = new Container();
    container.position.set(x, y);

    const fallbackGlow = new Graphics();
    fallbackGlow.blendMode = 'add';
    fallbackGlow.circle(0, 0, radius * 1.15).fill({ color: primaryColor, alpha: 0.14 + tier * 0.03 });
    fallbackGlow.circle(0, 0, radius * 0.65).fill({ color: secondaryColor, alpha: 0.12 + tier * 0.02 });
    container.addChild(fallbackGlow);

    const circleTex = VfxAssets.get(CIRCLE_KEY_BY_TIER[tier]) ?? VfxAssets.get('vfx_magic_circle');
    const innerKey: VfxAssetKey = tier === 4 ? 'vfx_circle_t3' : tier === 3 ? 'vfx_circle_t2' : 'vfx_circle_t1';
    const innerTex = VfxAssets.get(innerKey) ?? circleTex;
    const shockTex = VfxAssets.get('vfx_shockwave');
    const flareTex = VfxAssets.get('vfx_starburst');

    let outerSprite: Sprite | null = null;
    let innerSprite: Sprite | null = null;
    let shockSprite: Sprite | null = null;
    let flareSprite: Sprite | null = null;

    if (circleTex) {
      const targetDiameter = radius * (2.15 + (tier - 1) * 0.24);
      const baseScale = targetDiameter / Math.max(1, circleTex.width);

      outerSprite = new Sprite(circleTex);
      outerSprite.anchor.set(0.5);
      outerSprite.blendMode = 'add';
      outerSprite.scale.set(baseScale);
      // Tier IV preserves gleaming antique-gold compass wings naturally; Tiers I-III tint to the spell element!
      outerSprite.tint = tier === 4 ? 0xffffff : primaryColor;
      outerSprite.alpha = 0.96;
      container.addChild(outerSprite);

      if (tier >= 2 && innerTex) {
        innerSprite = new Sprite(innerTex);
        innerSprite.anchor.set(0.5);
        innerSprite.blendMode = 'add';
        const innerScale = (targetDiameter * (tier === 4 ? 0.68 : 0.64)) / Math.max(1, innerTex.width);
        innerSprite.scale.set(innerScale);
        innerSprite.tint = tier === 4 ? primaryColor : secondaryColor;
        innerSprite.alpha = tier >= 3 ? 0.88 : 0.72;
        innerSprite.rotation = Math.PI / 6;
        container.addChild(innerSprite);
      }
    } else {
      fallbackGlow.circle(0, 0, radius).stroke({ width: 2.5, color: primaryColor, alpha: 0.85 });
    }

    if (shockTex) {
      shockSprite = new Sprite(shockTex);
      shockSprite.anchor.set(0.5);
      shockSprite.blendMode = 'add';
      const sScale = (radius * (1.85 + tier * 0.18)) / Math.max(1, shockTex.width);
      shockSprite.scale.set(sScale);
      shockSprite.tint = tier === 4 ? 0xfef08a : primaryColor;
      container.addChild(shockSprite);
    }

    if (flareTex) {
      flareSprite = new Sprite(flareTex);
      flareSprite.anchor.set(0.5);
      flareSprite.blendMode = 'add';
      const fScale = (radius * (0.85 + tier * 0.18)) / Math.max(1, flareTex.width);
      flareSprite.scale.set(fScale);
      flareSprite.tint = tier === 4 ? 0xffffff : secondaryColor;
      container.addChild(flareSprite);
    }

    this.root.addChild(container);
    const mc: ActiveMagicCircle = {
      container,
      outerSprite,
      innerSprite,
      shockSprite,
      flareSprite,
      fallbackGlow,
      x,
      y,
      radius,
      tier,
      life: duration,
      maxLife: duration,
      followPlayer,
      scaleYRatio,
    };
    this.circles.push(mc);
    return mc;
  }

  /**
   * Live continuous Hold-to-Chant Aura around Aurelius:
   * Visibly morphs & expands from Tier I Sigil -> Tier II Hexagram -> Tier III Archmage Mandala + Floor Rune
   * -> Tier IV Monumental Golden Celestial Astrolabe!
   */
  public updateChantAura(
    dt: number,
    active: boolean,
    x: number,
    y: number,
    tier: 1 | 2 | 3 | 4,
    tierSubProgress: number,
    primaryColor: number,
    secondaryColor: number,
  ): void {
    VfxAssets.preloadAll();
    if (!active) {
      this.chantAlpha = Math.max(0, this.chantAlpha - dt * 8);
      if (this.chantAlpha <= 0.01) {
        this.chantGroup.visible = false;
        return;
      }
    } else {
      this.chantAlpha = Math.min(1, this.chantAlpha + dt * 9);
      this.chantGroup.visible = true;
    }

    this.chantSpin += dt * (1.1 + tier * 0.55);
    this.chantGroup.position.set(x, y);
    this.chantGroup.alpha = this.chantAlpha;

    const pulse = 1 + Math.sin(this.chantSpin * 4.5) * (0.04 + tier * 0.015);
    const backSizes: Record<1 | 2 | 3 | 4, number> = {
      1: 78,
      2: 118,
      3: 162,
      4: 224,
    };
    const growth = 1 + Math.min(1, tierSubProgress) * 0.14;
    const targetBackDiam = backSizes[tier] * growth * pulse;

    const mainTex = VfxAssets.get(CIRCLE_KEY_BY_TIER[tier]) ?? VfxAssets.get('vfx_magic_circle');
    const innerKey: VfxAssetKey = tier === 4 ? 'vfx_circle_t3' : tier === 3 ? 'vfx_circle_t2' : 'vfx_circle_t1';
    const innerTex = VfxAssets.get(innerKey) ?? mainTex;
    const flareTex = VfxAssets.get('vfx_starburst');

    // Soft layered halo glow behind Aurelius
    this.chantAuraGlow.clear();
    const glowR = targetBackDiam * 0.56;
    this.chantAuraGlow.circle(0, -34, glowR).fill({ color: primaryColor, alpha: 0.12 + tier * 0.04 });
    if (tier >= 3) {
      this.chantAuraGlow.circle(0, -34, glowR * 0.6).fill({ color: tier === 4 ? 0xfef08a : secondaryColor, alpha: 0.16 + (tier - 2) * 0.05 });
    }
    if (tier >= 3) {
      // Reflected elemental floor pool beneath feet
      this.chantAuraGlow
        .ellipse(0, 2, targetBackDiam * 0.72, targetBackDiam * 0.17)
        .fill({ color: tier === 4 ? 0xfde047 : primaryColor, alpha: 0.22 + (tier - 2) * 0.07 });
    }

    // Back-standing Magic Circle (centered on Aurelius's torso)
    if (mainTex) {
      this.chantBackOuter.visible = true;
      if (this.chantBackOuter.texture !== mainTex) this.chantBackOuter.texture = mainTex;
      this.chantBackOuter.position.set(0, -36);
      this.chantBackOuter.scale.set(targetBackDiam / Math.max(1, mainTex.width));
      this.chantBackOuter.rotation = this.chantSpin;
      this.chantBackOuter.tint = tier === 4 ? 0xffffff : primaryColor;
      this.chantBackOuter.alpha = 0.85 + tier * 0.035;
    } else {
      this.chantBackOuter.visible = false;
    }

    if (tier >= 2 && innerTex) {
      this.chantBackInner.visible = true;
      if (this.chantBackInner.texture !== innerTex) this.chantBackInner.texture = innerTex;
      this.chantBackInner.position.set(0, -36);
      this.chantBackInner.scale.set((targetBackDiam * 0.66) / Math.max(1, innerTex.width));
      this.chantBackInner.rotation = -this.chantSpin * 1.45;
      this.chantBackInner.tint = tier === 4 ? primaryColor : secondaryColor;
      this.chantBackInner.alpha = tier >= 3 ? 0.86 : 0.65;
    } else {
      this.chantBackInner.visible = false;
    }

    if (tier >= 3 && flareTex) {
      this.chantBackFlare.visible = true;
      if (this.chantBackFlare.texture !== flareTex) this.chantBackFlare.texture = flareTex;
      this.chantBackFlare.position.set(0, -36);
      this.chantBackFlare.scale.set((targetBackDiam * (tier === 4 ? 0.65 : 0.42)) / Math.max(1, flareTex.width));
      this.chantBackFlare.rotation = this.chantSpin * 2.2;
      this.chantBackFlare.tint = tier === 4 ? 0xfef08a : secondaryColor;
      this.chantBackFlare.alpha = tier === 4 ? 0.85 : 0.48;
    } else {
      this.chantBackFlare.visible = false;
    }

    // Perspectived Ground Rune Circle beneath Aurelius's boots (unlocks visually at Tier II -> colossal at Tier IV!)
    if (tier >= 2 && mainTex) {
      this.chantGroundGroup.visible = true;
      this.chantGroundGroup.position.set(0, 2);
      const groundDiam = tier === 4 ? 290 * pulse : tier === 3 ? 215 * pulse : 140 * pulse;

      if (this.chantGroundOuter.texture !== mainTex) this.chantGroundOuter.texture = mainTex;
      this.chantGroundOuter.scale.set(groundDiam / Math.max(1, mainTex.width));
      this.chantGroundOuter.rotation = -this.chantSpin * 0.9;
      this.chantGroundOuter.tint = tier === 4 ? 0xfef08a : primaryColor;
      this.chantGroundOuter.alpha = tier === 4 ? 0.95 : tier === 3 ? 0.78 : 0.52;

      if (tier >= 3 && innerTex) {
        this.chantGroundInner.visible = true;
        if (this.chantGroundInner.texture !== innerTex) this.chantGroundInner.texture = innerTex;
        this.chantGroundInner.scale.set((groundDiam * 0.68) / Math.max(1, innerTex.width));
        this.chantGroundInner.rotation = this.chantSpin * 1.5;
        this.chantGroundInner.tint = primaryColor;
        this.chantGroundInner.alpha = 0.82;
      } else {
        this.chantGroundInner.visible = false;
      }
    } else {
      this.chantGroundGroup.visible = false;
    }
  }

  public update(dt: number, playerX: number, playerY: number): void {
    for (let i = this.circles.length - 1; i >= 0; i--) {
      const c = this.circles[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.root.removeChild(c.container);
        c.container.destroy({ children: true });
        this.circles.splice(i, 1);
        continue;
      }

      if (c.followPlayer) {
        c.container.position.set(playerX, playerY);
      }

      const progress = 1 - c.life / c.maxLife;
      const pop = Math.min(1, progress * 6.5);
      const easePop = 1 - Math.pow(1 - pop, 3);
      const fadeOut = c.life < 0.26 ? c.life / 0.26 : 1;

      const s = 0.28 + easePop * 0.72 + (c.tier === 4 ? Math.sin(progress * Math.PI) * 0.14 : 0);
      c.container.scale.set(s, s * c.scaleYRatio);
      c.container.alpha = fadeOut;

      const spin = (1.15 + c.tier * 0.42) * dt;
      if (c.outerSprite) c.outerSprite.rotation += spin;
      if (c.innerSprite) c.innerSprite.rotation -= spin * 1.48;
      if (c.shockSprite) {
        const expand = 0.42 + easePop * 1.25;
        const baseS = (c.radius * (1.85 + c.tier * 0.18)) / Math.max(1, c.shockSprite.texture.width);
        c.shockSprite.scale.set(baseS * expand);
        c.shockSprite.alpha = Math.max(0, (1 - progress * 1.45) * 0.92);
      }
      if (c.flareSprite) {
        c.flareSprite.rotation -= spin * 2.1;
        c.flareSprite.alpha = Math.max(0, (1 - progress * 1.85) * 0.95);
      }
    }
  }

  public clear(): void {
    for (const c of this.circles) {
      this.root.removeChild(c.container);
      c.container.destroy({ children: true });
    }
    this.circles = [];
    this.chantAlpha = 0;
    this.chantGroup.visible = false;
  }
}
