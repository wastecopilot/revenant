# Revenant – Project Structure

```
src/
  formats/       # One file per legacy format (e.g., dbf.ts, pcx.ts, wk1.ts, mod.ts)
  core/          # Plugin engine: format registry, file-type detection, renderer dispatch
  ui/            # Screens and components (viewer, dropzone, format list, etc.)
```

## Conventions
- **One file per format** in `src/formats/`. Each file exports a `parse` function and a `FormatResult` type.
- **Tests live next to the code**: `src/formats/dbf.test.ts` alongside `src/formats/dbf.ts`.
- **Sample files are generated in code**, not checked in. Use `fast-check` arbitraries to produce synthetic byte buffers that conform to each format's spec.
- **Every format parser must have property-based tests** using `fast-check`.
- Keep modules small and focused; avoid barrel files unless they meaningfully reduce import noise.

## Rules
- Never log or print file contents anywhere in `src/`
- Never use real or copyrighted sample files
- Never reference third-party brand names in UI strings
