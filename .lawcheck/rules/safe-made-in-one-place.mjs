import { child, textIn, walk } from './lib/tree.mjs';

const MAKER = 'src/shared/domain/secrets.ts';
const CASTS = ['as_expression', 'type_assertion', 'satisfies_expression', 'type_predicate', 'asserts'];
const SAFE = /\bSafe\b/;

export async function check({ files: [file] }) {
  if (file.path === MAKER) return [];
  const { root } = await file.tree();
  const text = textIn(file);
  const out = [];
  for (const { node } of walk(root)) {
    // The first named part of a cast is the value, the rest is the type; `<T>x` has them the other way round.
    if (CASTS.includes(node.type)) {
      const parts = node.children.filter((one) => one.named);
      const types = node.type === 'type_assertion' ? parts.slice(0, -1) : node.type === 'type_predicate' || node.type === 'asserts' ? parts : parts.slice(1);
      if (types.some((one) => SAFE.test(text(one)))) out.push({ line: node.line, message: 'makes a Safe by a cast; only secrets.ts makes one, so call it' });
    }
    if (node.type === 'import_specifier' && text(child(node, 'name')) === 'Safe' && child(node, 'alias')) out.push({ line: node.line, message: 'imports Safe under another name, which hides a cast to it' });
  }
  return out;
}
