import { EQUIPMENT_CATALOG, getEquipmentById } from '../data/equipment';
import { getSkillById } from '../data/skills';
import type {
  BiomeId,
  ComputedPlayerStats,
  ElementId,
  EquipmentDefinition,
  EquipmentSlot,
  PetId,
  SaveDataV1,
  SpellTier,
} from '../types';

const STORAGE_KEY = 'synthesia_grimoire_save_v1';
const IDB_NAME = 'SynthesiaGrimoireDB';
const IDB_STORE = 'saves';

export function expRequiredForLevel(level: number): number {
  return Math.floor(120 * Math.pow(Math.max(1, level), 1.65));
}

export function createDefaultSave(): SaveDataV1 {
  return {
    gameTitle: 'Synthesia Grimoire: Astral Alchemist',
    saveVersion: '1.0.0',
    player: {
      level: 1,
      exp: 0,
      ap: 6,
      maxCap: 8,
      shards: 1600,
      soulDew: 30,
      pitySR: 0,
      pitySSR: 0,
      pityUR: 0,
      totalPulls: 0,
      activeElements: ['pyro', 'aero'],
      unlockedSpellTiers: {
        pyro: 1,
        hydro: 1,
        electro: 1,
        aero: 1,
        geo: 1,
        umbra: 1,
      },
      unlockedSkills: ['pyro_t1_a', 'aero_t1_a'],
      equippedSkills: ['pyro_t1_a', 'aero_t1_a'],
      equipped: {
        wand: 'wand_c_initiate',
        robe: 'robe_c_enchanter',
        ring: 'ring_c_brass',
        necklace: 'neck_c_quartz',
      },
      glamour: {
        wand: null,
        robe: null,
        ring: null,
        necklace: null,
      },
      inventory: [
        { id: 'wand_c_initiate', refinement: 0 },
        { id: 'robe_c_enchanter', refinement: 0 },
        { id: 'ring_c_brass', refinement: 0 },
        { id: 'neck_c_quartz', refinement: 0 },
      ],
      pets: [
        { id: 'ignis', stage: 1 },
        { id: 'lumina', stage: 1 },
        { id: 'aegis', stage: 1 },
        { id: 'volt', stage: 1 },
        { id: 'umbra', stage: 1 },
        { id: 'tide', stage: 1 },
      ],
      activePet: { id: 'ignis', stage: 1 },
      unlockedBiomes: ['ossuary', 'fungal', 'citadel', 'clockwork', 'abyss'],
      defeatedBosses: [],
      bossClearCounts: {},
      currentBiome: 'ossuary',
      currentRoom: 0,
      openedChests: [],
      spireBestFloor: 0,
      loadouts: [
        {
          id: 'loadout_1',
          name: 'I · Spellblade (Pyro × Aero)',
          activeElements: ['pyro', 'aero'],
          equippedSkills: ['pyro_t1_a', 'aero_t1_a'],
          activePetId: 'ignis',
        },
        {
          id: 'loadout_2',
          name: 'II · Stormlord (Hydro × Electro)',
          activeElements: ['hydro', 'electro'],
          equippedSkills: ['hydro_t1_a', 'electro_t1_a'],
          activePetId: 'volt',
        },
        {
          id: 'loadout_3',
          name: 'III · Eclipse Bastion (Geo × Umbra)',
          activeElements: ['geo', 'umbra'],
          equippedSkills: ['geo_t1_a', 'umbra_t1_a'],
          activePetId: 'aegis',
        },
      ],
    },
  };
}

function openIDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function loadSaveSync(): SaveDataV1 {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultSave();
    const parsed = JSON.parse(raw) as Partial<SaveDataV1>;
    return mergeSave(parsed);
  } catch {
    return createDefaultSave();
  }
}

export async function persistSave(save: SaveDataV1): Promise<void> {
  try {
    const serialized = JSON.stringify(save);
    localStorage.setItem(STORAGE_KEY, serialized);
    const db = await openIDB();
    if (db) {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(serialized, STORAGE_KEY);
    }
  } catch {
    // Storage quota or restricted iframe
  }
}

export function mergeSave(raw: Partial<SaveDataV1>): SaveDataV1 {
  const def = createDefaultSave();
  if (!raw || typeof raw !== 'object' || !raw.player) return def;
  const p = raw.player as Partial<SaveDataV1['player']> & { pity?: number };

  const inventory = Array.isArray(p.inventory) && p.inventory.length > 0 ? p.inventory : [...def.player.inventory];
  // Ensure equipped items exist in inventory (e.g. when importing GDD Section 7.3 blueprint)
  const ensureOwned = (id?: string | null) => {
    if (!id) return;
    if (!EQUIPMENT_CATALOG.some((e) => e.id === id)) return;
    if (!inventory.some((i) => i.id === id)) {
      inventory.push({ id, refinement: 0 });
    }
  };
  ensureOwned(p.equipped?.wand);
  ensureOwned(p.equipped?.robe);
  ensureOwned(p.equipped?.ring);
  ensureOwned(p.equipped?.necklace);
  ensureOwned(p.glamour?.wand);
  ensureOwned(p.glamour?.robe);
  ensureOwned(p.glamour?.ring);
  ensureOwned(p.glamour?.necklace);

  const unlockedSkills = Array.isArray(p.unlockedSkills) ? p.unlockedSkills : def.player.unlockedSkills;
  const equippedSkills = Array.isArray(p.equippedSkills) ? p.equippedSkills : [...unlockedSkills];

  const pets = Array.isArray(p.pets) && p.pets.length > 0 ? p.pets : def.player.pets;
  if (p.activePet?.id) {
    const existing = pets.find((pet) => pet.id === p.activePet!.id);
    if (existing && p.activePet.stage > existing.stage) {
      existing.stage = p.activePet.stage;
    }
  }

  return {
    gameTitle: 'Synthesia Grimoire: Astral Alchemist',
    saveVersion: '1.0.0',
    player: {
      level: Math.max(1, Math.min(50, Number(p.level ?? def.player.level))),
      exp: Math.max(0, Number(p.exp ?? 0)),
      ap: Math.max(0, Number(p.ap ?? def.player.ap)),
      maxCap: Math.max(6, Number(p.maxCap ?? Math.min(28, 7 + Math.floor((p.level ?? 1) * 0.6)))),
      shards: Math.max(0, Number(p.shards ?? def.player.shards)),
      soulDew: Math.max(0, Number(p.soulDew ?? def.player.soulDew)),
      pitySR: Number(p.pitySR ?? 0),
      pitySSR: Number(p.pitySSR ?? p.pity ?? 0),
      pityUR: Number(p.pityUR ?? 0),
      totalPulls: Number(p.totalPulls ?? 0),
      activeElements:
        Array.isArray(p.activeElements) && p.activeElements.length === 2
          ? [p.activeElements[0], p.activeElements[1]]
          : def.player.activeElements,
      unlockedSpellTiers: {
        pyro: Math.max(1, Math.min(4, Number(p.unlockedSpellTiers?.pyro ?? 1))) as SpellTier,
        hydro: Math.max(1, Math.min(4, Number(p.unlockedSpellTiers?.hydro ?? 1))) as SpellTier,
        electro: Math.max(1, Math.min(4, Number(p.unlockedSpellTiers?.electro ?? 1))) as SpellTier,
        aero: Math.max(1, Math.min(4, Number(p.unlockedSpellTiers?.aero ?? 1))) as SpellTier,
        geo: Math.max(1, Math.min(4, Number(p.unlockedSpellTiers?.geo ?? 1))) as SpellTier,
        umbra: Math.max(1, Math.min(4, Number(p.unlockedSpellTiers?.umbra ?? 1))) as SpellTier,
      },
      unlockedSkills,
      equippedSkills,
      equipped: {
        wand: p.equipped?.wand && EQUIPMENT_CATALOG.some((e) => e.id === p.equipped!.wand) ? p.equipped.wand : def.player.equipped.wand,
        robe: p.equipped?.robe && EQUIPMENT_CATALOG.some((e) => e.id === p.equipped!.robe) ? p.equipped.robe : def.player.equipped.robe,
        ring: p.equipped?.ring && EQUIPMENT_CATALOG.some((e) => e.id === p.equipped!.ring) ? p.equipped.ring : def.player.equipped.ring,
        necklace:
          p.equipped?.necklace && EQUIPMENT_CATALOG.some((e) => e.id === p.equipped!.necklace)
            ? p.equipped.necklace
            : def.player.equipped.necklace,
      },
      glamour: {
        wand: p.glamour?.wand ?? null,
        robe: p.glamour?.robe ?? null,
        ring: p.glamour?.ring ?? null,
        necklace: p.glamour?.necklace ?? null,
      },
      inventory,
      pets,
      activePet: p.activePet ?? def.player.activePet,
      unlockedBiomes:
        Array.isArray(p.unlockedBiomes) && p.unlockedBiomes.length > 0
          ? (p.unlockedBiomes as BiomeId[])
          : def.player.unlockedBiomes,
      defeatedBosses: Array.isArray(p.defeatedBosses) ? p.defeatedBosses : [],
      bossClearCounts: (() => {
        const counts: Record<string, number> =
          p.bossClearCounts && typeof p.bossClearCounts === 'object' ? { ...p.bossClearCounts } : {};
        if (Array.isArray(p.defeatedBosses)) {
          for (const bid of p.defeatedBosses) {
            if (!counts[bid] || counts[bid] < 1) counts[bid] = 1;
          }
        }
        return counts;
      })(),
      currentBiome: (p.currentBiome as BiomeId) ?? 'ossuary',
      currentRoom: typeof p.currentRoom === 'number' ? Math.max(0, Math.min(3, p.currentRoom)) : 0,
      openedChests: Array.isArray(p.openedChests) ? p.openedChests : [],
      spireBestFloor: Math.max(0, Number(p.spireBestFloor ?? 0)),
      loadouts: Array.isArray(p.loadouts) && p.loadouts.length === 3 ? p.loadouts : def.player.loadouts,
    },
  };
}

export function getVisualEquipment(save: SaveDataV1, slot: EquipmentSlot): EquipmentDefinition {
  const glamId = save.player.glamour[slot];
  if (glamId) return getEquipmentById(glamId);
  return getEquipmentById(save.player.equipped[slot]);
}

export function getUsedGrimoireCapacity(save: SaveDataV1): number {
  let used = 0;
  for (const id of save.player.equippedSkills) {
    const sk = getSkillById(id);
    if (sk) used += sk.capCost;
  }
  return used;
}

export function awardExperience(save: SaveDataV1, amount: number): { leveledUp: number } {
  let leveledUp = 0;
  if (save.player.level >= 50) return { leveledUp: 0 };
  save.player.exp += Math.round(amount);
  while (save.player.level < 50) {
    const req = expRequiredForLevel(save.player.level);
    if (save.player.exp < req) break;
    save.player.exp -= req;
    save.player.level += 1;
    save.player.ap += 1;
    save.player.maxCap = Math.min(32, 8 + Math.floor(save.player.level * 0.6));
    leveledUp += 1;
  }
  return { leveledUp };
}

export function computePlayerStats(save: SaveDataV1): ComputedPlayerStats {
  const lvl = save.player.level;
  const activeSkills = new Set(save.player.equippedSkills);

  // Base Leveling Curve (GDD 2.2): +12 Max HP, +2 Max Aether, +2 Base Magic ATK per level
  let maxHp = 150 + (lvl - 1) * 12;
  let maxAether = 100 + (lvl - 1) * 2;
  let baseMagicAtk = 26 + (lvl - 1) * 2;
  let def = 15 + Math.floor((lvl - 1) * 1.5);
  let critRate = 0.12;
  let critDmg = 1.5;
  let cdr = 0;
  let fusionBonus = 0;
  let aerialBonus = 0;
  let staggerBonus = 0;
  let magicAtkPct = 0;
  let maxHpPct = 0;
  let baseSlashAether = 14; // GDD 2.1: +14 Aether
  let lifestealPct = 0;

  // Apply 4 Equipment Slots + Refinement Rank (+0..+5, each rank boosts stats/passives by +12%)
  const slots: EquipmentSlot[] = ['wand', 'robe', 'ring', 'necklace'];
  for (const slot of slots) {
    const eqId = save.player.equipped[slot];
    const eq = getEquipmentById(eqId);
    const owned = save.player.inventory.find((i) => i.id === eqId);
    const refineMult = 1 + (owned?.refinement ?? 0) * 0.12;

    if (eq.baseStats.magicAtk) baseMagicAtk += eq.baseStats.magicAtk * refineMult;
    if (eq.baseStats.maxHp) maxHp += eq.baseStats.maxHp * refineMult;
    if (eq.baseStats.def) def += eq.baseStats.def * refineMult;
    if (eq.baseStats.maxAether) maxAether += eq.baseStats.maxAether * refineMult;
    if (eq.baseStats.critRate) critRate += eq.baseStats.critRate * refineMult;
    if (eq.baseStats.critDmg) critDmg += eq.baseStats.critDmg * refineMult;
    if (eq.baseStats.cdr) cdr += eq.baseStats.cdr * refineMult;
    if (eq.baseStats.fusionDmg) fusionBonus += eq.baseStats.fusionDmg * refineMult;

    for (const p of eq.passives) {
      const val = p.value * refineMult;
      switch (p.statKey) {
        case 'magicAtkPct':
          magicAtkPct += val;
          break;
        case 'maxHpPct':
          maxHpPct += val;
          break;
        case 'maxAetherFlat':
          maxAether += val;
          break;
        case 'fusionDmgPct':
          fusionBonus += val;
          break;
        case 'critRate':
          critRate += val;
          break;
        case 'critDmg':
          critDmg += val;
          break;
        case 'cdr':
          cdr += val;
          break;
        case 'aetherOnSlash':
          baseSlashAether += Math.round(val);
          break;
        case 'staggerBonus':
          staggerBonus += val;
          break;
        case 'aerialDmgPct':
          aerialBonus += val;
          break;
        case 'lifestealPct':
          lifestealPct += val;
          break;
      }
    }
  }

  // Skill modifiers (ALL 48 skills evaluated cleanly)
  const elementBonuses: Record<ElementId, number> = {
    pyro: 0,
    hydro: 0,
    electro: 0,
    aero: 0,
    geo: 0,
    umbra: 0,
  };

  let moveSpeedMult = 1.0;
  let attackSpeedMult = 1.0;
  let extraAirJumps = 1; // Double jump baseline (Triple Jump with aero_t2_a)
  let dashCooldownMult = 1.0;
  let dashIframeMult = 1.0;
  let slashRangeMult = 1.0;
  let slashDmgMult = 1.0;
  let pogoDmgMult = 1.0;
  let pogoAetherGain = baseSlashAether;
  let aetherRegenPerSec = 0;
  let healMult = 1.0;
  let fusionCostReduction = 0;
  let dmgTakenMult = 1.0;
  let enemyProjSpeedMult = 1.0;

  // Pyro tree
  if (activeSkills.has('pyro_t1_a')) elementBonuses.pyro += 0.2;
  if (activeSkills.has('pyro_t1_b') && save.player.activeElements.includes('pyro')) {
    baseSlashAether += 5;
  }
  if (activeSkills.has('pyro_t4_b')) fusionBonus += 0.5;

  // Hydro tree
  if (activeSkills.has('hydro_t1_a')) healMult += 0.3;
  if (activeSkills.has('hydro_t1_b')) elementBonuses.hydro += 0.2;
  if (activeSkills.has('hydro_t3_b')) aetherRegenPerSec += 3;
  if (activeSkills.has('hydro_t4_a')) lifestealPct += 0.12;
  if (activeSkills.has('hydro_t4_b')) maxHp += 150;

  // Electro tree
  if (activeSkills.has('electro_t1_a')) {
    elementBonuses.electro += 0.2;
    critRate += 0.12;
  }
  if (activeSkills.has('electro_t1_b')) dashCooldownMult *= 0.75;
  if (activeSkills.has('electro_t2_b')) cdr += 0.2;
  if (activeSkills.has('electro_t4_b')) attackSpeedMult += 0.35;

  // Aero tree
  if (activeSkills.has('aero_t1_a')) moveSpeedMult += 0.18;
  if (activeSkills.has('aero_t2_a')) extraAirJumps = 2; // 1 ground + 2 air = Triple Jump
  if (activeSkills.has('aero_t2_b')) {
    pogoDmgMult += 0.45;
    pogoAetherGain = Math.max(pogoAetherGain, 20);
  }
  if (activeSkills.has('aero_t4_b')) aerialBonus += 0.4;

  // Geo tree
  if (activeSkills.has('geo_t1_a')) {
    maxHp += 80;
    dmgTakenMult *= 0.85;
  }
  if (activeSkills.has('geo_t1_b')) {
    slashDmgMult += 0.25;
    slashRangeMult += 0.22;
  }
  if (activeSkills.has('geo_t4_b')) staggerBonus += 0.6;

  // Umbra tree
  if (activeSkills.has('umbra_t1_b')) {
    elementBonuses.umbra += 0.2;
    critDmg += 0.25;
  }
  if (activeSkills.has('umbra_t2_a')) dashIframeMult += 0.5;
  if (activeSkills.has('umbra_t3_b')) enemyProjSpeedMult *= 0.75;
  if (activeSkills.has('umbra_t4_a')) {
    magicAtkPct += 0.65;
    fusionBonus += 0.65;
    maxHpPct -= 0.3;
  }
  if (activeSkills.has('umbra_t4_b')) fusionCostReduction += 15;

  // Determine Magic Circle Tier (Tier I -> Tier IV) from highest equipped skill tier OR active element spell tier
  let magicCircleTier: 1 | 2 | 3 | 4 = 1;
  for (const id of activeSkills) {
    const sk = getSkillById(id);
    if (!sk) continue;
    if (sk.unlocksTier4Circle) {
      magicCircleTier = 4;
      break;
    }
    if (sk.tier >= 3 && magicCircleTier < 3) magicCircleTier = 3;
    else if (sk.tier >= 2 && magicCircleTier < 2) magicCircleTier = 2;
  }
  const [actA, actB] = save.player.activeElements;
  const tierA = getUnlockedSpellTier(save, actA);
  const tierB = getUnlockedSpellTier(save, actB);
  const maxActiveSpellTier = Math.max(tierA, tierB) as SpellTier;
  if (maxActiveSpellTier > magicCircleTier) {
    magicCircleTier = maxActiveSpellTier;
  }
  // Synergy: each evolved spell tier beyond Tier I empowers Magic Fusion by +8%
  fusionBonus += ((tierA - 1) + (tierB - 1)) * 0.08;

  maxHp = Math.max(80, Math.round(maxHp * (1 + maxHpPct)));
  baseMagicAtk = Math.round(baseMagicAtk * (1 + magicAtkPct));
  maxAether = Math.round(maxAether);
  cdr = Math.min(0.55, cdr);
  critRate = Math.min(0.95, critRate);

  return {
    maxHp,
    maxAether,
    baseMagicAtk,
    def: Math.round(def),
    critRate,
    critDmg,
    cdr,
    moveSpeedMult,
    attackSpeedMult,
    fusionBonus,
    aerialBonus,
    staggerBonus,
    extraAirJumps,
    dashCooldownMult,
    dashIframeMult,
    slashRangeMult,
    slashDmgMult,
    pogoDmgMult,
    pogoAetherGain,
    baseSlashAether,
    aetherRegenPerSec,
    healMult,
    fusionCostReduction,
    dmgTakenMult,
    enemyProjSpeedMult,
    lifestealPct,
    magicCircleTier,
    elementBonuses,
    activeSkills,
  };
}

export function getActivePetStage(save: SaveDataV1, petId: PetId): 1 | 2 | 3 {
  const found = save.player.pets.find((p) => p.id === petId);
  return found?.stage ?? 1;
}

export function getUnlockedSpellTier(save: SaveDataV1, el: ElementId): SpellTier {
  const raw = save.player.unlockedSpellTiers?.[el] ?? 1;
  return Math.max(1, Math.min(4, raw)) as SpellTier;
}

export function getBossAscensionRank(save: SaveDataV1, bossId: string): number {
  const clears = save.player.bossClearCounts?.[bossId] ?? 0;
  return Math.max(1, 1 + clears);
}

export function formatRomanRank(rank: number): string {
  const table = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  return rank >= 1 && rank <= table.length ? table[rank - 1] : `${rank}`;
}
