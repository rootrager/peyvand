"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRightIcon, CheckIcon, CopyIcon, LayersIcon, RotateCcwIcon } from "lucide-react";
import type { SessionHandoff } from "@/src/core";

/**
 * Compact "Continue where you left off" card on the Home surface.
 * Renders nothing when there are no unfinished lessons or weak spots.
 */
export function HandoffCard({
	onPracticeSpot,
}: {
	onPracticeSpot?: (label: string) => void;
}) {
	const [handoff, setHandoff] = useState<SessionHandoff | null>(null);
	const [copiedId, setCopiedId] = useState<string | null>(null);

	const copyHandoff = async (chatId: string) => {
		try {
			const res = await fetch(`/api/chats/${chatId}/handoff`);
			if (!res.ok) return;
			const body = (await res.json()) as { text?: string };
			if (body.text && navigator.clipboard?.writeText) {
				await navigator.clipboard.writeText(body.text);
				setCopiedId(chatId);
				window.setTimeout(() => setCopiedId((curr) => (curr === chatId ? null : curr)), 2000);
			}
		} catch {
			/* ignore clipboard/network failures */
		}
	};

	useEffect(() => {
		let cancelled = false;
		fetch("/api/handoff")
			.then((r) => (r.ok ? (r.json() as Promise<SessionHandoff>) : null))
			.then((data) => {
				if (!cancelled && data) setHandoff(data);
			})
			.catch(() => {
				/* non-critical card: fail silently */
			});
		return () => {
			cancelled = true;
		};
	}, []);

	if (!handoff) return null;
	const hasUnfinished = handoff.unfinishedLessons.length > 0;
	const hasWeakSpots = handoff.weakSpots.length > 0;
	const fc = handoff.flashcards;
	const hasFlashcards = Boolean(fc && (fc.dueCount > 0 || fc.newCount > 0));
	if (!hasUnfinished && !hasWeakSpots && !hasFlashcards) return null;

	return (
		<div
			data-testid="session-handoff-card"
			className="mb-2.5 rounded-xl border border-border/70 bg-card/90 px-3 py-2 text-xs shadow-sm backdrop-blur-sm"
		>
			<div className="flex flex-col gap-2">
				{hasUnfinished && (
					<div className="flex flex-wrap items-center gap-1.5">
						<span className="font-ui text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
							Continue
						</span>
						{handoff.unfinishedLessons.map((lesson) => {
							const pct = lesson.totalNodes > 0
								? Math.round((lesson.visitedNodes / lesson.totalNodes) * 100)
								: 0;
							return (
							<span
								key={lesson.chatId}
								className="inline-flex items-center rounded-md border border-border/60 bg-background/80 transition-colors hover:border-[var(--lh-accent)]/50"
							>
								<Link
									href={`/chat/${lesson.chatId}`}
									data-testid={`handoff-lesson-${lesson.chatId}`}
									className="inline-flex items-center gap-1.5 px-2 py-1 text-foreground hover:bg-accent rounded-l-md"
								>
									<span className="max-w-[13rem] truncate font-medium">{lesson.title}</span>
									<span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
										<span className="h-1.5 w-8 overflow-hidden rounded-full bg-muted">
											<span
												className="block h-full rounded-full bg-[var(--lh-accent)]"
												style={{ width: `${Math.max(8, pct)}%` }}
											/>
										</span>
										{lesson.visitedNodes}/{lesson.totalNodes}
									</span>
									<ArrowRightIcon className="size-3 text-muted-foreground" />
								</Link>
								<button
									type="button"
									data-testid={`handoff-copy-${lesson.chatId}`}
									title="Copy portable handoff"
									aria-label={`Copy portable handoff for ${lesson.title}`}
									onClick={() => void copyHandoff(lesson.chatId)}
									className="border-l border-border/60 px-1.5 py-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground rounded-r-md cursor-pointer"
								>
									{copiedId === lesson.chatId ? (
										<CheckIcon className="size-3 text-emerald-500" />
									) : (
										<CopyIcon className="size-3" />
									)}
								</button>
							</span>
							);
						})}
					</div>
				)}
				{hasWeakSpots && (
					<div className="flex flex-wrap items-center gap-1.5">
						<span className="font-ui text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
							Review
						</span>
						{handoff.weakSpots.slice(0, 3).map((spot) => (
							<button
								key={spot.id}
								type="button"
								data-testid={`handoff-spot-${spot.id}`}
								onClick={() => onPracticeSpot?.(spot.label)}
								title={spot.detail ?? `Missed ${spot.missCount}x in ${spot.chatTitle}`}
								className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/80 px-2 py-0.5 text-foreground transition-colors hover:border-foreground/30 hover:bg-accent cursor-pointer"
							>
								<RotateCcwIcon className="size-3 text-muted-foreground" />
								<span className="max-w-[13rem] truncate">{spot.label}</span>
								<span className="text-[10px] text-muted-foreground">
									{spot.missCount}×
								</span>
							</button>
						))}
					</div>
				)}
				{hasFlashcards && fc && (
					<div className="flex flex-wrap items-center gap-1.5">
						<span className="font-ui text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
							Flashcards
						</span>
						<Link
							href="/plugins/flashcards"
							data-testid="handoff-flashcards-link"
							className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/80 px-2 py-0.5 text-foreground transition-colors hover:border-foreground/30 hover:bg-accent"
						>
							<LayersIcon className="size-3 text-muted-foreground" />
							<span className="font-medium">
								{fc.dueCount > 0 ? `${fc.dueCount} due` : `${fc.newCount} new`}
							</span>
							{fc.dueCount > 0 && fc.newCount > 0 && (
								<span className="text-[10px] text-muted-foreground">+{fc.newCount} new</span>
							)}
							<ArrowRightIcon className="size-3 text-muted-foreground" />
						</Link>
					</div>
				)}
			</div>
		</div>
	);
}
