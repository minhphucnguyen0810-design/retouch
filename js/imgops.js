// Các phép xử lý ảnh cơ bản: làm mờ, vá ảnh, màu sắc, mặt nạ.

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------- Làm mờ (box blur tách trục, lặp lại gần giống Gaussian) ----------
function boxH(src, dst, w, h, r) {
  const inv = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += src[o + clamp(i, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      dst[o + x] = acc * inv;
      acc += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
}
function boxV(src, dst, w, h, r) {
  const inv = 1 / (2 * r + 1);
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += src[clamp(i, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = acc * inv;
      acc += src[Math.min(h - 1, y + r + 1) * w + x] - src[Math.max(0, y - r) * w + x];
    }
  }
}
export function blurPlane(src, w, h, r, iters = 3) {
  const a = Float32Array.from(src);
  r = Math.round(r);
  if (r < 1) return a;
  const b = new Float32Array(w * h);
  for (let k = 0; k < iters; k++) {
    boxH(a, b, w, h, r);
    boxV(b, a, w, h, r);
  }
  return a;
}
export function toPlanes(img) {
  const n = img.width * img.height, d = img.data;
  const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) { R[i] = d[j]; G[i] = d[j + 1]; B[i] = d[j + 2]; }
  return [R, G, B];
}
export function blurRGB(img, r) {
  const [R, G, B] = toPlanes(img);
  const w = img.width, h = img.height;
  return [blurPlane(R, w, h, r), blurPlane(G, w, h, r), blurPlane(B, w, h, r)];
}
export function copyImage(img) {
  return new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
}

// ---------- Mặt nạ từ đa giác ----------
let _mc = null;
function maskCanvas(w, h) {
  if (!_mc) _mc = document.createElement('canvas');
  if (_mc.width !== w || _mc.height !== h) { _mc.width = w; _mc.height = h; }
  const ctx = _mc.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, w, h);
  return ctx;
}
function tracePoly(ctx, pts) {
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}
// add: các đa giác tô vào; sub: các đa giác/khối tròn khoét ra. circles: [x,y,r]
export function polyMask(w, h, { add = [], sub = [], addCircles = [], subCircles = [] }) {
  const ctx = maskCanvas(w, h);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  add.forEach((p) => tracePoly(ctx, p));
  addCircles.forEach(([x, y, r]) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); });
  ctx.fill();
  if (sub.length || subCircles.length) {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    sub.forEach((p) => tracePoly(ctx, p));
    subCircles.forEach(([x, y, r]) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); });
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  const d = ctx.getImageData(0, 0, w, h).data;
  const m = new Float32Array(w * h);
  for (let i = 0, j = 3; i < m.length; i++, j += 4) m[i] = d[j] / 255;
  return m;
}
export function maxInto(dst, src) {
  for (let i = 0; i < dst.length; i++) if (src[i] > dst[i]) dst[i] = src[i];
  return dst;
}

// ---------- Màu ----------
export function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h;
  if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}
function hue2(p, q, t) {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}
// trả về vào mảng out (0..255)
export function hslToRgb(h, s, l, out) {
  if (s === 0) { out[0] = out[1] = out[2] = l * 255; return out; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  out[0] = hue2(p, q, h + 1 / 3) * 255;
  out[1] = hue2(p, q, h) * 255;
  out[2] = hue2(p, q, h - 1 / 3) * 255;
  return out;
}

// ---------- Vá ảnh (push-pull) + chuyển kết cấu từ vùng lân cận ----------
// img: ImageData (sửa trực tiếp). mask: Float32Array w*h (0..1, mềm).
// bbox: [x0,y0,x1,y1] vùng chứa mặt nạ. allow: mặt nạ tùy chọn để ưu tiên vùng lấy kết cấu (vd. da).
export function inpaint(img, mask, bbox, { texture = 0.85, allow = null } = {}) {
  const W = img.width, H = img.height, D = img.data;
  let [x0, y0, x1, y1] = bbox;
  const bw = x1 - x0, bh = y1 - y0;
  const pad = Math.ceil(Math.max(bw, bh) * 0.6) + 4;
  const cx0 = clamp(Math.floor(x0 - pad), 0, W - 1), cy0 = clamp(Math.floor(y0 - pad), 0, H - 1);
  const cx1 = clamp(Math.ceil(x1 + pad), 1, W), cy1 = clamp(Math.ceil(y1 + pad), 1, H);
  const cw = cx1 - cx0, ch = cy1 - cy0;
  if (cw < 2 || ch < 2) return;

  // Mức 0
  let lv = { w: cw, h: ch, r: new Float32Array(cw * ch), g: new Float32Array(cw * ch), b: new Float32Array(cw * ch), k: new Float32Array(cw * ch) };
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const gi = (y + cy0) * W + (x + cx0), li = y * cw + x, j = gi * 4;
    const known = mask[gi] > 0.02 ? 0 : 1;
    lv.r[li] = D[j]; lv.g[li] = D[j + 1]; lv.b[li] = D[j + 2]; lv.k[li] = known;
  }
  const levels = [lv];
  // Kéo xuống
  while (lv.w > 1 || lv.h > 1) {
    let any = false;
    for (let i = 0; i < lv.k.length; i++) if (lv.k[i] < 1) { any = true; break; }
    if (!any) break;
    const nw = Math.max(1, Math.ceil(lv.w / 2)), nh = Math.max(1, Math.ceil(lv.h / 2));
    const n = { w: nw, h: nh, r: new Float32Array(nw * nh), g: new Float32Array(nw * nh), b: new Float32Array(nw * nh), k: new Float32Array(nw * nh) };
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let sr = 0, sg = 0, sb = 0, sk = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const xx = x * 2 + dx, yy = y * 2 + dy;
        if (xx >= lv.w || yy >= lv.h) continue;
        const i = yy * lv.w + xx, k = lv.k[i];
        sr += lv.r[i] * k; sg += lv.g[i] * k; sb += lv.b[i] * k; sk += k;
      }
      const o = y * nw + x;
      if (sk > 0) { n.r[o] = sr / sk; n.g[o] = sg / sk; n.b[o] = sb / sk; }
      n.k[o] = Math.min(1, sk);
    }
    levels.push(n);
    lv = n;
  }
  // Đẩy lên
  for (let L = levels.length - 2; L >= 0; L--) {
    const f = levels[L], c = levels[L + 1];
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const i = y * f.w + x, k = f.k[i];
      if (k >= 1) continue;
      const sx = clamp((x + 0.5) / 2 - 0.5, 0, c.w - 1), sy = clamp((y + 0.5) / 2 - 0.5, 0, c.h - 1);
      const xa = Math.floor(sx), ya = Math.floor(sy), xb = Math.min(c.w - 1, xa + 1), yb = Math.min(c.h - 1, ya + 1);
      const fx = sx - xa, fy = sy - ya;
      const s = (arr) => (arr[ya * c.w + xa] * (1 - fx) + arr[ya * c.w + xb] * fx) * (1 - fy) + (arr[yb * c.w + xa] * (1 - fx) + arr[yb * c.w + xb] * fx) * fy;
      f.r[i] = f.r[i] * k + s(c.r) * (1 - k);
      f.g[i] = f.g[i] * k + s(c.g) * (1 - k);
      f.b[i] = f.b[i] * k + s(c.b) * (1 - k);
      f.k[i] = 1;
    }
  }
  const fill = levels[0];

  // Chọn vùng lấy kết cấu (lệch sang trái/phải/trên/dưới)
  let off = null;
  if (texture > 0) {
    const d = Math.ceil(Math.max(bw, bh) * 1.15) + 2;
    const cands = [[d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, d], [d, -d], [-d, -d]];
    let best = -1;
    for (const [ox, oy] of cands) {
      let ok = 0, tot = 0;
      for (let y = Math.floor(y0); y < y1; y += 2) for (let x = Math.floor(x0); x < x1; x += 2) {
        if (x < 0 || y < 0 || x >= W || y >= H || mask[y * W + x] < 0.02) continue;
        tot++;
        const sx = x + ox, sy = y + oy;
        if (sx < 1 || sy < 1 || sx >= W - 1 || sy >= H - 1) continue;
        const si = sy * W + sx;
        if (mask[si] > 0.02) continue;
        ok += allow ? allow[si] : 1;
      }
      const score = tot ? ok / tot : 0;
      if (score > best) { best = score; off = [ox, oy]; }
    }
    if (best < 0.5) off = null;
  }

  // Ghép kết quả
  for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
    if (y < 0 || y >= H) continue;
    for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
      if (x < 0 || x >= W) continue;
      const gi = y * W + x, m = mask[gi];
      if (m <= 0) continue;
      const li = (y - cy0) * cw + (x - cx0), j = gi * 4;
      let r = fill.r[li], g = fill.g[li], b = fill.b[li];
      if (off) {
        const sx = x + off[0], sy = y + off[1];
        const sj = (sy * W + sx) * 4;
        // chi tiết cao tần = điểm - trung bình 3x3
        let mr = 0, mg = 0, mb = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const q = ((sy + dy) * W + (sx + dx)) * 4;
          mr += D[q]; mg += D[q + 1]; mb += D[q + 2];
        }
        r += (D[sj] - mr / 9) * texture;
        g += (D[sj + 1] - mg / 9) * texture;
        b += (D[sj + 2] - mb / 9) * texture;
      }
      D[j] = D[j] * (1 - m) + r * m;
      D[j + 1] = D[j + 1] * (1 - m) + g * m;
      D[j + 2] = D[j + 2] * (1 - m) + b * m;
    }
  }
}

// Vá một chấm tròn (xóa mụn bằng tay)
export function healCircle(img, cx, cy, r, allow) {
  const W = img.width, H = img.height;
  const x0 = Math.max(0, Math.floor(cx - r)), y0 = Math.max(0, Math.floor(cy - r));
  const x1 = Math.min(W, Math.ceil(cx + r + 1)), y1 = Math.min(H, Math.ceil(cy + r + 1));
  const mask = new Float32Array(W * H);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const d = Math.hypot(x - cx, y - cy) / r;
    if (d < 1) mask[y * W + x] = 1 - smoothstep(0.6, 1, d);
  }
  inpaint(img, mask, [x0, y0, x1, y1], { allow });
}

// Xóa mụn bằng tay: tìm đúng chấm mụn/thâm trong vòng tròn rồi chỉ vá chỗ đó.
// Nếu không thấy chấm nào nổi rõ thì vá cả vòng tròn như cũ.
export function healSpot(img, cx, cy, R, allow) {
  const W = img.width, H = img.height, D = img.data;
  const x0 = Math.max(0, Math.floor(cx - R * 1.4)), y0 = Math.max(0, Math.floor(cy - R * 1.4));
  const x1 = Math.min(W, Math.ceil(cx + R * 1.4 + 1)), y1 = Math.min(H, Math.ceil(cy + R * 1.4 + 1));
  // màu nền da: vành ngoài vòng tròn
  let sL = 0, sA = 0, c = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const d = Math.hypot(x - cx, y - cy) / R;
    if (d < 0.9 || d > 1.4) continue;
    const j = (y * W + x) * 4;
    sL += 0.299 * D[j] + 0.587 * D[j + 1] + 0.114 * D[j + 2]; sA += D[j] - D[j + 1]; c++;
  }
  if (!c) return healCircle(img, cx, cy, R, allow);
  const mL = sL / c, mA = sA / c, norm = mL / 140 + 0.35;
  const pts = [];
  let mx = 0, inside = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (Math.hypot(x - cx, y - cy) >= R) continue;
    inside++;
    const j = (y * W + x) * 4;
    const L = 0.299 * D[j] + 0.587 * D[j + 1] + 0.114 * D[j + 2], A = D[j] - D[j + 1];
    const s = ((mL - L) + 0.9 * Math.max(0, A - mA)) / norm;
    if (s > 0) pts.push(x, y, s);
    if (s > mx) mx = s;
  }
  if (mx < 9) return healCircle(img, cx, cy, R, allow);
  const thr = Math.max(6, mx * 0.35);
  const sel = [];
  for (let k = 0; k < pts.length; k += 3) if (pts[k + 2] > thr) sel.push(pts[k], pts[k + 1]);
  if (sel.length / 2 > inside * 0.8) return healCircle(img, cx, cy, R, allow);
  const g = Math.max(2, Math.round(R * 0.2));
  const mask = new Float32Array(W * H);
  let bx0 = W, by0 = H, bx1 = 0, by1 = 0;
  for (let k = 0; k < sel.length; k += 2) {
    const px = sel[k], py = sel[k + 1];
    for (let y = Math.max(0, py - g); y <= Math.min(H - 1, py + g); y++) for (let x = Math.max(0, px - g); x <= Math.min(W - 1, px + g); x++) {
      const d = Math.hypot(x - px, y - py) / g;
      if (d >= 1) continue;
      const i = y * W + x, v = 1 - smoothstep(0.45, 1, d);
      if (v > mask[i]) mask[i] = v;
      if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
    }
  }
  inpaint(img, mask, [bx0, by0, bx1 + 1, by1 + 1], { allow });
}

// ---------- Dò mụn / nốt ruồi / chấm đen ----------
// region: vùng da được phép dò (đã gồm cả chỗ mụn, kể cả khi mụn khác màu da). scale: bề ngang mặt (px). sens: 0..1
export function findBlemishes(img, region, scale, sens) {
  const W = img.width, H = img.height, D = img.data, n = W * H;
  const L0 = new Float32Array(n), A0 = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    L0[i] = 0.299 * D[j] + 0.587 * D[j + 1] + 0.114 * D[j + 2];
    A0[i] = D[j] - D[j + 1]; // độ đỏ
  }
  const L = blurPlane(L0, W, H, 1, 1), A = blurPlane(A0, W, H, 1, 1); // bớt nhiễu hạt
  const rad = Math.max(4, Math.round(scale / 16));
  const Lm = blurPlane(L0, W, H, rad, 2), Am = blurPlane(A0, W, H, rad, 2);
  // tín hiệu mụn = tối hơn xung quanh + đỏ hơn xung quanh, chia theo độ sáng (ảnh tối vẫn dò được)
  const sig = new Float32Array(n);
  const BINS = 800, hist = new Uint32Array(BINS); // -100..300, bước 0.5
  let cnt = 0;
  for (let i = 0; i < n; i++) {
    if (region[i] < 0.6) continue;
    const v = ((Lm[i] - L[i]) + 0.9 * Math.max(0, A[i] - Am[i])) / (Lm[i] / 140 + 0.35);
    sig[i] = v;
    hist[clamp(Math.round((v + 100) * 2), 0, BINS - 1)]++; cnt++;
  }
  if (!cnt) return [];
  // ngưỡng thích nghi theo từng ảnh (trung vị + độ lệch, không bị kéo lệch bởi vùng tối lớn)
  const pct = (p) => { let acc = 0; for (let b = 0; b < BINS; b++) { acc += hist[b]; if (acc >= cnt * p) return b / 2 - 100; } return 200; };
  const med = pct(0.5), spread = Math.max(1, (pct(0.84) - pct(0.16)) / 2);
  const thr = Math.max(med + (4.3 - 2.9 * sens) * spread, 3 + 7 * (1 - sens));
  const cand = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (region[i] >= 0.6 && sig[i] > thr) cand[i] = 1;
  const skin = region;
  // Thành phần liên thông
  const maxA = Math.PI * Math.pow(scale * 0.032, 2), minA = Math.max(2, Math.pow(scale * 0.006, 2));
  const seen = new Uint8Array(n), stack = new Int32Array(n);
  const spots = [];
  for (let s = 0; s < n; s++) {
    if (!cand[s] || seen[s]) continue;
    let sp = 0, area = 0, x0 = W, y0 = H, x1 = 0, y1 = 0, sx = 0, sy = 0;
    stack[sp++] = s; seen[s] = 1;
    let tooBig = false;
    while (sp) {
      const i = stack[--sp], x = i % W, y = (i / W) | 0;
      area++; sx += x; sy += y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (area > maxA * 1.5) tooBig = true;
      const nb = [i - 1, i + 1, i - W, i + W];
      for (let k = 0; k < 4; k++) {
        const q = nb[k];
        if (q < 0 || q >= n || seen[q] || !cand[q]) continue;
        if ((k === 0 && x === 0) || (k === 1 && x === W - 1)) continue;
        seen[q] = 1; stack[sp++] = q;
      }
    }
    if (tooBig || area < minA || area > maxA) continue;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (Math.max(bw, bh) / Math.min(bw, bh) > 3) continue; // vệt dài: có thể là nếp nhăn/viền
    if (area > 12 && area / (bw * bh) < 0.35) continue; // vệt cong mảnh: sợi tóc, nếp da
    const cx = sx / area, cy = sy / area, r = Math.max(bw, bh) * 0.5 * 1.6 + 2;
    // xung quanh phải là da
    let ring = 0, ringSkin = 0;
    for (let a = 0; a < 16; a++) {
      const px = Math.round(cx + Math.cos(a * Math.PI / 8) * r * 1.3), py = Math.round(cy + Math.sin(a * Math.PI / 8) * r * 1.3);
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      ring++;
      if (skin[py * W + px] > 0.6) ringSkin++;
    }
    if (!ring || ringSkin / ring < 0.8) continue;
    spots.push([cx, cy, r]);
  }
  return spots;
}
