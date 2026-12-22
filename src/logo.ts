// The terminal version of assets/logo.svg: the beagle, in the open box of what was installed,
// paws on its edge; the box's label has a barcode and the green check of a version it has checked.

// Pixel art of the logo, drawn by hand. Each character of the banner shows two pixels stacked, the
// top one as a half block's foreground and the bottom one as its background, so every pixel has its
// own colour. "." is no pixel: the terminal's background shows.
const PIXELS = [
  "...........tttttttttt...........",
  ".........tttttttttttttt.........",
  "........tttttttccttttttt........",
  "......tttttttttccttttttttt......",
  ".....ttttttttttcctttttttttt.....",
  "...eetttttttttcccctttttttttee...",
  "..eeetttttttttccccttttttttteee..",
  "..eeetttbbbbttccccttbbbbttteee..",
  ".eeeetttttttttccccttttttttteeee.",
  ".eeeettttwddttccccttwddtttteeee.",
  ".eeeettttdddttccccttdddtttteeee.",
  ".eeeettttdddtcccccctdddtttteeee.",
  ".eeeettttttttcccccctttttttteeee.",
  ".eeeettttcccccddddccccctttteeee.",
  ".eeeetttcccccddddddcccccttteeee.",
  ".eeeetttcccccddddddcccccttteeee.",
  ".eeeetttccccccddddccccccttteeee.",
  "FeeeettttccdcccddcccdcctttteeeeF",
  "FFeeeeettcccdddppdddccctteeeeeFF",
  "FFeeeeeettccccppppcccctteeeeeeFF",
  "FFFeeeeeetttccppppccttteeeeeeFFF",
  "FFFFeeTTTTTTttttttttTTTTTTeeFFFF",
  ".XXXXTTTTTTTXXXXXXXXTTTTTTTXXXX.",
  ".XxxxTbTbTbTxxyyyyxxTbTbTbTxxxX.",
  ".XxxxxxxxxxxxxyyyyxllllllllllxX.",
  ".XxxxxxxxxxxxxyyyyxlklkklklglxX.",
  ".XxxxxxxxxxxxxyyyyxlklkklkgglxX.",
  ".XxxxxxxxxxxxxyyyyxlklkklkgllxX.",
  ".XxxxxxxxxxxxxyyyyxllllllllllxX.",
  ".XXXXXXXXXXXXXXXXXXXXXXXXXXXXXX.",
];
// [24-bit colour, closest xterm-256 colour] for each pixel letter
const PALETTE: Record<string, [string, number]> = {
  t: ["e08a3a", 173], // head
  T: ["e08a3a", 173], // paws
  e: ["8c4214", 94], // ears
  b: ["a8521a", 130], // brows, toes
  c: ["fbf1e3", 255], // blaze, muzzle
  d: ["2b1d14", 234], // eyes, nose, mouth
  w: ["ffffff", 231], // eye highlights
  p: ["f07c8a", 210], // tongue
  F: ["b7834c", 137], // the box's open flaps
  X: ["7a5530", 94], // the box's edges
  x: ["d9a86a", 180], // the box
  y: ["e9c98f", 186], // its tape
  l: ["fbf1e3", 255], // its label
  k: ["2b1d14", 234], // the label's barcode
  g: ["7fd18b", 114], // the label's green check
};
// dark pixels, left out without colour so the face keeps its features
const DARK = "dwk";

const WIDTH = 32;

export interface BannerOptions {
  color: boolean;
  /** 24-bit colour; otherwise the closest xterm-256 colours */
  truecolor: boolean;
  /** terminal width: the text goes beside the logo when it fits, under it otherwise */
  columns?: number;
}

/** The logo as lines of half blocks, each with its width once trailing blanks are dropped. */
export function art(
  o: Omit<BannerOptions, "columns">,
): { out: string; width: number }[] {
  const sgr = ([hex, x256]: [string, number], layer: 38 | 48) =>
    o.truecolor
      ? `${layer};2;${parseInt(hex.slice(0, 2), 16)};${parseInt(hex.slice(2, 4), 16)};${parseInt(hex.slice(4), 16)}`
      : `${layer};5;${x256}`;
  const on = (p: string) => p !== "." && (o.color || !DARK.includes(p));
  const cell = (top: string, bottom: string) => {
    if (!on(top) && !on(bottom)) return " ";
    if (!o.color) return on(top) ? (on(bottom) ? "█" : "▀") : "▄";
    if (!on(top)) return `\x1b[${sgr(PALETTE[bottom]!, 38)}m▄\x1b[0m`;
    const bg = on(bottom) ? `;${sgr(PALETTE[bottom]!, 48)}` : "";
    return `\x1b[${sgr(PALETTE[top]!, 38)}${bg}m▀\x1b[0m`;
  };
  const lines: { out: string; width: number }[] = [];
  for (let line = 0; line * 2 < PIXELS.length; line++) {
    const top = PIXELS[line * 2]!;
    const bottom = PIXELS[line * 2 + 1] ?? ".".repeat(top.length);
    let out = "";
    for (let x = 0; x < top.length; x++) out += cell(top[x]!, bottom[x]!);
    // trailing blanks dropped; the width is what is left, so the text beside lines up
    const trimmed = out.replace(/ +$/, "");
    lines.push({
      out: trimmed,
      width: top.length - (out.length - trimmed.length),
    });
  }
  return lines;
}

/** The logo, with `lines` beside it (or under it, on a narrow terminal). */
export function banner(lines: string[], o: BannerOptions): string {
  const logo = art(o);
  if ((o.columns || 80) < WIDTH + 6 + Math.max(...lines.map((l) => l.length)))
    return `${[...logo.map((a) => `  ${a.out}`), "", ...lines.map((l) => (l ? `  ${l}` : ""))].join("\n")}\n`;
  const top = Math.floor((logo.length - lines.length) / 2);
  return `${logo
    .map((a, i) => {
      const text = lines[i - top];
      return text
        ? `  ${a.out}${" ".repeat(WIDTH - a.width)}    ${text}`
        : `  ${a.out}`;
    })
    .join("\n")}\n`;
}
