const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

let requests = 0;
const words = Array.from({ length: 1200 }, (_, i) =>
  String.fromCharCode(65 + Math.floor(i / 676), 65 + Math.floor(i / 26) % 26, 65 + i % 26) + "AA"
).join("\n");
const context = vm.createContext({
  localStorage: { getItem: () => null, setItem() {} },
  fetch: async () => {
    requests++;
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
})().catch(error => { console.error(error); process.exitCode = 1; });
