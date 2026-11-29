import { effect, inject, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

type QueryValue = string | number | null | undefined;

/** Reads the current query parameters once (call in an injection context). */
export function initialQueryParams(): (name: string) => string | null {
  const params = inject(ActivatedRoute).snapshot.queryParamMap;
  return (name) => params.get(name);
}

/**
 * Mirrors view state into the URL so it survives reloads and can be shared.
 * `null`/`undefined` values are dropped to keep URLs short. Call in an injection context.
 */
export function syncQueryParams(source: () => Record<string, QueryValue>): void {
  const router = inject(Router);
  const route = inject(ActivatedRoute);
  effect(() => {
    const raw = source();
    const queryParams = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v === '' || v === undefined ? null : v]));
    untracked(() => void router.navigate([], { relativeTo: route, queryParams, queryParamsHandling: 'merge', replaceUrl: true }));
  });
}
