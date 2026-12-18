import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NgxJanttComponent } from './chart/ngx-jantt.component';
import {
  DEMO_MONTAGE_PLAN,
  type JanttFailureEvent,
  type PlanRule,
  type ProjectPlan,
  type ProjectTask
} from './contracts/project-plan';

@Component({
  standalone: true,
  imports: [NgxJanttComponent],
  template: `
    <ngx-jantt
      [plan]="plan()"
      [readOnly]="readOnly()"
      [saving]="saving()"
      [useBuiltInDialog]="useBuiltInDialog()"
      [canEditLocks]="canEditLocks()"
      [theme]="theme()"
      [rule]="rule()"
      (planChange)="onPlanChange($event)"
      (taskSelected)="onTaskSelected($event)"
      (failed)="onFailed($event)"
    />
  `
})
class TestHostComponent {
  readonly plan = signal<ProjectPlan>(structuredClone(DEMO_MONTAGE_PLAN));
  readonly readOnly = signal(false);
  readonly saving = signal(false);
  readonly useBuiltInDialog = signal(true);
  readonly canEditLocks = signal(false);
  readonly theme = signal('swiss-light');
  readonly rule = signal<PlanRule | undefined>(undefined);

  readonly emittedPlans: ProjectPlan[] = [];
  readonly selectedTasks: ProjectTask[] = [];
  readonly failures: JanttFailureEvent[] = [];

  onPlanChange(next: ProjectPlan): void {
    this.emittedPlans.push(next);
    this.plan.set(next);
  }

  onTaskSelected(task: ProjectTask): void {
    this.selectedTasks.push(task);
  }

  onFailed(event: JanttFailureEvent): void {
    this.failures.push(event);
  }
}

@Component({
  standalone: true,
  imports: [NgxJanttComponent],
  template: `<ngx-jantt [(plan)]="plan" />`
})
class TwoWayHostComponent {
  readonly plan = signal<ProjectPlan>(structuredClone(DEMO_MONTAGE_PLAN));
}

describe('NgxJanttComponent (A3)', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHostComponent, TwoWayHostComponent]
    }).compileComponents();
  });

  it('rendert Titel, Projektende und Aufgabenzahl aus den Plandaten ohne planChange auszulösen', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelector('[data-testid="ngx-jantt-title"]')?.textContent?.trim()).toBe(
      'Inbetriebnahme Linie 04'
    );
    expect(el.querySelector('[data-testid="ngx-jantt-meta-end"]')?.textContent).toContain(
      '2027-01-29'
    );
    expect(fixture.componentInstance.emittedPlans.length).toBe(0);
  });

  it('Abbruch beim Anlegen einer neuen Aufgabe hinterlässt keine verwaiste Aufgabe', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    const addBtn = el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-add-task"]');
    expect(addBtn).toBeTruthy();
    addBtn!.click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="ngx-jantt-dialog"]')).toBeTruthy();
    const cancelBtn = el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-dialog-cancel"]');
    cancelBtn!.click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="ngx-jantt-dialog"]')).toBeNull();
    expect(fixture.componentInstance.plan().tasks.length).toBe(3);
    expect(fixture.componentInstance.emittedPlans.length).toBe(0);
  });

  it('öffnet bei nicht unterstützten Beziehungstypen automatisch im begründeten Lesemodus', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    const unsupported = structuredClone(DEMO_MONTAGE_PLAN);
    unsupported.links[0].type = 'SS';
    unsupported.links[0].lagDays = 2;
    fixture.componentInstance.plan.set(unsupported);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="ngx-jantt-unsupported-banner"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="ngx-jantt-readonly-badge"]')).toBeTruthy();
    const addBtn = el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-add-task"]');
    expect(addBtn?.disabled).toBe(true);
  });

  it('Dialog-Speicherung mit Zyklus oder ablehnender Host-Regel emittiert failed statt planChange', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    const cmp = fixture.debugElement.children[0].componentInstance as NgxJanttComponent;
    cmp.openTask('A');
    fixture.detectChanges();

    // Check predecessor C in DOM dialog -> creates cycle A -> B -> C -> A
    const predC = el.querySelector<HTMLInputElement>('[data-testid="ngx-jantt-pred-C"]')!;
    predC.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-dialog-save"]')!.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.emittedPlans.length).toBe(0);
    expect(fixture.componentInstance.failures.length).toBe(1);
    expect(fixture.componentInstance.failures[0].code).toBe('CYCLE_DETECTED');

    // Close and test host rule rejection
    el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-dialog-cancel"]')!.click();
    fixture.detectChanges();

    fixture.componentInstance.rule.set(() => 'Änderung durch Fachbereich gesperrt');
    fixture.detectChanges();
    cmp.openTask('A');
    fixture.detectChanges();

    const titleInput = el.querySelector<HTMLInputElement>('[data-testid="ngx-jantt-input-title"]')!;
    titleInput.value = 'Montage neu';
    titleInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-dialog-save"]')!.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.emittedPlans.length).toBe(0);
    expect(fixture.componentInstance.failures.length).toBe(2);
    expect(fixture.componentInstance.failures[1].code).toBe('CUSTOM_RULE_REJECTED');
  });

  it('unterstützt readOnly und saving ohne Schreibzugriff', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.componentInstance.readOnly.set(true);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-add-task"]')?.disabled).toBe(true);

    fixture.componentInstance.readOnly.set(false);
    fixture.componentInstance.saving.set(true);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="ngx-jantt-saving-badge"]')).toBeTruthy();
    expect(el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-add-task"]')?.disabled).toBe(true);
  });

  it('zeigt Validierungshinweis bei leerem Titel im Dialog und sperrt Lock-Checkbox ohne canEditLocks', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-add-task"]')!.click();
    fixture.detectChanges();

    const lockCheckbox = el.querySelector<HTMLInputElement>('[data-testid="ngx-jantt-input-locked"]')!;
    expect(lockCheckbox.disabled).toBe(true);

    // Submit empty title -> visible validation message, no planChange
    el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-dialog-save"]')!.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="ngx-jantt-dialog-error"]')?.textContent).toContain('Titel');
    expect(fixture.componentInstance.emittedPlans.length).toBe(0);

    // Enabling canEditLocks unlocks the checkbox
    fixture.componentInstance.canEditLocks.set(true);
    fixture.detectChanges();
    expect(lockCheckbox.disabled).toBe(false);
  });

  it('öffnet Pläne mit defaultGapDays !== 1 automatisch im Lesemodus', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    const customGap = structuredClone(DEMO_MONTAGE_PLAN);
    customGap.meta.defaultGapDays = 2;
    fixture.componentInstance.plan.set(customGap);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="ngx-jantt-unsupported-banner"]')?.textContent).toContain(
      'defaultGapDays'
    );
    expect(el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-add-task"]')?.disabled).toBe(true);
  });

  it('unterstützt Two-Way-Binding [(plan)] direkt', () => {
    const fixture = TestBed.createComponent(TwoWayHostComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-add-task"]')!.click();
    fixture.detectChanges();

    const titleInput = el.querySelector<HTMLInputElement>('[data-testid="ngx-jantt-input-title"]')!;
    titleInput.value = 'Two-Way Aufgabe';
    titleInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-testid="ngx-jantt-dialog-save"]')!.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.plan().tasks.length).toBe(4);
    expect(fixture.componentInstance.plan().tasks[3].title).toBe('Two-Way Aufgabe');
  });

  it('wendet [theme]="swiss-dark" direkt als CSS-Variablen auf das Host-Element <ngx-jantt> an', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.componentInstance.theme.set('swiss-dark');
    fixture.detectChanges();

    const hostEl = fixture.nativeElement.querySelector('ngx-jantt') as HTMLElement;
    expect(hostEl.dataset['ngxJanttTheme']).toBe('swiss-dark');
    expect(hostEl.dataset['ngxJanttMode']).toBe('dark');
    expect(hostEl.style.getPropertyValue('--jantt-bg')).toBeTruthy();
    expect(hostEl.style.getPropertyValue('--jantt-surface')).toBeTruthy();
  });

  it('aktualisiert einen offenen Dialog, wenn [plan] extern geändert wird, und schließt ihn bei Entfernen', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const cmp = fixture.debugElement.children[0].componentInstance as NgxJanttComponent;

    cmp.openTask('A');
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('[data-testid="ngx-jantt-input-title"]')?.value).toBe(
      'Montage'
    );

    // External update of same plan id with renamed task A
    const updated = structuredClone(DEMO_MONTAGE_PLAN);
    updated.revision = 2;
    updated.tasks[0].title = 'Montage (Server-Update)';
    fixture.componentInstance.plan.set(updated);
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('[data-testid="ngx-jantt-input-title"]')?.value).toBe(
      'Montage (Server-Update)'
    );

    // External removal of task A closes dialog
    const removed = structuredClone(updated);
    removed.tasks = removed.tasks.filter((t) => t.id !== 'A');
    removed.links = [];
    fixture.componentInstance.plan.set(removed);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="ngx-jantt-dialog"]')).toBeNull();
  });
});
