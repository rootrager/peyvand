import { buildSessionHandoff, type ChatRecord } from "@/src/core";
import { readFlashcardsDueSummary, stores } from "@/src/server";

/**
 * Session Handoff summary for the Home surface:
 * returns unfinished teaching lessons and top recent weak spots.
 */
export async function GET() {
	const summaries = stores.chatStore.listChats().slice(0, 30);
	const records: ChatRecord[] = [];
	for (const summary of summaries) {
		const full = stores.chatStore.getChat(summary.id);
		if (full) records.push(full);
	}
	const handoff = buildSessionHandoff(records);
	handoff.flashcards = readFlashcardsDueSummary();
	return Response.json(handoff);
}
