import { day, file, sampleRepo, COMMON_LABELS } from './helpers';

/** Design Tokens: started this week (date changelogs). */
export const designTokens = sampleRepo(
  'design-tokens',
  'One set of color, type and spacing tokens for the web and mobile apps.',
  [
    file(
      'README.md',
      `# Design Tokens

One set of color, type and spacing values for both apps.

- What's in use today: [[color-inventory]]
- The first proposal: [[token-set]]
`,
    ),
    file(
      'docs/notes/color-inventory.md',
      `# Color inventory

The web app uses 41 distinct colors. Eleven are near-duplicates. The mobile app is next.

Feeds into [[token-set]].
`,
    ),
    file(
      'docs/notes/token-set.md',
      `# Token set (draft)

- \`color.text.primary\`, \`color.text.muted\`
- \`space.1\` to \`space.8\` on a 4 px grid

Based on the [[color-inventory]].
`,
    ),
    file(
      `.teamsync/changelog/${day(-1)}.md`,
      `## Started

- Color inventory for the web app
`,
    ),
    file(
      'src/tokens/color.json',
      `{
  "color": {
    "text": { "primary": "#EFECE7", "muted": "#A39C8F" },
    "surface": { "base": "#121212", "raised": "#1E1E1E" }
  }
}
`,
    ),
    file(
      'docs/architecture.md',
      `# Architecture

The tokens live in one JSON file per kind, starting with color in \`src/tokens\`. A build step turns them into the files each app reads.

Background: [[color-inventory]] and [[token-set]].
`,
    ),
    file(
      'docs/development.md',
      `# Development

Change a value in \`src/tokens\`, run the build and check both apps before merging. The tests in \`tests/\` check that every color is a valid hex value.
`,
    ),
    file(
      'tests/color.test.ts',
      `import tokens from '../src/tokens/color.json';

test('every color is a hex value', () => {
  const values = [...Object.values(tokens.color.text), ...Object.values(tokens.color.surface)];
  expect(values.every((v) => /^#[0-9A-F]{6}$/i.test(v))).toBe(true);
});
`,
    ),
  ],
  [
    {
      n: 1, title: 'Inventory colors in the web app', by: 'mira', to: ['mira'], labels: ['research'], opened: -2, closed: -1,
      text: 'List every color in the stylesheets with where it is used.',
      estimate: { value: 4, unit: 'hours' }, actual: { value: 5, unit: 'hours' },
    },
    {
      n: 2, title: 'Inventory colors in the mobile app', by: 'mira', to: ['visitor'], labels: ['research'], opened: -2,
      text: 'Same list for the mobile app’s theme file.',
      estimate: { value: 4, unit: 'hours' }, due: 2,
    },
    {
      n: 3, title: 'Propose a first token set', by: 'mira', to: ['mira'], labels: ['feature'], opened: -2,
      text: 'Text, surface and accent colors, plus a spacing scale and a type scale.',
      estimate: { low: 1, high: 2, unit: 'days' }, due: 7, sub: [4, 5, 6], rollup: 'auto',
    },
    {
      n: 4, title: 'Color tokens: text, surface and accent', by: 'mira', to: ['mira'], labels: ['feature'], opened: -1,
      text: 'Text and surface colors are drafted in src/tokens/color.json. Accent colors are next.',
      estimate: { value: 1, unit: 'days' }, due: 4,
    },
    {
      n: 5, title: 'Spacing scale on a 4 px grid', by: 'mira', to: ['mira'], labels: ['feature'], opened: -1,
      text: 'space.1 to space.8.',
      estimate: { value: 2, unit: 'hours' }, due: 6,
    },
    {
      n: 6, title: 'Type scale for headings and body text', by: 'mira', to: ['mira'], labels: ['feature'], opened: -1,
      text: 'Sizes and line heights that read well on a phone and on a desktop screen.',
      estimate: { value: 4, unit: 'hours' }, due: 7,
    },
    {
      n: 7, title: 'Color inventory', by: 'mira', to: ['mira'], labels: ['research'], opened: -2,
      text: 'Every color in use today in both apps, with where it is used.',
      estimate: { value: 1, unit: 'days' }, due: 2, sub: [1, 2], rollup: 'auto',
    },
    {
      n: 8, title: 'Build step for the token files', by: 'mira', labels: ['chore'], opened: -1,
      text: 'Turn the JSON tokens into the files each app reads.',
      estimate: { low: 1, high: 2, unit: 'days' }, due: 14,
    },
  ],
  COMMON_LABELS,
);
