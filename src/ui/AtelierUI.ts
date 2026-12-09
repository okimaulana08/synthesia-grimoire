import { pwaManager } from '../core/pwaManager';
import {
  computePlayerStats,
  createDefaultSave,
  expRequiredForLevel,
  formatRomanRank,
  getActivePetStage,
  getBossAscensionRank,
  getUnlockedSpellTier,
  getUsedGrimoireCapacity,
  getVisualEquipment,
  mergeSave,
  persistSave,
} from '../core/saveManager';
import { BIOMES, BIOME_ORDER } from '../data/biomes';
import { ELEMENT_ORDER, ELEMENTS, SPELL_TIER_AP_COSTS } from '../data/elements';
import { EQUIPMENT_CATALOG, RARITY_LABELS, getEquipmentById } from '../data/equipment';
import { FUSIONS, findFusion } from '../data/fusions';
import { PETS, PET_EVOLVE_COST, PET_ORDER } from '../data/pets';
import { SKILL_TREES, getSkillById } from '../data/skills';
import {
  BANNER_ORDER,
  GACHA_BANNERS,
  GachaBannerId,
  GachaPullResult,
  SINGLE_PULL_COST,
  TEN_PULL_COST,
  performGachaPulls,
} from '../game/GachaSystem';
import type { GameEngine, HudSnapshot, StageClearSummary } from '../game/GameEngine';
import type {
  ElementId,
  EquipmentSlot,
  FusionDefinition,
  Rarity,
  SkillCategory,
} from '../types';

export type PanelId = 'elements' | 'skills' | 'equipment' | 'pets' | 'gacha' | 'biomes' | 'save' | 'install';

const SKILL_CAT_CELL: Record<SkillCategory, { col: number; row: number }> = {
  Attack: { col: 0, row: 0 },
  Shield: { col: 1, row: 0 },
  Heal: { col: 2, row: 0 },
  Mobility: { col: 0, row: 1 },
  Summon: { col: 1, row: 1 },
  Debuff: { col: 2, row: 1 },
  'Crowd Control': { col: 2, row: 1 },
  Buff: { col: 0, row: 0 },
};

const EQUIP_SLOT_CELL: Record<EquipmentSlot, { col: number; row: number }> = {
  wand: { col: 0, row: 0 },
  robe: { col: 1, row: 0 },
  ring: { col: 0, row: 1 },
  necklace: { col: 1, row: 1 },
};

function elementIconHtml(el: ElementId, size = 34): string {
  const { col, row } = ELEMENTS[el].iconCell;
  const posX = col === 0 ? '0%' : col === 1 ? '50%' : '100%';
  const posY = row === 0 ? '0%' : '100%';
  return `<span class="sprite-icon" style="display:inline-block;width:${size}px;height:${size}px;border-radius:50%;border:2px solid #26183d;background-image:url('./assets/ui/element_medallions.webp');background-size:300% 200%;background-position:${posX} ${posY};flex-shrink:0;background-color:#fbf6eb;"></span>`;
}

function skillCategoryIconHtml(cat: SkillCategory, size = 32): string {
  const { col, row } = SKILL_CAT_CELL[cat];
  const posX = col === 0 ? '0%' : col === 1 ? '50%' : '100%';
  const posY = row === 0 ? '0%' : '100%';
  return `<span class="sprite-icon" style="display:inline-block;width:${size}px;height:${size}px;border-radius:8px;border:1.8px solid #26183d;background-image:url('./assets/ui/skill_categories.webp');background-size:300% 200%;background-position:${posX} ${posY};flex-shrink:0;background-color:#fbf6eb;"></span>`;
}

const EXCLUSIVE_RELIC_IDS = new Set([
  'wand_ur_void',
  'robe_ur_monarch',
  'ring_ur_singularity',
  'neck_ur_celestia',
  'wand_ssr_sun',
  'robe_ssr_celestial',
  'ring_ssr_ouro',
  'neck_ssr_twin',
]);

function equipSlotIconHtml(slot: EquipmentSlot, size = 36): string {
  const { col, row } = EQUIP_SLOT_CELL[slot];
  const posX = col === 0 ? '0%' : '100%';
  const posY = row === 0 ? '0%' : '100%';
  return `<span class="sprite-icon" style="display:inline-block;width:${size}px;height:${size}px;border-radius:8px;border:1.8px solid #26183d;background-image:url('./assets/ui/equipment_slots.webp');background-size:200% 200%;background-position:${posX} ${posY};flex-shrink:0;background-color:#ffffff;"></span>`;
}

function equipArtworkHtml(itemId: string, slot: EquipmentSlot, size = 46, isTarot = false): string {
  if (EXCLUSIVE_RELIC_IDS.has(itemId)) {
    if (isTarot) {
      return `<img src="./assets/relics/${itemId}.webp" alt="" />`;
    }
    return `<img class="relic-thumb-img" src="./assets/relics/${itemId}.webp" alt="" style="width:${size}px;height:${size}px;" />`;
  }
  return equipSlotIconHtml(slot, isTarot ? 58 : size);
}

function rarityStars(rarity: Rarity): string {
  const count = rarity === 'UR' ? 5 : rarity === 'SSR' ? 4 : rarity === 'SR' ? 3 : rarity === 'R' ? 2 : 1;
  return '★'.repeat(count);
}

export class AtelierUI {
  private readonly engine: GameEngine;
  private activePanel: PanelId | null = null;
  private skillTab: ElementId = 'pyro';
  private equipTab: EquipmentSlot = 'wand';
  private gachaBanner: GachaBannerId = 'abyss';
  private lastGachaResults: GachaPullResult[] = [];
  private animateGachaFlip = false;
  private cutInTimer: number | null = null;
  private toastTimer: number | null = null;
  private bossIntroTimer: number | null = null;
  private summonTimer: number | null = null;
  private hasMasterVideo = false;
  private hasSummonVideo = false;
  private lastStageClear: StageClearSummary | null = null;
  private lastMinimapKey = '';
  private paperdollRaf: number | null = null;
  private paperdollHeroImg: HTMLImageElement | null = null;
  private paperdollHeroSrc = '';
  private paperdollPetImg: HTMLImageElement | null = null;
  private paperdollPetSrc = '';

  constructor(engine: GameEngine) {
    this.engine = engine;
    this.bindStaticDom();
    void this.probeMasterCutInVideo();
    void this.probeSummonVideo();
  }

  private probeMasterCutInVideo(): void {
    const vid = document.getElementById('cutin-video') as HTMLVideoElement | null;
    if (!vid) return;
    vid.addEventListener('loadeddata', () => {
      this.hasMasterVideo = true;
    });
    vid.addEventListener('error', () => {
      this.hasMasterVideo = false;
    });
    vid.src = './assets/video/aurelius_fusion_cutin.mp4';
    vid.load();
  }

  private probeSummonVideo(): void {
    const vid = document.getElementById('gacha-summon-video') as HTMLVideoElement | null;
    if (!vid) return;
    vid.addEventListener('loadeddata', () => {
      this.hasSummonVideo = true;
    });
    vid.addEventListener('error', () => {
      this.hasSummonVideo = false;
    });
    vid.src = './assets/video/astral_summon.mp4';
    vid.load();
  }

  private bindStaticDom(): void {
    // Hero Portraits
    const titleImg = document.getElementById('title-aurelius-art') as HTMLImageElement | null;
    if (titleImg) titleImg.src = './assets/hero/aurelius_master.webp';
    const hudImg = document.getElementById('hud-aurelius-img') as HTMLImageElement | null;
    if (hudImg) hudImg.src = './assets/hero/aurelius_master.webp';
    const cutinImg = document.getElementById('cutin-portrait') as HTMLImageElement | null;
    if (cutinImg) cutinImg.src = './assets/hero/aurelius_cutin.webp';

    // Start Game button
    document.getElementById('btn-start-game')?.addEventListener('click', () => {
      this.engine.audio.unlock();
      document.getElementById('title-screen')?.classList.add('hidden');
      this.engine.setPaused(false);
      this.syncHeaderMetadata();
      this.showToast('Welcome, Aurelius! Slash foes to siphon Aether, then weave Magic Fusions!');
    });

    // Portrait medallion opens Atelier Equipment
    document.getElementById('hud-portrait-btn')?.addEventListener('click', () => this.openPanel('equipment'));

    // Mobile Landscape Collapsible Menu Drawer toggle
    const mobileMenuBtn = document.getElementById('btn-mobile-menu');
    const toolbarEl = document.getElementById('atelier-toolbar');
    const closeMobileMenu = () => {
      toolbarEl?.classList.remove('mobile-open');
      mobileMenuBtn?.setAttribute('aria-expanded', 'false');
    };
    mobileMenuBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = toolbarEl?.classList.toggle('mobile-open') ?? false;
      mobileMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('click', (e) => {
      if (!toolbarEl?.classList.contains('mobile-open')) return;
      const t = e.target as Node | null;
      if (t && !toolbarEl.contains(t) && t !== mobileMenuBtn && !mobileMenuBtn?.contains(t)) {
        closeMobileMenu();
      }
    });

    // Toolbar buttons
    document.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeMobileMenu();
        const panel = btn.dataset.panel as PanelId;
        this.openPanel(panel);
      });
    });

    // PWA Install buttons (Title Screen + HUD / Mobile Menu Drawer)
    document.querySelectorAll<HTMLButtonElement>('[data-pwa-install]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeMobileMenu();
        void this.handlePwaInstallClick();
      });
    });
    pwaManager.subscribe(() => {
      this.syncPwaButtons();
      if (this.activePanel === 'install' || this.activePanel === 'save') {
        this.renderActivePanel();
      }
    });
    this.syncPwaButtons();

    // Audio toggle (synced across desktop & mobile quick bar)
    const audioBtn = document.getElementById('btn-audio-toggle');
    const audioBtnMob = document.getElementById('btn-audio-toggle-mobile');
    const handleAudioToggle = () => {
      const on = this.engine.audio.toggle();
      const glyph = on ? '🔊' : '🔇';
      if (audioBtn) audioBtn.textContent = glyph;
      if (audioBtnMob) audioBtnMob.textContent = glyph;
      this.showToast(on ? 'Web Audio Synthesizer: ON' : 'Web Audio Synthesizer: MUTED');
    };
    audioBtn?.addEventListener('click', handleAudioToggle);
    audioBtnMob?.addEventListener('click', handleAudioToggle);

    // Boss & Wave buttons
    document.getElementById('btn-summon-boss')?.addEventListener('click', () => {
      this.engine.audio.unlock();
      if (!this.engine.isSpireMode && this.engine.save.player.currentRoom !== 3) {
        this.engine.loadRoom(3, false);
      } else {
        this.engine.spawnBiomeBoss();
      }
      this.syncHeaderMetadata();
    });
    document.getElementById('btn-respawn-wave')?.addEventListener('click', () => {
      this.engine.audio.unlock();
      this.engine.spawnArenaWave();
    });

    // Stage Clear overlay buttons
    document.getElementById('btn-clear-continue')?.addEventListener('click', () => {
      this.hideStageClear();
      if (this.lastStageClear?.isSpire) {
        void this.engine.loadBiome(this.engine.save.player.currentBiome, 0).then(() => this.syncHeaderMetadata());
      }
      this.engine.setPaused(false);
    });

    document.getElementById('btn-clear-rematch')?.addEventListener('click', () => {
      const info = this.lastStageClear;
      this.hideStageClear();
      this.engine.setPaused(false);
      if (info?.isSpire) {
        this.engine.startSpireFloor(info.spireFloor);
      } else {
        this.engine.spawnBiomeBoss();
      }
      this.syncHeaderMetadata();
    });

    document.getElementById('btn-clear-next-spire')?.addEventListener('click', () => {
      const nextFloor = (this.lastStageClear?.spireFloor ?? 1) + 1;
      this.hideStageClear();
      this.engine.setPaused(false);
      this.engine.startSpireFloor(nextFloor);
      this.syncHeaderMetadata();
    });

    // Modal close
    document.getElementById('modal-close-btn')?.addEventListener('click', () => this.closeModal());
    document.getElementById('atelier-modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.closeModal();
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') {
        const summonEl = document.getElementById('gacha-summon-overlay');
        if (summonEl && !summonEl.classList.contains('hidden')) {
          summonEl.click();
          return;
        }
        const clearEl = document.getElementById('stage-clear-overlay');
        if (clearEl && !clearEl.classList.contains('hidden')) {
          this.hideStageClear();
          this.engine.setPaused(false);
          return;
        }
        if (this.activePanel) {
          this.closeModal();
        }
      }
    });

    this.syncHeaderMetadata();
  }

  private syncPwaButtons(): void {
    const installed = pwaManager.isInstalled;
    const ready = pwaManager.canPromptNative;
    document.querySelectorAll<HTMLButtonElement>('[data-pwa-install]').forEach((btn) => {
      btn.classList.toggle('hidden', installed);
      btn.classList.toggle('pwa-ready', ready);
      btn.title = ready
        ? '1-Click Install Synthesia Grimoire App (PWA)'
        : 'Install Synthesia Grimoire as an App (PWA)';
    });
  }

  private async handlePwaInstallClick(): Promise<void> {
    this.engine.audio.unlock();
    const outcome = await pwaManager.triggerInstall();
    if (outcome === 'accepted') {
      this.showToast('✦ Synthesia Grimoire sedang di-install ke perangkatmu!');
    } else if (outcome === 'dismissed') {
      this.showToast('Install dibatalkan. Klik tombol Install kapan saja untuk mencoba lagi.');
    } else if (outcome === 'already-installed') {
      this.showToast('✓ Synthesia Grimoire sudah berjalan sebagai Aplikasi (PWA)!');
    } else {
      this.openPanel('install');
    }
  }

  public showToast(msg: string): void {
    const container = document.getElementById('toast-container');
    if (!container) return;
    // Anti-stacking sleek single toast: cleanly replaces previous notice
    container.innerHTML = '';
    const div = document.createElement('div');
    div.className = 'toast-item';
    div.textContent = msg;
    container.appendChild(div);
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      div.remove();
    }, 2600);
  }

  public showBossIntro(name: string, subtitle: string): void {
    const banner = document.getElementById('boss-intro-banner');
    const nameEl = document.getElementById('boss-intro-name');
    const subEl = document.getElementById('boss-intro-subtitle');
    if (!banner) return;
    if (nameEl) nameEl.textContent = name.toUpperCase();
    if (subEl) subEl.textContent = subtitle.toUpperCase();
    banner.classList.remove('hidden');
    if (this.bossIntroTimer) window.clearTimeout(this.bossIntroTimer);
    this.bossIntroTimer = window.setTimeout(() => {
      banner.classList.add('hidden');
    }, 1900);
  }

  public showStageClear(summary: StageClearSummary): void {
    this.lastStageClear = summary;
    const overlay = document.getElementById('stage-clear-overlay');
    if (!overlay) return;

    this.engine.setPaused(true);
    const kicker = document.getElementById('clear-kicker');
    const bossEl = document.getElementById('clear-boss-name');
    const biomeEl = document.getElementById('clear-biome-name');
    const sealEl = document.getElementById('clear-rank-seal');
    const timeEl = document.getElementById('clear-time');
    const comboEl = document.getElementById('clear-combo');
    const parryEl = document.getElementById('clear-parries');
    const dmgEl = document.getElementById('clear-damage');
    const rewEl = document.getElementById('clear-rewards-row');
    const nextSpireBtn = document.getElementById('btn-clear-next-spire');

    if (kicker) {
      kicker.textContent = summary.isSpire
        ? `ASTRAL SPIRE · FLOOR ${summary.spireFloor} CONQUERED`
        : `SANCTUM PURIFIED · BOSS RANK ★ ${formatRomanRank(summary.bossAscensionRank)} CLEARED`;
    }
    if (bossEl) bossEl.textContent = summary.bossName;
    if (biomeEl) {
      biomeEl.textContent = summary.isSpire
        ? `${summary.biomeName} · Endless Spire`
        : `${summary.biomeName} · Next Rematch Escalates to ★ ${formatRomanRank(summary.nextBossAscensionRank)}!`;
    }
    if (sealEl) {
      sealEl.textContent = summary.rank;
      sealEl.className = `rank-wax-seal rank-${summary.rank}`;
    }

    const mins = Math.floor(summary.timeSec / 60);
    const secs = Math.floor(summary.timeSec % 60);
    if (timeEl) timeEl.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
    if (comboEl) comboEl.textContent = `${summary.maxCombo}×`;
    if (parryEl) parryEl.textContent = `${summary.parries}`;
    if (dmgEl) dmgEl.textContent = summary.totalDamage.toLocaleString();
    if (rewEl) {
      rewEl.innerHTML = `
        <span class="badge badge-dark">✦ +${summary.shardsEarned.toLocaleString()} Starlight Shards</span>
        <span class="badge">❖ +${summary.dewEarned} Soul Dew</span>
        ${summary.bonusApEarned > 0 ? `<span class="badge badge-red">★ +${summary.bonusApEarned} BONUS AP!</span>` : ''}
        <span class="badge badge-red">RANK ${summary.rank}</span>
        ${!summary.isSpire ? `<span class="badge badge-dark">NEXT BOSS: ★ ${formatRomanRank(summary.nextBossAscensionRank)}</span>` : ''}
      `;
    }
    if (nextSpireBtn) {
      if (summary.isSpire) {
        nextSpireBtn.classList.remove('hidden');
        nextSpireBtn.textContent = `✦ Ascend to Floor ${summary.spireFloor + 1}`;
      } else {
        nextSpireBtn.classList.add('hidden');
      }
    }

    overlay.classList.remove('hidden');
    this.syncHeaderMetadata();
  }

  public hideStageClear(): void {
    document.getElementById('stage-clear-overlay')?.classList.add('hidden');
  }

  private syncMinimap(): void {
    const el = document.getElementById('room-minimap');
    if (!el) return;
    const p = this.engine.save.player;
    const rooms = this.engine.getCurrentRooms();

    if (this.engine.isSpireMode) {
      const key = `spire:${this.engine.spireFloor}`;
      if (key === this.lastMinimapKey) return;
      this.lastMinimapKey = key;
      el.innerHTML = `
        <div class="spire-banner-pill">
          <span>✦ ASTRAL SPIRE · FLOOR ${this.engine.spireFloor} (BEST F${p.spireBestFloor})</span>
          <button id="btn-exit-spire" class="spire-exit-btn">Exit Spire</button>
        </div>
      `;
      document.getElementById('btn-exit-spire')?.addEventListener('click', () => {
        void this.engine.loadBiome(p.currentBiome, 0).then(() => this.syncHeaderMetadata());
      });
      return;
    }

    if (!rooms || rooms.length === 0) return;
    const openKey = p.openedChests.join(',');
    const key = `biome:${p.currentBiome}:room:${p.currentRoom}:chests:${openKey}`;
    if (key === this.lastMinimapKey) return;
    this.lastMinimapKey = key;

    const shortNames = ['1 Approach', '2 Crucible', '3 Shrine', '☠ Boss'];
    el.innerHTML = rooms
      .map((rm, idx) => {
        const active = p.currentRoom === idx;
        const isBoss = rm.kind === 'boss';
        const chestDots = rm.chests
          .map((c) => {
            const opened = p.openedChests.includes(c.id);
            return `<span class="minimap-chest ${opened ? 'opened' : ''}" title="${opened ? 'Chest Opened' : 'Hidden Astral Chest!'}"></span>`;
          })
          .join('');
        const link = idx < rooms.length - 1 ? '<span class="minimap-link"></span>' : '';
        return `<button class="minimap-node ${active ? 'active' : ''} ${isBoss ? 'boss-room' : ''}" data-goto-room="${idx}" title="${rm.name}">${shortNames[idx] ?? rm.name}${chestDots}</button>${link}`;
      })
      .join('');

    el.querySelectorAll<HTMLButtonElement>('[data-goto-room]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = Number(btn.dataset.gotoRoom);
        this.engine.audio.unlock();
        this.engine.loadRoom(target, false);
        this.syncHeaderMetadata();
      });
    });
  }

  /**
   * GDD Section 3.3: 2-Frame Manga Black/White Impact Flash + Anime Cut-In Banner
   * Plays Kling AI Master Video trimmed to 1.35s when available, with dynamic 2-element shader tint!
   */
  public triggerFusionCutIn(fusion: FusionDefinition, onComplete?: () => void): void {
    const flashEl = document.getElementById('manga-flash-overlay');
    const cutinEl = document.getElementById('anime-cutin');
    const titleEl = document.getElementById('cutin-title');
    const pairEl = document.getElementById('cutin-elements');
    const vidEl = document.getElementById('cutin-video') as HTMLVideoElement | null;
    const imgEl = document.getElementById('cutin-portrait') as HTMLImageElement | null;

    const el1 = ELEMENTS[fusion.pair[0]];
    const el2 = ELEMENTS[fusion.pair[1]];

    if (flashEl) {
      flashEl.classList.remove('hidden', 'flash-invert');
      flashEl.classList.add('flash-white');
      window.setTimeout(() => {
        flashEl.classList.remove('flash-white');
        flashEl.classList.add('flash-invert');
      }, 34); // Frame 2
      window.setTimeout(() => {
        flashEl.classList.add('hidden');
        flashEl.classList.remove('flash-invert');
      }, 72);
    }

    let finished = false;
    const finishCutIn = () => {
      if (finished) return;
      finished = true;
      if (this.cutInTimer) {
        window.clearTimeout(this.cutInTimer);
        this.cutInTimer = null;
      }
      cutinEl?.classList.add('hidden');
      vidEl?.pause();
      if (cutinEl) cutinEl.onclick = null;
      onComplete?.();
    };

    if (cutinEl) {
      cutinEl.style.setProperty('--cutin-primary', el1.coreHex);
      cutinEl.style.setProperty('--cutin-secondary', el2.coreHex);
      cutinEl.style.setProperty('--cutin-glow', el1.glowHex);
      if (titleEl) titleEl.textContent = fusion.name.toUpperCase();
      if (pairEl) pairEl.textContent = `${el1.name.toUpperCase()} × ${el2.name.toUpperCase()}`;

      if (this.hasMasterVideo && vidEl) {
        vidEl.classList.remove('hidden');
        imgEl?.classList.add('hidden');
        vidEl.currentTime = 0;
        vidEl.playbackRate = 1.72; // Packs the full 3s Kling climax into a crisp ~1.65s full-landscape anime cut-in!
        void vidEl.play().catch(() => {
          vidEl.classList.add('hidden');
          imgEl?.classList.remove('hidden');
        });
      } else {
        vidEl?.classList.add('hidden');
        imgEl?.classList.remove('hidden');
      }

      cutinEl.classList.remove('hidden');
      if (this.cutInTimer) window.clearTimeout(this.cutInTimer);
      this.cutInTimer = window.setTimeout(finishCutIn, 1650);
    } else {
      onComplete?.();
    }
  }

  public syncHeaderMetadata(): void {
    const p = this.engine.save.player;
    const lvlEl = document.getElementById('hud-level');
    if (lvlEl) lvlEl.textContent = `Lv.${p.level}`;

    const shardsEl = document.getElementById('hud-shards');
    if (shardsEl) shardsEl.textContent = p.shards.toLocaleString();

    const dewEl = document.getElementById('hud-dew');
    if (dewEl) dewEl.textContent = p.soulDew.toLocaleString();

    const apEl = document.getElementById('hud-ap');
    if (apEl) apEl.textContent = `${p.ap} AP`;

    const req = expRequiredForLevel(p.level);
    const expFill = document.getElementById('exp-fill');
    if (expFill) expFill.style.width = `${Math.min(100, (p.exp / req) * 100).toFixed(1)}%`;

    const biome = this.engine.isSpireMode
      ? BIOMES[BIOME_ORDER[(Math.max(1, this.engine.spireFloor) - 1) % BIOME_ORDER.length]]
      : BIOMES[p.currentBiome];
    const bIdx = document.getElementById('hud-biome-index');
    const bName = document.getElementById('hud-biome-name');
    if (this.engine.isSpireMode) {
      if (bIdx) bIdx.textContent = `SPIRE F${this.engine.spireFloor}`;
      if (bName) bName.textContent = biome.name;
    } else {
      if (bIdx) bIdx.textContent = biome.indexLabel;
      if (bName) bName.textContent = biome.name;
    }
    this.syncMinimap();

    // Active Elements & Fusion preview on HUD + Action Arc buttons
    const [eA, eB] = p.activeElements;
    const elA = ELEMENTS[eA];
    const elB = ELEMENTS[eB];
    const fusion = findFusion(eA, eB);

    const elWrap = document.getElementById('hud-active-elements');
    if (elWrap) {
      elWrap.innerHTML = `<span class="el-dot" style="background:${elA.coreHex}">${elA.name}</span><span class="el-dot" style="background:${elB.coreHex}">${elB.name}</span>`;
    }

    const petWrap = document.getElementById('hud-active-pet');
    if (petWrap) {
      const petDef = PETS[p.activePet.id];
      const st = getActivePetStage(this.engine.save, p.activePet.id);
      const stData = petDef.stages[st - 1];
      petWrap.innerHTML = `<img class="hud-pet-thumb" src="${stData.spriteAsset}" alt="${petDef.name}" /> <span class="pet-full-name">${petDef.name}</span> <span>S${st}</span>`;
    }

    const summonBossBtn = document.getElementById('btn-summon-boss');
    if (summonBossBtn && !this.engine.isSpireMode) {
      const bRank = getBossAscensionRank(this.engine.save, biome.boss.id);
      summonBossBtn.textContent = bRank > 1 ? `⚔ Boss ★ ${formatRomanRank(bRank)}` : '⚔ Challenge Boss';
    }

    const spAIcon = document.getElementById('lbl-spell-a-icon');
    const spALbl = document.getElementById('lbl-spell-a');
    const spBIcon = document.getElementById('lbl-spell-b-icon');
    const spBLbl = document.getElementById('lbl-spell-b');
    const tierALbl = document.getElementById('tier-spell-a');
    const tierBLbl = document.getElementById('tier-spell-b');
    const fusLbl = document.getElementById('lbl-fusion');
    const applyMedallionPos = (elNode: HTMLElement | null, cell: { col: number; row: number }) => {
      if (!elNode) return;
      const posX = cell.col === 0 ? '0%' : cell.col === 1 ? '50%' : '100%';
      const posY = cell.row === 0 ? '0%' : '100%';
      elNode.style.backgroundImage = "url('./assets/ui/element_medallions.webp')";
      elNode.style.backgroundPosition = `${posX} ${posY}`;
    };
    const maxTierA = getUnlockedSpellTier(this.engine.save, eA);
    const maxTierB = getUnlockedSpellTier(this.engine.save, eB);
    applyMedallionPos(spAIcon, elA.iconCell);
    if (spALbl) spALbl.textContent = elA.name.toUpperCase();
    if (tierALbl) tierALbl.textContent = maxTierA > 1 ? `T1–${maxTierA}` : 'T1';
    applyMedallionPos(spBIcon, elB.iconCell);
    if (spBLbl) spBLbl.textContent = elB.name.toUpperCase();
    if (tierBLbl) tierBLbl.textContent = maxTierB > 1 ? `T1–${maxTierB}` : 'T1';
    if (fusLbl) fusLbl.textContent = fusion.name.split(' ')[0].toUpperCase();

    const btnA = document.getElementById('btn-spell-a');
    const btnB = document.getElementById('btn-spell-b');
    if (btnA) btnA.style.background = `radial-gradient(circle at 35% 26%, ${elA.coreHex}, #171229 74%, #0d0a1a)`;
    if (btnB) btnB.style.background = `radial-gradient(circle at 35% 26%, ${elB.coreHex}, #171229 74%, #0d0a1a)`;
  }

  public updateHud(snap: HudSnapshot): void {
    const hpFill = document.getElementById('hp-fill');
    const shFill = document.getElementById('shield-fill');
    const hpText = document.getElementById('hp-text');
    if (hpFill) hpFill.style.width = `${Math.min(100, (snap.hp / Math.max(1, snap.maxHp)) * 100).toFixed(1)}%`;
    if (shFill) shFill.style.width = `${Math.min(100, (snap.shield / Math.max(1, snap.maxHp)) * 100).toFixed(1)}%`;
    if (hpText) hpText.textContent = snap.shield > 0 ? `${snap.hp} (+${snap.shield}) / ${snap.maxHp}` : `${snap.hp} / ${snap.maxHp}`;

    const aetFill = document.getElementById('aether-fill');
    const aetText = document.getElementById('aether-text');
    if (aetFill) aetFill.style.width = `${Math.min(100, (snap.aether / Math.max(1, snap.maxAether)) * 100).toFixed(1)}%`;
    if (aetText) aetText.textContent = `${snap.aether} / ${snap.maxAether}`;

    const setMask = (id: string, ratio: number) => {
      const m = document.getElementById(id);
      if (m) m.style.transform = `scaleY(${Math.max(0, Math.min(1, ratio)).toFixed(3)})`;
    };
    setMask('cd-spell-a', snap.spellACooldownRatio);
    setMask('cd-spell-b', snap.spellBCooldownRatio);
    setMask('cd-fusion', snap.fusionCooldownRatio);
    setMask('cd-dash', snap.dashCooldownRatio);

    // Live Hold-to-Chant Gauge & Action Button Highlight
    const chantHud = document.getElementById('chant-hud');
    const btnA = document.getElementById('btn-spell-a');
    const btnB = document.getElementById('btn-spell-b');
    if (snap.chant && chantHud) {
      const ch = snap.chant;
      const el = ELEMENTS[ch.element];
      const roman = ['I', 'II', 'III', 'IV'][ch.tier - 1] ?? 'I';
      chantHud.classList.remove('hidden');
      chantHud.classList.toggle('tier-max', ch.tier === 4);
      chantHud.style.setProperty('--chant-color', el.coreHex);
      chantHud.style.setProperty('--chant-glow', el.glowHex);

      const badge = document.getElementById('chant-element-badge');
      const nameEl = document.getElementById('chant-spell-name');
      const costEl = document.getElementById('chant-cost');
      const fillEl = document.getElementById('chant-fill');
      if (badge) badge.textContent = `${el.name.toUpperCase()} · TIER ${roman}`;
      if (nameEl) nameEl.textContent = ch.spellName.toUpperCase();
      if (costEl) costEl.textContent = `${ch.cost} AET`;
      if (fillEl) fillEl.style.width = `${Math.round(ch.progress * 100)}%`;

      chantHud.querySelectorAll<HTMLElement>('[data-pip]').forEach((pip) => {
        const pTier = Number(pip.dataset.pip);
        pip.classList.toggle('unlocked', pTier <= ch.maxTier);
        pip.classList.toggle('reached', pTier <= ch.tier);
        pip.classList.toggle('current', pTier === ch.tier);
      });

      btnA?.classList.toggle('chanting-active', ch.slot === 'A');
      btnB?.classList.toggle('chanting-active', ch.slot === 'B');
    } else {
      chantHud?.classList.add('hidden');
      btnA?.classList.remove('chanting-active');
      btnB?.classList.remove('chanting-active');
    }

    const comboEl = document.getElementById('combo-counter');
    const comboNum = document.getElementById('combo-num');
    if (comboEl && comboNum) {
      if (snap.combo >= 2) {
        comboEl.classList.remove('hidden');
        comboNum.textContent = `${snap.combo}`;
      } else {
        comboEl.classList.add('hidden');
      }
    }

    const waveStatus = document.getElementById('hud-wave-status');
    if (waveStatus) {
      waveStatus.textContent = snap.isSpireMode
        ? `FLOOR ${snap.spireFloor}`
        : snap.boss
          ? 'BOSS'
          : snap.roomIndex === 2
            ? 'SHRINE'
            : `${snap.enemiesRemaining} FOES`;
    }

    const respawnBtn = document.getElementById('btn-respawn-wave');
    if (respawnBtn) {
      respawnBtn.classList.toggle('hidden', snap.isSpireMode || !!snap.boss || snap.roomIndex === 2);
    }

    this.syncMinimap();

    const bossHud = document.getElementById('boss-hud');
    const summonBtn = document.getElementById('btn-summon-boss');
    if (bossHud) {
      if (snap.boss) {
        bossHud.classList.remove('hidden');
        summonBtn?.classList.add('hidden');
        const bName = document.getElementById('boss-name');
        const bPhase = document.getElementById('boss-phase-tag');
        const bHpFill = document.getElementById('boss-hp-fill');
        const bHpText = document.getElementById('boss-hp-text');
        const bStagFill = document.getElementById('boss-stagger-fill');
        const bStagState = document.getElementById('boss-stagger-state');
        if (bName) bName.textContent = snap.boss.name;
        if (bPhase) {
          const rTag = snap.boss.ascensionRank > 1 ? `★ ${formatRomanRank(snap.boss.ascensionRank)} · ` : '';
          bPhase.textContent = snap.boss.phase === 2 ? `${rTag}PHASE II · AWAKENED` : `${rTag}PHASE I`;
        }
        if (bHpFill) bHpFill.style.width = `${Math.max(0, (snap.boss.hp / snap.boss.maxHp) * 100).toFixed(1)}%`;
        if (bHpText) bHpText.textContent = `${snap.boss.hp} / ${snap.boss.maxHp}`;
        const stagPct = snap.boss.staggerBroken
          ? 100
          : Math.round((snap.boss.stagger / Math.max(1, snap.boss.maxStagger)) * 100);
        if (bStagFill) bStagFill.style.width = `${stagPct}%`;
        if (bStagState) bStagState.textContent = snap.boss.staggerBroken ? 'BREAK! +35% DMG' : `${stagPct}%`;
      } else {
        bossHud.classList.add('hidden');
        summonBtn?.classList.remove('hidden');
      }
    }
  }

  public openPanel(panel: PanelId): void {
    this.activePanel = panel;
    this.engine.setPaused(true);
    document.getElementById('atelier-modal-backdrop')?.classList.remove('hidden');
    this.renderActivePanel();
  }

  public closeModal(): void {
    this.stopPaperdollLoop();
    this.activePanel = null;
    document.getElementById('atelier-modal-backdrop')?.classList.add('hidden');
    const titleHidden = document.getElementById('title-screen')?.classList.contains('hidden');
    if (titleHidden) {
      this.engine.setPaused(false);
    }
  }

  private renderActivePanel(): void {
    this.stopPaperdollLoop();
    if (!this.activePanel) return;
    const kicker = document.getElementById('modal-kicker')!;
    const title = document.getElementById('modal-title')!;
    const extra = document.getElementById('modal-header-extra')!;
    const body = document.getElementById('modal-body')!;
    extra.innerHTML = '';

    if (this.activePanel === 'elements') {
      kicker.textContent = 'ELEMENTAL SYNTHESIS & 15 FUSIONS';
      title.textContent = 'Elemental Matrix';
      this.renderElementsPanel(body);
    } else if (this.activePanel === 'skills') {
      kicker.textContent = '24 EVOLVING ATTACK SPELLS · 48 ARCANE ARTS';
      title.textContent = 'Astral Grimoire';
      this.renderSkillsPanel(body, extra);
    } else if (this.activePanel === 'equipment') {
      kicker.textContent = 'REAL-TIME PAPERDOLL & GLAMOUR TRANSMOG';
      title.textContent = 'Aurelius Atelier';
      this.renderEquipmentPanel(body);
    } else if (this.activePanel === 'pets') {
      kicker.textContent = '6 ARCANE FAMILIARS · 3 EVOLUTION STAGES';
      title.textContent = 'Arcane Familiars';
      this.renderPetsPanel(body);
    } else if (this.activePanel === 'gacha') {
      kicker.textContent = 'ASTRAL RELIQUARY · EQUIPMENT GACHA';
      title.textContent = 'Starlight Summon';
      this.renderGachaPanel(body);
    } else if (this.activePanel === 'biomes') {
      kicker.textContent = '5 BIOMES & MULTI-PHASE BOSS ENCOUNTERS';
      title.textContent = 'Astral Atlas';
      this.renderBiomesPanel(body);
    } else if (this.activePanel === 'save') {
      kicker.textContent = 'PERSISTENCE, APP INSTALL & JSON BLUEPRINT';
      title.textContent = 'Grimoire Archive';
      this.renderSavePanel(body);
    } else if (this.activePanel === 'install') {
      kicker.textContent = 'PROGRESSIVE WEB APP · FULLSCREEN LANDSCAPE';
      title.textContent = 'Install Synthesia Grimoire';
      this.renderInstallPanel(body);
    }
  }

  // ==================== 1. ELEMENTS & 15 FUSION MATRIX ====================
  private renderElementsPanel(body: HTMLElement): void {
    const [eA, eB] = this.engine.save.player.activeElements;
    const activeFusion = findFusion(eA, eB);

    body.innerHTML = `
      <div class="parchment-card selected" style="margin-bottom:14px;">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          ${elementIconHtml(eA, 46)}
          <span style="font-family:Cinzel,serif;font-weight:900;font-size:1.2rem;">×</span>
          ${elementIconHtml(eB, 46)}
          <div style="flex:1;min-width:200px;">
            <span class="badge badge-red">ACTIVE MAGIC FUSION</span>
            <h3 style="font-size:1.1rem;margin-top:3px;">${activeFusion.name} (${ELEMENTS[eA].name} + ${ELEMENTS[eB].name})</h3>
            <p>${activeFusion.description} · <b>${activeFusion.cost} Aether</b> · <b>${activeFusion.cooldown}s CD</b></p>
          </div>
        </div>
      </div>

      <h3 style="font-family:Cinzel,serif;margin-bottom:8px;">Select Slot A (Q · Hold Tier I–IV) &amp; Slot B (E · Hold Tier I–IV)</h3>
      <div class="grid-3" style="margin-bottom:16px;">
        ${ELEMENT_ORDER.map((id) => {
          const el = ELEMENTS[id];
          const isA = eA === id;
          const isB = eB === id;
          const unlockedTier = getUnlockedSpellTier(this.engine.save, id);
          const roman = ['I', 'II', 'III', 'IV'];
          const ladderHtml = el.spells
            .map((sp) => {
              const ok = sp.tier <= unlockedTier;
              return `<span class="el-tier-chip ${ok ? 'unlocked' : ''}"><b>${roman[sp.tier - 1]}</b> ${sp.name}</span>`;
            })
            .join('');
          return `
            <div class="parchment-card ${isA || isB ? 'selected' : ''}">
              <div style="display:flex;align-items:center;gap:10px;">
                ${elementIconHtml(id, 42)}
                <div>
                  <h3>${el.name} <span class="badge badge-dark" style="font-size:0.58rem;vertical-align:middle;">TIER ${roman[unlockedTier - 1]}</span></h3>
                  <span class="badge" style="background:${el.coreHex};color:#fff;">${el.statusName}</span>
                </div>
              </div>
              <div class="el-tier-ladder">${ladderHtml}</div>
              <p style="font-size:0.72rem;"><i>${el.statusDescription}</i></p>
              <div class="card-actions">
                <button class="btn-primary" data-set-slot="0" data-el="${id}" ${isA ? 'disabled' : ''}>${isA ? '✓ Slot A (Q)' : 'Set Slot A'}</button>
                <button class="btn-secondary" data-set-slot="1" data-el="${id}" ${isB ? 'disabled' : ''}>${isB ? '✓ Slot B (E)' : 'Set Slot B'}</button>
              </div>
            </div>`;
        }).join('')}
      </div>

      <h3 style="font-family:Cinzel,serif;margin-bottom:8px;">Complete 15 Magic Fusion Compendium (Click to Equip Pair)</h3>
      <div class="grid-3">
        ${FUSIONS.map((f) => {
          const active = activeFusion.id === f.id;
          return `
            <div class="parchment-card ${active ? 'selected' : ''}" data-equip-fusion="${f.pair[0]},${f.pair[1]}" style="cursor:pointer;">
              <div style="display:flex;align-items:center;gap:6px;">
                ${elementIconHtml(f.pair[0], 26)}
                ${elementIconHtml(f.pair[1], 26)}
                <h3>${f.name}</h3>
              </div>
              <p>${f.description}</p>
              <div style="font-size:0.7rem;font-weight:700;color:#4c3b68;">Cost: ${f.cost} AET · CD: ${f.cooldown}s</div>
            </div>`;
        }).join('')}
      </div>
    `;

    body.querySelectorAll<HTMLButtonElement>('[data-set-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = Number(btn.dataset.setSlot) as 0 | 1;
        const chosen = btn.dataset.el as ElementId;
        const other = slot === 0 ? 1 : 0;
        if (this.engine.save.player.activeElements[other] === chosen) {
          // Swap cleanly so two distinct elements are always synthesized
          this.engine.save.player.activeElements[other] = this.engine.save.player.activeElements[slot];
        }
        this.engine.save.player.activeElements[slot] = chosen;
        this.engine.refreshPlayerBuild();
        this.syncHeaderMetadata();
        void persistSave(this.engine.save);
        this.renderActivePanel();
      });
    });

    body.querySelectorAll<HTMLElement>('[data-equip-fusion]').forEach((card) => {
      card.addEventListener('click', () => {
        const [a, b] = card.dataset.equipFusion!.split(',') as [ElementId, ElementId];
        this.engine.save.player.activeElements = [a, b];
        this.engine.refreshPlayerBuild();
        this.syncHeaderMetadata();
        void persistSave(this.engine.save);
        this.showToast(`Synthesized ${findFusion(a, b).name}!`);
        this.renderActivePanel();
      });
    });
  }

  // ==================== 2. CUSTOM SKILL TREE (6 TREES, 48 SKILLS) ====================
  private renderSkillsPanel(body: HTMLElement, extra: HTMLElement): void {
    const p = this.engine.save.player;
    const stats = computePlayerStats(this.engine.save);
    const usedCap = getUsedGrimoireCapacity(this.engine.save);

    extra.innerHTML = `
      <span class="badge badge-dark">AP: ${p.ap}</span>
      <span class="badge">Capacity: ${usedCap} / ${p.maxCap}</span>
      <span class="badge badge-red">Circle Tier ${['I', 'II', 'III', 'IV'][stats.magicCircleTier - 1]}</span>
      <button id="btn-reset-skills" class="btn-secondary">↻ Free Reset</button>
    `;

    document.getElementById('btn-reset-skills')?.addEventListener('click', () => {
      let refunded = 0;
      for (const id of p.unlockedSkills) {
        const sk = getSkillById(id);
        if (sk) refunded += sk.apCost;
      }
      for (const elId of ELEMENT_ORDER) {
        const curT = getUnlockedSpellTier(this.engine.save, elId);
        for (let t = 2; t <= curT; t++) {
          refunded += SPELL_TIER_AP_COSTS[t as 2 | 3 | 4];
        }
        p.unlockedSpellTiers[elId] = 1;
      }
      p.ap += refunded;
      p.unlockedSkills = [];
      p.equippedSkills = [];
      this.engine.refreshPlayerBuild();
      this.syncHeaderMetadata();
      void persistSave(this.engine.save);
      this.showToast(`Grimoire reset for free! Refunded ${refunded} AP (All Spells → Tier I).`);
      this.renderActivePanel();
    });

    const nodes = SKILL_TREES[this.skillTab];
    const activeEl = ELEMENTS[this.skillTab];
    const unlockedTier = getUnlockedSpellTier(this.engine.save, this.skillTab);
    const romanLabels = ['I', 'II', 'III', 'IV'];

    body.innerHTML = `
      <div class="loadout-bar">
        ${p.loadouts
          .map((lo, idx) => {
            const petName = PETS[lo.activePetId]?.name ?? lo.activePetId;
            return `
              <div class="loadout-slot">
                <div class="loadout-slot-head">
                  ${elementIconHtml(lo.activeElements[0], 20)}
                  ${elementIconHtml(lo.activeElements[1], 20)}
                  <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${lo.name}</span>
                </div>
                <div style="font-size:0.64rem;color:#4c3b68;">
                  ${lo.equippedSkills.length} Skills · Pet: <b>${petName}</b>
                </div>
                <div class="loadout-slot-actions">
                  <button class="btn-primary" data-load-preset="${idx}">✦ Load</button>
                  <button class="btn-secondary" data-save-preset="${idx}">Save Current</button>
                </div>
              </div>`;
          })
          .join('')}
      </div>

      <div class="tab-strip">
        ${ELEMENT_ORDER.map((el) => {
          const elTier = getUnlockedSpellTier(this.engine.save, el);
          return `
            <button class="tab-btn ${el === this.skillTab ? 'active' : ''}" data-skill-tab="${el}">
              ${elementIconHtml(el, 22)} ${ELEMENTS[el].name} <span class="tab-tier-tag">T${elTier}</span>
            </button>`;
        }).join('')}
      </div>

      <div class="grimoire-section-head">
        <div>
          <span class="badge badge-red">ATTACK MAGIC EVOLUTION · HOLD Q / E TO CHANT</span>
          <h3>${activeEl.name} Spell Tiers (I → IV)</h3>
        </div>
        <span class="grimoire-section-hint">Tap = Tier I · Hold longer to channel Tier II → III → IV! (0 Capacity Cost)</span>
      </div>

      <div class="spell-evolution-grid" style="--el-accent:${activeEl.coreHex};--el-glow:${activeEl.glowHex};">
        ${activeEl.spells
          .map((sp) => {
            const isUnlocked = sp.tier <= unlockedTier;
            const isNext = sp.tier === unlockedTier + 1;
            const apCost = SPELL_TIER_AP_COSTS[sp.tier];
            const canBuy = isNext && p.ap >= apCost;
            const circleAsset = `./assets/vfx/vfx_circle_t${sp.tier}.webp`;
            return `
              <div class="spell-tier-card ${isUnlocked ? 'unlocked' : isNext ? 'next-tier' : 'locked'} ${sp.tier === 4 ? 'tier-four' : ''}">
                <div class="spell-tier-top">
                  <div class="spell-circle-preview">
                    <img src="${circleAsset}" alt="Tier ${romanLabels[sp.tier - 1]} Circle" />
                  </div>
                  <div style="flex:1;min-width:0;">
                    <span class="badge ${sp.tier === 4 ? 'badge-red' : 'badge-dark'}">TIER ${romanLabels[sp.tier - 1]}</span>
                    <h4>${sp.name}</h4>
                    <div class="spell-tier-meta">${sp.cost} AET · ${Math.round(sp.multiplier * 100)}% ATK</div>
                  </div>
                </div>
                <p class="spell-tier-desc">${sp.description}</p>
                <div class="card-actions">
                  ${
                    sp.tier === 1
                      ? `<span class="tier-status-pill innate">✓ Innate · Quick Tap</span>`
                      : isUnlocked
                        ? `<span class="tier-status-pill learned">✓ Learned · Hold Q/E</span>`
                        : isNext
                          ? `<button class="btn-wax" data-evolve-spell="${activeEl.id}:${sp.tier}" ${canBuy ? '' : 'disabled'}>✦ Evolve Tier ${romanLabels[sp.tier - 1]} (${apCost} AP)</button>`
                          : `<span class="tier-status-pill locked">🔒 Requires Tier ${romanLabels[sp.tier - 2]}</span>`
                  }
                </div>
              </div>`;
          })
          .join('')}
      </div>

      <div class="grimoire-section-head" style="margin-top:16px;">
        <div>
          <span class="badge badge-dark">ARCANE ARTS &amp; PASSIVE MASTERY</span>
          <h3>Buff · Debuff · Summon · Shield · Heal · Mobility · Keystones</h3>
        </div>
        <span class="grimoire-section-hint">Uses Grimoire Capacity (${usedCap} / ${p.maxCap})</span>
      </div>

      <div class="grid-2">
        ${nodes.map((node) => {
          const unlocked = p.unlockedSkills.includes(node.id);
          const equipped = p.equippedSkills.includes(node.id);
          const canUnlock = !unlocked && p.ap >= node.apCost;
          const canEquip = unlocked && !equipped && usedCap + node.capCost <= p.maxCap;
          return `
            <div class="parchment-card ${equipped ? 'selected' : ''}">
              <div style="display:flex;align-items:center;gap:10px;">
                ${skillCategoryIconHtml(node.category, 36)}
                <div style="flex:1;">
                  <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:2px;">
                    <span class="badge badge-dark">TIER ${node.tier}</span>
                    <span class="badge">${node.category}</span>
                    ${node.isKeystone ? '<span class="badge badge-red">KEYSTONE</span>' : ''}
                    ${node.unlocksTier4Circle ? '<span class="badge badge-red">TIER IV ASTROLABE</span>' : ''}
                  </div>
                  <h3>${node.name}</h3>
                </div>
              </div>
              <p>${node.description}</p>
              <div class="card-actions">
                ${
                  !unlocked
                    ? `<button class="btn-wax" data-unlock-skill="${node.id}" ${canUnlock ? '' : 'disabled'}>Unlock (${node.apCost} AP)</button>`
                    : equipped
                      ? `<button class="btn-secondary" data-toggle-skill="${node.id}">✓ Equipped (${node.capCost} Cap) · Unequip</button>`
                      : `<button class="btn-primary" data-toggle-skill="${node.id}" ${canEquip ? '' : 'disabled'}>Equip (${node.capCost} Cap)</button>`
                }
              </div>
            </div>`;
        }).join('')}
      </div>
    `;

    body.querySelectorAll<HTMLButtonElement>('[data-load-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.loadPreset);
        const lo = p.loadouts[idx];
        if (!lo) return;
        p.activeElements = [...lo.activeElements] as [ElementId, ElementId];
        p.activePet = { id: lo.activePetId, stage: getActivePetStage(this.engine.save, lo.activePetId) };
        const nextSkills: string[] = [];
        let capSum = 0;
        for (const sid of lo.equippedSkills) {
          if (!p.unlockedSkills.includes(sid)) continue;
          const sk = getSkillById(sid);
          if (sk && capSum + sk.capCost <= p.maxCap) {
            nextSkills.push(sid);
            capSum += sk.capCost;
          }
        }
        p.equippedSkills = nextSkills;
        this.engine.refreshPlayerBuild();
        this.syncHeaderMetadata();
        void persistSave(this.engine.save);
        this.showToast(`Loaded Build: ${lo.name}!`);
        this.renderActivePanel();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-save-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.savePreset);
        const lo = p.loadouts[idx];
        if (!lo) return;
        const [eA, eB] = p.activeElements;
        const roman = ['I', 'II', 'III'][idx] ?? `${idx + 1}`;
        lo.name = `${roman} · ${ELEMENTS[eA].name} × ${ELEMENTS[eB].name}`;
        lo.activeElements = [eA, eB];
        lo.equippedSkills = [...p.equippedSkills];
        lo.activePetId = p.activePet.id;
        void persistSave(this.engine.save);
        this.showToast(`Saved current build to Slot ${roman}!`);
        this.renderActivePanel();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-skill-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.skillTab = btn.dataset.skillTab as ElementId;
        this.renderActivePanel();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-evolve-spell]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [elId, tierStr] = btn.dataset.evolveSpell!.split(':') as [ElementId, string];
        const nextTier = Number(tierStr) as 2 | 3 | 4;
        const curTier = getUnlockedSpellTier(this.engine.save, elId);
        const cost = SPELL_TIER_AP_COSTS[nextTier];
        if (nextTier !== curTier + 1 || p.ap < cost) return;
        p.ap -= cost;
        p.unlockedSpellTiers[elId] = nextTier;
        const learned = ELEMENTS[elId].spells[nextTier - 1];
        this.engine.audio.playChantTier(nextTier);
        this.engine.refreshPlayerBuild();
        this.syncHeaderMetadata();
        void persistSave(this.engine.save);
        this.showToast(`✦ Learned ${ELEMENTS[elId].name} Tier ${['I', 'II', 'III', 'IV'][nextTier - 1]}: ${learned.name}! Hold Q/E to unleash!`);
        this.renderActivePanel();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-unlock-skill]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sk = getSkillById(btn.dataset.unlockSkill!);
        if (!sk || p.ap < sk.apCost || p.unlockedSkills.includes(sk.id)) return;
        p.ap -= sk.apCost;
        p.unlockedSkills.push(sk.id);
        if (getUsedGrimoireCapacity(this.engine.save) + sk.capCost <= p.maxCap) {
          p.equippedSkills.push(sk.id);
        }
        this.engine.refreshPlayerBuild();
        this.syncHeaderMetadata();
        void persistSave(this.engine.save);
        this.showToast(`Unlocked ${sk.name}!`);
        this.renderActivePanel();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-toggle-skill]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.toggleSkill!;
        const sk = getSkillById(id);
        if (!sk) return;
        const idx = p.equippedSkills.indexOf(id);
        if (idx >= 0) {
          p.equippedSkills.splice(idx, 1);
        } else if (getUsedGrimoireCapacity(this.engine.save) + sk.capCost <= p.maxCap) {
          p.equippedSkills.push(id);
        }
        this.engine.refreshPlayerBuild();
        this.syncHeaderMetadata();
        void persistSave(this.engine.save);
        this.renderActivePanel();
      });
    });
  }

  // ==================== 3. EQUIPMENT PAPERDOLL & GLAMOUR TRANSMOG ====================
  private stopPaperdollLoop(): void {
    if (this.paperdollRaf !== null) {
      cancelAnimationFrame(this.paperdollRaf);
      this.paperdollRaf = null;
    }
  }

  private startPaperdollLoop(canvas: HTMLCanvasElement): void {
    this.stopPaperdollLoop();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = 176;
    const H = 176;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
    const robeDef = getVisualEquipment(this.engine.save, 'robe');
    const wandDef = getVisualEquipment(this.engine.save, 'wand');
    const useMonarch =
      Boolean(robeDef.visual.hasGalaxyLining) ||
      Boolean(robeDef.visual.hasCosmicAura) ||
      robeDef.rarity === 'UR' ||
      robeDef.rarity === 'SSR' ||
      wandDef.visual.wandCrownStyle === 'void';
    const heroSrc = useMonarch
      ? './assets/hero/sprites/monarch_idle.webp'
      : './assets/hero/sprites/base_idle.webp';

    if (this.paperdollHeroSrc !== heroSrc) {
      this.paperdollHeroSrc = heroSrc;
      const himg = new Image();
      himg.src = heroSrc;
      this.paperdollHeroImg = himg;
    }

    const petDef = PETS[this.engine.save.player.activePet.id];
    const petSt = getActivePetStage(this.engine.save, this.engine.save.player.activePet.id);
    const petSrc = petDef.stages[petSt - 1].spriteAsset;
    if (this.paperdollPetSrc !== petSrc) {
      this.paperdollPetSrc = petSrc;
      const img = new Image();
      img.src = petSrc;
      this.paperdollPetImg = img;
    }

    const startMs = performance.now();
    const draw = (nowMs: number) => {
      if (!canvas.isConnected) {
        this.paperdollRaf = null;
        return;
      }
      const t = (nowMs - startMs) / 1000;
      const wand = getVisualEquipment(this.engine.save, 'wand').visual;
      const robe = getVisualEquipment(this.engine.save, 'robe').visual;
      const ring = getVisualEquipment(this.engine.save, 'ring').visual;
      const neck = getVisualEquipment(this.engine.save, 'necklace').visual;
      const elA = ELEMENTS[this.engine.save.player.activeElements[0]];

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, W, H);

      const cx = 76;
      const baseY = 160;
      const breathe = Math.sin(t * 2.8) * 1.8;

      // Rotating Luminous Astral Alchemy Circle behind Aurelius
      ctx.save();
      ctx.translate(cx, 94);
      ctx.rotate(t * 0.45);
      const auraCol = robe.hasCosmicAura ? hex(robe.glowColor) : '#d4af37';
      ctx.strokeStyle = robe.hasCosmicAura ? 'rgba(244, 114, 182, 0.58)' : 'rgba(212, 175, 55, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 58, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, 45, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < (robe.hasCosmicAura ? 6 : 3); i++) {
        const a = (i * Math.PI * 2) / (robe.hasCosmicAura ? 6 : 3) + t * 1.1;
        ctx.fillStyle = i % 2 === 0 ? '#fef08a' : auraCol;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 58, Math.sin(a) * 58, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Ground contact shadow + elemental foot glow
      ctx.fillStyle = 'rgba(4, 6, 16, 0.58)';
      ctx.beginPath();
      ctx.ellipse(cx, baseY + 3, 36, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      // Active Pet Familiar floating gracefully beside Aurelius!
      if (this.paperdollPetImg && this.paperdollPetImg.complete && this.paperdollPetImg.naturalWidth > 0) {
        const px = 142;
        const py = 54 + Math.sin(t * 3.4) * 5.5;
        ctx.save();
        ctx.shadowColor = elA.coreHex;
        ctx.shadowBlur = 12;
        ctx.drawImage(this.paperdollPetImg, px - 25, py - 25, 50, 50);
        ctx.restore();
      }

      // Real Hand-Drawn Kling AI Anime Hero Sprite (Base Modern Enchanter OR UR Astral Monarch!)
      if (this.paperdollHeroImg && this.paperdollHeroImg.complete && this.paperdollHeroImg.naturalWidth > 0) {
        const size = 148;
        ctx.save();
        ctx.shadowColor = robe.hasCosmicAura ? hex(robe.glowColor) : hex(wand.glowColor);
        ctx.shadowBlur = robe.hasCosmicAura ? 14 : 7;
        ctx.drawImage(this.paperdollHeroImg, cx - size / 2, baseY - size + 6 + breathe, size, size);
        ctx.restore();
      }

      // Luminous Equipment Sparkles (Wand Tip Glow + Ring Orbit + Necklace Star)
      const pulse = 0.72 + Math.sin(t * 5.5) * 0.28;
      const wandTipX = useMonarch ? cx + 48 : cx - 44;
      const wandTipY = useMonarch ? baseY - 102 + breathe : baseY - 114 + breathe;
      const grad = ctx.createRadialGradient(wandTipX, wandTipY, 1, wandTipX, wandTipY, 16 * pulse);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.45, hex(wand.glowColor));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(wandTipX, wandTipY, 16 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Orbiting Ring & Necklace starlight motes
      const rx = cx + Math.cos(t * 3.2) * 34;
      const ry = baseY - 76 + Math.sin(t * 3.2) * 14;
      ctx.fillStyle = hex(ring.glowColor);
      ctx.beginPath();
      ctx.arc(rx, ry, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = hex(neck.glowColor);
      ctx.beginPath();
      ctx.arc(cx - Math.cos(t * 2.6) * 28, baseY - 96 + Math.sin(t * 2.6) * 10, 2.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      this.paperdollRaf = requestAnimationFrame(draw);
    };

    this.paperdollRaf = requestAnimationFrame(draw);
  }

  private renderEquipmentPanel(body: HTMLElement): void {
    const p = this.engine.save.player;
    const stats = computePlayerStats(this.engine.save);
    const slots: EquipmentSlot[] = ['wand', 'robe', 'ring', 'necklace'];
    const itemsInSlot = EQUIPMENT_CATALOG.filter((e) => e.slot === this.equipTab);

    body.innerHTML = `
      <div class="parchment-card" style="margin-bottom:14px;">
        <div class="atelier-paperdoll-layout">
          <div class="atelier-paperdoll-stage">
            <canvas id="atelier-paperdoll-canvas"></canvas>
            <span class="paperdoll-live-tag">LIVE PAPERDOLL</span>
          </div>
          <div style="flex:1;min-width:230px;">
            <h3>Aurelius · Lv.${p.level} Modern Enchanter</h3>
            <p style="margin-top:4px;">
              <b>Magic ATK:</b> ${stats.baseMagicAtk} · <b>Max HP:</b> ${stats.maxHp} · <b>DEF:</b> ${stats.def} · <b>Max Aether:</b> ${stats.maxAether}<br/>
              <b>Crit Rate:</b> ${(stats.critRate * 100).toFixed(0)}% · <b>Crit DMG:</b> ${(stats.critDmg * 100).toFixed(0)}% · <b>CDR:</b> ${(stats.cdr * 100).toFixed(0)}% · <b>Fusion Bonus:</b> +${(stats.fusionBonus * 100).toFixed(0)}%
            </p>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
              ${slots.map((sl) => {
                const eq = getEquipmentById(p.equipped[sl]);
                const gl = p.glamour[sl] ? getEquipmentById(p.glamour[sl]!) : null;
                return `<span class="badge">${sl.toUpperCase()}: ${eq.name}${gl ? ` (Glamour: ${gl.name})` : ''}</span>`;
              }).join('')}
            </div>
            <p style="font-size:0.7rem;margin-top:6px;color:#4c3b68;">
              ✦ Equipping gear or locking a <b>Glamour Look</b> transforms both this preview and Aurelius live in combat!
            </p>
          </div>
        </div>
      </div>

      <div class="tab-strip">
        ${slots.map((sl) => `
          <button class="tab-btn ${sl === this.equipTab ? 'active' : ''}" data-eq-tab="${sl}">
            ${equipSlotIconHtml(sl, 24)} ${sl.toUpperCase()}
          </button>
        `).join('')}
      </div>

      <div class="grid-2">
        ${itemsInSlot.map((item) => {
          const owned = p.inventory.find((i) => i.id === item.id);
          const isEquipped = p.equipped[item.slot] === item.id;
          const isGlamour = p.glamour[item.slot] === item.id;
          return `
            <div class="parchment-card rarity-${item.rarity} ${isEquipped ? 'selected' : ''}" style="${owned ? '' : 'opacity:0.6;'}">
              <div style="display:flex;align-items:center;gap:10px;">
                ${equipArtworkHtml(item.id, item.slot, 48)}
                <div>
                  <span class="badge badge-dark">${item.rarity} · ${RARITY_LABELS[item.rarity]}</span>
                  ${owned ? `<span class="badge">Rank +${owned.refinement}</span>` : '<span class="badge">Locked (Summon)</span>'}
                  <h3 style="margin-top:2px;">${item.name}</h3>
                </div>
              </div>
              <p>${item.description}</p>
              <p style="font-size:0.72rem;font-weight:700;">
                ${Object.entries(item.baseStats)
                  .map(([k, v]) => `${k}: +${k.includes('Rate') || k.includes('Dmg') || k === 'cdr' ? `${Math.round((v as number) * 100)}%` : v}`)
                  .join(' · ')}
              </p>
              ${item.passives.map((ps) => `<p style="font-size:0.72rem;color:#7c2d12;">★ <b>${ps.name}:</b> ${ps.description}</p>`).join('')}
              <div class="card-actions">
                ${
                  owned
                    ? `
                      <button class="btn-primary" data-equip-item="${item.id}" ${isEquipped ? 'disabled' : ''}>${isEquipped ? '✓ Equipped' : 'Equip Stats'}</button>
                      <button class="btn-secondary" data-glamour-item="${item.id}">${isGlamour ? '✕ Clear Glamour' : '✦ Set Glamour Look'}</button>
                    `
                    : `<button class="btn-secondary" disabled>Obtain via Astral Summon</button>`
                }
              </div>
            </div>`;
        }).join('')}
      </div>
    `;

    const previewCanvas = document.getElementById('atelier-paperdoll-canvas') as HTMLCanvasElement | null;
    if (previewCanvas) this.startPaperdollLoop(previewCanvas);

    body.querySelectorAll<HTMLButtonElement>('[data-eq-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.equipTab = btn.dataset.eqTab as EquipmentSlot;
        this.renderActivePanel();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-equip-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = getEquipmentById(btn.dataset.equipItem!);
        p.equipped[item.slot] = item.id;
        this.engine.refreshPlayerBuild();
        this.syncHeaderMetadata();
        void persistSave(this.engine.save);
        this.showToast(`Equipped ${item.name} — Paperdoll updated live!`);
        this.renderActivePanel();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-glamour-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = getEquipmentById(btn.dataset.glamourItem!);
        p.glamour[item.slot] = p.glamour[item.slot] === item.id ? null : item.id;
        this.engine.refreshPlayerBuild();
        void persistSave(this.engine.save);
        this.showToast(
          p.glamour[item.slot]
            ? `Glamour Transmog locked to ${item.name}!`
            : `Glamour cleared for ${item.slot.toUpperCase()}.`,
        );
        this.renderActivePanel();
      });
    });
  }

  // ==================== 4. ARCANE FAMILIARS (6 PETS × 3 STAGES) ====================
  private renderPetsPanel(body: HTMLElement): void {
    const p = this.engine.save.player;
    body.innerHTML = `
      <p style="margin-bottom:12px;font-size:0.84rem;">
        Arcane Familiars float beside Aurelius, are immune to harm, and evolve visually &amp; mechanically through 3 stages using <b>Soul Dew</b> (Current: <b>${p.soulDew} ❖</b>).
      </p>
      <div class="grid-3">
        ${PET_ORDER.map((id) => {
          const def = PETS[id];
          const stage = getActivePetStage(this.engine.save, id);
          const stageInfo = def.stages[stage - 1];
          const isActive = p.activePet.id === id;
          const nextCost = stage < 3 ? PET_EVOLVE_COST[stage as 1 | 2] : null;
          return `
            <div class="parchment-card ${isActive ? 'selected' : ''}">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span class="badge badge-dark">STAGE ${stage} / 3</span>
                <span class="badge">${def.role}</span>
              </div>
              <div class="pet-hero-stage">
                <img src="${stageInfo.spriteAsset}" alt="${stageInfo.title}" />
              </div>
              <h3>${def.name}</h3>
              <p style="font-weight:700;color:#991b1b;">${stageInfo.title}</p>
              <p>${def.description}</p>
              <div class="pet-evo-strip">
                ${def.stages
                  .map(
                    (s) => `
                  <div class="pet-evo-cell ${s.stage === stage ? 'current' : s.stage > stage ? 'locked' : ''}">
                    <img src="${s.spriteAsset}" alt="${s.title}" />
                    <span>S${s.stage}</span>
                  </div>`,
                  )
                  .join('')}
              </div>
              <div class="card-actions">
                <button class="btn-primary" data-select-pet="${id}" ${isActive ? 'disabled' : ''}>${isActive ? '✓ Active Familiar' : 'Deploy Familiar'}</button>
                ${
                  nextCost !== null
                    ? `<button class="btn-wax" data-evolve-pet="${id}" ${p.soulDew >= nextCost ? '' : 'disabled'}>Evolve (${nextCost} ❖)</button>`
                    : `<span class="badge badge-red">SOVEREIGN MAX</span>`
                }
              </div>
            </div>`;
        }).join('')}
      </div>
    `;

    body.querySelectorAll<HTMLButtonElement>('[data-select-pet]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const petId = btn.dataset.selectPet as typeof p.activePet.id;
        p.activePet = { id: petId, stage: getActivePetStage(this.engine.save, petId) };
        this.engine.refreshPlayerBuild();
        this.syncHeaderMetadata();
        void persistSave(this.engine.save);
        this.showToast(`${PETS[petId].name} deployed!`);
        this.renderActivePanel();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-evolve-pet]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const petId = btn.dataset.evolvePet as typeof p.activePet.id;
        const owned = p.pets.find((x) => x.id === petId);
        if (!owned || owned.stage >= 3) return;
        const cost = PET_EVOLVE_COST[owned.stage as 1 | 2];
        if (p.soulDew < cost) return;
        p.soulDew -= cost;
        owned.stage = (owned.stage + 1) as 1 | 2 | 3;
        if (p.activePet.id === petId) p.activePet.stage = owned.stage;
        this.engine.audio.playLevelUp();
        this.engine.refreshPlayerBuild();
        this.syncHeaderMetadata();
        void persistSave(this.engine.save);
        this.showToast(`${PETS[petId].name} evolved to Stage ${owned.stage}: ${PETS[petId].stages[owned.stage - 1].title}!`);
        this.renderActivePanel();
      });
    });
  }

  // ==================== 5. ASTRAL GACHA (C / R / SR / SSR / UR) ====================
  private playGachaSummonCinematic(topRarity: Rarity, onFinish: () => void): void {
    const overlay = document.getElementById('gacha-summon-overlay');
    const vid = document.getElementById('gacha-summon-video') as HTMLVideoElement | null;
    const tint = document.getElementById('gacha-summon-tint');
    const lbl = document.getElementById('gacha-summon-rarity-label');
    if (!overlay || !vid) {
      onFinish();
      return;
    }

    if (tint) tint.className = `summon-rarity-tint tint-${topRarity}`;
    if (lbl) {
      lbl.textContent =
        topRarity === 'UR'
          ? '✦ MYTHIC UR ASTRAL CONVERGENCE! ✦'
          : topRarity === 'SSR'
            ? '✦ LEGENDARY SSR STARLIGHT! ✦'
            : topRarity === 'SR'
              ? '✦ EPIC SR RESONANCE! ✦'
              : 'INVOKING ASTRAL RELIQUARY...';
    }

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (this.summonTimer) {
        window.clearTimeout(this.summonTimer);
        this.summonTimer = null;
      }
      overlay.classList.add('hidden');
      vid.pause();
      overlay.onclick = null;
      onFinish();
    };

    overlay.classList.remove('hidden');
    overlay.onclick = finish;

    if (this.hasSummonVideo) {
      vid.currentTime = 0;
      vid.playbackRate = 1.65;
      void vid.play().catch(() => {});
    }

    this.summonTimer = window.setTimeout(finish, 1700);
  }

  private renderGachaPanel(body: HTMLElement): void {
    const p = this.engine.save.player;
    const banner = GACHA_BANNERS[this.gachaBanner];
    const shouldFlip = this.animateGachaFlip;
    this.animateGachaFlip = false;

    const srPct = Math.min(100, (p.pitySR / 10) * 100);
    const ssrPct = Math.min(100, (p.pitySSR / 60) * 100);
    const urPct = Math.min(100, (p.pityUR / 120) * 100);
    const featuredItems = banner.featuredIds.map((id) => getEquipmentById(id));

    body.innerHTML = `
      <!-- Dual Key-Art Banner Tabs -->
      <div class="gacha-banner-tabs">
        ${BANNER_ORDER.map((bid) => {
          const b = GACHA_BANNERS[bid];
          return `<button class="gacha-banner-tab ${bid === this.gachaBanner ? 'active' : ''}" data-gacha-banner="${bid}">${b.tabLabel}</button>`;
        }).join('')}
      </div>

      <!-- Full-Bleed Widescreen Key-Art Gacha Hero Banner -->
      <div class="gacha-hero-banner" style="background-image:url('${banner.artAsset}');">
        <div class="gacha-hero-scrim"></div>
        <div class="gacha-hero-content">
          <span class="gacha-banner-kicker">${banner.kicker}</span>
          <h2 class="gacha-banner-title">${banner.title}</h2>
          <p class="gacha-banner-desc">${banner.subtitle}</p>
          <div class="gacha-rates-strip">
            UR 1.5% (120 Pity) · SSR 4.5% (60 Pity) · SR 16% (10 Pity) · R 30% · C 48%
          </div>
        </div>

        <div class="gacha-hero-footer">
          <div class="gacha-pity-grid">
            <div class="pity-bar-box">
              <div class="pity-bar-head"><span>SR PITY</span><span>${p.pitySR}/10</span></div>
              <div class="pity-bar-track"><div class="pity-bar-fill pity-sr" style="width:${srPct}%"></div></div>
            </div>
            <div class="pity-bar-box">
              <div class="pity-bar-head"><span>SSR PITY</span><span>${p.pitySSR}/60</span></div>
              <div class="pity-bar-track"><div class="pity-bar-fill pity-ssr" style="width:${ssrPct}%"></div></div>
            </div>
            <div class="pity-bar-box">
              <div class="pity-bar-head"><span>UR PITY</span><span>${p.pityUR}/120</span></div>
              <div class="pity-bar-track"><div class="pity-bar-fill pity-ur" style="width:${urPct}%"></div></div>
            </div>
          </div>

          <div class="gacha-cta-group">
            <span class="gacha-shards-wallet">✦ ${p.shards.toLocaleString()}</span>
            <button class="btn-summon-1" id="btn-pull-1" ${p.shards >= SINGLE_PULL_COST ? '' : 'disabled'}>
              Summon ×1 · ${SINGLE_PULL_COST} ✦
            </button>
            <button class="btn-summon-10" id="btn-pull-10" ${p.shards >= TEN_PULL_COST ? '' : 'disabled'}>
              ✦ Summon ×10 · ${TEN_PULL_COST} ✦
            </button>
          </div>
        </div>
      </div>

      ${
        this.lastGachaResults.length > 0
          ? `<div class="gacha-section-bar">
               <h3>✦ Conjuration Results (${this.lastGachaResults.length}×)</h3>
               <button class="btn-secondary" id="btn-view-featured">View Featured Relics</button>
             </div>
             <div class="tarot-grid">
               ${this.lastGachaResults
                 .map((r, idx) => {
                   const isEq = p.equipped[r.item.slot] === r.item.id;
                   return `
                     <div class="tarot-card-wrap ${shouldFlip ? 'animate-flip' : ''}" style="--flip-delay:${idx * 70}ms;">
                       <div class="tarot-card-inner">
                         <div class="tarot-result-card tarot-${r.rarity}">
                           <div style="display:flex;align-items:center;justify-content:space-between;width:100%;gap:4px;">
                             <span class="badge badge-dark">${r.rarity}</span>
                             <span class="tarot-stars">${rarityStars(r.rarity)}</span>
                             ${r.isNew ? '<span class="badge badge-red">NEW!</span>' : `<span class="badge">+${r.newRefinement}</span>`}
                           </div>
                           <div class="tarot-art-stage">
                             ${equipArtworkHtml(r.item.id, r.item.slot, 80, true)}
                           </div>
                           <h4>${r.item.name}</h4>
                           <span class="tarot-slot-meta">${r.item.slot.toUpperCase()}${r.bonusDew > 0 ? ` · +${r.bonusDew} ❖` : ''}</span>
                           <button class="btn-primary" style="width:100%;margin-top:4px;font-size:0.65rem;padding:5px 8px;" data-quick-equip="${r.item.id}" ${isEq ? 'disabled' : ''}>
                             ${isEq ? '✓ Equipped' : '✦ Equip Now'}
                           </button>
                         </div>
                       </div>
                     </div>`;
                 })
                 .join('')}
             </div>`
          : `<div class="gacha-section-bar">
               <h3>✦ Featured Rate-Up Relics (${banner.tabLabel})</h3>
               <span class="badge badge-dark">Total Pulls: ${p.totalPulls}</span>
             </div>
             <div class="tarot-grid">
               ${featuredItems
                 .map((item) => {
                   const owned = p.inventory.find((i) => i.id === item.id);
                   const firstPassive = item.passives[0];
                   return `
                     <div class="tarot-result-card tarot-${item.rarity}">
                       <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
                         <span class="badge badge-dark">${item.rarity} · ${RARITY_LABELS[item.rarity]}</span>
                         <span class="tarot-stars">${rarityStars(item.rarity)}</span>
                       </div>
                       <div class="tarot-art-stage">
                         ${equipArtworkHtml(item.id, item.slot, 82, true)}
                       </div>
                       <h4>${item.name}</h4>
                       <span class="tarot-slot-meta">${item.slot.toUpperCase()} · ${owned ? `OWNED (+${owned.refinement})` : 'RATE-UP FEATURED'}</span>
                       ${firstPassive ? `<p style="font-size:0.64rem;color:#fde68a;line-height:1.3;">★ ${firstPassive.description}</p>` : ''}
                     </div>`;
                 })
                 .join('')}
             </div>`
      }
    `;

    body.querySelectorAll<HTMLButtonElement>('[data-gacha-banner]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.gachaBanner = btn.dataset.gachaBanner as GachaBannerId;
        this.lastGachaResults = [];
        this.renderActivePanel();
      });
    });

    document.getElementById('btn-view-featured')?.addEventListener('click', () => {
      this.lastGachaResults = [];
      this.renderActivePanel();
    });

    body.querySelectorAll<HTMLButtonElement>('[data-quick-equip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = getEquipmentById(btn.dataset.quickEquip!);
        p.equipped[item.slot] = item.id;
        this.engine.refreshPlayerBuild();
        this.syncHeaderMetadata();
        void persistSave(this.engine.save);
        this.showToast(`Equipped ${item.name} — Aurelius transformed live!`);
        this.renderActivePanel();
      });
    });

    const doPull = (count: 1 | 10) => {
      const res = performGachaPulls(this.engine.save, count, this.gachaBanner);
      if (!res) return;
      this.lastGachaResults = res;
      const topRarity: Rarity = res.some((r) => r.rarity === 'UR')
        ? 'UR'
        : res.some((r) => r.rarity === 'SSR')
          ? 'SSR'
          : res.some((r) => r.rarity === 'SR')
            ? 'SR'
            : res.some((r) => r.rarity === 'R')
              ? 'R'
              : 'C';
      this.engine.audio.playGacha(topRarity === 'C' ? 'R' : topRarity);
      this.syncHeaderMetadata();
      void persistSave(this.engine.save);
      this.playGachaSummonCinematic(topRarity, () => {
        this.animateGachaFlip = true;
        if (this.activePanel === 'gacha') {
          this.renderActivePanel();
        }
      });
    };

    document.getElementById('btn-pull-1')?.addEventListener('click', () => doPull(1));
    document.getElementById('btn-pull-10')?.addEventListener('click', () => doPull(10));
  }

  // ==================== 6. FIVE BIOMES, MULTI-PHASE BOSSES & ENDLESS SPIRE ====================
  private renderBiomesPanel(body: HTMLElement): void {
    const p = this.engine.save.player;
    const nextFloor = Math.max(1, p.spireBestFloor + 1);
    body.innerHTML = `
      <div class="parchment-card spire-entry-card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
          <div style="flex:1;min-width:240px;">
            <span class="badge badge-red">ENDGAME CHALLENGE</span>
            <span class="badge badge-dark" style="margin-left:4px;">BEST RECORD: FLOOR ${p.spireBestFloor}</span>
            <h3 style="margin-top:6px;">✦ Endless Astral Spire</h3>
            <p>Ascend infinite escalating Boss floors (+22% Boss HP &amp; ATK per floor) across rotating Biomes. Earn massive Starlight Shards, Soul Dew, and S/A/B Clear Ranks!</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button id="btn-enter-spire-1" class="wax-seal-cta" style="padding:9px 16px;font-size:0.82rem;">✦ Enter Spire (Floor 1)</button>
            ${
              p.spireBestFloor >= 1
                ? `<button id="btn-enter-spire-next" class="btn-primary" style="padding:9px 14px;">Ascend Floor ${nextFloor}</button>`
                : ''
            }
          </div>
        </div>
      </div>

      <div class="grid-2">
        ${BIOME_ORDER.map((id) => {
          const b = BIOMES[id];
          const active = !this.engine.isSpireMode && p.currentBiome === id;
          const clears = p.bossClearCounts?.[b.boss.id] ?? 0;
          const bRank = getBossAscensionRank(this.engine.save, b.boss.id);
          const roman = formatRomanRank(bRank);
          const r = bRank - 1;
          const biomeIdx = BIOME_ORDER.indexOf(id) + 1;
          const levelLift = Math.max(0, (p.level - biomeIdx * 4) * 0.075);
          const scaledHp = Math.round(b.boss.maxHp * (1 + r * 0.58 + Math.pow(r, 1.3) * 0.14) * (1 + levelLift));
          const scaledShards = Math.round(b.boss.shardReward * (1 + r * 0.45));
          const scaledDew = Math.round(b.boss.dewReward * (1 + r * 0.38));
          return `
            <div class="parchment-card ${active ? 'selected' : ''}">
              <img class="biome-thumb" src="${b.bgAsset}" alt="${b.name}" />
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="badge badge-dark">${b.indexLabel} · 4 ROOMS</span>
                <span class="badge ${bRank > 1 ? 'badge-red' : ''}">BOSS ★ ${roman}${clears > 0 ? ` (${clears}× Cleared)` : ''}</span>
              </div>
              <h3>${b.name}</h3>
              <p>${b.atmosphere}</p>
              <div style="display:flex;align-items:center;gap:10px;background:rgba(38,24,61,0.06);padding:6px;border-radius:8px;">
                <img class="boss-thumb" src="${b.boss.portraitAsset}" alt="${b.boss.name}" />
                <div>
                  <b style="font-size:0.8rem;">${b.boss.name}${bRank > 1 ? ` · ★ ${roman}` : ''}</b>
                  <p style="font-size:0.7rem;">HP: ${scaledHp.toLocaleString()} · Stagger: ${Math.round(b.boss.maxStagger * (1 + r * 0.22))}<br/>Rewards: +${scaledShards.toLocaleString()} ✦ · +${scaledDew} ❖${bRank === 2 || bRank === 4 || bRank === 6 ? ' · <b>+1 AP Milestone!</b>' : ''}</p>
                </div>
              </div>
              <div class="card-actions">
                <button class="btn-primary" data-enter-biome="${id}">Explore 4 Rooms</button>
                <button class="btn-wax" data-fight-boss="${id}">⚔ Challenge ★ ${roman}</button>
              </div>
            </div>`;
        }).join('')}
      </div>
    `;

    document.getElementById('btn-enter-spire-1')?.addEventListener('click', () => {
      this.closeModal();
      this.engine.audio.unlock();
      this.engine.startSpireFloor(1);
      this.syncHeaderMetadata();
    });

    document.getElementById('btn-enter-spire-next')?.addEventListener('click', () => {
      this.closeModal();
      this.engine.audio.unlock();
      this.engine.startSpireFloor(nextFloor);
      this.syncHeaderMetadata();
    });

    body.querySelectorAll<HTMLButtonElement>('[data-enter-biome]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.enterBiome as typeof p.currentBiome;
        this.closeModal();
        void this.engine.loadBiome(id, 0).then(() => this.syncHeaderMetadata());
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-fight-boss]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.fightBoss as typeof p.currentBiome;
        this.closeModal();
        void this.engine.loadBiome(id, 3).then(() => {
          this.syncHeaderMetadata();
        });
      });
    });
  }

  // ==================== 7. SAVE DATA EXPORT / IMPORT (GDD 7.3 JSON BLUEPRINT) ====================
  private renderSavePanel(body: HTMLElement): void {
    const jsonStr = JSON.stringify(this.engine.save, null, 2);
    const installed = pwaManager.isInstalled;
    const ready = pwaManager.canPromptNative;
    const pwaBadge = installed
      ? `<span class="badge" style="background:#dcfce7;color:#166534;">✓ INSTALLED APP</span>`
      : ready
        ? `<span class="badge badge-red">✦ 1-CLICK INSTALL READY</span>`
        : `<span class="badge badge-dark">PWA READY</span>`;

    body.innerHTML = `
      <div class="parchment-card pwa-save-banner" style="margin-bottom:12px;">
        <div class="pwa-save-row">
          <img src="./icons/icon-192.png" alt="Synthesia Grimoire App Icon" class="pwa-mini-icon" />
          <div style="flex:1;min-width:180px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:2px;">
              ${pwaBadge}
              <b style="font-size:0.86rem;">Install Game ke Home Screen / Desktop (PWA)</b>
            </div>
            <p style="font-size:0.74rem;margin:0;">
              ${
                installed
                  ? 'Synthesia Grimoire sudah ter-install dan berjalan dalam mode aplikasi layar penuh!'
                  : 'Mainkan dalam mode Fullscreen Landscape tanpa address bar browser dengan akses cepat dari Home Screen.'
              }
            </p>
          </div>
          ${
            installed
              ? `<span class="tier-status-pill innate">✓ App Active</span>`
              : `<button id="btn-save-pwa-install" class="btn-wax">⬇ ${ready ? 'Install Sekarang' : 'Install App'}</button>`
          }
        </div>
      </div>

      <p style="margin-bottom:10px;font-size:0.82rem;">
        Auto-saved to LocalStorage &amp; IndexedDB. Export or import JSON directly (supports GDD Section 7.3 Save Blueprint!).
      </p>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
        <button id="btn-copy-save" class="btn-primary">Copy Save JSON</button>
        <button id="btn-import-save" class="btn-secondary">Import JSON Below</button>
        <button id="btn-load-gdd-preset" class="btn-wax">✦ Load GDD Lv.18 Showcase Build</button>
        <button id="btn-hard-reset" class="btn-secondary">Reset Progress</button>
      </div>
      <textarea id="save-json-area" style="width:100%;height:220px;font-family:monospace;font-size:0.75rem;padding:10px;border-radius:10px;border:2px solid #26183d;background:#fffdf7;color:#1b102f;">${jsonStr}</textarea>
    `;

    document.getElementById('btn-save-pwa-install')?.addEventListener('click', () => {
      void this.handlePwaInstallClick();
    });

    const area = document.getElementById('save-json-area') as HTMLTextAreaElement;

    document.getElementById('btn-copy-save')?.addEventListener('click', () => {
      void navigator.clipboard?.writeText(area.value);
      this.showToast('Save JSON copied to clipboard!');
    });

    document.getElementById('btn-import-save')?.addEventListener('click', () => {
      try {
        const parsed = JSON.parse(area.value);
        this.engine.save = mergeSave(parsed);
        this.engine.refreshPlayerBuild();
        this.syncHeaderMetadata();
        void persistSave(this.engine.save);
        this.showToast('Save JSON imported successfully!');
        this.renderActivePanel();
      } catch {
        this.showToast('Invalid JSON format!');
      }
    });

    document.getElementById('btn-load-gdd-preset')?.addEventListener('click', () => {
      // Exact GDD Section 7.3 Blueprint!
      const blueprint = {
        gameTitle: 'Synthesia Grimoire: Astral Alchemist',
        saveVersion: '1.0.0',
        player: {
          level: 18,
          ap: 14,
          maxCap: 16,
          shards: 4800,
          soulDew: 90,
          pity: 0,
          activeElements: ['pyro', 'aero'] as [ElementId, ElementId],
          unlockedSkills: ['pyro_t1_a', 'pyro_t2_a', 'pyro_t4_a', 'pyro_t4_b', 'aero_t1_a', 'aero_t2_a'],
          equippedSkills: ['pyro_t1_a', 'pyro_t2_a', 'pyro_t4_a', 'pyro_t4_b', 'aero_t1_a', 'aero_t2_a'],
          equipped: {
            wand: 'wand_ssr_sun',
            robe: 'robe_ur_monarch',
            ring: 'ring_ssr_ouro',
            necklace: 'neck_ssr_twin',
          },
          glamour: {
            wand: 'wand_ur_void',
            robe: 'robe_ur_monarch',
            ring: null,
            necklace: null,
          },
          activePet: { id: 'ignis' as const, stage: 3 as const },
          unlockedBiomes: ['ossuary', 'fungal', 'citadel', 'clockwork', 'abyss'] as const,
        },
      };
      this.engine.save = mergeSave(blueprint as unknown as Partial<typeof this.engine.save>);
      this.engine.refreshPlayerBuild();
      this.syncHeaderMetadata();
      void persistSave(this.engine.save);
      this.showToast('Loaded GDD Lv.18 Showcase Build (Tier IV Astrolabe + UR Monarch Coat + Stage 3 Dragon)!');
      this.renderActivePanel();
    });

    document.getElementById('btn-hard-reset')?.addEventListener('click', () => {
      this.engine.save = createDefaultSave();
      this.engine.refreshPlayerBuild();
      this.syncHeaderMetadata();
      void persistSave(this.engine.save);
      this.showToast('Progress reset to Lv.1.');
      this.renderActivePanel();
    });
  }

  // ==================== 8. PWA INSTALL MODAL / CROSS-PLATFORM GUIDE ====================
  private renderInstallPanel(body: HTMLElement): void {
    const installed = pwaManager.isInstalled;
    const ready = pwaManager.canPromptNative;
    const isIos = pwaManager.isIos;
    const isAndroid = pwaManager.isAndroid;

    const primarySteps = isIos
      ? `
        <div class="parchment-card selected">
          <span class="badge badge-red">IOS / IPADOS SAFARI</span>
          <h3>Cara Install di iPhone &amp; iPad</h3>
          <ol class="pwa-step-list">
            <li>Buka halaman ini di browser <b>Safari</b>.</li>
            <li>Ketuk tombol <b>Share (⎋)</b> di bar bawah/atas Safari.</li>
            <li>Pilih <b>"Add to Home Screen" / "Tambahkan ke Layar Utama"</b>.</li>
            <li>Ketuk <b>Add</b> — ikon <b>Synthesia Grimoire</b> langsung muncul &amp; terbuka fullscreen!</li>
          </ol>
        </div>`
      : isAndroid
        ? `
        <div class="parchment-card selected">
          <span class="badge badge-red">ANDROID CHROME / EDGE</span>
          <h3>Cara Install di Android</h3>
          <ol class="pwa-step-list">
            <li>Ketuk menu <b>⋮ (titik tiga)</b> di pojok kanan atas Chrome.</li>
            <li>Pilih <b>"Install app"</b> atau <b>"Add to Home screen"</b>.</li>
            <li>Konfirmasi <b>Install</b> — game otomatis terbuka dalam mode <b>Fullscreen Landscape</b>!</li>
          </ol>
        </div>`
        : `
        <div class="parchment-card selected">
          <span class="badge badge-red">DESKTOP CHROME / EDGE / BRAVE</span>
          <h3>Cara Install di PC / Laptop</h3>
          <ol class="pwa-step-list">
            <li>Klik ikon <b>Install App (⊕ / layar dengan panah)</b> di sisi kanan address bar browser.</li>
            <li>Atau buka menu browser (<b>⋮</b>) → <b>Cast, save, and share</b> → <b>Install Synthesia Grimoire</b>.</li>
            <li>Game akan berjalan di jendela aplikasi sendiri lengkap dengan shortcut desktop!</li>
          </ol>
        </div>`;

    const altSteps = isIos
      ? `
        <div class="parchment-card">
          <span class="badge badge-dark">ANDROID &amp; DESKTOP</span>
          <h3>Perangkat Lain</h3>
          <p>Di Chrome/Edge Android &amp; Desktop, cukup klik tombol <b>Install App</b> untuk dialog install otomatis 1-klik, atau klik ikon <b>Install</b> di address bar.</p>
        </div>`
      : `
        <div class="parchment-card">
          <span class="badge badge-dark">IPHONE / IPAD (SAFARI)</span>
          <h3>Cara Install di iOS</h3>
          <p>Di Safari iOS, ketuk tombol <b>Share (⎋)</b> lalu pilih <b>Add to Home Screen</b> untuk membuka game dalam mode layar penuh tanpa address bar.</p>
        </div>`;

    body.innerHTML = `
      <div class="parchment-card pwa-hero-card">
        <img src="./icons/icon-192.png" alt="Synthesia Grimoire" class="pwa-hero-icon" />
        <div class="pwa-hero-info">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="badge ${installed ? '' : 'badge-red'}">${installed ? '✓ INSTALLED' : ready ? '✦ READY FOR 1-CLICK INSTALL' : 'INSTALLABLE PWA'}</span>
            <span class="badge badge-dark">FULLSCREEN LANDSCAPE · OFFLINE CACHE</span>
          </div>
          <h3>Synthesia Grimoire: Astral Alchemist</h3>
          <p>
            Pasang langsung ke Home Screen HP atau Desktop kamu untuk tampilan <b>layar penuh tanpa bar browser</b>,
            loading aset sprite lebih cepat lewat cache lokal, dan peluncuran instan seperti game native.
          </p>
          <div class="card-actions" style="margin-top:8px;">
            ${
              installed
                ? `<span class="tier-status-pill innate">✓ Sudah Ter-install &amp; Berjalan sebagai Aplikasi</span>`
                : ready
                  ? `<button id="btn-modal-native-install" class="wax-seal-cta" style="padding:8px 18px;font-size:0.84rem;">⬇ Install Sekarang (1-Klik)</button>`
                  : `<span class="tier-status-pill learned">Ikuti 3 langkah singkat di bawah untuk memasang di browser ini</span>`
            }
          </div>
        </div>
      </div>

      <div class="grid-2" style="margin-top:12px;">
        ${primarySteps}
        ${altSteps}
      </div>
    `;

    document.getElementById('btn-modal-native-install')?.addEventListener('click', () => {
      void this.handlePwaInstallClick().then(() => {
        if (pwaManager.isInstalled) {
          this.closeModal();
        }
      });
    });
  }
}
