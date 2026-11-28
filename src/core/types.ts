/**
 * Core data types shared across the Revenant plugin engine.
 * No runtime logic — type definitions only.
 */

/** A successfully decoded cell value. */
export type FieldValue = string | number | boolean | Date | null;

/**
 * Represents a corrupt or undecodable cell.
 * Attached to a single field in a Row so the rest of the row is preserved.
 */
export interface FieldError {
  fieldName: string;
  reason: string;
}

/** A cell in a decoded row is either a valid value or a field-level error. */
export type CellValue = FieldValue | FieldError;

/**
 * A single decoded record.
 * `deleted` mirrors the DBF deletion flag (0x2A = true, 0x20 = false).
 * Deleted rows are included in the result — never dropped.
 */
export interface Row {
  deleted: boolean;
  fields: Record<string, CellValue>;
}

/** Describes one column of the decoded table. */
export interface Column {
  name: string;
  type: 'text' | 'number' | 'date' | 'boolean' | 'unknown';
}

/** Summary statistics returned alongside the decoded data. */
export interface TableMeta {
  recordCount: number;
  fieldCount: number;
}

/** Successful decode result. */
export interface DecodeSuccess {
  ok: true;
  columns: Column[];
  rows: Row[];
  meta: TableMeta;
}

/** Failed decode result — no throw, always a typed value. */
export interface DecodeError {
  ok: false;
  reason: string;
}

/** Union of the two possible decode outcomes. */
export type DecodeResult = DecodeSuccess | DecodeError;
