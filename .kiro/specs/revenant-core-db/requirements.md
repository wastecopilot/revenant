# Requirements Document

## Introduction

Revenant is a browser application that revives old computer file formats. This spec covers the core engine and the first format plugin: a FormatPlugin interface, a byte-signature-based plugin registry, and a dBASE (.DBF) plugin that decodes database files to rows and columns with metadata, and exports to CSV and XLSX. All sample data is generated in code, parsing makes no network calls, and file contents are never logged.

## Glossary

- **Revenant**: The browser application providing format revival.
- **FormatPlugin**: An object implementing the plugin interface (id, name, extensions, detect, decode, encode).
- **Plugin Registry**: The component that inspects file bytes and selects a matching FormatPlugin.
- **DBF Plugin**: The FormatPlugin implementation for dBASE database files.
- **Decode Result**: A typed result containing table rows, columns, metadata (record count, field count), or a clear error.
- **Field Error**: An error attached to a single field of a row when that field's data is corrupt.

## Requirements

### Requirement 1: FormatPlugin Interface

**User Story:** As a developer, I want a standard FormatPlugin interface, so that format handlers can be added without changing the core engine.

#### Acceptance Criteria

1. THE Revenant engine SHALL define a FormatPlugin interface with the members id, name, extensions, detect(bytes), decode(bytes), and encode(data).
2. WHEN decode is called with any input, THE FormatPlugin SHALL return a typed Decode Result and SHALL NOT throw.
3. WHEN encode is called with decoded data, THE FormatPlugin SHALL return bytes in a modern export format (CSV or XLSX).

### Requirement 2: Plugin Registry Selection by Bytes

**User Story:** As a user, I want the correct plugin to be chosen from the file's content, so that renamed files still open correctly.

#### Acceptance Criteria

1. WHEN a file's bytes are provided, THE Plugin Registry SHALL select a plugin by inspecting the leading bytes and SHALL NOT use the filename or extension for selection.
2. IF no plugin's detect(bytes) matches the leading bytes, THEN THE Plugin Registry SHALL return a clear unsupported-format error.

### Requirement 3: DBF Decoding

**User Story:** As a user, I want .DBF files decoded into a table, so that I can view old database data in the browser.

#### Acceptance Criteria

1. WHEN valid DBF bytes are provided, THE DBF Plugin SHALL return all rows and columns plus metadata including record count and field count.
2. WHEN a field contains a corrupt value, THE DBF Plugin SHALL return the row with a field-level error for that column and SHALL preserve other rows and fields.
3. THE DBF Plugin SHALL support field type codes C (text), N (number), F (number), D (date), and L (logical/boolean) and SHALL produce a field-level error for any other field type code.
4. WHEN a row's deletion flag byte equals 0x2A, THE DBF Plugin SHALL include the row in the Decode Result with its deleted flag set to true and SHALL NOT drop the row.

### Requirement 4: Export to CSV and XLSX

**User Story:** As a user, I want decoded tables exported, so that I can use the data in modern tools.

#### Acceptance Criteria

1. THE DBF Plugin SHALL encode decoded tables to CSV using hand-written serialisation with no external library.
2. WHEN the user triggers an XLSX export, THE DBF Plugin SHALL load ExcelJS via a dynamic import and encode the decoded table to XLSX.

### Requirement 5: Robustness, Privacy, and Isolation

**User Story:** As a user, I want the app to survive any file and keep my data private, so that broken files never crash the session and my files never leave the browser.

#### Acceptance Criteria

1. WHEN decode receives random or truncated bytes, THE Revenant engine SHALL return a typed error result and SHALL NOT throw or crash.
2. IF a decode of random bytes completes, THEN THE Revenant engine SHALL produce either a valid Decode Result or an error result, never an invalid state.
3. WHILE parsing, encoding, or detecting, THE Revenant engine SHALL perform all work locally in the browser and SHALL NOT initiate network calls.
4. THE Revenant engine SHALL NOT write file contents to logs.
5. WHERE ExcelJS is used for XLSX export, THE Revenant engine SHALL load ExcelJS as a code-split dynamic import triggered only by an explicit export action and SHALL NOT load or execute it during parsing or detection.

### Requirement 6: Property-Based Tests with Generated Data

**User Story:** As a developer, I want property-based tests with in-code generated files, so that correctness is verified without external or copyrighted samples.

#### Acceptance Criteria

1. WHEN a DBF file is generated and encoded then decoded by the test, THE round-trip SHALL reproduce the original rows and columns exactly.
2. THE test suite SHALL generate all sample files in code and SHALL NOT read real or copyrighted files.
