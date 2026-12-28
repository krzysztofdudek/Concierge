import { refuse, type Refusal } from './refusal.ts';
import { safe } from './secrets.ts';

export const isWebAddress = (address: string): boolean => URL.canParse(address) && /^https?:$/.test(new URL(address).protocol);

export const noWebAddress = (address: string): Refusal => refuse('wrong', safe`"${address}" is no web address: an address begins with http:// or https://`);

/** Where a tab stands is none when it has not gone anywhere, or a page did not come. */
export const leadsAway = (address: string): Refusal | null => isWebAddress(address) || /^(about|chrome-error):/i.test(address)
  ? null
  : refuse('wrong', safe`the page leads to "${address}", which is no web address`);
