# angular-jantt · `ngx-jantt` Bibliothek & Jantt Angular Workspace

Angular-22-Workspace für die eigenständig installierbare Gantt-Bibliothek **`ngx-jantt`** (auf Basis von `@jantt/core` `1.1.0`) sowie die vollständige **Jantt Angular Workspace**-Anwendung im Swiss-Modernism-Design mit fünf synchronisierten Projektansichten, Interop-Import/Export und lokalem Testspeicher.

---

## Funktionsumfang des Angular Workspace (`npm start`)

- **5 synchronisierte Ansichten:**
  - **Timeline (`gantt`):** Interaktives `@jantt/core`-Diagramm mit Drag & Drop, Dauer-Resize, Port-zu-Port-Linkziehen, Klick-Entfernen von Verbindungen, automatischer Terminkaskade, Kritischem Pfad, Zoom und integriertem bzw. eigenem Angular-Detaildialog (inkl. Tastaturbedienung). Zustand (Zoom/Scroll) bleibt über View-Wechsel erhalten.
  - **Kanban (`kanban`):** Spalten *Nicht gestartet*, *In Arbeit*, *Blockiert*, *Abgeschlossen* mit Drag & Drop, Status-Dropdowns, konsistentem Fortschritts-Reset und direktem Sprung in den Aufgabendialog per Klick auf den Kartentitel.
  - **Aufgaben (`tasks`):** Tabellarische/strukturierte Aufgabenliste mit Suche, Kategoriefilter, Statuswechsel, Fortschritt, Vorgänger-/Nachfolger-Überblick und direktem Aufgabendialog (`openTask()`).
  - **Analytics & Budget (`analytics`):** EVM-Kennzahlen (PV, EV, AC, CPI, SPI, EAC), DCMA-14-Bewertung, PERT-3-Punkt-Auswertung, Budgetvergleich sowie **Monte-Carlo-Risikosimulation** (5.000 Durchläufe inkl. Histogramm-Termintreue gegen `meta.end`).
  - **Notizen (`notes`):** Projektnotizen und Entscheidungen mit Aufgabenreferenzen.
- **Workspace-Werkzeuge:** Split-JSON-Editor (mit `Nur Lesen`- und ID-/Revisionsschutz), Undo/Redo-Verlauf, 7 Themes (`swiss-light`, `swiss-dark` u. a.), URL-Synchronisation (`?plan=...&view=...&theme=...`), Import/Export für **Jantt JSON**, **CSV**, **Microsoft Project `.xml`** und **Primavera P6 `.xer`** über `@jantt/interop`.
- **5 enthaltene Demo-Pläne:**
  - **Anden-Seilbahn (`anden-seilbahn`):** 1-Jahres-Großprojekt einer Lastenseilbahn in den Anden (36 Arbeitspakete über Engineering, Einkauf, Fertigung, Hochgebirgs-Tiefbau, Seilzug, Inbetriebnahme & Abnahme, 57 Abhängigkeiten, €1,8 Mio Budget) — Direktlink: `http://localhost:4200/?plan=anden-seilbahn&view=gantt&theme=swiss-light`
  - **Roadmap & Budget (`roadmap-budget`):** 9 Arbeitspakete mit Kosten- und Meilensteinverfolgung
  - **Pilotplan (`pilot-2027`):** 8 Arbeitspakete aus `agenten/Projektplan-Jantt-Angular.json` (Frist `2027-02-19`)
  - **Montageplan (`linie-04`):** 3 Arbeitspakete (`A`, `B`, `C`) für schnelle Terminketten-Tests
  - **Sonderplan (`sonderplan-readonly`):** Beispiel mit erweiterten Merkmalen (`lagDays`/`SS`/Kalender), der automatisch im begründeten Lesemodus öffnet

---

## Voraussetzungen

- Node.js `>=22.12.0` (getestet mit `v26.15.0`)
- npm `11.x`
- Für Browser-Abnahmetests (`npm run test:e2e`):
  ```sh
  npx playwright install chromium
  ```

## Projektstruktur

- `projects/ngx-jantt/` — Installierbare Angular-Bibliothek (`NgxJanttComponent`, Sub-Entrypoint `ngx-jantt/rules`, Adapter, Terminregeln, gekapselte Styles, `LICENSE`, `THIRD_PARTY_NOTICES.md`)
- `src/` — Demo-Anwendung (`src/app/`, `src/demo/`), 5 Workspace-Ansichten & Interop (`src/workspace/`), lokaler simulierter Testspeicher (`src/persistence/`), Zustandssteuerung (`src/state/`), Legacy-Brücke (`src/jantt.component.ts`) und Kompatibilitäts-Weiterleitung (`src/plan.ts`)
- `agenten/` — Pilotplan (`Projektplan-Jantt-Angular.json`) und die 8 Terminfolge-Prüfungen (`terminfolge.test.mjs`)
- `tests/` — 5 Bestandstests (`baseline.test.mjs`) und Node-Modulprüfungen (`adapter`, `rules`, `persistence`, `state`)
- `e2e/` — Playwright-Browserabnahme für die unabhängige Consumer-App (`consumer.spec.ts`, 11 Tests) und die Demo (`demo.spec.ts`, 6 Tests)
- `docs/` — Architekturvertrag (`vertrag.md`), Speichervertrag (`speichervertrag.md`), Abnahmebericht (`abnahme.md`) und Freigabebericht (`freigabe.md`)
- `artifacts/` — Lokales Build-/Pack-Ziel für `ngx-jantt-0.1.0.tgz` und `.sha256` (in `.gitignore` ausgeschlossen; wird über `npm run pack:lib` erzeugt)

## Entwicklung & Demo starten

```sh
npm ci
npm run build:lib
npm start
```

Öffne anschließend `http://localhost:4200/?plan=anden-seilbahn&view=gantt&theme=swiss-light`.

## Vollständige Prüf- und Paketierkette

```sh
npm test                                # 5 Bestandstests (baseline.test.mjs)
npm run test:unit                       # 23 Node-Unit-Tests + 14 Vitest-Specs
node --test agenten/terminfolge.test.mjs # 8 Terminfolge-Prüfungen (6x30er-Ketten + Grenzen)
npm run build:lib                       # Produktionsbuild APF/FESM2022 in dist/ngx-jantt
npm run build:demo                      # Produktionsbuild der Workspace-Demo
npm run pack:lib                        # Erzeugt artifacts/ngx-jantt-0.1.0.tgz + .sha256
npm run test:consumer                   # Installiert .tgz in frischer Consumer-App + Node-Rules-Check
npm run test:e2e                        # 17 Playwright-Browsertests (Consumer + Demo)
```

## Einbau der Bibliothek in eine eigene Angular-Anwendung

1. Archiv erzeugen bzw. aus `artifacts/` installieren (ohne `npm link`, ohne zusätzliche CSS-Kopien):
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
     template: `<ngx-jantt [(plan)]="plan" [theme]="'swiss-light'" />`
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

## Öffentliche Schnittstelle & Rückfall auf Lesezugriff

- **Komponente (`NgxJanttComponent`):** `[plan]` / `[(plan)]`, `[readOnly]`, `[saving]`, `[useBuiltInDialog]`, `[canEditLocks]` (Standard `false`), `[theme]` (Standard `'swiss-light'`), `[autoCascade]` (Standard `true`), `[rule]`, `(planChange)`, `(taskSelected)`, `(failed)` sowie `openTask(taskId: string)`.
- **Sub-Entrypoint für Backend/Node/Worker:** `import { checkProject, toJantt, fromJantt } from 'ngx-jantt/rules'` (vollständig ohne `@angular/*`-Abhängigkeit).
- **Peer-/Runtime-Abhängigkeiten:** `@angular/core ^22.3.0`, `@jantt/core 1.1.0` (MIT-Lizenz, transitive Abhängigkeit `fflate` unter MIT).
- **Styles & Themes:** `@jantt/core/theme.css` wird über `ViewEncapsulation.None` direkt mitgeliefert; `[theme]` setzt die `--jantt-*`-Variablen am inneren Diagramm und am `<ngx-jantt>`-Host-Element (Header, Badges, Dialog). Da `@jantt/core` auch `:root` nutzt, sind Styles nicht per Shadow DOM isoliert.
- **Rückfall auf reinen Lesezugriff:** `[readOnly]="true"` auf `<ngx-jantt>` sperrt alle Schreibvorgänge; Aufgabendetails bleiben lesbar. Pläne mit `SS`/`FF`/`SF`, `lagDays !== 0`, `defaultGapDays !== 1` oder Arbeitszeitkalendern öffnen automatisch im Lesemodus.
- **Herkunft der Ausgangstests:** Da kein externes Startpaket `angular-jantt` vorlag, wurden die 5 Bestandstests (`tests/baseline.test.mjs`) und 8 Terminfolge-Prüfungen (`agenten/terminfolge.test.mjs`) anhand der Spezifikation neu erstellt.
