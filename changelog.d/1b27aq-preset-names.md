fix

- SliceLab: a print file's name, words and print log entry come from the settings at the press, and the presets are off while it slices (private bug-reports #66).
- The thin-wall warning names 0.7 mm and 3 mm walls as printing full, and 1.3 mm as all but a hair: it said 1.3 mm prints full while warning of one.
- An export checked while the design changes says the file holds the older shape, with no Checked solid card beside the new one.
- Inch projects: the export card's volume, and the summaries of patterns, shells, scales, offset planes and every kind of extrude.
- TestLab (private bug-reports #67): Tab after a typed number keeps the focus on the next control; Pick faces then Done picking with nothing changed keeps the result; a load aimed by a held face reads "straight away from" it; the stress readings say where they can be well off.

public:
- SliceLab: picking a preset while a file is being sliced can no longer put the wrong settings in its name or your print log.
- If you change a design while its export is still being made, SpindleLabs tells you the file holds the older shape.
- Projects in inches: the export card and the descriptions of patterns, shells and extrudes are in inches too.
