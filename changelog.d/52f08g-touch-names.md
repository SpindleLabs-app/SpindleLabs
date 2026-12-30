fix

- A Combine or an extrude refused because its parts would only touch (along a line or at a point) names the bodies that meet there, also with many tools: the kernel gives the place, and Design finds whose surfaces pass through it (`touchedBodies` in rebuild.ts). The panel's "Leave out" button is offered for these refusals again. Tests brought up to the new kernel: cuts and joins of round parts that build now are checked against volumes worked by hand, each with a neighbouring case that is still refused.

public:
- When a Combine can't be made because parts only touch, it says which bodies they are and offers to leave one out.
