fix

- An STL whose bodies only touch or overlap gets an amber note that says so and what to try, not a red "Not solid" one (`solid-badge.ts` `touchingWords`); it counts as an export for the Start here path.
- A Join that leaves separate pieces says which bodies it didn't reach, in OK's question and in the words after it (`misses.ts` `Miss.joined`, `cut-ask.ts`, `combine-panel.ts`); Extrude's New body on a face says it adds a separate piece and cuts nothing.
- Light theme: every word on a coloured fill measures at least 4.5 to 1, held by `packages/ui/test/contrast.test.ts` over every style sheet in both themes (typed sizes over the sketch were 1.19).
- A line over the view says when the timeline hides steps, with Go to the end or Unsuppress beside it (`hidden-steps.ts`), and an STL with nothing to save because of it says so. A refused size says why right under its box (`properties.ts` `sizeRefusal`).
- Fit in a sketch frames it as it is looked at (`viewer.ts` `fitKeepAngle`); with no body yet it went to the home view. D in a sketch is Dimension. A body's eye pressed while an OK is being checked waits for it. Edit feature's Operation box is wide enough to read; a star's sizes say they are its circle's; LaserLab's Arrange in rows is grey instead of coming and going, which moved the X and Y boxes.

public:
- Fit in a sketch zooms to what is drawn and no longer tips the sketch over.
- Press D in a sketch for the Dimension tool.
- The star's size boxes say what the star really measures.
- When the timeline is stepped back or a step is suppressed, the view says so, with a button that brings it back.
- A size that can't be used says why right under its box.
- Downloading an STL whose bodies touch or overlap explains what that means and what to do.
- In the light theme, words on coloured buttons and boxes are easier to read.
