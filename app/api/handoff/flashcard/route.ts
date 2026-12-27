import { saveQuickFlashcard } from "@/src/server";

/**
 * Create a quick flashcard (e.g. from a Side-Thread Q&A) in the
 * Flashcards core-plugin store.
 */
export async function POST(req: Request) {
	const body = (await req.json().catch(() => null)) as {
		question?: unknown;
		answer?: unknown;
		deckName?: unknown;
	} | null;
	if (!body || typeof body.question !== "string" || typeof body.answer !== "string") {
		return Response.json({ error: "question and answer strings are required" }, { status: 400 });
	}
	const question = body.question.trim();
	const answer = body.answer.trim();
	if (!question || !answer) {
		return Response.json({ error: "question and answer must not be empty" }, { status: 400 });
	}
	try {
		const created = saveQuickFlashcard({
			question,
			answer,
			deckName: typeof body.deckName === "string" ? body.deckName : undefined,
		});
		return Response.json({ ok: true, ...created });
	} catch (error) {
		return Response.json({ error: (error as Error).message }, { status: 500 });
	}
}
