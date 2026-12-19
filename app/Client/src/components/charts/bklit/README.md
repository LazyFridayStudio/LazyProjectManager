# bklit, vendored

The chart source under this folder is [bklit](https://bklit.com)'s, MIT
licensed — see `LICENSE` beside this file. It came from the shadcn registry at
`https://bklit.com/r/<name>.json` on 2026-10-20, with `bklit/bklit-ui` at
`7167844`, as the items `gauge-chart` and `line-chart` and everything those
two depend on.

bklit is meant to be installed with `shadcn add`, into an app that runs Tailwind.
This app has neither, so it was copied in by hand and changed in these ways,
and no others:

- **Tailwind became a module.** Every class string became a lookup in
  `utilities.module.css` — `'relative w-full'` is `cn(utility.relative,
utility['w-full'])` — and that stylesheet has one rule for each utility bklit
  uses. Arbitrary values and variants got names of their own (`center-value-size`,
  `before-highlight`), and the `dark:` variants were dropped: the theme reaches
  the charts through the tokens instead.
- **`cn` is a plain join** (`lib/utils.ts`), with no `clsx` or `tailwind-merge`
  behind it. Every chart imports it, so it also carries bklit's notice as an
  `@license` comment, which is the kind the production build keeps.
- **Imports end in `.js`**, as every import in this repository does.
- **The strict compiler and linter found a few things,** fixed in place: three
  effects that returned nothing on one path, a curve typed `any` (now d3's
  `CurveFactory`), two promises nobody awaited, and two methods taken off their
  objects.
- **Dates are `en-AU`** (`chart-formatters.ts`), like every other date on the
  screen.
- **Formatted by this repository's Prettier**, like every other file here: the
  folder is not in `.prettierignore`. Upstream's own formatting went the moment
  every class string and import was rewritten, and Prettier is deterministic,
  so a fresh copy formatted the same way diffs line for line.

Its colours are shadcn's custom property names — `--chart-1`, `--foreground`,
`--border` — and `../Charts.module.css` declares every one of them in this app's
tokens, on the chart's root only. `stylesheets-use-real-tokens.test.ts` fails on
a name in here that nothing declares, and on a utility the module has no rule
for.

Nothing here is used directly by a screen: `ProgressGauge` and `BurndownChart`,
one folder up, are what the screens draw. Between them they use `Gauge`,
`LineChart` with its `Line`, `Grid`, `XAxis` and `ChartTooltip`, and
`ProjectionLine` with its end marker for the even pace, which runs on past today
to the ship date.
The rest came with those two items and is kept whole, so the folder stays the
items as published.

The lint rules this folder is and is not held to are in `config/eslint.config.js`,
with the reason.

## Taking a newer bklit

Fetch the same two items again, apply the list above, format them with
`pnpm exec prettier --config config/.prettierrc.json --write`, and diff against
this folder. The Tailwind step is mechanical — a class string the module has no
rule for is a new utility, and wants a rule before it wants anything else.

Then `pnpm lint`. A rule the new release breaks in a file or two goes on the
per-file list in `config/eslint.config.js`, against that file; a rule it breaks
right across the folder is a decision, and wants the reason written beside it.

The licence stays: `LICENSE` beside this file is bklit's and goes wherever this
source goes, and the notice in `lib/utils.ts` goes into the built bundle.
