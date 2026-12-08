// Workshop policy helpers validate generated skill drafts against workspace policy.
import { asNullableRecord } from "@openclaw/normalization-core/record-coerce";
import type { OpenClawConfig } from "../../config/types.openclaw.js";
import type { PluginHookBeforeToolCallResult } from "../../plugins/hook-before-tool-call-result.js";
import { resolveSkillWorkshopConfig } from "./config.js";

const SKILL_WORKSHOP_LIFECYCLE_ACTIONS = new Set(["apply", "reject", "quarantine"]);

type SkillWorkshopLifecycleAction = "apply" | "reject" | "quarantine";

// Only lifecycle actions mutate proposals and therefore require approval checks.
function readLifecycleAction(params: unknown): SkillWorkshopLifecycleAction | undefined {
  const action = asNullableRecord(params)?.action;
  if (typeof action !== "string" || !SKILL_WORKSHOP_LIFECYCLE_ACTIONS.has(action)) {
    return undefined;
  }
  return action as SkillWorkshopLifecycleAction;
}

function readBatchRejectProposalIds(params: unknown): string[] | undefined {
  const raw = asNullableRecord(params)?.proposal_ids;
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== "string") {
      continue;
    }
    const trimmed = entry.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    ids.push(trimmed);
  }
  return ids.length > 0 ? ids : undefined;
}

function formatBatchRejectDescription(ids: readonly string[]): string {
  const maxListChars = 1400;
  const shown: string[] = [];
  let length = 0;
  for (const id of ids) {
    const addition = shown.length === 0 ? id.length : id.length + 2;
    if (shown.length > 0 && length + addition > maxListChars) {
      break;
    }
    shown.push(id);
    length += addition;
  }
  const remaining = ids.length - shown.length;
  const list = remaining > 0 ? `${shown.join(", ")} (+${remaining} more)` : shown.join(", ");
  const noun = ids.length === 1 ? "proposal" : "proposals";
  return `Reject ${ids.length} scoped pending workspace skill ${noun}: ${list}.`;
}

function lifecycleApprovalText(
  action: SkillWorkshopLifecycleAction,
  toolParams: unknown,
): {
  title: string;
  description: string;
  severity: "info" | "warning";
} {
  if (action === "apply") {
    return {
      title: "Apply workspace skill proposal",
      description: "Apply a pending workspace skill proposal into live workspace skills.",
      severity: "warning",
    };
  }
  if (action === "reject") {
    const batchIds = readBatchRejectProposalIds(toolParams);
    if (batchIds) {
      return {
        title:
          batchIds.length === 1
            ? "Reject workspace skill proposal"
            : `Reject ${batchIds.length} workspace skill proposals`,
        description: formatBatchRejectDescription(batchIds),
        severity: "info",
      };
    }
    return {
      title: "Reject workspace skill proposal",
      description: "Reject a pending workspace skill proposal.",
      severity: "info",
    };
  }
  return {
    title: "Quarantine workspace skill proposal",
    description: "Quarantine a pending workspace skill proposal.",
    severity: "info",
  };
}

/** Returns approval policy for skill workshop lifecycle tool calls. */
export function resolveSkillWorkshopToolApproval(params: {
  toolName: string;
  toolParams: unknown;
  config?: OpenClawConfig;
}): PluginHookBeforeToolCallResult | undefined {
  if (params.toolName !== "skill_workshop") {
    return undefined;
  }
  const action = readLifecycleAction(params.toolParams);
  if (!action) {
    return undefined;
  }
  const config = resolveSkillWorkshopConfig(params.config);
  if (config.approvalPolicy === "auto") {
    return undefined;
  }
  const text = lifecycleApprovalText(action, params.toolParams);
  return {
    requireApproval: {
      ...text,
      allowedDecisions: ["allow-once", "deny"],
    },
  };
}
