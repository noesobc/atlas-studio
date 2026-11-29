import { Injectable, signal } from '@angular/core';

export type ToastTone = 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  private seq = 0;
  readonly toasts = signal<Toast[]>([]);

  show(message: string, tone: ToastTone = 'success', duration = 3200): void {
    this.push({ id: ++this.seq, message, tone }, duration);
  }

  /** A toast offering to revert what just happened (e.g. "Deshacer" after a delete). */
  showWithAction(message: string, action: ToastAction, duration = 6000): void {
    this.push({ id: ++this.seq, message, tone: 'success', action }, duration);
  }

  runAction(toast: Toast): void {
    toast.action?.run();
    this.dismiss(toast.id);
  }

  dismiss(id: number): void {
    this.toasts.update((t) => t.filter((x) => x.id !== id));
  }

  private push(toast: Toast, duration: number): void {
    this.toasts.update((t) => [...t.slice(-2), toast]);
    setTimeout(() => this.dismiss(toast.id), duration);
  }
}
