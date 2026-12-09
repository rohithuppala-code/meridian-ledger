import assert from "node:assert/strict";

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3099";

async function req(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, init);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-json response
  }
  return { status: res.status, headers: res.headers, text, json };
}

async function main() {
  console.log(`Running E2E HTTP smoke verification against ${BASE}...`);

  // 1. Verify all UI routes serve HTTP 200
  const uiRoutes = [
    "/",
    "/ledger",
    "/accounts",
    "/risk",
    "/webhooks",
    "/reconciliation",
    "/security",
    "/login",
  ];
  for (const route of uiRoutes) {
    const page = await req(route);
    assert.equal(page.status, 200, `Expected 200 on ${route}, got ${page.status}`);
    assert.ok(page.text.includes("MeridianLedger"), `Missing brand title on ${route}`);
  }
  console.log(`✓ All ${uiRoutes.length} App Router pages returned 200 OK`);

  // 2. Verify Health & Trial Balance
  const health = await req("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.json.ledgerBalanced, true);
  assert.equal(health.json.imbalanceCents, 0);
  console.log("✓ /api/health balanced ($0.00 imbalance)");

  // 3. Verify Overview & Accounts
  const overview = await req("/api/overview?range=14d");
  assert.equal(overview.status, 200);
  assert.ok(overview.json.accounts.length >= 7);

  const accts = await req("/api/accounts");
  assert.equal(accts.status, 200);
  assert.equal(accts.json.trialBalance.balanced, true);
  console.log("✓ /api/overview and /api/accounts verified");

  // 4. Verify Idempotency 201 -> 200 Replay -> 409 Conflict
  const idemKey = `smoke_idem_${Date.now()}`;
  const payload = {
    description: "Smoke test settlement",
    corridor: "DOMESTIC_ACH",
    counterparty: "Smoke Vendor Corp",
    idempotencyKey: idemKey,
    legs: [
      { accountId: "acct_2010_payable", direction: "DEBIT", amountCents: 12500 },
      { accountId: "acct_1010_treasury", direction: "CREDIT", amountCents: 12500 },
    ],
  };

  const first = await req("/api/transfers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  assert.equal(first.status, 201);
  assert.equal(first.json.idempotentReplay, false);

  const replay = await req("/api/transfers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.json.idempotentReplay, true);
  assert.equal(replay.json.entry.id, first.json.entry.id);

  const conflict = await req("/api/transfers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...payload,
      legs: [
        { accountId: "acct_2010_payable", direction: "DEBIT", amountCents: 13000 },
        { accountId: "acct_1010_treasury", direction: "CREDIT", amountCents: 13000 },
      ],
    }),
  });
  assert.equal(conflict.status, 409);
  console.log("✓ Idempotency 201 -> 200 Replay -> 409 Conflict verified over HTTP");

  // 5. Verify Risk Simulation & Webhook Dispatch + Audit Chain Verify
  const riskSim = await req("/api/risk/simulate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      amountCents: 150000,
      corridor: "WIRE_SWIFT",
      counterparty: "Offshore Shell Holdings",
    }),
  });
  assert.equal(riskSim.status, 200);
  assert.equal(riskSim.json.evaluation.decision, "BLOCK");

  const auditVerify = await req("/api/audit/verify", { method: "POST" });
  assert.equal(auditVerify.status, 200);
  assert.equal(auditVerify.json.verification.valid, true);
  console.log(
    `✓ Audit SHA-256 chain unbroken (${auditVerify.json.verification.checkedCount} blocks)`,
  );

  // 6. Verify RBAC 403 enforcement for AUDITOR role
  const switchRes = await req("/api/auth/switch-role", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "AUDITOR" }),
  });
  assert.equal(switchRes.status, 200);
  const setCookie = switchRes.headers.get("set-cookie");
  assert.ok(setCookie, "Expected JWT Set-Cookie header");

  const forbidden = await req("/api/transfers", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: setCookie.split(";")[0],
    },
    body: JSON.stringify({ ...payload, idempotencyKey: `auditor_${Date.now()}` }),
  });
  assert.equal(forbidden.status, 403);
  console.log("✓ RBAC 403 Forbidden verified for read-only AUDITOR role");

  console.log("ALL END-TO-END HTTP SMOKE CHECKS PASSED!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
