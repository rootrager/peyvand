/**
 * Learning evidence model — Hint Ladder (H0–H6) and Mastery Ladder (L0–L4),
 * adapted from SenPai Academy's learning-science protocol (PLAYBOOK §3–4, TRANSFER).
 * Pure, browser-safe vocabulary, legacy compatibility, and invariant checks.
 */

export const HINT_LEVELS = [0, 1, 2, 3, 4, 5, 6] as const;
export type HintLevel = (typeof HINT_LEVELS)[number];

export interface HintLevelMeta {
	level: HintLevel;
	code: `H${HintLevel}`;
	label: string;
	description: string;
}

export const HINT_LEVEL_META: Record<HintLevel, HintLevelMeta> = {
	0: { level: 0, code: "H0", label: "No help", description: "Unaided attempt on the original task." },
	1: { level: 1, code: "H1", label: "Guiding question", description: "One directional question to unblock reasoning." },
	2: { level: 2, code: "H2", label: "Conceptual cue", description: "Named the relevant principle or constraint." },
	3: { level: 3, code: "H3", label: "Reference", description: "Pointed to prior material or an analogous example." },
	4: { level: 4, code: "H4", label: "Outline", description: "Provided high-level steps or pseudocode." },
	5: { level: 5, code: "H5", label: "Partial solution", description: "Supplied a concrete fragment or fill-in scaffold." },
	6: { level: 6, code: "H6", label: "Full solution", description: "Revealed the complete worked solution." },
};

export const MASTERY_LEVELS = [0, 1, 2, 3, 4] as const;
export type MasteryLevel = (typeof MASTERY_LEVELS)[number];

export interface MasteryLevelMeta {
	level: MasteryLevel;
	code: `L${MasteryLevel}`;
	label: string;
	description: string;
}

export const MASTERY_LEVEL_META: Record<MasteryLevel, MasteryLevelMeta> = {
	0: { level: 0, code: "L0", label: "Unknown", description: "No usable demonstration observed yet." },
	1: { level: 1, code: "L1", label: "Studied", description: "Explored or recognized the idea; application unverified." },
	2: { level: 2, code: "L2", label: "Assisted", description: "Applied successfully with hints or scaffolding." },
	3: { level: 3, code: "L3", label: "Independent", description: "Solved a fresh task unaided (H0) with sound reasoning." },
	4: { level: 4, code: "L4", label: "Transfer", description: "Adapted unaided (H0) to a materially changed constraint or direction." },
};

export function isHintLevel(value: unknown): value is HintLevel {
	return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 6;
}

export function isMasteryLevel(value: unknown): value is MasteryLevel {
	return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 4;
}

const LEGACY_RUNG_TO_HINT: Record<string, HintLevel> = {
	R0: 1,
	R1: 2,
	R2: 3,
	R3: 4,
	R4: 5,
	R5: 6,
};

/**
 * Normalize hint level from either the current `hintLevel` (0–6) or legacy
 * `rung` ("R0"–"R5" | null) stored in historical session records.
 */
export function normalizeLegacyHintLevel(input: {
	hintLevel?: unknown;
	rung?: unknown;
}): HintLevel | undefined {
	if (isHintLevel(input.hintLevel)) return input.hintLevel;
	if (typeof input.hintLevel === "string" && /^[0-6]$/.test(input.hintLevel.trim())) {
		return Number(input.hintLevel.trim()) as HintLevel;
	}
	if (input.rung === null) return 0;
	if (typeof input.rung === "string") {
		return LEGACY_RUNG_TO_HINT[input.rung.trim().toUpperCase()];
	}
	return undefined;
}

/**
 * Read explicit `masteryLevel` (0–4), or infer a conservative level for
 * historical records that only recorded `outcome` and `rung`.
 */
export function inferMasteryLevel(input: {
	masteryLevel?: unknown;
	outcome?: unknown;
	hintLevel?: HintLevel;
}): MasteryLevel | undefined {
	if (isMasteryLevel(input.masteryLevel)) return input.masteryLevel;
	if (typeof input.masteryLevel === "string" && /^[0-4]$/.test(input.masteryLevel.trim())) {
		return Number(input.masteryLevel.trim()) as MasteryLevel;
	}
	const outcome = typeof input.outcome === "string" ? input.outcome : "";
	const hint = input.hintLevel ?? 0;
	if (outcome === "solved") return hint === 0 ? 3 : 2;
	if (outcome === "solvedWithHints") return 2;
	if (outcome === "movedOn" || outcome === "surrendered") return 1;
	if (outcome === "dismissed") return 0;
	return undefined;
}

/**
 * Deterministic evidence invariants enforced before concluding a practice problem.
 * Returns an array of validation errors (empty = valid).
 */
export function validateConcludeEvidence(input: {
	outcome: string;
	hintLevel: HintLevel;
	masteryLevel: MasteryLevel;
	transferConstraint?: string | null;
}): string[] {
	const problems: string[] = [];
	const { outcome, hintLevel, masteryLevel, transferConstraint } = input;

	if (masteryLevel >= 3 && hintLevel > 0) {
		problems.push(
			`masteryLevel L${masteryLevel} (${MASTERY_LEVEL_META[masteryLevel].label}) requires hintLevel 0 (no help); got H${hintLevel}. Use masteryLevel 2 (Assisted) when hints were delivered.`,
		);
	}
	if (masteryLevel === 4 && (!transferConstraint || !transferConstraint.trim())) {
		problems.push(
			"masteryLevel 4 (Transfer) requires a non-empty transferConstraint naming what constraint, direction, or representation changed.",
		);
	}
	if (outcome === "solved" && hintLevel > 0) {
		problems.push(
			`outcome "solved" requires hintLevel 0; when hints (H${hintLevel}) were delivered, use outcome "solvedWithHints".`,
		);
	}
	if (outcome === "solvedWithHints" && hintLevel === 0) {
		problems.push(
			'outcome "solvedWithHints" requires hintLevel 1–6; if no hint was delivered, use outcome "solved" with hintLevel 0.',
		);
	}
	if ((outcome === "surrendered" || outcome === "movedOn") && masteryLevel >= 2) {
		problems.push(
			`outcome "${outcome}" cannot claim masteryLevel L${masteryLevel}; use 0 (Unknown) or 1 (Studied).`,
		);
	}

	return problems;
}

/** Compact badge format, e.g. "L3/H0" or "L2/H3". */
export function formatEvidenceBadge(masteryLevel?: MasteryLevel, hintLevel?: HintLevel): string {
	const parts: string[] = [];
	if (masteryLevel !== undefined) parts.push(MASTERY_LEVEL_META[masteryLevel].code);
	if (hintLevel !== undefined) parts.push(HINT_LEVEL_META[hintLevel].code);
	return parts.join("/");
}
