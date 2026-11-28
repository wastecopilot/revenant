/**
 * DBF Plugin — dBASE III/IV format decoder.
 *
 * Implements FormatPlugin:
 *   detect: inspects bytes[0] for 0x03 / 0x04 version signature.
 *   decode: parses header, field descriptors, and data records.
 *   encode: placeholder — real implementation added in task 4.
 *
 * Privacy: file contents are NEVER written to any log or console.
 */

import type { FormatPlugin } from '../core/plugin';
import type {
  DecodeResult,
  DecodeSuccess,
  Column,
  Row,
  FieldError,
  CellValue,
} from '../core/types';

// ── Detection ────────────────────────────────────────────────────────────────

/** dBASE III (0x03) and dBASE IV (0x04) magic bytes. */
const SUPPORTED_VERSIONS = new Set([0x03, 0x04]);

function detect(bytes: Uint8Array): boolean {
  return bytes.length > 0 && SUPPORTED_VERSIONS.has(bytes[0]);
}

// ── Header offsets (see design doc table) ────────────────────────────────────

const OFF_RECORD_COUNT = 4; // LE uint32 — number of data records
const OFF_HEADER_SIZE = 8;  // LE uint16 — total header size in bytes
const OFF_RECORD_SIZE = 10; // LE uint16 — size of one data record
const OFF_FIELD_DESCS = 32; // first field descriptor starts here
const FIELD_DESC_LEN = 32;  // each descriptor is 32 bytes

// Field descriptor sub-offsets (relative to start of each descriptor):
const FD_NAME = 0;   // 11 bytes, null-padded ASCII
const FD_TYPE = 11;  // 1 byte, ASCII type code
const FD_LEN = 16;   // 1 byte, field length in bytes

// Data record flags:
const FLAG_DELETED = 0x2a; // '*'

// ── Helper readers ───────────────────────────────────────────────────────────

function readUint32LE(buf: Uint8Array, offset: number): number {
  return (
    buf[offset] |
    (buf[offset + 1] << 8) |
    (buf[offset + 2] << 16) |
    (buf[offset + 3] << 24)
  ) >>> 0; // keep unsigned
}

function readUint16LE(buf: Uint8Array, offset: number): number {
  return buf[offset] | (buf[offset + 1] << 8);
}

/** Extract a null-terminated / null-padded ASCII string from a fixed slice. */
function readAsciiString(buf: Uint8Array, start: number, maxLen: number): string {
  let end = start;
  while (end < start + maxLen && buf[end] !== 0) end++;
  return String.fromCharCode(...buf.slice(start, end));
}

// ── Field value decoders ──────────────────────────────────────────────────────

function decodeC(raw: string): string {
  return raw.trimEnd();
}

function decodeN(raw: string, fieldName: string): number | FieldError {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === null) return 0;
  const val = parseFloat(trimmed);
  if (Number.isNaN(val)) {
    return { fieldName, reason: `Cannot parse numeric value: "${trimmed}"` };
  }
  return val;
}

function decodeD(raw: string, fieldName: string): Date | FieldError {
  // Expected format: YYYYMMDD (8 chars)
  const s = raw.trim();
  if (s.length !== 8) {
    return { fieldName, reason: `Invalid date format (expected YYYYMMDD): "${s}"` };
  }
  const year = parseInt(s.slice(0, 4), 10);
  const month = parseInt(s.slice(4, 6), 10) - 1; // Date months are 0-indexed
  const day = parseInt(s.slice(6, 8), 10);
  const d = new Date(Date.UTC(year, month, day));
  // Guard against invalid dates like 20230230
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month ||
    d.getUTCDate() !== day
  ) {
    return { fieldName, reason: `Invalid date value: "${s}"` };
  }
  return d;
}

function decodeL(raw: string, fieldName: string): boolean | FieldError {
  const ch = raw.trim()[0];
  if ('TtYy'.includes(ch)) return true;
  if ('FfNn'.includes(ch)) return false;
  return { fieldName, reason: `Invalid logical value: "${ch}"` };
}

// ── Main decoder ──────────────────────────────────────────────────────────────

function decode(bytes: Uint8Array): DecodeResult {
  try {
    // Minimum viable header is 32 bytes (before field descriptors).
    if (bytes.length < OFF_FIELD_DESCS + FIELD_DESC_LEN + 1) {
      return { ok: false, reason: 'Buffer too small to be a valid DBF file' };
    }

    const recordCount = readUint32LE(bytes, OFF_RECORD_COUNT);
    const headerSize = readUint16LE(bytes, OFF_HEADER_SIZE);
    const recordSize = readUint16LE(bytes, OFF_RECORD_SIZE);

    // ── Parse field descriptors ───────────────────────────────────────────────
    const columns: Column[] = [];
    // fieldMeta carries the type code (single char) and byte-length per field
    const fieldMeta: Array<{ typeCode: string; length: number }> = [];

    let pos = OFF_FIELD_DESCS;
    while (pos < headerSize - 1) {
      // Header terminator byte
      if (bytes[pos] === 0x0d) break;

      // Guard against reading past the buffer
      if (pos + FIELD_DESC_LEN > bytes.length) {
        return { ok: false, reason: 'Truncated field descriptor area' };
      }

      const name = readAsciiString(bytes, pos + FD_NAME, 11);
      const typeCode = String.fromCharCode(bytes[pos + FD_TYPE]);
      const fieldLength = bytes[pos + FD_LEN];

      let colType: Column['type'];
      switch (typeCode) {
        case 'C': colType = 'text';    break;
        case 'N':
        case 'F': colType = 'number';  break;
        case 'D': colType = 'date';    break;
        case 'L': colType = 'boolean'; break;
        default:  colType = 'unknown'; break;
      }

      columns.push({ name, type: colType });
      fieldMeta.push({ typeCode, length: fieldLength });

      pos += FIELD_DESC_LEN;
    }

    const fieldCount = columns.length;

    // ── Parse data records ────────────────────────────────────────────────────
    const rows: Row[] = [];

    // Guard: data area must fit in the buffer
    const expectedDataEnd = headerSize + recordCount * recordSize;
    if (expectedDataEnd > bytes.length) {
      return { ok: false, reason: 'Buffer is truncated — data records extend past end of file' };
    }

    for (let r = 0; r < recordCount; r++) {
      const recStart = headerSize + r * recordSize;
      const deletionFlag = bytes[recStart];
      const deleted = deletionFlag === FLAG_DELETED;

      const fields: Record<string, CellValue> = {};
      let fieldOffset = recStart + 1; // skip the deletion-flag byte

      for (let f = 0; f < fieldCount; f++) {
        const { typeCode, length } = fieldMeta[f];
        const col = columns[f];
        const rawBytes = bytes.slice(fieldOffset, fieldOffset + length);
        const rawStr = String.fromCharCode(...rawBytes);
        fieldOffset += length;

        let value: CellValue;
        switch (typeCode) {
          case 'C':
            value = decodeC(rawStr);
            break;
          case 'N':
          case 'F':
            value = decodeN(rawStr, col.name);
            break;
          case 'D':
            value = decodeD(rawStr, col.name);
            break;
          case 'L':
            value = decodeL(rawStr, col.name);
            break;
          default:
            value = {
              fieldName: col.name,
              reason: `Unknown field type code: "${typeCode}"`,
            } satisfies FieldError;
        }

        fields[col.name] = value;
      }

      rows.push({ deleted, fields });
    }

    const result: DecodeSuccess = {
      ok: true,
      columns,
      rows,
      meta: { recordCount, fieldCount },
    };
    return result;
  } catch (err: unknown) {
    // Any unexpected exception must not propagate — wrap it.
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, reason: `Unexpected decode error: ${msg}` };
  }
}

// ── CSV encoder ───────────────────────────────────────────────────────────────

/**
 * Wraps a single cell value in double-quotes and escapes internal quotes.
 * FieldError and null both become an empty quoted string.
 * Privacy: file contents are never logged.
 */
function csvCell(value: CellValue): string {
  let str: string;
  if (value === null || value === undefined) {
    str = '';
  } else if (typeof value === 'object' && 'fieldName' in value) {
    // FieldError → empty string (keep it simple)
    str = '';
  } else if (value instanceof Date) {
    str = value.toISOString().slice(0, 10); // YYYY-MM-DD
  } else {
    str = String(value);
  }
  // Quote and double any internal quotes
  return '"' + str.replace(/"/g, '""') + '"';
}

function encodeCsv(result: DecodeSuccess): string {
  const lines: string[] = [];

  // Header row
  lines.push(result.columns.map(col => csvCell(col.name)).join(','));

  // Data rows — include ALL rows (deleted ones too)
  for (const row of result.rows) {
    const cells = result.columns.map(col => csvCell(row.fields[col.name]));
    lines.push(cells.join(','));
  }

  return lines.join('\r\n');
}

// ── XLSX encoder ──────────────────────────────────────────────────────────────

async function encodeXlsx(result: DecodeSuccess): Promise<Uint8Array> {
  // Dynamic import — Vite code-splits this out of the initial bundle.
  // This import MUST stay inside the function body so it is never triggered
  // during detect() or decode().
  const ExcelJS = await import('exceljs');

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sheet1');

  // Header row
  sheet.addRow(result.columns.map(col => col.name));

  // Data rows — include ALL rows (deleted ones too)
  for (const row of result.rows) {
    const cells = result.columns.map(col => {
      const val = row.fields[col.name];
      if (val === null || val === undefined) return '';
      if (typeof val === 'object' && 'fieldName' in val) return ''; // FieldError
      if (val instanceof Date) return val; // ExcelJS handles Date natively
      return val;
    });
    sheet.addRow(cells);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

// ── Encode dispatcher ─────────────────────────────────────────────────────────

function encode(result: DecodeSuccess, format: string): Promise<Uint8Array | string> {
  if (format === 'csv') {
    return Promise.resolve(encodeCsv(result));
  }
  if (format === 'xlsx') {
    return encodeXlsx(result);
  }
  return Promise.reject(new Error(`Unsupported export format: "${format}"`));
}

// ── Plugin export ─────────────────────────────────────────────────────────────

export const dbfPlugin: FormatPlugin = {
  id: 'dbf',
  name: 'dBASE Database',
  extensions: ['.dbf'],
  detect,
  decode,
  encode,
};
