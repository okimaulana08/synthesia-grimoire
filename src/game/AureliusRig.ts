import { Assets, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { EquipmentDefinition, SlashDirection } from '../types';
import { VfxAssets } from './VfxAssetBank';

export interface AureliusVisualConfig {
  wand: EquipmentDefinition;
  robe: EquipmentDefinition;
  ring: EquipmentDefinition;
  necklace: EquipmentDefinition;
}

export interface AureliusAnimState {
  facing: 1 | -1;
  vx: number;
  vy: number;
  grounded: boolean;
  wallSliding: boolean;
  dashing: boolean;
  healing: boolean;
  healProgress: number;
  slashTimer: number;
  slashDuration: number;
  slashDir: SlashDirection;
  castTimer: number;
  hurtTimer: number;
  invulnTimer: number;
  hasDiamondShield: boolean;
  shieldAmount: number;
  elementRimColor: number;
  elementCoreColor?: number;
}

type HeroOutfitSet = 'base' | 'monarch';
type HeroPose = 'idle' | 'run1' | 'run2' | 'jump' | 'slash' | 'cast';

const POSES: HeroPose[] = ['idle', 'run1', 'run2', 'jump', 'slash', 'cast'];
const OUTFITS: HeroOutfitSet[] = ['base', 'monarch'];

const heroTextureCache = new Map<string, Texture>();
let heroTexturesStarted = false;

function textureKey(outfit: HeroOutfitSet, pose: HeroPose): string {
  return `${outfit}_${pose}`;
}

function textureUrl(outfit: HeroOutfitSet, pose: HeroPose): string {
  return `./assets/hero/sprites/${outfit}_${pose}.webp`;
}

function preloadAllHeroSprites(): void {
  if (heroTexturesStarted) return;
  heroTexturesStarted = true;
  for (const outfit of OUTFITS) {
    for (const pose of POSES) {
      const key = textureKey(outfit, pose);
      if (heroTextureCache.has(key)) continue;
      void Assets.load<Texture>(textureUrl(outfit, pose))
        .then((tex) => {
          heroTextureCache.set(key, tex);
        })
        .catch(() => {
          // Non-fatal fallback
        });
    }
  }
}

/**
 * Hand-Drawn Anime 6-Pose Sprite Animator & Equipment Aura Rig for Aurelius (The Modern Enchanter).
 * Uses 12 transparent Kling AI anime frames (6 Base Modern Enchanter poses + 6 UR Astral Monarch poses)
 * paired with real-time 4-slot Equipment/Glamour VFX overlays (wand tip crystal bloom, cosmic orbital rings,
 * wrist ring sigil, elemental rim aura, 3-layer anime slash crescents, focus-heal & diamond shield domes).
 */
export class AureliusRig {
  public readonly root = new Container();
  private readonly shadowLayer = new Graphics();
  private readonly auraLayer = new Graphics();
  private readonly healRing = new Graphics();
  private readonly flipRoot = new Container();
  private readonly sprite = new Sprite();
  private readonly equipOverlay = new Graphics();
  private readonly slashSprite = new Sprite();
  private readonly slashArc = new Graphics();
  private readonly shieldBubble = new Graphics();

  private visual!: AureliusVisualConfig;
  private outfit: HeroOutfitSet = 'base';
  private currentPose: HeroPose = 'idle';
  private time = 0;
  private runCycle = 0;
  private readonly baseSpriteScale = 0.37;

  constructor(initialVisual: AureliusVisualConfig) {
    preloadAllHeroSprites();
    VfxAssets.preloadAll();

    this.auraLayer.blendMode = 'add';
    this.equipOverlay.blendMode = 'add';
    this.slashSprite.anchor.set(0.46, 0.62);
    this.slashSprite.blendMode = 'add';
    this.slashSprite.visible = false;
    this.slashArc.blendMode = 'add';
    this.healRing.blendMode = 'add';

    this.sprite.anchor.set(0.5, 0.965);
    this.sprite.position.set(0, 33);
    this.sprite.scale.set(this.baseSpriteScale);

    this.flipRoot.addChild(this.sprite, this.equipOverlay);
    this.root.addChild(
      this.shadowLayer,
      this.auraLayer,
      this.healRing,
      this.flipRoot,
      this.slashSprite,
      this.slashArc,
      this.shieldBubble,
    );

    this.applyVisuals(initialVisual);
  }

  public applyVisuals(config: AureliusVisualConfig): void {
    this.visual = config;
    const robeVis = config.robe.visual;
    const wandVis = config.wand.visual;
    // Automatically switch to the Mythic UR Astral Monarch sprite sheet when equipping/glamouring
    // SSR/UR galaxy coats or the Voidstar Wand!
    const useMonarch =
      Boolean(robeVis.hasGalaxyLining) ||
      Boolean(robeVis.hasCosmicAura) ||
      config.robe.rarity === 'UR' ||
      config.robe.rarity === 'SSR' ||
      wandVis.wandCrownStyle === 'void';
    this.outfit = useMonarch ? 'monarch' : 'base';
    this.syncSpriteTexture(this.currentPose);
  }

  private syncSpriteTexture(pose: HeroPose): void {
    this.currentPose = pose;
    const key = textureKey(this.outfit, pose);
    const cached = heroTextureCache.get(key);
    if (cached) {
      if (this.sprite.texture !== cached) {
        this.sprite.texture = cached;
      }
      return;
    }
    // Fallback to idle of same outfit while remaining poses finish loading
    const fallback = heroTextureCache.get(textureKey(this.outfit, 'idle')) ?? heroTextureCache.get('base_idle');
    if (fallback && this.sprite.texture !== fallback) {
      this.sprite.texture = fallback;
    }
    void Assets.load<Texture>(textureUrl(this.outfit, pose))
      .then((tex) => {
        heroTextureCache.set(key, tex);
        if (this.currentPose === pose && this.outfit === (key.startsWith('monarch') ? 'monarch' : 'base')) {
          this.sprite.texture = tex;
        }
      })
      .catch(() => {});
  }

  public getWandTipWorldPosition(): { x: number; y: number } {
    const facing = this.flipRoot.scale.x >= 0 ? 1 : -1;
    // Always spawn spell projectiles & magic circles cleanly from Aurelius's forward casting wand tip
    const lx = this.currentPose === 'slash' ? 52 : 46;
    const ly = this.currentPose === 'slash' ? -18 : -34;
    return {
      x: this.root.x + lx * facing,
      y: this.root.y + ly,
    };
  }

  public update(dt: number, state: AureliusAnimState): void {
    this.time += dt;
    this.flipRoot.scale.x = state.facing;

    const absVx = Math.abs(state.vx);
    const speedRatio = Math.min(1, absVx / 345);

    // 1. Choose crisp anime pose frame
    let pose: HeroPose = 'idle';
    if (state.slashTimer > 0) {
      pose = 'slash';
    } else if (state.castTimer > 0) {
      pose = 'cast';
    } else if (!state.grounded) {
      pose = 'jump';
    } else if (absVx > 24) {
      this.runCycle += dt * (8.5 + speedRatio * 4.5);
      pose = Math.floor(this.runCycle) % 2 === 0 ? 'run1' : 'run2';
    } else {
      this.runCycle = 0;
      pose = 'idle';
    }
    this.syncSpriteTexture(pose);

    // 2. Ground Contact Shadow
    this.shadowLayer.clear();
    const shadowAlpha = state.grounded ? 0.56 : 0.22;
    const shadowW = state.grounded ? 34 : 20;
    this.shadowLayer.ellipse(0, 31, shadowW, 7).fill({ color: 0x05030c, alpha: shadowAlpha });
    this.shadowLayer
      .ellipse(0, 31, shadowW * 0.72, 4.2)
      .fill({ color: state.elementRimColor, alpha: state.grounded ? 0.14 : 0.05 });

    // 3. Smooth anime secondary motion (breathing, sprint bob, dash lunge, squash-and-stretch)
    let sx = this.baseSpriteScale;
    let sy = this.baseSpriteScale;
    let rot = 0;
    let offX = 0;
    let offY = 33;

    if (state.dashing) {
      sx *= 1.09;
      sy *= 0.93;
      rot = 0.14;
      offX = 6;
    } else if (pose === 'slash') {
      const sp = 1 - state.slashTimer / Math.max(0.01, state.slashDuration);
      const lunge = Math.sin(sp * Math.PI);
      sx *= 1 + lunge * 0.06;
      sy *= 1 - lunge * 0.03;
      offX = lunge * 9;
      rot = state.slashDir === 'up' ? -0.14 : state.slashDir === 'down' ? 0.16 : 0.06 * lunge;
    } else if (pose === 'cast') {
      const pulse = Math.sin(this.time * 24) * 0.025;
      sx *= 1 + pulse;
      sy *= 1 - pulse;
      rot = -0.04;
    } else if (pose === 'jump') {
      const vyNorm = Math.max(-1, Math.min(1, state.vy / 680));
      sy *= 1 + Math.abs(vyNorm) * 0.04;
      sx *= 1 - Math.abs(vyNorm) * 0.03;
      rot = state.wallSliding ? -0.12 : vyNorm * 0.08;
      offY = 30;
    } else if (pose === 'run1' || pose === 'run2') {
      const bob = Math.abs(Math.sin(this.runCycle * Math.PI)) * 3.5;
      offY = 33 - bob;
      rot = 0.055 * speedRatio;
    } else {
      // Composed subtle idle breathing
      const br = Math.sin(this.time * 3.1);
      sy *= 1 + br * 0.014;
      sx *= 1 - br * 0.008;
    }

    this.sprite.scale.set(sx, sy);
    this.sprite.rotation = rot;
    this.sprite.position.set(offX, offY);

    // 4. Hurt / Invuln / Dash / Equipment Tint Polish
    if (state.hurtTimer > 0) {
      this.sprite.tint = 0xff7b89;
      this.sprite.alpha = 1;
    } else if (state.invulnTimer > 0 && Math.floor(this.time * 24) % 2 === 0) {
      this.sprite.tint = 0xe0f2fe;
      this.sprite.alpha = 0.62;
    } else if (state.dashing) {
      this.sprite.tint = state.elementRimColor;
      this.sprite.alpha = 0.88;
    } else {
      this.sprite.tint = 0xffffff;
      this.sprite.alpha = 1;
    }

    // 5. Real-Time 4-Slot Equipment / Glamour Luminous Overlay (Wand Crystal Glow + Ring Sigil + Necklace Sparkle)
    this.drawEquipmentOverlay(state);

    // 6. Hand-Painted Anime Wand Slash Crescent Sprite!
    if (state.slashTimer > 0) {
      const p = 1 - state.slashTimer / Math.max(0.01, state.slashDuration);
      this.drawSlashArc(state.slashDir, state.facing, p, state.elementRimColor);
    } else {
      this.slashSprite.visible = false;
      this.slashArc.clear();
    }

    // 7. Focus Heal Luminous Alchemy Channeling Ring
    this.healRing.clear();
    if (state.healing && state.healProgress > 0) {
      const r = 42 + Math.sin(this.time * 16) * 3;
      this.healRing.circle(0, -18, r + 6).fill({ color: 0x10b981, alpha: 0.14 });
      this.healRing.circle(0, -18, r).stroke({ width: 2.5, color: 0x34d399, alpha: 0.5 });
      const sa = -Math.PI / 2;
      this.healRing
        .moveTo(Math.cos(sa) * r, -18 + Math.sin(sa) * r)
        .arc(0, -18, r, sa, sa + Math.PI * 2 * Math.min(1, state.healProgress))
        .stroke({ width: 5.5, color: 0xa7f3d0, alpha: 0.96 });
    }

    // 8. Shield / Diamond Body Barrier Dome
    this.shieldBubble.clear();
    if (state.shieldAmount > 0 || state.hasDiamondShield) {
      const col = state.hasDiamondShield ? 0xfde047 : 0x38bdf8;
      const pulse = 1 + Math.sin(this.time * 5.2) * 0.035;
      this.shieldBubble
        .ellipse(0, -20, 44 * pulse, 54 * pulse)
        .fill({ color: col, alpha: 0.08 })
        .stroke({ width: 2.4, color: col, alpha: 0.68 });
      this.shieldBubble
        .ellipse(0, -20, 39 * pulse, 49 * pulse)
        .stroke({ width: 1.2, color: 0xffffff, alpha: 0.45 });
    }

    // 9. Cosmic / Elemental Rim Aura behind Aurelius
    this.drawCosmicAura(state);
  }

  private drawEquipmentOverlay(state: AureliusAnimState): void {
    const g = this.equipOverlay;
    g.clear();
    const wand = this.visual.wand.visual;
    const ring = this.visual.ring.visual;
    const neck = this.visual.necklace.visual;
    const pulse = 0.78 + Math.sin(this.time * 6.5) * 0.22;

    // Wand Tip Luminous Crystal Flare (matches equipped/glamour Wand glow color!)
    let wx = 46;
    let wy = -34;
    let showWandGlow = true;
    if (this.currentPose === 'slash') {
      wx = 48;
      wy = -17;
    } else if (this.currentPose === 'cast') {
      wx = 47;
      wy = -38;
    } else if (this.currentPose === 'idle') {
      wx = this.outfit === 'monarch' ? 44 : -34;
      wy = this.outfit === 'monarch' ? -35 : -43;
    } else if (this.currentPose === 'run2' && this.outfit === 'base') {
      wx = 42;
      wy = -8;
    } else {
      showWandGlow = false;
    }

    if (showWandGlow) {
      const boost = state.castTimer > 0 || state.slashTimer > 0 ? 1.6 : 1.05;
      const elCore = state.elementCoreColor ?? state.elementRimColor;
      const elRim = state.elementRimColor;
      // Active Element Real-Time Wand Crystal Resonance Halo!
      g.circle(wx, wy, 19 * pulse * boost).fill({ color: elCore, alpha: 0.24 });
      g.circle(wx, wy, 13 * pulse * boost).fill({ color: wand.glowColor, alpha: 0.26 });
      g.circle(wx, wy, 6.8 * pulse * boost).fill({ color: 0xffffff, alpha: 0.78 });
      // Rotating miniature elemental star sparkles around wand crystal tip
      const orbitR = 12 * boost;
      for (let k = 0; k < 3; k++) {
        const a = this.time * 4.4 + (k * Math.PI * 2) / 3;
        g.circle(wx + Math.cos(a) * orbitR, wy + Math.sin(a) * orbitR, 2.3).fill({ color: elRim, alpha: 0.88 });
      }
      if (wand.wandCrownStyle === 'solar' || wand.wandCrownStyle === 'void') {
        g.circle(wx, wy, 12.5 * boost).stroke({ width: 1.5, color: wand.trimColor, alpha: 0.72 * pulse });
      }
    }

    // Ring Arcane Orbital Spark near casting hand
    if (this.visual.ring.rarity !== 'C') {
      const rx = 24 + Math.cos(this.time * 4.5) * 6;
      const ry = -20 + Math.sin(this.time * 4.5) * 4;
      g.circle(rx, ry, 4.5).fill({ color: ring.glowColor, alpha: 0.55 });
      g.circle(rx, ry, 2).fill({ color: 0xffffff, alpha: 0.9 });
    }

    // Necklace Collar Starlight Glint on SR/SSR/UR Necklaces
    if (this.visual.necklace.rarity === 'SR' || this.visual.necklace.rarity === 'SSR' || this.visual.necklace.rarity === 'UR') {
      const ny = -38;
      const r = 5.5 * pulse;
      g.poly([4, ny - r, 5.4, ny - 1.4, 4 + r, ny, 5.4, ny + 1.4, 4, ny + r, 2.6, ny + 1.4, 4 - r, ny, 2.6, ny - 1.4])
        .fill({ color: neck.glowColor, alpha: 0.72 });
    }
  }

  private drawSlashArc(dir: SlashDirection, facing: 1 | -1, progress: number, rimColor: number): void {
    const wand = this.visual.wand.visual;
    this.slashArc.clear();
    const alpha = Math.max(0, 1 - progress * 0.85);
    const tex = VfxAssets.get('vfx_wand_slash');

    if (tex) {
      if (this.slashSprite.texture !== tex) this.slashSprite.texture = tex;
      this.slashSprite.visible = true;
      const ease = 1 - Math.pow(1 - Math.min(1, progress * 1.45), 2.5);
      const baseScale = (176 + ease * 40) / Math.max(1, tex.width);
      this.slashSprite.alpha = Math.min(1, alpha * 1.3);
      this.slashSprite.tint = progress < 0.25 ? 0xffffff : rimColor;

      // Note: vfx_wand_slash.webp has its bright razor crescent edge on the LEFT side `(`
      // so scaleX = -baseScale faces the crescent FORWARD to the RIGHT `)`,
      // scaleX = +baseScale faces FORWARD to the LEFT `(`,
      // rot = +PI/2 points the crescent UPWARD `⌒`, and rot = -PI/2 points DOWNWARD `⌣`!
      if (dir === 'left') {
        this.slashSprite.position.set(-40, -22);
        this.slashSprite.scale.set(baseScale, baseScale * 1.2);
        this.slashSprite.rotation = 0.22 - ease * 0.44;
      } else if (dir === 'up') {
        this.slashSprite.position.set(0, -56);
        this.slashSprite.scale.set(baseScale * 1.08, baseScale * 1.15);
        this.slashSprite.rotation = Math.PI / 2 + (ease - 0.5) * 0.36;
      } else if (dir === 'down') {
        this.slashSprite.position.set(0, 22);
        this.slashSprite.scale.set(baseScale * 1.08, baseScale * 1.15);
        this.slashSprite.rotation = -Math.PI / 2 + (ease - 0.5) * 0.36;
      } else {
        // Right / forward facing slash (`)` crescent leading cleanly ahead of Aurelius!)
        this.slashSprite.position.set(40 * facing, -22);
        this.slashSprite.scale.set(-baseScale * facing, baseScale * 1.2);
        this.slashSprite.rotation = (-0.22 + ease * 0.44) * facing;
      }
      return;
    }

    // Graceful fallback only if texture still streaming on frame 0
    this.slashSprite.visible = false;
    const r = 88;
    let startA = -1.1;
    let endA = 1.1;
    let ox = 22 * facing;
    let oy = -22;
    if (dir === 'left') {
      startA = Math.PI - 1.1;
      endA = Math.PI + 1.1;
      ox = -22;
    } else if (dir === 'up') {
      startA = -Math.PI * 0.88;
      endA = -Math.PI * 0.12;
      ox = 0;
      oy = -48;
    } else if (dir === 'down') {
      startA = Math.PI * 0.12;
      endA = Math.PI * 0.88;
      ox = 0;
      oy = 12;
    }
    this.slashArc
      .moveTo(ox + Math.cos(startA) * r, oy + Math.sin(startA) * r)
      .arc(ox, oy, r, startA, endA)
      .stroke({ width: 12, color: wand.glowColor, alpha });
  }

  private drawCosmicAura(state: AureliusAnimState): void {
    this.auraLayer.clear();
    const hasAura =
      this.visual.necklace.visual.hasCosmicAura ||
      this.visual.robe.visual.hasCosmicAura ||
      this.visual.wand.visual.hasCosmicAura ||
      this.visual.ring.visual.hasCosmicAura;

    const glow = hasAura ? this.visual.necklace.visual.glowColor : state.elementRimColor;
    const pulse = 1 + Math.sin(this.time * 4) * 0.06;

    // Subtle luminous elemental halo behind hero
    this.auraLayer
      .circle(0, -20, (hasAura ? 58 : 42) * pulse)
      .fill({ color: glow, alpha: hasAura ? 0.13 : 0.06 });

    if (!hasAura && !state.dashing) return;

    this.auraLayer.circle(0, -20, 56 * pulse).stroke({ width: 1.8, color: 0xfef08a, alpha: 0.48 });
    this.auraLayer.circle(0, -20, 46 * pulse).stroke({ width: 1.2, color: glow, alpha: 0.4 });
    for (let i = 0; i < 6; i++) {
      const a = this.time * 2.1 + (i * Math.PI) / 3;
      const mx = Math.cos(a) * 52;
      const my = -20 + Math.sin(a) * 24;
      this.auraLayer.circle(mx, my, i % 2 === 0 ? 3.2 : 2.2).fill({ color: i % 2 === 0 ? 0xfef08a : glow, alpha: 0.92 });
    }
  }
}
