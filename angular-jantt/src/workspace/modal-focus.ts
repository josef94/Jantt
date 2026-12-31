import { Directive, ElementRef, HostListener, OnDestroy, afterNextRender, inject } from '@angular/core';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Traps Tab/Shift+Tab focus within a modal dialog/drawer, moves initial focus inside,
 * and restores focus to the triggering element when closed.
 */
@Directive({
  selector: '[wsModalFocusTrap]',
  standalone: true
})
export class ModalFocusTrapDirective implements OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly returnFocusTo: HTMLElement | null =
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  constructor() {
    afterNextRender(() => {
      const el = this.host.nativeElement;
      if (!el.hasAttribute('tabindex')) {
        el.setAttribute('tabindex', '-1');
      }
      if (!el.contains(document.activeElement)) {
        const first = el.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        (first ?? el).focus();
      }
    });
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const el = this.host.nativeElement;
    // Only trap for the topmost open modal
    const modals = document.querySelectorAll('[aria-modal="true"]');
    if (modals.length > 0 && modals[modals.length - 1] !== el) return;

    const focusables = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    if (focusables.length === 0) {
      event.preventDefault();
      el.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;

    if (event.shiftKey) {
      if (!active || active === first || !el.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !el.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  ngOnDestroy(): void {
    const target = this.returnFocusTo;
    if (target && target.isConnected) {
      queueMicrotask(() => target.focus());
    }
  }
}
