const CACHE_KEY = "dc_valid_words_v2";
let dictionaryPromise;
let dictionaryGeneration = 0;

export function clearWordsmithDictionaryCache() {
  dictionaryGeneration++;
  dictionaryPromise = null;
  localStorage.removeItem(CACHE_KEY);
  localStorage.removeItem("dc_valid_words_v1");
}

function parseDictionary(text) {
  const words = new Set(
    text.split(/\s+/).filter(word => /^[A-Z]{5}$/.test(word))
  );
  if (words.size < 1000) throw new Error("Wordsmith dictionary is incomplete.");
  return words;
}

export function loadWordsmithDictionary() {
  if (!dictionaryPromise) {
    const generation = dictionaryGeneration;
    dictionaryPromise = (async () => {
      try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) return parseDictionary(cached);
      } catch (error) {
        console.warn("Could not read the cached Wordsmith dictionary:", error);
      }

      const response = await fetch("data/wordsmith/valid-guesses.txt?v=20261215-28");
      if (!response.ok) throw new Error(`Wordsmith dictionary request failed (${response.status}).`);
      const text = await response.text();
      const words = parseDictionary(text);
      if (generation === dictionaryGeneration) {
        try {
          localStorage.setItem(CACHE_KEY, text);
          localStorage.removeItem("dc_valid_words_v1");
        } catch (error) {
          console.warn("Could not cache the Wordsmith dictionary:", error);
        }
      }
      return words;
    })().catch(error => {
      if (generation === dictionaryGeneration) dictionaryPromise = null;
      throw error;
    });
  }
  return dictionaryPromise;
}
