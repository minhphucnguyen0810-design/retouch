import {
  clamp, smoothstep, blurPlane, blurRGB, copyImage, polyMask, maxInto,
  hexToRgb, rgbToHsl, hslToRgb, inpaint, healCircle, findBlemishes,
} from './imgops.js';
import { loadModels, detectAll } from './detect.js';
import { HAIRSTYLES, drawHairstyle } from './hairstyles.js';

// ---------------- Điểm mốc khuôn mặt (MediaPipe) ----------------
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const EYE_L = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7];
const EYE_R = [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249];
const BROW_L = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
const BROW_R = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276];
const LIPS_OUT = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
const LIPS_IN = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];

// ---------------- Tham số ----------------
const DEFAULTS = {
  smooth: 0, whiten: 0, healR: 12, sens: 50,
  faceStyle: 'natural', faceSlim: 0, cheekbone: 0, chin: 0, faceSmall: 0, jowl: 0,
  noseLift: 0, noseWidth: 0, noseTip: 0,
  eyeSize: 0, eyeColor: '#3a6ea5', eyeAmt: 0,
  lipColor: '#b8475d', lipAmt: 0, lipFull: 0, mouthWidth: 0, teeth: 0,
  hairColor: '#5a3825', hairAmt: 0, hairLight: 0,
  hairStyle: 'none', hsColor: '#1b1714', hsScale: 100, hsX: 0, hsY: 0,
  waist: 0, bodyW: 0, torsoLen: 0, legLen: 0, legStart: 0, legSlim: 0,
  shoulderW: 0, shoulderLevel: 0, arms: 0, chest: 0, neckLen: 0, neckW: 0,
  eraseR: 30, liqR: 80, liqS: 50,
};
const UI_ONLY = new Set(['healR', 'sens', 'eraseR', 'liqR', 'liqS']);
const ADJ_KEYS = new Set(['smooth', 'whiten', 'eyeColor', 'eyeAmt', 'lipColor', 'lipAmt', 'teeth', 'hairColor', 'hairAmt', 'hairLight']);
const OVERLAY_KEYS = new Set(['hairStyle', 'hsColor', 'hsScale', 'hsX', 'hsY']);
let P = { ...DEFAULTS };

const HAIR_COLORS = [['#1b1714', 'Đen'], ['#3b2a20', 'Nâu đen'], ['#5a3825', 'Nâu hạt dẻ'], ['#6b5a4e', 'Nâu khói'], ['#b07a3b', 'Vàng đồng'], ['#d8c7a3', 'Bạch kim'], ['#6e1f2b', 'Đỏ rượu'], ['#3c4a5e', 'Xanh khói'], ['#9a9a9a', 'Xám bạc'], ['#c76b8a', 'Hồng']];
const LIP_COLORS = [['#b8475d', 'Hồng đất'], ['#c2185b', 'Hồng đậm'], ['#d9534f', 'Cam đỏ'], ['#9c2a3a', 'Đỏ rượu'], ['#e08a8a', 'Hồng nhạt'], ['#a0522d', 'Nâu cam']];
const EYE_COLORS = [['#3a6ea5', 'Xanh dương'], ['#4f7f52', 'Xanh lá'], ['#7a5230', 'Nâu'], ['#8a8f98', 'Xám'], ['#a5782f', 'Hổ phách'], ['#6b4c9a', 'Tím']];

// Nhóm công cụ (thanh dưới cùng) và các công cụ trong mỗi nhóm.
// slider: {k,min,max}; subs: nhiều thanh, chọn bằng nút nhỏ; options: chọn một kiểu; colors: bảng màu;
// brush: công cụ chạm/tô trên ảnh; action: bấm là chạy; buttons: nút phụ.
const S01 = (k, label) => ({ k, min: 0, max: 100, label });
const S50 = (k, label) => ({ k, min: -50, max: 50, label });
const CATS = [
  { id: 'skin', name: 'Làm đẹp', icon: 'sparkle', tools: [
    { id: 'autoSkin', label: 'Tự động', icon: 'magic', action: 'autoSkin', done: 'Đã làm mịn, trắng da và xóa mụn tự động. Chỉnh thêm bằng các công cụ bên cạnh.' },
    { id: 'smooth', label: 'Làm mịn', icon: 'drop', slider: S01('smooth') },
    { id: 'whiten', label: 'Trắng da', icon: 'sun', slider: S01('whiten') },
    { id: 'heal', label: 'Xóa mụn', icon: 'spot', brush: 'heal', slider: { k: 'healR', min: 3, max: 60, label: 'Cỡ' }, tip: 'Chạm vào chỗ mụn, nốt ruồi để xóa.' },
    { id: 'autoBlem', label: 'Mụn tự động', icon: 'scan', slider: S01('sens', 'Độ nhạy'), buttons: [{ label: 'Xóa mụn', fn: 'autoBlemish', primary: true }] },
  ] },
  { id: 'face', name: 'Khuôn mặt', icon: 'face', needs: 'face', tools: [
    { id: 'autoFace', label: 'Tự động', icon: 'magic', action: 'autoFace', done: 'Đã thon mặt, nâng mũi, xóa nọng tự động. Chỉnh thêm bằng các công cụ bên cạnh.' },
    { id: 'slim', label: 'Thon mặt', icon: 'vline', options: { k: 'faceStyle', list: [['natural', 'Tự nhiên'], ['vline', 'V-line'], ['angular', 'Góc cạnh']] }, slider: S01('faceSlim') },
    { id: 'cheek', label: 'Gò má', icon: 'cheek', slider: S01('cheekbone') },
    { id: 'chin', label: 'Cằm', icon: 'chin', slider: S50('chin') },
    { id: 'small', label: 'Mặt nhỏ', icon: 'shrink', slider: S01('faceSmall') },
    { id: 'jowl', label: 'Xóa nọng', icon: 'jowl', slider: S01('jowl') },
    { id: 'noseLift', label: 'Nâng mũi', icon: 'nose', slider: S01('noseLift') },
    { id: 'noseW', label: 'Cánh mũi', icon: 'noseW', slider: S50('noseWidth') },
    { id: 'noseTip', label: 'Đầu mũi', icon: 'noseUp', slider: S50('noseTip') },
  ] },
  { id: 'eyes', name: 'Mắt · Môi', icon: 'eye', needs: 'face', tools: [
    { id: 'eyeSize', label: 'Mắt to', icon: 'eyeBig', slider: S50('eyeSize') },
    { id: 'eyeColor', label: 'Màu mắt', icon: 'palette', colors: { k: 'eyeColor', list: EYE_COLORS }, slider: S01('eyeAmt', 'Độ đậm') },
    { id: 'lipColor', label: 'Son môi', icon: 'lips', colors: { k: 'lipColor', list: LIP_COLORS }, slider: S01('lipAmt', 'Độ đậm') },
    { id: 'lipFull', label: 'Môi dày', icon: 'lipsFull', slider: S50('lipFull') },
    { id: 'mouth', label: 'Miệng', icon: 'mouth', slider: S50('mouthWidth') },
    { id: 'teeth', label: 'Trắng răng', icon: 'tooth', slider: S01('teeth') },
    { id: 'teethFix', label: 'Đều răng', icon: 'toothFix', brush: 'liquify', liq: 'push', preset: { liqR: 18, liqS: 35 }, subs: [{ k: 'liqR', min: 6, max: 60, label: 'Cỡ' }, { k: 'liqS', min: 5, max: 100, label: 'Lực' }], tip: 'Phóng to vào miệng, đẩy nhẹ từng chiếc răng.' },
  ] },
  { id: 'hair', name: 'Tóc', icon: 'hair', tools: [
    { id: 'hairColor', label: 'Màu tóc', icon: 'palette', needs: 'hair', colors: { k: 'hairColor', list: HAIR_COLORS, custom: true }, slider: S01('hairAmt', 'Độ đậm') },
    { id: 'hairLight', label: 'Độ sáng', icon: 'bright', needs: 'hair', slider: S50('hairLight') },
    { id: 'hairStyle', label: 'Kiểu tóc', icon: 'style', needs: 'face', options: { k: 'hairStyle', list: HAIRSTYLES.map((h) => [h.id, h.name]) }, colors: { k: 'hsColor', list: HAIR_COLORS.slice(0, 7) },
      subs: [{ k: 'hsScale', min: 70, max: 140, label: 'Cỡ' }, { k: 'hsX', min: -30, max: 30, label: 'Ngang' }, { k: 'hsY', min: -30, max: 30, label: 'Dọc' }] },
  ] },
  { id: 'body', name: 'Body', icon: 'body', needs: 'pose', tools: [
    { id: 'autoBody', label: 'Tự động', icon: 'magic', action: 'autoBody', done: 'Đã bóp eo, kéo chân, cân vai tự động. Chỉnh thêm bằng các công cụ bên cạnh.' },
    { id: 'waist', label: 'Bóp eo', icon: 'waist', slider: S01('waist') },
    { id: 'bodyW', label: 'Thân người', icon: 'torsoW', slider: S50('bodyW') },
    { id: 'torso', label: 'Thân dài', icon: 'torso', slider: S01('torsoLen') },
    { id: 'legs', label: 'Chân dài', icon: 'legs', subs: [S01('legLen', 'Độ dài'), { k: 'legStart', min: 0, max: 100, label: 'Điểm bắt đầu', fmt: (v) => (v === 0 ? 'Tự động' : v + '%') }] },
    { id: 'legSlim', label: 'Thon chân', icon: 'legSlim', slider: S01('legSlim') },
    { id: 'shoulder', label: 'Vai', icon: 'shoulder', subs: [S50('shoulderW', 'Rộng'), S01('shoulderLevel', 'Cân bằng')] },
    { id: 'arms', label: 'Cơ tay', icon: 'arm', slider: S50('arms') },
    { id: 'chest', label: 'Ngực', icon: 'chest', slider: S50('chest') },
    { id: 'neck', label: 'Cổ', icon: 'neck', subs: [S01('neckLen', 'Dài'), S01('neckW', 'Gọn')] },
  ] },
  { id: 'erase', name: 'Xóa vật', icon: 'eraser', tools: [
    { id: 'erase', label: 'Tô để xóa', icon: 'brush', brush: 'erase', slider: { k: 'eraseR', min: 5, max: 120, label: 'Cỡ' },
      buttons: [{ label: 'Bỏ vùng tô', fn: 'clearErase' }, { label: 'Xóa', fn: 'applyErase', primary: true }], tip: 'Tô lên vật cần xóa rồi bấm Xóa.' },
  ] },
  { id: 'hand', name: 'Chỉnh tay', icon: 'hand', tools: [
    { id: 'push', label: 'Đẩy', icon: 'push', brush: 'liquify', liq: 'push', subs: [{ k: 'liqR', min: 10, max: 250, label: 'Cỡ' }, { k: 'liqS', min: 5, max: 100, label: 'Lực' }], tip: 'Kéo từ ngoài vào trong để thu gọn eo, mặt, chân…' },
    { id: 'bloat', label: 'Phình to', icon: 'bloat', brush: 'liquify', liq: 'bloat', subs: [{ k: 'liqR', min: 10, max: 250, label: 'Cỡ' }, { k: 'liqS', min: 5, max: 100, label: 'Lực' }], tip: 'Giữ ngón tay trên chỗ muốn phóng to.' },
    { id: 'pucker', label: 'Thu nhỏ', icon: 'pucker', brush: 'liquify', liq: 'pucker', subs: [{ k: 'liqR', min: 10, max: 250, label: 'Cỡ' }, { k: 'liqS', min: 5, max: 100, label: 'Lực' }], tip: 'Giữ ngón tay trên chỗ muốn thu nhỏ.' },
    { id: 'restore', label: 'Khôi phục', icon: 'restore', brush: 'liquify', liq: 'restore', subs: [{ k: 'liqR', min: 10, max: 250, label: 'Cỡ' }, { k: 'liqS', min: 5, max: 100, label: 'Lực' }], buttons: [{ label: 'Bỏ hết phần chỉnh tay', fn: 'resetLiquify' }], tip: 'Tô lên chỗ muốn trả về như cũ.' },
  ] },
];

// ---------------- Trạng thái ----------------
const S = {
  W: 0, H: 0, maxSide: 0,
  src: null, work: null, blur: null, adj: null, warped: null, out: null,
  masks: null, faces: [], pose: null, faceW: 0,
  FX: null, FY: null, MX: null, MY: null, fieldEmpty: true,
  bands: null, rowSrc: null, outH: 0,
  objMask: null,
  dirtyAdj: true, dirtyField: true,
  undo: [], redo: [],
  tool: 'none', liqMode: 'push',
  view: { s: 1, tx: 0, ty: 0 },
  compare: false, detecting: false,
};

const $ = (s) => document.querySelector(s);
const cv = $('#cv');
const ctx = cv.getContext('2d');
const stage = $('#stage');
const viewport = $('#viewport');

// ---------------- Tải ảnh ----------------
const isTouch = matchMedia('(pointer: coarse)').matches;
const MAX_SIDE = isTouch ? 1400 : 1800;

async function openFile(file) {
  if (!file || !file.type.startsWith('image/')) { toast('File này không phải ảnh.'); return; }
  const urlObj = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = 'async';
  img.src = urlObj;
  try { await img.decode(); } catch { toast('Không đọc được ảnh này. Hãy thử ảnh JPG hoặc PNG.'); return; }
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.round(img.naturalWidth * k), H = Math.round(img.naturalHeight * k);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0, W, H);
  URL.revokeObjectURL(urlObj);

  Object.assign(S, {
    W, H, maxSide: Math.max(W, H), src: cx.getImageData(0, 0, W, H), blur: null,
    masks: null, faces: [], pose: null, faceW: Math.max(W, H) * 0.25,
    MX: null, MY: null, objMask: null, undo: [], redo: [], dirtyAdj: true, dirtyField: true,
  });
  S.work = copyImage(S.src);
  S.adj = copyImage(S.src);
  P = { ...DEFAULTS };
  S.closed = null;
  setSelected(false);
  buildSkinColorOnly();
  document.body.classList.add('has-image');
  syncUI();
  requestRender(true);
  runDetection(c);
}

async function runDetection(canvas) {
  S.detecting = true;
  setStatus('Đang nhận diện khuôn mặt và dáng người…', 'busy');
  try {
    const r = await detectAll(canvas);
    S.faces = r.faces;
    S.pose = r.pose && poseOk(r.pose) ? r.pose : null;
    S.person = r.person ? blurPlane(r.person, S.W, S.H, Math.max(2, Math.round(S.maxSide / 400)), 2) : null;
    buildMasks(r.hair);
    const parts = [];
    parts.push(S.faces.length ? `${S.faces.length} khuôn mặt` : 'không thấy khuôn mặt');
    parts.push(S.pose ? 'có dáng người' : 'không thấy dáng người');
    parts.push(r.hair ? 'có vùng tóc' : 'không thấy tóc');
    setStatus('Đã nhận diện: ' + parts.join(', ') + '.', S.faces.length ? 'ok' : 'warn');
  } catch (e) {
    console.error(e);
    setStatus('Không tải được bộ nhận diện. Các thanh chỉnh tự động sẽ không có tác dụng, công cụ tay vẫn dùng được.', 'warn');
  }
  S.detecting = false;
  S.dirtyAdj = S.dirtyField = true;
  syncUI();
  requestRender(true);
}
function poseOk(p) {
  return [11, 12, 23, 24].every((i) => p[i] && p[i].v > 0.5);
}

// ---------------- Mặt nạ ----------------
function skinColorMask() {
  const { W, H } = S, d = S.src.data, m = new Float32Array(W * H);
  for (let i = 0, j = 0; i < m.length; i++, j += 4) {
    const r = d[j], g = d[j + 1], b = d[j + 2];
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    m[i] = smoothstep(72, 82, cb) * (1 - smoothstep(122, 132, cb)) * smoothstep(128, 138, cr) * (1 - smoothstep(168, 178, cr)) * smoothstep(35, 60, y);
  }
  return blurPlane(m, W, H, 2, 2);
}
// Trước khi nhận diện xong: chưa chỉnh da chỗ nào, tránh làm trắng cả ảnh
function buildSkinColorOnly() {
  S.person = null;
  S.masks = { skin: new Float32Array(S.W * S.H), face: null, lips: null, teeth: null, iris: null, hair: null };
}
const pt = (f, i) => [f[i].x, f[i].y];
function scalePoly(pts, k) {
  let cx = 0, cy = 0;
  pts.forEach((p) => { cx += p[0]; cy += p[1]; });
  cx /= pts.length; cy /= pts.length;
  return pts.map((p) => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]);
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function buildMasks(hairRaw) {
  const { W, H } = S;
  const colorSkin = skinColorMask();
  let hair = null;
  if (hairRaw) hair = blurPlane(hairRaw, W, H, Math.max(2, Math.round(S.maxSide / 500)), 2);
  if (!S.faces.length) {
    // không thấy mặt: chỉ nhận màu da nằm trên người (bỏ nền, tường, đồ gỗ…)
    for (let i = 0; i < colorSkin.length; i++) {
      if (hair) colorSkin[i] *= 1 - hair[i];
      colorSkin[i] *= S.person ? S.person[i] : 0;
    }
    S.masks = { skin: colorSkin, face: null, lips: null, teeth: null, iris: null, hair };
    return;
  }
  const faceAdd = [], faceSub = [], subC = [], lipsAdd = [], lipsSub = [], ovals = [];
  const irisC = [], eyes = [];
  let fw = 0;
  for (const f of S.faces) {
    const w = dist(f[234], f[454]);
    fw = Math.max(fw, w);
    const oval = OVAL.map((i) => pt(f, i));
    faceAdd.push(oval);
    ovals.push(scalePoly(oval, 1.12));
    faceSub.push(scalePoly(EYE_L.map((i) => pt(f, i)), 1.7), scalePoly(EYE_R.map((i) => pt(f, i)), 1.7));
    faceSub.push(scalePoly(BROW_L.map((i) => pt(f, i)), 1.35), scalePoly(BROW_R.map((i) => pt(f, i)), 1.35));
    faceSub.push(scalePoly(LIPS_OUT.map((i) => pt(f, i)), 1.12));
    subC.push([f[79].x, f[79].y, w * 0.04], [f[309].x, f[309].y, w * 0.04], [f[2].x, f[2].y, w * 0.03]);
    lipsAdd.push(LIPS_OUT.map((i) => pt(f, i)));
    lipsSub.push(LIPS_IN.map((i) => pt(f, i)));
    if (f.length >= 478) {
      for (const [c, ring, eye] of [[468, [469, 470, 471, 472], EYE_L], [473, [474, 475, 476, 477], EYE_R]]) {
        const r = ring.reduce((s, i) => s + dist(f[c], f[i]), 0) / 4;
        irisC.push([f[c].x, f[c].y, r * 1.05]);
        eyes.push(eye.map((i) => pt(f, i)));
      }
    }
  }
  S.faceW = fw;
  const face = blurPlane(polyMask(W, H, { add: faceAdd, sub: faceSub, subCircles: subC }), W, H, Math.max(2, fw / 40), 2);
  const ovalM = blurPlane(polyMask(W, H, { add: ovals }), W, H, Math.max(2, fw / 30), 1);
  const lips = blurPlane(polyMask(W, H, { add: lipsAdd, sub: lipsSub }), W, H, Math.max(1, fw / 160), 2);
  const teeth = blurPlane(polyMask(W, H, { add: lipsSub }), W, H, Math.max(1, fw / 220), 1);
  let iris = null;
  if (irisC.length) {
    const a = polyMask(W, H, { addCircles: irisC });
    const b = polyMask(W, H, { add: eyes });
    iris = new Float32Array(W * H);
    for (let i = 0; i < iris.length; i++) iris[i] = a[i] * b[i];
    iris = blurPlane(iris, W, H, 1, 1);
  }
  // Lấy màu da thật từ vùng mặt, rồi chỉ nhận những chỗ trên người có màu gần giống (cổ, tay, chân…)
  const d = S.src.data, n = W * H;
  let sCb = 0, sCr = 0, sCb2 = 0, sCr2 = 0, cnt = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    if (face[i] < 0.85 || (hair && hair[i] > 0.3)) continue;
    const r = d[j], g = d[j + 1], b = d[j + 2];
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    sCb += cb; sCr += cr; sCb2 += cb * cb; sCr2 += cr * cr; cnt++;
  }
  const mCb = cnt ? sCb / cnt : 105, mCr = cnt ? sCr / cnt : 150;
  const dCb = (cnt ? Math.sqrt(Math.max(0, sCb2 / cnt - mCb * mCb)) : 6) * 2.5 + 4;
  const dCr = (cnt ? Math.sqrt(Math.max(0, sCr2 / cnt - mCr * mCr)) : 6) * 2.5 + 4;
  const person = S.person;
  const skin = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = d[j], g = d[j + 1], b = d[j + 2];
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    const dd = Math.hypot((cb - mCb) / dCb, (cr - mCr) / dCr);
    const notHair = hair ? 1 - hair[i] : 1;
    const inPerson = person ? person[i] : 1;
    const body = colorSkin[i] * (1 - ovalM[i]) * (1 - smoothstep(0.7, 1.2, dd)) * notHair * inPerson;
    const fc = face[i] * (1 - smoothstep(1.1, 1.9, dd)) * notHair * (person ? Math.min(1, inPerson * 1.5) : 1);
    skin[i] = Math.max(body, fc);
  }
  S.masks = { skin, face, lips, teeth, iris, hair };
}

// ---------------- Lớp chỉnh màu / da ----------------
function computeAdj() {
  const { W, H, masks } = S, n = W * H;
  const src = S.work.data, out = S.adj.data;
  const sm = (P.smooth / 100) * 0.92, wh = P.whiten / 100;
  if (sm > 0 && !S.blur) S.blur = blurRGB(S.work, Math.max(2, Math.round(S.faceW / 50)));
  const skin = masks && masks.skin;
  const tAmt = P.teeth / 100, teeth = masks && masks.teeth;
  const lAmt = P.lipAmt / 100, lips = masks && masks.lips;
  const eAmt = P.eyeAmt / 100, iris = masks && masks.iris;
  const hAmt = P.hairAmt / 100, hair = masks && masks.hair;
  const lipH = rgbToHsl(...hexToRgb(P.lipColor)), eyeH = rgbToHsl(...hexToRgb(P.eyeColor)), hairH = rgbToHsl(...hexToRgb(P.hairColor));
  const hLight = P.hairLight / 100;
  const tmp = [0, 0, 0];
  const BR = S.blur;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    let r = src[j], g = src[j + 1], b = src[j + 2];
    const ms = skin ? skin[i] : 0;
    if (ms > 0.01) {
      if (sm > 0) {
        const br = BR[0][i], bg = BR[1][i], bb = BR[2][i];
        const diff = Math.abs((r + g + b) - (br + bg + bb)) / 765;
        const k = sm * ms * (1 - smoothstep(0.05, 0.17, diff));
        r += (br - r) * k; g += (bg - g) * k; b += (bb - b) * k;
      }
      if (wh > 0) {
        const k = wh * ms;
        r += (255 - r) * k * 0.3; g += (255 - g) * k * 0.3; b += (255 - b) * k * 0.32;
        const l = (r + g + b) / 3;
        r += (l - r) * k * 0.18; g += (l - g) * k * 0.12; b += (l - b) * k * 0.1;
      }
    }
    if (tAmt > 0 && teeth && teeth[i] > 0.01) {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const L = (mx + mn) / 510, sat = mx ? (mx - mn) / mx : 0;
      const k = tAmt * teeth[i] * smoothstep(0.28, 0.5, L) * (1 - smoothstep(0.35, 0.65, sat));
      if (k > 0) {
        const l = (r + g + b) / 3;
        r += (l - r) * k * 0.75; g += (l - g) * k * 0.75; b += (l - b) * k * 0.9 + (mx - b) * k * 0.2;
        r += (255 - r) * k * 0.22; g += (255 - g) * k * 0.22; b += (255 - b) * k * 0.25;
      }
    }
    if (lAmt > 0 && lips && lips[i] > 0.01) {
      const L = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      hslToRgb(lipH[0], Math.min(1, lipH[1] * 0.9 + 0.1), clamp(L * 0.6 + lipH[2] * 0.45, 0, 0.95), tmp);
      const k = lAmt * lips[i] * 0.85;
      r += (tmp[0] - r) * k; g += (tmp[1] - g) * k; b += (tmp[2] - b) * k;
    }
    if (eAmt > 0 && iris && iris[i] > 0.01) {
      const L = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      hslToRgb(eyeH[0], eyeH[1], clamp(L * 0.85 + eyeH[2] * 0.25, 0, 0.95), tmp);
      const k = eAmt * iris[i] * 0.8 * (1 - smoothstep(0.75, 0.92, L));
      r += (tmp[0] - r) * k; g += (tmp[1] - g) * k; b += (tmp[2] - b) * k;
    }
    if (hAmt > 0 && hair && hair[i] > 0.01) {
      const L = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const lift = hairH[2] - 0.15;
      hslToRgb(hairH[0], hairH[1], clamp(L * 0.9 + lift * 0.55 + hLight * 0.4, 0.02, 0.97), tmp);
      const k = hAmt * hair[i] * 0.9;
      r += (tmp[0] - r) * k; g += (tmp[1] - g) * k; b += (tmp[2] - b) * k;
    }
    out[j] = r; out[j + 1] = g; out[j + 2] = b; out[j + 3] = 255;
  }
}

// ---------------- Trường biến dạng ----------------
function addMove(c, r, vx, vy) {
  if (r < 1 || (!vx && !vy)) return;
  const { W, H, FX, FY } = S;
  const x0 = Math.max(0, Math.floor(c.x - r)), x1 = Math.min(W - 1, Math.ceil(c.x + r));
  const y0 = Math.max(0, Math.floor(c.y - r)), y1 = Math.min(H - 1, Math.ceil(c.y + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d2 = ((x - c.x) ** 2 + (y - c.y) ** 2) / r2;
    if (d2 >= 1) continue;
    const f = (1 - d2) ** 2, i = y * W + x;
    FX[i] -= vx * f; FY[i] -= vy * f;
  }
  S.fieldEmpty = false;
}
// s > 0 thu nhỏ, s < 0 phóng to. along: hướng dọc (đơn vị). rx: bán kính ngang, ry: bán kính dọc.
function addScale(c, rx, ry, sx, sy, along = { x: 0, y: 1 }) {
  if ((!sx && !sy) || rx < 1 || ry < 1) return;
  sx = clamp(sx, -0.45, 0.45); sy = clamp(sy, -0.45, 0.45);
  const { W, H, FX, FY } = S;
  const ay = along, ax = { x: -along.y, y: along.x };
  const R = Math.max(rx, ry);
  const x0 = Math.max(0, Math.floor(c.x - R)), x1 = Math.min(W - 1, Math.ceil(c.x + R));
  const y0 = Math.max(0, Math.floor(c.y - R)), y1 = Math.min(H - 1, Math.ceil(c.y + R));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const dx = x - c.x, dy = y - c.y;
    const u = dx * ax.x + dy * ax.y, v = dx * ay.x + dy * ay.y;
    const t = (u / rx) ** 2 + (v / ry) ** 2;
    if (t >= 1) continue;
    const f = (1 - t) ** 2, i = y * W + x;
    const du = u * sx * f, dv = v * sy * f;
    FX[i] += du * ax.x + dv * ay.x;
    FY[i] += du * ax.y + dv * ay.y;
  }
  S.fieldEmpty = false;
}
const lerpP = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const unit = (a, b) => { const d = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / d, y: (b.y - a.y) / d }; };

function faceOps(f) {
  const W = dist(f[234], f[454]), Hf = dist(f[10], f[152]);
  const down = unit(f[10], f[152]);
  const inward = (p) => {
    const t = (p.x - f[10].x) * down.x + (p.y - f[10].y) * down.y;
    const q = { x: f[10].x + down.x * t, y: f[10].y + down.y * t };
    return unit(p, q);
  };
  const pull = (list, amt, r) => {
    for (const [i, w] of list) {
      const d = inward(f[i]);
      addMove(f[i], r, d.x * amt * w, d.y * amt * w);
    }
  };
  const a = P.faceSlim / 100;
  if (a > 0) {
    if (P.faceStyle === 'natural') {
      pull([[58, 0.8], [172, 1], [136, 0.9], [150, 0.6], [132, 0.5], [288, 0.8], [397, 1], [365, 0.9], [379, 0.6], [361, 0.5]], a * W * 0.055, W * 0.22);
    } else if (P.faceStyle === 'vline') {
      pull([[172, 1], [136, 1], [150, 0.8], [149, 0.55], [176, 0.3], [58, 0.5], [397, 1], [365, 1], [379, 0.8], [378, 0.55], [400, 0.3], [288, 0.5]], a * W * 0.08, W * 0.2);
      addMove(f[152], W * 0.16, down.x * a * Hf * 0.025, down.y * a * Hf * 0.025);
      addScale(f[152], W * 0.14, W * 0.1, a * 0.25, 0, down);
    } else {
      pull([[132, 1], [93, 0.55], [58, 0.7], [361, 1], [323, 0.55], [288, 0.7]], a * W * 0.07, W * 0.15);
      pull([[172, 0.35], [397, 0.35]], a * W * 0.03, W * 0.12);
    }
  }
  if (P.cheekbone) pull([[234, 1], [454, 1]], (P.cheekbone / 100) * W * 0.05, W * 0.18);
  if (P.chin) addMove(f[152], W * 0.22, down.x * (P.chin / 50) * Hf * 0.05, down.y * (P.chin / 50) * Hf * 0.05);
  if (P.faceSmall) addScale(f[1], W * 0.75, Hf * 0.85, (P.faceSmall / 100) * 0.12, (P.faceSmall / 100) * 0.1, down);
  if (P.jowl) {
    const j = P.jowl / 100;
    const c = { x: f[152].x + down.x * Hf * 0.12, y: f[152].y + down.y * Hf * 0.12 };
    addMove(c, W * 0.26, -down.x * j * Hf * 0.06, -down.y * j * Hf * 0.06);
    for (const i of [148, 377]) {
      const c2 = { x: f[i].x + down.x * Hf * 0.08, y: f[i].y + down.y * Hf * 0.08 };
      addMove(c2, W * 0.16, -down.x * j * Hf * 0.035, -down.y * j * Hf * 0.035);
    }
  }
  const nw = dist(f[98], f[327]) || W * 0.25;
  const nc = lerpP(f[98], f[327], 0.5);
  const nl = P.noseLift / 100;
  if (nl > 0) {
    addScale(nc, nw * 0.95, nw * 0.6, nl * 0.3, 0, down);
    addMove(f[4], nw * 0.65, -down.x * nl * nw * 0.1, -down.y * nl * nw * 0.1);
    addScale(f[6], nw * 0.5, Hf * 0.2, nl * 0.14, 0, down);
  }
  if (P.noseWidth) addScale(nc, nw * 0.95, nw * 0.6, (P.noseWidth / 50) * 0.32, 0, down);
  if (P.noseTip) addMove(f[4], nw * 0.65, -down.x * (P.noseTip / 50) * nw * 0.18, -down.y * (P.noseTip / 50) * nw * 0.18);
  if (P.eyeSize && f.length >= 478) {
    const ew = dist(f[33], f[133]);
    for (const c of [468, 473]) addScale(f[c], ew * 0.8, ew * 0.65, -(P.eyeSize / 50) * 0.22, -(P.eyeSize / 50) * 0.22, down);
  }
  const mw = dist(f[61], f[291]) || W * 0.4;
  const mc = lerpP(f[13], f[14], 0.5);
  if (P.lipFull) addScale(mc, mw * 0.65, mw * 0.45, 0, -(P.lipFull / 50) * 0.3, down);
  if (P.mouthWidth) addScale(mc, mw * 0.85, mw * 0.4, -(P.mouthWidth / 50) * 0.22, 0, down);
}

function bodyOps(p) {
  const sh = lerpP(p[11], p[12], 0.5), hp = lerpP(p[23], p[24], 0.5);
  const shW = dist(p[11], p[12]), torso = dist(sh, hp);
  const down = unit(sh, hp);
  if (P.waist) addScale(lerpP(sh, hp, 0.72), shW * 0.85, torso * 0.32, (P.waist / 100) * 0.24, 0, down);
  if (P.bodyW) addScale(lerpP(sh, hp, 0.5), shW * 1.05, torso * 0.8, -(P.bodyW / 50) * 0.18, 0, down);
  if (P.chest) addScale(lerpP(sh, hp, 0.25), shW * 0.55, torso * 0.24, -(P.chest / 50) * 0.14, -(P.chest / 50) * 0.1, down);
  if (P.shoulderW) {
    const d = unit(p[12], p[11]);
    const a = (P.shoulderW / 50) * shW * 0.08;
    addMove(p[11], shW * 0.35, d.x * a, d.y * a);
    addMove(p[12], shW * 0.35, -d.x * a, -d.y * a);
  }
  if (P.shoulderLevel) {
    const k = P.shoulderLevel / 100, avg = (p[11].y + p[12].y) / 2;
    for (const i of [11, 12]) addMove(p[i], shW * 0.45, 0, (avg - p[i].y) * k);
  }
  if (P.arms) {
    for (const [a, b] of [[11, 13], [12, 14]]) {
      if (p[b].v < 0.5) continue;
      const len = dist(p[a], p[b]);
      addScale(lerpP(p[a], p[b], 0.45), len * 0.32, len * 0.55, -(P.arms / 50) * 0.25, 0, unit(p[a], p[b]));
    }
  }
  if (P.legSlim) {
    for (const [h, k, an] of [[23, 25, 27], [24, 26, 28]]) {
      if (p[k].v < 0.5) continue;
      const t = dist(p[h], p[k]);
      addScale(lerpP(p[h], p[k], 0.5), t * 0.32, t * 0.6, (P.legSlim / 100) * 0.25, 0, unit(p[h], p[k]));
      if (p[an].v > 0.5) {
        const c = dist(p[k], p[an]);
        addScale(lerpP(p[k], p[an], 0.4), c * 0.26, c * 0.55, (P.legSlim / 100) * 0.2, 0, unit(p[k], p[an]));
      }
    }
  }
  if (P.neckW) {
    const chin = S.faces[0] ? S.faces[0][152] : { x: sh.x, y: sh.y - shW * 0.5 };
    const len = Math.max(10, sh.y - chin.y);
    addScale(lerpP(chin, sh, 0.5), shW * 0.24, len * 0.7, (P.neckW / 100) * 0.3, 0, unit(chin, sh));
  }
}

function computeField() {
  const { W, H } = S, n = W * H;
  if (!S.FX || S.FX.length !== n) { S.FX = new Float32Array(n); S.FY = new Float32Array(n); }
  if (S.MX) { S.FX.set(S.MX); S.FY.set(S.MY); S.fieldEmpty = false; }
  else { S.FX.fill(0); S.FY.fill(0); S.fieldEmpty = true; }
  S.faces.forEach(faceOps);
  if (S.pose) bodyOps(S.pose);
  computeBands();
}

// Kéo dài theo hàng (cổ, thân, chân)
function computeBands() {
  const { H } = S, p = S.pose;
  const bands = [];
  const f0 = S.faces[0];
  if (p) {
    const shY = (p[11].y + p[12].y) / 2, hipY = (p[23].y + p[24].y) / 2;
    const kneeOk = p[25].v > 0.5 && p[26].v > 0.5, ankOk = p[27].v > 0.5 && p[28].v > 0.5;
    const kneeY = kneeOk ? (p[25].y + p[26].y) / 2 : hipY + (H - hipY) * 0.45;
    const legEnd = ankOk ? Math.min(H, (p[27].y + p[28].y) / 2) : H;
    let legA = P.legStart ? (P.legStart / 100) * H : hipY + (kneeY - hipY) * 0.15;
    if (P.neckLen && f0 && shY > f0[152].y + 4) bands.push({ a: f0[152].y, b: shY, f: (P.neckLen / 100) * 0.45 });
    if (P.torsoLen) bands.push({ a: shY, b: Math.min(hipY, legA), f: (P.torsoLen / 100) * 0.14 });
    if (P.legLen && legEnd > legA + 4) bands.push({ a: legA, b: legEnd, f: (P.legLen / 100) * 0.2 });
  } else if (P.legLen && P.legStart) {
    bands.push({ a: (P.legStart / 100) * H, b: H, f: (P.legLen / 100) * 0.2 });
  }
  bands.sort((x, y) => x.a - y.a);
  // ghép thành các đoạn
  const segs = [];
  let cur = 0, oc = 0;
  for (const b of bands) {
    const a = clamp(b.a, cur, H), e = clamp(b.b, a, H);
    if (e - a < 1) continue;
    if (a > cur) { segs.push({ sa: cur, sb: a, oa: oc, ob: oc + (a - cur) }); oc += a - cur; }
    const ol = (e - a) * (1 + b.f);
    segs.push({ sa: a, sb: e, oa: oc, ob: oc + ol });
    oc += ol; cur = e;
  }
  if (cur < H) { segs.push({ sa: cur, sb: H, oa: oc, ob: oc + (H - cur) }); oc += H - cur; }
  S.segs = segs;
  S.outH = Math.round(oc);
  if (S.outH === H && segs.length <= 1) { S.rowSrc = null; return; }
  const rs = new Float32Array(S.outH);
  let si = 0;
  for (let oy = 0; oy < S.outH; oy++) {
    const yc = oy + 0.5;
    while (si < segs.length - 1 && yc >= segs[si].ob) si++;
    const s = segs[si];
    rs[oy] = clamp(s.sa + ((yc - s.oa) * (s.sb - s.sa)) / (s.ob - s.oa) - 0.5, 0, H - 1);
  }
  S.rowSrc = rs;
}
function yFwd(y) {
  if (!S.rowSrc) return y;
  for (const s of S.segs) if (y < s.sb || s === S.segs[S.segs.length - 1]) return s.oa + ((y - s.sa) * (s.ob - s.oa)) / (s.sb - s.sa || 1);
  return y;
}

// ---------------- Vẽ ----------------
let raf = 0, needFit = false;
function requestRender(fit) {
  if (fit) needFit = true;
  if (!raf) raf = requestAnimationFrame(render);
}
function render() {
  raf = 0;
  if (!S.src) return;
  const { W, H } = S;
  if (S.compare) {
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    ctx.putImageData(S.src, 0, 0);
    return;
  }
  if (S.dirtyAdj) { computeAdj(); S.dirtyAdj = false; }
  if (S.dirtyField) { computeField(); S.dirtyField = false; }

  let img = S.adj;
  const showMask = S.objMask && S.tool === 'erase';
  if (!S.fieldEmpty || showMask) {
    if (!S.warped || S.warped.width !== W || S.warped.height !== H) S.warped = new ImageData(W, H);
    const A = S.adj.data, O = S.warped.data, FX = S.FX, FY = S.FY, M = showMask ? S.objMask : null;
    const empty = S.fieldEmpty;
    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0; x < W; x++, i++) {
        let sx = x, sy = y;
        if (!empty) { sx = clamp(x + FX[i], 0, W - 1.001); sy = clamp(y + FY[i], 0, H - 1.001); }
        const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
        const p00 = (y0 * W + x0) * 4, p10 = p00 + 4, p01 = p00 + W * 4, p11 = p01 + 4;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        const o = i * 4;
        let r = A[p00] * w00 + A[p10] * w10 + A[p01] * w01 + A[p11] * w11;
        let g = A[p00 + 1] * w00 + A[p10 + 1] * w10 + A[p01 + 1] * w01 + A[p11 + 1] * w11;
        let b = A[p00 + 2] * w00 + A[p10 + 2] * w10 + A[p01 + 2] * w01 + A[p11 + 2] * w11;
        if (M) {
          const m = M[y0 * W + x0];
          if (m > 0) { r += (240 - r) * m * 0.55; g += (60 - g) * m * 0.55; b += (90 - b) * m * 0.55; }
        }
        O[o] = r; O[o + 1] = g; O[o + 2] = b; O[o + 3] = 255;
      }
    }
    img = S.warped;
  }
  if (S.rowSrc) {
    const oh = S.outH;
    if (!S.out || S.out.width !== W || S.out.height !== oh) S.out = new ImageData(W, oh);
    const A = img.data, O = S.out.data, rs = S.rowSrc, rowB = W * 4;
    for (let oy = 0; oy < oh; oy++) {
      const sy = rs[oy], y0 = sy | 0, y1 = Math.min(H - 1, y0 + 1), fy = sy - y0;
      const a0 = y0 * rowB, a1 = y1 * rowB, o = oy * rowB;
      for (let k = 0; k < rowB; k++) O[o + k] = A[a0 + k] * (1 - fy) + A[a1 + k] * fy;
    }
    img = S.out;
  }
  if (cv.width !== img.width || cv.height !== img.height) { cv.width = img.width; cv.height = img.height; }
  ctx.putImageData(img, 0, 0);
  if (P.hairStyle !== 'none' && S.faces.length) {
    for (const f of S.faces) {
      drawHairstyle(ctx, f, yFwd, { style: P.hairStyle, color: P.hsColor, scale: P.hsScale / 100, dx: P.hsX / 100, dy: P.hsY / 100 });
    }
  }
  if (needFit) { needFit = false; fitView(); }
}

// ---------------- Khung nhìn (phóng to / di chuyển) ----------------
function applyView() {
  const { s, tx, ty } = S.view;
  viewport.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
  cv.style.outlineWidth = 2 / s + 'px';
  cv.style.outlineOffset = 3 / s + 'px';
  $('#zoomVal').textContent = Math.round(s * 100) + '%';
}
function fitView() {
  if (!cv.width) return;
  const r = stage.getBoundingClientRect();
  const s = Math.min((r.width - 24) / cv.width, (r.height - 24) / cv.height);
  S.view = { s, tx: (r.width - cv.width * s) / 2, ty: (r.height - cv.height * s) / 2 };
  applyView();
}
function zoomAt(f, cx, cy) {
  const v = S.view;
  const ns = clamp(v.s * f, 0.05, 12);
  const k = ns / v.s;
  v.tx = cx - (cx - v.tx) * k;
  v.ty = cy - (cy - v.ty) * k;
  v.s = ns;
  applyView();
}
// tọa độ màn hình -> tọa độ ảnh hiển thị
function toCanvas(e) {
  const r = stage.getBoundingClientRect();
  return { x: (e.clientX - r.left - S.view.tx) / S.view.s, y: (e.clientY - r.top - S.view.ty) / S.view.s };
}
// ảnh hiển thị -> lớp biến dạng (trước khi kéo dài hàng)
function outToWarp(p) {
  if (!S.rowSrc) return { x: p.x, y: p.y };
  const oy = clamp(Math.round(p.y), 0, S.outH - 1);
  return { x: p.x, y: S.rowSrc[oy] };
}
// lớp biến dạng -> ảnh gốc
function warpToSrc(p) {
  if (S.fieldEmpty || !S.FX) return p;
  const x = clamp(Math.round(p.x), 0, S.W - 1), y = clamp(Math.round(p.y), 0, S.H - 1), i = y * S.W + x;
  return { x: p.x + S.FX[i], y: p.y + S.FY[i] };
}

// ---------------- Thao tác bằng chuột / ngón tay ----------------
const pointers = new Map();
let gesture = null; // {type:'pan'|'pinch'|'tool', ...}
const cursor = $('#cursor');

function brushRadius() {
  if (S.tool === 'heal') return (P.healR / 1000) * S.maxSide;
  if (S.tool === 'erase') return (P.eraseR / 1000) * S.maxSide;
  if (S.tool === 'liquify') return (P.liqR / 1000) * S.maxSide;
  return 0;
}
function showCursor(e) {
  const r = brushRadius();
  if (!r || !S.src || e.pointerType === 'touch') { cursor.hidden = true; return; }
  const sr = stage.getBoundingClientRect();
  const d = r * 2 * S.view.s;
  cursor.hidden = false;
  cursor.style.width = cursor.style.height = d + 'px';
  cursor.style.transform = `translate(${e.clientX - sr.left - d / 2}px, ${e.clientY - sr.top - d / 2}px)`;
}

stage.addEventListener('pointerdown', (e) => {
  if (!S.src) return;
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    if (gesture && gesture.type === 'tool') endTool(true);
    const [a, b] = [...pointers.values()];
    gesture = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    return;
  }
  if (pointers.size > 2) return;
  const toolActive = S.tool !== 'none' && !(e.button === 1 || e.button === 2);
  if (!toolActive) {
    const p = toCanvas(e);
    setSelected(p.x >= 0 && p.y >= 0 && p.x < cv.width && p.y < cv.height);
    gesture = { type: 'pan', x: e.clientX, y: e.clientY };
    return;
  }
  startTool(e);
});
stage.addEventListener('pointermove', (e) => {
  showCursor(e);
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!gesture) return;
  if (gesture.type === 'pinch' && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const r = stage.getBoundingClientRect();
    S.view.tx += cx - gesture.cx; S.view.ty += cy - gesture.cy;
    zoomAt(d / gesture.d, cx - r.left, cy - r.top);
    gesture.d = d; gesture.cx = cx; gesture.cy = cy;
  } else if (gesture.type === 'pan') {
    S.view.tx += e.clientX - gesture.x; S.view.ty += e.clientY - gesture.y;
    gesture.x = e.clientX; gesture.y = e.clientY;
    applyView();
  } else if (gesture.type === 'tool') moveTool(e);
});
const up = (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (gesture && gesture.type === 'tool') endTool(false, e);
  if (pointers.size === 0) gesture = null;
  else if (gesture && gesture.type === 'pinch') gesture = null;
};
stage.addEventListener('pointerup', up);
stage.addEventListener('pointercancel', (e) => { if (gesture && gesture.type === 'tool') endTool(true); pointers.delete(e.pointerId); gesture = null; });
stage.addEventListener('pointerleave', () => { cursor.hidden = true; });
stage.addEventListener('wheel', (e) => {
  if (!S.src) return;
  e.preventDefault();
  const r = stage.getBoundingClientRect();
  zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });
stage.addEventListener('contextmenu', (e) => e.preventDefault());

function startTool(e) {
  const p = toCanvas(e);
  gesture = { type: 'tool', sx: e.clientX, sy: e.clientY, last: outToWarp(p), moved: false, timer: 0 };
  if (S.tool === 'erase') {
    pushUndo();
    if (!S.objMask) S.objMask = new Float32Array(S.W * S.H);
    else S.objMask = Float32Array.from(S.objMask);
    paintErase(warpToSrc(outToWarp(p)));
  } else if (S.tool === 'liquify') {
    pushUndo();
    const n = S.W * S.H;
    S.MX = S.MX ? Float32Array.from(S.MX) : new Float32Array(n);
    S.MY = S.MY ? Float32Array.from(S.MY) : new Float32Array(n);
    if (S.liqMode !== 'push') {
      liquifyAt(gesture.last, null);
      gesture.timer = setInterval(() => liquifyAt(gesture.last, null), 40);
    }
  }
}
function moveTool(e) {
  const p = outToWarp(toCanvas(e));
  if (Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) > 6) gesture.moved = true;
  if (S.tool === 'erase') {
    const a = gesture.last, steps = Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.y - a.y) / (brushRadius() * 0.35)));
    for (let k = 1; k <= steps; k++) paintErase(warpToSrc(lerpP(a, p, k / steps)));
  } else if (S.tool === 'liquify') {
    liquifyAt(p, S.liqMode === 'push' ? { x: p.x - gesture.last.x, y: p.y - gesture.last.y } : null);
  }
  gesture.last = p;
}
function endTool(cancel, e) {
  if (gesture.timer) clearInterval(gesture.timer);
  if (!cancel && S.tool === 'heal' && !gesture.moved && e) {
    const p = warpToSrc(outToWarp(toCanvas(e)));
    healAt(p.x, p.y, brushRadius());
  }
  gesture = null;
}

function paintErase(c) {
  const r = brushRadius(), { W, H } = S, M = S.objMask;
  const x0 = Math.max(0, Math.floor(c.x - r)), x1 = Math.min(W - 1, Math.ceil(c.x + r));
  const y0 = Math.max(0, Math.floor(c.y - r)), y1 = Math.min(H - 1, Math.ceil(c.y + r));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = Math.hypot(x - c.x, y - c.y) / r;
    if (d < 1) { const i = y * W + x; M[i] = Math.max(M[i], 1 - smoothstep(0.75, 1, d)); }
  }
  requestRender();
}

function liquifyAt(c, delta) {
  const r = brushRadius(), { W, H } = S, MX = S.MX, MY = S.MY;
  const st = P.liqS / 100;
  const x0 = Math.max(0, Math.floor(c.x - r)), x1 = Math.min(W - 1, Math.ceil(c.x + r));
  const y0 = Math.max(0, Math.floor(c.y - r)), y1 = Math.min(H - 1, Math.ceil(c.y + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d2 = ((x - c.x) ** 2 + (y - c.y) ** 2) / r2;
    if (d2 >= 1) continue;
    const f = (1 - d2) ** 2, i = y * W + x;
    if (S.liqMode === 'push' && delta) {
      MX[i] -= delta.x * f * st * 1.2; MY[i] -= delta.y * f * st * 1.2;
    } else if (S.liqMode === 'bloat') {
      MX[i] -= (x - c.x) * f * st * 0.05; MY[i] -= (y - c.y) * f * st * 0.05;
    } else if (S.liqMode === 'pucker') {
      MX[i] += (x - c.x) * f * st * 0.05; MY[i] += (y - c.y) * f * st * 0.05;
    } else if (S.liqMode === 'restore') {
      const k = 1 - f * st * 0.35;
      MX[i] *= k; MY[i] *= k;
    }
  }
  S.dirtyField = true;
  requestRender();
}

function healAt(x, y, r) {
  pushUndo();
  S.work = copyImage(S.work);
  healCircle(S.work, x, y, r, S.masks && S.masks.skin);
  S.blur = null;
  S.dirtyAdj = true;
  requestRender();
}

// ---------------- Lệnh từ nút bấm ----------------
const ACTIONS = {
  autoSkin() {
    pushUndo();
    P.smooth = 55; P.whiten = 25;
    ACTIONS.autoBlemish(true);
    S.dirtyAdj = true; syncUI(); requestRender();
  },
  autoBlemish(noUndo) {
    if (!S.masks) return;
    const spots = findBlemishes(S.work, S.masks.skin, S.faceW, P.sens / 100);
    if (!spots.length) { toast('Không tìm thấy mụn hay chấm đen nào. Thử tăng độ nhạy.'); return; }
    if (noUndo !== true) pushUndo();
    S.work = copyImage(S.work);
    for (const [x, y, r] of spots) healCircle(S.work, x, y, r, S.masks.skin);
    S.blur = null; S.dirtyAdj = true;
    toast(`Đã xóa ${spots.length} chấm mụn, nốt ruồi.`);
    requestRender();
  },
  autoFace() {
    if (!S.faces.length) return toast('Chưa nhận diện được khuôn mặt.');
    pushUndo();
    Object.assign(P, { faceStyle: 'natural', faceSlim: 45, jowl: 35, noseLift: 40, eyeSize: 8, cheekbone: 15 });
    S.dirtyField = true; syncUI(); requestRender();
  },
  autoBody() {
    if (!S.pose) return toast('Chưa nhận diện được dáng người.');
    pushUndo();
    Object.assign(P, { waist: 40, bodyW: -10, legLen: 40, legSlim: 20, shoulderLevel: 70, neckLen: 15 });
    S.dirtyField = true; syncUI(); requestRender();
  },
  teethBrush() {
    P.liqR = 18; P.liqS = 35; S.liqMode = 'push';
    selectTab('liquify'); setTool('liquify');
    toast('Phóng to vào miệng rồi đẩy nhẹ từng chiếc răng.');
  },
  applyErase() {
    if (!S.objMask) return toast('Hãy tô lên vật cần xóa trước.');
    const { W, H } = S, M = S.objMask;
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (M[y * W + x] > 0) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 < x0) return;
    pushUndo();
    S.work = copyImage(S.work);
    // nới rộng mặt nạ một chút để không còn viền
    const grown = blurPlane(M, W, H, Math.max(2, S.maxSide / 400), 1);
    for (let i = 0; i < grown.length; i++) grown[i] = clamp(grown[i] * 2.2, 0, 1);
    const pad = Math.max(4, S.maxSide / 200);
    inpaint(S.work, grown, [x0 - pad, y0 - pad, x1 + pad, y1 + pad], { texture: 0.7 });
    S.objMask = null; S.blur = null; S.dirtyAdj = true;
    requestRender();
  },
  clearErase() { if (S.objMask) { pushUndo(); S.objMask = null; requestRender(); } },
  resetLiquify() { if (S.MX) { pushUndo(); S.MX = S.MY = null; S.dirtyField = true; requestRender(); } },
};

// ---------------- Chọn ảnh, xóa ảnh (Delete/Backspace), lấy lại (Ctrl+Z) ----------------
const KEEP_ON_CLOSE = ['W', 'H', 'maxSide', 'src', 'work', 'blur', 'adj', 'masks', 'faces', 'pose', 'faceW', 'MX', 'MY', 'objMask', 'undo', 'redo'];
function setSelected(on) {
  S.selected = !!on && !!S.src;
  cv.classList.toggle('selected', S.selected);
}
function closeImage() {
  if (!S.src) return;
  const state = {};
  KEEP_ON_CLOSE.forEach((k) => { state[k] = S[k]; });
  S.closed = { state, P: { ...P }, tool: S.tool };
  setTool('none');
  setSelected(false);
  S.src = null;
  cv.width = 0; cv.height = 0;
  document.body.classList.remove('has-image');
  setStatus('Đã xóa ảnh. Bấm Ctrl+Z để lấy lại, hoặc mở ảnh khác.', 'ok');
  syncUI();
}
function reopenImage() {
  const c = S.closed;
  if (!c) return;
  Object.assign(S, c.state);
  P = { ...c.P };
  S.closed = null;
  S.dirtyAdj = S.dirtyField = true;
  document.body.classList.add('has-image');
  setStatus('Đã lấy lại ảnh.', 'ok');
  syncUI();
  requestRender(true);
}

// ---------------- Hoàn tác ----------------
function snap() { return { P: { ...P }, work: S.work, MX: S.MX, MY: S.MY, objMask: S.objMask }; }
function pushUndo() {
  if (!S.src) return;
  S.undo.push(snap());
  if (S.undo.length > 20) S.undo.shift();
  S.redo = [];
  updateUndoButtons();
}
function restore(sn) {
  if (sn.work !== S.work) S.blur = null;
  P = { ...sn.P }; S.work = sn.work; S.MX = sn.MX; S.MY = sn.MY; S.objMask = sn.objMask;
  S.dirtyAdj = S.dirtyField = true;
  syncUI(); requestRender();
}
function undo() { if (!S.undo.length) return; S.redo.push(snap()); restore(S.undo.pop()); updateUndoButtons(); }
function redo() { if (!S.redo.length) return; S.undo.push(snap()); restore(S.redo.pop()); updateUndoButtons(); }
function updateUndoButtons() {
  $('#btnUndo').disabled = !S.undo.length;
  $('#btnRedo').disabled = !S.redo.length;
}

// ---------------- Biểu tượng ----------------
const ICONS = {
  sparkle: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M18.5 14.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  face: '<path d="M6 6c0 8 2.5 13.5 6 15 3.5-1.5 6-7 6-15"/><path d="M6 6c1.5-2 3.5-3 6-3s4.5 1 6 3"/><path d="M9.5 11h.01M14.5 11h.01"/><path d="M10 16c1.2.8 2.8.8 4 0"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  hair: '<path d="M5 15c0-6.5 3-11 7-11s7 4.5 7 11"/><path d="M5 15c2-3.5 4-5 7-5s5 1.5 7 5"/><path d="M9 4.8c.5 2 1.5 3.5 3 5.2M15 4.8c-.5 2-1.5 3.5-3 5.2"/>',
  body: '<circle cx="12" cy="4.5" r="2"/><path d="M8 9l4 1.2L16 9"/><path d="M12 10.2V15"/><path d="M9 21l3-6 3 6"/>',
  eraser: '<path d="M15.5 4l4.5 4.5L10 18.5H5.5v-4.5z"/><path d="M12 7.5l4.5 4.5"/><path d="M4 21h16"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 11V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 11V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.6-2.2L3.3 16.2a1.5 1.5 0 0 1 2.3-1.9L8 16.5"/>',
  magic: '<path d="M4 20L15 9"/><path d="M13 7l4 4"/><path d="M18 3v3M16.5 4.5h3M20 10v2M19 11h2M8 3v2M7 4h2"/>',
  drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/><path d="M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  spot: '<circle cx="12" cy="12" r="8" stroke-dasharray="3 2.5"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/>',
  scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="10" cy="10" r="1.3" fill="currentColor"/><circle cx="14.5" cy="13.5" r="1.3" fill="currentColor"/>',
  vline: '<path d="M6 4c0 7.5 3 13.5 6 16 3-2.5 6-8.5 6-16"/><path d="M3 12l2 0M19 12h2M3.8 10.5L5 12l-1.2 1.5M20.2 10.5L19 12l1.2 1.5"/>',
  cheek: '<path d="M6 4c0 8 2.5 13.5 6 16 3.5-2.5 6-8 6-16"/><path d="M8 11.5c.8.4 1.5.4 2.2 0M14 11.5c.8.4 1.5.4 2.2 0"/>',
  chin: '<path d="M6 3c0 7 2.5 11.5 6 13.5 3.5-2 6-6.5 6-13.5"/><path d="M12 18.5v3M10.3 20l1.7 1.7 1.7-1.7"/>',
  shrink: '<path d="M4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5"/><path d="M9 5.5V9H5.5M15 5.5V9h3.5M9 18.5V15H5.5M15 18.5V15h3.5"/>',
  jowl: '<path d="M6 3c0 7 2.5 10.5 6 12.5 3.5-2 6-5.5 6-12.5"/><path d="M8 18.5c2.3 1.7 5.7 1.7 8 0"/><path d="M12 21v-2"/>',
  nose: '<path d="M12 4v8.5c0 1.2-1 2.2-2.4 2.6"/><path d="M8 17c1.2 1 2.6 1 4 0 1.4 1 2.8 1 4 0"/><path d="M12 12.5c0 1.2 1 2.2 2.4 2.6"/>',
  noseW: '<path d="M12 5v8c0 1.2-1 2.2-2.4 2.6M12 13c0 1.2 1 2.2 2.4 2.6"/><path d="M8.5 18c1.2.8 2.4.8 3.5 0 1.1.8 2.3.8 3.5 0"/><path d="M3 16h2.5M18.5 16H21M4.2 14.8L5.5 16l-1.3 1.2M19.8 14.8L18.5 16l1.3 1.2"/>',
  noseUp: '<path d="M10 6v7.5c0 1.2-1 2.2-2.4 2.6M10 13.5c0 1.2 1 2.2 2.4 2.6"/><path d="M6.5 18.5c1.2.8 2.4.8 3.5 0 1.1.8 2.3.8 3.5 0"/><path d="M18 14V5M15.5 7.5L18 5l2.5 2.5"/>',
  eyeBig: '<path d="M4 12s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5z"/><circle cx="12" cy="12" r="2.5"/><path d="M3 5V3h2M19 3h2v2M21 19v2h-2M5 21H3v-2"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.6-.7 1.6-1.5 0-.5-.3-.9-.3-1.4 0-.8.6-1.4 1.4-1.4H17a4 4 0 0 0 4-4C21 7.6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor"/><circle cx="10.5" cy="7" r="1.2" fill="currentColor"/><circle cx="15" cy="7.5" r="1.2" fill="currentColor"/>',
  lips: '<path d="M3 12c3-4.5 5-5.2 6.5-3.6 1-.8 2-.8 3 0C14 6.8 16 7.5 21 12c-3 4-6 6-9 6s-6-2-9-6z"/><path d="M3 12c3 1 6 1.5 9 1.5s6-.5 9-1.5"/>',
  lipsFull: '<path d="M4 12c2.5-3.5 4.5-4 5.8-2.8.8-.6 1.6-.6 2.4 0C13.5 8 15.5 8.5 20 12c-2.5 3.5-5 5-8 5s-5.5-1.5-8-5z"/><path d="M12 2.5v3M10.5 4L12 2.5 13.5 4M12 21.5v-3M10.5 20l1.5 1.5 1.5-1.5"/>',
  mouth: '<path d="M6 12c2-2.6 3.6-3 4.6-2 .9-.6 1.9-.6 2.8 0 1-1 2.6-.6 4.6 2-2 2.6-4 4-6 4s-4-1.4-6-4z"/><path d="M2 12h1.5M20.5 12H22M3 10.8L1.8 12 3 13.2M21 10.8l1.2 1.2-1.2 1.2"/>',
  tooth: '<path d="M7.5 3.5c1.8 0 2.8.9 4.5.9s2.7-.9 4.5-.9c2.4 0 3.6 2.3 3.1 4.8-.5 2.7-1.4 3.7-1.9 6.5-.4 2.3-1 4.7-2.4 4.7-1.9 0-1.5-4.6-3.3-4.6s-1.4 4.6-3.3 4.6c-1.4 0-2-2.4-2.4-4.7-.5-2.8-1.4-3.8-1.9-6.5-.5-2.5.7-4.8 3.1-4.8z"/>',
  toothFix: '<path d="M7.5 3.5c1.8 0 2.8.9 4.5.9s2.7-.9 4.5-.9c2.4 0 3.6 2.3 3.1 4.8-.5 2.7-1.4 3.7-1.9 6.5-.4 2.3-1 4.7-2.4 4.7-1.9 0-1.5-4.6-3.3-4.6s-1.4 4.6-3.3 4.6c-1.4 0-2-2.4-2.4-4.7-.5-2.8-1.4-3.8-1.9-6.5-.5-2.5.7-4.8 3.1-4.8z"/><path d="M9 9.5l2 2 4-4"/>',
  bright: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
  style: '<path d="M5 15c0-6.5 3-11 7-11s7 4.5 7 11"/><path d="M5 12c3.5 0 6-2 7.5-5 1 2.5 3.5 4.5 6.5 5"/><path d="M8 20h8"/>',
  waist: '<path d="M8 3c0 5 2.5 6 2.5 9S8 16 8 21M16 3c0 5-2.5 6-2.5 9s2.5 4 2.5 9"/><path d="M3.5 12H6M18 12h2.5"/>',
  torsoW: '<path d="M8 3.5h8l1.5 17h-11z"/><path d="M2.5 12h2M19.5 12h2"/>',
  torso: '<path d="M12 3v18M9 6l3-3 3 3M9 18l3 3 3-3"/><path d="M7 9h10M7 15h10"/>',
  legs: '<path d="M8 3v18M16 3v18"/><path d="M12 7v10M10 9l2-2 2 2M10 15l2 2 2-2"/>',
  legSlim: '<path d="M8.5 3c1 6 .5 12 1.5 18M15.5 3c-1 6-.5 12-1.5 18"/><path d="M3.5 12H6M18 12h2.5"/>',
  shoulder: '<circle cx="12" cy="5" r="2.2"/><path d="M3 16c1.5-4 5-6 9-6s7.5 2 9 6"/><path d="M3 20h18"/>',
  arm: '<path d="M5 20c0-5 1.5-8 4.5-10 2.2-1.5 3.2-4 6-4 2 0 3.5 1.6 3.5 3.3 0 2-1.6 3.2-3.5 3.2-1.7 0-2.6-.8-3.7 0"/>',
  chest: '<path d="M4 7c2 3.5 5 4.5 8 4.5S18 10.5 20 7"/><path d="M5 8v12M19 8v12"/><path d="M8.5 13.5c1 .8 2 .8 3 0M12.5 13.5c1 .8 2 .8 3 0"/>',
  neck: '<path d="M9 3v5c0 3-3 4.5-6 6.5M15 3v5c0 3 3 4.5 6 6.5"/><path d="M12 9v6M10.5 10.5L12 9l1.5 1.5M10.5 13.5L12 15l1.5-1.5"/>',
  brush: '<path d="M18.5 3.5l2 2L11 15l-2-2z"/><path d="M9 13c-2 0-3.5 1.5-3.5 3.5 0 1.5-1 2.5-2.5 3 3 1 7 .5 8-2.5"/>',
  push: '<circle cx="6" cy="12" r="2.5"/><path d="M10 12h10M16 8l4 4-4 4"/>',
  bloat: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5M10.3 4.2L12 2.5l1.7 1.7M10.3 19.8l1.7 1.7 1.7-1.7M4.2 10.3L2.5 12l1.7 1.7M19.8 10.3l1.7 1.7-1.7 1.7"/>',
  pucker: '<circle cx="12" cy="12" r="2.2"/><path d="M12 2.5V7M12 17v4.5M2.5 12H7M17 12h4.5M10.3 5.3L12 7l1.7-1.7M10.3 18.7L12 17l1.7 1.7M5.3 10.3L7 12l-1.7 1.7M18.7 10.3L17 12l1.7 1.7"/>',
  restore: '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

// ---------------- Giao diện ----------------
const UI = { cat: null, tool: null, sub: 0, openSnap: null, openUndoLen: 0 };
let sliderSnapped = false;

function setParam(k, v) {
  P[k] = v;
  if (UI_ONLY.has(k)) return;
  if (ADJ_KEYS.has(k)) S.dirtyAdj = true;
  else if (!OVERLAY_KEYS.has(k)) S.dirtyField = true;
  requestRender();
}
const fmtVal = (sp, v) => (sp.fmt ? sp.fmt(v) : sp.min < 0 && v > 0 ? '+' + v : String(v));
const findCat = (id) => CATS.find((c) => c.id === id);

function buildCats() {
  const nav = $('#cats');
  CATS.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'cat'; b.dataset.cat = c.id;
    b.innerHTML = `${icon(c.icon)}<span>${c.name}</span>`;
    b.addEventListener('click', () => openCat(c.id));
    nav.appendChild(b);
  });
}

function openCat(id) {
  if (!S.src) return toast('Hãy mở một ảnh trước.');
  const c = findCat(id);
  UI.cat = c;
  UI.openSnap = snap();
  UI.openUndoLen = S.undo.length;
  $('#sheetTitle').textContent = c.name;
  const row = $('#tools');
  row.innerHTML = '';
  c.tools.forEach((t) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tool' + (t.action ? ' is-auto' : ''); b.dataset.tool = t.id;
    b.innerHTML = `<span class="ring">${icon(t.icon)}</span><span class="tl">${t.label}</span>`;
    b.addEventListener('click', () => selectTool(t.id));
    row.appendChild(b);
  });
  row.scrollLeft = 0;
  document.body.classList.add('sheet-open');
  const first = c.tools.find((t) => !t.action) || c.tools[0];
  selectTool(first.id, true);
}
function closeCat(keep) {
  if (!UI.cat) return;
  if (!keep) {
    restore(UI.openSnap);
    S.undo.length = Math.min(S.undo.length, UI.openUndoLen);
    S.redo = [];
    updateUndoButtons();
  }
  UI.cat = UI.tool = null;
  setTool('none');
  document.body.classList.remove('sheet-open');
  syncUI();
}

function selectTool(id, quiet) {
  const t = UI.cat.tools.find((x) => x.id === id);
  if (t.action) {
    if (!quiet) {
      ACTIONS[t.action]();
      UI.tool = t;
      UI.autoDone = true;
    }
  } else {
    UI.tool = t;
    UI.autoDone = false;
  }
  UI.sub = 0;
  if (t.preset) Object.assign(P, t.preset);
  if (t.liq) S.liqMode = t.liq;
  setTool(t.brush || 'none', t.tip);
  $('#tools').querySelectorAll('.tool').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === UI.tool?.id));
  const btn = $('#tools').querySelector(`[data-tool="${UI.tool?.id}"]`);
  if (btn) btn.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
  renderCtrl();
}

function missingFor(t) {
  const need = t.needs || UI.cat.needs;
  if (S.detecting) return 'Đang nhận diện ảnh, chờ vài giây…';
  if (need === 'face' && !S.faces.length) return 'Chưa nhận ra khuôn mặt trong ảnh nên công cụ này chưa có tác dụng. Thử dùng Chỉnh tay.';
  if (need === 'pose' && !S.pose && t.id !== 'legs') return 'Chưa nhận ra dáng người (cần thấy rõ vai và hông). Thử dùng Chỉnh tay.';
  if (need === 'hair' && !(S.masks && S.masks.hair)) return 'Chưa nhận ra vùng tóc trong ảnh.';
  return '';
}

function sliderEl(sp) {
  const w = document.createElement('div');
  w.className = 'sld' + (sp.min < 0 ? ' bi' : '');
  w.innerHTML = `<input type="range" id="r-${sp.k}" min="${sp.min}" max="${sp.max}" step="1" aria-label="${sp.label || UI.tool.label}"><output class="bubble"></output><output class="val"></output>`;
  const inp = w.querySelector('input'), bub = w.querySelector('.bubble'), val = w.querySelector('.val');
  const paint = () => {
    const v = +inp.value, p = ((v - sp.min) / (sp.max - sp.min)) * 100;
    const c = sp.min < 0 ? ((0 - sp.min) / (sp.max - sp.min)) * 100 : 0;
    inp.style.setProperty('--a', Math.min(p, c) + '%');
    inp.style.setProperty('--b', Math.max(p, c) + '%');
    w.style.setProperty('--p', p);
    bub.textContent = val.textContent = fmtVal(sp, v);
  };
  inp.value = P[sp.k];
  paint();
  inp.addEventListener('input', () => {
    if (!sliderSnapped && !UI_ONLY.has(sp.k)) { pushUndo(); sliderSnapped = true; }
    setParam(sp.k, +inp.value);
    paint();
  });
  inp.addEventListener('change', () => { sliderSnapped = false; });
  inp.addEventListener('pointerdown', () => w.classList.add('dragging'));
  const off = () => w.classList.remove('dragging');
  inp.addEventListener('pointerup', off); inp.addEventListener('pointercancel', off); inp.addEventListener('blur', off);
  inp.addEventListener('dblclick', () => { pushUndo(); inp.value = DEFAULTS[sp.k]; setParam(sp.k, DEFAULTS[sp.k]); paint(); sliderSnapped = false; });
  return w;
}

function renderCtrl() {
  const box = $('#ctrl');
  box.innerHTML = '';
  const t = UI.tool;
  if (!t) return;
  if (t.action) {
    const p = document.createElement('p'); p.className = 'msg';
    p.textContent = UI.autoDone ? t.done : 'Bấm Tự động để app tự chỉnh, hoặc chọn từng công cụ bên cạnh.';
    box.appendChild(p);
    return;
  }
  const miss = missingFor(t);
  if (miss) { const p = document.createElement('p'); p.className = 'msg warn'; p.textContent = miss; box.appendChild(p); }

  if (t.options) {
    const r = document.createElement('div'); r.className = 'chips';
    t.options.list.forEach(([v, l]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chip'; b.textContent = l; b.setAttribute('aria-pressed', P[t.options.k] === v);
      b.addEventListener('click', () => {
        pushUndo(); setParam(t.options.k, v);
        if (t.options.k === 'faceStyle' && !P.faceSlim) setParam('faceSlim', 50);
        renderCtrl();
      });
      r.appendChild(b);
    });
    box.appendChild(r);
  }
  if (t.colors) {
    const r = document.createElement('div'); r.className = 'swatches';
    t.colors.list.forEach(([c, name]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'sw'; b.style.setProperty('--c', c); b.title = name; b.setAttribute('aria-label', name);
      b.setAttribute('aria-pressed', P[t.colors.k] === c);
      b.addEventListener('click', () => { pushUndo(); setParam(t.colors.k, c); autoAmt(t.colors.k); renderCtrl(); });
      r.appendChild(b);
    });
    if (t.colors.custom) {
      const lab = document.createElement('label'); lab.className = 'sw custom'; lab.title = 'Màu khác';
      const inp = document.createElement('input'); inp.type = 'color'; inp.value = P[t.colors.k]; inp.setAttribute('aria-label', 'Chọn màu khác');
      inp.addEventListener('input', () => { setParam(t.colors.k, inp.value); autoAmt(t.colors.k); });
      inp.addEventListener('change', () => { pushUndo(); renderCtrl(); });
      lab.appendChild(inp); r.appendChild(lab);
    }
    box.appendChild(r);
  }
  let sp = t.slider;
  if (t.subs) {
    const seg = document.createElement('div'); seg.className = 'seg';
    t.subs.forEach((s, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = s.label; b.setAttribute('aria-pressed', i === UI.sub);
      b.addEventListener('click', () => { UI.sub = i; renderCtrl(); });
      seg.appendChild(b);
    });
    box.appendChild(seg);
    sp = t.subs[UI.sub];
  }
  if (sp) {
    const row = document.createElement('div'); row.className = 'srow';
    if (sp.label && !t.subs) { const l = document.createElement('span'); l.className = 'slabel'; l.textContent = sp.label; row.appendChild(l); }
    row.appendChild(sliderEl(sp));
    box.appendChild(row);
  }
  if (t.buttons) {
    const r = document.createElement('div'); r.className = 'btns';
    t.buttons.forEach((bt) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'pill' + (bt.primary ? ' primary' : ''); b.textContent = bt.label;
      b.addEventListener('click', () => { ACTIONS[bt.fn](); renderCtrl(); });
      r.appendChild(b);
    });
    box.appendChild(r);
  }
}

// chọn màu mà độ đậm đang 0 thì tự bật lên
function autoAmt(k) {
  const map = { hairColor: 'hairAmt', lipColor: 'lipAmt', eyeColor: 'eyeAmt' };
  const a = map[k];
  if (a && !P[a]) { P[a] = 60; S.dirtyAdj = true; }
  if (k === 'hsColor' && P.hairStyle === 'none') P.hairStyle = 'side';
  requestRender();
}

let hintT = 0;
function setTool(t, tip) {
  S.tool = t;
  stage.dataset.tool = t;
  if (t !== 'erase') requestRender();
  const h = $('#toolHint');
  clearTimeout(hintT);
  if (tip && t !== 'none') { h.textContent = tip; h.hidden = false; hintT = setTimeout(() => { h.hidden = true; }, 4000); }
  else h.hidden = true;
}
function selectTab() { /* giữ tương thích */ }

function syncUI() {
  updateUndoButtons();
  if (UI.cat && UI.tool) renderCtrl();
}

let toastT = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, 3000);
}
let statusT = 0;
function setStatus(msg, kind) {
  const s = $('#status');
  s.textContent = msg; s.dataset.kind = kind || ''; s.hidden = false;
  clearTimeout(statusT);
  if (kind !== 'busy' && S.src) statusT = setTimeout(() => { s.hidden = true; }, 4500);
  if (UI.cat && UI.tool && !S.detecting) renderCtrl();
}

// ---------------- Tải ảnh về ----------------
async function download() {
  if (!S.src) return toast('Hãy mở một ảnh trước.');
  const prevTool = S.tool;
  if (S.objMask && S.tool === 'erase') { S.tool = 'none'; render(); }
  const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.95));
  if (prevTool !== S.tool) { S.tool = prevTool; requestRender(); }
  if (!blob) return toast('Không xuất được ảnh.');
  const name = 'anh-da-chinh-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.jpg';
  const file = new File([blob], name, { type: 'image/jpeg' });
  if (isTouch && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Đã lưu ảnh về máy.');
}

// ---------------- Khởi động ----------------
buildCats();
$('#feat').innerHTML = [['drop', 'Mịn da'], ['spot', 'Xóa mụn'], ['vline', 'Thon mặt'], ['nose', 'Nâng mũi'], ['waist', 'Bóp eo'], ['legs', 'Chân dài'], ['palette', 'Màu tóc'], ['eraser', 'Xóa vật']]
  .map(([i, l]) => `<div>${icon(i)}<span>${l}</span></div>`).join('');
$('#file').addEventListener('change', (e) => { closeCat(true); openFile(e.target.files[0]); e.target.value = ''; });
$('#btnUndo').addEventListener('click', undo);
$('#btnRedo').addEventListener('click', redo);
$('#btnSave').addEventListener('click', download);
$('#sheetOk').addEventListener('click', () => closeCat(true));
$('#sheetCancel').addEventListener('click', () => closeCat(false));
const cmp = $('#btnCompare');
const cmpOn = (e) => { e.preventDefault(); if (!S.src) return; S.compare = true; cmp.setAttribute('aria-pressed', 'true'); render(); };
const cmpOff = () => { if (!S.compare) return; S.compare = false; cmp.setAttribute('aria-pressed', 'false'); requestRender(); };
cmp.addEventListener('pointerdown', cmpOn);
cmp.addEventListener('pointerup', cmpOff);
cmp.addEventListener('pointerleave', cmpOff);
cmp.addEventListener('pointercancel', cmpOff);
cmp.addEventListener('contextmenu', (e) => e.preventDefault());
stage.addEventListener('dblclick', () => { if (S.src && S.tool === 'none') fitView(); });
window.addEventListener('resize', () => { if (S.src) fitView(); });
// bấm vào thanh công cụ thì bỏ chọn ảnh, để phím xóa không xóa nhầm
$('.dock').addEventListener('pointerdown', () => setSelected(false));
$('.top').addEventListener('pointerdown', () => setSelected(false));
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input[type=color], input[type=text], textarea')) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && S.src && S.selected) { e.preventDefault(); closeCat(true); closeImage(); return; }
  if (e.key === 'Escape' && UI.cat) { closeCat(false); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (!S.src && S.closed && !e.shiftKey) reopenImage();
    else e.shiftKey ? redo() : undo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
});
// kéo thả ảnh vào cửa sổ (máy tính)
window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dropping'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
window.addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('dropping'); const f = e.dataTransfer.files[0]; if (f) { closeCat(true); openFile(f); } });
window.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])][0]; if (f) { closeCat(true); openFile(f); } });

setStatus('Đang tải bộ nhận diện (khoảng 20MB, chỉ lần đầu)…', 'busy');
loadModels().then(() => { if (!S.src) setStatus('Sẵn sàng', 'ok'); })
  .catch((e) => { console.error(e); setStatus('Không tải được bộ nhận diện. Công cụ chỉnh tay vẫn dùng được.', 'warn'); });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
