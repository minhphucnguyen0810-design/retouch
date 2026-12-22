import {
  clamp, smoothstep, blurPlane, blurRGB, copyImage, polyMask, maxInto,
  hexToRgb, rgbToHsl, hslToRgb, inpaint, healCircle, healSpot, findBlemishes,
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
  smooth: 0, whiten: 0, beard: 0, healR: 12, sens: 50,
  faceStyle: 'natural', faceSlim: 0, cheekbone: 0, chin: 0, faceSmall: 0, jowl: 0,
  faceSide: 'both', faceWidth: 0, slimLow: 0, jaw: 0, temple: 0, chinW: 0, forehead: 0,
  noseLift: 0, noseWidth: 0, noseTip: 0,
  ctNose: 0, ctJaw: 0, ctCheek: 0, ctForehead: 0, ctNeck: 0, ctGlow: 0, ctTone: '#8a5a44', ctR: 35, ctOp: 50,
  eyeSize: 0, eyeColor: '#3a6ea5', eyeAmt: 0,
  lipColor: '#b8475d', lipAmt: 0, lipFull: 0, mouthWidth: 0, teeth: 0,
  hairColor: '#5a3825', hairAmt: 0, hairLight: 0,
  hairStyle: 'none', hsColor: '#1b1714', hsScale: 100, hsX: 0, hsY: 0,
  waist: 0, bodyW: 0, torsoLen: 0, legLen: 0, legStart: 0, legSlim: 0,
  shoulderW: 0, shoulderLevel: 0, arms: 0, chest: 0, neckLen: 0, neckW: 0,
  eraseR: 30, liqR: 80, liqS: 50, lockBg: true,
  msList: [], msAmt: 0, msCx: 0, msCy: 0, msH: 0, msAng: 0, lockHead: false,
};
const UI_ONLY = new Set(['healR', 'sens', 'eraseR', 'liqR', 'liqS', 'lockBg', 'ctR', 'ctOp']);
const CT_KEYS = ['ctNose', 'ctJaw', 'ctCheek', 'ctForehead', 'ctNeck', 'ctGlow'];
const ADJ_KEYS = new Set(['smooth', 'whiten', 'beard', 'eyeColor', 'eyeAmt', 'lipColor', 'lipAmt', 'teeth', 'hairColor', 'hairAmt', 'hairLight', 'ctTone', ...CT_KEYS]);
const OVERLAY_KEYS = new Set(['hairStyle', 'hsColor', 'hsScale', 'hsX', 'hsY']);
let P = { ...DEFAULTS };

const HAIR_COLORS = [['#1b1714', 'Đen'], ['#3b2a20', 'Nâu đen'], ['#5a3825', 'Nâu hạt dẻ'], ['#6b5a4e', 'Nâu khói'], ['#b07a3b', 'Vàng đồng'], ['#d8c7a3', 'Bạch kim'], ['#6e1f2b', 'Đỏ rượu'], ['#3c4a5e', 'Xanh khói'], ['#9a9a9a', 'Xám bạc'], ['#c76b8a', 'Hồng']];
const LIP_COLORS = [['#b8475d', 'Hồng đất'], ['#c2185b', 'Hồng đậm'], ['#d9534f', 'Cam đỏ'], ['#9c2a3a', 'Đỏ rượu'], ['#e08a8a', 'Hồng nhạt'], ['#a0522d', 'Nâu cam']];
const CT_TONES = [['#8a5a44', 'Nâu ấm'], ['#a0715a', 'Nâu nhạt'], ['#6b4636', 'Nâu đậm'], ['#7a6460', 'Nâu lạnh'], ['#94604f', 'Nâu hồng']];
const SIDE = { k: 'faceSide', list: [['both', 'Cả hai'], ['left', 'Trái'], ['right', 'Phải']] };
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
    { id: 'heal', label: 'Xóa mụn', icon: 'spot', brush: 'heal', slider: { k: 'healR', min: 3, max: 60, label: 'Cỡ' }, tip: 'Chạm vào mụn để xóa. Hai ngón tay (hoặc con lăn chuột) để phóng to, kéo một ngón để di chuyển ảnh.' },
    { id: 'autoBlem', label: 'Mụn tự động', icon: 'scan', slider: S01('sens', 'Độ nhạy'), buttons: [{ label: 'Xóa mụn', fn: 'autoBlemish', primary: true }] },
    { id: 'beard', label: 'Xóa râu', icon: 'beard', needs: 'face', slider: S01('beard') },
  ] },
  { id: 'face', name: 'Khuôn mặt', icon: 'face', needs: 'face', tools: [
    { id: 'autoFace', label: 'Tự động', icon: 'magic', action: 'autoFace', done: 'Đã thon mặt nhẹ, nâng mũi, xóa nọng tự động. Chỉnh thêm bằng các công cụ bên cạnh.' },
    { id: 'slim', label: 'Kiểu mặt', icon: 'vline', side: true, options: { k: 'faceStyle', list: [['natural', 'Tự nhiên'], ['vline', 'V-line'], ['angular', 'Góc cạnh']] }, slider: S01('faceSlim') },
    { id: 'small', label: 'Mặt nhỏ', icon: 'shrink', slider: S50('faceSmall') },
    { id: 'width', label: 'Độ rộng', icon: 'faceW', side: true, slider: S50('faceWidth') },
    { id: 'slimLow', label: 'Thon thả', icon: 'slimLow', side: true, slider: S50('slimLow') },
    { id: 'jaw', label: 'Quai hàm', icon: 'jaw', side: true, slider: S50('jaw') },
    { id: 'cheek', label: 'Gò má', icon: 'cheek', side: true, slider: S50('cheekbone') },
    { id: 'temple', label: 'Thái dương', icon: 'temple', side: true, slider: S50('temple') },
    { id: 'chin', label: 'Cằm dài', icon: 'chin', slider: S50('chin') },
    { id: 'chinW', label: 'Cằm nhọn', icon: 'chinW', slider: S50('chinW') },
    { id: 'forehead', label: 'Trán', icon: 'forehead', slider: S50('forehead') },
    { id: 'jowl', label: 'Xóa nọng', icon: 'jowl', slider: S01('jowl') },
    { id: 'faceHand', label: 'Chỉnh tay', icon: 'push', brush: 'liquify', liq: 'push', preset: { liqR: 60 }, slider: { k: 'liqR', min: 10, max: 250, label: 'Kích cỡ' }, tip: 'Kéo viền mặt, cằm, má bằng tay. Muốn trả lại chỗ nào thì vào Chỉnh tay → Khôi phục.' },
    { id: 'noseLift', label: 'Nâng mũi', icon: 'nose', slider: S01('noseLift') },
    { id: 'noseW', label: 'Cánh mũi', icon: 'noseW', slider: S50('noseWidth') },
    { id: 'noseTip', label: 'Đầu mũi', icon: 'noseUp', slider: S50('noseTip') },
  ] },
  { id: 'contour', name: 'Tạo khối', icon: 'contour', needs: 'face', tools: [
    { id: 'ctAuto', label: 'Tự động', icon: 'magic', action: 'autoContour', done: 'Đã tạo khối mũi, quai hàm, gò má, cổ và bắt sáng. Chỉnh từng vùng bằng các công cụ bên cạnh.' },
    { id: 'ctNose', label: 'Sống mũi', icon: 'nose', slider: S01('ctNose'), tip: 'Tạo bóng hai bên và bắt sáng sống mũi để mũi trông cao hơn.' },
    { id: 'ctJaw', label: 'Quai hàm', icon: 'jaw', slider: S01('ctJaw'), tip: 'Tạo bóng dọc viền hàm để mặt góc cạnh hơn.' },
    { id: 'ctCheek', label: 'Gò má', icon: 'cheek', slider: S01('ctCheek'), tip: 'Tạo bóng dưới gò má và bắt sáng trên gò má.' },
    { id: 'ctForehead', label: 'Trán', icon: 'forehead', slider: S01('ctForehead') },
    { id: 'ctNeck', label: 'Cổ', icon: 'neck', slider: S01('ctNeck'), tip: 'Tạo bóng dưới cằm xuống cổ để tách mặt khỏi cổ.' },
    { id: 'ctGlow', label: 'Bắt sáng', icon: 'sun', slider: S01('ctGlow'), tip: 'Làm sáng giữa trán, sống mũi, dưới mắt và cằm.' },
    { id: 'ctTone', label: 'Tông màu', icon: 'palette', colors: { k: 'ctTone', list: CT_TONES }, tip: 'Màu bóng luôn lấy theo màu da của bạn, tông màu chỉ ngả ấm hay lạnh.' },
    { id: 'ctShade', label: 'Cọ tối', icon: 'shadeBrush', brush: 'ctShade', subs: [{ k: 'ctR', min: 5, max: 120, label: 'Cỡ' }, { k: 'ctOp', min: 5, max: 100, label: 'Độ đậm' }], tip: 'Tô lên chỗ muốn tạo bóng: hai bên sống mũi, dưới gò má, viền hàm, cổ.' },
    { id: 'ctLight', label: 'Cọ sáng', icon: 'lightBrush', brush: 'ctLight', subs: [{ k: 'ctR', min: 5, max: 120, label: 'Cỡ' }, { k: 'ctOp', min: 5, max: 100, label: 'Độ đậm' }], tip: 'Tô lên sống mũi, giữa trán, cằm để bắt sáng.' },
    { id: 'ctErase', label: 'Tẩy', icon: 'eraser', brush: 'ctErase', slider: { k: 'ctR', min: 5, max: 120, label: 'Cỡ' }, buttons: [{ label: 'Xóa hết nét cọ', fn: 'clearContour' }], tip: 'Tô lên chỗ muốn bỏ nét cọ tối/sáng.' },
  ] },
  { id: 'eyes', name: 'Mắt · Môi', icon: 'eye', needs: 'face', tools: [
    { id: 'eyeSize', label: 'Mắt to', icon: 'eyeBig', slider: S50('eyeSize') },
    { id: 'eyeColor', label: 'Màu mắt', icon: 'palette', colors: { k: 'eyeColor', list: EYE_COLORS }, slider: S01('eyeAmt', 'Độ đậm') },
    { id: 'lipColor', label: 'Son môi', icon: 'lips', colors: { k: 'lipColor', list: LIP_COLORS }, slider: S01('lipAmt', 'Độ đậm') },
    { id: 'lipFull', label: 'Môi dày', icon: 'lipsFull', slider: S50('lipFull') },
    { id: 'mouth', label: 'Miệng', icon: 'mouth', slider: S50('mouthWidth') },
    { id: 'teeth', label: 'Trắng răng', icon: 'tooth', slider: S01('teeth') },
    { id: 'teethFix', label: 'Đều răng', icon: 'toothFix', brush: 'liquify', liq: 'fine', preset: { liqR: 18 }, slider: { k: 'liqR', min: 6, max: 60, label: 'Kích cỡ' }, tip: 'Phóng to vào miệng, đẩy nhẹ từng chiếc răng.' },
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
    { id: 'stretch', label: 'Kéo giãn', icon: 'stretch', brush: 'stretch', slider: { k: 'msAmt', min: -100, max: 100, label: 'Kéo giãn' }, toggle: { k: 'lockHead', label: 'Khóa đầu' }, buttons: [{ label: 'Bỏ hết kéo giãn', fn: 'resetStretch' }], tip: 'Kéo hai vạch để chọn vùng (chân, thân, cổ…), kéo nút tròn dưới để xoay vạch, rồi kéo thanh: sang phải để kéo dài, sang trái để thu ngắn.' },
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
    { id: 'push', label: 'Kéo hình dạng', icon: 'push', brush: 'liquify', liq: 'push', slider: { k: 'liqR', min: 10, max: 250, label: 'Kích cỡ' }, tip: 'Đặt ngón tay lên viền mặt, eo, chân rồi kéo vào trong. Phần ảnh dính theo tay.' },
    { id: 'fine', label: 'Tinh chỉnh', icon: 'fine', brush: 'liquify', liq: 'fine', slider: { k: 'liqR', min: 10, max: 250, label: 'Kích cỡ' }, tip: 'Giống Kéo hình dạng nhưng nhẹ tay hơn, để sửa từng chút cho vừa ý.' },
    { id: 'bloat', label: 'Phình to', icon: 'bloat', brush: 'liquify', liq: 'bloat', subs: [{ k: 'liqR', min: 10, max: 250, label: 'Cỡ' }, { k: 'liqS', min: 5, max: 100, label: 'Lực' }], tip: 'Giữ ngón tay trên chỗ muốn phóng to.' },
    { id: 'pucker', label: 'Thu nhỏ', icon: 'pucker', brush: 'liquify', liq: 'pucker', subs: [{ k: 'liqR', min: 10, max: 250, label: 'Cỡ' }, { k: 'liqS', min: 5, max: 100, label: 'Lực' }], tip: 'Giữ ngón tay trên chỗ muốn thu nhỏ.' },
    { id: 'restore', label: 'Khôi phục', icon: 'restore', brush: 'liquify', liq: 'restore', subs: [{ k: 'liqR', min: 10, max: 250, label: 'Kích cỡ' }, { k: 'liqS', min: 5, max: 100, label: 'Lực' }], buttons: [{ label: 'Bỏ hết phần chỉnh tay', fn: 'resetLiquify' }], tip: 'Tô lên chỗ muốn trả về như cũ.' },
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
    ctShade: null, ctLight: null, ctCache: null, chroma: null, chromaFor: null,
  });
  S.work = copyImage(S.src);
  S.adj = copyImage(S.src);
  P = { ...DEFAULTS, lockBg: P.lockBg };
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
    // Viền mặt của bộ nhận diện chỉ lên tới giữa trán: nới phần trên lên tới chân tóc
    // (tóc và nền sau đó bị loại bằng mặt nạ tóc + màu da), để trắng da/mịn da phủ hết trán.
    const eyeC = { x: (f[33].x + f[263].x) / 2, y: (f[33].y + f[263].y) / 2 };
    const ux = f[10].x - f[152].x, uy = f[10].y - f[152].y, ul = Math.hypot(ux, uy) || 1;
    const up = { x: ux / ul, y: uy / ul };
    const topH = Math.max(1, (f[10].x - eyeC.x) * up.x + (f[10].y - eyeC.y) * up.y);
    const oval = OVAL.map((i) => {
      const h = ((f[i].x - eyeC.x) * up.x + (f[i].y - eyeC.y) * up.y) / topH;
      if (h <= 0) return pt(f, i);
      const k = topH * 0.45 * h * h;
      return [f[i].x + up.x * k, f[i].y + up.y * k];
    });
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
  const skin = new Float32Array(n), skinC = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = d[j], g = d[j + 1], b = d[j + 2];
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    const dd = Math.hypot((cb - mCb) / dCb, (cr - mCr) / dCr);
    skinC[i] = 1 - smoothstep(1.0, 1.8, dd);
    // mặt nạ tóc hay lan sang da ở chân tóc/thái dương: chỗ nào trong mặt có màu da thì không tính là tóc
    if (hair) hair[i] *= 1 - 0.9 * skinC[i] * Math.max(face[i], ovalM[i]);
    const notHair = hair ? 1 - hair[i] : 1;
    const inPerson = person ? person[i] : 1;
    const body = colorSkin[i] * (1 - ovalM[i]) * (1 - smoothstep(0.7, 1.2, dd)) * notHair * inPerson;
    const fc = face[i] * (1 - smoothstep(1.1, 1.9, dd)) * notHair * (person ? Math.min(1, inPerson * 1.5) : 1);
    skin[i] = Math.max(body, fc);
  }
  // Lấp các lỗ trong vùng mặt (mụn, vết thâm khác màu da) để trắng da / mịn da phủ đều cả chỗ đó
  const sb = blurPlane(skin, W, H, Math.max(2, fw / 30), 2);
  for (let i = 0; i < n; i++) {
    const fill = Math.min(1, sb[i] * 1.25) * face[i];
    if (fill > skin[i]) skin[i] = fill;
  }
  // Không đụng vào môi
  const lipCut = blurPlane(polyMask(W, H, { add: lipsAdd.map((p) => scalePoly(p, 1.08)) }), W, H, Math.max(1, fw / 80), 2);
  for (let i = 0; i < n; i++) skin[i] *= 1 - lipCut[i];
  // Độ sáng trung bình của tóc (để đổi màu tóc giữ đúng sợi tóc sáng/tối như thật)
  let hairY = 40;
  if (hair) {
    let sY = 0, c = 0;
    for (let i = 0, j = 0; i < n; i++, j += 4) if (hair[i] > 0.7) { sY += 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]; c++; }
    if (c) hairY = sY / c;
  }
  // Vùng râu: phần dưới mặt (dưới mũi, quanh miệng, cằm, quai hàm), trừ môi và lỗ mũi
  const beardAdd = [], beardCut = [];
  for (const f of S.faces) {
    const w = dist(f[234], f[454]);
    const ux = f[152].x - f[2].x, uy = f[152].y - f[2].y;
    // viền hàm từ bên phải ảnh qua cằm sang bên trái ảnh (nới ra dưới cằm một chút)
    const lowOval = scalePoly(OVAL.map((i) => pt(f, i)), 1.07).filter(([x, y]) => (x - f[2].x) * ux + (y - f[2].y) * uy > 0.15 * (ux * ux + uy * uy));
    beardAdd.push([[f[205].x, f[205].y], [f[203].x, f[203].y], [f[164].x, f[164].y], [f[423].x, f[423].y], [f[425].x, f[425].y], ...lowOval]);
    beardCut.push([f[98].x, f[98].y, w * 0.05], [f[327].x, f[327].y, w * 0.05], [f[2].x, f[2].y, w * 0.06]);
  }
  let beard = null;
  if (beardAdd.length) {
    const bm = polyMask(W, H, { add: beardAdd, sub: lipsAdd.map((p) => scalePoly(p, 1.06)), subCircles: beardCut });
    beard = blurPlane(bm, W, H, Math.max(2, fw / 25), 2);
  }
  S.masks = { skin, face, lips, teeth, iris, hair, hairY, skinC, beard };
}

// ---------------- Tạo khối (đánh bóng / bắt sáng theo khuôn mặt) ----------------
// Trả về { s: bóng, l: sáng } dạng Uint8Array (0..255) cho một kiểu tạo khối có sẵn.
function contourMask(key) {
  if (!S.ctCache || S.ctCache.faces !== S.faces) S.ctCache = { faces: S.faces };
  if (S.ctCache[key]) return S.ctCache[key];
  const { W, H, masks } = S, n = W * H;
  const cs = document.createElement('canvas'); cs.width = W; cs.height = H;
  const g = cs.getContext('2d', { willReadFrequently: true });
  g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#fff';
  const line = (pts, w) => { g.lineWidth = w; g.beginPath(); pts.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke(); };
  const blob = (c, rx, ry, ang) => { g.beginPath(); g.ellipse(c.x, c.y, Math.max(1, rx), Math.max(1, ry), ang, 0, Math.PI * 2); g.fill(); };
  const skin = masks.skin, face = masks.face;
  const take = (blurR, gate) => {
    const d = g.getImageData(0, 0, W, H).data;
    let any = false;
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) { a[i] = d[i * 4 + 3] / 255; if (a[i]) any = true; }
    g.clearRect(0, 0, W, H);
    if (!any) return null;
    const b = blurPlane(a, W, H, Math.max(1, Math.round(blurR)), 3);
    const u = new Uint8Array(n);
    for (let i = 0; i < n; i++) u[i] = Math.round(clamp(b[i] * gate(i), 0, 1) * 255);
    return u;
  };
  const onSkin = (i) => skin[i];
  const onNeck = (i) => skin[i] * (1 - (face ? face[i] : 0));
  let fwMax = 0;
  const shadeDraw = [], lightDraw = [];
  for (const f of S.faces) {
    const W0 = dist(f[234], f[454]), Hf = dist(f[10], f[152]);
    fwMax = Math.max(fwMax, W0);
    const down = unit(f[10], f[152]), right = { x: down.y, y: -down.x };
    const mv = (p, du, dv) => ({ x: p.x + right.x * du * W0 + down.x * dv * Hf, y: p.y + right.y * du * W0 + down.y * dv * Hf });
    const C = lerpP(f[10], f[152], 0.5);
    const inward = (p, k) => lerpP(p, C, k);
    const ang = Math.atan2(down.y, down.x) - Math.PI / 2;
    if (key === 'ctNose') {
      const nw2 = (dist(f[98], f[327]) || W0 * 0.25) / 2;
      for (const s of [-1, 1]) {
        const pts = [];
        for (let t = 0; t <= 0.86; t += 0.06) {
          const b = lerpP(f[168], f[4], t), off = nw2 * (0.5 + 0.38 * t);
          pts.push({ x: b.x + right.x * off * s, y: b.y + right.y * off * s });
        }
        shadeDraw.push(() => line(pts, nw2 * 0.42));
      }
      lightDraw.push(() => line([lerpP(f[168], f[4], 0.08), lerpP(f[168], f[4], 0.85)], nw2 * 0.3));
    } else if (key === 'ctJaw') {
      for (const path of [[132, 58, 172, 136, 150, 149], [361, 288, 397, 365, 379, 378]]) {
        const pts = path.map((i) => inward(f[i], 0.06));
        shadeDraw.push(() => line(pts, W0 * 0.075));
      }
    } else if (key === 'ctCheek') {
      for (const [ear, mouth, eye] of [[234, 61, 33], [454, 291, 263]]) {
        const a0 = inward(mv(f[ear], 0, 0.05), 0.1);
        shadeDraw.push(() => line([a0, lerpP(a0, f[mouth], 0.48)], W0 * 0.08));
        const hc = mv(lerpP(f[eye], f[ear], 0.35), 0, 0.07);
        lightDraw.push(() => blob(hc, W0 * 0.08, W0 * 0.045, Math.atan2(f[ear].y - f[eye].y, f[ear].x - f[eye].x)));
      }
    } else if (key === 'ctForehead') {
      for (const path of [[109, 67, 103, 54, 21], [338, 297, 332, 284, 251]]) {
        const pts = path.map((i) => inward(f[i], 0.07));
        shadeDraw.push(() => line(pts, W0 * 0.08));
      }
      lightDraw.push(() => blob(lerpP(f[10], f[168], 0.5), W0 * 0.12, Hf * 0.07, ang));
    } else if (key === 'ctNeck') {
      const pts = [172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397].map((i) => mv(f[i], 0, 0.08));
      shadeDraw.push(() => line(pts, W0 * 0.14));
    } else if (key === 'ctGlow') {
      lightDraw.push(() => line([lerpP(f[168], f[4], 0.1), lerpP(f[168], f[4], 0.8)], W0 * 0.035));
      lightDraw.push(() => blob(lerpP(f[10], f[168], 0.5), W0 * 0.1, Hf * 0.06, ang));
      lightDraw.push(() => blob(mv(f[152], 0, -0.06), W0 * 0.06, Hf * 0.035, ang));
      for (const [lo, cor] of [[145, 33], [374, 263]]) lightDraw.push(() => blob(mv(lerpP(f[lo], f[cor], 0.3), 0, 0.06), W0 * 0.055, Hf * 0.03, ang));
    }
  }
  const br = Math.max(2, fwMax * 0.035);
  shadeDraw.forEach((fn) => fn());
  const s = shadeDraw.length ? take(br, key === 'ctNeck' ? onNeck : onSkin) : null;
  lightDraw.forEach((fn) => fn());
  const l = lightDraw.length ? take(br * 0.8, onSkin) : null;
  return (S.ctCache[key] = { s, l });
}

// ---------------- Xóa râu ----------------
// Tìm sợi râu/chân râu (chấm tối nhỏ hơn da xung quanh) trong vùng râu, thay bằng màu da giữa các sợi,
// rồi kéo tông màu cả vùng (vệt xanh/thâm của râu cạo) về gần màu da má. Giữ lại vân da.
function beardTarget() {
  if (S.beardFor === S.work && S.beardT !== undefined) return S.beardT;
  S.beardFor = S.work; S.beardT = null;
  const { W, H } = S, m = S.masks.beard, d = S.work.data, fw = S.faceW || S.maxSide / 5;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0, i = y * W; x < W; x++, i++) if (m[i] > 0.01) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const pad = Math.round(fw * 0.12);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, nn = w * h;
  const R0 = new Float32Array(nn), G0 = new Float32Array(nn), B0 = new Float32Array(nn), L0 = new Float32Array(nn);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = y * w + x, j = ((y + y0) * W + x + x0) * 4;
    R0[q] = d[j]; G0[q] = d[j + 1]; B0[q] = d[j + 2]; L0[q] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  }
  const r1 = Math.max(2, Math.round(fw / 45));
  // lần 1: chỗ nào tối hơn xung quanh là râu → trọng số thấp; lần 2: trung bình có trọng số = màu da giữa các sợi râu
  let Lb = blurPlane(L0, w, h, r1, 2);
  let Wt = new Float32Array(nn);
  for (let q = 0; q < nn; q++) Wt[q] = 1 - smoothstep(1, 9, Lb[q] - L0[q]);
  const wsum = (P0) => { const t = new Float32Array(nn); for (let q = 0; q < nn; q++) t[q] = P0[q] * Wt[q]; return blurPlane(t, w, h, r1 * 2, 2); };
  let den = blurPlane(Wt, w, h, r1 * 2, 2);
  const lb2 = wsum(L0);
  for (let q = 0; q < nn; q++) Wt[q] = 1 - smoothstep(1, 8, (den[q] > 1e-3 ? lb2[q] / den[q] : Lb[q]) - L0[q]);
  den = blurPlane(Wt, w, h, r1 * 2, 2);
  const TR = wsum(R0), TG = wsum(G0), TB = wsum(B0);
  const dark = new Float32Array(nn);
  for (let q = 0; q < nn; q++) {
    const dn = den[q] > 1e-3 ? den[q] : 1;
    TR[q] = den[q] > 1e-3 ? TR[q] / dn : R0[q]; TG[q] = den[q] > 1e-3 ? TG[q] / dn : G0[q]; TB[q] = den[q] > 1e-3 ? TB[q] / dn : B0[q];
    dark[q] = 1 - Wt[q];
  }
  // màu da tham chiếu: gò má hai bên
  let sr = 0, sg = 0, sb = 0, c = 0;
  for (const f of S.faces) for (const li of [50, 280, 101, 330]) {
    const cx = f[li].x, cy = f[li].y, rr = fw * 0.05;
    for (let y = Math.max(0, Math.round(cy - rr)); y <= Math.min(H - 1, Math.round(cy + rr)); y++)
      for (let x = Math.max(0, Math.round(cx - rr)); x <= Math.min(W - 1, Math.round(cx + rr)); x++) {
        const i = y * W + x, j = i * 4;
        if (S.masks.skin[i] < 0.7) continue;
        sr += d[j]; sg += d[j + 1]; sb += d[j + 2]; c++;
      }
  }
  const lowR = blurPlane(TR, w, h, Math.round(fw / 10), 2), lowG = blurPlane(TG, w, h, Math.round(fw / 10), 2), lowB = blurPlane(TB, w, h, Math.round(fw / 10), 2);
  const K = new Float32Array(nn);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = y * w + x, mm = m[(y + y0) * W + x + x0];
    K[q] = mm * (0.5 + 0.5 * dark[q]);
    // giữ vân da (phần chi tiết nhỏ của chỗ không phải râu)
    const keep = (1 - dark[q]) * 0.55;
    let tr = TR[q] + (R0[q] - TR[q]) * keep, tg = TG[q] + (G0[q] - TG[q]) * keep, tb = TB[q] + (B0[q] - TB[q]) * keep;
    if (c) { tr += (sr / c - lowR[q]) * 0.5; tg += (sg / c - lowG[q]) * 0.5; tb += (sb / c - lowB[q]) * 0.5; }
    TR[q] = tr; TG[q] = tg; TB[q] = tb;
  }
  S.beardT = { x0, y0, w, h, R: TR, G: TG, B: TB, K };
  return S.beardT;
}

// ---------------- Lớp chỉnh màu / da ----------------
function computeAdj() {
  const { W, H, masks } = S, n = W * H;
  const src = S.work.data, out = S.adj.data;
  const sm = (P.smooth / 100) * 0.85, wh = P.whiten / 100;
  if (sm > 0 && !S.blur) S.blur = blurRGB(S.work, Math.max(2, Math.round(S.faceW / 50)));
  // lớp mờ rất nhẹ: phần chênh giữa ảnh và lớp này là vân da/lỗ chân lông, được giữ lại khi làm mịn
  if (sm > 0 && (!S.blurFine || S.blurFineFor !== S.work)) { S.blurFine = blurRGB(S.work, Math.max(1, Math.round(S.faceW / 150))); S.blurFineFor = S.work; }
  const BF = S.blurFine;
  const skin = masks && masks.skin;
  const tAmt = P.teeth / 100, teeth = masks && masks.teeth;
  const lAmt = P.lipAmt / 100, lips = masks && masks.lips;
  const eAmt = P.eyeAmt / 100, iris = masks && masks.iris;
  const hAmt = P.hairAmt / 100, hair = masks && masks.hair;
  const lipH = rgbToHsl(...hexToRgb(P.lipColor)), eyeH = rgbToHsl(...hexToRgb(P.eyeColor));
  const hLight = P.hairLight / 100;
  // màu nhuộm: độ sáng + sắc độ của màu đã chọn, so với độ sáng trung bình của tóc thật
  const hY = Math.max(6, (masks && masks.hairY) || 40);
  const hd = hexToRgb(P.hairColor);
  const hYdRef = Math.max(8, 0.299 * hd[0] + 0.587 * hd[1] + 0.114 * hd[2]);
  const hCb = -0.168736 * hd[0] - 0.331264 * hd[1] + 0.5 * hd[2], hCr = 0.5 * hd[0] - 0.418688 * hd[1] - 0.081312 * hd[2];
  // tóc đen nhuộm màu sáng (vàng, khói…) chỉ sáng lên tới mức tóc thật nhuộm được, không bị trắng bệch
  const hYd = Math.min(hY + (hYdRef - hY) * (hAmt > 0 ? 0.8 : 0), hY + 85) * (1 + hLight * 0.7);
  const hTex = hYd > hY * 1.3 ? 0.5 : 0.85, hTmax = hYd > hY * 1.3 ? 1.8 : 2.6;
  let HYB = null;
  if (hair && (hAmt > 0 || hLight) && hYd > hY * 1.5) {
    if (S.hairYBFor !== S.work) {
      const d = S.work.data, Yp = new Float32Array(n);
      for (let i = 0, j = 0; i < n; i++, j += 4) Yp[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
      S.hairYB = blurPlane(Yp, W, H, 3, 2); S.hairYBFor = S.work;
    }
    HYB = S.hairYB;
  }
  // xóa râu
  const bAmt = (P.beard || 0) / 100, BT = bAmt > 0 && masks && masks.beard ? beardTarget() : null;
  const tmp = [0, 0, 0];
  const BR = S.blur;
  // Màu trung bình quanh mỗi điểm da (để làm đều màu khi làm trắng)
  if (wh > 0 && skin && S.chromaFor !== S.work) {
    const d = S.work.data, cbP = new Float32Array(n), crP = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const r = d[j], g = d[j + 1], b = d[j + 2];
      cbP[i] = -0.168736 * r - 0.331264 * g + 0.5 * b;
      crP[i] = 0.5 * r - 0.418688 * g - 0.081312 * b;
    }
    const rad = Math.max(3, Math.round((S.faceW || S.maxSide / 6) / 25));
    S.chroma = [blurPlane(cbP, W, H, rad, 2), blurPlane(crP, W, H, rad, 2)];
    S.chromaFor = S.work;
  }
  const CH = S.chroma;
  // Tạo khối: gộp các kiểu có sẵn + nét cọ thành 2 lớp bóng / sáng
  let SH = null, LT = null;
  if (S.faces.length && masks && masks.skin) {
    for (const k of CT_KEYS) {
      const amt = P[k] / 100;
      if (!amt) continue;
      const m = contourMask(k);
      if (m.s) { if (!SH) SH = new Float32Array(n); for (let i = 0; i < n; i++) if (m.s[i]) SH[i] += (m.s[i] / 255) * amt; }
      if (m.l) { if (!LT) LT = new Float32Array(n); for (let i = 0; i < n; i++) if (m.l[i]) LT[i] += (m.l[i] / 255) * amt; }
    }
  }
  if (S.ctShade) { if (!SH) SH = new Float32Array(n); for (let i = 0; i < n; i++) SH[i] += S.ctShade[i] * 1.5; }
  if (S.ctLight) { if (!LT) LT = new Float32Array(n); for (let i = 0; i < n; i++) LT[i] += S.ctLight[i] * 1.4; }
  const tone = hexToRgb(P.ctTone), tm = (tone[0] + tone[1] + tone[2]) / 3 || 1;
  const tr = tone[0] / tm, tg = tone[1] / tm, tb = tone[2] / tm;
  const box = adjBox(SH, LT);
  out.set(src);
  if (!box) return;
  const [bx0, by0, bx1, by1] = box;
  for (let y = by0; y <= by1; y++) for (let x = bx0, i = y * W + bx0, j = i * 4; x <= bx1; x++, i++, j += 4) {
    let r = src[j], g = src[j + 1], b = src[j + 2];
    if (BT) {
      if (x >= BT.x0 && y >= BT.y0 && x < BT.x0 + BT.w && y < BT.y0 + BT.h) {
        const q = (y - BT.y0) * BT.w + (x - BT.x0), k = BT.K[q] * bAmt;
        if (k > 0.003) { r += (BT.R[q] - r) * k; g += (BT.G[q] - g) * k; b += (BT.B[q] - b) * k; }
      }
    }
    const ms = skin ? skin[i] : 0;
    if (ms > 0.01) {
      if (sm > 0) {
        // Làm mịn kiểu da thật (tách tần số): làm đều các mảng loang, vết thâm, sần ở cỡ vừa,
        // nhưng giữ lại vân da nhỏ (lỗ chân lông) nên da không bị bệt, mờ như sương.
        const br = BR[0][i], bg = BR[1][i], bb = BR[2][i];
        const diff = Math.abs((r + g + b) - (br + bg + bb)) / 765;
        const k = sm * ms * (1 - smoothstep(0.05, 0.17, diff));
        const keep = 0.9 - 0.2 * sm; // mức giữ vân da: 90% khi nhẹ, ~75% khi mạnh nhất
        const dr = (r - BF[0][i]) * keep, dg = (g - BF[1][i]) * keep, db = (b - BF[2][i]) * keep;
        r += (br + dr - r) * k; g += (bg + dg - g) * k; b += (bb + db - b) * k;
      }
      if (wh > 0) {
        // Làm sáng da kiểu tự nhiên: tăng độ sáng theo đường cong, giữ nguyên độ hồng hào,
        // làm đều màu (bớt vết đỏ, thâm). Không kéo về trắng xám.
        const k = wh * ms;
        let cb = -0.168736 * r - 0.331264 * g + 0.5 * b, cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
        // (mức 100 tương đương Hypic: sáng thêm khoảng 18/255, giữ nguyên tông màu da)
        cb += (CH[0][i] - cb) * k * 0.35; cr += (CH[1][i] - cr) * k * 0.35;
        const y = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        const Y = (1 - Math.pow(1 - clamp(y, 0, 1), 1 + 0.27 * k)) * 255;
        r = Y + 1.402 * cr; g = Y - 0.344136 * cb - 0.714136 * cr; b = Y + 1.772 * cb;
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
    if (hair && hair[i] > 0.01 && (hAmt > 0 || hLight)) {
      // Nhuộm tóc như thật: giữ nguyên độ sáng/tối của từng sợi tóc (vân tóc, bóng sáng),
      // chỉ đổi tông màu; chỗ tối/sáng gắt thì màu nhạt dần như tóc nhuộm thật.
      const Y = 0.299 * r + 0.587 * g + 0.114 * b;
      // khi làm sáng tóc tối, dùng độ sáng đã làm mịn nhẹ để không lộ nhiễu/ô vuông của ảnh nén
      const Yu = HYB ? Y * 0.35 + HYB[i] * 0.65 : Y;
      const t = clamp(Yu / hY, 0.25, hTmax);
      const Yt = clamp(hYd * Math.pow(t, hTex), 0, 240);
      const cs = Math.min(1.15, Math.pow(Yt / hYdRef, 0.7)) * 0.7 * (1 - 0.6 * smoothstep(160, 240, Yt)) * smoothstep(2, 24, Yt);
      const cb0 = -0.168736 * r - 0.331264 * g + 0.5 * b, cr0 = 0.5 * r - 0.418688 * g - 0.081312 * b;
      const cb = hCb * cs * hAmt + cb0 * (1 - hAmt * 0.85), cr = hCr * cs * hAmt + cr0 * (1 - hAmt * 0.85);
      const Yn = Y + (Yt - Y) * Math.max(hAmt, hLight ? 1 : 0);
      // mép mặt nạ tóc hay lấn ra nền/da sáng: chỗ sáng hơn tóc nhiều thì không nhuộm
      const k = hair[i] * (1 - smoothstep(hY * 2.2 + 18, hY * 4 + 45, Y));
      r += (Yn + 1.402 * cr - r) * k; g += (Yn - 0.344136 * cb - 0.714136 * cr - g) * k; b += (Yn + 1.772 * cb - b) * k;
    }
    if (SH && SH[i] > 0.003) {
      // bóng: tối màu da tại chỗ (giữ đúng tông da), ngả nhẹ theo tông màu đã chọn
      const s = Math.min(1, SH[i]), lf = 1 - 0.3 * s, e = 0.45 * s;
      r *= lf * Math.pow(tr, e); g *= lf * Math.pow(tg, e); b *= lf * Math.pow(tb, e);
    }
    if (LT && LT[i] > 0.003) {
      const l = Math.min(1, LT[i]);
      r += (255 - r) * 0.26 * l; g += (255 - g) * 0.25 * l; b += (255 - b) * 0.22 * l;
    }
    out[j] = r; out[j + 1] = g; out[j + 2] = b; out[j + 3] = 255;
  }
}

// Khung bao các vùng có thể bị chỉnh màu (da, tóc, môi, mắt, râu, tạo khối): ngoài khung chỉ cần chép ảnh gốc
function adjBox(SH, LT) {
  const { W, H, masks } = S;
  if (!masks) return [0, 0, W - 1, H - 1];
  if (S.adjBoxFor !== masks) {
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    const list = [masks.skin, masks.hair, masks.lips, masks.teeth, masks.iris, masks.beard].filter(Boolean);
    for (let y = 0; y < H; y++) {
      const o = y * W;
      for (const M of list) {
        let a = -1, b = -1;
        for (let x = 0; x < W; x++) if (M[o + x] > 0.003) { a = x; break; }
        if (a < 0) continue;
        for (let x = W - 1; x >= a; x--) if (M[o + x] > 0.003) { b = x; break; }
        if (a < x0) x0 = a; if (b > x1) x1 = b; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    S.adjBoxV = x1 < 0 ? null : [x0, y0, x1, y1];
    S.adjBoxFor = masks;
  }
  // nét cọ tạo khối có thể nằm ngoài vùng da
  if (SH || LT) return [0, 0, W - 1, H - 1];
  return S.adjBoxV;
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

// ---------- Chỉnh dáng mặt ----------
// Cách làm: dời nhẹ các điểm trên viền mặt theo từng thanh chỉnh, giữ cố định mắt, mũi, miệng và một vòng
// điểm bên ngoài mặt, rồi nội suy mượt (thin-plate spline). Nhờ vậy mặt đổi dáng hài hòa, không bị móp
// hay gợn, và phông nền ở xa không bị kéo méo.
const FACE_ANCHORS = [33, 133, 263, 362, 159, 145, 386, 374, 70, 105, 107, 336, 334, 300, 168, 6, 1, 98, 327, 61, 291, 0, 17];

function solveLinear(A, B) {
  // Khử Gauss có chọn trụ. A: mảng các hàng (n x n), B: mảng các hàng (n x m). Trả về X (n x m).
  const n = A.length, m = B[0].length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    const d = A[c][c] || 1e-12;
    for (let r = c + 1; r < n; r++) {
      const k = A[r][c] / d;
      if (!k) continue;
      for (let j = c; j < n; j++) A[r][j] -= k * A[c][j];
      for (let j = 0; j < m; j++) B[r][j] -= k * B[c][j];
    }
  }
  const X = Array.from({ length: n }, () => new Array(m).fill(0));
  for (let r = n - 1; r >= 0; r--) {
    for (let j = 0; j < m; j++) {
      let s = B[r][j];
      for (let k = r + 1; k < n; k++) s -= A[r][k] * X[k][j];
      X[r][j] = s / (A[r][r] || 1e-12);
    }
  }
  return X;
}

// ctrl: [x, y, dx, dy] (điểm gốc trên ảnh và độ dời). Cộng trường lấy mẫu ngược vào FX/FY trong vùng elip.
function warpTPS(ctrl, C, RX, RY, right, down, scale) {
  const n = ctrl.length;
  // nút đặt tại vị trí đích, giá trị = đường lùi về điểm gốc
  const px = ctrl.map((c) => (c[0] + c[2] - C.x) / scale), py = ctrl.map((c) => (c[1] + c[3] - C.y) / scale);
  const U = (r2) => (r2 > 1e-12 ? r2 * Math.log(r2) * 0.5 : 0);
  const N = n + 3, A = [], B = [];
  for (let i = 0; i < n; i++) {
    const row = new Array(N).fill(0);
    for (let j = 0; j < n; j++) row[j] = U((px[i] - px[j]) ** 2 + (py[i] - py[j]) ** 2);
    row[i] += 1e-4;
    row[n] = 1; row[n + 1] = px[i]; row[n + 2] = py[i];
    A.push(row); B.push([-ctrl[i][2], -ctrl[i][3]]);
  }
  for (let k = 0; k < 3; k++) {
    const row = new Array(N).fill(0);
    for (let j = 0; j < n; j++) row[j] = k === 0 ? 1 : k === 1 ? px[j] : py[j];
    A.push(row); B.push([0, 0]);
  }
  const X = solveLinear(A, B);
  const { W, H, FX, FY } = S;
  const ex = Math.sqrt((RX * right.x) ** 2 + (RY * down.x) ** 2) * 1.15, ey = Math.sqrt((RX * right.y) ** 2 + (RY * down.y) ** 2) * 1.15;
  const x0 = Math.max(0, Math.floor(C.x - ex)), x1 = Math.min(W - 1, Math.ceil(C.x + ex));
  const y0 = Math.max(0, Math.floor(C.y - ey)), y1 = Math.min(H - 1, Math.ceil(C.y + ey));
  if (x1 <= x0 || y1 <= y0) return;
  const step = Math.max(2, Math.round(scale / 32));
  const gw = Math.ceil((x1 - x0) / step) + 2, gh = Math.ceil((y1 - y0) / step) + 2;
  const GX = new Float32Array(gw * gh), GY = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const x = x0 + gx * step, y = y0 + gy * step;
    const lx = x - C.x, ly = y - C.y;
    const e = Math.sqrt(((lx * right.x + ly * right.y) / RX) ** 2 + ((lx * down.x + ly * down.y) / RY) ** 2);
    const fall = 1 - smoothstep(0.86, 1.12, e);
    if (fall <= 0) continue;
    const qx = lx / scale, qy = ly / scale;
    let vx = X[n][0] + X[n + 1][0] * qx + X[n + 2][0] * qy, vy = X[n][1] + X[n + 1][1] * qx + X[n + 2][1] * qy;
    for (let j = 0; j < n; j++) {
      const u = U((qx - px[j]) ** 2 + (qy - py[j]) ** 2);
      vx += X[j][0] * u; vy += X[j][1] * u;
    }
    GX[gy * gw + gx] = vx * fall; GY[gy * gw + gx] = vy * fall;
  }
  for (let y = y0; y <= y1; y++) {
    const fy = (y - y0) / step, iy = Math.min(gh - 2, fy | 0), ty = fy - iy;
    for (let x = x0; x <= x1; x++) {
      const fx = (x - x0) / step, ix = Math.min(gw - 2, fx | 0), tx = fx - ix;
      const a = iy * gw + ix, b = a + gw;
      const vx = (GX[a] * (1 - tx) + GX[a + 1] * tx) * (1 - ty) + (GX[b] * (1 - tx) + GX[b + 1] * tx) * ty;
      const vy = (GY[a] * (1 - tx) + GY[a + 1] * tx) * (1 - ty) + (GY[b] * (1 - tx) + GY[b + 1] * tx) * ty;
      if (!vx && !vy) continue;
      const i = y * W + x;
      FX[i] += vx; FY[i] += vy;
    }
  }
  S.fieldEmpty = false;
}

function faceOps(f) {
  const W = dist(f[234], f[454]), Hf = dist(f[10], f[152]);
  const down = unit(f[10], f[152]), right = { x: down.y, y: -down.x };
  const O = f[168];
  const loc = (p) => ({
    u: ((p.x - O.x) * right.x + (p.y - O.y) * right.y) / W,
    v: ((p.x - f[10].x) * down.x + (p.y - f[10].y) * down.y) / Hf,
  });
  const g = (x, m, s) => Math.exp(-((x - m) ** 2) / (2 * s * s));
  const k50 = (k) => P[k] / 50;
  let slimLow = k50('slimLow'), jaw = k50('jaw'), cheek = k50('cheekbone'), temple = k50('temple');
  let width = k50('faceWidth'), chinW = k50('chinW'), chinL = k50('chin'), fore = k50('forehead');
  const small = k50('faceSmall'), jowl = P.jowl / 100;
  const a = P.faceSlim / 100;
  if (a > 0) {
    if (P.faceStyle === 'vline') { slimLow += 0.45 * a; jaw += 0.7 * a; chinW += 0.9 * a; chinL += 0.2 * a; }
    else if (P.faceStyle === 'angular') { slimLow += 0.5 * a; cheek += 0.15 * a; chinW += 0.4 * a; jaw += 0.1 * a; }
    else { slimLow += 0.55 * a; jaw += 0.35 * a; cheek += 0.15 * a; }
  }
  const side = P.faceSide;
  const sideW = (u) => (side === 'both' ? 1 : side === 'left' ? (u < -0.04 ? 1 : u < 0.04 ? 0.5 : 0) : (u > 0.04 ? 1 : u > -0.04 ? 0.5 : 0));
  if (slimLow || jaw || cheek || temple || width || chinW || chinL || fore || small || jowl) {
    const ctrl = [];
    const lim = W * 0.12;
    const add = (p, du, dv, sw = 1) => {
      let dx = (du * W * right.x + dv * Hf * down.x) * sw, dy = (du * W * right.y + dv * Hf * down.y) * sw;
      const m = Math.hypot(dx, dy);
      if (m > lim) { dx *= lim / m; dy *= lim / m; }
      ctrl.push([p.x, p.y, dx, dy]);
    };
    for (const i of OVAL) {
      const { u, v } = loc(f[i]);
      let du = 0, dv = 0;
      du -= width * 0.09 * u * smoothstep(0.2, 0.4, v) * (1 - smoothstep(0.85, 1, v));
      du -= slimLow * 0.11 * u * smoothstep(0.45, 0.75, v);
      du -= jaw * 0.13 * u * g(v, 0.8, 0.09);
      du -= cheek * 0.08 * u * g(v, 0.52, 0.09);
      du -= temple * 0.07 * u * g(v, 0.25, 0.08);
      du -= chinW * 0.2 * u * smoothstep(0.86, 0.97, v);
      du -= jowl * 0.03 * u * g(v, 0.8, 0.09);
      dv -= jowl * 0.015 * smoothstep(0.75, 0.97, v);
      dv += chinL * 0.055 * g(u, 0, 0.13) * smoothstep(0.82, 0.97, v);
      dv -= fore * 0.05 * (1 - smoothstep(0.02, 0.18, v));
      du -= small * 0.08 * u; dv -= small * 0.08 * (v - 0.55);
      add(f[i], du, dv, sideW(u));
    }
    // mắt, mũi, miệng: đứng yên (chỉ co giãn khi chỉnh Mặt nhỏ)
    for (const i of FACE_ANCHORS) {
      const { u, v } = loc(f[i]);
      add(f[i], -small * 0.08 * u, -small * 0.08 * (v - 0.55));
    }
    // xóa nọng: kéo phần thịt dưới cằm và dọc dưới viền hàm lên sát vào hàm, để đường hàm–cổ gọn và rõ
    // (điểm đặt ra phía ngoài viền hàm theo hướng vuông góc với viền, để không chồng lên điểm viền → không gợn)
    if (jowl || chinL) {
      const Cf = lerpP(f[10], f[152], 0.45);
      for (const i of OVAL) {
        const { u, v } = loc(f[i]);
        if (v < 0.66) continue;
        const w = smoothstep(0.66, 0.92, v);
        const n = unit(Cf, f[i]);
        for (const [off, k] of [[0.07, 1], [0.15, 0.55]]) {
          const p = { x: f[i].x + n.x * Hf * off, y: f[i].y + n.y * Hf * off };
          add(p, -jowl * 0.03 * u * w * k, (-jowl * 0.055 + chinL * 0.03) * w * k, sideW(u));
        }
      }
    }
    // vòng neo bên ngoài mặt: không dời
    const C = lerpP(f[10], f[152], 0.5);
    const RX = W * 0.85, RY = Hf * 0.82;
    for (let k = 0; k < 28; k++) {
      const t = (k / 28) * Math.PI * 2, cx = Math.cos(t) * RX, cy = Math.sin(t) * RY;
      ctrl.push([C.x + right.x * cx + down.x * cy, C.y + right.y * cx + down.y * cy, 0, 0]);
    }
    warpTPS(ctrl, C, RX, RY, right, down, W);
  }
  const nw = dist(f[98], f[327]) || W * 0.25;
  const nc = lerpP(f[98], f[327], 0.5);
  const nl = P.noseLift / 100;
  if (nl > 0) {
    addScale(nc, nw * 0.95, nw * 0.6, nl * 0.22, 0, down);
    addMove(f[4], nw * 0.65, -down.x * nl * nw * 0.08, -down.y * nl * nw * 0.08);
    addScale(f[6], nw * 0.5, Hf * 0.2, nl * 0.1, 0, down);
  }
  if (P.noseWidth) addScale(nc, nw * 0.95, nw * 0.6, (P.noseWidth / 50) * 0.25, 0, down);
  if (P.noseTip) addMove(f[4], nw * 0.65, -down.x * (P.noseTip / 50) * nw * 0.14, -down.y * (P.noseTip / 50) * nw * 0.14);
  if (P.eyeSize && f.length >= 478) {
    const ew = dist(f[33], f[133]);
    for (const c of [468, 473]) addScale(f[c], ew * 0.8, ew * 0.65, -(P.eyeSize / 50) * 0.18, -(P.eyeSize / 50) * 0.18, down);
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
  // khung bao vùng thật sự bị dời (để khi vẽ chỉ tính lại phần đó).
  // Khóa nền không làm ở đây nữa: khi vẽ, người đã chỉnh được đặt lên phông nền gốc đứng yên (xem render).
  findFieldBox();
  computeBands();
}

// Phông nền "sạch" để khóa nền: lấy ảnh gốc, xóa người đi rồi lấp bằng màu nền xung quanh
// (kéo-đẩy theo tầng: lấp từ mép vào, mượt và nhanh). Chỉ dùng ở chỗ người bị thu vào để lộ nền.
function bgPlate() {
  if (S.plateFor === S.work && S.platePerson === S.person) return S.plate;
  const { W, H } = S, n = W * H, d = S.work.data, P0 = S.person;
  const pb = blurPlane(P0, W, H, Math.max(2, Math.round(S.maxSide * 0.006)), 2);
  // các tầng: tổng màu đã nhân trọng số + trọng số (trọng số ≤ 1)
  let w = W, h = H;
  let R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n), Wt = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const a = 1 - smoothstep(0.04, 0.25, Math.max(P0[i], pb[i] * 1.6));
    Wt[i] = a; R[i] = d[j] * a; G[i] = d[j + 1] * a; B[i] = d[j + 2] * a;
  }
  const levels = [{ w, h, R, G, B, Wt }];
  while (w > 4 || h > 4) {
    const nw = Math.max(1, (w + 1) >> 1), nh = Math.max(1, (h + 1) >> 1), m = nw * nh;
    const R2 = new Float32Array(m), G2 = new Float32Array(m), B2 = new Float32Array(m), W2 = new Float32Array(m);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = y * w + x, t = (y >> 1) * nw + (x >> 1);
      R2[t] += R[s]; G2[t] += G[s]; B2[t] += B[s]; W2[t] += Wt[s];
    }
    for (let t = 0; t < m; t++) if (W2[t] > 1) { const k = 1 / W2[t]; R2[t] *= k; G2[t] *= k; B2[t] *= k; W2[t] = 1; }
    w = nw; h = nh; R = R2; G = G2; B = B2; Wt = W2;
    levels.push({ w, h, R, G, B, Wt });
  }
  // tầng trên cùng: màu = tổng / trọng số
  let top = levels[levels.length - 1];
  let CR = new Float32Array(top.w * top.h), CG = new Float32Array(CR.length), CB = new Float32Array(CR.length);
  for (let t = 0; t < CR.length; t++) { const k = top.Wt[t] > 1e-6 ? 1 / top.Wt[t] : 0; CR[t] = top.R[t] * k; CG[t] = top.G[t] * k; CB[t] = top.B[t] * k; }
  for (let l = levels.length - 2; l >= 0; l--) {
    const L = levels[l], up = levels[l + 1], m = L.w * L.h;
    const NR = new Float32Array(m), NG = new Float32Array(m), NB = new Float32Array(m);
    for (let y = 0; y < L.h; y++) {
      const fy = Math.min(up.h - 1, Math.max(0, (y - 0.5) / 2)), y0 = Math.min(up.h - 1, fy | 0), y1 = Math.min(up.h - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < L.w; x++) {
        const fx = Math.min(up.w - 1, Math.max(0, (x - 0.5) / 2)), x0 = Math.min(up.w - 1, fx | 0), x1 = Math.min(up.w - 1, x0 + 1), tx = fx - x0;
        const a = y0 * up.w + x0, b = y0 * up.w + x1, c = y1 * up.w + x0, e = y1 * up.w + x1;
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        const s = y * L.w + x, k = 1 - L.Wt[s];
        NR[s] = L.R[s] + k * (CR[a] * w00 + CR[b] * w10 + CR[c] * w01 + CR[e] * w11);
        NG[s] = L.G[s] + k * (CG[a] * w00 + CG[b] * w10 + CG[c] * w01 + CG[e] * w11);
        NB[s] = L.B[s] + k * (CB[a] * w00 + CB[b] * w10 + CB[c] * w01 + CB[e] * w11);
      }
    }
    CR = NR; CG = NG; CB = NB;
  }
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0, j = 0; i < n; i++, j += 4) { out[j] = CR[i]; out[j + 1] = CG[i]; out[j + 2] = CB[i]; out[j + 3] = 255; }
  S.plate = out; S.plateFor = S.work; S.platePerson = S.person;
  return out;
}
function findFieldBox() {
  const { W, H } = S;
  S.fieldBox = null;
  if (!S.fieldEmpty) {
    const FX = S.FX, FY = S.FY;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) {
      const o = y * W;
      let a = -1;
      for (let x = 0; x < W; x++) if (FX[o + x] > 0.01 || FX[o + x] < -0.01 || FY[o + x] > 0.01 || FY[o + x] < -0.01) { a = x; break; }
      if (a < 0) continue;
      let b = a;
      for (let x = W - 1; x > a; x--) if (FX[o + x] > 0.01 || FX[o + x] < -0.01 || FY[o + x] > 0.01 || FY[o + x] < -0.01) { b = x; break; }
      if (a < x0) x0 = a; if (b > x1) x1 = b; if (y < y0) y0 = y; y1 = y;
    }
    if (x1 < 0) S.fieldEmpty = true; else S.fieldBox = [x0, y0, x1, y1];
  }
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

// ---------------- Kéo giãn thủ công (Body → Kéo giãn) ----------------
// Hai vạch song song chọn vùng; kéo thanh để kéo dài (+) hoặc thu ngắn (−) đúng vùng đó.
// Vạch xoay được theo góc bất kỳ. Mỗi lần kéo giãn xong, khi chọn vùng mới thì lần trước được giữ lại
// (P.msList), nên có thể kéo dài chân rồi thu ngắn thân… Mỗi cột (hoặc hàng) ảnh chỉ co giãn theo một trục
// nên không bị lem ở mép ảnh.
const MS_KEYS = new Set(['msAmt', 'msList', 'msCx', 'msCy', 'msH', 'msAng', 'lockHead']);
const msF = (amt) => (amt >= 0 ? (amt / 100) * 0.6 : (amt / 100) * 0.4);
function msAxis(ang) {
  const r = (ang * Math.PI) / 180;
  let nx = -Math.sin(r), ny = Math.cos(r);
  const vert = Math.abs(ny) >= Math.abs(nx);
  if (vert ? ny < 0 : nx < 0) { nx = -nx; ny = -ny; }
  return { nx, ny, vert, den: vert ? ny : nx, dx: -ny, dy: nx };
}
const msG = (st, t) => (t < st.ta ? 0 : t < st.tb ? (t - st.ta) * st.f : (st.tb - st.ta) * st.f);
function msInvT(st, u) {
  const L = st.tb - st.ta;
  if (u < st.ta) return u;
  if (u < st.tb + L * st.f) return st.ta + (u - st.ta) / (1 + st.f);
  return u - L * st.f;
}
// điểm trước kéo giãn -> sau kéo giãn
function msFwdPt(st, p) {
  const s = msG(st, p.x * st.nx + p.y * st.ny) / st.den;
  return st.vert ? { x: p.x, y: p.y + s - st.off } : { x: p.x + s - st.off, y: p.y };
}
// điểm sau kéo giãn -> trước kéo giãn
function msInvPt(st, q) {
  const Q = st.vert ? { x: q.x, y: q.y + st.off } : { x: q.x + st.off, y: q.y };
  const s = msG(st, msInvT(st, Q.x * st.nx + Q.y * st.ny)) / st.den;
  return st.vert ? { x: Q.x, y: Q.y - s } : { x: Q.x - s, y: Q.y };
}
// Tính các lần kéo giãn (đã giữ + đang chỉnh) cho ảnh kích thước inW × inH
function msResolve(inW, inH) {
  const list = P.msList.slice();
  if (P.msAmt && P.msH > 0) list.push({ cx: P.msCx, cy: P.msCy, h: P.msH, ang: P.msAng, amt: P.msAmt, lock: P.lockHead });
  const res = [];
  let pts = null;
  if (list.some((s) => s.lock) && S.faces.length) pts = S.faces.flatMap((f) => OVAL.map((i) => ({ x: f[i].x, y: yFwd(f[i].y) })));
  for (const s of list) {
    const ax = msAxis(s.ang), t0 = s.cx * ax.nx + s.cy * ax.ny;
    const st = { ...ax, ta: t0 - s.h, tb: t0 + s.h, f: msF(s.amt), off: 0, inW, inH };
    if (s.lock && pts) {
      // Khóa đầu: bỏ phần đầu (mặt + tóc) ra khỏi vùng kéo giãn
      let fa = Infinity, fb = -Infinity;
      for (const p of pts) { const t = p.x * ax.nx + p.y * ax.ny; if (t < fa) fa = t; if (t > fb) fb = t; }
      const m = (fb - fa) * 0.3; fa -= m; fb += m * 0.5;
      if (fa < st.tb && fb > st.ta) {
        const A = Math.min(st.tb, fa) - st.ta, B = st.tb - Math.max(st.ta, fb);
        if (A >= B) st.tb = st.ta + Math.max(0, A); else st.ta = st.tb - Math.max(0, B);
        if (st.tb - st.ta < 4) st.f = 0;
      }
    }
    // cắt bỏ phần mép không có ảnh (khi vạch nghiêng)
    if (st.vert) {
      const y = (x, yy) => yy + msG(st, x * st.nx + yy * st.ny) / st.den;
      const a = Math.ceil(Math.max(y(0, 0), y(inW - 1, 0)) - 1e-6), b = Math.floor(Math.min(y(0, inH - 1), y(inW - 1, inH - 1)) + 1e-6);
      st.off = a; st.outW = inW; st.outH = Math.max(16, b - a + 1);
    } else {
      const x = (xx, yy) => xx + msG(st, xx * st.nx + yy * st.ny) / st.den;
      const a = Math.ceil(Math.max(x(0, 0), x(0, inH - 1)) - 1e-6), b = Math.floor(Math.min(x(inW - 1, 0), x(inW - 1, inH - 1)) + 1e-6);
      st.off = a; st.outH = inH; st.outW = Math.max(16, b - a + 1);
    }
    res.push(st);
    if (pts) pts = pts.map((p) => msFwdPt(st, p));
    inW = st.outW; inH = st.outH;
  }
  return res;
}
function msApply(img, st, k) {
  const { width: W, height: H } = img, oW = st.outW, oH = st.outH;
  S.msBuf = S.msBuf || [];
  let out = S.msBuf[k];
  if (!out || out.width !== oW || out.height !== oH) out = S.msBuf[k] = new ImageData(oW, oH);
  const A = img.data, O = out.data, { nx, ny, den, off } = st;
  if (st.vert) {
    for (let oy = 0; oy < oH; oy++) {
      const Y = oy + off;
      for (let x = 0; x < oW; x++) {
        const tp = msInvT(st, x * nx + Y * ny);
        const sy = clamp(Y - msG(st, tp) / den, 0, H - 1.001), y0 = sy | 0, fy = sy - y0;
        const a = (y0 * W + x) * 4, b = a + W * 4, o = (oy * oW + x) * 4;
        O[o] = A[a] + (A[b] - A[a]) * fy; O[o + 1] = A[a + 1] + (A[b + 1] - A[a + 1]) * fy;
        O[o + 2] = A[a + 2] + (A[b + 2] - A[a + 2]) * fy; O[o + 3] = 255;
      }
    }
  } else {
    for (let y = 0; y < oH; y++) {
      for (let ox = 0; ox < oW; ox++) {
        const X = ox + off, tp = msInvT(st, X * nx + y * ny);
        const sx = clamp(X - msG(st, tp) / den, 0, W - 1.001), x0 = sx | 0, fx = sx - x0;
        const a = (y * W + x0) * 4, o = (y * oW + ox) * 4;
        O[o] = A[a] + (A[a + 4] - A[a]) * fx; O[o + 1] = A[a + 1] + (A[a + 5] - A[a + 1]) * fx;
        O[o + 2] = A[a + 2] + (A[a + 6] - A[a + 2]) * fx; O[o + 3] = 255;
      }
    }
  }
  return out;
}
// ảnh hiển thị -> ảnh trước mọi lần kéo giãn thủ công
function msToPre(p) {
  const res = S.msRes || [];
  for (let k = res.length - 1; k >= 0; k--) p = msInvPt(res[k], p);
  return p;
}
// Đặt vùng mặc định: từ hông xuống mắt cá (nếu nhận ra dáng người), không thì giữa ảnh
function msEnsureBand() {
  if (P.msH > 0 || !S.src) return;
  const w = cv.width || S.W, h = cv.height || S.H;
  let a = h * 0.5, b = h * 0.8;
  const p = S.pose;
  if (p && !P.msList.length) {
    const hip = yFwd((p[23].y + p[24].y) / 2);
    const ank = p[27].v > 0.5 && p[28].v > 0.5 ? yFwd((p[27].y + p[28].y) / 2) : h * 0.95;
    if (ank - hip > h * 0.08) { a = hip + (ank - hip) * 0.1; b = Math.min(h - 2, ank); }
  }
  Object.assign(P, { msCx: w / 2, msCy: (a + b) / 2, msH: (b - a) / 2, msAng: 0 });
}
// Giữ lần kéo giãn đang chỉnh, để chọn vùng mới (vạch giữ đúng chỗ đang thấy trên ảnh)
function msCommit() {
  if (!P.msAmt) return;
  const res = msResolve(S.W, S.outH || S.H), st = res[res.length - 1], ax = msAxis(P.msAng);
  const c = { x: P.msCx, y: P.msCy };
  const a = msFwdPt(st, { x: c.x - ax.nx * P.msH, y: c.y - ax.ny * P.msH });
  const b = msFwdPt(st, { x: c.x + ax.nx * P.msH, y: c.y + ax.ny * P.msH });
  const ta = a.x * ax.nx + a.y * ax.ny, tb = b.x * ax.nx + b.y * ax.ny, cd = ((a.x + b.x) / 2) * ax.dx + ((a.y + b.y) / 2) * ax.dy;
  const tm = (ta + tb) / 2;
  P.msList = [...P.msList, { cx: P.msCx, cy: P.msCy, h: P.msH, ang: P.msAng, amt: P.msAmt, lock: P.lockHead }];
  Object.assign(P, { msAmt: 0, msCx: cd * ax.dx + tm * ax.nx, msCy: cd * ax.dy + tm * ax.ny, msH: Math.max(5, (tb - ta) / 2) });
}

// Lớp vẽ hai vạch + nút kéo lên trên ảnh (không vẽ vào ảnh nên không lẫn vào ảnh tải về)
const msOv = $('#msOv');
const ARW = '<path d="M0-6v12M-3-3.2L0-6.2 3-3.2M-3 3.2L0 6.2 3 3.2" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
const ROT = '<path d="M4.6-2.2A5 5 0 1 0 5 1.6" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><path d="M5.4-5.2v3.4H2" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
// góc xoay chữ luôn trong khoảng −90°…90° để chữ không bị lộn ngược
const msUpright = (a) => { while (a > 90) a -= 180; while (a <= -90) a += 180; return a; };
function drawMs() {
  if (S.tool !== 'stretch' || !S.src || S.compare || !P.msH) { msOv.style.display = 'none'; msOv.innerHTML = ''; S.msHit = null; return; }
  msOv.style.display = 'block';
  const { s, tx, ty } = S.view, nC = P.msList.length, res = S.msRes || [];
  const act = res.length > nC ? res[nC] : null;
  const ax = msAxis(P.msAng), c = { x: P.msCx, y: P.msCy }, h = P.msH;
  const fw = (p) => (act ? msFwdPt(act, p) : p);
  const sc = (p) => ({ X: tx + p.x * s, Y: ty + p.y * s });
  const L = 4 * Math.max(cv.width, cv.height);
  const ma = { x: c.x - ax.nx * h, y: c.y - ax.ny * h }, mb = { x: c.x + ax.nx * h, y: c.y + ax.ny * h };
  const ends = (m) => [fw({ x: m.x - ax.dx * L, y: m.y - ax.dy * L }), fw({ x: m.x + ax.dx * L, y: m.y + ax.dy * L })].map(sc);
  const [a1, a2] = ends(ma), [b1, b2] = ends(mb);
  const A = sc(fw(ma)), B = sc(fw(mb));
  // nút xoay: trên vạch dưới, lệch sang phải
  const off = Math.min(150, Math.max(70, cv.width * s * 0.3));
  const R = { X: B.X + ax.dx * off * Math.sign(ax.dx || 1), Y: B.Y + ax.dy * off * Math.sign(ax.dx || 1) };
  S.msHit = { a: A, b: B, r: R };
  const g = gesture && gesture.type === 'ms' ? gesture : null;
  const rotDeg = Math.atan2(ax.ny, ax.nx) * 180 / Math.PI - 90;
  const knob = (p, inner, rot) => `<g transform="translate(${p.X.toFixed(1)} ${p.Y.toFixed(1)})"><circle r="13" fill="rgba(30,30,34,0.78)" stroke="#fff" stroke-width="1.4"/><g transform="rotate(${rot.toFixed(1)})">${inner}</g></g>`;
  let svg = '';
  if (g && g.kind !== 'rot' || P.msAmt === 0 && !g) {
    const mid = { X: (A.X + B.X) / 2, Y: (A.Y + B.Y) / 2 };
    svg += `<polygon points="${a1.X},${a1.Y} ${a2.X},${a2.Y} ${b2.X},${b2.Y} ${b1.X},${b1.Y}" fill="rgba(0,0,0,${g ? 0.32 : 0.16})"/>`;
    if (g) svg += `<text x="${mid.X}" y="${mid.Y}" transform="rotate(${msUpright(Math.atan2(ax.dy, ax.dx) * 180 / Math.PI).toFixed(1)} ${mid.X} ${mid.Y})" text-anchor="middle" dominant-baseline="middle" class="mslbl">Phạm vi kéo giãn</text>`;
  }
  svg += `<line x1="${a1.X}" y1="${a1.Y}" x2="${a2.X}" y2="${a2.Y}" class="msln"/><line x1="${b1.X}" y1="${b1.Y}" x2="${b2.X}" y2="${b2.Y}" class="msln"/>`;
  svg += knob(A, ARW, rotDeg) + knob(B, ARW, rotDeg) + knob(R, ROT, 0);
  if (g && g.kind === 'rot') {
    const d = Math.round(P.msAng);
    svg += `<g transform="translate(${R.X + 22} ${R.Y})"><rect x="0" y="-11" width="${d < 0 ? 44 : 38}" height="22" rx="11" fill="#fff"/><text x="${d < 0 ? 22 : 19}" y="1" text-anchor="middle" dominant-baseline="middle" class="msdeg">${d}°</text></g>`;
  }
  msOv.innerHTML = svg;
}
function msDown(e) {
  const r = stage.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top, H = S.msHit;
  let kind = null;
  if (H) {
    let best = 30;
    for (const k of ['r', 'a', 'b']) { const d = Math.hypot(X - H[k].X, Y - H[k].Y); if (d < best) { best = d; kind = k === 'r' ? 'rot' : k; } }
  }
  const p = toCanvas(e);
  if (!kind && H) {
    // bấm vào giữa hai vạch: di chuyển cả vùng
    const ax = msAxis(P.msAng), nC = P.msList.length, res = S.msRes || [], act = res.length > nC ? res[nC] : null;
    const q = act ? msInvPt(act, p) : p, t = q.x * ax.nx + q.y * ax.ny, t0 = P.msCx * ax.nx + P.msCy * ax.ny;
    if (Math.abs(t - t0) < P.msH) kind = 'move';
  }
  if (!kind) { gesture = { type: 'pan', x: e.clientX, y: e.clientY }; return; }
  pushUndo();
  if (P.msAmt) { msCommit(); renderCtrl(); requestRender(); S.msRes = msResolve(S.W, S.outH || S.H); }
  gesture = { type: 'ms', kind, p0: p, c0: { x: P.msCx, y: P.msCy }, h0: P.msH, ang0: P.msAng };
  drawMs();
}
function msMove(e) {
  const g = gesture, p = toCanvas(e), ax = msAxis(g.ang0);
  if (g.kind === 'a' || g.kind === 'b') {
    const t0 = g.c0.x * ax.nx + g.c0.y * ax.ny, gap = 12 / S.view.s;
    let ta = t0 - g.h0, tb = t0 + g.h0;
    const tp = p.x * ax.nx + p.y * ax.ny;
    if (g.kind === 'a') ta = Math.min(tp, tb - gap); else tb = Math.max(tp, ta + gap);
    const cd = g.c0.x * ax.dx + g.c0.y * ax.dy, tm = (ta + tb) / 2;
    Object.assign(P, { msCx: cd * ax.dx + tm * ax.nx, msCy: cd * ax.dy + tm * ax.ny, msH: (tb - ta) / 2 });
  } else if (g.kind === 'move') {
    P.msCx = g.c0.x + p.x - g.p0.x; P.msCy = g.c0.y + p.y - g.p0.y;
  } else {
    const a0 = Math.atan2(g.p0.y - g.c0.y, g.p0.x - g.c0.x), a1 = Math.atan2(p.y - g.c0.y, p.x - g.c0.x);
    let ang = g.ang0 + ((a1 - a0) * 180) / Math.PI;
    while (ang >= 90) ang -= 180;
    while (ang < -90) ang += 180;
    if (Math.abs(ang) < 1.5) ang = 0;
    P.msAng = ang;
  }
  drawMs();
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
  const maskShow = (S.tool === 'erase' && S.objMask) || (S.tool === 'heal' && S.healMask) || null;
  const showMask = !!maskShow;
  if (!S.fieldEmpty || showMask) {
    if (!S.warped || S.warped.width !== W || S.warped.height !== H) S.warped = new ImageData(W, H);
    const A = S.adj.data, O = S.warped.data, FX = S.FX, FY = S.FY, M = maskShow;
    const empty = S.fieldEmpty;
    // Khóa nền: người đã chỉnh được đặt lên phông nền gốc đứng yên; chỗ người thu vào để lộ ra thì lấp bằng phông nền sạch
    const PM = !empty && P.lockBg && S.person ? S.person : null, PL = PM ? bgPlate() : null;
    // chỉ tính lại vùng bị dời; phần còn lại chép thẳng
    let X0 = 0, Y0 = 0, X1 = W - 1, Y1 = H - 1;
    if (!M && S.fieldBox) { [X0, Y0, X1, Y1] = S.fieldBox; O.set(A); }
    for (let y = Y0; y <= Y1; y++) {
      for (let x = X0, i = y * W + X0; x <= X1; x++, i++) {
        let sx = x, sy = y;
        if (!empty) { sx = clamp(x + FX[i], 0, W - 1.001); sy = clamp(y + FY[i], 0, H - 1.001); }
        const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
        const p00 = (y0 * W + x0) * 4, p10 = p00 + 4, p01 = p00 + W * 4, p11 = p01 + 4;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        const o = i * 4;
        let r = A[p00] * w00 + A[p10] * w10 + A[p01] * w01 + A[p11] * w11;
        let g = A[p00 + 1] * w00 + A[p10 + 1] * w10 + A[p01 + 1] * w01 + A[p11 + 1] * w11;
        let b = A[p00 + 2] * w00 + A[p10 + 2] * w10 + A[p01 + 2] * w01 + A[p11 + 2] * w11;
        if (PM) {
          const mv = Math.abs(FX[i]) + Math.abs(FY[i]);
          if (mv > 0.15) {
            const q = y0 * W + x0;
            const pm = PM[q] * w00 + PM[q + 1] * w10 + PM[q + W] * w01 + PM[q + W + 1] * w11; // người tại điểm lấy mẫu
            const pi = PM[i], bk = smoothstep(0.15, 1.2, mv) * (1 - pm);
            if (bk > 0.002) {
              // nền tại chỗ này: ảnh hiện tại nếu là nền, phông nền sạch nếu trước đó là người
              const br = A[o] * (1 - pi) + PL[o] * pi, bg = A[o + 1] * (1 - pi) + PL[o + 1] * pi, bb = A[o + 2] * (1 - pi) + PL[o + 2] * pi;
              r += (br - r) * bk; g += (bg - g) * bk; b += (bb - b) * bk;
            }
          }
        }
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
  S.msRes = msResolve(W, img.height);
  let hairDone = false;
  if (S.msRes.length) {
    if (P.hairStyle !== 'none' && S.faces.length) {
      // vẽ kiểu tóc trước rồi mới kéo giãn, để tóc giãn theo ảnh
      const sc = S.msScratch || (S.msScratch = document.createElement('canvas'));
      if (sc.width !== img.width || sc.height !== img.height) { sc.width = img.width; sc.height = img.height; }
      const sx = sc.getContext('2d', { willReadFrequently: true });
      sx.putImageData(img, 0, 0);
      for (const f of S.faces) drawHairstyle(sx, f, yFwd, { style: P.hairStyle, color: P.hsColor, scale: P.hsScale / 100, dx: P.hsX / 100, dy: P.hsY / 100 });
      img = sx.getImageData(0, 0, sc.width, sc.height);
      hairDone = true;
    }
    S.msRes.forEach((st, k) => { img = msApply(img, st, k); });
  }
  if (cv.width !== img.width || cv.height !== img.height) {
    cv.width = img.width; cv.height = img.height;
    // Kéo giãn làm ảnh dài/ngắn đi: thu phóng lại cho vừa khung để luôn thấy hai vạch
    if (S.tool === 'stretch') needFit = true;
  }
  ctx.putImageData(img, 0, 0);
  drawMs();
  if (!hairDone && P.hairStyle !== 'none' && S.faces.length) {
    for (const f of S.faces) {
      drawHairstyle(ctx, f, yFwd, { style: P.hairStyle, color: P.hsColor, scale: P.hsScale / 100, dx: P.hsX / 100, dy: P.hsY / 100 });
    }
  }
  if (needFit) { needFit = false; fitView(); }
}

// chỉ dùng khi chạy thử trên máy (localhost), không có tác dụng trên link chia sẻ
if (location.hostname === 'localhost') window.__rs = { S, get P() { return P; }, render, computeAdj, computeField, setParam, ACTIONS: () => ACTIONS };

// ---------------- Khung nhìn (phóng to / di chuyển) ----------------
function applyView() {
  const { s, tx, ty } = S.view;
  viewport.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
  cv.style.outlineWidth = 2 / s + 'px';
  cv.style.outlineOffset = 3 / s + 'px';
  $('#zoomVal').textContent = Math.round(s * 100) + '%';
  drawMs();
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
  p = msToPre(p);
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
  if (S.tool.startsWith('ct')) return (P.ctR / 1000) * S.maxSide;
  return 0;
}
function showCursor(e) {
  const r = brushRadius();
  // trên điện thoại chỉ hiện vòng tròn khi đang kéo (để thấy vùng ảnh hưởng dưới ngón tay)
  if (!r || !S.src || (e.pointerType === 'touch' && !(gesture && gesture.type === 'tool'))) { cursor.hidden = true; return; }
  const sr = stage.getBoundingClientRect();
  const d = r * 2 * S.view.s;
  cursor.hidden = false;
  cursor.style.width = cursor.style.height = d + 'px';
  cursor.style.transform = `translate(${e.clientX - sr.left - d / 2}px, ${e.clientY - sr.top - d / 2}px)`;
}

// Hiện vòng tròn chỗ vừa chạm (trên điện thoại ngón tay che mất chỗ đó)
function flashCursor(e) {
  const r = brushRadius();
  if (!r) return;
  const sr = stage.getBoundingClientRect(), d = r * 2 * S.view.s;
  cursor.hidden = false;
  cursor.style.width = cursor.style.height = d + 'px';
  cursor.style.transform = `translate(${e.clientX - sr.left - d / 2}px, ${e.clientY - sr.top - d / 2}px)`;
  clearTimeout(flashCursor.t);
  if (e.pointerType === 'touch') flashCursor.t = setTimeout(() => { cursor.hidden = true; }, 400);
}

stage.addEventListener('pointerdown', (e) => {
  if (!S.src) return;
  try { stage.setPointerCapture(e.pointerId); } catch {}
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    if (gesture && gesture.type === 'tool') endTool(true);
    const [a, b] = [...pointers.values()];
    gesture = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    return;
  }
  if (pointers.size > 2) return;
  if (S.tool === 'heal' && e.button === 0) {
    // Xóa mụn: chạm là xóa; nếu kéo đi thì chỉ di chuyển ảnh (để phóng to rồi dò từng chỗ)
    gesture = { type: 'healtap', x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false };
    return;
  }
  if (S.tool === 'stretch') { if (e.button === 0) msDown(e); else gesture = { type: 'pan', x: e.clientX, y: e.clientY }; return; }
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
  } else if (gesture.type === 'healtap') {
    if (!gesture.moved && Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) > 8) gesture.moved = true;
    if (gesture.moved) {
      S.view.tx += e.clientX - gesture.x; S.view.ty += e.clientY - gesture.y;
      applyView();
    }
    gesture.x = e.clientX; gesture.y = e.clientY;
  } else if (gesture.type === 'pan') {
    S.view.tx += e.clientX - gesture.x; S.view.ty += e.clientY - gesture.y;
    gesture.x = e.clientX; gesture.y = e.clientY;
    applyView();
  } else if (gesture.type === 'tool') moveTool(e);
  else if (gesture.type === 'ms') msMove(e);
});
const up = (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (e.pointerType === 'touch') cursor.hidden = true;
  if (gesture && gesture.type === 'tool') endTool(false, e);
  if (gesture && gesture.type === 'ms') { gesture = null; drawMs(); }
  if (gesture && gesture.type === 'healtap' && !gesture.moved && S.tool === 'heal') {
    const p = warpToSrc(outToWarp(toCanvas(e)));
    if (p.x >= 0 && p.y >= 0 && p.x < S.W && p.y < S.H) { healAt(p.x, p.y, brushRadius()); flashCursor(e); }
  }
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
  if (S.tool === 'heal') {
    gesture.healPts = [warpToSrc(gesture.last)];
  } else if (S.tool.startsWith('ct')) {
    pushUndo();
    const n = S.W * S.H;
    if (S.tool !== 'ctErase') {
      const k = S.tool === 'ctShade' ? 'ctShade' : 'ctLight';
      S[k] = S[k] ? Float32Array.from(S[k]) : new Float32Array(n);
    } else {
      if (S.ctShade) S.ctShade = Float32Array.from(S.ctShade);
      if (S.ctLight) S.ctLight = Float32Array.from(S.ctLight);
    }
    paintContour(warpToSrc(gesture.last));
  } else if (S.tool === 'erase') {
    pushUndo();
    if (!S.objMask) S.objMask = new Float32Array(S.W * S.H);
    else S.objMask = Float32Array.from(S.objMask);
    paintErase(warpToSrc(outToWarp(p)));
  } else if (S.tool === 'liquify') {
    pushUndo();
    const n = S.W * S.H;
    S.MX = S.MX ? Float32Array.from(S.MX) : new Float32Array(n);
    S.MY = S.MY ? Float32Array.from(S.MY) : new Float32Array(n);
    if (S.liqMode === 'push' || S.liqMode === 'fine') {
      // lưu trường dời lúc bắt đầu kéo: mỗi lần ngón tay di chuyển, tính lại từ trạng thái này
      gesture.a = gesture.last; gesture.bMX = Float32Array.from(S.MX); gesture.bMY = Float32Array.from(S.MY); gesture.box = null;
    } else {
      liquifyAt(gesture.last, null, 1);
    }
  }
}

// Kéo hình dạng kiểu Hypic: chỗ đặt ngón tay dính theo ngón tay như kéo một tấm cao su,
// vùng xung quanh co giãn mượt; kéo ngược lại thì trở về. Vùng ảnh hưởng tự nới rộng khi kéo xa
// để ảnh không bị gập hay kéo thành vệt.
function rubberDrag(p) {
  const g = gesture, { W, H } = S, MX = S.MX, MY = S.MY, bX = g.bMX, bY = g.bMY;
  const gain = S.liqMode === 'fine' ? 0.4 : 1, rb = brushRadius();
  let dx = (p.x - g.a.x) * gain, dy = (p.y - g.a.y) * gain;
  const raw = Math.hypot(dx, dy), Lm = rb * 0.9;
  // kéo gần: đi đúng theo tay; kéo xa: nặng dần (không kéo quá cỡ cọ, tránh rách/vệt ảnh)
  const dl = raw > 0 ? Lm * Math.tanh(raw / Lm) : 0;
  if (raw > 0) { dx *= dl / raw; dy *= dl / raw; }
  const R = Math.max(rb, dl * 1.8), R2 = R * R;
  // khôi phục vùng của lần trước
  if (g.box) {
    const [x0, y0, x1, y1] = g.box;
    for (let y = y0; y <= y1; y++) { const o = y * W; MX.set(bX.subarray(o + x0, o + x1 + 1), o + x0); MY.set(bY.subarray(o + x0, o + x1 + 1), o + x0); }
  }
  const ext = R + dl + 2;
  const x0 = Math.max(0, Math.floor(g.a.x - ext)), x1 = Math.min(W - 1, Math.ceil(g.a.x + ext));
  const y0 = Math.max(0, Math.floor(g.a.y - ext)), y1 = Math.min(H - 1, Math.ceil(g.a.y + ext));
  g.box = [x0, y0, x1, y1];
  if (dl < 0.05) { S.dirtyField = true; requestRender(); return; }
  const ax = g.a.x, ay = g.a.y;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    // tìm điểm gốc q sao cho q + d·w(q) = x (lặp điểm bất động, luôn hội tụ vì R ≥ 1.8·|d|)
    let qx = x, qy = y, w = 0;
    for (let it = 0; it < 6; it++) {
      const s2 = ((qx - ax) ** 2 + (qy - ay) ** 2) / R2;
      w = s2 < 1 ? (1 - s2) * (1 - s2) : 0;
      const nx = x - dx * w, ny = y - dy * w;
      if (Math.abs(nx - qx) + Math.abs(ny - qy) < 0.02) { qx = nx; qy = ny; break; }
      qx = nx; qy = ny;
    }
    if (w === 0 && qx === x && qy === y) continue;
    const sx = clamp(qx, 0, W - 1.001), sy = clamp(qy, 0, H - 1.001);
    const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, k = iy * W + ix;
    const mx = (bX[k] * (1 - fx) + bX[k + 1] * fx) * (1 - fy) + (bX[k + W] * (1 - fx) + bX[k + W + 1] * fx) * fy;
    const my = (bY[k] * (1 - fx) + bY[k + 1] * fx) * (1 - fy) + (bY[k + W] * (1 - fx) + bY[k + W + 1] * fx) * fy;
    const i = y * W + x;
    MX[i] = qx - x + mx; MY[i] = qy - y + my;
  }
  S.dirtyField = true;
  requestRender();
}
function moveTool(e) {
  const p = outToWarp(toCanvas(e));
  if (Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) > 6) gesture.moved = true;
  if (S.tool === 'heal' && gesture.healPts) {
    // vuốt để xóa: ghi lại đường vuốt, tô hồng để thấy chỗ sẽ xóa, nhả tay thì vá
    const r = brushRadius(), a = gesture.last;
    if (!S.healMask) { S.healMask = new Float32Array(S.W * S.H); paintMask(S.healMask, gesture.healPts[0], r); }
    const steps = Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.y - a.y) / (r * 0.35)));
    for (let k = 1; k <= steps; k++) paintMask(S.healMask, warpToSrc(lerpP(a, p, k / steps)), r);
    gesture.healPts.push(warpToSrc(p));
  } else if (S.tool.startsWith('ct')) {
    const a = gesture.last, steps = Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.y - a.y) / (brushRadius() * 0.25)));
    for (let k = 1; k <= steps; k++) paintContour(warpToSrc(lerpP(a, p, k / steps)));
  } else if (S.tool === 'erase') {
    const a = gesture.last, steps = Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.y - a.y) / (brushRadius() * 0.35)));
    for (let k = 1; k <= steps; k++) paintErase(warpToSrc(lerpP(a, p, k / steps)));
  } else if (S.tool === 'liquify') {
    if (S.liqMode === 'push' || S.liqMode === 'fine') rubberDrag(p);
    else {
      // phình to / thu nhỏ / khôi phục: tác dụng theo quãng đường di chuyển, không tự tăng khi giữ yên tay
      const a = gesture.last, dl = Math.hypot(p.x - a.x, p.y - a.y), r = brushRadius();
      const steps = Math.ceil(dl / (r * 0.25));
      for (let k = 1; k <= steps; k++) liquifyAt(lerpP(a, p, k / steps), null, Math.min(1, dl / steps / (r * 0.25)) * 0.6);
    }
  }
  gesture.last = p;
}
function endTool(cancel, e) {
  if (gesture.timer) clearInterval(gesture.timer);
  if (S.tool === 'heal') {
    if (!cancel && !gesture.moved && e) {
      const p = warpToSrc(outToWarp(toCanvas(e)));
      healAt(p.x, p.y, brushRadius());
    } else if (!cancel && gesture.moved && gesture.healPts) {
      healStroke(gesture.healPts, brushRadius());
    }
    if (S.healMask) { S.healMask = null; requestRender(); }
  }
  gesture = null;
}

// Vá dọc theo đường vuốt: vá lần lượt từng vòng tròn nối nhau để giữ kết cấu da
function healStroke(pts, r) {
  pushUndo();
  S.work = copyImage(S.work);
  const allow = S.masks && S.masks.skin;
  let last = null;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    if (last) {
      const d = Math.hypot(p.x - last.x, p.y - last.y), steps = Math.floor(d / (r * 0.8));
      for (let s = 1; s <= steps; s++) {
        const q = lerpP(last, p, (s * r * 0.8) / d);
        healCircle(S.work, q.x, q.y, r, allow);
      }
      if (steps) last = lerpP(last, p, (steps * r * 0.8) / d);
      if (k === pts.length - 1 && Math.hypot(p.x - last.x, p.y - last.y) > r * 0.3) healCircle(S.work, p.x, p.y, r, allow);
    } else { healCircle(S.work, p.x, p.y, r, allow); last = p; }
  }
  S.blur = null;
  S.dirtyAdj = true;
  requestRender();
}

// Cọ tạo khối: tô mềm, độ đậm không vượt quá mức đã chọn (tô chồng không bị loang đậm)
function paintContour(c) {
  const r = brushRadius(), { W, H } = S, op = P.ctOp / 100;
  const x0 = Math.max(0, Math.floor(c.x - r)), x1 = Math.min(W - 1, Math.ceil(c.x + r));
  const y0 = Math.max(0, Math.floor(c.y - r)), y1 = Math.min(H - 1, Math.ceil(c.y + r));
  const erase = S.tool === 'ctErase', M = S.tool === 'ctShade' ? S.ctShade : S.ctLight;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = Math.hypot(x - c.x, y - c.y) / r;
    if (d >= 1) continue;
    const f = 1 - smoothstep(0.15, 1, d), i = y * W + x;
    if (erase) {
      if (S.ctShade) S.ctShade[i] *= 1 - f;
      if (S.ctLight) S.ctLight[i] *= 1 - f;
    } else {
      const v = op * f;
      if (v > M[i]) M[i] += (v - M[i]) * 0.5;
    }
  }
  S.dirtyAdj = true;
  requestRender();
}

function paintMask(M, c, r) {
  const { W, H } = S;
  const x0 = Math.max(0, Math.floor(c.x - r)), x1 = Math.min(W - 1, Math.ceil(c.x + r));
  const y0 = Math.max(0, Math.floor(c.y - r)), y1 = Math.min(H - 1, Math.ceil(c.y + r));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = Math.hypot(x - c.x, y - c.y) / r;
    if (d < 1) { const i = y * W + x; M[i] = Math.max(M[i], 1 - smoothstep(0.75, 1, d)); }
  }
  requestRender();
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

// Kéo hình dạng kiểu Hypic: phần ảnh dưới ngón tay dính theo tay (trường dời được ghép nối tiếp,
// nên kéo dài vẫn mượt, không bị nhòe), chia nhỏ bước để không bị gập ảnh.
function pushAt(a, b, gain) {
  const r = brushRadius(), { W, H } = S, MX = S.MX, MY = S.MY;
  const tx = (b.x - a.x) * gain, ty = (b.y - a.y) * gain;
  const len = Math.hypot(tx, ty);
  if (len < 1e-3) return;
  const steps = Math.max(1, Math.ceil(len / (r * 0.06)));
  const r2 = r * r;
  for (let s = 1; s <= steps; s++) {
    const c = { x: a.x + (b.x - a.x) * (s - 0.5) / steps, y: a.y + (b.y - a.y) * (s - 0.5) / steps };
    const dx = tx / steps, dy = ty / steps;
    const pad = Math.ceil(Math.hypot(dx, dy)) + 2;
    const bx0 = Math.max(0, Math.floor(c.x - r) - pad), bx1 = Math.min(W - 1, Math.ceil(c.x + r) + pad);
    const by0 = Math.max(0, Math.floor(c.y - r) - pad), by1 = Math.min(H - 1, Math.ceil(c.y + r) + pad);
    const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
    if (bw < 2 || bh < 2) continue;
    const OX = new Float32Array(bw * bh), OY = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) { const o = (by0 + y) * W + bx0; OX.set(MX.subarray(o, o + bw), y * bw); OY.set(MY.subarray(o, o + bw), y * bw); }
    const x0 = Math.max(0, Math.floor(c.x - r)), x1 = Math.min(W - 1, Math.ceil(c.x + r));
    const y0 = Math.max(0, Math.floor(c.y - r)), y1 = Math.min(H - 1, Math.ceil(c.y + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d2 = ((x - c.x) ** 2 + (y - c.y) ** 2) / r2;
      if (d2 >= 1) continue;
      const i = y * W + x;
      const f = (1 - d2) ** 2;
      // giá trị mới = trường cũ tại điểm lùi lại + bước dời
      const sx = clamp(x - dx * f - bx0, 0, bw - 1.001), sy = clamp(y - dy * f - by0, 0, bh - 1.001);
      const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, k = iy * bw + ix;
      const mx = (OX[k] * (1 - fx) + OX[k + 1] * fx) * (1 - fy) + (OX[k + bw] * (1 - fx) + OX[k + bw + 1] * fx) * fy;
      const my = (OY[k] * (1 - fx) + OY[k + 1] * fx) * (1 - fy) + (OY[k + bw] * (1 - fx) + OY[k + bw + 1] * fx) * fy;
      MX[i] = mx - dx * f; MY[i] = my - dy * f;
    }
  }
  S.dirtyField = true;
  requestRender();
}

function liquifyAt(c, delta, amt = 1) {
  const r = brushRadius(), { W, H } = S, MX = S.MX, MY = S.MY;
  const st = (P.liqS / 100) * amt;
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

// Vùng được phép dò mụn: da (kể cả chỗ mụn khác màu), bỏ tóc
function blemRegion() {
  const { W, H, masks } = S, n = W * H;
  const rad = Math.max(3, Math.round((S.faceW || S.maxSide / 6) / 12));
  const wide = blurPlane(masks.skin, W, H, rad, 2);
  // Bỏ qua những chỗ tối tự nhiên dễ bị nhầm là mụn: lỗ mũi, cánh mũi, khóe miệng, nếp cười, khóe mắt
  const cut = [];
  for (const f of S.faces) {
    const w = dist(f[234], f[454]);
    for (const [i, k] of [[2, 0.07], [98, 0.07], [327, 0.07], [64, 0.06], [294, 0.06], [61, 0.075], [291, 0.075], [33, 0.05], [263, 0.05], [133, 0.05], [362, 0.05], [168, 0.05]]) cut.push([f[i].x, f[i].y, w * k]);
    // nếp cười: từ cánh mũi xuống khóe miệng
    for (const [a, b] of [[98, 61], [327, 291]]) for (let t = 0.25; t < 1; t += 0.25) cut.push([f[a].x + (f[b].x - f[a].x) * t, f[a].y + (f[b].y - f[a].y) * t, w * 0.045]);
  }
  const cutM = cut.length ? blurPlane(polyMask(W, H, { addCircles: cut }), W, H, Math.max(1, rad / 3), 1) : null;
  const reg = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // có mặt: chỉ dò trên mặt (tránh nhầm hoa văn áo, đồ vật có màu giống da)
    let v = masks.face ? masks.face[i] : Math.max(masks.skin[i], wide[i]);
    if (masks.hair) v *= 1 - masks.hair[i];
    if (cutM) v *= 1 - cutM[i];
    reg[i] = v;
  }
  return reg;
}

function healAt(x, y, r) {
  pushUndo();
  S.work = copyImage(S.work);
  healSpot(S.work, x, y, r, S.masks && S.masks.skin);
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
    const spots = findBlemishes(S.work, blemRegion(), S.faceW || S.maxSide / 6, P.sens / 100);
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
    Object.assign(P, { faceStyle: 'natural', faceSlim: 40, jowl: 30, noseLift: 25, eyeSize: 6, cheekbone: 0, faceSide: 'both' });
    S.dirtyField = true; syncUI(); requestRender();
  },
  autoContour() {
    if (!S.faces.length) return toast('Chưa nhận diện được khuôn mặt.');
    pushUndo();
    Object.assign(P, { ctNose: 45, ctJaw: 40, ctCheek: 30, ctForehead: 15, ctNeck: 35, ctGlow: 35 });
    S.dirtyAdj = true; syncUI(); requestRender();
  },
  clearContour() {
    if (!S.ctShade && !S.ctLight) return toast('Chưa có nét cọ nào.');
    pushUndo();
    S.ctShade = S.ctLight = null;
    S.dirtyAdj = true; requestRender();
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
  resetStretch() {
    if (!P.msList.length && !P.msAmt) return;
    pushUndo();
    Object.assign(P, { msList: [], msAmt: 0, msH: 0 });
    msEnsureBand(); requestRender();
  },
  resetLiquify() { if (S.MX) { pushUndo(); S.MX = S.MY = null; S.dirtyField = true; requestRender(); } },
};

// ---------------- Chọn ảnh, xóa ảnh (Delete/Backspace), lấy lại (Ctrl+Z) ----------------
const KEEP_ON_CLOSE = ['W', 'H', 'maxSide', 'src', 'work', 'blur', 'adj', 'masks', 'faces', 'pose', 'faceW', 'MX', 'MY', 'objMask', 'ctShade', 'ctLight', 'ctCache', 'person', 'undo', 'redo'];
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
function snap() { return { P: { ...P }, work: S.work, MX: S.MX, MY: S.MY, objMask: S.objMask, ctShade: S.ctShade, ctLight: S.ctLight }; }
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
  S.ctShade = sn.ctShade || null; S.ctLight = sn.ctLight || null;
  syncLock();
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
  beard: '<path d="M5 8c0 6 3 11 7 11s7-5 7-11"/><path d="M8.5 13.5c1-1 2.2-1.4 3.5-1.4s2.5.4 3.5 1.4"/><path d="M9 16.5l.6.8M12 17.5v1M15 16.5l-.6.8"/>',
  scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="10" cy="10" r="1.3" fill="currentColor"/><circle cx="14.5" cy="13.5" r="1.3" fill="currentColor"/>',
  vline: '<path d="M6 4c0 7.5 3 13.5 6 16 3-2.5 6-8.5 6-16"/><path d="M3 12l2 0M19 12h2M3.8 10.5L5 12l-1.2 1.5M20.2 10.5L19 12l1.2 1.5"/>',
  cheek: '<path d="M6 4c0 8 2.5 13.5 6 16 3.5-2.5 6-8 6-16"/><path d="M8 11.5c.8.4 1.5.4 2.2 0M14 11.5c.8.4 1.5.4 2.2 0"/>',
  chin: '<path d="M6 3c0 7 2.5 11.5 6 13.5 3.5-2 6-6.5 6-13.5"/><path d="M12 18.5v3M10.3 20l1.7 1.7 1.7-1.7"/>',
  fine: '<circle cx="12" cy="12" r="7.5" stroke-dasharray="2 2.2"/><path d="M9 12h6M13 10l2 2-2 2"/>',
  faceW: '<path d="M7 4c0 8 2 13.5 5 16 3-2.5 5-8 5-16"/><path d="M2 11h3M19 11h3M3.2 9.6L2 11l1.2 1.4M20.8 9.6L22 11l-1.2 1.4"/>',
  slimLow: '<path d="M6 3c0 6 1 9 2.5 12 1 2 2.2 4 3.5 5 1.3-1 2.5-3 3.5-5C17 12 18 9 18 3"/><path d="M3 15h2.5M18.5 15H21M4.2 13.8L5.5 15l-1.3 1.2M19.8 13.8L18.5 15l1.3 1.2"/>',
  jaw: '<path d="M5 3v8c0 2 1 3.5 2.5 5L12 20l4.5-4c1.5-1.5 2.5-3 2.5-5V3"/><path d="M7.5 16L4 18.5M16.5 16l3.5 2.5"/>',
  temple: '<path d="M6 8c0 7 2.5 12 6 13.5 3.5-1.5 6-6.5 6-13.5"/><path d="M6 8c1.5-3 3.5-4.5 6-4.5S16.5 5 18 8"/><path d="M3 8h2M19 8h2"/>',
  chinW: '<path d="M6 3c0 7 2.5 11.5 6 13.5 3.5-2 6-6.5 6-13.5"/><path d="M8 20h8M9.5 18.8L8 20l1.5 1.2M14.5 18.8L16 20l-1.5 1.2"/>',
  forehead: '<path d="M6 10c0 6 2.5 10 6 11.5 3.5-1.5 6-5.5 6-11.5"/><path d="M6 10c1.5-3 3.5-4 6-4s4.5 1 6 4"/><path d="M12 1.5V5M10.5 3L12 1.5 13.5 3"/>',
  contour: '<path d="M6 4c0 8 2.5 13.5 6 16 3.5-2.5 6-8 6-16"/><path d="M8 8.5c.3 3 1 5.5 2 7.5M16 8.5c-.3 3-1 5.5-2 7.5" stroke-dasharray="1.5 1.8"/><path d="M12 7v6"/>',
  shadeBrush: '<path d="M18.5 3.5l2 2L11 15l-2-2z"/><path d="M9 13c-2 0-3.5 1.5-3.5 3.5 0 1.5-1 2.5-2.5 3 3 1 7 .5 8-2.5" fill="currentColor"/>',
  lightBrush: '<path d="M18.5 3.5l2 2L11 15l-2-2z"/><path d="M9 13c-2 0-3.5 1.5-3.5 3.5 0 1.5-1 2.5-2.5 3 3 1 7 .5 8-2.5"/><path d="M4 4l1 1M7 2.5v1.5M2.5 7H4"/>',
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
  stretch: '<path d="M4 5h16M4 19h16"/><path d="M12 8v8M9.5 10.5L12 8l2.5 2.5M9.5 13.5L12 16l2.5-2.5"/>',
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
  if (MS_KEYS.has(k)) { requestRender(); return; }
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

// Thoát công cụ bằng nút X: nếu đã chỉnh gì thì hỏi có lưu không (Có = giữ, Không = bỏ)
function catChanged() {
  const a = UI.openSnap;
  if (!a) return false;
  const b = snap();
  if (a.work !== b.work || a.MX !== b.MX || a.MY !== b.MY || a.objMask !== b.objMask || a.ctShade !== b.ctShade || a.ctLight !== b.ctLight) return true;
  return Object.keys(b.P).some((k) => !UI_ONLY.has(k) && !k.startsWith('ms') && a.P[k] !== b.P[k]) || a.P.msAmt !== b.P.msAmt || a.P.msList !== b.P.msList;
}
function askClose() {
  if (!UI.cat) return;
  if (!catChanged()) { closeCat(false); return; }
  $('#confirm').hidden = false;
}
$('#cfYes').addEventListener('click', () => { $('#confirm').hidden = true; closeCat(true); });
$('#cfNo').addEventListener('click', () => { $('#confirm').hidden = true; closeCat(false); });
$('#confirm').addEventListener('click', (e) => { if (e.target.id === 'confirm') $('#confirm').hidden = true; });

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
  if (t.brush === 'stretch') msEnsureBand();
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
  if (need === 'pose' && !S.pose && t.id !== 'legs' && t.id !== 'stretch') return 'Chưa nhận ra dáng người (cần thấy rõ vai và hông). Thử dùng Chỉnh tay.';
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
  if (t.toggle) {
    const r = document.createElement('div'); r.className = 'chips side';
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip switch'; b.setAttribute('aria-pressed', !!P[t.toggle.k]);
    b.innerHTML = `<span class="knob"></span>${t.toggle.label}`;
    b.addEventListener('click', () => {
      P[t.toggle.k] = !P[t.toggle.k];
      if (t.toggle.k === 'lockBg' && P.lockBg && !S.person) toast('Chưa tách được người khỏi nền trong ảnh này, nên Bảo vệ nền chưa có tác dụng.');
      if (t.toggle.k === 'lockHead') {
        if (P.lockHead && !S.faces.length) toast('Chưa nhận ra khuôn mặt trong ảnh nên Khóa đầu chưa có tác dụng.');
        requestRender();
      }
      renderCtrl();
    });
    r.appendChild(b); box.appendChild(r);
  }
  if (t.side) {
    const r = document.createElement('div'); r.className = 'chips side';
    SIDE.list.forEach(([v, l]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chip'; b.textContent = l; b.setAttribute('aria-pressed', P.faceSide === v);
      b.addEventListener('click', () => { pushUndo(); setParam('faceSide', v); renderCtrl(); });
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
  drawMs();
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
$('#sheetCancel').addEventListener('click', () => askClose());
const lockBtn = $('#btnLockBg');
function syncLock() { lockBtn.setAttribute('aria-pressed', !!P.lockBg); }
lockBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
lockBtn.addEventListener('click', () => {
  P.lockBg = !P.lockBg; syncLock();
  if (P.lockBg && !S.person) toast('Chưa tách được người khỏi nền trong ảnh này, nên Khóa nền chưa có tác dụng.');
  else toast(P.lockBg ? 'Đã khóa nền: phông nền đứng yên khi chỉnh.' : 'Đã mở khóa nền: phông nền có thể cong theo khi chỉnh.');
  S.dirtyField = true; requestRender();
});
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
  if (e.key === 'Escape' && !$('#confirm').hidden) { $('#confirm').hidden = true; return; }
  if (e.key === 'Escape' && UI.cat) { askClose(); return; }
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
