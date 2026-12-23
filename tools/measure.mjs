// Image metrics that run inside the browser: PSNR, SSIM, mean colour error (CIE76 ΔE), edge correlation and histogram overlap.
export async function measureInPage({ a, b, regions, W, H }) {
  const load = async (url) => { const i = new Image(); i.src = url; await i.decode(); const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0, W, H); return g.getImageData(0, 0, W, H).data; };
  const [A, B] = [await load(a), await load(b)];
  const luma = (d) => Float32Array.from({ length: W * H }, (_, i) => 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
  const la = luma(A), lb = luma(B);
  const lin = (v) => ((v /= 255) > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92);
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const lab = (d, i) => { const r = lin(d[i]), g = lin(d[i + 1]), bl = lin(d[i + 2]); const x = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl), z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
  const sobel = (l, x, y) => { const p = (dx, dy) => l[(y + dy) * W + x + dx]; return Math.hypot(p(1, -1) + 2 * p(1, 0) + p(1, 1) - p(-1, -1) - 2 * p(-1, 0) - p(-1, 1), p(-1, 1) + 2 * p(0, 1) + p(1, 1) - p(-1, -1) - 2 * p(0, -1) - p(1, -1)); };
  const measure = ([x0, y0, w, h]) => {
    let se = 0, n = 0, de = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, ne = 0;
    const ha = new Float64Array(48), hb = new Float64Array(48);
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const i = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) { se += (A[i + c] - B[i + c]) ** 2; ha[c * 16 + (A[i + c] >> 4)]++; hb[c * 16 + (B[i + c] >> 4)]++; }
      const p = lab(A, i), q = lab(B, i); de += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); n++;
      if (x > 0 && y > 0 && x < W - 1 && y < H - 1) { const u = sobel(la, x, y), v = sobel(lb, x, y); sa += u; sb += v; saa += u * u; sbb += v * v; sab += u * v; ne++; }
    }
    let ssim = 0, windows = 0;
    for (let y = y0; y + 8 <= y0 + h; y += 4) for (let x = x0; x + 8 <= x0 + w; x += 4) {
      let ma = 0, mb = 0, va = 0, vb = 0, cov = 0;
      for (let j = 0; j < 8; j++) for (let k = 0; k < 8; k++) { ma += la[(y + j) * W + x + k]; mb += lb[(y + j) * W + x + k]; }
      ma /= 64; mb /= 64;
      for (let j = 0; j < 8; j++) for (let k = 0; k < 8; k++) { const u = la[(y + j) * W + x + k] - ma, v = lb[(y + j) * W + x + k] - mb; va += u * u; vb += v * v; cov += u * v; }
      va /= 63; vb /= 63; cov /= 63;
      ssim += ((2 * ma * mb + 6.5025) * (2 * cov + 58.5225)) / ((ma * ma + mb * mb + 6.5025) * (va + vb + 58.5225)); windows++;
    }
    let hist = 0; for (let k = 0; k < 48; k++) hist += Math.min(ha[k], hb[k]);
    const edge = (sab - (sa * sb) / ne) / Math.sqrt((saa - (sa * sa) / ne) * (sbb - (sb * sb) / ne));
    return { psnr: 10 * Math.log10(255 ** 2 / (se / n / 3 || 1e-9)), ssim: ssim / windows, deltaE: de / n, edges: edge, histogram: hist / n / 3 };
  };
  const diff = document.createElement('canvas'); diff.width = W; diff.height = H;
  const g = diff.getContext('2d'), img = g.createImageData(W, H);
  for (let i = 0; i < W * H * 4; i += 4) { const d = (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2])) / 3; img.data.set([Math.min(255, d * 6), Math.min(255, Math.max(0, d - 20) * 6), 40 + d, 255], i); }
  g.putImageData(img, 0, 0);
  return { results: Object.fromEntries(Object.entries(regions).map(([k, r]) => [k, measure(r)])), diff: diff.toDataURL('image/png').split(',')[1] };
}
