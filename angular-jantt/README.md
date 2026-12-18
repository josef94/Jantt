# angular-jantt · `ngx-jantt` Workspace & Demo

Angular-22-Workspace für die eigenständig installierbare Gantt-Bibliothek **`ngx-jantt`** (auf Basis von `@jantt/core` `1.1.0`) sowie eine Demo-Anwendung mit lokalem Testspeicher.

## Voraussetzungen

- Node.js `>=22.12.0` (getestet mit `v26.15.0`)
- npm `11.x`
- Für Browser-Abnahmetests (`npm run test:e2e`):
  ```sh
  npx playwright install chromium
  ```

## Projektstruktur

- `projects/ngx-jantt/` — Installierbare Angular-Bibliothek (`NgxJanttComponent`, Adapter, Terminregeln, gekapselte Styles, `LICENSE`, `THIRD_PARTY_NOTICES.md`)
- `src/` — Demo-Anwendung (nutzt ausschließlich die öffentliche API von `ngx-jantt`), lokaler simulierter Testspeicher (`src/persistence/`), Zustandssteuerung (`src/state/`), Legacy-Brücke (`src/jantt.component.ts`) und Kompatibilitäts-Weiterleitung (`src/plan.ts`)
- `agenten/` — Pilotplan (`Projektplan-Jantt-Angular.json`) und die 8 Terminfolge-Prüfungen (`terminfolge.test.mjs`)
- `tests/` — 5 Bestandstests (`baseline.test.mjs`) und Modulprüfungen (`adapter`, `rules`, `persistence`, `state`)
- `e2e/` — Playwright-Browserabnahme für die unabhängige Consumer-App und die Demo
- `artifacts/` — Erzeugtes npm-Archiv (`ngx-jantt-0.1.0.tgz`) inkl. SHA-256-Prüfsumme
- `docs/` — Architekturvertrag (`vertrag.md`), Speichervertrag (`speichervertrag.md`), Abnahmebericht (`abnahme.md`) und Freigabebericht (`freigabe.md`)

## Entwicklung & Demo starten

```sh
npm ci
npm run build:lib
npm start
```

## Vollständige Prüf- und Paketierkette

```sh
npm test
npm run test:unit
node --test agenten/terminfolge.test.mjs
npm run build:lib
npm run build:demo
npm run pack:lib
npm run test:consumer
npm run test:e2e
```

## Einbau der Bibliothek in eine eigene Angular-Anwendung

1. Archiv installieren (ohne `npm link`, ohne zusätzliche CSS-Kopien):
   ```sh
   npm install /absoluter/pfad/zu/artifacts/ngx-jantt-0.1.0.tgz
   ```
2. Standalone-Komponente einbinden:
   ```typescript
   import { Component, signal } from '@angular/core';
   import { NgxJanttComponent, type ProjectPlan } from 'ngx-jantt';

   @Component({
     selector: 'app-projekt',
     standalone: true,
     imports: [NgxJanttComponent],
     template: `<ngx-jantt [plan]="plan()" (planChange)="plan.set($event)" />`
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
       links: [{ id: 'L1', source: 'A', target: 'B', type: 'FS', lagDays: 0 }]
     });
   }
   ```

## Kompatibilität, Styling-Hinweis & Rückfall auf Lesezugriff

- Peer-Abhängigkeit: `@angular/core ^22.3.0`
- Laufzeitabhängigkeit: `@jantt/core 1.1.0` (MIT-Lizenz, transitive Abhängigkeit `fflate` unter MIT)
- Sub-Entrypoint für Backend/Node/Worker: `import { checkProject, toJantt, fromJantt } from 'ngx-jantt/rules'` (ohne `@angular/*`-Abhängigkeit)
- Styles & Themes: `@jantt/core/theme.css` wird über `ViewEncapsulation.None` direkt mitgeliefert; `[theme]` (Standard `'swiss-light'`) setzt die `--jantt-*`-Variablen am inneren Diagramm und am `<ngx-jantt>`-Host-Element (Header, Badges, Dialog). Da `@jantt/core` auch `:root` nutzt, sind Styles nicht per Shadow DOM isoliert.
- Terminsperren: `[canEditLocks]` ist standardmäßig `false` (Sperren nur mit Berechtigung änderbar).
- Rückfall auf reinen Lesezugriff: `[readOnly]="true"` auf `<ngx-jantt>` sperrt alle Schreibvorgänge; Aufgabendetails bleiben lesbar. Pläne mit `SS`/`FF`/`SF`, `lagDays !== 0`, `defaultGapDays !== 1` oder Arbeitszeitkalendern öffnen automatisch im Lesemodus.
- Hinweis: Da kein vorgefertigtes Startpaket `angular-jantt` vorlag, wurden die 5 Bestandstests (`tests/baseline.test.mjs`) und 8 Terminfolge-Prüfungen (`agenten/terminfolge.test.mjs`) anhand der Spezifikation neu erstellt.
