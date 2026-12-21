#!/usr/bin/env python3
"""Validate an AAMORA AI prompt/response JSONL training dataset.

Usage:
  python validate_dataset.py /path/to/train.jsonl
  python validate_dataset.py /path/to/train.jsonl --min-examples 10

Expected schema: one JSON object per line with non-empty string fields
"prompt" and "response". This tool does not upload or modify the dataset.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path


def normalized_hash(prompt: str, response: str) -> str:
    text = " ".join((prompt + "\n" + response).casefold().split())
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--min-examples", type=int, default=10)
    args = parser.parse_args()

    if not args.dataset.is_file():
        print(f"ERROR: file not found: {args.dataset}", file=sys.stderr)
        return 2

    seen: dict[str, int] = {}
    valid = 0
    duplicates = []
    errors = []
    prompt_chars = []
    response_chars = []

    with args.dataset.open("r", encoding="utf-8") as stream:
        for line_no, raw in enumerate(stream, 1):
            if not raw.strip():
                continue
            try:
                item = json.loads(raw)
            except json.JSONDecodeError as exc:
                errors.append(f"line {line_no}: invalid JSON ({exc.msg})")
                continue
            if not isinstance(item, dict):
                errors.append(f"line {line_no}: each row must be a JSON object")
                continue
            prompt, response = item.get("prompt"), item.get("response")
            if not isinstance(prompt, str) or not isinstance(response, str):
                errors.append(f"line {line_no}: prompt and response must both be strings")
                continue
            prompt, response = prompt.strip(), response.strip()
            if not prompt or not response:
                errors.append(f"line {line_no}: prompt and response cannot be empty")
                continue
            key = normalized_hash(prompt, response)
            if key in seen:
                duplicates.append((line_no, seen[key]))
            else:
                seen[key] = line_no
            valid += 1
            prompt_chars.append(len(prompt))
            response_chars.append(len(response))

    print(f"Valid examples: {valid}")
    print(f"Exact normalized duplicates: {len(duplicates)}")
    print(f"Validation errors: {len(errors)}")
    if valid:
        print(f"Average prompt characters: {sum(prompt_chars) / valid:.1f}")
        print(f"Average response characters: {sum(response_chars) / valid:.1f}")
    for line_no, first_line in duplicates[:20]:
        print(f"WARNING: duplicate at line {line_no} (first seen at line {first_line})")
    for error in errors[:50]:
        print(f"ERROR: {error}")

    if valid < args.min_examples:
        print(f"ERROR: need at least {args.min_examples} valid examples for this run.")
        errors.append("too few valid examples")
    if duplicates:
        print("WARNING: review duplicates; repeated examples can bias training.")
    print("Reminder: this validator cannot verify factual accuracy, licensing, consent, or data quality.")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
