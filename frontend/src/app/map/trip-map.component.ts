import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type * as Leaflet from 'leaflet';
import { GeoPoint } from '@atlas/domain';

export interface MapMarker extends GeoPoint {
  id: string;
  label: string;
  sublabel?: string;
  kind: 'stop' | 'poi' | 'stay';
  /** Number drawn inside stop pins. */
  order?: number;
  active?: boolean;
  muted?: boolean;
}

type LeafletLib = typeof Leaflet;

/** A gentle curve between two points, so long journeys read as travel rather than a road. */
function arc(a: GeoPoint, b: GeoPoint): [number, number][] {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  const bend = 0.18;
  const cx = (a.lng + b.lng) / 2 - dy * bend;
  const cy = (a.lat + b.lat) / 2 + dx * bend;
  return Array.from({ length: 33 }, (_, i) => {
    const t = i / 32;
    const u = 1 - t;
    return [u * u * a.lat + 2 * u * t * cy + t * t * b.lat, u * u * a.lng + 2 * u * t * cx + t * t * b.lng];
  });
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Leaflet + OpenStreetMap map. Leaflet is imported lazily after the first
 * browser render so it never runs on the server.
 */
@Component({
  selector: 'app-trip-map',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './trip-map.component.scss',
  template: `
    <div class="trip-map-canvas" #canvas [attr.role]="preview() ? null : 'application'" [attr.aria-label]="preview() ? null : ariaLabel() || ('shared.map.label' | transloco)" [attr.aria-hidden]="preview() || null"></div>
    <ng-content />
    @if (preview()) {
      <span class="preview-attribution" aria-hidden="true">© OpenStreetMap</span>
    }
    @if (!ready() && !preview()) {
      <div class="trip-map-loading">{{ 'shared.map.loading' | transloco }}</div>
    }
  `,
  host: { class: 'trip-map', '[class.preview]': 'preview()' },
})
export class TripMapComponent {
  readonly markers = input<MapMarker[]>([]);
  readonly route = input<GeoPoint[]>([]);
  /** Accessible name; defaults to "Trip map". */
  readonly ariaLabel = input('');
  /** When set, the map pans to this point without refitting. */
  readonly focus = input<GeoPoint | null>(null);
  /** Points to frame; defaults to every marker and the route. */
  readonly fit = input<GeoPoint[] | null>(null);
  /** Journeys drawn as solid arcs (e.g. a flight from its origin). */
  readonly links = input<[GeoPoint, GeoPoint][]>([]);
  /** Non-interactive preview (cards, hero): no controls, no panning, no labels. */
  readonly preview = input(false);
  /** Space kept free around the framed points, as fractions of the map size: [top, right, bottom, left]. */
  readonly framePadding = input<[number, number, number, number] | null>(null);
  readonly markerClick = output<string>();

  private readonly canvas = viewChild.required<ElementRef<HTMLDivElement>>('canvas');
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly lib = signal<LeafletLib | null>(null);
  protected readonly ready = signal(false);

  private map?: Leaflet.Map;
  private layer?: Leaflet.LayerGroup;
  private lastFitKey = '';

  constructor() {
    afterNextRender(async () => {
      const mod = await import('leaflet');
      const L = ((mod as { default?: LeafletLib }).default ?? mod) as LeafletLib;
      if (!this.canvas().nativeElement.isConnected) return;
      const preview = this.preview();
      this.map = L.map(this.canvas().nativeElement, {
        zoomControl: false,
        attributionControl: !preview,
        scrollWheelZoom: !preview,
        dragging: !preview,
        doubleClickZoom: !preview,
        boxZoom: !preview,
        keyboard: !preview,
        touchZoom: !preview,
        zoomAnimation: !this.reducedMotion(),
        fadeAnimation: !this.reducedMotion(),
        markerZoomAnimation: !this.reducedMotion(),
      }).setView([41.9, 12.5], 5);
      // OpenStreetMap's tile usage policy (operations.osmfoundation.org/policies/tiles): one host (the
      // a/b/c subdomains are deprecated), a Referer identifying the app (sent as its origin only, whatever
      // the page's own policy), visible attribution, and no prefetching beyond what Leaflet shows.
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        referrerPolicy: 'strict-origin-when-cross-origin',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(this.map);
      if (!preview) L.control.zoom({ position: 'topright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(this.map);
      this.layer = L.layerGroup().addTo(this.map);

      // Label density follows the zoom level (see .trip-map[data-zoom] in the stylesheet).
      const host = this.host.nativeElement;
      const updateZoomBand = () => {
        const z = this.map!.getZoom();
        host.dataset['zoom'] = z >= 11 ? 'near' : z >= 9 ? 'mid' : 'far';
      };
      this.map.on('zoomend', updateZoomBand);
      updateZoomBand();

      // A preview is framed again when its box settles (cards can lay out after the map starts).
      const observer = new ResizeObserver(() => {
        this.map?.invalidateSize();
        if (this.preview()) this.frame(L, this.lastFit);
      });
      observer.observe(this.canvas().nativeElement);
      this.destroyRef.onDestroy(() => {
        observer.disconnect();
        this.map?.remove();
      });

      this.lib.set(L);
      this.ready.set(true);
    });

    effect(() => {
      const L = this.lib();
      const markers = this.markers();
      const route = this.route();
      const fit = this.fit();
      const links = this.links();
      if (!L || !this.map || !this.layer) return;
      untracked(() => this.draw(L, markers, route, fit, links));
    });

    effect(() => {
      const focus = this.focus();
      if (!this.lib() || !this.map || !focus) return;
      const zoom = Math.max(this.map.getZoom(), 11);
      if (this.reducedMotion()) this.map.setView([focus.lat, focus.lng], zoom, { animate: false });
      else this.map.flyTo([focus.lat, focus.lng], zoom, { duration: 0.6 });
    });
  }

  private reducedMotion(): boolean {
    return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private draw(L: LeafletLib, markers: MapMarker[], route: GeoPoint[], fit: GeoPoint[] | null, links: [GeoPoint, GeoPoint][]): void {
    const layer = this.layer!;
    layer.clearLayers();

    if (route.length > 1) {
      L.polyline(
        route.map((p) => [p.lat, p.lng] as [number, number]),
        { color: '#18A999', weight: 3.5, dashArray: '7 8', opacity: 0.95 },
      ).addTo(layer);
    }

    for (const [from, to] of links) {
      L.polyline(arc(from, to), { color: '#17324D', weight: 2.5, opacity: 0.75, dashArray: '2 7', lineCap: 'round', interactive: false }).addTo(layer);
    }

    for (const m of markers) {
      const inner =
        m.kind === 'poi'
          ? `<span class="pin-dot poi">★</span>`
          : m.kind === 'stay'
            ? `<span class="pin-dot stay">⌂</span>`
            : `<span class="pin-dot">${m.order ?? ''}</span>`;
      const html = `<div class="atlas-pin ${m.kind}${m.active ? ' active' : ''}${m.muted ? ' muted' : ''}">${inner}<label>${escape(m.label)}${
        m.sublabel ? `<small>${escape(m.sublabel)}</small>` : ''
      }</label></div>`;
      const marker = L.marker([m.lat, m.lng], {
        icon: L.divIcon({ html, className: 'atlas-pin-wrap', iconSize: [0, 0], iconAnchor: [13, 13] }),
        keyboard: !this.preview(),
        interactive: !this.preview(),
        title: this.preview() ? '' : m.label,
        zIndexOffset: m.active ? 1000 : m.kind === 'stop' ? 100 : 0,
      });
      if (!this.preview()) marker.on('click', () => this.markerClick.emit(m.id));
      marker.addTo(layer);
    }

    const framed = fit?.length ? fit : [...markers, ...route];
    const key = framed.map((p) => `${p.lat},${p.lng}`).sort().join('|');
    if (key && key !== this.lastFitKey) {
      this.lastFitKey = key;
      this.frame(L, framed);
    }
  }

  private lastFit: GeoPoint[] = [];

  private frame(L: LeafletLib, framed: GeoPoint[]): void {
    this.lastFit = framed;
    if (!this.map || !framed.length) return;
    const size = this.map.getSize();
    if (!size.x || !size.y) return;
    const preview = this.preview();
    const [top, right, bottom, left] = (this.framePadding() ?? (preview ? [0.2, 0.12, 0.2, 0.12] : null))?.map((f, i) => Math.round(f * (i % 2 ? size.x : size.y))) ?? [56, 56, 56, 56];
    const points = framed.map((p) => [p.lat, p.lng] as [number, number]);
    const bounds = L.latLngBounds(points);
    const options = { paddingTopLeft: L.point(left, top), paddingBottomRight: L.point(right, bottom), maxZoom: preview ? 8 : points.length === 1 ? 12 : 13, animate: !this.reducedMotion() && !preview };
    if (points.length === 1 && !preview) this.map.setView(points[0], 12);
    else this.map.fitBounds(bounds.pad(points.length === 1 ? 0.5 : 0), options);
  }
}
