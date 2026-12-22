fix

- Deleting a projected edge no longer takes the points you placed yourself with the Point tool. When one of them was snapped to a body, the project also could not be opened again although the page said Saved, and Redo failed.
- Projects and files already saved that way open again; Undo still reaches the step before the edge was deleted, which has the point.
- A sketch whose construction plane was dragged after it, in a file saved before the construction plane fix, opens where it was drawn.

public:
- Projects that said Saved but would not open after deleting a projected edge now open again.
- Deleting a projected edge keeps the points you placed yourself.
