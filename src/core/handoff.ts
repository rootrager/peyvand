/**
 * Session Handoff & Weak-Spot Extraction — pure, browser-safe domain logic.
 * Derives fragile concepts (missed teaching checks, assisted/surrendered practice
 * problems) and unfinished lesson plans directly from saved ChatRecords with
 * zero extra LLM calls or schema migrations.
 */

import type { ChatRecord } from "./contracts/chat.ts";
import { inferMasteryLevel, normalizeLegacyHintLevel, type HintLevel, type MasteryLevel } from "./evidence.ts";

export interface WeakSpot {
	/** Stable key for deduplication/rendering (chatId + nodeId or chatId + toolCallId). */
	id: string;
	/** Human-readable concept/node/session label. */
	label: string;
	/** Source session id and title. */
	chatId: string;
	chatTitle: string;
	/** Whether this signal came from a teaching check or a practice problem. */
	source: "teach" | "practice";
	/** Number of misses or weak outcomes recorded for this item. */
	missCount: number;
	/** Optional short verdict or context (e.g. practice conclude verdict). */
	detail?: string;
	/** Observed mastery level (L0–L4) when recorded or inferred. */
	masteryLevel?: MasteryLevel;
	/** Highest hint level delivered (H0–H6) when recorded or inferred. */
	hintLevel?: HintLevel;
	/** Practice miss classification (cue, discrimination, execution, careless, structural). */
	missClass?: string;
	/** Whether the problem was marked for a fresh-surface retest. */
	retest?: boolean;
	/** ISO timestamp of the session's last update. */
	updatedAt: string;
}

export interface UnfinishedLesson {
	chatId: string;
	title: string;
	totalNodes: number;
	visitedNodes: number;
	remainingNodes: number;
	nextNodeLabel?: string;
	updatedAt: string;
}

export interface FlashcardsDueSummary {
	dueCount: number;
	newCount: number;
	totalCards: number;
}

export interface SessionHandoff {
	unfinishedLessons: UnfinishedLesson[];
	weakSpots: WeakSpot[];
	flashcards?: FlashcardsDueSummary;
}

const TEACH_CHECK_TOOLS = new Set(["quiz", "explain"]);
const WEAK_PRACTICE_OUTCOMES = new Set(["solvedWithHints", "movedOn", "surrendered"]);

/**
 * Extract fragile concepts / weak spots across saved conversations,
 * ordered by missCount descending, then most recently updated.
 */
export function extractWeakSpots(
	chats: readonly ChatRecord[],
	limit = 10,
): WeakSpot[] {
	const spots = new Map<string, WeakSpot>();

	for (const chat of chats) {
		const nodeLabelById = new Map<string, string>();
		if (chat.tree?.nodes) {
			for (const node of chat.tree.nodes) {
				nodeLabelById.set(node.id, node.title || node.id);
			}
		}

		// Map toolCallId -> { name, node, outcome, verdict }
		const callsById = new Map<string, { name: string; args: Record<string, unknown> }>();
		for (const msg of chat.messages) {
			if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
			for (const part of msg.content) {
				if (
					part &&
					typeof part === "object" &&
					part.type === "toolCall" &&
					typeof part.id === "string" &&
					typeof part.name === "string"
				) {
					const args = (part.arguments && typeof part.arguments === "object"
						? part.arguments
						: {}) as Record<string, unknown>;
					callsById.set(part.id, { name: part.name, args });

					// Practice weak outcomes come from `conclude` tool calls.
					if (chat.kind === "practice" && part.name === "conclude") {
						const outcome = typeof args.outcome === "string" ? args.outcome : "";
						const hintLevel = normalizeLegacyHintLevel({ hintLevel: args.hintLevel, rung: args.rung });
						const masteryLevel = inferMasteryLevel({ masteryLevel: args.masteryLevel, outcome, hintLevel });
						const missClass = typeof args.missClass === "string" ? args.missClass : undefined;
						const retest = typeof args.retest === "boolean" ? args.retest : undefined;
						if (WEAK_PRACTICE_OUTCOMES.has(outcome) || retest === true || (masteryLevel !== undefined && masteryLevel <= 2 && outcome !== "dismissed")) {
							const verdict = typeof args.verdict === "string" ? args.verdict.trim() : "";
							const key = `practice:${chat.id}`;
							const existing = spots.get(key);
							if (existing) {
								existing.missCount++;
								if (verdict) existing.detail = verdict.slice(0, 140);
								if (masteryLevel !== undefined) existing.masteryLevel = masteryLevel;
								if (hintLevel !== undefined) existing.hintLevel = hintLevel;
								if (missClass) existing.missClass = missClass;
								if (retest) existing.retest = true;
							} else {
								spots.set(key, {
									id: key,
									label: chat.title || "Practice session",
									chatId: chat.id,
									chatTitle: chat.title,
									source: "practice",
									missCount: 1,
									...(verdict ? { detail: verdict.slice(0, 140) } : {}),
									...(masteryLevel !== undefined ? { masteryLevel } : {}),
									...(hintLevel !== undefined ? { hintLevel } : {}),
									...(missClass ? { missClass } : {}),
									...(retest ? { retest } : {}),
									updatedAt: chat.updatedAt,
								});
							}
						}
					}
				}
			}
		}

		// Teaching check misses come from answered `quiz` / `explain` toolResults.
		if (chat.kind !== "practice") {
			for (const msg of chat.messages) {
				const tr = msg as {
					role?: string;
					toolName?: string;
					toolCallId?: string;
					isError?: boolean;
					content?: Array<{ type?: string; text?: string }>;
				};
				if (tr.role !== "toolResult" || tr.isError) continue;
				if (!tr.toolName || !TEACH_CHECK_TOOLS.has(tr.toolName)) continue;

				const text = Array.isArray(tr.content)
					? tr.content.find((c) => c?.type === "text" && typeof c.text === "string")?.text
					: undefined;
				if (!text) continue;

				let parsed: Record<string, unknown> | null = null;
				try {
					const raw = JSON.parse(text);
					if (raw && typeof raw === "object" && !Array.isArray(raw)) {
						parsed = raw as Record<string, unknown>;
					}
				} catch {
					continue;
				}
				if (!parsed) continue;
				if (parsed.correct !== false && parsed.dontKnow !== true) continue;

				const call = tr.toolCallId ? callsById.get(tr.toolCallId) : undefined;
				const nodeId = typeof call?.args.node === "string" ? call.args.node.trim() : "";
				const label = (nodeId && nodeLabelById.get(nodeId)) || nodeId || chat.title || "Lesson check";
				const key = `teach:${chat.id}:${nodeId || "_"}`;

				const existing = spots.get(key);
				if (existing) {
					existing.missCount++;
				} else {
					spots.set(key, {
						id: key,
						label,
						chatId: chat.id,
						chatTitle: chat.title,
						source: "teach",
						missCount: 1,
						updatedAt: chat.updatedAt,
					});
				}
			}
		}
	}

	return [...spots.values()]
		.sort((a, b) => b.missCount - a.missCount || b.updatedAt.localeCompare(a.updatedAt))
		.slice(0, limit);
}

/**
 * Build the Session Handoff summary for the Home surface:
 * up to 3 unfinished teaching lessons + up to 5 top weak spots.
 */
export function buildSessionHandoff(chats: readonly ChatRecord[]): SessionHandoff {
	const unfinishedLessons: UnfinishedLesson[] = [];

	const sortedChats = [...chats].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	for (const chat of sortedChats) {
		if (chat.kind === "practice") continue;
		const nodes = chat.tree?.nodes;
		if (!nodes || nodes.length === 0) continue;

		const visited = new Set<string>();
		for (const msg of chat.messages) {
			if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
			for (const part of msg.content) {
				if (
					part &&
					typeof part === "object" &&
					part.type === "toolCall" &&
					TEACH_CHECK_TOOLS.has(part.name)
				) {
					const node = (part.arguments as Record<string, unknown> | undefined)?.node;
					if (typeof node === "string" && node.trim()) {
						visited.add(node.trim());
					}
				}
			}
		}

		const remaining = nodes.filter((n) => !visited.has(n.id));
		if (remaining.length > 0) {
			unfinishedLessons.push({
				chatId: chat.id,
				title: chat.title,
				totalNodes: nodes.length,
				visitedNodes: nodes.length - remaining.length,
				remainingNodes: remaining.length,
				nextNodeLabel: remaining[0]?.title || remaining[0]?.id,
				updatedAt: chat.updatedAt,
			});
		}
		if (unfinishedLessons.length >= 3) break;
	}

	return {
		unfinishedLessons,
		weakSpots: extractWeakSpots(chats, 5),
	};
}
