import {
  InjectionToken,
  Injector,
  computed,
  inject,
  runInInjectionContext,
  signal,
  type Provider,
  type Signal
} from '@angular/core';
import type { JanttLocale, NgxJanttLabels } from './messages';

/** Reactive source returning the active locale (e.g. `() => inject(I18nService).locale()`). */
export type JanttLocaleSource = () => JanttLocale;

/** Reactive source returning partial label overrides (e.g. `() => inject(I18nService).janttLabels()`). */
export type JanttStringsSource = () => Partial<NgxJanttLabels>;

const DEFAULT_LOCALE_SIGNAL: Signal<JanttLocale> = signal<JanttLocale>('de').asReadonly();

/**
 * Injection token providing the default locale for all `<ngx-jantt>` instances in the injector subtree.
 * Mirrors Pilanda's reactive DI pattern: accepts a static locale or a reactive getter function.
 */
export const JANTT_LOCALE = new InjectionToken<Signal<JanttLocale>>('JANTT_LOCALE', {
  providedIn: 'root',
  factory: () => DEFAULT_LOCALE_SIGNAL
});

/**
 * Injection token providing partial label overrides for all `<ngx-jantt>` instances in the injector subtree.
 * When configured with a function, properties are exposed as live getters backed by a `computed()` signal.
 */
export const JANTT_STRINGS = new InjectionToken<Partial<NgxJanttLabels> | null>('JANTT_STRINGS', {
  providedIn: 'root',
  factory: () => null
});

/** Configures the locale for `<ngx-jantt>` either statically or from a reactive signal source. */
export function provideJanttLocale(locale: JanttLocale | JanttLocaleSource): Provider {
  if (typeof locale !== 'function') {
    return {
      provide: JANTT_LOCALE,
      useValue: signal<JanttLocale>(locale).asReadonly()
    };
  }
  return {
    provide: JANTT_LOCALE,
    useFactory: () => {
      const injector = inject(Injector);
      return computed(() => runInInjectionContext(injector, locale));
    }
  };
}

/**
 * Overrides some or all built-in `<ngx-jantt>` labels statically or from a reactive source.
 * Uses Pilanda's `followUiStrings` pattern: returned object properties are enumerable getters
 * reading from an internal `computed()`, so spreading `{ ...base, ...overrides }` inside a
 * component `computed()` automatically tracks upstream signal changes.
 */
export function provideJanttStrings(
  strings: Partial<NgxJanttLabels> | JanttStringsSource
): Provider {
  if (typeof strings !== 'function') {
    return {
      provide: JANTT_STRINGS,
      useValue: Object.freeze({ ...strings })
    };
  }
  return {
    provide: JANTT_STRINGS,
    useFactory: () => followJanttStrings(strings)
  };
}

function followJanttStrings(source: JanttStringsSource): Partial<NgxJanttLabels> {
  const injector = inject(Injector);
  const current = computed<Partial<NgxJanttLabels>>(
    () => runInInjectionContext(injector, source) ?? {}
  );
  // Use a Proxy so every key access or object spread (`{ ...base, ...overrides }`) tracks `current()`.
  return new Proxy({} as Partial<NgxJanttLabels>, {
    get(_target, prop) {
      if (typeof prop !== 'string') return undefined;
      return current()[prop as keyof NgxJanttLabels];
    },
    has(_target, prop) {
      if (typeof prop !== 'string') return false;
      return prop in current();
    },
    ownKeys() {
      return Object.keys(current());
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop !== 'string') return undefined;
      const obj = current();
      if (!(prop in obj)) return undefined;
      return {
        enumerable: true,
        configurable: true,
        value: obj[prop as keyof NgxJanttLabels]
      };
    }
  });
}

/** Reads the injected locale signal in an injection context. */
export function injectJanttLocale(): Signal<JanttLocale> {
  return inject(JANTT_LOCALE);
}

/** Reads the injected label overrides (or `null`) in an injection context. */
export function injectJanttStrings(): Partial<NgxJanttLabels> | null {
  return inject(JANTT_STRINGS);
}
