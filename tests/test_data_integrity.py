import contextlib
import copy
import datetime
import io
import json
import os
import random
import re
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock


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

    def test_answer_pools_have_expected_sizes(self):
        self.assertGreaterEqual(len(self.wordsmith), 365)
        self.assertEqual(len(self.atlas), 197)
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
        self.assertIn("EMOJI", self.valid_guesses)
        self.assertIn("VAPES", self.valid_guesses)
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
            for answer, clue in entries:
                self.assertNotRegex(clue, rf"(?i)\b{re.escape(answer)}\b")
                self.assertNotRegex(clue, r"(?i)\b\d+-letter word\b")

    def test_atlas_pool_contains_countries_not_territories(self):
        # 193 UN member states, the two observer states, Taiwan and Kosovo.
        expected = set("""
            AFG AGO ALB AND ARE ARG ARM ATG AUS AUT AZE BDI BEL BEN BFA BGD BGR BHR BHS
            BIH BLR BLZ BOL BRA BRB BRN BTN BWA CAF CAN CHE CHL CHN CIV CMR COD COG COL
            COM CPV CRI CUB CYP CZE DEU DJI DMA DNK DOM DZA ECU EGY ERI ESP EST ETH FIN
            FJI FRA FSM GAB GBR GEO GHA GIN GMB GNB GNQ GRC GRD GTM GUY HND HRV HTI HUN
            IDN IND IRL IRN IRQ ISL ISR ITA JAM JOR JPN KAZ KEN KGZ KHM KIR KNA KOR KWT
            LAO LBN LBR LBY LCA LIE LKA LSO LTU LUX LVA MAR MCO MDA MDG MDV MEX MHL MKD
            MLI MLT MMR MNE MNG MOZ MRT MUS MWI MYS NAM NER NGA NIC NLD NOR NPL NRU NZL
            OMN PAK PAN PER PHL PLW PNG POL PRK PRT PRY PSE QAT ROU RUS RWA SAU SDN SEN
            SGP SLB SLE SLV SMR SOM SRB SSD STP SUR SVK SVN SWE SWZ SYC SYR TCD TGO THA
            TJK TKM TLS TON TTO TUN TUR TUV TWN TZA UGA UKR URY USA UZB VAT VCT VEN VNM
            VUT WSM XKX YEM ZAF ZMB ZWE
        """.split())
        self.assertEqual({country["code"] for country in self.atlas}, expected)

    def test_atlas_map_covers_the_world_country_pool(self):
        map_data = load_json(ROOT / "data/atlas/country-boundaries.json")
        map_codes = [country["code"] for country in map_data["countries"]]
        pool_codes = {country["code"] for country in self.atlas}
        self.assertGreaterEqual(len(map_codes), 230)
        self.assertEqual(len(map_codes), len(set(map_codes)))
        self.assertTrue(pool_codes.issubset(set(map_codes)))
        self.assertEqual(map_data["projection"], "Natural Earth 1")
        self.assertTrue(all(country["path"].startswith("M") for country in map_data["countries"]))
        borders = {country["code"]: set(country["neighbors"]) for country in map_data["countries"]}
        for code, neighbors in borders.items():
            self.assertNotIn(code, neighbors)
            for neighbor in neighbors:
                self.assertIn(code, borders[neighbor])
        self.assertIn("IND", borders["NPL"])
        self.assertIn("NPL", borders["IND"])
        self.assertNotIn("NZL", borders["AUS"])
        self.assertIn("CAN", borders["USA"])

    def test_hidden_colors_category_matches_every_word(self):
        category = next(category for category in self.links if category["title"] == "HIDDEN COLORS")
        color_words = ("RED", "BLUE", "BLACK", "PINK")
        self.assertTrue(all(word.startswith(color) for word, color in zip(category["words"], color_words)))
        self.assertEqual(category["hint"], "Each word begins with a color name.")

    def test_year_of_distinct_daily_selections(self):
        from scripts.generate_daily import (
            generate_links_from_pool, links_puzzle_signature, pick_by_difficulty, word_hardness,
        )

        random_state = random.getstate()
        try:
            random.seed(2026)
            words, locations, location_picks, links = [], [], [], set()
            for day in range(365):
                level = (3, 3, 4, 5, 5, 1, 2)[day % 7]
                pick_by_difficulty(self.wordsmith, words, level,
                                   lambda item: word_hardness(item["word"]), lambda item: item["word"])
                location_picks.append(pick_by_difficulty(
                    self.atlas, locations, level, lambda item: item["tier"], lambda item: item["code"]
                )["code"])
                categories = generate_links_from_pool(self.links, level, links)
                self.assertEqual(len({word for category in categories for word in category["words"]}), 16)
                links.add(links_puzzle_signature(categories))
            self.assertEqual((len(set(words)), len(set(location_picks)), len(links)), (365, 197, 365))
            self.assertEqual(len(set(location_picks[:197])), 197)
            self.assertTrue(all(a != b for a, b in zip(location_picks, location_picks[1:])))
        finally:
            random.setstate(random_state)

    def test_pool_rollover_does_not_repeat_yesterdays_answer(self):
        from scripts.generate_daily import pick_by_difficulty

        used = ["B", "A"]
        with mock.patch("scripts.generate_daily.random.choice", side_effect=lambda choices: choices[0]):
            selected = pick_by_difficulty(["A", "B"], used, 1, lambda _: 1)
        self.assertEqual(selected, "B")
        self.assertEqual(used, ["A", "B"])

        used = ["A"]
        self.assertEqual(pick_by_difficulty(["A"], used, 1, lambda _: 1), "A")

    def test_sunday_crossword_has_unique_valid_answers_and_avoids_recent_grid(self):
        from scripts.generate_daily import build_crossword

        random_state = random.getstate()
        try:
            grids = []
            random.seed(2026)
            puzzle = build_crossword(15, self.crosswords, self.crosswords["gridMasks"], [], 2, grids)
            entries = puzzle["across"] + puzzle["down"]
            answers = [entry["answer"] for entry in entries]
            self.assertEqual(len(answers), 88)
            self.assertEqual(len(answers), len(set(answers)))
            for direction in ("across", "down"):
                for entry in puzzle[direction]:
                    letters = "".join(
                        puzzle["grid"][entry["row"] + (offset if direction == "down" else 0)]
                        [entry["col"] + (offset if direction == "across" else 0)]
                        for offset in range(len(entry["answer"]))
                    )
                    self.assertEqual(letters, entry["answer"])
            random.seed(2026)
            next_puzzle = build_crossword(15, self.crosswords, self.crosswords["gridMasks"], [], 2, grids)
            self.assertNotEqual(puzzle["grid"], next_puzzle["grid"])
            self.assertEqual(len(set(grids)), 2)
        finally:
            random.setstate(random_state)

    def test_mini_crossword_avoids_recent_grid(self):
        from scripts.generate_daily import build_crossword

        random_state = random.getstate()
        try:
            grids = []
            random.seed(17)
            first = build_crossword(5, self.crosswords, self.crosswords["gridMasks"], [], 3, grids)
            random.seed(17)
            second = build_crossword(5, self.crosswords, self.crosswords["gridMasks"], [], 3, grids)
            self.assertNotEqual(first["grid"], second["grid"])
        finally:
            random.setstate(random_state)

    def test_crossword_masks_have_no_unclued_cells(self):
        for size, mask in self.crosswords["gridMasks"].items():
            width = int(size)
            covered = set()
            for row in range(width):
                for col in range(width):
                    for dr, dc in ((0, 1), (1, 0)):
                        if mask[row][col] == "#" or (
                            0 <= row - dr < width and 0 <= col - dc < width and mask[row - dr][col - dc] != "#"
                        ):
                            continue
                        cells = []
                        r, c = row, col
                        while r < width and c < width and mask[r][c] != "#":
                            cells.append((r, c))
                            r, c = r + dr, c + dc
                        if len(cells) >= 3:
                            covered.update(cells)
            self.assertEqual(covered, {
                (r, c) for r in range(width) for c in range(width) if mask[r][c] != "#"
            })

    def test_crossword_grid_history_ignores_unclued_legacy_cells(self):
        from scripts.generate_daily import crossword_grid_signature

        grid = ["CAT", "X##", "###"]
        cells = {(0, 0), (0, 1), (0, 2)}
        other = ["CAT", "Y##", "###"]
        self.assertEqual(crossword_grid_signature(grid, cells), crossword_grid_signature(other, cells))
        self.assertNotEqual(crossword_grid_signature(grid, cells), crossword_grid_signature(["BAT", "X##", "###"], cells))

    def test_crossword_layouts_are_varied_and_fully_clued(self):
        from scripts.generate_daily import crossword_layouts, rectangular_components, valid_crossword_mask

        for size, mask in self.crosswords["gridMasks"].items():
            layouts = crossword_layouts(tuple(mask))
            self.assertGreater(len(layouts), 8)
            self.assertTrue(all(valid_crossword_mask(layout) for layout in layouts))
            if size == "15":
                self.assertTrue(all(rectangular_components(layout) for layout in layouts))
            else:
                self.assertGreater(len({sum(row.count("#") for row in layout) for layout in layouts}), 1)

    def test_new_crosswords_change_layout_and_avoid_previous_answers(self):
        from scripts.generate_daily import crossword_layout, generate_varied_crossword

        random_state = random.getstate()
        try:
            random.seed(2026)
            history = {"cw_words": [], "cw_grids": [], "cw_layouts": {}}
            excluded = {"AGE", "ATE", "SEA"}
            first = generate_varied_crossword(5, self.crosswords, self.crosswords["gridMasks"], history, 3, excluded)
            first_words = {clue["answer"] for direction in ("across", "down") for clue in first[direction]}
            second = generate_varied_crossword(5, self.crosswords, self.crosswords["gridMasks"], history, 3, excluded)
            second_words = {clue["answer"] for direction in ("across", "down") for clue in second[direction]}
            self.assertTrue(first_words.isdisjoint({"AGE", "ATE", "SEA"}))
            self.assertTrue(first_words.isdisjoint(second_words))
            self.assertNotEqual(crossword_layout(first["grid"]), crossword_layout(second["grid"]))
        finally:
            random.setstate(random_state)

    def test_sunday_uses_smaller_layout_if_full_layouts_cannot_be_filled(self):
        import scripts.generate_daily as generator

        random_state = random.getstate()
        try:
            random.seed(2026)
            history = {"cw_words": [], "cw_grids": [], "cw_layouts": {}}
            excluded = {"AGE", "ATE", "SEA"}
            build = generator.build_crossword

            def reject_full_layouts(*args):
                if len(generator.rectangular_components(args[-1])) == 13:
                    raise generator.CrosswordGenerationError("Full layout unavailable")
                return build(*args)

            with mock.patch.object(generator, "build_crossword", side_effect=reject_full_layouts):
                puzzle = generator.generate_varied_crossword(
                    15, self.crosswords, self.crosswords["gridMasks"], history, 2, excluded
                )
            answers = [clue["answer"] for direction in ("across", "down") for clue in puzzle[direction]]
            self.assertEqual(puzzle["size"], 15)
            self.assertEqual(len(answers), len(set(answers)))
            self.assertTrue(set(answers).isdisjoint({"AGE", "ATE", "SEA"}))
            self.assertTrue(set(answers).issubset(excluded))
            self.assertEqual(len(generator.rectangular_components(
                tuple(generator.crossword_layout(puzzle["grid"]).split("|"))
            )), 11)
        finally:
            random.setstate(random_state)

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
        bank = load_json(ROOT / "data/pools/crossword_bank.json")
        cls.crossword_clues = {word: clue for length in ("3", "4", "5") for word, clue in bank[length]}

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
                self.assertNotIn("hint", wordsmith)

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
                expected_atlas_hint = next(
                    entry["hint"] for entry in countries if entry["code"] == edition["atlas"]["target"]["code"]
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
                            self.assertEqual(clue["clue"], self.crossword_clues[clue["answer"]])

    def test_daily_generation_seeds_history_and_avoids_previous_words(self):
        import scripts.generate_daily as generator

        random_state = random.getstate()
        try:
            random.seed(2026)
            with tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                archive = root / "archive"
                archive.mkdir()
                previous = load_json(ROOT / "data/archive/2026-12-15.json")
                (archive / "2026-12-19.json").write_text(json.dumps(previous), encoding="utf-8")
                with mock.patch.multiple(
                    generator, DATA_DIR=root, ARCHIVE_DIR=archive, HISTORY_FILE=root / "history.json",
                    TODAY="2026-12-20", WEEKDAY=6, TODAY_DIFF=generator.DIFFICULTY_SCHEDULE[6],
                ), mock.patch.dict(os.environ, {"FORCE_REGEN": ""}), contextlib.redirect_stdout(io.StringIO()):
                    generator.main()
                current = load_json(root / "daily.json")
                self.assertEqual(current, load_json(archive / "2026-12-20.json"))
                old_words = {
                    clue["answer"] for crossword in previous["crosswords"].values()
                    for direction in ("across", "down") for clue in crossword[direction]
                }
                seen_words = set()
                for mode, puzzle in current["crosswords"].items():
                    words = [clue["answer"] for direction in ("across", "down") for clue in puzzle[direction]]
                    self.assertEqual(len(words), len(set(words)))
                    self.assertTrue(set(words).isdisjoint(old_words))
                    self.assertTrue(set(words).isdisjoint(seen_words))
                    seen_words.update(words)
                    self.assertNotEqual(
                        generator.crossword_layout(puzzle["grid"]),
                        generator.crossword_layout(previous["crosswords"][mode]["grid"]),
                    )
                history = load_json(root / "history.json")
                self.assertEqual(len(history["cw_grids"]), 6)
                self.assertEqual(len(history["cw_layouts"]), 4)
        finally:
            random.setstate(random_state)

    def test_consecutive_editions_vary_with_current_history(self):
        import scripts.generate_daily as generator
        from scripts.check_daily import validate_edition

        random_state = random.getstate()
        try:
            random.seed(20261216)
            with tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                archive = root / "archive"
                shutil.copytree(ROOT / "data/archive", archive)
                shutil.copy2(ROOT / "scripts/used_history.json", root / "history.json")
                previous = load_json(ROOT / "data/daily.json")
                first_date = datetime.date.fromisoformat(previous["date"])
                for day_offset in range(1, 16):
                    date = first_date + datetime.timedelta(days=day_offset)
                    with mock.patch.multiple(
                        generator, DATA_DIR=root, ARCHIVE_DIR=archive, HISTORY_FILE=root / "history.json",
                        TODAY=date.isoformat(), WEEKDAY=date.weekday(),
                        TODAY_DIFF=generator.DIFFICULTY_SCHEDULE[date.weekday()],
                    ), mock.patch.dict(os.environ, {"FORCE_REGEN": "false"}), contextlib.redirect_stdout(io.StringIO()):
                        generator.main()
                    current = load_json(root / "daily.json")
                    validate_edition(current, date.isoformat())
                    self.assertEqual(current, load_json(archive / f"{date.isoformat()}.json"))
                    self.assertEqual(current["atlas"]["countries"], self.atlas)
                    self.assertIn(current["atlas"]["target"], self.atlas)
                    self.assertNotEqual(current["wordsmith"]["answer"], previous["wordsmith"]["answer"])
                    self.assertNotEqual(current["atlas"]["target"]["code"], previous["atlas"]["target"]["code"])
                    self.assertNotEqual(
                        generator.links_puzzle_signature(current["links"]["categories"]),
                        generator.links_puzzle_signature(previous["links"]["categories"]),
                    )
                    old_words = {
                        clue["answer"] for old in previous["crosswords"].values()
                        for direction in ("across", "down") for clue in old[direction]
                    }
                    seen_words = set()
                    for mode, puzzle in current["crosswords"].items():
                        old = previous["crosswords"][mode]
                        new_words = [clue["answer"] for direction in ("across", "down") for clue in puzzle[direction]]
                        self.assertEqual(len(new_words), len(set(new_words)))
                        self.assertTrue(set(new_words).isdisjoint(old_words), f"{date} {mode}")
                        self.assertTrue(set(new_words).isdisjoint(seen_words), f"{date} {mode}")
                        seen_words.update(new_words)
                        self.assertNotEqual(generator.crossword_layout(puzzle["grid"]), generator.crossword_layout(old["grid"]), f"{date} {mode}")
                    previous = current
        finally:
            random.setstate(random_state)

    def test_crossword_generation_failure_preserves_existing_edition(self):
        import scripts.generate_daily as generator

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            archive = root / "archive"
            shutil.copytree(ROOT / "data/archive", archive)
            shutil.copy2(ROOT / "data/daily.json", root / "daily.json")
            shutil.copy2(ROOT / "scripts/used_history.json", root / "history.json")
            original_daily = (root / "daily.json").read_bytes()
            original_history = (root / "history.json").read_bytes()
            today = (datetime.date.fromisoformat(load_json(root / "daily.json")["date"])
                     + datetime.timedelta(days=1))
            with mock.patch.multiple(
                generator, DATA_DIR=root, ARCHIVE_DIR=archive, HISTORY_FILE=root / "history.json",
                TODAY=today.isoformat(), WEEKDAY=today.weekday(),
                TODAY_DIFF=generator.DIFFICULTY_SCHEDULE[today.weekday()],
            ), mock.patch.dict(os.environ, {"FORCE_REGEN": "false"}), mock.patch.object(
                generator, "generate_varied_crossword",
                side_effect=generator.CrosswordGenerationError("No valid layout"),
            ), self.assertRaises(generator.CrosswordGenerationError):
                generator.main()
            self.assertEqual((root / "daily.json").read_bytes(), original_daily)
            self.assertEqual((root / "history.json").read_bytes(), original_history)
            self.assertFalse((archive / f"{today.isoformat()}.json").exists())

    def test_existing_archive_recovers_missing_stale_or_invalid_daily_without_regeneration(self):
        import scripts.generate_daily as generator

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            archive = root / "archive"
            archive.mkdir()
            today = "2026-12-15"
            original = load_json(ROOT / "data/archive" / f"{today}.json")
            archive_path = archive / f"{today}.json"
            archive_path.write_text(json.dumps(original), encoding="utf-8")
            daily = root / "daily.json"
            with mock.patch.multiple(generator, DATA_DIR=root, ARCHIVE_DIR=archive, TODAY=today), \
                    mock.patch.dict(os.environ, {"FORCE_REGEN": ""}), contextlib.redirect_stdout(io.StringIO()):
                for existing in (None, '{"date":"2026-12-14"}', 'not json'):
                    if existing is None:
                        daily.unlink(missing_ok=True)
                    else:
                        daily.write_text(existing, encoding="utf-8")
                    generator.main()
                    self.assertEqual(load_json(daily), original)
                daily.write_text('{"date":"2026-12-16"}', encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "future"):
                    generator.main()
                self.assertEqual(load_json(daily)["date"], "2026-12-16")
                archive_path.write_text('{"date":"2026-12-14"}', encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "incorrect date"):
                    generator.main()

    def test_daily_validator_rejects_stale_or_broken_editions(self):
        from scripts.check_daily import validate_edition

        edition = load_json(ROOT / "data/archive/2026-12-15.json")
        validate_edition(edition, "2026-12-15")
        with self.assertRaisesRegex(ValueError, "date"):
            validate_edition(edition, "2026-12-16")
        edition["crosswords"]["mini"]["across"][0]["answer"] = "ZZZZZZZZZZZZ"
        with self.assertRaisesRegex(ValueError, "placement"):
            validate_edition(edition, "2026-12-15")

        recent = load_json(ROOT / "data/archive/2026-12-22.json")
        validate_edition(recent, "2026-12-22")
        bad_diff = copy.deepcopy(recent)
        bad_diff["difficulty"] = {"level": 1, "label": "Saturday Reset", "multiplier": 1.0}
        with self.assertRaisesRegex(ValueError, "difficulty"):
            validate_edition(bad_diff, "2026-12-22")
        dup_cw = copy.deepcopy(recent)
        dup_cw["crosswords"]["midi"]["across"][0]["answer"] = dup_cw["crosswords"]["mini"]["across"][0]["answer"]
        with self.assertRaisesRegex(ValueError, "Duplicate crossword word"):
            validate_edition(dup_cw, "2026-12-22")


if __name__ == "__main__":
    unittest.main()
