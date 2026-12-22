import json
import os
import random
from collections import defaultdict
from datetime import datetime
from functools import lru_cache
from itertools import product
from zoneinfo import ZoneInfo
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
POOLS_DIR = DATA_DIR / "pools"
ARCHIVE_DIR = DATA_DIR / "archive"
HISTORY_FILE = ROOT / "scripts" / "used_history.json"

DATA_DIR.mkdir(parents=True, exist_ok=True)
POOLS_DIR.mkdir(parents=True, exist_ok=True)
ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)

PST = ZoneInfo("America/Los_Angeles")
NOW_PST = datetime.now(PST)
TODAY = NOW_PST.strftime("%Y-%m-%d")
WEEKDAY = NOW_PST.weekday()  # 0=Mon .. 6=Sun

DIFFICULTY_SCHEDULE = {
    0: {"level": 3, "label": "Monday Workup", "multiplier": 1.2},
    1: {"level": 3, "label": "Tuesday Workup", "multiplier": 1.25},
    2: {"level": 4, "label": "Wednesday Push", "multiplier": 1.35},
    3: {"level": 5, "label": "Thursday Peak", "multiplier": 1.5},
    4: {"level": 5, "label": "Friday Gauntlet", "multiplier": 1.5},
    5: {"level": 1, "label": "Saturday Reset", "multiplier": 1.0},
    6: {"level": 2, "label": "Sunday Warmup", "multiplier": 1.1},
}
TODAY_DIFF = DIFFICULTY_SCHEDULE[WEEKDAY]


def load_json_pool(filename):
    path = POOLS_DIR / filename
    if not path.exists():
        raise FileNotFoundError(f"Missing required pool file: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    if filename == "crossword_bank.json" and isinstance(data, dict):
        for length in ("3", "4", "5"):
            tsv_path = POOLS_DIR / f"cw_{length}.tsv"
            if tsv_path.exists():
                existing = {item[0] for item in data.get(length, []) if isinstance(item, list) and item}
                for raw_line in tsv_path.read_text(encoding="utf-8").splitlines():
                    line = raw_line.strip()
                    if not line or line.startswith("#"):
                        continue
                    parts = line.split("\t", 2)
                    if len(parts) == 3:
                        word, level_str, clue = parts[0].strip().upper(), parts[1].strip(), parts[2].strip()
                        if word not in existing and len(word) == int(length) and word.isalpha() and clue:
                            data.setdefault(length, []).append([word, int(level_str), clue])
                            existing.add(word)
    return data


def validate_pools(wordsmith_pool, atlas_pool, links_pool, cw_bank):
    errors = []

    # 1. Wordsmith pool
    if not isinstance(wordsmith_pool, list) or len(wordsmith_pool) < 365:
        errors.append("wordsmith_pool.json must contain at least 365 entries")
    else:
        seen_ws = set()
        for idx, item in enumerate(wordsmith_pool):
            if not isinstance(item, dict):
                errors.append(f"wordsmith_pool[{idx}] must be an object")
                continue
            w = str(item.get("word", "")).strip().upper()
            hint = str(item.get("hint", "")).strip()
            if len(w) != 5 or not w.isalpha():
                errors.append(f"wordsmith_pool[{idx}] invalid 5-letter word: {w!r}")
            if w in seen_ws:
                errors.append(f"wordsmith_pool[{idx}] duplicate word: {w}")
            seen_ws.add(w)
            if not hint:
                errors.append(f"wordsmith_pool[{idx}] ({w}) missing hint")

    # 2. Atlas pool
    if not isinstance(atlas_pool, list) or len(atlas_pool) != 197:
        errors.append("atlas_pool.json must contain 197 countries")
    else:
        seen_codes = set()
        seen_names = set()
        for idx, c in enumerate(atlas_pool):
            if not isinstance(c, dict):
                errors.append(f"atlas_pool[{idx}] must be an object")
                continue
            code = str(c.get("code", "")).strip()
            name = str(c.get("name", "")).strip()
            lat = c.get("lat")
            lon = c.get("lon")
            tier = c.get("tier")
            if not code or code in seen_codes:
                errors.append(f"atlas_pool[{idx}] duplicate or missing code: {code!r}")
            seen_codes.add(code)
            if not name or name in seen_names:
                errors.append(f"atlas_pool[{idx}] duplicate or missing name: {name!r}")
            seen_names.add(name)
            if not isinstance(lat, (int, float)) or not (-90 <= lat <= 90):
                errors.append(f"atlas_pool[{idx}] ({code}) invalid lat: {lat!r}")
            if not isinstance(lon, (int, float)) or not (-180 <= lon <= 180):
                errors.append(f"atlas_pool[{idx}] ({code}) invalid lon: {lon!r}")
            if not isinstance(tier, int) or not (1 <= tier <= 5):
                errors.append(f"atlas_pool[{idx}] ({code}) invalid tier: {tier!r}")
            if not str(c.get("hint", "")).strip():
                errors.append(f"atlas_pool[{idx}] ({code}) missing hint")

    # 3. Links pool
    if not isinstance(links_pool, list) or len(links_pool) < 100:
        errors.append("links_pool.json must contain at least 100 categories for a year's worth of unique puzzles")
    else:
        seen_titles = set()
        all_words = set()
        for idx, cat in enumerate(links_pool):
            if not isinstance(cat, dict):
                errors.append(f"links_pool[{idx}] must be an object")
                continue
            title = str(cat.get("title", "")).strip().upper()
            lvl = cat.get("level")
            words = cat.get("words")
            hint = str(cat.get("hint", "")).strip()
            if not title or title in seen_titles:
                errors.append(f"links_pool[{idx}] duplicate or missing title: {title!r}")
            seen_titles.add(title)
            if not isinstance(lvl, int) or not (1 <= lvl <= 4):
                errors.append(f"links_pool[{idx}] ({title}) invalid level: {lvl!r}")
            if not hint:
                errors.append(f"links_pool[{idx}] ({title}) missing hint")
            if not isinstance(words, list) or len(words) != 4:
                errors.append(f"links_pool[{idx}] ({title}) must have exactly 4 words")
            else:
                norm_words = [str(w).strip().upper() for w in words]
                if any(not w or not w.isalpha() for w in norm_words) or len(set(norm_words)) != 4:
                    errors.append(f"links_pool[{idx}] ({title}) words must be 4 distinct alphabetic strings")
                all_words.update(norm_words)
        if len(all_words) < 365:
            errors.append("links_pool.json must contain at least 365 unique words")

    # 4. Crossword bank
    if not isinstance(cw_bank, dict):
        errors.append("crossword_bank.json must be a JSON object")
    else:
        for length_str in ("3", "4", "5"):
            expected_len = int(length_str)
            entries = cw_bank.get(length_str)
            if not isinstance(entries, list) or len(entries) < 365:
                errors.append(f"crossword_bank['{length_str}'] must contain at least 365 entries")
                continue
            seen_cw = set()
            for idx, pair in enumerate(entries):
                if not isinstance(pair, (list, tuple)) or len(pair) != 2:
                    errors.append(f"crossword_bank['{length_str}'][{idx}] must be [word, clue]")
                    continue
                w, clue = str(pair[0]).strip().upper(), str(pair[1]).strip()
                if len(w) != expected_len or not w.isalpha():
                    errors.append(f"crossword_bank['{length_str}'][{idx}] invalid word: {w!r}")
                if w in seen_cw:
                    errors.append(f"crossword_bank['{length_str}'][{idx}] duplicate word: {w}")
                seen_cw.add(w)
                if not clue:
                    errors.append(f"crossword_bank['{length_str}'][{idx}] ({w}) missing clue")

        masks = cw_bank.get("gridMasks")
        if not isinstance(masks, dict):
            errors.append("crossword_bank.json missing 'gridMasks' object")
        else:
            for sz_str in ("5", "9", "13", "15"):
                sz = int(sz_str)
                rows = masks.get(sz_str)
                if not isinstance(rows, list) or len(rows) != sz or any(not isinstance(r, str) or len(r) != sz for r in rows):
                    errors.append(f"crossword_bank.gridMasks['{sz_str}'] must be {sz} rows of length {sz}")

    if errors:
        raise ValueError("Pool validation failed:\n - " + "\n - ".join(errors))


def word_hardness(word):
    rare = sum(1 for ch in word if ch in "JQXZKVWY")
    dupes = len(word) - len(set(word))
    vowels = sum(1 for ch in word if ch in "AEIOU")
    score = rare * 2 + dupes * 1.5 + (1 if vowels <= 1 else 0)
    if score <= 0.5:
        return 1
    if score <= 1.5:
        return 2
    if score <= 2.5:
        return 3
    if score <= 3.5:
        return 4
    return 5


def load_history():
    if HISTORY_FILE.exists():
        return json.loads(HISTORY_FILE.read_text(encoding="utf-8"))
    return {"wordsmith": [], "atlas": [], "links": [], "cw_words": []}


def save_history(hist):
    HISTORY_FILE.write_text(json.dumps(hist, indent=2), encoding="utf-8")


def pick_by_difficulty(pool, used_list, target_level, score_fn, key_fn=lambda x: x):
    available = [x for x in pool if key_fn(x) not in used_list]
    if not available:
        previous = used_list[-1] if used_list else None
        available = [x for x in pool if key_fn(x) != previous]
        if available:
            used_list[:] = [previous]
        else:
            used_list.clear()
            available = list(pool)

    for tolerance in (0, 1, 2, 5):
        band = [x for x in available if abs(score_fn(x) - target_level) <= tolerance]
        if band:
            chosen = random.choice(band)
            used_list.append(key_fn(chosen))
            return chosen

    chosen = random.choice(available)
    used_list.append(key_fn(chosen))
    return chosen


def links_level_spread(level):
    if level >= 5:
        return [3, 4, 4, 4]
    if level == 4:
        return [2, 3, 4, 4]
    if level == 3:
        return [1, 2, 3, 4]
    return [1, 1, 2, 3]


def links_puzzle_signature(categories):
    return "|".join(sorted(str(category["title"]).strip().upper() for category in categories))


def generate_links_from_pool(links_pool, level, used_signatures):
    spread = links_level_spread(level)
    for _ in range(500):
        categories = []
        used_words = set()
        for category_level in spread:
            choices = [
                category for category in links_pool
                if category.get("level") == category_level
                and not (set(category.get("words", [])) & used_words)
            ]
            if not choices:
                choices = [
                    category for category in links_pool
                    if not (set(category.get("words", [])) & used_words)
                ]
            if not choices:
                break
            chosen = random.choice(choices)
            categories.append(chosen)
            used_words.update(chosen["words"])

        if len(categories) == 4:
            signature = links_puzzle_signature(categories)
            if signature not in used_signatures:
                return categories
    raise RuntimeError("Unable to select a unique Links puzzle from the category pool")


@lru_cache(maxsize=3)
def crossword_rectangles(long_words, short_words):
    """Find word rectangles with three long words and intersecting three-letter words."""
    length = len(long_words[0])
    endings = defaultdict(set)
    for word in short_words:
        endings[word[:2]].add(word[2])
    index = defaultdict(int)
    for i, word in enumerate(long_words):
        for pos, letter in enumerate(word):
            index[pos, letter] |= 1 << i
    allowed = {
        (pos, prefix): sum(index[pos, letter] for letter in letters)
        for pos in range(length) for prefix, letters in endings.items()
    }
    rectangles = []
    for first in long_words:
        for second in long_words:
            if first == second:
                continue
            matches = (1 << len(long_words)) - 1
            for pos in range(length):
                matches &= allowed.get((pos, first[pos] + second[pos]), 0)
                if not matches:
                    break
            while matches:
                bit = matches & -matches
                matches -= bit
                third = long_words[bit.bit_length() - 1]
                short = tuple(first[pos] + second[pos] + third[pos] for pos in range(length))
                words = (first, second, third, *short)
                if len(set(words)) == len(words):
                    rectangles.append((words, frozenset(words)))
    return tuple(rectangles)


def rectangular_components(mask):
    remaining = {(row, col) for row, line in enumerate(mask) for col, cell in enumerate(line) if cell == "."}
    components = []
    while remaining:
        start = min(remaining)
        remaining.remove(start)
        cells = [start]
        for row, col in cells:
            for neighbor in ((row - 1, col), (row + 1, col), (row, col - 1), (row, col + 1)):
                if neighbor in remaining:
                    remaining.remove(neighbor)
                    cells.append(neighbor)
        top, bottom = min(r for r, _ in cells), max(r for r, _ in cells)
        left, right = min(c for _, c in cells), max(c for _, c in cells)
        height, width = bottom - top + 1, right - left + 1
        if len(cells) != height * width or min(height, width) != 3 or max(height, width) > 5:
            return None
        components.append((top, left, height, width))
    components.sort(key=lambda item: (-max(item[2:]), item[0], item[1]))
    return components


def fill_rectangular_crossword(mask, components, bank, used_words, diff_level):
    """Fill disconnected rectangular sections without backtracking across grid cells."""
    recent = set(used_words)
    choices = {}
    for length in {max(height, width) for _, _, height, width in components}:
        candidates = list(crossword_rectangles(tuple(sorted(bank[length])), tuple(sorted(bank[3]))))
        random.shuffle(candidates)
        candidates.sort(key=lambda item: (
            len(item[1] & recent),
            sum(abs(word_hardness(word) - diff_level) for word in item[0]),
        ))
        choices[length] = candidates

    word_masks = {length: defaultdict(int) for length in choices}
    for length, candidates in choices.items():
        for index, (_, words) in enumerate(candidates):
            for word in words:
                word_masks[length][word] |= 1 << index
    available = {length: (1 << len(candidates)) - 1 for length, candidates in choices.items()}
    remaining = {
        length: sum(max(height, width) == length for _, _, height, width in components)
        for length in choices
    }
    assigned = {length: [] for length in choices}
    steps = 0

    def select(available):
        nonlocal steps
        if not any(remaining.values()):
            return True
        if any(available[length].bit_count() < count for length, count in remaining.items()):
            return False
        length = min(
            (length for length, count in remaining.items() if count),
            key=lambda item: available[item].bit_count() / remaining[item],
        )
        candidates = available[length]
        while candidates:
            bit = candidates & -candidates
            candidates -= bit
            steps += 1
            if steps > 8_000:
                raise CrosswordGenerationError("Crossword rectangle search exceeded its limit")
            words, word_set = choices[length][bit.bit_length() - 1]
            next_available = dict(available)
            next_available[length] = candidates
            for other in choices:
                for word in word_set:
                    next_available[other] &= ~word_masks[other].get(word, 0)
            remaining[length] -= 1
            assigned[length].append(words)
            if select(next_available):
                return True
            assigned[length].pop()
            remaining[length] += 1
        return False

    if not select(available):
        raise CrosswordGenerationError("Could not fill crossword rectangles without repeating an answer")
    grid = [list(row) for row in mask]
    for top, left, height, width in components:
        words = assigned[max(height, width)].pop()
        if width == 3:
            for row, word in enumerate(words[3:]):
                grid[top + row][left:left + 3] = word
        else:
            for row, word in enumerate(words[:3]):
                grid[top + row][left:left + width] = word
    return grid


def crossword_grid_signature(grid, playable_cells):
    return "|".join(
        "".join(cell if (row, col) in playable_cells else "#" for col, cell in enumerate(line))
        for row, line in enumerate(grid)
    )


def crossword_layout(grid):
    return "|".join("".join("#" if cell == "#" else "." for cell in row) for row in grid)


def valid_crossword_mask(mask):
    size = len(mask)
    covered = set()
    for direction in (0, 1):
        for fixed in range(size):
            line = [mask[fixed][i] if direction == 0 else mask[i][fixed] for i in range(size)]
            start = 0
            while start < size:
                if line[start] == "#":
                    start += 1
                    continue
                end = start
                while end < size and line[end] != "#":
                    end += 1
                if end - start > 5:
                    return False
                if end - start >= 3:
                    covered.update(
                        (fixed, i) if direction == 0 else (i, fixed) for i in range(start, end)
                    )
                start = end
    return covered == {
        (row, col) for row in range(size) for col in range(size) if mask[row][col] == "."
    }


@lru_cache(maxsize=4)
def crossword_layouts(mask):
    size = len(mask)
    variants = set()
    if size == 15:
        groups = []
        for extra in range(4):
            gaps = [0, 1, 1, 0]
            gaps[extra] += 1
            groups.append("#" * gaps[0] + "." * 4 + "#" * gaps[1] + "." * 4
                          + "#" * gaps[2] + "." * 4 + "#" * gaps[3])
        special = "." * 3 + "#" + "." * 5 + "#" + "." * 3 + "##"
        small = ("." * 3 + "#") * 3 + "." * 3
        for selected in range(4):
            for small_column in range(4):
                if small_column == selected:
                    continue
                for other in product(groups, repeat=2):
                    columns = list(other)
                    columns.insert(min(selected, small_column), special if selected < small_column else small)
                    columns.insert(max(selected, small_column), special if selected > small_column else small)
                    variants.add(tuple("#".join(column[row] * 3 for column in columns) for row in range(size)))
    else:
        variants.add(mask)
        for row in range(size):
            for col in range(size):
                if row not in (0, size - 1) and col not in (0, size - 1):
                    continue
                changed = list(mask)
                changed[row] = changed[row][:col] + ("#" if changed[row][col] == "." else ".") + changed[row][col + 1:]
                if valid_crossword_mask(changed):
                    variants.add(tuple(changed))

    transforms = set()
    for variant in variants:
        current = variant
        for _ in range(4):
            transforms.add(current)
            transforms.add(tuple(row[::-1] for row in current))
            current = tuple("".join(row[col] for row in current[::-1]) for col in range(size))
    return tuple(sorted(transforms))


class CrosswordGenerationError(RuntimeError):
    pass


def build_crossword(size, cw_bank, grid_masks, used_words, diff_level, used_grids=None,
                    excluded_words=(), mask_override=None):
    mask = mask_override if mask_override is not None else grid_masks[str(size)]
    slots = []
    for r in range(size):
        c = 0
        while c < size:
            if mask[r][c] != "#":
                start = c
                while c < size and mask[r][c] != "#":
                    c += 1
                if c - start >= 3:
                    slots.append(("A", r, start, c - start))
            c += 1
    for c in range(size):
        r = 0
        while r < size:
            if mask[r][c] != "#":
                start = r
                while r < size and mask[r][c] != "#":
                    r += 1
                if r - start >= 3:
                    slots.append(("D", start, c, r - start))
            r += 1

    clues_map = {}
    bank = {}
    for length_str in ("3", "4", "5"):
        length = int(length_str)
        items = [item for item in cw_bank.get(length_str, []) if item[0] not in excluded_words]
        ranked = list(items)
        ranked.sort(key=lambda x: (
            x[0] in used_words,
            -word_hardness(x[0]) if diff_level >= 4 else word_hardness(x[0])
        ))
        top_slice = ranked[:max(1, len(ranked) // 2)]
        random.shuffle(top_slice)
        ranked[:len(top_slice)] = top_slice
        bank[length] = [w for w, _ in ranked]
        for w, cl in ranked:
            clues_map[w] = cl

    cell_slots = defaultdict(list)
    slot_cells = []
    for si, (d, r, c, length) in enumerate(slots):
        cells = []
        for i in range(length):
            rr = r + (i if d == "D" else 0)
            cc = c + (i if d == "A" else 0)
            cells.append((rr, cc))
            cell_slots[(rr, cc)].append((si, i))
        slot_cells.append(cells)
    playable_cells = {cell for cells in slot_cells for cell in cells}

    def make_hostile_clue(word, literal):
        return f"[Recant] Opposite or misdirection of: {literal} ({len(word)} letters)"

    def finish(grid, assigned):
        num = 1
        across, down = [], []
        slot_lookup = {(slots[i][0], slots[i][1], slots[i][2]): assigned[i] for i in range(len(slots))}
        for r in range(size):
            for c in range(size):
                if grid[r][c] == "#":
                    continue
                starts_a = (c == 0 or grid[r][c - 1] == "#") and (c + 1 < size and grid[r][c + 1] != "#")
                starts_d = (r == 0 or grid[r - 1][c] == "#") and (r + 1 < size and grid[r + 1][c] != "#")
                if starts_a or starts_d:
                    if starts_a and ("A", r, c) in slot_lookup:
                        w = slot_lookup[("A", r, c)]
                        lit = clues_map[w]
                        across.append({"num": num, "row": r, "col": c, "answer": w, "clue": lit, "literalClue": lit, "hostileClue": make_hostile_clue(w, lit)})
                    if starts_d and ("D", r, c) in slot_lookup:
                        w = slot_lookup[("D", r, c)]
                        lit = clues_map[w]
                        down.append({"num": num, "row": r, "col": c, "answer": w, "clue": lit, "literalClue": lit, "hostileClue": make_hostile_clue(w, lit)})
                    num += 1
        used_words.extend(sorted(set(assigned)))
        rows = ["".join(row) for row in grid]
        if used_grids is not None:
            used_grids.append(crossword_grid_signature(rows, playable_cells))
        return {"size": size, "grid": rows, "across": across, "down": down}

    def already_used(grid):
        return used_grids is not None and crossword_grid_signature(grid, playable_cells) in used_grids

    components = rectangular_components(mask) if size == 15 else None
    if components:
        for _ in range(30):
            grid = fill_rectangular_crossword(mask, components, bank, used_words, diff_level)
            if not already_used(grid):
                assigned = ["".join(grid[r][c] for r, c in cells) for cells in slot_cells]
                return finish(grid, assigned)
        raise CrosswordGenerationError("Could not generate a new 15x15 crossword grid")

    for attempt in range(30):
        grid = [list(row) for row in mask]
        all_bits = {L: (1 << len(wlist)) - 1 for L, wlist in bank.items()}
        pos_index = defaultdict(int)
        for L, wlist in bank.items():
            for idx, w in enumerate(wlist):
                for p, ch in enumerate(w):
                    pos_index[(L, p, ch)] |= 1 << idx

        used_in_grid = set()
        used_bits = {length: 0 for length in bank}
        assigned = [None] * len(slots)
        steps = [0]

        def cands_for(si):
            L = slots[si][3]
            res = all_bits[L] & ~used_bits[L]
            for p, (rr, cc) in enumerate(slot_cells[si]):
                ch = grid[rr][cc]
                if ch != ".":
                    res &= pos_index[(L, p, ch)]
                    if not res:
                        return res
            return res

        def bt():
            if all(x is not None for x in assigned):
                return True
            steps[0] += 1
            if steps[0] > 3000:
                return False

            best_si = -1
            best_cands = None
            for si in range(len(slots)):
                if assigned[si] is not None:
                    continue
                cs = cands_for(si)
                if not cs:
                    return False
                if best_cands is None or cs.bit_count() < best_cands.bit_count():
                    best_cands = cs
                    best_si = si
                    if cs.bit_count() == 1:
                        break

            L = slots[best_si][3]
            candidates = best_cands
            for _ in range(min(45, candidates.bit_count())):
                bit = candidates & -candidates
                candidates -= bit
                wi = bit.bit_length() - 1
                w = bank[L][wi]
                prev = []
                for p, (rr, cc) in enumerate(slot_cells[best_si]):
                    prev.append(grid[rr][cc])
                    grid[rr][cc] = w[p]
                assigned[best_si] = w
                used_in_grid.add(w)
                used_bits[L] |= bit

                ok = True
                for rr, cc in slot_cells[best_si]:
                    for nsi, _ in cell_slots[(rr, cc)]:
                        if assigned[nsi] is None and not cands_for(nsi):
                            ok = False
                            break
                    if not ok:
                        break

                if ok and bt():
                    return True

                used_in_grid.remove(w)
                used_bits[L] &= ~bit
                assigned[best_si] = None
                for p, (rr, cc) in enumerate(slot_cells[best_si]):
                    grid[rr][cc] = prev[p]
            return False

        if bt():
            for r in range(size):
                for c in range(size):
                    if grid[r][c] == ".":
                        grid[r][c] = random.choice("AEIOURSTLN")
            if not already_used(grid):
                return finish(grid, assigned)

        for L in bank:
            random.shuffle(bank[L])

    raise CrosswordGenerationError(f"Failed to fill {size}x{size} grid after retries")


def generate_varied_crossword(size, bank, masks, history, level, excluded_words):
    layouts = list(crossword_layouts(tuple(masks[str(size)])))
    last_layout = history["cw_layouts"].get(str(size))
    layouts = [layout for layout in layouts if crossword_layout(layout) != last_layout]
    random.shuffle(layouts)
    if size == 15:
        original_layouts = layouts
        layouts = original_layouts[:6]
        for removed_count in (2, 3):
            for layout in original_layouts[:6]:
                squares = [component for component in rectangular_components(layout)
                           if component[2:] == (3, 3)]
                changed = [list(row) for row in layout]
                for row, col, height, width in random.sample(squares, removed_count):
                    for r in range(row, row + height):
                        changed[r][col:col + width] = "#" * width
                shortened = tuple("".join(row) for row in changed)
                if crossword_layout(shortened) != last_layout:
                    layouts.append(shortened)
    failures = []
    for layout in layouts:
        try:
            puzzle = build_crossword(size, bank, masks, history["cw_words"], level,
                                     history["cw_grids"], excluded_words, layout)
        except CrosswordGenerationError as error:
            failures.append(str(error))
            continue
        history["cw_layouts"][str(size)] = crossword_layout(layout)
        excluded_words.update(
            clue["answer"] for direction in ("across", "down") for clue in puzzle[direction]
        )
        return puzzle
    raise CrosswordGenerationError(
        f"Could not generate a fresh {size}x{size} crossword: " + "; ".join(failures[:3])
    )


def main():
    force = os.environ.get("FORCE_REGEN", "").strip().lower() in ("1", "true", "yes")
    today_archive = ARCHIVE_DIR / f"{TODAY}.json"
    if today_archive.exists() and not force:
        archive = json.loads(today_archive.read_text(encoding="utf-8"))
        if archive.get("date") != TODAY:
            raise ValueError(f"Archive {today_archive} has an incorrect date")
        daily_path = DATA_DIR / "daily.json"
        try:
            daily = json.loads(daily_path.read_text(encoding="utf-8")) if daily_path.exists() else None
        except json.JSONDecodeError:
            print("Daily edition is invalid JSON; restoring it from the archive.")
            daily = None
        if daily and daily.get("date", "") > TODAY:
            raise ValueError("Refusing to replace a future daily edition")
        if daily != archive:
            daily_path.write_text(json.dumps(archive, indent=2), encoding="utf-8")
            print(f"Restored {TODAY} daily edition from its archive.")
        else:
            print(f"Archive for {TODAY} already exists; skipping generation.")
        return

    wordsmith_pool = load_json_pool("wordsmith_pool.json")
    atlas_pool = load_json_pool("atlas_pool.json")
    links_pool = load_json_pool("links_pool.json")
    cw_bank = load_json_pool("crossword_bank.json")

    validate_pools(wordsmith_pool, atlas_pool, links_pool, cw_bank)
    grid_masks = cw_bank["gridMasks"]

    hist = load_history()
    archive_paths = [path for path in sorted(ARCHIVE_DIR.glob("*.json")) if path.stem < TODAY][-365:]
    seed_grids = "cw_grids" not in hist
    seed_layouts = "cw_layouts" not in hist
    hist.setdefault("cw_grids", [])
    hist.setdefault("cw_layouts", {})
    excluded_words = set()
    if seed_grids or seed_layouts or archive_paths:
        for path in archive_paths if seed_grids or seed_layouts else archive_paths[-1:]:
            archived = json.loads(path.read_text(encoding="utf-8"))
            if path == archive_paths[-1]:
                excluded_words.update(
                    clue["answer"]
                    for crossword in archived["crosswords"].values()
                    for direction in ("across", "down")
                    for clue in crossword[direction]
                )
            for crossword in archived["crosswords"].values():
                cells = {
                    (clue["row"] + (offset if direction == "down" else 0),
                     clue["col"] + (offset if direction == "across" else 0))
                    for direction in ("across", "down")
                    for clue in crossword[direction]
                    for offset in range(len(clue["answer"]))
                }
                signature = crossword_grid_signature(crossword["grid"], cells)
                if seed_grids:
                    hist["cw_grids"].append(signature)
                if seed_layouts:
                    hist["cw_layouts"][str(crossword["size"])] = crossword_layout(signature.split("|"))
    lvl = TODAY_DIFF["level"]

    # 1. Wordsmith
    ws_choice = pick_by_difficulty(
        wordsmith_pool,
        hist["wordsmith"],
        lvl,
        score_fn=lambda item: word_hardness(item["word"]),
        key_fn=lambda item: item["word"],
    )
    all_valid_ws = sorted({item["word"] for item in wordsmith_pool})

    # 2. Atlas
    atlas_codes = {country["code"] for country in atlas_pool}
    hist["atlas"] = [code for code in hist["atlas"] if code in atlas_codes]
    atlas_target = pick_by_difficulty(
        atlas_pool,
        hist["atlas"],
        lvl,
        score_fn=lambda c: c["tier"],
        key_fn=lambda c: c["code"],
    )

    # 3. Links
    used_link_puzzles = hist.setdefault("links_puzzles", [])
    links_cats = generate_links_from_pool(links_pool, lvl, set(used_link_puzzles))
    signature = links_puzzle_signature(links_cats)
    used_link_puzzles.append(signature)
    hist["links"] = (hist.get("links") or []) + [c["title"] for c in links_cats]

    # 4. Crosswords
    daily_size = 15 if WEEKDAY == 6 else 13
    cw_daily = generate_varied_crossword(daily_size, cw_bank, grid_masks, hist, lvl, excluded_words)
    cw_midi = generate_varied_crossword(9, cw_bank, grid_masks, hist, lvl, excluded_words)
    cw_mini = generate_varied_crossword(5, cw_bank, grid_masks, hist, lvl, excluded_words)

    # 5. Evil Bitty (completely distinct answers from Normal mode)
    evil_ws_hist = hist.setdefault("evil_wordsmith", [])
    evil_ws_choice = pick_by_difficulty(
        [item for item in wordsmith_pool if item["word"] != ws_choice["word"]],
        evil_ws_hist,
        max(lvl, 4),
        score_fn=lambda item: word_hardness(item["word"]),
        key_fn=lambda item: item["word"],
    )

    evil_atlas_hist = [code for code in hist.setdefault("evil_atlas", []) if code in atlas_codes]
    evil_atlas_target = pick_by_difficulty(
        [c for c in atlas_pool if c["code"] != atlas_target["code"]],
        evil_atlas_hist,
        max(lvl, 4),
        score_fn=lambda c: c["tier"],
        key_fn=lambda c: c["code"],
    )
    hist["evil_atlas"] = evil_atlas_hist

    normal_link_titles = {c["title"] for c in links_cats}
    normal_link_words = {w for c in links_cats for w in c["words"]}
    evil_links_pool = [
        c for c in links_pool
        if c["title"] not in normal_link_titles and not (set(c["words"]) & normal_link_words)
    ]
    used_evil_links = hist.setdefault("evil_links_puzzles", [])
    evil_links_cats = generate_links_from_pool(evil_links_pool, max(lvl, 4), set(used_evil_links))
    used_evil_links.append(links_puzzle_signature(evil_links_cats))

    evil_excluded_words = {
        clue["answer"]
        for cw in (cw_daily, cw_midi, cw_mini)
        for direction in ("across", "down")
        for clue in cw[direction]
    }
    evil_hist = {
        "cw_words": list(hist["cw_words"]),
        "cw_grids": list(hist["cw_grids"]),
        "cw_layouts": dict(hist.get("evil_cw_layouts", {})),
    }
    evil_cw_daily = generate_varied_crossword(daily_size, cw_bank, grid_masks, evil_hist, max(lvl, 4), evil_excluded_words)
    evil_cw_midi = generate_varied_crossword(9, cw_bank, grid_masks, evil_hist, max(lvl, 4), evil_excluded_words)
    evil_cw_mini = generate_varied_crossword(5, cw_bank, grid_masks, evil_hist, max(lvl, 4), evil_excluded_words)
    hist["evil_cw_layouts"] = evil_hist["cw_layouts"]

    hist["cw_words"] = hist["cw_words"][-2000:]
    hist["cw_grids"] = hist["cw_grids"][-1095:]
    hist["links"] = hist["links"][-2000:]
    hist["links_puzzles"] = hist["links_puzzles"][-365:]
    hist["evil_links_puzzles"] = hist["evil_links_puzzles"][-365:]

    payload = {
        "date": TODAY,
        "difficulty": TODAY_DIFF,
        "wordsmith": {
            "answer": ws_choice["word"],
            "validWords": all_valid_ws,
        },
        "links": {"categories": links_cats},
        "crosswords": {"mini": cw_mini, "midi": cw_midi, "daily": cw_daily},
        "atlas": {"target": atlas_target, "countries": atlas_pool},
        "evil": {
            "wordsmith": {
                "answer": evil_ws_choice["word"],
                "validWords": all_valid_ws,
            },
            "links": {"categories": evil_links_cats},
            "crosswords": {"mini": evil_cw_mini, "midi": evil_cw_midi, "daily": evil_cw_daily},
            "atlas": {"target": evil_atlas_target, "countries": atlas_pool},
        },
    }

    (DATA_DIR / "daily.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    today_archive.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    save_history(hist)

    print(
        f"Generated {TODAY_DIFF['label']} puzzles for {TODAY} | "
        f"Pools remaining: Wordsmith={len(wordsmith_pool) - len(hist['wordsmith'])}, "
        f"Atlas={len(atlas_pool) - len(hist['atlas'])}, "
        f"Links={len(links_pool) - len(hist['links'])}"
    )


if __name__ == "__main__":
    main()
