import { Container, Graphics, Sprite } from 'pixi.js';
import type { HazardRect, RoomChestDef } from '../types';
import { VfxAssetKey, VfxAssets } from './VfxAssetBank';

export interface WorldPropsState {
  time: number;
  arenaWidth: number;
  showLeftPortal: boolean;
  showRightPortal: boolean;
  rightPortalIsBoss: boolean;
  shrineX?: number;
  chests: RoomChestDef[];
  openedChestIds: string[];
  hazards: HazardRect[];
  bulwarks: { x: number; y: number; w: number; h: number }[];
}

/**
 * Hand-Drawn Kling AI World Landmarks, Chests, Portals & Biome Floor Traps Renderer.
 * Eliminates all geometric vector shapes for Shrine, Portals, Chests, Floor Traps & Geo Bulwarks,
 * pairing crisp transparent painted artwork with soft floor contact shadows & additive energy glow!
 */
export class WorldPropsRenderer {
  public readonly root = new Container();
  private readonly shadowLayer = new Graphics();
  private readonly propSpriteLayer = new Container();
  private readonly glowSpriteLayer = new Container();

  private propPool: Sprite[] = [];
  private glowPool: Sprite[] = [];

  constructor() {
    this.root.addChild(this.shadowLayer, this.propSpriteLayer, this.glowSpriteLayer);
  }

  private getPropSprite(idx: number): Sprite {
    while (this.propPool.length <= idx) {
      const s = new Sprite();
      s.visible = false;
      this.propSpriteLayer.addChild(s);
      this.propPool.push(s);
    }
    const sp = this.propPool[idx];
    sp.visible = true;
    sp.rotation = 0;
    sp.tint = 0xffffff;
    sp.alpha = 1;
    return sp;
  }

  private getGlowSprite(idx: number): Sprite {
    while (this.glowPool.length <= idx) {
      const s = new Sprite();
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.visible = false;
      this.glowSpriteLayer.addChild(s);
      this.glowPool.push(s);
    }
    const sp = this.glowPool[idx];
    sp.visible = true;
    sp.rotation = 0;
    sp.tint = 0xffffff;
    sp.alpha = 1;
    return sp;
  }

  public update(state: WorldPropsState): void {
    VfxAssets.preloadAll();
    const { time } = state;
    const sh = this.shadowLayer;
    sh.clear();

    let pIdx = 0;
    let gIdx = 0;
    const floorY = 700;
    const pulse = 0.78 + Math.sin(time * 4.2) * 0.22;

    const placeGroundProp = (
      key: VfxAssetKey,
      cx: number,
      bottomY: number,
      targetH: number,
      shadowRx: number,
      tint = 0xffffff,
    ): Sprite | null => {
      const tex = VfxAssets.get(key);
      if (!tex) return null;
      sh.ellipse(cx, bottomY - 1, shadowRx, Math.max(6, shadowRx * 0.16)).fill({ color: 0x05030d, alpha: 0.52 });
      const sp = this.getPropSprite(pIdx++);
      if (sp.texture !== tex) sp.texture = tex;
      sp.anchor.set(0.5, 0.96);
      sp.position.set(cx, bottomY);
      const sc = targetH / Math.max(1, tex.height);
      sp.scale.set(sc);
      sp.tint = tint;
      return sp;
    };

    const placeGlow = (key: VfxAssetKey, x: number, y: number, diameter: number, tint: number, alpha: number, rot = 0): void => {
      const tex = VfxAssets.get(key);
      if (!tex) return;
      const gs = this.getGlowSprite(gIdx++);
      if (gs.texture !== tex) gs.texture = tex;
      gs.position.set(x, y);
      gs.scale.set(diameter / Math.max(1, tex.width));
      gs.tint = tint;
      gs.alpha = alpha;
      gs.rotation = rot;
    };

    // 1. Hand-Drawn Gothic-Astral Room Portals (Left / Right) + Swirling Galaxy Vortex Glow
    const drawPortal = (px: number, glowCol: number) => {
      placeGroundProp('prop_portal', px, floorY + 2, 142, 54, glowCol === 0xf43f5e ? 0xffd2da : 0xffffff);
      placeGlow('vfx_vortex', px, floorY - 64, 72, glowCol, 0.58 * pulse, time * 2.4);
      placeGlow('vfx_starburst', px, floorY - 126, 36, glowCol, 0.78 * pulse, -time * 1.4);
      sh.ellipse(px, floorY - 2, 58, 10).fill({ color: glowCol, alpha: 0.2 * pulse });
    };

    if (state.showLeftPortal) {
      drawPortal(76, 0x38bdf8);
    }
    if (state.showRightPortal) {
      drawPortal(state.arenaWidth - 76, state.rightPortalIsBoss ? 0xf43f5e : 0xf5d87a);
    }

    // 2. Hand-Drawn Astral Checkpoint Shrine (replaces Gambar 2 trapezoid/diamond!)
    if (state.shrineX) {
      const sx = state.shrineX;
      placeGroundProp('prop_shrine', sx, floorY + 3, 166, 76);
      // Soft ambient emerald healing aura + rotating celestial astrolabe behind crystal
      sh.ellipse(sx, floorY - 1, 86, 13).fill({ color: 0x34d399, alpha: 0.22 * pulse });
      placeGlow('vfx_magic_circle', sx, floorY - 106, 130, 0x34d399, 0.36 * pulse, time * 0.7);
      placeGlow('vfx_starburst', sx, floorY - 108, 66, 0xa7f3d0, 0.65 * pulse, -time * 1.1);
    }

    // 3. Hand-Drawn Astral Vault Treasure Chests (Closed / Open)
    for (const ch of state.chests) {
      const opened = state.openedChestIds.includes(ch.id);
      const key: VfxAssetKey = opened ? 'prop_chest_open' : 'prop_chest_closed';
      placeGroundProp(key, ch.x, ch.y + 3, opened ? 64 : 56, 34);
      if (!opened) {
        sh.ellipse(ch.x, ch.y - 2, 38, 8).fill({ color: 0xfde047, alpha: 0.24 * pulse });
        placeGlow('vfx_starburst', ch.x, ch.y - 28, 56, 0xfde047, 0.62 * pulse, time * 1.3);
      } else {
        placeGlow('vfx_starburst', ch.x, ch.y - 34, 42, 0x38bdf8, 0.42 * pulse, time * 0.9);
      }
    }

    // 4. Hand-Drawn Biome Floor Traps (All 5 Biomes — ZERO vector triangles/circles!)
    for (const h of state.hazards) {
      const baseY = h.y + h.h + 4;
      const cxMid = h.x + h.w * 0.5;

      if (h.kind === 'gear') {
        // Live 60 FPS Counter-Rotating Ornate Antique Bronze Saw-Gears!
        const tex = VfxAssets.get('trap_clockwork_gear');
        if (tex) {
          sh.roundRect(h.x - 4, baseY - 12, h.w + 8, 11, 4).fill({ color: 0x0c0806, alpha: 0.72 });
          const count = Math.max(3, Math.round(h.w / 36));
          const step = h.w / count;
          const dia = Math.min(48, step * 1.16);
          for (let i = 0; i < count; i++) {
            const gx = h.x + (i + 0.5) * step;
            const gy = baseY - 14;
            const sp = this.getPropSprite(pIdx++);
            if (sp.texture !== tex) sp.texture = tex;
            sp.anchor.set(0.5);
            sp.position.set(gx, gy);
            sp.scale.set(dia / Math.max(1, tex.width));
            sp.rotation = time * (i % 2 === 0 ? 4.4 : -4.4) + i * 0.7;
          }
          sh.ellipse(cxMid, baseY - 4, h.w * 0.52, 8).fill({ color: 0xf59e0b, alpha: 0.16 * pulse });
        }
      } else {
        const key: VfxAssetKey =
          h.kind === 'crystal_spikes'
            ? 'trap_crystal_spikes'
            : h.kind === 'spore_vent'
              ? 'trap_spore_vent'
              : h.kind === 'refractor'
                ? 'trap_refractor'
                : 'trap_void_rift';
        const glowCol =
          h.kind === 'crystal_spikes'
            ? 0xf43f5e
            : h.kind === 'spore_vent'
              ? 0xd946ef
              : h.kind === 'refractor'
                ? 0x38bdf8
                : 0xe879f9;
        const tex = VfxAssets.get(key);
        if (tex) {
          // Ground ambient danger glow + dark contact shadow
          sh.ellipse(cxMid, baseY - 2, h.w * 0.56, 9).fill({ color: 0x05030d, alpha: 0.58 });
          sh.ellipse(cxMid, baseY - 4, h.w * 0.52, 8).fill({ color: glowCol, alpha: 0.22 * pulse });

          const tiles = Math.max(1, Math.round(h.w / 82));
          const tileW = h.w / tiles;
          for (let i = 0; i < tiles; i++) {
            const tx = h.x + (i + 0.5) * tileW;
            const sp = this.getPropSprite(pIdx++);
            if (sp.texture !== tex) sp.texture = tex;
            sp.anchor.set(0.5, 0.94);
            sp.position.set(tx, baseY);
            const targetW = tileW * 1.14;
            const scX = targetW / Math.max(1, tex.width);
            const scY = Math.min(scX * 1.08, (h.h * 2.4) / Math.max(1, tex.height));
            sp.scale.set(scX, Math.max(scX * 0.75, scY));
          }
          // Subtle glowing tip shimmer so players immediately read pogoable danger spikes!
          placeGlow('vfx_starburst', cxMid, baseY - h.h * 1.25, 36, glowCol, 0.42 * pulse, time * 1.2);
        }
      }
    }

    // 5. Hand-Drawn Geo Earth Monolith Bulwarks
    for (const bw of state.bulwarks) {
      placeGroundProp('prop_geo_monolith', bw.x + bw.w * 0.5, bw.y + bw.h + 4, bw.h + 18, 28);
      placeGlow('vfx_starburst', bw.x + bw.w * 0.5, bw.y + 18, 42, 0xfde047, 0.52 * pulse, time * 1.5);
    }

    // Hide unused pooled sprites
    for (let i = pIdx; i < this.propPool.length; i++) this.propPool[i].visible = false;
    for (let i = gIdx; i < this.glowPool.length; i++) this.glowPool[i].visible = false;
  }
}
