import { TranslocoPipe } from '@jsverse/transloco';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { LanguageService } from './core/i18n/language.service';
import { Language, LANGUAGE_NAMES, t } from './core/i18n/locale';
import { ToastService } from './core/toast.service';
import { DialogService } from './shared/dialog/dialog.service';
import { ClickOutsideDirective } from './shared/click-outside.directive';
import { IconComponent, IconName } from './shared/icon.component';
import { MenuDirective } from './shared/menu.directive';
import { AtlasStore } from './state/atlas.store';
import { PluralPipe } from './shared/pipes';

interface SearchResult {
  label: string;
  meta: string;
  icon: IconName;
  link: unknown[];
  tripId: string;
}

@Component({
  selector: 'app-root',
  imports: [TranslocoPipe, PluralPipe, RouterOutlet, RouterLink, RouterLinkActive, IconComponent, ClickOutsideDirective, MenuDirective],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly store = inject(AtlasStore);
  protected readonly toasts = inject(ToastService);
  private readonly dialogs = inject(DialogService);
  private readonly router = inject(Router);

  protected readonly query = signal('');
  protected readonly searchOpen = signal(false);
  protected readonly userMenu = signal(false);
  protected readonly languageMenu = signal(false);
  protected readonly languages = inject(LanguageService);
  /** Each language is listed by its own name, so anyone can find theirs. */
  protected readonly languageName = (lang: Language) => LANGUAGE_NAMES[lang];

  protected async setLanguage(lang: Language): Promise<void> {
    this.languageMenu.set(false);
    await this.languages.use(lang, { remember: true });
  }
  protected readonly highlighted = signal(0);
  protected readonly resultsOpen = computed(() => this.searchOpen() && this.query().trim().length > 1);

  protected readonly trip = this.store.currentTrip;

  protected readonly tripNav = computed(() => {
    const trip = this.trip();
    if (!trip) return [];
    const base = ['/trips', trip.id];
    return [
      { key: 'studio', icon: 'map' as IconName, link: [...base, 'studio'] },
      { key: 'scenarios', icon: 'layers' as IconName, link: [...base, 'scenarios'] },
      { key: 'calendar', icon: 'calendar' as IconName, link: [...base, 'calendar'] },
      { key: 'budget', icon: 'wallet' as IconName, link: [...base, 'budget'] },
    ];
  });

  protected readonly results = computed<SearchResult[]>(() => {
    const q = this.query().trim().toLowerCase();
    if (q.length < 2) return [];
    const out: SearchResult[] = [];
    for (const trip of this.store.trips()) {
      if (`${trip.name} ${trip.country}`.toLowerCase().includes(q)) {
        out.push({ label: trip.name, meta: t('shared.search.tripMeta', { country: trip.country }), icon: 'compass', link: ['/trips', trip.id, 'studio'], tripId: trip.id });
      }
      const scenario = trip.scenarios.find((s) => s.id === trip.activeScenarioId) ?? trip.scenarios[0];
      for (const d of scenario.destinations) {
        if (d.name.toLowerCase().includes(q)) out.push({ label: d.name, meta: t('shared.search.destinationMeta', { trip: trip.name }), icon: 'pin', link: ['/trips', trip.id, 'studio'], tripId: trip.id });
      }
      for (const i of scenario.items) {
        if (i.title.toLowerCase().includes(q)) out.push({ label: i.title, meta: t('shared.search.planMeta', { trip: trip.name }), icon: 'activity', link: ['/trips', trip.id, 'calendar'], tripId: trip.id });
      }
    }
    return out.slice(0, 8);
  });

  protected go(result: SearchResult): void {
    this.store.selectTrip(result.tripId);
    void this.router.navigate(result.link);
    this.query.set('');
    this.searchOpen.set(false);
  }

  protected moveHighlight(delta: number, event: Event): void {
    const n = this.results().length;
    if (!n) return;
    event.preventDefault();
    this.searchOpen.set(true);
    this.highlighted.set((this.highlighted() + delta + n) % n);
  }

  /** Same-page jump without letting the router treat "#main" as a navigation. */
  protected skipToMain(event: Event): void {
    event.preventDefault();
    document.getElementById('main')?.focus();
  }

  protected closeSearchSoon(): void {
    setTimeout(() => this.searchOpen.set(false), 150);
  }

  protected async resetDemo(): Promise<void> {
    this.userMenu.set(false);
    const ok = await this.dialogs.confirm({
      title: t('shared.shell.resetDemo'),
      message: t('shared.shell.resetDemoMessage'),
      confirmLabel: t('shared.shell.resetDemoConfirm'),
      danger: true,
    });
    if (ok) {
      await this.store.resetDemo();
      void this.router.navigate(['/']);
    }
  }
}
