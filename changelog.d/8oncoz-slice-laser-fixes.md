fix

- Bugs from the 22 December app hunt in SliceLab, the print check, LaserLab and + Fit: a very long time limit is waited out in timers the browser can hold; the thin-wall and too-tall words are right; a face of exactly 45° is judged with its file's rounding allowed for; laser files cut holes before the edge, and a part in another's hole before that one; + Fit and SliceLab say tagged holes print at the size typed; a press right after coming back to SliceLab waits for the design.

public:
- Slicing a very detailed design no longer stops at once saying it took too long.
- A plain 45° chamfer no longer gets "Supports recommended" in SliceLab or the print check.
- The thin-wall warning now explains walls that keep a gap down the middle, and names thicknesses that print full.
- A part too tall for the P1S is told the right limit, 250 mm.
- Copy as SVG now lists a shape's holes before its outer edge, so a laser cuts the holes first.
- + Fit and SliceLab now say that tagged holes print at the size you typed for now.
- Preview pressed right after coming back to SliceLab always shows the design as it is now.
