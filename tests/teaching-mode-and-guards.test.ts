import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AgentMessage, BeforeToolCallContext } from "@earendil-works/pi-agent-core";
import {
	DEFAULT_TEACHING_MODE,
	isTeachingMode,
	resolveTeachingMode,
	teachingModeInstruction,
	sanitizeUserSettings,
	resolveSettings,
} from "../src/core/index.ts";
import { parseAgentSettingsBody, parseSettingsBody } from "../src/server/settings-body.ts";
import {
	PEDAGOGICAL_GUARD_MAX_BLOCKS,
	adaptiveRepairInstruction,
	countConsecutiveCheckMisses,
	makePedagogicalGuard,
} from "../src/agent/pedagogical-guard.ts";

describe("teaching-mode core & settings", () => {
	it("validates and resolves teaching modes with chat → settings → balanced precedence", () => {
		assert.equal(isTeachingMode("balanced"), true);
		assert.equal(isTeachingMode("socratic"), true);
		assert.equal(isTeachingMode("concise"), true);
		assert.equal(isTeachingMode("gentle"), true);
		assert.equal(isTeachingMode("unknown"), false);
		assert.equal(isTeachingMode(123), false);

		assert.equal(resolveTeachingMode(undefined, undefined), DEFAULT_TEACHING_MODE);
		assert.equal(resolveTeachingMode(undefined, "socratic"), "socratic");
		assert.equal(resolveTeachingMode("concise", "socratic"), "concise");
	});

	it("returns undefined instruction for balanced and tailored fragments for other modes", () => {
		assert.equal(teachingModeInstruction("balanced", "teacher"), undefined);
		assert.equal(teachingModeInstruction("balanced", "prober"), undefined);

		for (const mode of ["socratic", "concise", "gentle"] as const) {
			const proberText = teachingModeInstruction(mode, "prober");
			const teacherText = teachingModeInstruction(mode, "teacher");
			assert.ok(proberText && proberText.length > 20);
			assert.ok(teacherText && teacherText.length > 20);
			assert.notEqual(proberText, teacherText);
		}
	});

	it("sanitizes, resolves, and parses teachingMode in user & chat settings", () => {
		const valid = sanitizeUserSettings({ version: 1, agent: { teachingMode: "socratic" } });
		assert.equal(valid?.agent?.teachingMode, "socratic");
		assert.equal(resolveSettings(valid).agent.teachingMode, "socratic");

		const invalid = sanitizeUserSettings({ version: 1, agent: { teachingMode: "bogus" } });
		assert.equal(invalid?.agent?.teachingMode, undefined);
		assert.equal(resolveSettings(invalid).agent.teachingMode, "balanced");

		const agentOk = parseAgentSettingsBody({ teachingMode: "gentle" });
		assert.equal(agentOk.ok, true);
		if (agentOk.ok) assert.equal(agentOk.settings.teachingMode, "gentle");

		const agentBad = parseAgentSettingsBody({ teachingMode: "invalid" });
		assert.equal(agentBad.ok, false);

		const chatOk = parseSettingsBody({ teachingMode: "concise" });
		assert.equal(chatOk.ok, true);
		if (chatOk.ok) assert.equal(chatOk.settings.teachingMode, "concise");

		const chatBad = parseSettingsBody({ teachingMode: 42 });
		assert.equal(chatBad.ok, false);
	});
});

describe("adaptive repair detection", () => {
	function quizPair(id: string, node: string, result: Record<string, unknown>): AgentMessage[] {
		return [
			{
				role: "assistant",
				content: [{ type: "toolCall", id, name: "quiz", arguments: { node } }],
			} as unknown as AgentMessage,
			{
				role: "toolResult",
				toolCallId: id,
				toolName: "quiz",
				isError: false,
				content: [{ type: "text", text: JSON.stringify(result) }],
			} as unknown as AgentMessage,
		];
	}

	it("counts consecutive misses and resets after a correct answer", () => {
		const history = [
			...quizPair("c1", "n1", { correct: false }),
			...quizPair("c2", "n1", { correct: true }),
			...quizPair("c3", "n2", { correct: false }),
			...quizPair("c4", "n2", { dontKnow: true }),
		];
		const misses = countConsecutiveCheckMisses(history);
		assert.equal(misses.count, 2);
		assert.equal(misses.nodeId, "n2");
	});

	it("produces adaptive repair instruction only when misses >= 2", () => {
		assert.equal(adaptiveRepairInstruction({ count: 0 }), undefined);
		assert.equal(adaptiveRepairInstruction({ count: 1, nodeId: "n1" }), undefined);

		const directive = adaptiveRepairInstruction(
			{ count: 2, nodeId: "n2" },
			{ visual: true, demo: false },
		);
		assert.ok(directive);
		assert.match(directive, /2 consecutive misses on plan node `n2`/);
		assert.match(directive, /`visual`/);
		assert.doesNotMatch(directive, /`demo`/);
	});
});

describe("makePedagogicalGuard", () => {
	function ctx(name: string, args: Record<string, unknown>): BeforeToolCallContext {
		return {
			toolCall: { type: "toolCall", id: "tc1", name, arguments: args },
			assistantMessage: { role: "assistant", content: [] },
		} as unknown as BeforeToolCallContext;
	}

	it("allows quiz/explain when no plan exists", async () => {
		const guard = makePedagogicalGuard({ validNodeIds: () => [] });
		const res = await guard.beforeToolCall!(ctx("quiz", {}));
		assert.equal(res, undefined);
	});

	it("allows quiz/explain with a valid plan node and ignores unrelated tools", async () => {
		const guard = makePedagogicalGuard({ validNodeIds: () => ["n1", "n2"] });
		assert.equal(await guard.beforeToolCall!(ctx("quiz", { node: "n1" })), undefined);
		assert.equal(await guard.beforeToolCall!(ctx("explain", { node: "n2" })), undefined);
		assert.equal(await guard.beforeToolCall!(ctx("ask_user_question", {})), undefined);
	});

	it("blocks missing or unknown plan nodes up to PEDAGOGICAL_GUARD_MAX_BLOCKS", async () => {
		const guard = makePedagogicalGuard({ validNodeIds: () => ["n1", "n2"] });

		const first = await guard.beforeToolCall!(ctx("quiz", {}));
		assert.equal(first?.block, true);
		assert.match(first?.reason ?? "", /n1, n2/);

		const second = await guard.beforeToolCall!(ctx("explain", { node: "bogus" }));
		assert.equal(second?.block, true);
		assert.match(second?.reason ?? "", /unknown plan node "bogus"/);

		// Cap reached — third attempt must not block.
		assert.equal(PEDAGOGICAL_GUARD_MAX_BLOCKS, 2);
		const third = await guard.beforeToolCall!(ctx("quiz", { node: "still-bogus" }));
		assert.equal(third, undefined);
	});
});
