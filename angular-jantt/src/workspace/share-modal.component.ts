import { ChangeDetectionStrategy, Component, OnDestroy, computed, input, output, signal } from '@angular/core';
import { compressPlanToUrlPayload } from '@jantt/core';
import { toJantt, type ProjectPlan } from 'ngx-jantt';

@Component({
  selector: 'app-share-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ws-modal-backdrop" (click)="closed.emit()">
      <div
        class="ws-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Plan teilen und einbetten"
        data-testid="ws-share-modal"
        (click)="$event.stopPropagation()"
        (keydown.escape)="closed.emit()"
      >
        <div class="ws-modal-head">
          <h3>Plan teilen &amp; einbetten</h3>
          <button type="button" class="ws-btn ws-btn-sm" (click)="closed.emit()">Schließen</button>
        </div>

        <div class="ws-modal-section">
          <label class="ws-small"><strong>Komprimierter Schnappschuss-Link (#data=...)</strong></label>
          <p class="ws-muted ws-small">
            Enthält eine komprimierte Nur-Lese-Kopie direkt in der URL (clientseitig über &#64;jantt/core).
          </p>
          <div class="ws-copy-row">
            <input type="text" readonly class="ws-search-input ws-mono" [value]="shareUrl()" />
            <button type="button" class="ws-btn ws-btn-primary ws-btn-sm" (click)="copy(shareUrl(), 'url')">
              {{ copiedKey() === 'url' ? '✓ Kopiert' : 'Link kopieren' }}
            </button>
          </div>
        </div>

        <div class="ws-modal-section">
          <label class="ws-small"><strong>Angular Einbaubeispiel (ngx-jantt)</strong></label>
          <textarea rows="5" readonly class="ws-textarea ws-mono">{{ angularSnippet }}</textarea>
          <div class="ws-copy-actions">
            <button type="button" class="ws-btn ws-btn-sm" (click)="copy(angularSnippet, 'ngx')">
              {{ copiedKey() === 'ngx' ? '✓ Snippet kopiert' : 'Angular-Code kopieren' }}
            </button>
            <button type="button" class="ws-btn ws-btn-sm" (click)="copy(jsonText(), 'json')">
              {{ copiedKey() === 'json' ? '✓ JSON kopiert' : 'Plan-JSON kopieren' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  `
})
export class ShareModalComponent implements OnDestroy {
  readonly plan = input.required<ProjectPlan>();
  readonly closed = output<void>();

  readonly copiedKey = signal<string | null>(null);
  private copyTimer: ReturnType<typeof setTimeout> | null = null;

  readonly angularSnippet = `import { NgxJanttComponent } from 'ngx-jantt';\n\n<ngx-jantt [(plan)]="plan" [theme]="'swiss-light'" />`;

  readonly jsonText = computed(() => JSON.stringify(this.plan(), null, 2));

  readonly shareUrl = computed(() => {
    try {
      const encoded = compressPlanToUrlPayload(toJantt(this.plan()));
      const base =
        typeof window !== 'undefined'
          ? `${window.location.origin}${window.location.pathname}`
          : 'http://localhost:4200/';
      return `${base}#data=${encoded}`;
    } catch {
      return typeof window !== 'undefined' ? window.location.href : 'http://localhost:4200/';
    }
  });

  ngOnDestroy(): void {
    if (this.copyTimer !== null) {
      clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
  }

  async copy(text: string, key: string): Promise<void> {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        this.copiedKey.set(key);
        if (this.copyTimer !== null) clearTimeout(this.copyTimer);
        this.copyTimer = setTimeout(() => {
          this.copiedKey.set(null);
          this.copyTimer = null;
        }, 1800);
      }
    } catch {
      // ignore clipboard error
    }
  }
}
