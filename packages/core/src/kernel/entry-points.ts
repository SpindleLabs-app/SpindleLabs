// The kernel build's entry points under the app's names. The shipped build
// calls each by a meaningless label (copy protection, 2026-10-29: the glue
// and .wasm don't say what a call does), so this table is the one place
// the app maps them; the type check fails on a label the build doesn't
// export. The labels are fixed: a new kernel entry point brings a new one.
import * as k from "./wasm/fission_kernel.js";

export const entry = {
  begin: k.at4a9p,
  kernel_version: k.qmdw4c,
  kernel_build: k.eds3ko,
  make_box: k.uxyfpl,
  make_sphere: k.nwekzr,
  make_cylinder: k.xqg0dt,
  make_extrude: k.ld2gsx,
  snap_to_grid: k.u3qr1f,
  place_freely: k.irk2fy,
  sketch_outline: k.jg9yot,
  solve_sketch: k.q4m8zt,
  sketch_regions: k.r7w2kx,
  export_stl: k.f5l94l,
  check_solid: k.qz3hmr,
  body_build: k.guf4qz,
  body_view: k.p6rou1,
  body_stl: k.jgu9kn,
  body_step: k.pprlx7,
  body_free: k.vicdld,
  body_hide: k.hb3mzd,
  body_boolean: k.rk7wq2,
  body_move: k.hq3vzt,
  body_chamfer: k.pjftzm,
  pattern_motions: k.rbe1a4,
  body_shell: k.q7nmxa,
  body_measure: k.zt5kqw,
  body_construct: k.vye52n,
  body_count: k.urxw0w,
  body_brep_cache: k.u30ppl,
  brep_cache_open: k.x9dsdr,
  slice_stl: k.uq4cun,
  print_file_stl: k.k7vbqz,
  stress_test: k.w3hx8e,
  heat_test: k.c8vjkd,
};
