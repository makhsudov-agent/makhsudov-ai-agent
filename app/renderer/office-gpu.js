// Ikkala sahna uchun umumiy: videokarta bir kadrga qancha vaqt sarflashini o'lchaydi (ms).
// Shu son bo'yicha sifat tanlanadi, shuning uchun 120 kadr sekundiga ushlab turiladi.
export function gpuTimer(renderer) {
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const open = []; let live = null, tick = 0, ms = 0;
  return {
    begin() {
      if (!ext || live || open.length > 3 || tick++ % 6) return; // har kadrda emas: o'lchovning o'zi yuk bo'lmasin
      live = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, live);
    },
    end() {
      if (live) { gl.endQuery(ext.TIME_ELAPSED_EXT); open.push(live); live = null; }
      if (!open.length || !gl.getQueryParameter(open[0], gl.QUERY_RESULT_AVAILABLE)) return;
      const q = open.shift(), bad = gl.getParameter(ext.GPU_DISJOINT_EXT), v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(q);
      if (!bad && v > 0 && v < 200) ms = ms ? ms * 0.8 + v * 0.2 : v;
    },
    get ms() { return ms; },
    reset() { ms = 0; },
  };
}
