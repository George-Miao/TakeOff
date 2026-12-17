import { DOMParser, onErrorStopParsing, type Element } from '@xmldom/xmldom';
import { FeedError, field } from './feeds';

export function xml(text: string, name: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new FeedError('Unexpected XML declarations');
  const root = new DOMParser({ onError: onErrorStopParsing }).parseFromString(
    text,
    'application/xml',
  ).documentElement;
  if (root?.tagName !== name) throw new FeedError('Unexpected XML response');
  return root;
}

export function tag(row: Element, name: string) {
  return field(row.getElementsByTagName(name).item(0)?.textContent);
}
