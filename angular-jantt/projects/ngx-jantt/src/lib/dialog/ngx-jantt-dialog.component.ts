import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild
} from '@angular/core';
import type { ProjectTask } from '../contracts/project-plan';

export interface TaskDialogSaveEvent {
  mode: 'create' | 'edit';
  task: ProjectTask;
  predecessorIds: string[];
}

const COLOR_SWATCHES = [
  '#13796C',
  '#365DC3',
  '#B45309',
  '#2563EB',
  '#7C3AED',
  '#059669',
  '#E11D48',
  '#0F766E'
];

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

@Component({
  selector: 'ngx-jantt-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="ngx-jantt-dialog-backdrop"
      data-testid="ngx-jantt-dialog-backdrop"
      (click)="onBackdropClick($event)"
      (keydown)="onDialogKeydown($event)"
    >
      <div
        #dialogEl
        class="ngx-jantt-dialog"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="mode() === 'create' ? 'Neue Aufgabe anlegen' : 'Aufgabe bearbeiten'"
        data-testid="ngx-jantt-dialog"
        (click)="$event.stopPropagation()"
      >
        <div class="ngx-jantt-dialog-header">
          <h3>{{ mode() === 'create' ? 'Neue Aufgabe' : 'Aufgabendetails' }}</h3>
          <button
            type="button"
            class="ngx-jantt-btn"
            aria-label="Dialog schließen"
            data-testid="ngx-jantt-dialog-close"
            (click)="onCancel()"
          >
            ✕
          </button>
        </div>

        @if (displayedError()) {
          <div class="ngx-jantt-banner ngx-jantt-banner-error" role="alert" data-testid="ngx-jantt-dialog-error">
            <span>{{ displayedError() }}</span>
          </div>
        }

        <form (submit)="onSubmit($event)" novalidate>
          <div class="ngx-jantt-field">
            <label for="ngx-jantt-task-title">Titel</label>
            <input
              #titleInput
              id="ngx-jantt-task-title"
              data-testid="ngx-jantt-input-title"
              type="text"
              [value]="title()"
              [disabled]="readOnly()"
              (input)="onTitleInput($any($event.target).value)"
            />
          </div>

          <div class="ngx-jantt-row-2" style="margin-top: 12px;">
            <div class="ngx-jantt-field">
              <label for="ngx-jantt-task-start">Startdatum</label>
              <input
                id="ngx-jantt-task-start"
                data-testid="ngx-jantt-input-start"
                type="date"
                [value]="start()"
                [disabled]="readOnly() || locked()"
                (input)="start.set($any($event.target).value)"
              />
            </div>
            <div class="ngx-jantt-field">
              <label for="ngx-jantt-task-end">Enddatum</label>
              <input
                id="ngx-jantt-task-end"
                data-testid="ngx-jantt-input-end"
                type="date"
                [value]="end()"
                [disabled]="readOnly() || locked()"
                (input)="end.set($any($event.target).value)"
              />
            </div>
          </div>

          <div class="ngx-jantt-row-2" style="margin-top: 12px;">
            <div class="ngx-jantt-field">
              <label for="ngx-jantt-task-status">Status</label>
              <select
                id="ngx-jantt-task-status"
                data-testid="ngx-jantt-input-status"
                [value]="status()"
                [disabled]="readOnly()"
                (change)="status.set($any($event.target).value)"
              >
                <option value="not-started">Nicht gestartet</option>
                <option value="in-progress">In Arbeit</option>
                <option value="blocked">Blockiert</option>
                <option value="completed">Abgeschlossen</option>
              </select>
            </div>
            <div class="ngx-jantt-field">
              <label for="ngx-jantt-task-progress">Fortschritt ({{ progressPercent() }}%)</label>
              <input
                id="ngx-jantt-task-progress"
                data-testid="ngx-jantt-input-progress"
                type="range"
                min="0"
                max="100"
                step="5"
                [value]="progressPercent()"
                [disabled]="readOnly()"
                (input)="progressPercent.set(+$any($event.target).value)"
              />
            </div>
          </div>

          <div class="ngx-jantt-field" style="margin-top: 12px;">
            <label for="ngx-jantt-task-color">Balkenfarbe</label>
            <div class="ngx-jantt-color-row">
              @for (swatch of swatches; track swatch) {
                <button
                  type="button"
                  class="ngx-jantt-color-swatch"
                  [class.is-selected]="color().toLowerCase() === swatch.toLowerCase()"
                  [style.backgroundColor]="swatch"
                  [disabled]="readOnly()"
                  [attr.aria-label]="'Farbe ' + swatch"
                  [attr.data-testid]="'ngx-jantt-swatch-' + swatch.slice(1)"
                  (click)="color.set(swatch)"
                ></button>
              }
              <input
                id="ngx-jantt-task-color"
                data-testid="ngx-jantt-input-color"
                type="color"
                [value]="color()"
                [disabled]="readOnly()"
                (input)="color.set($any($event.target).value)"
              />
            </div>
          </div>

          <div class="ngx-jantt-field" style="margin-top: 12px;">
            <label>Vorgänger (Ende-Anfang)</label>
            <div class="ngx-jantt-predecessors" data-testid="ngx-jantt-predecessors">
              @for (candidate of availablePredecessors(); track candidate.id) {
                <label class="ngx-jantt-predecessor-item">
                  <input
                    type="checkbox"
                    [checked]="isPredecessorSelected(candidate.id)"
                    [disabled]="readOnly()"
                    [attr.data-testid]="'ngx-jantt-pred-' + candidate.id"
                    (change)="togglePredecessor(candidate.id, $any($event.target).checked)"
                  />
                  <span>{{ candidate.title }} ({{ candidate.id }})</span>
                </label>
              } @empty {
                <span>Keine weiteren Aufgaben vorhanden.</span>
              }
            </div>
          </div>

          <label class="ngx-jantt-checkbox-row" style="margin-top: 12px;">
            <input
              type="checkbox"
              data-testid="ngx-jantt-input-locked"
              [checked]="locked()"
              [disabled]="readOnly() || !canEditLocks()"
              (change)="locked.set($any($event.target).checked)"
            />
            <span>
              Termin gesperrt (darf nicht automatisch verschoben werden)
              @if (!canEditLocks() && !readOnly()) {
                <small style="color: #64748b;"> – nur mit Sperrberechtigung änderbar</small>
              }
            </span>
          </label>

          <div class="ngx-jantt-dialog-actions" style="margin-top: 16px;">
            <button
              type="button"
              class="ngx-jantt-btn"
              data-testid="ngx-jantt-dialog-cancel"
              (click)="onCancel()"
            >
              {{ readOnly() ? 'Schließen' : 'Abbrechen' }}
            </button>
            @if (!readOnly()) {
              <button
                type="submit"
                class="ngx-jantt-btn ngx-jantt-btn-primary"
                data-testid="ngx-jantt-dialog-save"
              >
                Speichern
              </button>
            }
          </div>
        </form>
      </div>
    </div>
  `
})
export class NgxJanttDialogComponent {
  readonly mode = input.required<'create' | 'edit'>();
  readonly task = input.required<ProjectTask>();
  readonly availablePredecessors = input<ProjectTask[]>([]);
  readonly initialPredecessorIds = input<string[]>([]);
  readonly readOnly = input<boolean>(false);
  readonly canEditLocks = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);

  readonly saved = output<TaskDialogSaveEvent>();
  readonly cancelled = output<void>();

  readonly swatches = COLOR_SWATCHES;
  readonly title = signal('');
  readonly start = signal('');
  readonly end = signal('');
  readonly status = signal<string>('not-started');
  readonly progressPercent = signal<number>(0);
  readonly color = signal('#2563EB');
  readonly locked = signal(false);
  readonly selectedPredecessors = signal<string[]>([]);
  readonly localError = signal<string | null>(null);

  readonly displayedError = computed(() => this.localError() || this.errorMessage());

  private readonly titleInputRef = viewChild<ElementRef<HTMLInputElement>>('titleInput');
  private readonly dialogElRef = viewChild<ElementRef<HTMLElement>>('dialogEl');

  constructor() {
    effect(() => {
      const current = this.task();
      this.title.set(current.title ?? '');
      this.start.set(current.start ?? '');
      this.end.set(current.end ?? '');
      this.status.set(current.status ?? 'not-started');
      this.progressPercent.set(
        typeof current.progress === 'number' ? Math.round(current.progress * 100) : 0
      );
      this.color.set(current.color || '#2563EB');
      this.locked.set(Boolean(current.locked));
      this.selectedPredecessors.set([...this.initialPredecessorIds()]);
      this.localError.set(null);
    });

    afterNextRender(() => {
      const titleEl = this.titleInputRef()?.nativeElement;
      if (titleEl && !titleEl.disabled) {
        titleEl.focus();
      } else {
        const firstFocusable = this.dialogElRef()?.nativeElement.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        firstFocusable?.focus();
      }
    });
  }

  onTitleInput(value: string): void {
    this.title.set(value);
    if (this.localError() && value.trim().length > 0) {
      this.localError.set(null);
    }
  }

  isPredecessorSelected(taskId: string): boolean {
    return this.selectedPredecessors().includes(taskId);
  }

  togglePredecessor(taskId: string, checked: boolean): void {
    if (this.readOnly()) return;
    const current = new Set(this.selectedPredecessors());
    if (checked) {
      current.add(taskId);
    } else {
      current.delete(taskId);
    }
    this.selectedPredecessors.set(Array.from(current));
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.onCancel();
    }
  }

  onDialogKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.onCancel();
      return;
    }

    if (event.key !== 'Tab') return;
    const dialogEl = this.dialogElRef()?.nativeElement;
    if (!dialogEl) return;

    const focusables = Array.from(dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    if (focusables.length === 0) return;

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;

    if (event.shiftKey) {
      if (!active || active === first || !dialogEl.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !dialogEl.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  onCancel(): void {
    this.cancelled.emit();
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    if (this.readOnly()) return;

    const trimmedTitle = this.title().trim();
    if (!trimmedTitle) {
      this.localError.set('Bitte einen Titel für die Aufgabe angeben.');
      this.titleInputRef()?.nativeElement?.focus();
      return;
    }

    this.localError.set(null);
    const base = this.task();
    const updated: ProjectTask = {
      ...base,
      title: trimmedTitle,
      start: this.start(),
      end: this.end(),
      color: this.color(),
      locked: this.canEditLocks() ? this.locked() : Boolean(base.locked)
    };
    if (base.status !== undefined || this.status() !== 'not-started') {
      updated.status = this.status();
    }
    if (base.progress !== undefined || this.progressPercent() > 0) {
      updated.progress = this.progressPercent() / 100;
    }

    this.saved.emit({
      mode: this.mode(),
      task: updated,
      predecessorIds: [...this.selectedPredecessors()]
    });
  }
}
