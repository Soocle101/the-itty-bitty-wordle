const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

let requests = 0;
let finishOldRequest;
const words = Array.from({ length: 1200 }, (_, i) =>
  String.fromCharCode(65 + Math.floor(i / 676), 65 + Math.floor(i / 26) % 26, 65 + i % 26) + "AA"
).join("\n");
const storage = new Map([["dc_valid_words_v1", words]]);
const context = vm.createContext({
  localStorage: {
    getItem: key => storage.get(key) || null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key)
  },
  fetch: async url => {
    assert.match(url, /valid-guesses\.txt\?v=/);
    requests++;
    if (requests === 3) return new Promise(resolve => { finishOldRequest = resolve; });
    return requests === 1 ? { ok: false, status: 503 } : { ok: true, text: async () => words };
  },
  console
});

(async () => {
  const module = new vm.SourceTextModule(fs.readFileSync("js/wordsmith-dictionary.js", "utf8"), { context });
  await module.link(() => {});
  await module.evaluate();
  const load = module.namespace.loadWordsmithDictionary;
  await assert.rejects(load(), /503/);
  const [first, second] = await Promise.all([load(), load()]);
  assert.equal(first.size, 1200);
  assert.equal(first, second);
  assert.equal(requests, 2);
  assert.equal(storage.has("dc_valid_words_v1"), false);
  assert.equal(storage.get("dc_valid_words_v2"), words);

  module.namespace.clearWordsmithDictionaryCache();
  const oldRequest = load();
  module.namespace.clearWordsmithDictionaryCache();
  const fresh = await load();
  finishOldRequest({ ok: true, text: async () => words });
  await oldRequest;
  assert.equal(await load(), fresh);
  assert.equal(requests, 4);
  assert.equal(storage.get("dc_valid_words_v2"), words);
})().catch(error => { console.error(error); process.exitCode = 1; });
