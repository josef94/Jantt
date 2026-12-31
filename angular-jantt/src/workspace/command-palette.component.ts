import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import type { ProjectPlan } from 'ngx-jantt';
import { I18nService } from '../i18n/i18n.service';
import { TranslatePipe } from '../i18n/t.pipe';
import { AutofocusDirective } from './autofocus.directive';
import { ModalFocusTrapDirective } from './modal-focus';

export interface PaletteCommand {
  id: string;
  group: string;
  label: string;
  hint?: string;
  action: () => void;
}

@Component({
  selector: 'app-command-palette',
  standalone: true,
  imports: [AutofocusDirective, ModalFocusTrapDirective, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .ws-palette-modal { width: 100%; max-width: 540px; border-radius: var(--ds-radius, 0); border: 1px solid var(--jantt-border); background: var(--ds-color-bg-raised, var(--jantt-surface-solid)); color: var(--jantt-text); box-shadow: var(--ds-shadow-overlay); overflow: hidden; }
    .ws-palette-search { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--jantt-border); background: var(--jantt-surface); }
    .ws-palette-input { flex: 1; border: none; background: transparent; color: var(--jantt-text); font-size: 14px; }
    .ws-palette-input:focus-visible { outline: var(--ds-focus-width, 2px) solid var(--ds-color-focus); outline-offset: 2px; }
    .ws-palette-list { max-height: 360px; overflow-y: auto; display: flex; flex-direction: column; }
    .ws-palette-item { display: flex; align-items: center; gap: 10px; padding: 9px 14px; border: none; border-bottom: 1px solid var(--jantt-border-subtle); background: transparent; color: var(--jantt-text); cursor: pointer; text-align: left; }
    .ws-palette-item:hover, .ws-palette-item.is-active { background: var(--jantt-surface-hover); }
    .ws-palette-item.is-active { box-shadow: inset 2px 0 0 var(--ds-color-border-selected); }
    .ws-palette-group { padding: 2px 7px; border-radius: var(--ds-radius, 0); font-size: 10px; font-weight: 700; background: var(--ds-color-bg-pressed); color: var(--jantt-text-muted); }
    .ws-palette-label { flex: 1; font-size: 13px; }
  `],
  template: `
    <div class="ws-modal-backdrop" (click)="closed.emit()">
      <div
        class="ws-palette-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ws-palette-heading"
        wsModalFocusTrap
        data-testid="ws-command-palette"
        (click)="$event.stopPropagation()"
        (keydown.escape)="closed.emit()"
      >
        <h2 id="ws-palette-heading" class="sr-only">{{ 'palette.ariaLabel' | t }}</h2>
        <div class="ws-palette-search">
          <span class="ws-small" aria-hidden="true">{{ 'common.ctrl' | t }}+K</span>
          <input
            type="text"
            class="ws-palette-input"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="ws-palette-listbox"
            [attr.aria-label]="'palette.placeholder' | t"
            [attr.aria-activedescendant]="activeOptionId()"
            [placeholder]="'palette.placeholder' | t"
            [value]="query()"
            (input)="onQueryInput($any($event.target).value)"
            (keydown)="onInputKeydown($event)"
            autofocus
          />
          <button type="button" class="ws-btn ws-btn-sm" [attr.aria-label]="'common.close' | t" (click)="closed.emit()">
            {{ 'common.close' | t }}
          </button>
        </div>

        <div id="ws-palette-listbox" class="ws-palette-list" role="listbox" [attr.aria-label]="'palette.ariaLabel' | t">
          @for (cmd of filtered(); track cmd.id; let i = $index) {
            <button
              type="button"
              role="option"
              [id]="'ws-palette-opt-' + cmd.id"
              class="ws-palette-item"
              [class.is-active]="i === activeIndex()"
              [attr.aria-selected]="i === activeIndex()"
              (mouseenter)="activeIndex.set(i)"
              (click)="execute(cmd)"
            >
              <span class="ws-palette-group">{{ cmd.group }}</span>
              <strong class="ws-palette-label">{{ cmd.label }}</strong>
              @if (cmd.hint) {
                <span class="ws-muted ws-small">{{ cmd.hint }}</span>
              }
            </button>
          } @empty {
            <p class="ws-muted ws-small" style="padding: 16px;">{{ 'palette.empty' | t }}</p>
          }
        </div>
      </div>
    </div>
  `
})
export class CommandPaletteComponent {
  readonly plan = input.required<ProjectPlan>();
  readonly extraCommands = input<PaletteCommand[]>([]);
  readonly selectTask = output<string>();
  readonly closed = output<void>();

  private readonly i18n = inject(I18nService);
  readonly query = signal('');
  readonly activeIndex = signal(0);

  readonly allCommands = computed<PaletteCommand[]>(() => {
    const groupTask = this.i18n.t('palette.groupTask');
    const taskCmds: PaletteCommand[] = this.plan().tasks.map((t) => ({
      id: `task-${t.id}`,
      group: groupTask,
      label: `${t.id} — ${t.title}`,
      hint: `${this.i18n.formatDate(t.start)} → ${this.i18n.formatDate(t.end)}`,
      action: () => this.selectTask.emit(t.id)
    }));
    return [...this.extraCommands(), ...taskCmds];
  });

  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const list = this.allCommands();
    if (!q) return list.slice(0, 18);
    return list
      .filter((c) => `${c.group} ${c.label} ${c.hint ?? ''}`.toLowerCase().includes(q))
      .slice(0, 18);
  });

  readonly activeOptionId = computed(() => {
    const list = this.filtered();
    if (list.length === 0) return null;
    const idx = Math.min(this.activeIndex(), list.length - 1);
    return `ws-palette-opt-${list[idx].id}`;
  });

  onQueryInput(value: string): void {
    this.query.set(value);
    this.activeIndex.set(0);
  }

  onInputKeydown(event: KeyboardEvent): void {
    const list = this.filtered();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (list.length > 0) this.activeIndex.update((i) => (i + 1) % list.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (list.length > 0) this.activeIndex.update((i) => (i - 1 + list.length) % list.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = list[Math.min(this.activeIndex(), Math.max(0, list.length - 1))];
      if (target) this.execute(target);
    }
  }

  execute(cmd: PaletteCommand): void {
    this.closed.emit();
    cmd.action();
  }

  runFirst(): void {
    const first = this.filtered()[0];
    if (first) this.execute(first);
  }
}
