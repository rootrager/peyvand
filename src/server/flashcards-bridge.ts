import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { PATHS } from "../../config.ts";
import type { FlashcardsDueSummary } from "../core/handoff.ts";

interface FlashcardCue {
	id: string;
	question: string;
	answer: string;
	deleted?: boolean;
	createdAt?: number;
}

interface FlashcardProposition {
	id: string;
	name: string;
	statement: string;
	archived?: boolean;
	version: number;
	learningCueId: string | null;
	cues: FlashcardCue[];
	schedule: {
		state: number;
		due: number;
		stability: number;
		difficulty: number;
		elapsed_days: number;
		scheduled_days: number;
		reps: number;
		lapses: number;
		last_review?: number;
	};
}

interface FlashcardDeck {
	id: string;
	name: string;
	createdAt: number;
	propositionIds: string[];
}

interface FlashcardsState {
	version: number;
	revision: number;
	settings: {
		retention: number;
		learningSteps: number[];
		relearningSteps: number[];
		dayStart: number;
		fuzz: boolean;
		chunkBudget: number;
		modelOverride: string | null;
	};
	decks: FlashcardDeck[];
	propositions: Record<string, FlashcardProposition>;
	reviews: unknown[];
	batches: unknown[];
}

const DEFAULT_DECK_NAME = "Side Notes";

function defaultFlashcardsDir(): string {
	return path.join(PATHS.data, "core-plugin-data", "flashcards");
}

function defaultState(): FlashcardsState {
	return {
		version: 1,
		revision: 0,
		settings: {
			retention: 0.9,
			learningSteps: [1, 10],
			relearningSteps: [10],
			dayStart: 4,
			fuzz: false,
			chunkBudget: 4000,
			modelOverride: null,
		},
		decks: [],
		propositions: {},
		reviews: [],
		batches: [],
	};
}

function atomicWrite(file: string, content: string): void {
	const tmp = `${file}.${randomUUID()}.tmp`;
	let fd: number | undefined;
	try {
		fd = fs.openSync(tmp, "wx", 0o600);
		fs.writeFileSync(fd, content);
		fs.fsyncSync(fd);
		fs.closeSync(fd);
		fd = undefined;
		fs.renameSync(tmp, file);
	} finally {
		if (fd !== undefined) fs.closeSync(fd);
		try {
			fs.unlinkSync(tmp);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		}
	}
}

/**
 * Safely read due/new/total flashcard counts from the Flashcards core-plugin store.
 * Never throws if the plugin has not been initialized yet.
 */
export function readFlashcardsDueSummary(
	now = Date.now(),
	directory = defaultFlashcardsDir(),
): FlashcardsDueSummary {
	const file = path.join(directory, "flashcards.json");
	let state: FlashcardsState;
	try {
		state = JSON.parse(fs.readFileSync(file, "utf8")) as FlashcardsState;
	} catch {
		return { dueCount: 0, newCount: 0, totalCards: 0 };
	}
	if (!state || state.version !== 1 || !state.propositions || typeof state.propositions !== "object") {
		return { dueCount: 0, newCount: 0, totalCards: 0 };
	}

	let dueCount = 0;
	let newCount = 0;
	let totalCards = 0;

	for (const prop of Object.values(state.propositions)) {
		if (!prop || prop.archived || !Array.isArray(prop.cues)) continue;
		const activeCues = prop.cues.filter((c) => c && !c.deleted);
		if (activeCues.length === 0) continue;
		totalCards += activeCues.length;

		const sched = prop.schedule;
		if (!sched || sched.state === 0) {
			newCount++;
		} else if (typeof sched.due === "number" && sched.due <= now) {
			dueCount++;
		}
	}

	return { dueCount, newCount, totalCards };
}

/**
 * Atomically add a quick flashcard (e.g. from a Side-Thread Q&A) into the
 * Flashcards plugin store under the "Side Notes" deck.
 */
export function saveQuickFlashcard(
	input: { question: string; answer: string; deckName?: string },
	directory = defaultFlashcardsDir(),
): { propositionId: string; cueId: string; deckId: string } {
	const question = input.question.trim();
	const answer = input.answer.trim();
	if (!question || !answer) {
		throw new Error("Both question and answer are required.");
	}

	fs.mkdirSync(directory, { recursive: true });
	const file = path.join(directory, "flashcards.json");
	let state: FlashcardsState;
	try {
		state = JSON.parse(fs.readFileSync(file, "utf8")) as FlashcardsState;
		if (!state || state.version !== 1 || !Array.isArray(state.decks) || !state.propositions) {
			state = defaultState();
		}
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
			throw new Error(`Could not read Flashcards store: ${(error as Error).message}`);
		}
		state = defaultState();
	}

	const now = Date.now();
	const deckName = (input.deckName?.trim() || DEFAULT_DECK_NAME).slice(0, 80);
	let deck = state.decks.find((d) => d.name === deckName);
	if (!deck) {
		deck = {
			id: randomUUID(),
			name: deckName,
			createdAt: now,
			propositionIds: [],
		};
		state.decks.push(deck);
	}

	const propositionId = `side-${randomUUID()}`;
	const cueId = randomUUID();
	state.propositions[propositionId] = {
		id: propositionId,
		name: question.slice(0, 80),
		statement: answer,
		version: 1,
		learningCueId: null,
		cues: [{ id: cueId, question, answer, createdAt: now }],
		schedule: {
			state: 0,
			due: now,
			stability: 0,
			difficulty: 0,
			elapsed_days: 0,
			scheduled_days: 0,
			reps: 0,
			lapses: 0,
		},
	};
	deck.propositionIds.push(propositionId);
	state.revision++;

	atomicWrite(file, JSON.stringify(state));
	return { propositionId, cueId, deckId: deck.id };
}
