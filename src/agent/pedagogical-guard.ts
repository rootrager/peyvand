import type { AgentMessage, ToolCallHooks } from "@earendil-works/pi-agent-core";

export const PEDAGOGICAL_GUARD_MAX_BLOCKS = 2;

export const ASSESSMENT_MODE_INSTRUCTION =
	"## Protected Assessment mode (H0 only)\n\n" +
	"This session is in **Protected Assessment mode** (unaided evaluation).\n" +
	"1. **No hints, worked examples, targeted clues, or interim judgments** while a problem is active. Only clarify logistics.\n" +
	"2. If the learner asks for a hint or explanation before submitting, reply neutrally without revealing any clue: " +
	"\"Your assessment is active — I can explain after the verdict, or you can switch Assessment mode off to continue as guided Practice.\"\n" +
	"3. Evaluate the untouched submission independently on both result and reasoning. Every concluded problem in Protected Assessment mode must carry `hintLevel: 0`. " +
	"If the learner could not solve it unaided, record `outcome: \"surrendered\"` (or `\"movedOn\"`) with `hintLevel: 0` and `masteryLevel: 0` or `1`.";

/**
 * Runtime guard for Protected Assessment mode on the Practice agent.
 * Blocks any `conclude` call claiming hints were delivered (`hintLevel > 0` or
 * `outcome === "solvedWithHints"`), keeping assessment evidence strictly H0.
 */
export function makeAssessmentGuard(): ToolCallHooks {
	let blocked = 0;
	return {
		beforeToolCall: async ({ toolCall }) => {
			if (blocked >= PEDAGOGICAL_GUARD_MAX_BLOCKS) return undefined;
			if (toolCall.name !== "conclude") return undefined;

			const args = toolCall.arguments as Record<string, unknown> | undefined;
			const outcome = typeof args?.outcome === "string" ? args.outcome : "";
			const hintLevel = typeof args?.hintLevel === "number" ? args.hintLevel : 0;

			if (outcome === "solvedWithHints" || hintLevel > 0) {
				blocked++;
				return {
					block: true,
					reason:
						"Protected Assessment mode is active: hints are prohibited and every concluded assessment must have `hintLevel: 0` (not `solvedWithHints`). " +
						"If no hint was given, retry with `hintLevel: 0`. If the learner needs guided practice, ask them to switch off Assessment mode first.",
				};
			}
			return undefined;
		},
	};
}

const PLAN_TAGGED_TOOLS = new Set(["quiz", "explain"]);

/**
 * Runtime pedagogical gate for the Teacher agent (modeled after narration-guard.ts).
 * When a lesson plan exists, ensures `quiz` and `explain` calls carry a valid `node`
 * ID from the active plan so teaching stays anchored to the dependency map.
 * Capped at PEDAGOGICAL_GUARD_MAX_BLOCKS per turn so it can never loop.
 */
export function makePedagogicalGuard(opts: {
	validNodeIds: () => readonly string[];
}): ToolCallHooks {
	let blocked = 0;
	return {
		beforeToolCall: async ({ toolCall }) => {
			if (blocked >= PEDAGOGICAL_GUARD_MAX_BLOCKS) return undefined;
			if (!PLAN_TAGGED_TOOLS.has(toolCall.name)) return undefined;

			const validIds = opts.validNodeIds();
			if (validIds.length === 0) return undefined;

			const args = toolCall.arguments as Record<string, unknown> | undefined;
			const node = typeof args?.node === "string" ? args.node.trim() : "";
			if (node && validIds.includes(node)) return undefined;

			blocked++;
			const available = validIds.join(", ");
			const reason = !node
				? `A lesson plan is active, so \`${toolCall.name}\` must include a \`node\` ID from the plan. Valid node IDs: ${available}. Retry with the matching \`node\`.`
				: `\`${toolCall.name}\` referenced unknown plan node "${node}". Valid node IDs: ${available}. Retry with a valid \`node\` ID (or update the plan with \`plan_init\` first).`;
			return { block: true, reason };
		},
	};
}

export interface ConsecutiveMisses {
	count: number;
	nodeId?: string;
}

/**
 * Inspect recent answered `quiz` / `explain` tool results in reverse order
 * to detect consecutive learner misses (incorrect or "don't know").
 * Stops as soon as a correct answer is encountered.
 */
export function countConsecutiveCheckMisses(messages: readonly AgentMessage[]): ConsecutiveMisses {
	// Map toolCallId -> node ID from assistant toolCalls so we can attribute the miss.
	const callNodeById = new Map<string, string>();
	for (const msg of messages) {
		if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
		for (const part of msg.content) {
			if (
				part &&
				typeof part === "object" &&
				part.type === "toolCall" &&
				typeof part.id === "string" &&
				PLAN_TAGGED_TOOLS.has(part.name)
			) {
				const node = (part.arguments as Record<string, unknown> | undefined)?.node;
				if (typeof node === "string" && node.trim()) {
					callNodeById.set(part.id, node.trim());
				}
			}
		}
	}

	let count = 0;
	let nodeId: string | undefined;

	for (let i = messages.length - 1; i >= 0; i--) {
		const msg = messages[i] as {
			role?: string;
			toolName?: string;
			toolCallId?: string;
			isError?: boolean;
			content?: Array<{ type?: string; text?: string }>;
		};
		if (msg.role !== "toolResult") continue;
		if (!msg.toolName || !PLAN_TAGGED_TOOLS.has(msg.toolName)) continue;
		if (msg.isError) continue;

		const text = Array.isArray(msg.content)
			? msg.content.find((c) => c?.type === "text" && typeof c.text === "string")?.text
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

		const isMiss = parsed.correct === false || parsed.dontKnow === true;
		const isHit = parsed.correct === true;

		if (isMiss) {
			const callNode = msg.toolCallId ? callNodeById.get(msg.toolCallId) : undefined;
			if (count === 0) nodeId = callNode;
			count++;
		} else if (isHit) {
			break;
		}
	}

	return { count, nodeId };
}

/**
 * Dynamic adaptive-repair directive injected when the learner has missed
 * 2 or more consecutive checks.
 */
export function adaptiveRepairInstruction(
	misses: ConsecutiveMisses,
	tools?: { visual?: boolean; demo?: boolean },
): string | undefined {
	if (misses.count < 2) return undefined;
	const location = misses.nodeId ? ` on plan node \`${misses.nodeId}\`` : "";
	const visualHints: string[] = [];
	if (tools?.visual) visualHints.push("`visual`");
	if (tools?.demo) visualHints.push("`demo`");
	const toolHint = visualHints.length > 0
		? ` If the concept is spatial, structural, or dynamic, consider dispatching ${visualHints.join(" or ")} to make it concrete.`
		: "";

	return (
		`## Adaptive repair active (${misses.count} consecutive misses${location})\n\n` +
		`The learner has missed ${misses.count} consecutive checks. Do NOT repeat the same explanation or phrasing. ` +
		`Change angle: isolate the single missing premise, drop to a smaller step with a concrete everyday example or counterexample, ` +
		`and verify that foundation before advancing.${toolHint}`
	);
}
