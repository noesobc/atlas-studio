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
import { MapProvider, TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL } from './map-provider';

export interface MapMarker extends GeoPoint {
  id: string;
  label: string;
  sublabel?: string;
  kind: 'stop' | 'poi' | 'stay';
  /** Number drawn inside stop pins. */
  order?: number;
  /** What a plan or stay pin shows: the plan's type (a plane for a flight…); a star or a bed by default. */
  icon?: PinIcon;
  active?: boolean;
  muted?: boolean;
}

/**
 * Drawings for pins, the same as `app-icon`'s (Leaflet draws pins as plain
 * HTML, outside Angular, so they can't use the component).
 */
const PIN_ICONS = {
  plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
  train: '<rect x="5" y="3" width="14" height="13" rx="3"/><path d="M5 10h14M9 20l-2 2M15 20l2 2M8 16l-1 4h10l-1-4"/>',
  bus: '<rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M8 18v3M16 18v3"/>',
  car: '<path d="M5 17H3v-5l2-5h14l2 5v5h-2"/><path d="M3 12h18"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/>',
  ferry: '<path d="M2 20c2 1 4 1 6 0s4-1 6 0 4 1 6 0"/><path d="M4 17 3 12h18l-2 5"/><path d="M6 12V8h12v4M12 8V4"/>',
  transit: '<path d="M3 4l18 3"/><path d="M12 5.5V9"/><rect x="6" y="9" width="12" height="10" rx="2"/><path d="M6 14h12"/>',
  route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h8.5a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7H16"/>',
  food: '<path d="M4 3v8a3 3 0 0 0 6 0V3M7 3v18M17 21V3c-2 0-4 2-4 6v5h4"/>',
  activity: '<circle cx="12" cy="12" r="9"/><path d="m12 7 1.7 3.3L17 12l-3.3 1.7L12 17l-1.7-3.3L7 12l3.3-1.7Z"/>',
  receipt: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2Z"/><path d="M9 8h6M9 12h6"/>',
  hotel: '<path d="M3 20V7M21 20V10a3 3 0 0 0-3-3H9v13M3 15h18"/><path d="M6 7V4h3v3"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z"/>',
} as const;

export type PinIcon = keyof typeof PIN_ICONS;

const pinSvg = (icon: PinIcon) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PIN_ICONS[icon]}</svg>`;

/** The whole world, as far north and south as the map's tiles go. */
const WORLD: [[number, number], [number, number]] = [
  [-85.0511, -180],
  [85.0511, 180],
];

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
 * Leaflet map with Stadia Maps tiles (see map-provider.ts). Leaflet is
 * imported lazily after the first browser render so it never runs on the
 * server. If the tiles can't be used (quota spent, domain not authorized,
 * service out of reach), the map hides them and says why; pins and routes
 * still show.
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
    @if (problem(); as problem) {
      <div class="trip-map-notice" role="status">
        @if (preview()) {
          {{ 'shared.map.problemShort' | transloco }}
        } @else {
          <strong>{{ 'shared.map.problem.' + problem + '.title' | transloco }}</strong>
          <span>{{ 'shared.map.problem.' + problem + '.message' | transloco }}</span>
        }
      </div>
    } @else if (preview()) {
      <!-- The three credits Stadia requires, as one short line in the corner (no links: the preview is inside a link). -->
      <span class="preview-attribution" aria-hidden="true">© Stadia Maps, OpenMapTiles, OpenStreetMap</span>
    }
    @if (!ready() && !preview()) {
      <div class="trip-map-loading">{{ 'shared.map.loading' | transloco }}</div>
    }
  `,
  host: { class: 'trip-map', '[class.preview]': 'preview()', '[class.tiles-off]': '!!problem()' },
})
export class TripMapComponent {
  private readonly provider = inject(MapProvider);
  /** Set when the map service can't be used: the tiles are hidden and a notice says why. */
  protected readonly problem = this.provider.problem;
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
  /**
   * Closest zoom of a preview. Small previews (trip cards) stay further out,
   * where the style shows only the main places: fewer labels on a tiny picture.
   */
  readonly previewMaxZoom = input(8);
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
  private tiles?: Leaflet.TileLayer;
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
        // Never past the world's edges: no grey bands above, below or beside it.
        maxBounds: WORLD,
        maxBoundsViscosity: 1,
        worldCopyJump: false,
      }).setView([41.9, 12.5], 5);
      this.fitWorld();
      // Stadia authenticates web pages by their domain, read from the Referer: tiles send the app's
      // origin (never its paths), whatever the page's own policy. The attribution is required.
      // The layer joins the map after the first framing (see draw), so no request is spent on the
      // starting view's tiles.
      this.tiles = L.tileLayer(TILE_URL, {
        maxZoom: TILE_MAX_ZOOM,
        noWrap: true,
        bounds: WORLD,
        referrerPolicy: 'strict-origin-when-cross-origin',
        attribution: TILE_ATTRIBUTION,
      });
      this.tiles.on('tileerror', (e: Leaflet.TileErrorEvent) => void this.provider.tileFailed((e.tile as HTMLImageElement).src));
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

      // When the box settles or changes size, the world limit follows it. A preview is framed again
      // (cards can lay out after the map starts), and so is a map framed while it had no size yet
      // (a tab opening, a panel laid out late), instead of staying on the first view.
      const observer = new ResizeObserver(() => {
        if (!this.map) return;
        this.map.invalidateSize();
        this.fitWorld();
        if (this.preview() || this.framePending) this.frame(L, this.lastFit);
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

  /**
   * The lowest zoom is the one where the world (256 px × 2^zoom) still covers
   * the whole map, so zooming out never shows grey beyond it.
   */
  private fitWorld(): void {
    if (!this.map) return;
    const size = this.map.getSize();
    if (!size.x || !size.y) return;
    this.map.setMinZoom(Math.max(0, Math.ceil(Math.log2(Math.max(size.x, size.y) / 256))));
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
      const inner = m.kind === 'stop' ? `${m.order ?? ''}` : pinSvg(m.icon ?? (m.kind === 'stay' ? 'hotel' : 'star'));
      // The dot is centred on the place itself and the label sits beside it (see .atlas-pin),
      // whatever the dot's size at this zoom or the label's height.
      const html = `<div class="atlas-pin ${m.kind}${m.active ? ' active' : ''}${m.muted ? ' muted' : ''}"><span class="pin-dot ${m.kind}">${inner}</span><label>${escape(m.label)}${
        m.sublabel ? `<small>${escape(m.sublabel)}</small>` : ''
      }</label></div>`;
      const marker = L.marker([m.lat, m.lng], {
        icon: L.divIcon({ html, className: 'atlas-pin-wrap', iconSize: [0, 0], iconAnchor: [0, 0] }),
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
    // Tiles only once the map shows its places: loading the starting view first would spend
    // requests (Stadia counts them) on tiles nobody sees.
    if (this.tiles && !this.map!.hasLayer(this.tiles)) this.tiles.addTo(this.map!);
  }

  private lastFit: GeoPoint[] = [];
  /** The last framing waited for the map to have a size. */
  private framePending = false;

  private frame(L: LeafletLib, framed: GeoPoint[]): void {
    this.lastFit = framed;
    if (!this.map || !framed.length) return;
    const size = this.map.getSize();
    this.framePending = !size.x || !size.y;
    if (this.framePending) return;
    this.fitWorld();
    const preview = this.preview();
    // Labels sit to the right of their pins, so the right side keeps room for them.
    const [top, right, bottom, left] = (this.framePadding() ?? (preview ? [0.2, 0.12, 0.2, 0.12] : null))?.map((f, i) => Math.round(f * (i % 2 ? size.x : size.y))) ?? [
      56,
      Math.max(56, Math.min(150, Math.round(size.x * 0.4))),
      56,
      48,
    ];
    const points = framed.map((p) => [p.lat, p.lng] as [number, number]);
    const bounds = L.latLngBounds(points);
    // The first framing jumps straight there (no tiles yet, none loaded along the way).
    const first = !this.tiles || !this.map.hasLayer(this.tiles);
    const animate = !this.reducedMotion() && !preview && !first;
    const options = { paddingTopLeft: L.point(left, top), paddingBottomRight: L.point(right, bottom), maxZoom: preview ? this.previewMaxZoom() : points.length === 1 ? 12 : 13, animate };
    if (points.length === 1 && !preview) this.map.setView(points[0], 12, { animate });
    else this.map.fitBounds(bounds.pad(points.length === 1 ? 0.5 : 0), options);
  }
}
