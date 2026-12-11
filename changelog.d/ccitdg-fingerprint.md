fix

- Live design: the pen holder's solid fingerprint is now always of the design its step carries. An Undo, Redo or edit landing while the solids were hashed sent the fingerprint of the design just left, so the viewer was told its drawing was wrong and loaded the whole design again (Design's fingerprint reads the design again after hashing; live's drawn() also needs the same project and design objects, not just the same text). The seeded live-design journey's "caught up" check now also waits until the holder has nothing left to send, after a last edit to a size no random edit makes. Found as a CI flake (seed 11, SL #998), reproduced under load: 10 of 48 loaded runs failed on main, 0 of 96 with this.

public: none
