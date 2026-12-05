"""Add missing HSK 2026 headwords from the CC BY-SA 4.0 CVDICT snapshot."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
import unicodedata


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "assets/data"
ARCHIVE = DATA / "tang-thu-cac"
SOURCE_REVISION = "c379d909e308343a247e51619f7839a2060a271c"
SOURCE_SHA256 = "4dde4b204193efa9c192d7f7daeab1bb579c8ccd7c41ed90d1b6caee22ba0948"
OUTPUT = ARCHIVE / "hsk-2026-dictionary-additions.json"
ENTRY = re.compile(r"^\S+\s+(\S+)\s+\[([^\]]+)\]\s+/(.+)/$")
HAN = re.compile(r"[\u3400-\u9fff\U00020000-\U000323af]")
TONE = {"1": "\u0304", "2": "\u0301", "3": "\u030c", "4": "\u0300"}
EDITORIAL = {
    "新媒体": ("xīn méitǐ", "truyền thông mới, nhất là các phương tiện truyền thông số"),
    "新能源": ("xīn néngyuán", "nguồn năng lượng mới, như năng lượng mặt trời và năng lượng gió"),
    "不予": ("bù yǔ", "không cấp; không chấp thuận hoặc không áp dụng (thường dùng trong văn bản)"),
    "精彩纷呈": ("jīngcǎi fēnchéng", "nhiều tiết mục hoặc nội dung đặc sắc nối tiếp nhau"),
    "居于": ("jūyú", "ở vào một vị trí, thứ hạng hoặc trạng thái"),
    "口哨儿": ("kǒushàor", "tiếng huýt sáo"),
    "来之不易": ("láizhībùyì", "khó khăn mới có được; chẳng dễ mà đạt được"),
    "两翼": ("liǎng yì", "hai cánh; hai bên sườn (của đội hình hoặc một khu vực)"),
    "上半场": ("shàng bànchǎng", "hiệp đầu; nửa đầu trận đấu hoặc buổi biểu diễn"),
    "下半场": ("xià bànchǎng", "hiệp sau; nửa sau trận đấu hoặc buổi biểu diễn"),
    "压轴": ("yāzhòu", "tiết mục áp chót trong hí khúc truyền thống; thường dùng để chỉ phần nổi bật ở cuối chương trình"),
    "夺冠": ("duóguàn", "đoạt cúp; giành chức vô địch"),
}


def marked_syllable(token):
    match = re.fullmatch(r"([a-züv:]+)([0-5])", token, flags=re.I)
    if not match:
        return token
    letters, tone = match.groups()
    letters = letters.replace("u:", "ü").replace("U:", "Ü").replace("v", "ü").replace("V", "Ü")
    plain = letters.lower()
    if tone not in TONE:
        return letters
    positions = [i for i, ch in enumerate(plain) if ch in "aeiouü"]
    if not positions:
        positions = [i for i, ch in enumerate(plain) if ch in "mn"]
    if not positions:
        return token
    for favored in ("a", "e", "ou"):
        if favored in plain:
            positions = [plain.index(favored)]
            break
    at = positions[-1] + 1
    return unicodedata.normalize("NFC", letters[:at] + TONE[tone] + letters[at:])


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def key(value):
    return unicodedata.normalize("NFKC", value).strip()


def build(source):
    raw = source.read_bytes()
    if sha256(raw).hexdigest() != SOURCE_SHA256:
        raise SystemExit(f"Use the CVDICT snapshot at commit {SOURCE_REVISION}.")

    existing = {
        key(entry["hanzi"])
        for path in (DATA / "all.json", ARCHIVE / "standard-hanzi-8105-additions.json")
        for entry in read_json(path)
    }
    levels = {}
    for row in read_json(ARCHIVE / "hsk-2026-levels.json")["words"]:
        hanzi = key(row["normalized"])
        if HAN.search(hanzi):
            levels.setdefault(hanzi, row["level"])
    missing = dict((word, level) for word, level in levels.items() if word not in existing)
    matches = {}
    for line in raw.decode("utf-8-sig").splitlines():
        match = ENTRY.fullmatch(line)
        if not match:
            continue
        simplified, reading, definitions = match.groups()
        simplified = key(simplified)
        if simplified not in missing:
            continue
        meanings = [unicodedata.normalize("NFC", text).strip() for text in definitions.split("/")]
        meanings = [text for text in meanings if text and not re.match(r"^(?:CL|classifier):", text, re.I)]
        if not meanings:
            continue
        pinyin = " ".join(marked_syllable(part) for part in reading.split())
        senses = matches.setdefault(simplified, {}).setdefault(pinyin, [])
        senses.extend(text for text in meanings if text not in senses)

    items = []
    for hanzi, level in missing.items():
        if hanzi in EDITORIAL:
            pinyin, meaning = EDITORIAL[hanzi]
            items.append({"hanzi": hanzi, "hsk2026": level, "editorial": True,
                          "readings": [{"pinyin": pinyin, "meaning_vi": meaning}]})
            continue
        if hanzi not in matches:
            continue
        readings = [{"pinyin": pinyin, "meaning_vi": "; ".join(senses)}
                    for pinyin, senses in matches[hanzi].items()]
        items.append({"hanzi": hanzi, "hsk2026": level, "readings": readings})
    return {
        "source": "CVDICT – Phong Phan (adapted from CC-CEDICT)",
        "sourceUrl": f"https://github.com/ph0ngp/CVDICT/blob/{SOURCE_REVISION}/CVDICT.u8",
        "license": "https://creativecommons.org/licenses/by-sa/4.0/",
        "changes": "Selected missing HSK 2026 headwords, kept simplified forms, converted numeric pinyin to tone marks, grouped meanings by reading.",
        "coverage": {
            "uniqueHeadwords": len(levels),
            "alreadyPresent": len(levels) - len(missing),
            "addedByLevel": dict(Counter(str(entry["hsk2026"]) for entry in items)),
            "editorial": sum(item.get("editorial", False) for item in items),
            "stillMissing": sorted(set(missing) - {item["hanzi"] for item in items}),
        },
        "items": items,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cvdict", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    result = build(args.cvdict)
    serialized = json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n"
    if args.check:
        if OUTPUT.read_text(encoding="utf-8") != serialized:
            raise SystemExit("The dictionary additions file is out of date.")
    else:
        OUTPUT.write_text(serialized, encoding="utf-8", newline="\n")
    print(f"Dictionary: {len(result['items'])} additions, "
          f"{len(result['coverage']['stillMissing'])} unmatched headwords.")
