import { access } from 'node:fs/promises';
import { afterEach, expect, test } from 'vitest';
import {
  PhaseGate,
  startSmartHttpFixture,
  type SmartHttpFixture,
  type SmartHttpFixtureHooks,
} from './smart-http-fixture';

// Failure-injection and race coverage for the fixture's failure-atomic,
// retryable cleanup. Phase evidence comes from explicit deferred handshakes
// (PhaseGate), never from sleeps or polling. Every test asserts that no
// process or temporary directory is left behind, and a tracked afterEach
// guarantees teardown even when an assertion fails. Requires the system Git
// (git http-backend).

const fixtures: SmartHttpFixture[] = [];

async function track(
  options: Parameters<typeof startSmartHttpFixture>[0] = {},
): Promise<SmartHttpFixture> {
  const fixture = await startSmartHttpFixture(options);
  fixtures.push(fixture);
  return fixture;
}

afterEach(async () => {
  // Teardown safety net: stop every fixture created by the test, even when an
  // assertion failed mid-test. Already-stopped fixtures are latched no-ops.
  // Any paused phase gate is released first so stop() cannot hang on it.
  for (const gate of pendingGates.splice(0)) gate.releaseNow();
  const results = await Promise.allSettled(
    fixtures.splice(0).map((fixture) => fixture.stop()),
  );
  const failures = results.flatMap((result) =>
    result.status === 'rejected' ? [result.reason] : [],
  );
  if (failures.length > 0) {
    throw new AggregateError(failures, 'cleanup.spec teardown failed');
  }
});

/** Gates created by a test, released by the afterEach teardown safety net. */
const pendingGates: PhaseGate[] = [];

function gate(): PhaseGate {
  const g = new PhaseGate();
  pendingGates.push(g);
  return g;
}

async function expectAggregateError(
  promise: Promise<unknown>,
  part: string,
): Promise<void> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(AggregateError);
    const errors = (err as AggregateError).errors as unknown[];
    expect(errors.map(String).join('\n')).toContain(part);
    return;
  }
  throw new Error('Expected the cleanup to reject with an AggregateError');
}

function postUploadPack(fixture: SmartHttpFixture): Promise<unknown> {
  return fetch(`${fixture.url}/git-upload-pack`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-git-upload-pack-request' },
    body: new Uint8Array([48, 48, 48, 48]),
  }).then(
    () => 'completed' as const,
    (err: unknown) => err,
  );
}

test('stop aggregates an injected remove-root failure, still attempts every cleanup, and retries', async () => {
  const fixture = await track({ injectCleanupFailure: 'remove-root' });
  const rootDir = fixture.rootDir;
  await expect(access(rootDir)).resolves.toBeUndefined();

  await expectAggregateError(fixture.stop(), 'remove-root');

  // Every cleanup step was attempted despite the failure: the server is down…
  await expect(fetch(fixture.url)).rejects.toThrow();
  // …but the failed step left the root in place, and stop() is not latched.
  await expect(access(rootDir)).resolves.toBeUndefined();
  expect(fixture.activeChildren).toBe(0);

  // Retry succeeds and removes the root…
  await expect(fixture.stop()).resolves.toBeUndefined();
  await expect(access(rootDir)).rejects.toThrow();
  // …and a further call is a latched no-op.
  await expect(fixture.stop()).resolves.toBeUndefined();
});

test('stop aggregates an injected server-close failure but still removes the root, and retries', async () => {
  const fixture = await track({ injectCleanupFailure: 'server-close' });
  const rootDir = fixture.rootDir;

  await expectAggregateError(fixture.stop(), 'server-close');

  // The server physically closed despite the injected rejection…
  await expect(fetch(fixture.url)).rejects.toThrow();
  // …and the root removal still ran: every cleanup step is attempted.
  await expect(access(rootDir)).rejects.toThrow();
  expect(fixture.activeChildren).toBe(0);

  // Retry succeeds without re-closing the already-closed server.
  await expect(fixture.stop()).resolves.toBeUndefined();
  await expect(fixture.stop()).resolves.toBeUndefined();
});

test('stop terminates a tracked hung CGI child, aggregates an injected kill failure, and retries without leaving processes behind', async () => {
  const hooks: SmartHttpFixtureHooks = {
    afterChildRegistered: gate(),
  };
  const fixture = await track({
    hangCgiChild: true,
    injectCleanupFailure: 'kill-child',
    hooks,
  });
  const rootDir = fixture.rootDir;

  // A POST whose CGI child blocks reading stdin (declared CONTENT_LENGTH is
  // larger than the body sent) stays alive until stop() terminates it.
  const pending = postUploadPack(fixture);
  // Explicit handshake: the child is definitely registered (no polling).
  await hooks.afterChildRegistered!.reached;
  expect(fixture.activeChildren).toBe(1);

  // First stop: the injected kill failure is aggregated (both the first pass
  // and the safety-net pass), the server still closes (the in-flight request
  // settles as an error), and the child stays tracked because its kill failed.
  await expectAggregateError(fixture.stop(), 'kill-child');
  expect(fixture.activeChildren).toBe(1);
  const settled = await pending;
  expect(settled).toBeInstanceOf(Error);

  // Retry: the kill succeeds, the child is terminated and untracked, and no
  // process or temporary directory is left behind.
  await expect(fixture.stop()).resolves.toBeUndefined();
  expect(fixture.activeChildren).toBe(0);
  await expect(access(rootDir)).rejects.toThrow();
  await expect(fixture.stop()).resolves.toBeUndefined();
});

test('CGI children are tracked only for the duration of a request', async () => {
  const fixture = await track();
  const rootDir = fixture.rootDir;

  const res = await fetch(`${fixture.url}/info/refs?service=git-upload-pack`);
  expect(res.status).toBe(200);
  await res.text();
  // The request's child exited and was untracked.
  expect(fixture.activeChildren).toBe(0);

  await expect(fixture.stop()).resolves.toBeUndefined();
  expect(fixture.activeChildren).toBe(0);
  await expect(access(rootDir)).rejects.toThrow();
});

test('the quiesce flag prevents new CGI spawns once stop() begins (handshake-proven)', async () => {
  const hooks: SmartHttpFixtureHooks = { beforeQuiesceCheck: gate() };
  const fixture = await track({ hooks });
  const rootDir = fixture.rootDir;

  const pending = postUploadPack(fixture);
  // Handshake 1: the handler has definitely entered beforeQuiesceCheck and is
  // paused there, before the quiesce check has run.
  await hooks.beforeQuiesceCheck!.reached;
  // Start stop(): stopping is set synchronously before its first await…
  const stopPromise = fixture.stop();
  // …then release the handler so it reaches the quiesce check with
  // stopping already set.
  hooks.beforeQuiesceCheck!.releaseNow();
  await stopPromise;

  // No child was ever spawned: the stopping flag won the race, proven by the
  // handshake rather than by timing.
  expect(fixture.spawnedChildren).toBe(0);
  expect(fixture.activeChildren).toBe(0);
  expect(fixture.activeHandlers).toBe(0);
  // The in-flight request settled (its socket was destroyed at quiesce).
  expect(await pending).toBeInstanceOf(Error);
  await expect(access(rootDir)).rejects.toThrow();
});

test('the safety net terminates a child that registers late, after the first kill pass (handshake-proven)', async () => {
  const hooks: SmartHttpFixtureHooks = {
    afterQuiesceCheck: gate(),
    afterFirstKillPass: gate(),
    afterChildRegistered: gate(),
  };
  const fixture = await track({ hangCgiChild: true, hooks });
  const rootDir = fixture.rootDir;

  const pending = postUploadPack(fixture);
  // Handshake 1: the handler has definitely passed the quiesce check (with
  // stopping still false) and is paused before spawning.
  await hooks.afterQuiesceCheck!.reached;
  // Start stop(): stopping is set synchronously; stop() runs to its first
  // kill pass and pauses there (no child exists yet).
  const stopPromise = fixture.stop();
  // Handshake 2: the first kill pass has definitely run and stop() is paused.
  await hooks.afterFirstKillPass!.reached;
  // Release the handler: it spawns the child late, after the first kill pass.
  hooks.afterQuiesceCheck!.releaseNow();
  // Handshake 3: the late child is definitely registered.
  await hooks.afterChildRegistered!.reached;
  // Only now release stop() to drain, re-check and kill.
  hooks.afterFirstKillPass!.releaseNow();
  await stopPromise;

  // The late child was spawned (the check had already passed)…
  expect(fixture.spawnedChildren).toBe(1);
  // …and the safety net terminated it: no process survives a successful stop.
  expect(fixture.activeChildren).toBe(0);
  expect(fixture.activeHandlers).toBe(0);
  // The in-flight request settled as an error (socket destroyed at quiesce),
  // not as a 503 — proving the spawn path was taken.
  expect(await pending).toBeInstanceOf(Error);
  await expect(access(rootDir)).rejects.toThrow();
});
