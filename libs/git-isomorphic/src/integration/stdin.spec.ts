import { afterEach, describe, expect, test } from 'vitest';
import {
  startSmartHttpFixture,
  type SmartHttpFixture,
  type SmartHttpFixtureOptions,
} from './smart-http-fixture';

// Regression coverage for CGI stdin failures. In particular, a CGI process
// can close its input while the HTTP response is completing; that EPIPE must
// not become an uncaught exception after an otherwise successful test.
//
// Repeat the complete suite in one Vitest invocation. Unlike --retry, which
// only retries failures, describe.each proves ten successful suite runs.
const STABILITY_RUNS = Array.from({ length: 10 }, (_, index) => index + 1);

describe.each(STABILITY_RUNS)('CGI stdin regression run %i', () => {
  const fixtures: SmartHttpFixture[] = [];

  async function track(
    options: SmartHttpFixtureOptions = {},
  ): Promise<SmartHttpFixture> {
    const fixture = await startSmartHttpFixture(options);
    fixtures.push(fixture);
    return fixture;
  }

  afterEach(async () => {
    const results = await Promise.allSettled(
      fixtures.splice(0).map((fixture) => fixture.stop()),
    );
    const failures = results.flatMap((result) =>
      result.status === 'rejected' ? [result.reason] : [],
    );
    if (failures.length > 0) {
      throw new AggregateError(failures, 'stdin.spec teardown failed');
    }
  });

  function infoRefs(fixture: SmartHttpFixture): Promise<Response> {
    return fetch(`${fixture.url}/info/refs?service=git-upload-pack`);
  }

  test('CGI stdin EPIPE is consumed without changing a valid response', async () => {
    const fixture = await track({ injectStdinError: 'EPIPE' });

    const response = await infoRefs(fixture);

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('git-upload-pack');
  });

  test('an unexpected CGI stdin error produces a controlled 500 response', async () => {
    const fixture = await track({ injectStdinError: 'EINVAL' });

    const response = await infoRefs(fixture);

    expect(response.status).toBe(500);
    expect(await response.text()).toContain(
      'fixture CGI stdin failure: Error: injected stdin EINVAL',
    );
  });

  test('asynchronous CGI stdin EPIPE during end is consumed without changing a valid response', async () => {
    const fixture = await track({
      injectStdinError: 'EPIPE',
      injectStdinErrorTiming: 'during-end',
    });
    const response = await infoRefs(fixture);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('git-upload-pack');
  });

  test('asynchronous unexpected CGI stdin error during end produces one controlled 500', async () => {
    const fixture = await track({
      injectStdinError: 'EINVAL',
      injectStdinErrorTiming: 'during-end',
    });
    const response = await infoRefs(fixture);
    expect(response.status).toBe(500);
    expect(await response.text()).toContain(
      'fixture CGI stdin failure: Error: injected stdin EINVAL',
    );
  });

  test('startup and cleanup failures are aggregated without losing either error', async () => {
    await expect(
      startSmartHttpFixture({
        injectStartupFailure: 'after-listen',
        injectCleanupFailure: 'server-close',
      }),
    ).rejects.toMatchObject({
      name: 'AggregateError',
      errors: expect.arrayContaining([
        expect.objectContaining({ message: 'injected startup failure' }),
        expect.objectContaining({
          message: 'injected cleanup failure: server-close',
        }),
      ]),
    });
  });
});
