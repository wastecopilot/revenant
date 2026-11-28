# Design Document

## Overview

Revenant is a browser-side file viewer. This spec covers the plugin engine, the byte-signature registry, and the first plugin: dBASE (.DBF). No network calls are made during parsing; file bytes are never written to logs.

## Architecture

Three source directories:

```
src/core/      – FormatPlugin interface, Registry, shared result types
src/formats/   – one file per format (dbf.ts, …)
src/ui/        – React screens and components
```

Dependencies already in the stack: Vite, React, TypeScript, Tailwind, Framer Motion, Vitest, fast-check. ExcelJS is added as a dev/runtime dependency but loaded only via dynamic import at export time.

## Components and Interfaces

### Core types (`src/core/types.ts`)

```ts
export type FieldValue = string | number | boolean | Date | null;

export interface FieldError {
  fieldName: string;
  reason: string;
}

export interface Row {
  deleted: boolean;
  fields: Record<string, FieldValue | FieldError>;
}

export interface Column {
  name: string;
  type: 'text' | 'number' | 'date' | 'boolean' | 'unknown';
}

export interface TableMeta {
  recordCount: number;
  fieldCount: number;
}

export interface DecodeSuccess {
  ok: true;
  columns: Column[];
  rows: Row[];
  meta: TableMeta;
}

export interface DecodeError {
  ok: false;
  reason: string;
}

export type DecodeResult = DecodeSuccess | DecodeError;
```

### FormatPlugin interface (`src/core/plugin.ts`)

```ts
export interface FormatPlugin {
  id: string;
  name: string;
  extensions: string[];
  detect(bytes: Uint8Array): boolean;
  decode(bytes: Uint8Array): DecodeResult;
  encode(result: DecodeSuccess, format: 'csv' | 'xlsx'): Promise<Uint8Array>;
}
```

`decode` must never throw — it catches all errors internally and returns `DecodeError`.

### Plugin Registry (`src/core/registry.ts`)

Holds a list of registered `FormatPlugin` objects. `resolve(bytes)` iterates the list and returns the first plugin whose `detect(bytes)` returns true. If none match it returns `{ ok: false, reason: 'unsupported-format' }`. The filename is not inspected.

```ts
export class Registry {
  private plugins: FormatPlugin[] = [];
  register(plugin: FormatPlugin): void { … }
  resolve(bytes: Uint8Array): FormatPlugin | DecodeError { … }
}
```

### DBF Plugin (`src/formats/dbf.ts`)

#### Detection

Returns true when `bytes[0]` is one of the dBASE version bytes: `0x03` (dBASE III) or `0x04` (dBASE IV). Anything else is not a DBF file.

#### dBASE III/IV binary layout

| Offset | Size | Meaning |
|--------|------|---------|
| 0 | 1 | Version byte (0x03 / 0x04) |
| 1–3 | 3 | Last update (YY MM DD) |
| 4–7 | 4 | Record count (LE uint32) |
| 8–9 | 2 | Header size in bytes (LE uint16) |
| 10–11 | 2 | Record size in bytes (LE uint16) |
| 32–N | 32×n | Field descriptor array (32 bytes each) |
| N | 1 | Header terminator (0x0D) |
| N+1… | variable | Data records |

Each field descriptor:

| Offset in descriptor | Size | Meaning |
|----------------------|------|---------|
| 0–10 | 11 | Field name (null-padded ASCII) |
| 11 | 1 | Field type code (C / N / F / D / L) |
| 16 | 1 | Field length in bytes |
| 17 | 1 | Decimal count (N/F only) |

Each data record starts with a 1-byte deletion flag: `0x20` = active, `0x2A` = deleted. Deleted rows are included in the result with `deleted: true`.

#### Field type decoding

| Code | Type | Decoding |
|------|------|---------|
| C | text | trim trailing spaces |
| N | number | `parseFloat`; NaN → FieldError |
| F | number | same as N |
| D | date | parse `YYYYMMDD` string to `Date`; invalid → FieldError |
| L | boolean | `T/t/Y/y` → true; `F/f/N/n` → false; else → FieldError |
| other | — | FieldError with the unknown type code |

If the buffer is shorter than expected (truncated file), `decode` returns a top-level `DecodeError`.

#### CSV encode

Hand-written — no library. Each value is quoted with `"`, internal `"` doubled. Columns on the first row; one row per record. `encode` is synchronous for CSV.

#### XLSX encode

Loaded via `await import('exceljs')` only when `format === 'xlsx'`. The import is inside the function body so it is code-split by Vite and not included in the initial bundle.

## Data Flow

```
File bytes
  → Registry.resolve()      – picks plugin by byte signature
  → plugin.decode()         – returns DecodeResult (never throws)
  → UI renders table
  → user clicks Export
      → plugin.encode(result, 'csv' | 'xlsx')
          csv  → hand-written serialiser
          xlsx → dynamic import('exceljs') → workbook buffer
```

## Data Models

The DBF file is modelled as a typed structure with a small set of core shapes. `Row` maps field names to either a `FieldValue` or a `FieldError`, allowing corrupt cells to be flagged without losing the rest of the row. `Column` carries the abstract type (text/number/date/boolean/unknown) so the UI can render appropriate controls. `TableMeta` exposes record and field counts.

## Error Handling

- Truncated / empty buffer → top-level `DecodeError`.
- Bad field bytes → `FieldError` on that field; rest of row and all other rows are unaffected.
- Unknown field type code → `FieldError` for every cell in that column.
- ExcelJS import failure → the `encode` promise rejects; the UI surfaces the message.
- `decode` wraps its entire body in try/catch; any unexpected exception becomes a `DecodeError`.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — a formal statement about what the system should do.*

### Property 1: Decode never throws

*For any* `Uint8Array` input (including empty, random, or truncated bytes), calling `plugin.decode(bytes)` must return a `DecodeResult` and must never throw.

**Validates: Requirements 1.2, 5.1, 5.2**

### Property 2: Round-trip fidelity

*For any* valid DBF table (generated in code with varied row counts, field counts, and field types C/N/F/D/L), encoding to DBF bytes and then decoding must reproduce the original rows and columns exactly.

**Validates: Requirements 3.1, 6.1**

### Property 3: Deleted rows are preserved

*For any* generated DBF where a subset of rows carry deletion flag `0x2A`, all such rows must appear in the decoded result with `deleted === true` and must not be absent.

**Validates: Requirements 3.4**

### Property 4: Field-level fault isolation

*For any* valid DBF, overwriting a single field's bytes with corrupt data must yield a `DecodeSuccess` where that specific field holds a `FieldError`, while every other field in the same row and all other rows remain intact.

**Validates: Requirements 3.2**

### Property 5: Unknown type code → field error

*For any* DBF field descriptor whose type byte is not one of `C`, `N`, `F`, `D`, `L`, every cell in that column must carry a `FieldError` and no other column is affected.

**Validates: Requirements 3.3**

### Property 6: Registry selects by bytes, not name

*For any* byte array whose leading byte is a valid DBF version byte (`0x03` or `0x04`), `Registry.resolve()` must return the DBF plugin regardless of what filename was originally associated with the bytes.

**Validates: Requirements 2.1**

### Property 7: CSV round-trip

*For any* `DecodeSuccess` table (generated in code), encoding to CSV and re-parsing the output row-by-row must reproduce the original field string values without loss or corruption.

**Validates: Requirements 4.1**
