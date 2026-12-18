import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal } from '@angular/core';
import { calculateCriticalPath } from '@jantt/core';
import { toJantt, type ProjectPlan, type ProjectTask } from 'ngx-jantt';

@Component({
  selector: 'app-tasks-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ws-panel" data-testid="ws-tasks-view">
      <div class="ws-tasks-toolbar">
        <input
          type="search"
          class="ws-search-input"
          placeholder="Aufgaben filtern (Titel, ID, Kategorie, Verantwortliche)…"
          data-testid="ws-tasks-search"
          [value]="query()"
          (input)="query.set($any($event.target).value)"
        />
        <div class="ws-chip-row">
          <button
            type="button"
            class="ws-filter-pill"
            [class.is-active]="selectedCategory() === 'all'"
            (click)="selectedCategory.set('all')"
          >
            Alle ({{ plan().tasks.length }})
          </button>
          @for (cat of categories(); track cat) {
            <button
              type="button"
              class="ws-filter-pill"
              [class.is-active]="selectedCategory() === cat"
              (click)="selectedCategory.set(cat)"
            >
              {{ cat }}
            </button>
          }
        </div>
      </div>

      <div class="ws-table-wrap">
        <table class="ws-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Aufgabe</th>
              <th>Kategorie</th>
              <th>Zeitraum</th>
              <th>Dauer</th>
              <th>Vorgänger</th>
              <th>Status</th>
              <th>Fortschritt</th>
              <th>Budget (Plan / Ist)</th>
            </tr>
          </thead>
          <tbody>
            @for (task of filteredTasks(); track task.id) {
              <tr>
                <td><span class="ws-mono-id">{{ task.id }}</span></td>
                <td>
                  <div class="ws-task-cell">
                    <span class="ws-color-dot" [style.background]="task.color || '#036A9E'"></span>
                    <button
                      type="button"
                      class="ws-task-title-btn"
                      [attr.data-testid]="'tasks-open-' + task.id"
                      (click)="taskSelect.emit(task.id)"
                    >
                      <strong>{{ task.title }}</strong>
                    </button>
                    @if (criticalIds().has(task.id)) {
                      <span class="ws-chip ws-chip-critical">Kritisch</span>
                    }
                    @if (task.locked) {
                      <span class="ws-chip ws-chip-warn">Gesperrt</span>
                    }
                  </div>
                </td>
                <td>{{ task.category || '–' }}</td>
                <td class="ws-nowrap">{{ task.start }} → {{ task.end }}</td>
                <td>{{ durationDays(task) }} T</td>
                <td>{{ predecessorsFor(task.id) }}</td>
                <td>
                  <select
                    class="ws-mini-select"
                    [disabled]="readOnly()"
                    [value]="task.status || 'not-started'"
                    (change)="updateStatus(task.id, $any($event.target).value)"
                  >
                    <option value="not-started" [selected]="(task.status || 'not-started') === 'not-started'">Nicht gestartet</option>
                    <option value="in-progress" [selected]="task.status === 'in-progress'">In Arbeit</option>
                    <option value="blocked" [selected]="task.status === 'blocked'">Blockiert</option>
                    <option value="completed" [selected]="task.status === 'completed'">Abgeschlossen</option>
                  </select>
                </td>
                <td>
                  <div class="ws-progress-cell">
                    <span>{{ Math.round((task.progress ?? 0) * 100) }}%</span>
                  </div>
                </td>
                <td class="ws-nowrap">
                  @if (task.estimatedCost !== undefined || task.actualCost !== undefined) {
                    {{ formatCurrency(task.estimatedCost ?? 0) }} / {{ formatCurrency(task.actualCost ?? 0) }}
                  } @else {
                    –
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="9" class="ws-empty-col">Keine passenden Aufgaben gefunden.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  `
})
export class TasksViewComponent {
  readonly plan = input.required<ProjectPlan>();
  readonly readOnly = input<boolean>(false);
  readonly planChange = output<ProjectPlan>();
  readonly taskSelect = output<string>();

  readonly Math = Math;
  readonly query = signal('');
  readonly selectedCategory = signal('all');

  readonly categories = computed(() => {
    const set = new Set<string>();
    for (const t of this.plan().tasks) {
      if (t.category) set.add(t.category);
    }
    return Array.from(set);
  });

  private lastPlanId: string | null = null;

  constructor() {
    effect(() => {
      const currentPlan = this.plan();
      const cats = this.categories();
      if (this.lastPlanId !== null && this.lastPlanId !== currentPlan.id) {
        this.selectedCategory.set('all');
        this.query.set('');
      } else {
        const activeCat = this.selectedCategory();
        if (activeCat !== 'all' && !cats.includes(activeCat)) {
          this.selectedCategory.set('all');
        }
      }
      this.lastPlanId = currentPlan.id;
    });
  }

  readonly criticalIds = computed(() => {
    const jantt = toJantt(this.plan());
    try {
      const cpm = calculateCriticalPath(jantt.tasks, {
        defaultGapDays: this.plan().meta.defaultGapDays ?? 1,
        targetDate: this.plan().meta.end
      });
      return cpm.criticalTaskIds;
    } catch {
      return new Set<string>();
    }
  });

  readonly filteredTasks = computed(() => {
    const q = this.query().trim().toLowerCase();
    const cat = this.selectedCategory();
    return this.plan().tasks.filter((t) => {
      if (cat !== 'all' && t.category !== cat) return false;
      if (!q) return true;
      return (
        t.id.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        (t.category ?? '').toLowerCase().includes(q) ||
        (t.assignee ?? '').toLowerCase().includes(q)
      );
    });
  });

  durationDays(task: ProjectTask): number {
    const s = Date.parse(`${task.start}T00:00:00Z`);
    const e = Date.parse(`${task.end}T00:00:00Z`);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 0;
    return Math.round((e - s) / 86_400_000) + 1;
  }

  predecessorsFor(taskId: string): string {
    const preds = this.plan().links.filter((l) => l.target === taskId).map((l) => l.source);
    return preds.length > 0 ? preds.join(', ') : '–';
  }

  formatCurrency(value: number): string {
    return `${value.toLocaleString('de-AT')} €`;
  }

  updateStatus(taskId: string, nextStatus: string): void {
    if (this.readOnly()) return;
    const draft = structuredClone(this.plan());
    const t = draft.tasks.find((item) => item.id === taskId);
    if (!t) return;
    t.status = nextStatus;
    if (nextStatus === 'not-started') {
      t.progress = 0;
    } else if (nextStatus === 'completed') {
      t.progress = 1;
    } else if (nextStatus === 'in-progress') {
      if (!t.progress || t.progress === 0) {
        t.progress = 0.25;
      } else if (t.progress >= 1) {
        t.progress = 0.5;
      }
    }
    this.planChange.emit(draft);
  }
}
