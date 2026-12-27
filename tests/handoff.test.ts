import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildSessionHandoff, extractWeakSpots, type ChatRecord } from "../src/core/index.ts";
import { proberGraphTools } from "../src/agent/tools/graph.ts";
import type { ChatStore, GraphStore } from "../src/core/ports.ts";

function makeChat(partial: Partial<ChatRecord> & { id: string; title: string }): ChatRecord {
	return {
		createdAt: "2026-12-01T10:00:00.000Z",
		updatedAt: "2026-12-01T10:00:00.000Z",
		messages: [],
		...partial,
	};
}

describe("handoff & weak-spot extraction", () => {
	it("extracts missed teaching checks and weak practice outcomes sorted by missCount", () => {
		const teachChat = makeChat({
			id: "c-teach",
			title: "Linear Algebra",
			updatedAt: "2026-12-10T10:00:00.000Z",
			tree: {
				version: 1,
				nodes: [
					{ id: "n1", title: "Eigenvalues" },
					{ id: "n2", title: "Eigenvectors" },
				],
				edges: [{ from: "n1", to: "n2" }],
			},
			messages: [
				{
					role: "assistant",
					content: [{ type: "toolCall", id: "q1", name: "quiz", arguments: { node: "n1" } }],
				} as unknown as ChatRecord["messages"][number],
				{
					role: "toolResult",
					toolCallId: "q1",
					toolName: "quiz",
					isError: false,
					content: [{ type: "text", text: JSON.stringify({ correct: false }) }],
				} as unknown as ChatRecord["messages"][number],
				{
					role: "assistant",
					content: [{ type: "toolCall", id: "q2", name: "quiz", arguments: { node: "n1" } }],
				} as unknown as ChatRecord["messages"][number],
				{
					role: "toolResult",
					toolCallId: "q2",
					toolName: "quiz",
					isError: false,
					content: [{ type: "text", text: JSON.stringify({ dontKnow: true }) }],
				} as unknown as ChatRecord["messages"][number],
			],
		});

		const practiceChat = makeChat({
			id: "c-practice",
			title: "Matrix Proofs",
			kind: "practice",
			updatedAt: "2026-12-12T10:00:00.000Z",
			messages: [
				{
					role: "assistant",
					content: [
						{
							type: "toolCall",
							id: "p1",
							name: "conclude",
							arguments: { outcome: "solvedWithHints", verdict: "Needed hint on determinant step" },
						},
					],
				} as unknown as ChatRecord["messages"][number],
			],
		});

		const spots = extractWeakSpots([teachChat, practiceChat]);
		assert.equal(spots.length, 2);
		assert.equal(spots[0]?.label, "Eigenvalues");
		assert.equal(spots[0]?.missCount, 2);
		assert.equal(spots[0]?.source, "teach");

		assert.equal(spots[1]?.label, "Matrix Proofs");
		assert.equal(spots[1]?.missCount, 1);
		assert.equal(spots[1]?.source, "practice");
		assert.match(spots[1]?.detail ?? "", /determinant step/);
	});

	it("builds session handoff with unfinished lessons and weak spots", () => {
		const unfinished = makeChat({
			id: "c-unfinished",
			title: "Bayes Theorem",
			updatedAt: "2026-12-15T10:00:00.000Z",
			tree: {
				version: 1,
				nodes: [
					{ id: "a", title: "Prior" },
					{ id: "b", title: "Likelihood" },
					{ id: "c", title: "Posterior" },
				],
				edges: [],
			},
			messages: [
				{
					role: "assistant",
					content: [{ type: "toolCall", id: "q1", name: "quiz", arguments: { node: "a" } }],
				} as unknown as ChatRecord["messages"][number],
			],
		});

		const handoff = buildSessionHandoff([unfinished]);
		assert.equal(handoff.unfinishedLessons.length, 1);
		assert.equal(handoff.unfinishedLessons[0]?.chatId, "c-unfinished");
		assert.equal(handoff.unfinishedLessons[0]?.visitedNodes, 1);
		assert.equal(handoff.unfinishedLessons[0]?.remainingNodes, 2);
		assert.equal(handoff.unfinishedLessons[0]?.nextNodeLabel, "Likelihood");
	});

	it("exposes list_weak_spots tool in proberGraphTools", async () => {
		const chat = makeChat({
			id: "c1",
			title: "Recursion",
			kind: "practice",
			messages: [
				{
					role: "assistant",
					content: [
						{
							type: "toolCall",
							id: "p1",
							name: "conclude",
							arguments: { outcome: "surrendered", verdict: "Missed base case" },
						},
					],
				} as unknown as ChatRecord["messages"][number],
			],
		});

		const chatStore = {
			listChats: () => [{ id: chat.id, title: chat.title, updatedAt: chat.updatedAt }],
			getChat: (id: string) => (id === chat.id ? chat : null),
		} as unknown as ChatStore;
		const graphStore = {} as unknown as GraphStore;

		const tools = proberGraphTools({ chatStore, graphStore });
		assert.ok(tools.list_weak_spots);
		const result = await tools.list_weak_spots.execute("call-1", {}, undefined, undefined);
		const text = (result.content[0] as { text: string }).text;
		assert.match(text, /Recursion/);
		assert.match(text, /Missed base case/);
	});
});
