# Contributing

Hardware reports, effect recommendations, documentation fixes and code reviews are welcome. For hardware reports, include exact panel model, firmware version, controller type, panel count, expected and actual behavior, and whether the issue occurs in raw 1D or mapped 2D mode. Redact network details, controller IDs, Wi-Fi credentials and private layout/backup files. Do not post unverified power wiring as a tested solution.

Run `node test.js` and `python3 test_deploy.py` before and after modifying the geometry or deployment modules. Keep standard WLED compatibility and backwards-compatible layout storage. Do not expand firmware allowlists without reviewing version-specific configuration and upload behavior. For destructive controller operations, preserve backups and require explicit user confirmation.

The repository owner should select a distribution license before accepting code contributions.
