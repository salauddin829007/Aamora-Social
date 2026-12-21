#!/usr/bin/env python3
"""Compare a base model and its LoRA adapter on the exact same held-out set."""
from __future__ import annotations
import argparse
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", required=True, type=Path)
    parser.add_argument("--base-model", default="Qwen/Qwen2.5-0.5B-Instruct")
    parser.add_argument("--adapter", required=True, type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path("aamora-eval-comparison"))
    parser.add_argument("--max-new-tokens", type=int, default=192)
    parser.add_argument("--max-examples", type=int, default=None)
    args = parser.parse_args()
    if not args.adapter.is_dir():
        parser.error(f"adapter directory does not exist: {args.adapter}")
    if not args.dataset.is_file():
        parser.error(f"evaluation dataset does not exist: {args.dataset}")

    args.output_dir.mkdir(parents=True, exist_ok=True)
    evaluator = Path(__file__).with_name("evaluate_model.py")
    reports: dict[str, dict[str, Any]] = {}
    for label, adapter in (("base", None), ("fine_tuned", args.adapter)):
        predictions = args.output_dir / f"{label}_predictions.jsonl"
        metrics_path = args.output_dir / f"{label}_metrics.json"
        command = [
            sys.executable, str(evaluator),
            "--dataset", str(args.dataset),
            "--model-id", args.base_model,
            "--predictions-out", str(predictions),
            "--metrics-out", str(metrics_path),
            "--max-new-tokens", str(args.max_new_tokens),
        ]
        if args.max_examples is not None:
            command.extend(["--max-examples", str(args.max_examples)])
        if adapter is not None:
            command.extend(["--adapter", str(adapter)])
        print(f"\n=== Evaluating {label} model ===", flush=True)
        subprocess.run(command, check=True)
        reports[label] = json.loads(metrics_path.read_text(encoding="utf-8"))

    base, tuned = reports["base"], reports["fine_tuned"]
    comparison: dict[str, Any] = {
        "base_model": args.base_model,
        "adapter": str(args.adapter),
        "base_overall": base["overall"],
        "fine_tuned_overall": tuned["overall"],
        "delta": {
            "exact_match_rate": round(tuned["overall"]["exact_match_rate"] - base["overall"]["exact_match_rate"], 4),
            "mean_token_f1": round(tuned["overall"]["mean_token_f1"] - base["overall"]["mean_token_f1"], 4),
        },
        "by_language": {},
        "interpretation": "Positive lexical-metric deltas mean closer wording overlap on this held-out set, not proven factual or safety improvement. Review predictions manually.",
    }
    languages = sorted(set(base["by_language"]) | set(tuned["by_language"]))
    for language in languages:
        before = base["by_language"].get(language, {})
        after = tuned["by_language"].get(language, {})
        comparison["by_language"][language] = {
            "base": before,
            "fine_tuned": after,
            "token_f1_delta": round(after.get("mean_token_f1", 0.0) - before.get("mean_token_f1", 0.0), 4),
            "exact_match_delta": round(after.get("exact_match_rate", 0.0) - before.get("exact_match_rate", 0.0), 4),
        }
    report_path = args.output_dir / "comparison.json"
    report_path.write_text(json.dumps(comparison, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("\nAAMORA AI — base vs fine-tuned")
    print("Model:", args.base_model)
    print(f"{'Metric':<22} {'Base':>10} {'Fine-tuned':>12} {'Delta':>10}")
    for key, label in (("exact_match_rate", "Exact match rate"), ("mean_token_f1", "Mean token F1")):
        before, after = base["overall"][key], tuned["overall"][key]
        print(f"{label:<22} {before:>10.4f} {after:>12.4f} {after-before:>+10.4f}")
    print("\nBy language:")
    for language, scores in comparison["by_language"].items():
        print(f"{language}: base F1={scores['base'].get('mean_token_f1', 0):.4f}, fine-tuned F1={scores['fine_tuned'].get('mean_token_f1', 0):.4f}, delta={scores['token_f1_delta']:+.4f}")
    print("\nComparison report:", report_path)
    print(comparison["interpretation"])
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
