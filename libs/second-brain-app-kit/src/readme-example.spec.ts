import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';
import {
  ConfigAdapter,
  CredentialResolver,
  MarkdownDocumentAdapter,
  RepositoryRegistry,
  decodeCanonicalConfig,
  encodeCanonicalConfig,
} from './index';

test('README contract example executes with caller-owned fakes', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const match = /## Import and example\n\n```js\n([\s\S]*?)```/.exec(readme);
  if (!match) throw new Error('README JavaScript example not found');

  const snippet = match[1].replace(
    /import\s*\{[\s\S]*?\}\s*from '@anthonypena\/second-brain-app-kit';/,
    '',
  );
  const results: unknown[] = [];
  runInNewContext(snippet, {
    ConfigAdapter,
    MarkdownDocumentAdapter,
    console: {
      log: (value: unknown) => {
        results.push(value);
      },
    },
  });

  expect(results).toEqual([
    { ok: true, value: { source: 'canvas' } },
    { ok: true, value: 'canvas' },
    { source: 'source', path: 'year.md' },
    null,
    {
      id: 'language',
      label: 'settings.general.title',
      preferenceKey: 'preferences.language',
      metadata: { options: ['system', 'fr', 'en'] },
    },
  ]);
});

test('README canonical codec example round-trips unknown preferences', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const match = /### Executable codec example\n\n```js\n([\s\S]*?)```/.exec(
    readme,
  );
  if (!match) throw new Error('README codec example not found');

  const snippet = match[1].replace(
    /import\s*\{[\s\S]*?\}\s*from '@anthonypena\/second-brain-app-kit';/,
    '',
  );
  const results: unknown[] = [];
  runInNewContext(snippet, {
    decodeCanonicalConfig,
    encodeCanonicalConfig,
    console: {
      log: (value: unknown) => {
        results.push(value);
      },
    },
  });

  expect(results).toEqual([
    {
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
      preferences: { language: 'fr', futureExtension: { preserve: true } },
    },
  ]);
});

test('README registry example executes lookup, resolution and sync-all behavior', async () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const match = /### Executable registry example\n\n```js\n([\s\S]*?)```/.exec(
    readme,
  );
  if (!match) throw new Error('README registry example not found');

  const snippet = match[1].replace(
    /import\s*\{[\s\S]*?\}\s*from '@anthonypena\/second-brain-app-kit';/,
    '',
  );
  const results: unknown[] = [];
  await runInNewContext(snippet, {
    CredentialResolver,
    RepositoryRegistry,
    console: {
      log: (value: unknown) => {
        results.push(value);
      },
    },
  });

  expect(results).toEqual([
    {
      shared: true,
      paths: ['books', 'notes'],
      missing: 'not-found',
      factoryCallsAfterLookups: 1,
      syncAll: {
        personal: { ok: true, value: { ok: false, error: 'conflict' } },
        shared: { ok: true, value: { ok: true, result: 'up-to-date' } },
      },
      operations: [
        {
          repositoryId: 'personal',
          branch: 'trunk',
          remoteName: 'upstream',
          remoteNameMatched: true,
          credentialsMatched: true,
        },
        {
          repositoryId: 'shared',
          branch: 'main',
          remoteName: 'upstream',
          remoteNameMatched: true,
          credentialsMatched: true,
        },
      ],
      resolverCalls: [
        ['personal', 'personal-pat'],
        ['shared', 'shared-pat'],
      ],
    },
  ]);
});
