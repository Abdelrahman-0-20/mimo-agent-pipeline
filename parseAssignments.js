function parseAssignments(text) {
  const out = {};
  const isBare = (c) => /[A-Za-z0-9_]/.test(c);
  const isSpace = (c) => c === ' ' || c === '\t';
  const lines = String(text).split(/\r\n|\r|\n/);

  for (const line of lines) {
    const n = line.length;
    let i = 0;
    while (i < n && isSpace(line[i])) i++;
    if (i >= n || line[i] === '#') continue; // blank or comment-only line

    let j = i;
    while (j < n && isBare(line[j])) j++;
    if (j === i) continue; // malformed line: no key
    const key = line.slice(i, j);

    while (j < n && isSpace(line[j])) j++;
    if (j >= n || line[j] !== '=') continue; // malformed line: no '='
    j++;
    while (j < n && isSpace(line[j])) j++;
    if (j >= n) continue; // malformed line: no value

    let value;
    if (line[j] === '"') {
      let p = j + 1;
      let s = '';
      let closed = false;
      while (p < n) {
        const c = line[p];
        if (c === '\\' && p + 1 < n) {
          const e = line[p + 1];
          if (e === 'n') s += '\n';
          else if (e === '"') s += '"';
          else if (e === '\\') s += '\\';
          else s += '\\' + e; // preserve unknown escapes verbatim
          p += 2;
        } else if (c === '"') {
          closed = true;
          p++;
          break;
        } else {
          s += c;
          p++;
        }
      }
      if (!closed) continue; // unterminated string: malformed line
      value = s;
      let r = p;
      while (r < n && isSpace(line[r])) r++;
      if (r < n && line[r] !== '#') continue; // trailing garbage after value
    } else {
      let p = j;
      while (p < n && isBare(line[p])) p++;
      if (p === j) continue; // malformed line: empty value
      value = line.slice(j, p);
      let r = p;
      while (r < n && isSpace(line[r])) r++;
      if (r < n && line[r] !== '#') continue; // trailing garbage after value
    }

    Object.defineProperty(out, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return out;
}
