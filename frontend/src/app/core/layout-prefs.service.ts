import { effect, Injectable, signal } from '@angular/core';

interface LayoutPrefs {
  studioLeft: number;
  studioRight: number;
  studioShowLeft: boolean;
  studioShowRight: boolean;
  calendarMap: number;
}

export const LAYOUT_DEFAULTS: LayoutPrefs = {
  studioLeft: 380,
  studioRight: 380,
  studioShowLeft: true,
  studioShowRight: true,
  calendarMap: 400,
};

const KEY = 'atlas-studio.layout';

function read(): LayoutPrefs {
  try {
    return { ...LAYOUT_DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return LAYOUT_DEFAULTS;
  }
}

/** Per-browser panel sizes and visibility (a viewing preference, not trip data). */
@Injectable({ providedIn: 'root' })
export class LayoutPrefsService {
  private readonly initial = read();
  readonly studioLeft = signal(this.initial.studioLeft);
  readonly studioRight = signal(this.initial.studioRight);
  readonly studioShowLeft = signal(this.initial.studioShowLeft);
  readonly studioShowRight = signal(this.initial.studioShowRight);
  readonly calendarMap = signal(this.initial.calendarMap);

  constructor() {
    effect(() => {
      const prefs: LayoutPrefs = {
        studioLeft: this.studioLeft(),
        studioRight: this.studioRight(),
        studioShowLeft: this.studioShowLeft(),
        studioShowRight: this.studioShowRight(),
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
