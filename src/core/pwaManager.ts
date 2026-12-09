import { registerSW } from 'virtual:pwa-register';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export type PwaInstallOutcome = 'accepted' | 'dismissed' | 'manual-guide' | 'already-installed';

type Listener = () => void;

class PwaInstallManager {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private installed = false;
  private swRegistered = false;
  private initialized = false;
  private readonly listeners = new Set<Listener>();

  public init(): void {
    if (this.initialized) return;
    this.initialized = true;

    this.installed = this.detectStandalone();

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e as BeforeInstallPromptEvent;
      this.notify();
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.installed = true;
      this.notify();
    });

    const standaloneMql = window.matchMedia?.('(display-mode: standalone)');
    standaloneMql?.addEventListener?.('change', (ev) => {
      if (ev.matches) {
        this.installed = true;
        this.deferredPrompt = null;
        this.notify();
      }
    });

    if (
      'serviceWorker' in navigator &&
      (window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
    ) {
      try {
        registerSW({
          immediate: true,
          onRegisteredSW: (_swUrl, reg) => {
            this.swRegistered = true;
            if (reg) {
              void reg.update().catch(() => undefined);
            }
            this.notify();
          },
          onRegisterError: () => {
            this.swRegistered = false;
          },
        });
      } catch {
        this.swRegistered = false;
      }
    }
  }

  private detectStandalone(): boolean {
    if (typeof window === 'undefined') return false;
    const mqlStandalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
    const mqlFullscreen = window.matchMedia?.('(display-mode: fullscreen)').matches ?? false;
    const mqlMinimal = window.matchMedia?.('(display-mode: minimal-ui)').matches ?? false;
    const iosStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    return mqlStandalone || mqlFullscreen || mqlMinimal || iosStandalone;
  }

  public get isInstalled(): boolean {
    return this.installed || this.detectStandalone();
  }

  public get canPromptNative(): boolean {
    return !this.isInstalled && this.deferredPrompt !== null;
  }

  public get isSwReady(): boolean {
    return this.swRegistered;
  }

  public get isIos(): boolean {
    const ua = navigator.userAgent || '';
    const isAppleTouch = /iphone|ipad|ipod/i.test(ua);
    const isIpadDesktopUa = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    return isAppleTouch || isIpadDesktopUa;
  }

  public get isAndroid(): boolean {
    return /android/i.test(navigator.userAgent || '');
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) {
      fn();
    }
  }

  public async triggerInstall(): Promise<PwaInstallOutcome> {
    if (this.isInstalled) return 'already-installed';
    if (!this.deferredPrompt) return 'manual-guide';

    const promptEvent = this.deferredPrompt;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      this.deferredPrompt = null;
      if (choice.outcome === 'accepted') {
        this.installed = true;
      }
      this.notify();
      return choice.outcome;
    } catch {
      return 'manual-guide';
    }
  }
}

export const pwaManager = new PwaInstallManager();
