"""Gather the app and the files it shares with the repository into one folder to publish.

python3 app/build.py OUTPUT_FOLDER
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKILLS = ROOT / ".claude/skills"


def main():
    out = Path(sys.argv[1])
    (out / "skills").mkdir(parents=True, exist_ok=True)
    for name in ("index.html", "app.css", "app.js", "questions.js", "upload.js", "portal.js", "sheet.js", "engine.js"):
        shutil.copy(ROOT / "app" / name, out / name)
    shutil.copytree(ROOT / "app/lib", out / "lib", ignore=shutil.ignore_patterns("*.md"), dirs_exist_ok=True)
    shutil.copy(ROOT / "tax_engine/rules/2026-27.json", out / "rules-2026-27.json")
    shutil.copy(ROOT / "examples/sample_foreign_rsu.json", out / "example.json")
    for folder in sorted(SKILLS.iterdir()):
        shutil.copy(folder / "SKILL.md", out / "skills" / f"{folder.name}.txt")
    shutil.copy(SKILLS / "calculate-tax/profile-format.md", out / "skills/profile-format.txt")


if __name__ == "__main__":
    main()
