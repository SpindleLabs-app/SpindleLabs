fix

- Every press in the app stands in one line (core's `presses.ts`, the shell's `shell-presses.ts`): a press made while an OK, a sketch click or a step is still being worked out waits for it, so quick presses end as the same presses made slowly. Undo, New, Open, Restore, Save, exports and sharing links stand in the same line. All pairs of presses are kept as a test, nightly.

public:
- Pressing things quickly no longer puts a size, colour, shape or delete on the wrong body while the app is still working on the last step, and Undo, New, Open and Restore wait their turn.
- Save, Download and sharing links always include the step you just pressed OK on.
- Escape right after finishing a sketch shape keeps that shape and drops only a half-drawn one.
- If something you pressed can't be done any more, the app says so instead of dropping it.
