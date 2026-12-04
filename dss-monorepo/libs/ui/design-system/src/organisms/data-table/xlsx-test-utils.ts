import { strFromU8, unzipSync } from 'fflate';

export interface XlsxCellRead {
  type: 'text' | 'number';
  value: string | number;
  /** Number format code, when the cell has one. */
  format?: string;
}

function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function readBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

/** Opens a generated workbook and returns the first sheet as rows of typed cells. */
export async function readXlsx(blob: Blob): Promise<XlsxCellRead[][]> {
  const files = unzipSync(await readBytes(blob));
  const text = (name: string) => (files[name] ? strFromU8(files[name]) : '');
  const shared = [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    unescapeXml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')),
  );
  const styles = text('xl/styles.xml');
  const formats = new Map(
    [...styles.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g)].map((m) => [
      m[1],
      unescapeXml(m[2]),
    ]),
  );
  const xfs = [...(styles.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] ?? '').matchAll(/<xf\b([^>]*)>/g)].map(
    (m) => formats.get(m[1].match(/numFmtId="(\d+)"/)?.[1] ?? ''),
  );
  return [...text('xl/worksheets/sheet1.xml').matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
    [...row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)].map((cell) => {
      const attrs = cell[1];
      const raw = cell[2].match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '';
      const format = xfs[Number(attrs.match(/\bs="(\d+)"/)?.[1] ?? 0)];
      const isText = /\bt="(s|str|inlineStr)"/.test(attrs);
      if (!isText) return { type: 'number', value: Number(raw), format };
      const type = attrs.match(/\bt="(\w+)"/)?.[1];
      return { type: 'text', value: type === 's' ? shared[Number(raw)] : unescapeXml(raw) };
    }),
  );
}
