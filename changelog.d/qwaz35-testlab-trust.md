fix

- TestLab: a stress test's Normal mesh is sized by the part's volume as well as its box (`stressMeshSizeOf`), so a part much bulkier than its walls is not read too strong: an L-bracket with 5 mm legs read a safety factor of 4.26 where a beam sum gives 3.54, and now reads 3.42; a hook read 10.3 where the sum gives 8.75, and now 7.1. Thin walls have a rule of their own, found on 55 random L, U, T and finned shapes, so none that ran before is refused now; where they are too thin for a finer mesh, the result card and Copy summary say beside the safety factor that it can read too strong. Fine and Coarse are half and twice the new Normal.
- TestLab: Check the mesh says when a falling stress was read where the part is held or at a sharp inside corner, instead of calling Normal's mesh too coarse.
- Design's face finder: a face picked for a load or a hold that a later edit cut into pieces, or made part of a bigger face, is reported lost and asked for again (bug-reports #79, M6-7 and M6-1); a pattern's later copies, whose faces share the first one's names, can't be picked by mistake.

public: none
