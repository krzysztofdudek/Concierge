import type { Tab } from '../ports/browser.ts';

/** Many pages load a picture, or ask for the next part, only once it is scrolled to. Some never end. */
export async function scrollThrough(tab: Tab): Promise<void> {
  for (let step = 0; step < 40; step++) {
    const moved = await tab.scroll();
    await tab.settled();
    if (!moved) break;
  }
  await tab.scrollToTop();
  await tab.settled();
}
