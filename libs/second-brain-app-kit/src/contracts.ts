export interface ConfigCodecError {
  readonly kind: string;
  readonly path: string;
  readonly message: string;
}

export type ConfigResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ConfigCodecError };

/** Application-owned configuration decoding and encoding contract. */
export abstract class ConfigAdapter<T> {
  abstract decode(source: string): ConfigResult<T>;
  abstract encode(value: T): ConfigResult<string>;
}

/** Application-owned document model and command contract. */
export abstract class MarkdownDocumentAdapter<TModel, TCommand> {
  abstract parse(source: string, path: string): TModel;
  abstract apply(source: string, command: TCommand): string | null;
}

/** UI-independent settings section metadata. */
export interface SettingsSection<TMetadata = Record<string, unknown>> {
  readonly id: string;
  readonly label: string;
  readonly preferenceKey: string;
  readonly metadata: TMetadata;
}
