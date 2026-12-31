import { ConfigAdapter, type ConfigResult } from './contracts';

export interface JsonObject {
  readonly [key: string]: unknown;
}

export interface CredentialEnvelope extends JsonObject {
  readonly id: string;
}

export interface RepositoryConfig extends JsonObject {
  readonly id: string;
  readonly url: string;
  readonly username: string;
  readonly credential: string;
}

export interface ProjectConfig extends JsonObject {
  readonly repository: string;
  readonly path: string;
}

export interface CanonicalConfig extends JsonObject {
  readonly version: 1;
  readonly username: string;
  readonly primaryRepository: string;
  readonly repositories: readonly RepositoryConfig[];
  readonly projects: readonly ProjectConfig[];
  readonly credentials: readonly CredentialEnvelope[];
  readonly preferences: JsonObject;
}

const requiredFields = [
  'version',
  'username',
  'primaryRepository',
  'repositories',
  'projects',
  'credentials',
  'preferences',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function failure(
  kind: string,
  path: string,
  message: string,
): ConfigResult<never> {
  return { ok: false, error: { kind, path, message } };
}

function requiredString(
  record: Record<string, unknown>,
  field: string,
  path: string,
): ConfigResult<string> {
  if (!hasOwn(record, field)) {
    return failure('missing-field', path, `Missing required field ${field}`);
  }
  if (typeof record[field] !== 'string') {
    return failure('invalid-field', path, `${field} must be a string`);
  }
  return { ok: true, value: record[field] as string };
}

function validateCanonicalDocument(
  value: unknown,
): ConfigResult<CanonicalConfig> {
  if (!isRecord(value)) {
    return failure(
      'invalid-document',
      '$',
      'Configuration must be a JSON object',
    );
  }

  for (const field of requiredFields) {
    if (!hasOwn(value, field)) {
      return failure('missing-field', field, `Missing required field ${field}`);
    }
  }

  if (typeof value.version !== 'number') {
    return failure('invalid-field', 'version', 'Version must be a number');
  }
  if (value.version !== 1) {
    return failure(
      'unsupported-version',
      'version',
      'Only configuration version 1 is supported',
    );
  }
  if (typeof value.username !== 'string') {
    return failure('invalid-field', 'username', 'Username must be a string');
  }
  if (typeof value.primaryRepository !== 'string') {
    return failure(
      'invalid-field',
      'primaryRepository',
      'Primary repository must be a string',
    );
  }
  if (!Array.isArray(value.repositories)) {
    return failure(
      'invalid-field',
      'repositories',
      'Repositories must be an array',
    );
  }
  if (!Array.isArray(value.projects)) {
    return failure('invalid-field', 'projects', 'Projects must be an array');
  }
  if (!Array.isArray(value.credentials)) {
    return failure(
      'invalid-field',
      'credentials',
      'Credentials must be an array',
    );
  }
  if (!isRecord(value.preferences)) {
    return failure(
      'invalid-field',
      'preferences',
      'Preferences must be a JSON object',
    );
  }

  const repositories = value.repositories as unknown[];
  const repositoryIds = new Set<string>();
  for (const [index, repository] of repositories.entries()) {
    const path = `repositories[${index}]`;
    if (!isRecord(repository)) {
      return failure('invalid-field', path, 'Repository must be an object');
    }

    const id = requiredString(repository, 'id', `${path}.id`);
    if (!id.ok) return id;
    const url = requiredString(repository, 'url', `${path}.url`);
    if (!url.ok) return url;
    const username = requiredString(repository, 'username', `${path}.username`);
    if (!username.ok) return username;
    const credential = requiredString(
      repository,
      'credential',
      `${path}.credential`,
    );
    if (!credential.ok) return credential;

    if (repositoryIds.has(id.value)) {
      return failure(
        'duplicate-id',
        `${path}.id`,
        'Repository id must be unique',
      );
    }
    repositoryIds.add(id.value);
  }

  if (!repositoryIds.has(value.primaryRepository)) {
    return failure(
      'dangling-reference',
      'primaryRepository',
      'Primary repository must reference an existing repository',
    );
  }

  const projects = value.projects as unknown[];
  const projectKeys = new Set<string>();
  for (const [index, project] of projects.entries()) {
    const path = `projects[${index}]`;
    if (!isRecord(project)) {
      return failure('invalid-field', path, 'Project must be an object');
    }

    const repository = requiredString(
      project,
      'repository',
      `${path}.repository`,
    );
    if (!repository.ok) return repository;
    const projectPath = requiredString(project, 'path', `${path}.path`);
    if (!projectPath.ok) return projectPath;

    if (!repositoryIds.has(repository.value)) {
      return failure(
        'dangling-reference',
        `${path}.repository`,
        'Project repository must reference an existing repository',
      );
    }

    const key = JSON.stringify([repository.value, projectPath.value]);
    if (projectKeys.has(key)) {
      return failure(
        'duplicate-id',
        `${path}.path`,
        'Project repository and path must be unique',
      );
    }
    projectKeys.add(key);
  }

  const credentials = value.credentials as unknown[];
  const credentialIds = new Set<string>();
  for (const [index, credential] of credentials.entries()) {
    const path = `credentials[${index}]`;
    if (!isRecord(credential)) {
      return failure('invalid-field', path, 'Credential must be an object');
    }

    const id = requiredString(credential, 'id', `${path}.id`);
    if (!id.ok) return id;
    if (credentialIds.has(id.value)) {
      return failure(
        'duplicate-id',
        `${path}.id`,
        'Credential id must be unique',
      );
    }
    credentialIds.add(id.value);
  }

  for (const [index, repository] of repositories.entries()) {
    if (!isRecord(repository)) {
      return failure(
        'invalid-field',
        `repositories[${index}]`,
        'Repository must be an object',
      );
    }
    const credential = requiredString(
      repository,
      'credential',
      `repositories[${index}].credential`,
    );
    if (!credential.ok) return credential;
    if (!credentialIds.has(credential.value)) {
      return failure(
        'dangling-reference',
        `repositories[${index}].credential`,
        'Repository credential must reference an existing credential',
      );
    }
  }

  return { ok: true, value: value as CanonicalConfig };
}

export function decodeCanonicalConfig(
  source: string,
): ConfigResult<CanonicalConfig> {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return failure('invalid-json', '$', 'Configuration must be valid JSON');
  }
  return validateCanonicalDocument(value);
}

export function encodeCanonicalConfig(
  value: CanonicalConfig,
): ConfigResult<string> {
  const validated = validateCanonicalDocument(value);
  if (!validated.ok) return validated;

  try {
    const serialized = JSON.stringify(validated.value, null, 2);
    if (typeof serialized !== 'string') {
      return failure(
        'invalid-json',
        '$',
        'Configuration must be JSON-serializable',
      );
    }
    return { ok: true, value: `${serialized}\n` };
  } catch {
    return failure(
      'invalid-json',
      '$',
      'Configuration must be JSON-serializable',
    );
  }
}

export class CanonicalConfigAdapter extends ConfigAdapter<CanonicalConfig> {
  decode(source: string): ConfigResult<CanonicalConfig> {
    return decodeCanonicalConfig(source);
  }

  encode(value: CanonicalConfig): ConfigResult<string> {
    return encodeCanonicalConfig(value);
  }
}
