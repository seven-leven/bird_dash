/**
 * Draws docs/assets/guide/ — the visual half of docs/DESIGN.md, one image per section, each
 * set beside the section it shows. Run `npm run generate` after changing a token in
 * src/styles/accents.css or an icon in src/ui/icons.ts. The colours and the contrast maths are in ./palette.ts; the drawing
 * kit it shares with the icon sheet is in ./guideDrawing.ts.
 */
import { mkdir } from 'node:fs/promises';
import sharp, { type OverlayOptions } from 'sharp';
import { ICONS, isIconName } from '../../src/ui/icons.ts';
import { PRINCIPLES } from './principles.ts';
import { ACCENT_HEX, accentMenu, contrast, STONE, TEAL, UNDRAWN, whiteOnBlack } from './palette.ts';
import { type Io, readJson, realIo } from '../lib/io.ts';
import { PATHS } from '../lib/paths.ts';
import type { CollectionEntry } from '../../src/data/files.ts';
import { drawings, drawnOf, matches, matchesDrawn, ratio } from '../../src/domain/countWords.ts';
import {
  balanceTwoLines,
  caps,
  FONT,
  icon,
  iconGroups,
  INK,
  LABEL,
  line,
  MUTED,
  PAPER,
  para,
  rect,
  RULE,
  rule,
  RULE_SOFT,
  serif,
  SERIF_FACE,
  statement,
  svgDocument,
  text,
  thaana,
  W,
  wrapText,
  X,
} from './guideDrawing.ts';

/** The corner radii and the two speeds, as the site's CSS defines them (px and ms). */
export interface FormTokens {
  controlPx: number;
  cardPx: number;
  fastMs: number;
  slowMs: number;
}

/**
 * The form tokens, from the text of tokens.css and utilities.css (rem at 16px to the rem).
 * Throws when one is missing, so a renamed token fails the guide instead of a number
 * going stale on it.
 */
export function formTokensFrom(tokensCss: string, utilitiesCss: string): FormTokens {
  const rem = (name: string) => {
    const found = tokensCss.match(new RegExp(`--wi-radius-${name}:\\s*([\\d.]+)rem`));
    if (!found) throw new Error(`tokens.css has no --wi-radius-${name} in rem`);
    return Number(found[1]) * 16;
  };
  const ms = (name: string) => {
    const found = utilitiesCss.match(
      new RegExp(`@utility duration-${name} \\{\\s*transition-duration:\\s*(\\d+)ms`),
    );
    if (!found) throw new Error(`utilities.css has no duration-${name} in ms`);
    return Number(found[1]);
  };
  return { controlPx: rem('control'), cardPx: rem('card'), fastMs: ms('fast'), slowMs: ms('slow') };
}

/** The form tokens as the site's CSS defines them now, so the guide quotes what the site uses. */
export async function readFormTokens(io: Io = realIo): Promise<FormTokens> {
  return formTokensFrom(await io.readText(PATHS.tokensCss), await io.readText(PATHS.utilitiesCss));
}

/**
 * Every section has the same shape: a fine rule, a small label, a statement in
 * the serif, then one line of specifics. Returns the markup and where the
 * section's demonstration starts.
 */
function section(y: number, label: string, says: string, specifics: string) {
  const svg = rule(y) + caps(X, y + 52, label) + statement(X, y + 98, says, 34) +
    text(X, y + 132, specifics, 16, MUTED);
  return { svg, top: y + 176 };
}

function ramp(y: number, name: string, colors: Record<string, string>): string {
  const steps = Object.entries(colors);
  const w = (W - 2 * X) / steps.length;
  return steps.map(([step, hex], i) => {
    const on = contrast(hex, '#ffffff') > 3 ? '#ffffff' : INK;
    const x = X + i * w;
    return rect(x, y, w - 6, 78, hex, 8, `stroke="${RULE}"`) +
      text(x + 10, y + 30, `${name}-${step}`, 16, on, 600) + text(x + 10, y + 56, hex, 15, on);
  }).join('');
}

/** The colours of one theme, as the role cards and the states draw them. */
const theme = (dark: boolean) =>
  dark
    ? {
      card: STONE['900'],
      backing: STONE['600'],
      page: STONE['950'],
      surface: STONE['950'],
      fill: STONE['800'],
      ink: STONE['100'],
      hover: STONE['200'],
      muted: STONE['400'],
      border: STONE['800'],
      text: ['#ffffff', STONE['300'], STONE['400']],
      ring: TEAL['500'],
    }
    : {
      card: '#ffffff',
      backing: STONE['400'],
      page: STONE['50'],
      surface: '#ffffff',
      fill: STONE['100'],
      ink: STONE['900'],
      hover: STONE['800'],
      muted: STONE['500'],
      border: STONE['200'],
      text: [STONE['900'], STONE['600'], STONE['500']],
      ring: TEAL['700'], // 500 is too pale on white for a ring
    };

/** A card in one theme's colours, labelled in the corner (by its theme, unless named). */
const themeCard = (x: number, y: number, w: number, h: number, dark: boolean, label?: string) => {
  const t = theme(dark);
  return rect(x, y, w, h, t.card, 12, `stroke="${RULE}"`) +
    caps(x + 24, y + 32, label ?? (dark ? 'Dark theme' : 'Light theme'), t.muted);
};

/**
 * Where colour belongs, drawn in one theme: each role shown in its real colours
 * on a card of that theme, with its name and its tokens.
 */
function roleCard(x: number, y: number, w: number, dark: boolean) {
  const t = theme(dark);
  const aa = (ax: number, ay: number, fill: string, size = 18) =>
    text(ax, ay, 'Aa', size, fill, 600);
  // A colour close to the card's own (white on white, a border's grey) is set in a grey
  // frame, so it shows as a colour instead of a gap.
  const swatch = (fill: string, sx: number, sy: number) =>
    rect(sx - 3, sy - 3, 62, 34, t.backing, 8) + rect(sx, sy, 56, 28, fill, 6);
  // Each sample is drawn in a 56 × 28 box whose top-left corner is (sx, sy).
  const roles: [string, string, (sx: number, sy: number) => string][] = [
    ['Page', dark ? 'stone-950' : 'stone-50', (sx, sy) => swatch(t.page, sx, sy)],
    [
      'Surface: header, sidebar, menus',
      dark ? 'stone-950 / 900' : 'white',
      (sx, sy) => swatch(t.surface, sx, sy),
    ],
    [
      'Text: strong, body, muted',
      dark ? 'white / stone-300 / 400' : 'stone-900 / 600 / 500',
      (sx, sy) => t.text.map((c, i) => aa(sx + i * 22, sy + 20, c, 14)).join(''),
    ],
    [
      'Borders and dividers',
      dark ? 'stone-800' : 'stone-200 / 100',
      (sx, sy) => swatch(t.border, sx, sy),
    ],
    [
      'Focus ring, current marker',
      dark ? 'accent-500' : 'accent-700',
      (sx, sy) => rect(sx, sy + 12, 56, 4, t.ring, 2),
    ],
    [
      'Primary button',
      'accent-700 + white',
      (sx, sy) => rect(sx, sy, 56, 28, TEAL['700'], 6) + aa(sx + 15, sy + 19, '#ffffff', 14),
    ],
  ];
  const row = 46;
  const top = y + 52;
  let svg = themeCard(x, y, w, 52 + roles.length * row + 12, dark);
  roles.forEach(([name, tokens, sample], i) => {
    const ry = top + i * row;
    svg += line(x + 24, ry, x + w - 24, ry, t.border) + sample(x + 24, ry + 9) +
      text(x + 100, ry + 29, name, 15, t.ink) +
      text(x + w - 24, ry + 29, tokens, 15, t.muted, 400, 'text-anchor="end"');
  });
  return { svg, bottom: top + roles.length * row + 12 };
}

/** The four states of a `.nav-item`, at one scale, in one theme. */
function navStates(x: number, y: number, w: number, dark: boolean): string {
  const t = theme(dark);
  const item = (i: number, label: string, color: string, filled: boolean) => {
    const ix = x + 24 + i * 140;
    const iy = y + 56;
    return (filled ? rect(ix, iy, 124, 40, t.fill, 6) : '') +
      icon('bird', ix + 12, iy + 10, 20, color) + text(ix + 40, iy + 26, label, 16, color, 500);
  };
  const focusX = x + 24 + 3 * 140;
  return themeCard(x, y, w, 128, dark) + item(0, 'Default', t.muted, false) +
    item(1, 'Hover', t.hover, true) + item(2, 'Current', t.ink, true) +
    rect(x + 24 + 2 * 140 + 10, y + 94, 104, 2.5, t.ring, 2) +
    item(3, 'Focus', t.muted, false) +
    rect(focusX - 4, y + 52, 132, 48, 'none', 9, `stroke="${t.ring}" stroke-width="2.5"`);
}

/** The three kinds of link, in one theme: in the accent inside, neutral out, plain in the footer. */
function linkStates(x: number, y: number, w: number, dark: boolean): string {
  const t = theme(dark);
  const inside = dark ? TEAL['400'] : TEAL['700'];
  const out = dark ? STONE['300'] : STONE['600'];
  const link = (i: number, label: string, color: string, cls: string, use: string, extra = '') => {
    const lx = x + 24 + i * 188;
    return text(lx, y + 80, label, 16, color, 500, extra) +
      text(lx, y + 106, cls, 14, t.ink, 600) +
      text(lx + 6 + cls.length * 8.6, y + 106, use, 14, t.muted);
  };
  return themeCard(x, y, w, 128, dark, 'Links') +
    link(0, 'Next drawing', inside, '.link', 'on the site') +
    link(1, 'GitHub', out, '.link-out', 'leaves it', 'text-decoration="underline"') +
    icon('externalLink', x + 24 + 188 + 60, y + 67, 14, out) +
    link(2, 'About', out, '.footer-link', 'the footer');
}

type Overlay = OverlayOptions;

/** An undrawn tile, `size` px square at (x, y): the icon, centred, faint on the tile grey. */
export function undrawnTile(
  iconBody: string,
  theme: keyof typeof UNDRAWN,
  x: number,
  y: number,
  size: number,
): string {
  const { background, ink } = UNDRAWN[theme];
  const scale = (size * 0.56) / 24; // the icon is 56% of the tile, as on the site
  const offset = (size - 24 * scale) / 2;
  return rect(x, y, size, size, STONE[background]) +
    `<g transform="translate(${x + offset} ${y + offset}) scale(${scale})" fill="none" ` +
    `stroke="${STONE[ink]}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">` +
    `${iconBody}</g>`;
}

/** A section of the guide as its own image: its name, and the band of the page it is. */
export interface GuidePart {
  name: string;
  top: number;
  height: number;
}

/** The archive's first drawing, the bird the type specimen names, shown as the drawn tile. */
const SPECIMEN = { collection: 'birds', id: '001' } as const;

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];

/**
 * The guide as one SVG, the images laid over it (the Dhivehi samples, which the SVG
 * renderer cannot shape, and the drawn tile's drawing), and the parts it is cut into.
 */
export async function designGuide(
  collections?: CollectionEntry[], // defaults to public/collections.json
  io: Io = realIo,
): Promise<{ svg: string; overlays: Overlay[]; cuts: GuidePart[] }> {
  const cols = collections ?? await readJson<CollectionEntry[]>(io, PATHS.collections);
  const parts: string[] = [];
  const overlays: Overlay[] = [];
  // Where each part starts: the opening at the top, each section at its rule (left out).
  const starts: [string, number][] = [['manifesto', 0]];
  const cut = (name: string, ruleY: number) => starts.push([name, ruleY]);

  // ── Title: the manifesto's name, then the one idea everything follows from ──
  parts.push(
    caps(X, 96, 'Design manifesto') + statement(X, 172, 'Wildlife Illustrated', 68) +
      serif(X, 238, 'The drawings carry the colour.', 28, INK) +
      serif(X, 276, 'Everything around them makes room.', 28, INK),
  );

  // ── The five principles, side by side: icon, number, title, and the principle ──
  let y = 336;
  parts.push(rule(y));
  const colW = (W - 2 * X) / PRINCIPLES.length;
  PRINCIPLES.forEach((p, i) => {
    const x = X + i * colW + (i ? 28 : 0);
    parts.push(
      (i ? line(x - 28, y + 72, x - 28, y + 420, RULE_SOFT) : '') +
        icon(p.icon, x, y + 72, 36, INK) +
        caps(x, y + 164, `P${i + 1}`) +
        // Every heading in two even lines, so the five share one shape and one top.
        para(
          x,
          y + 214,
          balanceTwoLines(p.title),
          38,
          `${SERIF_FACE} font-size="30" fill="${INK}"`,
        ) +
        para(
          x,
          y + 304,
          wrapText(p.summary, 24),
          29,
          `${FONT} font-size="18" fill="${STONE['700']}"`,
        ),
    );
  });
  y += 492;

  // ── Colour ──
  cut('01-colour', y);
  let s = section(
    y,
    'Colour',
    'Quiet ground, clear signal.',
    'Stone for surfaces and text; one accent per collection, kept for meaning (teal shown).',
  );
  parts.push(s.svg, ramp(s.top, 'stone', STONE), ramp(s.top + 90, 'accent', TEAL));
  const cardW = (W - 2 * X - 40) / 2;
  const card = roleCard(X, s.top + 200, cardW, false);
  parts.push(card.svg, roleCard(X + cardW + 40, s.top + 200, cardW, true).svg);

  // The accent menu, as a slim strip: every hue a collection may pick, and who has.
  const menu = await accentMenu();
  const usedBy = (hue: string) =>
    cols.filter((c) => (c.accent ?? 'teal') === hue).map((c) => c.label).join(', ');
  const ry = card.bottom + 48;
  parts.push(
    caps(X, ry, 'Accent menu') +
      serif(X + 168, ry, 'picked per collection in collections.json; the marker shade beneath', 16),
  );
  const sw = (W - 2 * X) / menu.length;
  menu.forEach((hue, i) => {
    const hex = ACCENT_HEX[hue];
    // A guard for a new accent added to accents.css without its hex values; the real data has them all.
    /* c8 ignore next 3 */
    if (!hex) {
      throw new Error(`design guide: no hex values for accent "${hue}" (add it to ACCENT_HEX)`);
    }
    const x = X + i * sw;
    const who = usedBy(hue);
    parts.push(
      rect(x, ry + 16, sw - 6, 30, hex[700], 6) + text(x + 9, ry + 36, hue, 15, '#ffffff', 600) +
        rect(x, ry + 50, sw - 6, 3, hex[500], 1.5) +
        text(x, ry + 76, who || 'free', 15, who ? INK : LABEL, who ? 600 : 400),
    );
  });
  y = ry + 118;

  // ── Type: one name as the specimen, then the scale ──
  const sizes: [string, number, number, string, string][] = [
    ['text-3xl', 30, 700, 'ރޭރު', 'Dhivehi title in the viewer'],
    ['text-xl', 20, 600, 'Lesser Whistling-Duck', 'English title, with no Dhivehi name'],
    ['text-base', 16, 600, 'Ducks, Geese, and Waterfowl', 'Section headings, sidebar title'],
    ['text-sm', 14, 500, 'Search all collections…', 'Controls, body text, tile titles'],
    ['text-xs', 12, 400, '4 of 8 drawn · FROM THE ILLUSTRATOR', 'Counts, labels, badges, keys'],
  ];
  cut('02-type', y);
  s = section(
    y,
    'Type',
    'Useful, never loud.',
    `The system sans-serif, and Faruma for Thaana. ${
      NUMBER_WORDS[sizes.length]
    } sizes and no others.`,
  );
  parts.push(s.svg);
  // One name in its three languages, in the order and proportions the site uses:
  // Dhivehi first and largest, English second, the scientific name small and italic.
  const hero = s.top + 64;
  const names: [string, number, string][] = [
    ['Dhivehi', hero, 'first, a step larger: Faruma reads small'],
    ['English', hero + 64, 'second; what search results lead with'],
    ['Scientific', hero + 102, 'last, italic; it can wait for the viewer'],
  ];
  overlays.push(await thaana('ރޭރު', X, hero, 76));
  parts.push(
    text(X, hero + 64, 'Lesser Whistling-Duck', 44, INK, 600, 'letter-spacing="-0.5"') +
      text(X, hero + 102, 'Dendrocygna javanica', 20, MUTED, 400, 'font-style="italic"') +
      names.map(([label, base, note]) =>
        caps(X + 820, base, label) + text(X + 950, base, note, 15, LABEL)
      )
        .join(''),
  );
  let ty = hero + 176;
  for (const [token, px, weight, sample, use] of sizes) {
    if (token === 'text-3xl') overlays.push(await thaana(sample, X, ty, px));
    else parts.push(text(X, ty, sample, px, INK, weight));
    parts.push(
      text(X + 820, ty, token, 15, INK, 600) + text(X + 920, ty, `${px}px`, 15, MUTED) +
        text(X + 980, ty, use, 15, MUTED),
    );
    ty += 46;
  }
  y = ty + 30;

  // ── Language: the counts as countWords.ts words them, and the plain way to say a thing ──
  cut('03-language', y);
  s = section(
    y,
    'Language',
    'Say what is true.',
    'Counts are worded in one place (countWords.ts), the same wherever they appear. Sentence case.',
  );
  parts.push(s.svg);
  const counts: [string, string][] = [
    [drawnOf(15, 204), 'progress, in the footer and About'],
    [ratio(4, 8), 'a family in the sidebar'],
    [drawings(2), 'a month of drawings'],
    [matchesDrawn(10, 1), 'a search, in the dropdown'],
    [matches(4), 'a search of months; never “results”'],
  ];
  const plain: [string, string][] = [
    ['Clear search', 'Clear Search'],
    ['Switch to dark mode', 'Moon'],
    ['Nothing drawn yet', 'No data'],
    ['Read more', 'Click here'],
  ];
  parts.push(caps(X, s.top, 'Counts'), caps(X + 760, s.top, 'Say'), caps(X + 1000, s.top, 'Not'));
  counts.forEach(([words, where], i) => {
    const cy = s.top + 40 + i * 36;
    parts.push(text(X, cy, words, 18, INK, 600) + text(X + 260, cy, where, 15, MUTED));
  });
  plain.forEach(([say, not], i) => {
    const cy = s.top + 40 + i * 36;
    parts.push(
      text(X + 760, cy, say, 18, INK, 600) +
        text(X + 1000, cy, not, 18, LABEL, 400, 'text-decoration="line-through"'),
    );
  });
  y = s.top + 40 + counts.length * 36 + 30;

  // ── Form and motion ──
  cut('04-form', y);
  s = section(
    y,
    'Form and motion',
    'A quiet frame for the work.',
    'Three corner treatments, spacing in steps of 4px, and two speeds.',
  );
  parts.push(s.svg);
  const sy = s.top;
  const corner = (x: number, rx: number, h: number, name: string, use: string) =>
    rect(x, sy + (52 - h) / 2, 150, h, '#ffffff', rx, `stroke="${STONE['300']}"`) +
    text(x, sy + 80, name, 15, INK, 600) + text(x, sy + 101, use, 15, LABEL);
  const form = await readFormTokens(io);
  parts.push(
    corner(
      X,
      form.controlPx,
      52,
      `rounded-control · ${form.controlPx}px`,
      'buttons, inputs, badges',
    ) +
      corner(X + 200, form.cardPx, 52, `rounded-card · ${form.cardPx}px`, 'tiles, panels, menus') +
      corner(X + 400, 14, 28, 'rounded-full', 'count pills, progress bar'),
  );
  [4, 8, 12, 16, 24, 48].forEach((px, i) => {
    const x = X + 640 + i * 60;
    parts.push(
      rect(x, sy + 52 - px, px, px, STONE['300'], 2) + text(x, sy + 80, `${px}`, 15, INK, 600),
    );
  });
  parts.push(text(X + 640, sy + 101, 'spacing steps (px)', 15, LABEL));
  parts.push(
    text(X + 1040, sy + 20, `duration-fast · ${form.fastMs}ms`, 15, INK, 600) +
      text(X + 1040, sy + 41, 'hover, colour', 15, LABEL) +
      text(X + 1040, sy + 80, `duration-slow · ${form.slowMs}ms`, 15, INK, 600) +
      text(X + 1040, sy + 101, 'things that move', 15, LABEL),
  );
  y = sy + 156;

  // ── States: default, hover, current and focus, then the links, in both themes ──
  cut('05-states', y);
  s = section(
    y,
    'States',
    'Make interaction legible.',
    'Current is a grey fill, strong text and the accent marker; focus is an accent ring. ' +
      'Links in the accent stay on the site.',
  );
  parts.push(
    s.svg,
    navStates(X, s.top, cardW, false),
    navStates(X + cardW + 40, s.top, cardW, true),
    linkStates(X, s.top + 152, cardW, false),
    linkStates(X + cardW + 40, s.top + 152, cardW, true),
  );
  y = s.top + 152 + 184;

  // ── Icons ──
  cut('08-icons', y);
  s = section(
    y,
    'Icons',
    'One family, one meaning.',
    'A 24px grid, a 2px stroke, round ends, no fills. The groups share one column grid.',
  );
  parts.push(s.svg);
  const groups = iconGroups(X, s.top + 10, {
    cols: 13, // two tracks of six, one empty column between them
    tracks: 2,
    size: 30,
    cell: 95,
    row: 152,
    label: 14,
    name: 14,
    gap: 30,
  }, INK);
  parts.push(groups.svg);
  y = groups.bottom + 36;

  // ── Tiles: a drawing on its paper, then what is not drawn yet, light beside dark ──
  cut('09-tiles', y);
  s = section(
    y,
    'Tiles',
    'Paper or possibility.',
    'A drawing sits on white paper in either theme; an undrawn tile shows its collection icon, ' +
      'faint on the tile grey.',
  );
  parts.push(s.svg);
  const P = 120;
  const gap = 16;
  const inset = 6;
  const iconed = cols.filter((c) => isIconName(c.icon));
  const darkX = X + (iconed.length + 1) * (P + gap) + 48;
  const tileY = s.top + 6;
  const drawing = await sharp(`${PATHS.thumb(SPECIMEN.collection)}${SPECIMEN.id}.webp`)
    .resize(P - 2 * inset, P - 2 * inset, { fit: 'contain', background: '#ffffff' })
    .toBuffer();
  parts.push(caps(X, s.top - 10, 'Light'), caps(darkX, s.top - 10, 'Dark'));
  for (const [theme, left] of [['light', X], ['dark', darkX]] as const) {
    // The drawn tile: white paper, the drawing inside, its id badge over the corner.
    parts.push(
      rect(left, tileY, P, P, '#ffffff'),
      rect(left - 1, tileY - 1, P + 2, P + 2, 'none', 0, `stroke="${RULE}"`),
      text(left, tileY + P + 26, 'Drawn', 15, LABEL),
      text(left + P + gap, tileY + P + 26, 'Not drawn yet', 15, LABEL),
    );
    overlays.push({ input: drawing, left: left + inset, top: tileY + inset });
    iconed.forEach((c, i) => {
      const x = left + (i + 1) * (P + gap);
      parts.push(
        undrawnTile(ICONS[c.icon as keyof typeof ICONS].body, theme, x, tileY, P),
        rect(x - 1, tileY - 1, P + 2, P + 2, 'none', 0, `stroke="${RULE}"`),
      );
    });
  }
  y = tileY + P + 80;

  // ── The ending, set like the opening ──
  cut('closing', y);
  parts.push(
    rule(y) + serif(X, y + 76, 'Let the drawings speak. Let the interface be clear.', 28, INK) +
      serif(X, y + 114, 'Let the rules serve the work.', 28, INK),
  );
  const height = y + 180;

  // The id badge (IdBadge's overlay) goes over the drawing, so it is laid on after it.
  const badge = Buffer.from(svgDocument(
    44,
    22,
    rect(0, 0, 44, 22, 'rgba(0,0,0,0.5)', 6) +
      `<text x="22" y="15.5" font-family="Consolas, Menlo, monospace" font-size="12" ` +
      `font-weight="600" fill="rgba(255,255,255,0.7)" text-anchor="middle">#${SPECIMEN.id}</text>`,
  ));
  for (const left of [X, darkX]) overlays.push({ input: badge, left: left + 6, top: tileY + 6 });

  const svg = svgDocument(W, height, rect(0, 0, W, height, PAPER) + parts.join(''));
  // Each part runs from just below its rule to just above the next one.
  const cuts = starts.map(([name, at], i) => {
    const top = i ? at + 2 : 0;
    const next = starts[i + 1];
    return { name, top, height: (next ? next[1] - 1 : height) - top };
  });
  return { svg, overlays, cuts };
}

/** The contrast figures quoted in docs/DESIGN.md, one line each. */
export function contrastReport(): string[] {
  const pairs: [string, string, string][] = [
    ['text stone-900 on white', STONE['900'], '#ffffff'],
    ['muted stone-500 on white', STONE['500'], '#ffffff'],
    ['muted stone-400 on stone-950', STONE['400'], STONE['950']],
    ['text stone-100 on stone-950', STONE['100'], STONE['950']],
    ['white on accent-700 (button)', '#ffffff', TEAL['700']],
    ['accent-500 progress on white', TEAL['500'], '#ffffff'],
    ['accent-700 ring on white', TEAL['700'], '#ffffff'],
    ['accent-500 ring on stone-950', TEAL['500'], STONE['950']],
    ['white 70% on black', whiteOnBlack(0.7), '#000000'],
    ['body stone-300 on stone-950', STONE['300'], STONE['950']],
    [
      `undrawn icon stone-${UNDRAWN.light.ink} on stone-${UNDRAWN.light.background}`,
      STONE[UNDRAWN.light.ink],
      STONE[UNDRAWN.light.background],
    ],
    [
      `dark undrawn icon stone-${UNDRAWN.dark.ink} on stone-${UNDRAWN.dark.background}`,
      STONE[UNDRAWN.dark.ink],
      STONE[UNDRAWN.dark.background],
    ],
  ];
  return pairs.map(([label, a, b]) => `  ${contrast(a, b).toFixed(1)}:1  ${label}`);
}

/**
 * Draw the guide and cut it into its parts, `guide/<part>.png` in `dir` (docs/assets/ by
 * default). Returns the paths written, in order.
 */
export async function writeDesignGuide(io: Io, dir: string = PATHS.docsAssets): Promise<string[]> {
  const { svg, overlays, cuts } = await designGuide(undefined, io);
  const page = await sharp(new TextEncoder().encode(svg)).composite(overlays).png().toBuffer();
  await mkdir(`${dir}/guide`, { recursive: true });
  const paths: string[] = [];
  for (const { name, top, height } of cuts) {
    const path = `${dir}/guide/${name}.png`;
    await sharp(page).extract({ left: 0, top, width: W, height }).png().toFile(path);
    paths.push(path);
  }
  return paths;
}
