/*
 * Development-only test harness for pa11y-runner-ibm.
 *
 * `jsdom` and `accessibility-checker-engine` are dependencies of this package
 * rather than of the host application, so they are not resolvable from the
 * repository root where lint runs. `__pa11y` is Pa11y's own browser-side global
 * and its name is fixed by Pa11y, not chosen here.
 */
/* eslint-disable no-underscore-dangle */

// Reproduces what Pa11y does inside Chromium: build window.__pa11y from Pa11y's
// own lib/runner.js, inject the engine, register the stringified runner exactly
// as loadRunnerScript does, then call window.__pa11y.run().
'use strict';

const fs = require('fs');
const vm = require('vm');
const {JSDOM} = require('jsdom');

const PA11Y_DIR = process.env.PA11Y_DIR || '/tmp/e2e/node_modules/pa11y';
const runner = require('./index.js');
const PA11Y_VERSION = require(`${PA11Y_DIR}/package.json`).version;

// Pa11y refuses to load a runner whose `supports` range excludes the running
// version, so assert compatibility the same way Pa11y itself does.
const semver = require('semver');
if (!semver.satisfies(PA11Y_VERSION, runner.supports)) {
	console.error(
		`INCOMPATIBLE: runner supports "${runner.supports}", pa11y is ${PA11Y_VERSION}`
	);
	process.exit(1);
}
console.log(`--- pa11y ${PA11Y_VERSION}: runner declares compatibility ---`);

const html = `<!DOCTYPE html><html><head><title>Test page</title></head><body>
<img src="a.png">
<a href="#"></a>
<input type="text">
<table><tr><td>cell</td></tr></table>
<h4>skipped heading level</h4>
<div onclick="x()">clickable div</div>
</body></html>`;

const dom = new JSDOM(html, {pretendToBeVisual: true,
	runScripts: 'outside-only'});
const {window} = dom;

// The engine reaches for a handful of globals directly.
window.global = window;
for (const key of ['Node', 'NodeFilter', 'Element', 'HTMLElement', 'XPathResult']) {
	if (window[key] !== undefined) {
		global[key] = window[key];
	}
}
try {
	Object.defineProperty(global, 'navigator', {
		value: window.navigator,
		configurable: true
	});
} catch {
	// Node 22 exposes a getter-only navigator; harmless here.
}
global.window = window;
global.document = window.document;
global.getComputedStyle = window.getComputedStyle.bind(window);

// 1. Pa11y injects its own browser-side harness first.
window.eval(fs.readFileSync(`${PA11Y_DIR}/lib/runner.js`, 'utf-8'));

// 2. Then the runner's scripts, concatenated. ace.js is a browser bundle, so it
//    is evaluated in the window context the same way a <script> tag would be.
//    ace-node is substituted here only because jsdom is not a real browser; the
//    rule logic and report shape are identical.
const ace = require('accessibility-checker-engine/ace-node.js');
window.ace = ace;

// 3. Pa11y registers the runner by stringifying `run`. This is the step that
//    would break if `run` closed over anything in module scope.
const stringified = `window.__pa11y.runners["ibm"] = ${runner.run.toString()};`;
vm.runInContext(stringified, dom.getInternalVMContext());

(async () => {
	const results = await window.__pa11y.run({
		pa11yVersion: PA11Y_VERSION,
		hideElements: null,
		ignore: [],
		levelCapWhenNeedsReview: 'error',
		rootElement: null,
		rules: [],
		runners: ['ibm'],
		standard: 'WCAG2AA',
		wait: 0
	});

	const {issues} = results;
	console.log(`page: ${results.documentTitle}`);
	console.log(`issues returned: ${issues.length}`);

	const byType = {};
	for (const issue of issues) {
		byType[issue.type] = (byType[issue.type] || 0) + 1;
	}
	console.log('by type:', JSON.stringify(byType));
	console.log('every issue has a selector:', issues.every(i => i.selector !== ''));
	console.log('every issue tagged runner=ibm:', issues.every(i => i.runner === 'ibm'));
	console.log('every issue has a helpUrl:', issues.every(i => i.runnerExtras.helpUrl));
	console.log('no PASS leaked through:', issues.every(i => i.runnerExtras.outcome !== 'pass'));
	console.log('\nsample issues:');
	for (const issue of issues.slice(0, 3)) {
		console.log(JSON.stringify({
			code: issue.code,
			type: issue.type,
			typeCode: issue.typeCode,
			selector: issue.selector,
			message: issue.message.slice(0, 60),
			needsFurtherReview: issue.runnerExtras.needsFurtherReview,
			helpUrl: issue.runnerExtras.helpUrl
		}, null, 1));
	}

	// Policy override via the rules channel.
	const wcag = await window.__pa11y.run({
		pa11yVersion: PA11Y_VERSION,
		hideElements: null,
		ignore: [],
		levelCapWhenNeedsReview: 'error',
		rootElement: null,
		rules: ['policy:WCAG_2_1'],
		runners: ['ibm'],
		standard: 'WCAG2AA',
		wait: 0
	});
	console.log(`\npolicy:WCAG_2_1 -> ${wcag.issues.length} issues (default gave ${issues.length})`);

	// An unknown policy must fall back rather than throw.
	const bogus = await window.__pa11y.run({
		pa11yVersion: PA11Y_VERSION,
		hideElements: null,
		ignore: [],
		levelCapWhenNeedsReview: 'error',
		rootElement: null,
		rules: ['policy:NOT_A_REAL_POLICY'],
		runners: ['ibm'],
		standard: 'WCAG2AA',
		wait: 0
	});
	console.log(`bogus policy -> ${bogus.issues.length} issues (fell back, did not throw)`);

	// The ignore list must filter by rule id.
	const firstCode = issues[0].code;
	const ignored = await window.__pa11y.run({
		pa11yVersion: PA11Y_VERSION,
		hideElements: null,
		ignore: [firstCode.toLowerCase()],
		levelCapWhenNeedsReview: 'error',
		rootElement: null,
		rules: [],
		runners: ['ibm'],
		standard: 'WCAG2AA',
		wait: 0
	});
	console.log(`ignoring "${firstCode}" -> ${ignored.issues.length} issues, code absent: ${!ignored.issues.some(i => i.code === firstCode)}`);
})().catch(error => {
	console.error('HARNESS FAILED:', error.message);
	console.error(error.stack);
	process.exit(1);
});
