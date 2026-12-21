# AAMORA AI dataset preparation and validation

Before training, build a **private, reviewed** dataset. Do not use real user conversations, personal information, private messages, confidential business data, or copyrighted content unless you have the necessary rights and permissions.

## Required JSONL format

One object per line, UTF-8:

```json
{"prompt":"বাংলায় AAMORA কী?","response":"আপনার যাচাইকৃত AAMORA পরিচিতি এখানে লিখুন।"}
{"prompt":"Explain the feature in English.","response":"Write a verified answer here."}
```

Use your own verified answers. The examples above are schema illustrations only and are not a ready-made training corpus.

## Recommended curation workflow

1. Write questions users actually ask, across Bangla, Banglish and English.
2. Write or approve each answer using authoritative product documentation.
3. Remove duplicates, contradictions, secrets, personal data and unlicensed material.
4. Keep a separate held-out evaluation set; do not train on it.
5. Run the validator before attaching the dataset to Kaggle.
6. Record dataset version, owner, source/licence, reviewer and date outside the public repository.

## Run the validator

```bash
python training/kaggle/validate_dataset.py /path/to/train.jsonl --min-examples 10
```

Exit code 0 means structural checks passed. It does **not** mean the answers are correct or that the dataset is legally cleared. The validator never uploads, edits or prints dataset contents.

## Quality guidance

- Prefer clear, correct, concise answers over volume.
- Include diverse phrasings and language variants without duplicating the same answer excessively.
- Mark uncertain facts and avoid training the model to invent answers.
- Keep evaluation examples separate from training examples.
- A tiny dataset is only a pipeline smoke test, not enough to make a capable general assistant.


## Held-out evaluation set

Create a separate eval.jsonl file; never reuse evaluation rows in train.jsonl. Each line must contain a non-empty prompt, a human-reviewed reference, and an optional language label (bn, banglish, en). The eval.jsonl.example file is schema only. Replace its placeholder references with verified answers before evaluating. See EVALUATION.md for the base-versus-adapter comparison workflow.
