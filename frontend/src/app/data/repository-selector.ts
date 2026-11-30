import { inject, Injectable } from '@angular/core';
import { AuthService } from '../core/auth/auth.service';
import { API_REPOSITORIES, LOCAL_REPOSITORIES, RepositorySet, StorageKind } from './repositories';

/**
 * Picks the repositories of the signed-in account: local (IndexedDB) for the
 * demo account in development builds, the API for everyone else. It follows the
 * session, so it switches when someone signs in or out. Callers ask for it on
 * every call instead of keeping one from when they were created.
 */
@Injectable({ providedIn: 'root' })
export class RepositorySelector {
  private readonly auth = inject(AuthService);
  private readonly sets: Partial<Record<StorageKind, RepositorySet>> = {
    local: inject(LOCAL_REPOSITORIES, { optional: true }) ?? undefined,
    api: inject(API_REPOSITORIES, { optional: true }) ?? undefined,
  };

  /** The storage of the signed-in account (or the only one there is, e.g. in unit tests). */
  current(): RepositorySet {
    const kind = this.auth.storage() ?? this.onlyKind();
    const set = kind && this.sets[kind];
    if (!set) throw new Error(`No ${kind ?? ''} repositories are available.`);
    return set;
  }

  private onlyKind(): StorageKind | null {
    const kinds = (Object.keys(this.sets) as StorageKind[]).filter((k) => this.sets[k]);
    return kinds.length === 1 ? kinds[0] : null;
  }
}
