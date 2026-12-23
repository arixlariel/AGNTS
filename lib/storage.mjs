import fs from 'node:fs';

const jsonCache = new Map();

export function readJsonCached(file, fallback = {}) {
  try {
    const st = fs.statSync(file);
    const sig = `${st.mtimeMs}:${st.size}`;
    const hit = jsonCache.get(file);
    if (hit && hit.sig === sig) return hit.data;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    jsonCache.set(file, { sig, data });
    return data;
  } catch {
    jsonCache.delete(file);
    return typeof fallback === 'function' ? fallback() : fallback;
  }
}

export function writeJsonAtomic(file, data, pretty = false) {
  const text = pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  } catch {
    try { fs.unlinkSync(tmp); } catch {}
    fs.writeFileSync(file, text);
  }
  try {
    const st = fs.statSync(file);
    jsonCache.set(file, { sig: `${st.mtimeMs}:${st.size}`, data });
  } catch {
    jsonCache.delete(file);
  }
}

export function readJsonBody(req, maxBytes = 64_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let done = false;
    const chunks = [];
    const fail = (err) => {
      if (done) return;
      done = true;
      reject(err);
    };
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > maxBytes) {
        req.destroy();
        fail(Object.assign(new Error('payload demasiado grande'), { status: 413 }));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      try {
        const text = chunks.length ? Buffer.concat(chunks).toString('utf8') : '{}';
        resolve(JSON.parse(text || '{}'));
      } catch {
        reject(Object.assign(new Error('JSON no válido'), { status: 400 }));
      }
    });
    req.on('error', fail);
  });
}
