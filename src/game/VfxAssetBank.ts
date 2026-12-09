import { Assets, Texture } from 'pixi.js';

export type VfxAssetKey =
  | 'vfx_pyro_lance'
  | 'vfx_hydro_wave'
  | 'vfx_electro_bolt'
  | 'vfx_aero_cutter'
  | 'vfx_umbra_orb'
  | 'vfx_wand_slash'
  | 'vfx_explosion'
  | 'vfx_vortex'
  | 'vfx_smoke'
  | 'vfx_magic_circle'
  | 'vfx_circle_t1'
  | 'vfx_circle_t2'
  | 'vfx_circle_t3'
  | 'vfx_circle_t4'
  | 'vfx_t4_pyro'
  | 'vfx_t4_hydro'
  | 'vfx_t4_electro'
  | 'vfx_t4_aero'
  | 'vfx_t4_geo'
  | 'vfx_t4_umbra'
  | 'vfx_shockwave'
  | 'vfx_starburst'
  | 'prop_shrine'
  | 'prop_portal'
  | 'prop_chest_closed'
  | 'prop_chest_open'
  | 'trap_crystal_spikes'
  | 'trap_spore_vent'
  | 'trap_refractor'
  | 'trap_clockwork_gear'
  | 'trap_void_rift'
  | 'prop_geo_monolith'
  | 'plat_stone'
  | 'plat_mushroom'
  | 'plat_obsidian'
  | 'plat_bronze'
  | 'plat_void';

const ASSET_URLS: Record<VfxAssetKey, string> = {
  vfx_pyro_lance: './assets/vfx/vfx_pyro_lance.webp',
  vfx_hydro_wave: './assets/vfx/vfx_hydro_wave.webp',
  vfx_electro_bolt: './assets/vfx/vfx_electro_bolt.webp',
  vfx_aero_cutter: './assets/vfx/vfx_aero_cutter.webp',
  vfx_umbra_orb: './assets/vfx/vfx_umbra_orb.webp',
  vfx_wand_slash: './assets/vfx/vfx_wand_slash.webp',
  vfx_explosion: './assets/vfx/vfx_explosion.webp',
  vfx_vortex: './assets/vfx/vfx_vortex.webp',
  vfx_smoke: './assets/vfx/vfx_smoke.webp',
  vfx_magic_circle: './assets/vfx/vfx_magic_circle.webp',
  vfx_circle_t1: './assets/vfx/vfx_circle_t1.webp',
  vfx_circle_t2: './assets/vfx/vfx_circle_t2.webp',
  vfx_circle_t3: './assets/vfx/vfx_circle_t3.webp',
  vfx_circle_t4: './assets/vfx/vfx_circle_t4.webp',
  vfx_t4_pyro: './assets/vfx/vfx_t4_pyro.webp',
  vfx_t4_hydro: './assets/vfx/vfx_t4_hydro.webp',
  vfx_t4_electro: './assets/vfx/vfx_t4_electro.webp',
  vfx_t4_aero: './assets/vfx/vfx_t4_aero.webp',
  vfx_t4_geo: './assets/vfx/vfx_t4_geo.webp',
  vfx_t4_umbra: './assets/vfx/vfx_t4_umbra.webp',
  vfx_shockwave: './assets/vfx/vfx_shockwave.webp',
  vfx_starburst: './assets/vfx/vfx_starburst.webp',
  prop_shrine: './assets/world/prop_shrine.webp',
  prop_portal: './assets/world/prop_portal.webp',
  prop_chest_closed: './assets/world/prop_chest_closed.webp',
  prop_chest_open: './assets/world/prop_chest_open.webp',
  trap_crystal_spikes: './assets/world/trap_crystal_spikes.webp',
  trap_spore_vent: './assets/world/trap_spore_vent.webp',
  trap_refractor: './assets/world/trap_refractor.webp',
  trap_clockwork_gear: './assets/world/trap_clockwork_gear.webp',
  trap_void_rift: './assets/world/trap_void_rift.webp',
  prop_geo_monolith: './assets/world/prop_geo_monolith.webp',
  plat_stone: './assets/world/plat_stone.webp',
  plat_mushroom: './assets/world/plat_mushroom.webp',
  plat_obsidian: './assets/world/plat_obsidian.webp',
  plat_bronze: './assets/world/plat_bronze.webp',
  plat_void: './assets/world/plat_void.webp',
};

const cache = new Map<VfxAssetKey, Texture>();
let preloaded = false;

export const VfxAssets = {
  preloadAll(): void {
    if (preloaded) return;
    preloaded = true;
    (Object.keys(ASSET_URLS) as VfxAssetKey[]).forEach((key) => {
      void Assets.load<Texture>(ASSET_URLS[key])
        .then((tex) => {
          cache.set(key, tex);
        })
        .catch(() => {
          // Fallback silently if asset is unavailable
        });
    });
  },

  get(key: VfxAssetKey): Texture | null {
    const existing = cache.get(key);
    if (existing) return existing;
    this.preloadAll();
    return null;
  },
};
