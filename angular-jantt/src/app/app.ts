import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  effect,
  signal,
  viewChild
} from '@angular/core';
import { getAllThemes, getTheme } from '@jantt/core';
import {
  NgxJanttComponent,
  inspectPlanSupport,
  type JanttFailureEvent,
  type ProjectPlan,
  type ProjectTask
} from 'ngx-jantt';
import {
  ANDEN_SEILBAHN_PLAN_ID,
  MONTAGE_PLAN_ID,
  PROJEKTPLAN_ID,
  ROADMAP_PLAN_ID,
  UNSUPPORTED_PLAN_ID,
  createAllDemoPlans
} from '../demo/demo-plans';
import {
  LocalTestPlanStore,
  type SimulatedFaultMode
} from '../persistence/local-plan-store';
import { PlanStateController, type PlanStateSnapshot } from '../state/plan-state';
import {
  exportPlanContent,
  importPlanFromFileText,
  triggerFileDownload,
  type ExportFormat
} from '../workspace/interop.service';
import { KanbanViewComponent } from '../workspace/kanban-view.component';
import { TasksViewComponent } from '../workspace/tasks-view.component';
import { AnalyticsViewComponent } from '../workspace/analytics-view.component';
import { NotesViewComponent } from '../workspace/notes-view.component';
import { JsonEditorPaneComponent } from '../workspace/json-editor-pane.component';

export type WorkspaceView = 'gantt' | 'kanban' | 'tasks' | 'analytics' | 'notes';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    NgxJanttComponent,
    KanbanViewComponent,
    TasksViewComponent,
    AnalyticsViewComponent,
    NotesViewComponent,
    JsonEditorPaneComponent
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: '../app.html'
})
export class App implements OnInit, OnDestroy {
  readonly montagePlanId = MONTAGE_PLAN_ID;
  readonly projektplanId = PROJEKTPLAN_ID;
  readonly roadmapPlanId = ROADMAP_PLAN_ID;
  readonly andenSeilbahnPlanId = ANDEN_SEILBAHN_PLAN_ID;
  readonly unsupportedPlanId = UNSUPPORTED_PLAN_ID;

  readonly themes = getAllThemes();
  readonly activeView = signal<WorkspaceView>('gantt');
  readonly activeTheme = signal<string>('swiss-light');
  readonly showJsonPane = signal<boolean>(false);

  readonly selectedPlanId = signal<string>(MONTAGE_PLAN_ID);
  readonly manualReadOnly = signal<boolean>(false);
  readonly faultMode = signal<SimulatedFaultMode>('normal');
  readonly lastFailure = signal<JanttFailureEvent | null>(null);
  readonly lastSelectedTask = signal<ProjectTask | null>(null);
  readonly interopNotice = signal<string | null>(null);

  private readonly janttComp = viewChild<NgxJanttComponent>('janttComp');

  private readonly undoStack = signal<ProjectPlan[]>([]);
  private readonly redoStack = signal<ProjectPlan[]>([]);
  readonly canUndo = computed(() => this.undoStack().length > 0 && !this.effectiveReadOnly());
  readonly canRedo = computed(() => this.redoStack().length > 0 && !this.effectiveReadOnly());

  private readonly store = new LocalTestPlanStore(createAllDemoPlans);
  private readonly controller = new PlanStateController(this.store);
  readonly state = signal<PlanStateSnapshot>(this.controller.getState());

  readonly activePlan = computed(() => this.state().confirmedPlan);
  readonly effectiveReadOnly = computed(() => {
    const plan = this.activePlan();
    if (!plan) return true;
    return this.manualReadOnly() || this.state().saving || !inspectPlanSupport(plan).supported;
  });

  private unsubscribe: (() => void) | null = null;
  private initializedUrl = false;

  constructor() {
    effect(() => {
      const themeId = this.activeTheme();
      const view = this.activeView();
      const planId = this.selectedPlanId();
      this.applyDocumentTheme(themeId);
      if (this.initializedUrl) {
        this.syncUrlParams(planId, view, themeId);
      }
    });
  }

  ngOnInit(): void {
    const initialPlanId = this.readInitialUrlParams();
    this.initializedUrl = true;
    this.syncUrlParams(initialPlanId, this.activeView(), this.activeTheme());
    this.unsubscribe = this.controller.subscribe((next) => {
      this.state.set(next);
    });
    void this.selectPlan(initialPlanId);
  }

  ngOnDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  setView(view: WorkspaceView): void {
    this.activeView.set(view);
    if (view === 'gantt' && typeof window !== 'undefined') {
      queueMicrotask(() => window.dispatchEvent(new Event('resize')));
    }
  }

  setTheme(themeId: string): void {
    this.activeTheme.set(themeId);
  }

  openTaskFromWorkspace(taskId: string): void {
    this.activeView.set('gantt');
    queueMicrotask(() => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('resize'));
      }
      this.janttComp()?.openTask(taskId);
    });
  }

  async selectPlan(id: string): Promise<void> {
    this.selectedPlanId.set(id);
    this.lastFailure.set(null);
    this.interopNotice.set(null);
    this.undoStack.set([]);
    this.redoStack.set([]);
    await this.controller.loadPlan(id);
  }

  onFaultModeChange(mode: string): void {
    const typed = mode as SimulatedFaultMode;
    this.faultMode.set(typed);
    this.store.setFaultMode(typed);
  }

  async onPlanChange(draft: ProjectPlan, recordUndo = true): Promise<boolean> {
    const prev = this.activePlan();
    this.lastFailure.set(null);
    this.interopNotice.set(null);
    const saved = await this.controller.saveDraft(draft);
    if (saved && recordUndo && prev) {
      this.undoStack.update((stack) => [...stack.slice(-29), structuredClone(prev)]);
      this.redoStack.set([]);
    }
    this.faultMode.set(this.store.getFaultMode());
    return saved;
  }

  async undo(): Promise<void> {
    const stack = this.undoStack();
    const current = this.activePlan();
    if (stack.length === 0 || !current || this.effectiveReadOnly()) return;
    const previous = stack[stack.length - 1];
    const saved = await this.controller.saveDraft({
      ...structuredClone(previous),
      revision: current.revision
    });
    if (saved) {
      this.undoStack.set(stack.slice(0, -1));
      this.redoStack.update((r) => [...r, structuredClone(current)]);
    }
    this.faultMode.set(this.store.getFaultMode());
  }

  async redo(): Promise<void> {
    const stack = this.redoStack();
    const current = this.activePlan();
    if (stack.length === 0 || !current || this.effectiveReadOnly()) return;
    const next = stack[stack.length - 1];
    const saved = await this.controller.saveDraft({
      ...structuredClone(next),
      revision: current.revision
    });
    if (saved) {
      this.redoStack.set(stack.slice(0, -1));
      this.undoStack.update((u) => [...u, structuredClone(current)]);
    }
    this.faultMode.set(this.store.getFaultMode());
  }

  async onExport(format: string): Promise<void> {
    const plan = this.activePlan();
    if (!plan || !format) return;
    const file = await exportPlanContent(plan, format as ExportFormat);
    triggerFileDownload(file.filename, file.mimeType, file.content);
    this.interopNotice.set(`Export erstellt: ${file.filename}`);
  }

  async onImportFile(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    const current = this.activePlan();
    if (!file || !current) return;

    try {
      const text = await file.text();
      const imported = await importPlanFromFileText(file.name, text, current);
      const saved = await this.onPlanChange(imported);
      if (saved) {
        this.interopNotice.set(`Importiert aus "${file.name}" (${imported.tasks.length} Aufgaben).`);
      }
    } catch (error) {
      this.interopNotice.set(
        `Import fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  onTaskSelected(task: ProjectTask): void {
    this.lastSelectedTask.set(task);
  }

  onFailed(event: JanttFailureEvent): void {
    this.lastFailure.set(event);
  }

  keepServerVersion(): void {
    this.controller.keepServerVersion();
  }

  async applyLocalDraft(): Promise<void> {
    await this.controller.overwriteWithLocalDraft();
  }

  async recoverAfterTimeout(): Promise<void> {
    await this.controller.verifyAndRecoverAfterTimeout();
  }

  async resetDemoData(): Promise<void> {
    this.store.resetDemo();
    this.faultMode.set('normal');
    this.lastFailure.set(null);
    this.interopNotice.set(null);
    this.undoStack.set([]);
    this.redoStack.set([]);
    await this.controller.loadPlan(this.selectedPlanId());
  }

  private readInitialUrlParams(): string {
    if (typeof window === 'undefined') return MONTAGE_PLAN_ID;
    const params = new URLSearchParams(window.location.search);
    const view = params.get('view');
    if (
      view === 'gantt' ||
      view === 'kanban' ||
      view === 'tasks' ||
      view === 'analytics' ||
      view === 'notes'
    ) {
      this.activeView.set(view);
    }
    const theme = params.get('theme');
    if (theme && this.themes.some((t) => t.id === theme)) {
      this.activeTheme.set(theme);
    }
    const planParam = params.get('plan');
    const validPlans = new Set([
      MONTAGE_PLAN_ID,
      PROJEKTPLAN_ID,
      ROADMAP_PLAN_ID,
      ANDEN_SEILBAHN_PLAN_ID,
      UNSUPPORTED_PLAN_ID
    ]);
    return planParam && validPlans.has(planParam) ? planParam : MONTAGE_PLAN_ID;
  }

  private syncUrlParams(planId: string, view: WorkspaceView, theme: string): void {
    if (typeof window === 'undefined' || !window.history?.replaceState) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('plan', planId);
      url.searchParams.set('view', view);
      url.searchParams.set('theme', theme);
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore in restricted environments
    }
  }

  private applyDocumentTheme(themeId: string): void {
    if (typeof document === 'undefined') return;
    const def = getTheme(themeId) ?? this.themes[0];
    if (!def) return;
    const root = document.documentElement;
    for (const [key, value] of Object.entries(def.vars)) {
      root.style.setProperty(key, value);
    }
    root.dataset['janttTheme'] = def.id;
    root.dataset['janttMode'] = def.mode;
  }
}
