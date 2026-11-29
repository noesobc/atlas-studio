import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { activeLanguage, DEFAULT_LANGUAGE, isLanguage, Language, LANGUAGES, setActiveLanguage } from './locale';

const STORAGE_KEY = 'atlas.language';

/**
 * Chooses, switches and remembers the interface language. Switching loads the
 * translations first and then flips everything at once, without reloading.
 */
@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly transloco = inject(TranslocoService);
  private readonly document = inject(DOCUMENT);

  readonly languages = Object.keys(LANGUAGES) as Language[];
  readonly current = activeLanguage;

  /** Saved choice, else the first supported browser language, else English. */
  initialLanguage(): Language {
    const saved = this.read();
    if (isLanguage(saved)) return saved;
    const nav = this.document.defaultView?.navigator;
    const preferred = nav ? [...(nav.languages ?? []), nav.language] : [];
    for (const tag of preferred) {
      const base = tag?.toLowerCase().split('-')[0];
      if (isLanguage(base)) return base;
    }
    return DEFAULT_LANGUAGE;
  }

  /** Applies a language: translations, formatting locale and `<html lang>`. */
  async use(lang: Language, opts: { remember?: boolean } = {}): Promise<void> {
    await firstValueFrom(this.transloco.load(lang));
    this.transloco.setActiveLang(lang);
    setActiveLanguage(lang);
    this.document.documentElement.lang = lang;
    if (opts.remember) this.write(lang);
  }

  private read(): string | null {
    try {
      return this.document.defaultView?.localStorage.getItem(STORAGE_KEY) ?? null;
    } catch {
      return null;
    }
  }

  private write(lang: Language): void {
    try {
      this.document.defaultView?.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // Storage can be unavailable (private mode); the choice then lasts for this visit.
    }
  }
}
