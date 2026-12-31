import { describe, expect, it } from 'vitest';
import {
  CanonicalConfigAdapter,
  decodeCanonicalConfig,
  encodeCanonicalConfig,
  type CanonicalConfig,
} from './index';

const minimalDocument = {
  version: 1,
  username: 'fixture-user',
  primaryRepository: 'personal',
  repositories: [
    {
      id: 'personal',
      url: 'https://example.invalid/fixture/repo.git',
      username: 'fixture-forge-user',
      credential: 'personal-pat',
    },
  ],
  projects: [{ repository: 'personal', path: 'books' }],
  credentials: [
    { id: 'personal-pat', ciphertext: 'FAKE_CIPHERTEXT_NOT_A_SECRET' },
  ],
  preferences: { language: 'fr' },
} as const;

describe('canonical configuration codec', () => {
  it('round-trips a minimal version-1 document with every required field', () => {
    const decoded = decodeCanonicalConfig(JSON.stringify(minimalDocument));

    expect(decoded).toEqual({ ok: true, value: minimalDocument });
    if (!decoded.ok) return;

    const encoded = encodeCanonicalConfig(decoded.value);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;

    expect(encoded.value.endsWith('\n')).toBe(true);
    expect(JSON.parse(encoded.value)).toEqual(minimalDocument);
  });

  it('exposes the canonical implementation through ConfigAdapter', () => {
    const adapter = new CanonicalConfigAdapter();
    const decoded = adapter.decode(JSON.stringify(minimalDocument));

    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(adapter.encode(decoded.value).ok).toBe(true);
  });

  it('rejects a missing required top-level field', () => {
    const document: Record<string, unknown> = { ...minimalDocument };
    delete document.username;

    expect(decodeCanonicalConfig(JSON.stringify(document))).toEqual({
      ok: false,
      error: {
        kind: 'missing-field',
        path: 'username',
        message: 'Missing required field username',
      },
    });
  });

  it('accepts typed canonical values during encode', () => {
    const value = minimalDocument as CanonicalConfig;
    expect(encodeCanonicalConfig(value).ok).toBe(true);
  });

  it('resolves two project paths against one repository', () => {
    const document = {
      ...minimalDocument,
      projects: [
        { repository: 'personal', path: 'books' },
        { repository: 'personal', path: 'notes' },
      ],
    };

    expect(decodeCanonicalConfig(JSON.stringify(document))).toEqual({
      ok: true,
      value: document,
    });
  });

  it('rejects duplicate repository ids at the second id', () => {
    const document = {
      ...minimalDocument,
      repositories: [
        minimalDocument.repositories[0],
        minimalDocument.repositories[0],
      ],
    };

    expect(decodeCanonicalConfig(JSON.stringify(document))).toEqual({
      ok: false,
      error: {
        kind: 'duplicate-id',
        path: 'repositories[1].id',
        message: 'Repository id must be unique',
      },
    });
  });

  it('rejects a dangling primary repository reference', () => {
    const document = { ...minimalDocument, primaryRepository: 'missing' };

    expect(decodeCanonicalConfig(JSON.stringify(document))).toEqual({
      ok: false,
      error: {
        kind: 'dangling-reference',
        path: 'primaryRepository',
        message: 'Primary repository must reference an existing repository',
      },
    });
  });

  it('rejects a dangling project repository reference', () => {
    const document = {
      ...minimalDocument,
      projects: [{ repository: 'missing', path: 'books' }],
    };

    expect(decodeCanonicalConfig(JSON.stringify(document))).toEqual({
      ok: false,
      error: {
        kind: 'dangling-reference',
        path: 'projects[0].repository',
        message: 'Project repository must reference an existing repository',
      },
    });
  });

  it('rejects a duplicate repository and path project identity', () => {
    const document = {
      ...minimalDocument,
      projects: [
        { repository: 'personal', path: 'books' },
        { repository: 'personal', path: 'books' },
      ],
    };

    expect(decodeCanonicalConfig(JSON.stringify(document))).toEqual({
      ok: false,
      error: {
        kind: 'duplicate-id',
        path: 'projects[1].path',
        message: 'Project repository and path must be unique',
      },
    });
  });

  it('reports required repository and project fields by path', () => {
    const missingUrl = {
      ...minimalDocument,
      repositories: [{ id: 'personal' }],
    };
    expect(decodeCanonicalConfig(JSON.stringify(missingUrl))).toEqual({
      ok: false,
      error: {
        kind: 'missing-field',
        path: 'repositories[0].url',
        message: 'Missing required field url',
      },
    });

    const invalidProjectPath = {
      ...minimalDocument,
      projects: [{ repository: 'personal', path: 42 }],
    };
    expect(decodeCanonicalConfig(JSON.stringify(invalidProjectPath))).toEqual({
      ok: false,
      error: {
        kind: 'invalid-field',
        path: 'projects[0].path',
        message: 'path must be a string',
      },
    });
  });

  it('preserves an opaque credential payload without interpreting it', () => {
    const document = {
      ...minimalDocument,
      credentials: [
        {
          id: 'personal-pat',
          ciphertext: 'FAKE_CIPHERTEXT_NOT_A_SECRET',
          algorithm: { name: 'FAKE_ALGORITHM', nested: { preserve: true } },
        },
      ],
    };
    const decoded = decodeCanonicalConfig(JSON.stringify(document));

    expect(decoded).toEqual({ ok: true, value: document });
    if (!decoded.ok) return;
    const encoded = encodeCanonicalConfig(decoded.value);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;
    expect(JSON.parse(encoded.value)).toEqual(document);
  });

  it('allows one credential to be shared by multiple repositories', () => {
    const first = minimalDocument.repositories[0];
    const document = {
      ...minimalDocument,
      repositories: [
        first,
        {
          ...first,
          id: 'shared',
          url: 'https://example.invalid/fixture/shared.git',
        },
      ],
      projects: [
        { repository: 'personal', path: 'books' },
        { repository: 'shared', path: 'notes' },
      ],
    };

    expect(decodeCanonicalConfig(JSON.stringify(document))).toEqual({
      ok: true,
      value: document,
    });
  });

  it('rejects a dangling repository credential reference', () => {
    const document = {
      ...minimalDocument,
      repositories: [
        { ...minimalDocument.repositories[0], credential: 'missing' },
      ],
    };

    expect(decodeCanonicalConfig(JSON.stringify(document))).toEqual({
      ok: false,
      error: {
        kind: 'dangling-reference',
        path: 'repositories[0].credential',
        message: 'Repository credential must reference an existing credential',
      },
    });
  });

  it('rejects duplicate credential ids', () => {
    const document = {
      ...minimalDocument,
      credentials: [
        minimalDocument.credentials[0],
        minimalDocument.credentials[0],
      ],
    };

    expect(decodeCanonicalConfig(JSON.stringify(document))).toEqual({
      ok: false,
      error: {
        kind: 'duplicate-id',
        path: 'credentials[1].id',
        message: 'Credential id must be unique',
      },
    });
  });

  it('preserves nested unknown fields, descriptor metadata and array order', () => {
    const firstRepository = {
      ...minimalDocument.repositories[0],
      futureRepository: { nested: { preserve: true } },
    };
    const document = {
      ...minimalDocument,
      futureRoot: { nested: { preserve: true } },
      repositories: [
        firstRepository,
        {
          ...firstRepository,
          id: 'shared',
          url: 'https://example.invalid/fixture/shared.git',
          credential: 'shared-pat',
        },
      ],
      projects: [
        {
          ...minimalDocument.projects[0],
          futureProject: { nested: { preserve: true } },
        },
        { repository: 'shared', path: 'notes', futureProject: { order: 2 } },
      ],
      credentials: [
        {
          ...minimalDocument.credentials[0],
          futureCredential: { nested: { preserve: true } },
        },
        {
          id: 'shared-pat',
          ciphertext: 'FAKE_SHARED_CIPHERTEXT_NOT_A_SECRET',
          futureCredential: { order: 2 },
        },
      ],
      preferences: {
        language: 'fr',
        futurePreferences: { nested: { preserve: true } },
        settingsDescriptor: {
          id: 'language',
          label: 'settings.general.title',
          preferenceKey: 'preferences.language',
          metadata: { options: ['system', 'fr', 'en'] },
        },
      },
    };
    const decoded = decodeCanonicalConfig(JSON.stringify(document));

    expect(decoded).toEqual({ ok: true, value: document });
    if (!decoded.ok) return;
    const encoded = encodeCanonicalConfig(decoded.value);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;

    const roundTripped = JSON.parse(encoded.value) as CanonicalConfig;
    expect(roundTripped).toEqual(document);
    expect(
      roundTripped.repositories.map((repository) => repository.id),
    ).toEqual(['personal', 'shared']);
    expect(roundTripped.projects.map((project) => project.path)).toEqual([
      'books',
      'notes',
    ]);
    expect(roundTripped.credentials.map((credential) => credential.id)).toEqual(
      ['personal-pat', 'shared-pat'],
    );
  });

  it('preserves different application-owned preference shapes', () => {
    const documents = [
      {
        ...minimalDocument,
        preferences: {
          language: 'fr',
          colors: { type: { roman: '#112233' } },
        },
      },
      {
        ...minimalDocument,
        preferences: {
          theme: 'dark',
          nested: { enabled: true },
          list: [1, 2],
        },
      },
    ];

    for (const document of documents) {
      const decoded = decodeCanonicalConfig(JSON.stringify(document));
      expect(decoded).toEqual({ ok: true, value: document });
      if (!decoded.ok) continue;
      const encoded = encodeCanonicalConfig(decoded.value);
      expect(encoded.ok).toBe(true);
      if (!encoded.ok) continue;
      expect(JSON.parse(encoded.value)).toEqual(document);
    }
  });

  it('distinguishes missing and unsupported versions', () => {
    const missing: Record<string, unknown> = { ...minimalDocument };
    delete missing.version;
    expect(decodeCanonicalConfig(JSON.stringify(missing))).toEqual({
      ok: false,
      error: {
        kind: 'missing-field',
        path: 'version',
        message: 'Missing required field version',
      },
    });

    expect(
      decodeCanonicalConfig(JSON.stringify({ ...minimalDocument, version: 2 })),
    ).toEqual({
      ok: false,
      error: {
        kind: 'unsupported-version',
        path: 'version',
        message: 'Only configuration version 1 is supported',
      },
    });
  });

  it('returns safe errors for invalid JSON and malformed known fields', () => {
    expect(decodeCanonicalConfig('{not json')).toEqual({
      ok: false,
      error: {
        kind: 'invalid-json',
        path: '$',
        message: 'Configuration must be valid JSON',
      },
    });
    expect(decodeCanonicalConfig('[]')).toEqual({
      ok: false,
      error: {
        kind: 'invalid-document',
        path: '$',
        message: 'Configuration must be a JSON object',
      },
    });

    const invalidId = {
      ...minimalDocument,
      repositories: [{ ...minimalDocument.repositories[0], id: 42 }],
    };
    expect(decodeCanonicalConfig(JSON.stringify(invalidId))).toEqual({
      ok: false,
      error: {
        kind: 'invalid-field',
        path: 'repositories[0].id',
        message: 'id must be a string',
      },
    });
  });

  it('never serializes credential payloads into validation errors', () => {
    const document = {
      ...minimalDocument,
      credentials: [
        {
          id: 42,
          ciphertext: 'FAKE_CIPHERTEXT_NOT_A_SECRET',
          algorithm: 'FAKE_ALGORITHM_NOT_A_SECRET',
        },
      ],
    };
    const result = decodeCanonicalConfig(JSON.stringify(document));

    expect(result).toEqual({
      ok: false,
      error: {
        kind: 'invalid-field',
        path: 'credentials[0].id',
        message: 'id must be a string',
      },
    });
    expect(JSON.stringify(result)).not.toContain(
      'FAKE_CIPHERTEXT_NOT_A_SECRET',
    );
    expect(JSON.stringify(result)).not.toContain('FAKE_ALGORITHM_NOT_A_SECRET');

    const missingVersion: Record<string, unknown> = { ...document };
    delete missingVersion.version;
    const missingResult = decodeCanonicalConfig(JSON.stringify(missingVersion));
    expect(JSON.stringify(missingResult)).not.toContain(
      'FAKE_CIPHERTEXT_NOT_A_SECRET',
    );
  });

  it('validates encode input and serialization failures without leaking input', () => {
    const missing: Record<string, unknown> = { ...minimalDocument };
    delete missing.version;
    expect(
      encodeCanonicalConfig(missing as unknown as CanonicalConfig),
    ).toEqual({
      ok: false,
      error: {
        kind: 'missing-field',
        path: 'version',
        message: 'Missing required field version',
      },
    });

    const cyclic: Record<string, unknown> = { ...minimalDocument };
    cyclic.self = cyclic;
    const result = encodeCanonicalConfig(cyclic as unknown as CanonicalConfig);
    expect(result).toEqual({
      ok: false,
      error: {
        kind: 'invalid-json',
        path: '$',
        message: 'Configuration must be JSON-serializable',
      },
    });
    expect(JSON.stringify(result)).not.toContain(
      'FAKE_CIPHERTEXT_NOT_A_SECRET',
    );
  });
});
