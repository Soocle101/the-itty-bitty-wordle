import argparse
import json
from datetime import datetime
from pathlib import Path
from urllib.request import urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent


def validate_edition(data, expected_date):
    if not isinstance(data, dict) or data.get("date") != expected_date:
        raise ValueError(f"Edition date must be {expected_date}")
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
    for mode in ("mini", "midi", "daily"):
        puzzle = data.get("crosswords", {}).get(mode, {})
        size = puzzle.get("size")
        grid = puzzle.get("grid", [])
        if not isinstance(size, int) or size <= 0 or len(grid) != size or any(not isinstance(row, str) or len(row) != size for row in grid):
            raise ValueError(f"Invalid {mode} crossword grid")
        for direction in ("across", "down"):
            clues = puzzle.get(direction)
            if not isinstance(clues, list) or not clues:
                raise ValueError(f"Missing {mode} {direction} clues")
            for clue in clues:
                row, col, word = clue.get("row"), clue.get("col"), clue.get("answer")
                if not isinstance(row, int) or not isinstance(col, int) or not isinstance(word, str) or not word:
                    raise ValueError(f"Invalid {mode} {direction} clue")
                cells = [(row + (i if direction == "down" else 0), col + (i if direction == "across" else 0)) for i in range(len(word))]
                if any(r < 0 or c < 0 or r >= size or c >= size for r, c in cells) or "".join(grid[r][c] for r, c in cells) != word:
                    raise ValueError(f"Invalid {mode} {direction} answer placement")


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
