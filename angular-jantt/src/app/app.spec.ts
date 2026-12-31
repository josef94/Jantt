import { TestBed } from '@angular/core/testing';
import type { ProjectPlan } from 'ngx-jantt';
import { App } from './app';
import { NotesViewComponent, type ProjectNote } from '../workspace/notes-view.component';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App]
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render workspace header title', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const title = compiled.querySelector('[data-testid="demo-page-title"]')?.textContent?.trim();
    expect(title).toBeTruthy();
  });

  it('NotesViewComponent.createNote merges pending body draft and new note into a single emit', () => {
    const fixture = TestBed.createComponent(NotesViewComponent);
    const plan: ProjectPlan = {
      id: 'notes-test',
      revision: 1,
      meta: { title: 'Notes Test', end: '2027-01-29' },
      tasks: [{ id: 'A', title: 'Task A', start: '2027-01-10', end: '2027-01-11' }],
      links: [],
      notes: [
        {
          id: 'n1',
          title: 'First',
          content: 'old text',
          updatedAt: '2027-01-10 09:00'
        }
      ]
    };
    const emits: ProjectPlan[] = [];
    fixture.componentRef.setInput('plan', plan);
    fixture.componentInstance.planChange.subscribe((next) => emits.push(next));
    fixture.detectChanges();

    const firstNote = (plan['notes'] as ProjectNote[])[0];
    fixture.componentInstance.onBodyInput(firstNote, 'updated unsaved text');
    fixture.componentInstance.createNote();

    expect(emits.length).toBe(1);
    const savedNotes = emits[0]['notes'] as ProjectNote[];
    expect(savedNotes.length).toBe(2);
    expect(savedNotes.find((n) => n.id === 'n1')?.content).toBe('updated unsaved text');
  });
});
