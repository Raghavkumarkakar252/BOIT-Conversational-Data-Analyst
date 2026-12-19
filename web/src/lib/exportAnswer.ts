import { formatLabel, type Answer } from '@analyst/shared';

export const answerText = (answer: Answer) => [answer.headline, answer.finding, ...answer.notes].filter(Boolean).join('\n');

/** Quotes every field and neutralises values a spreadsheet could run as a formula. */
const csvField = (value: string | number) => {
  const text = String(value);
  const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

export function answerCsv(answer: Answer): string {
  const rows = answer.rows.map((row) => {
    const labels = [formatLabel(row.label), row.series].slice(0, answer.columns.length - 1);
    return [...labels, Math.round(row.value * 100) / 100].map((field) => csvField(field ?? '')).join(',');
  });
  return [answer.columns.map(csvField).join(','), ...rows].join('\r\n');
}

export interface ChartImage {
  svg: SVGSVGElement;
  title: string;
  legend: { name: string; color: string }[];
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const INK = '#1b2733';

/** Wraps the chart with its title and legend, so the image makes sense on its own. */
function composeSvg({ svg, title, legend }: ChartImage): { markup: string; width: number; height: number } {
  const { width, height: chartHeight } = svg.getBoundingClientRect();
  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = '13px sans-serif';

  const root = document.createElementNS(SVG_NS, 'svg');
  const add = (tag: string, attributes: Record<string, string | number>, text?: string) => {
    const element = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    if (text !== undefined) element.textContent = text;
    root.append(element);
  };
  let x = 16;
  let y = 52;
  const entries = legend.map(({ name, color }) => {
    const entryWidth = measure.measureText(name).width + 38;
    if (x + entryWidth > width && x > 16) {
      x = 16;
      y += 20;
    }
    const entry = { name, color, x, y };
    x += entryWidth;
    return entry;
  });
  const top = legend.length ? y + 16 : 44;
  const height = top + chartHeight + 8;

  add('rect', { width, height, fill: '#ffffff' });
  add('text', { x: 16, y: 28, fill: INK, 'font-size': 16, 'font-weight': 600 }, title);
  for (const entry of entries) {
    add('rect', { x: entry.x, y: entry.y - 10, width: 12, height: 12, rx: 3, fill: entry.color });
    add('text', { x: entry.x + 18, y: entry.y, fill: INK, 'font-size': 13 }, entry.name);
  }
  const chart = svg.cloneNode(true) as SVGSVGElement;
  for (const [name, value] of Object.entries({ x: 0, y: top, width, height: chartHeight })) chart.setAttribute(name, String(value));
  chart.removeAttribute('style');
  root.append(chart);
  for (const [name, value] of Object.entries({ xmlns: SVG_NS, width, height, viewBox: `0 0 ${width} ${height}`, 'font-family': 'system-ui, sans-serif' })) root.setAttribute(name, String(value));
  return { markup: new XMLSerializer().serializeToString(root), width, height };
}

function chartPng(chart: ChartImage): Promise<Blob> {
  const { markup, width, height } = composeSvg(chart);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onerror = () => reject(new Error('The chart could not be drawn as an image.'));
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width * 2;
      canvas.height = height * 2;
      const context = canvas.getContext('2d')!;
      context.scale(2, 2);
      context.drawImage(image, 0, 0, width, height);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The chart could not be saved.'))), 'image/png');
    };
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  });
}

function download(content: Blob, filename: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(content);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1_000);
}

const fileName = (title: string, extension: string) => `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.${extension}`;

/** Copies the chart, or downloads it when the browser does not allow images on the clipboard. */
export async function copyChart(chart: ChartImage): Promise<string> {
  const png = chartPng(chart);
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    return 'Chart copied as an image';
  } catch {
    download(await png, fileName(chart.title, 'png'));
    return 'Chart downloaded as an image';
  }
}
export const downloadPng = async (chart: ChartImage) => download(await chartPng(chart), fileName(chart.title, 'png'));
export const downloadSvg = (chart: ChartImage) => download(new Blob([composeSvg(chart).markup], { type: 'image/svg+xml' }), fileName(chart.title, 'svg'));
/** The byte-order mark makes Excel read the rupee sign and other symbols correctly. */
export const downloadCsv = (answer: Answer, title: string) => download(new Blob(['\uFEFF', answerCsv(answer)], { type: 'text/csv;charset=utf-8' }), fileName(title, 'csv'));
