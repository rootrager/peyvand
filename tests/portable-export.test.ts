import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	buildObsidianCourseBundle,
	formatObsidianSingleNote,
	formatPortableHandoff,
	type ChatRecord,
	type GraphNode,
} from "../src/core/index.ts";

function makeTeachChat(): ChatRecord {
	return {
		id: "c-bayes",
		title: "Bayes Theorem",
		createdAt: "2026-12-20T10:00:00.000Z",
		updatedAt: "2026-12-21T12:00:00.000Z",
		settings: { teachingMode: "socratic" },
		tree: {
			version: 1,
			nodes: [
				{ id: "prior", title: "Prior probability" },
				{ id: "likelihood", title: "Likelihood ratio" },
				{ id: "posterior", title: "Posterior update" },
			],
			edges: [
				{ from: "prior", to: "likelihood" },
				{ from: "likelihood", to: "posterior" },
			],
		},
		messages: [
			{
				role: "assistant",
				content: [{ type: "toolCall", id: "q1", name: "quiz", arguments: { node: "prior" } }],
			} as unknown as ChatRecord["messages"][number],
			{
				role: "toolResult",
				toolCallId: "q1",
				toolName: "quiz",
				isError: false,
				content: [{ type: "text", text: JSON.stringify({ correct: false }) }],
			} as unknown as ChatRecord["messages"][number],
		],
	};
}

const SAMPLE_PROPOSITIONS: GraphNode[] = [
	{
		id: "n1",
		name: "Prior probability",
		statement: "The initial belief before observing new evidence.",
		provenance: [{ chatId: "c-bayes", messageId: "m1" }],
	} as unknown as GraphNode,
];

describe("portable handoff & Obsidian export", () => {
	it("formats a Portable Handoff with plan progress, weak spots, and [[propositions]]", () => {
		const text = formatPortableHandoff(makeTeachChat(), { propositions: SAMPLE_PROPOSITIONS });
		assert.match(text, /\*\*Course\*\* · Bayes Theorem · Teach \(Socratic\)/);
		assert.match(text, /1\/3 nodes covered · Next: "Likelihood ratio"/);
		assert.match(text, /Prior probability/);
		assert.match(text, /\[\[Prior probability\]\]/);
	});

	it("withholds scores and error details when a Protected Assessment problem is actively open", () => {
		const examChat: ChatRecord = {
			id: "c-exam",
			title: "Calculus Exam",
			kind: "practice",
			createdAt: "2026-12-22T10:00:00.000Z",
			updatedAt: "2026-12-22T10:15:00.000Z",
			settings: { assessmentMode: true },
			messages: [
				{
					id: "m1",
					role: "assistant",
					content: [
						{
							type: "toolCall",
							id: "p1",
							name: "problem",
							arguments: { statement: "Differentiate x^x", mode: "execution", modelSolution: "x^x (ln x + 1)" },
						},
					],
				} as unknown as ChatRecord["messages"][number],
				{
					id: "m2",
					role: "toolResult",
					toolCallId: "p1",
					toolName: "problem",
					isError: false,
					content: [{ type: "text", text: "Problem posed." }],
				} as unknown as ChatRecord["messages"][number],
			],
		};

		const text = formatPortableHandoff(examChat);
		assert.match(text, /Protected Assessment \(H0 only\)/);
		assert.match(text, /withheld until verdict/);
		assert.doesNotMatch(text, /ln x \+ 1/);
	});

	it("builds a 4-file SenPai Protocol 0.4 Obsidian course bundle and single-note export", () => {
		const chat = makeTeachChat();
		const bundle = buildObsidianCourseBundle(chat, { propositions: SAMPLE_PROPOSITIONS });

		assert.equal(bundle.slug, "bayes-theorem");
		assert.match(bundle.files["Overview.md"], /\[\[PROFILE\.md\|Profile & Milestones\]\]/);
		assert.match(bundle.files["Overview.md"], /flowchart TD/);
		assert.match(bundle.files["Overview.md"], /\[\[Prior probability\]\]/);

		assert.match(bundle.files["PROFILE.md"], /- \[x\] Prior probability/);
		assert.match(bundle.files["PROFILE.md"], /- \[ \] Likelihood ratio/);

		assert.match(bundle.files["NEXT.md"], /- Format: 0\.4/);
		assert.match(bundle.files["NEXT.md"], /- State: paused/);
		assert.match(bundle.files["NEXT.md"], /Likelihood ratio/);

		assert.match(bundle.files["sessions/0001.md"], /# Session 1/);
		assert.match(bundle.files["sessions/0001.md"], /\[Back to Overview\]\(\.\.\/Overview\.md\)/);

		const note = formatObsidianSingleNote(chat, { propositions: SAMPLE_PROPOSITIONS });
		assert.match(note, /^---\ntitle: "Bayes Theorem"/);
		assert.match(note, /## Portable Handoff/);
		assert.match(note, /## Lesson Plan/);
		assert.match(note, /## Linked Propositions/);
	});
});
