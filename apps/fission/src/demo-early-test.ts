// The demo tour's early stress test (2026-12-11): step 12 "Will it hold?" runs TestLab's real stress test on the drone
// frame, which takes the kernel about 8 s on a fast laptop and more on a school one. The tour asks the kernel for that
// very test a step early (as step 11 is read), so step 12's own Run usually finds the answer waiting.
//
// Nothing is faked or shortened: the frame is built here exactly as TestLab's Run builds it (Design's own lender, on a
// body store of its own, from the same design), the test is the one TestLab's Run makes (`stressTestOf`), and the
// kernel client hands its answer to step 12's Run only when that Run sends the very same test on a body made by the
// very same kernel calls, on a kernel of the same version (KernelCalls.startTestEarly). Any difference and the Run works
// it out itself, as before.

import { materialLibrary, type KernelCalls, type Project, type RepresentationRegistry } from "@fission/core";
import { GEOMETRY_OWNER, isStress, readTestLab, stressTestOf, studyFaces, studyOn } from "@fission/simulate";

/**
 * Starts the stress test TestLab's Run would send for `project`'s study, on the body Design builds for `project`, with
 * its answer kept by the kernel client. Only for a project with one stress study of one load case on one body with a
 * material (the tour's drone): anything else is left to TestLab. `wanted()`: still wanted once the body is built (the
 * tour may have moved on meanwhile). True once the answer is kept.
 */
export async function startDemoTestEarly(kernel: KernelCalls, representations: RepresentationRegistry, project: Project, wanted: () => boolean): Promise<boolean> {
  if (!kernel.startTestEarly) return false;
  let studies;
  try {
    studies = readTestLab(project.workspaces.simulate).studies;
  } catch {
    return false; // no TestLab data, or data that doesn't read: nothing to start
  }
  const study = studies[0];
  if (studies.length !== 1 || !isStress(study) || study.body === null || study.material === null || study.cases !== undefined) return false;
  const material = materialLibrary().get(study.material)?.mechanical;
  if (!material) return false;
  return representations.withBody(GEOMETRY_OWNER, project, study.body.ref, studyFaces(study).map((f) => f.ref), async (lent) => {
    const sent = stressTestOf(study, studyOn(study, lent.faces), material);
    if ("refused" in sent || !wanted()) return false;
    return kernel.startTestEarly!(lent.handle, sent);
  });
}
