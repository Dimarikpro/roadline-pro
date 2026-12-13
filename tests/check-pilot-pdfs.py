"""Check actual Chromium PDF text, page size and glyph bounds against the browser preview."""
import json
import re
import sys
import unicodedata
from pathlib import Path

import pdfplumber
from pypdf import PdfReader


def compact(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))


for case in json.loads(sys.stdin.buffer.read().decode("utf-8")):
    path = Path(sys.argv[1]) / (case["id"] + ".pdf")
    reader = PdfReader(path)
    assert reader.metadata.title == case["title"], path.name
    with pdfplumber.open(path) as pdf:
        count = len(pdf.pages)
        assert count >= 2 if case["pages"] == "multiple" else count == case["pages"], (path.name, count)
        extracted = []
        for page in pdf.pages:
            assert abs(page.width - 595.28) < 1 and abs(page.height - 841.89) < 1, path.name
            assert page.chars, (path.name, "blank page")
            # Chromium can round CSS coordinates differently across platforms.
            assert all(40 <= c["x0"] <= c["x1"] <= page.width - 40
                       and 32 <= c["top"] <= c["bottom"] <= page.height - 32
                       for c in page.chars), (path.name, "outside printable body")
            extracted.append(page.extract_text() or "")
        text = compact(" ".join(extracted))
        assert all(compact(word) not in text + compact(str(reader.metadata))
                   for word in case["forbidden"]), (path.name, "private marker")
        assert text == compact(case["content"]), (path.name, "PDF differs from preview")
        print(f"{path.name}: {count} A4 page(s), complete text, bounds and privacy passed")
