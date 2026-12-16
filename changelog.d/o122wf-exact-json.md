fix

- Project files are written by SpindleLabs's own JSON writer: a −0 in a design now saves as -0 and opens as −0 (it used to come back as +0), and anything a file can't hold (a missing value in a list, a Map) is refused with where it is instead of being saved as something else. Every other file saves to exactly the same bytes as before, so no data version changes.
- Opening a project file that holds the same key twice in one object is refused, naming the key and the line, instead of silently keeping the last value.
- Tests: hand-written golden files, a Python judge (a second writer and reader) on a million of the writer's numbers a night, seeded hard-number round trips and duplicate keys in the project fuzzer, and the kernel reading the same numbers to the bit (kernel #498).

public:
- Every number in a design now comes back exactly as it was saved, including negative zero.
- A project file edited by hand that holds the same setting twice is now refused with a clear message, rather than opened with one of the two values picked silently.
