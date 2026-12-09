# MeridianLedger

> **Enterprise Double-Entry Treasury, Programmable Risk & Webhook Control Plane**  
> Built with **Next.js 16 (App Router)**, **React 19**, **TypeScript**, **Tailwind CSS v4**, **Drizzle ORM**, and **LibSQL/SQLite**.

[![CI Verification](https://github.com/rohithuppala-code/meridian-ledger/actions/workflows/ci.yml/badge.svg)](https://github.com/rohithuppala-code/meridian-ledger/actions/workflows/ci.yml)

**MeridianLedger** is a full-stack financial infrastructure control plane engineered to solve core distributed-fintech challenges: strict double-entry zero-sum accounting invariants, Stripe-grade idempotency conflict detection, deterministic fraud/velocity screening with dual-control escrow holds, HMAC-SHA256 webhook outbox delivery with exponential backoff replay, bank CSV settlement reconciliation, and a tamper-evident SHA-256 hash-chained audit log.

---

## System Architecture

```mermaid
flowchart LR
    UI["Next.js 16 App Router UI\n(React 19 + Tailwind v4)"] -->|REST + JWT Cookie / Bearer Key| Guard["Auth & RBAC Guard\n(jose HS256 + Scoped Keys)"]
    Guard --> Idem["Idempotency Layer\n(Canonical SHA-256 Hash)"]
    Idem --> Risk["Programmable Risk Engine\n(Structuring / Velocity / Sanctions)"]
    Risk -->|ALLOW / HOLD / BLOCK| Ledger["Atomic Double-Entry Engine\n(Integer Cents + Row Locks)"]
    Ledger -->|SQLite Transaction| DB[("LibSQL / SQLite\nDrizzle ORM")]
    Ledger -->|Append Block| Audit["Hash-Chained Audit Log\n(SHA-256 prevHash -> entryHash)"]
    Ledger -->|Transactional Outbox| Hooks["HMAC-SHA256 Webhooks\n(Retry + Backoff + Verifier)"]
    Ledger -->|PubSub Bus| SSE["SSE Telemetry Stream\n(/api/events/stream)"]
    SSE -->|Real-Time Push| UI
```

---

## Core Engineering Highlights

### 1. Strict Double-Entry General Ledger (`src/services/ledger.ts`)
- **Zero-Sum Invariant**: Every journal entry requires at least 2 balanced legs (`SUM(DEBIT) === SUM(CREDIT)`), using **exact integer cents** to eliminate IEEE-754 floating-point drift.
- **Accounting Equation Enforcement**: Verifies `Assets + Expenses == Liabilities + Equity + Revenue` in real time across the Trial Balance (`$0.00` variance).
- **Non-Negative Guardrails & Multi-Leg Splits**: Atomic Drizzle transactions (`db.transaction`) enforce `allowNegative` policies and support multi-leg splits (e.g., gross collection split into `98%` Merchant Payable + `2%` Platform Take-Rate Revenue).
- **Immutable Reversals**: Posted entries can be unwound via compensating mirrored entries (`REV-...`) that preserve full historical lineage.

### 2. Stripe-Grade Idempotency Layer (`idempotency_records`)
- Every transfer accepts an `Idempotency-Key` header or body parameter.
- Canonical JSON serialization (`src/lib/crypto.ts`) hashes the normalized payload with SHA-256:
  - **Identical Key + Same Payload** → returns cached snapshot with `HTTP 200` and `X-Idempotent-Replay: true` without mutating balances.
  - **Identical Key + Mutated Payload** → rejects with `HTTP 409 Conflict` to prevent accidental double-spend or silent drift.
- Includes an interactive **Idempotency Playground** directly inside `/ledger`.

### 3. Programmable Risk & Escrow Engine (`src/services/risk.ts`)
- Screens every outgoing transfer against configurable policies:
  - `AMOUNT_THRESHOLD` (dual-control threshold)
  - `CORRIDOR_RESTRICTION` (cross-border SWIFT scrutiny)
  - `STRUCTURING_PATTERN` (AML `$9,000–$9,999` structuring detection)
  - `VELOCITY_WINDOW` (hourly transfer burst circuit breaker)
  - `HIGH_RISK_COUNTERPARTY` (sanctions & shell keyword blocking)
- Held transactions isolate funds inside `pendingCents` until a `RISK_ANALYST` or `OWNER` approves or rejects in `/risk`.

### 4. Transactional Outbox Webhooks & HMAC Verifier (`src/services/webhooks.ts`)
- Emits signed webhook payloads (`X-Meridian-Signature: t=<unix>,v1=<hmac_sha256>`) for `transfer.posted`, `transfer.held`, `transfer.reversed`, and `reconciliation.completed`.
- Built-in **503 Outage Simulator**, **Exponential Backoff Retry / Dead-Letter Transitions**, **Manual Replay**, and an interactive timing-safe **HMAC-SHA256 Signature Verifier** (`/webhooks`).

### 5. Bank CSV Settlement Reconciliation (`src/services/reconciliation.ts`)
- Parses external settlement CSV statements and matches records against internal posted journals into `EXACT_MATCH`, `FEE_VARIANCE`, or `UNMATCHED_EXTERNAL`.
- One-click **Post Adjustment** books balanced fee-expense or clearing journal entries to resolve discrepancies.

### 6. Cryptographic Audit Chain, Scoped API Keys & RBAC (`src/services/audit.ts`, `src/lib/auth.ts`)
- **Tamper-Evident Audit Chain**: Every sensitive mutation links `entryHash = SHA256(prevHash | actor | action | resource | metadata | timestamp)`. Click **Verify Full Hash Chain** in `/security` to recompute every SHA-256 block end-to-end.
- **RBAC Matrix**: Four distinct roles (`OWNER`, `FINANCE_ADMIN`, `RISK_ANALYST`, `AUDITOR`) enforced on the server via HS256 `jose` HTTP-only JWT cookies or scoped `ml_live_...` Bearer API keys (SHA-256 hashed at rest).

---

## Interactive Modules

| Route | Module | Key Capabilities |
| :--- | :--- | :--- |
| `/` | **Command Center** | Live KPIs, **Animated SVG Money-Flow Topology Graph**, 7D/14D/30D Volume Chart, Live SSE Ticker |
| `/ledger` | **Double-Entry Ledger** | Journal filter/search, Leg & Balance Snapshot Drawer, Reversals, **Idempotency Playground** |
| `/accounts` | **Chart of Accounts** | Trial Balance equation proof, Account creator, Historical leg drill-down |
| `/risk` | **Risk & Review Queue** | Dual-control Approve/Reject queue, Rule builder, **Dry-Run Score Simulator** |
| `/webhooks` | **Webhook Outbox** | Endpoint registry, 503 failure simulation, Replay backoff, **HMAC-SHA256 Verifier** |
| `/reconciliation` | **Bank Reconciliation** | CSV statement upload/parser, Variance diff matrix, One-click balanced adjustments |
| `/security` | **Audit & RBAC Vault** | SHA-256 hash-chain verifier, Scoped API keys, Live RBAC role switcher |
| `/login` | **Authentication** | `scrypt` password verification + instant sandbox role access |

---

## Quick Start (Zero-Config Local Setup)

MeridianLedger initializes its SQLite/LibSQL schema and rich multi-role seed dataset **automatically on first boot** — no external database setup required.

```bash
# 1. Install dependencies
npm install

# 2. (Optional) Copy environment template
cp .env.example .env.local

# 3. Start development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser. Press **`Ctrl+K`** (or **`Cmd+K`**) anywhere to open the global Command Palette.

### Demo Credentials (Password: `Meridian@2026`)
- `owner@meridianledger.dev` — **Aarav Mehta** (`OWNER`)
- `finance@meridianledger.dev` — **Priya Nair** (`FINANCE_ADMIN`)
- `risk@meridianledger.dev` — **Vikram Rao** (`RISK_ANALYST`)
- `auditor@meridianledger.dev` — **Elena Rostova** (`AUDITOR` — read-only, tests `403 Forbidden` guards)

---

## Verification & Docker

```bash
# TypeScript strict check
npm run typecheck

# ESLint check
npm run lint

# Vitest unit & integration suite
npm test

# Production build
npm run build
```

### Run via Docker Compose
```bash
docker compose up --build
```

---

## REST API Surface

- `GET /api/health` — System health & real-time trial-balance invariant probe
- `GET /api/overview?range=14d` — Aggregated KPIs, daily throughput series, and topology balances
- `GET/POST /api/accounts` & `GET /api/accounts/:id` — General ledger accounts & leg history
- `GET/POST /api/transfers` — Idempotent double-entry posting (`Idempotency-Key` support)
- `POST /api/transfers/:id/reverse` — Compensating journal reversal
- `GET/POST /api/risk/rules`, `PATCH/DELETE /api/risk/rules/:id`, `POST /api/risk/simulate`, `POST /api/risk/reviews/:entryId`
- `GET/POST /api/webhooks`, `POST /api/webhooks/dispatch-test`, `POST /api/webhooks/deliveries/:id/replay`, `POST /api/webhooks/verify-signature`
- `GET/POST /api/reconciliation`, `POST /api/reconciliation/items/:id/adjust`
- `GET /api/audit`, `POST /api/audit/verify`, `GET/POST/DELETE /api/security/keys`
- `GET /api/events/stream` — Server-Sent Events (`text/event-stream`) real-time telemetry

---

## Author

**Uppala Venkata Sri Siva Sai Rohith**  
B.Tech Computer Science & Engineering (AI & ML), SRM University, AP  
[GitHub](https://github.com/rohithuppala-code) · `sairohithuppala123@gmail.com`
