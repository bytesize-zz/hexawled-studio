# HexaWLED Studio — v0.5 public preview

Local installation and configuration wizard for Govee Glide Hexa **H6061** panels driven by standard WLED. No account, cloud, npm or pip dependencies. The lights run independently after deployment.

## Status

- Nine physical panels / 54 addressable RGBIC zones successfully deployed by the original author using v0.5, including expansion from six to nine panels without manual WLED configuration.
- Horizontal and vertical spatial diagnostics produced visible directional gradients on the wall. Many native non-matrix effects looked particularly good in this installation.
- The current 18-panel installation passed electrical and physical-only shared-edge checks and both rotation directions. The revised spatial gradients await wall verification.
- 20 panels / 120 zones is the software target, **not a validated electrical or power limit**.
- Automatic deployment currently accepts **WLED 16.0.1, ESP32, one forward WS281x bus (type 22), starting at zero, no skipped LEDs**. Other versions and hardware are not certified compatible. Offline planning and export do not require a controller.

## Getting started

Requires Python 3 and a current browser. From the repository directory:

```sh
python3 server.py
```

Open <http://127.0.0.1:8765>. Studio listens only on this computer.

1. Read the [hardware notes](docs/HARDWARE.md). In **Setup & Installation**, enter the private LAN IPv4 address of your WLED controller.
2. Choose the front-view orientation and first input edge. Add the panels in physical chain order using their printed output numbers.
3. Apply the configuration. Studio saves a backup, verifies the result, and gives you a link to WLED to choose a native effect.

The standard H6061 profile supplies the zone settings for new projects. **Validation** offers optional panel identification and a six-color check. Open **Advanced Troubleshooting** for individual zone tests, edge and rotation tests, spatial patterns, controller recovery, and map experiments.

Use **Matrix & export** to download the map for manual application. The settings download is an instruction manifest. The layout export stores your project and controller address privately. See the [mapping audit and acceptance procedure](docs/MAPPING-VALIDATION.md).

## Deployment and recovery

Studio reads the existing configuration, creates a local backup, switches off output, uploads the map and modified `cfg.json`, waits for the controller, verifies physical bus and matrix settings, and sets one full segment with a red test at brightness 25/255. It preserves the existing LED protocol, GPIO, color order and network settings in the copied configuration. It deliberately changes boot defaults to off, no boot preset and low brightness; disables runtime sync during commissioning; and replaces the current segment/effect. Saved presets are not overwritten but may refer to obsolete geometry. Re-enable sync deliberately after commissioning.

Backups are stored outside the web root under `~/.local/state/hexawled-studio/backups/`. They may contain network details, controller identity, settings and presets: **never publish them**. Find backups and Restore selected backup checks controller identity, restores the map and hardware configuration with safe boot defaults, and leaves output off. It is not a full exact-state restoration. No automatic rollback is attempted. If a deployment fails, inspect the log, recover the controller through its ordinary WLED backup/restore interface if necessary, and verify before retrying. Back up your controller separately before using this prototype. WLED settings PIN must be unlocked for deployment.

## Mapping

Physical address = `6 * panelIndex + localZone`. Front-view ports increase counterclockwise from input 0; back view is mirrored. RGBIC orientation is independent. A sparse rectangular matrix maps each physical address exactly once, with `-1` for empty cells. Compact mode is a spatial approximation; optional aspect correction uses a 2:3 scaling ratio. Prototype deployment limit: 255 cells per axis and 8192 total cells. A map that exceeds these limits is rejected. Not every native matrix effect looks good on a sparse matrix; this is expected. Try Expand 1D FX projections before changing the geometry algorithm.

## Development

```sh
node test.js
python3 -B -m unittest test_deploy test_mapping_validation test_browser
```

Node.js is needed only for development tests. Python controller tests use simulations. The optional browser regression uses headless Chromium and ChromeDriver and skips when either is unavailable. The [hardware checklist](docs/MAPPING-VALIDATION.md#minimal-physical-acceptance-checklist) covers the physical verification still pending for this branch.

See [architecture and roadmap](docs/ARCHITECTURE.md), [hardware notes](docs/HARDWARE.md), [contribution guide](CONTRIBUTING.md) and [changelog](CHANGELOG.md).

WLED references: [mapping](https://kno.wled.ge/advanced/mapping/), [JSON API](https://kno.wled.ge/interfaces/json-api/), [v16.0.1 upload implementation](https://github.com/wled/WLED/blob/v16.0.1/wled00/wled_server.cpp), [configuration implementation](https://github.com/wled/WLED/blob/v16.0.1/wled00/cfg.cpp).

Independent community project, not affiliated with Govee or WLED. Public distribution license to be selected by the repository owner before publication. No license to third-party firmware or trademarks is implied.

## Community & Contributions

HexaWLED Studio is an AI-assisted open-source project tested on real hardware. While the current implementation works, we actively welcome independent technical reviews, criticism and alternative approaches.

You don't need to contribute code to help. Hardware observations, compatibility tests, architectural suggestions and usability feedback are equally valuable.

- [GitHub Discussions](https://github.com/bytesize-zz/hexawled-studio/discussions) — Ideas, questions and technical discussions.
- [GitHub Issues](https://github.com/bytesize-zz/hexawled-studio/issues) — Bugs and concrete feature requests.
- [Original Reddit discussion](https://www.reddit.com/r/WLED/comments/1ygy0ki/will_it_yes_it_will_govee_glide_hexa_wled/) — Project announcement and community feedback.
