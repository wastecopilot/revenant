# Implementation Plan: Revenant Core Engine + DBF Plugin

## Overview

Eight tasks that build the core engine and DBF plugin incrementally: shared types → registry → DBF decoder → encoders → property tests → wiring.

## Tasks

- [x] 0. Set up minimal project skeleton
  - Scaffold a Vite + React + TypeScript project (`npm create vite`)
  - Install and configure Tailwind CSS
  - Install Vitest and fast-check; add a `"test": "vitest --run"` script to `package.json`
  - Add `tsconfig.json` with strict mode enabled
  - No application screens — just the bare project structure
  - _Requirements: 1.1_

- [x] 1. Create core types and FormatPlugin interface
  - Write `src/core/types.ts`: `FieldValue`, `FieldError`, `Row` (with `deleted: boolean`), `Column`, `TableMeta`, `DecodeSuccess`, `DecodeError`, `DecodeResult`
  - Write `src/core/plugin.ts`: `FormatPlugin` interface with `id`, `name`, `extensions`, `detect(bytes)`, `decode(bytes)`, `encode(result, format)`
  - _Requirements: 1.1_

- [x] 2. Implement plugin registry
  - Write `src/core/registry.ts`: `Registry` class with `register(plugin)` and `resolve(bytes)`
  - `resolve` iterates plugins, calls `detect(bytes)`, returns the first match or `DecodeError { ok: false, reason: 'unsupported-format' }` — no filename inspection
  - _Requirements: 2.1, 2.2_

- [x] 3. Implement DBF decoder (`src/formats/dbf.ts` — detect + decode only)
  - `detect`: return `true` when `bytes[0]` is `0x03` or `0x04`
  - `decode`: parse dBASE III/IV header (record count, header size, record size), field descriptor array (name, type, length), and data records
  - Support field type codes `C`, `N`, `F`, `D`, `L`; produce `FieldError` for any other type code
  - Set `deleted: true` on rows whose deletion flag byte is `0x2A`; never drop deleted rows
  - Wrap the full body in try/catch — truncated or random bytes return `DecodeError`, never throw
  - _Requirements: 1.2, 3.1, 3.2, 3.3, 3.4, 5.1_

- [x] 4. Add CSV and XLSX encoders to the DBF plugin
  - **CSV** (`format === 'csv'`): hand-written — quote every value with `"`, double internal `"`, first row is column headers, one row per record; no library
  - **XLSX** (`format === 'xlsx'`): `await import('exceljs')` inside the function body (Vite code-splits it); build a workbook and return a `Uint8Array` buffer
  - `encode` must never trigger the ExcelJS import during `detect` or `decode`
  - _Requirements: 1.3, 4.1, 4.2, 5.3, 5.5_

- [x] 5. Register the DBF plugin and wire entry point
  - In `src/core/index.ts` (or the app entry), create a `Registry` instance, call `registry.register(dbfPlugin)`, and export the registry
  - _Requirements: 2.1_

- [x] 6. Write unit tests for DBF decoding (`src/formats/dbf.test.ts`)
  - Build a synthetic DBF buffer in code; assert decoded columns, row values, `meta.recordCount`, `meta.fieldCount`
  - Assert a row with deletion flag `0x2A` has `deleted === true` and is present in results
  - Assert a field with an unknown type code produces `FieldError` on that cell only
  - Assert a truncated buffer returns `DecodeError` (not a throw)
  - _Requirements: 3.1, 3.2, 3.3, 3.4_

- [x] 7. Write fast-check property-based tests (`src/formats/dbf.test.ts` and `src/core/registry.test.ts`)
  - Set up fast-check (`import fc from 'fast-check'`) and a DBF byte-buffer generator that produces valid synthetic DBF files in code
  - Implement each property below as its own sub-task
  - _Requirements: 6.2_

- [x] 7.1 Write property test: decode-never-throws (Property 1)
  - **Property 1: Decode never throws**
  - **Validates: Requirements 1.2, 5.1, 5.2**

- [x] 7.2 Write property test: round-trip fidelity (Property 2)
  - **Property 2: Round-trip fidelity**
  - **Validates: Requirements 3.1, 6.1**

- [x] 7.3 Write property test: deleted-row preservation (Property 3)
  - **Property 3: Deleted rows are preserved**
  - **Validates: Requirements 3.4**

- [x] 7.4 Write property test: registry byte-only selection (Property 6)
  - **Property 6: Registry selects by bytes, not name**
  - **Validates: Requirements 2.1**

- [x] 8. Final checkpoint
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP (no tasks currently carry this marker)
- All sample data must be generated in code (fast-check arbitraries or inline byte arrays) — no real or copyrighted files
- `decode` must never make network calls and must never log file contents
- The ExcelJS import must live inside the `encode` function body so Vite code-splits it out of the initial bundle

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["0"] },
    { "id": 1, "tasks": ["1"] },
    { "id": 2, "tasks": ["2"] },
    { "id": 3, "tasks": ["3"] },
    { "id": 4, "tasks": ["4"] },
    { "id": 5, "tasks": ["5"] },
    { "id": 6, "tasks": ["6"] },
    { "id": 7, "tasks": ["7.1", "7.2", "7.3", "7.4"] },
    { "id": 8, "tasks": ["8"] }
  ]
}
```
