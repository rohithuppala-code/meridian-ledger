import { and, eq, gte } from "drizzle-orm";
import type { AppDatabase } from "@/db/client";
import { journalEntries, riskRules } from "@/db/schema";

export type RiskDecision = "ALLOW" | "HOLD" | "BLOCK";

export interface RiskFactor {
  ruleId: string;
  ruleName: string;
  ruleType: string;
  action: "HOLD" | "BLOCK";
  points: number;
  reason: string;
}

export interface RiskEvaluationInput {
  organizationId: string;
  amountCents: number;
  corridor: string;
  counterparty: string;
  recentTxCountOverride?: number;
}

export interface RiskEvaluationResult {
  score: number;
  decision: RiskDecision;
  factors: RiskFactor[];
}

export type RiskRuleRow = typeof riskRules.$inferSelect;

export function evaluateRiskRulesPure(
  rules: RiskRuleRow[],
  input: {
    amountCents: number;
    corridor: string;
    counterparty: string;
    recentTxCountLastHour: number;
  },
): RiskEvaluationResult {
  const factors: RiskFactor[] = [];
  let rawScore = 0;
  let hasHold = false;
  let hasBlock = false;

  for (const rule of rules) {
    if (!rule.enabled) continue;

    let triggered = false;
    let reason = "";

    switch (rule.ruleType) {
      case "AMOUNT_THRESHOLD": {
        if (input.amountCents >= rule.thresholdValue) {
          triggered = true;
          reason = `Amount $${(input.amountCents / 100).toLocaleString()} meets/exceeds $${(rule.thresholdValue / 100).toLocaleString()} threshold`;
        }
        break;
      }
      case "VELOCITY_WINDOW": {
        if (input.recentTxCountLastHour >= rule.thresholdValue) {
          triggered = true;
          reason = `${input.recentTxCountLastHour} transfers in last 60m exceeds limit of ${rule.thresholdValue}`;
        }
        break;
      }
      case "CORRIDOR_RESTRICTION": {
        if (
          rule.corridorMatch &&
          rule.corridorMatch.toUpperCase() === input.corridor.toUpperCase() &&
          input.amountCents >= rule.thresholdValue
        ) {
          triggered = true;
          reason = `${input.corridor} settlement above $${(rule.thresholdValue / 100).toLocaleString()} requires dual control`;
        }
        break;
      }
      case "STRUCTURING_PATTERN": {
        // Detects near-threshold round-dollar or 9,000-9,999 structuring bands
        const dollars = input.amountCents / 100;
        if (dollars >= 9000 && dollars < 10000) {
          triggered = true;
          reason = `Amount $${dollars.toFixed(2)} falls inside $9,000–$9,999 structuring band`;
        }
        break;
      }
      case "HIGH_RISK_COUNTERPARTY": {
        if (rule.patternMatch) {
          const patterns = rule.patternMatch
            .split(",")
            .map((p) => p.trim().toLowerCase())
            .filter(Boolean);
          const target = input.counterparty.toLowerCase();
          const matched = patterns.find((p) => target.includes(p));
          if (matched) {
            triggered = true;
            reason = `Counterparty "${input.counterparty}" matched watchlist pattern "${matched}"`;
          }
        }
        break;
      }
    }

    if (triggered) {
      rawScore += rule.scoreWeight;
      if (rule.action === "BLOCK") hasBlock = true;
      if (rule.action === "HOLD") hasHold = true;
      factors.push({
        ruleId: rule.id,
        ruleName: rule.name,
        ruleType: rule.ruleType,
        action: rule.action,
        points: rule.scoreWeight,
        reason,
      });
    }
  }

  const score = Math.min(100, rawScore);
  let decision: RiskDecision = "ALLOW";
  if (hasBlock || score >= 85) {
    decision = "BLOCK";
  } else if (hasHold || score >= 40) {
    decision = "HOLD";
  }

  return { score, decision, factors };
}

export async function evaluateTransferRisk(
  db: AppDatabase,
  input: RiskEvaluationInput,
): Promise<RiskEvaluationResult> {
  const rules = await db
    .select()
    .from(riskRules)
    .where(eq(riskRules.organizationId, input.organizationId));

  let recentTxCountLastHour = input.recentTxCountOverride ?? 0;
  if (input.recentTxCountOverride === undefined) {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recentRows = await db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.organizationId, input.organizationId),
          gte(journalEntries.createdAt, oneHourAgo),
        ),
      );
    recentTxCountLastHour = recentRows.length;
  }

  return evaluateRiskRulesPure(rules, {
    amountCents: input.amountCents,
    corridor: input.corridor,
    counterparty: input.counterparty,
    recentTxCountLastHour,
  });
}
