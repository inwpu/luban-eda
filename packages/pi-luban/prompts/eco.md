---
description: Run a verification-gated board-level ECO
argument-hint: "<project.eprj3> <change request>"
---
Perform a board-level engineering change with the `hardware-eco` skill.

Project: ${1:-fixtures/case-01/power_board.eprj3}
Change request: ${@:2}

Start with `eda_detect`, `eda_doctor`, and `eda_mode`. Then open the project headless, snapshot it, read its topology and constraints, and produce a change contract. Do not write the project until the contract is shown and approved.

After approval, apply only the allowed patches through the editor Source APIs, wait for persist/canvas barriers, re-export netlist and BOM, run ERC/DRC, and verify every item in the contract. Report failures with the exact component/net and roll back to the snapshot.
