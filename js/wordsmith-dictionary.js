const CACHE_KEY = "dc_valid_words_v1";
let dictionaryPromise;

function parseDictionary(text) {
  const words = new Set(
    text.split(/\s+/).filter(word => /^[A-Z]{5}$/.test(word))
  );
  if (words.size < 1000) throw new Error("Wordsmith dictionary is incomplete.");
  return words;
}

export function loadWordsmithDictionary() {
  if (!dictionaryPromise) {
    dictionaryPromise = (async () => {
      try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) return parseDictionary(cached);
      } catch (error) {
        console.warn("Could not read the cached Wordsmith dictionary:", error);
      }

      const response = await fetch("data/wordsmith/valid-guesses.txt");
      if (!response.ok) throw new Error(`Wordsmith dictionary request failed (${response.status}).`);
      const text = await response.text();
      const words = parseDictionary(text);
      try {
        localStorage.setItem(CACHE_KEY, text);
      } catch (error) {
        console.warn("Could not cache the Wordsmith dictionary:", error);
      }
      return words;
    })().catch(error => {
      dictionaryPromise = null;
      throw error;
    });
  }
  return dictionaryPromise;
}
