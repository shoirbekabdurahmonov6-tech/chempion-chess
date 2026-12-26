/** A name as it may appear on the board: one short line without control or invisible characters. */
export const cleanName = s => String(s ?? '').normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20).trim();
