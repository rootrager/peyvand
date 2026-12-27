import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	formatEvidenceBadge,
	inferMasteryLevel,
	normalizeLegacyHintLevel,
	validateConcludeEvidence,
	extractWeakSpots,
	type ChatRecord,
} from "../src/core/index.ts";
import { concludeTool, type PracticeGate } from "../src/agent/tools/practice.ts";
import { proberGraphTools } from "../src/agent/tools/graph.ts";
import type { ChatStore, GraphStore } from "../src/core/ports.ts";

describe("evidence model (H0–H6 and L0–L4)", () => {
	it("normalizes both new hintLevel and legacy rung values", () => {
		assert.equal(normalizeLegacyHintLevel({ hintLevel: 0 }), 0);
		assert.equal(normalizeLegacyHintLevel({ hintLevel: 6 }), 6);
		assert.equal(normalizeLegacyHintLevel({ rung: null }), 0);
		assert.equal(normalizeLegacyHintLevel({ rung: "R0" }), 1);
		assert.equal(normalizeLegacyHintLevel({ rung: "R2" }), 3);
		assert.equal(normalizeLegacyHintLevel({ rung: "R5" }), 6);
		assert.equal(normalizeLegacyHintLevel({}), undefined);
	});

	it("infers conservative mastery level when explicit masteryLevel is absent", () => {
		assert.equal(inferMasteryLevel({ masteryLevel: 4, outcome: "solved", hintLevel: 0 }), 4);
		assert.equal(inferMasteryLevel({ outcome: "solved", hintLevel: 0 }), 3);
		assert.equal(inferMasteryLevel({ outcome: "solved", hintLevel: 2 }), 2);
		assert.equal(inferMasteryLevel({ outcome: "solvedWithHints", hintLevel: 2 }), 2);
		assert.equal(inferMasteryLevel({ outcome: "surrendered" }), 1);
		assert.equal(inferMasteryLevel({ outcome: "dismissed" }), 0);
		assert.equal(formatEvidenceBadge(3, 0), "L3/H0");
		assert.equal(formatEvidenceBadge(2, 4), "L2/H4");
	});

	it("validates SenPai evidence invariants strictly", () => {
		assert.deepEqual(
			validateConcludeEvidence({ outcome: "solved", hintLevel: 0, masteryLevel: 3 }),
			[],
		);
		assert.deepEqual(
			validateConcludeEvidence({
				outcome: "solved",
				hintLevel: 0,
				masteryLevel: 4,
				transferConstraint: "Reversed percentage direction from discount to recovery",
			}),
			[],
		);
		assert.deepEqual(
			validateConcludeEvidence({ outcome: "solvedWithHints", hintLevel: 2, masteryLevel: 2 }),
			[],
		);

		// L3/L4 with hint > 0 must fail
		const l3WithHint = validateConcludeEvidence({ outcome: "solvedWithHints", hintLevel: 1, masteryLevel: 3 });
		assert.ok(l3WithHint.some((e) => /requires hintLevel 0/.test(e)));

		// L4 without transferConstraint must fail
		const l4NoConstraint = validateConcludeEvidence({ outcome: "solved", hintLevel: 0, masteryLevel: 4 });
		assert.ok(l4NoConstraint.some((e) => /transferConstraint/.test(e)));

		// outcome "solved" with hint > 0 must fail
		const solvedWithHint = validateConcludeEvidence({ outcome: "solved", hintLevel: 2, masteryLevel: 2 });
		assert.ok(solvedWithHint.some((e) => /solvedWithHints/.test(e)));

		// outcome "solvedWithHints" with hint 0 must fail
		const hintsZero = validateConcludeEvidence({ outcome: "solvedWithHints", hintLevel: 0, masteryLevel: 2 });
		assert.ok(hintsZero.some((e) => /hintLevel 1–6/.test(e)));

		// outcome "surrendered" with L2 must fail
		const surrenderedHigh = validateConcludeEvidence({ outcome: "surrendered", hintLevel: 3, masteryLevel: 2 });
		assert.ok(surrenderedHigh.some((e) => /cannot claim masteryLevel/.test(e)));
	});
});

describe("concludeTool runtime evidence guard", () => {
	it("rejects inconsistent evidence without closing the active problem, then accepts valid conclude", async () => {
		const gate: PracticeGate = { problemActive: true };
		const tool = concludeTool(gate);

		const bad = await tool.execute("c1", {
			outcome: "solved",
			verdict: "Got it after a cue",
			hintLevel: 2,
			masteryLevel: 3,
			missClass: "cue",
			retest: true,
		});
		assert.equal(bad.isError, true);
		assert.equal(gate.problemActive, true);

		const good = await tool.execute("c2", {
			outcome: "solvedWithHints",
			verdict: "Got it after a conceptual cue",
			hintLevel: 2,
			masteryLevel: 2,
			missClass: "cue",
			retest: true,
		});
		assert.equal(good.isError, undefined);
		assert.equal(gate.problemActive, false);
	});
});

describe("handoff and list_weak_spots with L/H evidence", () => {
	it("surfaces mastery/hint badges, missClass, and retest in weak spots", async () => {
		const chat: ChatRecord = {
			id: "p-ev",
			title: "Percentages",
			kind: "practice",
			createdAt: "2026-12-20T10:00:00.000Z",
			updatedAt: "2026-12-20T10:05:00.000Z",
			messages: [
				{
					role: "assistant",
					content: [
						{
							type: "toolCall",
							id: "c1",
							name: "conclude",
							arguments: {
								outcome: "solvedWithHints",
								verdict: "Needed conceptual cue on base amount",
								hintLevel: 2,
								masteryLevel: 2,
								missClass: "discrimination",
								retest: true,
							},
						},
					],
				} as unknown as ChatRecord["messages"][number],
			],
		};

		const spots = extractWeakSpots([chat]);
		assert.equal(spots.length, 1);
		assert.equal(spots[0]?.masteryLevel, 2);
		assert.equal(spots[0]?.hintLevel, 2);
		assert.equal(spots[0]?.missClass, "discrimination");
		assert.equal(spots[0]?.retest, true);

		const chatStore = {
			listChats: () => [{ id: chat.id, title: chat.title, updatedAt: chat.updatedAt }],
			getChat: (id: string) => (id === chat.id ? chat : null),
		} as unknown as ChatStore;
		const tools = proberGraphTools({ chatStore, graphStore: {} as GraphStore });
		const res = await tools.list_weak_spots!.execute("call-1", {}, undefined, undefined);
		const text = (res.content[0] as { text: string }).text;
		assert.match(text, /L2\/H2/);
		assert.match(text, /miss:discrimination/);
		assert.match(text, /retest/);
	});
});
