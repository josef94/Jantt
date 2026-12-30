import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal } from '@angular/core';
import {
  detectOverAllocations,
  levelResources,
  type LevelingResult,
  type ResourceAllocation
} from '@jantt/core';
import { toJantt, type ProjectPlan } from 'ngx-jantt';

@Component({
  selector: 'app-resource-leveling-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ws-leveling-card" data-testid="ws-leveling-panel">
      <div class="ws-leveling-head">
        <div>
          <h4>Ressourcenausgleich & Kapazitätsprüfung</h4>
          <p class="ws-muted ws-small">
            Erkennt parallele Mehrfachbelegungen je Verantwortlichem/Team und verschiebt unkritische Vorgänge innerhalb des Puffers.
          </p>
        </div>
        <div class="ws-leveling-controls">
          <label class="ws-inline-control ws-small">
            <span>Kapazität %</span>
            <input
              type="number"
              class="ws-cap-input"
              min="50"
              max="200"
              step="25"
              [value]="capacityPercent()"
              (change)="capacityPercent.set(clampCap($any($event.target).value))"
            />
          </label>
          <button
            type="button"
            class="ws-btn ws-btn-primary ws-btn-sm"
            data-testid="leveling-preview-btn"
            (click)="runPreview()"
          >
            Ausgleich simulieren
          </button>
          @if (preview(); as res) {
            @if (res.adjustments.length > 0 && !readOnly()) {
              <button
                type="button"
                class="ws-btn ws-btn-sm"
                data-testid="leveling-apply-btn"
                (click)="applyPreview()"
              >
                Vorschau anwenden ({{ res.adjustments.length }})
              </button>
            }
          }
        </div>
      </div>

      <!-- Current Overallocation Heatmap Summary -->
      <div class="ws-leveling-heatmap">
        @if (overallocatedResources().length === 0) {
          <div class="ws-badge ws-badge-good">
            ✓ Keine Kapazitätsüberlastung bei {{ capacityPercent() }}% Max-Auslastung erkannt.
          </div>
        } @else {
          <div class="ws-leveling-res-grid">
            @for (entry of overallocatedResources(); track entry.resourceId) {
              <div class="ws-leveling-res-card">
                <div class="ws-leveling-res-top">
                  <strong>{{ entry.resourceId }}</strong>
                  <span class="ws-badge ws-badge-warn">{{ entry.days }} überlastete Tage</span>
                </div>
                <div class="ws-small ws-muted">
                  Spitzenlast: {{ (entry.peakUnits * 100).toFixed(0) }}% (Limit {{ capacityPercent() }}%)
                </div>
              </div>
            }
          </div>
        }
      </div>

      <!-- Leveling Simulation Preview -->
      @if (preview(); as res) {
        <div class="ws-leveling-preview" data-testid="ws-leveling-preview">
          <div class="ws-leveling-summary-row">
            <span><strong>Vorschau:</strong> {{ res.adjustments.length }} Verschiebung(en)</span>
            <span>
              Projektlaufzeit:
              @if (res.projectDurationChanged) {
                <span class="ws-badge ws-badge-warn">+{{ res.daysAdded }} Tag(e)</span>
              } @else {
                <span class="ws-badge ws-badge-good">Endtermin unverändert</span>
              }
            </span>
            <span>Verbleibende Konflikte: {{ res.remainingOverallocations.length }}</span>
          </div>

          @if (res.adjustments.length > 0) {
            <div class="ws-table-wrap">
              <table class="ws-table">
                <thead>
                  <tr>
                    <th>Aufgabe</th>
                    <th>Ressource</th>
                    <th>Vorher</th>
                    <th>Neu</th>
                    <th>Delta</th>
                    <th>Grund</th>
                  </tr>
                </thead>
                <tbody>
                  @for (adj of res.adjustments; track adj.taskId) {
                    <tr>
                      <td><strong>{{ adj.taskId }}</strong></td>
                      <td>{{ adj.resourceId }}</td>
                      <td class="ws-mono">{{ adj.previousStart }} → {{ adj.previousEnd }}</td>
                      <td class="ws-mono">{{ adj.newStart }} → {{ adj.newEnd }}</td>
                      <td>+{{ adj.delayDays }}T</td>
                      <td class="ws-small">{{ adj.reason }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>
      }
    </section>
  `
})
export class ResourceLevelingPanelComponent {
  readonly plan = input.required<ProjectPlan>();
  readonly readOnly = input<boolean>(false);
  readonly planChange = output<ProjectPlan>();

  readonly capacityPercent = signal(100);
  readonly preview = signal<LevelingResult | null>(null);
  private lastSig = '';

  constructor() {
    effect(() => {
      const p = this.plan();
      const cap = this.capacityPercent();
      const sig = `${p.id}::${p.revision}::${cap}`;
      if (this.lastSig && this.lastSig !== sig) {
        this.preview.set(null);
      }
      this.lastSig = sig;
    });
  }

  protected readonly overAllocations = computed<ResourceAllocation[]>(() => {
    try {
      const jd = toJantt(this.plan());
      return detectOverAllocations(jd.tasks, {
        defaultCapacity: this.capacityPercent() / 100,
        defaultGapDays: jd.meta?.defaultGapDays ?? 1
      });
    } catch {
      return [];
    }
  });

  protected readonly overallocatedResources = computed(() => {
    const map = new Map<string, { resourceId: string; days: number; peakUnits: number }>();
    for (const rec of this.overAllocations()) {
      if (!rec.isOverallocated) continue;
      const cur = map.get(rec.resourceId) ?? { resourceId: rec.resourceId, days: 0, peakUnits: 0 };
      cur.days += 1;
      if (rec.totalUnits > cur.peakUnits) cur.peakUnits = rec.totalUnits;
      map.set(rec.resourceId, cur);
    }
    return [...map.values()].sort((a, b) => b.days - a.days);
  });

  clampCap(raw: unknown): number {
    const n = Number(raw);
    if (!Number.isFinite(n)) return 100;
    return Math.max(50, Math.min(200, Math.round(n)));
  }

  runPreview(): void {
    try {
      const jd = toJantt(this.plan());
      const result = levelResources(jd.tasks, {
        defaultCapacity: this.capacityPercent() / 100,
        defaultGapDays: jd.meta?.defaultGapDays ?? 1
      });
      this.preview.set(result);
    } catch {
      this.preview.set(null);
    }
  }

  applyPreview(): void {
    const res = this.preview();
    if (!res || this.readOnly()) return;
    const byId = new Map(res.tasks.map((t) => [t.id, t]));
    const draft = structuredClone(this.plan());
    draft.tasks = draft.tasks.map((orig) => {
      const leveled = byId.get(orig.id);
      if (!leveled) return orig;
      return {
        ...orig,
        start: leveled.start,
        end: leveled.end
      };
    });
    this.preview.set(null);
    this.planChange.emit(draft);
  }
}
