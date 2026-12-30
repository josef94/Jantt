import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild
} from '@angular/core';
import {
  calculateCriticalPath,
  decompressPlanFromUrlPayload,
  getAllThemes,
  getTheme
} from '@jantt/core';
import {
  NgxJanttComponent,
  fromJantt,
  inspectPlanSupport,
  toJantt,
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
import { AnalyticsViewComponent } from '../workspace/analytics-view.component';
import {
  WORKFLOW_STATUS_DEFS,
  type TaskWorkflowStatus
} from '../workspace/board-statuses';
import { CanvasViewComponent } from '../workspace/canvas-view.component';
import {
  CommandPaletteComponent,
  type PaletteCommand
} from '../workspace/command-palette.component';
import {
  exportPlanContent,
  importPlanFromFileText,
  triggerFileDownload,
  type ExportFormat
} from '../workspace/interop.service';
import { JsonEditorPaneComponent } from '../workspace/json-editor-pane.component';
import { KanbanViewComponent } from '../workspace/kanban-view.component';
import { NotesViewComponent } from '../workspace/notes-view.component';
import { ShareModalComponent } from '../workspace/share-modal.component';
import { ShortcutsModalComponent } from '../workspace/shortcuts-modal.component';
import { TasksViewComponent } from '../workspace/tasks-view.component';
import { WorkspaceFilterService } from '../workspace/workspace-filter.service';

export type WorkspaceView = 'gantt' | 'canvas' | 'kanban' | 'tasks' | 'analytics' | 'notes';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    NgxJanttComponent,
    CanvasViewComponent,
    KanbanViewComponent,
    TasksViewComponent,
    AnalyticsViewComponent,
    NotesViewComponent,
    JsonEditorPaneComponent,
    CommandPaletteComponent,
    ShareModalComponent,
    ShortcutsModalComponent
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
  readonly workflowStatuses = WORKFLOW_STATUS_DEFS;

  readonly themes = getAllThemes();
  readonly darkThemes = this.themes.filter((t) => t.mode === 'dark');
  readonly lightThemes = this.themes.filter((t) => t.mode === 'light');

  readonly filterService = inject(WorkspaceFilterService);

  readonly activeView = signal<WorkspaceView>('gantt');
  readonly activeTheme = signal<string>('swiss-light');
  readonly showJsonPane = signal<boolean>(false);
  readonly jsonPaneWidth = signal<number>(390);
  readonly isResizingSplitter = signal<boolean>(false);

  readonly showFiltersPopover = signal<boolean>(false);
  readonly showExclusionsPopover = signal<boolean>(false);
  readonly showCommandPalette = signal<boolean>(false);
  readonly showShareModal = signal<boolean>(false);
  readonly showShortcutsModal = signal<boolean>(false);
  readonly quickCreateStatus = signal<TaskWorkflowStatus | null>(null);
  readonly quickTaskTitle = signal<string>('');
  readonly quickTaskStart = signal<string>('2027-01-10');
  readonly quickTaskEnd = signal<string>('2027-01-12');
  readonly quickTaskPriority = signal<string>('medium');
  readonly quickTaskAssignee = signal<string>('');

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
  readonly sharedSnapshotPlan = signal<ProjectPlan | null>(null);

  readonly activePlan = computed(() => this.sharedSnapshotPlan() ?? this.state().confirmedPlan);
  readonly effectiveReadOnly = computed(() => {
    if (this.sharedSnapshotPlan() !== null) return true;
    const plan = this.activePlan();
    if (!plan) return true;
    return this.manualReadOnly() || this.state().saving || !inspectPlanSupport(plan).supported;
  });

  readonly notesCount = computed(() => {
    const raw = this.activePlan()?.['notes'];
    return Array.isArray(raw) ? raw.length : 0;
  });

  readonly criticalIds = computed<ReadonlySet<string>>(() => {
    const p = this.activePlan();
    if (!p) return new Set();
    try {
      const jd = toJantt(p);
      return calculateCriticalPath(jd.tasks, { defaultGapDays: jd.meta?.defaultGapDays ?? 1 }).criticalTaskIds;
    } catch {
      return new Set();
    }
  });

  readonly filterEval = computed(() => {
    const p = this.activePlan();
    if (!p) {
      return {
        visibleTasks: [],
        dimmedMap: new Map<string, string>(),
        hiddenCount: 0,
        activeFilterCount: 0,
        activeExclusionCount: 0,
        conflictCount: 0,
        activeChips: []
      };
    }
    return this.filterService.evaluateTasks(p, this.criticalIds());
  });

  readonly availableAssignees = computed<string[]>(() => {
    const p = this.activePlan();
    if (!p) return [];
    const set = new Set<string>();
    for (const t of p.tasks) {
      const a = String(t['assignee'] ?? t.role ?? '').trim();
      if (a) set.add(a);
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'de'));
  });

  readonly availableCategories = computed(() => {
    const cats = this.activePlan()?.categories ?? {};
    return Object.entries(cats).map(([id, def]) => ({
      id,
      label: def.label || id,
      color: def.color
    }));
  });

  readonly paletteCommands = computed<PaletteCommand[]>(() => [
    { id: 'view-gantt', group: 'Ansicht', label: 'Timeline (Gantt)', hint: 'Taste 1', action: () => this.setView('gantt') },
    { id: 'view-canvas', group: 'Ansicht', label: 'Canvas (60 FPS Engine)', hint: 'Taste 2', action: () => this.setView('canvas') },
    { id: 'view-kanban', group: 'Ansicht', label: 'Kanban-Board', hint: 'Taste 3', action: () => this.setView('kanban') },
    { id: 'view-tasks', group: 'Ansicht', label: 'Aufgaben & Checkliste', hint: 'Taste 4', action: () => this.setView('tasks') },
    { id: 'view-analytics', group: 'Ansicht', label: 'Health & PM (EVM / Monte-Carlo)', hint: 'Taste 5', action: () => this.setView('analytics') },
    { id: 'view-notes', group: 'Ansicht', label: 'Projektnotizen', hint: 'Taste 6', action: () => this.setView('notes') },
    { id: 'plan-anden', group: 'Projekt', label: 'Anden-Seilbahn (1 Jahr · 36 AP)', action: () => void this.selectPlan(this.andenSeilbahnPlanId) },
    { id: 'plan-roadmap', group: 'Projekt', label: 'Roadmap & Budget (9 AP)', action: () => void this.selectPlan(this.roadmapPlanId) },
    { id: 'plan-pilot', group: 'Projekt', label: 'Pilotplan (8 AP)', action: () => void this.selectPlan(this.projektplanId) },
    { id: 'plan-montage', group: 'Projekt', label: 'Montageplan (3 AP)', action: () => void this.selectPlan(this.montagePlanId) },
    { id: 'act-json', group: 'Werkzeug', label: 'JSON-Editor umschalten', hint: 'Strg+B', action: () => this.showJsonPane.set(!this.showJsonPane()) },
    { id: 'act-share', group: 'Werkzeug', label: 'Plan teilen / #data-Link', action: () => this.showShareModal.set(true) },
    { id: 'act-keys', group: 'Werkzeug', label: 'Tastenkombinationen anzeigen', hint: '?', action: () => this.showShortcutsModal.set(true) },
    { id: 'theme-light', group: 'Theme', label: 'Theme: Swiss Light', action: () => this.setTheme('swiss-light') },
    { id: 'theme-dark', group: 'Theme', label: 'Theme: Swiss Noir (Dark)', action: () => this.setTheme('swiss-dark') }
  ]);

  private unsubscribe: (() => void) | null = null;
  private splitterAbort: AbortController | null = null;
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
    void this.loadInitialPlan(initialPlanId);
  }

  ngOnDestroy(): void {
    this.splitterAbort?.abort();
    this.splitterAbort = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  @HostListener('window:keydown', ['$event'])
  onGlobalKeydown(ev: KeyboardEvent): void {
    const target = ev.target as HTMLElement | null;
    const isInput =
      target?.tagName === 'INPUT' ||
      target?.tagName === 'TEXTAREA' ||
      target?.tagName === 'SELECT' ||
      target?.isContentEditable;

    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      this.showCommandPalette.set(!this.showCommandPalette());
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'b') {
      ev.preventDefault();
      this.showJsonPane.set(!this.showJsonPane());
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && !isInput) {
      ev.preventDefault();
      if (ev.shiftKey) void this.redo();
      else void this.undo();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y' && !isInput) {
      ev.preventDefault();
      void this.redo();
      return;
    }
    if (ev.key === 'Escape') {
      this.showCommandPalette.set(false);
      this.showFiltersPopover.set(false);
      this.showExclusionsPopover.set(false);
      this.showShareModal.set(false);
      this.showShortcutsModal.set(false);
      this.quickCreateStatus.set(null);
      return;
    }
    if (isInput) return;

    if (ev.key === '?') {
      ev.preventDefault();
      this.showShortcutsModal.set(true);
    } else if (ev.key === '1') {
      this.setView('gantt');
    } else if (ev.key === '2') {
      this.setView('canvas');
    } else if (ev.key === '3') {
      this.setView('kanban');
    } else if (ev.key === '4') {
      this.setView('tasks');
    } else if (ev.key === '5') {
      this.setView('analytics');
    } else if (ev.key === '6') {
      this.setView('notes');
    }
  }

  startSplitterDrag(ev: PointerEvent): void {
    ev.preventDefault();
    this.splitterAbort?.abort();
    const controller = new AbortController();
    this.splitterAbort = controller;
    this.isResizingSplitter.set(true);
    const startX = ev.clientX;
    const startW = this.jsonPaneWidth();
    const onMove = (moveEv: PointerEvent) => {
      const next = Math.max(260, Math.min(720, startW + (moveEv.clientX - startX)));
      this.jsonPaneWidth.set(next);
    };
    const onUp = () => {
      this.isResizingSplitter.set(false);
      controller.abort();
      if (this.splitterAbort === controller) {
        this.splitterAbort = null;
      }
      window.dispatchEvent(new Event('resize'));
    };
    window.addEventListener('pointermove', onMove, { signal: controller.signal });
    window.addEventListener('pointerup', onUp, { signal: controller.signal });
    window.addEventListener('pointercancel', onUp, { signal: controller.signal });
  }

  setView(view: WorkspaceView): void {
    this.activeView.set(view);
    this.showFiltersPopover.set(false);
    this.showExclusionsPopover.set(false);
    if (view === 'gantt' && typeof window !== 'undefined') {
      queueMicrotask(() => window.dispatchEvent(new Event('resize')));
    }
  }

  setTheme(themeId: string): void {
    this.activeTheme.set(themeId);
  }

  openTaskFromWorkspace(taskId: string): void {
    this.janttComp()?.openTask(taskId);
  }

  openAddTaskModal(status: TaskWorkflowStatus = 'not-started'): void {
    if (this.effectiveReadOnly()) return;
    if (this.activeView() === 'gantt' && status === 'not-started' && typeof document !== 'undefined') {
      const btn = document.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-add-task"]');
      if (btn) {
        btn.click();
        return;
      }
    }
    const p = this.activePlan();
    const baseStart = p?.tasks[0]?.start || p?.meta.start || '2027-01-10';
    this.quickTaskTitle.set('');
    this.quickTaskStart.set(baseStart);
    this.quickTaskEnd.set(baseStart);
    this.quickTaskPriority.set('medium');
    this.quickTaskAssignee.set('');
    this.quickCreateStatus.set(status);
  }

  async submitQuickTask(event: Event): Promise<void> {
    event.preventDefault();
    const status = this.quickCreateStatus();
    const p = this.activePlan();
    const title = this.quickTaskTitle().trim();
    if (!status || !p || !title || this.effectiveReadOnly()) return;

    const existingIds = new Set(p.tasks.map((t) => t.id));
    let n = p.tasks.length + 1;
    while (existingIds.has(`T-${n}`)) n++;
    const newId = `T-${n}`;
    const firstCat = Object.keys(p.categories ?? {})[0];
    const catColor = (firstCat ? p.categories?.[firstCat]?.color : undefined) ?? '#036A9E';
    const progress = status === 'completed' ? 1 : status === 'in-progress' ? 0.5 : 0;

    const newTask: ProjectTask = {
      id: newId,
      title,
      start: this.quickTaskStart(),
      end: this.quickTaskEnd(),
      category: firstCat,
      color: catColor,
      status,
      progress,
      priority: this.quickTaskPriority(),
      assignee: this.quickTaskAssignee().trim() || undefined
    };

    const draft = structuredClone(p);
    draft.tasks.push(newTask);
    const saved = await this.onPlanChange(draft);
    if (saved) {
      this.quickCreateStatus.set(null);
    }
  }

  async selectPlan(id: string): Promise<void> {
    this.clearShareSnapshotHash();
    this.selectedPlanId.set(id);
    this.lastFailure.set(null);
    this.interopNotice.set(null);
    this.undoStack.set([]);
    this.redoStack.set([]);
    this.filterService.resetAll();
    await this.controller.loadPlan(id);
  }

  onFaultModeChange(mode: string): void {
    const typed = mode as SimulatedFaultMode;
    this.faultMode.set(typed);
    this.store.setFaultMode(typed);
  }

  async onPlanChange(draft: ProjectPlan, recordUndo = true): Promise<boolean> {
    if (this.sharedSnapshotPlan() !== null || this.effectiveReadOnly()) {
      return false;
    }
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
    if (!file || !current || this.effectiveReadOnly()) return;

    try {
      const text = await file.text();
      const imported = await importPlanFromFileText(file.name, text, current);
      const saved = await this.onPlanChange(imported);
      if (saved) {
        this.interopNotice.set(`Importiert aus „${file.name}“ (${imported.tasks.length} Aufgaben).`);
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
    this.undoStack.set([]);
    this.redoStack.set([]);
  }

  async applyLocalDraft(): Promise<void> {
    if (this.effectiveReadOnly()) return;
    await this.controller.overwriteWithLocalDraft();
    this.redoStack.set([]);
    this.faultMode.set(this.store.getFaultMode());
  }

  async recoverAfterTimeout(): Promise<void> {
    if (this.effectiveReadOnly()) return;
    await this.controller.verifyAndRecoverAfterTimeout();
    this.redoStack.set([]);
    this.faultMode.set(this.store.getFaultMode());
  }

  async resetDemoData(): Promise<void> {
    this.clearShareSnapshotHash();
    this.store.resetDemo();
    this.faultMode.set('normal');
    this.lastFailure.set(null);
    this.interopNotice.set(null);
    this.undoStack.set([]);
    this.redoStack.set([]);
    this.filterService.resetAll();
    await this.controller.loadPlan(this.selectedPlanId());
  }

  private clearShareSnapshotHash(): void {
    const hadSnapshot = this.sharedSnapshotPlan() !== null;
    this.sharedSnapshotPlan.set(null);
    if (hadSnapshot) {
      this.manualReadOnly.set(false);
    }
    if (
      typeof window !== 'undefined' &&
      window.location.hash.startsWith('#data=') &&
      window.history?.replaceState
    ) {
      try {
        const url = new URL(window.location.href);
        url.hash = '';
        window.history.replaceState({}, '', url.toString());
      } catch {
        // Ignore in restricted environments
      }
    }
  }

  private async loadInitialPlan(planId: string): Promise<void> {
    this.selectedPlanId.set(planId);
    this.lastFailure.set(null);
    this.interopNotice.set(null);
    this.undoStack.set([]);
    this.redoStack.set([]);
    this.filterService.resetAll();
    await this.controller.loadPlan(planId);
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#data=')) {
      try {
        const encoded = window.location.hash.slice('#data='.length);
        const decoded = decompressPlanFromUrlPayload(encoded);
        if (decoded && Array.isArray(decoded.tasks)) {
          const skeleton: ProjectPlan = {
            id: 'shared-snapshot',
            revision: 0,
            meta: { ...(decoded.meta ?? {}) },
            categories: decoded.categories ? structuredClone(decoded.categories) : {},
            tasks: [],
            links: []
          };
          const snapshot = fromJantt(decoded, skeleton);
          this.sharedSnapshotPlan.set(snapshot);
          this.interopNotice.set(
            'Geteilter URL-Schnappschuss (#data=) im Lesemodus angezeigt – lokaler Speicher bleibt unverändert.'
          );
        }
      } catch {
        // Ignore malformed share hash
      }
    }
  }

  private readInitialUrlParams(): string {
    if (typeof window === 'undefined') return MONTAGE_PLAN_ID;
    const params = new URLSearchParams(window.location.search);
    const view = params.get('view');
    if (view === 'summary') {
      this.activeView.set('analytics');
    } else if (
      view === 'gantt' ||
      view === 'canvas' ||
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
