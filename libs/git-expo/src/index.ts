/**
 * `@anthonypena/git-expo` pure root entry point.
 *
 * Everything exported here is importable under bare Node with no Expo or
 * React Native runtime and no module mocks: URI/path helpers, the
 * parameterized path factory, and the filesystem-error/stats helpers. The
 * Expo-dependent factories live in the `@anthonypena/git-expo/fs` and
 * `@anthonypena/git-expo/git` subpath exports.
 */
export * from './paths';
export * from './fs-helpers';
