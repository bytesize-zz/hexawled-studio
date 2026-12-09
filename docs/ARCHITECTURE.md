# Architecture and roadmap

- `geometry.js`: pure layout, orientation, overlap detection, migration, sparse mapping.
- `app.js`, `index.html`: local wizard, browser storage, diagnostics and deployment controls.
- `server.py`: loopback-only HTTP server and private IPv4 relay. No external dependencies.
- `deploy.py`: WLED 16.0.1-specific upload, backup, readback, recovery and diagnostics.
- `test.js`, `test_deploy.py`: layout invariants and simulated deployment tests.

## Design principles

Preserve standard firmware and standalone WLED operation. The tool is for configuration, not mandatory rendering. Preserve existing layout schema and working map behavior. Keep physical port numbers separate from RGBIC addresses. Favor native WLED effects, presets and synchronization. Do not assume successful HTTP responses imply correct spatial output; verify readback and physical behavior. Do not claim compatibility with other firmware or panel models without tests.

## Roadmap

- v0.6: Effect Laboratory: discover native effects and palettes from WLED, control speed/intensity/projection, investigate whether live preview exposes physical or virtual pixels, save favorites and native presets. No custom renderer required.
- Later: layout planning and valid chain routing; multiple installations; power injection markers after electrical investigation; optional topology-aware effects through presets or external DDP rendering; additional panel profiles.
- Validation gaps: complete per-zone check, full power-cycle persistence, synchronization, power consumption, 20-panel electrical validation and tests on other controllers.
