import { ChangeDetectionStrategy, Component, computed, effect, input, signal } from '@angular/core';
import {
  auditScheduleIntegrity,
  calculateCriticalPath,
  calculateEVM,
  runMonteCarloSimulation
} from '@jantt/core';
import { toJantt, type ProjectPlan } from 'ngx-jantt';

interface MonteCarloSummary {
  iterations: number;
  p50Date: string;
  p80Date: string;
  p90Date: string;
  onTimeProbability: number;
}

@Component({
  selector: 'app-analytics-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ws-analytics" data-testid="ws-analytics-view">
      <div class="ws-kpi-grid">
        <article class="ws-kpi-card">
          <span class="ws-kpi-label">Aufgaben & Verknüpfungen</span>
          <strong class="ws-kpi-value">{{ plan().tasks.length }} / {{ plan().links.length }}</strong>
          <span class="ws-kpi-sub">Projektende: {{ plan().meta.end || 'offen' }}</span>
        </article>

        <article class="ws-kpi-card">
          <span class="ws-kpi-label">Kritischer Pfad (CPM)</span>
          <strong class="ws-kpi-value">{{ cpm().criticalTaskIds.size }} Aufgaben</strong>
          <span class="ws-kpi-sub">Frühestes Ende: {{ cpm().projectEarlyFinish || '–' }}</span>
        </article>

        <article class="ws-kpi-card">
          <span class="ws-kpi-label">Schedule Health</span>
          <strong class="ws-kpi-value">{{ health().grade }} ({{ health().healthScore }}/100)</strong>
          <span class="ws-kpi-sub">{{ health().issues.length }} Hinweise erkannt</span>
        </article>

        <article class="ws-kpi-card">
          <span class="ws-kpi-label">Budget (BAC / Ist / SPI)</span>
          <strong class="ws-kpi-value">{{ formatEur(evm().bac) }}</strong>
          <span class="ws-kpi-sub">
            Ist: {{ formatEur(evm().ac) }} · SPI {{ evm().spi.toFixed(2) }} · Fortschritt {{ Math.round(evm().projectProgressPercent) }}%
          </span>
        </article>
      </div>

      <div class="ws-analytics-two-col">
        <section class="ws-panel">
          <h3 class="ws-section-title">Kritischer Pfad & Pufferzeiten</h3>
          <div class="ws-table-wrap">
            <table class="ws-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Aufgabe</th>
                  <th>Zeitraum</th>
                  <th>Puffer</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                @for (row of cpmRows(); track row.id) {
                  <tr>
                    <td><span class="ws-mono-id">{{ row.id }}</span></td>
                    <td>{{ row.title }}</td>
                    <td class="ws-nowrap">{{ row.start }} → {{ row.end }}</td>
                    <td>{{ row.slackLabel }}</td>
                    <td>
                      @if (row.isCritical) {
                        <span class="ws-chip ws-chip-critical">Kritisch</span>
                      } @else {
                        <span class="ws-chip">Puffer</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <section class="ws-panel">
          <div class="ws-section-head">
            <h3 class="ws-section-title">Monte-Carlo-Risikosimulation</h3>
            <button
              type="button"
              class="ws-btn ws-btn-primary"
              data-testid="ws-run-montecarlo"
              (click)="runSimulation()"
            >
              500 Läufe simulieren
            </button>
          </div>

          @if (simulation(); as sim) {
            <div class="ws-mc-grid" data-testid="ws-montecarlo-result">
              <div><span>P50 (Median):</span> <strong>{{ sim.p50Date }}</strong></div>
              <div><span>P80:</span> <strong>{{ sim.p80Date }}</strong></div>
              <div><span>P90 (Konservativ):</span> <strong>{{ sim.p90Date }}</strong></div>
              <div><span>Termintreue:</span> <strong>{{ Math.round(sim.onTimeProbability * 100) }}%</strong></div>
            </div>
          } @else {
            <p class="ws-muted">
              Starte eine lokale PERT-/Monte-Carlo-Simulation auf Basis der aktuellen Abhängigkeitskette über <code>@jantt/core</code>.
            </p>
          }

          <h3 class="ws-section-title" style="margin-top: 16px;">Schedule-Health-Prüfpunkte</h3>
          <ul class="ws-health-list">
            @for (issue of health().issues.slice(0, 6); track $index) {
              <li>
                <span class="ws-chip" [class.ws-chip-critical]="issue.severity === 'high'">{{ issue.severity }}</span>
                <span>{{ issue.message }}</span>
              </li>
            } @empty {
              <li class="ws-muted">Keine kritischen Planungsfehler gefunden.</li>
            }
          </ul>
        </section>
      </div>
    </div>
  `
})
export class AnalyticsViewComponent {
  readonly plan = input.required<ProjectPlan>();
  readonly Math = Math;
  readonly simulation = signal<MonteCarloSummary | null>(null);

  constructor() {
    effect(() => {
      // Clear stale simulation output whenever active plan or revision changes
      this.plan().id;
      this.plan().revision;
      this.simulation.set(null);
    });
  }

  readonly janttData = computed(() => toJantt(this.plan()));

  readonly cpm = computed(() =>
    calculateCriticalPath(this.janttData().tasks, {
      defaultGapDays: this.plan().meta.defaultGapDays ?? 1,
      targetDate: this.plan().meta.end
    })
  );

  readonly evm = computed(() => calculateEVM(this.janttData().tasks));

  readonly health = computed(() => auditScheduleIntegrity(this.janttData().tasks, this.cpm()));

  readonly cpmRows = computed(() => {
    const metrics = this.cpm().metrics;
    return this.plan().tasks.map((t) => {
      const m = metrics.get(t.id);
      return {
        id: t.id,
        title: t.title,
        start: t.start,
        end: t.end,
        isCritical: Boolean(m?.isCritical),
        slackLabel: m?.slackLabel ?? '0d'
      };
    });
  });

  formatEur(amount: number): string {
    return `${Math.round(amount).toLocaleString('de-AT')} €`;
  }

  runSimulation(): void {
    const res = runMonteCarloSimulation(this.janttData().tasks, {
      iterations: 500,
      seed: 42
    });

    const pct = res.percentiles as Record<string, { completionDate?: string; durationDays?: number } | undefined>;
    const pickDate = (...keys: string[]) => {
      for (const k of keys) {
        if (pct[k]?.completionDate) return pct[k]!.completionDate!;
      }
      return res.meanCompletionDate || this.cpm().projectEarlyFinish;
    };

    const targetDate = this.plan().meta.end || res.baselineCompletionDate || this.cpm().projectEarlyFinish;
    const onTimeProb = computeHistogramOnTimeProbability(res.histogram, targetDate);

    this.simulation.set({
      iterations: res.iterations,
      p50Date: pickDate('P50', 'p50', '50'),
      p80Date: pickDate('P80', 'p80', '80'),
      p90Date: pickDate('P90', 'p90', '90'),
      onTimeProbability: onTimeProb
    });
  }
}

function toDayEpoch(isoDate: string): number {
  return Math.floor(Date.parse(`${isoDate}T00:00:00Z`) / 86_400_000);
}

function computeHistogramOnTimeProbability(
  histogram: ReadonlyArray<{ startDate: string; endDate: string; frequency: number }>,
  targetDate: string | undefined
): number {
  if (!targetDate || !Array.isArray(histogram) || histogram.length === 0) {
    return 0;
  }
  const targetDay = toDayEpoch(targetDate);
  if (!Number.isFinite(targetDay)) return 0;

  let prob = 0;
  for (const bin of histogram) {
    const s = toDayEpoch(bin.startDate);
    const e = toDayEpoch(bin.endDate);
    if (!Number.isFinite(s) || !Number.isFinite(e)) continue;
    if (e <= targetDay) {
      prob += bin.frequency;
    } else if (s <= targetDay && e > s) {
      const fraction = Math.min(1, Math.max(0, (targetDay - s) / (e - s)));
      prob += bin.frequency * fraction;
    }
  }
  return Math.min(1, Math.max(0, prob));
}
