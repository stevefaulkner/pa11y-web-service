# pa11y-runner-ibm

A [Pa11y](https://github.com/pa11y/pa11y) runner for the
[IBM Equal Access](https://github.com/IBMa/equal-access) `accessibility-checker-engine`.

Pa11y ships runners for axe-core and HTML CodeSniffer only. This adds a third, so
`runners: ['ibm']` works anywhere Pa11y is used — CLI, Pa11y CI, or Pa11y Webservice.

## Install

```bash
npm install ./vendor/pa11y-runner-ibm
```

Pa11y resolves a runner named `ibm` by looking for a package called
`pa11y-runner-ibm`, so the directory name matters and the package must be
installed where Pa11y can require it.

## Use

```js
const pa11y = require('pa11y');

const results = await pa11y('https://example.com', {
    runners: ['ibm'],
    includeWarnings: true
});
```

Combined with axe:

```js
runners: ['axe', 'ibm']
```

## Choosing a ruleset

Pa11y forwards only a fixed allowlist of options into the page —
`hideElements`, `ignore`, `levelCapWhenNeedsReview`, `rootElement`, `rules`,
`runners`, `standard` and `wait` — so a bespoke `policy` option would never reach
a runner. The guideline is therefore carried on `rules` behind a `policy:` prefix:

```js
runners: ['ibm'],
rules: ['policy:WCAG_2_2']
```

Valid values, taken from the engine's `archives.json`:

| Policy | Notes |
| --- | --- |
| `IBM_Accessibility` | Default. IBM's own ruleset, a superset of WCAG 2.1 AA |
| `IBM_Accessibility_next` | Forthcoming rules, expect churn |
| `WCAG_2_2` | WCAG 2.2 A and AA |
| `WCAG_2_1` | WCAG 2.1 A and AA |
| `WCAG_2_0` | WCAG 2.0 A and AA |

An unrecognised policy falls back to the default rather than throwing, because
the engine rejects unknown guideline ids and that would fail the whole run.

Pa11y's `standard` option (`WCAG2A`/`AA`/`AAA`) is an HTML CodeSniffer concept and
is ignored by this runner.

## Issue mapping

The engine reports a `value` pair on every result: the rule's nature followed by
the outcome for that element. Note that the raw engine emits **no `level` field** —
the `level` shown in IBM's documentation is added by the `accessibility-checker`
wrapper, not the engine itself.

| Engine value | Pa11y type |
| --- | --- |
| `VIOLATION` + `FAIL` | `error` |
| `VIOLATION` + `POTENTIAL` / `MANUAL` | `error`, capped by `levelCapWhenNeedsReview` |
| `RECOMMENDATION` + anything | `warning`, capped the same way |
| `INFORMATION` + anything | `notice` |
| anything + `PASS` | dropped |

`POTENTIAL` and `MANUAL` both mean a human has to make the final call; those issues
carry `runnerExtras.needsFurtherReview`. The cap behaves the way Pa11y's own axe
runner behaves: it lowers a level, never raises it.

Each issue's `code` is the engine's rule id, for example `html_lang_exists`.

### runnerExtras

| Field | Meaning |
| --- | --- |
| `description` | The rule's general summary, from the report's `nls` table |
| `reasonId` | Which branch of the rule fired, e.g. `Fail_3` |
| `value` | The raw engine pair |
| `level` / `outcome` | Lowercased halves of that pair |
| `needsFurtherReview` | Whether the outcome was `POTENTIAL` or `MANUAL` |
| `category`, `snippet` | As reported by the engine |
| `xpath`, `ariaPath` | The engine's DOM and ARIA paths |
| `helpUrl` | Rule docs, deep-linked to this specific result |
| `ruleUrl` | Rule docs without the deep link |

`helpUrl` appends the url-encoded JSON fragment that IBM's own tooling uses, so
the documentation page opens on the matching reason rather than the rule summary.

## Element resolution

The engine returns a live DOM node on each result, which is used directly so that
Pa11y computes an accurate selector and context. Document-level results are
redirected to `documentElement`, since Pa11y's selector builder cannot walk a
document node. The engine's xpath is kept as a fallback.

## Compatibility

Supports Pa11y 9 and 10. Their runner contracts are identical: the same option
allowlist reaches the page, runners are registered the same way by stringifying
`run`, and `processIssue` expects the same fields. Pa11y Webservice 5 pins Pa11y 9,
so both ranges are needed.

Because Pa11y stringifies `run` and evaluates it in the browser, that function is
entirely self-contained — it closes over nothing in module scope. Keep it that way
when editing.

## Testing

```bash
node test-harness.js
PA11Y_DIR=/path/to/node_modules/pa11y node test-harness.js
```

The harness reproduces Pa11y's injection path rather than mocking it: it loads
Pa11y's own `lib/runner.js`, registers the runner exactly as `loadRunnerScript`
does, and calls `window.__pa11y.run()`. It asserts version compatibility the same
way Pa11y does, then checks issue counts, selector resolution, runner tagging,
`PASS` filtering, policy override, unknown-policy fallback, and rule-id ignores.

It runs against jsdom, substituting `ace-node.js` for the browser bundle. The rule
logic and report shape are the same, but jsdom is not a browser: anything depending
on layout or real styles — contrast in particular — will not behave as it does in
Chromium. Verify against a real browser before trusting the numbers.

## Licence

LGPL-3.0, matching Pa11y's own bundled runners. The IBM engine is Apache-2.0.
