export default async ({ page, call, step, save, log, args }) => {
  await page.goto('https://quotes.toscrape.com/scroll', { waitUntil: 'domcontentloaded' });
  const quotes = [];
  const limit = Number(args.pages ?? 50);
  let more = true;
  let number = 1;
  for (; more && number <= limit; number++) {
    await step();
    const data = (await call(`/api/quotes?page=${number}`)).json();
    quotes.push(...data.quotes.map((q) => ({ author: q.author.name, text: q.text, tags: q.tags })));
    more = data.has_next;
    log(`page ${data.page}: ${data.quotes.length} quotes`);
  }
  save('quotes.json', quotes);
  return { quotes: quotes.length, missing: more ? [`pages from ${number} on`] : [] };
};
