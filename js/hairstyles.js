// Mẫu tóc nam vẽ bằng đường cong, đặt theo các điểm trên khuôn mặt.
// Tọa độ (u, v) tính theo bề ngang mặt: u sang phải, v xuống dưới, gốc ở chân tóc giữa trán (điểm 10).

export const HAIRSTYLES = [
  { id: 'none', name: 'Không' },
  { id: 'side', name: 'Rẽ ngôi lệch' },
  { id: 'twoblock', name: 'Two Block' },
  { id: 'quiff', name: 'Undercut vuốt' },
  { id: 'fauxhawk', name: 'Faux Hawk' },
  { id: 'buzz', name: 'Húi cua' },
  { id: 'curtain', name: 'Rẽ giữa' },
  { id: 'texture', name: 'Textured Crop' },
];

// Mỗi kiểu: danh sách lệnh vẽ. 'M' u v | 'C' u1 v1 u2 v2 u v | 'L' u v
const CAP_TOP = (h) => [
  ['C', -0.66, -0.22, -0.5, h * 0.92, -0.05, h],
  ['C', 0.4, h * 1.0, 0.66, -0.22, 0.58, 0.2],
];
const SHAPES = {
  side: {
    path: [['M', -0.58, 0.2], ...CAP_TOP(-0.7), ['C', 0.5, 0.05, 0.3, -0.06, 0.12, -0.04], ['C', -0.1, -0.02, -0.3, 0.1, -0.5, 0.1], ['L', -0.58, 0.2]],
    part: [[-0.24, -0.06], [-0.27, -0.52]],
    flow: [-0.24, -0.6, 1],
  },
  twoblock: {
    path: [['M', -0.6, 0.16], ...CAP_TOP(-0.68).slice(0, 1), ['C', 0.4, -0.68, 0.66, -0.22, 0.6, 0.16],
      ['C', 0.52, 0.22, 0.44, 0.2, 0.36, 0.17], ['C', 0.26, 0.24, 0.16, 0.2, 0.08, 0.19], ['C', 0, 0.25, -0.1, 0.22, -0.16, 0.19],
      ['C', -0.26, 0.24, -0.36, 0.22, -0.44, 0.17], ['C', -0.5, 0.21, -0.56, 0.2, -0.6, 0.16]],
    flow: [0, -0.65, 0],
  },
  quiff: {
    path: [['M', -0.56, 0.16], ['C', -0.64, -0.12, -0.52, -0.5, -0.3, -0.62], ['C', -0.2, -0.95, 0.25, -0.98, 0.32, -0.7],
      ['C', 0.55, -0.55, 0.64, -0.2, 0.56, 0.16], ['C', 0.45, 0.02, 0.3, -0.05, 0.1, -0.05], ['C', -0.1, -0.05, -0.35, -0.02, -0.56, 0.16]],
    flow: [0.05, 0.2, 2],
  },
  fauxhawk: {
    path: [['M', -0.56, 0.16], ['C', -0.64, -0.15, -0.5, -0.45, -0.22, -0.56], ['L', -0.16, -0.82], ['L', -0.06, -0.62], ['L', 0.02, -0.92],
      ['L', 0.1, -0.64], ['L', 0.2, -0.84], ['L', 0.24, -0.56], ['C', 0.5, -0.45, 0.64, -0.15, 0.56, 0.16],
      ['C', 0.42, 0.04, 0.25, -0.03, 0, -0.03], ['C', -0.25, -0.03, -0.42, 0.04, -0.56, 0.16]],
    flow: [0, 0.3, 2],
  },
  buzz: {
    path: [['M', -0.56, 0.18], ['C', -0.63, -0.18, -0.48, -0.58, -0.02, -0.6], ['C', 0.46, -0.58, 0.63, -0.18, 0.56, 0.18],
      ['C', 0.46, 0.06, 0.3, 0.0, 0, 0.0], ['C', -0.3, 0.0, -0.46, 0.06, -0.56, 0.18]],
    flow: [0, -0.3, 3],
    alpha: 0.82,
  },
  curtain: {
    path: [['M', -0.6, 0.24], ...CAP_TOP(-0.7).slice(0, 1), ['C', 0.4, -0.7, 0.66, -0.22, 0.6, 0.24],
      ['C', 0.5, 0.12, 0.2, 0.02, 0.03, -0.06], ['L', -0.03, -0.06], ['C', -0.2, 0.02, -0.5, 0.12, -0.6, 0.24]],
    part: [[0, -0.06], [0, -0.55]],
    flow: [0, -0.6, 1],
  },
  texture: {
    path: [['M', -0.58, 0.16], ['C', -0.66, -0.2, -0.5, -0.66, -0.04, -0.7], ['C', 0.44, -0.68, 0.66, -0.2, 0.58, 0.16],
      ['L', 0.48, 0.1], ['L', 0.4, 0.15], ['L', 0.3, 0.08], ['L', 0.2, 0.14], ['L', 0.1, 0.07], ['L', 0, 0.13], ['L', -0.1, 0.07],
      ['L', -0.2, 0.14], ['L', -0.3, 0.08], ['L', -0.4, 0.15], ['L', -0.48, 0.1], ['L', -0.58, 0.16]],
    flow: [0, -0.65, 0],
  },
};

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.max(0, Math.min(255, Math.round(k >= 0 ? c + (255 - c) * k : c * (1 + k))));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

// face: mảng điểm {x,y}. yMap: hàm đổi y gốc sang y hiển thị. opts: {style, color, scale, dx, dy}
export function drawHairstyle(ctx, face, yMap, opts) {
  const S = SHAPES[opts.style];
  if (!S || !face) return;
  const P = (i) => ({ x: face[i].x, y: yMap(face[i].y) });
  const top = P(10), chin = P(152), l = P(234), r = P(454);
  const W = Math.hypot(r.x - l.x, r.y - l.y) * opts.scale;
  let dn = { x: chin.x - top.x, y: chin.y - top.y };
  const dl = Math.hypot(dn.x, dn.y) || 1;
  dn = { x: dn.x / dl, y: dn.y / dl };
  const rt = { x: -dn.y, y: dn.x };
  const ox = top.x + rt.x * opts.dx * W + dn.x * opts.dy * W;
  const oy = top.y + rt.y * opts.dx * W + dn.y * opts.dy * W;
  const T = (u, v) => [ox + rt.x * u * W + dn.x * v * W, oy + rt.y * u * W + dn.y * v * W];

  const path = new Path2D();
  for (const c of S.path) {
    if (c[0] === 'M') path.moveTo(...T(c[1], c[2]));
    else if (c[0] === 'L') path.lineTo(...T(c[1], c[2]));
    else path.bezierCurveTo(...T(c[1], c[2]), ...T(c[3], c[4]), ...T(c[5], c[6]));
  }
  path.closePath();

  ctx.save();
  ctx.globalAlpha = S.alpha ?? 0.97;
  // bóng đổ lên trán
  ctx.shadowColor = 'rgba(0,0,0,0.38)';
  ctx.shadowBlur = W * 0.04;
  ctx.shadowOffsetY = W * 0.015;
  const [gx0, gy0] = T(0, -0.75), [gx1, gy1] = T(0, 0.2);
  const grad = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
  grad.addColorStop(0, shade(opts.color, 0.18));
  grad.addColorStop(0.55, opts.color);
  grad.addColorStop(1, shade(opts.color, -0.35));
  ctx.fillStyle = grad;
  ctx.fill(path);
  ctx.shadowColor = 'transparent';

  // sợi tóc
  ctx.clip(path);
  const rand = rng(opts.style.length * 977 + 13);
  const [fu, fv, mode] = S.flow;
  const n = mode === 3 ? 900 : 420;
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const u = rand() * 1.3 - 0.65, v = rand() * 1.0 - 0.8;
    const k = rand();
    ctx.strokeStyle = k < 0.5 ? shade(opts.color, -0.4 * rand()) : shade(opts.color, 0.25 * rand());
    ctx.globalAlpha = 0.25 + rand() * 0.35;
    ctx.lineWidth = W * (mode === 3 ? 0.0025 : 0.0035 + rand() * 0.003);
    ctx.beginPath();
    let du, dv;
    if (mode === 3) { du = (rand() - 0.5) * 0.02; dv = 0.02; }
    else if (mode === 2) { du = (fu - u) * 0.25; dv = -0.25; } // dựng ngược lên
    else if (mode === 1) { du = (u - fu) * 0.6 + 0.05; dv = (v - fv) * 0.4 + 0.12; } // chải từ đường ngôi ra
    else { du = (u - fu) * 0.35; dv = 0.28; } // rủ xuống trán
    const len = mode === 3 ? 1 : 0.5 + rand() * 0.6;
    const [ax, ay] = T(u, v), [bx, by] = T(u + du * len * 0.5 + (rand() - 0.5) * 0.04, v + dv * len * 0.5), [cx, cy] = T(u + du * len, v + dv * len);
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(bx, by, cx, cy);
    ctx.stroke();
  }
  if (S.part) {
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = shade(opts.color, -0.6);
    ctx.lineWidth = W * 0.008;
    ctx.beginPath();
    ctx.moveTo(...T(S.part[0][0], S.part[0][1]));
    ctx.lineTo(...T(S.part[1][0], S.part[1][1]));
    ctx.stroke();
  }
  ctx.restore();
}
