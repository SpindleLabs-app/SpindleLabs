// The landing page's robot arm (Ben, 2026-12-10: "the robotic arm in the background to show it off and have it float
// around, disassemble"): the arm modelled in SpindleLabs (workspaces/design samples/robot-arm.spindle, 91 bodies),
// drawn live behind the landing page's picks with WebGL. It floats and turns; every story it comes apart into an
// exploded view, drifts, goes back together, and a band of light runs up it as it locks. Under reduced motion it moves
// gently (a slow turn and float, never coming apart), as the home screen does (packages/ui home-backdrop.ts), and the
// pause button stops it. It never holds up the page: the picture of the arm (index.html, .landing-figure img) shows
// until the first frame is drawn, the script runs only while the landing page shows and stops when it goes, and a
// browser with no WebGL 2 keeps the picture.
//
// The mesh is public/landing/arm.bin (built by scripts/landing-arm.mjs from the arm's OBJ export). A classic script,
// like landing-init.js, so it needs nothing from the app's bundle, which is still loading behind.
(function () {
  "use strict";
  var root = document.documentElement;
  var STORY = 18; // seconds: together 6, apart 2.5, drifting 3.5, together again 2.5, locked 3.5
  var TURN = 40; // seconds a turn; gentle: GENTLE_TURN
  var GENTLE_TURN = 90;
  var WARM_FRAMES = 30; // not timed: the first frames compile shaders and fill caches
  var SLOW_MS = 28; // a median frame past this lowers the resolution, never to still

  /** Where the story is at `t` seconds: how far apart (0 together, 1 apart) and the locking light (0..1, or -1). */
  function story(t, gentle) {
    if (gentle) return { apart: 0, light: -1 };
    var s = ((t % STORY) + STORY) % STORY;
    var ease = function (x) {
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    };
    if (s < 6) return { apart: 0, light: -1 };
    if (s < 8.5) return { apart: ease((s - 6) / 2.5), light: -1 };
    if (s < 12) return { apart: 1, light: -1 };
    if (s < 14.5) return { apart: 1 - ease((s - 12) / 2.5), light: -1 };
    if (s < 15.7) return { apart: 0, light: (s - 14.5) / 1.2 };
    return { apart: 0, light: -1 };
  }
  window.spindleLandingArm = { story: story, STORY: STORY };

  if (!root.classList.contains("landing")) return;
  var host = document.getElementById("landing-arm");
  if (!host) return;
  var canvas = document.createElement("canvas");
  canvas.className = "landing-arm-canvas";
  canvas.setAttribute("aria-hidden", "true");
  var gl = null;
  try {
    gl = canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: "low-power" });
  } catch (e) {
    gl = null;
  }
  if (!gl) return; // the picture stays
  // The browser took 3D drawing away (a sleeping laptop, a graphics driver restarted): the picture shows again.
  canvas.addEventListener("webglcontextlost", function () {
    lost = true;
    wake();
    canvas.remove();
    host.classList.remove("landing-arm-live");
    var pause = document.getElementById("landing-arm-pause");
    if (pause) pause.hidden = true;
  });

  var reduced = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  var paused = false;
  var lost = false;

  /** A CSS colour as linear-ish 0..1 numbers, read through an element's computed colour (the page's tokens). */
  function colour(name, fallback) {
    var probe = document.createElement("span");
    probe.style.color = "var(" + name + ", " + fallback + ")";
    probe.style.display = "none";
    host.appendChild(probe);
    var m = getComputedStyle(probe).color.match(/[\d.]+/g) || [];
    probe.remove();
    return [0, 1, 2].map(function (i) {
      return (Number(m[i]) || 0) / 255;
    });
  }

  var VS =
    "#version 300 es\n" +
    "in vec3 p; in float b; in vec3 k;\n" +
    "uniform mat4 view; uniform vec4 move[91]; uniform vec4 spin[91];\n" +
    "out vec3 w; out float h; out vec3 own;\n" +
    "vec3 turn(vec3 v, vec3 a, float t){ float c=cos(t), s=sin(t); return v*c + cross(a,v)*s + a*dot(a,v)*(1.0-c); }\n" +
    "void main(){ int i=int(b+0.5); vec3 c=spin[i].xyz; vec3 ax=normalize(vec3(sin(b*1.7),cos(b*2.3),sin(b*0.9)+0.4));\n" +
    "  vec3 q=turn(p-c, ax, spin[i].w)+c+move[i].xyz; w=q; own=k; h=move[i].w; gl_Position=view*vec4(q,1.0); }\n";
  var FS =
    "#version 300 es\nprecision highp float;\n" +
    "in vec3 w; in float h; in vec3 own; uniform vec3 eye; uniform vec3 accent; uniform vec3 sky; uniform float band; uniform float top;\n" +
    "out vec4 o;\n" +
    "void main(){ vec3 n=normalize(cross(dFdx(w),dFdy(w))); vec3 v=normalize(eye-w); if(dot(n,v)<0.0) n=-n;\n" +
    "  vec3 key=normalize(vec3(0.5,-0.6,0.8)); float d=max(dot(n,key),0.0); float hemi=0.5+0.5*n.z;\n" +
    "  float rim=pow(1.0-max(dot(n,v),0.0),3.0);\n" +
    "  vec3 c=own*(0.34+0.28*hemi+0.58*d) + sky*0.05*hemi + accent*(0.22*rim);\n" +
    "  float z=w.z/top; float lit = band>=0.0 ? exp(-pow((z-band*1.3+0.15)*9.0,2.0)) : 0.0;\n" +
    "  c = mix(c, accent*1.25, clamp(lit*0.85 + h*0.35, 0.0, 0.9));\n" +
    "  o=vec4(c,1.0); }\n";

  function shader(type, text) {
    var s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  var prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(prog, 0, "p");
    gl.bindAttribLocation(prog, 1, "b");
    gl.bindAttribLocation(prog, 2, "k");
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (e) {
    return; // the picture stays
  }
  var U = {};
  ["view", "move", "spin", "eye", "accent", "sky", "band", "top"].forEach(function (n) {
    U[n] = gl.getUniformLocation(prog, n);
  });

  /** arm.bin read into one mesh: positions (mm, z up), each corner's body, triangles; each body's centre and push. */
  function read(buf) {
    var dv = new DataView(buf);
    if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== "ARM1") throw new Error("not an arm");
    var n = dv.getUint16(4, true);
    var min = [dv.getFloat32(8, true), dv.getFloat32(12, true), dv.getFloat32(16, true)];
    var step = dv.getFloat32(20, true);
    var counts = [];
    var at = 24;
    var nC = 0;
    var nT = 0;
    for (var i = 0; i < n; i++) {
      counts.push([dv.getUint16(at, true), dv.getUint16(at + 2, true)]);
      nC += counts[i][0];
      nT += counts[i][1];
      at += 4;
    }
    var pos = new Float32Array(nC * 3);
    var body = new Float32Array(nC);
    for (var k = 0; k < nC * 3; k++) pos[k] = min[k % 3] + dv.getUint16(at + 2 * k, true) * step;
    at += nC * 6;
    if (at % 4) at += 4 - (at % 4);
    var tri = new Uint32Array(nT * 3);
    var first = 0;
    var t = 0;
    var centres = [];
    for (var j = 0; j < n; j++) {
      var c = [0, 0, 0];
      for (var v = first; v < first + counts[j][0]; v++) {
        body[v] = j;
        c[0] += pos[3 * v];
        c[1] += pos[3 * v + 1];
        c[2] += pos[3 * v + 2];
      }
      centres.push(c.map(function (x) {
        return x / Math.max(1, counts[j][0]);
      }));
      for (var q = 0; q < counts[j][1] * 3; q++) {
        tri[t] = first + dv.getUint16(at + 2 * t, true);
        t++;
      }
      first += counts[j][0];
    }
    // Each body's own colour, the one it has in the design.
    var own = new Uint8Array(nC * 3);
    at += nT * 6;
    for (var m = 0, w = 0; m < n; m++) for (var u = 0; u < counts[m][0]; u++) for (var g = 0; g < 3; g++) own[w++] = dv.getUint8(at + 3 * m + g);
    return { n: n, own: own, pos: pos, body: body, tri: tri, centres: centres };
  }

  /** Where each body goes when the arm comes apart: out from the arm's middle, more the higher it sits, and a tilt. */
  function pushes(arm) {
    var mid = [0, 0, 0];
    var top = 0;
    arm.centres.forEach(function (c) {
      mid[0] += c[0] / arm.n;
      mid[1] += c[1] / arm.n;
      mid[2] += c[2] / arm.n;
      top = Math.max(top, c[2]);
    });
    // An exploded view along the arm: each part lifts by its height (the chain opens up from the base), and moves out
    // from the arm's middle, small parts (bolts, covers) further, so the big links stay readable.
    return arm.centres.map(function (c, i) {
      var d = [c[0] - mid[0], c[1] - mid[1], 0];
      var len = Math.hypot(d[0], d[1]) || 1;
      var r = Math.sin(i * 12.9898) * 43758.5453;
      r -= Math.floor(r);
      var out = 90 + 0.35 * len;
      // And a step of its own, so neighbours that sit on one axis part too.
      var own = r * 6.283;
      return { d: [(d[0] / len) * out + Math.cos(own) * 120, (d[1] / len) * out + Math.sin(own) * 120, 420 * Math.pow(c[2] / top, 1.1) + 40 * r], tilt: (r - 0.5) * 0.7, phase: r * 6.283, rise: c[2] / top };
    });
  }

  function perspective(fov, aspect, near, far) {
    var f = 1 / Math.tan(fov / 2);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
  }
  function lookAt(e, c, up) {
    var z = norm([e[0] - c[0], e[1] - c[1], e[2] - c[2]]);
    var x = norm(cross(up, z));
    var y = cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1];
  }
  function mul(a, b) {
    var o = new Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }
  function norm(a) {
    var l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }

  var arm = null;
  var push = null;
  var count = 0;
  var top = 1;
  var aim = [0, 0, 0];
  var reach = 1;
  var scale = 1; // lowered when frames run slow
  var times = [];
  var frames = 0;
  var start = 0;
  var clock = 0; // story seconds, held while paused
  var last = 0;
  var running = false;
  var raf = 0;
  var shown = false;
  var cols;

  function setUp(data) {
    arm = read(data);
    push = pushes(arm);
    var lo = [Infinity, Infinity, Infinity];
    var hi = [-Infinity, -Infinity, -Infinity];
    for (var k = 0; k < arm.pos.length; k++) {
      lo[k % 3] = Math.min(lo[k % 3], arm.pos[k]);
      hi[k % 3] = Math.max(hi[k % 3], arm.pos[k]);
    }
    top = hi[2];
    // The arm turns about its base (the origin), so the view frames the circle its reach sweeps, apart or together.
    reach = Math.max(Math.hypot(lo[0], lo[1]), Math.hypot(hi[0], hi[1]), Math.hypot(lo[0], hi[1]), Math.hypot(hi[0], lo[1])) + 260;
    aim = [0, 0, (hi[2] + 460) * 0.5]; // the middle of the arm's height apart (lifted 420 mm at its top)
    reach = Math.max(reach, (hi[2] + 460) * 0.62);
    var vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    var pb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pb);
    gl.bufferData(gl.ARRAY_BUFFER, arm.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    var bb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bb);
    gl.bufferData(gl.ARRAY_BUFFER, arm.body, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);
    var kb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, kb);
    gl.bufferData(gl.ARRAY_BUFFER, arm.own, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.UNSIGNED_BYTE, true, 0, 0);
    var ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, arm.tri, gl.STATIC_DRAW);
    count = arm.tri.length;
    gl.useProgram(prog);
    gl.enable(gl.DEPTH_TEST);
    cols = { accent: colour("--l-accent", "#62b6ff"), sky: colour("--l-accent-link", "#8cc8ff") };
  }

  function size() {
    var r = canvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2) * scale;
    var w = Math.max(1, Math.round(r.width * dpr));
    var h = Math.max(1, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    return w / h;
  }

  function draw(t) {
    var gentle = reduced.matches;
    var s = story(t, gentle);
    var yaw = (t / (gentle ? GENTLE_TURN : TURN)) * 2 * Math.PI + 0.6;
    var bob = Math.sin(t * (2 * Math.PI) / 7) * (gentle ? 14 : 30);
    var aspect = size();
    var dist = reach / Math.sin(0.33) * (aspect < 1 ? 1.25 / aspect : 1) * 0.95;
    var eye = [Math.cos(yaw) * dist * 0.82, Math.sin(yaw) * dist * 0.82, aim[2] + dist * 0.42];
    var view = mul(perspective(0.66, aspect, dist * 0.2, dist * 4), lookAt(eye, aim, [0, 0, 1]));
    var move = new Float32Array(91 * 4);
    var spin = new Float32Array(91 * 4);
    for (var i = 0; i < arm.n && i < 91; i++) {
      var p = push[i];
      // Higher parts leave a moment later and come back a moment sooner: the arm opens from its base up.
      var a = Math.max(0, Math.min(1, (s.apart - p.rise * 0.18) / 0.82));
      var drift = s.apart * 18;
      move[4 * i] = p.d[0] * a + Math.sin(t * 0.9 + p.phase) * drift;
      move[4 * i + 1] = p.d[1] * a + Math.cos(t * 0.8 + p.phase) * drift;
      move[4 * i + 2] = p.d[2] * a + bob + Math.sin(t * 1.1 + p.phase) * drift;
      move[4 * i + 3] = a * (1 - a) * 1.2; // a part on its way glows a little
      spin[4 * i] = arm.centres[i][0];
      spin[4 * i + 1] = arm.centres[i][1];
      spin[4 * i + 2] = arm.centres[i][2];
      spin[4 * i + 3] = p.tilt * a;
    }
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(U.view, false, view);
    gl.uniform4fv(U.move, move);
    gl.uniform4fv(U.spin, spin);
    gl.uniform3fv(U.eye, eye);
    gl.uniform3fv(U.accent, cols.accent);
    gl.uniform3fv(U.sky, cols.sky);
    gl.uniform1f(U.band, s.light);
    gl.uniform1f(U.top, top);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    host.dataset.apart = s.apart > 0.5 ? "true" : "false"; // read by e2e/landing.mjs
    if (!shown) {
      shown = true;
      host.classList.add("landing-arm-live"); // the picture fades out under the live arm (styles/landing.css)
    }
  }

  function frame(now) {
    raf = 0;
    if (!running) return;
    if (last) {
      var dt = Math.min(0.1, (now - last) / 1000);
      clock += dt;
      // Frame times decide the resolution: the warm-up isn't timed, and the median of a window decides.
      if (++frames > WARM_FRAMES) {
        times.push(now - last);
        if (times.length === 60) {
          var sorted = times.slice().sort(function (a, b) {
            return a - b;
          });
          if (sorted[30] > SLOW_MS && scale > 0.5) scale = Math.max(0.5, scale * 0.75);
          times = [];
        }
      }
    }
    last = now;
    draw(clock);
    raf = requestAnimationFrame(frame);
  }

  /** Runs while the landing page shows, the tab is seen, the picture is on screen and it isn't paused. */
  var onScreen = true;
  function wake() {
    var go = !lost && !paused && onScreen && !document.hidden && root.classList.contains("landing") && arm !== null;
    if (go && !running) {
      running = true;
      last = 0;
      raf = requestAnimationFrame(frame);
    } else if (!go && running) {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  var button = document.getElementById("landing-arm-pause");
  if (button) {
    button.hidden = false;
    button.addEventListener("click", function () {
      paused = !paused;
      button.setAttribute("data-paused", paused ? "true" : "false");
      button.setAttribute("aria-label", paused ? "Play the robot arm's animation" : "Pause the robot arm's animation");
      button.title = button.getAttribute("aria-label");
      wake();
    });
  }
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("spindle-landing-closed", function () {
    wake();
    // Gone for good: its memory goes back to the app behind.
    var lose = gl.getExtension("WEBGL_lose_context");
    if (lose) lose.loseContext();
    canvas.remove();
  });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (seen) {
      onScreen = seen[seen.length - 1].isIntersecting;
      wake();
    }).observe(host);
  }
  if (reduced.addEventListener) reduced.addEventListener("change", wake);

  host.appendChild(canvas);
  fetch(host.getAttribute("data-mesh") || "./landing/arm.bin")
    .then(function (r) {
      if (!r.ok) throw new Error(String(r.status));
      return r.arrayBuffer();
    })
    .then(function (data) {
      setUp(data);
      start = performance.now();
      wake();
    })
    .catch(function () {
      canvas.remove(); // the picture stays
    });
})();
