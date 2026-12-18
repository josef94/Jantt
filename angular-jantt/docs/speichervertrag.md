# Speichervertrag der Host-Anwendung (A4)

> **Wichtiger Hinweis (Simulation vs. Echtbetrieb):** Die Demo-Anwendung verwendet `LocalTestPlanStore` (`isSimulated = true`, Persistenz über `localStorage`) ausschließlich für synthetische Testdaten. Echte serverseitige Berechtigungsprüfungen, Datenbanktransaktionen und Mehrbenutzer-Sperren sind damit **nicht** nachgewiesen und müssen nach Bereitstellung einer realen Server-API separat abgenommen werden.

## 1. Frontend-Schnittstelle (`PlanPersistenceAdapter`)

```ts
export interface PlanPersistenceAdapter {
  readonly isSimulated: boolean;
  load(id: string): Promise<PersistenceResult<ProjectPlan>>;
  save(plan: ProjectPlan, expectedRevision: number): Promise<PersistenceResult<ProjectPlan>>;
}
```

## 2. Erforderlicher Server-Vertrag für den Pilotbetrieb

| Endpunkt | Zweck | Verhalten |
| --- | --- | --- |
| `GET /api/plans/:id` | Plan inkl. `revision`, `meta`, `tasks` und `links` laden | Liefert den bestätigten Gesamtplan und `ETag` / `revision`. |
| `PUT /api/plans/:id` | Aufgaben, verschobene Nachfolger und Links in **einer Transaktion** speichern | Prüft Benutzerrolle (Leserechte → `403`), `expectedRevision` / `If-Match` (Konflikt → `409` inkl. aktuellem `serverPlan`) und alle Projektregeln (`422` mit Fehlercode). Erhöht `revision` atomar. |

## 3. Fehlerklassen und Client-Verhalten

1. **Fehlende Rechte (`FORBIDDEN` / HTTP 403):** Bestätigter Plan bleibt unverändert; Fehlermeldung sichtbar.
2. **Regelverstoß (`RULE_VIOLATION` / HTTP 422):** Keine Teilspeicherung; bestätigter Plan bleibt vollständig erhalten.
3. **Versionskonflikt (`VERSION_CONFLICT` / HTTP 409):** Kein stilles Überschreiben; aktueller Serverstand wird geladen, eigener Entwurf bleibt zum Vergleich erhalten.
4. **Verbindungsabbruch (`CONNECTION_LOST` / Timeout):** Vor jedem erneuten Senden ruft der Client `load(id)` auf. Wurde die Änderung bereits gespeichert, übernimmt der Client die neue Server-Revision ohne Doppelspeicherung.
