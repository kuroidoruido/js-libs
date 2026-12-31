import type { CanonicalConfig } from '../config-codec';

/**
 * Synthetic configuration used by tests only. URLs use the reserved .invalid
 * TLD and credential envelopes contain explicit fake markers, never secrets.
 */
export const multiRepositoryConfig = {
  version: 1,
  username: 'fake-user',
  credentials: [
    {
      id: 'personal-pat',
      type: 'pat',
      data: { token: 'fake-personal-token' },
    },
    {
      id: 'shared-pat',
      type: 'pat',
      data: { token: 'fake-shared-token' },
    },
  ],
  repositories: [
    {
      id: 'personal',
      url: 'https://example.invalid/personal.git',
      username: 'fake-user',
      credential: 'personal-pat',
    },
    {
      id: 'shared',
      url: 'https://example.invalid/shared.git',
      username: 'fake-user',
      credential: 'shared-pat',
    },
  ],
  primaryRepository: 'personal',
  projects: [
    { name: 'Books', repository: 'personal', path: 'books' },
    { name: 'Notes', repository: 'personal', path: 'notes' },
    { name: 'Shared notes', repository: 'shared', path: 'notes' },
  ],
  preferences: {
    theme: 'dark',
    nested: { enabled: true },
  },
  applicationSpecific: {
    futureField: { preserved: true },
  },
} as const satisfies CanonicalConfig;
