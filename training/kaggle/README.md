# AAMORA AI — Free Kaggle training

This is the first no-cost training experiment for AAMORA AI. It uses a small open-weight starter model and LoRA fine-tuning on a private, reviewed dataset. It does not train a foundation model from scratch.

## Recommended path: Kaggle GPU

1. Open [Kaggle Code](https://www.kaggle.com/code) and create a new Notebook.
2. Import `aamora_kaggle_lora.ipynb` from this repository (or upload it).
3. In Notebook options, select a GPU accelerator if your account currently has free GPU quota.
4. Create a **private Kaggle Dataset** containing `train.jsonl`, then attach it to the notebook.
5. Run the notebook cells in order. Download `aamora-lora-adapter.zip` from the notebook Output panel.

Kaggle free GPU availability, accelerator type and usage quotas are controlled by Kaggle and can change. Sessions are temporary and are not an always-on API server. No GPU is booked and no payment is initiated by this repository.

## Dataset format

One JSON object per line, with two string fields:

```json
{"prompt":"বাংলায় AAMORA কী?","response":"AAMORA হলো ..."}
{"prompt":"What is AAMORA AI?","response":"AAMORA AI is ..."}
```

Start with at least 10 reviewed examples for a smoke test; a useful model requires a much larger, diverse, high-quality dataset and careful evaluation. Do not upload private user messages, personal data, confidential information, or copyrighted material unless you have the rights and permissions to use it for training. Do not treat unreviewed GPT/Gemini/Claude outputs as ground truth; teacher-generated data must comply with provider terms and be reviewed.

## Starter model

Default: `Qwen/Qwen2.5-0.5B-Instruct`. Check the model card and Apache-2.0 license terms before use. The notebook saves a **LoRA adapter**, not a standalone model. The adapter must be paired with the exact base model version.

## What this does / does not do

- Does: run a first free-GPU LoRA experiment and export an adapter artifact.
- Does not: train a foundation model from scratch, create a permanent GPU server, deploy a public inference endpoint, set Supabase secrets, or make the AAMORA app's AI chat live.
- Next: evaluate the adapter on a held-out Bangla/Banglish/English test set, compare it with the base model, then decide whether to merge/quantize and host it. A persistent public API requires a separately available always-on host; Kaggle is not that host.

Never commit Kaggle credentials, Hugging Face tokens, model-server keys, or private datasets to this repository.


## Held-out evaluation and comparison

After training and extracting the adapter, prepare a separate private eval.jsonl using prompt, reference, and optional language (bn, banglish, en). Do not reuse training rows. See EVALUATION.md and eval.jsonl.example. The evaluator compares the starter base model with the LoRA adapter on the same test prompts. Its exact-match and token-F1 scores are lexical diagnostics only; manually review saved answers for factuality, completeness, and language quality.
