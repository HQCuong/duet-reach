const TOKEN = /"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g;

export interface Item {
  // For a member of an object, from its key; for an item of a list, the same as its value.
  start: number;
  end: number;
  key?: string;
  value: Node;
}

export interface Node {
  start: number;
  end: number;
  items: Item[];
}

interface Token {
  text: string;
  start: number;
}

// Where each value sits in the text. Only for text that JSON.parse accepted.
export function jsonSpans(text: string): Node {
  const tokens: Token[] = [...text.matchAll(TOKEN)].map((m) => ({ text: m[0], start: m.index }));
  let at = 0;
  const next = (): Token => tokens[at++] ?? { text: '', start: text.length };

  function value(): Node {
    const { text: open, start } = next();
    const items: Item[] = [];
    if (open !== '{' && open !== '[') return { start, end: start + open.length, items };
    const close = open === '{' ? '}' : ']';
    while (at < tokens.length && tokens[at]?.text !== close) {
      if (tokens[at]?.text === ',') at += 1;
      items.push(item(open === '{'));
    }
    return { start, end: next().start + 1, items };
  }

  function item(named: boolean): Item {
    if (!named) {
      const node = value();
      return { start: node.start, end: node.end, value: node };
    }
    const key = next();
    at += 1;
    const node = value();
    return { start: key.start, end: node.end, key: JSON.parse(key.text) as string, value: node };
  }

  return value();
}
