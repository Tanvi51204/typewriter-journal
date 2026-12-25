// Breaks text into typewriter lines. The writing page does its own wrapping so
// it always knows which column the carriage is on.

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const WIDE = /\p{Emoji_Presentation}|\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u;

export function graphemes(text) {
  if (/^[\x20-\x7e]*$/.test(text)) return text.split(''); // much faster on long pages
  return Array.from(segmenter.segment(text), (s) => s.segment);
}

export const widthOf = (g) => (g.charCodeAt(0) >= 0x1100 && WIDE.test(g) ? 2 : 1);

export function columnsIn(text) {
  return graphemes(text).reduce((sum, g) => sum + widthOf(g), 0);
}

// Returns [{ start, end }], indexes into text. Lines cover all of it, except
// that a newline belongs to no line. Spaces may hang past the last column.
export function layout(text, cols) {
  const lines = [];
  let offset = 0;
  for (const paragraph of text.split('\n')) {
    let start = offset;
    let at = offset;
    let width = 0;
    let breakAt = -1;
    let sinceBreak = 0;
    for (const g of graphemes(paragraph)) {
      const w = widthOf(g);
      if (g === ' ') {
        width += w;
        at += g.length;
        breakAt = at;
        sinceBreak = 0;
        continue;
      }
      if (width + w > cols && at > start) {
        if (breakAt > start) {
          lines.push({ start, end: breakAt });
          start = breakAt;
          width = sinceBreak;
        }
        // Either there was no space to break at, or a wide letter still won't fit.
        if (width + w > cols && at > start) {
          lines.push({ start, end: at });
          start = at;
          width = 0;
        }
        breakAt = -1;
        sinceBreak = width;
      }
      width += w;
      sinceBreak += w;
      at += g.length;
    }
    lines.push({ start, end: at });
    offset = at + 1;
  }
  return lines;
}

export function lineAt(lines, index) {
  let found = 0;
  for (let i = 0; i < lines.length && lines[i].start <= index; i++) found = i;
  return found;
}
