// Serves the static Home Safety Solutions site (in /public) through Next.js.
// Clean URLs (/about -> /public/about.html) are handled by the rewrites below,
// mirroring the original vercel.json "cleanUrls" behavior. Security and
// caching headers replace the original vercel.json "headers" block.

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The narration route reads page text straight from the static HTML files.
  // Article search reads the Markdown sources in content/articles.
  outputFileTracingIncludes: {
    "/api/narrate": ["./public/*.html"],
    "/api/article-search": ["./content/articles/**"],
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/data/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ]
  },
  async redirects() {
    return [
      { source: "/pricing", destination: "/services", permanent: true },
      { source: "/pricing.html", destination: "/services", permanent: true },
      { source: "/caregivers", destination: "/for-family", permanent: true },
      { source: "/caregivers.html", destination: "/for-family", permanent: true },
      { source: "/resources-pace", destination: "/resources/pace", permanent: true },
      { source: "/resources-pace.html", destination: "/resources/pace", permanent: true },
      { source: "/discharge-library", destination: "/d/c", permanent: true },
      { source: "/discharge-library.html", destination: "/d/c", permanent: true },
      { source: "/resources/discharge", destination: "/d/c", permanent: true },
      { source: "/resources-discharge", destination: "/d/c", permanent: true },
      { source: "/resources-discharge.html", destination: "/d/c", permanent: true },
      { source: "/dc", destination: "/d/c", permanent: true },
      { source: "/d-c", destination: "/d/c", permanent: true },
      { source: "/d-c.html", destination: "/d/c", permanent: true },
    ]
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", destination: "/index.html" },
        // /before-you-book?service=<key> serves the static page generated for that
        // service by scripts/sync-booking-links.mjs. Unknown or missing keys fall
        // through to the generic /before-you-book page.
        {
          source: "/before-you-book",
          has: [{ type: "query", key: "service", value: "(?<svc>home-safety-visit|ready-for-discharge|right-home)" }],
          destination: "/before-you-book-:svc.html",
        },
      ],
      // Runs only for paths not matched by a public file or a route handler,
      // so real assets (/assets/..., /data/..., /api/...) are untouched.
      // Single-segment: every page HTML file lives at the top level of /public.
      afterFiles: [
        { source: "/resources/pace", destination: "/resources-pace.html" },
        { source: "/d/c", destination: "/d-c.html" },
        { source: "/:path", destination: "/:path.html" },
      ],
    }
  },
}

export default nextConfig
