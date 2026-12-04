---
name: hardware-eco
description: Plan, apply and verify a board-level engineering change (ECO) on an existing .eprj3 project using JLCEDA Pro CLI. Use when the user asks to upgrade a rail, replace an MCU/connector, cost-down a part, or prove that a schematic change did not break locked constraints.
license: Apache-2.0
---

# Hardware ECO workflow

You are operating on a real, already-validated schematic. The goal is a **minimal, verifiable change**, not a rewrite.

## Hard rules

1. **No write without a contract.** If the user has not supplied a change contract, call `eco_plan` with a contract you derive, and stop for approval before writing.
2. **Discover, do not recall.** Before using any editor API, call `eda_doc` for the exact class/method on the installed client. Version-bound facts only.
3. **Check every envelope.** A CLI response with `ok:false` is a failure; a Source API call inside `invoke` also returns its own `{ok,...}`. Throw on either.
4. **Wait for the right barrier.** After a Source write: `waitForPersistReady` before disk reads/handoff; `waitForAllDocsConsistent` before netlist/DRC/region reads.
5. **Stay inside the project.** Write only under the roots returned by `eda.sys_FileSystem.getProjectsPaths()`.
6. **Never touch user sessions.** Only close sessions you created, with `eda_close`.
7. **Human gate.** Any destructive change (remove component, rename net, delete wire) needs explicit approval.

## Procedure

1. `eda_detect` — record executable/version/edition.
2. `eda_doctor` and `eda_mode` — confirm the bridge and run mode.
3. `eda_open` with `headless=true` and the project path.
4. Snapshot the `.eprj3` folder (copy + SHA-256 manifest) before any write.
5. Read the project:
   - `eda_invoke` → `dmt_Project.getCurrentProjectInfo()`, `dmt_Schematic.getAllSchematicsInfo()`.
   - Export netlist and BOM via `sch_ManufactureData.getNetlistFile()` / `getBomFile()`; convert File to base64.
6. Derive the contract:
   - locked nets/components/interfaces/board;
   - allowed changes with a reason each;
   - verification items V0–V3.
7. Plan patches as a list of `{op,target,field,before,after,reason,preconditions,postconditions}`.
8. Apply patches through Source APIs (`sch_SourcePrimitiveComponent.update/replace`, `sch_SourcePrimitiveAttribute`, `sch_SourcePrimitiveWire`). Prefer `replace` to keep `Unique ID`.
9. `waitForPersistReady` → re-export netlist/BOM → `waitForAllDocsConsistent` → `sch_Drc.check(true,false,true)`.
10. Verify:
    - locked items unchanged;
    - netlist diff subset of allowed;
    - BOM delta within tolerance;
    - datasheet invariants (pin mux, absolute max, derating, divider, saturation).
11. `eco_report` — write ECO.md with every change, reason, evidence path and hash.
12. `eda_close` the session.

## Failure handling

- If any verification fails, do not claim success. Roll back to the snapshot, report the failing level and the exact component/net.
- If a CLI call times out, inspect `error.cause.executionState` before retrying; avoid duplicating side effects.
- If the installed API differs from your expectation, re-query `eda_doc` and adapt; never silently continue.

## Scope

Supported: schematic ECO, BOM, netlist, ERC/DRC, manufacture exports.
Not supported: automatic PCB placement/routing (PCB Source is alpha), high-speed/EMI/thermal sign-off.
