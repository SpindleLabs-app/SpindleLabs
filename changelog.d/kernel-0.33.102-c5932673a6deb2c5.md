none

- The kernel the app runs was updated: more ball shapes in Combine, tree supports that keep to their angle, larger heat meshes in TestLab, and mesher and STEP fixes. (kernel 0.33.102)
- The app follows kernel 0.33.102: Combine, operation extrudes and Pattern Join now build with balls where the kernel can (a ball crossing flat faces, a rod through its centre, two balls crossing), and the words for the cases still refused say what works now instead of "spheres are coming".
- TestLab checks the kernel's safety factor against the larger of the biggest stress and the largest tension, as the kernel now measures it; test files from older kernels still read and re-run.
- Tests: hand-worked ball volumes (a square hole through a ball, a ball sunk into a box, two crossing balls), the random Design sessions treat ball Combines as unmodelled like other round ones, and the heat-too-big journey moves to a 2 mm plate now that heat takes 450,000 points.
- Test harness: the model run as a subject now takes each edit's settled pieces in as Design does, a gap the new sessions reached.

public:
- Joining, cutting and intersecting balls works in many more cases, and tree supports never lean further than their set branch angle.
