// Design gallery: switch boards and pieces, add new designs from files.
import { h, icon, button, iconButton, dialog, confirmBox, toast } from '../ui/dom.js';
import { listThemes, removeTheme } from '../themes/registry.js';
import { importThemeFile, themeFromImages, exportTheme } from '../themes/import.js';
import { ThemeError } from '../themes/format.js';
import { settings } from '../storage/settings.js';
import { saveFile } from '../platform.js';
import { t } from '../i18n/index.js';

const SAMPLE = [['bR', 'bN', 'bQ', 'bK'], ['bP', null, 'bP', 'bB'], ['wP', 'wB', null, 'wP'], ['wK', 'wQ', 'wN', 'wR']];

function preview(theme, tab, current) {
  const board = theme.board ?? current.board, pieces = theme.pieces ?? current.pieces;
  const back = tab === 'pieces' ? current.board : board, set = tab === 'board' ? current.pieces : pieces;
  return h('span', { class: 'mini', style: { '--b-light': back.light ?? '#ddd', '--b-dark': back.dark ?? '#777', '--b-image': back.image ? `url("${back.image}")` : 'none' } },
    SAMPLE.flat().map(p => h('i', p ? { style: { 'background-image': `url("${set[p]}")` } } : {})));
}

const message = e => (e instanceof ThemeError ? t('des.err.' + e.code, e.vars) : (console.error(e), t('des.err.json')));

export async function openDesigns(app) {
  let tab = 'whole';
  const grid = h('div', { class: 'cards' }), err = h('p', { class: 'error', role: 'alert' });
  const tabs = h('div', { class: 'tabs', role: 'tablist' });

  const draw = async () => {
    const all = await listThemes(), now = all.find(x => x.id === settings.get('theme')) ?? all[0];
    const pieceId = settings.get('pieces') ?? now.id, set = all.find(x => x.id === pieceId && x.pieces) ?? now;
    const current = { board: now.board ?? all[0].board, pieces: set.pieces ?? all[0].pieces };
    tabs.replaceChildren(...['whole', 'pieces', 'board'].map(k => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === tab), onclick: () => { tab = k; draw(); } }, t('des.' + k))));
    const fits = all.filter(x => (tab === 'pieces' ? x.pieces : tab === 'board' ? x.board : true));
    grid.replaceChildren(...fits.map(x => {
      const on = tab === 'pieces' ? pieceId === x.id : tab === 'board' ? now.id === x.id : now.id === x.id && pieceId === x.id;
      return h('div', { class: 'card' + (on ? ' on' : '') },
        h('button', { type: 'button', class: 'pick', 'aria-pressed': String(on), onclick: async () => { await use(x, tab); draw(); } }, preview(x, tab, current), h('b', {}, x.name), h('small', {}, t(x.builtIn ? 'des.builtIn' : 'des.mine'))),
        h('span', { class: 'acts' }, iconButton('save', t('des.export'), () => save(x)), x.builtIn ? null : iconButton('trash', t('remove'), () => remove(x))));
    }));
  };
  const use = async (x, part) => {
    if (part === 'pieces') settings.set('pieces', x.id);
    else if (part === 'board') { settings.set('pieces', settings.get('pieces') ?? settings.get('theme')); settings.set('theme', x.id); }
    else if (!x.board) settings.set('pieces', x.id);
    else { settings.set('pieces', x.pieces ? null : settings.get('pieces') ?? settings.get('theme')); settings.set('theme', x.id); }
    await app.applyTheme();
  };
  const remove = async x => {
    if (!await confirmBox(t('des.removeAsk', { name: x.name }), t('remove'), t('cancel'))) return;
    if (settings.get('pieces') === x.id) settings.set('pieces', null);
    if (settings.get('theme') === x.id) settings.set('theme', 'camo');
    await removeTheme(x.id);
    await app.applyTheme();
    toast(t('des.removed', { name: x.name }));
    draw();
  };
  const save = async x => { try { if (!await saveFile(`${x.id}.json`, await exportTheme(x.id))) toast(t('des.exportFail')); } catch (e) { console.warn(e); } };
  const add = async job => {
    err.textContent = '';
    try {
      const { theme, kept } = await job();
      await use(theme, 'whole');
      toast(kept ? t('des.added', { name: theme.name }) : t('des.err.store'), 4500);
      tab = 'whole';
      await draw();
    } catch (e) { err.textContent = message(e); }
  };

  const file = h('input', { type: 'file', id: 'theme-file', accept: '.json,application/json', hidden: true, onchange: e => { const f = e.target.files[0]; e.target.value = ''; if (f) add(() => importThemeFile(f)); } });
  const imgs = h('input', { type: 'file', id: 'theme-images', accept: 'image/*', multiple: true, hidden: true, onchange: e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) fromImages(fs); } });
  const fromImages = files => add(async () => {
    const all = await listThemes(), base = all.find(x => x.id === settings.get('theme')) ?? all[0];
    return themeFromImages(files, `${t('des.myDesign')} ${all.filter(x => !x.builtIn).length + 1}`, base.board ? base : all[0]);
  });
  const big = (ic, title, text, input) => h('button', { type: 'button', class: 'add', onclick: () => input.click() }, icon(ic), h('span', {}, h('b', {}, title), h('small', {}, text)));
  const body = h('div', { class: 'stack' }, tabs, grid, err, h('div', { class: 'adds' }, big('upload', t('des.add'), t('des.addD'), file), big('images', t('des.build'), t('des.buildD'), imgs)), file, imgs);
  const d = dialog(t('designs'), body, { cls: 'wide' });
  d.el.addEventListener('dragover', e => { e.preventDefault(); d.el.classList.add('drop'); });
  d.el.addEventListener('dragleave', () => d.el.classList.remove('drop'));
  d.el.addEventListener('drop', e => {
    e.preventDefault();
    d.el.classList.remove('drop');
    const fs = [...e.dataTransfer.files], json = fs.find(f => /\.json$/i.test(f.name));
    if (json) add(() => importThemeFile(json)); else if (fs.length) fromImages(fs);
  });
  await draw();
}
