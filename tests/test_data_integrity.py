import json
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def load_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


class PuzzlePoolTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.wordsmith = load_json(ROOT / "data/pools/wordsmith_pool.json")
        cls.atlas = load_json(ROOT / "data/pools/atlas_pool.json")
        cls.links = load_json(ROOT / "data/pools/links_pool.json")
        cls.crosswords = load_json(ROOT / "data/pools/crossword_bank.json")
        cls.valid_guesses = (ROOT / "data/wordsmith/valid-guesses.txt").read_text(
            encoding="utf-8"
        ).splitlines()

    def test_each_answer_pool_has_at_least_a_year_of_entries(self):
        self.assertGreaterEqual(len(self.wordsmith), 365)
        self.assertGreaterEqual(len(self.atlas), 365)
        self.assertGreaterEqual(len(self.links), 100)
        self.assertGreaterEqual(len({word for category in self.links for word in category["words"]}), 365)
        for word_length in ("3", "4", "5"):
            self.assertGreaterEqual(len(self.crosswords[word_length]), 365)

    def test_wordsmith_guess_dictionary_is_broader_than_answer_pool(self):
        answer_words = {entry["word"] for entry in self.wordsmith}
        self.assertGreaterEqual(len(self.valid_guesses), 10_000)
        self.assertEqual(len(self.valid_guesses), len(set(self.valid_guesses)))
        self.assertTrue(all(len(word) == 5 and word.isalpha() and word.isupper() for word in self.valid_guesses))
        self.assertIn("QUEUE", self.valid_guesses)
        self.assertNotIn("QUEUE", answer_words)
        self.assertTrue(answer_words.issubset(self.valid_guesses))

    def test_pool_entries_are_unique_and_well_formed(self):
        words = [entry["word"].upper() for entry in self.wordsmith]
        self.assertEqual(len(words), len(set(words)))
        self.assertTrue(all(len(word) == 5 and word.isalpha() for word in words))

        codes = [entry["code"] for entry in self.atlas]
        self.assertEqual(len(codes), len(set(codes)))
        self.assertTrue(all(entry.get("hint", "").strip() for entry in self.atlas))
        for country in self.atlas:
            lat, lon = country["lat"], country["lon"]
            hemisphere = f"{'Northern' if lat >= 0 else 'Southern'} / {'Eastern' if lon >= 0 else 'Western'} hemisphere"
            self.assertIn(hemisphere, country["hint"])

        titles = [category["title"].upper() for category in self.links]
        self.assertEqual(len(titles), len(set(titles)))
        for category in self.links:
            self.assertEqual(len(category["words"]), 4)
            self.assertEqual(len(set(category["words"])), 4)
            self.assertTrue(all(word.isalpha() for word in category["words"]))
            self.assertTrue(category.get("hint", "").strip())

        for word_length in ("3", "4", "5"):
            entries = self.crosswords[word_length]
            answers = [entry[0].upper() for entry in entries]
            self.assertEqual(len(answers), len(set(answers)))
            self.assertTrue(all(len(answer) == int(word_length) and answer.isalpha() for answer in answers))
            self.assertTrue(all(str(entry[1]).strip() for entry in entries))

    def test_atlas_map_covers_the_world_country_pool(self):
        map_data = load_json(ROOT / "data/atlas/country-boundaries.json")
        map_codes = [country["code"] for country in map_data["countries"]]
        pool_codes = {country["code"] for country in self.atlas}
        self.assertGreaterEqual(len(map_codes), 230)
        self.assertEqual(len(map_codes), len(set(map_codes)))
        self.assertTrue(set(map_codes).issubset(pool_codes))
        self.assertEqual(map_data["projection"], "Natural Earth 1")
        self.assertTrue(all(country["path"].startswith("M") for country in map_data["countries"]))

    def test_hidden_colors_category_matches_every_word(self):
        category = next(category for category in self.links if category["title"] == "HIDDEN COLORS")
        color_words = ("RED", "BLUE", "BLACK", "PINK")
        self.assertTrue(all(word.startswith(color) for word, color in zip(category["words"], color_words)))
        self.assertEqual(category["hint"], "Each word begins with a color name.")

    def test_links_categories_have_unique_and_accurate_word_patterns(self):
        signatures = [tuple(sorted(category["words"])) for category in self.links]
        self.assertEqual(len(signatures), len(set(signatures)))
        gems = next(category for category in self.links if category["title"] == "GEMS AT THE START")
        self.assertTrue(all(
            word.startswith(prefix)
            for word, prefix in zip(gems["words"], ("OPAL", "GEM", "JADE", "PEARL"))
        ))
        rab_words = next(category for category in self.links if category["title"] == "WORDS ENDING IN -RAB")
        self.assertTrue(all(word.endswith("RAB") for word in rab_words["words"]))


class EditionIntegrityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.valid_guesses = (ROOT / "data/wordsmith/valid-guesses.txt").read_text(
            encoding="utf-8"
        ).splitlines()
        cls.wordsmith = load_json(ROOT / "data/pools/wordsmith_pool.json")
        cls.atlas = load_json(ROOT / "data/pools/atlas_pool.json")
        cls.links = load_json(ROOT / "data/pools/links_pool.json")

    def test_daily_and_archived_editions_are_internally_consistent(self):
        paths = [ROOT / "data/daily.json", *sorted((ROOT / "data/archive").glob("*.json"))]
        for path in paths:
            with self.subTest(edition=path.name):
                edition = load_json(path)
                wordsmith = edition["wordsmith"]
                self.assertEqual(len(wordsmith["answer"]), 5)
                self.assertIn(wordsmith["answer"], wordsmith["validWords"])
                self.assertIn(wordsmith["answer"], self.valid_guesses)
                self.assertTrue(set(wordsmith["validWords"]).issubset(self.valid_guesses))
                expected_wordsmith_hint = next(
                    entry["hint"] for entry in self.wordsmith if entry["word"] == wordsmith["answer"]
                )
                self.assertEqual(wordsmith.get("hint"), expected_wordsmith_hint)

                categories = edition["links"]["categories"]
                self.assertEqual(len(categories), 4)
                self.assertEqual(len({word for category in categories for word in category["words"]}), 16)
                links_hints = {category["title"]: category["hint"] for category in self.links}
                self.assertTrue(all(category.get("hint") == links_hints.get(category["title"]) for category in categories))
                curated_links = {category["title"]: category for category in self.links}
                self.assertTrue(all(
                    category["words"] == curated_links[category["title"]]["words"]
                    for category in categories
                ))

                countries = edition["atlas"]["countries"]
                country_codes = {country["code"] for country in countries}
                self.assertIn(edition["atlas"]["target"]["code"], country_codes)
                self.assertEqual(country_codes, {country["code"] for country in self.atlas})
                expected_atlas_hint = next(
                    entry["hint"] for entry in self.atlas if entry["code"] == edition["atlas"]["target"]["code"]
                )
                self.assertEqual(edition["atlas"]["target"].get("hint"), expected_atlas_hint)

                for crossword in edition["crosswords"].values():
                    size = crossword["size"]
                    grid = crossword["grid"]
                    self.assertEqual(len(grid), size)
                    self.assertTrue(all(len(row) == size for row in grid))
                    for direction in ("across", "down"):
                        for clue in crossword[direction]:
                            letters = "".join(
                                grid[clue["row"]][clue["col"] + offset]
                                if direction == "across"
                                else grid[clue["row"] + offset][clue["col"]]
                                for offset in range(len(clue["answer"]))
                            )
                            self.assertEqual(letters, clue["answer"])


if __name__ == "__main__":
    unittest.main()
