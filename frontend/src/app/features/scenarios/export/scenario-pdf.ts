import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { ExpenseCategory } from '@atlas/domain';
import { DAY_TABLE, MORE_GAP, PAGE, PAGES, SEPARATOR, type ReportDay, type ScenarioReport } from './scenario-report';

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

function bookedBadge(report: ScenarioReport): Node {
  return { text: report.labels.bookedBadge, style: 'badge' };
}

/** Tighter rows for the day and stay tables, so a long trip fits on few pages. */
const COMPACT_LAYOUT = {
  ...ROWS_LAYOUT,
  paddingLeft: (i: number) => (i === 0 ? 0 : DAY_TABLE.gap),
  paddingRight: (i: number, node: TableNode) => (i === (node.table.widths?.length ?? 1) - 1 ? 0 : DAY_TABLE.gap),
  paddingTop: () => 4,
  paddingBottom: () => 4,
};

/** The day's plans on one line, booked ones in the app's green. */
function plansText(report: ScenarioReport, day: ReportDay): Node {
  if (!day.plans.length) return { text: day.number ? report.labels.freeDay : '', style: 'empty' };
  const parts: Node[] = day.plans.flatMap((plan, i) => [
    ...(i ? [{ text: SEPARATOR, color: COLOR.muted }] : []),
    plan.booked ? { text: plan.text, bold: true, color: COLOR.tealDark } : { text: plan.text },
  ]);
  if (day.more) parts.push({ text: `${MORE_GAP}${day.more}`, color: COLOR.muted });
  return { text: parts, style: 'plans' };
}

function daysSection(report: ScenarioReport): Node[] {
  const withPrices = !!report.costs;
  const l = report.labels;
  const c = DAY_TABLE.columns;
  const titles = [l.day, l.date, l.place, l.plans, ...(withPrices ? [l.cost] : [])];
  const head: Node[] = titles.map((text, i) => ({ text: text.toUpperCase(), style: 'columnHead', alignment: withPrices && i === titles.length - 1 ? 'right' : 'left' }));
  const row = (day: ReportDay): Node[] => [
    { text: day.number, style: 'dayNumber' },
    // The undated row has no number or place: its label takes both columns.
    day.number ? { text: day.date, style: 'dayDate' } : { text: day.date, style: 'dayDate', colSpan: 2 },
    day.number ? { text: day.place, style: 'dayPlace' } : {},
    plansText(report, day),
    ...(withPrices ? [{ text: day.cost ?? '', style: 'amount' }] : []),
  ];
  const rows = [...report.days, ...(report.undated ? [report.undated] : [])];
  const widths = [c.number, c.date, c.place, '*', ...(withPrices ? [c.cost] : [])];
  const table = (body: Node[][], headerRows = 1, layout: object = COMPACT_LAYOUT): Node => ({ table: { headerRows, dontBreakRows: true, widths, body }, layout });
  const anyBooked = rows.some((d) => d.plans.some((p) => p.booked));
  if (!anyBooked) return [sectionTitle(l.days), table([head, ...rows.map(row)])];

  // The note goes with the table's last row in one unbreakable block, so it can
  // never open a page on its own: if they don't fit, both move to the next page.
  const note: Node = { text: l.bookedNote, style: 'note' };
  if (rows.length === 1) return [sectionTitle(l.days), { stack: [table([head, row(rows[0])]), note], unbreakable: true }];
  const last = rows[rows.length - 1];
  // The last row's own table draws the rule that separates it from the row before.
  const tailLayout = { ...COMPACT_LAYOUT, hLineWidth: (i: number) => (i === 0 ? 0.6 : 0) };
  return [
    sectionTitle(l.days),
    table([head, ...rows.slice(0, -1).map(row)]),
    { stack: [table([row(last)], 0, tailLayout), note], unbreakable: true },
  ];
}

function staysSection(report: ScenarioReport): Node[] {
  if (!report.stays.length) return [sectionTitle(report.labels.stays), { text: report.labels.noStays, style: 'empty' }];
  const body: Node[][] = report.stays.map((s) => [
    { columns: [dot(CATEGORY_COLOR.stay), { text: s.name, style: 'stayName', width: 'auto' }, s.booked ? { ...bookedBadge(report), width: 'auto', margin: [6, 1.5, 0, 0] } : { text: '', style: 'badge' }] },
    { text: s.place, style: 'dayPlace' },
    { text: s.dates, style: 'cell', noWrap: true },
    { text: s.nights, style: 'dayPlace', alignment: 'right', noWrap: true },
  ]);
  return [sectionTitle(report.labels.stays), { table: { dontBreakRows: true, widths: ['*', 'auto', 'auto', 'auto'], body }, layout: COMPACT_LAYOUT }];
}

function costsSection(report: ScenarioReport): Node[] {
  const costs = report.costs;
  if (!costs) return [];
  const l = report.labels;
  const head: Node[] = [l.category, l.booked, l.notBooked, l.total].map((text, i) => ({ text: text.toUpperCase(), style: 'columnHead', alignment: i ? 'right' : 'left' }));
  const rows: Node[][] = costs.rows.map((r) => [
    { columns: [dot(CATEGORY_COLOR[r.category]), { text: r.label, style: 'cell' }] },
    { text: r.booked, style: 'amount' },
    { text: r.notBooked, style: 'amount' },
    { text: r.total, style: 'amount' },
  ]);
  const total: Node[] = [
    { text: l.total, style: 'totalCell' },
    { text: costs.booked, style: 'totalAmount' },
    { text: costs.notBooked, style: 'totalAmount' },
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
    pageMargins: [DAY_TABLE.margin, 44, DAY_TABLE.margin, 56],
    language, // pdfmake passes it on as the PDF /Lang (not in its typings)
    displayTitle: true,
    info: { title: `${report.title} · ${report.scenario}`, subject: report.labels.days, creator: 'Atlas Studio', producer: 'Atlas Studio' },
    content: [...header(report), ...routeSection(report), ...daysSection(report), ...staysSection(report), ...costsSection(report)] as unknown as Content[],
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
      dayNumber: { fontSize: 8, bold: true, color: COLOR.tealDark },
      dayDate: { fontSize: 8, bold: true, color: COLOR.navy, noWrap: true },
      dayPlace: { fontSize: 8, color: COLOR.muted },
      plans: { fontSize: DAY_TABLE.fontSize },
      stayName: { bold: true, fontSize: 8.5, color: COLOR.ink },
      badge: { fontSize: 7, bold: true, color: COLOR.tealDark, characterSpacing: 0.6 },
      cell: { fontSize: 8.5 },
      columnHead: { fontSize: 7, bold: true, color: COLOR.muted, characterSpacing: 0.6 },
      amount: { fontSize: 8.5, alignment: 'right', noWrap: true },
      totalCell: { bold: true, color: COLOR.navy },
      totalAmount: { bold: true, color: COLOR.navy, alignment: 'right', noWrap: true },
      note: { fontSize: 8, color: COLOR.muted, margin: [0, 6, 0, 0] },
      empty: { fontSize: 8, color: COLOR.muted, italics: true },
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
