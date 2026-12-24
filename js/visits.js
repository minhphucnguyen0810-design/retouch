// Ghi lại máy nào vào app, giờ vào và giờ ra. Không gửi ảnh hay nội dung chỉnh sửa.
import { VISITS_URL, callVisits } from './visits-config.js';

const ID_KEY = 'mp-visitor-id';

function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function visitorId() {
  try {
    let id = localStorage.getItem(ID_KEY);
    if (!id) { id = newId(); localStorage.setItem(ID_KEY, id); }
    return id;
  } catch { return null; } // trình duyệt chặn lưu trữ: không nhận ra được máy nên không ghi
}

function deviceName() {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone'
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad'
    : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows'
    : /Macintosh/.test(ua) ? 'Mac' : 'Máy khác';
  const app = /Zalo/i.test(ua) ? 'Zalo'
    : /FBAN|FBAV|FB_IAB/.test(ua) ? 'Facebook'
    : /Instagram/.test(ua) ? 'Instagram'
    : /TikTok|musical_ly|BytedanceWebview/i.test(ua) ? 'TikTok'
    : /EdgiOS|EdgA|Edg\//.test(ua) ? 'Edge'
    : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox|FxiOS/.test(ua) ? 'Firefox'
    : /CriOS|Chrome/.test(ua) ? 'Chrome'
    : /Safari/.test(ua) ? 'Safari' : '';
  const home = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return [os, home ? 'Màn hình chính' : app].filter(Boolean).join(' · ');
}

const id = VISITS_URL ? visitorId() : null;
if (id) {
  const device = deviceName();
  let out = true;
  const ping = (leaving) => {
    out = leaving;
    // keepalive để tin "đã ra" vẫn gửi được khi trang đang đóng
    callVisits('visit_ping', { p_id: id, p_device: device, p_out: leaving }, { keepalive: true }).catch(() => {});
  };
  const enter = () => { if (document.visibilityState === 'visible') ping(false); };
  const leave = () => { if (!out) ping(true); };
  enter();
  setInterval(enter, 60000);
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? enter() : leave()));
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', (e) => { if (e.persisted) enter(); });
}
