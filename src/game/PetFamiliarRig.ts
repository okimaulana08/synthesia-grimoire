import { Assets, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { PETS } from '../data/pets';
import type { PetId } from '../types';

export class PetFamiliarRig {
  public readonly root = new Container();
  private readonly aura = new Graphics();
  private readonly spriteHolder = new Container();
  private sprite: Sprite | null = null;
  private fallbackBody = new Graphics();

  private static textureCache = new Map<string, Texture>();

  private petId: PetId;
  private stage: 1 | 2 | 3;
  private time = 0;
  private castPulse = 0;
  private loadVersion = 0;

  public x = 0;
  public y = 0;
  public cooldownTimer = 1.5;

  constructor(petId: PetId, stage: 1 | 2 | 3) {
    this.petId = petId;
    this.stage = stage;
    this.root.addChild(this.aura, this.spriteHolder);
    this.spriteHolder.addChild(this.fallbackBody);
    this.setPet(petId, stage);
  }

  public setPet(petId: PetId, stage: 1 | 2 | 3): void {
    this.petId = petId;
    this.stage = stage;
    const def = PETS[petId];
    const st = def.stages[stage - 1];

    // Simple subtle glowing orb fallback while WebP streams in
    this.fallbackBody.clear();
    this.fallbackBody.circle(0, 0, 14).fill(st.primaryColor).stroke({ width: 2, color: 0x26183d });
    this.fallbackBody.visible = true;

    if (this.sprite) {
      this.spriteHolder.removeChild(this.sprite);
      this.sprite.destroy();
      this.sprite = null;
    }

    const version = ++this.loadVersion;
    void this.loadPetTexture(st.spriteAsset).then((tex) => {
      if (!tex || version !== this.loadVersion || this.root.destroyed) return;
      this.fallbackBody.visible = false;
      const sp = new Sprite(tex);
      sp.anchor.set(0.5);
      // Scale cleanly to ~58px (Stage 1) -> ~72px (Stage 2) -> ~88px (Stage 3) in arena!
      const targetPx = this.stage === 1 ? 60 : this.stage === 2 ? 74 : 90;
      const s = targetPx / Math.max(tex.width, tex.height);
      sp.scale.set(s);
      this.sprite = sp;
      this.spriteHolder.addChild(sp);
    });
  }

  private async loadPetTexture(url: string): Promise<Texture | null> {
    if (PetFamiliarRig.textureCache.has(url)) return PetFamiliarRig.textureCache.get(url)!;
    try {
      const tex = await Assets.load<Texture>(url);
      PetFamiliarRig.textureCache.set(url, tex);
      return tex;
    } catch {
      return null;
    }
  }

  public update(dt: number, targetX: number, targetY: number, facing: 1 | -1): boolean {
    this.time += dt;
    if (this.castPulse > 0) this.castPulse = Math.max(0, this.castPulse - dt);

    const def = PETS[this.petId];
    const st = def.stages[this.stage - 1];

    const goalX = targetX - facing * 66;
    const goalY = targetY - 72 + Math.sin(this.time * 3.1) * 10;

    const vx = (goalX - this.x) * Math.min(1, dt * 6.2);
    const vy = (goalY - this.y) * Math.min(1, dt * 6.2);
    this.x += vx;
    this.y += vy;
    this.root.position.set(this.x, this.y);

    // Gentle living breathing + banking lean into movement direction
    const breathe = 1 + Math.sin(this.time * 4.2) * 0.035 + this.castPulse * 0.16;
    this.spriteHolder.scale.set(facing * breathe, breathe);
    this.spriteHolder.rotation = Math.max(-0.22, Math.min(0.22, vx * 0.015));

    // Radiant Familiar Aura + Stage 3 Celestial Sovereign Ring
    this.aura.clear();
    const baseR = this.stage === 1 ? 26 : this.stage === 2 ? 33 : 42;
    const r = baseR + Math.sin(this.time * 4.8) * 3 + this.castPulse * 14;
    this.aura.circle(0, 0, r).fill({ color: st.glowColor, alpha: 0.14 + this.castPulse * 0.25 });
    if (this.stage >= 2) {
      this.aura.circle(0, 0, r + 4).stroke({ width: 1.5, color: st.secondaryColor, alpha: 0.55 });
    }
    if (this.stage === 3) {
      this.aura.circle(0, 0, r + 10).stroke({ width: 1.8, color: 0xfef08a, alpha: 0.72 });
      for (let i = 0; i < 3; i++) {
        const a = this.time * 2.4 + (i * Math.PI * 2) / 3;
        this.aura.circle(Math.cos(a) * (r + 10), Math.sin(a) * (r + 10), 2.8).fill({ color: 0xfef08a, alpha: 0.92 });
      }
    }

    this.cooldownTimer -= dt;
    if (this.cooldownTimer <= 0) {
      this.cooldownTimer = def.cooldown * (this.stage === 3 ? 0.8 : this.stage === 2 ? 0.9 : 1);
      this.castPulse = 0.45;
      return true;
    }
    return false;
  }

  public getDefinition() {
    return PETS[this.petId];
  }

  public getStage(): 1 | 2 | 3 {
    return this.stage;
  }
}
