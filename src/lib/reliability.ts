// Device-only assignment. No account identifier or learning content is sent.
export const pilotKey = 'linguadesk.reliability.v1';
const rollout = process.env.NEXT_PUBLIC_RELIABILITY_ROLLOUT;
export const pilotDisabled = rollout === 'off';

export function included(percent:string | undefined, bucket:number) {
  const n = Number(percent);
  return Number.isInteger(n) && n >= 0 && n <= 100 && bucket >= 0 && bucket < n;
}

export function pilotActive() {
  if (pilotDisabled || typeof window === 'undefined') return false;
  try {
    const choice = localStorage.getItem(pilotKey);
    if (choice !== null) return choice === 'on';
    if (!Number(rollout)) return false;
    const key = pilotKey + '.bucket';
    let bucket = localStorage.getItem(key);
    if (bucket === null) {
      bucket = String(Math.floor(Math.random()*100));
      localStorage.setItem(key,bucket);
    }
    return included(rollout, Number(bucket));
  } catch { return false; }
}

export const refreshKey = 'linguadesk.activity.changed';
export function notifyOtherTabs() {
  try { localStorage.setItem(refreshKey, String(Date.now())); } catch { /* Optional signal. */ }
}
