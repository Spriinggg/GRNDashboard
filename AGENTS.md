<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Notes for the next session (17 Dec 2026)

### Channel mix (Sales by channel)
- Done: one Dates picker; bars by month, day or hour (click a bar to go down, Back to go up); hours from the order times of Grab, Shopee, the App and foodpanda (real data); the chart does not follow the page dates.
- Still to do: a label on the chart that Grab starts in Jun and Shopee in Oct. foodpanda hours exist only for the days of an Order History export that was uploaded; the November Orders Report on the foodpanda sales card would fill all of November.
- Open: the POS figure also holds some platform orders (lines with an FP, GF, SF or AP code inside the POS reports; August App lines are RM 132k of RM 5.16M). Whether the walk-in figure double counts delivery is not checked order by order.

### Grab compensation
- Grab compensation rule: Adjustment "Compensation - Orders" rows (about RM 11k to 14k a month, about 1% of Grab) are held out of the totals until Finance approves a rule.
