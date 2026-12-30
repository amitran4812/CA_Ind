"""python3 -m tax_engine PROFILE.json [-o REPORT.md]"""
import argparse
import json
import sys
from pathlib import Path

from .compute import run
from .model import ProfileError
from .report import render

REPO = Path(__file__).resolve().parent.parent


def main():
    ap = argparse.ArgumentParser(prog="tax_engine", description="Estimate Indian income tax from a profile file.")
    ap.add_argument("profile")
    ap.add_argument("-o", "--output", help="write the report here instead of printing it")
    args = ap.parse_args()
    if args.output and Path(args.output).resolve().is_relative_to(REPO):
        sys.exit("Refusing to write a personal report inside the code repository, which is public. Choose another folder.")
    try:
        text = render(run(json.loads(Path(args.profile).read_text())))
    except ProfileError as e:
        sys.exit(f"Profile problem: {e}")
    except KeyError as e:
        sys.exit(f"Profile problem: missing field {e}")
    if args.output:
        Path(args.output).write_text(text)
    else:
        print(text)


if __name__ == "__main__":
    main()
