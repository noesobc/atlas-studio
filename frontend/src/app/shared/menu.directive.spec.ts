import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ClickOutsideDirective } from './click-outside.directive';
import { MenuDirective } from './menu.directive';

/** Two ⋯ menus like the app's, a row that stops its clicks (like Route & logistics), and a panel that scrolls. */
@Component({
  imports: [ClickOutsideDirective, MenuDirective],
  template: `
    <div class="panel" style="height: 100px; overflow: auto">
      <div class="row" (click)="$event.stopPropagation(); rowClicks.set(rowClicks() + 1)">A row</div>
      @for (id of ['a', 'b']; track id) {
        <div class="wrapper" (appClickOutside)="open() === id && open.set(null)">
          <button type="button" [class]="'more-' + id" aria-haspopup="menu" [attr.aria-expanded]="open() === id" (click)="$event.stopPropagation(); open.set(open() === id ? null : id)">⋯</button>
          @if (open() === id) {
            <div class="menu" [attr.data-menu]="id" appMenu (click)="open.set(null)">
              <button type="button" class="edit" (click)="edits.set(edits() + 1)">Edit</button>
              <button type="button" class="delete">Delete</button>
            </div>
          }
        </div>
      }
      <div style="height: 400px"></div>
    </div>
  `,
})
class Host {
  readonly open = signal<string | null>(null);
  readonly rowClicks = signal(0);
  readonly edits = signal(0);
}

describe('⋯ menus', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  let el: HTMLElement;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [Host] });
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    el = fixture.nativeElement;
    document.body.appendChild(el);
    fixture.detectChanges();
  });
  afterEach(() => {
    fixture.destroy();
    el.remove();
  });

  const openMenu = async (id: string) => {
    const trigger = el.querySelector<HTMLButtonElement>(`.more-${id}`)!;
    trigger.focus();
    press(trigger);
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return document.querySelector<HTMLElement>(`[data-menu="${id}"]`)!;
  };
  /** What a click or a tap starts with (the menu listens to it in the capture phase). */
  const press = (target: Element) => target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  const release = (target: Element) => target.dispatchEvent(new Event('pointerup', { bubbles: true }));
  /** A full click or tap: press, release, click. */
  const tap = (target: HTMLElement) => {
    press(target);
    release(target);
    target.click();
    fixture.detectChanges();
  };

  it('floats in an overlay with its first item focused', async () => {
    const menu = await openMenu('a');
    expect(menu.closest('.menu-pane')).not.toBeNull();
    expect(document.activeElement).toBe(menu.querySelector('.edit'));
  });

  it('closes on a click on a row that stops its clicks, without opening that row', async () => {
    await openMenu('a');
    tap(el.querySelector<HTMLElement>('.row')!);
    expect(host.open()).toBeNull();
    expect(host.rowClicks()).toBe(0);
    // The next click is an ordinary one again.
    tap(el.querySelector<HTMLElement>('.row')!);
    expect(host.rowClicks()).toBe(1);
  });

  it('closes on a click on an empty part of the panel or of the page', async () => {
    await openMenu('a');
    tap(el.querySelector<HTMLElement>('.panel')!);
    expect(host.open()).toBeNull();
    await openMenu('a');
    tap(document.body);
    expect(host.open()).toBeNull();
  });

  it('opens another ⋯ menu with the same click that closes this one', async () => {
    await openMenu('a');
    tap(el.querySelector<HTMLElement>('.more-b')!);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.open()).toBe('b');
    expect(document.querySelector('[data-menu="a"]')).toBeNull();
    expect(document.querySelector('[data-menu="b"]')).not.toBeNull();
  });

  it('toggles from its own button, and acts on a click on one of its items', async () => {
    const menu = await openMenu('a');
    tap(menu.querySelector<HTMLElement>('.edit')!);
    expect(host.edits()).toBe(1);
    expect(host.open()).toBeNull();
    await openMenu('a');
    tap(el.querySelector<HTMLElement>('.more-a')!);
    expect(host.open()).toBeNull();
  });

  it('closes when the panel or the page scrolls, or the tab is hidden', async () => {
    await openMenu('a');
    el.querySelector('.panel')!.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(host.open()).toBeNull();

    await openMenu('a');
    document.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(host.open()).toBeNull();

    await openMenu('a');
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockRestore();
    fixture.detectChanges();
    expect(host.open()).toBeNull();
  });

  it('closes with Escape and gives the focus back to its button', async () => {
    await openMenu('a');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(host.open()).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('.more-a'));
  });

  it('stops listening to the page once closed', async () => {
    const removed = vi.spyOn(document, 'removeEventListener');
    await openMenu('a');
    tap(document.body);
    expect(host.open()).toBeNull();
    const types = removed.mock.calls.filter(([, , capture]) => capture === true).map(([type]) => type);
    for (const type of ['pointerdown', 'scroll', 'visibilitychange']) expect(types).toContain(type);
    removed.mockRestore();
  });
});
