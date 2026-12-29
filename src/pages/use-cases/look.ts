import { quietly, thrownBy } from '../../browser/use-cases/why.ts';
import { isWebAddress } from '../../shared/domain/address.ts';
import { openPage, watch } from '../../browser/use-cases/watch.ts';
import { refusalOf, refused } from '../../browser/domain/answer.ts';
import type { Tab } from '../../browser/ports/browser.ts';
import { known, withTab, type Command } from '../../browser/use-cases/command.ts';
import { fileName } from '../../shared/domain/names.ts';
import { fault } from '../../shared/domain/fault.ts';
import { done, failed, firstLine, isRefusal, refuse, type Outcome, type Refusal } from '../../shared/domain/refusal.ts';
import { asItIs, safe, safeHtml, safeJson, safeText, safeUrl, sitesOnly, type Safe } from '../../shared/domain/secrets.ts';
import { isSignInUrl } from '../../shared/domain/signin.ts';
import type { ResultFolder, Results } from '../../shared/ports/results.ts';
import { makePace, type Pace } from '../../browser/use-cases/pace.ts';
import { click, heldRefusal, holdOf } from './page.ts';
import { scrollThrough } from '../../browser/use-cases/scroll.ts';

export type Look = { html?: boolean; picture?: boolean; files?: boolean; click?: string[]; reads?: string[]; out?: string; wait?: number };

/** A whole long page takes well over a minute where no graphics card draws it. */
const PICTURE_MS = 180_000;

async function takePicture({ clock }: Command, tab: Tab): Promise<Uint8Array | Refusal> {
  let taken: Uint8Array | Refusal | null = null;
  // Whatever keeps a picture from coming is named under missing; the text is kept.
  void tab.picture().then((picture) => { taken = picture; }, (e: unknown) => { taken = refuse('failed', safe`the picture did not come: ${firstLine(e)}`); });
  await clock.wait(() => taken !== null, clock.now() + PICTURE_MS);
  return taken ?? refuse('failed', safe`the picture did not come in ${PICTURE_MS / 60_000} minutes`);
}

const FILE = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|csv|tsv|zip|tar|tgz|gz|7z|json|xml|ya?ml|txt|md|ics|eml|msg|pem|p7s|asc|png|jpe?g|gif|webp|svg|mp[34])$/i;

async function saveFiles(tab: Tab, pace: Pace, folder: ResultFolder, got: string[], missing: Safe[], quiet: boolean): Promise<Refusal | null> {
  const links = new Map((await tab.links()).filter((link) => isWebAddress(link.address) && (link.download || FILE.test(new URL(link.address).pathname))).map((link) => [link.address, link]));
  const taken = new Set(['page.txt', 'page.html', 'page.png', 'files.json', 'result.json']);
  const list = [];
  for (const { text, address } of links.values()) {
    const response = await pace.ask(address, undefined, () => tab.file(address), (got) => (got.came ? got : null));
    if ('no' in response) return response.no;
    if (!response.came) { missing.push(safe`${address}: ${response.why}`); continue; }
    if (isSignInUrl(response.address) && !isSignInUrl(address)) return refuse('signed-out', safe`signed out: ${address} leads to the sign-in page ${response.address}`);
    const refusal = refusalOf(response.status, response.challenge, response.address);
    if (refusal) return refused(refusal, address);
    if (response.status >= 300) { missing.push(safe`${address}: answered ${response.status}`); continue; }
    // A quiet profile numbers them: a name comes from an address.
    const file = fileName(quiet ? new URL(`file-${list.length + 1}${/\.[a-z0-9]{1,5}$/i.exec(new URL(address).pathname)?.[0] ?? ''}`, address).href : address, taken);
    got.push(await folder.write(file, asItIs(response.body)));
    list.push(quiet ? { file } : { text, address: safeUrl(address), file });
  }
  got.push(await folder.write('files.json', safeJson(list)));
  return null;
}

export async function look(command: Command & { results: Results }, name: string, address: string, options: Look): Promise<Outcome> {
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const { click: clicks = [], reads = [] } = options;
  const folder = await command.results.folder(`look ${new URL(address).hostname}`, options.out);
  const got: string[] = [];
  const missing: Safe[] = [];
  const quiet = !!command.quiet;
  const asked = { command: 'look', profile: name, url: quiet ? sitesOnly(address) : safeUrl(address), click: quiet ? clicks.length : clicks, reads: quiet ? reads.length : reads };
  const leave = () => folder.write('result.json', safeJson({ asked, got, missing: quiet ? missing.map(sitesOnly) : missing }));

  let result = await withTab(command, name, 'look', options.wait, async (tab): Promise<Safe | Refusal> => {
    const seen = watch(tab);
    const hold = clicks.length ? await holdOf(tab, reads) : null;
    try {
      let stopped = await openPage(tab, address, seen);
      for (const text of clicks) {
        if (stopped) break;
        hold?.arm();
        const clicked = await click(tab, text);
        stopped = (hold && heldRefusal(hold)) ?? clicked ?? seen.refusal();
      }
      if (stopped) return stopped;
      if (options.picture) await scrollThrough(tab);
      const header = safe`# ${await tab.title()}\n# ${tab.address()}\n\n`;
      const { text, missing: frames, others } = await tab.text();
      missing.push(...frames.map((frame) => safe`the text of the frame ${frame}`));
      if (others) missing.push(safe`the text of a frame of another site`);
      const page = asItIs(`${header}${text}\n`);
      const keep = async (file: string, data: Safe<string> | Safe<Uint8Array>) => got.push(await folder.write(file, data));
      await keep('page.txt', page);
      if (options.html) await keep('page.html', safeHtml(await tab.html()));
      let lost: Refusal | null = null;
      if (options.picture) {
        const picture = await takePicture(command, tab);
        if (isRefusal(picture)) lost = picture;
        else await keep('page.png', asItIs(picture));
      }
      if (options.files) {
        const refusal = await saveFiles(tab, makePace(command.clock, command.say), folder, got, missing, quiet);
        if (refusal) return refusal;
      }
      return seen.refusal() ?? (hold && heldRefusal(hold)) ?? lost ?? asItIs(`${header}${text}`);
    } finally {
      missing.push(...seen.missing);
      seen.stop();
      await hold?.stop();
    }
  }).catch(async (e: unknown) => {
    const why = await thrownBy(command, e);
    missing.unshift(why);
    await leave();
    command.say(safe`written: ${folder.path}`);
    throw fault(why);
  });

  if (isRefusal(result)) {
    result = await quietly(command, result);
    missing.unshift(result.why);
  }
  if (command.barred) { await folder.takeBack(); got.length = 0; }
  await leave();
  const err = [safe`written: ${folder.path}`];
  return isRefusal(result) ? failed(result, [], err) : done([result], err);
}
