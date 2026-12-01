import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = path.resolve(__dirname, "..")
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8")

function walkSourceFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next") continue
    const full = path.join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      results.push(...walkSourceFiles(full))
    } else if (/\.(ts|tsx|css)$/.test(entry)) {
      results.push(full)
    }
  }
  return results
}

describe("PXLB Community polish & overhaul invariants", () => {
  it("removes all legacy purple #6355d8 and rounded-3xl tokens from app and components", () => {
    const files = [
      ...walkSourceFiles(path.join(ROOT, "app")),
      ...walkSourceFiles(path.join(ROOT, "components")),
    ]
    for (const file of files) {
      const content = readFileSync(file, "utf8")
      const rel = path.relative(ROOT, file)
      expect(content, `${rel} still contains #6355d8`).not.toMatch(/#6355d8/i)
      expect(content, `${rel} still contains rounded-3xl`).not.toMatch(/\brounded-3xl\b/)
    }
  })

  it("implements real ?page= pagination and archive link on dashboard", () => {
    const dashboard = read("app/[lang]/(member)/dashboard/page.tsx")
    expect(dashboard).toMatch(/WORKS_PAGE_SIZE/)
    expect(dashboard).toMatch(/searchParams:\s*Promise<\{\s*tab\?:\s*string;\s*page\?:\s*string\s*\}>/)
    expect(dashboard).toMatch(/dashboardPageHref/)
    expect(dashboard).toMatch(/worksArchiveLink/)
    expect(dashboard).not.toMatch(/aria-label="Previous page"/)
  })

  it("includes follow events and lightweight head counts in activity system", () => {
    const activityLib = read("features/community/activity.ts")
    const activityPage = read("app/[lang]/(member)/activity/page.tsx")
    expect(activityLib).toMatch(/"follow"/)
    expect(activityLib).toMatch(/follows_follower_id_fkey/)
    expect(activityLib).toMatch(/head:\s*true/)
    expect(activityPage).toMatch(/UserPlus/)
    expect(activityPage).toMatch(/SocialEmptyState/)
  })

  it("allows owners to preview and restore archived works via creation detail", () => {
    const queries = read("features/creations/queries.ts")
    const detail = read("app/[lang]/(public)/creation/[id]/page.tsx")
    expect(queries).toMatch(/export const getOwnerArchivedCreation/)
    expect(detail).toMatch(/getOwnerArchivedCreation/)
    expect(detail).toMatch(/archiveBannerTitle/)
    expect(detail).toMatch(/ArchiveCreationButton/)
  })

  it("surfaces Studio handoff on landing, mobile guest navigation, and onboarding completion", () => {
    const landing = read("app/[lang]/(public)/page.tsx")
    const header = read("components/layout/SiteHeader.tsx")
    const welcome = read("components/profiles/WelcomeForm.tsx")
    expect(landing).toMatch(/data-testid="landing-studio-link"/)
    expect(landing).toMatch(/\/api\/studio\/handoff/)
    expect(header).toMatch(/MobileMenuSheet/)
    expect(welcome).toMatch(/isStudioHandoff/)
    expect(welcome).toMatch(/welcomeContinueStudio/)
  })

  it("uses lucide-react LogOut instead of raw inline sign-out svg in SocialNav", () => {
    const socialNav = read("components/layout/SocialNav.tsx")
    expect(socialNav).toMatch(/LogOut/)
    expect(socialNav).not.toMatch(/viewBox="0 0 24 24"/)
  })
})
