fix

- The Properties card, folded by its button while one tool was open, now opens again when another tool opens in its place (Combine opened over Extrude kept its operation hidden; nightly monkey #586).
- SliceLab reads its plate from one rebuild of the design, not one rebuild per body: a plate of 11 bodies took about 17 s and now about 3.5 s, and an Open meanwhile no longer piles up reads holding kernel bodies (nightly monkey #487).
- A kept project opening from File > Projects is marked while it is read from the browser's store, so the monkey waits for it (#895).
- Tests: the timeline model names a Cut's wall after the tool face it lies on, not a name the target holds elsewhere (timeline fuzzing #430). The monkey: Undo while a question waits expects nothing taken back yet (#945); Reload while one waits expects the page to ask before leaving and answers Stay (#749); a file opened may gain numbers for Combine pieces that first appear (#944); a page that never settles is reported with what kept changing (#397); an open sketch needs a way out after every action. The plant hunts steer to the timeline and to phone width, and the phone plant hides the phone bar's Finish and Cancel too, so all three plants random seeds stopped reaching are caught again.

public:
- When you fold the Properties card while one tool is open and then start another (such as Combine after Extrude), the card opens again so the new tool's choices are on screen.
- SliceLab shows the bodies on the plate much sooner for designs that use Combine.
