// Pa11y runner for the IBM Equal Access accessibility-checker-engine.
//
// Licensed under the Lesser General Public License (LGPL-3.0), matching the
// licence of Pa11y's own bundled runners.
'use strict';

/*
 * Accessibility-checker-engine is a dependency of this package, not of the host
 * application, so it is not resolvable from the repository root where lint runs.
 */

const aceScriptPath = require.resolve('accessibility-checker-engine/ace.js');

/**
 * Run the IBM Equal Access engine against the current page.
 *
 * IMPORTANT: this function is stringified by Pa11y and evaluated inside the
 * browser, so it must be entirely self-contained. It cannot close over anything
 * declared in module scope, and it cannot use syntax the target Chromium does
 * not understand.
 *
 * @param {object} options Pa11y's configuration, as forwarded to the page.
 * @returns {Promise<Array<object>>} Issues in Pa11y's issue format.
 */
const run = async options => {

	// Guideline ids accepted by the engine. Taken from archives.json in
	// accessibility-checker-engine; `checker.getGuidelineIds()` returns the same
	// list at runtime, plus an internal EXTENSIONS entry we do not expose.
	const VALID_POLICIES = [
		'IBM_Accessibility',
		'IBM_Accessibility_next',
		'WCAG_2_2',
		'WCAG_2_1',
		'WCAG_2_0'
	];
	const DEFAULT_POLICY = 'IBM_Accessibility';

	// Rule documentation is published per rule id, one page each. The engine's
	// own tooling appends a url-encoded JSON fragment describing the specific
	// result, which makes the help page open on the matching reason rather than
	// the generic rule summary.
	const HELP_BASE_URL = 'https://able.ibm.com/rules/archives/latest/doc/en-US/';

	const buildHelpUrl = result => {
		const base = `${HELP_BASE_URL + result.ruleId}.html`;
		try {
			const fragment = encodeURIComponent(JSON.stringify({
				message: result.message,
				snippet: result.snippet,
				value: result.value,
				reasonId: result.reasonId,
				ruleId: result.ruleId
			}));
			return `${base}#${fragment}`;
		} catch {
			return base;
		}
	};

	// Ordered least to most severe, for the needs-review cap.
	const LEVEL_ORDER = ['notice', 'warning', 'error'];

	/**
	 * Pa11y forwards only a fixed allowlist of options into the page
	 * (hideElements, ignore, levelCapWhenNeedsReview, rootElement, rules,
	 * runners, standard, wait), so a bespoke `policy` option would never arrive.
	 * The policy is therefore carried on `rules` behind a `policy:` prefix,
	 * for example `rules: ['policy:WCAG_2_2']`. Unrecognised values are dropped
	 * rather than passed through, because the engine throws on an unknown
	 * guideline id and that would fail the whole run.
	 * @param {Array<string>} rules Pa11y's `rules` option.
	 * @returns {Array<string>} Guideline ids to run.
	 */
	const getPolicies = rules => {
		const requested = (rules || [])
			.filter(rule => typeof rule === 'string' && rule.indexOf('policy:') === 0)
			.map(rule => rule.slice('policy:'.length))
			.filter(policy => VALID_POLICIES.indexOf(policy) !== -1);
		return requested.length ? requested : [DEFAULT_POLICY];
	};

	/**
	 * The engine reports `value` as a pair: the rule's nature followed by the
	 * outcome for this element. POTENTIAL and MANUAL both mean a human has to
	 * make the final call.
	 * @param {Array<string>} value The engine's value pair.
	 * @returns {boolean} Whether the issue needs manual review.
	 */
	const needsReview = value => value[1] === 'POTENTIAL' || value[1] === 'MANUAL';

	/**
	 * @param {Array<string>} value The engine's value pair.
	 * @returns {string} The matching Pa11y level.
	 */
	const baseLevel = value => {
		if (value[0] === 'VIOLATION') {
			return 'error';
		}
		if (value[0] === 'RECOMMENDATION') {
			return 'warning';
		}
		return 'notice';
	};

	const isWithinMaxLevel = (level, maxLevel) =>
		LEVEL_ORDER.indexOf(level) <= LEVEL_ORDER.indexOf(maxLevel);

	/**
	 * Mirrors the behaviour of Pa11y's axe runner: an issue that needs review is
	 * lowered to the configured cap, never raised.
	 * @param {Array<string>} value The engine's value pair.
	 * @param {string} levelCapWhenNeedsReview Pa11y's cap.
	 * @returns {string} The Pa11y level to report.
	 */
	const choosePa11yLevel = (value, levelCapWhenNeedsReview) => {
		const level = baseLevel(value);
		if (
			needsReview(value) &&
			levelCapWhenNeedsReview &&
			!isWithinMaxLevel(level, levelCapWhenNeedsReview)
		) {
			return levelCapWhenNeedsReview;
		}
		return level;
	};

	/**
	 * The engine hands back a live node reference on each result, which is what
	 * we want. It is not always an element though: document-level rules report
	 * the document itself, which Pa11y's selector builder cannot walk. The DOM
	 * xpath is used as a fallback for the rare case where the reference is
	 * missing, for instance when results have crossed a serialisation boundary.
	 * @param {object} result A single engine result.
	 * @returns {Node|null} The element to attribute the issue to.
	 */
	const resolveElement = result => {
		const {node} = result;
		if (node && node.nodeType === 1) {
			return node;
		}
		if (node && node.nodeType === 9) {
			return window.document.documentElement;
		}
		const xpath = result.path && result.path.dom;
		if (!xpath) {
			return null;
		}
		try {
			const found = window.document.evaluate(
				xpath,
				window.document,
				null,
				window.XPathResult.FIRST_ORDERED_NODE_TYPE,
				null
			).singleNodeValue;
			if (found && found.nodeType === 9) {
				return window.document.documentElement;
			}
			return found;
		} catch {
			return null;
		}
	};

	const getChecker = () => {
		const {ace} = (window || global);
		if (!ace || typeof ace.Checker !== 'function') {
			throw new Error(
				'The IBM Equal Access engine (ace) was not found on the page. ' +
				'Check that accessibility-checker-engine is installed alongside pa11y-runner-ibm.'
			);
		}
		return new ace.Checker();
	};

	const checker = getChecker();

	const context = options.rootElement ?
		(window.document.querySelector(options.rootElement) || window.document) :
		window.document;

	const rawReport = await checker.check(context, getPolicies(options.rules));

	// The engine returns the report directly. The accessibility-checker wrapper
	// nests it under a `report` key, so both shapes are accepted.
	const report = (rawReport && rawReport.results) ? rawReport : (rawReport || {}).report || {};
	const results = report.results || [];
	const nls = report.nls || {};

	return results
		// PASS results are the majority of the engine's output and are not issues.
		.filter(result => result.value && result.value[1] !== 'PASS')
		// `ignored` is set when a baseline suppresses a result.
		.filter(result => !result.ignored)
		.map(result => {
			const ruleNls = nls[result.ruleId] || {};
			// Key '0' holds the rule's general summary; the reason id holds the
			// specific message, which the engine has already interpolated into
			// `message` for us.
			const description = ruleNls['0'] || null;

			return {
				element: resolveElement(result),
				code: result.ruleId,
				type: choosePa11yLevel(result.value, options.levelCapWhenNeedsReview),
				message: result.message,
				runnerExtras: {
					description,
					reasonId: result.reasonId,
					value: result.value,
					level: result.value[0].toLowerCase(),
					outcome: result.value[1].toLowerCase(),
					needsFurtherReview: needsReview(result.value),
					category: result.category,
					snippet: result.snippet,
					xpath: result.path && result.path.dom,
					ariaPath: result.path && result.path.aria,
					helpUrl: buildHelpUrl(result),
					ruleUrl: `${HELP_BASE_URL + result.ruleId}.html`
				}
			};
		});
};

/**
 * Pa11y runner for IBM Equal Access.
 * @see https://github.com/IBMa/equal-access
 */
module.exports = {
	run,
	scripts: [aceScriptPath],
	// Pa11y 9 and 10 expose an identical runner contract: the same option
	// allowlist is forwarded into the page, runners are registered the same way
	// via run.toString(), and processIssue expects the same issue fields. Both
	// are supported so this runner works with pa11y-webservice (which pins
	// pa11y 9) as well as a standalone pa11y 10.
	supports: [
		'^9.0.0 || ^9.0.0-alpha || ^9.0.0-beta',
		'^10.0.0 || ^10.0.0-alpha || ^10.0.0-beta'
	].join(' || ')
};
