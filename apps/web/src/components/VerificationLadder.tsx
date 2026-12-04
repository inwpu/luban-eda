import type { SummaryVerification } from "../api.ts";

export const VERIFY_LEVELS = ["V0", "V1", "V2", "V3", "V4", "V5"] as const;

export const LEVEL_NAMES: Record<string, string> = {
  V0: "格式校验",
  V1: "ERC / DRC",
  V2: "网表 / BOM diff",
  V3: "手册电气不变量",
  V4: "SPICE（可选）",
  V5: "人工门禁"
};

export function verificationFromSummary(
  items: SummaryVerification[] | undefined
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const item of items ?? []) result[item.level] = item.status;
  return result;
}

export function VerificationLadder({
  results,
  summary,
  compact = false
}: {
  results: Record<string, string | undefined>;
  summary?: SummaryVerification[];
  compact?: boolean;
}) {
  return (
    <div className={`ladder ${compact ? "compact" : ""}`}>
      {VERIFY_LEVELS.map((level) => {
        const status = results[level] ?? summary?.find((item) => item.level === level)?.status;
        const detail = summary?.find((item) => item.level === level)?.detail;
        return (
          <div key={level} className={`ladder-row ${status ?? "idle"}`}>
            <span className="ladder-level">{level}</span>
            <div className="ladder-main">
              <span className="ladder-name">{LEVEL_NAMES[level]}</span>
              {detail && !compact && <span className="ladder-detail">{detail}</span>}
            </div>
            <span className="ladder-status">{status ?? "待定"}</span>
          </div>
        );
      })}
    </div>
  );
}
