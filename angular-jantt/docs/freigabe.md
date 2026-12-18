# Unabhängige Prüfung und Freigabeempfehlung · `ngx-jantt` (A7)

## 1. Prüfumfang und geprüfter Stand

Geprüft wurden das erzeugte npm-Archiv `artifacts/ngx-jantt-0.1.0.tgz`, der vollständige Angular-Workspace `angular-jantt`, die öffentliche Typdeklaration `dist/ngx-jantt/types/ngx-jantt.d.ts`, die Lizenzdateien sowie die unabhängige Consumer-Installation und die Browserabnahme — einschließlich einer gezielten Code-Prüfung mit eigenständigen Regressionstests.

- **Archiv:** `artifacts/ngx-jantt-0.1.0.tgz` (`78.601 Bytes`, entpackt `359.987 Bytes`)
- **SHA-256:** `7ccd926867a658d09e9f4f760d49f9edc792b326ddaec9a3972a19604af670fd`
- **Enthaltene Dateien:** `LICENSE`, `README.md`, `THIRD_PARTY_NOTICES.md`, `fesm2022/ngx-jantt-rules.mjs`, `fesm2022/ngx-jantt.mjs`, `fesm2022/ngx-jantt.mjs.map`, `fesm2022/schedule-rules-*.mjs`, `package.json`, `types/ngx-jantt-rules.d.ts`, `types/ngx-jantt.d.ts`, `types/schedule-rules-*.d.ts`
- **Ausschlussprüfung:** Keine Demo-Dateien, keine Beispielpläne (`agenten/`), keine Tests (`*.spec.*`, `e2e/`), keine privaten Konfigurationen, kein `node_modules`, kein `tslib`-Import im FESM2022-Bundle.
- **Unveränderter Jantt-Kern:** Alle bestehenden Quellpakete im übergeordneten Jantt-Repository (`packages/`, `apps/`, `cli/`) blieben unverändert (`@jantt/core` `1.1.0` unverändert aus npm bezogen); im Root-Verzeichnis wurde ausschließlich `README.md` um die Dokumentation für `angular-jantt/` ergänzt.

## 2. Prüfergebnisse im Detail

| Prüfpunkt | Ergebnis | Nachweis |
| --- | --- | --- |
| Öffentlicher Vertrag vs. `.d.ts` | Bestanden | `NgxJanttComponent` (`[plan]`/`[(plan)]`, `[readOnly]`, `[saving]`, `[useBuiltInDialog]`, `[canEditLocks]`, `[theme]`, `[autoCascade]`, `(taskSelected)`, `[rule]`, `(failed)`, `openTask()`), Sub-Entrypoint `ngx-jantt/rules` (ohne `@angular/*`), `ProjectPlan`/`ProjectTask`/`ProjectLink`, `toJantt`, `fromJantt`, `checkProject` stimmen mit `docs/vertrag.md` überein. |
| Verlustfreier Adapter & ID-Stabilität | Bestanden | `tests/adapter.test.mjs` (6/6): IDs `"01"` vs `"1"`, minimaler Plan ohne `defaultGapDays`/Kategorien unverändert im Round-Trip, isolierte Farb-Anzeigekategorien, Link-ID-Erhalt ($O(L)$). |
| Terminlogik, `checkPlan`-Vertrag & Parität | Bestanden | `npm test` (5/5), `agenten/terminfolge.test.mjs` (8/8), `tests/rules.test.mjs` (9/9): `checkPlan` prüft unverändert (`autoResolve: false`), `checkProject` lehnt nicht unterstützte Pläne (`SS`, Versatz, Kalender, `defaultGapDays !== 1`) und unbefugte Lock-Änderungen ab. |
| Zentrale Änderungs-Pipeline | Bestanden | `change-pipeline.spec.ts` (4/4): No-Op-Commit löst kein `planChange` aus, Drift-Erkennung schaltet Vorschau ab (Reset bei Projektwechsel), Lock-Schutz aktiv. |
| Lebenszyklus, Dialoge, Maus-Links & Lesemodus | Bestanden | `ngx-jantt.spec.ts` (10/10) + `e2e/consumer.spec.ts` (11/11): Maus-Linkziehen & SVG-Entfernen, Drag-Ablehnungen, `[(plan)]`, `[theme]="swiss-dark"` auf Host/Header, kein doppelter Dialog nach 10 Ansichtswechseln, Host-Dialog isoliert, Fokus-Trap/Fokus-Rückkehr, Leer-Titel-Meldung, `readOnly` & `saving` sperren Schreibwege. |
| Verspätete Antworten, `saving`-Reset & Konflikte | Bestanden (simuliert) | `tests/persistence.test.mjs` (4/4), `tests/state.test.mjs` (4/4), `e2e/demo.spec.ts` (6/6): Projektwechsel während laufendem Speichern lässt `saving` nicht hängen; Speicher lehnt nicht unterstützte Pläne serverseitig ab; Timeout prüft Stand ohne Doppelspeicherung; alle Workspace-Ansichten (Kanban, Aufgaben, Analytics, Notizen, JSON) geprüft. |
| Lizenzen & Drittsoftware | Bestanden | `ngx-jantt` (MIT), `@jantt/core@1.1.0` (MIT), transitive Laufzeitabhängigkeit `fflate@^0.8.3` (MIT). `LICENSE` und `THIRD_PARTY_NOTICES.md` sind im `.tgz` enthalten. |
| Einbauanleitung (`README.md`) | Bestanden | Reproduzierbare Installation der `.tgz`-Datei in einer frischen Standalone-App außerhalb des Workspace (`npm run test:consumer`, gepinnte Angular-Versionen, `styles.css` = 0 Bytes). |

## 3. Bekannte Grenzen, Herkunft der Tests und Rückfall auf Lesezugriff

- **Herkunft der Ausgangstests:** Da im Workspace kein externes Startpaket `angular-jantt` vorhanden war, wurden die 5 Bestandstests (`tests/baseline.test.mjs`) und 8 Terminfolge-Prüfungen (`agenten/terminfolge.test.mjs`) aus den im Auftrag genannten Sollwerten neu aufgebaut.
- **Styling-Wirkungsbereich:** `NgxJanttComponent` nutzt `ViewEncapsulation.None`, damit `@jantt/core/theme.css` ohne manuelle CSS-Kopie in der Host-App wirkt. Die `:root`-Variablen (`--jantt-*`) sind dadurch global in der Seite wirksam (keine Shadow-DOM-Isolation).
- **Fachlicher Umfang v1:** Kalendertage inkl. Start-/Endtag und Wochenenden; ausschließlich Ende-Anfang-Beziehungen (`FS`) ohne Zeitversatz (`lagDays === 0`) und `defaultGapDays === 1` (oder weggelassen). Andere Pläne öffnen automatisch mit Begründung im Lesemodus und werden beim Speichern abgelehnt.
- **Notfall-Rückfall auf Lesezugriff:** Im Betrieb reicht das Setzen von `[readOnly]="true"` auf `<ngx-jantt>` (z. B. über ein Feature-Flag der Host-Anwendung), um alle Schreiboperationen sofort zu unterbinden, während Planansicht und Aufgabendetails lesbar bleiben.
- **Grenzen der Simulation:** `LocalTestPlanStore` nutzt `localStorage` für synthetische Testdaten und ersetzt keine echte serverseitige Authentifizierung, Autorisierung oder Datenbanktransaktion.

## 4. Freigabeempfehlung

1. **Bibliothek `ngx-jantt` `0.1.0` (lokale Demo & Frontend-Integration):** **Freigabe empfohlen.** Alle Review-Befunde sind behoben und durch automatisierte Modul-, Pipeline-, Consumer- und Browserprüfungen auf dem ausgelieferten `.tgz`-Archiv nachgewiesen.
2. **Produktiver Pilotbetrieb mit Echtserver:** **Offen (bedingt freigabefähig).** Vor der Freischaltung für die Pilotgruppe müssen die echte Backend-API (`docs/speichervertrag.md`), serverseitige Rollenprüfung (`403`), atomare Speicherung von Aufgaben und Links, reale Versionskonflikte (`409`) sowie der betriebliche Rückfall auf Lesezugriff gegen das Zielsystem abgenommen werden. Betrieb und Fachbereich entscheiden über die Freischaltung.
3. **Veröffentlichung:** Gemäß Auftrag wurde kein `npm publish` und kein Deployment durchgeführt.
