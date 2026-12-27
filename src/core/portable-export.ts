/**
 * Portable Handoff & Obsidian / SenPai Protocol 0.4 Vault Exporter.
 * Pure, browser-safe domain logic converting a ChatRecord (and optional
 * knowledge-graph propositions) into:
 *   1. A copyable Portable Handoff block (SenPai session-handoff format)
 *   2. A 4-file Obsidian / SenPai 0.4 course bundle (Overview, PROFILE, NEXT, sessions/0001)
 *   3. A single Obsidian-ready Markdown note with YAML frontmatter & [[wikilinks]]
 */

import type { ChatRecord } from "./contracts/chat.ts";
import type { GraphNode } from "./contracts/graph.ts";
import { activeProblemOf } from "./native-messages.ts";
import { sessionMarkdown } from "./session-markdown.ts";
import {
	formatEvidenceBadge,
	inferMasteryLevel,
	normalizeLegacyHintLevel,
	type HintLevel,
	type MasteryLevel,
} from "./evidence.ts";
import { extractWeakSpots } from "./handoff.ts";
import { DEFAULT_TEACHING_MODE, TEACHING_MODE_META } from "./teaching-mode.ts";

export interface PortableExportOptions {
	propositions?: readonly GraphNode[];
}

export interface ObsidianCourseBundle {
	slug: string;
	files: {
		"Overview.md": string;
		"PROFILE.md": string;
		"NEXT.md": string;
		"sessions/0001.md": string;
	};
}

interface PracticeEvidenceRow {
	outcome: string;
	verdict: string;
	hintLevel?: HintLevel;
	masteryLevel?: MasteryLevel;
	transferConstraint?: string;
	missClass?: string;
	retest?: boolean;
}

const CHECK_TOOLS = new Set(["quiz", "explain"]);

function slugifyTitle(title: string): string {
	const slug = title
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 64);
	return slug || "session";
}

function escapeWikiLabel(text: string): string {
	return text.replace(/[[\]|#]/g, "").trim();
}

function visitedPlanNodeIds(chat: ChatRecord): Set<string> {
	const visited = new Set<string>();
	for (const msg of chat.messages) {
		if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
		for (const part of msg.content) {
			if (
				part &&
				typeof part === "object" &&
				part.type === "toolCall" &&
				CHECK_TOOLS.has(part.name)
			) {
				const node = (part.arguments as Record<string, unknown> | undefined)?.node;
				if (typeof node === "string" && node.trim()) visited.add(node.trim());
			}
		}
	}
	return visited;
}

function collectPracticeEvidence(chat: ChatRecord): PracticeEvidenceRow[] {
	const rows: PracticeEvidenceRow[] = [];
	for (const msg of chat.messages) {
		if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
		for (const part of msg.content) {
			if (
				part &&
				typeof part === "object" &&
				part.type === "toolCall" &&
				part.name === "conclude"
			) {
				const args = (part.arguments && typeof part.arguments === "object"
					? part.arguments
					: {}) as Record<string, unknown>;
				const outcome = typeof args.outcome === "string" ? args.outcome : "";
				if (!outcome || outcome === "dismissed") continue;
				const hintLevel = normalizeLegacyHintLevel({ hintLevel: args.hintLevel, rung: args.rung });
				const masteryLevel = inferMasteryLevel({ masteryLevel: args.masteryLevel, outcome, hintLevel });
				const verdict = typeof args.verdict === "string" ? args.verdict.trim() : "";
				const transferConstraint = typeof args.transferConstraint === "string" ? args.transferConstraint.trim() : undefined;
				const missClass = typeof args.missClass === "string" ? args.missClass : undefined;
				const retest = typeof args.retest === "boolean" ? args.retest : undefined;
				rows.push({
					outcome,
					verdict,
					hintLevel,
					masteryLevel,
					...(transferConstraint ? { transferConstraint } : {}),
					...(missClass ? { missClass } : {}),
					...(retest !== undefined ? { retest } : {}),
				});
			}
		}
	}
	return rows;
}

function planMermaid(chat: ChatRecord): string | null {
	const tree = chat.tree;
	if (!tree || tree.nodes.length === 0) return null;
	const lines = ["```mermaid", "flowchart TD"];
	for (const node of tree.nodes) {
		const safeLabel = (node.title || node.id).replace(/"/g, "'");
		lines.push(`  ${node.id}["${safeLabel}"]`);
	}
	for (const edge of tree.edges) {
		lines.push(`  ${edge.from} --> ${edge.to}`);
	}
	lines.push("```");
	return lines.join("\n");
}

/**
 * Format a compact, copyable Portable Handoff block (SenPai Academy protocol)
 * that a learner can paste into any AI agent to resume seamlessly.
 * Withholds answer clues and prior error details while a Protected Assessment
 * problem is actively open.
 */
export function formatPortableHandoff(
	chat: ChatRecord,
	opts: PortableExportOptions = {},
): string {
	const isPractice = chat.kind === "practice";
	const assessmentActive = isPractice && chat.settings?.assessmentMode === true;
	const openProblem = isPractice ? activeProblemOf(chat.messages) : null;
	const protectedOpen = Boolean(assessmentActive && openProblem);
	const mode = chat.settings?.teachingMode ?? DEFAULT_TEACHING_MODE;
	const modeLabel = TEACHING_MODE_META[mode].label;

	const lines: string[] = [];
	const kindLabel = assessmentActive
		? "Protected Assessment (H0 only)"
		: isPractice
			? "Practice"
			: `Teach (${modeLabel})`;

	lines.push(`**Course** · ${chat.title} · ${kindLabel} · Updated ${chat.updatedAt.slice(0, 10)}`);

	if (protectedOpen) {
		lines.push(
			"**State** · Paused during active Protected Assessment (H0 only). Prior scores, error details, and solutions are withheld until verdict.",
		);
		lines.push("**Next** · Resume the active assessment problem unaided, or switch Assessment mode off to practice.");
		return lines.join("\n\n");
	}

	// Lesson plan progress
	if (chat.tree && chat.tree.nodes.length > 0) {
		const visited = visitedPlanNodeIds(chat);
		const remaining = chat.tree.nodes.filter((n) => !visited.has(n.id));
		const doneCount = chat.tree.nodes.length - remaining.length;
		const nextNode = remaining[0];
		lines.push(
			`**Plan progress** · ${doneCount}/${chat.tree.nodes.length} nodes covered` +
			(nextNode ? ` · Next: "${nextNode.title || nextNode.id}"` : " · All plan nodes visited"),
		);
	}

	// Practice evidence
	const evidence = collectPracticeEvidence(chat);
	if (evidence.length > 0) {
		const items = evidence.slice(-5).map((row, idx) => {
			const badge = formatEvidenceBadge(row.masteryLevel, row.hintLevel);
			const extras = [
				badge,
				row.outcome,
				row.missClass ? `miss:${row.missClass}` : "",
				row.retest ? "retest" : "",
				row.transferConstraint ? `transfer: ${row.transferConstraint}` : "",
			].filter(Boolean).join(", ");
			return `- P${idx + 1} (${extras})${row.verdict ? `: ${row.verdict}` : ""}`;
		});
		lines.push(`**Recent practice evidence**\n${items.join("\n")}`);
	}

	// Weak spots / review queue
	const spots = extractWeakSpots([chat], 5);
	if (spots.length > 0) {
		const spotList = spots
			.map((s) => {
				const badge = formatEvidenceBadge(s.masteryLevel, s.hintLevel);
				return `- ${s.label} (${badge ? `${badge}, ` : ""}${s.missCount}×)`;
			})
			.join("\n");
		lines.push(`**Open weak spots to review**\n${spotList}`);
	}

	// Knowledge graph propositions born/referenced in this session
	if (opts.propositions && opts.propositions.length > 0) {
		const names = opts.propositions.slice(0, 12).map((p) => `[[${escapeWikiLabel(p.name)}]]`).join(", ");
		lines.push(`**Knowledge graph propositions** · ${names}`);
	}

	lines.push(
		"**Next** · Wait for the learner's attempt before revealing any solution; give at most one hint level (H1–H6) per request.",
	);
	return lines.join("\n\n");
}

/**
 * Build a 4-file SenPai Protocol 0.4 / Obsidian course vault bundle
 * (`Overview.md`, `PROFILE.md`, `NEXT.md`, `sessions/0001.md`).
 */
export function buildObsidianCourseBundle(
	chat: ChatRecord,
	opts: PortableExportOptions = {},
): ObsidianCourseBundle {
	const slug = slugifyTitle(chat.title);
	const visited = visitedPlanNodeIds(chat);
	const remaining = chat.tree?.nodes.filter((n) => !visited.has(n.id)) ?? [];
	const evidence = collectPracticeEvidence(chat);
	const spots = extractWeakSpots([chat], 10);
	const mode = chat.settings?.teachingMode ?? DEFAULT_TEACHING_MODE;
	const isPractice = chat.kind === "practice";
	const assessmentActive = isPractice && chat.settings?.assessmentMode === true;
	const mermaid = planMermaid(chat);

	// 1. Overview.md
	const overviewLines: string[] = [
		"---",
		`title: "${chat.title.replace(/"/g, '\\"')}"`,
		`type: learnharness-course`,
		`kind: ${chat.kind ?? "teach"}`,
		`teaching_mode: ${mode}`,
		`updated: ${chat.updatedAt}`,
		"---",
		"",
		`# ${chat.title}`,
		"",
		"- [[PROFILE.md|Profile & Milestones]]",
		"- [[NEXT.md|Checkpoint & Review Queue]]",
		"- [[sessions/0001.md|Session 0001]]",
		"",
	];
	if (mermaid) {
		overviewLines.push("## Lesson Map", "", mermaid, "");
	}
	if (opts.propositions && opts.propositions.length > 0) {
		overviewLines.push("## Knowledge Graph Propositions", "");
		for (const p of opts.propositions) {
			overviewLines.push(`- [[${escapeWikiLabel(p.name)}]] — ${p.statement}`);
		}
		overviewLines.push("");
	}

	// 2. PROFILE.md
	const profileLines: string[] = [
		`# ${chat.title} — Profile`,
		"",
		"## Goal",
		`- Topic: ${chat.title}`,
		`- Course status: active`,
		`- Session kind: ${chat.kind ?? "teach"}`,
		`- Teaching mode: ${TEACHING_MODE_META[mode].label}`,
		...(assessmentActive ? ["- Assessment mode: Protected (H0 only)"] : []),
		"",
		"## Milestones",
	];
	if (chat.tree && chat.tree.nodes.length > 0) {
		for (const node of chat.tree.nodes) {
			const mark = visited.has(node.id) ? "x" : " ";
			const desc = node.summary ? ` — ${node.summary}` : "";
			profileLines.push(`- [${mark}] ${node.title || node.id}${desc}`);
		}
	} else {
		profileLines.push(`- [ ] Demonstrate independent understanding of ${chat.title}`);
	}

	// 3. NEXT.md (SenPai Protocol 0.4 checkpoint)
	const openProblem = isPractice ? activeProblemOf(chat.messages) : null;
	const stateValue = openProblem || remaining.length > 0 ? "paused" : "ready";
	const nextAction = remaining[0]
		? `Continue with "${remaining[0].title || remaining[0].id}"`
		: spots[0]
			? `Review weak spot: "${spots[0].label}"`
			: "Start a fresh transfer check or new goal";

	const nextLines: string[] = [
		`# ${chat.title} — Checkpoint`,
		"",
		`- After: 1`,
		`- State: ${stateValue}`,
		`- Next: ${nextAction}`,
		"",
		"## Protocol",
		"- Format: 0.4",
		`- Mode: ${assessmentActive ? "assessment" : "practice"}`,
		"",
		"## Review Queue",
	];
	if (spots.length > 0) {
		for (const spot of spots) {
			const badge = formatEvidenceBadge(spot.masteryLevel, spot.hintLevel);
			nextLines.push(`- ${spot.label} (${badge ? `${badge}, ` : ""}${spot.missCount} miss${spot.missCount === 1 ? "" : "es"})`);
		}
	} else {
		nextLines.push("- No open weak spots recorded.");
	}

	// 4. sessions/0001.md
	const sessionLines: string[] = [
		"# Session 1",
		"",
		`- Goal: ${chat.title}`,
		`- Assessment: ${assessmentActive ? "solo" : "practice"}`,
		`- Teaching: ${TEACHING_MODE_META[mode].label}`,
		`- Next: ${nextAction}`,
		"",
	];
	if (evidence.length > 0) {
		for (let i = 0; i < evidence.length; i++) {
			const row = evidence[i]!;
			sessionLines.push(`## Skill: Problem ${i + 1}`);
			sessionLines.push(`- Level: ${row.masteryLevel ?? 0}`);
			sessionLines.push(`- Hint: ${row.hintLevel ?? 0}`);
			sessionLines.push(`- Evidence: ${row.verdict || row.outcome}`);
			if (row.transferConstraint) sessionLines.push(`- Transfer: ${row.transferConstraint}`);
			if (row.missClass) sessionLines.push(`- Error: ${row.missClass}`);
			if (row.retest) sessionLines.push(`- Retest: fresh surface required`);
			sessionLines.push("");
		}
	}
	sessionLines.push("## Reflection", "");
	sessionLines.push("[Back to Overview](../Overview.md)", "");
	sessionLines.push("## Transcript", "");
	sessionLines.push(sessionMarkdown(chat.messages, { title: chat.title, anchors: false }));

	return {
		slug,
		files: {
			"Overview.md": overviewLines.join("\n"),
			"PROFILE.md": profileLines.join("\n"),
			"NEXT.md": nextLines.join("\n"),
			"sessions/0001.md": sessionLines.join("\n"),
		},
	};
}

/**
 * Format a single self-contained Obsidian-ready Markdown note combining
 * YAML frontmatter, Portable Handoff checkpoint, Mermaid lesson map,
 * linked [[propositions]], and the full session transcript.
 */
export function formatObsidianSingleNote(
	chat: ChatRecord,
	opts: PortableExportOptions = {},
): string {
	const mode = chat.settings?.teachingMode ?? DEFAULT_TEACHING_MODE;
	const handoff = formatPortableHandoff(chat, opts);
	const mermaid = planMermaid(chat);
	const body = sessionMarkdown(chat.messages, { title: chat.title, anchors: false });

	const sections: string[] = [
		"---",
		`title: "${chat.title.replace(/"/g, '\\"')}"`,
		`created: ${chat.createdAt}`,
		`updated: ${chat.updatedAt}`,
		`kind: ${chat.kind ?? "teach"}`,
		`teaching_mode: ${mode}`,
		`tags: [learnharness, ${chat.kind ?? "teach"}]`,
		"---",
		"",
		`# ${chat.title}`,
		"",
		"## Portable Handoff",
		"",
		handoff,
		"",
	];

	if (mermaid) {
		sections.push("## Lesson Plan", "", mermaid, "");
	}

	if (opts.propositions && opts.propositions.length > 0) {
		sections.push("## Linked Propositions", "");
		for (const p of opts.propositions) {
			sections.push(`- [[${escapeWikiLabel(p.name)}]] — ${p.statement}`);
		}
		sections.push("");
	}

	sections.push("## Session Notes", "", body);
	return sections.join("\n");
}
