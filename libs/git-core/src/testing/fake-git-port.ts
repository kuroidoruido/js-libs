/* eslint-disable @typescript-eslint/no-unused-vars -- no-op fake methods preserve the abstract GitPort call signatures. */
import type {
  Commit,
  CommitAuthor,
  Credentials,
  FetchOptions,
  RemoteCommandOptions,
  ServerRef,
  StatusRow,
} from '../contracts';
import { GitPort } from '../contracts';

/** Configurable no-op port for colocated tests; individual methods can be replaced by spies. */
export class FakeGitPort extends GitPort {
  async listServerRefs(
    _url: string,
    _creds: Credentials,
  ): Promise<ServerRef[]> {
    return [];
  }

  async initRepo(_defaultBranch: string): Promise<void> {}
  async addRemote(
    _url: string,
    _options?: RemoteCommandOptions,
  ): Promise<void> {}
  async fetch(
    _ref: string,
    _creds: Credentials,
    _options?: FetchOptions,
  ): Promise<void> {}
  async push(
    _ref: string,
    _creds: Credentials,
    _options?: RemoteCommandOptions,
  ): Promise<void> {}

  async listRefs(_filepath: string): Promise<string[]> {
    return [];
  }

  async resolveRef(_ref: string): Promise<string> {
    return 'oid';
  }

  async resolveRefOrNull(_ref: string): Promise<string | null> {
    return null;
  }

  async writeRef(
    _ref: string,
    _value: string,
    _options?: { readonly symbolic?: boolean; readonly force?: boolean },
  ): Promise<void> {}
  async checkout(_ref: string): Promise<void> {}

  async currentBranch(): Promise<string | null> {
    return null;
  }

  async findMergeBase(_oids: readonly [string, string]): Promise<string[]> {
    return [];
  }

  async log(_ref: string): Promise<Commit[]> {
    return [];
  }

  async cherryPick(_oid: string): Promise<void> {}

  async statusMatrix(): Promise<StatusRow[]> {
    return [];
  }

  async addFile(_filepath: string): Promise<void> {}
  async removeFile(_filepath: string): Promise<void> {}
  async commit(_message: string, _author: CommitAuthor): Promise<void> {}
}
