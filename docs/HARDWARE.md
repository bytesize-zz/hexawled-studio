# Hardware and calibration

## Observed reference setup

Govee Glide Hexa H6061, original 24 V / 1.5 A (36 W) adapter, classic ESP32-WROOM-32 development board, LM2596 buck converter providing regulated 5 V to VIN, standard WLED 16.0.1. GPIO16 carries data. The original controller cable was repurposed; the panels were not internally modified. In the reference cable red was +24 V, black common ground, white data. Verify actual polarity, pinout and voltages on your own hardware; do not rely on wire colors alone. Never apply 24 V to an ESP32. Disconnect USB before feeding external 5 V unless the board's power-path design explicitly permits both. Disconnect power before changing cables. Direct 3.3 V data worked in the reference setup; input thresholds and long-term signal margins are not established. Do not assume a 5 V signal is safe without verifying panel input requirements.

## Geometry and addressing

Six addressable RGBIC zones per panel were observed in raw 1D tests. The count of actual LED packages and internal circuit topology remain unknown. The first six addresses control the first panel; the next six control the second. Printed physical connector numbers 0–5 increase counterclockwise from the illuminated front, with input 0. The rear view mirrors this.

Observed calibration: local zone 0 at output 3, zone 1 at output 2. Because the connector numbers increase counterclockwise, the zone progression is **clockwise** (offset 3, direction +1 in Studio). Older v0.4/v0.5 documentation incorrectly called that progression counterclockwise, and the old fresh default used -1. The public preview changes the fresh default only; existing saved calibration is not altered. Check actual physical lighting before changing any working installation. The remaining zones are inferred as 1, 0, 5, 4 respectively, not individually certified. Verify on multiple panels before marking the calibration complete.

## Power and expansion

The current reference installation has 18 functioning panels and 108 physical RGBIC addresses. It uses two original 24 V, 1.5 A adapters, separate positive domains, shared ground and one continuous data chain, with additional power near panel 11. The present power-contact insulation is experimental. The installation does not establish a permanent wiring design or characterize current, connector ratings or the limits of expansion. WLED current estimates are uncalibrated for these multi-LED zones. The 20-panel target is a software layout limit.

Brightness 25/255 was used in commissioning. Verify the electrical design and isolate power before any wiring work.
