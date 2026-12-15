
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const rid = () =>
  '3EB0' + Math.random().toString(16).slice(2, 12).toUpperCase();

const digits = (s) => String(s || '').replace(/[^0-9]/g, '');
const jidOf = (n) => (String(n).includes('@') ? String(n) : `${digits(n)}@s.whatsapp.net`);

const randText = (n) => {
  const abc = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 \u200b\u200c\u2060';
  let out = '';
  for (let i = 0; i < n; i++) out += abc[Math.floor(Math.random() * abc.length)];
  return out;
};

/** run jobs with a concurrency cap, keeps memory flat on big counts */
async function pool(items, limit, worker) {
  const out = [];
  let idx = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      try {
        out[i] = await worker(items[i], i);
      } catch (e) {
        out[i] = { error: String(e.message || e) };
      }
    }
  });
  await Promise.all(runners);
  return out;
}

const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

export { sleep, rand, pick, rid, digits, jidOf, randText, pool, chunk };
