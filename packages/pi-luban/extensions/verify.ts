export interface NetlistComponent {
  props?: Record<string, string>;
  pinInfoMap?: Record<string, { net?: string }>;
}

export interface NetlistFile {
  components?: Record<string, NetlistComponent>;
}

export interface DrcItem {
  type?: string;
}

export interface VerifyInput {
  before: NetlistFile;
  after: NetlistFile;
  drc: DrcItem[];
  expectedComponentCount: number;
  expectedNets: string[];
  allowedChangedNets: string[];
  lockedComponents: string[];
  expectedNetPins?: Record<string, string[]>;
}

export interface VerifyCheck {
  level: string;
  name: string;
  status: "passed" | "failed";
  detail: string;
}

export interface VerifyResult {
  passed: boolean;
  checks: VerifyCheck[];
  changedNets: string[];
  unexpectedNets: string[];
  missingNets: string[];
  missingComponents: string[];
  pinMismatches: string[];
  componentCount: number;
}

export function buildNetMap(netlist: NetlistFile): Record<string, string[]> {
  const nets: Record<string, string[]> = {};
  for (const component of Object.values(netlist.components ?? {})) {
    const designator = String(component.props?.Designator ?? "");
    for (const [pin, info] of Object.entries(component.pinInfoMap ?? {})) {
      const net = info.net;
      if (!net) continue;
      (nets[net] ??= []).push(`${designator}.${pin}`);
    }
  }
  for (const pins of Object.values(nets)) pins.sort();
  return nets;
}

/**
 * Compare a baseline and a changed netlist. The check is intentionally
 * conservative: every changed net must be explicitly allowed or expected, and
 * every expected net can optionally pin-check its exact membership.
 */
export function verifyEco(input: VerifyInput): VerifyResult {
  const beforeNets = buildNetMap(input.before);
  const afterNets = buildNetMap(input.after);
  const expectedNets = new Set(input.expectedNets);
  const allowed = new Set(input.allowedChangedNets);
  const expectedPins = input.expectedNetPins ?? {};

  const changedNets: string[] = [];
  const unexpectedNets: string[] = [];
  for (const net of new Set([...Object.keys(beforeNets), ...Object.keys(afterNets)])) {
    const before = JSON.stringify(beforeNets[net] ?? []);
    const after = JSON.stringify(afterNets[net] ?? []);
    if (before === after) continue;
    changedNets.push(net);
    if (!allowed.has(net) && !expectedNets.has(net)) unexpectedNets.push(net);
  }

  const missingNets = [...expectedNets].filter((net) => !(net in afterNets));
  const designators = new Set(
    Object.values(input.after.components ?? {}).map((component) =>
      String(component.props?.Designator ?? "")
    )
  );
  const missingComponents = input.lockedComponents.filter((ref) => !designators.has(ref));

  const pinMismatches: string[] = [];
  for (const [net, expected] of Object.entries(expectedPins)) {
    const actual = afterNets[net] ?? [];
    const expectedSorted = [...expected].sort();
    if (JSON.stringify(actual) !== JSON.stringify(expectedSorted)) {
      pinMismatches.push(`${net}: expected [${expectedSorted.join(", ")}], got [${actual.join(", ")}]`);
    }
  }

  const componentCount = Object.keys(input.after.components ?? {}).length;
  const drcErrors = input.drc.filter(
    (item) => item.type === "error" || item.type === "fatalError"
  ).length;

  // A changed net that is explicitly allowed still must not violate an exact
  // pin expectation; that is what catches swapped SDA/SCL or a wrong gate pin.
  const checks: VerifyCheck[] = [
    {
      level: "V1",
      name: "ERC/DRC",
      status: drcErrors === 0 ? "passed" : "failed",
      detail: `${drcErrors} error(s); ${input.drc.length} item(s)`
    },
    {
      level: "V2",
      name: "netlist diff",
      status: unexpectedNets.length === 0 ? "passed" : "failed",
      detail: `changed: ${changedNets.join(", ") || "none"}; unexpected: ${
        unexpectedNets.join(", ") || "none"
      }`
    },
    {
      level: "V3",
      name: "locks / expected nets",
      status:
        missingNets.length === 0 && missingComponents.length === 0
          ? "passed"
          : "failed",
      detail:
        `missing nets: ${missingNets.join(", ") || "none"}; ` +
        `missing components: ${missingComponents.join(", ") || "none"}`
    },
    {
      level: "V3",
      name: "pin-level expectations",
      status: pinMismatches.length === 0 ? "passed" : "failed",
      detail: pinMismatches.join(" | ") || "all expected net pin sets match"
    },
    {
      level: "V2",
      name: "component count",
      status: componentCount === input.expectedComponentCount ? "passed" : "failed",
      detail: `${componentCount} (expected ${input.expectedComponentCount})`
    }
  ];

  return {
    passed: checks.every((check) => check.status === "passed"),
    checks,
    changedNets,
    unexpectedNets,
    missingNets,
    missingComponents,
    pinMismatches,
    componentCount
  };
}
