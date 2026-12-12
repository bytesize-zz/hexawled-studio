# Optional installation validation

After setup, open **Validation (optional)** in Studio. Choose a panel and a check, then select **Run test**. The test stays lit for up to 15 seconds. **Pass**, **Fail**, and **Skip** record your observation for this panel and restore the previous WLED state. **End test** restores WLED without recording an outcome.

## Identify a panel

Choose a panel close to the start of the cable chain. Repeat near the end. Only the selected panel should light green. The green can cover much of that panel.

![The expected example shows panel 2 green. The mismatch shows panel 1 green.](images/identify-panel.svg)

- **Pass** if the selected panel lights and the other panels stay dark.
- **Fail** if another panel lights, several panels light together, or the selected panel stays dark after Studio reports that the test ran.
- If the wrong panel lights, review cable order and the wall layout. Use **Single RGBIC zone** in Advanced Troubleshooting to narrow down the address.

## Check panel colors

Studio shows the expected color at each numbered connector for the selected panel and view. Read the colors **near the connector edges**. The rear view mirrors the diagram.

![Six crisp color wedges beside an illustrated physical panel with similar edge colors and a pale center.](images/panel-color-blending.svg)

- **Pass** if you can identify the expected colors near their corresponding edges. On the reference wall, they blended to a pale, almost white center.
- **Fail** if distinguishable colors are on the wrong edges or an edge consistently fails the individual-zone test.
- **Skip** if the diffuser makes the result hard to tell. The isolated zone test is easier to interpret than judging blended colors.

The drawings in this guide are illustrations based on the [Studio spatial-wave example](examples/hexagon-wave.html) and the reference wall observations. Use the live connector diagram for your panel’s orientation.

[Go deeper with Advanced Troubleshooting](TROUBLESHOOTING.md) · [Return to installation](../README.md)
