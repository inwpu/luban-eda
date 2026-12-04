import { z } from "zod";

/** 变更操作类型。V1 只开放原理图级操作。 */
export const ChangeOpSchema = z.enum([
  "replace_component",
  "update_attribute",
  "add_component",
  "remove_component",
  "add_wire",
  "remove_wire",
  "connect_net",
  "rename_net",
  "add_net"
]);
export type ChangeOp = z.infer<typeof ChangeOpSchema>;

export const ChangeRequestSchema = z.object({
  type: z.enum(["rail_upgrade", "mcu_swap", "part_substitution", "custom"]),
  description: z.string().min(1)
});
export type ChangeRequest = z.infer<typeof ChangeRequestSchema>;

export const LockedSchema = z.object({
  nets: z.array(z.string()).default([]),
  components: z.array(z.string()).default([]),
  interfaces: z.array(z.string()).default([]),
  board: z
    .object({
      layers: z.number().int().positive().optional(),
      size_mm: z.tuple([z.number(), z.number()]).optional()
    })
    .optional()
});

export const ConstraintsSchema = z
  .object({
    vin_range_v: z.tuple([z.number(), z.number()]).optional(),
    vout_v: z.number().optional(),
    vout_tolerance_pct: z.number().optional(),
    iout_a: z.number().optional(),
    ripple_mv: z.number().optional(),
    ambient_c: z.number().optional()
  })
  .passthrough();

export const AllowedChangeSchema = z.object({
  op: ChangeOpSchema,
  targets: z.array(z.string()).default([]),
  fields: z.array(z.string()).optional(),
  count: z.number().int().positive().optional(),
  reason: z.string().min(1)
});

export const VerifyPlanSchema = z.object({
  format: z.enum(["required", "skip"]).default("required"),
  erc: z.enum(["zero_new_errors", "report_only"]).default("zero_new_errors"),
  drc: z.enum(["zero_new_errors", "report_only"]).default("zero_new_errors"),
  locked_unchanged: z.enum(["strict", "report_only"]).default("strict"),
  netlist_diff: z.enum(["subset_of_allowed", "report_only"]).default("subset_of_allowed"),
  bom_delta: z.enum(["expected_within_tolerance", "report_only"]).default("expected_within_tolerance"),
  datasheet_invariants: z.enum(["required", "report_only", "skip"]).default("required"),
  evidence_hash: z.enum(["required", "skip"]).default("required")
});
export type VerifyPlan = z.infer<typeof VerifyPlanSchema>;

export const ChangeContractSchema = z.object({
  change_id: z.string().min(1),
  base_project: z.string().min(1),
  request: ChangeRequestSchema,
  locked: LockedSchema.default({}),
  constraints: ConstraintsSchema.default({}),
  allowed_changes: z.array(AllowedChangeSchema).min(1),
  verify: VerifyPlanSchema.default({})
});
export type ChangeContract = z.infer<typeof ChangeContractSchema>;

export const PatchSchema = z.object({
  id: z.string().min(1),
  op: ChangeOpSchema,
  target: z.string().min(1),
  field: z.string().optional(),
  before: z.unknown().optional(),
  after: z.unknown().optional(),
  reason: z.string().min(1),
  preconditions: z.array(z.string()).default([]),
  postconditions: z.array(z.string()).default([])
});
export type Patch = z.infer<typeof PatchSchema>;

export const VerificationLevelSchema = z.enum(["V0", "V1", "V2", "V3", "V4", "V5"]);
export type VerificationLevel = z.infer<typeof VerificationLevelSchema>;

export const VerificationResultSchema = z.object({
  level: VerificationLevelSchema,
  name: z.string(),
  status: z.enum(["passed", "failed", "skipped"]),
  detail: z.string().default(""),
  evidence: z.string().optional(),
  durationMs: z.number().optional()
});
export type VerificationResult = z.infer<typeof VerificationResultSchema>;

export const EventTypeSchema = z.enum([
  "run_started",
  "plan_created",
  "tool_call",
  "eda_operation",
  "patch_proposed",
  "patch_applied",
  "verification_started",
  "verification_result",
  "artifact_written",
  "approval_required",
  "assistant_text",
  "rollback_completed",
  "run_finished",
  "error"
]);
export type EventType = z.infer<typeof EventTypeSchema>;

export const RunEventSchema = z.object({
  seq: z.number().int().nonnegative(),
  ts: z.string(),
  runId: z.string(),
  type: EventTypeSchema,
  payload: z.record(z.unknown()).default({})
});
export type RunEvent = z.infer<typeof RunEventSchema>;

export const RunStatusSchema = z.enum([
  "queued",
  "running",
  "waiting_approval",
  "passed",
  "failed",
  "aborted"
]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const RunSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  model: z.string(),
  mode: z.enum(["mock", "live"]),
  status: RunStatusSchema,
  startedAt: z.string(),
  finishedAt: z.string().optional(),
  result: z.enum(["passed", "failed", "aborted"]).optional()
});
export type Run = z.infer<typeof RunSchema>;

export const CaseSchema = z.object({
  id: z.string(),
  title: z.string(),
  project: z.string(),
  contract: z.string(),
  expected: z.string()
});
export type Case = z.infer<typeof CaseSchema>;

export function parseContract(input: unknown): ChangeContract {
  return ChangeContractSchema.parse(input);
}

export function parseEvent(input: unknown): RunEvent {
  return RunEventSchema.parse(input);
}
