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

export interface ElectricalSpec {
  /** Net name -> nominal voltage (V). */
  rails?: Record<string, number>;
  /** Feedback dividers: Vout = Vref * (1 + Rtop/Rbottom). */
  dividers?: Array<{
    name: string;
    vref: number;
    rTop: number;
    rBottom: number;
    expectedVout: number;
    tolerancePct?: number;
  }>;
  /** Component voltage rating vs the rail it sits on. */
  limits?: Array<{ designator: string; maxVoltage: number; net: string }>;
  /** Nets that must have a resistor to the given rail. */
  pullups?: Array<{ net: string; rail: string }>;
}

export interface DifferentialPair {
  name: string;
  p: string;
  n: string;
}

export interface PowerSequence {
  rails: string[];
  order: Array<{ rail: string; after: string | null }>;
  /** Declared correct power-up order; compared against the order chain. */
  expectedOrder?: string[];
  minDelayMs?: Record<string, number>;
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
  electrical?: ElectricalSpec;
  differentialPairs?: DifferentialPair[];
  powerSequence?: PowerSequence;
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

  for (const pair of input.differentialPairs ?? []) {
    const pinsP = afterNets[pair.p] ?? [];
    const pinsN = afterNets[pair.n] ?? [];
    const present = pinsP.length > 0 && pinsN.length > 0;
    const balanced = present && pinsP.length === pinsN.length;
    const distinct = pair.p !== pair.n;
    checks.push({
      level: "V3",
      name: `diff pair: ${pair.name}`,
      status: present && balanced && distinct ? "passed" : "failed",
      detail: present
        ? `${pair.p}=${pinsP.length} pins, ${pair.n}=${pinsN.length} pins${distinct ? "" : " (same net)"}`
        : `missing ${pair.p in afterNets ? "" : pair.p + " "}${pair.n in afterNets ? "" : pair.n}`.trim()
    });
  }

  const sequence = input.powerSequence;
  if (sequence) {
    const railIndex = new Map(sequence.rails.map((rail, index) => [rail, index]));
    if (sequence.expectedOrder) {
      const actual = sequence.order.map((step) => step.rail);
      const ok =
        actual.length === sequence.expectedOrder.length &&
        actual.every((rail, index) => rail === sequence.expectedOrder![index]);
      checks.push({
        level: "V3",
        name: "power: order",
        status: ok ? "passed" : "failed",
        detail: `actual ${actual.join(" -> ")} vs expected ${sequence.expectedOrder.join(" -> ")}`
      });
    }
    for (const step of sequence.order) {
      const railOk = afterNets[step.rail] !== undefined;
      const afterOk = step.after === null || afterNets[step.after] !== undefined;
      const orderOk =
        step.after === null
          ? (railIndex.get(step.rail) ?? -1) === 0
          : (railIndex.get(step.rail) ?? -1) > (railIndex.get(step.after) ?? -1);
      checks.push({
        level: "V3",
        name: `power: ${step.rail}`,
        status: railOk && afterOk && orderOk ? "passed" : "failed",
        detail: !railOk
          ? `rail ${step.rail} not in netlist`
          : !afterOk
            ? `preceding rail ${step.after} not in netlist`
            : orderOk
              ? `after ${step.after ?? "(none)"}`
              : `order violation: ${step.rail} must follow ${step.after}`
      });
    }
  }

  const electrical = input.electrical;
  if (electrical) {
    const components = Object.values(input.after.components ?? {});
    for (const divider of electrical.dividers ?? []) {
      const vout = divider.vref * (1 + divider.rTop / divider.rBottom);
      const tolerance = divider.tolerancePct ?? 5;
      const errorPct =
        divider.expectedVout === 0
          ? 100
          : (Math.abs(vout - divider.expectedVout) / divider.expectedVout) * 100;
      checks.push({
        level: "V3",
        name: `divider: ${divider.name}`,
        status: errorPct <= tolerance ? "passed" : "failed",
        detail: `vout ${vout.toFixed(3)}V vs expected ${divider.expectedVout}V (${errorPct.toFixed(2)}%, tolerance ${tolerance}%)`
      });
    }
    for (const limit of electrical.limits ?? []) {
      const rail = electrical.rails?.[limit.net];
      const status =
        rail === undefined
          ? "failed"
          : rail <= limit.maxVoltage
            ? "passed"
            : "failed";
      checks.push({
        level: "V3",
        name: `max voltage: ${limit.designator}`,
        status,
        detail:
          rail === undefined
            ? `rail ${limit.net} has no defined voltage`
            : `${limit.net}=${rail}V vs ${limit.designator} max ${limit.maxVoltage}V`
      });
    }
    for (const pullup of electrical.pullups ?? []) {
      let found: string | undefined;
      for (const component of components) {
        const ref = String(component.props?.Designator ?? "");
        if (!/^R/i.test(ref)) continue;
        const nets = Object.values(component.pinInfoMap ?? {})
          .map((pin) => String(pin.net ?? ""))
          .filter(Boolean);
        if (nets.includes(pullup.net) && nets.includes(pullup.rail)) {
          found = ref;
          break;
        }
      }
      checks.push({
        level: "V3",
        name: `pull-up: ${pullup.net}`,
        status: found ? "passed" : "failed",
        detail: found ? `via ${found}` : `no resistor between ${pullup.net} and ${pullup.rail}`
      });
    }
  }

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
