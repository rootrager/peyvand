import { buildObsidianCourseBundle, formatObsidianSingleNote } from "@/src/core";
import { getChat, stores } from "@/src/server";

/**
 * GET /api/chats/:id/obsidian
 * - default / ?format=note: downloads a single Obsidian-ready .md note with YAML frontmatter & [[wikilinks]]
 * - ?format=bundle: returns JSON containing the 4-file SenPai Protocol 0.4 Obsidian vault bundle
 *   (Overview.md, PROFILE.md, NEXT.md, sessions/0001.md)
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
	const { id } = await ctx.params;
	const record = getChat(id);
	if (!record) return Response.json({ error: "Unknown chat" }, { status: 404 });

	const propositions = stores.graphStore
		.readNodes()
		.filter((n) => n.provenance?.some((p) => p.chatId === id));

	const url = new URL(req.url);
	const format = url.searchParams.get("format");

	if (format === "bundle") {
		const bundle = buildObsidianCourseBundle(record, { propositions });
		return Response.json(bundle);
	}

	const bundle = buildObsidianCourseBundle(record, { propositions });
	const markdown = formatObsidianSingleNote(record, { propositions });
	return new Response(markdown, {
		headers: {
			"content-type": "text/markdown; charset=utf-8",
			"content-disposition": `attachment; filename="${bundle.slug}-obsidian.md"`,
		},
	});
}
