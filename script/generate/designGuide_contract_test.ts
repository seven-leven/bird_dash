import { test } from 'vitest';
import { glob, readFile } from 'node:fs/promises';
import { assertEquals, assertMatch, assertStringIncludes, assertThrows } from '@std/assert';
import {
  contrastReport,
  designGuide,
  formTokensFrom,
  readFormTokens,
  undrawnTile,
} from './designGuide.ts';
import { iconSheetSvg } from './iconSheet.ts';
import { accentMenu, STONE, UNDRAWN } from './palette.ts';
import { ICON_GROUPS, ICONS } from '../../src/ui/icons.ts';
import { readJson, realIo } from '../lib/io.ts';
import { drawnOf, matchesDrawn } from '../../src/domain/countWords.ts';
import type { CollectionEntry } from '../../src/data/files.ts';

// The generated images are drawn from the real tokens, icons and data, so these
// read utilities.css and collections.json.

test('the guide names every accent hue on the menu and who uses each', async () => {
  const { svg } = await designGuide();
  for (const hue of await accentMenu()) assertStringIncludes(svg, `>${hue}</text>`);

  const collections = await readJson<CollectionEntry[]>(realIo, './public/collections.json');
  for (const c of collections) assertStringIncludes(svg, `>${c.label}</text>`);
  assertStringIncludes(svg, '>free</text>'); // hues no collection has taken yet
});

test('the guide and the icon sheet both show every icon, under its group', async () => {
  const guide = (await designGuide()).svg;
  const sheet = iconSheetSvg();
  for (const svg of [guide, sheet]) {
    for (const group of ICON_GROUPS) {
      assertStringIncludes(svg, `>${group.label.toUpperCase()}</text>`);
      for (const name of group.icons) {
        assertStringIncludes(svg, `>${name}</text>`);
        assertStringIncludes(svg, ICONS[name].body);
      }
    }
  }
});

test("the guide shows every collection's undrawn tile, light and dark", async () => {
  const { svg, overlays } = await designGuide();
  const collections = await readJson<CollectionEntry[]>(realIo, './public/collections.json');
  for (const c of collections) {
    const body = ICONS[c.icon as keyof typeof ICONS].body;
    assertEquals(svg.split(body).length - 1 >= 2, true, `${c.id}: light and dark`);
  }
  for (const theme of ['light', 'dark'] as const) {
    assertStringIncludes(svg, `stroke="${STONE[UNDRAWN[theme].ink]}" stroke-width="1.5"`);
  }
  // The specimen and the type scale in Faruma, then the drawn tile and its badge, light and dark.
  assertEquals(overlays.length, 6);
  assertStringIncludes(svg, '>Drawn</text>');
});

test('the type scale the guide shows is the one the site uses, and it counts it right', async () => {
  const { svg } = await designGuide();
  const shown = [...svg.matchAll(/>(text-(?:xs|sm|base|lg|\d?xl))<\/text>/g)].map((m) => m[1]);
  const used = new Set<string>();
  for await (const path of glob('src/**/*.vue')) {
    const source = await readFile(path, 'utf8');
    for (const m of source.matchAll(/\btext-(xs|sm|base|lg|\d?xl)\b/g)) used.add(`text-${m[1]}`);
  }
  assertEquals(new Set(shown), used);
  assertStringIncludes(svg, 'Five sizes and no others.');
  assertEquals(shown.length, 5);
});

test('the guide words its counts with countWords.ts and shows the three kinds of link', async () => {
  const { svg } = await designGuide();
  assertStringIncludes(svg, `>${drawnOf(15, 204)}</text>`);
  assertStringIncludes(svg, `>${matchesDrawn(10, 1)}</text>`);
  for (const cls of ['.link', '.link-out', '.footer-link']) {
    assertStringIncludes(svg, `>${cls}</text>`);
  }
});

test('the guide is cut into parts that run top to bottom, without a gap wider than a rule', async () => {
  const { svg, cuts } = await designGuide();
  const height = Number(/height="(\d+)"/.exec(svg)![1]);
  assertEquals(cuts[0]!.top, 0);
  for (const [i, part] of cuts.entries()) {
    const next = cuts[i + 1];
    const end = part.top + part.height;
    if (next) assertEquals(next.top - end, 3, `${part.name} to ${next.name}`); // the rule, left out
    else assertEquals(end, height);
  }
  assertEquals(cuts.map((c) => c.name), [
    'manifesto',
    '01-colour',
    '02-type',
    '03-language',
    '04-form',
    '05-states',
    '08-icons',
    '09-tiles',
    'closing',
  ]);
});

test("an undrawn tile is the icon, centred at 56%, in the theme's ink on its grey", () => {
  const tile = undrawnTile('<path d="M0 0"/>', 'dark', 10, 20, 100);
  assertStringIncludes(tile, `fill="${STONE[UNDRAWN.dark.background]}"`);
  assertStringIncludes(tile, 'translate(32 42) scale(2.3333333333333335)');
  assertStringIncludes(tile, `stroke="${STONE[UNDRAWN.dark.ink]}"`);
});

test('the contrast report gives a ratio for every pair the guide quotes', () => {
  const lines = contrastReport();
  assertEquals(lines.length, 12);
  for (const line of lines) assertMatch(line, /^ {2}\d+\.\d:1 {2}\S/);
  assertStringIncludes(lines.join('\n'), 'muted stone-500 on white');
});

test('a collection with no accent set is listed under teal, the default', async () => {
  const collections = await readJson<CollectionEntry[]>(realIo, './public/collections.json');
  const unset = collections.map((c, i) =>
    i === 0 ? { ...c, accent: undefined, label: 'Unaccented' } : c
  );
  const { svg } = await designGuide(unset);
  assertMatch(svg, />[^<]*Unaccented[^<]*<\/text>/);
});

test('the guide quotes the corner radii and the speeds the site’s CSS defines', async () => {
  const form = await readFormTokens();
  assertEquals(form, { controlPx: 6, cardPx: 12, fastMs: 150, slowMs: 300 });
  const { svg } = await designGuide();
  for (
    const quoted of [
      `rounded-control · ${form.controlPx}px`,
      `rounded-card · ${form.cardPx}px`,
      `duration-fast · ${form.fastMs}ms`,
      `duration-slow · ${form.slowMs}ms`,
    ]
  ) assertStringIncludes(svg, quoted);
});

test('a form token missing from the CSS fails the guide instead of going stale on it', () => {
  const tokens = '--wi-radius-control: 0.375rem; --wi-radius-card: 0.75rem;';
  const main = '@utility duration-fast {\n  transition-duration: 150ms;\n}\n' +
    '@utility duration-slow {\n  transition-duration: 300ms;\n}';
  assertEquals(formTokensFrom(tokens, main).cardPx, 12);
  assertThrows(() => formTokensFrom('', main), Error, 'tokens.css has no --wi-radius-control');
  assertThrows(() => formTokensFrom(tokens, ''), Error, 'utilities.css has no duration-fast');
});
