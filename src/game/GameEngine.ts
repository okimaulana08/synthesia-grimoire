import { Application, Assets, Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import { AudioSynth } from '../core/audioSynth';
import { InputManager } from '../core/inputManager';
import { ObjectPool } from '../core/objectPool';
import {
  awardExperience,
  computePlayerStats,
  formatRomanRank,
  getActivePetStage,
  getBossAscensionRank,
  getUnlockedSpellTier,
  getVisualEquipment,
  persistSave,
} from '../core/saveManager';
import { BIOMES, BIOME_ORDER } from '../data/biomes';
import { ELEMENTS, getElementSpellByTier } from '../data/elements';
import { getEquipmentById } from '../data/equipment';
import { findFusion } from '../data/fusions';
import { getBiomeRooms } from '../data/rooms';
import type {
  BiomeDefinition,
  BiomeId,
  ComputedPlayerStats,
  ElementId,
  FusionDefinition,
  HazardRect,
  PlatformRect,
  RoomChestDef,
  RoomDefinition,
  SaveDataV1,
  SlashDirection,
  SpellDefinition,
  SpellTier,
  StatusEffectId,
} from '../types';
import { AureliusRig } from './AureliusRig';
import { BiomeArtRenderer } from './BiomeArtRenderer';
import { EnemyEntity, EnemyFactory, drawEnemyOverlay } from './EnemySystem';
import { MagicCircleRenderer } from './MagicCircleRenderer';
import { PetFamiliarRig } from './PetFamiliarRig';
import { ProjectileShape, SpellVfxRenderer } from './SpellVfxRenderer';
import { VfxAssets } from './VfxAssetBank';
import { WorldPropsRenderer } from './WorldPropsRenderer';

interface PooledProjectile {
  active: boolean;
  friendly: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  damage: number;
  stagger: number;
  color: number;
  glowColor: number;
  element: ElementId | null;
  status: StatusEffectId | null;
  shape: ProjectileShape;
  pierce: boolean;
  homing: boolean;
  boomerang: boolean;
  bounces: boolean;
  gravity: number;
  ignoreDef: boolean;
  isFusion: boolean;
  isVortex: boolean;
  isZone: boolean;
  tickTimer: number;
  hitIds: Set<number>;
  applyCrystalPrison?: boolean;
  applyFreeze?: boolean;
  applyStun?: boolean;
  applyAtkDebuff?: boolean;
  siphonAether?: number;
  pullTarget?: boolean;
  critBonus?: number;
}

interface PooledParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: number;
  life: number;
  maxLife: number;
  gravity: number;
}

interface PooledDamageText {
  text: Text;
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  popScale: number;
}

interface ActiveBulwark {
  x: number;
  y: number;
  w: number;
  h: number;
  timer: number;
}

interface ActiveShadowClone {
  x: number;
  y: number;
  timer: number;
  damage: number;
}

interface LootDrop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: 'shard' | 'dew';
  amount: number;
  life: number;
}

interface BossSpecialHazard {
  kind: 'delayed_blast' | 'black_hole' | 'clock_beam' | 'time_slow';
  x: number;
  y: number;
  radius: number;
  angle: number;
  timer: number;
  maxTimer: number;
  damage: number;
  color: number;
  detonated?: boolean;
}

export interface StageClearSummary {
  bossName: string;
  biomeName: string;
  timeSec: number;
  maxCombo: number;
  parries: number;
  totalDamage: number;
  rank: 'S' | 'A' | 'B';
  shardsEarned: number;
  dewEarned: number;
  isSpire: boolean;
  spireFloor: number;
  bossAscensionRank: number;
  nextBossAscensionRank: number;
  bonusApEarned: number;
}

export interface HudSnapshot {
  hp: number;
  maxHp: number;
  shield: number;
  aether: number;
  maxAether: number;
  combo: number;
  spellACooldownRatio: number;
  spellBCooldownRatio: number;
  fusionCooldownRatio: number;
  dashCooldownRatio: number;
  roomIndex: number;
  roomName: string;
  isSpireMode: boolean;
  spireFloor: number;
  boss: {
    name: string;
    hp: number;
    maxHp: number;
    stagger: number;
    maxStagger: number;
    staggerBroken: boolean;
    phase: 1 | 2;
    ascensionRank: number;
  } | null;
  enemiesRemaining: number;
  chant: {
    slot: 'A' | 'B';
    element: ElementId;
    tier: SpellTier;
    maxTier: SpellTier;
    spellName: string;
    cost: number;
    progress: number; // 0..1 overall progress toward maxTier
  } | null;
}

export interface EngineCallbacks {
  onHudUpdate: (snap: HudSnapshot) => void;
  onSaveChanged: () => void;
  onToast: (msg: string) => void;
  onFusionCutIn: (fusion: FusionDefinition, onComplete: () => void) => void;
  onBossIntro?: (name: string, title: string) => void;
  onStageClear?: (summary: StageClearSummary) => void;
}

// GDD Section 2.1 Exact Physics Constants (60 Hz Fixed Timestep)
const FIXED_DT = 1 / 60;
const RUN_SPEED = 345;
const RUN_ACCEL_TIME = 0.04;
const JUMP_VEL = -660;
const RISE_GRAVITY = 1580;
const FALL_GRAVITY = 2300;
const MAX_FALL_SPEED = 920;
const COYOTE_TIME = 0.1;
const DASH_DIST = 220;
const DASH_DURATION = 0.17;
const DASH_SPEED = DASH_DIST / DASH_DURATION;
const DASH_COOLDOWN = 0.62;
const DASH_IFRAME = 0.2;
const WALL_SLIDE_MAX = 140;
const SLASH_ACTIVE = 0.16;
const SLASH_COOLDOWN = 0.24;
const HITSTOP_DURATION = 0.042;
const POGO_BOUNCE_VEL = -610;
const FOCUS_HEAL_HOLD = 0.95;
const FOCUS_HEAL_COST = 30;
const FOCUS_HEAL_PCT = 0.25;

export class GameEngine {
  private app!: Application;
  private readonly hostEl: HTMLElement;
  public readonly audio: AudioSynth;
  public readonly input: InputManager;
  public save: SaveDataV1;
  private stats: ComputedPlayerStats;
  private readonly callbacks: EngineCallbacks;

  // PixiJS 3-Layer Scene Graph
  private bgLayer = new Container();
  private bgSprite: Sprite | null = null;
  private bgFallback = new Graphics();
  private phaseOverlay = new Graphics();
  private worldLayer = new Container();
  private biomeArt = new BiomeArtRenderer();
  private worldProps = new WorldPropsRenderer();
  private spellVfx = new SpellVfxRenderer();
  private hazardGraphics = new Graphics();
  private interactiveGraphics = new Graphics();
  private entityLayer = new Container();
  private magicCircles = new MagicCircleRenderer();
  private fxGraphics = new Graphics();
  private textLayer = new Container();
  private portalLeftLabel!: Text;
  private portalRightLabel!: Text;

  private aureliusRig!: AureliusRig;
  private petRig!: PetFamiliarRig;

  // Object Pools (Section 7.1)
  private projPool!: ObjectPool<PooledProjectile>;
  private particlePool!: ObjectPool<PooledParticle>;
  private dmgTextPool!: ObjectPool<PooledDamageText>;

  // Player Physics & Combat State
  private px = 260;
  private py = 650;
  private pvx = 0;
  private pvy = 0;
  private readonly pw = 30;
  private readonly ph = 54;
  private facing: 1 | -1 = 1;
  private grounded = false;
  private standingOneWay = false;
  private dropThroughTimer = 0;
  private wallSlideDir: -1 | 0 | 1 = 0;
  private coyoteTimer = 0;
  private airJumpsLeft = 1;

  private hp = 150;
  private aether = 65;
  private shield = 0;
  private dashTimer = 0;
  private dashCooldown = 0;
  private dashDir: 1 | -1 = 1;
  private airDashUsed = false;
  private dashHitIds = new Set<number>();

  private invulnTimer = 0;
  private hurtTimer = 0;
  private slashTimer = 0;
  private slashDuration = SLASH_ACTIVE;
  private slashCooldown = 0;
  private slashDir: SlashDirection = 'right';
  private slashHitIds = new Set<number>();
  private castTimer = 0;

  private spellACd = 0;
  private spellAMaxCd = 0.65;
  private spellBCd = 0;
  private spellBMaxCd = 0.65;
  private fusionCd = 0;
  private fusionMaxCd = 4.5;

  // Hold-to-Chant Escalating Tier I-IV State
  private chantState: {
    slot: 'A' | 'B';
    element: ElementId;
    holdTime: number;
    tier: SpellTier;
    maxTier: SpellTier;
  } | null = null;
  private chantDimAlpha = 0;
  private cataclysmDimTimer = 0;

  private healHoldTimer = 0;
  private diamondBodyCd = 0;
  private wispOrbitTimer = 0;
  private sentinelTurretTimer = 0;
  private shrineHealCooldown = 0;
  private portalCooldown = 0;

  // Multi-Room Metroidvania & Endless Spire State
  private biome: BiomeDefinition;
  private rooms: RoomDefinition[] = [];
  private activeRoom!: RoomDefinition;
  private activePlatforms: PlatformRect[] = [];
  private activeHazards: HazardRect[] = [];
  private activeChests: RoomChestDef[] = [];
  public isSpireMode = false;
  public spireFloor = 0;

  // Combat Entities, Drops & Signature Boss Hazards
  private enemies: EnemyEntity[] = [];
  private bulwarks: ActiveBulwark[] = [];
  private shadowClones: ActiveShadowClone[] = [];
  private lootDrops: LootDrop[] = [];
  private bossHazards: BossSpecialHazard[] = [];

  // Boss Fight Stats (for Stage Clear Rank S/A/B Summary!)
  private fightStartTime = 0;
  private fightMaxCombo = 0;
  private fightParries = 0;
  private fightTotalDamage = 0;

  // Juice, Dynamic Camera Zoom & Phase II Atmosphere
  private time = 0;
  private accumulator = 0;
  private hitstopTimer = 0;
  private shakeTimer = 0;
  private shakeStrength = 0;
  private camX = 0;
  private camY = 0;
  private camZoom = 1.0;
  private targetCamZoom = 1.0;
  private zoomPulseTimer = 0;
  private phase2TintAlpha = 0;
  private combo = 0;
  private comboTimer = 0;
  private paused = true;
  private cutInFrozen = false;
  private pendingFusion: FusionDefinition | null = null;
  private bgTextureCache = new Map<string, Texture>();
  private hudThrottle = 0;

  constructor(
    hostEl: HTMLElement,
    save: SaveDataV1,
    audio: AudioSynth,
    input: InputManager,
    callbacks: EngineCallbacks,
  ) {
    this.hostEl = hostEl;
    this.save = save;
    this.audio = audio;
    this.input = input;
    this.callbacks = callbacks;
    this.stats = computePlayerStats(save);
    this.biome = BIOMES[save.player.currentBiome] ?? BIOMES.ossuary;
    this.hp = this.stats.maxHp;
    this.aether = Math.round(this.stats.maxAether * 0.65);
  }

  public async init(): Promise<void> {
    this.app = new Application();
    const initOpts = {
      resizeTo: this.hostEl,
      width: Math.max(320, this.hostEl.clientWidth || window.innerWidth || 960),
      height: Math.max(240, this.hostEl.clientHeight || window.innerHeight || 540),
      backgroundColor: 0x090c18,
      antialias: true,
      powerPreference: 'high-performance' as const,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    };
    try {
      await this.app.init({ ...initOpts, preference: 'webgl' });
    } catch {
      await this.app.init(initOpts);
    }
    this.hostEl.appendChild(this.app.canvas);

    VfxAssets.preloadAll();
    this.app.stage.addChild(this.bgLayer, this.worldLayer, this.biomeArt.foregroundRoot, this.phaseOverlay);
    this.bgLayer.addChild(this.bgFallback);
    this.worldLayer.addChild(
      this.biomeArt.staticRoot,
      this.biomeArt.dynamicRoot,
      this.worldProps.root,
      this.interactiveGraphics,
      this.hazardGraphics,
      this.magicCircles.root,
      this.entityLayer,
      this.spellVfx.root,
      this.fxGraphics,
      this.textLayer,
    );

    // Initialize Object Pools
    this.projPool = new ObjectPool<PooledProjectile>(
      () => ({
        active: false,
        friendly: true,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        radius: 10,
        life: 0,
        maxLife: 1,
        damage: 10,
        stagger: 10,
        color: 0xffffff,
        glowColor: 0xffffff,
        element: null,
        status: null,
        shape: 'orb',
        pierce: false,
        homing: false,
        boomerang: false,
        bounces: false,
        gravity: 0,
        ignoreDef: false,
        isFusion: false,
        isVortex: false,
        isZone: false,
        tickTimer: 0,
        hitIds: new Set(),
      }),
      (p) => {
        p.active = true;
        p.friendly = true;
        p.shape = 'orb';
        p.pierce = false;
        p.homing = false;
        p.boomerang = false;
        p.bounces = false;
        p.gravity = 0;
        p.ignoreDef = false;
        p.isFusion = false;
        p.isVortex = false;
        p.isZone = false;
        p.tickTimer = 0;
        p.applyCrystalPrison = false;
        p.applyFreeze = false;
        p.applyStun = false;
        p.applyAtkDebuff = false;
        p.siphonAether = 0;
        p.pullTarget = false;
        p.critBonus = 0;
        p.hitIds.clear();
      },
      112,
    );

    this.particlePool = new ObjectPool<PooledParticle>(
      () => ({ x: 0, y: 0, vx: 0, vy: 0, size: 3, color: 0xffffff, life: 0, maxLife: 0.4, gravity: 0 }),
      (p) => {
        p.gravity = 0;
      },
      260,
    );

    const dmgStyle = new TextStyle({
      fontFamily: 'Cinzel, serif',
      fontSize: 18,
      fontWeight: '900',
      fill: 0xfff8eb,
      stroke: { color: 0x26183d, width: 4 },
    });
    const portalLabelStyle = new TextStyle({
      fontFamily: 'Cinzel, serif',
      fontSize: 12,
      fontWeight: '800',
      fill: 0xfff8eb,
      stroke: { color: 0x160d29, width: 4 },
      letterSpacing: 1,
    });
    this.portalLeftLabel = new Text({ text: '', style: portalLabelStyle.clone() });
    this.portalLeftLabel.anchor.set(0.5);
    this.portalLeftLabel.visible = false;
    this.portalRightLabel = new Text({ text: '', style: portalLabelStyle.clone() });
    this.portalRightLabel.anchor.set(0.5);
    this.portalRightLabel.visible = false;
    this.textLayer.addChild(this.portalLeftLabel, this.portalRightLabel);
    this.dmgTextPool = new ObjectPool<PooledDamageText>(
      () => {
        const t = new Text({ text: '', style: dmgStyle.clone() });
        t.anchor.set(0.5);
        t.visible = false;
        this.textLayer.addChild(t);
        return { text: t, x: 0, y: 0, vy: -70, life: 0, maxLife: 0.75, popScale: 1 };
      },
      (d) => {
        d.text.visible = true;
        d.text.alpha = 1;
        d.text.scale.set(1);
      },
      54,
    );

    // Initialize Aurelius 2D Paperdoll Rig & Active Pet Familiar
    this.aureliusRig = new AureliusRig({
      wand: getVisualEquipment(this.save, 'wand'),
      robe: getVisualEquipment(this.save, 'robe'),
      ring: getVisualEquipment(this.save, 'ring'),
      necklace: getVisualEquipment(this.save, 'necklace'),
    });
    this.entityLayer.addChild(this.aureliusRig.root);

    const petStage = getActivePetStage(this.save, this.save.player.activePet.id);
    this.petRig = new PetFamiliarRig(this.save.player.activePet.id, petStage);
    this.petRig.x = this.px - 60;
    this.petRig.y = this.py - 60;
    this.entityLayer.addChild(this.petRig.root);

    await this.loadBiome(this.biome.id, this.save.player.currentRoom ?? 0);

    // Fixed-timestep 60 Hz PixiJS ticker loop
    this.app.ticker.add((ticker) => {
      const frameDt = Math.min(0.05, ticker.deltaMS / 1000);
      this.accumulator += frameDt;
      while (this.accumulator >= FIXED_DT) {
        this.fixedStep(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
      this.renderFrame();
    });
  }

  public setPaused(val: boolean): void {
    this.paused = val;
  }

  public refreshPlayerBuild(): void {
    const prevMaxHp = this.stats.maxHp;
    this.stats = computePlayerStats(this.save);
    if (this.stats.maxHp > prevMaxHp) {
      this.hp += this.stats.maxHp - prevMaxHp;
    }
    this.hp = Math.min(this.hp, this.stats.maxHp);
    this.aether = Math.min(this.aether, this.stats.maxAether);

    this.aureliusRig.applyVisuals({
      wand: getVisualEquipment(this.save, 'wand'),
      robe: getVisualEquipment(this.save, 'robe'),
      ring: getVisualEquipment(this.save, 'ring'),
      necklace: getVisualEquipment(this.save, 'necklace'),
    });

    const stage = getActivePetStage(this.save, this.save.player.activePet.id);
    this.save.player.activePet.stage = stage;
    this.petRig.setPet(this.save.player.activePet.id, stage);
    this.emitHud();
  }

  public async loadBiome(biomeId: BiomeId, roomIndex = 0): Promise<void> {
    this.isSpireMode = false;
    this.spireFloor = 0;
    this.biome = BIOMES[biomeId];
    this.save.player.currentBiome = biomeId;
    this.rooms = getBiomeRooms(biomeId);

    void this.loadBiomeBackground(this.biome.bgAsset);
    void EnemyFactory.preloadBossSprite(this.biome.boss.spriteAsset);
    this.loadRoom(roomIndex, false);
    void persistSave(this.save);
  }

  public loadRoom(roomIndex: number, enterFromRight = false): void {
    const clamped = Math.max(0, Math.min(this.rooms.length - 1, roomIndex));
    this.activeRoom = this.rooms[clamped];
    this.save.player.currentRoom = clamped;
    this.activePlatforms = this.activeRoom.platforms;
    this.activeHazards = this.activeRoom.hazards;
    this.activeChests = this.activeRoom.chests;
    this.chantState = null;
    this.clearArenaEntities();

    this.px = enterFromRight ? this.biome.arenaWidth - 130 : 140;
    this.py = 650;
    this.pvx = 0;
    this.pvy = 0;
    this.facing = enterFromRight ? -1 : 1;
    this.portalCooldown = 0.85;

    this.drawBiomeArchitecture();

    if (this.activeRoom.kind === 'boss') {
      this.spawnBiomeBoss();
    } else if (this.activeRoom.kind === 'shrine') {
      this.hp = this.stats.maxHp;
      this.aether = this.stats.maxAether;
      this.audio.setMusicContext(this.biome.id, false, false);
      this.callbacks.onToast('Astral Shrine — Vitality & Aether fully restored!');
    } else {
      this.spawnRoomEnemies();
      this.audio.setMusicContext(this.biome.id, false, false);
    }

    this.emitHud();
    this.callbacks.onSaveChanged();
  }

  public startSpireFloor(floor: number): void {
    this.isSpireMode = true;
    this.spireFloor = Math.max(1, floor);
    const biomeId = BIOME_ORDER[(this.spireFloor - 1) % BIOME_ORDER.length];
    this.biome = BIOMES[biomeId];
    this.rooms = getBiomeRooms(biomeId);
    this.activeRoom = this.rooms[3]; // Boss Sanctum layout
    this.activePlatforms = this.activeRoom.platforms;
    this.activeHazards = this.activeRoom.hazards;
    this.activeChests = [];

    void this.loadBiomeBackground(this.biome.bgAsset);
    void EnemyFactory.preloadBossSprite(this.biome.boss.spriteAsset);
    this.drawBiomeArchitecture();

    this.px = 220;
    this.py = 650;
    this.pvx = 0;
    this.pvy = 0;
    this.hp = this.stats.maxHp;
    this.aether = Math.max(this.aether, Math.round(this.stats.maxAether * 0.75));
    this.spawnBiomeBoss(1 + (this.spireFloor - 1) * 0.22);
    this.callbacks.onToast(`ENDLESS ASTRAL SPIRE — FLOOR ${this.spireFloor}!`);
  }

  public getCurrentRooms(): RoomDefinition[] {
    return this.rooms;
  }

  private async loadBiomeBackground(url: string): Promise<void> {
    try {
      let tex = this.bgTextureCache.get(url);
      if (!tex) {
        tex = await Assets.load<Texture>(url);
        this.bgTextureCache.set(url, tex);
      }
      if (this.bgSprite) {
        this.bgLayer.removeChild(this.bgSprite);
        this.bgSprite.destroy();
      }
      this.bgSprite = new Sprite(tex);
      this.bgSprite.alpha = 0.88;
      this.bgLayer.addChild(this.bgSprite);
    } catch {
      // Fallback gradient remains visible
    }
  }

  private drawBiomeArchitecture(): void {
    const b = this.biome;
    this.bgFallback.clear();
    this.bgFallback.rect(0, 0, 2200, 1400).fill(b.skyTop);
    this.bgFallback.rect(0, 420, 2200, 900).fill({ color: b.skyBottom, alpha: 0.72 });
    this.biomeArt.setupBiome(b, this.activePlatforms);
  }

  private drawDynamicWorldObjects(): void {
    // 1. Hand-Drawn Kling AI World Landmarks, Chests, Portals, Biome Floor Traps & Geo Bulwarks!
    const bossAlive = this.enemies.some((e) => e.isBoss);
    const showLeftPortal = !this.isSpireMode && !bossAlive && this.activeRoom.index > 0;
    const showRightPortal = !this.isSpireMode && !bossAlive && this.activeRoom.index < this.rooms.length - 1;
    const rightIsBoss = showRightPortal && this.rooms[this.activeRoom.index + 1]?.kind === 'boss';

    this.worldProps.update({
      time: this.time,
      arenaWidth: this.biome.arenaWidth,
      showLeftPortal,
      showRightPortal,
      rightPortalIsBoss: rightIsBoss,
      shrineX: this.activeRoom.shrineX,
      chests: this.activeChests,
      openedChestIds: this.save.player.openedChests,
      hazards: this.activeHazards,
      bulwarks: this.bulwarks,
    });

    // Ambient volumetric mist/spore/void wisps rising softly from hazardous floor traps!
    if (Math.random() < 0.14) {
      for (const h of this.activeHazards) {
        if (h.kind === 'spore_vent' || h.kind === 'void_rift' || h.kind === 'crystal_spikes') {
          const sx = h.x + Math.random() * h.w;
          const col = h.kind === 'spore_vent' ? 0xa855f7 : h.kind === 'void_rift' ? 0x6b21a8 : 0x3b1826;
          this.spellVfx.spawnSmokePuff(sx, h.y + h.h - 10, col, 32, 0.3, (Math.random() - 0.5) * 14, -22, 0.72);
        }
      }
    }

    // Floating Destination Labels above Left / Right Gothic-Astral Portals
    this.portalLeftLabel.visible = false;
    this.portalRightLabel.visible = false;
    if (showLeftPortal) {
      const prevRoom = this.rooms[this.activeRoom.index - 1];
      this.portalLeftLabel.text = `← ${prevRoom.name.toUpperCase()}`;
      this.portalLeftLabel.position.set(112, 546 + Math.sin(this.time * 3.2) * 3);
      this.portalLeftLabel.visible = true;
    }
    if (showRightPortal) {
      const nextRoom = this.rooms[this.activeRoom.index + 1];
      const px = this.biome.arenaWidth - 76;
      this.portalRightLabel.text = rightIsBoss ? `☠ ${nextRoom.name.toUpperCase()} →` : `${nextRoom.name.toUpperCase()} →`;
      this.portalRightLabel.position.set(px - 36, 546 + Math.sin(this.time * 3.2 + 1) * 3);
      this.portalRightLabel.visible = true;
    }

    // 2. Shadow Clones & Boss Signature Hazards are rendered via hand-painted SpellVfxRenderer!
    this.hazardGraphics.clear();

    this.interactiveGraphics.clear();
    // Physical Magnet Loot Drops (Starlight Shards & Soul Dew!)
    for (const drop of this.lootDrops) {
      const col = drop.kind === 'shard' ? 0xfde047 : 0x38bdf8;
      this.interactiveGraphics.circle(drop.x, drop.y, 14).fill({ color: col, alpha: 0.28 });
      this.interactiveGraphics
        .poly([drop.x, drop.y - 8, drop.x + 6.5, drop.y, drop.x, drop.y + 8, drop.x - 6.5, drop.y])
        .fill(col)
        .stroke({ width: 1.6, color: 0xffffff });
    }
  }

  private clearArenaEntities(): void {
    for (const e of this.enemies) {
      this.entityLayer.removeChild(e.container);
      e.container.destroy({ children: true });
    }
    this.enemies = [];
    this.bulwarks = [];
    this.shadowClones = [];
    this.lootDrops = [];
    this.bossHazards = [];
    this.projPool.clear();
    this.particlePool.clear();
    this.magicCircles.clear();
    this.spellVfx.clear();
  }

  public spawnRoomEnemies(): void {
    const biomeIdx = BIOME_ORDER.indexOf(this.biome.id) + 1;
    const bossRank = getBossAscensionRank(this.save, this.biome.boss.id);
    // Soft World Scaling: mobs scale with Biome Boss Ascension Rank + gentle Player Level floor
    const levelLift = Math.max(0, (this.save.player.level - biomeIdx * 4) * 0.055);
    const worldScale = (1 + (bossRank - 1) * 0.35) * (1 + levelLift);

    const pool = this.biome.enemyTypes;
    const spawns = this.activeRoom.enemySpawns.length > 0
      ? this.activeRoom.enemySpawns
      : [
          { x: 640, y: 696 },
          { x: 960, y: 465 },
          { x: 1180, y: 696 },
          { x: 1320, y: 360 },
        ];
    for (let i = 0; i < spawns.length; i++) {
      const kind = pool[i % pool.length];
      const pos = spawns[i];
      const enemy = EnemyFactory.createRegular(
        kind,
        pos.x,
        kind === 'wisp' || kind === 'drone' ? pos.y - 95 : pos.y,
        biomeIdx,
        worldScale,
      );
      this.enemies.push(enemy);
      this.entityLayer.addChild(enemy.container);
    }
  }

  public spawnArenaWave(): void {
    this.isSpireMode = false;
    this.clearArenaEntities();
    this.spawnRoomEnemies();
    this.audio.setMusicContext(this.biome.id, false, false);
    this.callbacks.onToast(`${this.biome.name} · ${this.activeRoom.name}: Fresh Wave!`);
    this.emitHud();
  }

  public spawnBiomeBoss(spireScale = 1.0): void {
    this.clearArenaEntities();
    const base = this.biome.boss;
    const biomeIdx = BIOME_ORDER.indexOf(this.biome.id) + 1;
    let ascensionRank = 1;
    let scaledDef = base;

    if (this.isSpireMode || spireScale > 1) {
      ascensionRank = Math.max(1, this.spireFloor);
      scaledDef = {
        ...base,
        name: `${base.name} (F${this.spireFloor})`,
        maxHp: Math.round(base.maxHp * spireScale),
        atk: Math.round(base.atk * Math.min(2.8, 1 + (spireScale - 1) * 0.48)),
        def: base.def + Math.round((spireScale - 1) * 32),
        maxStagger: Math.round(base.maxStagger * (1 + (spireScale - 1) * 0.28)),
        speed: Math.round(base.speed * Math.min(1.45, 1 + (spireScale - 1) * 0.08)),
        shardReward: Math.round(320 + this.spireFloor * 130),
        dewReward: Math.round(14 + this.spireFloor * 5),
      };
    } else {
      // Dynamic Boss Ascension Rank (★ I -> ★ II -> ★ III ...) + Adaptive Level Scaling!
      ascensionRank = getBossAscensionRank(this.save, base.id);
      const r = ascensionRank - 1;
      const levelLift = Math.max(0, (this.save.player.level - biomeIdx * 4) * 0.075);
      const hpMult = (1 + r * 0.58 + Math.pow(r, 1.3) * 0.14) * (1 + levelLift);
      const atkMult = (1 + r * 0.24) * (1 + levelLift * 0.45);
      const staggerMult = 1 + r * 0.22;
      const speedMult = 1 + Math.min(0.42, r * 0.075);
      const rewardMult = 1 + r * 0.45;
      const roman = formatRomanRank(ascensionRank);

      scaledDef = {
        ...base,
        name: ascensionRank > 1 ? `${base.name} · ★ ${roman}` : base.name,
        title: ascensionRank > 1 ? `ASCENDED RANK ${roman} · ${base.title}` : base.title,
        maxHp: Math.round(base.maxHp * hpMult),
        atk: Math.round(base.atk * atkMult),
        def: base.def + r * 14 + Math.round(levelLift * 18),
        maxStagger: Math.round(base.maxStagger * staggerMult),
        speed: Math.round(base.speed * speedMult),
        shardReward: Math.round(base.shardReward * rewardMult),
        dewReward: Math.round(base.dewReward * (1 + r * 0.38)),
        expReward: Math.round(base.expReward * (1 + r * 0.5)),
      };
    }

    const boss = EnemyFactory.createBoss(scaledDef, 1180, 696, ascensionRank);
    this.enemies.push(boss);
    this.entityLayer.addChild(boss.container);
    this.magicCircles.spawn(boss.x, boss.y - 96, 4, scaledDef.secondaryColor, 0xd4af37, 112, 1.35);
    this.addShake(0.35, 11);
    this.triggerZoomPulse(1.07, 0.55);
    this.audio.playFusion();
    this.audio.setMusicContext(this.biome.id, true, false);

    // Reset Stage Clear combat analytics
    this.fightStartTime = this.time;
    this.fightMaxCombo = 0;
    this.fightParries = 0;
    this.fightTotalDamage = 0;

    this.callbacks.onBossIntro?.(scaledDef.name, scaledDef.title);
    this.emitHud();
  }

  private triggerZoomPulse(zoom: number, duration: number): void {
    this.targetCamZoom = Math.max(this.targetCamZoom, zoom);
    this.zoomPulseTimer = Math.max(this.zoomPulseTimer, duration);
  }

  private spawnLootBurst(x: number, y: number, shards: number, dew: number): void {
    const shardPieces = Math.min(8, Math.max(2, Math.ceil(shards / 70)));
    const perShard = Math.round(shards / shardPieces);
    for (let i = 0; i < shardPieces; i++) {
      this.lootDrops.push({
        x,
        y: y - 24,
        vx: (Math.random() - 0.5) * 280,
        vy: -240 - Math.random() * 190,
        kind: 'shard',
        amount: perShard,
        life: 16,
      });
    }
    const dewPieces = Math.min(5, Math.max(1, Math.ceil(dew / 6)));
    const perDew = Math.max(1, Math.round(dew / dewPieces));
    for (let i = 0; i < dewPieces; i++) {
      this.lootDrops.push({
        x,
        y: y - 24,
        vx: (Math.random() - 0.5) * 240,
        vy: -200 - Math.random() * 170,
        kind: 'dew',
        amount: perDew,
        life: 16,
      });
    }
  }

  private fixedStep(dt: number): void {
    if (this.paused || this.cutInFrozen) return;
    this.time += dt;

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    const inp = this.input.sample(dt);
    this.updateTimers(dt);
    this.updatePlayerMovement(dt, inp);
    this.updatePlayerCombat(dt, inp);
    this.updateInteractivesAndLoot(dt);
    this.updatePetAndSummons(dt);
    this.updateEnemies(dt);
    this.updateBossSpecialHazards(dt);
    this.updateProjectiles(dt);
    this.updateParticlesAndTexts(dt);
    this.magicCircles.update(dt, this.px, this.py - 30);
    this.biomeArt.update(dt);

    // Update Continuous Hold-to-Chant Magic Circle Aura & Arena Focus Dimming
    if (this.chantState) {
      const ch = this.chantState;
      const el = ELEMENTS[ch.element];
      const thresholds = [0, 0.36, 0.78, 1.22];
      const curStart = thresholds[ch.tier - 1] ?? 0;
      const nextEnd = thresholds[ch.tier] ?? 1.22;
      const subProg = ch.tier >= ch.maxTier ? 1 : Math.max(0, Math.min(1, (ch.holdTime - curStart) / Math.max(0.05, nextEnd - curStart)));
      this.magicCircles.updateChantAura(dt, true, this.px, this.py, ch.tier, subProg, el.coreNum, el.glowNum);
    } else {
      this.magicCircles.updateChantAura(dt, false, this.px, this.py, 1, 0, 0xffffff, 0xffffff);
    }

    const targetDim =
      this.cataclysmDimTimer > 0
        ? 0.32
        : this.chantState
          ? this.chantState.tier === 4
            ? 0.28
            : this.chantState.tier === 3
              ? 0.14
              : 0
          : 0;
    this.chantDimAlpha += (targetDim - this.chantDimAlpha) * Math.min(1, dt * 7);

    // Dynamic Micro-Zoom & Phase II Lighting smoothing
    if (this.zoomPulseTimer > 0) {
      this.zoomPulseTimer -= dt;
      if (this.zoomPulseTimer <= 0) this.targetCamZoom = 1.0;
    }
    this.camZoom += (this.targetCamZoom - this.camZoom) * Math.min(1, dt * 8);

    const hasPhase2Boss = this.enemies.some((e) => e.isBoss && e.phase === 2);
    const targetP2 = hasPhase2Boss ? 0.16 : 0;
    this.phase2TintAlpha += (targetP2 - this.phase2TintAlpha) * Math.min(1, dt * 2.5);

    // Smooth camera clamped to arena bounds
    const viewW = this.app.screen.width;
    const viewH = this.app.screen.height;
    const maxCamX = Math.max(0, this.biome.arenaWidth - viewW);
    const targetCamX = Math.max(0, Math.min(maxCamX, this.px - viewW * 0.45));
    const targetCamY =
      viewH >= this.biome.arenaHeight
        ? this.biome.arenaHeight - viewH
        : Math.max(0, Math.min(this.biome.arenaHeight - viewH, this.py - viewH * 0.58));
    this.camX += (targetCamX - this.camX) * Math.min(1, dt * 8);
    this.camY += (targetCamY - this.camY) * Math.min(1, dt * 8);

    this.hudThrottle += dt;
    if (this.hudThrottle >= 0.06) {
      this.hudThrottle = 0;
      this.emitHud();
    }
  }

  private updateTimers(dt: number): void {
    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.hurtTimer > 0) this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    if (this.slashCooldown > 0) this.slashCooldown = Math.max(0, this.slashCooldown - dt);
    if (this.castTimer > 0) this.castTimer = Math.max(0, this.castTimer - dt);
    if (this.spellACd > 0) this.spellACd = Math.max(0, this.spellACd - dt);
    if (this.spellBCd > 0) this.spellBCd = Math.max(0, this.spellBCd - dt);
    if (this.fusionCd > 0) this.fusionCd = Math.max(0, this.fusionCd - dt);
    if (this.diamondBodyCd > 0) this.diamondBodyCd = Math.max(0, this.diamondBodyCd - dt);
    if (this.dropThroughTimer > 0) this.dropThroughTimer = Math.max(0, this.dropThroughTimer - dt);
    if (this.shrineHealCooldown > 0) this.shrineHealCooldown = Math.max(0, this.shrineHealCooldown - dt);
    if (this.portalCooldown > 0) this.portalCooldown = Math.max(0, this.portalCooldown - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.cataclysmDimTimer > 0) this.cataclysmDimTimer = Math.max(0, this.cataclysmDimTimer - dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    const regen = this.stats.aetherRegenPerSec + 0.5;
    this.aether = Math.min(this.stats.maxAether, this.aether + regen * dt);

    for (let i = this.bulwarks.length - 1; i >= 0; i--) {
      this.bulwarks[i].timer -= dt;
      if (this.bulwarks[i].timer <= 0) this.bulwarks.splice(i, 1);
    }

    for (let i = this.shadowClones.length - 1; i >= 0; i--) {
      const cl = this.shadowClones[i];
      cl.timer -= dt;
      if (cl.timer <= 0) {
        this.spawnBurst(cl.x, cl.y - 24, 0x6366f1, 0xf472b6, 18);
        this.audio.playSpell('umbra');
        for (const e of this.enemies) {
          if (Math.hypot(e.x - cl.x, e.y - cl.y) < 135) {
            this.damageEnemy(e, cl.damage, 1.35, 'umbra', 'cursed', false, false);
          }
        }
        this.shadowClones.splice(i, 1);
      }
    }
  }

  private updateInteractivesAndLoot(dt: number): void {
    // 1. Open Hidden Astral Chests on touch!
    for (const ch of this.activeChests) {
      if (this.save.player.openedChests.includes(ch.id)) continue;
      if (Math.hypot(this.px - ch.x, this.py - ch.y) < 52) {
        this.save.player.openedChests.push(ch.id);
        if (ch.apBonus > 0) this.save.player.ap += ch.apBonus;
        this.spawnLootBurst(ch.x, ch.y - 10, ch.shards, ch.dew);
        this.audio.playChestOpen();
        this.spawnBurst(ch.x, ch.y - 16, 0xfde047, 0x38bdf8, 26);
        this.callbacks.onToast(ch.label);
        this.callbacks.onSaveChanged();
        void persistSave(this.save);
      }
    }

    // 2. Astral Shrine Checkpoint full heal
    if (this.activeRoom.shrineX && this.shrineHealCooldown <= 0) {
      if (Math.abs(this.px - this.activeRoom.shrineX) < 54 && Math.abs(this.py - 700) < 40) {
        if (this.hp < this.stats.maxHp || this.aether < this.stats.maxAether) {
          this.hp = this.stats.maxHp;
          this.aether = this.stats.maxAether;
          this.shrineHealCooldown = 3.0;
          this.audio.playHeal();
          this.spawnBurst(this.px, this.py - 32, 0x34d399, 0xfef08a, 24);
          this.callbacks.onToast('Astral Shrine Blessed: 100% VIT & Aether Restored!');
          void persistSave(this.save);
        }
      }
    }

    // 3. Seamless Room Portal Transitions
    const bossAlive = this.enemies.some((e) => e.isBoss);
    if (!this.isSpireMode && !bossAlive && this.portalCooldown <= 0) {
      if (this.activeRoom.index > 0 && this.px < 76 && this.py > 560) {
        this.audio.playPortal();
        this.loadRoom(this.activeRoom.index - 1, true);
        return;
      }
      if (this.activeRoom.index < this.rooms.length - 1 && this.px > this.biome.arenaWidth - 76 && this.py > 560) {
        this.audio.playPortal();
        this.loadRoom(this.activeRoom.index + 1, false);
        return;
      }
    }

    // 4. Physical Magnet Loot Drops (bounce off floor, then magnetize smoothly into Aurelius!)
    for (let i = this.lootDrops.length - 1; i >= 0; i--) {
      const d = this.lootDrops[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.lootDrops.splice(i, 1);
        continue;
      }

      const dx = this.px - d.x;
      const dy = this.py - 28 - d.y;
      const dist = Math.hypot(dx, dy);

      if (dist < 240) {
        // Magnetic pull toward Aurelius!
        const pull = 780;
        d.vx += ((dx / Math.max(1, dist)) * pull - d.vx) * Math.min(1, dt * 10);
        d.vy += ((dy / Math.max(1, dist)) * pull - d.vy) * Math.min(1, dt * 10);
      } else {
        d.vy = Math.min(620, d.vy + 1100 * dt);
      }

      d.x += d.vx * dt;
      d.y += d.vy * dt;

      if (d.y > 694) {
        d.y = 694;
        d.vy = -Math.abs(d.vy) * 0.45;
        d.vx *= 0.8;
      }

      if (dist < 28) {
        if (d.kind === 'shard') {
          this.save.player.shards += d.amount;
          this.spawnDamageText(this.px, this.py - 62, `+${d.amount} ✦`, 0xfde047, 13);
        } else {
          this.save.player.soulDew += d.amount;
          this.spawnDamageText(this.px, this.py - 62, `+${d.amount} ❖`, 0x38bdf8, 13);
        }
        this.audio.playLootPickup();
        this.lootDrops.splice(i, 1);
        this.callbacks.onSaveChanged();
      }
    }
  }

  private updatePlayerMovement(dt: number, inp: ReturnType<InputManager['sample']>): void {
    // Check if slowed by Chronos Time-Slow Field
    let timeFieldMult = 1.0;
    for (const bh of this.bossHazards) {
      if (bh.kind === 'time_slow' && Math.hypot(this.px - bh.x, this.py - 26 - bh.y) < bh.radius) {
        timeFieldMult = 0.62;
      }
    }

    // Aether Focus (Heal) channel check
    const canHoldHeal =
      inp.healHeld &&
      this.grounded &&
      Math.abs(inp.moveX) < 0.12 &&
      this.dashTimer <= 0 &&
      this.aether >= FOCUS_HEAL_COST &&
      this.hp < this.stats.maxHp;

    if (canHoldHeal) {
      this.healHoldTimer += dt;
      this.pvx *= 0.7;
      if (Math.random() < 0.45) {
        this.spawnParticle(this.px + (Math.random() - 0.5) * 44, this.py + 8, 0, -65 - Math.random() * 40, 3.2, 0x34d399, 0.45);
      }
      if (this.healHoldTimer >= FOCUS_HEAL_HOLD) {
        this.healHoldTimer = 0;
        this.aether -= FOCUS_HEAL_COST;
        const healAmt = Math.round(this.stats.maxHp * FOCUS_HEAL_PCT * this.stats.healMult);
        this.hp = Math.min(this.stats.maxHp, this.hp + healAmt);
        this.audio.playHeal();
        this.spawnDamageText(this.px, this.py - 60, `+${healAmt} HP`, 0x34d399, 20);
        this.spawnBurst(this.px, this.py - 24, 0x34d399, 0xa7f3d0, 20);
      }
    } else {
      this.healHoldTimer = 0;
    }

    // Aether Dash (also cleanly cancels active spell chant for crisp defensive responsiveness)
    if (inp.dashPressed && this.dashCooldown <= 0 && (!this.airDashUsed || this.grounded)) {
      this.chantState = null;
      this.dashTimer = DASH_DURATION;
      this.dashCooldown = DASH_COOLDOWN * this.stats.dashCooldownMult;
      this.invulnTimer = Math.max(this.invulnTimer, DASH_IFRAME * this.stats.dashIframeMult);
      this.dashDir = inp.moveX > 0.1 ? 1 : inp.moveX < -0.1 ? -1 : this.facing;
      this.facing = this.dashDir;
      this.dashHitIds.clear();
      if (!this.grounded) this.airDashUsed = true;
      this.audio.playDash();

      if (this.stats.activeSkills.has('umbra_t3_a')) {
        this.shadowClones.push({ x: this.px, y: this.py, timer: 0.8, damage: this.stats.baseMagicAtk * 1.65 });
      }
    }

    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.pvx = this.dashDir * DASH_SPEED;
      this.pvy = 0;
      const activeEl = ELEMENTS[this.save.player.activeElements[0]];
      const dashCol = this.stats.activeSkills.has('electro_t3_b') ? 0xfde047 : activeEl.coreNum;
      const dashGlow = this.stats.activeSkills.has('electro_t3_b') ? 0xa855f7 : activeEl.glowNum;
      if (Math.random() < 0.72) {
        this.spellVfx.spawnDashGhost(this.px, this.py, this.facing, dashCol);
      }
      if (Math.random() < 0.48) {
        this.spellVfx.spawnSmokePuff(
          this.px - this.dashDir * 16,
          this.py - 18 + (Math.random() - 0.5) * 20,
          dashCol,
          36,
          0.34,
          -this.dashDir * 42,
          -16 - Math.random() * 18,
          0.34,
        );
      }
      this.spawnParticle(
        this.px,
        this.py - 32 + (Math.random() - 0.5) * 36,
        -this.dashDir * (65 + Math.random() * 45),
        (Math.random() - 0.5) * 38,
        3.8 + Math.random() * 2.2,
        Math.random() < 0.5 ? dashCol : dashGlow,
        0.26,
      );
      if ((activeEl.id === 'electro' || this.stats.activeSkills.has('electro_t3_b')) && Math.random() < 0.25) {
        this.spellVfx.spawnLightning(
          this.px,
          this.py - 28,
          this.px - this.dashDir * 64,
          this.py - 24 + (Math.random() - 0.5) * 26,
          0xa855f7,
          0xfde047,
          2.2,
        );
      }

      if (this.stats.activeSkills.has('electro_t3_b')) {
        for (const e of this.enemies) {
          if (this.dashHitIds.has(e.id)) continue;
          if (Math.abs(e.x - this.px) < e.w * 0.6 + 22 && Math.abs(e.y - e.h * 0.5 - (this.py - 28)) < e.h * 0.6 + 26) {
            this.dashHitIds.add(e.id);
            this.damageEnemy(e, this.stats.baseMagicAtk * 1.4, 1.5, 'electro', 'shock', false, false);
          }
        }
      }
    } else {
      const chantSpeedMult = this.chantState ? 0.64 : 1.0;
      const maxSpeed = RUN_SPEED * this.stats.moveSpeedMult * timeFieldMult * chantSpeedMult;
      const targetVx = inp.moveX * maxSpeed;
      const accel = maxSpeed / RUN_ACCEL_TIME;
      if (Math.abs(targetVx - this.pvx) <= accel * dt) {
        this.pvx = targetVx;
      } else {
        this.pvx += Math.sign(targetVx - this.pvx) * accel * dt;
      }
      if (Math.abs(inp.moveX) > 0.12) {
        this.facing = inp.moveX > 0 ? 1 : -1;
      }

      if (this.grounded) {
        this.coyoteTimer = COYOTE_TIME;
        this.airJumpsLeft = this.stats.extraAirJumps;
        this.airDashUsed = false;
      } else {
        this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
      }

      // Drop-Through One-Way Platform (Hold S / Down + Press Space!)
      if (inp.jumpPressedBuffer > 0 && inp.aimY > 0.45 && this.grounded && this.standingOneWay) {
        this.dropThroughTimer = 0.24;
        this.grounded = false;
        this.standingOneWay = false;
        this.py += 6;
        this.pvy = 120;
        this.input.consumeJumpBuffer();
      } else if (inp.jumpPressedBuffer > 0) {
        if (this.coyoteTimer > 0) {
          this.pvy = JUMP_VEL;
          this.grounded = false;
          this.coyoteTimer = 0;
          this.input.consumeJumpBuffer();
          this.audio.playJump(false);
          this.spawnBurst(this.px, this.py, 0x90e0ef, 0xd4af37, 7);
        } else if (this.wallSlideDir !== 0) {
          this.pvy = JUMP_VEL * 0.96;
          this.pvx = -this.wallSlideDir * RUN_SPEED * 1.1;
          this.facing = (-this.wallSlideDir) as 1 | -1;
          this.wallSlideDir = 0;
          this.input.consumeJumpBuffer();
          this.audio.playJump(true);
          this.spawnBurst(this.px, this.py - 20, 0x38bdf8, 0xffffff, 8);
        } else if (this.airJumpsLeft > 0) {
          this.pvy = JUMP_VEL * 0.94;
          this.airJumpsLeft -= 1;
          this.input.consumeJumpBuffer();
          this.audio.playJump(true);
          this.magicCircles.spawn(this.px, this.py, 1, 0x10b981, 0xa7f3d0, 26, 0.34);
        }
      }

      if (!inp.jumpHeld && this.pvy < -180) {
        this.pvy *= 0.68;
      }

      const grav = this.pvy < 0 ? RISE_GRAVITY : FALL_GRAVITY;
      this.pvy = Math.min(MAX_FALL_SPEED, this.pvy + grav * dt);
      // Graceful floating Archmage hover while chanting mid-air!
      if (this.chantState && !this.grounded && this.pvy > 110) {
        this.pvy = 110;
      }
    }

    // Move & Collide X against solid walls
    this.px += this.pvx * dt;
    this.wallSlideDir = 0;
    for (const plat of this.activePlatforms) {
      if (plat.oneWay) continue;
      if (this.py > plat.y + 4 && this.py - this.ph < plat.y + plat.h - 4) {
        if (this.px + this.pw / 2 > plat.x && this.px - this.pw / 2 < plat.x + plat.w) {
          if (this.pvx > 0) {
            this.px = plat.x - this.pw / 2;
            this.pvx = 0;
            if (!this.grounded && this.pvy > 0 && inp.moveX > 0.1) this.wallSlideDir = 1;
          } else if (this.pvx < 0) {
            this.px = plat.x + plat.w + this.pw / 2;
            this.pvx = 0;
            if (!this.grounded && this.pvy > 0 && inp.moveX < -0.1) this.wallSlideDir = -1;
          }
        }
      }
    }

    if (this.wallSlideDir !== 0 && this.pvy > WALL_SLIDE_MAX) {
      this.pvy = WALL_SLIDE_MAX;
      if (Math.random() < 0.3) {
        this.spawnParticle(this.px + this.wallSlideDir * 14, this.py - 20, -this.wallSlideDir * 20, -25, 2.5, 0xfef08a, 0.25);
      }
    }

    // Move & Collide Y against floor & one-way platforms
    const prevBottom = this.py;
    this.py += this.pvy * dt;
    this.grounded = false;
    this.standingOneWay = false;

    for (const plat of this.activePlatforms) {
      if (this.px + this.pw / 2 <= plat.x + 2 || this.px - this.pw / 2 >= plat.x + plat.w - 2) continue;
      if (plat.oneWay) {
        if (this.dropThroughTimer <= 0 && this.pvy >= 0 && prevBottom <= plat.y + 10 && this.py >= plat.y) {
          this.py = plat.y;
          this.pvy = 0;
          this.grounded = true;
          this.standingOneWay = true;
        }
      } else {
        if (this.pvy >= 0 && prevBottom <= plat.y + 14 && this.py >= plat.y) {
          this.py = plat.y;
          this.pvy = 0;
          this.grounded = true;
        } else if (this.pvy < 0 && prevBottom - this.ph >= plat.y + plat.h - 14 && this.py - this.ph <= plat.y + plat.h) {
          this.py = plat.y + plat.h + this.ph;
          this.pvy = 0;
        }
      }
    }

    this.px = Math.max(48, Math.min(this.biome.arenaWidth - 48, this.px));
    if (this.py > this.biome.arenaHeight) {
      this.py = 640;
      this.pvy = 0;
    }

    for (const h of this.activeHazards) {
      if (this.px + 12 > h.x && this.px - 12 < h.x + h.w && this.py > h.y + 4 && this.py - this.ph < h.y + h.h) {
        this.damagePlayer(h.damage, h.x + h.w / 2);
        this.pvy = -420;
      }
    }
  }

  private updatePlayerCombat(dt: number, inp: ReturnType<InputManager['sample']>): void {
    if (inp.slashPressed && this.slashCooldown <= 0) {
      this.slashDuration = SLASH_ACTIVE / this.stats.attackSpeedMult;
      this.slashTimer = this.slashDuration;
      this.slashCooldown = SLASH_COOLDOWN / this.stats.attackSpeedMult;
      this.slashHitIds.clear();

      if (inp.aimY < -0.35) {
        this.slashDir = 'up';
      } else if (inp.aimY > 0.35 && !this.grounded) {
        this.slashDir = 'down';
      } else {
        this.slashDir = this.facing > 0 ? 'right' : 'left';
      }
      this.audio.playSlash();

      if (this.stats.activeSkills.has('pyro_t4_a')) {
        const elId = this.save.player.activeElements[0];
        const el = ELEMENTS[elId];
        const angle =
          this.slashDir === 'up' ? -Math.PI / 2 : this.slashDir === 'down' ? Math.PI / 2 : this.facing > 0 ? 0 : Math.PI;
        this.fireProjectile({
          x: this.px + Math.cos(angle) * 34,
          y: this.py - 36 + Math.sin(angle) * 28,
          vx: Math.cos(angle) * 620,
          vy: Math.sin(angle) * 620,
          radius: 18,
          life: 0.7,
          damage: this.stats.baseMagicAtk * 0.95,
          stagger: 12,
          color: el.coreNum,
          glowColor: el.glowNum,
          element: elId,
          status: el.statusId,
          shape: 'cutter',
          pierce: true,
        });
      }

      if (this.stats.activeSkills.has('aero_t3_b')) {
        const angle = this.facing > 0 ? 0 : Math.PI;
        this.fireProjectile({
          x: this.px + this.facing * 26,
          y: this.py - 44,
          vx: Math.cos(angle) * 700,
          vy: 0,
          radius: 15,
          life: 0.45,
          damage: this.stats.baseMagicAtk * 0.62,
          stagger: 8,
          color: 0x10b981,
          glowColor: 0xa7f3d0,
          element: 'aero',
          status: 'gale',
          shape: 'cutter',
          pierce: true,
        });
      }
    }

    if (this.slashTimer > 0) {
      this.slashTimer = Math.max(0, this.slashTimer - dt);
      const reach = 84 * this.stats.slashRangeMult;
      let hx = this.px;
      let hy = this.py - 30;
      if (this.slashDir === 'right') hx += reach * 0.56;
      else if (this.slashDir === 'left') hx -= reach * 0.56;
      else if (this.slashDir === 'up') hy -= reach * 0.64;
      else if (this.slashDir === 'down') hy += reach * 0.56;

      let pogoTriggered = false;

      // WAND PARRY / SPELL DEFLECT! Reflect hostile enemy projectiles right back at the Boss!
      for (const proj of this.projPool.active) {
        if (proj.friendly) continue;
        if (Math.hypot(proj.x - hx, proj.y - hy) < reach * 0.66 + proj.radius) {
          proj.friendly = true;
          proj.vx = -proj.vx * 1.85;
          proj.vy = -proj.vy * 1.85;
          proj.damage = this.stats.baseMagicAtk * 2.4;
          proj.stagger = 48;
          proj.color = 0xfde047;
          proj.glowColor = 0xffffff;
          proj.life = 1.6;
          proj.hitIds.clear();

          this.aether = Math.min(this.stats.maxAether, this.aether + 20);
          this.fightParries += 1;
          this.hitstopTimer = 0.068;
          this.triggerZoomPulse(1.06, 0.28);
          this.audio.playParry();
          this.spellVfx.spawnHitSparks(proj.x, proj.y, 0xfde047, 10);
          this.spawnDamageText(proj.x, proj.y - 24, 'PARRY! +20 AET', 0xfef08a, 17);
        }
      }

      // PERFECT PARRY COUNTER! Catch Boss / Enemy Golden Cross-Star Telegraph or Charging Lunge!
      for (const e of this.enemies) {
        if (!e.parryWindowActive || this.slashHitIds.has(e.id)) continue;
        const dist = Math.hypot(e.x - this.px, e.y - e.h * 0.5 - (this.py - 28));
        const parryReach = e.isBoss ? 215 : 150;
        if (dist <= parryReach) {
          this.slashHitIds.add(e.id);
          e.parryWindowActive = false;
          e.parryGlintPlayed = false;
          e.telegraphTimer = 0;
          e.telegraphType = null;
          e.chargeTimer = 0;
          e.vx = -e.facing * (e.isBoss ? 240 : 320);

          this.invulnTimer = Math.max(this.invulnTimer, 0.72);
          this.aether = Math.min(this.stats.maxAether, this.aether + 30);
          this.fightParries += 1;
          this.hitstopTimer = 0.135;
          this.triggerZoomPulse(1.09, 0.44);
          this.addShake(0.24, 9.5);
          this.audio.playPerfectParry();

          const clashX = (this.px + e.x) * 0.5;
          const clashY = this.py - 34;
          this.magicCircles.spawn(clashX, clashY, 3, 0xfef08a, 0xf59e0b, 88, 0.58);
          this.spellVfx.spawnImpactBurst(clashX, clashY, 0xfde047, 0xffffff, 118);
          this.spellVfx.spawnHitSparks(clashX, clashY, 0xfde047, 14);
          this.spawnDamageText(clashX, clashY - 38, '⚔ PERFECT PARRY! +30 AET', 0xfef08a, 21, 1.55);

          // Automatic Counter-Arcane Burst + Massive +32% Boss Stagger Slam!
          if (e.isBoss && e.staggerBreakTimer <= 0) {
            e.stagger = Math.min(e.maxStagger, e.stagger + e.maxStagger * 0.32);
          }
          const activeEl = this.save.player.activeElements[0];
          this.damageEnemy(
            e,
            this.stats.baseMagicAtk * 2.35,
            2.4,
            activeEl,
            ELEMENTS[activeEl].statusId,
            false,
            true,
            true,
            0.35,
          );
          break;
        }
      }

      // Hit Enemies
      for (const e of this.enemies) {
        if (this.slashHitIds.has(e.id)) continue;
        const ex = e.x;
        const ey = e.y - e.h * 0.5;
        if (Math.abs(ex - hx) < reach * 0.58 + e.w * 0.5 && Math.abs(ey - hy) < reach * 0.58 + e.h * 0.5) {
          this.slashHitIds.add(e.id);
          const isPogo = this.slashDir === 'down';
          const mult = (isPogo ? 1.12 * this.stats.pogoDmgMult : 1.0) * this.stats.slashDmgMult;
          const igniteStatus: StatusEffectId | null = this.stats.activeSkills.has('pyro_t1_a') ? 'burn' : null;
          this.damageEnemy(
            e,
            this.stats.baseMagicAtk * mult,
            isPogo ? 1.4 : 1.0,
            this.stats.activeSkills.has('pyro_t1_a') ? 'pyro' : null,
            igniteStatus,
            false,
            true,
          );

          if (e.crystalPrisonTimer > 0) {
            e.crystalPrisonTimer = 0;
            this.damageEnemy(e, this.stats.baseMagicAtk * 2.2, 2.0, 'geo', 'fracture', false, false);
            this.spawnBurst(e.x, e.y - e.h * 0.5, 0x38bdf8, 0xfef08a, 24);
            this.spawnDamageText(e.x, e.y - e.h - 28, 'CRYSTAL SHATTER!', 0x67e8f9, 17);
          }

          const gain = isPogo ? this.stats.pogoAetherGain : this.stats.baseSlashAether;
          this.aether = Math.min(this.stats.maxAether, this.aether + gain);
          this.spawnDamageText(this.px, this.py - 58, `+${gain} AET`, 0x38bdf8, 13);

          this.hitstopTimer = HITSTOP_DURATION;
          if (isPogo) pogoTriggered = true;
          if (!this.grounded && this.stats.activeSkills.has('aero_t4_a')) {
            this.airDashUsed = false;
          }
        }
      }

      // Arcane Pogo off Hazards
      if (this.slashDir === 'down' && !pogoTriggered) {
        for (const h of this.activeHazards) {
          if (!h.pogoable) continue;
          if (hx + 34 > h.x && hx - 34 < h.x + h.w && hy + 38 > h.y && hy - 20 < h.y + h.h) {
            pogoTriggered = true;
            this.spawnBurst(hx, h.y + 4, 0xfde047, 0xffffff, 12);
            break;
          }
        }
      }

      if (pogoTriggered) {
        this.pvy = POGO_BOUNCE_VEL;
        this.airJumpsLeft = this.stats.extraAirJumps;
        this.airDashUsed = false;
        this.dashCooldown = Math.min(this.dashCooldown, 0.1);
        this.audio.playPogo();
      }
    }

    const [elA, elB] = this.save.player.activeElements;

    // Hold-to-Chant / Charge Casting (Tier I -> II -> III -> IV)
    const startChantOrCast = (slot: 'A' | 'B', element: ElementId) => {
      const maxTier = getUnlockedSpellTier(this.save, element);
      if (maxTier <= 1) {
        this.castStandardSpell(getElementSpellByTier(element, 1), slot);
        return;
      }
      // Verify at least Tier I is affordable before starting chant
      const t1 = getElementSpellByTier(element, 1);
      if (!this.canAffordSpellCost(t1.cost)) {
        this.paySpellCost(t1.cost); // emits low Aether / Blood Mage toast
        return;
      }
      this.chantState = { slot, element, holdTime: 0, tier: 1, maxTier };
      this.audio.playChantTier(1);
    };

    if (!this.chantState) {
      if (inp.spellAPressed && this.spellACd <= 0) {
        startChantOrCast('A', elA);
      } else if (inp.spellBPressed && this.spellBCd <= 0) {
        startChantOrCast('B', elB);
      }
    }

    if (this.chantState) {
      const ch = this.chantState;
      const stillHeld = ch.slot === 'A' ? inp.spellAHeld : inp.spellBHeld;
      const el = ELEMENTS[ch.element];

      if (stillHeld) {
        const speedMult = 1 + this.stats.cdr * 0.45 + Math.max(0, this.stats.attackSpeedMult - 1) * 0.35;
        ch.holdTime += dt * speedMult;
        this.castTimer = Math.max(this.castTimer, 0.14);

        // Compute target tier from hold thresholds, capped by maxTier & current Aether
        let targetTier: SpellTier = 1;
        if (ch.maxTier >= 2 && ch.holdTime >= 0.36 && this.canAffordSpellCost(getElementSpellByTier(ch.element, 2).cost)) {
          targetTier = 2;
        }
        if (ch.maxTier >= 3 && ch.holdTime >= 0.78 && this.canAffordSpellCost(getElementSpellByTier(ch.element, 3).cost)) {
          targetTier = 3;
        }
        if (ch.maxTier >= 4 && ch.holdTime >= 1.22 && this.canAffordSpellCost(getElementSpellByTier(ch.element, 4).cost)) {
          targetTier = 4;
        }

        if (targetTier > ch.tier) {
          ch.tier = targetTier;
          const sp = getElementSpellByTier(ch.element, targetTier);
          this.audio.playChantTier(targetTier);
          this.magicCircles.spawn(
            this.px,
            this.py - 36,
            targetTier,
            el.coreNum,
            el.glowNum,
            48 + targetTier * 18,
            0.52,
            true,
          );
          if (targetTier === 2) {
            this.spawnBurst(this.px, this.py - 36, el.coreNum, el.glowNum, 10);
          } else if (targetTier === 3) {
            this.triggerZoomPulse(1.03, 0.25);
            this.spawnBurst(this.px, this.py - 36, el.coreNum, el.glowNum, 18);
            this.magicCircles.spawn(this.px, this.py + 2, 3, el.coreNum, el.glowNum, 105, 0.6, true, 0.26);
          } else if (targetTier === 4) {
            this.triggerZoomPulse(1.055, 0.38);
            this.addShake(0.14, 4);
            this.spawnBurst(this.px, this.py - 36, 0xfef08a, el.coreNum, 28);
            this.magicCircles.spawn(this.px, this.py + 2, 4, 0xfef08a, el.coreNum, 145, 0.75, true, 0.26);
            this.spawnDamageText(this.px, this.py - 88, `✦ TIER IV · ${sp.name.toUpperCase()} ✦`, 0xfef08a, 16);
          }
          this.emitHud();
        }

        // Inward converging arcane mana streams while charging Tier II -> IV!
        const gatherRate = ch.tier === 4 ? 0.92 : ch.tier === 3 ? 0.65 : 0.35;
        if (Math.random() < gatherRate) {
          const ang = Math.random() * Math.PI * 2;
          const dist = 56 + ch.tier * 24 + Math.random() * 26;
          const sx = this.px + Math.cos(ang) * dist;
          const sy = this.py - 36 + Math.sin(ang) * dist;
          const spd = 175 + ch.tier * 45;
          this.spawnParticle(
            sx,
            sy,
            -Math.cos(ang) * spd,
            -Math.sin(ang) * spd,
            2.4 + ch.tier * 0.85,
            ch.tier === 4 && Math.random() < 0.4 ? 0xfef08a : Math.random() < 0.5 ? el.coreNum : el.glowNum,
            0.34,
          );
        }
        if (ch.tier >= 3 && Math.random() < 0.22) {
          this.spellVfx.spawnSmokePuff(
            this.px + (Math.random() - 0.5) * 90,
            this.py - 6,
            el.coreNum,
            34 + ch.tier * 10,
            0.28,
            (Math.random() - 0.5) * 28,
            -55 - Math.random() * 35,
            0.45,
          );
        }
      } else {
        // Released! Unleash the charged Tier I–IV Attack Spell!
        const finalSpell = getElementSpellByTier(ch.element, ch.tier);
        const releaseSlot = ch.slot;
        this.chantState = null;
        this.castStandardSpell(finalSpell, releaseSlot);
      }
    }

    if (inp.fusionPressed && this.fusionCd <= 0) {
      this.chantState = null;
      this.castMagicFusion(findFusion(elA, elB));
    }
  }

  private canAffordSpellCost(aetherCost: number): boolean {
    if (this.stats.activeSkills.has('hydro_t4_a')) {
      const hpCost = Math.max(6, Math.round(aetherCost * 0.55));
      return this.hp > hpCost + 5;
    }
    return this.aether >= aetherCost;
  }

  private paySpellCost(aetherCost: number): boolean {
    if (this.stats.activeSkills.has('hydro_t4_a')) {
      const hpCost = Math.max(6, Math.round(aetherCost * 0.55));
      if (this.hp <= hpCost + 5) {
        this.callbacks.onToast('Blood Mage: Not enough HP to cast!');
        return false;
      }
      this.hp -= hpCost;
      this.spawnDamageText(this.px, this.py - 54, `-${hpCost} HP`, 0xf43f5e, 13);
      return true;
    }
    if (this.aether < aetherCost) {
      this.callbacks.onToast('Low Aether! Land Wand Slashes or Parry to siphon Aether.');
      return false;
    }
    this.aether -= aetherCost;
    return true;
  }

  private getAimVector(originX: number, originY: number): { vx: number; vy: number; target: EnemyEntity | null } {
    let best: EnemyEntity | null = null;
    let bestScore = Infinity;
    for (const e of this.enemies) {
      const dx = e.x - originX;
      const dy = e.y - e.h * 0.5 - originY;
      const dist = Math.hypot(dx, dy);
      if (dist > 820) continue;
      const inFront = Math.sign(dx) === this.facing || Math.abs(dx) < 80;
      const score = dist + (inFront ? 0 : 420);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (best) {
      const dx = best.x - originX;
      const dy = best.y - best.h * 0.5 - originY;
      const d = Math.max(1, Math.hypot(dx, dy));
      return { vx: dx / d, vy: dy / d, target: best };
    }
    return { vx: this.facing, vy: 0, target: null };
  }

  private castStandardSpell(spell: SpellDefinition, slot: 'A' | 'B'): void {
    if (!this.paySpellCost(spell.cost)) return;

    const tier = spell.tier;
    const cd = spell.cooldown * (1 - this.stats.cdr);
    if (slot === 'A') {
      this.spellACd = cd;
      this.spellAMaxCd = cd;
    } else {
      this.spellBCd = cd;
      this.spellBMaxCd = cd;
    }
    this.castTimer = 0.22 + tier * 0.1;
    this.audio.playSpell(spell.element, tier);

    const el = ELEMENTS[spell.element];
    const tip = this.aureliusRig.getWandTipWorldPosition();

    // Escalating Tier I -> IV Magic Circle at Wand / Caster (matches spell tier directly!)
    const circleRadius = 36 + tier * 16;
    this.magicCircles.spawn(tip.x, tip.y, tier, el.coreNum, el.glowNum, circleRadius, 0.58 + tier * 0.18);
    if (tier >= 3) {
      // Perspectived arcane rune ellipse beneath Aurelius's feet!
      this.magicCircles.spawn(this.px, this.py + 2, tier, tier === 4 ? 0xfef08a : el.coreNum, el.glowNum, 95 + tier * 18, 0.9 + tier * 0.15, false, 0.26);
    }
    if (tier === 4) {
      // Dramatic Tier IV Cataclysm Cinema Focus: Hit-Stop + Zoom + Arena Dim + Golden Banner!
      this.cataclysmDimTimer = 1.25;
      this.hitstopTimer = 0.055;
      this.triggerZoomPulse(1.065, 0.5);
      this.addShake(0.36, 11);
      this.invulnTimer = Math.max(this.invulnTimer, 0.45);
      this.spawnDamageText(this.px, this.py - 92, `✦ ${spell.name.toUpperCase()}! ✦`, 0xfef08a, 20);
    } else if (tier === 3) {
      this.addShake(0.18, 6);
      this.triggerZoomPulse(1.028, 0.25);
    }

    const aim = this.getAimVector(tip.x, tip.y);
    const dmg = this.stats.baseMagicAtk * spell.multiplier;
    const homing = this.stats.activeSkills.has('electro_t2_a');
    const splitCast = this.stats.activeSkills.has('pyro_t2_a') && slot === 'A';
    const baseAngle = Math.atan2(aim.vy, aim.vx);
    const targetX = aim.target
      ? Math.max(120, Math.min(this.biome.arenaWidth - 120, aim.target.x))
      : Math.max(120, Math.min(this.biome.arenaWidth - 120, this.px + this.facing * 230));
    const groundY = 700;

    // Preserve all Arcane Support / Passive skill triggers on spell cast
    if (this.stats.activeSkills.has('hydro_t2_a') && spell.element === 'hydro') {
      this.shield = Math.min(this.stats.maxHp * 0.5, this.shield + 25);
    }
    if (this.stats.activeSkills.has('pyro_t3_a')) {
      this.spawnBurst(this.px, this.py - 28, 0xff5722, 0xffd166, 16);
      for (const e of this.enemies) {
        if (Math.hypot(e.x - this.px, e.y - this.py) < 160) {
          this.damageEnemy(e, this.stats.baseMagicAtk * 0.7, 1.1, 'pyro', 'burn', false, false);
          e.vx += Math.sign(e.x - this.px || 1) * 260;
        }
      }
    }
    if (this.stats.activeSkills.has('geo_t3_a')) {
      this.spawnBurst(this.px, this.py - 20, 0xf59e0b, 0xfef08a, 16);
      for (const e of this.enemies) {
        if (Math.hypot(e.x - this.px, e.y - this.py) < 170) {
          this.damageEnemy(e, this.stats.baseMagicAtk * 0.85, 1.6, 'geo', 'fracture', false, false);
        }
      }
    }

    switch (spell.kind) {
      // ==================== PYRO (I -> IV) ====================
      case 'fireball': {
        const angles = splitCast ? [-0.2, 0, 0.2] : [0];
        for (const aOff of angles) {
          const ang = baseAngle + aOff;
          this.fireProjectile({
            x: tip.x,
            y: tip.y,
            vx: Math.cos(ang) * 650,
            vy: Math.sin(ang) * 650,
            radius: 15,
            life: 1.05,
            damage: dmg * (splitCast ? 0.76 : 1),
            stagger: 20 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: el.glowNum,
            element: 'pyro',
            status: 'burn',
            shape: 'lance',
            homing,
          });
        }
        break;
      }
      case 'flameshot': {
        const angles = splitCast ? [-0.28, -0.14, 0, 0.14, 0.28] : [-0.15, 0, 0.15];
        this.spawnBurst(tip.x, tip.y, el.coreNum, el.glowNum, 14);
        for (const aOff of angles) {
          const ang = baseAngle + aOff;
          this.fireProjectile({
            x: tip.x,
            y: tip.y,
            vx: Math.cos(ang) * 780,
            vy: Math.sin(ang) * 780,
            radius: 17,
            life: 1.15,
            damage: dmg * (splitCast ? 0.45 : 0.62),
            stagger: 16 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: el.glowNum,
            element: 'pyro',
            status: 'burn',
            shape: 'lance',
            pierce: true,
            homing,
          });
        }
        break;
      }
      case 'blazewave': {
        this.magicCircles.spawn(this.px + this.facing * 40, this.py - 26, 3, el.coreNum, el.glowNum, 118, 0.75);
        this.spawnBurst(this.px + this.facing * 32, this.py - 24, el.coreNum, el.glowNum, 28);
        // Sweeping roaring flame wave along the floor + 3 cascading ground blasts
        this.fireProjectile({
          x: this.px + this.facing * 42,
          y: this.py - 22,
          vx: this.facing * 560,
          vy: 0,
          radius: 40,
          life: 1.05,
          damage: dmg * 0.78,
          stagger: 26 * spell.staggerMultiplier,
          color: el.coreNum,
          glowColor: el.glowNum,
          element: 'pyro',
          status: 'burn',
          shape: 'lance',
          pierce: true,
        });
        for (let i = 1; i <= 3; i++) {
          const bx = Math.max(90, Math.min(this.biome.arenaWidth - 90, this.px + this.facing * (105 * i)));
          this.spellVfx.spawnImpactBurst(bx, groundY - 24, el.coreNum, el.glowNum, 74 + i * 10);
          for (const e of this.enemies) {
            if (Math.hypot(e.x - bx, e.y - groundY) < 115) {
              this.damageEnemy(e, dmg * 0.45, spell.staggerMultiplier * 0.7, 'pyro', 'burn', false, false);
              e.vx += this.facing * 260;
            }
          }
        }
        break;
      }
      case 'inferno': {
        // TIER IV PYRO: CRIMSON INFERNO — Colossal Kling AI Roaring Spiral Fire Pillar!
        this.magicCircles.spawn(targetX, groundY - 4, 4, 0xfef08a, el.coreNum, 165, 1.55, false, 0.28);
        this.spellVfx.spawnCataclysm('pyro', targetX, groundY, this.facing, 1.08, 1.55);
        this.spellVfx.spawnImpactBurst(targetX, groundY - 40, el.coreNum, 0xfef08a, 140);
        // Multi-hit burning inferno pillar zone + immediate detonation burst
        this.fireProjectile({
          x: targetX,
          y: groundY - 120,
          vx: 0,
          vy: 0,
          radius: 135,
          life: 1.5,
          damage: dmg * 0.48,
          stagger: 32 * spell.staggerMultiplier,
          color: el.coreNum,
          glowColor: 0xfef08a,
          element: 'pyro',
          status: 'burn',
          shape: 'zone',
          isZone: true,
          pierce: true,
        });
        for (const e of this.enemies) {
          if (Math.hypot(e.x - targetX, e.y - groundY) < 210) {
            this.damageEnemy(e, dmg * 0.65, spell.staggerMultiplier, 'pyro', 'burn', false, false);
            if (!e.isBoss) e.vy = -340;
          }
        }
        break;
      }

      // ==================== HYDRO (I -> IV) ====================
      case 'aquabolt': {
        const angles = splitCast ? [-0.2, 0, 0.2] : [0];
        for (const aOff of angles) {
          const ang = baseAngle + aOff;
          this.fireProjectile({
            x: tip.x,
            y: tip.y,
            vx: Math.cos(ang) * 660,
            vy: Math.sin(ang) * 660,
            radius: 15,
            life: 1.05,
            damage: dmg * (splitCast ? 0.76 : 1),
            stagger: 20 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: el.glowNum,
            element: 'hydro',
            status: 'wet',
            shape: 'orb',
            homing,
          });
        }
        break;
      }
      case 'tidalwave': {
        const wRadius = this.stats.activeSkills.has('hydro_t1_b') ? 38 : 30;
        this.spawnBurst(this.px + this.facing * 26, this.py - 18, el.coreNum, el.glowNum, 14);
        this.fireProjectile({
          x: this.px + this.facing * 32,
          y: this.py - 18,
          vx: this.facing * 560,
          vy: 0,
          radius: wRadius,
          life: 1.15,
          damage: dmg,
          stagger: 24 * spell.staggerMultiplier,
          color: el.coreNum,
          glowColor: el.glowNum,
          element: 'hydro',
          status: 'wet',
          shape: 'wave',
          pierce: true,
        });
        break;
      }
      case 'maelstrom': {
        this.magicCircles.spawn(targetX, groundY - 40, 3, el.coreNum, el.glowNum, 125, 1.4, false, 0.34);
        this.spawnBurst(targetX, groundY - 48, el.coreNum, el.glowNum, 24);
        this.fireProjectile({
          x: targetX,
          y: groundY - 56,
          vx: this.facing * 45,
          vy: 0,
          radius: 105,
          life: 2.1,
          damage: dmg * 0.42,
          stagger: 26 * spell.staggerMultiplier,
          color: el.coreNum,
          glowColor: el.glowNum,
          element: 'hydro',
          status: 'wet',
          shape: 'vortex',
          isVortex: true,
          isZone: true,
          pierce: true,
          applyFreeze: true,
        });
        break;
      }
      case 'deluge': {
        // TIER IV HYDRO: LEVIATHAN DELUGE — Colossal Kling AI Dragon Water Geyser + Twin Tidal Waves!
        this.magicCircles.spawn(targetX, groundY - 4, 4, 0x90e0ef, el.coreNum, 170, 1.5, false, 0.28);
        this.spellVfx.spawnCataclysm('hydro', targetX, groundY, this.facing, 1.08, 1.5);
        this.spellVfx.spawnImpactBurst(targetX, groundY - 36, el.coreNum, 0xffffff, 132);
        // Twin outward crashing tidal waves from the geyser base
        for (const dir of [-1, 1] as const) {
          this.fireProjectile({
            x: targetX + dir * 24,
            y: groundY - 24,
            vx: dir * 580,
            vy: 0,
            radius: 38,
            life: 1.05,
            damage: dmg * 0.58,
            stagger: 28 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: 0xffffff,
            element: 'hydro',
            status: 'wet',
            shape: 'wave',
            pierce: true,
          });
        }
        this.fireProjectile({
          x: targetX,
          y: groundY - 110,
          vx: 0,
          vy: 0,
          radius: 130,
          life: 1.35,
          damage: dmg * 0.44,
          stagger: 30 * spell.staggerMultiplier,
          color: el.coreNum,
          glowColor: el.glowNum,
          element: 'hydro',
          status: 'wet',
          shape: 'zone',
          isZone: true,
          pierce: true,
          applyFreeze: true,
        });
        for (const e of this.enemies) {
          if (Math.hypot(e.x - targetX, e.y - groundY) < 205) {
            this.damageEnemy(e, dmg * 0.62, spell.staggerMultiplier, 'hydro', 'wet', false, false);
            if (!e.isBoss) e.vy = -440;
          }
        }
        break;
      }

      // ==================== ELECTRO (I -> IV) ====================
      case 'sparkbolt': {
        if (aim.target) {
          this.spellVfx.spawnLightning(tip.x, tip.y, aim.target.x, aim.target.y - aim.target.h * 0.5, el.coreNum, el.glowNum, 3.0);
        }
        const angles = splitCast ? [-0.2, 0, 0.2] : [0];
        for (const aOff of angles) {
          const ang = baseAngle + aOff;
          this.fireProjectile({
            x: tip.x,
            y: tip.y,
            vx: Math.cos(ang) * 940,
            vy: Math.sin(ang) * 940,
            radius: 14,
            life: 0.95,
            damage: dmg * (splitCast ? 0.76 : 1),
            stagger: 24 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: el.glowNum,
            element: 'electro',
            status: 'shock',
            shape: 'bolt',
            homing,
          });
        }
        break;
      }
      case 'chainarc': {
        const sorted = [...this.enemies]
          .filter((e) => Math.hypot(e.x - this.px, e.y - this.py) < 620)
          .sort((a, b) => Math.hypot(a.x - this.px, a.y - this.py) - Math.hypot(b.x - this.px, b.y - this.py))
          .slice(0, 4);
        if (sorted.length > 0) {
          let prevX = tip.x;
          let prevY = tip.y;
          for (const e of sorted) {
            const ex = e.x;
            const ey = e.y - e.h * 0.5;
            this.spellVfx.spawnLightning(prevX, prevY, ex, ey, el.coreNum, el.glowNum, 4.4);
            this.damageEnemy(e, dmg, spell.staggerMultiplier, 'electro', 'shock', false, false);
            prevX = ex;
            prevY = ey;
          }
        } else {
          // No enemy in range: fire crackling forward chain arc bolt!
          this.spellVfx.spawnLightning(tip.x, tip.y, tip.x + this.facing * 260, tip.y - 12, el.coreNum, el.glowNum, 4.0);
          this.fireProjectile({
            x: tip.x,
            y: tip.y,
            vx: this.facing * 920,
            vy: 0,
            radius: 18,
            life: 0.9,
            damage: dmg,
            stagger: 28 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: el.glowNum,
            element: 'electro',
            status: 'shock',
            shape: 'bolt',
            pierce: true,
          });
        }
        break;
      }
      case 'voltbarrage': {
        // 4 sequential sky-to-ground thunder lances across the frontline!
        for (let i = 0; i < 4; i++) {
          const sx = Math.max(90, Math.min(this.biome.arenaWidth - 90, this.px + this.facing * (95 + i * 95)));
          this.magicCircles.spawn(sx, groundY - 340, 3, el.coreNum, el.glowNum, 56, 0.72, false, 0.32);
          this.spellVfx.spawnLightning(sx, groundY - 340, sx, groundY - 6, el.coreNum, el.glowNum, 5.2);
          this.spellVfx.spawnImpactBurst(sx, groundY - 14, el.coreNum, el.glowNum, 74);
          for (const e of this.enemies) {
            if (Math.abs(e.x - sx) < 92) {
              this.damageEnemy(e, dmg * 0.55, spell.staggerMultiplier * 0.75, 'electro', 'shock', false, false);
            }
          }
        }
        break;
      }
      case 'judgement': {
        // TIER IV ELECTRO: JUDGEMENT TEMPEST — Sky Tier IV Circle + Colossal Heavenly Lightning Pillar!
        this.magicCircles.spawn(targetX, groundY - 430, 4, 0xfef08a, el.coreNum, 155, 1.35, false, 0.34);
        this.magicCircles.spawn(targetX, groundY - 4, 4, el.coreNum, 0xfef08a, 185, 1.4, false, 0.26);
        this.spellVfx.spawnCataclysm('electro', targetX, groundY, this.facing, 1.12, 1.25);
        this.spellVfx.spawnLightning(targetX, groundY - 440, targetX, groundY - 6, el.coreNum, 0xffffff, 8.5);
        this.spellVfx.spawnImpactBurst(targetX, groundY - 18, el.coreNum, 0xfef08a, 155);
        for (const e of this.enemies) {
          if (Math.abs(e.x - targetX) < 225) {
            this.damageEnemy(e, dmg, spell.staggerMultiplier, 'electro', 'shock', false, false);
          }
        }
        // Crackling electric shockwave zone at ground zero
        this.fireProjectile({
          x: targetX,
          y: groundY - 45,
          vx: 0,
          vy: 0,
          radius: 145,
          life: 1.05,
          damage: dmg * 0.36,
          stagger: 36 * spell.staggerMultiplier,
          color: el.coreNum,
          glowColor: 0xfef08a,
          element: 'electro',
          status: 'shock',
          shape: 'zone',
          isZone: true,
          pierce: true,
        });
        break;
      }

      // ==================== AERO (I -> IV) ====================
      case 'windblade': {
        const angles = splitCast ? [-0.2, 0, 0.2] : [0];
        for (const aOff of angles) {
          const ang = baseAngle + aOff;
          this.fireProjectile({
            x: tip.x,
            y: tip.y,
            vx: Math.cos(ang) * 740,
            vy: Math.sin(ang) * 740,
            radius: 20,
            life: 1.0,
            damage: dmg * (splitCast ? 0.76 : 1),
            stagger: 20 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: el.glowNum,
            element: 'aero',
            status: 'gale',
            shape: 'cutter',
            pierce: true,
            homing,
          });
        }
        break;
      }
      case 'galecutter': {
        const angles = [-0.22, 0, 0.22];
        this.spawnBurst(tip.x, tip.y, el.coreNum, el.glowNum, 12);
        for (const aOff of angles) {
          const ang = baseAngle + aOff;
          this.fireProjectile({
            x: tip.x,
            y: tip.y,
            vx: Math.cos(ang) * 800,
            vy: Math.sin(ang) * 800,
            radius: 24,
            life: 1.15,
            damage: dmg * 0.62,
            stagger: 18 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: el.glowNum,
            element: 'aero',
            status: 'gale',
            shape: 'cutter',
            pierce: true,
          });
        }
        break;
      }
      case 'cyclonesurge': {
        // Launches Aurelius upward slightly if airborne or boosts mobility + sends an advancing cyclone juggling foes!
        if (!this.grounded) {
          this.pvy = Math.min(this.pvy, JUMP_VEL * 0.85);
          this.airJumpsLeft = this.stats.extraAirJumps;
        }
        this.spawnBurst(this.px, this.py - 16, el.coreNum, el.glowNum, 22);
        this.fireProjectile({
          x: this.px + this.facing * 52,
          y: this.py - 38,
          vx: this.facing * 310,
          vy: 0,
          radius: 78,
          life: 1.65,
          damage: dmg * 0.45,
          stagger: 24 * spell.staggerMultiplier,
          color: el.coreNum,
          glowColor: el.glowNum,
          element: 'aero',
          status: 'gale',
          shape: 'vortex',
          isVortex: true,
          isZone: true,
          pierce: true,
        });
        for (const e of this.enemies) {
          if (Math.hypot(e.x - this.px, e.y - this.py) < 190) {
            this.damageEnemy(e, dmg * 0.48, spell.staggerMultiplier * 0.7, 'aero', 'gale', false, false);
            if (!e.isBoss) e.vy = -450;
          }
        }
        break;
      }
      case 'tempestrequiem': {
        // TIER IV AERO: TEMPEST REQUIEM — Colossal Emerald Razor Cyclone + 6 Outward Wind Blades!
        this.magicCircles.spawn(targetX, groundY - 4, 4, el.coreNum, 0xffffff, 175, 1.5, false, 0.26);
        this.spellVfx.spawnCataclysm('aero', targetX, groundY, this.facing, 1.1, 1.55);
        this.spellVfx.spawnImpactBurst(targetX, groundY - 60, el.coreNum, 0xffffff, 128);
        this.fireProjectile({
          x: targetX,
          y: groundY - 95,
          vx: this.facing * 55,
          vy: 0,
          radius: 140,
          life: 1.55,
          damage: dmg * 0.46,
          stagger: 30 * spell.staggerMultiplier,
          color: el.coreNum,
          glowColor: el.glowNum,
          element: 'aero',
          status: 'gale',
          shape: 'vortex',
          isVortex: true,
          isZone: true,
          pierce: true,
        });
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2;
          this.fireProjectile({
            x: targetX,
            y: groundY - 90,
            vx: Math.cos(ang) * 740,
            vy: Math.sin(ang) * 740,
            radius: 24,
            life: 0.9,
            damage: dmg * 0.42,
            stagger: 20,
            color: el.coreNum,
            glowColor: 0xffffff,
            element: 'aero',
            status: 'gale',
            shape: 'cutter',
            pierce: true,
          });
        }
        break;
      }

      // ==================== GEO (I -> IV) ====================
      case 'stoneshard': {
        const angles = splitCast ? [-0.18, 0, 0.18] : [0];
        for (const aOff of angles) {
          const ang = baseAngle + aOff;
          this.fireProjectile({
            x: tip.x,
            y: tip.y,
            vx: Math.cos(ang) * 690,
            vy: Math.sin(ang) * 690,
            radius: 16,
            life: 1.0,
            damage: dmg * (splitCast ? 0.76 : 1),
            stagger: 28 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: el.glowNum,
            element: 'geo',
            status: 'fracture',
            shape: 'spike',
            applyStun: this.stats.activeSkills.has('geo_t2_b'),
            homing,
          });
        }
        break;
      }
      case 'obsidianspikes': {
        // 3 sequential obsidian pillars + raises a brief Terra Bulwark barrier!
        this.bulwarks.push({ x: this.px + this.facing * 48 - 14, y: this.py - 92, w: 28, h: 96, timer: 3.2 });
        for (let i = 1; i <= 3; i++) {
          this.fireProjectile({
            x: this.px + this.facing * (78 * i),
            y: this.py - 22,
            vx: 0,
            vy: -36,
            radius: 32,
            life: 0.48 + i * 0.08,
            damage: dmg * 0.64,
            stagger: 28 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: el.glowNum,
            element: 'geo',
            status: 'fracture',
            shape: 'spike',
            pierce: true,
            applyStun: this.stats.activeSkills.has('geo_t2_b'),
          });
        }
        break;
      }
      case 'quakefissure': {
        for (let i = 1; i <= 5; i++) {
          const sx = Math.max(85, Math.min(this.biome.arenaWidth - 85, this.px + this.facing * (72 * i)));
          this.spellVfx.spawnImpactBurst(sx, groundY - 12, el.coreNum, el.glowNum, 68);
          this.fireProjectile({
            x: sx,
            y: groundY - 26,
            vx: 0,
            vy: -48,
            radius: 36,
            life: 0.56 + i * 0.07,
            damage: dmg * 0.52,
            stagger: 32 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: el.glowNum,
            element: 'geo',
            status: 'fracture',
            shape: 'monolith',
            pierce: true,
            applyStun: true,
          });
        }
        break;
      }
      case 'meteorshatter': {
        // TIER IV GEO: METEOR SHATTER — Sky Golden Astrolabe + Colossal Plunging Molten Crystal Meteor!
        this.magicCircles.spawn(targetX - this.facing * 220, groundY - 360, 4, 0xfef08a, el.coreNum, 140, 1.15, false, 0.45);
        this.magicCircles.spawn(targetX, groundY - 4, 4, 0xf59e0b, 0xfef08a, 185, 1.5, false, 0.26);
        this.spellVfx.spawnCataclysm('geo', targetX, groundY, this.facing, 1.12, 1.32);
        // Immediate seismic shockwave + lingering shattered monolith impact zone
        for (const e of this.enemies) {
          if (Math.hypot(e.x - targetX, e.y - groundY) < 245) {
            this.damageEnemy(e, dmg, spell.staggerMultiplier, 'geo', 'stun', false, false);
          }
        }
        this.fireProjectile({
          x: targetX,
          y: groundY - 32,
          vx: 0,
          vy: 0,
          radius: 150,
          life: 1.0,
          damage: dmg * 0.35,
          stagger: 38 * spell.staggerMultiplier,
          color: el.coreNum,
          glowColor: 0xfef08a,
          element: 'geo',
          status: 'fracture',
          shape: 'zone',
          isZone: true,
          pierce: true,
          applyStun: true,
        });
        break;
      }

      // ==================== UMBRA (I -> IV) ====================
      case 'shadowbolt': {
        const angles = splitCast ? [-0.2, 0, 0.2] : [0];
        for (const aOff of angles) {
          const ang = baseAngle + aOff;
          this.fireProjectile({
            x: tip.x,
            y: tip.y,
            vx: Math.cos(ang) * 620,
            vy: Math.sin(ang) * 620,
            radius: 16,
            life: 1.2,
            damage: dmg * (splitCast ? 0.76 : 1),
            stagger: 20 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: el.glowNum,
            element: 'umbra',
            status: 'cursed',
            shape: 'orb',
            homing: true,
          });
        }
        break;
      }
      case 'abyssaltendril': {
        for (const off of [-0.14, 0, 0.14]) {
          const ang = baseAngle + off;
          this.fireProjectile({
            x: tip.x,
            y: tip.y,
            vx: Math.cos(ang) * 680,
            vy: Math.sin(ang) * 680,
            radius: 22,
            life: 0.72,
            damage: dmg * 0.62,
            stagger: 22 * spell.staggerMultiplier,
            color: el.coreNum,
            glowColor: el.glowNum,
            element: 'umbra',
            status: 'cursed',
            shape: 'tendril',
            pierce: true,
            pullTarget: true,
          });
        }
        break;
      }
      case 'eclipsering': {
        this.invulnTimer = Math.max(this.invulnTimer, 0.55);
        this.magicCircles.spawn(this.px, this.py - 28, 3, el.coreNum, el.glowNum, 155, 0.72);
        this.spellVfx.spawnImpactBurst(this.px, this.py - 28, el.coreNum, el.glowNum, 118);
        let hits = 0;
        for (const e of this.enemies) {
          if (Math.hypot(e.x - this.px, e.y - this.py) < 225) {
            this.damageEnemy(e, dmg, spell.staggerMultiplier, 'umbra', 'cursed', false, false);
            hits += 1;
          }
        }
        if (hits > 0) {
          const siphon = hits * 12;
          this.aether = Math.min(this.stats.maxAether, this.aether + siphon);
          this.spawnDamageText(this.px, this.py - 68, `+${siphon} AET`, 0xf472b6, 15);
        }
        break;
      }
      case 'voidsingularity': {
        // TIER IV UMBRA: VOID SINGULARITY — Colossal Cosmic Black Hole pulling all foes before imploding!
        const blackHoleY = groundY - 125;
        this.magicCircles.spawn(targetX, blackHoleY, 4, el.coreNum, el.glowNum, 155, 1.75);
        this.spellVfx.spawnCataclysm('umbra', targetX, blackHoleY, this.facing, 1.12, 1.72);
        this.fireProjectile({
          x: targetX,
          y: blackHoleY,
          vx: 0,
          vy: 0,
          radius: 165,
          life: 1.7,
          damage: dmg * 0.46,
          stagger: 32 * spell.staggerMultiplier,
          color: el.coreNum,
          glowColor: el.glowNum,
          element: 'umbra',
          status: 'cursed',
          shape: 'vortex',
          isVortex: true,
          isZone: true,
          pierce: true,
          siphonAether: 6,
          applyAtkDebuff: true,
        });
        break;
      }
    }
  }

  private castMagicFusion(fusion: FusionDefinition): void {
    if (this.cutInFrozen) return;
    const cost = Math.max(10, fusion.cost - this.stats.fusionCostReduction);
    if (!this.paySpellCost(cost)) return;

    const cd = fusion.cooldown * (1 - this.stats.cdr);
    this.fusionCd = cd;
    this.fusionMaxCd = cd;
    this.castTimer = 0.72;

    // 1. FREEZE THE BATTLE WORLD FIRST -> Play Full-Landscape Anime Cut-In -> THEN Unfreeze & Unleash Ultimate!
    this.cutInFrozen = true;
    this.pendingFusion = fusion;
    this.invulnTimer = Math.max(this.invulnTimer, 1.15);
    this.emitHud();

    this.callbacks.onFusionCutIn(fusion, () => {
      this.executePendingFusion();
    });
  }

  private executePendingFusion(): void {
    const fusion = this.pendingFusion;
    this.pendingFusion = null;
    this.cutInFrozen = false;
    if (!fusion) return;

    this.castTimer = 0.75;
    const el1 = ELEMENTS[fusion.pair[0]];
    const el2 = ELEMENTS[fusion.pair[1]];
    const tip = this.aureliusRig.getWandTipWorldPosition();

    // Grand Post-Cut-In Battle Release: Dual Celestial Astrolabe Circles + Massive Explosion + Camera Punch!
    const fusionTier = this.stats.magicCircleTier >= 4 ? 4 : 3;
    this.magicCircles.spawn(tip.x, tip.y, fusionTier, el1.coreNum, el2.coreNum, 108, 1.85);
    this.magicCircles.spawn(this.px, this.py - 36, fusionTier, el2.coreNum, el1.coreNum, 86, 1.75, true);
    this.spellVfx.spawnImpactBurst(tip.x, tip.y, el1.coreNum, el2.glowNum, 128);
    this.spawnBurst(tip.x, tip.y, el1.coreNum, el2.glowNum, 28);

    this.audio.playFusion();
    this.addShake(0.45, 14);
    this.triggerZoomPulse(1.09, 0.65);

    if (this.stats.activeSkills.has('hydro_t1_a')) {
      this.hp = Math.min(this.stats.maxHp, this.hp + 8);
    }
    const robe = getEquipmentById(this.save.player.equipped.robe);
    for (const p of robe.passives) {
      if (p.statKey === 'shieldOnFusion') {
        this.shield = Math.min(this.stats.maxHp * 0.6, this.shield + p.value);
      }
    }

    const aim = this.getAimVector(tip.x, tip.y);
    const dmg = this.stats.baseMagicAtk * fusion.multiplier;
    const stag = 36 * fusion.staggerMultiplier;

    switch (fusion.behavior) {
      case 'vortex': {
        // Giant Inferno Vortex Cyclone + Twin Flanking Flame Lances!
        const vxX = Math.max(120, Math.min(this.biome.arenaWidth - 120, this.px + this.facing * 230));
        this.spellVfx.spawnImpactBurst(vxX, this.py - 48, el1.coreNum, el2.glowNum, 138);
        this.fireProjectile({
          x: vxX,
          y: this.py - 52,
          vx: this.facing * 62,
          vy: 0,
          radius: 108,
          life: 3.1,
          damage: dmg * 0.48,
          stagger: stag * 0.5,
          color: el1.coreNum,
          glowColor: el2.coreNum,
          element: fusion.pair[0],
          status: 'burn',
          shape: 'vortex',
          isFusion: true,
          isVortex: true,
          isZone: true,
          pierce: true,
        });
        for (const dy of [-28, 22]) {
          this.fireProjectile({
            x: tip.x,
            y: tip.y + dy,
            vx: this.facing * 760,
            vy: dy * 1.4,
            radius: 26,
            life: 1.15,
            damage: dmg * 0.45,
            stagger: stag * 0.35,
            color: el1.coreNum,
            glowColor: el2.glowNum,
            element: 'pyro',
            status: 'burn',
            shape: 'lance',
            pierce: true,
            isFusion: true,
          });
        }
        break;
      }
      case 'railgun': {
        const endX = tip.x + aim.vx * 1150;
        const endY = tip.y + aim.vy * 1150;
        this.spellVfx.spawnBeam(tip.x, tip.y, endX, endY, el1.coreNum, el2.glowNum);
        for (let step = 1; step <= 4; step++) {
          this.spellVfx.spawnImpactBurst(tip.x + aim.vx * (step * 180), tip.y + aim.vy * (step * 180), el1.coreNum, el2.glowNum, 92);
        }
        this.fireProjectile({
          x: tip.x,
          y: tip.y,
          vx: aim.vx * 1350,
          vy: aim.vy * 1350,
          radius: 42,
          life: 0.95,
          damage: dmg,
          stagger: stag,
          color: el1.coreNum,
          glowColor: el2.glowNum,
          element: 'electro',
          status: 'shock',
          shape: 'lance',
          pierce: true,
          isFusion: true,
          critBonus: 0.5,
        });
        break;
      }
      case 'storm': {
        const targets = [...this.enemies].slice(0, 6);
        let prevX = tip.x;
        let prevY = tip.y;
        if (targets.length > 0) {
          for (const t of targets) {
            this.spellVfx.spawnLightning(prevX, prevY, t.x, t.y - t.h * 0.5, el1.coreNum, el2.glowNum, 5.2);
            this.spellVfx.spawnLightning(t.x, t.y - 360, t.x, t.y - t.h * 0.5, el2.coreNum, 0xffffff, 4.6);
            prevX = t.x;
            prevY = t.y - t.h * 0.5;
            this.damageEnemy(t, dmg, fusion.staggerMultiplier, 'electro', 'shock', true, false);
            this.spawnBurst(t.x, t.y - t.h * 0.5, el1.coreNum, el2.glowNum, 24);
          }
        } else {
          // Dramatic sky-to-ground thunder barrage ahead even in open space!
          for (let k = 1; k <= 4; k++) {
            const sx = Math.max(80, Math.min(this.biome.arenaWidth - 80, this.px + this.facing * k * 130));
            this.spellVfx.spawnLightning(sx + (k % 2 === 0 ? -30 : 30), this.py - 420, sx, 694, el1.coreNum, el2.glowNum, 5.0);
            this.spawnBurst(sx, 680, el1.coreNum, el2.glowNum, 20);
          }
        }
        break;
      }
      case 'blizzard': {
        for (let i = 0; i < 8; i++) {
          this.fireProjectile({
            x: this.px + this.facing * (60 + i * 78),
            y: this.py - 190 - (i % 3) * 55,
            vx: this.facing * 260,
            vy: 230,
            radius: 48,
            life: 2.1,
            damage: dmg * 0.55,
            stagger: stag * 0.45,
            color: el1.coreNum,
            glowColor: el2.glowNum,
            element: 'hydro',
            status: 'freeze',
            shape: 'wave',
            applyFreeze: true,
            pierce: true,
            isFusion: true,
          });
        }
        break;
      }
      case 'prison': {
        const target = aim.target ?? this.enemies[0];
        if (target) {
          target.crystalPrisonTimer = 3.5;
          this.damageEnemy(target, dmg * 0.75, fusion.staggerMultiplier, 'geo', 'fracture', true, false);
          this.spawnBurst(target.x, target.y - target.h * 0.5, 0x00bcd4, 0xfef08a, 24);
        }
        break;
      }
      case 'tempest': {
        this.invulnTimer = Math.max(this.invulnTimer, 0.55);
        for (const e of this.enemies) {
          if (Math.abs(e.x - this.px) < 520) {
            this.spellVfx.spawnDashGhost(e.x - 24, e.y, this.facing, 0x10b981);
            this.damageEnemy(e, dmg, fusion.staggerMultiplier, 'aero', 'shock', true, false);
            this.spawnBurst(e.x, e.y - e.h * 0.5, el1.coreNum, el2.glowNum, 16);
          }
        }
        this.px = Math.max(64, Math.min(this.biome.arenaWidth - 64, this.px + this.facing * 280));
        break;
      }
      case 'voidblink': {
        let farthest = this.enemies[0];
        let maxD = -1;
        for (const e of this.enemies) {
          const d = Math.hypot(e.x - this.px, e.y - this.py);
          if (d > maxD) {
            maxD = d;
            farthest = e;
          }
        }
        this.shadowClones.push({ x: this.px, y: this.py, timer: 1.0, damage: dmg * 0.85 });
        if (farthest) {
          this.px = Math.max(64, Math.min(this.biome.arenaWidth - 64, farthest.x + (farthest.x > this.px ? 72 : -72)));
          this.py = farthest.y;
          this.facing = farthest.x >= this.px ? 1 : -1;
          this.invulnTimer = Math.max(this.invulnTimer, 0.45);
          this.damageEnemy(farthest, dmg * 0.75, fusion.staggerMultiplier, 'umbra', 'cursed', true, false);
        }
        break;
      }
      case 'magma': {
        for (let i = 1; i <= 4; i++) {
          this.fireProjectile({
            x: this.px + this.facing * (95 * i),
            y: this.py - 12,
            vx: 0,
            vy: 0,
            radius: 46,
            life: 4.0,
            damage: dmg * 0.35,
            stagger: stag * 0.4,
            color: 0xff5722,
            glowColor: 0xf59e0b,
            element: 'pyro',
            status: 'burn',
            isFusion: true,
            isZone: true,
            pierce: true,
          });
        }
        break;
      }
      case 'steam': {
        this.magicCircles.spawn(this.px, this.py - 28, 4, el1.coreNum, el2.coreNum, 155, 0.7);
        this.spawnBurst(this.px, this.py - 28, 0xffffff, 0x90e0ef, 36);
        for (const e of this.enemies) {
          if (Math.hypot(e.x - this.px, e.y - this.py) < 280) {
            this.damageEnemy(e, dmg, fusion.staggerMultiplier, 'pyro', 'wet', true, false, true);
          }
        }
        break;
      }
      case 'hellfire': {
        const tx = aim.target ? aim.target.x : this.px + this.facing * 220;
        const ty = aim.target ? aim.target.y : this.py;
        this.magicCircles.spawn(tx, ty - 28, 4, 0xff5722, 0x6366f1, 110, 1.4);
        this.fireProjectile({
          x: tx,
          y: ty - 30,
          vx: 0,
          vy: 0,
          radius: 85,
          life: 1.6,
          damage: dmg * 0.48,
          stagger: stag * 0.5,
          color: 0x6366f1,
          glowColor: 0xff5722,
          element: 'umbra',
          status: 'cursed',
          applyAtkDebuff: true,
          isFusion: true,
          isZone: true,
          pierce: true,
        });
        break;
      }
      case 'mire': {
        this.fireProjectile({
          x: this.px + this.facing * 180,
          y: this.py - 10,
          vx: 0,
          vy: 0,
          radius: 95,
          life: 4.0,
          damage: dmg * 0.3,
          stagger: stag * 0.3,
          color: 0x00bcd4,
          glowColor: 0x6366f1,
          element: 'hydro',
          status: 'wet',
          isFusion: true,
          isZone: true,
          pierce: true,
          siphonAether: 5,
        });
        break;
      }
      case 'magnetar': {
        this.fireProjectile({
          x: this.px + this.facing * 200,
          y: this.py - 45,
          vx: 0,
          vy: 0,
          radius: 86,
          life: 2.6,
          damage: dmg * 0.4,
          stagger: stag * 0.55,
          color: 0xa855f7,
          glowColor: 0xf59e0b,
          element: 'electro',
          status: 'shock',
          shape: 'vortex',
          isFusion: true,
          isVortex: true,
          isZone: true,
          pierce: true,
        });
        break;
      }
      case 'sandstorm': {
        for (let i = 0; i < 9; i++) {
          const spread = (i - 4) * 0.08;
          const ang = Math.atan2(aim.vy, aim.vx) + spread;
          this.fireProjectile({
            x: tip.x,
            y: tip.y + (Math.random() - 0.5) * 28,
            vx: Math.cos(ang) * (660 + i * 25),
            vy: Math.sin(ang) * (660 + i * 25),
            radius: 14,
            life: 0.9,
            damage: dmg * 0.32,
            stagger: stag * 0.45,
            color: 0xf59e0b,
            glowColor: 0x10b981,
            element: 'geo',
            status: 'fracture',
            shape: 'spike',
            pierce: true,
            isFusion: true,
          });
        }
        break;
      }
      case 'scythe': {
        this.fireProjectile({
          x: tip.x,
          y: tip.y,
          vx: this.facing * 720,
          vy: 0,
          radius: 44,
          life: 1.7,
          damage: dmg * 0.65,
          stagger: stag * 0.6,
          color: 0x10b981,
          glowColor: 0xf472b6,
          element: 'umbra',
          status: 'cursed',
          shape: 'scythe',
          pierce: true,
          boomerang: true,
          isFusion: true,
        });
        break;
      }
      case 'monolith': {
        const tx = aim.target ? aim.target.x : this.px + this.facing * 240;
        const ty = aim.target ? aim.target.y : this.py;
        this.fireProjectile({
          x: tx,
          y: ty - 340,
          vx: 0,
          vy: 980,
          radius: 68,
          life: 0.85,
          damage: dmg,
          stagger: stag * 1.25,
          color: 0x6366f1,
          glowColor: 0xf59e0b,
          element: 'geo',
          status: 'stun',
          shape: 'monolith',
          applyStun: true,
          pierce: true,
          isFusion: true,
        });
        break;
      }
    }
  }

  private updatePetAndSummons(dt: number): void {
    const petReady = this.petRig.update(dt, this.px, this.py, this.facing);
    if (petReady) {
      const def = this.petRig.getDefinition();
      const stageData = def.stages[this.petRig.getStage() - 1];
      const nearest = this.getAimVector(this.petRig.x, this.petRig.y).target;

      if (def.id === 'lumina') {
        this.aether = Math.min(this.stats.maxAether, this.aether + stageData.powerValue);
        this.spawnDamageText(this.px, this.py - 64, `+${stageData.powerValue} AET`, 0xfef08a, 13);
        this.spawnBurst(this.petRig.x, this.petRig.y, 0xfef08a, 0x38bdf8, 10);
      } else if (def.id === 'aegis') {
        this.shield = Math.min(this.stats.maxHp * 0.6, this.shield + stageData.powerValue);
        this.spawnDamageText(this.px, this.py - 64, `+${stageData.powerValue} WARD`, 0x67e8f9, 13);
        this.spawnBurst(this.petRig.x, this.petRig.y, 0xf59e0b, 0x67e8f9, 10);
      } else if (def.id === 'tide') {
        if (this.hp < this.stats.maxHp) {
          this.hp = Math.min(this.stats.maxHp, this.hp + stageData.powerValue);
          this.spawnDamageText(this.px, this.py - 64, `+${stageData.powerValue} HP`, 0x34d399, 13);
          this.spawnBurst(this.petRig.x, this.petRig.y, 0x06b6d4, 0xa5f3fc, 10);
        }
      } else if (nearest) {
        const dx = nearest.x - this.petRig.x;
        const dy = nearest.y - nearest.h * 0.5 - this.petRig.y;
        const d = Math.max(1, Math.hypot(dx, dy));
        const elId: ElementId = def.id === 'ignis' ? 'pyro' : def.id === 'volt' ? 'electro' : 'umbra';
        this.fireProjectile({
          x: this.petRig.x,
          y: this.petRig.y,
          vx: (dx / d) * 560,
          vy: (dy / d) * 560,
          radius: 11 + this.petRig.getStage() * 2,
          life: 1.5,
          damage: this.stats.baseMagicAtk * stageData.powerValue,
          stagger: 16 * this.petRig.getStage(),
          color: stageData.primaryColor,
          glowColor: stageData.glowColor,
          element: elId,
          status: ELEMENTS[elId].statusId,
          shape: elId === 'pyro' ? 'lance' : elId === 'electro' ? 'bolt' : 'orb',
          homing: true,
        });
      }
    }

    if (this.stats.activeSkills.has('pyro_t3_b')) {
      this.wispOrbitTimer -= dt;
      const wx = this.px + Math.cos(this.time * 4.5) * 64;
      const wy = this.py - 34 + Math.sin(this.time * 4.5) * 32;
      this.spawnParticle(wx, wy, 0, -15, 4, 0xff5722, 0.14);
      if (this.wispOrbitTimer <= 0 && this.enemies.length > 0) {
        this.wispOrbitTimer = 1.65;
        const aim = this.getAimVector(wx, wy);
        this.fireProjectile({
          x: wx,
          y: wy,
          vx: aim.vx * 520,
          vy: aim.vy * 520,
          radius: 10,
          life: 1.1,
          damage: this.stats.baseMagicAtk * 0.8,
          stagger: 10,
          color: 0xff5722,
          glowColor: 0xffd166,
          element: 'pyro',
          status: 'burn',
          shape: 'lance',
          homing: true,
        });
      }
    }

    if (this.stats.activeSkills.has('geo_t3_b')) {
      this.sentinelTurretTimer -= dt;
      const sx = this.px + this.facing * 46;
      const sy = this.py - 78 + Math.sin(this.time * 2.5) * 6;
      this.spawnParticle(sx, sy, 0, 0, 3.2, 0xf59e0b, 0.12);
      if (this.sentinelTurretTimer <= 0 && this.enemies.length > 0) {
        this.sentinelTurretTimer = 2.0;
        const aim = this.getAimVector(sx, sy);
        this.fireProjectile({
          x: sx,
          y: sy,
          vx: aim.vx * 580,
          vy: aim.vy * 580,
          radius: 11,
          life: 1.2,
          damage: this.stats.baseMagicAtk * 0.95,
          stagger: 22,
          color: 0xf59e0b,
          glowColor: 0xfef08a,
          element: 'geo',
          status: 'fracture',
          shape: 'spike',
        });
      }
    }
  }

  private updateBossSpecialHazards(dt: number): void {
    for (let i = this.bossHazards.length - 1; i >= 0; i--) {
      const bh = this.bossHazards[i];
      bh.timer -= dt;
      if (bh.kind === 'delayed_blast' && bh.timer <= 0 && !bh.detonated) {
        bh.detonated = true;
        this.magicCircles.spawn(bh.x, bh.y, 4, bh.color, 0xfde047, bh.radius, 0.5);
        this.spawnBurst(bh.x, bh.y, bh.color, 0xffffff, 24);
        this.addShake(0.22, 8);
        this.audio.playSpell('electro');
        if (Math.hypot(this.px - bh.x, this.py - 28 - bh.y) < bh.radius) {
          this.damagePlayer(bh.damage, bh.x);
        }
        this.bossHazards.splice(i, 1);
        continue;
      }

      if (bh.timer <= 0) {
        this.bossHazards.splice(i, 1);
        continue;
      }

      if (bh.kind === 'black_hole') {
        // Nyxara's Twin Void Black Holes pull Aurelius smoothly inward!
        const dx = bh.x - this.px;
        const dy = bh.y - (this.py - 28);
        const dist = Math.hypot(dx, dy);
        if (dist < 320 && dist > 18) {
          this.px += (dx / dist) * 145 * dt;
        }
        if (dist < bh.radius * 0.75) {
          this.damagePlayer(bh.damage, bh.x);
        }
      } else if (bh.kind === 'clock_beam') {
        // Chronos's 360° Sweeping Clockhand Beam!
        bh.angle += 1.55 * dt;
        const dx = this.px - bh.x;
        const dy = this.py - 28 - bh.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 460) {
          const pAngle = Math.atan2(dy, dx);
          let diff = Math.abs(Math.atan2(Math.sin(pAngle - bh.angle), Math.cos(pAngle - bh.angle)));
          if (diff < 0.085) {
            this.damagePlayer(bh.damage, bh.x);
          }
        }
      }
    }
  }

  private updateEnemies(dt: number): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.hurtFlash > 0) e.hurtFlash = Math.max(0, e.hurtFlash - dt);
      if (e.crystalPrisonTimer > 0) e.crystalPrisonTimer = Math.max(0, e.crystalPrisonTimer - dt);
      if (e.atkDebuffTimer > 0) e.atkDebuffTimer = Math.max(0, e.atkDebuffTimer - dt);
      if (e.reactionCooldown > 0) e.reactionCooldown = Math.max(0, e.reactionCooldown - dt);

      // Ambient elemental status particles drifting off afflicted enemies
      if (e.statuses.has('burn') && Math.random() < 0.22) {
        this.spawnParticle(
          e.x + (Math.random() - 0.5) * e.w * 0.7,
          e.y - Math.random() * e.h * 0.75,
          (Math.random() - 0.5) * 28,
          -55 - Math.random() * 45,
          2.8,
          Math.random() < 0.5 ? 0xff5722 : 0xfef08a,
          0.35,
        );
      } else if (e.statuses.has('cursed') && Math.random() < 0.16) {
        this.spawnParticle(
          e.x + (Math.random() - 0.5) * e.w * 0.8,
          e.y - Math.random() * e.h * 0.75,
          (Math.random() - 0.5) * 24,
          -32,
          3.0,
          0xc084fc,
          0.4,
        );
      }

      let speedMult = 1.0;
      let immobilized = false;
      for (const [id, st] of e.statuses.entries()) {
        st.timer -= dt;
        if (id === 'burn') {
          st.tickTimer -= dt;
          if (st.tickTimer <= 0) {
            st.tickTimer = 1.0;
            const burnDmg = Math.max(6, Math.round(e.maxHp * (e.isBoss ? 0.012 : 0.03)));
            e.hp -= burnDmg;
            this.spawnDamageText(e.x, e.y - e.h - 10, `${burnDmg}`, 0xff5722, 13);
          }
        }
        if (id === 'wet') speedMult *= this.stats.activeSkills.has('hydro_t2_b') ? 0.7 : 0.75;
        if (id === 'freeze' || id === 'stun') immobilized = true;
        if (st.timer <= 0) e.statuses.delete(id);
      }

      if (e.crystalPrisonTimer > 0) immobilized = true;

      const phase2Threshold = e.ascensionRank >= 3 ? 0.6 : e.ascensionRank === 2 ? 0.55 : 0.5;
      if (e.isBoss && e.phase === 1 && e.hp <= e.maxHp * phase2Threshold) {
        e.phase = 2;
        this.magicCircles.spawn(e.x, e.y - 90, 4, 0xf43f5e, 0xfde047, 128, 1.35);
        this.addShake(0.35, 11);
        this.triggerZoomPulse(1.07, 0.55);
        this.audio.playFusion();
        this.audio.setMusicContext(this.biome.id, true, true);
        this.callbacks.onToast(`${e.name} enters PHASE II — AWAKENED!`);
      }

      if (e.staggerBreakTimer > 0) {
        e.staggerBreakTimer = Math.max(0, e.staggerBreakTimer - dt);
        immobilized = true;
        e.telegraphTimer = 0;
        e.telegraphType = null;
      }

      const dx = this.px - e.x;
      const dy = this.py - e.y;
      const dist = Math.hypot(dx, dy);
      e.facing = dx >= 0 ? 1 : -1;

      if (!immobilized) {
        const parryableTelegraph =
          e.telegraphTimer > 0 &&
          e.telegraphTimer <= 0.42 &&
          (e.telegraphType === 'charge' || e.telegraphType === 'slam' || (e.isBoss && (e.telegraphType === 'signature' || e.telegraphType === 'nova')));
        const shouldParryWindow = parryableTelegraph || e.chargeTimer > 0;
        if (shouldParryWindow && !e.parryWindowActive) {
          e.parryWindowActive = true;
          if (!e.parryGlintPlayed) {
            e.parryGlintPlayed = true;
            this.audio.playParryTelegraph();
            if (e.isBoss) {
              this.spawnDamageText(e.x, e.y - e.h - 28, '✦ PARRY!', 0xfef08a, 15, 1.35);
            }
          }
        } else if (!shouldParryWindow) {
          e.parryWindowActive = false;
          if (e.telegraphTimer <= 0 && e.chargeTimer <= 0) {
            e.parryGlintPlayed = false;
          }
        }

        if (e.telegraphTimer > 0) {
          e.telegraphTimer -= dt;
          e.vx *= 0.85;
          if (e.telegraphTimer <= 0 && e.telegraphType) {
            this.executeEnemyAttack(e, e.telegraphType);
            e.telegraphType = null;
          }
        } else if (e.chargeTimer > 0) {
          e.chargeTimer -= dt;
        } else {
          const desiredDist = e.flying ? 260 : e.isBoss ? 200 : 80;
          if (dist > desiredDist) {
            e.vx += (Math.sign(dx) * e.speed * speedMult - e.vx) * Math.min(1, dt * 5);
          } else if (e.flying && dist < 160) {
            e.vx += (-Math.sign(dx) * e.speed * 0.7 * speedMult - e.vx) * Math.min(1, dt * 4);
          } else {
            e.vx *= 0.9;
          }

          if (e.flying) {
            const targetY = Math.min(540, Math.max(220, this.py - 120 + Math.sin(this.time * 2.5 + e.id) * 42));
            e.vy += ((targetY - e.y) * 2.4 - e.vy) * Math.min(1, dt * 4);
          }

          const rankTempo = e.isBoss ? Math.min(1.75, 1 + (e.ascensionRank - 1) * 0.11) : 1.0;
          e.attackCooldown -= dt * (e.phase === 2 ? 1.38 : 1.0) * rankTempo;
          if (e.attackCooldown <= 0 && dist < 680) {
            if (e.isBoss) {
              e.telegraphTimer = 0.55; // Exact 0.55s Golden Boss Telegraph
              const roll = Math.random();
              if (roll < 0.48) {
                e.telegraphType = 'signature'; // Unique Signature Boss Move!
              } else {
                const pat = e.bossDef!.pattern;
                e.telegraphType = pat === 'warden' || pat === 'chronos' ? 'charge' : roll < 0.8 ? 'volley' : 'nova';
              }
              e.attackCooldown = e.phase === 2 ? 1.75 : 2.35;
            } else if (e.kind === 'sentinel' || e.kind === 'hound') {
              e.telegraphTimer = 0.45;
              e.telegraphType = 'charge';
              e.attackCooldown = 2.1;
            } else {
              e.telegraphTimer = 0.35;
              e.telegraphType = 'volley';
              e.attackCooldown = 2.4;
            }
          }
        }
      } else {
        e.vx *= 0.82;
        e.parryWindowActive = false;
        e.parryGlintPlayed = false;
      }

      if (!e.flying) {
        e.vy = Math.min(MAX_FALL_SPEED, e.vy + 1600 * dt);
      }
      e.x += e.vx * dt;
      e.y += e.vy * dt;

      if (!e.flying && e.y >= 700) {
        e.y = 700;
        e.vy = 0;
      }
      e.x = Math.max(68, Math.min(this.biome.arenaWidth - 68, e.x));
      e.y = Math.max(170, Math.min(700, e.y));

      e.container.position.set(e.x, e.y);
      drawEnemyOverlay(e, this.time);

      if (
        !immobilized &&
        Math.abs(e.x - this.px) < e.w * 0.4 + 15 &&
        Math.abs(e.y - e.h * 0.5 - (this.py - 28)) < e.h * 0.45 + 26
      ) {
        const atk = e.atk * (e.atkDebuffTimer > 0 ? 0.75 : 1);
        this.damagePlayer(atk, e.x);
      }

      if (e.hp <= 0) {
        this.handleEnemyDefeated(e, i);
      }
    }
  }

  private executeEnemyAttack(e: EnemyEntity, type: 'charge' | 'volley' | 'slam' | 'nova' | 'signature'): void {
    const atkMult = e.atkDebuffTimer > 0 ? 0.75 : 1;
    const projSpeedScale = this.stats.enemyProjSpeedMult;
    const ox = e.x;
    const oy = e.y - e.h * 0.5;
    const dx = this.px - ox;
    const dy = this.py - 28 - oy;
    const baseAngle = Math.atan2(dy, dx);

    // 5 SIGNATURE BOSS MOVESETS!
    if (type === 'signature' && e.isBoss && e.bossDef) {
      const pat = e.bossDef.pattern;
      if (pat === 'warden') {
        // Malakor: Obsidian Shockwave Slam — twin ground shockwaves racing left & right!
        this.addShake(0.28, 10);
        this.spawnBurst(ox, 692, 0x06b6d4, 0xd4af37, 24);
        for (const dir of [-1, 1]) {
          this.fireProjectile({
            friendly: false,
            x: ox + dir * 40,
            y: 682,
            vx: dir * (e.phase === 2 ? 520 : 410) * projSpeedScale,
            vy: 0,
            radius: 22,
            life: 2.4,
            damage: e.atk * atkMult * 1.1,
            stagger: 0,
            color: 0x06b6d4,
            glowColor: 0x67e8f9,
            shape: 'wave',
          });
        }
        return;
      }
      if (pat === 'matriarch') {
        // Mycelia: Bouncing Spore Orbs + Cavern Toxic Rain (+ summons Spore Stalker in Phase II!)
        for (let k = -2; k <= 2; k++) {
          this.fireProjectile({
            friendly: false,
            x: ox + k * 60,
            y: oy - 30,
            vx: k * 140 * projSpeedScale,
            vy: -260,
            radius: 14,
            life: 3.2,
            damage: e.atk * atkMult,
            stagger: 0,
            color: 0xe879f9,
            glowColor: 0x22d3ee,
            bounces: true,
            gravity: 680,
          });
        }
        if (e.phase === 2 && this.enemies.length < 3) {
          const stalker = EnemyFactory.createRegular('stalker', Math.max(120, ox - 140), 696, 2);
          this.enemies.push(stalker);
          this.entityLayer.addChild(stalker.container);
        }
        return;
      }
      if (pat === 'archmage') {
        // Valerius: Astral Blink Teleport + Delayed Arcane Rune Blast Zones under Aurelius!
        e.x = this.px > this.biome.arenaWidth / 2 ? 320 : this.biome.arenaWidth - 320;
        this.magicCircles.spawn(e.x, e.y - 90, 4, 0x3b82f6, 0xfef08a, 70, 0.7);
        const count = e.phase === 2 ? 3 : 2;
        for (let k = 0; k < count; k++) {
          const tx = Math.max(120, Math.min(this.biome.arenaWidth - 120, this.px + (k - (count - 1) / 2) * 145));
          this.bossHazards.push({
            kind: 'delayed_blast',
            x: tx,
            y: 660,
            radius: 68,
            angle: 0,
            timer: 1.1,
            maxTimer: 1.1,
            damage: e.atk * atkMult * 1.15,
            color: 0x3b82f6,
          });
        }
        return;
      }
      if (pat === 'chronos') {
        // Chronos: Time-Slow Amber Field + 360° Sweeping Golden Clockhand Beam!
        this.bossHazards.push({
          kind: 'time_slow',
          x: this.px,
          y: 650,
          radius: 135,
          angle: 0,
          timer: 3.4,
          maxTimer: 3.4,
          damage: 0,
          color: 0xf59e0b,
        });
        this.bossHazards.push({
          kind: 'clock_beam',
          x: ox,
          y: oy,
          radius: 460,
          angle: baseAngle - 0.7,
          timer: e.phase === 2 ? 2.6 : 1.9,
          maxTimer: e.phase === 2 ? 2.6 : 1.9,
          damage: e.atk * atkMult,
          color: 0xfde047,
        });
        return;
      }
      if (pat === 'sovereign') {
        // Nyxara: Twin Void Black Holes (gravity pull!) + Dimensional Cross-Slash!
        this.bossHazards.push({
          kind: 'black_hole',
          x: Math.max(220, this.px - 190),
          y: 520,
          radius: 56,
          angle: 0,
          timer: 3.2,
          maxTimer: 3.2,
          damage: e.atk * atkMult,
          color: 0xd946ef,
        });
        if (e.phase === 2) {
          this.spellVfx.spawnBeam(ox - 420, oy - 240, ox + 420, oy + 240, 0xf43f5e, 0xd946ef);
          this.spellVfx.spawnBeam(ox - 420, oy + 240, ox + 420, oy - 240, 0xf43f5e, 0xd946ef);
          for (let a = 0; a < 8; a++) {
            const ang = (a / 8) * Math.PI * 2;
            this.fireProjectile({
              friendly: false,
              x: ox,
              y: oy,
              vx: Math.cos(ang) * 440 * projSpeedScale,
              vy: Math.sin(ang) * 440 * projSpeedScale,
              radius: 13,
              life: 2.6,
              damage: e.atk * atkMult,
              stagger: 0,
              color: 0xf43f5e,
              glowColor: 0xd946ef,
              shape: 'cutter',
            });
          }
        }
        return;
      }
    }

    if (type === 'charge') {
      const spd = (e.isBoss ? (e.bossDef?.pattern === 'chronos' ? 680 : 560) : 420) * (e.phase === 2 ? 1.18 : 1);
      e.vx = Math.sign(dx || e.facing) * spd;
      e.chargeTimer = 0.42;
      this.spawnBurst(ox, oy, 0xfde047, 0xff5722, 10);
      if (e.isBoss && e.phase === 2) {
        for (const aOff of [-0.15, 0, 0.15]) {
          this.fireProjectile({
            friendly: false,
            x: ox,
            y: oy,
            vx: Math.cos(baseAngle + aOff) * 430 * projSpeedScale,
            vy: Math.sin(baseAngle + aOff) * 430 * projSpeedScale,
            radius: 13,
            life: 2.2,
            damage: e.atk * atkMult,
            stagger: 0,
            color: e.bossDef!.secondaryColor,
            glowColor: e.bossDef!.glowColor,
            shape: 'cutter',
          });
        }
      }
    } else if (type === 'volley') {
      const rankExtra = e.isBoss && e.ascensionRank >= 2 ? 2 : 0;
      const count = e.isBoss ? (e.phase === 2 ? 5 : 3) + rankExtra : 1;
      const spread = e.isBoss ? (rankExtra > 0 ? 0.17 : 0.22) : 0;
      if (e.isBoss) {
        this.magicCircles.spawn(ox, oy, e.phase === 2 ? 4 : 2, e.bossDef!.secondaryColor, e.bossDef!.glowColor, 58, 0.65);
      }
      for (let k = 0; k < count; k++) {
        const a = baseAngle + (k - (count - 1) / 2) * spread;
        const spd = (e.isBoss ? (e.bossDef?.pattern === 'sovereign' ? 470 : 380) * (1 + Math.min(0.32, (e.ascensionRank - 1) * 0.06)) : 320) * projSpeedScale;
        this.fireProjectile({
          friendly: false,
          x: ox,
          y: oy,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          radius: e.isBoss ? 13 : 10,
          life: 2.8,
          damage: e.atk * atkMult,
          stagger: 0,
          color: e.isBoss ? e.bossDef!.secondaryColor : 0xc084fc,
          glowColor: e.isBoss ? e.bossDef!.glowColor : 0xf472b6,
        });
      }
    } else {
      const rankNova = e.isBoss && e.ascensionRank >= 3 ? 4 : e.isBoss && e.ascensionRank === 2 ? 2 : 0;
      const count = (e.phase === 2 ? 10 : 6) + rankNova;
      for (let k = 0; k < count; k++) {
        const a = (k / count) * Math.PI * 2;
        this.fireProjectile({
          friendly: false,
          x: ox,
          y: oy,
          vx: Math.cos(a) * 340 * projSpeedScale,
          vy: Math.sin(a) * 340 * projSpeedScale,
          radius: 12,
          life: 2.4,
          damage: e.atk * atkMult,
          stagger: 0,
          color: e.bossDef?.secondaryColor ?? 0xf43f5e,
          glowColor: 0xfde047,
        });
      }
    }
  }

  private damageEnemy(
    e: EnemyEntity,
    rawAtkTimesMult: number,
    staggerMult: number,
    element: ElementId | null,
    status: StatusEffectId | null,
    isFusion: boolean,
    isMelee: boolean,
    ignoreDef = false,
    extraCritDmg = 0,
  ): void {
    let bonus = 0;
    if (element) bonus += this.stats.elementBonuses[element];
    if (isFusion) bonus += this.stats.fusionBonus;
    if (!this.grounded) bonus += this.stats.aerialBonus;

    let reactionMult = 1.0;
    let reactionStaggerBonus = 1.0;
    let reactionIgnoreDef = ignoreDef;

    // ==================== REAL-TIME ELEMENTAL REACTION COMBO ENGINE (Q × E) ====================
    if (e.reactionCooldown <= 0) {
      const ex = e.x;
      const ey = e.y - e.h * 0.5;

      // 1. FREEZE SHATTER: Geo or heavy Wand Slash shatters frozen targets!
      if ((element === 'geo' || isMelee) && e.statuses.has('freeze')) {
        e.statuses.delete('freeze');
        e.reactionCooldown = 0.55;
        reactionMult *= 1.65;
        reactionStaggerBonus *= 1.5;
        this.audio.playReaction('shatter');
        this.spellVfx.spawnImpactBurst(ex, ey, 0x67e8f9, 0xffffff, 86);
        this.spawnBurst(ex, ey, 0x67e8f9, 0xe0f2fe, 18);
        this.spawnDamageText(ex, e.y - e.h - 34, '❄ SHATTER ×1.65!', 0x67e8f9, 17, 1.48);
      }
      // 2. VAPORIZE: Pyro on Wet OR Hydro on Burn -> 1.5x burst + pressurized steam blast!
      else if ((element === 'pyro' && e.statuses.has('wet')) || (element === 'hydro' && e.statuses.has('burn'))) {
        e.statuses.delete(element === 'pyro' ? 'wet' : 'burn');
        e.reactionCooldown = 0.55;
        reactionMult *= 1.5;
        this.audio.playReaction('vaporize');
        this.spellVfx.spawnImpactBurst(ex, ey, 0xff8a3d, 0xffffff, 88);
        for (let k = 0; k < 4; k++) {
          this.spellVfx.spawnSmokePuff(
            ex + (Math.random() - 0.5) * 48,
            ey + (Math.random() - 0.5) * 30,
            0xe0f2fe,
            68,
            0.54,
            (Math.random() - 0.5) * 85,
            -65 - Math.random() * 45,
            0.62,
          );
        }
        this.spawnDamageText(ex, e.y - e.h - 34, '🔥 VAPORIZE ×1.5!', 0xff9f43, 17, 1.48);
      }
      // 3. ELECTRO-CHARGED: Electro on Wet OR Hydro on Shock -> 1.4x + Chain Lightning to nearby foes!
      else if ((element === 'electro' && e.statuses.has('wet')) || (element === 'hydro' && e.statuses.has('shock'))) {
        e.reactionCooldown = 0.55;
        reactionMult *= 1.4;
        reactionStaggerBonus *= 1.35;
        this.audio.playReaction('electro');
        this.spawnDamageText(ex, e.y - e.h - 34, '⚡ ELECTRO-CHARGED!', 0xfde047, 16, 1.44);
        const nearby = this.enemies
          .filter((other) => other.id !== e.id && Math.hypot(other.x - ex, other.y - e.y) < 280)
          .slice(0, 3);
        const arcDmg = Math.max(8, Math.round(rawAtkTimesMult * 0.55));
        for (const other of nearby) {
          other.hp -= arcDmg;
          other.hurtFlash = 0.1;
          other.statuses.set('shock', { id: 'shock', timer: 3.5, tickTimer: 1 });
          this.spellVfx.spawnLightning(ex, ey, other.x, other.y - other.h * 0.5, 0xa855f7, 0xfde047, 3.6);
          this.spawnDamageText(other.x, other.y - other.h - 14, `⚡${arcDmg}`, 0xfde047, 14, 1.25);
        }
      }
      // 4. SWIRL: Aero on Burn / Wet / Shock -> Elemental Cyclone spreading status & AoE dmg!
      else if (element === 'aero' && (e.statuses.has('burn') || e.statuses.has('wet') || e.statuses.has('shock'))) {
        const infused: StatusEffectId = e.statuses.has('burn') ? 'burn' : e.statuses.has('shock') ? 'shock' : 'wet';
        const infCol = infused === 'burn' ? 0xff5722 : infused === 'shock' ? 0xfde047 : 0x06b6d4;
        const label = infused === 'burn' ? '🌪 SWIRL INFERNO!' : infused === 'shock' ? '🌪 SWIRL VOLT!' : '🌪 SWIRL TIDE!';
        e.reactionCooldown = 0.58;
        reactionMult *= 1.28;
        this.audio.playReaction('swirl');
        this.magicCircles.spawn(ex, ey, 2, 0x10b981, infCol, 92, 0.55);
        this.spellVfx.spawnImpactBurst(ex, ey, infCol, 0x34d399, 96);
        this.spawnDamageText(ex, e.y - e.h - 34, label, 0x34d399, 17, 1.45);
        const swirlDmg = Math.max(10, Math.round(rawAtkTimesMult * 0.62));
        for (const other of this.enemies) {
          if (other.id === e.id) continue;
          if (Math.hypot(other.x - ex, other.y - e.y) < 220) {
            other.hp -= swirlDmg;
            other.hurtFlash = 0.1;
            other.statuses.set(infused, { id: infused, timer: 3.2, tickTimer: 0.9 });
            this.spawnDamageText(other.x, other.y - other.h - 12, `${swirlDmg}`, infCol, 14, 1.2);
          }
        }
      }
      // 5. SHATTERBURST: Fracture (Geo) + Pyro / Electro / Hydro OR Geo on Burn/Shock/Wet -> Massive Stagger + Armor Break!
      else if (
        (e.statuses.has('fracture') && (element === 'pyro' || element === 'electro' || element === 'hydro')) ||
        (element === 'geo' && (e.statuses.has('burn') || e.statuses.has('shock') || e.statuses.has('wet')))
      ) {
        e.reactionCooldown = 0.58;
        reactionMult *= 1.3;
        reactionStaggerBonus *= 1.5;
        reactionIgnoreDef = true;
        this.audio.playReaction('shatter');
        this.spellVfx.spawnImpactBurst(ex, ey, 0xf59e0b, 0xfef08a, 90);
        this.spawnDamageText(ex, e.y - e.h - 34, '💥 SHATTERBURST!', 0xfbbf24, 17, 1.48);
      }
      // 6. ECLIPSE DRAIN: Umbra + Elemental Status OR Elemental Spell on Cursed -> Dark Nova + Aether & HP Siphon!
      else if (
        (!isMelee && element === 'umbra' && (e.statuses.has('burn') || e.statuses.has('wet') || e.statuses.has('shock') || e.statuses.has('fracture'))) ||
        (!isMelee && element && element !== 'umbra' && e.statuses.has('cursed'))
      ) {
        e.reactionCooldown = 0.62;
        reactionMult *= 1.26;
        this.audio.playReaction('eclipse');
        this.aether = Math.min(this.stats.maxAether, this.aether + 15);
        this.hp = Math.min(this.stats.maxHp, this.hp + 16);
        this.spellVfx.spawnImpactBurst(ex, ey, 0x6366f1, 0xf472b6, 86);
        this.spawnDamageText(ex, e.y - e.h - 34, '🌙 ECLIPSE DRAIN! +15 AET', 0xf472b6, 16, 1.44);
      }
    }

    if (e.statuses.has('cursed')) reactionMult *= 1.2;
    if (e.staggerBreakTimer > 0) reactionMult *= 1.35;

    const isCrit = Math.random() < this.stats.critRate;
    let critMult = 1.0;
    if (isCrit) {
      critMult = this.stats.critDmg + extraCritDmg;
      if (this.stats.activeSkills.has('pyro_t2_b') && e.statuses.has('burn')) critMult += 0.25;
    }

    const effectiveDef = reactionIgnoreDef ? 0 : e.statuses.has('fracture') ? e.def * 0.75 : e.def;
    const defMitigation = 300 / (300 + Math.max(0, effectiveDef));
    const finalDmg = Math.max(1, Math.round(rawAtkTimesMult * (1 + bonus) * reactionMult * critMult * defMitigation));

    e.hp -= finalDmg;
    e.hurtFlash = 0.12;
    this.combo += 1;
    this.comboTimer = 3.2;
    this.fightMaxCombo = Math.max(this.fightMaxCombo, this.combo);
    this.fightTotalDamage += finalDmg;

    if (this.stats.lifestealPct > 0) {
      const leech = Math.max(1, Math.round(finalDmg * this.stats.lifestealPct));
      this.hp = Math.min(this.stats.maxHp, this.hp + leech);
    }

    if (status) {
      const durations: Record<StatusEffectId, number> = {
        burn: 3.0,
        wet: 4.0,
        shock: 4.0,
        gale: 2.0,
        fracture: 4.0,
        cursed: 5.0,
        freeze: e.isBoss ? 1.0 : 2.5,
        stun: e.isBoss ? 0.6 : 1.35,
      };
      e.statuses.set(status, { id: status, timer: durations[status], tickTimer: 0.9 });
    }
    if (element === 'umbra' && this.stats.activeSkills.has('umbra_t1_a')) {
      e.statuses.set('cursed', { id: 'cursed', timer: 5.0, tickTimer: 1 });
    }
    if (!e.isBoss && !isMelee && this.stats.activeSkills.has('aero_t3_a')) {
      e.vy = -340;
    }

    if (e.isBoss && e.staggerBreakTimer <= 0) {
      let stag = 18 * staggerMult * reactionStaggerBonus * (1 + this.stats.staggerBonus);
      if (isCrit) stag *= 1.35;
      if (element === 'electro' || element === 'geo') stag *= 1.3;
      if (element === 'electro' && this.stats.activeSkills.has('electro_t3_a')) stag *= 1.4;
      if (e.statuses.has('shock')) stag *= 1.3;
      if (isFusion) stag *= 1.45;
      e.stagger = Math.min(e.maxStagger, e.stagger + stag);

      if (e.stagger >= e.maxStagger) {
        e.stagger = 0;
        e.staggerBreakTimer = 3.0;
        this.audio.playStaggerBreak();
        this.addShake(0.28, 10);
        this.triggerZoomPulse(1.07, 0.45);
        this.spawnBurst(e.x, e.y - e.h * 0.5, 0xfde047, 0xffffff, 30);
        this.spawnDamageText(e.x, e.y - e.h - 42, 'STAGGER BREAK! +35% DMG', 0xfde047, 19);
      }
    }

    if (isCrit && this.stats.activeSkills.has('electro_t4_a')) {
      const boltDmg = Math.round(this.stats.baseMagicAtk * 0.95);
      e.hp -= boltDmg;
      this.spellVfx.spawnLightning(e.x + (Math.random() - 0.5) * 40, e.y - 360, e.x, e.y - e.h * 0.5, 0xa855f7, 0xfde047, 4.0);
      this.spawnBurst(e.x, e.y - e.h * 0.5, 0xfde047, 0xa855f7, 12);
      this.spawnDamageText(e.x + 18, e.y - e.h - 22, `⚡${boltDmg}`, 0xfde047, 15);
    }

    this.audio.playHit(isCrit);
    const elColor = element ? ELEMENTS[element].glowNum : 0x38bdf8;
    this.spellVfx.spawnHitSparks(e.x, e.y - e.h * 0.5, isCrit ? 0xfde047 : elColor, isCrit ? 9 : 5);
    this.spawnBurst(e.x, e.y - e.h * 0.5, isCrit ? 0xfde047 : elColor, 0xffffff, isCrit ? 12 : 6);
    const dmgCol = isCrit ? 0xfde047 : isFusion ? 0xf472b6 : element ? ELEMENTS[element].glowNum : 0xfff8eb;
    this.spawnDamageText(
      e.x + (Math.random() - 0.5) * 28,
      e.y - e.h * 0.76,
      isCrit ? `★ ${finalDmg}!` : `${finalDmg}`,
      dmgCol,
      isCrit ? 23 : isFusion ? 20 : 16,
      isCrit ? 1.52 : isFusion ? 1.32 : 1.08,
    );
  }

  private damagePlayer(amount: number, sourceX: number): void {
    if (this.invulnTimer > 0) return;

    if (this.stats.activeSkills.has('geo_t4_a') && this.diamondBodyCd <= 0) {
      this.diamondBodyCd = 12.0;
      this.invulnTimer = 0.65;
      this.spawnDamageText(this.px, this.py - 60, 'DIAMOND GUARD!', 0xfef08a, 16);
      this.spawnBurst(this.px, this.py - 28, 0xfef08a, 0x67e8f9, 18);
      return;
    }

    const mitigated = Math.max(4, Math.round(amount * this.stats.dmgTakenMult * (240 / (240 + this.stats.def))));
    let remaining = mitigated;
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, remaining);
      this.shield -= absorbed;
      remaining -= absorbed;
    }

    if (remaining > 0) {
      this.hp -= remaining;
      this.hurtTimer = 0.35;
      this.invulnTimer = 0.75;
      this.audio.playHurt();
      this.addShake(0.18, 7);
      this.spawnDamageText(this.px, this.py - 56, `-${remaining}`, 0xef4444, 18);

      if (!this.stats.activeSkills.has('geo_t2_a')) {
        this.healHoldTimer = 0;
        this.pvx = Math.sign(this.px - sourceX || 1) * 260;
        this.pvy = -240;
      }
    }

    if (this.hp <= 0) {
      this.hp = this.stats.maxHp;
      this.aether = Math.round(this.stats.maxAether * 0.65);
      this.px = 260;
      this.py = 640;
      this.invulnTimer = 1.6;
      this.callbacks.onToast('Aurelius revived by the Astral Grimoire!');
    }
  }

  private handleEnemyDefeated(e: EnemyEntity, index: number): void {
    this.entityLayer.removeChild(e.container);
    e.container.destroy({ children: true });
    this.enemies.splice(index, 1);

    this.spawnBurst(e.x, e.y - e.h * 0.5, 0xfde047, 0x38bdf8, e.isBoss ? 52 : 18);
    // Physical bouncing Magnet Loot Drops!
    this.spawnLootBurst(e.x, e.y, e.shardDrop, e.dewDrop);

    const { leveledUp } = awardExperience(this.save, e.expDrop);

    if (this.stats.activeSkills.has('umbra_t2_b')) {
      this.hp = Math.min(this.stats.maxHp, this.hp + 35);
      this.aether = Math.min(this.stats.maxAether, this.aether + 30);
    }

    if (e.isBoss && e.bossDef) {
      this.bossHazards = [];
      this.audio.setMusicContext(this.biome.id, false, false);
      if (!this.save.player.defeatedBosses.includes(e.bossDef.id)) {
        this.save.player.defeatedBosses.push(e.bossDef.id);
      }
      let bonusApEarned = 0;
      let clearedRank = e.ascensionRank;
      let nextRank = clearedRank + 1;
      if (!this.isSpireMode) {
        const prevClears = this.save.player.bossClearCounts[e.bossDef.id] ?? 0;
        clearedRank = prevClears + 1;
        this.save.player.bossClearCounts[e.bossDef.id] = prevClears + 1;
        nextRank = clearedRank + 1;
        // Milestone +1 Bonus AP on clearing Rank II, Rank IV, and Rank VI!
        if (clearedRank === 2 || clearedRank === 4 || clearedRank === 6) {
          bonusApEarned = 1;
          this.save.player.ap += 1;
        }
      }
      if (this.isSpireMode && this.spireFloor > this.save.player.spireBestFloor) {
        this.save.player.spireBestFloor = this.spireFloor;
      }
      const elapsed = Math.max(1, Math.round(this.time - this.fightStartTime));
      const rank: 'S' | 'A' | 'B' = elapsed <= 35 || this.fightMaxCombo >= 18 ? 'S' : elapsed <= 65 ? 'A' : 'B';
      this.audio.playStageClear();
      this.callbacks.onStageClear?.({
        bossName: e.name,
        biomeName: this.biome.name,
        timeSec: elapsed,
        maxCombo: this.fightMaxCombo,
        parries: this.fightParries,
        totalDamage: this.fightTotalDamage,
        rank,
        shardsEarned: e.shardDrop,
        dewEarned: e.dewDrop,
        isSpire: this.isSpireMode,
        spireFloor: this.spireFloor,
        bossAscensionRank: clearedRank,
        nextBossAscensionRank: nextRank,
        bonusApEarned,
      });
    }

    if (leveledUp > 0) {
      this.refreshPlayerBuild();
      this.hp = this.stats.maxHp;
      this.audio.playLevelUp();
      this.spawnDamageText(this.px, this.py - 72, `LEVEL UP! Lv.${this.save.player.level}`, 0xfef08a, 20);
      this.callbacks.onToast(`Reached Level ${this.save.player.level}! (+${leveledUp} AP, +${leveledUp * 12} Max HP)`);
    }

    void persistSave(this.save);
    this.callbacks.onSaveChanged();
  }

  private fireProjectile(cfg: Partial<PooledProjectile> & { x: number; y: number; vx: number; vy: number }): void {
    const p = this.projPool.acquire();
    p.friendly = cfg.friendly ?? true;
    p.x = cfg.x;
    p.y = cfg.y;
    p.vx = cfg.vx;
    p.vy = cfg.vy;
    p.radius = cfg.radius ?? 12;
    p.life = cfg.life ?? 1.2;
    p.maxLife = p.life;
    p.damage = cfg.damage ?? 20;
    p.stagger = cfg.stagger ?? 15;
    p.color = cfg.color ?? 0x38bdf8;
    p.glowColor = cfg.glowColor ?? 0xffffff;
    p.element = cfg.element ?? null;
    p.status = cfg.status ?? null;
    p.shape = cfg.shape ?? (cfg.isVortex ? 'vortex' : cfg.isZone ? 'zone' : 'orb');
    p.pierce = cfg.pierce ?? false;
    p.homing = cfg.homing ?? false;
    p.boomerang = cfg.boomerang ?? false;
    p.bounces = cfg.bounces ?? false;
    p.gravity = cfg.gravity ?? 0;
    p.ignoreDef = cfg.ignoreDef ?? false;
    p.isFusion = cfg.isFusion ?? false;
    p.isVortex = cfg.isVortex ?? false;
    p.isZone = cfg.isZone ?? false;
    p.applyCrystalPrison = cfg.applyCrystalPrison;
    p.applyFreeze = cfg.applyFreeze;
    p.applyStun = cfg.applyStun;
    p.applyAtkDebuff = cfg.applyAtkDebuff;
    p.siphonAether = cfg.siphonAether ?? 0;
    p.pullTarget = cfg.pullTarget;
    p.critBonus = cfg.critBonus ?? 0;
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projPool.active.length - 1; i >= 0; i--) {
      const p = this.projPool.active[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.projPool.releaseAt(i);
        continue;
      }

      if (p.gravity > 0) p.vy += p.gravity * dt;

      if (p.boomerang && p.life < p.maxLife * 0.52) {
        const dx = this.px - p.x;
        const dy = this.py - 28 - p.y;
        const d = Math.max(1, Math.hypot(dx, dy));
        p.vx += (dx / d) * 1800 * dt;
        p.vy += (dy / d) * 1800 * dt;
      }

      if (p.friendly && p.homing && this.enemies.length > 0) {
        let best = this.enemies[0];
        let minD = Infinity;
        for (const e of this.enemies) {
          const d = Math.hypot(e.x - p.x, e.y - e.h * 0.5 - p.y);
          if (d < minD) {
            minD = d;
            best = e;
          }
        }
        const speed = Math.max(260, Math.hypot(p.vx, p.vy));
        const dx = best.x - p.x;
        const dy = best.y - best.h * 0.5 - p.y;
        const d = Math.max(1, Math.hypot(dx, dy));
        p.vx += ((dx / d) * speed - p.vx) * Math.min(1, dt * 6.5);
        p.vy += ((dy / d) * speed - p.vy) * Math.min(1, dt * 6.5);
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Bouncing spores (Mycelia signature attack!)
      if (p.bounces && p.y > 692) {
        p.y = 692;
        p.vy = -Math.abs(p.vy) * 0.84;
      }

      if (Math.random() < 0.35) {
        this.spawnParticle(p.x, p.y, -p.vx * 0.08, -p.vy * 0.08, Math.max(2, p.radius * 0.2), p.glowColor, 0.22);
      }

      if (p.isZone) {
        p.tickTimer -= dt;
        if (p.isVortex) {
          for (const e of this.enemies) {
            const dx = p.x - e.x;
            const dy = p.y - (e.y - e.h * 0.5);
            const dist = Math.hypot(dx, dy);
            if (dist < 250 && dist > 12) {
              const pull = e.isBoss ? 120 : 340;
              e.x += (dx / dist) * pull * dt;
            }
          }
        }
        if (p.tickTimer <= 0) {
          p.tickTimer = 0.38;
          p.hitIds.clear();
        }
      }

      if (p.friendly) {
        let consumed = false;
        for (const e of this.enemies) {
          if (p.hitIds.has(e.id)) continue;
          const dist = Math.hypot(e.x - p.x, e.y - e.h * 0.5 - p.y);
          if (dist < p.radius + Math.max(e.w, e.h) * 0.45) {
            p.hitIds.add(e.id);
            const appliedStatus: StatusEffectId | null = p.applyStun ? 'stun' : p.applyFreeze ? 'freeze' : p.status;
            this.damageEnemy(e, p.damage, p.stagger / 18, p.element, appliedStatus, p.isFusion, false, p.ignoreDef, p.critBonus ?? 0);
            if (p.applyAtkDebuff) e.atkDebuffTimer = 5.0;
            if (p.siphonAether && p.siphonAether > 0) {
              this.aether = Math.min(this.stats.maxAether, this.aether + p.siphonAether);
            }
            if (p.pullTarget && !e.isBoss) {
              e.x += Math.sign(this.px - e.x) * 95;
            }
            if (p.element === 'hydro' && this.stats.activeSkills.has('hydro_t3_a')) {
              for (const other of this.enemies) {
                if (Math.hypot(other.x - p.x, other.y - p.y) < 160 && !other.isBoss) {
                  other.x += Math.sign(p.x - other.x) * 45;
                }
              }
            }
            if (!p.pierce && !p.isZone) {
              consumed = true;
              break;
            }
          }
        }
        if (consumed) this.projPool.releaseAt(i);
      } else {
        let blocked = false;
        for (const bw of this.bulwarks) {
          if (p.x + p.radius > bw.x && p.x - p.radius < bw.x + bw.w && p.y + p.radius > bw.y && p.y - p.radius < bw.y + bw.h) {
            blocked = true;
            this.spawnBurst(p.x, p.y, 0xf59e0b, 0xfef08a, 8);
            break;
          }
        }
        if (blocked) {
          this.projPool.releaseAt(i);
          continue;
        }
        if (Math.hypot(this.px - p.x, this.py - 28 - p.y) < p.radius + 16) {
          this.damagePlayer(p.damage, p.x);
          this.projPool.releaseAt(i);
        }
      }
    }
  }

  private spawnParticle(x: number, y: number, vx: number, vy: number, size: number, color: number, life: number): void {
    const pt = this.particlePool.acquire();
    pt.x = x;
    pt.y = y;
    pt.vx = vx;
    pt.vy = vy;
    pt.size = size;
    pt.color = color;
    pt.life = life;
    pt.maxLife = life;
  }

  private spawnBurst(x: number, y: number, colA: number, colB: number, count: number): void {
    if (count >= 12) {
      this.spellVfx.spawnImpactBurst(x, y, colA, colB, Math.min(112, 32 + count * 2.1));
    } else if (count >= 6) {
      this.spellVfx.spawnSmokePuff(x, y, 0x2a243d, 38, 0.42, (Math.random() - 0.5) * 35, -24, 0.44);
    }
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 260;
      this.spawnParticle(x, y, Math.cos(a) * spd, Math.sin(a) * spd, 2.5 + Math.random() * 4.5, i % 2 === 0 ? colA : colB, 0.25 + Math.random() * 0.35);
    }
  }

  private spawnDamageText(x: number, y: number, content: string, color: number, size = 16, popScale = 1.08): void {
    const d = this.dmgTextPool.acquire();
    d.x = x;
    d.y = y;
    d.vy = popScale > 1.3 ? -82 : -68;
    d.life = popScale > 1.3 ? 0.92 : 0.78;
    d.maxLife = d.life;
    d.popScale = popScale;
    d.text.text = content;
    d.text.style.fill = color;
    d.text.style.fontSize = size;
    d.text.scale.set(popScale);
    d.text.position.set(x, y);
  }

  private updateParticlesAndTexts(dt: number): void {
    // Gentle real-time elemental wand resonance motes from Aurelius's wand tip!
    if (!this.paused && !this.cutInFrozen && Math.random() < 0.24) {
      const el = ELEMENTS[this.save.player.activeElements[0]];
      const tip = this.aureliusRig.getWandTipWorldPosition();
      const vx = el.id === 'aero' ? this.facing * 26 : (Math.random() - 0.5) * 18;
      const vy = el.id === 'hydro' ? 28 + Math.random() * 18 : -24 - Math.random() * 24;
      this.spawnParticle(
        tip.x + (Math.random() - 0.5) * 10,
        tip.y + (Math.random() - 0.5) * 10,
        vx,
        vy,
        2.2 + Math.random() * 1.4,
        Math.random() < 0.55 ? el.glowNum : el.coreNum,
        0.34,
      );
    }

    for (let i = this.particlePool.active.length - 1; i >= 0; i--) {
      const pt = this.particlePool.active[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particlePool.releaseAt(i);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.96;
      pt.vy *= 0.96;
    }

    for (let i = this.dmgTextPool.active.length - 1; i >= 0; i--) {
      const d = this.dmgTextPool.active[i];
      d.life -= dt;
      if (d.life <= 0) {
        d.text.visible = false;
        this.dmgTextPool.releaseAt(i);
        continue;
      }
      d.y += d.vy * dt;
      d.vy *= 0.94;
      const elapsed = 1 - d.life / d.maxLife;
      // Elastic pop-bounce settle on Crits & Elemental Reactions!
      const pop = elapsed < 0.2 ? d.popScale - (d.popScale - 1.0) * (elapsed / 0.2) : 1.0;
      d.text.scale.set(pop);
      d.text.position.set(d.x, d.y);
      d.text.alpha = Math.min(1, (d.life / d.maxLife) * 1.6);
    }
  }

  private addShake(duration: number, strength: number): void {
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeStrength = Math.max(this.shakeStrength, strength);
  }

  private renderFrame(): void {
    const viewW = this.app.screen.width;
    const viewH = this.app.screen.height;
    if (this.bgSprite) {
      const coverScale = Math.max((viewW + 220) / this.bgSprite.texture.width, (viewH + 100) / this.bgSprite.texture.height);
      this.bgSprite.scale.set(coverScale);
      this.bgSprite.position.set(-this.camX * 0.24, -this.camY * 0.14);
    }

    let sx = 0;
    let sy = 0;
    if (this.shakeTimer > 0) {
      sx = (Math.random() - 0.5) * 2 * this.shakeStrength;
      sy = (Math.random() - 0.5) * 2 * this.shakeStrength;
    }

    // Dynamic Micro-Zoom around screen center during Fusion / Parry / Stagger!
    this.worldLayer.scale.set(this.camZoom);
    const zoomOffX = (viewW * (1 - this.camZoom)) * 0.5;
    const zoomOffY = (viewH * (1 - this.camZoom)) * 0.5;
    this.worldLayer.position.set((-this.camX + sx) * this.camZoom + zoomOffX, (-this.camY + sy) * this.camZoom + zoomOffY);
    this.biomeArt.updateForegroundParallax(this.camX, this.camY);

    // Phase II Awakened & High-Tier Chant / Cataclysm Dramatic Lighting Overlay
    this.phaseOverlay.clear();
    if (this.phase2TintAlpha > 0.005) {
      this.phaseOverlay.rect(0, 0, viewW, viewH).fill({ color: 0x991b1b, alpha: this.phase2TintAlpha * (0.75 + Math.sin(this.time * 4) * 0.25) });
    }
    if (this.chantDimAlpha > 0.005) {
      this.phaseOverlay.rect(0, 0, viewW, viewH).fill({ color: 0x050210, alpha: this.chantDimAlpha });
    }

    const simDt = this.paused || this.cutInFrozen ? 0 : FIXED_DT;
    this.aureliusRig.root.position.set(this.px, this.py - 30);
    this.aureliusRig.update(simDt, {
      facing: this.facing,
      vx: this.pvx,
      vy: this.pvy,
      grounded: this.grounded,
      wallSliding: this.wallSlideDir !== 0,
      dashing: this.dashTimer > 0,
      healing: this.healHoldTimer > 0,
      healProgress: this.healHoldTimer / FOCUS_HEAL_HOLD,
      slashTimer: this.slashTimer,
      slashDuration: this.slashDuration,
      slashDir: this.slashDir,
      castTimer: this.castTimer,
      hurtTimer: this.hurtTimer,
      invulnTimer: this.invulnTimer,
      hasDiamondShield: this.stats.activeSkills.has('geo_t4_a') && this.diamondBodyCd <= 0,
      shieldAmount: this.shield,
      elementRimColor: ELEMENTS[this.save.player.activeElements[0]].glowNum,
      elementCoreColor: ELEMENTS[this.save.player.activeElements[0]].coreNum,
    });

    this.drawDynamicWorldObjects();

    this.fxGraphics.clear();
    this.spellVfx.updateAndDraw(simDt, this.time, this.projPool.active, this.bossHazards, this.shadowClones);
    for (const pt of this.particlePool.active) {
      const a = Math.max(0, pt.life / pt.maxLife);
      this.fxGraphics.circle(pt.x, pt.y, pt.size * a).fill({ color: pt.color, alpha: a });
    }
  }

  public emitHud(): void {
    const boss = this.enemies.find((e) => e.isBoss);
    this.callbacks.onHudUpdate({
      hp: Math.max(0, Math.round(this.hp)),
      maxHp: this.stats.maxHp,
      shield: Math.round(this.shield),
      aether: Math.round(this.aether),
      maxAether: this.stats.maxAether,
      combo: this.combo,
      spellACooldownRatio: this.spellAMaxCd > 0 ? this.spellACd / this.spellAMaxCd : 0,
      spellBCooldownRatio: this.spellBMaxCd > 0 ? this.spellBCd / this.spellBMaxCd : 0,
      fusionCooldownRatio: this.fusionMaxCd > 0 ? this.fusionCd / this.fusionMaxCd : 0,
      dashCooldownRatio: this.dashCooldown / (DASH_COOLDOWN * this.stats.dashCooldownMult),
      roomIndex: this.activeRoom?.index ?? 0,
      roomName: this.isSpireMode ? `Spire F${this.spireFloor}` : this.activeRoom?.name ?? 'Approach',
      isSpireMode: this.isSpireMode,
      spireFloor: this.spireFloor,
      boss: boss
        ? {
            name: boss.name,
            hp: Math.max(0, Math.round(boss.hp)),
            maxHp: boss.maxHp,
            stagger: Math.round(boss.stagger),
            maxStagger: boss.maxStagger,
            staggerBroken: boss.staggerBreakTimer > 0,
            phase: boss.phase,
            ascensionRank: boss.ascensionRank,
          }
        : null,
      enemiesRemaining: this.enemies.length,
      chant: this.chantState
        ? (() => {
            const sp = getElementSpellByTier(this.chantState.element, this.chantState.tier);
            const maxHold = this.chantState.maxTier === 4 ? 1.22 : this.chantState.maxTier === 3 ? 0.78 : 0.36;
            return {
              slot: this.chantState.slot,
              element: this.chantState.element,
              tier: this.chantState.tier,
              maxTier: this.chantState.maxTier,
              spellName: sp.name,
              cost: sp.cost,
              progress: Math.max(0, Math.min(1, this.chantState.holdTime / Math.max(0.1, maxHold))),
            };
          })()
        : null,
    });
  }
}
