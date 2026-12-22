import argparse
import json
from datetime import datetime
from pathlib import Path
from urllib.request import urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent


EXPECTED_DIFFICULTY = {
    0: {"level": 3, "label": "Monday Workup", "multiplier": 1.2},
    1: {"level": 3, "label": "Tuesday Workup", "multiplier": 1.25},
    2: {"level": 4, "label": "Wednesday Push", "multiplier": 1.35},
    3: {"level": 5, "label": "Thursday Peak", "multiplier": 1.5},
    4: {"level": 5, "label": "Friday Gauntlet", "multiplier": 1.5},
    5: {"level": 1, "label": "Saturday Reset", "multiplier": 1.0},
    6: {"level": 2, "label": "Sunday Warmup", "multiplier": 1.1},
}


def validate_edition(data, expected_date):
    if not isinstance(data, dict) or data.get("date") != expected_date:
        raise ValueError(f"Edition date must be {expected_date}")
    strict_mode = expected_date >= "2026-12-21"
    if strict_mode:
        weekday = datetime.fromisoformat(expected_date).weekday()
        expected_diff = EXPECTED_DIFFICULTY[weekday]
        if data.get("difficulty") != expected_diff:
            raise ValueError(f"Edition difficulty {data.get('difficulty')!r} does not match {expected_date} ({expected_diff!r})")
    answer = data.get("wordsmith", {}).get("answer", "")
    if not isinstance(answer, str) or len(answer) != 5 or not answer.isascii() or not answer.isalpha() or not answer.isupper():
        raise ValueError("Invalid Wordsmith answer")
    categories = data.get("links", {}).get("categories", [])
    if len(categories) != 4 or any(len(category.get("words", [])) != 4 for category in categories):
        raise ValueError("Invalid Links categories")
    words = [word for category in categories for word in category["words"]]
    if len(set(words)) != 16:
        raise ValueError("Links words are not unique")
    atlas = data.get("atlas", {})
    target_code = atlas.get("target", {}).get("code")
    if not target_code or not any(country.get("code") == target_code for country in atlas.get("countries", [])):
        raise ValueError("Atlas target is missing from countries")
    seen_cw_words = set()
    for mode in ("mini", "midi", "daily"):
        puzzle = data.get("crosswords", {}).get(mode, {})
        size = puzzle.get("size")
        grid = puzzle.get("grid", [])
        if not isinstance(size, int) or size <= 0 or len(grid) != size or any(not isinstance(row, str) or len(row) != size for row in grid):
            raise ValueError(f"Invalid {mode} crossword grid")
        mode_words = set()
        for direction in ("across", "down"):
            clues = puzzle.get(direction)
            if not isinstance(clues, list) or not clues:
                raise ValueError(f"Missing {mode} {direction} clues")
            for clue in clues:
                row, col, word = clue.get("row"), clue.get("col"), clue.get("answer")
                if not isinstance(row, int) or not isinstance(col, int) or not isinstance(word, str) or not word:
                    raise ValueError(f"Invalid {mode} {direction} clue")
                if strict_mode and (word in mode_words or word in seen_cw_words):
                    raise ValueError(f"Duplicate crossword word {word!r} in {mode}")
                mode_words.add(word)
                for field in ("literalClue", "hostileClue"):
                    if field in clue and (not isinstance(clue[field], str) or not clue[field].strip()):
                        raise ValueError(f"Invalid {mode} {direction} {field}")
                cells = [(row + (i if direction == "down" else 0), col + (i if direction == "across" else 0)) for i in range(len(word))]
                if any(r < 0 or c < 0 or r >= size or c >= size for r, c in cells) or "".join(grid[r][c] for r, c in cells) != word:
                    raise ValueError(f"Invalid {mode} {direction} answer placement")
        seen_cw_words.update(mode_words)

    if "evil" in data:
        evil = data["evil"]
        if not isinstance(evil, dict):
            raise ValueError("Invalid evil puzzle block")
        evil_ans = evil.get("wordsmith", {}).get("answer", "")
        if not isinstance(evil_ans, str) or len(evil_ans) != 5 or not evil_ans.isascii() or not evil_ans.isalpha() or not evil_ans.isupper():
            raise ValueError("Invalid evil Wordsmith answer")
        if evil_ans == answer:
            raise ValueError("Evil Wordsmith answer must differ from normal")
        evil_cats = evil.get("links", {}).get("categories", [])
        if len(evil_cats) != 4 or any(len(c.get("words", [])) != 4 for c in evil_cats):
            raise ValueError("Invalid evil Links categories")
        evil_words = [w for c in evil_cats for w in c["words"]]
        if len(set(evil_words)) != 16 or (set(evil_words) & set(words)):
            raise ValueError("Evil Links words must be unique and distinct from normal")
        evil_target = evil.get("atlas", {}).get("target", {}).get("code")
        if not evil_target or evil_target == target_code or not any(c.get("code") == evil_target for c in evil.get("atlas", {}).get("countries", [])):
            raise ValueError("Evil Atlas target must be valid and distinct from normal")
        for mode in ("mini", "midi", "daily"):
            puzzle = evil.get("crosswords", {}).get(mode, {})
            size = puzzle.get("size")
            grid = puzzle.get("grid", [])
            if not isinstance(size, int) or size <= 0 or len(grid) != size or any(not isinstance(row, str) or len(row) != size for row in grid):
                raise ValueError(f"Invalid evil {mode} crossword grid")
            mode_words = set()
            for direction in ("across", "down"):
                clues = puzzle.get(direction)
                if not isinstance(clues, list) or not clues:
                    raise ValueError(f"Missing evil {mode} {direction} clues")
                for clue in clues:
                    row, col, word = clue.get("row"), clue.get("col"), clue.get("answer")
                    if not isinstance(row, int) or not isinstance(col, int) or not isinstance(word, str) or not word:
                        raise ValueError(f"Invalid evil {mode} {direction} clue")
                    if strict_mode and (word in mode_words or word in seen_cw_words):
                        raise ValueError(f"Duplicate crossword word {word!r} in evil {mode}")
                    mode_words.add(word)
                    cells = [(row + (i if direction == "down" else 0), col + (i if direction == "across" else 0)) for i in range(len(word))]
                    if any(r < 0 or c < 0 or r >= size or c >= size for r, c in cells) or "".join(grid[r][c] for r, c in cells) != word:
                        raise ValueError(f"Invalid evil {mode} {direction} answer placement")
            seen_cw_words.update(mode_words)


def main():
    parser = argparse.ArgumentParser(description="Check today's puzzle edition")
    parser.add_argument("--url", help="Check the published daily JSON instead of local files")
    args = parser.parse_args()
    today = datetime.now(ZoneInfo("America/Los_Angeles")).date().isoformat()
    if args.url:
        with urlopen(args.url, timeout=30) as response:
            daily = json.load(response)
    else:
        daily = json.loads((ROOT / "data/daily.json").read_text(encoding="utf-8"))
    validate_edition(daily, today)
    if not args.url:
        archive = json.loads((ROOT / "data/archive" / f"{today}.json").read_text(encoding="utf-8"))
        if daily != archive:
            raise ValueError("Daily edition does not match today's archive")
    print(f"Validated {today} {'published' if args.url else 'local'} edition")


if __name__ == "__main__":
    main()
