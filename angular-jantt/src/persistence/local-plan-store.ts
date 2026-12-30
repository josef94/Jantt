import { checkProject, inspectPlanSupport } from '#ngx-jantt/rules';
import type {
  PersistenceResult,
  PlanPersistenceAdapter,
  ProjectPlan
} from '#ngx-jantt/contracts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type SimulatedFaultMode =
  | 'normal'
  | 'forbidden'
  | 'rule_violation'
  | 'version_conflict'
  | 'connection_lost_committed'
  | 'connection_lost_uncommitted';

const DEFAULT_STORAGE_KEY = 'ngx-jantt.demo.plans.v1';

export class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

/**
 * Explicitly marked local test persistence adapter for synthetic demo data.
 * Simulates atomic save of tasks + links, optimistic locking via revision numbers,
 * permission checks, rule validation, and network drops.
 */
export class LocalTestPlanStore implements PlanPersistenceAdapter {
  readonly isSimulated = true;

  private faultMode: SimulatedFaultMode = 'normal';
  private saveCallCount = 0;
  private readonly storage: StorageLike;
  private readonly storageKey: string;
  private readonly seedFactory: () => Record<string, ProjectPlan>;

  constructor(
    seedFactory: () => Record<string, ProjectPlan>,
    storage?: StorageLike,
    storageKey = DEFAULT_STORAGE_KEY
  ) {
    this.seedFactory = seedFactory;
    this.storage = storage ?? (typeof globalThis !== 'undefined' && 'localStorage' in globalThis ? globalThis.localStorage : new MemoryStorage());
    this.storageKey = storageKey;
    this.ensureSeeded();
  }

  setFaultMode(mode: SimulatedFaultMode): void {
    this.faultMode = mode;
  }

  getFaultMode(): SimulatedFaultMode {
    return this.faultMode;
  }

  getSaveCallCount(): number {
    return this.saveCallCount;
  }

  resetDemo(): void {
    const seeded = this.seedFactory();
    this.writeAll(seeded);
    this.faultMode = 'normal';
  }

  async load(id: string): Promise<PersistenceResult<ProjectPlan>> {
    const all = this.readAll();
    const found = all[id];
    if (!found) {
      return {
        ok: false,
        error: {
          kind: 'NOT_FOUND',
          message: `Plan "${id}" wurde im lokalen Testspeicher nicht gefunden.`
        }
      };
    }
    return { ok: true, value: structuredClone(found) };
  }

  async save(
    plan: ProjectPlan,
    expectedRevision: number
  ): Promise<PersistenceResult<ProjectPlan>> {
    this.saveCallCount += 1;
    const all = this.readAll();
    const current = all[plan.id];

    if (!current) {
      return {
        ok: false,
        error: {
          kind: 'NOT_FOUND',
          message: `Plan "${plan.id}" existiert nicht.`
        }
      };
    }

    const activeFault = this.faultMode;

    if (activeFault === 'forbidden') {
      return {
        ok: false,
        error: {
          kind: 'FORBIDDEN',
          message: 'Speichern abgelehnt (simuliert: HTTP 403 – nur Leserechte).'
        }
      };
    }

    if (activeFault === 'rule_violation') {
      return {
        ok: false,
        error: {
          kind: 'RULE_VIOLATION',
          message: 'Server-Regelprüfung fehlgeschlagen (simuliert: HTTP 422 – unzulässiger Planstand).'
        }
      };
    }

    if (activeFault === 'version_conflict') {
      // Simulate concurrent edit by another user on the server without overwriting it
      const simulatedRemote = structuredClone(current);
      simulatedRemote.revision = Math.max(current.revision, expectedRevision) + 1;
      if (simulatedRemote.tasks.length > 0) {
        const suffix = ' (Server-Update)';
        if (!simulatedRemote.tasks[0].title.endsWith(suffix)) {
          simulatedRemote.tasks[0].title = `${simulatedRemote.tasks[0].title}${suffix}`;
        }
      }
      all[plan.id] = simulatedRemote;
      this.writeAll(all);
      this.faultMode = 'normal';
      return {
        ok: false,
        error: {
          kind: 'VERSION_CONFLICT',
          message: `Versionskonflikt (simuliert: HTTP 409): Erwartet Version ${expectedRevision}, Server hat Version ${simulatedRemote.revision}.`,
          serverPlan: structuredClone(simulatedRemote),
          localDraft: structuredClone(plan)
        }
      };
    }

    // Real optimistic-concurrency check on stored revision
    if (current.revision !== expectedRevision) {
      return {
        ok: false,
        error: {
          kind: 'VERSION_CONFLICT',
          message: `Versionskonflikt: Erwartet Version ${expectedRevision}, aktueller Stand ist Version ${current.revision}.`,
          serverPlan: structuredClone(current),
          localDraft: structuredClone(plan)
        }
      };
    }

    // Reject edits to plans that contain unsupported features (read-only only)
    const existingSupport = inspectPlanSupport(current);
    if (!existingSupport.supported) {
      return {
        ok: false,
        error: {
          kind: 'RULE_VIOLATION',
          code: 'UNSUPPORTED_FEATURE',
          message: `Speichern abgelehnt (Plan ist schreibgeschützt): ${existingSupport.readOnlyReasons.join(' ')}`
        }
      };
    }

    // Server-side rule validation of tasks + links together (incl. unsupported feature check)
    const validation = checkProject(plan, current, undefined, {
      rejectUnsupported: true,
      allowLockChanges: false
    });
    if (!validation.ok) {
      return {
        ok: false,
        error: {
          kind: 'RULE_VIOLATION',
          code: validation.code,
          message: validation.reason ?? 'Server-Regelprüfung hat den Plan abgelehnt.'
        }
      };
    }

    if (activeFault === 'connection_lost_uncommitted') {
      this.faultMode = 'normal';
      return {
        ok: false,
        error: {
          kind: 'CONNECTION_LOST',
          message: 'Verbindung abgebrochen (simuliert: Speicherstand unbekannt, nicht gespeichert). Bitte zuerst Serverstand prüfen.',
          localDraft: structuredClone(plan)
        }
      };
    }

    // Atomic commit of tasks + links + incremented revision
    const committed: ProjectPlan = {
      ...structuredClone(validation.plan),
      revision: current.revision + 1
    };
    all[plan.id] = committed;
    this.writeAll(all);

    if (activeFault === 'connection_lost_committed') {
      this.faultMode = 'normal';
      return {
        ok: false,
        error: {
          kind: 'CONNECTION_LOST',
          message: 'Verbindung nach dem Senden abgebrochen (simuliert: Speicherstand unklar). Bitte zuerst Serverstand abfragen.',
          localDraft: structuredClone(validation.plan)
        }
      };
    }

    return { ok: true, value: structuredClone(committed) };
  }

  private ensureSeeded(): void {
    const raw = this.storage.getItem(this.storageKey);
    if (!raw) {
      this.writeAll(this.seedFactory());
    }
  }

  private readAll(): Record<string, ProjectPlan> {
    const seeded = this.seedFactory();
    const raw = this.storage.getItem(this.storageKey);
    if (!raw) {
      this.writeAll(seeded);
      return seeded;
    }
    try {
      const parsed = JSON.parse(raw) as Record<string, ProjectPlan>;
      let mergedNewSeed = false;
      for (const [id, plan] of Object.entries(seeded)) {
        if (!parsed[id]) {
          parsed[id] = plan;
          mergedNewSeed = true;
        }
      }
      if (mergedNewSeed) {
        this.writeAll(parsed);
      }
      return parsed;
    } catch {
      this.writeAll(seeded);
      return seeded;
    }
  }

  private writeAll(plans: Record<string, ProjectPlan>): void {
    this.storage.setItem(this.storageKey, JSON.stringify(plans));
  }
}
