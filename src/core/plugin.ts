/**
 * FormatPlugin interface — the contract every format handler implements.
 * Adding a new format never requires changing the core engine.
 */
import type { DecodeResult, DecodeSuccess } from './types';

export interface FormatPlugin {
  /** Unique identifier for the plugin, e.g. 'dbf'. */
  id: string;

  /** Human-readable format name, e.g. 'dBASE Database'. */
  name: string;

  /** File extensions this plugin can handle, e.g. ['.dbf']. */
  extensions: string[];

  /**
   * Inspect leading bytes to decide whether this plugin can decode the file.
   * Must be a cheap, pure check — no file system, no network, no filename use.
   */
  detect(bytes: Uint8Array): boolean;

  /**
   * Decode the file bytes into a typed result.
   * MUST never throw — all failures are returned as DecodeError.
   */
  decode(bytes: Uint8Array): DecodeResult;

  /**
   * Encode a previously decoded table to a modern export format.
   * 'csv' returns a string; 'xlsx' returns bytes (via dynamic import).
   */
  encode(result: DecodeSuccess, format: string): Promise<Uint8Array | string>;
}
