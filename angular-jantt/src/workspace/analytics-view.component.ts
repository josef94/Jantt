import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal } from '@angular/core';
import {
  auditScheduleIntegrity,
  calculateCriticalPath,
  calculateEVM,
  calculatePertRisk,
  diffDays,
  runMonteCarloSimulation,
  type HistogramBin,
  type MonteCarloResult
} from '@jantt/core';
import { toJantt, type ProjectPlan } from 'ngx-jantt';
import { getStatusDef, normalizeWorkflowStatus } from './board-statuses';
import { ResourceLevelingPanelComponent } from './resource-leveling-panel.component';

type AnalyticsMode = 'essential' | 'advanced';
type QuickFilter = 'all' | 'ready' | 'blocked' | 'critical';
type UncertaintyPreset = 'low' | 'standard' | 'high';

interface DcmaCheckRow {
  id: string;
  label: string;
  count: number;
  limitPct: string;
  passed: boolean;
}

function readStoredMode(): AnalyticsMode {
  try {
    if (typeof localStorage !== 'undefined') {
      const val = localStorage.getItem('jantt.angular.analyticsMode');
      if (val === 'advanced' || val === 'essential') return val;
    }
  } catch {
    // ignore storage failures
  }
  return 'essential';
}

function computeHistogramOnTimeProbability(histogram: HistogramBin[], deadline: string | undefined): number {
  if (!deadline || histogram.length === 0) return 0;
  let total = 0;
  let onTime = 0;
  for (const bin of histogram) {
    const freq = Number(bin.frequency ?? 0);
    total += freq;
    if (bin.endDate <= deadline) {
      onTime += freq;
    } else if (bin.startDate <= deadline && bin.endDate > bin.startDate) {
      const span = Math.max(1, diffDays(bin.startDate, bin.endDate) + 1);
      const within = Math.max(0, diffDays(bin.startDate, deadline) + 1);
      onTime += freq * Math.min(1, within / span);
    }
  }
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((onTime / total) * 100)));
}

@Component({
  selector: 'app-analytics-view',
  standalone: true,
  imports: [ResourceLevelingPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ws-panel ws-analytics-shell" data-testid="ws-analytics-view">
      <!-- Playground Mode Bar -->
      <div class="pm-mode-bar">
        <div class="pm-mode-left">
          <span class="pm-mode-label">DASHBOARD:</span>
          <div class="ws-seg-group" role="group" aria-label="Analytics Modus">
            <button
              type="button"
              class="ws-seg-btn"
              [class.is-active]="mode() === 'essential'"
              data-testid="analytics-mode-essential"
              (click)="setMode('essential')"
            >
              Essential (Übersichtlich)
            </button>
            <button
              type="button"
              class="ws-seg-btn"
              [class.is-active]="mode() === 'advanced'"
              data-testid="analytics-mode-advanced"
              (click)="setMode('advanced')"
            >
              Advanced PM (EVM &amp; Audit)
            </button>
          </div>
          <span class="ws-pill ws-small" title="Aufgaben / Abhängigkeiten">
            {{ plan().tasks.length }} / {{ plan().links.length }} Aufgaben/Links
          </span>
        </div>

        <div class="pm-mode-right">
          <span
            class="ws-badge"
            [class.ws-badge-good]="metrics().evm.scheduleStatus === 'ahead' || metrics().evm.scheduleStatus === 'on-track'"
            [class.ws-badge-warn]="metrics().evm.scheduleStatus === 'behind'"
          >
            Tempo: {{ metrics().evm.scheduleStatus }}
          </span>
          <span
            class="ws-badge"
            [class.ws-badge-good]="metrics().evm.costStatus !== 'over-budget'"
            [class.ws-badge-bad]="metrics().evm.costStatus === 'over-budget'"
          >
            Kosten: {{ metrics().evm.costStatus }}
          </span>
          <button
            type="button"
            class="ws-btn ws-btn-sm"
            [class.is-active]="showLeveling()"
            data-testid="analytics-toggle-leveling"
            (click)="showLeveling.set(!showLeveling())"
          >
            Ressourcenausgleich
          </button>
          <button
            type="button"
            class="ws-btn ws-btn-primary ws-btn-sm"
            data-testid="ws-run-montecarlo"
            (click)="runMonteCarlo()"
          >
            Monte-Carlo ({{ mcIterations() }})
          </button>
        </div>
      </div>

      @if (showLeveling()) {
        <app-resource-leveling-panel
          [plan]="plan()"
          [readOnly]="readOnly()"
          (planChange)="planChange.emit($event)"
        />
      }

      @if (mode() === 'essential') {
        <!-- ESSENTIAL MODE: 4 Collapsible KPI Accordions -->
        <div class="pm-accordion-list">
          <!-- 1. Verbleibende Zeit -->
          <div class="pm-accordion-item">
            <button type="button" class="pm-acc-head" (click)="toggleAcc('time')">
              <span class="pm-acc-title">Verbleibende Zeit &amp; Prognoseende</span>
              <span class="pm-acc-right">
                <strong class="ws-mono">{{ metrics().durationDays }} Tage</strong>
                <span class="ws-badge" [class]="metrics().onSchedule ? 'ws-badge-good' : 'ws-badge-bad'">
                  {{ metrics().onSchedule ? 'IM PLAN' : 'VERZÖGERT' }}
                </span>
                <span>{{ openAcc()['time'] ? '▾' : '▸' }}</span>
              </span>
            </button>
            @if (openAcc()['time']) {
              <div class="pm-acc-body">
                <div class="pm-acc-grid">
                  <div><span class="ws-muted">Prognoseende</span><strong>{{ metrics().cpm.projectEarlyFinish }}</strong></div>
                  <div><span class="ws-muted">Projektfrist</span><strong>{{ plan().meta.end || '—' }}</strong></div>
                  <div><span class="ws-muted">Puffer (Total Float)</span><strong>{{ metrics().cpm.projectTotalFloat }} Tage</strong></div>
                  <div><span class="ws-muted">Plan-Status</span><strong>{{ metrics().evm.projectPaceLabel }}</strong></div>
                </div>
              </div>
            }
          </div>

          <!-- 2. Budget & Kosten -->
          <div class="pm-accordion-item">
            <button type="button" class="pm-acc-head" (click)="toggleAcc('budget')">
              <span class="pm-acc-title">Budget &amp; Kosten</span>
              <span class="pm-acc-right">
                <strong class="ws-mono">{{ formatCurrency(metrics().evm.bac) }}</strong>
                <span class="ws-badge" [class]="metrics().evm.cpi >= 0.95 ? 'ws-badge-good' : 'ws-badge-warn'">
                  {{ metrics().evm.cpi >= 0.95 ? 'GEDECKT' : 'ÜBER BUDGET' }}
                </span>
                <span>{{ openAcc()['budget'] ? '▾' : '▸' }}</span>
              </span>
            </button>
            @if (openAcc()['budget']) {
              <div class="pm-acc-body">
                <div class="pm-acc-grid">
                  <div><span class="ws-muted">Planbudget (BAC)</span><strong>{{ formatCurrency(metrics().evm.bac) }}</strong></div>
                  <div><span class="ws-muted">Ist-Kosten (AC)</span><strong>{{ formatCurrency(metrics().evm.ac) }}</strong></div>
                  <div><span class="ws-muted">Fertigstellungswert (EV)</span><strong>{{ formatCurrency(metrics().evm.ev) }}</strong></div>
                  <div><span class="ws-muted">Prognose (EAC)</span><strong>{{ formatCurrency(metrics().evm.eac) }}</strong></div>
                </div>
              </div>
            }
          </div>

          <!-- 3. Arbeit & Fortschritt -->
          <div class="pm-accordion-item">
            <button type="button" class="pm-acc-head" (click)="toggleAcc('work')">
              <span class="pm-acc-title">Arbeit &amp; Fortschritt</span>
              <span class="pm-acc-right">
                <strong class="ws-mono">{{ Math.round(metrics().evm.projectProgressPercent) }}% ({{ plan().tasks.length }} / {{ plan().links.length }})</strong>
                <span class="ws-badge ws-badge-info">IN ARBEIT</span>
                <span>{{ openAcc()['work'] ? '▾' : '▸' }}</span>
              </span>
            </button>
            @if (openAcc()['work']) {
              <div class="pm-acc-body">
                <div class="pm-acc-grid">
                  <div><span class="ws-muted">Aufgaben / Links</span><strong>{{ plan().tasks.length }} / {{ plan().links.length }}</strong></div>
                  <div><span class="ws-muted">Abgeschlossen</span><strong>{{ metrics().evm.taskCountCompleted }}</strong></div>
                  <div><span class="ws-muted">In Arbeit</span><strong>{{ metrics().evm.taskCountInProgress }}</strong></div>
                  <div><span class="ws-muted">Blockiert</span><strong>{{ metrics().evm.taskCountBlocked }}</strong></div>
                </div>
              </div>
            }
          </div>

          <!-- 4. Kritische Engpässe -->
          <div class="pm-accordion-item">
            <button type="button" class="pm-acc-head" (click)="toggleAcc('bottlenecks')">
              <span class="pm-acc-title">Engpässe (Kritischer Pfad)</span>
              <span class="pm-acc-right">
                <strong class="ws-mono">{{ metrics().cpm.criticalTaskIds.size }} kritische Vorgänge</strong>
                <span class="ws-badge ws-badge-bad">Note {{ metrics().health.grade }} ({{ metrics().health.healthScore }}/100)</span>
                <span>{{ openAcc()['bottlenecks'] ? '▾' : '▸' }}</span>
              </span>
            </button>
            @if (openAcc()['bottlenecks']) {
              <div class="pm-acc-body">
                <div class="pm-acc-grid">
                  <div><span class="ws-muted">Kritische Aufgaben</span><strong>{{ metrics().cpm.criticalTaskIds.size }}</strong></div>
                  <div><span class="ws-muted">Fehlende Logik</span><strong>{{ metrics().health.missingLogicCount }}</strong></div>
                  <div><span class="ws-muted">Negativer Puffer</span><strong>{{ metrics().health.negativeFloatCount }}</strong></div>
                  <div><span class="ws-muted">Hoher Puffer (&gt;44T)</span><strong>{{ metrics().health.highFloatCount }}</strong></div>
                </div>
              </div>
            }
          </div>
        </div>
      } @else {
        <!-- ADVANCED PM MODE: EVM KPI Cards + S-Curve + DCMA Health + PERT -->
        <div class="ws-kpi-grid" data-testid="analytics-advanced-panel">
          <div class="ws-kpi-card">
            <span class="ws-kpi-label">Aufgaben / Links</span>
            <strong class="ws-kpi-value">{{ plan().tasks.length }} / {{ plan().links.length }}</strong>
            <span class="ws-muted">Fortschritt: {{ Math.round(metrics().evm.projectProgressPercent) }}%</span>
          </div>
          <div class="ws-kpi-card">
            <span class="ws-kpi-label">EVM Indices (SPI / CPI)</span>
            <strong class="ws-kpi-value">{{ metrics().evm.spi.toFixed(2) }} / {{ metrics().evm.cpi.toFixed(2) }}</strong>
            <span class="ws-muted">CR: {{ metrics().evm.criticalRatio.toFixed(2) }}</span>
          </div>
          <div class="ws-kpi-card">
            <span class="ws-kpi-label">Budget (BAC → EAC)</span>
            <strong class="ws-kpi-value">{{ formatCurrency(metrics().evm.bac) }}</strong>
            <span class="ws-muted">EAC: {{ formatCurrency(metrics().evm.eac) }} (VAC {{ formatCurrency(metrics().evm.vac) }})</span>
          </div>
          <div class="ws-kpi-card">
            <span class="ws-kpi-label">DCMA Schedule Health</span>
            <strong class="ws-kpi-value">{{ metrics().health.grade }} ({{ metrics().health.healthScore }}/100)</strong>
            <span class="ws-muted">{{ metrics().health.summary }}</span>
          </div>
        </div>

        <!-- Full EVM Matrix + S-Curve SVG -->
        <div class="pm-adv-grid">
          <div class="ws-subcard">
            <h4>Earned Value Management (ANSI/EIA-748) &amp; PERT</h4>
            <div class="pm-evm-metrics-grid">
              <div><span>PV (Soll)</span><strong>{{ formatCurrency(metrics().evm.pv) }}</strong></div>
              <div><span>EV (Wert)</span><strong>{{ formatCurrency(metrics().evm.ev) }}</strong></div>
              <div><span>AC (Ist)</span><strong>{{ formatCurrency(metrics().evm.ac) }}</strong></div>
              <div><span>SV (Planabw.)</span><strong>{{ formatCurrency(metrics().evm.sv) }}</strong></div>
              <div><span>CV (Kostenabw.)</span><strong>{{ formatCurrency(metrics().evm.cv) }}</strong></div>
              <div><span>TCPI</span><strong>{{ metrics().evm.tcpi.toFixed(2) }}</strong></div>
              <div><span>PERT Erwartet</span><strong>{{ metrics().pert.expectedProjectDurationDays.toFixed(1) }} T</strong></div>
              <div><span>PERT σ</span><strong>{{ metrics().pert.standardDeviationDays.toFixed(1) }} T</strong></div>
            </div>
            <!-- SVG S-Curve -->
            <div class="pm-scurve-wrap" data-testid="analytics-scurve">
              <div class="ws-small ws-muted">Kumulative PV-S-Kurve vs. BAC (inkl. EV &amp; AC Statuspunkt)</div>
              <svg viewBox="0 0 420 150" class="pm-svg-chart" role="img" aria-label="EVM S-Kurve">
                <line x1="32" y1="18" x2="404" y2="18" stroke="var(--jantt-border-strong)" stroke-dasharray="4 3" />
                <text x="36" y="13" fill="var(--jantt-text-muted)" font-size="9">BAC {{ formatCurrency(metrics().evm.bac) }}</text>
                <polyline
                  fill="none"
                  stroke="var(--jantt-accent)"
                  stroke-width="2.5"
                  [attr.points]="sCurvePoints()"
                />
                <circle cx="230" [attr.cy]="sCurveEvY()" r="4.5" fill="#10B981" />
                <text x="238" [attr.y]="sCurveEvY() + 3" fill="#10B981" font-size="9">EV</text>
                <circle cx="230" [attr.cy]="sCurveAcY()" r="4.5" fill="#F59E0B" />
                <text x="238" [attr.y]="sCurveAcY() + 3" fill="#F59E0B" font-size="9">AC</text>
              </svg>
            </div>
          </div>

          <div class="ws-subcard">
            <h4>DCMA Schedule Audit &amp; Integritätsprüfungen</h4>
            <div class="ws-table-wrap">
              <table class="ws-table">
                <thead>
                  <tr>
                    <th>Prüfpunkt</th>
                    <th>Anzahl</th>
                    <th>Zielwert</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of dcmaRows(); track row.id) {
                    <tr>
                      <td>{{ row.label }}</td>
                      <td class="ws-mono">{{ row.count }}</td>
                      <td class="ws-mono">{{ row.limitPct }}</td>
                      <td>
                        <span class="ws-badge" [class]="row.passed ? 'ws-badge-good' : 'ws-badge-warn'">
                          {{ row.passed ? 'OK' : 'PRÜFEN' }}
                        </span>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      }

      <!-- Monte Carlo Interactive Simulation Panel -->
      <div class="ws-mc-controls">
        <label class="ws-inline-control ws-small">
          <span>Durchläufe:</span>
          <select class="ws-select-sm" [value]="mcIterations()" (change)="mcIterations.set(Number($any($event.target).value))">
            <option [value]="500">500</option>
            <option [value]="1000">1.000</option>
            <option [value]="2000">2.000</option>
            <option [value]="5000">5.000</option>
          </select>
        </label>
        <label class="ws-inline-control ws-small">
          <span>Unsicherheit:</span>
          <select class="ws-select-sm" [value]="mcPreset()" (change)="mcPreset.set($any($event.target).value)">
            <option value="low">Niedrig (−8% / +14%)</option>
            <option value="standard">Standard (−20% / +35%)</option>
            <option value="high">Hoch (−32% / +56%)</option>
          </select>
        </label>
      </div>

      @if (simulation(); as mc) {
        <div class="ws-mc-box" data-testid="ws-montecarlo-result">
          <div class="pm-mc-kpis">
            <div><span>Basisdauer</span><strong>{{ mc.baselineDurationDays }} Tage ({{ mc.baselineCompletionDate }})</strong></div>
            <div><span>P50</span><strong>{{ mc.percentiles['P50']?.completionDate || '—' }}</strong></div>
            <div><span>P80</span><strong>{{ mc.percentiles['P80']?.completionDate || '—' }}</strong></div>
            <div><span>P90</span><strong>{{ mc.percentiles['P90']?.completionDate || '—' }}</strong></div>
            <div><span>Termintreue bis {{ plan().meta.end || 'Ziel' }}</span><strong>{{ onTimeProbability() }}%</strong></div>
            <div><span>Pufferempfehlung (P90 − Basis)</span><strong>+{{ recommendedBufferDays() }} Tage</strong></div>
          </div>

          <div class="pm-mc-visual-grid">
            <!-- SVG Histogram -->
            <div class="pm-mc-chart-box">
              <div class="ws-small ws-muted">Endtermin-Verteilung ({{ mc.iterations }} Läufe)</div>
              <svg viewBox="0 0 420 130" class="pm-svg-chart" role="img" aria-label="Monte-Carlo Histogramm">
                @for (bar of histogramBars(); track bar.idx) {
                  <rect
                    [attr.x]="bar.x"
                    [attr.y]="bar.y"
                    [attr.width]="bar.w"
                    [attr.height]="bar.h"
                    rx="2"
                    [attr.fill]="bar.withinDeadline ? 'var(--jantt-accent)' : '#F59E0B'"
                  />
                }
              </svg>
            </div>

            <!-- Top 7 Risk Drivers -->
            <div class="pm-mc-drivers">
              <div class="ws-small ws-muted">Top-Risikotreiber (Kritikalitätsindex)</div>
              @for (drv of mc.taskCriticality.slice(0, 7); track drv.taskId) {
                <div class="pm-driver-row">
                  <span class="ws-mono">{{ drv.taskId }}</span>
                  <div class="kb-prog-track" style="flex: 1;">
                    <div class="kb-prog-fill" [style.width.%]="Math.min(100, Math.max(0, Math.round(drv.criticalityIndex)))" style="background: #F43F5E;"></div>
                  </div>
                  <span class="ws-mono">{{ Math.min(100, Math.max(0, Math.round(drv.criticalityIndex))) }}%</span>
                </div>
              }
            </div>
          </div>
        </div>
      }

      <!-- Quick Filter & Work Breakdown Table -->
      <div class="ws-subcard">
        <div class="pm-breakdown-head">
          <h4>Work Breakdown &amp; Puffer-Analyse</h4>
          <div class="ws-filter-pills">
            <button type="button" class="ws-filter-pill" [class.is-active]="quickFilter() === 'all'" (click)="quickFilter.set('all')">
              Alle ({{ plan().tasks.length }})
            </button>
            <button type="button" class="ws-filter-pill" [class.is-active]="quickFilter() === 'ready'" (click)="quickFilter.set('ready')">
              Startbereit ({{ breakdownCounts().ready }})
            </button>
            <button type="button" class="ws-filter-pill" [class.is-active]="quickFilter() === 'blocked'" (click)="quickFilter.set('blocked')">
              Blockiert ({{ breakdownCounts().blocked }})
            </button>
            <button type="button" class="ws-filter-pill" [class.is-active]="quickFilter() === 'critical'" (click)="quickFilter.set('critical')">
              Kritische Engpässe ({{ breakdownCounts().critical }})
            </button>
          </div>
        </div>

        <div class="ws-table-wrap">
          <table class="ws-table">
            <thead>
              <tr>
                <th>WBS</th>
                <th>Aufgabe</th>
                <th>Start → Ende</th>
                <th>Puffer</th>
                <th>Budget</th>
                <th>Status</th>
                <th>Fortschritt</th>
              </tr>
            </thead>
            <tbody>
              @for (row of breakdownRows(); track row.task.id) {
                <tr>
                  <td class="ws-mono">{{ row.task['wbs'] || row.task.id }}</td>
                  <td>
                    <strong>{{ row.task.title }}</strong>
                    @if (row.critical) {
                      <span class="ws-badge ws-badge-bad" style="margin-left: 6px;">Kritisch</span>
                    }
                  </td>
                  <td class="ws-mono">{{ row.task.start }} → {{ row.task.end }}</td>
                  <td class="ws-mono">{{ row.floatDays }} T</td>
                  <td class="ws-mono">{{ formatCurrency(Number(row.task['estimatedCost'] ?? 0)) }}</td>
                  <td>{{ getStatusDef(row.task['status']).label }}</td>
                  <td class="ws-mono">{{ Math.round(Number(row.task['progress'] ?? 0) * 100) }}%</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `
})
export class AnalyticsViewComponent {
  readonly plan = input.required<ProjectPlan>();
  readonly readOnly = input<boolean>(false);
  readonly planChange = output<ProjectPlan>();

  protected readonly Math = Math;
  protected readonly Number = Number;
  protected readonly getStatusDef = getStatusDef;

  readonly mode = signal<AnalyticsMode>(readStoredMode());
  readonly showLeveling = signal(false);
  readonly quickFilter = signal<QuickFilter>('all');
  readonly mcIterations = signal<number>(2000);
  readonly mcPreset = signal<UncertaintyPreset>('standard');
  readonly openAcc = signal<Record<string, boolean>>({
    time: true,
    budget: true,
    work: true,
    bottlenecks: true
  });

  readonly simulation = signal<MonteCarloResult | null>(null);
  private lastPlanSig = '';

  constructor() {
    effect(() => {
      const p = this.plan();
      const sig = `${p.id}::${p.revision}`;
      if (this.lastPlanSig && this.lastPlanSig !== sig) {
        this.simulation.set(null);
      }
      this.lastPlanSig = sig;
    });
  }

  setMode(next: AnalyticsMode): void {
    this.mode.set(next);
    try {
      localStorage.setItem('jantt.angular.analyticsMode', next);
    } catch {
      // ignore storage errors
    }
  }

  toggleAcc(key: string): void {
    this.openAcc.update((cur) => ({ ...cur, [key]: !cur[key] }));
  }

  readonly metrics = computed(() => {
    const p = this.plan();
    const jd = toJantt(p);
    const gap = jd.meta?.defaultGapDays ?? 1;
    const cpm = calculateCriticalPath(jd.tasks, { defaultGapDays: gap });
    const start = p.meta.start || jd.tasks[0]?.start || cpm.projectEarlyFinish;
    const horizonEnd = p.meta.end || cpm.projectEarlyFinish || start;
    const today = new Date().toISOString().slice(0, 10);
    const statusDate =
      today >= start && today <= horizonEnd
        ? today
        : start && horizonEnd
          ? new Date(
              Math.floor(
                (Date.parse(`${start}T00:00:00Z`) + Date.parse(`${horizonEnd}T00:00:00Z`)) / 2
              )
            )
              .toISOString()
              .slice(0, 10)
          : start;
    const evm = calculateEVM(jd.tasks, { defaultGapDays: gap, statusDate });
    const health = auditScheduleIntegrity(jd.tasks, cpm);
    const pert = calculatePertRisk(jd.tasks, cpm, p.meta.end);
    const durationDays = start && cpm.projectEarlyFinish ? Math.max(1, diffDays(start, cpm.projectEarlyFinish) + 1) : 1;
    const onSchedule = !p.meta.end || cpm.projectEarlyFinish <= p.meta.end;
    return { jd, cpm, evm, health, pert, durationDays, onSchedule };
  });

  readonly dcmaRows = computed<DcmaCheckRow[]>(() => {
    const { jd, health, cpm } = this.metrics();
    const tasks = jd.tasks;
    const lockedCount = tasks.filter((t) => Boolean(t.locked)).length;
    const highDurationCount = tasks.filter((t) => diffDays(t.start, t.end) + 1 > 44).length;
    let nonFs = 0;
    let lags = 0;
    let leads = 0;
    for (const t of tasks) {
      const deps = Array.isArray(t.dependsOn) ? t.dependsOn : t.dependsOn ? [t.dependsOn] : [];
      for (const d of deps) {
        if (typeof d === 'object' && d !== null) {
          if (d.type && d.type !== 'FS') nonFs++;
          if ((d.lagDays ?? 0) > 0) lags++;
          if ((d.lagDays ?? 0) < 0) leads++;
        }
      }
    }
    const outOfSeq = health.issues.filter((i) => i.type === 'out-of-sequence').length;
    const broken = health.issues.filter((i) => i.type === 'broken-chain').length;
    return [
      { id: 'dcma1', label: 'DCMA #1 Fehlende Logik', count: health.missingLogicCount, limitPct: '≤ 5%', passed: health.missingLogicCount <= Math.max(1, Math.floor(tasks.length * 0.05)) },
      { id: 'dcma2', label: 'DCMA #2 Vorlaufzeiten (Leads)', count: leads, limitPct: '0%', passed: leads === 0 },
      { id: 'dcma3', label: 'DCMA #3 Nachlaufzeiten (Lags)', count: lags, limitPct: '≤ 5%', passed: lags === 0 },
      { id: 'dcma4', label: 'DCMA #4 Nicht-FS-Beziehungen', count: nonFs, limitPct: '≤ 10%', passed: nonFs === 0 },
      { id: 'dcma5', label: 'DCMA #5 Harte Terminsperren', count: lockedCount, limitPct: '≤ 5%', passed: lockedCount <= Math.max(2, Math.floor(tasks.length * 0.1)) },
      { id: 'dcma6', label: 'DCMA #6 Hoher Puffer (>44T)', count: health.highFloatCount, limitPct: '≤ 5%', passed: health.highFloatCount === 0 },
      { id: 'dcma7', label: 'DCMA #7 Negativer Puffer', count: health.negativeFloatCount, limitPct: '0%', passed: health.negativeFloatCount === 0 },
      { id: 'dcma8', label: 'DCMA #8 Lange Vorgänge (>44T)', count: highDurationCount, limitPct: '≤ 5%', passed: highDurationCount === 0 },
      { id: 'oos', label: 'Out-of-Sequence Fortschritt', count: outOfSeq, limitPct: '0', passed: outOfSeq === 0 },
      { id: 'broken', label: 'Unterbrochene Kette / Krit. Pfad', count: broken, limitPct: `0 (${cpm.criticalPaths.length} Pfade)`, passed: broken === 0 }
    ];
  });

  readonly sCurvePoints = computed(() => {
    const bac = Math.max(1, this.metrics().evm.bac);
    const points: string[] = [];
    for (let i = 0; i <= 15; i++) {
      const t = i / 15;
      // Smooth logistic S-curve
      const s = 1 / (1 + Math.exp(-8 * (t - 0.5)));
      const sMin = 1 / (1 + Math.exp(4));
      const sMax = 1 / (1 + Math.exp(-4));
      const norm = (s - sMin) / (sMax - sMin);
      const x = 32 + t * 372;
      const y = 132 - norm * 114;
      points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    void bac;
    return points.join(' ');
  });

  readonly sCurveEvY = computed(() => {
    const bac = Math.max(1, this.metrics().evm.bac);
    const ratio = Math.max(0, Math.min(1, this.metrics().evm.ev / bac));
    return 132 - ratio * 114;
  });

  readonly sCurveAcY = computed(() => {
    const bac = Math.max(1, this.metrics().evm.bac);
    const ratio = Math.max(0, Math.min(1.15, this.metrics().evm.ac / bac));
    return Math.max(8, 132 - ratio * 114);
  });

  readonly onTimeProbability = computed(() => {
    const sim = this.simulation();
    if (!sim) return 0;
    return computeHistogramOnTimeProbability(sim.histogram ?? [], this.plan().meta.end);
  });

  readonly recommendedBufferDays = computed(() => {
    const sim = this.simulation();
    if (!sim) return 0;
    const p90 = sim.percentiles['P90']?.durationDays ?? sim.baselineDurationDays;
    return Math.max(0, Math.round(p90 - sim.baselineDurationDays));
  });

  readonly histogramBars = computed(() => {
    const sim = this.simulation();
    if (!sim || !sim.histogram.length) return [];
    const maxFreq = Math.max(0.01, ...sim.histogram.map((b) => b.frequency));
    const bw = 380 / sim.histogram.length;
    const endLimit = this.plan().meta.end;
    return sim.histogram.map((b, idx) => {
      const h = Math.max(3, (b.frequency / maxFreq) * 105);
      return {
        idx,
        x: 20 + idx * bw + 1,
        y: 120 - h,
        w: Math.max(4, bw - 3),
        h,
        withinDeadline: !endLimit || b.endDate <= endLimit
      };
    });
  });

  readonly breakdownCounts = computed(() => {
    const tasks = this.plan().tasks;
    const cpm = this.metrics().cpm;
    const doneIds = new Set(tasks.filter((t) => normalizeWorkflowStatus(t['status']) === 'completed').map((t) => t.id));
    let ready = 0;
    let blocked = 0;
    for (const t of tasks) {
      const st = normalizeWorkflowStatus(t['status']);
      if (st === 'blocked') blocked++;
      const preds = this.plan().links.filter((l) => l.target === t.id).map((l) => l.source);
      if (st === 'not-started' && preds.every((pid) => doneIds.has(pid))) ready++;
    }
    return { ready, blocked, critical: cpm.criticalTaskIds.size };
  });

  readonly breakdownRows = computed(() => {
    const p = this.plan();
    const cpm = this.metrics().cpm;
    const qf = this.quickFilter();
    const doneIds = new Set(p.tasks.filter((t) => normalizeWorkflowStatus(t['status']) === 'completed').map((t) => t.id));
    return p.tasks
      .map((task) => {
        const floatDays = cpm.metrics.get(task.id)?.totalFloat ?? 0;
        const critical = cpm.criticalTaskIds.has(task.id);
        const st = normalizeWorkflowStatus(task['status']);
        const preds = p.links.filter((l) => l.target === task.id).map((l) => l.source);
        const ready = st === 'not-started' && preds.every((pid) => doneIds.has(pid));
        return { task, floatDays, critical, ready, blocked: st === 'blocked' };
      })
      .filter((r) => {
        if (qf === 'critical') return r.critical;
        if (qf === 'blocked') return r.blocked;
        if (qf === 'ready') return r.ready;
        return true;
      });
  });

  runMonteCarlo(): void {
    try {
      const jd = toJantt(this.plan());
      const varianceMap: Record<UncertaintyPreset, { opt: number; pes: number }> = {
        low: { opt: 0.08, pes: 0.14 },
        standard: { opt: 0.2, pes: 0.35 },
        high: { opt: 0.32, pes: 0.56 }
      };
      const v = varianceMap[this.mcPreset()];
      const result = runMonteCarloSimulation(jd.tasks, {
        iterations: this.mcIterations(),
        defaultOptimisticVariance: v.opt,
        defaultPessimisticVariance: v.pes,
        seed: 42
      });
      this.simulation.set(result);
    } catch {
      this.simulation.set(null);
    }
  }

  formatCurrency(amount: number): string {
    return new Intl.NumberFormat('de-DE', {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0
    }).format(amount);
  }
}
