# Architecture and roadmap

- geometry.js owns the pure layout, orientation, overlap checks, adjacencies, migration and baseline sparse mapping.
- navigation.js, app.js and index.html share browser storage, controller selection and the layout across the three UI areas.
- gradient.js samples physical zone positions. matrix_analysis.js evaluates experimental cell quantization without changing the saved project.
- validation.js coordinates guided observations, advanced patterns, readback and comparative evidence export.
- mapping_validation.py builds canonical physical frames, validates WLED prerequisites, converts addresses, encodes JSON and DDP, and handles temporary state.
- server.py provides the loopback HTTP server, private IPv4 relay, operation lock and interrupted JSON diagnostic recovery. deploy.py manages WLED 16.0.1 deployment, durable configuration backups and restore.
- test.js covers geometry and pure UI state. test_deploy.py and test_mapping_validation.py use simulated controllers. test_browser.py covers navigation and shared state in Chromium with mocked WLED responses.

## Design principles

Preserve standard firmware and standalone WLED operation. The tool is for configuration, not mandatory rendering. Preserve existing layout schema and working map behavior. Keep physical port numbers separate from RGBIC addresses. Favor native WLED effects, presets and synchronization. Do not assume successful HTTP responses imply correct spatial output; verify readback and physical behavior. Do not claim compatibility with other firmware or panel models without tests.

## Roadmap

- Future Effect Laboratory: discover native effects and palettes from WLED, control speed/intensity/projection, investigate whether live preview exposes physical or virtual pixels, save favorites and native presets. No custom renderer required.
- Later: layout planning and valid chain routing; multiple installations; power injection markers after electrical investigation; optional topology-aware effects through presets or external DDP rendering; additional panel profiles.
- Validation gaps include physical acceptance of the diagnostic and experimental mapping, full power-cycle persistence, synchronization, power characterization, 20-panel electrical validation and tests on other controllers.
