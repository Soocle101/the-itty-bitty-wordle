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

    def test_each_answer_pool_has_at_least_a_year_of_entries(self):
        self.assertGreaterEqual(len(self.wordsmith), 365)
        self.assertGreaterEqual(len(self.atlas), 365)
        self.assertGreaterEqual(len({word for category in self.links for word in category["words"]}), 365)
        for word_length in ("3", "4", "5"):
            self.assertGreaterEqual(len(self.crosswords[word_length]), 365)

    def test_pool_entries_are_unique_and_well_formed(self):
        words = [entry["word"].upper() for entry in self.wordsmith]
        self.assertEqual(len(words), len(set(words)))
        self.assertTrue(all(len(word) == 5 and word.isalpha() for word in words))

        codes = [entry["code"] for entry in self.atlas]
        self.assertEqual(len(codes), len(set(codes)))

        titles = [category["title"].upper() for category in self.links]
        self.assertEqual(len(titles), len(set(titles)))
        for category in self.links:
            self.assertEqual(len(category["words"]), 4)
            self.assertEqual(len(set(category["words"])), 4)
            self.assertTrue(all(word.isalpha() for word in category["words"]))

        for word_length in ("3", "4", "5"):
            entries = self.crosswords[word_length]
            answers = [entry[0].upper() for entry in entries]
            self.assertEqual(len(answers), len(set(answers)))
            self.assertTrue(all(len(answer) == int(word_length) and answer.isalpha() for answer in answers))


class EditionIntegrityTests(unittest.TestCase):
    def test_daily_and_archived_editions_are_internally_consistent(self):
        paths = [ROOT / "data/daily.json", *sorted((ROOT / "data/archive").glob("*.json"))]
        for path in paths:
            with self.subTest(edition=path.name):
                edition = load_json(path)
                wordsmith = edition["wordsmith"]
                self.assertEqual(len(wordsmith["answer"]), 5)
                self.assertIn(wordsmith["answer"], wordsmith["validWords"])

                categories = edition["links"]["categories"]
                self.assertEqual(len(categories), 4)
                self.assertEqual(len({word for category in categories for word in category["words"]}), 16)

                countries = edition["atlas"]["countries"]
                country_codes = {country["code"] for country in countries}
                self.assertIn(edition["atlas"]["target"]["code"], country_codes)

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
