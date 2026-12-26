import uz from './uz.js';

const LANGS = { uz };          // add ru, en here
let dict = uz;
export function setLanguage(code) { dict = LANGS[code] ?? uz; }

/** t('rev.best') or t('drawNo', {name}) */
export function t(key, vars) {
  let v = key.split('.').reduce((o, k) => o?.[k], dict);
  if (typeof v !== 'string') return key;
  return vars ? v.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '') : v;
}
