export interface InputSnapshot {
  moveX: number; // -1..1
  aimY: number; // -1 (up) .. 1 (down)
  jumpHeld: boolean;
  jumpPressedBuffer: number; // seconds left in 120ms buffer
  dashPressed: boolean;
  slashPressed: boolean;
  spellAPressed: boolean;
  spellAHeld: boolean;
  spellBPressed: boolean;
  spellBHeld: boolean;
  fusionPressed: boolean;
  healHeld: boolean;
}

export class InputManager {
  private keys = new Set<string>();
  private jumpBufferTimer = 0;
  private dashQueued = false;
  private slashQueued = false;
  private spellAQueued = false;
  private spellBQueued = false;
  private fusionQueued = false;
  private touchJumpHeld = false;
  private touchHealHeld = false;
  private touchSpellAHeld = false;
  private touchSpellBHeld = false;

  // Floating Astral Compass virtual stick state
  private stickPointerId: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;
  private stickX = 0;
  private stickY = 0;

  public onQuickElementSelect?: (index: number) => void;
  public onUserGesture?: () => void;

  constructor() {
    this.bindKeyboard();
    this.bindTouchControls();
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      this.onUserGesture?.();

      const code = e.code;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        e.preventDefault();
      }
      if (!this.keys.has(code)) {
        if (code === 'Space' || code === 'KeyW' || code === 'ArrowUp') {
          if (code === 'Space') this.jumpBufferTimer = 0.12; // 120ms Jump Buffer (GDD 2.1)
        }
        if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyL') {
          this.dashQueued = true;
        }
        if (code === 'KeyZ' || code === 'KeyX') {
          this.slashQueued = true;
        }
        if (code === 'KeyQ' || code === 'KeyJ') {
          this.spellAQueued = true;
        }
        if (code === 'KeyE' || code === 'KeyK') {
          this.spellBQueued = true;
        }
        if (code === 'KeyR' || code === 'KeyU') {
          this.fusionQueued = true;
        }
        if (code.startsWith('Digit')) {
          const idx = Number(code.replace('Digit', '')) - 1;
          if (idx >= 0 && idx < 6) {
            this.onQuickElementSelect?.(idx);
          }
        }
      }
      this.keys.add(code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.stickX = 0;
      this.stickY = 0;
      this.touchJumpHeld = false;
      this.touchHealHeld = false;
      this.touchSpellAHeld = false;
      this.touchSpellBHeld = false;
    });

    // Desktop Left Click on Canvas = Wand Slash
    const stage = document.getElementById('game-stage');
    stage?.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button === 0) {
        this.onUserGesture?.();
        this.slashQueued = true;
      }
    });
  }

  private bindTouchControls(): void {
    const compassZone = document.getElementById('astral-compass-zone');
    const compassKnob = document.getElementById('astral-compass-knob');
    const maxRadius = 44;

    if (compassZone && compassKnob) {
      const updateStick = (clientX: number, clientY: number) => {
        const dx = clientX - this.stickOriginX;
        const dy = clientY - this.stickOriginY;
        const dist = Math.hypot(dx, dy);
        const clamped = Math.min(dist, maxRadius);
        const angle = Math.atan2(dy, dx);
        const cx = dist > 0.001 ? Math.cos(angle) * clamped : 0;
        const cy = dist > 0.001 ? Math.sin(angle) * clamped : 0;
        this.stickX = Math.abs(cx / maxRadius) > 0.16 ? cx / maxRadius : 0;
        this.stickY = Math.abs(cy / maxRadius) > 0.25 ? cy / maxRadius : 0;
        compassKnob.style.transform = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px)`;
      };

      compassZone.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.onUserGesture?.();
        this.stickPointerId = e.pointerId;
        const rect = compassZone.getBoundingClientRect();
        this.stickOriginX = rect.left + rect.width / 2;
        this.stickOriginY = rect.top + rect.height / 2;
        compassZone.setPointerCapture(e.pointerId);
        updateStick(e.clientX, e.clientY);
      });

      compassZone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this.stickPointerId) return;
        e.preventDefault();
        updateStick(e.clientX, e.clientY);
      });

      const resetStick = (e: PointerEvent) => {
        if (e.pointerId !== this.stickPointerId) return;
        this.stickPointerId = null;
        this.stickX = 0;
        this.stickY = 0;
        compassKnob.style.transform = 'translate(0px, 0px)';
      };
      compassZone.addEventListener('pointerup', resetStick);
      compassZone.addEventListener('pointercancel', resetStick);
    }

    // JRPG Action Arc buttons (supports Hold-to-Chant via pointer capture!)
    const bindBtn = (id: string, onDown: () => void, onUp?: () => void, capture = false) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onUserGesture?.();
        if (capture) {
          try {
            el.setPointerCapture(e.pointerId);
          } catch {
            // ignore capture errors on synthetic events
          }
        }
        el.classList.add('pressed');
        onDown();
      });
      const release = () => {
        el.classList.remove('pressed');
        onUp?.();
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      if (!capture) {
        el.addEventListener('pointerleave', release);
      }
    };

    bindBtn('btn-slash', () => {
      this.slashQueued = true;
    });
    bindBtn(
      'btn-jump',
      () => {
        this.touchJumpHeld = true;
        this.jumpBufferTimer = 0.12;
      },
      () => {
        this.touchJumpHeld = false;
      },
      true,
    );
    bindBtn('btn-dash', () => {
      this.dashQueued = true;
    });
    bindBtn(
      'btn-spell-a',
      () => {
        this.spellAQueued = true;
        this.touchSpellAHeld = true;
      },
      () => {
        this.touchSpellAHeld = false;
      },
      true,
    );
    bindBtn(
      'btn-spell-b',
      () => {
        this.spellBQueued = true;
        this.touchSpellBHeld = true;
      },
      () => {
        this.touchSpellBHeld = false;
      },
      true,
    );
    bindBtn('btn-fusion', () => {
      this.fusionQueued = true;
    });
    bindBtn(
      'btn-heal',
      () => {
        this.touchHealHeld = true;
      },
      () => {
        this.touchHealHeld = false;
      },
      true,
    );
  }

  public sample(dt: number): InputSnapshot {
    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }

    let kbX = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kbX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kbX += 1;

    let kbY = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) kbY -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) kbY += 1;

    const moveX = Math.abs(this.stickX) > 0.05 ? this.stickX : kbX;
    const aimY = Math.abs(this.stickY) > 0.25 ? this.stickY : kbY;

    const snap: InputSnapshot = {
      moveX,
      aimY,
      jumpHeld: this.keys.has('Space') || this.touchJumpHeld,
      jumpPressedBuffer: this.jumpBufferTimer,
      dashPressed: this.dashQueued,
      slashPressed: this.slashQueued,
      spellAPressed: this.spellAQueued,
      spellAHeld: this.keys.has('KeyQ') || this.keys.has('KeyJ') || this.touchSpellAHeld,
      spellBPressed: this.spellBQueued,
      spellBHeld: this.keys.has('KeyE') || this.keys.has('KeyK') || this.touchSpellBHeld,
      fusionPressed: this.fusionQueued,
      healHeld: this.keys.has('KeyF') || this.touchHealHeld,
    };

    this.dashQueued = false;
    this.slashQueued = false;
    this.spellAQueued = false;
    this.spellBQueued = false;
    this.fusionQueued = false;

    return snap;
  }

  public consumeJumpBuffer(): void {
    this.jumpBufferTimer = 0;
  }
}
