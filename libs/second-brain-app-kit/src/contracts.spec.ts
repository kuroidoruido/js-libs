import { describe, expect, it, vi } from 'vitest';
import {
  ConfigAdapter,
  MarkdownDocumentAdapter,
  type ConfigResult,
  type SettingsSection,
} from './index';

class FakeConfigAdapter extends ConfigAdapter<string> {
  decode(source: string): ConfigResult<string> {
    return source.length > 0
      ? { ok: true, value: source }
      : {
          ok: false,
          error: {
            kind: 'invalid-field',
            path: 'value',
            message: 'Value must not be empty',
          },
        };
  }

  encode(value: string): ConfigResult<string> {
    return { ok: true, value };
  }
}

class FakeDocumentAdapter extends MarkdownDocumentAdapter<
  { readonly source: string; readonly path: string },
  (source: string) => string | null
> {
  readonly storage = { write: vi.fn() };

  parse(source: string, path: string) {
    return { source, path };
  }

  apply(source: string, command: (source: string) => string | null) {
    return command(source);
  }
}

describe('application ports', () => {
  it('decodes and encodes through discriminated config results', () => {
    const adapter = new FakeConfigAdapter();

    expect(adapter.decode('canonical')).toEqual({
      ok: true,
      value: 'canonical',
    });
    expect(adapter.encode('canonical')).toEqual({
      ok: true,
      value: 'canonical',
    });
    expect(adapter.decode('')).toEqual({
      ok: false,
      error: {
        kind: 'invalid-field',
        path: 'value',
        message: 'Value must not be empty',
      },
    });
  });

  it('keeps document models and commands application-owned', () => {
    const adapter = new FakeDocumentAdapter();

    expect(adapter.parse('source', 'year.md')).toEqual({
      source: 'source',
      path: 'year.md',
    });
    expect(adapter.apply('source', (source) => `${source}+edit`)).toBe(
      'source+edit',
    );
  });

  it('preserves a rejected null edit without storage I/O or source substitution', () => {
    const adapter = new FakeDocumentAdapter();

    expect(adapter.apply('source', () => null)).toBeNull();
    expect(adapter.storage.write).not.toHaveBeenCalled();
  });

  it('exposes settings descriptors as UI-independent data', () => {
    const metadata = { options: ['system', 'fr', 'en'] as const };
    const section: SettingsSection<typeof metadata> = {
      id: 'language',
      label: 'settings.general.title',
      preferenceKey: 'preferences.language',
      metadata,
    };

    expect(section.id).toBe('language');
    expect(section.label).toBe('settings.general.title');
    expect(section.preferenceKey).toBe('preferences.language');
    expect(section.metadata).toBe(metadata);
    expect(section.metadata.options).toEqual(['system', 'fr', 'en']);
  });
});
