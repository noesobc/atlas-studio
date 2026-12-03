import { effect, Injectable, signal } from '@angular/core';

interface LayoutPrefs {
  studioLeft: number;
  studioShowLeft: boolean;
  calendarMap: number;
}

export const LAYOUT_DEFAULTS: LayoutPrefs = {
  studioLeft: 380,
  studioShowLeft: true,
  calendarMap: 400,
};

const KEY = 'atlas-studio.layout';

function read(): LayoutPrefs {
  try {
    // Only known keys: older versions also saved a right panel that no longer exists.
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<LayoutPrefs>;
    return { studioLeft: saved.studioLeft ?? LAYOUT_DEFAULTS.studioLeft, studioShowLeft: saved.studioShowLeft ?? LAYOUT_DEFAULTS.studioShowLeft, calendarMap: saved.calendarMap ?? LAYOUT_DEFAULTS.calendarMap };
  } catch {
    return LAYOUT_DEFAULTS;
  }
}

/** Per-browser panel sizes and visibility (a viewing preference, not trip data). */
@Injectable({ providedIn: 'root' })
export class LayoutPrefsService {
  private readonly initial = read();
  readonly studioLeft = signal(this.initial.studioLeft);
  readonly studioShowLeft = signal(this.initial.studioShowLeft);
  readonly calendarMap = signal(this.initial.calendarMap);

  constructor() {
    effect(() => {
      const prefs: LayoutPrefs = {
        studioLeft: this.studioLeft(),
        studioShowLeft: this.studioShowLeft(),
        calendarMap: this.calendarMap(),
      };
      try {
        localStorage.setItem(KEY, JSON.stringify(prefs));
      } catch {
        // Storage unavailable (private mode): keep the in-memory values.
      }
    });
  }
}
