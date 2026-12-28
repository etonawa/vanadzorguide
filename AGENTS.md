# Vanadzor Guide

These instructions apply throughout this repository. Write guide content in Russian and follow the surrounding page's style. Preserve the user's edits, including changes made while you work.

## Workflow

- Edit the source of truth in `src/content/docs/`. The Notion import was a one-time migration. Do not rerun it as part of routine edits. Consult the original Notion pages when requested.
- Follow the current phase in the Notion plan. During migration, restore and review existing content while respecting intentional exclusions. Keep new research and feature work separate unless requested.
- Keep private planning and sync documentation, beta material, and bridge metadata out of the guide. Keep raw exports, research datasets, and temporary files in ignored directories such as `exports/`, `raw/`, and `tmp/`. Never put them in `public/`.
- Prefer official sources when verifying factual listings. Distinguish reported experiences from verified facts. Keep editorial corrections outside verbatim reviews.
- Use `npm run dev` for local preview. Run `npm run check:guide` after structural changes to verify the build, internal links, anchors, and search index. Check external destinations separately when relevant.
- Add new project-wide conventions here when agreed. Keep one-off editing decisions and changing project status in the project plan.

## Formatting and navigation

- Use short, lowercase English names for page files and folders. Prefer one word per URL segment, with recognizable abbreviations like `/ssn/` or compact compounds like `/adterms/` when useful. Use nesting for context, as in `/leisure/dining/`. Avoid hyphens, underscores, camelCase and unnecessary suffixes. This convention applies to page paths only. Keep generated heading anchors such as `#boo-mountain-bike-park` unchanged.

- Prefer Markdown, including `**жирный текст**`. Avoid unnecessary HTML, empty spans, and numbered contact IDs. Use heading anchors where possible. Check incoming links before renaming or removing an anchor.
- Use bold addresses as map link labels, for example `[**ул. Мясникяна, 19**](https://yandex.com/maps/org/94429436567)`. Keep the correct map destination. Never guess a missing address.
- In contact lists, separate multiple links or numbers with ` · `. Use non-breaking spaces (U+00A0) within displayed phone numbers. Keep dialing targets free of spaces. Examples include `[+374 93 577999](tel:+37493577999)` for mobile and `[+374 322 23658](tel:+37432223658)` for Vanadzor landlines.
- Remove tracking parameters while preserving functional URL parameters. Omit email addresses and YouTube links from business listings.
- Use normal Markdown links. The build opens external websites in new tabs and keeps internal navigation in the same tab. It also shortens displayed URLs. Preserve the full destination.
- Sidebar navigation is automatic. Only top-level pages appear in the sidebar. Nested pages highlight their top-level section and stay in the Previous and Next sequence. Use `sidebar.order` for reading order and reserve `sidebar.hidden: true` for pages that should also be excluded from that sequence. Search visibility is independent.

## Reviews

- Keep reviews **word for word**. Never rewrite, summarize, translate, or correct them. Preserve spelling, grammar, punctuation, capitalization, emojis, ratings, prices, and the author's qualifications or reservations.
- You may remove redundant whitespace and line breaks. Keep meaningful paragraphs and list items separate.
- You may split a review covering several establishments into verbatim excerpts. Keep each excerpt with the correct establishment and retain enough context to preserve its meaning. Keep conflicting reviews separate.
- Check the actual linked message, including whether it quotes another message. If you cannot retrieve the original, keep the existing text or link and flag the gap. Never invent a quotation or date.
- Use one `:::tip` callout per review or excerpt. The guide supplies the «Отзыв» label and collapse control. Keep the source and original publication date in a separate final paragraph so they remain visible when collapsed. Use the same attribution for each excerpt.

```md
:::tip
Текст отзыва без изменений.

[Отзыв в Telegram](URL) · <time datetime="YYYY-MM-DD">дата публикации</time>
:::
```
