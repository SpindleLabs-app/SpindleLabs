fix

- Saving with several tabs open (bug-reports #47): a design browser storage had no room for, open in two tabs, no longer lets the tab left behind put its old state over work the other tab saved once there was room. A kept change goes on naming the state it was made from, and a design's first save is refused when another tab stored it meanwhile. Seeded runs of up to three tabs with storage filling and failing: 216 of 6,000 lost work before, 0 now.
- With it, from the lost-work hunt: a "(kept copy)" worked on since is never put back to what it was kept as; a starting tab no longer removes an entry another tab has just written; a refused tab's last change is written down before Open or New says it is kept; a new tab started as another saves no longer says it shows an older version; a save time ahead of the computer's clock no longer hides a change from another tab; a change made while another tab deletes the design is kept.
- A design deleted in another tab is said to be gone when its own tab is shown again, instead of "Saved", and closing that tab asks first.

public:
- With a design open in two tabs, a tab you left behind can no longer put older work over what you saved in the other one, even after browser storage was full. Changes made in both are kept, one of them as a "(kept copy)".
- If you delete a design in one tab while another tab still shows it, that tab now tells you, so you can save it as a file.
