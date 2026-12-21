# AAMORA AI — held-out evaluation

This stage compares the starter base model with its LoRA adapter using exactly the same held-out prompts.

## 1. Prepare a separate evaluation file

Create an eval.jsonl file with one JSON object per line:
- prompt: the question sent to the model
- reference: a human-reviewed ideal answer
- language: bn, banglish, or en

The eval.jsonl.example file is only a schema template. Replace every reference with a correct answer from approved product documentation. It is not a real test set. Never put evaluation examples in train.jsonl.

Keep this file private. Do not include private user chats, personal data, secrets, confidential material, or material you do not have permission to use.

## 2. Install dependencies

    pip install -U torch transformers peft accelerate

## 3. Evaluate the base model

    python training/kaggle/evaluate_model.py \
      --dataset /path/to/eval.jsonl \
      --model-id Qwen/Qwen2.5-0.5B-Instruct \
      --predictions-out results/base_predictions.jsonl \
      --metrics-out results/base_metrics.json

## 4. Compare base vs fine-tuned

First extract the downloaded LoRA adapter archive. Keep it paired with the exact base model used during training.

    python training/kaggle/compare_models.py \
      --dataset /path/to/eval.jsonl \
      --base-model Qwen/Qwen2.5-0.5B-Instruct \
      --adapter /path/to/aamora-qwen25-05b-lora \
      --output-dir results/aamora-comparison

The script writes comparison.json, predictions, and per-model metrics. Models are evaluated sequentially, so both model copies do not need to be resident on the GPU at once.

## 5. Read the result correctly

The scripts report exact-match rate and token F1 overall and by language. These are lexical-overlap diagnostics; they do not prove factual accuracy, reasoning ability, safety, instruction-following, or user satisfaction. Human-review saved predictions for correctness, completeness, language quality, refusal behavior, and hallucinations.

Do not choose a model solely because one score is higher. A fine-tuned adapter can overfit or make general answers worse. Keep the base model as a fallback if the adapter does not clearly improve relevant tasks.

## Limitations

- The evaluation scripts do not train or host a model.
- They do not send prompts to a third-party AI API; inference runs through the downloaded Hugging Face model locally in the selected environment.
- The adapter must be paired with its exact base model.
- Kaggle GPU availability and session limits vary; Kaggle is not a persistent public inference server.
- No AAMORA model has been trained or evaluated until private datasets are supplied and the notebook/scripts are run.
