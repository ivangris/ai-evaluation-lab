# Recording the Alder Bay experiment

This page documents the original, completed recording. For a new run with your CSV or your own installed model, follow the [local tutorial](../README.md#local-tutorial). The local app keeps your session separate from this benchmark.

The public site reads saved data. Running the local scripts is a separate research step. The 1,000-row arithmetic exercise is simulated and never enters this workflow.

## Before scoring

1. Read the [reference policy](LABELING.md). Review the 30 synthetic texts, proposed labels and reasons together by ID. Resolve each disagreement with the reviewer and update `data/labels.json` before approval. Keep the 18 development cases and 12 held-out cases fixed.
2. Freeze both approaches. The inclusive **score ≥ 50** rule is specified before scoring. Any later slider changes are educational sensitivity analyses. Selecting a cutoff from observed test results would adapt the experiment to those cases. A new evaluation would require fresh unseen cases.
3. Only after the reviewer explicitly approves the current labels, run the following command from the project root with Node 22.

```sh
node scripts/approve.mjs --confirm
```

This records a timestamp and SHA-256 fingerprints of the requests, labels, policy and [workflow source](../scripts/workflow.mjs) in `data/approval.json`. The workflow source includes the keyword pattern, model tag, prompt, schema, threshold and generation options. The fingerprints detect accidental changes. They do not authenticate the reviewer.

## Collect the two runs

Use the local Ollama service with the `gemma3:4b` GGUF model already installed. The recorder checks the local inventory and version, disables redirects, and contacts only the loopback service. It cannot download models. Run one recorder at a time.

```sh
node scripts/record.mjs
```

Each classifier receives only a request's text. The script validates labels separately, discards them and the split designation, and keeps the ID outside the model call for joining later.

* **Keyword baseline.** A case-insensitive whole-word pattern emits 100 on any match and 0 otherwise. Terms include urgent, emergency, fire, smoke, gas, flood, sinkhole, spark, injury, trapped, live wire, downed wire, sewage, burst and collapse. The source specifies the supported inflections. The rule ignores negation. A score of 100 represents a match, with no probability interpretation.
* **Local LLM.** Each [chat request](https://docs.ollama.com/api/chat) starts fresh with the policy and a single text. The [structured output](https://docs.ollama.com/capabilities/structured-outputs) must contain exactly one integer field, `urgency`, from 0 through 100. The saved `score` is that value without modification. Temperature 0, seed 42 and a 64-token cap reduce variation. Different runtimes and hardware can still produce different results. The score measures the model's urgency judgment. Calibration would require independent evidence about observed frequencies at each score.

The recorder checkpoints each validated reply in `.recording-progress.json`. A malformed reply or interruption stops collection without filling in missing scores. Resume with the same command after resolving the error. The recorder checks the approval, model digest, server version, ID order and score range before reusing any work. Preserve a mismatched checkpoint for investigation. Avoid altering the rules and resuming a partially observed test.

Only two completed runs replace the empty `runs` array in `data/recordings.json`. Each contains the timestamp, threshold, approval metadata and ID–score pairs. The LLM run also records the model tag, [digest](https://docs.ollama.com/api/tags) and Ollama version. The recorder refuses to overwrite a completed experiment.

## Check before publishing

```sh
node scripts/workflow-check.mjs
npm run verify
```

The first command checks approval, hashes, metadata, IDs and score completeness without contacting Ollama. The second runs the project checks and both builds. The Pages workflow stages the standalone dashboard, study materials and public database from an explicit file list. Keep local runs out of version control.
