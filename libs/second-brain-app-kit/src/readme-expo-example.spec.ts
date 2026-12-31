import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';
import { CredentialResolver } from './index';
import { createExpoRepositoryRegistry } from './expo';

test('README Expo example executes real composition with caller-owned fakes', async () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const match =
    /### Executable Expo composition example\n\n```js\n([\s\S]*?)```/.exec(
      readme,
    );
  if (!match) throw new Error('README Expo example not found');

  const snippet = match[1]
    .replace(
      /import\s*\{[\s\S]*?\}\s*from '@anthonypena\/second-brain-app-kit';/,
      '',
    )
    .replace(
      /import\s*\{[\s\S]*?\}\s*from '@anthonypena\/second-brain-app-kit\/expo';/,
      '',
    );
  const results: unknown[] = [];
  await runInNewContext(snippet, {
    CredentialResolver,
    createExpoRepositoryRegistry,
    console: {
      log: (value: unknown) => {
        results.push(value);
      },
    },
  });

  expect(results).toEqual([
    { id: 'personal', reused: true, credentialsResolved: true },
  ]);
});
