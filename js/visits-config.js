// Địa chỉ nơi lưu lượt vào. Khóa ở đây là khóa công khai, chỉ gọi được hai hàm trong supabase/visits.sql.
// Để trống thì app không ghi gì.
export const VISITS_URL = 'https://xqvdsodcdomlmmurdxbu.supabase.co';
export const VISITS_KEY = 'sb_publishable_Ug21m3LRXqCdB-PHNINKgw_uZOXfCeW';

export function callVisits(fn, body, opts = {}) {
  return fetch(`${VISITS_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: VISITS_KEY },
    body: JSON.stringify(body),
    ...opts,
  });
}
