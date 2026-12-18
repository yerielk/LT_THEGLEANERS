/**
 * Classifies books into Lecta's book genres with Claude. Kakao book search has no category, so the title, creator and
 * synopsis are all we have. The answer comes through one strict tool and is then checked: only the genre names in
 * genresFor("BOOK") get through, at most 3 per book.
 */
import Anthropic from "@anthropic-ai/sdk";
import { genresFor } from "../genres";

export const BOOK_GENRE_MODEL = "claude-sonnet-5-5";
export const BATCH_SIZE = 50;
const MAX_GENRES = 3;
const TOOL = "set_book_genres";

export interface BookToClassify { id: string; title: string; creator: string; synopsis: string | null }

/** The part of the SDK client this file uses, so tests can pass a fake. */
export interface GenreClient { messages: { create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> } }

export interface ClassifyOptions { client?: GenreClient; model?: string }

export const bookGenreAvailable = (env: Record<string, string | undefined> = process.env) => Boolean(env.ANTHROPIC_API_KEY);

const SYSTEM = `You shelve books the way a Korean bookstore does. For each book, give 1 to 3 genres, using only the names allowed by the tool.
- A novel is 소설. Add 미스터리, SF, 판타지 or 로맨스 for genre fiction, 고전 for a classic, 어린이 / 청소년 for a book for young readers.
- Non-fiction is 비문학 plus its field (인문, 사회, 과학, 예술, 경제경영, 자기계발, 에세이 ...).
- 역사 is for history books; a historical novel is 소설.
- Judge from the title, creator and synopsis. If you are unsure, give fewer genres, or leave the book out.
Call ${TOOL} once with every book you can place.`;

export async function classifyBooks(books: BookToClassify[], opts: ClassifyOptions = {}): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const client = opts.client ?? (new Anthropic() as unknown as GenreClient);
  // pinned, not ANTHROPIC_MODEL: that one picks the agent's model, and shelving books does not need it
  const model = opts.model ?? BOOK_GENRE_MODEL;
  const names = genresFor("BOOK").map((g) => g.ko);
  const allowed = new Set(names);

  const tool = {
    name: TOOL,
    description: "Record the genres of the books.",
    strict: true,
    input_schema: {
      type: "object" as const,
      properties: {
        books: {
          type: "array",
          items: {
            type: "object",
            properties: { id: { type: "string" }, genres: { type: "array", items: { type: "string", enum: names } } },
            required: ["id", "genres"],
            additionalProperties: false,
          },
        },
      },
      required: ["books"],
      additionalProperties: false,
    },
  };

  for (let i = 0; i < books.length; i += BATCH_SIZE) {
    const batch = books.slice(i, i + BATCH_SIZE);
    const ids = new Set(batch.map((b) => b.id));
    // claude-sonnet-5-5 rejects a forced tool_choice (400), so the tool is strict and the prompt names it
    const message = await client.messages.create({
      model,
      max_tokens: 8000,
      system: SYSTEM,
      tools: [tool],
      tool_choice: { type: "auto" },
      messages: [{ role: "user", content: JSON.stringify(batch.map((b) => ({ id: b.id, title: b.title, creator: b.creator, synopsis: (b.synopsis ?? "").slice(0, 600) }))) }],
    });
    const call = message.content.find((c): c is Anthropic.ToolUseBlock => c.type === "tool_use" && c.name === TOOL);
    if (!call) throw new Error(`no ${TOOL} call in the answer (stop_reason ${message.stop_reason})`);
    const answered = (call.input as { books?: unknown }).books;
    if (!Array.isArray(answered)) throw new Error(`${TOOL} input has no books array`);
    for (const entry of answered as { id?: unknown; genres?: unknown }[]) {
      if (typeof entry?.id !== "string" || !ids.has(entry.id) || !Array.isArray(entry.genres)) continue;
      const genres = [...new Set(entry.genres.filter((g): g is string => typeof g === "string" && allowed.has(g)))].slice(0, MAX_GENRES);
      if (genres.length) out.set(entry.id, genres);
    }
  }
  return out;
}
