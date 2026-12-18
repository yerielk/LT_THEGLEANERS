/**
 * The Material Design palette (2014), for the search and swatch covers. A cover colour is either picked by the author
 * as a colour code or recommended from the works: each work colour snapped to its nearest Material swatch, so the
 * code printed on the swatch cover is a real, named colour. Keep the table in step with LectaPalette (lecta-palette.js).
 * Only the 50 to 900 shades are used: the A shades are too loud for a cover.
 */
const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900"] as const;
const TABLE: [string, string][] = [
  ["Red", "FFEBEE FFCDD2 EF9A9A E57373 EF5350 F44336 E53935 D32F2F C62828 B71C1C"],
  ["Pink", "FCE4EC F8BBD0 F48FB1 F06292 EC407A E91E63 D81B60 C2185B AD1457 880E4F"],
  ["Purple", "F3E5F5 E1BEE7 CE93D8 BA68C8 AB47BC 9C27B0 8E24AA 7B1FA2 6A1B9A 4A148C"],
  ["Deep Purple", "EDE7F6 D1C4E9 B39DDB 9575CD 7E57C2 673AB7 5E35B1 512DA8 4527A0 311B92"],
  ["Indigo", "E8EAF6 C5CAE9 9FA8DA 7986CB 5C6BC0 3F51B5 3949AB 303F9F 283593 1A237E"],
  ["Blue", "E3F2FD BBDEFB 90CAF9 64B5F6 42A5F5 2196F3 1E88E5 1976D2 1565C0 0D47A1"],
  ["Light Blue", "E1F5FE B3E5FC 81D4FA 4FC3F7 29B6F6 03A9F4 039BE5 0288D1 0277BD 01579B"],
  ["Cyan", "E0F7FA B2EBF2 80DEEA 4DD0E1 26C6DA 00BCD4 00ACC1 0097A7 00838F 006064"],
  ["Teal", "E0F2F1 B2DFDB 80CBC4 4DB6AC 26A69A 009688 00897B 00796B 00695C 004D40"],
  ["Green", "E8F5E9 C8E6C9 A5D6A7 81C784 66BB6A 4CAF50 43A047 388E3C 2E7D32 1B5E20"],
  ["Light Green", "F1F8E9 DCEDC8 C5E1A5 AED581 9CCC65 8BC34A 7CB342 689F38 558B2F 33691E"],
  ["Lime", "F9FBE7 F0F4C3 E6EE9C DCE775 D4E157 CDDC39 C0CA33 AFB42B 9E9D24 827717"],
  ["Yellow", "FFFDE7 FFF9C4 FFF59D FFF176 FFEE58 FFEB3B FDD835 FBC02D F9A825 F57F17"],
  ["Amber", "FFF8E1 FFECB3 FFE082 FFD54F FFCA28 FFC107 FFB300 FFA000 FF8F00 FF6F00"],
  ["Orange", "FFF3E0 FFE0B2 FFCC80 FFB74D FFA726 FF9800 FB8C00 F57C00 EF6C00 E65100"],
  ["Deep Orange", "FBE9E7 FFCCBC FFAB91 FF8A65 FF7043 FF5722 F4511E E64A19 D84315 BF360C"],
  ["Brown", "EFEBE9 D7CCC8 BCAAA4 A1887F 8D6E63 795548 6D4C41 5D4037 4E342E 3E2723"],
  ["Grey", "FAFAFA F5F5F5 EEEEEE E0E0E0 BDBDBD 9E9E9E 757575 616161 424242 212121"],
  ["Blue Grey", "ECEFF1 CFD8DC B0BEC5 90A4AE 78909C 607D8B 546E7A 455A64 37474F 263238"],
];

export interface MaterialColour { hex: string; name: string }
type Lab = [number, number, number];

export const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
function lab(hex: string): Lab {
  const [r, g, b] = rgb(hex).map(lin);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f((r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047);
  const fy = f(r * 0.2126729 + g * 0.7151522 + b * 0.072175);
  const fz = f((r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
/** Relative luminance (WCAG), 0 for black to 1 for white. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const SWATCHES = TABLE.flatMap(([hue, row]) => row.split(" ").map((h, k) => {
  const hex = `#${h}`;
  return { hex, name: `${hue} ${SHADES[k]}`, hue, k, lab: lab(hex) };
}));

/** The Material swatch nearest a colour (CIE76 in Lab), with its name, e.g. #455A64 Blue Grey 700. */
export function nearestMaterial(hex: string): MaterialColour {
  const l = lab(hex);
  let best = SWATCHES[0], bd = Infinity;
  for (const s of SWATCHES) {
    const d = (s.lab[0] - l[0]) ** 2 + (s.lab[1] - l[1]) ** 2 + (s.lab[2] - l[2]) ** 2;
    if (d < bd) { bd = d; best = s; }
  }
  return { hex: best.hex, name: best.name };
}

/** Used when the works give no colour: a quiet blue grey. */
export const FALLBACK_COLOUR: MaterialColour = { hex: "#455A64", name: "Blue Grey 700" };

/**
 * Up to four cover colours recommended from the works' colours (most present first): each snapped to Material,
 * one per hue, so the author gets a real choice and not four shades of the same green.
 */
export function recommendColours(chips: string[], max = 4): MaterialColour[] {
  const out: MaterialColour[] = [], hues = new Set<string>();
  for (const c of chips) {
    if (!isHex(c)) continue;
    const m = nearestMaterial(c), hue = m.name.replace(/ \d+$/, "");
    if (hues.has(hue)) continue;
    hues.add(hue); out.push(m);
    if (out.length >= max) break;
  }
  return out.length ? out : [FALLBACK_COLOUR];
}

/** A colour's display: its code in capitals and, when it is a Material swatch, its name. */
export function colourLabel(hex: string): MaterialColour {
  const up = hex.toUpperCase(), m = nearestMaterial(hex);
  return { hex: up, name: m.hex.toUpperCase() === up ? m.name : "" };
}

/** The search cover's caret in the chosen colour, kept readable: dark colours lifted on the dark card, pale ones deepened on white. */
export function caretColour(hex: string, dark: boolean): string {
  const [r, g, b] = rgb(hex), y = luminance(hex);
  const to = (t: number, k: number) => [r, g, b].map((v) => Math.round(v + (t - v) * k));
  if (dark && y < 0.12) return `rgb(${to(255, 0.55).join(",")})`;
  if (!dark && y > 0.6) return `rgb(${to(0, 0.45).join(",")})`;
  return hex;
}
