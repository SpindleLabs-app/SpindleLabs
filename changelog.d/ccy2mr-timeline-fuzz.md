fix

- A sketch on a face that moved straight up or down since it was drawn (a box made taller or lower) no longer warns that its piece of the face is gone, when the face still lies under the sketch.
- Timeline fuzzing: the test harness no longer reads a copy of a copy with the first copy's face names, and pairs two edges or faces of one name by where they are rather than by an order rounding could flip.

public:
- A sketch on the top of a box that is made taller or lower no longer shows a false warning that its face is gone.
