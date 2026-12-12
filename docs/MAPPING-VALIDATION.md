# Mapping audit and hardware acceptance

## Read-only audit

The baseline was commit 17ffdf1 on test/mapping-validation. Its geometry suite and 17 Python tests passed before changes. The WLED audit used release tag v16.0.1, commit 29b389df1c1aaec6ff53aea742d17063b985906c.

The installed 18-panel ESP32 returned one forward WS281x bus starting at zero, with 108 addresses, GPIO16 and zero skipped addresses. WLED reported 984 in both JSON info LED count and configuration LED total. Both come from the logical length, which includes the full matrix rectangle. The bus entry length is the physical count for this hardware profile. The earlier nine-panel Hyperion report remains historical. This audit used the 18 installed panels represented by the sanitized fixture. [WLED info count](https://github.com/wled/WLED/blob/v16.0.1/wled00/json.cpp#L704-L731), [logical length](https://github.com/wled/WLED/blob/v16.0.1/wled00/FX_fcn.cpp#L1852-L1861), [configuration serialization](https://github.com/wled/WLED/blob/v16.0.1/wled00/cfg.cpp#L940-L969).

The controller reported a 24 × 41 top-left row-major matrix, map ID 0, and a single full-size segment. The stored LED map matched the fixture cell for cell, included the compact '"map":[' marker, and covered physical addresses 0–107 once each. The 876 empty cells constitute 89.02% of the rectangle. Grouping was 1, spacing and offset were 0, and the segment used normal blending and m12=0. Reverse, mirror and transpose were off. The readback confirms dimensions and matching stored map content. Physical light tests establish address placement. [Map loading](https://github.com/wled/WLED/blob/v16.0.1/wled00/FX_fcn.cpp#L2055-L2145).

At readback, realtime receive was enabled, Respect LED Maps was on, master brightness was 25/255 with a 99% multiplier, color gamma was 2.8, and realtime color gamma was disabled. Realtime offset was 0, DMX start address 1, timeout 2.5 seconds, and override 2. Main segment only and Force max brightness were off. WLED reported no active realtime stream, runtime sync receive, playlist or nightlight. Studio changed no controller state during this audit.

## Geometry

A panel carries addresses (panel − 1) × 6 through panel × 6 − 1. Each chain link leads from the previous panel's output 1–5 to the following panel's input 0. Studio places the following input three edges across from the output. From the illuminated front, connector c sits at edge (input − c) mod 6, with numbering running counterclockwise. Rear view mirrors the wall and keeps the connector labels and exported front-view coordinates.

The calibration formula is edge = (input + zoneOffset + direction × zone) mod 6. Offset 3 and direction +1 give connectors 3, 2, 1, 0, 5 and 4, matching the first two observed zones. Version 2 preserves saved calibration and map settings. Version 1 migration still asks before rebuilding geometry if the stored port directions differ.

The fixture has 17 electrical links and four additional physical-only edges. Earlier physical acceptance covered electrical edges, physical-only edges and panel rotation. That geometry and the default map algorithm remain in use. The fixture's panel 5/7 and 7/9 contacts are regression examples derived from layout positions.

## Defects and firmware behavior

| Finding | Implementation |
| --- | --- |
| The baseline's Mapping Validation used DDP exclusively. The raw route required Respect LED Maps off, and some raw tests rejected any 2D installation despite WLED's whole-strip bypass. The audited controller had Respect LED Maps on. | Setup and guided tests use JSON individual pixels. Advanced controls can choose raw DDP on a 2D controller with Respect LED Maps off, or mapped DDP with it on. |
| The working legacy Identify Panel path reset segment bounds, effect and transition, set master brightness, and left WLED frozen until a separate resume action. A separate gradient route also changed controller state. | One pattern path builds frames in physical chain order. JSON temporarily uses one verified full segment and restores power, brightness, effect control and preset association. |
| WLED JSON seg.i writes segment-relative raw pixels and freezes the segment. It skips m12 and grouping at the write step. The compositor still applies placement, grouping and spacing, offset, axis reversal, mirroring, transpose and blending before map lookup. | Raw JSON checks a full neutral 1D segment and an identity map or absent map 0. Mapped JSON checks the deployed row-major matrix and matching map 0. Both require one full enabled segment at segment brightness 255. The effect's m12 setting can stay in place. |
| Whole-strip DDP writes absolute indices. WLED adds floor(DMX start / 3) and the realtime LED offset. Main segment only redirects writes into that segment and involves its placement and transformations. Respect LED Maps controls final realtime lookup. | DDP checks offsets, receiver, timeout, brightness override and whole-strip mode. Mapped frames include every gap so byte offsets remain correct. Studio verifies WLED realtime receipt and checks the reported sender when available. |
| An earlier gradient implementation sampled unequal matrix pitches as square pixels and dimmed at both the sender and bus. The supplied branch already sampled physical zone positions and compensated for bus brightness on its DDP gradient path. | Physical-space sampling stays shared across preview, raw and mapped comparisons. Both transports use a common output budget and their respective gamma behavior. |
| The screen preview stretches target colors for legibility. Wall output also depends on WLED color gamma, master and segment brightness, scaling, quantization and automatic brightness limiting. Optical diffusion may blend adjacent colors. | Advanced diagnostics expose the canonical RGB target and the encoded first frame. The user records the physical result independently of configuration and transport readback. |

Relevant source paths include [JSON individual pixels](https://github.com/wled/WLED/blob/v16.0.1/wled00/json.cpp#L314-L359), [segment compositor](https://github.com/wled/WLED/blob/v16.0.1/wled00/FX_fcn.cpp#L1544-L1675), [map lookup](https://github.com/wled/WLED/blob/v16.0.1/wled00/FX.h#L945-L957), [DDP receive](https://github.com/wled/WLED/blob/v16.0.1/wled00/e131.cpp#L20-L89), [realtime offset](https://github.com/wled/WLED/blob/v16.0.1/wled00/udp.cpp#L666-L673), [realtime setup and exit](https://github.com/wled/WLED/blob/v16.0.1/wled00/udp.cpp#L409-L456), and [gamma and bus painting](https://github.com/wled/WLED/blob/v16.0.1/wled00/FX_fcn.cpp#L1705-L1737). See also the [JSON API](https://kno.wled.ge/interfaces/json-api/) and [DDP reference](https://kno.wled.ge/interfaces/ddp/).

The deployed map has no address duplication, segment grouping or active transform in the readback. The cause of the reported predominant panel colors remains undetermined. The diagonal formerly normalized to the whole bounding rectangle, including empty corners, which reduced contrast on the installed layout. The diagonal and radial ramps now use the occupied zones to determine their endpoints. Start with the repeated RED, OFF, RED, OFF, RED, OFF frame, generated in chain order with no geometry dependency. Follow it with six distinct colors and an individual address sweep on a representative panel. Compare at matched brightness and fixed exposure when possible.

## Operating the diagnostics

- **Setup & Installation** offers panel and zone identification after the basic layout is specified. If the controller needs raw commissioning, the failure message offers an explicitly confirmed 1D deployment with a backup. Basic identification can use a longer existing identity-mapped raw bus. Full-layout tests require the physical count to match. Apply confirms configuration through readback. The final step asks for visual confirmation.
- **Installation Validation** has five manual observations and a separate configuration check. It uses JSON with automatic addressing. The representative edge check includes one electrical and one physical-only contact when both exist. Static patterns and rotations run for about 15 seconds. Each representative edge pair stays lit for 10 seconds. Each guided check lists its expected result and an example mismatch. Record Passed, Failed or Skipped. Observations apply to the current project and controller in the open page.
- **Advanced Troubleshooting** has direct links to Patterns, Matrix & export, and Controller & recovery. Use the same pattern while changing transport, addressing or the applied map. Pin a reference run to compare its canonical first frame against the next run. Export includes the first frame's target and encoded buffers, map, and request and response. For an adjacency sweep, select Electrical or Physical only, use Previous/Next, and record each observed pair.
- JSON uses a temporary master brightness equivalent to 25/255 after brightness gamma, and seg.i with a one-shot transition of zero. It checks that WLED accepted the frozen segment and verifies restoration by readback. Studio saves a private recovery record before the write and removes it after successful restoration. After an interruption use **Restore interrupted test** when WLED returns. Frozen pixel buffers and the exact animation phase are outside the recoverable JSON state.
- DDP accepts a 1–5 second controller timeout, whole-strip receiving, zero LED offset and DMX start 1 or 2. It budgets color against master brightness and the configured gamma behavior. A held gradient expires after five minutes or on Stop. Normal cleanup restores the previous realtime override. After an abrupt server exit, WLED's timeout ends the stream. Check the override in WLED if cleanup could not run. Stop competing streams and incoming WLED sync during comparisons. Brightness limits do not establish an electrical limit.

## Matrix experiment

Distances use the illuminated-front physical zone positions. Distortion is the RMS error in pairwise displacement vectors after fitting one isotropic cell pitch, divided by the RMS physical distance. Adjacency distance includes neighboring zones within each panel and facing zones across shared edges. A collision consumes one grid cell and displaces an address. The export contains each shared distance, the exact missing addresses, and valid maps.

| Mapping | Width × height | Virtual | Occupied | Empty | Occupancy | Unique / missing / duplicate | Collisions | Distortion | Adjacent distance in cells |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |
| Compact (deployed) | 24 × 41 | 984 | 108 | 876 | 10.98% | 108 / 0 / 0 | 0 | 26.70% | 1.41–2.00 |
| Existing 2:3 correction | 70 × 81 | 5670 | 108 | 5562 | 1.90% | 108 / 0 / 0 | 0 | 7.13% | 3.61–4.00 |
| Isotropic pitch 60 | 20 × 20 | 400 | 100 | 300 | 25.00% | 100 / 8 / 0 | 8 | 5.44% | 0–1.41 |
| Isotropic pitch 55 | 22 × 22 | 484 | 106 | 378 | 21.90% | 106 / 2 / 0 | 2 | 5.13% | 0–1.41 |
| Isotropic pitch 50 | 24 × 24 | 576 | 108 | 468 | 18.75% | 108 / 0 / 0 | 0 | 3.33% | 1.00–2.00 |
| Isotropic pitch 45 | 27 × 27 | 729 | 108 | 621 | 14.81% | 108 / 0 / 0 | 0 | 4.55% | 1.00–2.24 |
| Isotropic pitch 40 | 30 × 30 | 900 | 108 | 792 | 12.00% | 108 / 0 / 0 | 0 | 3.61% | 1.00–2.24 |

Pitch 50 reduces virtual cells by 41.5% for this fixture and retains all 108 addresses with lower measured distortion. Collision checks are layout-specific. Use **Matrix & export** to explicitly apply a valid candidate with a backup. Selection applies to the advanced comparison session. The saved project and normal Apply action still use the project's baseline mapping options. Native WLED effects, receiver integrations and timing with experimental maps remain physical acceptance items.

## Minimal physical acceptance checklist

1. On the existing 2D deployment, check the Advanced controller readback. Run **Alternating red and dark zones** with JSON. On a near and a far panel, also run **Six colors** and sweep all six physical addresses. Record whether each address lights the expected zone.
2. Run guided rotation and the representative electrical and physical-only shared edges. Check both red/blue splits, then horizontal, vertical, diagonal and radial gradients. Record visible differences from the preview.
3. At matched brightness, compare mapped JSON and mapped DDP using the same pattern. Pin a reference and export observations if they differ. Compare raw JSON after an explicitly confirmed 1D identity map deployment. Raw DDP is also available with Respect LED Maps off.
4. Verify that lights return to the previous native effect or off state after each timed test and after stopping a held DDP pattern. Restore the original 2D configuration after raw or experimental deployment.
5. If testing pitch 50, compare the same splits, moving row and column, gradients and representative native effects against the baseline. Verify address coverage again and report how WLED and Hyperion enumerate the candidate.

JavaScript tests cover geometry, gradients, candidate metrics and navigation state. Python tests simulate the controller, packet and segment behavior and failure recovery. The headless browser test uses mocked WLED replies. The latest live readback was read-only. Physical acceptance of these changes remains pending.

## Spatial continuity experiment

The wall observations reported the intended overall direction, visible mixing in some vertical splits, mostly uniform panels in horizontal splits, and harder transitions at panel seams in smooth gradients than in the preview. The earlier Identify Panel and individual-zone tests visibly worked and restored the running WLED effect.

The independent RGBIC model samples one third of the way from a panel center toward the adjacent center. In Studio wall units, adjacent centers are about 173.2 apart and each existing sample is about 57.7 from its center. Two facing samples are therefore about 57.7 apart. The actual ideal edge midpoint is halfway between centers, about 86.6 from either. Studio finds it in the layout lattice from the panel center and geometric edge, then associates it with the address through the existing zone calibration. Facing addresses have exactly the same midpoint. They retain their separate physical addresses and virtual cells.

Open **Advanced Troubleshooting → Patterns**, select a gradient or red/blue split, and switch between **Panel centers**, **Independent RGBIC zones**, and **Shared-edge midpoints**. The first uses one sampling point per panel and still sends six physical RGB entries. The other models use one geometric point per zone, with exact sharing at seams in the midpoint model. All three use a common spatial range and split boundary. The split names describe the direction of the boundary. The table shows absolute RGB differences for all physical contacts, with electrical and physical-only contacts labeled. After a successful timed run, the wire column and diagnostic export show the corresponding encoded RGB differences. These are bytes sent to WLED, before its final gamma, brightness scaling and output.

For the sanitized 18-panel fixture, the table below gives the number of differing pairs out of 21 and the largest absolute difference in any RGB channel on the 0–25 target scale.

| Pattern | Centers | Independent zones | Shared midpoints |
| --- | ---: | ---: | ---: |
| Horizontal gradient | 15 pairs, max 7 | 15 pairs, max 3 | 0 |
| Vertical gradient | 21 pairs, max 8 | 21 pairs, max 3 | 0 |
| Diagonal gradient | 21 pairs, max 9 | 21 pairs, max 3 | 0 |
| Horizontal split | 7 pairs, max 25 | 0 | 0 |
| Vertical split | 3 pairs, max 25 | 3 pairs, max 25 | 0 |
| Diagonal split | 7 pairs, max 25 | 1 pair, max 25 | 0 |

For a wall comparison, keep the same deployed map, transport, brightness and viewing direction. Run all three models with the same gradient or split. If midpoint sampling improves continuity, the old sampling positions contributed to the difference. If the seam remains when both target and wire differences are zero, sweep the two addresses separately and compare raw and mapped output. That helps distinguish address placement or calibration from optical effects such as diffusion and the dark physical seam. The software results establish a geometry difference. Its contribution to the visible wall remains a physical test.

**Matrix & export** includes an experimental orthogonal-neighbor map. It moves one endpoint of each seam through a vacant intermediate cell in the compact lattice. Each zone still occupies a unique cell. On the fixture it keeps the 24 × 41 footprint and all 108 addresses, with 21 of 21 facing pairs one orthogonal cell apart. The deployed compact map has 0 of 21 and isotropic pitch 50 has 9 of 21. The candidate's distortion is 26.83%, compared with 26.70% for compact and 3.33% for pitch 50. It trades a small increase in spatial distortion for better seam adjacency. Adjacent WLED cells can still have different colors in native effects. Keep the existing map for the first physical comparison and evaluate the candidate separately.
