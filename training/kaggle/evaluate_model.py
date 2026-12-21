#!/usr/bin/env python3
"""Evaluate an AAMORA model on a held-out JSONL file.

Each row: {"prompt":"...", "reference":"...", "language":"bn|banglish|en"}.
Reports exact match and token F1. These lexical scores do not prove factuality,
safety, reasoning quality, or human preference.
"""
from __future__ import annotations
import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

SYSTEM_PROMPT = (
    "You are AAMORA AI, a helpful assistant. Reply in the user's language. "
    "Be accurate, and clearly say when you do not know."
)

def normalize(text: str) -> str:
    return " ".join(text.casefold().split())

def tokens(text: str) -> list[str]:
    return re.findall(r"\w+", normalize(text), flags=re.UNICODE)

def token_f1(prediction: str, reference: str) -> float:
    predicted, expected = tokens(prediction), tokens(reference)
    if not predicted and not expected:
        return 1.0
    if not predicted or not expected:
        return 0.0
    overlap = sum((Counter(predicted) & Counter(expected)).values())
    precision, recall = overlap / len(predicted), overlap / len(expected)
    return 2 * precision * recall / (precision + recall) if precision + recall else 0.0

def load_examples(path: Path, limit: int | None) -> list[dict[str, str]]:
    if not path.is_file():
        raise FileNotFoundError(f"Evaluation file not found: {path}")
    examples: list[dict[str, str]] = []
    with path.open("r", encoding="utf-8") as stream:
        for line_no, raw in enumerate(stream, 1):
            if not raw.strip():
                continue
            try:
                item: Any = json.loads(raw)
            except json.JSONDecodeError as exc:
                raise ValueError(f"Line {line_no}: invalid JSON ({exc.msg})") from exc
            if not isinstance(item, dict):
                raise ValueError(f"Line {line_no}: each row must be an object")
            prompt, reference = item.get("prompt"), item.get("reference")
            language = item.get("language", "other")
            if not isinstance(prompt, str) or not prompt.strip():
                raise ValueError(f"Line {line_no}: prompt must be a non-empty string")
            if not isinstance(reference, str) or not reference.strip():
                raise ValueError(f"Line {line_no}: reference must be a non-empty string")
            if not isinstance(language, str):
                raise ValueError(f"Line {line_no}: language must be a string")
            examples.append({
                "prompt": prompt.strip(),
                "reference": reference.strip(),
                "language": language.strip().lower() or "other",
            })
            if limit is not None and len(examples) >= limit:
                break
    if not examples:
        raise ValueError("Evaluation dataset has no usable examples.")
    return examples

def summarize(rows: list[dict[str, Any]]) -> dict[str, Any]:
    count = len(rows)
    return {
        "examples": count,
        "exact_match_rate": round(sum(bool(r["exact_match"]) for r in rows) / count, 4) if count else 0.0,
        "mean_token_f1": round(sum(float(r["token_f1"]) for r in rows) / count, 4) if count else 0.0,
    }

def build_metrics(rows: list[dict[str, Any]]) -> dict[str, Any]:
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        groups[row["language"]].append(row)
    return {
        "overall": summarize(rows),
        "by_language": {key: summarize(groups[key]) for key in sorted(groups)},
        "metric_note": "Lexical overlap only; not a measure of factual correctness, safety, instruction following, or human preference.",
    }

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", required=True, type=Path)
    parser.add_argument("--model-id", default="Qwen/Qwen2.5-0.5B-Instruct")
    parser.add_argument("--adapter", type=Path, default=None)
    parser.add_argument("--predictions-out", required=True, type=Path)
    parser.add_argument("--metrics-out", required=True, type=Path)
    parser.add_argument("--max-new-tokens", type=int, default=192)
    parser.add_argument("--max-input-tokens", type=int, default=1024)
    parser.add_argument("--max-examples", type=int, default=None)
    args = parser.parse_args()
    if args.max_new_tokens < 1 or args.max_input_tokens < 1:
        parser.error("token limits must be positive")
    if args.max_examples is not None and args.max_examples < 1:
        parser.error("--max-examples must be positive")
    if args.adapter is not None and not args.adapter.is_dir():
        parser.error(f"adapter directory does not exist: {args.adapter}")
    try:
        examples = load_examples(args.dataset, args.max_examples)
    except (OSError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    try:
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer
        if args.adapter is not None:
            from peft import PeftModel
    except ImportError as exc:
        print("Missing dependencies. Install torch, transformers, accelerate, and peft for adapter evaluation.", file=sys.stderr)
        print(str(exc), file=sys.stderr)
        return 2

    print(f"Loading base model: {args.model_id}")
    tokenizer = AutoTokenizer.from_pretrained(args.model_id, use_fast=True)
    if tokenizer.pad_token_id is None and tokenizer.eos_token_id is not None:
        tokenizer.pad_token = tokenizer.eos_token
    model = AutoModelForCausalLM.from_pretrained(args.model_id, torch_dtype="auto", device_map="auto")
    if args.adapter is not None:
        print(f"Loading LoRA adapter: {args.adapter}")
        model = PeftModel.from_pretrained(model, str(args.adapter))
    model.eval()

    results: list[dict[str, Any]] = []
    for index, example in enumerate(examples, 1):
        messages = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": example["prompt"]},
        ]
        if getattr(tokenizer, "chat_template", None):
            input_ids = tokenizer.apply_chat_template(
                messages, tokenize=True, add_generation_prompt=True, return_tensors="pt"
            ).to(model.device)
            attention_mask = torch.ones_like(input_ids)
        else:
            encoded = tokenizer(
                f"System: {SYSTEM_PROMPT}\nUser: {example['prompt']}\nAssistant:",
                return_tensors="pt", truncation=True, max_length=args.max_input_tokens,
            )
            input_ids = encoded["input_ids"].to(model.device)
            attention_mask = encoded["attention_mask"].to(model.device)
        if input_ids.shape[-1] > args.max_input_tokens:
            input_ids = input_ids[:, -args.max_input_tokens:]
            attention_mask = attention_mask[:, -args.max_input_tokens:]
        with torch.inference_mode():
            output = model.generate(
                input_ids=input_ids,
                attention_mask=attention_mask,
                max_new_tokens=args.max_new_tokens,
                do_sample=False,
                pad_token_id=tokenizer.pad_token_id or tokenizer.eos_token_id,
                eos_token_id=tokenizer.eos_token_id,
            )
        prediction = tokenizer.decode(output[0, input_ids.shape[-1]:], skip_special_tokens=True).strip()
        reference = example["reference"]
        row = {
            "language": example["language"],
            "prompt": example["prompt"],
            "reference": reference,
            "prediction": prediction,
            "exact_match": normalize(prediction) == normalize(reference),
            "token_f1": round(token_f1(prediction, reference), 4),
        }
        results.append(row)
        print(f"[{index}/{len(examples)}] {example['language']}: token F1={row['token_f1']:.3f}")

    metrics = {
        "model_id": args.model_id,
        "adapter": str(args.adapter) if args.adapter is not None else None,
        "dataset": str(args.dataset),
        "max_new_tokens": args.max_new_tokens,
        **build_metrics(results),
    }
    args.predictions_out.parent.mkdir(parents=True, exist_ok=True)
    args.metrics_out.parent.mkdir(parents=True, exist_ok=True)
    with args.predictions_out.open("w", encoding="utf-8") as stream:
        for row in results:
            stream.write(json.dumps(row, ensure_ascii=False) + "\n")
    args.metrics_out.write_text(json.dumps(metrics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(metrics["overall"], indent=2))
    print(f"Predictions: {args.predictions_out}")
    print(f"Metrics: {args.metrics_out}")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
