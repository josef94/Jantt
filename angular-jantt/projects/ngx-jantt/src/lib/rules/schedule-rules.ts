import { resolveSchedule } from '@jantt/core';
import type { Task } from '@jantt/core';
import type {
  PlanCheckOptions,
  PlanCheckResult,
  PlanErrorCode,
  PlanRule,
  PlanSupportStatus,
  PlanValidationIssue,
  ProjectLink,
  ProjectPlan,
  ProjectTask
} from '../contracts/project-plan';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

function deepClone<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  return structuredClone(value);
}

export function parseIsoEpochDay(dateStr: unknown): number | null {
  if (typeof dateStr !== 'string') return null;
  const match = ISO_DATE_RE.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const d = new Date(utcMs);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return Math.floor(utcMs / MS_PER_DAY);
}

export function formatIsoEpochDay(epochDay: number): string {
  const d = new Date(epochDay * MS_PER_DAY);
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addCalendarDays(dateStr: string, days: number): string {
  const epoch = parseIsoEpochDay(dateStr);
  if (epoch === null) return dateStr;
  return formatIsoEpochDay(epoch + days);
}

/**
 * Inspects whether a plan uses only features supported for editing in v1:
 * FS links with lagDays === 0, calendar days including weekends, and defaultGapDays === 1 (or omitted).
 */
export function inspectPlanSupport(plan: ProjectPlan): PlanSupportStatus {
  const reasons: string[] = [];

  if (plan.meta?.calendar || plan.meta?.useWorkingDays === true) {
    reasons.push('Abweichender Arbeitszeitkalender wird im Piloten nur im Lesemodus angezeigt.');
  }

  if (
    plan.meta?.defaultGapDays !== undefined &&
    plan.meta.defaultGapDays !== 1
  ) {
    reasons.push(
      `Abweichender Standardabstand (defaultGapDays = ${String(plan.meta.defaultGapDays)}) wird im Piloten nur im Lesemodus unterstützt.`
    );
  }

  for (const task of plan.tasks ?? []) {
    if (task['calendar'] || task['calendarId']) {
      reasons.push(
        `Aufgabe "${task.title || task.id}" nutzt einen eigenen Arbeitszeitkalender (nur Lesemodus).`
      );
    }
  }

  for (const link of plan.links ?? []) {
    const type = (link.type || 'FS').toUpperCase();
    if (type !== 'FS') {
      reasons.push(
        `Beziehungstyp "${type}" in Link "${link.id}" (${link.source} → ${link.target}) wird im Piloten nur im Lesemodus unterstützt.`
      );
    }
    if ((link.lagDays ?? 0) !== 0) {
      reasons.push(
        `Individueller Zeitversatz (${link.lagDays} Tage) in Link "${link.id}" wird im Piloten nur im Lesemodus unterstützt.`
      );
    }
  }

  return {
    supported: reasons.length === 0,
    readOnlyReasons: reasons
  };
}

/** Binary min-heap keyed by original row index for O((V + E) log V) deterministic topo sort. */
class MinIndexHeap {
  private readonly items: Array<{ index: number; id: string }> = [];

  get size(): number {
    return this.items.length;
  }

  push(index: number, id: string): void {
    this.items.push({ index, id });
    this.siftUp(this.items.length - 1);
  }

  pop(): string | undefined {
    const n = this.items.length;
    if (n === 0) return undefined;
    const top = this.items[0].id;
    const last = this.items.pop()!;
    if (n > 1) {
      this.items[0] = last;
      this.siftDown(0);
    }
    return top;
  }

  private siftUp(i: number): void {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent].index <= this.items[i].index) break;
      const tmp = this.items[parent];
      this.items[parent] = this.items[i];
      this.items[i] = tmp;
      i = parent;
    }
  }

  private siftDown(i: number): void {
    const n = this.items.length;
    while (true) {
      let smallest = i;
      const left = (i << 1) + 1;
      const right = left + 1;
      if (left < n && this.items[left].index < this.items[smallest].index) smallest = left;
      if (right < n && this.items[right].index < this.items[smallest].index) smallest = right;
      if (smallest === i) break;
      const tmp = this.items[i];
      this.items[i] = this.items[smallest];
      this.items[smallest] = tmp;
      i = smallest;
    }
  }
}

interface TopoResult {
  order: string[];
  cycleTaskIds: string[] | null;
}

function topologicalSortTasks(tasks: ProjectTask[], links: ProjectLink[]): TopoResult {
  const indexById = new Map<string, number>();
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  tasks.forEach((task, idx) => {
    indexById.set(task.id, idx);
    inDegree.set(task.id, 0);
    adj.set(task.id, []);
  });

  const seenEdges = new Set<string>();
  for (const link of links) {
    if (!indexById.has(link.source) || !indexById.has(link.target)) continue;
    const key = `${link.source}\u0000${link.target}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    adj.get(link.source)!.push(link.target);
    inDegree.set(link.target, (inDegree.get(link.target) ?? 0) + 1);
  }

  const heap = new MinIndexHeap();
  tasks.forEach((task, idx) => {
    if ((inDegree.get(task.id) ?? 0) === 0) {
      heap.push(idx, task.id);
    }
  });

  const order: string[] = [];
  const placed = new Set<string>();
  while (heap.size > 0) {
    const current = heap.pop()!;
    order.push(current);
    placed.add(current);
    for (const next of adj.get(current) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        heap.push(indexById.get(next) ?? 0, next);
      }
    }
  }

  if (order.length < tasks.length) {
    const remaining = tasks.filter((t) => !placed.has(t.id)).map((t) => t.id);
    return { order, cycleTaskIds: remaining };
  }

  return { order, cycleTaskIds: null };
}

/**
 * Resolves FS (lagDays === 0) schedule forward shifts using topological ordering
 * and bijective text-prefixed IDs around `@jantt/core`'s `resolveSchedule`, then
 * verifies every edge and restores original IDs and row order.
 * Never mutates the input plan.
 */
export function resolveProjectSchedule(plan: ProjectPlan): ProjectPlan {
  const cloned = deepClone(plan);
  const tasks = cloned.tasks ?? [];
  const links = cloned.links ?? [];
  if (tasks.length === 0) {
    return cloned;
  }

  const byId = new Map<string, ProjectTask>();
  for (const t of tasks) {
    if (byId.has(t.id)) {
      return cloned;
    }
    byId.set(t.id, t);
  }

  const supportedLinks = links.filter(
    (l) =>
      byId.has(l.source) &&
      byId.has(l.target) &&
      l.source !== l.target &&
      (l.type || 'FS').toUpperCase() === 'FS' &&
      (l.lagDays ?? 0) === 0
  );

  const topo = topologicalSortTasks(tasks, supportedLinks);
  if (topo.cycleTaskIds !== null) {
    return cloned;
  }

  const padWidth = Math.max(4, String(topo.order.length).length);
  const origToPrefixed = new Map<string, string>();
  const prefixedToOrig = new Map<string, string>();
  topo.order.forEach((origId, idx) => {
    const prefixed = `T_${String(idx).padStart(padWidth, '0')}`;
    origToPrefixed.set(origId, prefixed);
    prefixedToOrig.set(prefixed, origId);
  });

  const predsByTarget = new Map<string, string[]>();
  for (const link of supportedLinks) {
    const list = predsByTarget.get(link.target) ?? [];
    list.push(link.source);
    predsByTarget.set(link.target, list);
  }

  const prefixedTasks: Task[] = topo.order.map((origId) => {
    const t = byId.get(origId)!;
    const preds = predsByTarget.get(origId) ?? [];
    return {
      id: origToPrefixed.get(origId)!,
      label: t.title,
      category: t.category || 'general',
      start: t.start,
      end: t.end,
      locked: t.locked,
      milestone: t.milestone,
      dependsOn: preds.map((p) => origToPrefixed.get(p)!)
    };
  });

  const coreResolved = resolveSchedule(prefixedTasks, 1);

  const resolvedDatesByOrigId = new Map<string, { start: string; end: string }>();
  for (const rt of coreResolved) {
    const origId = prefixedToOrig.get(rt.id);
    if (origId) {
      resolvedDatesByOrigId.set(origId, { start: rt.start, end: rt.end });
    }
  }

  // Post-verification of every edge + duration preservation (fallback pass if core diverges)
  let needsFallback = false;
  for (const origId of topo.order) {
    const origTask = byId.get(origId)!;
    const res = resolvedDatesByOrigId.get(origId);
    const origStart = parseIsoEpochDay(origTask.start);
    const origEnd = parseIsoEpochDay(origTask.end);
    if (!res || origStart === null || origEnd === null || origEnd < origStart) {
      continue;
    }
    const resStart = parseIsoEpochDay(res.start);
    const resEnd = parseIsoEpochDay(res.end);
    if (resStart === null || resEnd === null || resEnd - resStart !== origEnd - origStart) {
      needsFallback = true;
      break;
    }
    if (origTask.locked && (resStart !== origStart || resEnd !== origEnd)) {
      needsFallback = true;
      break;
    }
    if (!origTask.locked) {
      const preds = predsByTarget.get(origId) ?? [];
      let requiredStart = origStart;
      for (const predId of preds) {
        const predDates = resolvedDatesByOrigId.get(predId);
        const predEnd = predDates ? parseIsoEpochDay(predDates.end) : null;
        if (predEnd !== null && predEnd + 1 > requiredStart) {
          requiredStart = predEnd + 1;
        }
      }
      if (resStart !== requiredStart) {
        needsFallback = true;
        break;
      }
    }
  }

  if (needsFallback) {
    const exactDates = new Map<string, { start: number; end: number }>();
    for (const origId of topo.order) {
      const origTask = byId.get(origId)!;
      const origStart = parseIsoEpochDay(origTask.start);
      const origEnd = parseIsoEpochDay(origTask.end);
      if (origStart === null || origEnd === null || origEnd < origStart) {
        continue;
      }
      const duration = origEnd - origStart;
      if (origTask.locked) {
        exactDates.set(origId, { start: origStart, end: origEnd });
      } else {
        let minStart = origStart;
        for (const predId of predsByTarget.get(origId) ?? []) {
          const pred = exactDates.get(predId);
          if (pred && pred.end + 1 > minStart) {
            minStart = pred.end + 1;
          }
        }
        exactDates.set(origId, { start: minStart, end: minStart + duration });
      }
    }
    for (const [origId, range] of exactDates.entries()) {
      resolvedDatesByOrigId.set(origId, {
        start: formatIsoEpochDay(range.start),
        end: formatIsoEpochDay(range.end)
      });
    }
  }

  cloned.tasks = tasks.map((task) => {
    const updated = resolvedDatesByOrigId.get(task.id);
    if (!updated) return task;
    return {
      ...task,
      start: updated.start,
      end: updated.end
    };
  });

  return cloned;
}

function buildResult(
  plan: ProjectPlan,
  issues: PlanValidationIssue[],
  support: PlanSupportStatus
): PlanCheckResult {
  const first = issues[0];
  return {
    ok: issues.length === 0,
    plan,
    issues,
    reason: first?.message,
    code: first?.code,
    affectedTaskIds: first?.taskIds,
    affectedLinkIds: first?.linkIds,
    support
  };
}

/**
 * Validates (and optionally resolves) a `ProjectPlan` candidate against an optional confirmed plan
 * and optional host-supplied domain rule. Never mutates inputs.
 *
 * - Default (`autoResolve: true`): forward-shifts unlocked successors before checking links & `meta.end`,
 *   returning the resolved plan in `result.plan`.
 * - Strict snapshot validation (`autoResolve: false`): validates `candidate` dates as-is so violated
 *   dependencies are rejected immediately without auto-shifting.
 * - `rejectUnsupported: true`: rejects plans with unsupported link types, lagDays != 0, working calendars,
 *   or defaultGapDays != 1 with `UNSUPPORTED_FEATURE`.
 */
export function checkProject(
  candidate: ProjectPlan,
  confirmed?: ProjectPlan,
  rule?: PlanRule,
  options?: PlanCheckOptions
): PlanCheckResult {
  const autoResolve = options?.autoResolve ?? true;
  const rejectUnsupported = options?.rejectUnsupported ?? true;
  const allowLockChanges = options?.allowLockChanges ?? false;

  const clonedCandidate = deepClone(candidate);
  const support = inspectPlanSupport(clonedCandidate);
  const issues: PlanValidationIssue[] = [];

  if (rejectUnsupported && !support.supported) {
    issues.push({
      code: 'UNSUPPORTED_FEATURE',
      message: support.readOnlyReasons.join(' ')
    });
    return buildResult(clonedCandidate, issues, support);
  }

  const tasks = clonedCandidate.tasks ?? [];
  const links = clonedCandidate.links ?? [];

  // 1. Validate task IDs & dates
  const taskById = new Map<string, ProjectTask>();
  for (const task of tasks) {
    if (!task || typeof task.id !== 'string' || task.id.trim().length === 0) {
      issues.push({
        code: 'DUPLICATE_TASK_ID',
        message: 'Aufgabe ohne gültige ID gefunden.'
      });
      continue;
    }
    if (taskById.has(task.id)) {
      issues.push({
        code: 'DUPLICATE_TASK_ID',
        message: `Doppelte Aufgaben-ID "${task.id}".`,
        taskIds: [task.id]
      });
      continue;
    }
    taskById.set(task.id, task);

    const startDay = parseIsoEpochDay(task.start);
    const endDay = parseIsoEpochDay(task.end);
    if (startDay === null || endDay === null) {
      issues.push({
        code: 'INVALID_DATE',
        message: `Ungültiges Datum bei Aufgabe "${task.title || task.id}" (${task.start} bis ${task.end}).`,
        taskIds: [task.id]
      });
    } else if (endDay < startDay) {
      issues.push({
        code: 'INVALID_DATE_RANGE',
        message: `Enddatum (${task.end}) liegt vor Startdatum (${task.start}) bei Aufgabe "${task.title || task.id}".`,
        taskIds: [task.id]
      });
    }
  }

  // 2. Validate meta.end if present
  const metaEndStr = clonedCandidate.meta?.end;
  let metaEndDay: number | null = null;
  if (metaEndStr !== undefined && metaEndStr !== null && metaEndStr !== '') {
    metaEndDay = parseIsoEpochDay(metaEndStr);
    if (metaEndDay === null) {
      issues.push({
        code: 'INVALID_DATE',
        message: `Ungültiges Projektenddatum in meta.end: "${String(metaEndStr)}".`
      });
    }
  }

  // 3. Validate links
  const seenLinkIds = new Set<string>();
  for (const link of links) {
    if (!link.id || seenLinkIds.has(link.id)) {
      issues.push({
        code: 'DUPLICATE_LINK_ID',
        message: `Doppelte oder fehlende Link-ID "${link.id}".`,
        linkIds: link.id ? [link.id] : undefined
      });
    } else {
      seenLinkIds.add(link.id);
    }

    if (link.source === link.target) {
      issues.push({
        code: 'SELF_DEPENDENCY',
        message: `Aufgabe "${link.source}" darf nicht von sich selbst abhängen.`,
        taskIds: [link.source],
        linkIds: [link.id]
      });
    }
    if (!taskById.has(link.source)) {
      issues.push({
        code: 'MISSING_PREDECESSOR',
        message: `Unbekannter Vorgänger "${link.source}" für Aufgabe "${link.target}".`,
        taskIds: [link.target],
        linkIds: [link.id]
      });
    }
    if (!taskById.has(link.target)) {
      issues.push({
        code: 'MISSING_LINK_TARGET',
        message: `Unbekannter Nachfolger "${link.target}" in Link "${link.id}".`,
        taskIds: [link.source],
        linkIds: [link.id]
      });
    }
  }

  // 4. Compare locked tasks and lock-flag changes against confirmed plan
  if (confirmed) {
    const confirmedById = new Map<string, ProjectTask>();
    for (const ct of confirmed.tasks ?? []) {
      confirmedById.set(ct.id, ct);
    }
    for (const task of tasks) {
      const prev = confirmedById.get(task.id);
      if (prev) {
        if (!allowLockChanges && Boolean(prev.locked) !== Boolean(task.locked)) {
          issues.push({
            code: 'LOCKED_TASK_MODIFIED',
            message: `Sperrstatus der Aufgabe "${task.title || task.id}" darf ohne Berechtigung nicht geändert werden.`,
            taskIds: [task.id]
          });
        }
        if ((prev.locked || task.locked) && (task.start !== prev.start || task.end !== prev.end)) {
          issues.push({
            code: 'LOCKED_TASK_MODIFIED',
            message: `Gesperrte Aufgabe "${task.title || task.id}" darf zeitlich nicht verändert werden (${prev.start}–${prev.end}).`,
            taskIds: [task.id]
          });
        }
      }
    }
  }

  if (issues.length > 0) {
    return buildResult(clonedCandidate, issues, support);
  }

  // 5. Cycle detection across all links
  const topo = topologicalSortTasks(tasks, links);
  if (topo.cycleTaskIds !== null) {
    const cycleLabels = topo.cycleTaskIds
      .map((id) => taskById.get(id)?.title || id)
      .join(' → ');
    issues.push({
      code: 'CYCLE_DETECTED',
      message: `Zyklische Abhängigkeit erkannt (${cycleLabels}).`,
      taskIds: topo.cycleTaskIds
    });
    return buildResult(clonedCandidate, issues, support);
  }

  // 6. Resolve schedule (when autoResolve === true) or keep candidate dates as-is
  const checkedPlan = autoResolve ? resolveProjectSchedule(clonedCandidate) : clonedCandidate;
  const resolvedById = new Map<string, ProjectTask>();
  for (const t of checkedPlan.tasks) {
    resolvedById.set(t.id, t);
  }

  // 7. Verify locked tasks & every FS lag-0 link
  for (const link of checkedPlan.links) {
    const type = (link.type || 'FS').toUpperCase();
    const lag = link.lagDays ?? 0;
    if (type !== 'FS' || lag !== 0) {
      continue;
    }
    const pred = resolvedById.get(link.source)!;
    const succ = resolvedById.get(link.target)!;
    const predEnd = parseIsoEpochDay(pred.end)!;
    const succStart = parseIsoEpochDay(succ.start)!;
    if (succStart <= predEnd) {
      const code: PlanErrorCode = succ.locked ? 'LOCKED_TASK_CONFLICT' : 'DEPENDENCY_VIOLATED';
      const msg = succ.locked
        ? `Gesperrter Nachfolger "${succ.title || succ.id}" (${succ.start}) kann nicht nach "${pred.title || pred.id}" (Ende ${pred.end}) verschoben werden.`
        : `Abhängigkeit verletzt: "${succ.title || succ.id}" (${succ.start}) beginnt nicht nach "${pred.title || pred.id}" (${pred.end}).`;
      issues.push({
        code,
        message: msg,
        taskIds: [pred.id, succ.id],
        linkIds: [link.id]
      });
    }
  }

  // 8. Check project boundary meta.end
  if (metaEndDay !== null && metaEndStr) {
    for (const task of checkedPlan.tasks) {
      const taskEnd = parseIsoEpochDay(task.end);
      if (taskEnd !== null && taskEnd > metaEndDay) {
        issues.push({
          code: 'PROJECT_END_EXCEEDED',
          message: `Aufgabe "${task.title || task.id}" endet am ${task.end} und überschreitet das Projektende ${metaEndStr}.`,
          taskIds: [task.id]
        });
      }
    }
  }

  // 9. Optional host domain rule
  if (issues.length === 0 && typeof rule === 'function') {
    const ruleMessage = rule(deepClone(checkedPlan), deepClone(confirmed ?? clonedCandidate));
    if (typeof ruleMessage === 'string' && ruleMessage.trim().length > 0) {
      issues.push({
        code: 'CUSTOM_RULE_REJECTED',
        message: ruleMessage.trim()
      });
    }
  }

  return buildResult(checkedPlan, issues, support);
}
