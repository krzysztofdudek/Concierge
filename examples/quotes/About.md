# All quotes of the practice site

**Does:** saves every quote with its author and tags to `quotes.json`.

**Page:** https://quotes.toscrape.com/scroll, a public site made for practising this.

**Needs:** nothing, no sign-in. `--pages <n>` stops after n pages.

**Learned:** the page loads `/api/quotes?page=N` (JSON, `quotes` and `has_next`) as it is scrolled. No special headers are needed. Concierge leaves half a second between two pages.
