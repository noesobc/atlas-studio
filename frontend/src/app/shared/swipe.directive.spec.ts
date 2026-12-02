import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SwipeDirective } from './swipe.directive';

@Component({
  imports: [SwipeDirective],
  // A stand-in for the real day strip: only its tag matters here.
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <div class="area" appSwipe (swipeLeft)="log.push('left')" (swipeRight)="log.push('right')">
      <app-day-strip><button class="strip-day">1</button></app-day-strip>
      <p class="text">Plans</p>
    </div>
  `,
})
class Host {
  log: string[] = [];
}

/** A touch event with the given point (jsdom has no Touch constructor). */
function touch(type: string, target: Element, x: number, y: number, time: number): Event {
  const event = new Event(type, { bubbles: true });
  const point = [{ clientX: x, clientY: y }];
  Object.defineProperties(event, {
    touches: { value: type === 'touchend' ? [] : point },
    changedTouches: { value: point },
    timeStamp: { value: time },
  });
  target.dispatchEvent(event);
  return event;
}

function drag(target: Element, dx: number, dy: number, duration = 200): void {
  touch('touchstart', target, 200, 300, 1000);
  touch('touchend', target, 200 + dx, 300 + dy, 1000 + duration);
}

describe('SwipeDirective', () => {
  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return { host: fixture.componentInstance, text: el.querySelector('.text')!, strip: el.querySelector('.strip-day')! };
  }

  it('turns a sideways swipe into next (left) or previous (right)', () => {
    const { host, text } = setup();
    drag(text, -120, 10);
    drag(text, 140, -20);
    expect(host.log).toEqual(['left', 'right']);
  });

  it('ignores short moves, mostly vertical drags and slow touches', () => {
    const { host, text } = setup();
    drag(text, -30, 0);
    drag(text, -90, -200);
    drag(text, -60, -60);
    drag(text, -150, 0, 1500);
    expect(host.log).toEqual([]);
  });

  it('leaves the day strip alone: it scrolls sideways by itself', () => {
    const { host, strip } = setup();
    drag(strip, -200, 0);
    expect(host.log).toEqual([]);
  });

  it('never blocks scrolling: its touch listeners are passive', () => {
    const { text } = setup();
    expect(touch('touchstart', text, 0, 0, 0).defaultPrevented).toBe(false);
    expect(touch('touchend', text, 0, 0, 1).defaultPrevented).toBe(false);
  });
});
