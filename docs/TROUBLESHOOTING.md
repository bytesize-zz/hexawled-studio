# Advanced Troubleshooting

Open **Advanced Troubleshooting** from the top of Studio. Start with **Patterns**. If a test fails before any lights change, read its status and check the controller before interpreting the wall.

## A panel or zone lights in the wrong place

1. **Identify a panel** in [optional Validation](VALIDATION.md) to check panel order.
2. In **Patterns → Single RGBIC zone**, choose a panel connector or enter the physical LED address. Compare which edge is brightest. Some light reaching the center and other edges of the selected panel is expected.
3. If a different panel responds, check the project’s cable order and the physical LED count in **Controller & recovery → Read controller configuration**. A six-zone panel uses six consecutive physical addresses, starting with address 0 on the first panel.
4. If the correct panel responds but a different edge is brightest, compare **Clockwise / counterclockwise sequence** with the correct front or rear view. Review calibration in **Matrix & export** if the sequence points to a consistent orientation mismatch.

![A single red zone still spreads light across one panel, and alternating red and dark zones can make most of the panel look red.](images/zone-spill.svg)

The alternating red/dark test looked mostly red on the reference wall even though the individually selected zones responded. A missing response to a single-zone test, a hotspot at the wrong connector, or a different panel responding is stronger evidence of an addressing problem.

## A gradient looks stepped or a seam stays visible

1. Run a horizontal, vertical, or diagonal **red/blue split**. Where the boundary crosses a panel you may see both colors blend. If the boundary falls between panels, nearby panels can each look mostly uniform. Visibility varies with direction and layout.
2. For a seam, select a gradient in **Patterns**. Use **Shared-edge midpoints**, run the pattern, then open **Facing-zone RGB differences**. This mode gives both facing zones the same target color, including where two panels touch without a cable between them.
3. Compare the target columns and **Last run · wire**. Zero in both means Studio requested and encoded equal RGB for those two zones. If the seam still looks hard, sweep the two addresses separately to check placement. If both addresses light the expected edges, the diffuser and physical gap are plausible explanations.

![Two matching turquoise edges in the geometric preview compared with equal edge colors separated by a dark physical seam.](images/facing-edge-seam.svg)

The [spatial-wave example](examples/hexagon-wave.html) is the original local browser demo. It draws six sharp color wedges per panel and uses the same sampling point on both sides of a seam. The illustrations in this guide adapt that visual model to explain what the real wall can look like. Run Studio and open [the interactive example](http://127.0.0.1:8765/docs/examples/hexagon-wave.html) to change direction or pause the wave.

## Raw, mapped, and transport comparisons

Start with **JSON individual pixels** and **Auto from controller**. A clean comparison keeps the saved layout, pattern, sampling model, and viewing direction fixed. Use **Pin last run as reference** and **Export diagnostic** to compare targets and encoded RGB.

| Mode | Controller requirement |
| --- | --- |
| Raw JSON | 1D mode with an identity map and a single full-size neutral segment. |
| Mapped JSON | Your deployed 2D matrix and matching map. JSON addresses cells in the full-size neutral segment. |
| Raw DDP | Whole-strip realtime input with **Respect LED Maps** off. |
| Mapped DDP | Whole-strip realtime input with **Respect LED Maps** on and the matching deployed map. |

Check **Controller & recovery** for count, segment transforms, realtime receive, sync, offsets, and map ID. DDP also needs zero realtime offset, DMX start 1 or 2, a 1–5 second timeout, and Force max brightness off. Stop competing streams and playlists. Match brightness when comparing transports. See the [firmware behavior and audit](MAPPING-VALIDATION.md#defects-and-firmware-behavior).

## Backups and recovery

Applying a layout saves a backup outside the web root under `~/.local/state/hexawled-studio/backups/`. Studio preserves the LED protocol, GPIO, color order, network settings, and stored presets. Apply replaces the active segment and effect, disables runtime sync, and sets safe boot defaults. Saved presets can refer to an older segment layout.

- If a temporary JSON test is interrupted, use **Restore interrupted test** when WLED responds again.
- If a layout change fails, read **Operation log**, then use **Find backups** and **Restore selected backup**. This restores the map and hardware configuration and leaves output off. Keep backup files private.
- For manual setup, **Matrix & export** provides `ledmap.json` and an instruction manifest. WLED’s settings PIN must be unlocked for automatic deployment.

## Matrix experiments

The reference wall has **108 physical addresses** inside a **24 × 41** logical matrix. WLED’s logical count of 984 includes empty cells. Keep the saved mapping while checking physical addresses and diffusion. The alternative maps in **Matrix & export** are for controlled experiments. Compare them on the same pattern with a backup available.

[Mapping audit, comparison metrics, and test checklist](MAPPING-VALIDATION.md) · [Return to installation](../README.md)
