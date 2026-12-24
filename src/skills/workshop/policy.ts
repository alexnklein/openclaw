// Workshop policy helpers validate generated skill drafts against workspace policy.
import { createHash } from "node:crypto";
import { asNullableRecord } from "@openclaw/normalization-core/record-coerce";
import type { OpenClawConfig } from "../../config/types.openclaw.js";
import { PLUGIN_APPROVAL_DESCRIPTION_MAX_LENGTH } from "../../infra/plugin-approvals.js";
import type { PluginHookBeforeToolCallResult } from "../../plugins/hook-before-tool-call-result.js";
import {
  DEFAULT_SKILL_WORKSHOP_BATCH_APPROVAL_TIMEOUT_MS,
  resolveSkillWorkshopConfig,
} from "./config.js";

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

function readBatchProposalIds(params: unknown): string[] | undefined {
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

function formatBatchProposalDescription(verb: "Apply" | "Reject", ids: readonly string[]): string {
  const noun = ids.length === 1 ? "proposal" : "proposals";
  const prefix = `${verb} ${ids.length} scoped pending workspace skill ${noun}`;
  const fullDescription = `${prefix}: ${ids.join(", ")}.`;
  if (fullDescription.length <= PLUGIN_APPROVAL_DESCRIPTION_MAX_LENGTH) {
    return fullDescription;
  }

  // The operator can match the card to the exact ID list reviewed before the request.
  const scope = createHash("sha256").update(JSON.stringify(ids)).digest("hex");
  const suffix = ` List SHA-256: ${scope}.`;
  let shown = "";
  let shownCount = 0;
  for (const id of ids) {
    const next = shown ? `${shown}, ${id}` : id;
    const remaining = ids.length - shownCount - 1;
    const candidate = `${prefix}: ${next} (+${remaining} more).${suffix}`;
    if (candidate.length > PLUGIN_APPROVAL_DESCRIPTION_MAX_LENGTH) {
      break;
    }
    shown = next;
    shownCount += 1;
  }
  return shown
    ? `${prefix}: ${shown} (+${ids.length - shownCount} more).${suffix}`
    : `${prefix}.${suffix}`;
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
    const batchIds = readBatchProposalIds(toolParams);
    if (batchIds) {
      return {
        title:
          batchIds.length === 1
            ? "Apply workspace skill proposal"
            : `Apply ${batchIds.length} workspace skill proposals`,
        description: formatBatchProposalDescription("Apply", batchIds),
        severity: "warning",
      };
    }
    return {
      title: "Apply workspace skill proposal",
      description: "Apply a pending workspace skill proposal into live workspace skills.",
      severity: "warning",
    };
  }
  if (action === "reject") {
    const batchIds = readBatchProposalIds(toolParams);
    if (batchIds) {
      return {
        title:
          batchIds.length === 1
            ? "Reject workspace skill proposal"
            : `Reject ${batchIds.length} workspace skill proposals`,
        description: formatBatchProposalDescription("Reject", batchIds),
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
  const batchIds =
    action === "apply" || action === "reject" ? readBatchProposalIds(params.toolParams) : undefined;
  const timeoutMs =
    config.approvalTimeoutMs ??
    (batchIds ? DEFAULT_SKILL_WORKSHOP_BATCH_APPROVAL_TIMEOUT_MS : undefined);
  return {
    requireApproval: {
      ...text,
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      allowedDecisions: ["allow-once", "deny"],
    },
  };
}
