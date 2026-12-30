// Makes a small Excel file (.xlsx) with one table.
//
// An .xlsx file is a zip with a few XML texts inside. We write only the parts
// that we need, so no extra library is necessary.
//
// A cell is a text, a number, a { date: '2026-12-31' }, a { time: '09:30' },
// a { usd: cents }, or null for an empty cell.
import { crc32, deflateRawSync } from 'node:zlib';

// "columns" are the titles. "rows" are the lines under them. "totals" are the
// lines at the bottom. "sum" in a total adds up its column, also when the owner
// filters the table in Excel.
export function makeExcel({ name, columns, rows, totals = [] }) {
  const lastRow = rows.length + 1;
  const lastColumn = letter(columns.length - 1);
  const cells = [
    columns.map((title, x) => cell(title, rows.some((row) => isAmount(row[x])) ? STYLES.titleRight : STYLES.title)),
    ...rows.map((row) => row.map((value) => cell(value))),
    ...totals.map((row) => row.map((value, index) => (
      value?.sum && rows.length > 0 ? sumCell(rows, index, lastRow) : cell(value?.sum ? null : value, STYLES.total)))),
  ];
  const lines = cells.map((row, y) => (
    `<row r="${y + 1}">${row.map((make, x) => make(`${letter(x)}${y + 1}`)).join('')}</row>`));
  // Wide enough for the longest text of each column.
  const widths = columns.map((title, x) => {
    const longest = Math.max(...[title, ...rows.map((row) => row[x]), ...totals.map((row) => row[x])].map(textLength));
    return `<col min="${x + 1}" max="${x + 1}" width="${Math.min(Math.max(longest + 4, 10), 45)}" customWidth="1"/>`;
  });

  const sheet = `<worksheet xmlns="${MAIN}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
    // The titles stay at the top when the owner scrolls down.
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + `<cols>${widths.join('')}</cols><sheetData>${lines.join('')}</sheetData>`
    + `<autoFilter ref="A1:${lastColumn}${lastRow}"/>`
    // On paper: all columns on one page, lying down.
    + '<pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>';

  return zip({
    '[Content_Types].xml': `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + ['workbook:sheet.main', 'styles:styles', 'sheet:worksheet'].map((part) => {
        const [file, type] = part.split(':');
        return `<Override PartName="/xl/${file}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`;
      }).join('') + '</Types>',
    '_rels/.rels': links({ officeDocument: 'xl/workbook.xml' }),
    'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets><sheet name="${escape(name)}" sheetId="1" r:id="rId1"/></sheets>`
      + `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${escape(name)}'!$A$1:$${lastColumn}$${lastRow}</definedName></definedNames></workbook>`,
    'xl/_rels/workbook.xml.rels': links({ worksheet: 'sheet.xml', styles: 'styles.xml' }),
    'xl/styles.xml': styles,
    'xl/sheet.xml': sheet,
  });
}

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const links = (parts) => `<Relationships xmlns="${PACKAGE}/relationships">${Object.entries(parts)
  .map(([type, target], index) => `<Relationship Id="rId${index + 1}" Type="${OFFICE}/${type}" Target="${target}"/>`)
  .join('')}</Relationships>`;

// The number of a style is its place in <cellXfs> below.
const STYLES = { text: 0, title: 1, number: 2, date: 3, time: 4, usd: 5, total: 6, totalNumber: 7, totalUsd: 8, titleRight: 9 };
// Amounts are on the right side of a column, and so is their title.
const isAmount = (value) => typeof value === 'number' || Boolean(value && typeof value === 'object' && 'usd' in value);
// The indent keeps a small space between two columns.
const LEFT = 'horizontal="left" indent="1" wrapText="1"';
const RIGHT = 'horizontal="right" indent="1"';
const look = (format, align, font = 0, fill = 0, border = 0) => (
  `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" ${align}/></xf>`);
const noLine = '<left/><right/><top/><bottom/><diagonal/>';
const styles = `<styleSheet xmlns="${MAIN}">`
  + '<numFmts count="3"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="hh:mm"/>'
  + '<numFmt numFmtId="166" formatCode="&quot;$&quot;#,##0.00;\\-&quot;$&quot;#,##0.00"/></numFmts>'
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FFE8EAEE"/></patternFill></fill></fills>'
  + `<borders count="2"><border>${noLine}</border><border>${noLine.replace('<top/>', '<top style="thin"/>')}</border></borders>`
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + `<cellXfs count="10">${[
    look(0, LEFT), look(0, LEFT, 1, 2), look(3, RIGHT), look(164, LEFT), look(165, LEFT), look(166, RIGHT),
    look(0, LEFT, 1, 0, 1), look(3, RIGHT, 1, 0, 1), look(166, RIGHT, 1, 0, 1), look(0, RIGHT, 1, 2),
  ].join('')}</cellXfs>`
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

// 0 is A, 25 is Z. Our tables never have more than 26 columns.
const letter = (index) => String.fromCharCode(65 + index);

// XML does not allow most control characters, not even written as a code.
const escape = (text) => text
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
  .replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);

// Excel counts days from 30/12/1899. A time is a part of a day.
const dayNumber = (date) => (Date.parse(date) - Date.UTC(1899, 11, 30)) / 86_400_000;
const dayPart = (time) => (Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))) / 1440;

function cell(value, style) {
  const isTotal = style === STYLES.total;
  const number = (content, own) => (place) => `<c r="${place}" s="${own}"><v>${content}</v></c>`;
  if (value === null || value === undefined || value === '') return (place) => `<c r="${place}" s="${style ?? STYLES.text}"/>`;
  if (typeof value === 'number') return number(value, isTotal ? STYLES.totalNumber : STYLES.number);
  if (value.date) return number(dayNumber(value.date), STYLES.date);
  if (value.time) return number(dayPart(value.time), STYLES.time);
  if ('usd' in Object(value)) return number(value.usd / 100, isTotal ? STYLES.totalUsd : STYLES.usd);
  // "inlineStr" is always a text. Excel never runs it as a formula.
  return (place) => `<c r="${place}" s="${style ?? STYLES.text}" t="inlineStr"><is><t xml:space="preserve">${escape(String(value))}</t></is></c>`;
}

function sumCell(rows, index, lastRow) {
  const values = rows.map((row) => row[index]).filter((value) => value !== null);
  if (values.length === 0) return cell(null, STYLES.total);
  const isUsd = values.some((value) => typeof value === 'object');
  const sum = values.reduce((all, value) => all + (isUsd ? value.usd : value), 0);
  // 109 means: add up only the rows that the filter shows.
  return (place) => `<c r="${place}" s="${isUsd ? STYLES.totalUsd : STYLES.totalNumber}">`
    + `<f>SUBTOTAL(109,${letter(index)}2:${letter(index)}${lastRow})</f><v>${isUsd ? sum / 100 : sum}</v></c>`;
}

function textLength(value) {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'object') return 10;
  // Khmer letters are wider. Signs above and under a letter need no room of their own.
  return String(value).replace(/\p{Mark}/gu, '').replace(/[\u1780-\u17FF]/g, 'xx').length;
}

// Puts the files into one zip. "Local" parts come first, then a list of them.
function zip(files) {
  const parts = [];
  const list = [];
  let place = 0;
  for (const [name, content] of Object.entries(files)) {
    const fileName = Buffer.from(name);
    const data = Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${content}`);
    const packed = deflateRawSync(data);
    const info = Buffer.alloc(26);
    info.writeUInt16LE(20, 0); // The zip version that a reader needs.
    info.writeUInt16LE(8, 4); // Packed with "deflate".
    info.writeUInt16LE(0x21, 8); // The date 01/01/1980. Excel does not use it.
    info.writeUInt32LE(crc32(data), 10);
    info.writeUInt32LE(packed.length, 14);
    info.writeUInt32LE(data.length, 18);
    info.writeUInt16LE(fileName.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), info, fileName, packed]);
    const more = Buffer.alloc(14);
    more.writeUInt32LE(place, 10);
    list.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), info, more, fileName);
    parts.push(local);
    place += local.length;
  }
  const listData = Buffer.concat(list);
  const end = Buffer.alloc(18);
  const count = Object.keys(files).length;
  end.writeUInt16LE(count, 4);
  end.writeUInt16LE(count, 6);
  end.writeUInt32LE(listData.length, 8);
  end.writeUInt32LE(place, 12);
  return Buffer.concat([...parts, listData, Buffer.from('PK\x05\x06'), end]);
}
