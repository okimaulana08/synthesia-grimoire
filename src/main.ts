import { AudioSynth } from './core/audioSynth';
import { InputManager } from './core/inputManager';
import { pwaManager } from './core/pwaManager';
import { loadSaveSync, persistSave } from './core/saveManager';
import { ELEMENT_ORDER, ELEMENTS } from './data/elements';
import { GameEngine } from './game/GameEngine';
import { AtelierUI } from './ui/AtelierUI';

pwaManager.init();

async function bootstrap(): Promise<void> {
  const stageEl = document.getElementById('game-stage');
  if (!stageEl) return;

  const save = loadSaveSync();
  const audio = new AudioSynth();
  const input = new InputManager();

  let ui!: AtelierUI;

  const engine = new GameEngine(stageEl, save, audio, input, {
    onHudUpdate: (snap) => ui?.updateHud(snap),
    onSaveChanged: () => ui?.syncHeaderMetadata(),
    onToast: (msg) => ui?.showToast(msg),
    onFusionCutIn: (fusion, onComplete) => ui?.triggerFusionCutIn(fusion, onComplete),
    onBossIntro: (name, title) => ui?.showBossIntro(name, title),
    onStageClear: (summary) => ui?.showStageClear(summary),
  });

  ui = new AtelierUI(engine);

  input.onUserGesture = () => audio.unlock();
  input.onQuickElementSelect = (idx) => {
    const chosen = ELEMENT_ORDER[idx];
    if (!chosen) return;
    const [curA, curB] = engine.save.player.activeElements;
    if (curA === chosen) return;
    engine.save.player.activeElements = curB === chosen ? [chosen, curA] : [chosen, curA];
    engine.refreshPlayerBuild();
    ui.syncHeaderMetadata();
    void persistSave(engine.save);
    ui.showToast(`Active Elements: ${ELEMENTS[engine.save.player.activeElements[0]].name} × ${ELEMENTS[engine.save.player.activeElements[1]].name}`);
  };

  // Fail-safe reveal so standalone PWA on slow/rotating mobile GPUs can never stay stuck on a dark screen
  const revealFallback = window.setTimeout(() => {
    document.documentElement.classList.add('app-ready');
  }, 1200);

  try {
    await engine.init();
    ui.syncHeaderMetadata();
  } catch (err) {
    console.error('[Synthesia Grimoire] Boot error:', err);
  } finally {
    window.clearTimeout(revealFallback);
    requestAnimationFrame(() => {
      document.documentElement.classList.add('app-ready');
    });
  }
}

void bootstrap();
