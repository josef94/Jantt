import type { CategoriesMap, DependencyItem, DependencyObject, JanttData, Task } from '@jantt/core';
import type { JanttLocale } from '../i18n/messages';
import type {
  AdapterConversionResult,
  CreateLinkIdFn,
  PlanErrorCode,
  ProjectLink,
  ProjectLinkType,
  ProjectPlan,
  ProjectTask
} from '../contracts/project-plan';

export interface AdapterOptions {
  locale?: JanttLocale;
}

interface AdapterMessages {
  defaultCategory: string;
  emptyPredecessor: (targetTaskId: string) => string;
  missingObjectPredId: (targetTaskId: string) => string;
  invalidDependency: (targetTaskId: string) => string;
  missingTasksArray: string;
  missingTaskId: string;
  duplicateTaskId: (taskId: string) => string;
  ambiguousLink: (source: string, target: string) => string;
  invalidGeneratedLinkId: (linkId: string) => string;
}

const ADAPTER_MESSAGES_EN: AdapterMessages = {
  defaultCategory: 'General',
  emptyPredecessor: (id) => `Empty predecessor entry on task "${id}".`,
  missingObjectPredId: (id) => `Dependency object without a valid predecessor ID on task "${id}".`,
  invalidDependency: (id) => `Unrecognized dependency entry on task "${id}".`,
  missingTasksArray: 'Invalid Jantt data: task list is missing.',
  missingTaskId: 'Task without a unique string ID in Jantt data.',
  duplicateTaskId: (id) => `Ambiguous duplicate task ID "${id}" during conversion.`,
  ambiguousLink: (s, t) => `Ambiguous link mapping between "${s}" and "${t}".`,
  invalidGeneratedLinkId: (id) => `Link ID "${id}" is empty or already in use.`
};

const ADAPTER_MESSAGES_DE: AdapterMessages = {
  defaultCategory: 'Allgemein',
  emptyPredecessor: (id) => `Leere Vorgänger-Angabe bei Aufgabe "${id}".`,
  missingObjectPredId: (id) => `Beziehungsobjekt ohne gültige Vorgänger-ID bei Aufgabe "${id}".`,
  invalidDependency: (id) => `Nicht zuordenbare Abhängigkeit bei Aufgabe "${id}".`,
  missingTasksArray: 'Ungültige Jantt-Daten: Aufgabenliste fehlt.',
  missingTaskId: 'Aufgabe ohne eindeutige String-ID in den Jantt-Daten.',
  duplicateTaskId: (id) => `Mehrdeutige doppelte Aufgaben-ID "${id}" bei der Rückumwandlung.`,
  ambiguousLink: (s, t) => `Mehrdeutige Link-Zuordnung zwischen "${s}" und "${t}".`,
  invalidGeneratedLinkId: (id) => `Link-ID "${id}" ist leer oder bereits vergeben.`
};

function getAdapterMessages(locale: JanttLocale = 'en'): AdapterMessages {
  return locale === 'de' ? ADAPTER_MESSAGES_DE : ADAPTER_MESSAGES_EN;
}

const INTERNAL_DEFAULT_CATEGORY = '__ngx_default_cat__';
const VALID_LINK_TYPES = new Set(['FS', 'SS', 'FF', 'SF']);
const TYPED_DEP_REGEX = /^(.+?):(FS|SS|FF|SF)(?:\s*([+-]\d+)\s*(?:d|days?)?)?$/i;

export class AdapterMappingError extends Error {
  readonly code: PlanErrorCode;
  readonly taskIds?: string[];
  readonly linkIds?: string[];

  constructor(code: PlanErrorCode, message: string, taskIds?: string[], linkIds?: string[]) {
    super(message);
    this.name = 'AdapterMappingError';
    this.code = code;
    this.taskIds = taskIds;
    this.linkIds = linkIds;
  }
}

function deepClone<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  return structuredClone(value);
}

export function defaultCreateLinkId(
  _source: string,
  _target: string,
  existingIds: ReadonlySet<string>
): string {
  let index = 1;
  while (existingIds.has(`L${index}`)) {
    index += 1;
  }
  return `L${index}`;
}

/**
 * Converts a domain `ProjectPlan` into a working-copy `JanttData` structure.
 * Input data is never mutated, and missing domain categories use an internal sentinel so round-trips remain lossless.
 */
export function toJantt(plan: ProjectPlan, options?: AdapterOptions): JanttData {
  const msg = getAdapterMessages(options?.locale ?? 'en');
  const categories: CategoriesMap = {};
  if (plan.categories) {
    for (const [key, cat] of Object.entries(plan.categories)) {
      if (key !== INTERNAL_DEFAULT_CATEGORY) {
        categories[key] = deepClone(cat);
      }
    }
  }

  let needsDefaultCategory = false;
  const linksByTarget = new Map<string, ProjectLink[]>();
  for (const link of plan.links ?? []) {
    const list = linksByTarget.get(link.target) ?? [];
    list.push(link);
    linksByTarget.set(link.target, list);
  }

  const tasks: Task[] = (plan.tasks ?? []).map((task) => {
    const hasExplicitCategory =
      typeof task.category === 'string' && task.category.trim().length > 0;
    const domainCategory = hasExplicitCategory ? task.category! : INTERNAL_DEFAULT_CATEGORY;

    if (!hasExplicitCategory) {
      needsDefaultCategory = true;
    } else if (!categories[domainCategory]) {
      categories[domainCategory] = {
        label: domainCategory,
        color: task.color || '#3B82F6',
        __ngxSynthesized: true
      };
    }

    const incomingLinks = linksByTarget.get(task.id) ?? [];
    let dependsOn: Task['dependsOn'];
    if (incomingLinks.length > 0) {
      dependsOn = incomingLinks.map((link): DependencyItem => {
        const type = (link.type || 'FS').toUpperCase() as ProjectLinkType;
        const lag = link.lagDays ?? 0;
        if (type === 'FS' && lag === 0) {
          return link.source;
        }
        return {
          id: link.source,
          type: VALID_LINK_TYPES.has(type) ? (type as DependencyObject['type']) : 'FS',
          lagDays: lag,
          lag
        };
      });
    }

    const {
      id,
      title,
      start,
      end,
      category: _domainCategory,
      color,
      locked,
      assignee,
      role,
      progress,
      milestone,
      notes,
      fields,
      ...rest
    } = task;

    const janttTask: Task = {
      ...deepClone(rest),
      id: String(id),
      label: title,
      category: domainCategory,
      start,
      end
    };

    if (color !== undefined) janttTask['color'] = color;
    if (locked !== undefined) janttTask.locked = locked;
    if (assignee !== undefined) janttTask.assignee = assignee;
    if (role !== undefined) janttTask['role'] = role;
    if (progress !== undefined) janttTask.progress = progress;
    if (milestone !== undefined) janttTask.milestone = milestone;
    if (notes !== undefined) janttTask.notes = notes;
    if (fields !== undefined) janttTask.fields = deepClone(fields);
    if (dependsOn !== undefined) janttTask.dependsOn = dependsOn;

    return janttTask;
  });

  if (needsDefaultCategory) {
    categories[INTERNAL_DEFAULT_CATEGORY] = { label: msg.defaultCategory, color: '#3B82F6' };
  }

  return {
    meta: {
      ...deepClone(plan.meta ?? {}),
      defaultGapDays: plan.meta?.defaultGapDays ?? 1
    } as JanttData['meta'],
    categories,
    tasks
  };
}

interface ParsedDependency {
  source: string;
  type: ProjectLinkType;
  lagDays: number;
}

function parseSingleDependencyItem(
  item: unknown,
  knownTaskIds: ReadonlySet<string>,
  targetTaskId: string,
  msg: AdapterMessages
): ParsedDependency {
  if (typeof item === 'string') {
    const trimmed = item.trim();
    if (!trimmed) {
      throw new AdapterMappingError(
        'AMBIGUOUS_MAPPING',
        msg.emptyPredecessor(targetTaskId),
        [targetTaskId]
      );
    }
    if (knownTaskIds.has(trimmed)) {
      return { source: trimmed, type: 'FS', lagDays: 0 };
    }
    const typedMatch = trimmed.match(TYPED_DEP_REGEX);
    if (typedMatch) {
      const source = typedMatch[1].trim();
      const type = typedMatch[2].toUpperCase() as ProjectLinkType;
      const lagDays = typedMatch[3] ? Number.parseInt(typedMatch[3], 10) : 0;
      return { source, type, lagDays: Number.isFinite(lagDays) ? lagDays : 0 };
    }
    return { source: trimmed, type: 'FS', lagDays: 0 };
  }

  if (item && typeof item === 'object') {
    const obj = item as Record<string, unknown>;
    const rawId = obj['id'];
    if (typeof rawId !== 'string' || rawId.trim().length === 0) {
      throw new AdapterMappingError(
        'AMBIGUOUS_MAPPING',
        msg.missingObjectPredId(targetTaskId),
        [targetTaskId]
      );
    }
    const rawType = typeof obj['type'] === 'string' ? obj['type'].toUpperCase() : 'FS';
    const rawLag =
      typeof obj['lagDays'] === 'number'
        ? obj['lagDays']
        : typeof obj['lag'] === 'number'
          ? obj['lag']
          : 0;
    return {
      source: rawId.trim(),
      type: rawType as ProjectLinkType,
      lagDays: Number.isFinite(rawLag) ? rawLag : 0
    };
  }

  throw new AdapterMappingError(
    'AMBIGUOUS_MAPPING',
    msg.invalidDependency(targetTaskId),
    [targetTaskId]
  );
}

function parseDependsOn(
  raw: Task['dependsOn'],
  knownTaskIds: ReadonlySet<string>,
  targetTaskId: string,
  msg: AdapterMessages
): ParsedDependency[] {
  if (raw === undefined || raw === null || raw === '') {
    return [];
  }
  if (typeof raw === 'string') {
    if (knownTaskIds.has(raw)) {
      return [{ source: raw, type: 'FS', lagDays: 0 }];
    }
    const parts = raw
      .split(/[;,]/)
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    return parts.map((part) => parseSingleDependencyItem(part, knownTaskIds, targetTaskId, msg));
  }
  if (Array.isArray(raw)) {
    return raw
      .filter((entry) => entry !== null && entry !== undefined && entry !== '')
      .map((entry) => parseSingleDependencyItem(entry, knownTaskIds, targetTaskId, msg));
  }
  return [parseSingleDependencyItem(raw, knownTaskIds, targetTaskId, msg)];
}

/**
 * Converts a modified `JanttData` draft back to a `ProjectPlan`, preserving
 * original meta keys, categories, task fields, roles, row order, and unchanged link IDs
 * without leaking internal adapter defaults.
 */
export function fromJantt(
  data: JanttData,
  previous: ProjectPlan,
  createLinkId: CreateLinkIdFn = defaultCreateLinkId,
  options?: AdapterOptions
): ProjectPlan {
  const msg = getAdapterMessages(options?.locale ?? 'en');
  if (!data || !Array.isArray(data.tasks)) {
    throw new AdapterMappingError('AMBIGUOUS_MAPPING', msg.missingTasksArray);
  }

  const prevTaskById = new Map<string, ProjectTask>();
  for (const t of previous.tasks ?? []) {
    prevTaskById.set(t.id, t);
  }

  const seenTaskIds = new Set<string>();
  for (const rawTask of data.tasks) {
    if (!rawTask || typeof rawTask.id !== 'string' || rawTask.id.trim().length === 0) {
      throw new AdapterMappingError('AMBIGUOUS_MAPPING', msg.missingTaskId);
    }
    if (seenTaskIds.has(rawTask.id)) {
      throw new AdapterMappingError(
        'AMBIGUOUS_MAPPING',
        msg.duplicateTaskId(rawTask.id),
        [rawTask.id]
      );
    }
    seenTaskIds.add(rawTask.id);
  }

  const hasPrevCategories = previous.categories !== undefined;
  const nextCategories: Record<
    string,
    { label: string; color: string; soft?: string; [key: string]: unknown }
  > = hasPrevCategories ? deepClone(previous.categories!) : {};
  let addedDomainCategory = false;

  if (data.categories) {
    for (const [key, cat] of Object.entries(data.categories)) {
      if (key !== INTERNAL_DEFAULT_CATEGORY && !nextCategories[key] && !cat?.['__ngxSynthesized']) {
        const cleaned = deepClone(cat);
        delete cleaned['__ngxSynthesized'];
        nextCategories[key] = cleaned;
        addedDomainCategory = true;
      }
    }
  }

  const nextTasks: ProjectTask[] = data.tasks.map((janttTask) => {
    const prevTask = prevTaskById.get(janttTask.id);
    const rawCatKey = janttTask.category;
    const domainCategory =
      rawCatKey && rawCatKey !== INTERNAL_DEFAULT_CATEGORY ? rawCatKey : prevTask?.category;
    const rawColor = janttTask['color'];
    const colorExplicitlyCleared = rawColor === null || rawColor === '';
    const resolvedColor = colorExplicitlyCleared
      ? undefined
      : typeof rawColor === 'string' && rawColor.trim().length > 0
        ? rawColor
        : prevTask?.color;

    const {
      id,
      label,
      name,
      category: _janttCategory,
      dependsOn: _dependsOn,
      start,
      end,
      locked,
      assignee,
      progress,
      milestone,
      notes,
      fields,
      ...extraFromJantt
    } = janttTask;
    delete extraFromJantt['color'];

    const mergedBase: Record<string, unknown> = prevTask ? deepClone(prevTask) : {};
    for (const [k, v] of Object.entries(extraFromJantt)) {
      if (v !== undefined) {
        mergedBase[k] = deepClone(v);
      }
    }

    const mergedFields =
      prevTask?.fields || fields
        ? {
            ...(prevTask?.fields ? deepClone(prevTask.fields) : {}),
            ...(fields ? deepClone(fields) : {})
          }
        : undefined;

    const rawRole = janttTask['role'];
    const roleExplicitlyCleared = rawRole === null || rawRole === '';
    const roleValue = roleExplicitlyCleared
      ? undefined
      : typeof rawRole === 'string'
        ? rawRole
        : prevTask?.role;

    const resultTask: ProjectTask = {
      ...mergedBase,
      id,
      title: (label ?? name ?? prevTask?.title ?? id).toString(),
      start,
      end
    };

    if (domainCategory !== undefined) resultTask.category = domainCategory;
    else delete resultTask.category;

    if (resolvedColor !== undefined) resultTask.color = resolvedColor;
    else if (colorExplicitlyCleared) delete resultTask.color;
    if (locked !== undefined) resultTask.locked = locked;
    else if (prevTask?.locked !== undefined) resultTask.locked = prevTask.locked;
    if (assignee === null || assignee === '') delete resultTask.assignee;
    else if (assignee !== undefined) resultTask.assignee = assignee;
    else if (prevTask?.assignee !== undefined) resultTask.assignee = prevTask.assignee;
    if (roleValue !== undefined) resultTask.role = roleValue;
    else if (roleExplicitlyCleared) delete resultTask.role;
    if (progress !== undefined) resultTask.progress = progress;
    else if (prevTask?.progress !== undefined) resultTask.progress = prevTask.progress;
    if (milestone !== undefined) resultTask.milestone = milestone;
    else if (prevTask?.milestone !== undefined) resultTask.milestone = prevTask.milestone;
    if (notes === null || notes === '') delete resultTask.notes;
    else if (notes !== undefined) resultTask.notes = notes;
    else if (prevTask?.notes !== undefined) resultTask.notes = prevTask.notes;
    if (mergedFields !== undefined) resultTask.fields = mergedFields;

    delete resultTask['label'];
    delete resultTask['dependsOn'];
    return resultTask;
  });

  // O(L) indexed link reconciliation preserving unchanged link IDs
  const availablePrevLinks = (previous.links ?? []).map((l) => deepClone(l));
  const usedPrevLinkIndices = new Set<number>();
  const usedLinkIds = new Set<string>(availablePrevLinks.map((l) => l.id));

  const exactIndex = new Map<string, number[]>();
  const pairIndex = new Map<string, number[]>();
  availablePrevLinks.forEach((prevLink, idx) => {
    const prevType = (prevLink.type || 'FS').toUpperCase();
    const exactKey = `${prevLink.source}\u0000${prevLink.target}\u0000${prevType}\u0000${prevLink.lagDays ?? 0}`;
    const pairKey = `${prevLink.source}\u0000${prevLink.target}`;
    const eList = exactIndex.get(exactKey) ?? [];
    eList.push(idx);
    exactIndex.set(exactKey, eList);
    const pList = pairIndex.get(pairKey) ?? [];
    pList.push(idx);
    pairIndex.set(pairKey, pList);
  });

  const nextLinks: ProjectLink[] = [];
  const seenEdgeSignatures = new Set<string>();

  for (const janttTask of data.tasks) {
    const parsedDeps = parseDependsOn(janttTask.dependsOn, seenTaskIds, janttTask.id, msg);
    for (const dep of parsedDeps) {
      const signature = `${dep.source}\u0000${janttTask.id}\u0000${dep.type}\u0000${dep.lagDays}`;
      if (seenEdgeSignatures.has(signature)) {
        continue;
      }
      seenEdgeSignatures.add(signature);

      let matchedIndex = -1;
      const exactCandidates = exactIndex.get(signature);
      if (exactCandidates) {
        for (const idx of exactCandidates) {
          if (!usedPrevLinkIndices.has(idx)) {
            matchedIndex = idx;
            break;
          }
        }
      }

      if (matchedIndex === -1) {
        const pairKey = `${dep.source}\u0000${janttTask.id}`;
        const pairCandidates = (pairIndex.get(pairKey) ?? []).filter(
          (idx) => !usedPrevLinkIndices.has(idx)
        );
        if (pairCandidates.length > 1) {
          throw new AdapterMappingError(
            'AMBIGUOUS_MAPPING',
            msg.ambiguousLink(dep.source, janttTask.id),
            [dep.source, janttTask.id],
            pairCandidates.map((idx) => availablePrevLinks[idx].id)
          );
        }
        if (pairCandidates.length === 1) {
          matchedIndex = pairCandidates[0];
        }
      }

      if (matchedIndex !== -1) {
        usedPrevLinkIndices.add(matchedIndex);
        const preserved = availablePrevLinks[matchedIndex];
        nextLinks.push({
          ...preserved,
          source: dep.source,
          target: janttTask.id,
          type: dep.type,
          lagDays: dep.lagDays
        });
      } else {
        const newId = createLinkId(dep.source, janttTask.id, usedLinkIds);
        if (!newId || usedLinkIds.has(newId)) {
          throw new AdapterMappingError(
            'AMBIGUOUS_MAPPING',
            msg.invalidGeneratedLinkId(newId),
            [dep.source, janttTask.id]
          );
        }
        usedLinkIds.add(newId);
        nextLinks.push({
          id: newId,
          source: dep.source,
          target: janttTask.id,
          type: dep.type,
          lagDays: dep.lagDays
        });
      }
    }
  }

  // Merge meta without leaking the adapter-injected defaultGapDays: 1
  const nextMeta: Record<string, unknown> = {
    ...deepClone(previous.meta ?? {}),
    ...(data.meta ? deepClone(data.meta) : {})
  };
  if (
    previous.meta?.defaultGapDays === undefined &&
    nextMeta['defaultGapDays'] === 1
  ) {
    delete nextMeta['defaultGapDays'];
  }

  const {
    tasks: _prevTasks,
    links: _prevLinks,
    meta: _prevMeta,
    categories: _prevCats,
    ...planRest
  } = deepClone(previous);

  const resultPlan: ProjectPlan = {
    ...planRest,
    id: previous.id,
    revision: previous.revision,
    meta: nextMeta as ProjectPlan['meta'],
    tasks: nextTasks,
    links: nextLinks
  };

  if (hasPrevCategories || addedDomainCategory) {
    resultPlan.categories = nextCategories;
  }

  return resultPlan;
}

export function tryFromJantt(
  data: JanttData,
  previous: ProjectPlan,
  createLinkId: CreateLinkIdFn = defaultCreateLinkId,
  options?: AdapterOptions
): AdapterConversionResult {
  try {
    return { ok: true, plan: fromJantt(data, previous, createLinkId, options) };
  } catch (error) {
    if (error instanceof AdapterMappingError) {
      return {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          taskIds: error.taskIds,
          linkIds: error.linkIds
        }
      };
    }
    return {
      ok: false,
      error: {
        code: 'AMBIGUOUS_MAPPING',
        message: error instanceof Error ? error.message : String(error)
      }
    };
  }
}
