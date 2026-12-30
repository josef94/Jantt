# Abnahmebericht · Installation & Browserprüfungen (A6)

## 1. Testumgebung und Browser-Installation

- **Datum:** 2026-12-30
- **Betriebssystem:** Windows (x64)
- **Node.js / npm:** `v26.15.0` / `11.21.3`
- **Angular / CLI:** `@angular/core` `22.3.3`, `@angular/build` `22.3.2`, `@angular/cli` `22.3.2`
- **Bibliothek & Kern:** `ngx-jantt` `0.1.0` (`artifacts/ngx-jantt-0.1.0.tgz`, `108.889 Bytes`, entpackt `513.747 Bytes`, SHA-256: `37e54a2efe08d4b3580f2b5241b67d6bcb959cc6d1828925463cb34b59cfaf55`), `@jantt/core` `1.1.0`
- **Browser:** Playwright Chromium `v1259` (`Chrome for Testing 160.0.8195.19`)
- **Installation des Testbrowsers:**
  ```sh
  npx playwright install chromium
  ```

## 2. Installation in unabhängiger Angular-Anwendung (`npm run test:consumer`)

Die frische Standalone-Anwendung wurde außerhalb des Repositorys unter `%TEMP%\ngx-jantt-consumer-verify` mit exakt gepinnten Angular-Versionen (`22.3.3` / `22.3.2`) erzeugt und ausschließlich gegen den absoluten Pfad von `artifacts/ngx-jantt-0.1.0.tgz` installiert (kein `npm link`, keine Workspace-Aliase, keine kopierten Styles, `src/styles.css` = `0 bytes`).

- **`npm ls @angular/core @jantt/core ngx-jantt`:**
  - `@angular/core@22.3.3` (deduped)
  - `ngx-jantt@0.1.0` → `@jantt/core@1.1.0`
- **Produktionsbuild mit `strictTemplates: true`:** Erfolgreich (`styles.css`: `0 bytes`, Consumer-Initial-Total: `419.00 kB`; Demo-Workspace: `599.76 kB` / `139.18 kB` transfer, 0 Warnungen) inkl. isoliertem Node-Import-Nachweis für `ngx-jantt/rules` in einem separaten Verzeichnis ohne `@angular/*`.

## 3. Behobene Befunde aus A6 und Code-Review (alle mit Regressionstests nachgeprüft)

1. **Resize-Griff / rechter Link-Port (A3):** Link-Ports nach außen (`±14px`) verschoben, `.jantt-resize-handle` (`right: 0; width: 10px; z-index: 9`) freigestellt.
2. **`readOnly`-/`locked`-Balkenklick (A3):** Auswahl einheitlich über `renderDetail` (sofortiges `api.close()`) und Capture-`keydown`.
3. **Verlustfreier Round-Trip im Adapter (A1):** Interner Platzhalter statt `general`; kein injiziertes `defaultGapDays: 1` im Rückgabeplan → No-Op-Commit löst kein `planChange` mehr aus.
4. **Strikte Schnappschuss-Prüfung in `checkPlan` (A2):** `checkPlan(candidate)` prüft mit `autoResolve: false` und lehnt verletzte FS-Abhängigkeiten direkt ab.
5. **`saving`-Hänger bei Projektwechsel (A4):** `PlanStateController` setzt `saving` bei `loadPlan` sofort und im `finally`-Block sicher zurück.
6. **Schutz gegen nicht unterstützte Pläne & Sperren (A2/A3/A4):** `checkProject` und `LocalTestPlanStore.save` lehnen `SS`/`FF`/`SF`, `lagDays !== 0`, Arbeitszeitkalender und `defaultGapDays !== 1` mit `UNSUPPORTED_FEATURE` ab; `[canEditLocks]` ist standardmäßig `false`.
7. **Dialog, Performance & Skripte:** Fokus-Trap, Fokus-Rückkehr und Leer-Titel-Meldung im Dialog; $O((V+E)\log V)$ Topo-Sortierung (Min-Heap) und $O(L)$ Link-Abgleich; `serve-static.mjs` entfernt, Pfad-Traversal-Schutz in `run-e2e.mjs`, direkter `npm-cli.js`/`npx-cli.js`-Aufruf ohne `shell: true` (keine DEP0190-Warnungen).

## 4. Browser-Abnahmematrix (`npm run test:e2e` · 20/20 bestanden)

### Echte Nachweise in der unabhängigen Consumer-App (`e2e/consumer.spec.ts`)

| # | Prüfung | Ergebnis |
| --- | --- | --- |
| 1 | Installation aus `.tgz`, mitgelieferte Styles ohne CSS-Kopie, Balken sichtbar, Wechsel auf 8-AP-Plan (`2027-02-19`), Unabhängigkeit zweier Diagramme | Bestanden |
| 2 | Montage +2 Tage per Drag → Probelauf `16.–18.01.`, Endabnahme `19.–21.01.`; Balken-Resize liefert exakt 1 `planChange` | Bestanden |
| 3 | Farbwechsel (`#E11D48`) ohne Fremdänderung, Link hinzufügen/entfernen im Dialog unter Erhalt von `L1`/`L2`, Abbruch neuer Aufgabe ohne Waisen | Bestanden |
| 4 | Ungültige Dialog-Eingaben: Zyklus (`CYCLE_DETECTED`), Fristüberschreitung (`PROJECT_END_EXCEEDED`), gesperrter Nachfolger (`LOCKED_TASK_CONFLICT`), Host-Regel (`CUSTOM_RULE_REJECTED`) — kein `planChange` | Bestanden |
| 5 | 6×30er-Terminketten (`N30..N1` und `30..1`, normal/umgekehrt/gemischt → alle `2027-01-29`) sowie Projektgrenzen (`2027-02-19` ok, `2026-12-03` abgelehnt) | Bestanden |
| 6 | 10 Ansichtswechsel → Klick & Tastatur `Enter` öffnen je genau 1 Dialog; Host-Dialog lässt internen Dialog geschlossen; `readOnly` (Details lesbar, kein Speichern) und `saving` sperren Schreibzugriffe | Bestanden |
| 7 | **Lastmessung:** 500 Aufgaben und 750 gültige Verknüpfungen bis zum ersten bedienbaren Diagramm | **Bestanden (`392 ms`)** |
| 8 | **Link per Maus ziehen** (`.jantt-link-port-right` → Zielbalken) und **per Klick auf SVG-Linie entfernen** unter Erhalt von `L1`/`L2` | Bestanden |
| 9 | **Ablehnung direkt beim Ziehen im Diagramm:** Fristüberschreitung (`PROJECT_END_EXCEEDED`) und Schieben in gesperrten Nachfolger (`LOCKED_TASK_CONFLICT`) — kein `planChange`, Rücksprung auf bestätigten Stand | Bestanden |
| 10 | **Sperrschutz & Dialog-Zugänglichkeit:** Balken-Schloss verborgen und Dialog-Checkbox gesperrt bei `canEditLocks=false`, Fehlermeldung bei leerem Titel, Fokus-Rückkehr zum Balken nach `Escape` | Bestanden |
| 11 | **Standalone `[theme]="swiss-dark"` & Two-Way-Binding `[(plan)]`:** Host/Header färben sich ohne Host-CSS dunkel; `[(plan)]` übernimmt neue Aufgaben lokal | Bestanden |

### Simulierte Speichernachweise in der Demo (`e2e/demo.spec.ts` · `LocalTestPlanStore`)

| # | Prüfung (klar als **Simulation** gekennzeichnet) | Ergebnis |
| --- | --- | --- |
| D1 | Montage +2 Tage übersteht `page.reload()` (`localStorage`, Revision 1 → 2) | Bestanden (simuliert) |
| D2 | Zweiter Plan (8 AP, Frist `2027-02-19`, Kopfzeilenwechsel) und Sonderplan im automatischen Lesemodus | Bestanden (echte UI + simulierter Store) |
| D3 | HTTP 403 Ablehnung, HTTP 409 Versionskonflikt mit erhaltenem Lokal-Entwurf, Timeout-Prüfung ohne Doppelspeicherung | Bestanden (simuliert) |
| D4 | Swiss-Light Workspace: Ansichten (Kanban, Aufgaben, Analytics, Notizen), JSON-Editor, Theme & Undo | Bestanden (simuliert) |
| D5 | Großprojekt Lastenseilbahn Anden (1 Jahr, 36 Aufgaben, 57 Links) in Timeline & Analytics | Bestanden (simuliert) |
| D6 | Regressionen: Theme-`<select>`, Kanban-Dropdowns & Fortschritt-Reset, Timeline-Zoom-Erhalt, Monte-Carlo-Reset & Histogramm-Wahrscheinlichkeit, `?plan=`-URL-Sync, JSON-ID-Schutz | Bestanden (simuliert) |
| D7 | Playground-Parität: Canvas + Radar, Kanban-11 & Sortierung, Cards & Leveling, Advanced PM, Notizen & `Ctrl+K` | Bestanden (simuliert) |
| D8 | Geteilter `#data=`-Link öffnet im Lesemodus mit Abhängigkeiten (`path.jantt-dep-path`, Revision 0), ohne den lokalen Speicher (Revision 2) zu überschreiben | Bestanden (simuliert) |
| D9 | Pilanda-i18n (`de-AT` → `en` → `de-AT`, `<html lang>`, Tabs, `<ngx-jantt>`-Header/Dialog) und externes Theme/Density (`pilanda-dark`, `comfortable`) | Bestanden (simuliert) |

## 5. Hinweis zu den Ausgangstests & offenen Punkten

- `tests/baseline.test.mjs` (5 Tests) und `agenten/terminfolge.test.mjs` (8 Tests) wurden mangels mitgeliefertem Startpaket anhand der Spezifikation nachgebaut.
- Produktive Server-API (`GET`/`PUT /api/plans/:id`) mit realer Rollenprüfung, Datenbanktransaktion für Aufgaben + Links und echter Mehrbenutzer-Versionsprüfung (`409 Conflict`) ist nach Bereitstellung des Backends separat abzunehmen.
