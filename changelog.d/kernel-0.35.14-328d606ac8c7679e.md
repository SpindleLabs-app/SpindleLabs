fix

- Combine, Measure, sketches and supports: everything merged since 0.34.27. (kernel 0.35.14)
- SliceLab says when supports were left out because they had nothing to stand on: a warning on the result with how high up the overhang is, and in the print preview a white outline round each place with a button that goes to its layer. The job queue's file check says it too.
- A Combine or an extrude refused because its parts would only touch (along a line or at a point) names the bodies that meet there, also with many tools: the kernel gives the place, and Design finds whose surfaces pass through it (`touchedBodies` in rebuild.ts). The panel's "Leave out" button is offered for these refusals again. Tests brought up to the new kernel: cuts and joins of round parts that build now are checked against volumes worked by hand, each with a neighbouring case that is still refused.
- Refusals with a ball or two round faces no longer call the case "coming" (it builds now): they say what is left, a touch or an overlap too thin to make, and what to do. A ball that shares nothing with the other body is refused for that. A joined Pattern of balls is refused in the same words as any other Pattern.

public:
- Combine now builds many round parts it used to refuse, such as pipes of equal width crossing and balls in rods and holes. Measure gives the right distance to round walls with a pocket or keyway, dragging a sketch point no longer flips the shape, and supports print better.
- SliceLab warns you when a support had to be left out because there was nothing for it to stand on, and the print preview shows you where.
- When a Combine can't be made because parts only touch, it says which bodies they are and offers to leave one out.
- When a round part can't be combined, the message says why and what to do, instead of "coming".
