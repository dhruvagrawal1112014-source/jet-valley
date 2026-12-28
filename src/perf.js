// Frame time of each effect. Costs nothing until switched on with #perf at the end of the address.
// Uses the graphics card's own timers where the browser has them.
let gl = null, ext = null, probe = null, on = false, stack = [], open = null, waiting = [], totals = {}, frames = 0;

// Without timers: read one pixel back, which cannot finish before all earlier drawing has.
function settle() {
  const was = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, probe);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was);
  return performance.now();
}
function begin(name) {
  if (ext) { open = { name, query: gl.createQuery() }; gl.beginQuery(ext.TIME_ELAPSED_EXT, open.query); }
  else open = { name, from: settle() };
}
function end() {
  if (ext) { gl.endQuery(ext.TIME_ELAPSED_EXT); waiting.push(open); }
  else totals[open.name] = (totals[open.name] ?? 0) + settle() - open.from;
  open = null;
}

// Runs fn and books its graphics time under `name`; anything timed inside it is booked separately.
export function timed(name, fn) {
  if (!on) return fn();
  if (open) end();
  stack.push(name); begin(name);
  const result = fn();
  end(); stack.pop();
  if (stack.length) begin(stack[stack.length - 1]);
  return result;
}
// From here on the current pass is drawing something else.
export function switchTo(name) {
  if (!on || !stack.length || stack[stack.length - 1] === name) return;
  end(); stack[stack.length - 1] = name; begin(name);
}

export const perf = {
  start(renderer) {
    gl = renderer.getContext();
    ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (!ext && !probe) {
      const buffer = gl.createRenderbuffer(), was = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
      probe = gl.createFramebuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, probe);
      gl.framebufferRenderbuffer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, buffer);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was);
    }
    on = true;
    return !!ext;
  },
  stop() { on = false; },
  reset() { totals = {}; frames = 0; },
  // Call once per frame, outside every timed().
  frame() { if (on) frames++; },
  // Collects finished queries; false while some are still pending.
  collect() {
    while (waiting.length) {
      const w = waiting[0];
      if (!gl.getQueryParameter(w.query, gl.QUERY_RESULT_AVAILABLE)) return false;
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) totals[w.name] = (totals[w.name] ?? 0) + gl.getQueryParameter(w.query, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(w.query);
      waiting.shift();
    }
    return true;
  },
  // [effect, ms per frame], slowest first.
  list() { return Object.entries(totals).map(([k, v]) => [k, v / Math.max(frames, 1)]).sort((a, b) => b[1] - a[1]); },
};
