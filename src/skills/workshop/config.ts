// Workshop config helpers resolve skill workshop settings from OpenClaw config.
import { asNullableRecord } from "@openclaw/normalization-core/record-coerce";
import type { OpenClawConfig } from "../../config/types.openclaw.js";
import { MAX_PLUGIN_APPROVAL_TIMEOUT_MS } from "../../infra/plugin-approvals.js";

/** Default approval timeout for scoped batch Skill Workshop actions (9 minutes). */
export const DEFAULT_SKILL_WORKSHOP_BATCH_APPROVAL_TIMEOUT_MS = 540_000;

/** Runtime configuration for the skill workshop proposal flow. */
export type SkillWorkshopConfig = {
  autonomous: {
    enabled: boolean;
  };
  allowSymlinkTargetWrites: boolean;
  approvalPolicy: "pending" | "auto";
  approvalTimeoutMs?: number;
  maxPending: number;
  maxSkillBytes: number;
};

const DEFAULT_CONFIG: SkillWorkshopConfig = {
  autonomous: {
    enabled: false,
  },
  allowSymlinkTargetWrites: false,
  approvalPolicy: "pending",
  maxPending: 50,
  maxSkillBytes: 40_000,
};

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readInteger(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(Math.max(Math.trunc(value), min), max)
    : fallback;
}

function readApprovalPolicy(value: unknown, fallback: SkillWorkshopConfig["approvalPolicy"]) {
  return value === "auto" ? "auto" : fallback;
}

export function resolveSkillWorkshopConfig(config?: OpenClawConfig): SkillWorkshopConfig {
  const raw = asNullableRecord(config?.skills?.workshop) ?? {};
  const autonomous = asNullableRecord(raw.autonomous) ?? {};
  const approvalTimeoutMs =
    typeof raw.approvalTimeoutMs === "number" && Number.isFinite(raw.approvalTimeoutMs)
      ? readInteger(raw.approvalTimeoutMs, 120_000, 1_000, MAX_PLUGIN_APPROVAL_TIMEOUT_MS)
      : undefined;
  return {
    autonomous: {
      enabled: readBoolean(autonomous.enabled, DEFAULT_CONFIG.autonomous.enabled),
    },
    allowSymlinkTargetWrites: readBoolean(
      raw.allowSymlinkTargetWrites,
      DEFAULT_CONFIG.allowSymlinkTargetWrites,
    ),
    approvalPolicy: readApprovalPolicy(raw.approvalPolicy, DEFAULT_CONFIG.approvalPolicy),
    ...(approvalTimeoutMs !== undefined ? { approvalTimeoutMs } : {}),
    maxPending: readInteger(raw.maxPending, DEFAULT_CONFIG.maxPending, 1, 200),
    maxSkillBytes: readInteger(raw.maxSkillBytes, DEFAULT_CONFIG.maxSkillBytes, 1024, 200_000),
  };
}
