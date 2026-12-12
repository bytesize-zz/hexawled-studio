# Changelog

## Unreleased

- Publish a short setup guide and illustrated validation and troubleshooting guides. Show common diffuser behavior beside examples of wrong panel or zone output.

- Stop guided tests when an observation is recorded or End Test is pressed. Add a connector-by-connector color reference and use green for ready actions, blue for information, neutral Back, and red for Stop.

- Streamline standard installation to Controller, Layout, Apply and Done. Keep two panel checks optional and give each diagnostic a single home.

- Compare panel-center, independent-zone and exact shared-midpoint sampling in Advanced Troubleshooting. Show target and transmitted RGB differences for electrical and physical-only seams.
- Add a diagonal red/blue split and a matrix candidate that puts all 21 facing pairs on adjacent cells in the 18-panel fixture while retaining 108 unique addresses.

- Normalize diagonal and radial gradients to the occupied wall positions so sparse layouts use the full color range.
- Hold static diagnostics for 15 seconds, allow 15 seconds for each rotation sequence and 10 seconds per guided shared-edge pair. Show expected results and example mismatches during guided checks.

- Split the interface into Setup & Installation, optional guided Installation Validation and directly accessible Advanced Troubleshooting. Preserve the existing project format and storage keys.
- Use WLED JSON individual pixels for basic tests, with verified raw and mapped addressing, a shared physical RGB buffer, and recovery after an interrupted diagnostic. Retain bounded DDP for comparison and held gradients.
- Add geometry-independent alternating zones, six colors, split patterns, moving rows and columns, and reference comparison exports.
- Compare matrix occupancy, address coverage and geometric distortion. Offer valid isotropic candidates as explicitly applied experiments with backups.
- Confirm the 18-panel controller reports 108 physical addresses and 984 virtual positions by read-only inspection. Add controller and Chromium regressions. Physical testing of the new paths is pending.

- Added Mapping Validation with raw single-zone, shared-edge and rotation checks, plus horizontal, vertical, diagonal and radial gradients. Temporary DDP output returns control to WLED after each test.
- Detect all shared edges from panel positions and show connector, RGBIC zone, physical address, matrix coordinates and electrical link status for each pair.
- Audited the saved 18-panel layout and added geometry and controller simulations. The existing map algorithm, layout calibration and deployment engine are preserved. The 18-panel wall passed shared-edge and rotation checks.

- Calculate gradients from physical zone coordinates, preview per-zone RGB in Studio, and compare explicit 1D physical and 2D virtual addressing. Correct double dimming and test identical rendered buffers across sparse gaps and packet batches. Wall acceptance of the revised gradients is pending.

- Hold spatial gradients for photography, replace them when another pattern is selected, and restore WLED control with Stop.

## v0.5 public preview
- Prepared original working v0.5 for public distribution: removed author-specific controller address, require explicit controller address for API operations, refreshed documentation and contribution guidance.
- Corrected new-project default RGBIC progression to clockwise to match reported port 3 → port 2 observation; existing saved layouts remain unchanged. Added connector-order regression assertions.
- No changes to the deployment engine or mapping algorithm. Public-preview changes not physically retested.

## v0.5
- Automatic WLED deployment, backup and recovery, raw installation / mapped operation modes and spatial diagnostics.
- Original author's six-to-nine panel expansion completed without manual WLED configuration; prior layout automatically retained.

## v0.1–0.4
- Installation wizard, six-zone geometry, 20-panel software target, point-up and flat-top rotations, mirrored wiring view, physical connector numbering, calibration highlighting and JSON export.
