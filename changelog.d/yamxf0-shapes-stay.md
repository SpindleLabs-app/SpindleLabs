fix

- A shape extruded from one region of a sketch keeps its shape, and says so, when something drawn evenly about its middle cuts that region up. It used to become its own middle part with no warning.
- Lines drawn from the end of a projected edge stay at that end when a side of the body beside the edge is deleted and drawn again. They used to jump to the edge's other end about four times in ten.
- A size typed on a sketch with rounded corners no longer turns a corner inside out: the shape is stretched to the size with its corners as they were, and a size or constraint that would still turn an arc over is refused in words.
- Design data version 34: a projected line holds the names of the corners its ends are on.

public:
- Drawing something evenly across the middle of an extruded shape's sketch no longer changes the shape without telling you.
- Lines drawn from a projected edge stay where you drew them when you redraw a side next to it.
- Typing a size on a sketch with rounded corners keeps the corners the right way round.
