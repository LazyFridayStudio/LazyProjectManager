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
  behind it.
- **Imports end in `.js`**, as every import in this repository does.
- **The strict compiler and linter found a few things,** fixed in place: three
  effects that returned nothing on one path, a curve typed `any` (now d3's
  `CurveFactory`), two promises nobody awaited, and two methods taken off their
  objects.
- **Dates are `en-AU`** (`chart-formatters.ts`), like every other date on the
  screen.

Its colours are shadcn's custom property names — `--chart-1`, `--foreground`,
`--border` — and `../Charts.module.css` declares every one of them in this app's
tokens, on the chart's root only. Nothing here is used directly by a screen:
`ProgressGauge` and `BurndownChart`, one folder up, are what the screens draw.

The lint rules this folder is and is not held to are in `config/eslint.config.js`,
with the reason.

## Taking a newer bklit

Fetch the same two items again, apply the list above, and diff against this
folder. The Tailwind step is mechanical — a class string the module has no
rule for is a new utility, and wants a rule before it wants anything else.
