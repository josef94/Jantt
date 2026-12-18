import type { JanttData } from '@jantt/core';
import { fromJantt, toJantt, type ProjectPlan } from 'ngx-jantt';

export type ExportFormat = 'json' | 'csv' | 'svg' | 'xml' | 'xer' | 'html';

export async function exportPlanContent(
  plan: ProjectPlan,
  format: ExportFormat
): Promise<{ filename: string; mimeType: string; content: string }> {
  const slug = (plan.id || 'jantt-plan').replace(/[^a-zA-Z0-9_-]+/g, '-');
  if (format === 'json') {
    return {
      filename: `${slug}.json`,
      mimeType: 'application/json;charset=utf-8',
      content: JSON.stringify(plan, null, 2)
    };
  }

  const janttData = toJantt(plan);
  const interop = await import('@jantt/interop');

  switch (format) {
    case 'csv':
      return {
        filename: `${slug}.csv`,
        mimeType: 'text/csv;charset=utf-8',
        content: interop.exportSpreadsheetCsv(janttData)
      };
    case 'svg':
      return {
        filename: `${slug}.svg`,
        mimeType: 'image/svg+xml;charset=utf-8',
        content: interop.exportExecutiveReportSvg(janttData.tasks, {
          title: plan.meta.title || plan.id,
          theme: 'light'
        })
      };
    case 'xml':
      return {
        filename: `${slug}-msproject.xml`,
        mimeType: 'application/xml;charset=utf-8',
        content: interop.exportMsProjectXml(janttData)
      };
    case 'xer':
      return {
        filename: `${slug}-primavera.xer`,
        mimeType: 'text/plain;charset=utf-8',
        content: interop.exportPrimaveraXer(janttData)
      };
    case 'html':
      return {
        filename: `${slug}-report.html`,
        mimeType: 'text/html;charset=utf-8',
        content: interop.exportExecutiveReportHtml(janttData.tasks, {
          title: plan.meta.title || plan.id,
          theme: 'light'
        })
      };
  }
}

export function triggerFileDownload(filename: string, mimeType: string, content: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Imports JSON (`ProjectPlan` or `JanttData`), MS Project XML, Primavera P6 XER, or CSV
 * into a normalized `ProjectPlan` preserving the active plan ID and revision.
 */
export async function importPlanFromFileText(
  filename: string,
  text: string,
  basePlan: ProjectPlan
): Promise<ProjectPlan> {
  const lower = filename.toLowerCase();

  if (lower.endsWith('.json')) {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (Array.isArray(parsed['tasks']) && Array.isArray(parsed['links'])) {
      const imported = parsed as unknown as ProjectPlan;
      return {
        ...imported,
        id: basePlan.id,
        revision: basePlan.revision
      };
    }
    if (Array.isArray(parsed['tasks'])) {
      return janttToImportedPlan(parsed as unknown as JanttData, basePlan);
    }
    throw new Error('JSON enthält keine gültige Aufgabenliste ("tasks").');
  }

  const interop = await import('@jantt/interop');

  if (lower.endsWith('.xml')) {
    return janttToImportedPlan(interop.importMsProjectXml(text), basePlan);
  }

  if (lower.endsWith('.xer')) {
    return janttToImportedPlan(interop.importPrimaveraXer(text), basePlan);
  }

  if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
    return janttToImportedPlan(interop.importSpreadsheetCsv(text), basePlan);
  }

  throw new Error(`Nicht unterstütztes Dateiformat: ${filename} (erlaubt: .json, .xml, .xer, .csv).`);
}

function janttToImportedPlan(janttData: JanttData, basePlan: ProjectPlan): ProjectPlan {
  const skeleton: ProjectPlan = {
    id: basePlan.id,
    revision: basePlan.revision,
    meta: { ...(janttData.meta ?? {}) },
    categories: janttData.categories ? structuredClone(janttData.categories) : undefined,
    tasks: [],
    links: []
  };
  return fromJantt(janttData, skeleton);
}
