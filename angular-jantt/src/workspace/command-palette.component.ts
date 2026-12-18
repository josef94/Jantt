import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { ProjectPlan } from 'ngx-jantt';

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
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ws-modal-backdrop" (click)="closed.emit()">
      <div
        class="ws-palette-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Befehlspalette"
        data-testid="ws-command-palette"
        (click)="$event.stopPropagation()"
        (keydown.escape)="closed.emit()"
      >
        <div class="ws-palette-search">
          <span class="ws-small">⌘K</span>
          <input
            type="text"
            class="ws-palette-input"
            placeholder="Befehl, Ansicht, Projektplan oder Aufgabe suchen…"
            [value]="query()"
            (input)="query.set($any($event.target).value)"
            (keydown.enter)="runFirst()"
            autofocus
          />
          <button type="button" class="ws-btn ws-btn-sm" (click)="closed.emit()">Esc</button>
        </div>

        <div class="ws-palette-list">
          @for (cmd of filtered(); track cmd.id) {
            <button type="button" class="ws-palette-item" (click)="execute(cmd)">
              <span class="ws-palette-group">{{ cmd.group }}</span>
              <strong class="ws-palette-label">{{ cmd.label }}</strong>
              @if (cmd.hint) {
                <span class="ws-muted ws-small">{{ cmd.hint }}</span>
              }
            </button>
          } @empty {
            <p class="ws-muted ws-small" style="padding: 16px;">Keine passenden Befehle oder Aufgaben gefunden.</p>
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

  readonly query = signal('');

  readonly allCommands = computed<PaletteCommand[]>(() => {
    const taskCmds: PaletteCommand[] = this.plan().tasks.map((t) => ({
      id: `task-${t.id}`,
      group: 'Aufgabe',
      label: `${t.id} — ${t.title}`,
      hint: `${t.start} → ${t.end}`,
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

  execute(cmd: PaletteCommand): void {
    this.closed.emit();
    cmd.action();
  }

  runFirst(): void {
    const first = this.filtered()[0];
    if (first) this.execute(first);
  }
}
