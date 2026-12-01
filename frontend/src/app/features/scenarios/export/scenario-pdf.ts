import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { ExpenseCategory } from '@atlas/domain';
import { PAGE, PAGES, type ReportEntry, type ScenarioReport } from './scenario-report';

/**
 * A pdfmake node. Built loosely and checked as a whole: pdfmake accepts more
 * (e.g. a width on a canvas inside columns) than its typings describe.
 */
type Node = Record<string, unknown>;
type TableNode = { table: { body: unknown[][]; widths?: unknown[] } };

/** The app's palette (styles/_tokens.scss), so the PDF looks like Atlas Studio. */
const COLOR = {
  navy: '#17324d',
  teal: '#18a999',
  tealDark: '#0e6159',
  ink: '#19334b',
  muted: '#5f6e7c',
  line: '#e8e8e2',
  pale: '#f1f6f5',
  ivory: '#f7f5f0',
} as const;

const CATEGORY_COLOR: Record<ExpenseCategory, string> = {
  transport: COLOR.navy,
  stay: '#d9be8d',
  activity: COLOR.teal,
  food: '#87bccc',
  other: '#b9b9ae',
};

/** Same files the app loads from Google Fonts, served with the app (public/fonts) so they also work offline and in a native shell. */
const FONT_FILES = {
  'DMSans-Regular.ttf': 'fonts/DMSans-Regular.ttf',
  'DMSans-Bold.ttf': 'fonts/DMSans-Bold.ttf',
  'Manrope-Bold.ttf': 'fonts/Manrope-Bold.ttf',
} as const;

const FONTS = {
  DMSans: { normal: 'DMSans-Regular.ttf', bold: 'DMSans-Bold.ttf', italics: 'DMSans-Regular.ttf', bolditalics: 'DMSans-Bold.ttf' },
  Manrope: { normal: 'Manrope-Bold.ttf', bold: 'Manrope-Bold.ttf', italics: 'Manrope-Bold.ttf', bolditalics: 'Manrope-Bold.ttf' },
};

/** Thin rules between rows, none at the sides: the look of the app's tables. */
const ROWS_LAYOUT = {
  hLineWidth: (i: number, node: TableNode) => (i === 0 || i === node.table.body.length ? 0 : 0.6),
  vLineWidth: () => 0,
  hLineColor: () => COLOR.line,
  paddingLeft: (i: number) => (i === 0 ? 0 : 8),
  paddingRight: (i: number, node: TableNode) => (i === (node.table.widths?.length ?? 1) - 1 ? 0 : 8),
  paddingTop: () => 6,
  paddingBottom: () => 6,
};

function sectionTitle(text: string): Node {
  return {
    stack: [
      { text, style: 'section' },
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 32, y2: 0, lineWidth: 2, lineColor: COLOR.teal }], margin: [0, 4, 0, 10] },
    ],
    margin: [0, 18, 0, 0],
  };
}

function dot(color: string): Node {
  return { canvas: [{ type: 'rect', x: 0, y: 2.5, w: 7, h: 7, r: 2, color }], width: 12 };
}

function bookedBadge(report: ScenarioReport): Node {
  return { text: report.labels.bookedBadge, style: 'badge' };
}

function entryCell(report: ScenarioReport, entry: ReportEntry): Node {
  return {
    stack: [
      { columns: [dot(CATEGORY_COLOR[entry.category]), { text: entry.kind.toUpperCase(), style: 'kind', width: 'auto' }, entry.booked ? { ...bookedBadge(report), width: 'auto', margin: [8, 0, 0, 0] } : { text: '', style: 'kind' }], columnGap: 0 },
      { text: entry.title, style: 'entryTitle' },
      ...entry.details.map((d): Node => ({ text: d, style: 'detail' })),
    ],
  };
}

/**
 * One day as one table: the heading row repeats if the day runs onto the next
 * page and always stays with its first plan, so no page ends with a lone heading.
 */
function dayTable(report: ScenarioReport, heading: Node, entries: ReportEntry[], withPrices: boolean): Node {
  const columns = withPrices ? 3 : 2;
  const filler = Array.from({ length: columns - 1 }, () => ({}));
  const rows: Node[][] = entries.length
    ? entries.map((e) => [{ text: e.time, style: 'time', margin: [10, 0, 0, 0] }, entryCell(report, e), ...(withPrices ? [{ text: e.price ?? '', style: 'amount' }] : [])])
    : [[{ text: report.labels.freeDay, style: 'empty', colSpan: columns, margin: [10, 0, 0, 0] }, ...filler]];
  return {
    table: {
      headerRows: 1,
      keepWithHeaderRows: 1,
      dontBreakRows: true,
      widths: withPrices ? [88, '*', 'auto'] : [88, '*'],
      body: [[{ ...heading, colSpan: columns, margin: [10, 1, 10, 1] }, ...filler], ...rows],
    },
    layout: {
      ...ROWS_LAYOUT,
      hLineWidth: (i: number, node: TableNode) => (i <= 1 || i === node.table.body.length ? 0 : 0.6),
      fillColor: (row: number) => (row === 0 ? COLOR.pale : null),
      paddingTop: (row: number) => (row === 0 ? 7 : 6),
      paddingBottom: (row: number) => (row === 0 ? 7 : 6),
    },
    margin: [0, 0, 0, 12],
  };
}

function header(report: ScenarioReport): Node[] {
  return [
    { text: report.labels.eyebrow, style: 'eyebrow' },
    { text: report.title, style: 'title' },
    { text: report.scenario, style: 'subtitle' },
    {
      table: {
        widths: report.facts.map(() => '*'),
        body: [report.facts.map((f): Node => ({ stack: [{ text: f.label.toUpperCase(), style: 'factLabel' }, { text: f.value, style: 'factValue' }] }))],
      },
      layout: {
        fillColor: () => COLOR.ivory,
        hLineWidth: () => 0,
        vLineWidth: (i: number, node: TableNode) => (i === 0 || i === (node.table.body[0]?.length ?? 0) ? 0 : 0.6),
        vLineColor: () => COLOR.line,
        paddingLeft: () => 12,
        paddingRight: () => 12,
        paddingTop: () => 10,
        paddingBottom: () => 10,
      },
      margin: [0, 14, 0, 0],
    },
  ];
}

function routeSection(report: ScenarioReport): Node[] {
  if (!report.route.length) return [];
  const parts: Node[] = report.route.flatMap((stop, i) => [
    ...(i ? [{ text: '  →  ', color: COLOR.teal, bold: true }] : []),
    { text: stop.name, bold: true, color: COLOR.ink },
    ...(stop.detail ? [{ text: ` (${stop.detail})`, color: COLOR.muted }] : []),
  ]);
  return [sectionTitle(report.labels.route), { text: parts, lineHeight: 1.4 }];
}

function itinerarySection(report: ScenarioReport): Node[] {
  const withPrices = !!report.costs;
  const days: Node[] = report.days.map((day) =>
    dayTable(
      report,
      { columns: [{ text: [{ text: `${day.heading} · `, color: COLOR.tealDark }, { text: day.date }], style: 'dayHeading' }, { text: day.place, style: 'dayPlace', width: 'auto' }] },
      day.entries,
      withPrices,
    ),
  );
  if (report.undated.length) days.push(dayTable(report, { text: report.labels.undated, style: 'dayHeading' }, report.undated, withPrices));
  return [sectionTitle(report.labels.itinerary), ...days];
}

function staysSection(report: ScenarioReport): Node[] {
  if (!report.stays.length) return [sectionTitle(report.labels.stays), { text: report.labels.noStays, style: 'empty' }];
  const withPrices = !!report.costs;
  const head: Node[] = [
    { text: report.labels.stays.toUpperCase(), style: 'columnHead' },
    { text: report.labels.dates.toUpperCase(), style: 'columnHead' },
    ...(withPrices ? [{ text: report.labels.total.toUpperCase(), style: 'columnHead', alignment: 'right' } as Node] : []),
  ];
  const body: Node[][] = report.stays.map((s) => [
    {
      stack: [
        { columns: [dot(CATEGORY_COLOR.stay), { text: s.name, style: 'entryTitle', width: 'auto' }, s.booked ? { ...bookedBadge(report), width: 'auto', margin: [8, 1, 0, 0] } : { text: '', style: 'kind' }] },
        { text: [s.place, s.address].filter(Boolean).join(' · '), style: 'detail' },
        ...(s.times ? [{ text: s.times, style: 'detail' }] : []),
      ],
    },
    { stack: [{ text: s.dates, style: 'cell' }, { text: s.nights, style: 'detail' }] },
    ...(withPrices ? [{ text: s.price ?? '', style: 'amount' } as Node] : []),
  ]);
  return [
    sectionTitle(report.labels.stays),
    { table: { headerRows: 1, widths: withPrices ? ['*', 'auto', 'auto'] : ['*', 'auto'], body: [head, ...body], dontBreakRows: true }, layout: ROWS_LAYOUT },
  ];
}

function costsSection(report: ScenarioReport): Node[] {
  const costs = report.costs;
  if (!costs) return [];
  const l = report.labels;
  const head: Node[] = [l.category, l.booked, l.estimated, l.total].map((text, i) => ({ text: text.toUpperCase(), style: 'columnHead', alignment: i ? 'right' : 'left' }));
  const rows: Node[][] = costs.rows.map((r) => [
    { columns: [dot(CATEGORY_COLOR[r.category]), { text: r.label, style: 'cell' }] },
    { text: r.booked, style: 'amount' },
    { text: r.estimated, style: 'amount' },
    { text: r.total, style: 'amount' },
  ]);
  const total: Node[] = [
    { text: l.total, style: 'totalCell' },
    { text: costs.booked, style: 'totalAmount' },
    { text: costs.estimated, style: 'totalAmount' },
    { text: costs.total, style: 'totalAmount' },
  ];
  const perPerson: Node[] = [{ text: `${l.perPerson} (${costs.travelers})`, style: 'cell', colSpan: 3 }, {}, {}, { text: costs.perPerson, style: 'totalAmount', color: COLOR.tealDark }];
  return [
    { stack: [sectionTitle(l.costs), { table: { headerRows: 1, widths: ['*', 'auto', 'auto', 'auto'], body: [head, ...rows, total, perPerson] }, layout: ROWS_LAYOUT }, { text: costs.note, style: 'note' }], unbreakable: true },
  ];
}

/** pdfmake document for a scenario report: pure data, so it can be tested without rendering. */
export function scenarioDocument(report: ScenarioReport, language?: string): TDocumentDefinitions & { language?: string } {
  return {
    pageSize: 'A4',
    pageMargins: [44, 44, 44, 56],
    language, // pdfmake passes it on as the PDF /Lang (not in its typings)
    displayTitle: true,
    info: { title: `${report.title} · ${report.scenario}`, subject: report.labels.itinerary, creator: 'Atlas Studio', producer: 'Atlas Studio' },
    content: [...header(report), ...routeSection(report), ...itinerarySection(report), ...staysSection(report), ...costsSection(report)] as unknown as Content[],
    footer: (page: number, pages: number): Content => ({
      columns: [
        { text: `${report.title} · ${report.labels.footer}`, style: 'footer' },
        { text: report.labels.page.replace(PAGES, String(pages)).replace(PAGE, String(page)), style: 'footer', alignment: 'right', width: 'auto' },
      ],
      margin: [44, 20, 44, 0],
    }),
    defaultStyle: { font: 'DMSans', fontSize: 9.5, color: COLOR.ink, lineHeight: 1.2 },
    styles: {
      eyebrow: { fontSize: 8, bold: true, color: COLOR.teal, characterSpacing: 1.2 },
      title: { font: 'Manrope', fontSize: 24, color: COLOR.navy, margin: [0, 4, 0, 2] },
      subtitle: { fontSize: 11, color: COLOR.muted },
      factLabel: { fontSize: 7, bold: true, color: COLOR.muted, characterSpacing: 0.6 },
      factValue: { fontSize: 10.5, bold: true, color: COLOR.navy, margin: [0, 2, 0, 0] },
      section: { font: 'Manrope', fontSize: 14, color: COLOR.navy },
      dayHeading: { bold: true, fontSize: 10.5, color: COLOR.navy },
      dayPlace: { fontSize: 9, color: COLOR.muted, alignment: 'right' },
      time: { fontSize: 9, bold: true, color: COLOR.navy },
      kind: { fontSize: 7, bold: true, color: COLOR.muted, characterSpacing: 0.6 },
      badge: { fontSize: 7, bold: true, color: COLOR.tealDark, characterSpacing: 0.6 },
      entryTitle: { bold: true, fontSize: 10, color: COLOR.ink, margin: [0, 1, 0, 0] },
      detail: { fontSize: 8.5, color: COLOR.muted },
      cell: { fontSize: 9.5 },
      columnHead: { fontSize: 7, bold: true, color: COLOR.muted, characterSpacing: 0.6 },
      amount: { fontSize: 9.5, alignment: 'right', noWrap: true },
      totalCell: { bold: true, color: COLOR.navy },
      totalAmount: { bold: true, color: COLOR.navy, alignment: 'right', noWrap: true },
      note: { fontSize: 8, color: COLOR.muted, margin: [0, 6, 0, 0] },
      empty: { fontSize: 9, color: COLOR.muted, italics: true },
      footer: { fontSize: 7.5, color: COLOR.muted },
    },
  };
}

type PdfMake = typeof import('pdfmake/build/pdfmake');

let pdfMake: Promise<PdfMake> | null = null;

/** pdfmake and the fonts are only downloaded the first time a PDF is made. */
function loadPdfMake(): Promise<PdfMake> {
  pdfMake ??= (async () => {
    const [module, files] = await Promise.all([import('pdfmake/build/pdfmake'), loadFonts()]);
    const instance = ((module as unknown as { default?: PdfMake }).default ?? module) as PdfMake;
    instance.addVirtualFileSystem(files);
    instance.setFonts(FONTS);
    return instance;
  })().catch((error: unknown) => {
    pdfMake = null; // let the next attempt retry (e.g. after a network error)
    throw error;
  });
  return pdfMake;
}

async function loadFonts(): Promise<Record<string, string>> {
  const entries = await Promise.all(
    Object.entries(FONT_FILES).map(async ([name, path]) => {
      const response = await fetch(new URL(path, document.baseURI));
      if (!response.ok) throw new Error(`Font ${path}: HTTP ${response.status}`);
      return [name, toBase64(await response.arrayBuffer())] as const;
    }),
  );
  return Object.fromEntries(entries);
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Renders the report as a PDF file, entirely in the browser. */
export async function renderScenarioPdf(report: ScenarioReport, language?: string): Promise<Blob> {
  const instance = await loadPdfMake();
  return instance.createPdf(scenarioDocument(report, language)).getBlob();
}
