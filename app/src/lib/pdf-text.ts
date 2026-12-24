// Text of a PDF file with its position, read in the browser. The library is large:
// it is only loaded when someone picks a PDF.
import type { PdfText } from './cm-statement';
import { StatementError } from './ofx';

const MAX_PAGES = 100;

export async function readPdf(bytes: ArrayBuffer): Promise<PdfText[][]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString();

  const task = pdfjs.getDocument({ data: new Uint8Array(bytes) });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new StatementError(`Ce PDF est trop long (${MAX_PAGES} pages maximum).`);
    const pages: PdfText[][] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent();
      pages.push(items.flatMap((i) =>
        // Text printed sideways in the margin is left out
        'str' in i && i.transform[1] === 0 ? [{ text: i.str, x: i.transform[4], y: i.transform[5], width: i.width }] : []));
    }
    return pages;
  } catch (e) {
    if (e instanceof Error && e.name === 'PasswordException') throw new StatementError('Ce PDF est protégé par un mot de passe.');
    throw e;
  } finally {
    task.destroy();
  }
}
