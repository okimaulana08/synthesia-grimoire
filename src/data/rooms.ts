import { BIOMES } from './biomes';
import type { BiomeId, PlatformRect, RoomDefinition } from '../types';

const ARENA_W = 1600;
const FLOOR_Y = 700;

/**
 * Generates 4 interconnected Metroidvania-Lite rooms per Biome:
 *   Room 0: Platforming Gauntlet + High-Reach Hidden Chest (Wall-Jump / Pogo)
 *   Room 1: Combat Crucible + Secret Ledge Chest
 *   Room 2: Astral Shrine Checkpoint Sanctuary (Full Heal + Save + Boss Gate)
 *   Room 3: Boss Sanctum (Multi-Phase Signature Boss Arena)
 */
export function getBiomeRooms(biomeId: BiomeId): RoomDefinition[] {
  const b = BIOMES[biomeId];
  const mat: PlatformRect['kind'] =
    biomeId === 'fungal'
      ? 'mushroom'
      : biomeId === 'citadel'
        ? 'obsidian'
        : biomeId === 'clockwork'
          ? 'bronze'
          : biomeId === 'abyss'
            ? 'void'
            : 'stone';
  const hazKind = b.hazards[0]?.kind ?? 'crystal_spikes';

  const baseFloor: PlatformRect = { x: 0, y: FLOOR_Y, w: ARENA_W, h: 120, kind: mat };
  const leftWall: PlatformRect = { x: 0, y: 100, w: 36, h: FLOOR_Y - 100, kind: 'wall' };
  const rightWall: PlatformRect = { x: ARENA_W - 36, y: 100, w: 36, h: FLOOR_Y - 100, kind: 'wall' };

  return [
    {
      index: 0,
      name: 'Outer Approach',
      kind: 'gauntlet',
      platforms: [
        baseFloor,
        leftWall,
        rightWall,
        // Wall-jump climb shaft to reach the Hidden Astral Chest!
        { x: 520, y: 260, w: 34, h: 250, kind: 'wall' },
        { x: 180, y: 560, w: 220, h: 22, oneWay: true, kind: mat },
        { x: 320, y: 410, w: 180, h: 22, oneWay: true, kind: mat },
        { x: 350, y: 245, w: 220, h: 22, oneWay: true, kind: mat }, // Secret Chest Ledge!
        { x: 760, y: 520, w: 260, h: 22, oneWay: true, kind: mat },
        { x: 1120, y: 440, w: 240, h: 22, oneWay: true, kind: mat },
      ],
      hazards: [
        { x: 430, y: FLOOR_Y - 26, w: 130, h: 26, kind: hazKind, pogoable: true, damage: 15 },
        { x: 960, y: FLOOR_Y - 26, w: 140, h: 26, kind: hazKind, pogoable: true, damage: 15 },
      ],
      chests: [
        {
          id: `${biomeId}_chest_gauntlet`,
          x: 445,
          y: 245,
          shards: 260,
          dew: 10,
          apBonus: 1,
          label: 'Astral Vault Chest (+260 Shards, +10 Dew, +1 AP!)',
        },
      ],
      enemySpawns: [
        { x: 680, y: 696 },
        { x: 920, y: 380 },
        { x: 1220, y: 696 },
        { x: 1280, y: 340 },
      ],
    },
    {
      index: 1,
      name: 'Combat Crucible',
      kind: 'crucible',
      platforms: b.platforms,
      hazards: b.hazards,
      chests: [
        {
          id: `${biomeId}_chest_crucible`,
          x: 798,
          y: 295,
          shards: 220,
          dew: 8,
          apBonus: 0,
          label: 'Crucible Relic Chest (+220 Shards, +8 Soul Dew!)',
        },
      ],
      enemySpawns: [
        { x: 560, y: 696 },
        { x: 860, y: 465 },
        { x: 1080, y: 696 },
        { x: 1260, y: 350 },
        { x: 460, y: 350 },
      ],
    },
    {
      index: 2,
      name: 'Astral Shrine',
      kind: 'shrine',
      platforms: [
        baseFloor,
        leftWall,
        rightWall,
        { x: 240, y: 550, w: 220, h: 22, oneWay: true, kind: mat },
        { x: 640, y: 520, w: 320, h: 22, oneWay: true, kind: mat },
        { x: 1140, y: 550, w: 220, h: 22, oneWay: true, kind: mat },
      ],
      hazards: [],
      chests: [],
      shrineX: 800,
      enemySpawns: [],
    },
    {
      index: 3,
      name: `${b.boss.name.split(',')[0]}'s Sanctum`,
      kind: 'boss',
      platforms: b.platforms,
      hazards: b.hazards,
      chests: [],
      enemySpawns: [],
    },
  ];
}
