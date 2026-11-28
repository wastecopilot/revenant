/**
 * Plugin Registry — selects a FormatPlugin by inspecting file bytes only.
 * The filename or extension is never consulted (Requirement 2.1).
 */
import type { DecodeError } from './types';
import type { FormatPlugin } from './plugin';

export type ResolveResult = { plugin: FormatPlugin } | DecodeError;

export class Registry {
  private plugins: FormatPlugin[] = [];

  /** Add a plugin to the registry. Later registrations are checked last. */
  register(plugin: FormatPlugin): void {
    this.plugins.push(plugin);
  }

  /**
   * Resolve the plugin that recognises these bytes.
   * Iterates in registration order and returns the first plugin whose
   * detect(bytes) returns true. If none match, returns a typed
   * DecodeError — never throws, never inspects filenames.
   */
  resolve(bytes: Uint8Array): ResolveResult {
    for (const plugin of this.plugins) {
      try {
        if (plugin.detect(bytes)) {
          return { plugin };
        }
      } catch {
        // A plugin's detect must be safe; if it throws we skip it
        // rather than letting a bad plugin crash the registry.
        continue;
      }
    }
    return { ok: false, reason: 'unsupported-format' };
  }
}
