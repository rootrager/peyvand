/**
 * Offline static quality gate for generated interactive HTML demos,
 * adapted from SenPai Academy's `tools/interactive_quality.py`.
 * Pure, browser-safe static checks: separates hard sandbox/safety errors
 * from pedagogical & accessibility guidance warnings.
 */

export interface DemoQualityReport {
	/** Hard sandbox/safety violations that must be fixed before delivery. */
	errors: string[];
	/** Pedagogical and accessibility recommendations for stronger interactive learning. */
	warnings: string[];
	/** True when there are zero hard errors. */
	ok: boolean;
}

const HARD_SAFETY_RULES: ReadonlyArray<{ pattern: RegExp; message: string }> = [
	{
		pattern: /\b(eval|Function)\s*\(/,
		message: "Disallowed dynamic execution (`eval` or `Function`). Use static inline logic.",
	},
	{
		pattern: /\b(fetch|XMLHttpRequest)\s*\(/,
		message: "Disallowed network call (`fetch` or `XMLHttpRequest`). Demos must be fully self-contained.",
	},
	{
		pattern: /\b(localStorage|sessionStorage)\b|\bdocument\.cookie\b/,
		message: "Disallowed sandbox storage (`localStorage`, `sessionStorage`, or `document.cookie`), which throws in opaque-origin iframes.",
	},
];

export function checkDemoQuality(html: string): DemoQualityReport {
	const errors: string[] = [];
	const warnings: string[] = [];
	const trimmed = html.trim();

	if (!trimmed) {
		return { errors: ["Empty HTML document."], warnings: [], ok: false };
	}

	for (const rule of HARD_SAFETY_RULES) {
		if (rule.pattern.test(trimmed)) {
			errors.push(rule.message);
		}
	}

	// Pedagogical & accessibility checks (advisory warnings for builder refinement)
	if (/(?:https?:)?\/\/[A-Za-z0-9]/.test(trimmed)) {
		warnings.push("External URL detected; prefer fully dependency-free inline assets so the demo works offline.");
	}
	if (!/aria-live\s*=/i.test(trimmed)) {
		warnings.push("Missing `aria-live` status readout for screen-reader and text-equivalent state updates.");
	}
	if (!/prefers-reduced-motion/i.test(trimmed)) {
		warnings.push("Missing `prefers-reduced-motion` media query for motion accessibility.");
	}
	if (!/\breset\b/i.test(trimmed)) {
		warnings.push("No reset control detected; include a Reset button so the learner can replay cleanly.");
	}
	if (!/\bpredict(?:ion)?\b/i.test(trimmed)) {
		warnings.push("No prediction cue detected; consider inviting a short learner prediction before revealing the effect.");
	}

	return {
		errors,
		warnings,
		ok: errors.length === 0,
	};
}

/** Format a compact quality-gate summary for the demo-builder tool result. */
export function formatDemoQualityFeedback(report: DemoQualityReport): string {
	const lines: string[] = [];
	if (report.errors.length > 0) {
		lines.push("STATIC QUALITY ERRORS (must fix before run_demo):");
		for (const err of report.errors) lines.push(`- ${err}`);
	}
	if (report.warnings.length > 0) {
		lines.push("PEDAGOGICAL/A11Y SUGGESTIONS:");
		for (const warn of report.warnings) lines.push(`- ${warn}`);
	}
	return lines.join("\n");
}
