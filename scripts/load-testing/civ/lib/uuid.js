// UUID v7 (RFC 9562): 48-bit millisecond time, then random bits. The Solid front end creates the ids
// of new records in the browser, and the HARs show v7 ids (01a276d8-6c2c-701f-...), so a replayed
// save gets a fresh v7 id each time. Math.random is fine for test-data ids.
export function uuidv7() {
  const ms = Date.now();
  const hex = ms.toString(16).padStart(12, '0');
  const rnd = n => {
    let s = '';
    for (let i = 0; i < n; i++) s += ((Math.random() * 16) | 0).toString(16);
    return s;
  };
  const variant = ((Math.random() * 4) | 0) + 8; // 10xx
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7${rnd(3)}-${variant.toString(16)}${rnd(3)}-${rnd(12)}`;
}
