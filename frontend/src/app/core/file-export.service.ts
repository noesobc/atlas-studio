import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

export type ShareResult = 'shared' | 'cancelled';

/**
 * Hands a file made in the browser (e.g. a PDF) to the user: download it, or
 * share it through the system share sheet where the browser supports sharing
 * files. Nothing goes through the server.
 *
 * A native shell (Capacitor) replaces this service with one that writes the
 * file with the Filesystem plugin and opens it with the Share plugin:
 * `{ provide: FileExport, useClass: CapacitorFileExport }` in its app config.
 * Callers only depend on these three methods.
 */
@Injectable({ providedIn: 'root' })
export class FileExport {
  private readonly document = inject(DOCUMENT);

  /** Whether `share` can hand over files of this type here (mobile browsers, mostly). */
  canShare(type: string): boolean {
    const nav = this.document.defaultView?.navigator;
    if (!nav?.canShare) return false;
    try {
      return nav.canShare({ files: [new File([''], 'file', { type })] });
    } catch {
      return false;
    }
  }

  async share(file: File, title: string): Promise<ShareResult> {
    try {
      await this.document.defaultView!.navigator.share({ files: [file], title });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
      throw error;
    }
  }

  download(file: File): void {
    const url = URL.createObjectURL(file);
    const link = this.document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.rel = 'noopener';
    link.hidden = true;
    this.document.body.append(link);
    link.click();
    link.remove();
    // Some browsers read the URL after the click returns.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
