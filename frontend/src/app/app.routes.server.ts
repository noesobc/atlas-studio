import { RenderMode, ServerRoute } from '@angular/ssr';

// All data lives in the browser's IndexedDB and the map needs the DOM, so
// every route is rendered on the client.
export const serverRoutes: ServerRoute[] = [
  {
    path: '**',
    renderMode: RenderMode.Client,
  },
];
