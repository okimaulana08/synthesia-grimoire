export type ElementId = 'pyro' | 'hydro' | 'electro' | 'aero' | 'geo' | 'umbra';

export type StatusEffectId = 'burn' | 'wet' | 'shock' | 'gale' | 'fracture' | 'cursed' | 'freeze' | 'stun';

export type SkillCategory = 'Attack' | 'Buff' | 'Debuff' | 'Crowd Control' | 'Summon' | 'Heal' | 'Shield' | 'Mobility';

export type Rarity = 'C' | 'R' | 'SR' | 'SSR' | 'UR';

export type EquipmentSlot = 'wand' | 'robe' | 'ring' | 'necklace';

export type PetId = 'ignis' | 'lumina' | 'aegis' | 'volt' | 'umbra' | 'tide';

export type BiomeId = 'ossuary' | 'fungal' | 'citadel' | 'clockwork' | 'abyss';

export type SlashDirection = 'left' | 'right' | 'up' | 'down';

export type SpellTier = 1 | 2 | 3 | 4;

export type SpellKind =
  | 'fireball'
  | 'flameshot'
  | 'blazewave'
  | 'inferno'
  | 'aquabolt'
  | 'tidalwave'
  | 'maelstrom'
  | 'deluge'
  | 'sparkbolt'
  | 'chainarc'
  | 'voltbarrage'
  | 'judgement'
  | 'windblade'
  | 'galecutter'
  | 'cyclonesurge'
  | 'tempestrequiem'
  | 'stoneshard'
  | 'obsidianspikes'
  | 'quakefissure'
  | 'meteorshatter'
  | 'shadowbolt'
  | 'abyssaltendril'
  | 'eclipsering'
  | 'voidsingularity';

export interface SpellDefinition {
  id: string;
  name: string;
  element: ElementId;
  tier: SpellTier;
  cost: number;
  cooldown: number;
  multiplier: number;
  staggerMultiplier: number;
  description: string;
  kind: SpellKind;
}

export interface ElementDefinition {
  id: ElementId;
  name: string;
  subtitle: string;
  coreHex: string;
  glowHex: string;
  coreNum: number;
  glowNum: number;
  statusId: StatusEffectId;
  statusName: string;
  statusDescription: string;
  iconCell: { col: number; row: number };
  symbol: string;
  spells: [SpellDefinition, SpellDefinition, SpellDefinition, SpellDefinition];
}

export interface FusionDefinition {
  id: string;
  pair: [ElementId, ElementId];
  name: string;
  cost: number;
  cooldown: number;
  multiplier: number;
  staggerMultiplier: number;
  description: string;
  behavior:
    | 'vortex'
    | 'railgun'
    | 'storm'
    | 'blizzard'
    | 'prison'
    | 'tempest'
    | 'voidblink'
    | 'magma'
    | 'steam'
    | 'hellfire'
    | 'mire'
    | 'magnetar'
    | 'sandstorm'
    | 'scythe'
    | 'monolith';
}

export interface SkillNodeDefinition {
  id: string;
  element: ElementId;
  tier: 1 | 2 | 3 | 4;
  slot: 'a' | 'b';
  name: string;
  category: SkillCategory;
  apCost: number;
  capCost: number;
  isKeystone?: boolean;
  unlocksTier4Circle?: boolean;
  description: string;
}

export interface PetStageVisual {
  stage: 1 | 2 | 3;
  title: string;
  scale: number;
  primaryColor: number;
  secondaryColor: number;
  glowColor: number;
  powerValue: number;
  spriteAsset: string;
}

export interface PetDefinition {
  id: PetId;
  name: string;
  role: string;
  element: ElementId | 'light';
  cooldown: number;
  description: string;
  stages: [PetStageVisual, PetStageVisual, PetStageVisual];
}

export interface EquipmentPassive {
  name: string;
  description: string;
  statKey:
    | 'magicAtkPct'
    | 'maxHpPct'
    | 'maxAetherFlat'
    | 'fusionDmgPct'
    | 'critRate'
    | 'critDmg'
    | 'cdr'
    | 'aetherOnSlash'
    | 'staggerBonus'
    | 'aerialDmgPct'
    | 'shieldOnFusion'
    | 'lifestealPct';
  value: number;
}

export interface EquipmentVisualStyle {
  primaryColor: number;
  secondaryColor: number;
  trimColor: number;
  glowColor: number;
  hasGalaxyLining?: boolean;
  hasCosmicAura?: boolean;
  wandCrownStyle?: 'classic' | 'solar' | 'void' | 'astral' | 'crystal';
}

export interface EquipmentDefinition {
  id: string;
  name: string;
  slot: EquipmentSlot;
  rarity: Rarity;
  baseStats: {
    magicAtk?: number;
    maxHp?: number;
    def?: number;
    maxAether?: number;
    critRate?: number;
    critDmg?: number;
    cdr?: number;
    fusionDmg?: number;
  };
  passives: EquipmentPassive[];
  visual: EquipmentVisualStyle;
  description: string;
}

export interface PlatformRect {
  x: number;
  y: number;
  w: number;
  h: number;
  oneWay?: boolean;
  kind?: 'stone' | 'mushroom' | 'obsidian' | 'bronze' | 'void' | 'wall';
}

export interface HazardRect {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'crystal_spikes' | 'spore_vent' | 'refractor' | 'gear' | 'void_rift';
  pogoable: boolean;
  damage: number;
}

export interface BossDefinition {
  id: string;
  biomeId: BiomeId;
  name: string;
  title: string;
  maxHp: number;
  def: number;
  atk: number;
  maxStagger: number;
  primaryColor: number;
  secondaryColor: number;
  glowColor: number;
  speed: number;
  pattern: 'warden' | 'matriarch' | 'archmage' | 'chronos' | 'sovereign';
  portraitAsset: string;
  spriteAsset: string;
  shardReward: number;
  dewReward: number;
  expReward: number;
}

export interface BiomeDefinition {
  id: BiomeId;
  indexLabel: string;
  name: string;
  atmosphere: string;
  skyTop: number;
  skyBottom: number;
  accentColor: number;
  floorColor: number;
  bgAsset: string;
  arenaWidth: number;
  arenaHeight: number;
  platforms: PlatformRect[];
  hazards: HazardRect[];
  enemyTypes: ('sentinel' | 'wisp' | 'hound' | 'stalker' | 'drone')[];
  boss: BossDefinition;
}

export interface OwnedEquipment {
  id: string;
  refinement: number; // 0 to 5
}

export interface OwnedPet {
  id: PetId;
  stage: 1 | 2 | 3;
}

export interface BuildLoadout {
  id: string;
  name: string;
  activeElements: [ElementId, ElementId];
  equippedSkills: string[];
  activePetId: PetId;
}

export interface RoomChestDef {
  id: string;
  x: number;
  y: number;
  shards: number;
  dew: number;
  apBonus: number;
  label: string;
}

export interface RoomDefinition {
  index: number; // 0: Gauntlet, 1: Crucible, 2: Astral Shrine, 3: Boss Sanctum
  name: string;
  kind: 'gauntlet' | 'crucible' | 'shrine' | 'boss';
  platforms: PlatformRect[];
  hazards: HazardRect[];
  chests: RoomChestDef[];
  shrineX?: number;
  enemySpawns: { x: number; y: number }[];
}

export interface SaveDataV1 {
  gameTitle: string;
  saveVersion: string;
  player: {
    level: number;
    exp: number;
    ap: number;
    maxCap: number;
    shards: number;
    soulDew: number;
    pitySR: number;
    pitySSR: number;
    pityUR: number;
    totalPulls: number;
    activeElements: [ElementId, ElementId];
    unlockedSpellTiers: Record<ElementId, SpellTier>;
    unlockedSkills: string[];
    equippedSkills: string[];
    equipped: {
      wand: string;
      robe: string;
      ring: string;
      necklace: string;
    };
    glamour: {
      wand: string | null;
      robe: string | null;
      ring: string | null;
      necklace: string | null;
    };
    inventory: OwnedEquipment[];
    pets: OwnedPet[];
    activePet: { id: PetId; stage: 1 | 2 | 3 };
    unlockedBiomes: BiomeId[];
    defeatedBosses: string[];
    bossClearCounts: Record<string, number>;
    currentBiome: BiomeId;
    currentRoom: number;
    openedChests: string[];
    spireBestFloor: number;
    loadouts: BuildLoadout[];
  };
}

export interface ComputedPlayerStats {
  maxHp: number;
  maxAether: number;
  baseMagicAtk: number;
  def: number;
  critRate: number;
  critDmg: number;
  cdr: number;
  moveSpeedMult: number;
  attackSpeedMult: number;
  fusionBonus: number;
  aerialBonus: number;
  staggerBonus: number;
  extraAirJumps: number;
  dashCooldownMult: number;
  dashIframeMult: number;
  slashRangeMult: number;
  slashDmgMult: number;
  pogoDmgMult: number;
  pogoAetherGain: number;
  baseSlashAether: number;
  aetherRegenPerSec: number;
  healMult: number;
  fusionCostReduction: number;
  dmgTakenMult: number;
  enemyProjSpeedMult: number;
  lifestealPct: number;
  magicCircleTier: 1 | 2 | 3 | 4;
  elementBonuses: Record<ElementId, number>;
  activeSkills: Set<string>;
}
