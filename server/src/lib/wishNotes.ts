// Photo recognition writes what it saw into a wish's notes, with its own confidence and what the wisher still has to check
// (「待確認：型號、容量」). Those lines are for the wisher, who sees and edits the notes whole; everyone else reads them without.
const WRITTEN_BY_RECOGNITION = /^(?:可見依據：|辨識可信度：\d{1,3}%$)/m;
const FOR_THE_WISHER = /^(?:待確認：.*|辨識可信度：\d{1,3}%|品類：待確認)$/;

/** A wish's notes for anyone but the wisher. Notes a person wrote are left alone, 「待確認：」 included. */
export function publicWishNotes(notes: string | null): string | null {
    if (!notes || !WRITTEN_BY_RECOGNITION.test(notes)) return notes;
    return notes.split('\n').filter(line => !FOR_THE_WISHER.test(line.trim())).join('\n').trim() || null;
}
export const publicWish = <T extends { notes: string | null }>(wish: T): T => ({ ...wish, notes: publicWishNotes(wish.notes) });
