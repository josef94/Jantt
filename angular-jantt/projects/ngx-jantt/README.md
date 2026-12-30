# ngx-jantt

Installierbare, wiederverwendbare Angular-22-Standalone-Gantt-Bibliothek auf Basis von `@jantt/core` (`1.1.0`) — Teil von [josef94/Jantt](https://github.com/josef94/Jantt).

- **Standalone-Komponente:** `<ngx-jantt>` — ein Import genügt, benötigte Jantt-Styles und Linkgriffe sind gekapselt enthalten.
- **Unveränderliche Eingaben:** Die Host-App behält den bestätigten Plan; Änderungen werden erst nach erfolgreicher Regelprüfung einmalig über `(planChange)` gemeldet.
- **Deterministische Terminlogik:** Topologische Vorwärtsberechnung mit Präfix-ID-Schutz gegen numerische IDs und beliebige Eingabereihenfolgen.
- **Automatischer Lesemodus:** Pläne mit noch nicht unterstützten Beziehungstypen (`SS`/`FF`/`SF`), Zeitversatz (`lagDays !== 0`) oder Arbeitszeitkalendern öffnen mit Begründung im Lesemodus ohne Datenverlust.

## Kompatibilität

| Abhängigkeit | Unterstützte Version |
| --- | --- |
| `@angular/core` (Peer) | `^22.3.0` |
| `@jantt/core` (Runtime-Abhängigkeit) | `1.1.0` |
| Node.js (Build/Test) | `>=22.12.0` (getestet mit `v26.15.0`) |

## Installation aus dem `.tgz`-Archiv

```sh
npm install /absoluter/pfad/zu/ngx-jantt-0.1.0.tgz
```

Keine zusätzlichen CSS-Imports in `angular.json` oder `styles.css` erforderlich.

## Minimales Einbaubeispiel

```typescript
import { Component, signal } from '@angular/core';
import { NgxJanttComponent, type ProjectPlan } from 'ngx-jantt';

@Component({
  selector: 'app-projekt',
  standalone: true,
  imports: [NgxJanttComponent],
  template: `
    <ngx-jantt
      [(plan)]="plan"
      [theme]="'pilanda'"
    />
  `
})
export class ProjektComponent {
  readonly plan = signal<ProjectPlan>({
    id: 'linie-04',
    revision: 1,
    meta: { title: 'Inbetriebnahme', end: '2027-01-29' },
    tasks: [
      { id: 'A', title: 'Montage', start: '2027-01-10', end: '2027-01-13', category: 'bau', color: '#13796C' },
      { id: 'B', title: 'Probelauf', start: '2027-01-14', end: '2027-01-16', category: 'test', color: '#365DC3' }
    ],
    links: [
      { id: 'L1', source: 'A', target: 'B', type: 'FS', lagDays: 0 }
    ]
  });
}
```

### Internationale Texte (Pilanda-DI-Muster)

```typescript
import { inject } from '@angular/core';
import { provideJanttLocale, provideJanttStrings } from 'ngx-jantt';

// Statisch oder reaktiv an einen eigenen I18nService gebunden:
export const appProviders = [
  provideJanttLocale(() => inject(I18nService).locale()),
  provideJanttStrings(() => ({ addTask: '+ Aufgabe erfassen' }))
];
```

Pro Instanz können `[locale]` (`'de' | 'en'`) und `[labels]` (`Partial<NgxJanttLabels>`) die DI-Vorgaben überschreiben.

### Externes Theming (Pilanda Design System)

```typescript
import { provideJanttTheme, JanttThemeService } from 'ngx-jantt';

// Reaktive globale Vorgabe:
export const appProviders = [
  provideJanttTheme(() => ({
    preset: 'pilanda',        // folgt <html data-theme="light" | "dark"> automatisch
    density: 'compact',       // 'compact' | 'standard' | 'comfortable'
    brandColor: '#008b8b',    // berechnet die OKLCH-Farbrampe automatisch
    tokens: { '--ds-radius': '0' }
  }))
];
```

Ohne `pilanda-ui.css` nutzt `<ngx-jantt>` eigene Zero-Specificity-Fallbacks (`--ngx-fb-*`), sodass extern gesetzte `--ds-*`-Tokens auf `:root`, `[data-theme="dark"]` oder `[data-density]` immer Vorrang haben. Alle klassischen `@jantt/core`-Themes (`'swiss-light'`, `'swiss-dark'` usw.) bleiben weiterhin kompatibel.

### Node / Backend / Worker ohne Angular (`ngx-jantt/rules`)

```typescript
import { checkProject } from 'ngx-jantt/rules';

const result = checkProject(candidatePlan, confirmedPlan);
if (!result.ok) {
  console.error(result.issues);
}
```

## Öffentliche API

| Symbol | Zweck |
| --- | --- |
| `NgxJanttComponent` | Standalone-Komponente (`ngx-jantt`) mit `[plan]` / `[(plan)]`, `[readOnly]`, `[saving]`, `[useBuiltInDialog]`, `[canEditLocks]` (Standard `false`), `[theme]` (Standard `'pilanda'`), `[density]`, `[brandColor]`, `[themeTokens]`, `[locale]` (Standard `'de'` bzw. `JANTT_LOCALE`), `[labels]`, `[autoCascade]` (Standard `true`), `[rule]`, `(planChange)`, `(taskSelected)`, `(failed)` sowie `openTask(taskId)`. |
| `provideJanttLocale`, `provideJanttStrings`, `JANTT_LOCALE`, `JANTT_STRINGS`, `JANTT_LABELS_DE`, `JANTT_LABELS_EN`, `resolveJanttLabels` | Statische oder reaktive DI-Übersetzung (Pilanda-Proxy-Muster) sowie eingebaute `de`/`en`-Labels. |
| `provideJanttTheme`, `JanttThemeService`, `JANTT_THEME_CONFIG`, `JANTT_THEME_SERVICE_OPTIONS`, `isPilandaThemePreset`, `resolvePilandaForcedMode` | Externe Steuerung von Theme (`pilanda`, `pilanda-light`, `pilanda-dark`, `light`, `dark` sowie `@jantt/core`-Themes), Dichte (`compact`/`standard`/`comfortable`), einzelner Markenfarbe (`--ds-brand`) und Token-Overrides. |
| `ProjectPlan`, `ProjectTask`, `ProjectLink`, `ProjectMeta` | Fachliches Datenmodell mit stabilen String-IDs, Sperren (`locked`), `status`, `progress`, Kosten (`estimatedCost`, `actualCost`) und Zusatzfeldern (`fields`). |
| `ngx-jantt/rules` | Angular-freier Sub-Entrypoint für Backend, Worker und Node-Tests (`toJantt`, `fromJantt`, `tryFromJantt`, `checkProject`, `resolveProjectSchedule`, `inspectPlanSupport`, Vertragstypen) ohne `@angular/*`-Abhängigkeit. |
| `toJantt`, `fromJantt`, `tryFromJantt`, `AdapterMappingError` | Separat testbare, verlustfreie Umwandlung zwischen Projektobjekten und `JanttData`. |
| `checkProject`, `resolveProjectSchedule`, `inspectPlanSupport` | Unabhängige Terminberechnung und Regelprüfung (`PlanCheckOptions`: `autoResolve`, `rejectUnsupported`, `allowLockChanges`, `locale`) ohne DOM/Angular. |

## Styling-Hinweis & Rückfall auf reinen Lesezugriff

- **Styles & Themes:** `NgxJanttComponent` liefert das `@jantt/core`-Theme (`theme.css`) sowie die Pilanda-Token-Fallbacks direkt mit (`ViewEncapsulation.None`), sodass Host-Anwendungen kein CSS kopieren müssen. Externe `--ds-*`-Tokens und `<html data-theme="light|dark">` werden per `MutationObserver` automatisch übernommen; bei expliziten `@jantt/core`-Themes werden Inline-`--jantt-*`-Variablen beim Wechsel sauber wieder entfernt.
- **Sperren (`[canEditLocks]`):** Standardmäßig `false`. Bearbeiter können gesperrte Termine ohne explizite Freigabe weder über den Dialog noch über den Balken aufheben.
- **Rückfall auf reinen Lesezugriff:** Setze `[readOnly]="true"` auf `<ngx-jantt>`, um alle Bearbeitungen (Ziehen, Dauer, Links, Dialogspeicherung) unmittelbar zu sperren. Aufgabendetails bleiben lesbar. Pläne mit `SS`/`FF`/`SF`, `lagDays !== 0`, `defaultGapDays !== 1` oder Arbeitszeitkalendern öffnen automatisch im Lesemodus.

## Lizenz und Drittsoftware

MIT-Lizenz (siehe `LICENSE`). Hinweise zu `@jantt/core` `1.1.0` und `fflate` befinden sich in `THIRD_PARTY_NOTICES.md`.
