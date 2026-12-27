import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { BeforeToolCallContext } from "@earendil-works/pi-agent-core";
import { checkDemoQuality, formatDemoQualityFeedback } from "../src/core/index.ts";
import { parseSettingsBody } from "../src/server/settings-body.ts";
import {
	PEDAGOGICAL_GUARD_MAX_BLOCKS,
	makeAssessmentGuard,
} from "../src/agent/pedagogical-guard.ts";

describe("demo-quality offline gate", () => {
	it("passes clean self-contained demos with zero errors and zero warnings", () => {
		const html = `<!doctype html>
<html>
<head>
<style>
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
</style>
</head>
<body>
  <p>Make a prediction before stepping.</p>
  <button id="reset">Reset</button>
  <div id="status" aria-live="polite">Ready</div>
  <script>document.getElementById('reset').onclick = () => {};</script>
</body>
</html>`;
		const report = checkDemoQuality(html);
		assert.equal(report.ok, true);
		assert.deepEqual(report.errors, []);
		assert.deepEqual(report.warnings, []);
	});

	it("flags hard sandbox/safety errors (eval, fetch, localStorage) and advisory warnings", () => {
		const badHtml = `<!doctype html><html><body><script>
			fetch("https://example.com/data");
			eval("1+1");
			localStorage.setItem("k", "v");
		</script></body></html>`;
		const report = checkDemoQuality(badHtml);
		assert.equal(report.ok, false);
		assert.equal(report.errors.length, 3);
		assert.ok(report.warnings.length >= 3);
		const feedback = formatDemoQualityFeedback(report);
		assert.match(feedback, /STATIC QUALITY ERRORS/);
		assert.match(feedback, /PEDAGOGICAL\/A11Y SUGGESTIONS/);
	});
});

describe("Protected Assessment mode (settings & runtime guard)", () => {
	function ctx(name: string, args: Record<string, unknown>): BeforeToolCallContext {
		return {
			toolCall: { type: "toolCall", id: "tc1", name, arguments: args },
			assistantMessage: { role: "assistant", content: [] },
		} as unknown as BeforeToolCallContext;
	}

	it("parses boolean assessmentMode in ChatSettings body and rejects non-booleans", () => {
		const ok = parseSettingsBody({ assessmentMode: true });
		assert.equal(ok.ok, true);
		if (ok.ok) assert.equal(ok.settings.assessmentMode, true);

		const bad = parseSettingsBody({ assessmentMode: "yes" });
		assert.equal(bad.ok, false);
	});

	it("blocks hinted concludes in Protected Assessment mode up to max blocks and allows H0", async () => {
		const guard = makeAssessmentGuard();

		// H0 unaided solve passes
		assert.equal(
			await guard.beforeToolCall!(ctx("conclude", { outcome: "solved", hintLevel: 0, masteryLevel: 3 })),
			undefined,
		);
		// Unrelated tool passes
		assert.equal(await guard.beforeToolCall!(ctx("problem", {})), undefined);

		// Hinted conclude blocks
		const first = await guard.beforeToolCall!(ctx("conclude", { outcome: "solvedWithHints", hintLevel: 2, masteryLevel: 2 }));
		assert.equal(first?.block, true);
		assert.match(first?.reason ?? "", /Protected Assessment/);

		const second = await guard.beforeToolCall!(ctx("conclude", { outcome: "surrendered", hintLevel: 1, masteryLevel: 1 }));
		assert.equal(second?.block, true);

		// Cap reached
		assert.equal(PEDAGOGICAL_GUARD_MAX_BLOCKS, 2);
		assert.equal(
			await guard.beforeToolCall!(ctx("conclude", { outcome: "solvedWithHints", hintLevel: 3, masteryLevel: 2 })),
			undefined,
		);
	});
});
