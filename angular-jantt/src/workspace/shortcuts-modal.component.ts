import { ChangeDetectionStrategy, Component, output } from '@angular/core';

@Component({
  selector: 'app-shortcuts-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ws-modal-backdrop" (click)="closed.emit()">
      <div
        class="ws-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Tastenkombinationen"
        data-testid="ws-shortcuts-modal"
        (click)="$event.stopPropagation()"
        (keydown.escape)="closed.emit()"
      >
        <div class="ws-modal-head">
          <h3>Tastenkombinationen &amp; Bedienung</h3>
          <button type="button" class="ws-btn ws-btn-sm" (click)="closed.emit()">Schließen</button>
        </div>

        <div class="ws-shortcuts-grid">
          <div class="ws-shortcut-row"><kbd>1</kbd> – <kbd>6</kbd><span>Zwischen Timeline, Canvas, Kanban, Aufgaben, Health &amp; PM und Notizen wechseln</span></div>
          <div class="ws-shortcut-row"><kbd>Strg</kbd> + <kbd>K</kbd><span>Befehlspalette (Aufgaben, Ansichten, Pläne, Themes) öffnen</span></div>
          <div class="ws-shortcut-row"><kbd>Strg</kbd> + <kbd>B</kbd><span>JSON-Editor ein- oder ausklappen</span></div>
          <div class="ws-shortcut-row"><kbd>Strg</kbd> + <kbd>Z</kbd><span>Letzte Planänderung rückgängig machen</span></div>
          <div class="ws-shortcut-row"><kbd>Strg</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd><span>Rückgängig gemachte Änderung wiederherstellen</span></div>
          <div class="ws-shortcut-row"><kbd>Enter</kbd><span>Ausgewählten Aufgabenbalken im Detaildialog öffnen</span></div>
          <div class="ws-shortcut-row"><kbd>?</kbd><span>Diese Übersicht öffnen</span></div>
          <div class="ws-shortcut-row"><kbd>Esc</kbd><span>Aktives Fenster / Befehlspalette schließen</span></div>
        </div>
      </div>
    </div>
  `
})
export class ShortcutsModalComponent {
  readonly closed = output<void>();
}
