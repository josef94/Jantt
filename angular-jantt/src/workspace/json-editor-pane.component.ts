import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal } from '@angular/core';
import { checkProject, type ProjectPlan } from 'ngx-jantt';

@Component({
  selector: 'app-json-editor-pane',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="ws-json-pane" data-testid="ws-json-pane">
      <div class="ws-json-head">
        <div class="ws-json-title-row">
          <strong>Deklaratives Plan-JSON</strong>
          @if (readOnly() && !isDirty()) {
            <span class="ws-chip ws-chip-warn" data-testid="ws-json-readonly">Nur Lesen</span>
          } @else if (validation().ok) {
            <span class="ws-chip ws-chip-ok" data-testid="ws-json-valid">Gültig</span>
          } @else {
            <span class="ws-chip ws-chip-critical" data-testid="ws-json-invalid">Fehler</span>
          }
        </div>
        <div class="ws-json-actions">
          <button type="button" class="ws-btn-sm" (click)="formatJson()">Format</button>
          <button
            type="button"
            class="ws-btn-sm ws-btn-primary"
            data-testid="ws-json-apply"
            [disabled]="readOnly() || !validation().ok || !isDirty()"
            (click)="applyJson()"
          >
            Übernehmen
          </button>
        </div>
      </div>

      @if (!validation().ok && !(readOnly() && !isDirty())) {
        <div class="ws-json-error" role="alert" data-testid="ws-json-error">{{ validation().message }}</div>
      }

      <textarea
        class="ws-json-textarea"
        spellcheck="false"
        aria-label="Deklaratives Plan-JSON bearbeiten"
        data-testid="ws-json-textarea"
        [readonly]="readOnly()"
        [value]="text()"
        (input)="onTextChange($any($event.target).value)"
      ></textarea>
    </aside>
  `
})
export class JsonEditorPaneComponent {
  readonly plan = input.required<ProjectPlan>();
  readonly readOnly = input<boolean>(false);
  readonly planChange = output<ProjectPlan>();

  readonly text = signal('');
  readonly isDirty = signal(false);

  constructor() {
    effect(() => {
      const serialized = JSON.stringify(this.plan(), null, 2);
      this.text.set(serialized);
      this.isDirty.set(false);
    });
  }

  readonly validation = computed<{ ok: boolean; plan?: ProjectPlan; message?: string }>(() => {
    if (this.readOnly() && !this.isDirty()) {
      return { ok: true, plan: this.plan() };
    }
    try {
      const parsed = JSON.parse(this.text()) as ProjectPlan;
      if (parsed.id !== this.plan().id) {
        return {
          ok: false,
          message: `Plan-ID "${this.plan().id}" darf im JSON-Editor nicht geändert werden.`
        };
      }
      const check = checkProject(parsed, this.plan(), undefined, {
        autoResolve: true,
        rejectUnsupported: true
      });
      if (!check.ok) {
        return { ok: false, message: check.reason || 'Regelverstoß im JSON.' };
      }
      return { ok: true, plan: check.plan };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Ungültige JSON-Syntax.'
      };
    }
  });

  onTextChange(val: string): void {
    this.text.set(val);
    this.isDirty.set(true);
  }

  formatJson(): void {
    try {
      const parsed = JSON.parse(this.text());
      this.text.set(JSON.stringify(parsed, null, 2));
    } catch {
      // Keep raw text when syntax is invalid
    }
  }

  applyJson(): void {
    if (this.readOnly()) return;
    const val = this.validation();
    if (!val.ok || !val.plan) return;
    const base = this.plan();
    this.isDirty.set(false);
    this.planChange.emit({
      ...val.plan,
      id: base.id,
      revision: base.revision
    });
  }
}
