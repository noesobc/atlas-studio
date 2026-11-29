import { HttpClient, provideHttpClient, withFetch } from '@angular/common/http';
import { EnvironmentProviders, inject, Injectable, isDevMode, provideAppInitializer, Provider } from '@angular/core';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { Observable, of } from 'rxjs';
import en from '../../../assets/i18n/en.json';
import { LanguageService } from './language.service';
import { DEFAULT_LANGUAGE, LANGUAGES } from './locale';

/**
 * English, the base language, ships inside the bundle so every text is ready
 * before the first render (the store and toasts translate synchronously).
 * Spanish and Romanian are fetched from assets/i18n/<lang>.json when activated.
 */
@Injectable({ providedIn: 'root' })
export class AppTranslocoLoader implements TranslocoLoader {
  private readonly http = inject(HttpClient);

  getTranslation(lang: string): Observable<Translation> {
    return lang === 'en' ? of(en) : this.http.get<Translation>(`/assets/i18n/${lang}.json`);
  }
}

export function provideI18n(): (Provider | EnvironmentProviders)[] {
  return [
    provideHttpClient(withFetch()),
    provideTransloco({
      config: {
        availableLangs: Object.keys(LANGUAGES),
        defaultLang: DEFAULT_LANGUAGE,
        fallbackLang: DEFAULT_LANGUAGE,
        reRenderOnLangChange: true,
        missingHandler: { useFallbackTranslation: true, logMissingKey: isDevMode() },
        prodMode: !isDevMode(),
      },
      loader: AppTranslocoLoader,
    }),
    // The first render waits for the initial language (saved, browser or English).
    provideAppInitializer(() => {
      const languages = inject(LanguageService);
      return languages.use(languages.initialLanguage());
    }),
  ];
}
