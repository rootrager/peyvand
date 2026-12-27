import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { readFlashcardsDueSummary, saveQuickFlashcard } from "../src/server/flashcards-bridge.ts";

describe("flashcards-bridge", () => {
	it("returns zero counts safely when flashcards store does not exist", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-fc-empty-"));
		try {
			const summary = readFlashcardsDueSummary(Date.now(), dir);
			assert.deepEqual(summary, { dueCount: 0, newCount: 0, totalCards: 0 });
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it("creates deck, saves quick flashcards atomically, and reports due/new counts", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-fc-save-"));
		try {
			const first = saveQuickFlashcard(
				{ question: "What is an eigenvalue?", answer: "A scalar lambda where Av = lambda v." },
				dir,
			);
			const second = saveQuickFlashcard(
				{ question: "What is Bayes theorem?", answer: "P(A|B) = P(B|A)P(A)/P(B)." },
				dir,
			);
			assert.equal(first.deckId, second.deckId);

			const summaryAfterSave = readFlashcardsDueSummary(Date.now(), dir);
			assert.deepEqual(summaryAfterSave, { dueCount: 0, newCount: 2, totalCards: 2 });

			// Simulate one card becoming due in FSRS review state (state = 2, due in the past).
			const file = path.join(dir, "flashcards.json");
			const state = JSON.parse(fs.readFileSync(file, "utf8")) as {
				revision: number;
				propositions: Record<string, { schedule: { state: number; due: number } }>;
			};
			assert.equal(state.revision, 2);
			state.propositions[first.propositionId]!.schedule.state = 2;
			state.propositions[first.propositionId]!.schedule.due = Date.now() - 60_000;
			fs.writeFileSync(file, JSON.stringify(state));

			const summaryDue = readFlashcardsDueSummary(Date.now(), dir);
			assert.deepEqual(summaryDue, { dueCount: 1, newCount: 1, totalCards: 2 });
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
