import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { ProjectPlan } from 'ngx-jantt';

interface ProjectNote {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
}

@Component({
  selector: 'app-notes-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ws-panel" data-testid="ws-notes-view">
      <div class="ws-section-head">
        <h3 class="ws-section-title">Projektnotizen & Entscheidungslog</h3>
      </div>

      @if (!readOnly()) {
        <form class="ws-note-form" (submit)="addNote($event)">
          <input
            type="text"
            class="ws-search-input"
            placeholder="Titel der Notiz…"
            [value]="draftTitle()"
            (input)="draftTitle.set($any($event.target).value)"
            required
          />
          <textarea
            rows="3"
            class="ws-textarea"
            placeholder="Abstimmung, Risiko oder Entscheidungsprotokoll festhalten…"
            [value]="draftContent()"
            (input)="draftContent.set($any($event.target).value)"
          ></textarea>
          <div>
            <button type="submit" class="ws-btn ws-btn-primary">Notiz hinzufügen</button>
          </div>
        </form>
      }

      <div class="ws-notes-grid">
        @for (note of notes(); track note.id) {
          <article class="ws-note-card">
            <div class="ws-note-card-head">
              <strong>{{ note.title }}</strong>
              @if (!readOnly()) {
                <button type="button" class="ws-btn-link" (click)="removeNote(note.id)">Entfernen</button>
              }
            </div>
            <p>{{ note.content }}</p>
            <small class="ws-muted">{{ note.updatedAt }}</small>
          </article>
        } @empty {
          <p class="ws-muted">Noch keine Notizen zu diesem Plan vorhanden.</p>
        }
      </div>
    </section>
  `
})
export class NotesViewComponent {
  readonly plan = input.required<ProjectPlan>();
  readonly readOnly = input<boolean>(false);
  readonly planChange = output<ProjectPlan>();

  readonly draftTitle = signal('');
  readonly draftContent = signal('');

  readonly notes = computed<ProjectNote[]>(() => {
    const raw = this.plan()['notes'];
    return Array.isArray(raw) ? (raw as ProjectNote[]) : [];
  });

  addNote(event: Event): void {
    event.preventDefault();
    if (this.readOnly()) return;
    const title = this.draftTitle().trim();
    if (!title) return;

    const draft = structuredClone(this.plan());
    const list = Array.isArray(draft['notes']) ? [...(draft['notes'] as ProjectNote[])] : [];
    list.unshift({
      id: `note-${Date.now()}`,
      title,
      content: this.draftContent().trim(),
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ')
    });
    draft['notes'] = list;
    this.draftTitle.set('');
    this.draftContent.set('');
    this.planChange.emit(draft);
  }

  removeNote(id: string): void {
    if (this.readOnly()) return;
    const draft = structuredClone(this.plan());
    const list = Array.isArray(draft['notes']) ? (draft['notes'] as ProjectNote[]) : [];
    draft['notes'] = list.filter((n) => n.id !== id);
    this.planChange.emit(draft);
  }
}
