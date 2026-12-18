import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { ProjectPlan, ProjectTask } from 'ngx-jantt';

interface KanbanColumnDef {
  id: 'not-started' | 'in-progress' | 'blocked' | 'completed';
  label: string;
  accent: string;
}

const COLUMNS: KanbanColumnDef[] = [
  { id: 'not-started', label: 'Nicht gestartet', accent: '#64748B' },
  { id: 'in-progress', label: 'In Arbeit', accent: '#036A9E' },
  { id: 'blocked', label: 'Blockiert', accent: '#B42335' },
  { id: 'completed', label: 'Abgeschlossen', accent: '#059669' }
];

@Component({
  selector: 'app-kanban-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ws-kanban" data-testid="ws-kanban-view">
      @for (col of columns; track col.id) {
        <section
          class="ws-kanban-col"
          [class.is-drag-over]="dragOverCol() === col.id"
          [attr.data-testid]="'kanban-col-' + col.id"
          (dragover)="onDragOver($event, col.id)"
          (dragleave)="onDragLeave($event, col.id)"
          (drop)="onDrop($event, col.id)"
        >
          <header class="ws-kanban-col-head">
            <span class="ws-kanban-dot" [style.background]="col.accent"></span>
            <h3>{{ col.label }}</h3>
            <span class="ws-kanban-count">{{ tasksByStatus()[col.id].length }}</span>
          </header>

          <div class="ws-kanban-cards">
            @for (task of tasksByStatus()[col.id]; track task.id) {
              <article
                class="ws-kanban-card"
                [attr.draggable]="!readOnly()"
                [attr.data-testid]="'kanban-card-' + task.id"
                (dragstart)="onDragStart($event, task.id)"
              >
                <div class="ws-kanban-card-bar" [style.background]="task.color || col.accent"></div>
                <div class="ws-kanban-card-body">
                  <div class="ws-kanban-card-top">
                    <span class="ws-mono-id">{{ task.id }}</span>
                    @if (task.locked) {
                      <span class="ws-chip ws-chip-warn">Gesperrt</span>
                    }
                  </div>
                  <button
                    type="button"
                    class="ws-kanban-card-title ws-task-title-btn"
                    [attr.data-testid]="'kanban-open-' + task.id"
                    (click)="taskSelect.emit(task.id)"
                  >
                    {{ task.title }}
                  </button>
                  <div class="ws-kanban-card-meta">
                    <span>{{ task.start }} → {{ task.end }}</span>
                    @if (task.assignee) {
                      <span>· {{ task.assignee }}</span>
                    }
                  </div>
                  @if (typeof task.progress === 'number') {
                    <div class="ws-progress-track">
                      <div
                        class="ws-progress-fill"
                        [style.width.%]="Math.round(task.progress * 100)"
                        [style.background]="task.color || col.accent"
                      ></div>
                    </div>
                  }
                  @if (!readOnly()) {
                    <div class="ws-kanban-card-actions">
                      <label class="sr-only" [attr.for]="'kanban-status-' + task.id">Status</label>
                      <select
                        [id]="'kanban-status-' + task.id"
                        class="ws-mini-select"
                        [value]="normalizeStatus(task.status)"
                        (change)="moveTask(task.id, $any($event.target).value)"
                      >
                        @for (opt of columns; track opt.id) {
                          <option
                            [value]="opt.id"
                            [selected]="normalizeStatus(task.status) === opt.id"
                          >
                            {{ opt.label }}
                          </option>
                        }
                      </select>
                    </div>
                  }
                </div>
              </article>
            } @empty {
              <p class="ws-empty-col">Keine Aufgaben</p>
            }
          </div>
        </section>
      }
    </div>
  `
})
export class KanbanViewComponent {
  readonly plan = input.required<ProjectPlan>();
  readonly readOnly = input<boolean>(false);
  readonly planChange = output<ProjectPlan>();
  readonly taskSelect = output<string>();

  readonly columns = COLUMNS;
  readonly Math = Math;
  readonly dragOverCol = signal<string | null>(null);
  private draggingTaskId: string | null = null;

  readonly tasksByStatus = computed(() => {
    const grouped: Record<KanbanColumnDef['id'], ProjectTask[]> = {
      'not-started': [],
      'in-progress': [],
      blocked: [],
      completed: []
    };
    for (const task of this.plan().tasks) {
      grouped[this.normalizeStatus(task.status)].push(task);
    }
    return grouped;
  });

  normalizeStatus(raw: string | undefined): KanbanColumnDef['id'] {
    if (raw === 'in-progress' || raw === 'blocked' || raw === 'completed') {
      return raw;
    }
    return 'not-started';
  }

  onDragStart(event: DragEvent, taskId: string): void {
    if (this.readOnly()) return;
    this.draggingTaskId = taskId;
    event.dataTransfer?.setData('text/plain', taskId);
  }

  onDragOver(event: DragEvent, colId: string): void {
    if (this.readOnly()) return;
    event.preventDefault();
    this.dragOverCol.set(colId);
  }

  onDragLeave(event: DragEvent, colId: string): void {
    const current = event.currentTarget as HTMLElement | null;
    const related = event.relatedTarget as Node | null;
    if (current && related && current.contains(related)) {
      return;
    }
    if (this.dragOverCol() === colId) {
      this.dragOverCol.set(null);
    }
  }

  onDrop(event: DragEvent, targetStatus: KanbanColumnDef['id']): void {
    event.preventDefault();
    this.dragOverCol.set(null);
    if (this.readOnly()) return;
    const taskId = this.draggingTaskId || event.dataTransfer?.getData('text/plain');
    this.draggingTaskId = null;
    if (taskId) {
      this.moveTask(taskId, targetStatus);
    }
  }

  moveTask(taskId: string, nextStatus: KanbanColumnDef['id']): void {
    if (this.readOnly()) return;
    const current = this.plan();
    const target = current.tasks.find((t) => t.id === taskId);
    if (!target || this.normalizeStatus(target.status) === nextStatus) return;

    const draft = structuredClone(current);
    const task = draft.tasks.find((t) => t.id === taskId);
    if (!task) return;
    task.status = nextStatus;
    if (nextStatus === 'not-started') {
      task.progress = 0;
    } else if (nextStatus === 'completed') {
      task.progress = 1;
    } else if (nextStatus === 'in-progress') {
      if (!task.progress || task.progress === 0) {
        task.progress = 0.25;
      } else if (task.progress >= 1) {
        task.progress = 0.5;
      }
    }
    this.planChange.emit(draft);
  }
}
