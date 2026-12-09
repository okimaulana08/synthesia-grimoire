import { EQUIPMENT_CATALOG, RARITY_WEIGHTS } from '../data/equipment';
import type { EquipmentDefinition, Rarity, SaveDataV1 } from '../types';

export const SINGLE_PULL_COST = 160;
export const TEN_PULL_COST = 1600;

export type GachaBannerId = 'abyss' | 'solar';

export interface GachaBannerDef {
  id: GachaBannerId;
  tabLabel: string;
  kicker: string;
  title: string;
  subtitle: string;
  artAsset: string;
  accentHex: string;
  featuredIds: string[];
  rateUpUR: string[];
  rateUpSSR: string[];
}

export const GACHA_BANNERS: Record<GachaBannerId, GachaBannerDef> = {
  abyss: {
    id: 'abyss',
    tabLabel: '✦ Starlit Abyss (UR)',
    kicker: 'MYTHIC RELIQUARY · UR RATE-UP',
    title: 'Sovereign of the Starlit Abyss',
    subtitle:
      'Channel the cosmic eclipse with Mythic UR Relics — Astral Monarch Overcoat & Voidstar Wand transform Aurelius live in combat!',
    artAsset: './assets/gacha/banner_abyss.webp',
    accentHex: '#c084fc',
    featuredIds: ['wand_ur_void', 'robe_ur_monarch', 'ring_ur_singularity', 'neck_ur_celestia'],
    rateUpUR: ['wand_ur_void', 'robe_ur_monarch', 'ring_ur_singularity', 'neck_ur_celestia'],
    rateUpSSR: ['robe_ssr_celestial', 'neck_ssr_twin'],
  },
  solar: {
    id: 'solar',
    tabLabel: '☀ Solar Astrolabe (SSR)',
    kicker: 'CELESTIAL FORGE · SOLAR RATE-UP',
    title: 'Dawn of the Solar Astrolabe',
    subtitle:
      'Awaken radiant sun-forged equipment — Helios Dawnbringer Wand, Starlight Astrolabe Coat & Ouroboros Chronos Ring!',
    artAsset: './assets/gacha/banner_solar.webp',
    accentHex: '#f59e0b',
    featuredIds: ['wand_ssr_sun', 'robe_ssr_celestial', 'ring_ssr_ouro', 'neck_ssr_twin'],
    rateUpUR: ['neck_ur_celestia', 'wand_ur_void'],
    rateUpSSR: ['wand_ssr_sun', 'robe_ssr_celestial', 'ring_ssr_ouro', 'neck_ssr_twin'],
  },
};

export const BANNER_ORDER: GachaBannerId[] = ['abyss', 'solar'];

export interface GachaPullResult {
  item: EquipmentDefinition;
  rarity: Rarity;
  isNew: boolean;
  newRefinement: number;
  bonusDew: number;
  triggeredPity: 'UR' | 'SSR' | 'SR' | null;
}

function rollRarity(save: SaveDataV1): { rarity: Rarity; triggeredPity: 'UR' | 'SSR' | 'SR' | null } {
  save.player.pitySR += 1;
  save.player.pitySSR += 1;
  save.player.pityUR += 1;
  save.player.totalPulls += 1;

  // Hard pity checks matching GDD Section 5.2:
  // UR guaranteed at 120, SSR guaranteed at 60, SR guaranteed every 10
  if (save.player.pityUR >= 120) {
    save.player.pityUR = 0;
    save.player.pitySSR = 0;
    save.player.pitySR = 0;
    return { rarity: 'UR', triggeredPity: 'UR' };
  }
  if (save.player.pitySSR >= 60) {
    save.player.pitySSR = 0;
    save.player.pitySR = 0;
    return { rarity: 'SSR', triggeredPity: 'SSR' };
  }
  if (save.player.pitySR >= 10) {
    save.player.pitySR = 0;
    const roll = Math.random() * 100;
    if (roll < 1.5) {
      save.player.pityUR = 0;
      save.player.pitySSR = 0;
      return { rarity: 'UR', triggeredPity: null };
    }
    if (roll < 6.0) {
      save.player.pitySSR = 0;
      return { rarity: 'SSR', triggeredPity: null };
    }
    return { rarity: 'SR', triggeredPity: 'SR' };
  }

  let r = Math.random() * 100;
  for (const entry of RARITY_WEIGHTS) {
    r -= entry.weight;
    if (r <= 0) {
      if (entry.rarity === 'UR') {
        save.player.pityUR = 0;
        save.player.pitySSR = 0;
        save.player.pitySR = 0;
      } else if (entry.rarity === 'SSR') {
        save.player.pitySSR = 0;
        save.player.pitySR = 0;
      } else if (entry.rarity === 'SR') {
        save.player.pitySR = 0;
      }
      return { rarity: entry.rarity, triggeredPity: null };
    }
  }
  return { rarity: 'C', triggeredPity: null };
}

function pickBannerItem(rarity: Rarity, bannerId: GachaBannerId): EquipmentDefinition {
  const banner = GACHA_BANNERS[bannerId];
  const fullPool = EQUIPMENT_CATALOG.filter((e) => e.rarity === rarity);
  if (rarity === 'UR' && banner.rateUpUR.length > 0 && Math.random() < 0.72) {
    const up = fullPool.filter((e) => banner.rateUpUR.includes(e.id));
    if (up.length > 0) return up[Math.floor(Math.random() * up.length)];
  }
  if (rarity === 'SSR' && banner.rateUpSSR.length > 0 && Math.random() < 0.72) {
    const up = fullPool.filter((e) => banner.rateUpSSR.includes(e.id));
    if (up.length > 0) return up[Math.floor(Math.random() * up.length)];
  }
  return fullPool[Math.floor(Math.random() * fullPool.length)];
}

export function performGachaPulls(
  save: SaveDataV1,
  count: 1 | 10,
  bannerId: GachaBannerId = 'abyss',
): GachaPullResult[] | null {
  const cost = count === 10 ? TEN_PULL_COST : SINGLE_PULL_COST;
  if (save.player.shards < cost) return null;
  save.player.shards -= cost;

  const results: GachaPullResult[] = [];
  for (let i = 0; i < count; i++) {
    const { rarity, triggeredPity } = rollRarity(save);
    const item = pickBannerItem(rarity, bannerId);

    const existing = save.player.inventory.find((inv) => inv.id === item.id);
    if (!existing) {
      save.player.inventory.push({ id: item.id, refinement: 0 });
      results.push({
        item,
        rarity,
        isNew: true,
        newRefinement: 0,
        bonusDew: 0,
        triggeredPity,
      });
    } else if (existing.refinement < 5) {
      existing.refinement += 1;
      results.push({
        item,
        rarity,
        isNew: false,
        newRefinement: existing.refinement,
        bonusDew: 3,
        triggeredPity,
      });
      save.player.soulDew += 3;
    } else {
      const dew = rarity === 'UR' ? 35 : rarity === 'SSR' ? 20 : rarity === 'SR' ? 10 : 5;
      save.player.soulDew += dew;
      results.push({
        item,
        rarity,
        isNew: false,
        newRefinement: 5,
        bonusDew: dew,
        triggeredPity,
      });
    }
  }

  return results;
}
