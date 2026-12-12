// The demo tour's early stress test (2026-12-11): step 12 "Will it hold?" runs TestLab's real stress test on the drone
// frame, which takes the kernel about 8 s on a fast laptop and more on a school one. The tour asks the kernel for that
// very test a step early (as step 11 is read), so step 12's own Run usually finds the answer waiting.
//
// Nothing is faked or shortened: the frame is built here exactly as TestLab's Run builds it (Design's own lender, on a
// body store of its own, from the same design), the test is the one TestLab's Run makes (`stressTestOf`), and the
// kernel client hands its answer to step 12's Run only when that Run sends the very same test on a body made by the
// very same kernel calls, on a kernel of the same version (KernelCalls.startTestEarly). Any difference and the Run works
// it out itself, as before.

import { KERNEL_TEST_STOPPED, materialLibrary, RepresentationRegistry, type BodyHandle, type KernelCalls, type KernelClient, type Project, type StressTest } from "@fission/core";
import { GEOMETRY_OWNER, isStress, readTestLab, stressTestOf, studyFaces, studyOn } from "@fission/simulate";

/**
 * Starts the stress test TestLab's Run would send for `project`'s study, on the body Design builds for `project`, with
 * its answer kept by the kernel client. Only for a project with one stress study of one load case on one body with a
 * material (the tour's drone): anything else is left to TestLab. `wanted()`: still wanted once the body is built (the
 * tour may have moved on meanwhile). True once the answer is kept.
 */
export async function startDemoTestEarly(kernel: KernelCalls, representations: RepresentationRegistry, project: Project, wanted: () => boolean): Promise<boolean> {
  if (!kernel.startTestEarly) return false;
  return startOn(representations, project, wanted, (handle, test) => kernel.startTestEarly!(handle, test));
}

/** The study's body built by `representations`' lender and its test, handed to `start` while the body is lent. */
async function startOn(representations: RepresentationRegistry, project: Project, wanted: () => boolean, start: (handle: BodyHandle, test: StressTest) => Promise<boolean>): Promise<boolean> {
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
    return start(lent.handle, sent);
  });
}

/**
 * The early test on a helper kernel (2026-12-12): started as the demo opens, it works while the tour's steps are read,
 * on a kernel of its own (`helper`, a fresh KernelClient), so the app's kernel stays free for the steps' rebuilds. The
 * frame is built on the helper exactly as TestLab's Run builds it (Design's own lender, `lend`, on a registry of the
 * helper's own), the test is TestLab's (`stressTestOf`), and the app's kernel client hands its answer to step
 * 12's Run only on a body made by the very same calls with the very same values, the very same test, and a kernel of
 * the same version (KernelCalls.startTestEarly with `aside`). The helper is closed once it is done, however it ends.
 */
export async function startDemoTestAside(kernel: KernelCalls, helper: KernelClient, lend: (registry: RepresentationRegistry, kernel: KernelCalls) => void, project: Project, wanted: () => boolean): Promise<boolean> {
  try {
    if (!kernel.startTestEarly) return false;
    const registry = new RepresentationRegistry();
    lend(registry, helper);
    return await startOn(registry, project, wanted, (handle, test) => kernel.startTestEarly!(handle, test, helper));
  } finally {
    helper.close(KERNEL_TEST_STOPPED);
  }
}
