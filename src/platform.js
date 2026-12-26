// Everything that differs between hosts (website, installed app, Claude preview).
export async function saveFile(filename, text, type = 'application/json') {
  if (window.claude?.use) {
    const d = await window.claude.use('downloads').catch(() => null);
    if (d) { await d.save({ filename, data: new Blob([text], { type }) }); return true; }
    return false;
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** Offline support when the app is hosted on its own site. */
export function registerOffline() {
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.claude) navigator.serviceWorker.register('sw.js').catch(() => {});
}
