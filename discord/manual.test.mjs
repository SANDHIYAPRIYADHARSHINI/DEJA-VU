import test from 'node:test';
import assert from 'node:assert/strict';
import { manualServer } from './manual.mjs';
import { once } from 'node:events';
test('manual report requires pairing, sends only verified evidence and waits for receipt', async (t) => {
  const id = '926f7113-06f3-49c2-bc52-79e27ca4a224';
  const origin = 'https://deja-vu-nightshift.vercel.app';
  const calls = [];
  const server = manualServer(
    'test',
    async (payload) => {
      calls.push(payload);
      return calls.length === 1 ? {} : { id: 'receipt' };
    },
    (campaign) => ({
      state: { status: 'completed' },
      issues: [],
      summary: () => ({
        campaignId: campaign,
        startedAt: '2026-12-22',
        status: 'completed',
        workflowsCompleted: 1,
        autonomousRuntimeMs: 50000,
        regressionTests: 1,
        uniqueConfigurations: 2,
        scenariosExecuted: 4,
        regressionChecks: 0,
        outstandingHumanDecisions: [],
      }),
    }),
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const post = async (headers = {}, path = id) =>
    (
      await fetch(url + path, {
        method: 'POST',
        headers: { origin, authorization: 'Bearer test', ...headers },
        body: 'UNTRUSTED',
      })
    ).status;
  assert.equal(await post({ origin: 'https://example.com' }), 403);
  assert.equal(await post({ authorization: 'Bearer wrong' }), 403);
  assert.equal(await post({}, 'no'), 400);
  assert.equal(calls.length, 0);
  assert.equal(await post(), 502);
  assert.equal(await post(), 204);
  assert.equal(await post(), 429);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].content.includes(id));
  assert.ok(!calls[0].content.includes('UNTRUSTED'));
});
