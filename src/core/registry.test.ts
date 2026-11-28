/**
 * Tests for the plugin Registry — byte-only plugin selection.
 *
 * Validates: Requirements 2.1 (selection by content, never filename)
 *
 * Test 1 (unit): known signature bytes resolve / reject correctly.
 * Test 2 (property): non-DBF first byte → never selects the DBF plugin.
 * Test 3 (property): DBF first byte → always selects the DBF plugin.
 */

import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { Registry } from './registry';
import type { ResolveResult } from './registry';
import { dbfPlugin } from '../formats/dbf';

/** Fresh registry per test — never use the shared singleton. */
function freshRegistry(): Registry {
  const reg = new Registry();
  reg.register(dbfPlugin);
  return reg;
}

/** Type-guard: true when resolve returned a matched plugin. */
function isMatch(r: ResolveResult): r is { plugin: (typeof dbfPlugin) } {
  return 'plugin' in r;
}

// ── Test 1: unit cases for signature bytes ────────────────────────────────────

describe('Registry — signature byte selection (unit)', () => {
  it('bytes[0] === 0x03 resolves to the DBF plugin', () => {
    const reg = freshRegistry();
    const bytes = new Uint8Array([0x03, 0x00, 0x00, 0x00]);
    const result = reg.resolve(bytes);
    expect(isMatch(result)).toBe(true);
    if (isMatch(result)) {
      expect(result.plugin.id).toBe('dbf');
    }
  });

  it('bytes[0] === 0x04 resolves to the DBF plugin', () => {
    const reg = freshRegistry();
    const bytes = new Uint8Array([0x04, 0x00, 0x00, 0x00]);
    const result = reg.resolve(bytes);
    expect(isMatch(result)).toBe(true);
    if (isMatch(result)) {
      expect(result.plugin.id).toBe('dbf');
    }
  });

  it('bytes[0] === 0x00 returns unsupported-format DecodeError', () => {
    const reg = freshRegistry();
    const bytes = new Uint8Array([0x00, 0x01, 0x02, 0x03]);
    const result = reg.resolve(bytes);
    expect(isMatch(result)).toBe(false);
    if (!isMatch(result)) {
      expect(result.ok).toBe(false);
      expect(result.reason).toBe('unsupported-format');
    }
  });
});

// ── Test 2: property — non-DBF first byte never selects DBF ───────────────────

describe('Registry — property: byte-only selection (reject)', () => {
  it('any buffer whose first byte is not 0x03/0x04 resolves to ok: false', () => {
    const reg = freshRegistry();
    fc.assert(
      fc.property(
        fc
          .uint8Array({ minLength: 1, maxLength: 256 })
          .filter((b) => b[0] !== 0x03 && b[0] !== 0x04),
        (bytes) => {
          const result = reg.resolve(bytes);
          // The DBF plugin must never be selected — regardless of the
          // remaining bytes, which may even contain valid DBF-looking data.
          expect(isMatch(result)).toBe(false);
          if (!isMatch(result)) {
            expect(result.reason).toBe('unsupported-format');
          }
        }
      ),
      { numRuns: 200 }
    );
  });
});

// ── Test 3: property — DBF first byte always selects DBF ─────────────────────

describe('Registry — property: byte-only selection (accept)', () => {
  it('any buffer whose first byte is 0x03 or 0x04 resolves to the DBF plugin', () => {
    const reg = freshRegistry();
    fc.assert(
      fc.property(
        fc.oneof(fc.constant(0x03), fc.constant(0x04)),
        fc.uint8Array({ maxLength: 256 }),
        (firstByte, rest) => {
          const bytes = new Uint8Array([firstByte, ...rest]);
          const result = reg.resolve(bytes);
          expect(isMatch(result)).toBe(true);
          if (isMatch(result)) {
            expect(result.plugin.id).toBe('dbf');
          }
        }
      ),
      { numRuns: 200 }
    );
  });
});
