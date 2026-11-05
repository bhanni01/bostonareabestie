# SEO: getting bostonareabestie.com into Google

## Why Google shows nothing yet

The site was fine for crawlers before this work: every page is server-rendered, robots.txt lets
Google in, and there was already a sitemap. Google simply hasn't been told the site exists, and a
new domain with no links pointing at it can sit unnoticed for weeks. Search Console fixes the first
part. Links (below) fix the second.

## What changed (branch `feat/seo`)

- **Sitemap** (`src/app/sitemap.ts`): all 9 public pages, including both careers roles, `/faq` and
  `/about`, each with a last-updated date. Private pages stay out.
- **robots.txt** (`src/app/robots.ts`): unchanged. It allows everything except `/api/`, `/admin`
  and the signup flow (`/signup`, `/welcome`, `/verify`, `/all-set`, `/share-ok`). Those pages also
  keep `noindex`: they hold one person's signup step or a single-use link, so they must never show
  up in search. Every page meant to rank is indexable.
- **Search Console tag**: set `GOOGLE_SITE_VERIFICATION` in Vercel and the site adds Google's
  verification `<meta>` tag on the next deploy (only needed if you verify by HTML tag, see below).
- **Per-page tags** (`src/lib/seo.ts`): each page has its own title, a description under 155
  characters, a canonical link, Open Graph and X card tags with the share image. Missing pages
  answer a real 404 with `noindex`.
- **Structured data**: the home page tells Google who runs the site (Organization, with AlmaData
  LLC and its address) and what it is (WebSite). Every other page shows a breadcrumb trail
  (home › careers › growth) with matching BreadcrumbList data.
- **New pages**, linked in the footer next to "terms and conditions":
  - `/faq`: 10 short answers, each taken from what the site, emails or legal pages already say,
    with FAQPage data built from the same text.
  - `/about`: what it is, how matching works, what a match sees, who runs it, how to reach us.
- **Images**: the one website photo already loads as WebP with alt text. Email images keep their
  JPG/PNG files at the same paths so sent emails don't break.
- **Speed**: measured on a throttled phone (4x slower CPU, fast 4G). Live: the main content shows
  in 0.6 to 0.9 seconds on every page, with no layout shift. Google's "good" line is 2.5 seconds.
- **The landing page looks exactly the same**: screenshots before and after match pixel for pixel
  at phone and desktop size.

Check it yourself any time: `npm run build && PORT=3100 npm run start`, then
`node .qa/seo/audit.mjs` (every page's tags, links and structured data) and
`node .qa/seo/vitals.mjs` (speed and layout shift).

## Your steps, in order

### 1. Deploy

Merge `feat/seo` into `main` and push. Vercel deploys it. Then check
https://bostonareabestie.com/sitemap.xml lists 9 pages and https://bostonareabestie.com/faq opens.

### 2. Google Search Console (about 15 minutes)

1. Go to https://search.google.com/search-console and sign in with the Google account you want to
   own the site.
2. Click **Add property** and pick **Domain** (the left box). Type `bostonareabestie.com`. A Domain
   property covers http, https and www in one go.
3. Google shows a TXT record like `google-site-verification=abc123...`. Copy it.
4. In Namecheap: **Domain List** → **Manage** next to bostonareabestie.com → **Advanced DNS** →
   **Add new record** → type **TXT Record**, host `@`, value the text you copied, TTL Automatic.
   Save. Don't touch the existing records (Vercel, Resend and email forwarding need them).
5. Back in Search Console, click **Verify**. If it fails, wait 10 minutes and try again; DNS can be
   slow.
   - Can't use DNS? Pick **URL prefix** instead, choose **HTML tag**, copy only the `content`
     value, put it in Vercel → Settings → Environment Variables as `GOOGLE_SITE_VERIFICATION`
     (Production), redeploy, then click Verify.
6. Left menu → **Sitemaps** → enter `sitemap.xml` → **Submit**. Status should say "Success" within
   a day.
7. Top search bar (**URL inspection**) → paste each URL below → **Request indexing**:
   - https://bostonareabestie.com/
   - https://bostonareabestie.com/faq
   - https://bostonareabestie.com/about
   - https://bostonareabestie.com/careers

Expect the home page in results within a few days to two weeks. Search "boston area bestie" to
check. Ranking for broader phrases like "make friends in boston" takes links and time.

### 3. Bing (5 minutes)

https://www.bing.com/webmasters → sign in → **Import from Google Search Console**. This also feeds
DuckDuckGo and Yahoo.

### 4. Google Business Profile: skip for now

It's meant for businesses with a storefront or a service area customers visit. An online-only
service run from an Arizona mailing address doesn't fit, and a profile with a made-up Boston
address breaks Google's rules.

### 5. Nothing to do about redirects

`http://bostonareabestie.com` and `https://www.bostonareabestie.com` go to the main address in one
step. `http://www.` takes two (first to https, then to the bare domain). That's how Vercel upgrades
to https and it can't be changed in code. Google handles it fine.

## Links: an honest plan

Google ranks pages higher when other trusted sites link to them. Nobody can get a Forbes link on
request: Forbes links come from Forbes writers covering you, and contributors who sell links there
get the pages, and sometimes the buyer's site, penalized. Paid links, link swaps and fake guest
posts break Google's spam rules. What works for a new local site, roughly in order of effort:

1. **Your own profiles**: put bostonareabestie.com in your LinkedIn, X, Instagram and TikTok bios
   and on the AlmaData LLC site if there is one.
2. **Boston subreddits**: r/boston and r/bostonsocialclub. Read each sub's self-promotion rule
   first; a plain "i built this, here's how it works, ask me anything" post does best.
3. **Universities**: student life offices, international student offices and grad student groups
   at BU, Northeastern, MIT, Harvard, Wentworth, Emerson, Suffolk and Tufts. Many keep "new to
   Boston" resource pages.
4. **Product Hunt** and **Indie Hackers**: launch posts link back and get indexed fast.
5. **Local press**: Boston.com, the Boston Globe, BostInno / Boston Business Journal, Axios
   Boston, WBUR, Boston Patch, and neighborhood newsletters. Local outlets cover local products;
   national ones (Forbes included) follow once the local story exists.
6. **Newcomer and expat groups**: relocation guides, "moving to Boston" blogs, apartment and
   roommate sites. Ask to be added to their resource lists.

### Pitch email you can send

Subject: a free way to make friends in boston

> Hi [name], I run Boston Area Bestie, a free service that emails adults in Boston an intro to
> someone new every Thursday, matched on neighborhood, interests and when they're free. 23 people
> signed up in our first week, and the first matches went out on November 5. Members only meet
> people who'd pick them too, and phone numbers are never shared.
> I'd be happy to talk about why making friends in Boston is so hard and what we're seeing in the
> first matches. The site is bostonareabestie.com, and I'm at hello@bostonareabestie.com.

Fill in the name, and update the signup number before you send it. Only send numbers that are true
on the day you send.
