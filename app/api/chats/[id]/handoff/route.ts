import { formatPortableHandoff } from "@/src/core";
import { getChat, stores } from "@/src/server";

/**
 * GET /api/chats/:id/handoff
 * Returns a copyable SenPai-style Portable Handoff block for the session.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
	const { id } = await ctx.params;
	const record = getChat(id);
	if (!record) return Response.json({ error: "Unknown chat" }, { status: 404 });

	const propositions = stores.graphStore
		.readNodes()
		.filter((n) => n.provenance?.some((p) => p.chatId === id));
	const text = formatPortableHandoff(record, { propositions });
	return Response.json({ text });
}
