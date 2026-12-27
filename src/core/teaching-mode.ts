/**
 * Teaching modes (pedagogical profiles) — pure, browser-safe vocabulary
 * and prompt-fragment helpers shared across core, agent, server, and UI.
 */

export const TEACHING_MODES = ["balanced", "socratic", "concise", "gentle"] as const;
export type TeachingMode = (typeof TEACHING_MODES)[number];

export const DEFAULT_TEACHING_MODE: TeachingMode = "balanced";

export function isTeachingMode(value: unknown): value is TeachingMode {
	return typeof value === "string" && (TEACHING_MODES as readonly string[]).includes(value);
}

/** Resolve the active teaching mode: per-session override → user default → balanced. */
export function resolveTeachingMode(
	chatMode?: TeachingMode,
	settingsMode?: TeachingMode,
): TeachingMode {
	if (isTeachingMode(chatMode)) return chatMode;
	if (isTeachingMode(settingsMode)) return settingsMode;
	return DEFAULT_TEACHING_MODE;
}

export interface TeachingModeMeta {
	id: TeachingMode;
	label: string;
	shortLabel: string;
	description: string;
}

export const TEACHING_MODE_META: Record<TeachingMode, TeachingModeMeta> = {
	balanced: {
		id: "balanced",
		label: "Balanced",
		shortLabel: "Balanced",
		description: "Standard step-by-step teaching with clear explanations and regular checks.",
	},
	socratic: {
		id: "socratic",
		label: "Socratic",
		shortLabel: "Socratic",
		description: "More guiding questions and prediction prompts before giving full explanations.",
	},
	concise: {
		id: "concise",
		label: "Concise",
		shortLabel: "Concise",
		description: "Shorter, direct explanations for fast review or strong prior background.",
	},
	gentle: {
		id: "gentle",
		label: "Gentle & Intuitive",
		shortLabel: "Gentle",
		description: "Smaller steps, concrete everyday analogies, and extra intuition before formalism.",
	},
};

/**
 * Mode-specific prompt fragment injected for prober and teacher agents.
 * `balanced` returns undefined so the default prompt remains byte-identical.
 */
export function teachingModeInstruction(
	mode: TeachingMode,
	kind: "prober" | "teacher",
): string | undefined {
	if (mode === "balanced") return undefined;

	if (mode === "socratic") {
		return kind === "prober"
			? "## Teaching mode: Socratic\n\nFavor probing questions that ask the learner to predict or explain *why* rather than self-reporting familiarity. Keep commentary minimal."
			: "## Teaching mode: Socratic\n\nFavor guided discovery over front-loaded lecturing. Give the smallest hint or premise needed, then prompt the learner to deduce or predict the next step before confirming it. Do not give away the punchline when a short guiding question can let the learner reach it.";
	}

	if (mode === "concise") {
		return kind === "prober"
			? "## Teaching mode: Concise\n\nProbe briskly with high-signal questions to locate the boundary quickly. Avoid filler or restating what the learner already said."
			: "## Teaching mode: Concise\n\nKeep explanations tight, direct, and high-signal. Skip extended analogies unless the learner asks or misses a check. Still verify one reasoning step at a time, but use the fewest words needed for clarity.";
	}

	// gentle
	return kind === "prober"
		? "## Teaching mode: Gentle & Intuitive\n\nUse approachable, low-pressure questions grounded in concrete examples. Reassure the learner that rough intuition is welcome."
		: "## Teaching mode: Gentle & Intuitive\n\nBreak reasoning into smaller, low-friction steps. Lead with concrete examples and everyday intuition before introducing formal notation or terminology. When a step is tricky, motivate why it matters before asking the check.";
}
