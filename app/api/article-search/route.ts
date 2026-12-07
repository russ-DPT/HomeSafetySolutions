import { searchArticles } from "../../../lib/article-search.mjs"

// Public, read-only search over the site's own articles. Nothing about the
// search is stored or logged.

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const q = (params.get("q") || "").slice(0, 200)
  const topic = (params.get("topic") || "").slice(0, 80)
  const sort = params.get("sort") === "newest" ? "newest" : "relevance"
  try {
    const result = searchArticles({ q, topic, sort })
    return Response.json(result, {
      headers: { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=86400" },
    })
  } catch (error) {
    console.error("article search failed", error)
    return Response.json({ error: "Search is unavailable right now." }, { status: 500 })
  }
}
