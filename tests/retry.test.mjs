import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { ProoflineClient } from "../dist/index.js";

const orgId = "00000000-0000-7000-8000-000000000001";
const reviewId = "00000000-0000-7000-8000-000000000002";
async function setup(t, handler) {
  const seen = { calls: 0 };
  const server = createServer((request, response) => {
    seen.calls += 1;
    handler(request, response, seen.calls);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const client = new ProoflineClient({
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    token: "plp_fake_test_token_1234",
  });
  return { client, seen };
}
function reply(response, status, body = {}) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}
test("waitForReview keeps trying after one 502", async (t) => {
  const { client, seen } = await setup(t, (_request, response, call) =>
    reply(response, call === 1 ? 502 : 401),
  );
  await assert.rejects(
    client.waitForReview(orgId, reviewId, { timeoutMs: 60_000 }),
    (error) => error.status === 401,
  );
  assert.equal(seen.calls, 2);
});
test("waitForReview still stops at once on a 500", async (t) => {
  const { client, seen } = await setup(t, (_request, response) =>
    reply(response, 500),
  );
  await assert.rejects(
    client.waitForReview(orgId, reviewId, { timeoutMs: 60_000 }),
    (error) => error.status === 500,
  );
  assert.equal(seen.calls, 1);
});
test("waitForReview times out if the failures never stop", async (t) => {
  const { client } = await setup(t, (_request, response) =>
    reply(response, 504),
  );
  const result = await client.waitForReview(orgId, reviewId, {
    timeoutMs: 200,
  });
  assert.equal(result.status, "TIMED_OUT");
});
test("waitForReview returns a finished review after a 502", async (t) => {
  const { client, seen } = await setup(t, (_request, response, call) => {
    if (call === 1) reply(response, 502);
    else
      reply(response, 200, {
        id: reviewId,
        status: "FAILED",
        assessment_count: 0,
        assessments: [],
      });
  });
  const result = await client.waitForReview(orgId, reviewId, {
    timeoutMs: 60_000,
  });
  assert.equal(result.status, "FAILED");
  assert.equal(seen.calls, 2);
});
