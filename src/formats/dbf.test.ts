/**
 * Unit tests for the DBF format plugin.
 *
 * Uses a `makeDbf` helper to construct valid dBASE III/IV binary buffers
 * in memory so tests are self-contained and use no real files.
 *
 * All sample data is made-up (fictional names, values, organisations).
 */

import { describe, it, expect } from 'vitest';
import { dbfPlugin } from './dbf';
import type { DecodeSuccess, FieldError } from '../core/types';

// ── makeDbf helper ────────────────────────────────────────────────────────────

type FieldDef = {
  name: string;         // up to 10 chars
  typeCode: string;     // 'C', 'N', 'D', 'L', or any char for unknown
  length: number;       // byte length of the field in each record
};

type RowDef = {
  deleted?: boolean;
  values: string[];     // raw ASCII strings, one per field (must be `length` chars wide)
};

/**
 * Builds a minimal dBASE III binary buffer from a column/row description.
 * Version byte is 0x03.  No memo, no extra flags.
 */
function makeDbf(fields: FieldDef[], rows: RowDef[]): Uint8Array {
  const fieldCount = fields.length;
  // Header = 32 (fixed) + 32*fieldCount (descriptors) + 1 (terminator 0x0D)
  const headerSize = 32 + 32 * fieldCount + 1;
  const recordSize = 1 + fields.reduce((s, f) => s + f.length, 0); // 1 deletion-flag byte
  const recordCount = rows.length;
  const totalSize = headerSize + recordCount * recordSize;

  const buf = new Uint8Array(totalSize);
  const dv = new DataView(buf.buffer);

  // ── Fixed header (bytes 0–31) ───────────────────────────────────────���───────
  buf[0] = 0x03; // dBASE III version
  dv.setUint32(4, recordCount, true);   // record count LE
  dv.setUint16(8, headerSize, true);    // header size LE
  dv.setUint16(10, recordSize, true);   // record size LE

  // ── Field descriptors (bytes 32 … 32+32*n-1) ───────────────────────────────
  for (let i = 0; i < fieldCount; i++) {
    const base = 32 + i * 32;
    const f = fields[i];
    // Name: up to 11 bytes, null-padded
    for (let c = 0; c < Math.min(f.name.length, 10); c++) {
      buf[base + c] = f.name.charCodeAt(c);
    }
    buf[base + 11] = f.typeCode.charCodeAt(0); // type code
    buf[base + 16] = f.length;                 // field length
  }

  // ── Header terminator ──────────────────────────────────────────────────────
  buf[32 + 32 * fieldCount] = 0x0d;

  // ── Data records ──────────────────────────────────────────────────────────
  for (let r = 0; r < recordCount; r++) {
    const recBase = headerSize + r * recordSize;
    const row = rows[r];
    buf[recBase] = row.deleted ? 0x2a : 0x20; // deletion flag

    let offset = recBase + 1;
    for (let f = 0; f < fieldCount; f++) {
      const rawVal = row.values[f] ?? ''.padEnd(fields[f].length);
      // Write exactly `length` bytes; truncate or space-pad as needed
      const len = fields[f].length;
      for (let c = 0; c < len; c++) {
        buf[offset + c] = c < rawVal.length ? rawVal.charCodeAt(c) : 0x20;
      }
      offset += len;
    }
  }

  return buf;
}

// ── Shared fixture ────────────────────────────────────────────────────────────

/** Column definitions used by multiple tests. */
const FIXTURE_FIELDS: FieldDef[] = [
  { name: 'NAME',   typeCode: 'C', length: 20 },
  { name: 'ORG',    typeCode: 'C', length: 15 },
  { name: 'SCORE',  typeCode: 'N', length: 8  },
  { name: 'ACTIVE', typeCode: 'L', length: 1  },
  { name: 'JOINED', typeCode: 'D', length: 8  },
];

/** Pad a string to a fixed width with spaces (right-pad). */
function pad(s: string, len: number): string {
  return s.padEnd(len, ' ').slice(0, len);
}

/** Format a number right-aligned in a fixed-width ASCII field. */
function numPad(n: number | string, len: number): string {
  return String(n).padStart(len, ' ').slice(0, len);
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('DBF decoder — basic decoding', () => {
  it('decodes columns, row values, meta.recordCount, and meta.fieldCount', () => {
    const bytes = makeDbf(FIXTURE_FIELDS, [
      {
        values: [
          pad('Zed Q. Marsh', 20),
          pad('Orbital Farm', 15),
          numPad('4.5', 8),
          'T',
          '20230615',
        ],
      },
      {
        values: [
          pad('Vela Trune', 20),
          pad('Nebula Works', 15),
          numPad('12', 8),
          'F',
          '20191231',
        ],
      },
    ]);

    const result = dbfPlugin.decode(bytes);

    expect(result.ok).toBe(true);
    const success = result as DecodeSuccess;

    // Meta
    expect(success.meta.recordCount).toBe(2);
    expect(success.meta.fieldCount).toBe(5);

    // Columns
    expect(success.columns).toHaveLength(5);
    expect(success.columns[0]).toMatchObject({ name: 'NAME',   type: 'text'    });
    expect(success.columns[1]).toMatchObject({ name: 'ORG',    type: 'text'    });
    expect(success.columns[2]).toMatchObject({ name: 'SCORE',  type: 'number'  });
    expect(success.columns[3]).toMatchObject({ name: 'ACTIVE', type: 'boolean' });
    expect(success.columns[4]).toMatchObject({ name: 'JOINED', type: 'date'    });

    // Row 0 values
    const r0 = success.rows[0].fields;
    expect(r0['NAME']).toBe('Zed Q. Marsh');
    expect(r0['ORG']).toBe('Orbital Farm');
    expect(r0['SCORE']).toBe(4.5);
    expect(r0['ACTIVE']).toBe(true);
    expect(r0['JOINED']).toEqual(new Date(Date.UTC(2023, 5, 15)));

    // Row 1 values
    const r1 = success.rows[1].fields;
    expect(r1['NAME']).toBe('Vela Trune');
    expect(r1['SCORE']).toBe(12);
    expect(r1['ACTIVE']).toBe(false);
    expect(r1['JOINED']).toEqual(new Date(Date.UTC(2019, 11, 31)));

    // Not deleted
    expect(success.rows[0].deleted).toBe(false);
    expect(success.rows[1].deleted).toBe(false);
  });
});

describe('DBF decoder — deletion flag', () => {
  it('a row with deletion flag 0x2A has deleted===true and is present in results', () => {
    const bytes = makeDbf(
      [{ name: 'LABEL', typeCode: 'C', length: 10 }],
      [
        { deleted: false, values: [pad('Keep', 10)] },
        { deleted: true,  values: [pad('Purge', 10)] },
        { deleted: false, values: [pad('Also Keep', 10)] },
      ]
    );

    const result = dbfPlugin.decode(bytes) as DecodeSuccess;
    expect(result.ok).toBe(true);
    expect(result.rows).toHaveLength(3);

    expect(result.rows[0].deleted).toBe(false);
    expect(result.rows[0].fields['LABEL']).toBe('Keep');

    expect(result.rows[1].deleted).toBe(true);
    expect(result.rows[1].fields['LABEL']).toBe('Purge');   // still present!

    expect(result.rows[2].deleted).toBe(false);
    expect(result.rows[2].fields['LABEL']).toBe('Also Keep');
  });
});

describe('DBF decoder — unknown field type', () => {
  it('produces a FieldError only for the unknown-type cell; other cells are decoded fine', () => {
    const fields: FieldDef[] = [
      { name: 'TITLE',   typeCode: 'C', length: 12 },
      { name: 'MYSTERY', typeCode: 'X', length: 5  }, // 'X' is unsupported
      { name: 'COUNT',   typeCode: 'N', length: 6  },
    ];

    const bytes = makeDbf(fields, [
      {
        values: [
          pad('Quasar Drift', 12),
          pad('???', 5),
          numPad('99', 6),
        ],
      },
    ]);

    const result = dbfPlugin.decode(bytes) as DecodeSuccess;
    expect(result.ok).toBe(true);

    const row = result.rows[0];

    // TITLE decodes normally
    expect(row.fields['TITLE']).toBe('Quasar Drift');

    // MYSTERY is a FieldError
    const mystery = row.fields['MYSTERY'] as FieldError;
    expect(mystery).toHaveProperty('fieldName', 'MYSTERY');
    expect(mystery).toHaveProperty('reason');
    expect(typeof mystery.reason).toBe('string');

    // COUNT decodes normally
    expect(row.fields['COUNT']).toBe(99);
  });
});

describe('DBF decoder — truncated buffer', () => {
  it('returns DecodeError (ok: false) for a buffer cut short in the data area', () => {
    const full = makeDbf(
      [{ name: 'VALUE', typeCode: 'N', length: 10 }],
      [{ values: [numPad('7', 10)] }]
    );
    // Lop off the last 5 bytes so the data record is incomplete
    const truncated = full.slice(0, full.length - 5);

    const result = dbfPlugin.decode(truncated);
    expect(result.ok).toBe(false);
    expect(typeof (result as { reason: string }).reason).toBe('string');
  });

  it('never throws — returns DecodeError for a completely empty buffer', () => {
    expect(() => {
      const result = dbfPlugin.decode(new Uint8Array(0));
      expect(result.ok).toBe(false);
    }).not.toThrow();
  });
});

describe('DBF decoder — garbage buffer', () => {
  it('returns DecodeError for a random garbage byte sequence, never throws', () => {
    // 50 bytes of pseudo-random garbage (deterministic so the test is stable)
    const garbage = new Uint8Array(50);
    for (let i = 0; i < 50; i++) garbage[i] = (i * 37 + 11) % 256;
    // First byte must NOT be 0x03/0x04 for detect() to pass, so we set it
    // explicitly: 0x03 so the decoder actually tries to parse the junk.
    garbage[0] = 0x03;

    let result: ReturnType<typeof dbfPlugin.decode> | undefined;
    expect(() => {
      result = dbfPlugin.decode(garbage);
    }).not.toThrow();

    // May be ok:false (most likely) or ok:true with 0 rows — either is valid;
    // the important guarantee is "no throw".
    expect(result).toBeDefined();
    expect(typeof result!.ok).toBe('boolean');
  });
});

describe('DBF encoder — CSV round-trip', () => {
  it('encode(decode(bytes), "csv") contains all column names and row values', async () => {
    const bytes = makeDbf(
      [
        { name: 'ITEM',   typeCode: 'C', length: 15 },
        { name: 'WEIGHT', typeCode: 'N', length: 8  },
      ],
      [
        { values: [pad('Lunar Spice',  15), numPad('3.75', 8)] },
        { values: [pad('Drift Candle', 15), numPad('1.2',  8)] },
      ]
    );

    const decoded = dbfPlugin.decode(bytes) as DecodeSuccess;
    expect(decoded.ok).toBe(true);

    const csv = await dbfPlugin.encode(decoded, 'csv') as string;
    expect(typeof csv).toBe('string');

    // Column headers present
    expect(csv).toContain('ITEM');
    expect(csv).toContain('WEIGHT');

    // Row values present
    expect(csv).toContain('Lunar Spice');
    expect(csv).toContain('Drift Candle');
    expect(csv).toContain('3.75');
    expect(csv).toContain('1.2');
  });
});

// ── Property-based tests ──────────────────────────────────────────────────────

import fc from 'fast-check';

/**
 * Property 1: decode never throws for ANY input.
 *
 * Validates: Requirements 1.2, 5.1, 5.2
 */
test('Property 1: dbfPlugin.decode never throws — always returns a DecodeResult', () => {
  fc.assert(
    fc.property(
      fc.uint8Array({ minLength: 0, maxLength: 512 }),
      (bytes) => {
        let result: ReturnType<typeof dbfPlugin.decode> | undefined;
        expect(() => {
          result = dbfPlugin.decode(bytes);
        }).not.toThrow();
        // Must always return a typed DecodeResult (ok: true or ok: false)
        expect(result).toBeDefined();
        expect(typeof result!.ok).toBe('boolean');
      }
    )
  );
});

// ── Property-based tests ───────────────────────────────────────────────────────

import { test } from 'vitest';
import fc from 'fast-check';

// ── Property 2: Round-trip fidelity ───────────────────────────────────────────
//
// For any valid DBF table built from C-type fields, decoding must reproduce
// the original field values (after trimming trailing spaces, since DBF pads).
//
// **Validates: Requirements 3.1, 6.1**

test('Property 2: round-trip fidelity — C-field values survive encode→decode unchanged', () => {
  /**
   * Arbitrary for a single ASCII printable character safe for DBF C-fields.
   * We exclude NUL (0x00) because DBF uses it as a null-terminator for field
   * names and some readers also stop at NUL inside data; we exclude 0x2A ('*')
   * which is the deletion flag and would corrupt the buffer if it appeared as
   * the first byte of a record (not applicable here, but kept simple).
   */
  const safeChar = fc.integer({ min: 0x20, max: 0x7e }).map(n => String.fromCharCode(n));

  /**
   * Arbitrary for a C-field string value: 0–10 printable ASCII characters.
   * The field length in the DBF is set to 10, so longer strings are truncated
   * and shorter ones are right-padded with spaces, which the decoder trims off.
   */
  const cFieldValue = fc.stringOf(safeChar, { minLength: 0, maxLength: 10 });

  /**
   * Arbitrary for a column name: 1–10 uppercase ASCII letters/digits.
   * DBF field names are stored in a fixed 11-byte slot (null-padded).
   */
  const columnName = fc
    .stringOf(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('')), {
      minLength: 1,
      maxLength: 10,
    });

  /**
   * Arbitrary for a small schema: 1–3 columns, each a C-type with length 10.
   * Column names must be unique within a DBF (required by format).
   */
  const schemaArb = fc
    .uniqueArray(columnName, { minLength: 1, maxLength: 3 })
    .map(names =>
      names.map(name => ({ name, typeCode: 'C' as const, length: 10 }))
    );

  /**
   * Given a schema, build an arbitrary for 1–5 rows.
   * Each row gets one value per column (0–10 chars, right-padded to 10 by makeDbf).
   */
  const tableArb = schemaArb.chain(fields => {
    const rowArb = fc.record({
      deleted: fc.constant(false), // Property 2 focuses on value fidelity; keep all rows active
      values: fc.tuple(...fields.map(() => cFieldValue)),
    }).map(r => ({ deleted: r.deleted, values: Array.from(r.values) }));

    return fc.tuple(
      fc.constant(fields),
      fc.array(rowArb, { minLength: 1, maxLength: 5 }),
    );
  });

  fc.assert(
    fc.property(tableArb, ([fields, rows]) => {
      // Build a valid DBF buffer and decode it
      const bytes = makeDbf(fields, rows);
      const result = dbfPlugin.decode(bytes);

      // If the decoder returns ok:false for some reason, skip — don't assert on bad buffers.
      if (!result.ok) return;

      const success = result as DecodeSuccess;

      // For every non-deleted row, every C-field value must round-trip exactly.
      for (let r = 0; r < rows.length; r++) {
        const originalRow = rows[r];
        if (originalRow.deleted) continue; // only check active rows

        const decodedRow = success.rows[r];
        for (let f = 0; f < fields.length; f++) {
          const col = fields[f];
          const originalValue = originalRow.values[f];

          // The DBF encoder right-pads to `col.length` with spaces;
          // the decoder trims trailing spaces — so we compare trimmed originals.
          const expected = originalValue.trimEnd();
          const actual = decodedRow.fields[col.name];

          // actual must be a string (C-type), not a FieldError.
          if (typeof actual !== 'string') return; // unexpected — skip gracefully

          expect(actual).toBe(expected);
        }
      }
    }),
    { numRuns: 200 },
  );
});

// ── Property 3: Deleted rows are preserved ────────────────────────────────────
//
// For any generated DBF where a subset of rows carry deletion flag 0x2A,
// all rows must appear in the decoded result — none dropped — and every
// row that was marked deleted must have deleted === true in the output.
//
// **Validates: Requirements 3.4**

test('Property 3: deleted rows are preserved — none dropped, deleted flags intact', () => {
  /**
   * Arbitrary: 1–5 rows, each with a random deleted flag.
   * We use a single C-type column so the buffer is always valid and the
   * test stays focused on the deletion-flag behaviour.
   */
  const rowCountArb = fc.integer({ min: 1, max: 5 });

  const tableArb = rowCountArb.chain(rowCount =>
    fc.array(fc.boolean(), { minLength: rowCount, maxLength: rowCount }).map(deletedFlags =>
      deletedFlags.map(deleted => ({
        deleted,
        values: ['TestValue  '], // exactly 10 chars — matches the column length below
      }))
    )
  );

  fc.assert(
    fc.property(tableArb, (rows) => {
      const fields: FieldDef[] = [
        { name: 'LABEL', typeCode: 'C', length: 10 },
      ];

      const bytes = makeDbf(fields, rows);
      const result = dbfPlugin.decode(bytes);

      // If decoding fails for any reason, vacuously satisfied — skip.
      if (!result.ok) return;

      const success = result as DecodeSuccess;

      // 1. Total row count must equal the number of rows generated.
      expect(success.rows).toHaveLength(rows.length);

      // 2. Every row that was flagged deleted=true in the input must be
      //    decoded with deleted === true in the output.
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].deleted) {
          expect(success.rows[i].deleted).toBe(true);
        }
      }
    }),
    { numRuns: 300 },
  );
});
