# Vertrag und Architektur · `ngx-jantt` (A0)

## 1. Gemessene Versionen und Umgebung

- **Node.js:** `v26.15.0` (native TypeScript type-stripping aktiviert)
- **npm:** `11.21.3`
- **Angular:** `@angular/core` `22.3.3`, `@angular/common` `22.3.3`, `@angular/cli` `22.3.2`, `@angular/build` `22.3.2`
- **TypeScript:** `~6.0.2`
- **Jantt-Kern:** `@jantt/core` `1.1.0` (exakt gepinnt, MIT-Lizenz, Laufzeitabhängigkeit `fflate` unter MIT)
- **Testbrowser-Framework:** `@playwright/test`

### Unterstützte Angular-Versionen & `tslib`-Prüfung

- `peerDependencies`: `@angular/core: "^22.3.0"`. Begründung: Die Bibliothek nutzt Angular-22-Standalone-APIs (`input`, `output`, `afterNextRender`, Signals) und wird im Angular Package Format (APF) mit `"compilationMode": "partial"` kompiliert. `@angular/common` wird durch die eingebaute Angular-Control-Flow-Syntax (`@if`/`@for`) nicht benötigt.
- `dependencies`: `@jantt/core: "1.1.0"` (in `angular.json` über `allowedNonPeerDependencies: ["@jantt/core"]` freigegeben).
- **`tslib`-Prüfung:** Bei `"target": "ES2022"` und Angular-FESM2022-Ausgabe emittiert `@angular/build:library` für die Bibliothek keine `tslib`-Helferimporte (geprüft am erzeugten `dist/ngx-jantt/fesm2022/ngx-jantt.mjs`). `tslib` wird daher nicht als direkte Abhängigkeit von `ngx-jantt` benötigt.

## 2. Gemessener Ausgangsstand vor A2 (rekonstruiert aus Spezifikation)

> **Hinweis zur Herkunft der Ausgangstests:** Da kein vorgefertigtes Startpaket `angular-jantt` vorlag, wurden die 5 Bestandstests (`tests/baseline.test.mjs`), die 8 Terminfolge-Prüfungen (`agenten/terminfolge.test.mjs`) sowie der anfängliche Stand von `src/plan.ts` (vor dem A2-Umbau) anhand der Vorgaben aus dem Projektplan nachgebaut.

- `npm test` (`tests/baseline.test.mjs`): **5 von 5 bestanden** (Standardplan, +2 Tage Verschiebung, Zyklus, Projektende 29.01.2027, fehlender Vorgänger).
- `node --test agenten/terminfolge.test.mjs`: **2 von 8 bestanden, 6 fehlgeschlagen**
  - 4 Fehler an 30er-Terminketten (`N30..N1` umgekehrt sowie `30..1` normal, umgekehrt, gemischt): `@jantt/core` 1.1.0 `resolveSchedule()` verarbeitet Objekt-Keys numerisch aufsteigend und bricht nach fixer Iterationszahl ab, sodass 5 Abhängigkeiten verletzt bleiben (`2027-01-19` statt `2027-01-29`).
  - 2 Fehler an der fest codierten Projektgrenze `2027-01-29` statt `meta.end`.
- `npm run build:lib`: Erfolgreich (APF in `dist/ngx-jantt`).

## 3. Öffentlicher Vertrag (`ngx-jantt`)

### Komponente `NgxJanttComponent` (`<ngx-jantt>`)

| Schnittstelle | Typ / Standard | Verhalten |
| --- | --- | --- |
| `[plan]` | `ProjectPlan` (required) | Bestätigter Plan. Wird intern nie mutiert; das Diagramm erhält stets eine Arbeitskopie. |
| `(planChange)` | `ProjectPlan` | Genau ein neuer, geprüfter Entwurf pro abgeschlossener gültiger Bearbeitung. `[(plan)]` funktioniert direkt. No-Op-Commits lösen kein `planChange` aus. |
| `[readOnly]` | `boolean = false` | Sperrt alle Schreibaktionen. Details bleiben lesbar. Pläne mit nicht unterstützten Regeln (`SS`/`FF`/`SF`, `lagDays !== 0`, `defaultGapDays !== 1`, Arbeitszeitkalender) öffnen automatisch im begründeten Lesemodus. |
| `[saving]` | `boolean = false` | Sperrt Schreibaktionen während laufender Speicherung. |
| `[useBuiltInDialog]` | `boolean = true` | Steuert den internen Angular-Detaildialog (inkl. Fokus-Trap, Fokus-Rückkehr und Titel-Validierung). Bei `false` kann die Host-App einen eigenen Dialog öffnen. |
| `[canEditLocks]` | `boolean = false` | Steuert, ob Terminsperren (`task.locked`) geändert werden dürfen. Bei `false` werden Sperr-Änderungen im Dialog, am Balken und in `checkProject` blockiert. |
| `[theme]` | `string = 'swiss-light'` | Setzt eines der offiziellen `@jantt/core`-Themes (z. B. `'swiss-light'`, `'swiss-dark'`). Die `--jantt-*`-CSS-Variablen werden sowohl am inneren Diagramm als auch direkt am `<ngx-jantt>`-Host-Element (Header, Badges, Dialog) gesetzt. |
| `[autoCascade]` | `boolean = true` | Steuert die automatische Vorschau-Verschiebung abhängiger Aufgaben im Diagramm. Schaltet sich bei erkannter Abweichung zu A2 automatisch ab (Reset bei Projektwechsel). |
| `(taskSelected)` | `ProjectTask` | Feuert einmalig pro Balken-, Zeilen- oder Tastaturauswahl (auch im Lesemodus und bei gesperrten Aufgaben). |
| `[rule]` | `PlanRule \| undefined` | Optionale fachliche Zusatzprüfung `(candidate, confirmed) => string \| null \| undefined`. |
| `(failed)` | `JanttFailureEvent` | Stabiler Fehlercode (`PlanErrorCode`), lesbare Meldung sowie betroffene `taskIds`/`linkIds`. |
| `openTask(taskId)` | `void` | Öffentliche Methode zum gezielten Öffnen des Aufgabendialogs bzw. Auslösen von `(taskSelected)`. |

### Exportierte Typen und Funktionen

- **Haupteinstieg (`ngx-jantt`):** `NgxJanttComponent` sowie alle Adapter-, Regel- und Vertragssymbole.
- **Angular-freier Sub-Entrypoint (`ngx-jantt/rules`):** Re-exportiert `toJantt`, `fromJantt`, `tryFromJantt`, `AdapterMappingError`, `defaultCreateLinkId`, `checkProject`, `resolveProjectSchedule`, `inspectPlanSupport` sowie alle Vertragstypen **ohne** `@angular/*`- oder `@angular/compiler`-Abhängigkeit (direkt in Node/Backend/Worker importierbar).
- **Typen:** `ProjectPlan`, `ProjectMeta`, `ProjectTask` (inkl. `status`, `progress`, `estimatedCost`, `actualCost`, `locked`, `fields`), `ProjectLink`, `ProjectLinkType`, `PlanRule`, `PlanErrorCode`, `PlanValidationIssue`, `PlanCheckOptions`, `PlanCheckResult`, `PlanSupportStatus`, `JanttFailureEvent`, `CreateLinkIdFn`, `AdapterConversionResult`
- **Funktionen:** `toJantt(plan)`, `fromJantt(data, previous, createLinkId?)`, `checkProject(candidate, confirmed?, rule?, options?)`, `resolveProjectSchedule(plan)`, `inspectPlanSupport(plan)`
- Kompatibilität im Beispielprojekt (`src/plan.ts`): `checkPlan(candidate)` prüft den übergebenen Stand unverändert (`autoResolve: false`) und lehnt verletzte Abhängigkeiten direkt ab.
- **Styling-Hinweis:** Die Komponente bindet `@jantt/core/theme.css` über `ViewEncapsulation.None` direkt mit ein (kein CSS-Kopieren in der Host-App nötig; `--jantt-*`-Variablen auf `:root` sind global wirksam).

### Zuständigkeit für neue IDs

- Neue **Aufgaben-IDs** erzeugt die Dialog-/Integrationsschicht eindeutig (Prefix `T-` + fortlaufende Nummer, kollisionsfrei gegen alle bestehenden IDs).
- Neue **Link-IDs** erzeugt `fromJantt` über `createLinkId(source, target, existingIds)` (Standard: `L-${source}-${target}` bzw. nummerierte Variante `L1`, `L2`, ... kollisionsfrei gegen `existingIds`). Bestehende Links behalten ihre ID stets unverändert.

## 4. Interner Renderer-Brückenvertrag (`RendererBridgeContract`)

- `JanttChartBridge` kapselt `renderJantt`, `update()` und `destroy()` ausschließlich im Browser (`afterNextRender`).
- Jantt's eingebautes Detailfenster wird vollständig unterdrückt (verborgener `sidebarContainer` + `renderDetail` mit sofortigem `api.close()`).
- Die automatische Jantt-Vorschau (`autoCascade`) ist per Konfiguration abschaltbar. Bei Abweichung zwischen Jantt-Vorschau und `checkProject` schaltet die Integrationsschicht `autoCascade` automatisch ab und rechnet deterministisch über A2.

## 5. Beispielpläne (gültig & ungültig)

- **Gültiger Beispielplan:** `DEMO_MONTAGE_PLAN` (`linie-04`, Revision 1, `meta.end: '2027-01-29'`, Aufgaben `A` Montage `2027-01-10..2027-01-13`, `B` Probelauf `2027-01-14..2027-01-16`, `C` Endabnahme `2027-01-17..2027-01-19`, Links `L1: A->B (FS, 0)`, `L2: B->C (FS, 0)`).
- **Ungültiger Beispielplan:** `INVALID_CYCLE_EXAMPLE_PLAN` (wie oben plus `L3: C->A (FS, 0)` → `CYCLE_DETECTED`).
