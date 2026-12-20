// Nhận diện khuôn mặt, dáng người và tóc bằng MediaPipe (chạy hoàn toàn trên máy).
let models = null;
let loading = null;

const url = (p) => new URL(p, import.meta.url).href;

export function loadModels() {
  if (loading) return loading;
  loading = (async () => {
    const v = await import('../vendor/vision_bundle.mjs');
    const fs = {
      wasmLoaderPath: url('../vendor/vision_wasm_internal.js'),
      wasmBinaryPath: url('../vendor/vision_wasm_internal.wasm'),
    };
    const opt = (file) => ({ modelAssetPath: url('../vendor/' + file), delegate: 'CPU' });
    const [face, pose, hair, person] = await Promise.all([
      v.FaceLandmarker.createFromOptions(fs, { baseOptions: opt('face_landmarker.task'), runningMode: 'IMAGE', numFaces: 4 }),
      v.PoseLandmarker.createFromOptions(fs, { baseOptions: opt('pose_landmarker_lite.task'), runningMode: 'IMAGE', numPoses: 1 }).catch(() => null),
      v.ImageSegmenter.createFromOptions(fs, { baseOptions: opt('hair_segmenter.tflite'), runningMode: 'IMAGE', outputCategoryMask: true, outputConfidenceMasks: false }).catch(() => null),
      v.ImageSegmenter.createFromOptions(fs, { baseOptions: opt('selfie_segmenter.tflite'), runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true }).catch(() => null),
    ]);
    models = { face, pose, hair, person };
    return models;
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

// canvas: ảnh cần nhận diện (kích thước W x H)
export async function detectAll(canvas) {
  const m = await loadModels();
  const W = canvas.width, H = canvas.height;
  const out = { faces: [], pose: null, hair: null };

  try {
    const r = m.face.detect(canvas);
    out.faces = (r.faceLandmarks || []).map((lm) => lm.map((p) => ({ x: p.x * W, y: p.y * H })));
  } catch (e) { console.warn('face', e); }
  // Mặt nhỏ trong ảnh rộng (ảnh nhóm, ảnh chụp gương, đứng xa): bộ nhận diện chỉ bắt được mặt đủ lớn,
  // nên dò thêm trên từng phần ảnh phóng to rồi ghép lại.
  try {
    const addFrom = (sx, sy, sw, sh) => {
      const c = document.createElement('canvas');
      const k = Math.min(1, 1024 / Math.max(sw, sh));
      c.width = Math.round(sw * k); c.height = Math.round(sh * k);
      c.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, c.width, c.height);
      const r = m.face.detect(c);
      for (const lm of r.faceLandmarks || []) {
        const f = lm.map((p) => ({ x: sx + p.x * sw, y: sy + p.y * sh }));
        const fw = Math.hypot(f[234].x - f[454].x, f[234].y - f[454].y);
        // bỏ mặt bị cắt ở mép phần ảnh (mép phần ảnh không phải mép ảnh thật)
        const inside = f.every((p) => (p.x > sx + 2 || sx === 0) && (p.x < sx + sw - 2 || sx + sw >= W) && (p.y > sy + 2 || sy === 0) && (p.y < sy + sh - 2 || sy + sh >= H));
        if (!inside) continue;
        const dup = out.faces.some((g) => Math.hypot(g[1].x - f[1].x, g[1].y - f[1].y) < fw * 0.4);
        if (!dup && out.faces.length < 6) out.faces.push(f);
      }
    };
    const grid = (n, size) => {
      const sw = Math.round(W * size), sh = Math.round(H * size);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        addFrom(Math.round((W - sw) * (n === 1 ? 0.5 : i / (n - 1))), Math.round((H - sh) * (n === 1 ? 0.5 : j / (n - 1))), sw, sh);
      }
    };
    // chỉ dò thêm khi chưa thấy mặt nào hoặc các mặt đều nhỏ (ảnh chụp xa, ảnh nhóm)
    const small = out.faces.every((f) => Math.hypot(f[234].x - f[454].x, f[234].y - f[454].y) < Math.max(W, H) * 0.2);
    if (small) { grid(2, 0.6); grid(2, 0.5); grid(3, 0.42); }
  } catch (e) { console.warn('face tiles', e); }

  if (m.pose) {
    try {
      const r = m.pose.detect(canvas);
      const lm = r.landmarks && r.landmarks[0];
      if (lm) out.pose = lm.map((p) => ({ x: p.x * W, y: p.y * H, v: p.visibility ?? 1 }));
    } catch (e) { console.warn('pose', e); }
  }

  if (m.hair) {
    try {
      const r = m.hair.segment(canvas);
      const cm = r.categoryMask;
      if (cm) {
        const mw = cm.width, mh = cm.height, a = cm.getAsUint8Array();
        const mask = new Float32Array(W * H);
        for (let y = 0; y < H; y++) {
          const sy = Math.min(mh - 1, Math.floor((y * mh) / H));
          for (let x = 0; x < W; x++) {
            const sx = Math.min(mw - 1, Math.floor((x * mw) / W));
            mask[y * W + x] = a[sy * mw + sx] > 0 ? 1 : 0;
          }
        }
        out.hair = mask;
      }
      if (r.close) r.close();
    } catch (e) { console.warn('hair', e); }
  }
  // Vùng người (để không chỉnh da lên nền, tường, đồ vật)
  if (m.person) {
    try {
      const r = m.person.segment(canvas);
      const cm = r.confidenceMasks && r.confidenceMasks[r.confidenceMasks.length - 1];
      if (cm) {
        const mw = cm.width, mh = cm.height, a = cm.getAsFloat32Array();
        const mask = new Float32Array(W * H);
        for (let y = 0; y < H; y++) {
          const sy = Math.min(mh - 1, Math.floor((y * mh) / H));
          for (let x = 0; x < W; x++) mask[y * W + x] = a[sy * mw + Math.min(mw - 1, Math.floor((x * mw) / W))];
        }
        out.person = mask;
      }
      if (r.close) r.close();
    } catch (e) { console.warn('person', e); }
  }
  return out;
}
