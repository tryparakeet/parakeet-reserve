// The square code on a free week's printed sheet, drawn here so the page needs no library and no outside service. It's a QR
// code of version 5 at level L (ISO/IEC 18004): 37 squares a side, for an address of up to 106 letters, and it still reads with a
// small spot on it, about a twenty-fifth of the code. All the weeks' addresses fit that one size, which keeps this short.
// tests/e2e/weeks.spec.mjs reads each code back from the printed page, with a reader that isn't ours.

const SIDE = 37;
const WORDS = 108;
const CHECKS = 26;
/** The white a reader needs around it, in squares. */
const MARGIN = 4;

const bits = (n) => n.toString(2).padStart(8, '0');

/** The address in 8-bit words: how it's written, how long it is, its letters, an end, and the standard's own two words after it. */
function wordsOf(address) {
  const letters = [...new TextEncoder().encode(address)];
  if (letters.length > WORDS - 2) throw new Error(`${address} has ${letters.length} letters, and the code holds ${WORDS - 2}.`);
  const words = `0100${bits(letters.length)}${letters.map(bits).join('')}0000`.match(/.{8}/g).map((word) => parseInt(word, 2));
  const used = words.length;
  while (words.length < WORDS) words.push((words.length - used) % 2 ? 0x11 : 0xec);
  return words;
}

/** The numbers 1 to 255 as powers of 2, as Reed and Solomon's checks multiply them. */
const POWERS = [];
const POWER_OF = [];
for (let power = 0, n = 1; power < 255; power += 1) {
  POWERS[power] = n;
  POWER_OF[n] = power;
  n = n < 128 ? n * 2 : (n * 2) ^ 0x11d;
}
const times = (a, b) => (a && b ? POWERS[(POWER_OF[a] + POWER_OF[b]) % 255] : 0);

/** The words that let a reader work out the ones it can't see: what's left of the address's own, divided by the standard's sum. */
function checksOf(words) {
  let by = [1];
  for (let i = 0; i < CHECKS; i += 1) by = [...by, 0].map((n, j) => n ^ times(by[j - 1] ?? 0, POWERS[i]));
  const left = [...words, ...Array(CHECKS).fill(0)];
  words.forEach((_, i) => {
    const first = left[i];
    by.forEach((n, j) => { left[i + j] ^= times(n, first); });
  });
  return left.slice(WORDS);
}

/** Where the 15 squares go that say the level and the pattern, each written twice. */
const FORMAT = [
  ...[0, 1, 2, 3, 4, 5].map((i) => [[i, 8], [8, SIDE - 1 - i]]),
  [[7, 8], [8, SIDE - 7]],
  [[8, 8], [8, SIDE - 8]],
  [[8, 7], [SIDE - 7, 8]],
  ...[9, 10, 11, 12, 13, 14].map((i) => [[8, 14 - i], [SIDE - 15 + i, 8]]),
];

/** The squares every code of this size has, true for a black one, and null where the address goes. */
function frame() {
  const rows = Array.from({ length: SIDE }, () => Array(SIDE).fill(null));
  const square = (top, left, side, black) => {
    for (let r = Math.max(top, 0); r < Math.min(top + side, SIDE); r += 1) {
      for (let c = Math.max(left, 0); c < Math.min(left + side, SIDE); c += 1) rows[r][c] = black;
    }
  };
  for (const [top, left] of [[0, 0], [0, SIDE - 7], [SIDE - 7, 0]]) {   // the three corners
    square(top - 1, left - 1, 9, false);
    square(top, left, 7, true);
    square(top + 1, left + 1, 5, false);
    square(top + 2, left + 2, 3, true);
  }
  square(SIDE - 9, SIDE - 9, 5, true);   // the small one
  square(SIDE - 8, SIDE - 8, 3, false);
  square(SIDE - 7, SIDE - 7, 1, true);
  for (let i = 8; i < SIDE - 8; i += 1) rows[6][i] = rows[i][6] = i % 2 === 0;
  for (const [r, c] of FORMAT.flat()) rows[r][c] = false;
  rows[SIDE - 8][8] = true;
  return rows;
}

/** The order the address's squares go in: two columns at a time from the right, up and down in turn, past the dotted column. */
const ORDER = [];
for (let right = SIDE - 1, up = true; right > 0; right -= right === 8 ? 3 : 2, up = !up) {
  for (let i = 0; i < SIDE; i += 1) for (const c of [right, right - 1]) ORDER.push([up ? SIDE - 1 - i : i, c]);
}

/** The eight patterns that turn squares over, so no part of a code is all one color. */
const PATTERNS = [
  (r, c) => (r + c) % 2,
  (r) => r % 2,
  (r, c) => c % 3,
  (r, c) => (r + c) % 3,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2,
  (r, c) => ((r * c) % 2) + ((r * c) % 3),
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2,
];

/**
 * How hard a code is to read, by the standard's four counts: long runs, blocks, what looks like a corner beside white (the
 * margin's white too), and too much of one color.
 */
function hardness(rows) {
  let sum = 0;
  for (const lines of [rows, rows[0].map((_, c) => rows.map((row) => row[c]))]) {
    for (const line of lines.map((squares) => squares.map(Number).join(''))) {
      for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) sum += run.length - 2;
      sum += 40 * [...`0000${line}0000`.matchAll(/(?=10111010000|00001011101)/g)].length;
    }
  }
  for (let r = 1; r < SIDE; r += 1) {
    for (let c = 1; c < SIDE; c += 1) if (new Set([rows[r][c], rows[r - 1][c], rows[r][c - 1], rows[r - 1][c - 1]]).size === 1) sum += 3;
  }
  const black = rows.flat().filter(Boolean).length / SIDE ** 2;
  return sum + 10 * Math.floor(Math.abs(black - 0.5) * 20);
}

/** The address as a code's rows of squares, true for a black one, in the pattern that's easiest to read. */
export function scanCode(address) {
  const words = wordsOf(address);
  const stream = [...words, ...checksOf(words)].map(bits).join('');
  const codes = PATTERNS.map((pattern, n) => {
    const rows = frame();
    ORDER.filter(([r, c]) => rows[r][c] === null).forEach(([r, c], i) => { rows[r][c] = (stream[i] === '1') !== (pattern(r, c) === 0); });
    let rest = (8 + n) << 10;   // level L is 01, before the pattern's three
    for (let bit = 14; bit > 9; bit -= 1) if (rest & (1 << bit)) rest ^= 0x537 << (bit - 10);
    const format = (((8 + n) << 10) | rest) ^ 0x5412;
    FORMAT.forEach((places, bit) => { for (const [r, c] of places) rows[r][c] = Boolean(format & (1 << bit)); });
    return rows;
  });
  return codes.sort((a, b) => hardness(a) - hardness(b))[0];
}

/** The code as a drawing: one black shape, with the white margin a reader needs. */
export function scanCodeSvg(address) {
  const runs = scanCode(address).flatMap((row, r) => [...row.map(Number).join('').matchAll(/1+/g)]
    .map(({ 0: { length }, index }) => `M${index + MARGIN} ${r + MARGIN}h${length}v1h-${length}z`));
  const side = SIDE + 2 * MARGIN;
  return `<svg viewBox="0 0 ${side} ${side}" aria-hidden="true" focusable="false"><path d="${runs.join('')}"/></svg>`;
}
