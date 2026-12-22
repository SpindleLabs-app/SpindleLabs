fix

- An older tab beside an updated one (bug-reports #72, C4-4): the two no longer send unchanged designs to the account again and again, so the next edit on another device isn't kept as a false "(copy)". The link between a project and its design keeps both builds' reading of the same text.
- The last narrow ways a save could be lost, found by simulation (C4-5): My designs > Open no longer replaces a design another tab saves in that very moment; two changes left by a newer build, or two unreadable ones written in the same millisecond, each keep their place. The hunt's own simulation: 0 of 40,000 runs lose work, 8 before.

public:
- After an update, a tab left open on the older version no longer causes a needless "(copy)" of a design you edit on another device.
- Opening a design from My designs while another tab saves it keeps both.
