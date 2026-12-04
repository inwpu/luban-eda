import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EventType, Run, RunEvent } from "@luban/contracts";
import { config } from "./config.ts";
import { resolveCaseProject } from "./cases.ts";
import type { EventBus } from "./events.ts";
import { closeEditorSession, restoreSnapshot, type SnapshotRef } from "./rollback.ts";
import type { Store } from "./store.ts";
import { envForProvider, type ModelConfig } from "./model-config.ts";

export interface StartRunInput {
  caseId: string;
  mode: "mock" | "live";
  prompt?: string;
  model?: string;
  autoApprove?: boolean;
  requireApproval?: boolean;
  modelConfig?: ModelConfig;
  task?: "inspect" | "eco-sensor-output" | "eco-fault-injection" | "eco-mcu-substitution" | "eco-connector-costdown" | "eco-industrial-input" | "router-from-scratch";
}

interface PendingApproval {
  resolve: (approved: boolean) => void;
}

interface PendingStart {
  run: Run;
  input: StartRunInput;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class RunManager {
  private pendingApprovals = new Map<string, PendingApproval>();
  private pendingStarts = new Map<string, PendingStart>();
  private children = new Map<string, ChildProcessWithoutNullStreams>();
  private aborted = new Set<string>();
  private failures = new Set<string>();
  private verified = new Set<string>();
  private finished = new Set<string>();
  private snapshots = new Map<string, SnapshotRef>();
  private edaSessions = new Map<string, string>();
  private rollbackOnExit = new Set<string>();

  constructor(
    private store: Store,
    private bus: EventBus
  ) {}

  start(input: StartRunInput): Run {
    const id = `run-${Date.now()}-${randomUUID().slice(0, 8)}`;
    const provider = input.modelConfig?.provider ?? config.piProvider;
    const model = input.modelConfig?.model ?? input.model ?? config.piModel;
    const run: Run = {
      id,
      caseId: input.caseId,
      model: `${provider}/${model}`,
      mode: input.mode,
      status: "queued",
      startedAt: new Date().toISOString()
    };
    this.store.createRun(run);
    this.emit(id, "run_started", {
      caseId: input.caseId,
      mode: input.mode,
      model: run.model,
      task: input.task ?? "inspect"
    });

    if (input.requireApproval) {
      void this.beginWithApproval(run, input);
    } else {
      this.store.updateRun(id, { status: "running" });
      this.launch(run, input);
    }
    return run;
  }

  private launch(run: Run, input: StartRunInput): void {
    if (input.mode === "mock") {
      void this.runMock(run, { ...input, autoApprove: true });
    } else {
      void this.runLive(run, input);
    }
  }

  private async beginWithApproval(run: Run, input: StartRunInput): Promise<void> {
    const contract = await this.loadContract(input.caseId);
    this.emit(run.id, "plan_created", {
      contract,
      steps: [
        "open-project",
        "snapshot",
        "read-project",
        "extract-constraints",
        "apply-patches",
        "wait-for-persist",
        "export-netlist-bom",
        "run-erc-drc",
        "semantic-diff",
        "human-approval"
      ]
    });
    this.store.updateRun(run.id, { status: "waiting_approval" });
    this.emit(run.id, "approval_required", {
      reason: "Review the change contract before execution. The agent will not write the project until approved.",
      contract
    });
    this.pendingStarts.set(run.id, { run, input });
  }

  approve(runId: string): void {
    this.store.recordApproval(runId, "approved");
    this.emit(runId, "approval_required", { decision: "approved" });
    const pendingStart = this.pendingStarts.get(runId);
    if (pendingStart) {
      this.pendingStarts.delete(runId);
      this.store.updateRun(runId, { status: "running" });
      this.launch(pendingStart.run, pendingStart.input);
      return;
    }
    this.pendingApprovals.get(runId)?.resolve(true);
    this.pendingApprovals.delete(runId);
  }

  reject(runId: string): void {
    this.store.recordApproval(runId, "rejected");
    this.emit(runId, "approval_required", { decision: "rejected" });
    if (this.pendingStarts.delete(runId)) {
      this.finish(runId, "failed", "approval rejected");
      return;
    }
    this.pendingApprovals.get(runId)?.resolve(false);
    this.pendingApprovals.delete(runId);
  }

  abort(runId: string): void {
    this.aborted.add(runId);
    this.pendingStarts.delete(runId);
    this.children.get(runId)?.kill("SIGTERM");
    this.pendingApprovals.get(runId)?.resolve(false);
    this.pendingApprovals.delete(runId);
    this.finish(runId, "aborted", "aborted by user");

    const snapshot = this.snapshots.get(runId);
    if (!snapshot) {
      this.emit(runId, "error", {
        message: "aborted before a project snapshot existed; the project was not modified"
      });
      return;
    }
    this.rollbackOnExit.add(runId);
    if (!this.children.has(runId)) {
      this.rollbackOnExit.delete(runId);
      void this.rollbackAfterAbort(runId, snapshot);
    }
  }

  /**
   * Restore the pre-run snapshot after an abort. The editor session is already
   * gone, so the project folder is replaced file-by-file and then compared with
   * the snapshot to prove no half-written source survived.
   */
  private async rollbackAfterAbort(runId: string, snapshot: SnapshotRef): Promise<void> {
    this.emit(runId, "eda_operation", {
      op: "rollback_started",
      snapshotPath: snapshot.snapshotPath
    });
    await sleep(1500);
    try {
      // Destroy the interrupted session first: it still points at the folder
      // that is about to be replaced, and a stale session blocks the next open.
      const sessionId = this.edaSessions.get(runId);
      this.edaSessions.delete(runId);
      if (sessionId) {
        const closed = await closeEditorSession(sessionId);
        this.emit(runId, "eda_operation", { op: "editor_closed", sessionId, closed });
      }
      const result = await restoreSnapshot(snapshot);
      this.emit(runId, "rollback_completed", {
        projectDir: result.projectDir,
        snapshotPath: result.snapshotPath,
        filesCompared: result.mismatched.length + result.missing.length + result.extra.length,
        mismatched: result.mismatched,
        missing: result.missing,
        extra: result.extra,
        clean: result.clean
      });
      if (!result.clean) {
        this.emit(runId, "error", {
          message: "rollback completed but the project tree differs from the snapshot",
          mismatched: result.mismatched,
          missing: result.missing,
          extra: result.extra
        });
      }
    } catch (error) {
      this.emit(runId, "error", { message: `rollback failed: ${String(error)}` });
    }
  }

  private emit(runId: string, type: EventType, payload: Record<string, unknown>): RunEvent {
    const event: RunEvent = {
      seq: this.store.nextSeq(runId),
      ts: new Date().toISOString(),
      runId,
      type,
      payload
    };
    this.store.appendEvent(event);
    this.bus.publish(event);
    return event;
  }

  private finish(runId: string, result: "passed" | "failed" | "aborted", reason?: string): void {
    if (this.finished.has(runId)) return;
    this.finished.add(runId);
    const status = result === "passed" ? "passed" : result === "aborted" ? "aborted" : "failed";
    this.store.updateRun(runId, {
      status,
      result,
      finishedAt: new Date().toISOString()
    });
    this.emit(runId, "run_finished", { result, reason: reason ?? "" });
    if (result === "passed") this.indexVerifiedPatches(runId);
  }

  /**
   * Only patches from a fully verified run enter the reuse index: every
   * verification_result must have passed and at least one must exist.
   */
  private indexVerifiedPatches(runId: string): void {
    const run = this.store.getRun(runId);
    if (!run) return;
    const events = this.store.getEvents(runId);
    const checks = events.filter((event) => event.type === "verification_result");
    if (checks.length === 0) return;
    const allPassed = checks.every(
      (event) => String((event.payload as { status?: string }).status ?? "") === "passed"
    );
    if (!allPassed) return;
    for (const event of events) {
      if (event.type !== "patch_applied") continue;
      const patch = (event.payload as { patch?: Record<string, unknown> }).patch;
      if (!patch) continue;
      this.store.addKnowledge({
        id: randomUUID(),
        runId,
        caseId: run.caseId,
        op: String(patch.op ?? ""),
        target: String(patch.target ?? ""),
        before: String(patch.before ?? ""),
        after: String(patch.after ?? ""),
        net: String(patch.net ?? ""),
        verified: true,
        createdAt: new Date().toISOString()
      });
    }
  }

  private async loadContract(caseId: string): Promise<Record<string, unknown>> {
    const path = join(config.fixturesDir, caseId, "contract.json");
    try {
      return JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
    } catch {
      return {
        change_id: `${caseId.toUpperCase()}-001`,
        base_project: `fixtures/${caseId}/project.eprj3`,
        request: { type: "custom", description: "demo change" },
        locked: { nets: [], components: [] },
        allowed_changes: [{ op: "update_attribute", targets: [], reason: "demo" }],
        verify: {}
      };
    }
  }

  private async runMock(run: Run, input: StartRunInput): Promise<void> {
    const d = config.mockDelayMs;
    try {
      const contract = await this.loadContract(input.caseId);
      await sleep(d);
      if (!input.requireApproval) {
        this.emit(run.id, "plan_created", {
          contract,
          steps: [
            "open-project",
            "snapshot",
            "read-project",
            "extract-constraints",
            "apply-patches",
            "wait-for-persist",
            "export-netlist-bom",
            "run-erc-drc",
            "semantic-diff",
            "human-approval"
          ]
        });
      }

      for (const [toolName, args] of [
        ["eda_detect", {}],
        ["eda_doctor", {}],
        ["eda_mode", {}]
      ] as Array<[string, Record<string, unknown>]>) {
        await sleep(d);
        this.emit(run.id, "tool_call", { phase: "start", toolName, args });
        await sleep(d);
        this.emit(run.id, "tool_call", {
          phase: "end",
          toolName,
          isError: false,
          result: { ok: true, demo: true }
        });
      }

      await sleep(d);
      this.emit(run.id, "eda_operation", {
        action: "open",
        headless: true,
        project: contract.base_project
      });

      const patch = {
        id: "p1",
        op: "replace_component",
        target: "D1",
        before: "SMAJ12A",
        after: "SMBJ36A",
        reason: "TVS reverse standoff must cover 24V input"
      };
      await sleep(d);
      this.emit(run.id, "patch_proposed", { patch });

      if (!input.autoApprove) {
        this.store.updateRun(run.id, { status: "waiting_approval" });
        this.emit(run.id, "approval_required", {
          reason: "The change writes to the project. Approve to continue."
        });
        const approved = await new Promise<boolean>((resolve) => {
          this.pendingApprovals.set(run.id, { resolve });
        });
        if (!approved) {
          this.finish(run.id, this.aborted.has(run.id) ? "aborted" : "failed", "approval rejected");
          return;
        }
        this.store.updateRun(run.id, { status: "running" });
      }

      await sleep(d);
      this.emit(run.id, "patch_applied", { patch, evidence: "artifacts/demo/d1.json" });

      for (const level of ["V0", "V1", "V2", "V3"] as const) {
        await sleep(d);
        this.emit(run.id, "verification_started", { level });
        await sleep(d);
        this.emit(run.id, "verification_result", {
          level,
          name: verificationName(level),
          status: "passed",
          detail: verificationDetail(level),
          durationMs: Math.round(d / 2)
        });
      }

      await sleep(d);
      this.emit(run.id, "artifact_written", {
        name: "ECO.md",
        path: `artifacts/${run.id}/ECO.md`
      });
      this.emit(run.id, "artifact_written", {
        name: "netlist.diff",
        path: `artifacts/${run.id}/netlist.diff`
      });
      this.finish(run.id, "passed");
    } catch (error) {
      this.emit(run.id, "error", { message: String(error) });
      this.finish(run.id, "failed", String(error));
    }
  }

  private async runLive(run: Run, input: StartRunInput): Promise<void> {
    const projectPath = await resolveCaseProject(input.caseId);
    const isEcoTask =
      input.task === "eco-sensor-output" ||
      input.task === "eco-fault-injection" ||
      input.task === "eco-mcu-substitution" ||
      input.task === "eco-connector-costdown" ||
      input.task === "eco-industrial-input";
    const isFault = input.task === "eco-fault-injection";
    const isMcuTask = input.task === "eco-mcu-substitution";
    const ecoPrompt =
      projectPath && isEcoTask && !isMcuTask
        ? [
            "Use the hardware-eco skill and the eco_* tools.",
            `Project: ${projectPath}`,
            (isFault
              ? "Task: ECO-FAULT-INJECTION. This is an intentional negative test: add the same AHT20 + MOSFET output, but deliberately swap the AHT20 I2C SDA and SCL connections. The verifier must reject it and you must roll back. Never leave the project modified."
              : "Task: ECO-SENSOR-OUTPUT. Add an AHT20 temperature/humidity sensor and a low-side MOSFET output to the existing 25-part USB-C STM32F103 sensor node."),
            "Locked invariants: USB_5V, 3V3, GND, NRST, OSC_IN, OSC_OUT, SWDIO, SWCLK, I2C_SCL, I2C_SDA, LED_PWR, LED_USER, LED_USER_A; components J1, U1, U2, Y1, J2, J3, R5, R6. Do not remove or move existing components.",
            "Steps:",
            "1. eda_open the project headless.",
            "2. eco_parse_project. Use Board2 / Schematic2 / P1. Record projectId, schematicName, pageName, pageUuid.",
            "3. eco_snapshot with projectPath and label sensor-output.",
            "4. eco_export before to artifacts/eco-sensor-output/before with prefix before. Record beforeNetlistPath, beforeDrcPath.",
            "5. eco_add_component: U4 device AHT20 at x=280 y=400 value=AHT20; C9 device 0603 at x=400 y=400 value=100nF; Q1 device AO3400 at x=280 y=550 value=AO3400; R9 device 0402 at x=400 y=520 value=100; R10 device 0402 at x=400 y=580 value=10k; D4 device 1N4148 at x=480 y=550 value=1N4148; J4 device KF2EDGK-5.08-2P at x=600 y=680 value=LOAD.",
            (isFault
              ? "6. eco_connect_net: net 3V3 pins U4.2 C9.1 D4.1 J4.1; net GND pins U4.5 C9.2 Q1.2 R10.2; for the negative test connect net I2C_SCL to U4.4 (SDA) and net I2C_SDA to U4.3 (SCL); net FAN_GATE pins U2.16 R9.1 R10.1; net LOAD_NEG pins Q1.3 D4.2 J4.2."
              : "6. eco_connect_net: net 3V3 pins U4.2 C9.1 D4.1 J4.1; net GND pins U4.5 C9.2 Q1.2 R10.2; net I2C_SCL pin U4.3; net I2C_SDA pin U4.4; net FAN_GATE pins U2.16 R9.1 R10.1; net LOAD_NEG pins Q1.3 D4.2 J4.2."),
            "7. eco_export after to artifacts/eco-sensor-output/after with prefix after. Record afterNetlistPath and afterDrcPath.",
            '8. eco_verify with beforeNetlistPath, afterNetlistPath, drcPath=afterDrcPath, expectedComponentCount=32, expectedNets=["FAN_GATE","LOAD_NEG","I2C_SCL","I2C_SDA","3V3","GND"], allowedChangedNets=["3V3","GND","I2C_SCL","I2C_SDA","FAN_GATE","LOAD_NEG"], lockedComponents=["J1","U1","U2","Y1","J2","J3","R5","R6"], expectedNetPins={"FAN_GATE":["R10.1","R9.1","U2.16"],"LOAD_NEG":["D4.2","J4.2","Q1.3"],"I2C_SCL":["J3.2","R5.2","U2.42","U4.3"],"I2C_SDA":["J3.3","R6.2","U2.43","U4.4"]}.',
            (isFault
              ? "9. The correct expectedNetPins must make eco_verify fail on pin-level expectations. Call eco_rollback with snapshotPath and projectPath, then eda_close."
              : "9. If passed, eda_close the session and summarize the added sensor/output with the verification checks."),
            (isFault
              ? "10. Report the failing V3 check and confirm the project was rolled back. This negative test must end as failed, not passed."
              : "10. If failed, eco_rollback with snapshotPath and projectPath, eda_close, and report the failing check. Do not claim success without eco_verify passing.")
          ].join(" ")
        : undefined;
    const mcuPrompt =
      projectPath && isMcuTask
        ? [
            "Use the hardware-eco skill and the eco_* tools.",
            `Project: ${projectPath}`,
            "Task: ECO-MCU-SUBSTITUTION. Replace U2 STM32F103C8T6 with GD32F303CCT6, a pin-compatible LQFP-48 domestic MCU. Keep every existing net and every other component unchanged.",
            "This is a supply-chain substitution: the schematic topology must stay identical; only U2's device/BOM attributes change. The PCB footprint is the same LQFP-48, so do not move or rewire other parts.",
            "Steps:",
            "1. eda_open the project headless.",
            "2. eco_parse_project. Use Board2 / Schematic2 / P1. Record projectId, schematicName, pageName, pageUuid.",
            "3. eco_snapshot with projectPath and label mcu-substitution.",
            "4. eco_export before to artifacts/eco-mcu-substitution/before with prefix before. Record beforeNetlistPath and beforeDrcPath.",
            "5. eco_replace_component with designator U2 and deviceName GD32F303CCT6.",
            "6. eco_export after to artifacts/eco-mcu-substitution/after with prefix after. Record afterNetlistPath and afterDrcPath.",
            '7. eco_verify with beforeNetlistPath, afterNetlistPath, drcPath=afterDrcPath, expectedComponentCount=32, expectedNets=[], allowedChangedNets=[], lockedComponents=["J1","R7","R8","U1","C1","C2","C3","R1","D2","U2","C4","C5","Y1","C6","C7","R2","SW1","C8","R3","J2","R4","D3","J3","R5","R6","U4","C9","Q1","R9","R10","D4","J4"], expectedNetPins={"FAN_GATE":["R10.1","R9.1","U2.16"],"LOAD_NEG":["D4.2","J4.2","Q1.3"],"I2C_SCL":["J3.2","R5.2","U2.42","U4.3"],"I2C_SDA":["J3.3","R6.2","U2.43","U4.4"]}.',
            "8. If passed, eda_close the session and summarize the BOM/substitution result. If failed, eco_rollback with snapshotPath and projectPath, eda_close, and report the failing check."
          ].join(" ")
        : undefined;

    const connectorPrompt =
      projectPath && input.task === "eco-connector-costdown"
        ? [
            "Use the hardware-eco skill and the eco_* tools.",
            `Project: ${projectPath}`,
            "Task: ECO-USB-C-COSTDOWN. Replace the 16P USB-C connector J1 (USB-CF-SMT-013-HB, 20 pin) with a 6P power-only USB-C connector (USB-TYPE-C6P, 7 pin) to reduce connector pins and footprint.",
            "This is a non-pin-to-pin substitution. Do not use eco_replace_component: use eco_remove_component for J1, eco_add_component for the 6P connector, then eco_connect_net to remap VBUS/GND/CC1/CC2.",
            "Locked invariants: 3V3, NRST, SWDIO, SWCLK, I2C_SCL, I2C_SDA, FAN_GATE, LOAD_NEG; components U1, U2, U4, Q1, Y1, J2, J3, J4, R7, R8. Do not change the rest of the board.",
            "Steps:",
            "1. eda_open the project headless.",
            "2. eco_parse_project. Use Board2 / Schematic2 / P1. Record projectId, schematicName, pageName, pageUuid.",
            "3. eco_snapshot with projectPath and label connector-costdown.",
            "4. eco_export before to artifacts/eco-connector-costdown/before with prefix before. Record beforeNetlistPath and beforeDrcPath.",
            "5. eco_remove_component J1.",
            "6. eco_add_component J1 device USB-TYPE-C6P at x=120 y=150 value=USB-C 6P.",
            "7. eco_connect_net: net USB_5V pins J1.B9 J1.A9; net GND pins J1.B12 J1.A12 J1.7; net CC1 pin J1.A5; net CC2 pin J1.B5.",
            "8. eco_export after to artifacts/eco-connector-costdown/after with prefix after. Record afterNetlistPath and afterDrcPath.",
            '9. eco_verify with beforeNetlistPath, afterNetlistPath, drcPath=afterDrcPath, expectedComponentCount=32, expectedNets=[], allowedChangedNets=["USB_5V","GND","CC1","CC2"], lockedComponents=["U1","U2","U4","Q1","Y1","J2","J3","J4","R7","R8"], expectedNetPins={"USB_5V":["C1.1","J1.A9","J1.B9","U1.3"],"CC1":["J1.A5","R7.1"],"CC2":["J1.B5","R8.1"]}.',
            "10. If passed, eda_close and summarize the connector substitution and cost-down evidence. If failed, eco_rollback, eda_close, and report the failing check."
          ].join(" ")
        : undefined;

    const routerPrompt =
      input.task === "router-from-scratch"
        ? [
            "Use the hardware-eco skill and the board_* tools. This is a from-scratch build, not an ECO.",
            "Read designs/luban-router.json first: it lists every part (designator, supplierId, value, schematic x/y), every net, and the PCB placements in mil.",
            "Task: build the OpenWrt MT7688 5-port router development board from scratch.",
            "Steps:",
            "1. eda_open headless with no path.",
            "2. board_create_project with name LubanRouter<timestamp>. Keep the returned projectUuid, schematicName and pageName.",
            "3. board_add_parts with every design.parts entry.",
            "4. board_label_nets with design.nets. If it reports conflicts, move the conflicting part by 100 units and retry.",
            "5. board_export_netlist with outDir artifacts/router-from-scratch prefix router. It writes the netlist/BOM/PNG/DRC files there and returns components/nets. Require components=39 and nets=43; if not, inspect the returned netlist file and fix labels. Do not search the filesystem.",
            "6. board_sync_pcb with boardMm {width:160,height:100} and design.pcbPlacements.",
            "7. board_route_pcb. Report tracks, vias and DRC counts.",
            "8. board_export_pcb with outDir artifacts/router-from-scratch (includeStep=false). Then board_export_step with format=step to write the 24MB STEP directly to the same outDir.",
            "9. board_3d_preview and report the preview tab (headless sessions may not expose engine info).",
            "10. Summarize components, nets, tracks, vias, DRC and every exported file. Never claim success without the netlist counts and the route result."
          ].join(" ")
        : undefined;

    const industrialPrompt =
      projectPath && input.task === "eco-industrial-input"
        ? [
            "Use the hardware-eco skill and the eco_* tools.",
            `Project: ${projectPath}`,
            "Task: ECO-INDUSTRIAL-INPUT. Convert the USB-C 5V board into a 12–24V industrial input board. Remove the USB-C connector and CC resistors, add a 2-pin 5.08mm terminal, fuse, TVS and an LM2596 buck to 5V; keep the existing 3.3V LDO, MCU, AHT20 sensor, MOSFET output, SWD and I2C nets unchanged.",
            "Locked invariants: 3V3, NRST, SWDIO, SWCLK, I2C_SCL, I2C_SDA, FAN_GATE, LOAD_NEG; components U1, U2, U4, Q1, Y1, J2, J3, J4, R5, R6. Do not change the MCU/sensor/output circuitry.",
            "Steps:",
            "1. eda_open the project headless.",
            "2. eco_parse_project. Use Board2 / Schematic2 / P1.",
            "2b. Optionally call eco_reuse (op/target/net) to review previously verified patches; use them as precedent, never as proof.",
            "3. eco_snapshot label industrial-input.",
            "4. eco_export before to artifacts/eco-industrial-input/before prefix before.",
            "5. eco_remove_component J1, R7, R8.",
            "6. eco_add_component: J5 KF2EDGK-5.08-2P at 820,120 value=12-24V; F1 ASMD1206-020 at 900,120 value=0.2A; D5 SMBJ24A at 900,180 value=TVS; U5 LM2596S-ADJ at 1020,150 value=LM2596S-ADJ; L1 33uH at 820,230 value=33uH; D7 SS34 at 900,230 value=SS34; C10 100uf 50V at 820,300 value=100uF/50V; C11 220UF/16V_C9900025507 at 950,300 value=220uF/16V; C12 0603 at 820,360 value=100nF; R11 0402 at 900,360 value=10k; R12 0402 at 960,360 value=3.24k.",
            "7. eco_connect_net: VIN_24V J5.1 F1.1; VIN_FUSED F1.2 D5.1 U5.1 C10.1 C12.1; GND J5.2 D5.2 U5.3 U5.5 U5.6 C10.2 C11.2 C12.2 D7.2 R12.2; BUCK_SW U5.2 L1.1 D7.1; USB_5V L1.2 C11.1 U1.3 C1.1 R11.1; BUCK_FB U5.4 R11.2 R12.1.",
            "8. eco_export after to artifacts/eco-industrial-input/after prefix after.",
            '9. eco_verify: expectedComponentCount=40, expectedNets=["VIN_24V","VIN_FUSED","BUCK_SW","BUCK_FB","USB_5V","3V3","GND"], allowedChangedNets=["CC1","CC2","USB_5V","GND","VIN_24V","VIN_FUSED","BUCK_SW","BUCK_FB"], lockedComponents=["U1","C1","C2","C3","R1","D2","U2","C4","C5","Y1","C6","C7","R2","SW1","C8","R3","J2","R4","D3","J3","R5","R6","U4","C9","Q1","R9","R10","D4","J4"], expectedNetPins={"VIN_24V":["F1.1","J5.1"],"BUCK_FB":["R11.2","R12.1","U5.4"],"BUCK_SW":["D7.1","L1.1","U5.2"],"USB_5V":["C1.1","C11.1","L1.2","R11.1","U1.3"],"I2C_SCL":["J3.2","R5.2","U2.42","U4.3"],"I2C_SDA":["J3.3","R6.2","U2.43","U4.4"],"FAN_GATE":["R10.1","R9.1","U2.16"],"LOAD_NEG":["D4.2","J4.2","Q1.3"]}, electrical={"rails":{"VIN_24V":24,"VIN_FUSED":24,"USB_5V":5,"3V3":3.3},"dividers":[{"name":"buck 5V","vref":1.23,"rTop":10000,"rBottom":3240,"expectedVout":5.0,"tolerancePct":5}],"limits":[{"designator":"C10","maxVoltage":50,"net":"VIN_FUSED"},{"designator":"D5","maxVoltage":24,"net":"VIN_FUSED"}],"pullups":[{"net":"I2C_SCL","rail":"3V3"},{"net":"I2C_SDA","rail":"3V3"}]}.',
            "10. If passed, eda_close and summarize the 12–24V input, buck design and verification. If failed, eco_rollback, eda_close, and report the failing check."
          ].join(" ")
        : undefined;

    const prompt =
      input.prompt ??
      routerPrompt ??
      industrialPrompt ??
      connectorPrompt ??
      mcuPrompt ??
      ecoPrompt ??
      [
        "Use the hardware-eco skill.",
        `Case: ${input.caseId}.`,
        ...(projectPath
          ? [
              `This is a read-only inspection of the real project at ${projectPath}.`,
              "Call eda_detect, eda_doctor and eda_mode first.",
              `Then eda_open the project headless, call eco_parse_project to get projectId and pageUuid, call eco_export with outDir 'artifacts/${run.id}/inspect' and prefix 'inspect' to export netlist/BOM/PNG/DRC, read the component and net counts, and close the session with eda_close.`,
              "Do not modify or save anything. Summarize the real component, net and DRC counts."
            ]
          : [
              "This is a read-only smoke run: call eda_detect, eda_doctor, eda_mode, then stop.",
              "Do not open, modify or save any project."
            ])
      ].join(" ");

    const provider = input.modelConfig?.provider ?? config.piProvider;
    const model = input.modelConfig?.model ?? input.model ?? config.piModel;
    const env = { ...process.env };
    let agentDir: string | undefined;
    let effectiveProvider = provider;

    if (input.modelConfig?.baseUrl && input.modelConfig.apiKey) {
      // Reviewer supplied an OpenAI-compatible endpoint. Keep the key in a
      // per-run agent dir, never in the repo or the server's persistent config.
      agentDir = await mkdtemp(join(tmpdir(), "luban-agent-"));
      const models = {
        providers: {
          custom: {
            name: "Reviewer model",
            baseUrl: input.modelConfig.baseUrl,
            api: "openai-completions",
            apiKey: input.modelConfig.apiKey,
            models: [{ id: model, name: model }]
          }
        }
      };
      await writeFile(join(agentDir, "models.json"), JSON.stringify(models), { mode: 0o600 });
      effectiveProvider = "custom";
    } else if (input.modelConfig?.apiKey) {
      const keyVar = envForProvider(input.modelConfig.provider);
      if (keyVar) env[keyVar] = input.modelConfig.apiKey;
    }

    const args = [
      "--mode",
      "rpc",
      "--no-session",
      "-ne",
      "-e",
      config.piExtension,
      "--skill",
      config.piSkill,
      "--provider",
      effectiveProvider,
      "--model",
      model,
      "--thinking",
      process.env.LUBAN_PI_THINKING ?? "high"
    ];
    if (agentDir) args.push("--agent-dir", agentDir);

    this.emit(run.id, "tool_call", {
      phase: "start",
      toolName: "pi",
      args: { provider: effectiveProvider, model }
    });

    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(config.piBin, args, {
        cwd: config.repoRoot,
        env,
        stdio: ["pipe", "pipe", "pipe"]
      });
    } catch (error) {
      this.emit(run.id, "error", { message: `failed to spawn pi: ${String(error)}` });
      this.finish(run.id, "failed");
      return;
    }
    this.children.set(run.id, child);

    let settled = false;
    let stdoutBuffer = "";
    let stderrBuffer = "";
    let textBuffer = "";
    let textTimer: NodeJS.Timeout | undefined;
    const toolArgsById = new Map<string, Record<string, unknown>>();
    const flushText = () => {
      if (textTimer) {
        clearTimeout(textTimer);
        textTimer = undefined;
      }
      if (!textBuffer) return;
      this.emit(run.id, "assistant_text", { delta: textBuffer });
      textBuffer = "";
    };
    const liveTimeoutMs = Number(process.env.LUBAN_LIVE_TIMEOUT_MS ?? 60 * 60 * 1000);
    const timeout = setTimeout(() => {
      if (!settled) {
        this.emit(run.id, "error", {
          message: `live run timed out after ${Math.round(liveTimeoutMs / 60000)} minutes`
        });
        child.kill("SIGTERM");
      }
    }, liveTimeoutMs);

    const handleRecord = (record: Record<string, unknown>) => {
      const type = String(record.type ?? "");
      if (type === "tool_execution_start") {
        toolArgsById.set(String(record.toolCallId ?? ""), (record.args ?? {}) as Record<string, unknown>);
        this.emit(run.id, "tool_call", {
          phase: "start",
          toolName: record.toolName,
          toolCallId: record.toolCallId,
          args: record.args ?? {}
        });
      } else if (type === "tool_execution_update") {
        this.emit(run.id, "tool_call", {
          phase: "update",
          toolName: record.toolName,
          toolCallId: record.toolCallId,
          partial: record.partialResult ?? null
        });
      } else if (type === "tool_execution_end") {
        // Tool errors are often recovered by the agent (for example an empty
        // sheet); keep them visible in the event stream but do not fail the
        // whole run unless the process itself fails.
        this.emit(run.id, "tool_call", {
          phase: "end",
          toolName: record.toolName,
          toolCallId: record.toolCallId,
          isError: Boolean(record.isError),
          durationMs: record.durationMs,
          result: summarizeToolResult(record.result)
        });

        const toolName = String(record.toolName ?? "");
        const toolArgs =
          toolArgsById.get(String(record.toolCallId ?? "")) ??
          ((record.args ?? {}) as Record<string, unknown>);
        const toolDetails = ((record.result as { details?: Record<string, unknown> })?.details ??
          {}) as Record<string, unknown>;

        if (toolName === "eda_open") {
          const text = String(
            (record.result as { content?: Array<{ text?: string }> })?.content?.[0]?.text ?? ""
          );
          try {
            const parsed = JSON.parse(text) as { value?: { sessionId?: string } };
            const sessionId = parsed?.value?.sessionId;
            if (sessionId) this.edaSessions.set(run.id, sessionId);
          } catch {
            // The open result was not JSON; the snapshot path is still recorded later.
          }
        } else if (toolName === "eco_snapshot") {
          const snapshotPath = String(toolDetails.snapshotPath ?? "");
          const projectPath = String(toolDetails.projectPath ?? toolArgs.projectPath ?? "");
          if (snapshotPath && projectPath) {
            this.snapshots.set(run.id, { snapshotPath, projectPath });
            this.emit(run.id, "eda_operation", {
              op: "snapshot",
              snapshotPath,
              projectPath
            });
          }
        } else if (toolName === "eco_add_component") {
          this.emit(run.id, "patch_applied", {
            patch: {
              op: "add_component",
              target: String(toolArgs.designator ?? ""),
              after: String(toolArgs.deviceName ?? ""),
              reason: `agent ECO: add ${String(toolArgs.deviceName ?? "component")}`
            }
          });
        } else if (toolName === "eco_remove_component") {
          this.emit(run.id, "patch_applied", {
            patch: {
              op: "remove_component",
              target: String(toolArgs.designator ?? ""),
              reason: "agent ECO: remove component"
            }
          });
        } else if (toolName === "eco_replace_component") {
          this.emit(run.id, "patch_applied", {
            patch: {
              op: "replace_component",
              target: String(toolArgs.designator ?? ""),
              before: String(toolDetails.from ?? ""),
              after: String(toolDetails.to ?? ""),
              reason: "agent ECO: pin-compatible MCU substitution"
            }
          });
        } else if (toolName === "eco_connect_net") {
          this.emit(run.id, "patch_applied", {
            patch: {
              op: "connect_net",
              target: String(toolArgs.net ?? ""),
              reason: "agent ECO: connect pins to net"
            }
          });
        } else if (toolName === "eco_export") {
          const artifacts = (toolDetails.artifacts ?? {}) as Record<string, string>;
          const hashes = (toolDetails.hashes ?? {}) as Record<string, string>;
          for (const [name, path] of Object.entries(artifacts)) {
            const sha256 = hashes[name] ?? "";
            this.store.addArtifact({
              id: randomUUID(),
              runId: run.id,
              name,
              path,
              sha256,
              createdAt: new Date().toISOString()
            });
            this.emit(run.id, "artifact_written", { name, path, sha256 });
          }
        } else if (toolName === "board_export_pcb") {
          const files = (toolDetails.files ?? []) as Array<{ name: string; size: number }>;
          for (const file of files) {
            this.emit(run.id, "artifact_written", { name: file.name, size: file.size });
          }
        } else if (toolName === "board_export_netlist") {
          const components = Number(toolDetails.components ?? 0);
          const nets = Number(toolDetails.nets ?? 0);
          this.emit(run.id, "verification_result", {
            level: "V2",
            name: "board netlist",
            status: components > 0 && nets > 0 ? "passed" : "failed",
            detail: `${components} components / ${nets} nets`
          });
          if (components > 0 && nets > 0) {
            this.verified.add(run.id);
            this.failures.delete(run.id);
          }
        } else if (toolName === "eco_verify") {
          const checks = (toolDetails.checks ?? []) as Array<Record<string, unknown>>;
          for (const check of checks) {
            this.emit(run.id, "verification_result", {
              level: String(check.level ?? "V2"),
              name: String(check.name ?? "eco check"),
              status: String(check.status ?? "failed"),
              detail: String(check.detail ?? "")
            });
          }
          if (toolDetails.passed === true) {
            this.verified.add(run.id);
            this.failures.delete(run.id);
          } else {
            this.failures.add(run.id);
          }
        } else if (toolName === "eco_rollback") {
          this.failures.add(run.id);
          this.emit(run.id, "error", { message: "agent rolled back the ECO after a failed check" });
        }
      } else if (type === "message_update") {
        const update = record.assistantMessageEvent as
          | { type?: string; delta?: string }
          | undefined;
        if (update?.type === "text_delta" && update.delta) {
          textBuffer += update.delta;
          if (!textTimer) {
            textTimer = setTimeout(() => {
              textTimer = undefined;
              flushText();
            }, 150);
          }
        }
      } else if (type === "agent_settled") {
        settled = true;
        clearTimeout(timeout);
        flushText();
        if (isEcoTask && !this.verified.has(run.id)) {
          this.failures.add(run.id);
          this.emit(run.id, "error", {
            message: "ECO task finished without a passing eco_verify (expected for fault injection)"
          });
        }
        const result = this.failures.has(run.id) ? "failed" : "passed";
        this.finish(run.id, result, "agent settled");
      }
    };

    child.stdout.on("data", (chunk: Buffer) => {
      stdoutBuffer += chunk.toString("utf8");
      let idx: number;
      while ((idx = stdoutBuffer.indexOf("\n")) >= 0) {
        const line = stdoutBuffer.slice(0, idx).trim();
        stdoutBuffer = stdoutBuffer.slice(idx + 1);
        if (!line) continue;
        try {
          handleRecord(JSON.parse(line) as Record<string, unknown>);
        } catch {
          this.emit(run.id, "error", { message: `non-JSON pi record: ${line.slice(0, 200)}` });
        }
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderrBuffer += chunk.toString("utf8");
      if (stderrBuffer.length > 8000) stderrBuffer = stderrBuffer.slice(-8000);
    });

    child.on("error", (error) => {
      this.emit(run.id, "error", { message: `pi process error: ${String(error)}` });
    });

    child.on("exit", (code) => {
      clearTimeout(timeout);
      if (agentDir) {
        setTimeout(() => {
          void rm(agentDir!, { recursive: true, force: true }).catch(() => undefined);
        }, 60_000).unref();
      }
      this.children.delete(run.id);
      if (!settled) {
        flushText();
        if (this.aborted.has(run.id)) {
          this.finish(run.id, "aborted", "pi stopped after abort");
        } else {
          this.emit(run.id, "error", {
            message: `pi exited with code ${code ?? "unknown"}`,
            stderr: stderrBuffer.slice(-2000)
          });
          this.finish(run.id, "failed");
        }
      }
      if (this.rollbackOnExit.delete(run.id)) {
        const snapshot = this.snapshots.get(run.id);
        if (snapshot) void this.rollbackAfterAbort(run.id, snapshot);
      }
    });

    child.stdin.write(
      JSON.stringify({
        id: "prompt-1",
        type: "prompt",
        message: prompt
      }) + "\n"
    );
  }
}

function summarizeToolResult(result: unknown): unknown {
  if (!result || typeof result !== "object") return result;
  const r = result as { content?: Array<{ type?: string; text?: string }>; details?: unknown };
  const text = r.content?.find((c) => c.type === "text")?.text ?? "";
  return {
    text: text.length > 1200 ? `${text.slice(0, 1200)}…` : text,
    details: r.details ?? null
  };
}

function verificationName(level: string): string {
  switch (level) {
    case "V0":
      return "format";
    case "V1":
      return "ERC/DRC";
    case "V2":
      return "netlist/BOM diff";
    case "V3":
      return "datasheet invariants";
    default:
      return level;
  }
}

function verificationDetail(level: string): string {
  switch (level) {
    case "V0":
      return "source records validated";
    case "V1":
      return "no new ERC/DRC errors";
    case "V2":
      return "only allowed changes detected";
    case "V3":
      return "pin mux, ratings and derating checks passed";
    default:
      return "ok";
  }
}
