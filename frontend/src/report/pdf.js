// A small PDF writer: text, lines and boxes on A4 pages, with the fonts that
// every PDF reader has. Enough for a report, so no package is needed.

const [WIDTH, HEIGHT] = [595, 842]; // A4 in points
export const MARGIN = 48;
export const CONTENT_WIDTH = WIDTH - 2 * MARGIN;
const LETTER_WIDTH = 0.52; // of the font size, on average in Helvetica; a little generous, so text never runs out

/** These fonts know only Latin letters. */
const plain = (text) => String(text).replaceAll('–', '-').replaceAll('’', "'").replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
const escape = (text) => plain(text).replace(/[\\()]/g, '\\$&');
const number = (value) => String(Math.round(value * 100) / 100);

export function wrap(text, width, size) {
  const most = Math.max(1, Math.floor(width / (size * LETTER_WIDTH)));
  const lines = [''];
  for (const word of plain(text).split(' ')) {
    const longer = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (longer.length <= most || !lines.at(-1)) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

export function createPdf(title) {
  const pages = [];
  let y; // from the top of the page
  const page = () => pages.at(-1);
  function newPage() {
    pages.push([]);
    y = MARGIN;
  }
  newPage();

  const pdf = {
    /** Starts a new page if less than this is left. */
    keep(height) { if (y + height > HEIGHT - MARGIN) newPage(); },
    space(height) { y += height; },
    text(text, { size = 10, bold = false, grey = 0 } = {}) {
      for (const line of wrap(text, CONTENT_WIDTH, size)) {
        pdf.keep(size * 1.4);
        y += size * 1.4;
        pdf.textAt(line, 0, 0, { size, bold, grey });
      }
    },
    /** x from the left margin, down from the current line. */
    textAt(text, x, down, { size = 10, bold = false, grey = 0 } = {}) {
      page().push(`BT ${grey} g /F${bold ? 2 : 1} ${size} Tf ${number(MARGIN + x)} ${number(HEIGHT - y - down)} Td (${escape(text)}) Tj ET`);
    },
    box(x, down, width, height, [r, g, b]) {
      page().push(`${r} ${g} ${b} rg ${number(MARGIN + x)} ${number(HEIGHT - y - down - height)} ${number(width)} ${number(height)} re f`);
    },
    line(points, [r, g, b], width = 1) {
      const [first, ...rest] = points.map(([x, down]) => `${number(MARGIN + x)} ${number(HEIGHT - y - down)}`);
      page().push(`${r} ${g} ${b} RG ${width} w ${first} m ${rest.map((point) => `${point} l`).join(' ')} S`);
    },
    /** @param {number[]} widths  of the columns, together at most CONTENT_WIDTH */
    table(head, rows, widths) {
      const size = 9;
      const row = (cells, bold) => {
        const lines = cells.map((cell, i) => wrap(cell, widths[i] - 8, size));
        const height = Math.max(...lines.map(({ length }) => length)) * 12 + 5;
        if (y + height > HEIGHT - MARGIN) {
          newPage();
          if (!bold) row(head, true); // the headings again on the new page
        }
        let x = 0;
        lines.forEach((cell, i) => {
          cell.forEach((text, n) => pdf.textAt(text, x, 12 * (n + 1), { size, bold }));
          x += widths[i];
        });
        y += height;
        pdf.line([[0, 0], [CONTENT_WIDTH, 0]], [0.8, 0.8, 0.8], 0.5);
      };
      row(head, true);
      rows.forEach((cells) => row(cells, false));
    },
    /** The complete file. Every character is one byte, as Latin-1. */
    bytes() {
      const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${6 + 2 * i} 0 R`).join(' ')}] >>`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
        `<< /Title (${escape(title)}) /Producer (GoldenHour) >>`,
      ];
      pages.forEach((commands, i) => {
        const footer = `BT 0.45 g /F1 8 Tf ${MARGIN} 26 Td (${escape(`${title}. Page ${i + 1} of ${pages.length}. Simulated trips only.`)}) Tj ET`;
        const content = [...commands, footer].join('\n');
        objects.push(
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + 2 * i} 0 R >>`,
          `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
        );
      });
      let file = '%PDF-1.4\n';
      const offsets = objects.map((object, i) => {
        const offset = file.length;
        file += `${i + 1} 0 obj\n${object}\nendobj\n`;
        return offset;
      });
      const start = file.length;
      file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
      file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${start}\n%%EOF\n`;
      return Uint8Array.from(file, (letter) => letter.charCodeAt(0));
    },
  };
  return pdf;
}
