/**
 * Entry-point barrel for the Revenant core engine.
 *
 * - Creates a singleton Registry instance.
 * - Registers the DBF plugin so it is available globally.
 * - Re-exports all core types and interfaces for consumers.
 */

import { Registry } from './registry';
import { dbfPlugin } from '../formats/dbf';

// ── Singleton registry ────────────────────────────────────────────────────────

export const registry = new Registry();
registry.register(dbfPlugin);

// ── Re-exports ────────────────────────────────────────────────────────────────

export type { FormatPlugin } from './plugin';
export type {
  FieldValue,
  FieldError,
  CellValue,
  Row,
  Column,
  TableMeta,
  DecodeSuccess,
  DecodeError,
  DecodeResult,
} from './types';
export { Registry } from './registry';
export type { ResolveResult } from './registry';
