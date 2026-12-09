# Prototype 3 – P Block Live Data (public view)

Clickable mock-up of a public indoor air quality dashboard for P Block, styled after pblockproject.com. For discussion only. **All readings are simulated.**

## Open it
Double-click `index.html` (works offline in any modern browser).

## Changes from Prototype 2
- Header, menu, "Contact us" button and footer copied from pblockproject.com (same Urbane font, colours, 1460 px content width). Menu links open the live site pages; "Live Data" opens this page.
- Banner under the header with the site's photo (from `images below header`), dark overlay and dot pattern.
- Browser tab: "Live Data - P Block Project", icon = the P circle from the logo.
- "Last updated" moved next to the section tabs (Building / Levels / About the standard).
- Building photo on the left of the intro section.
- Urbane is loaded from pblockproject.com; offline it falls back to Segoe UI.

## Changes from Prototype 1
- One version only (simulated working day); the Measured/Simulated toggle, time slider, play button and banner are gone. The dashboard shows a single "Last updated 14:20" moment.
- Levels 1–8 with the real P Block floor plans (`assets/levels`, rendered from `pdf images with levels`), no zone colours. Room numbers come from the plans.
- 55 monitors: the 17 real ones on Level 8 plus fictitious ones on levels 1–7. Three are offline to show missing data.
- CO is shown (C-type monitors in the car park and foyer), checked against 10 mg/m³ over 8 hours.
- P Block logo in the header; building photo on the home page.

## Screens
Building (photo, compliance now, level-by-level CO₂ bars) · Level (plan with markers, level and measure tabs, room list) · Room (current values, 24-hour charts, offline notice) · About the standard (levels, data notes, sources).

## Rebuild the data
```
python scripts/build_data.py "../../AG all export 05_06 Dec 2026.csv" data.js
```
Monitor rooms, uses and positions are set in `MONITORS` inside that script. Plan images were rendered with the Windows PDF API and cropped; crop boxes are in `CROPS`.
