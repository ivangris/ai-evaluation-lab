# AI Evaluation Lab

**How do you know when an AI system is good enough to deploy?** Start with a municipal request that describes an open hatch in a bike path. A local model scored it 30. The cutoff was 50. Inspect what that decision missed, then decide how much more human review you would accept.

[Open the live lab](https://ivangris.github.io/ai-evaluation-lab/lab/) · [Download the project ZIP](https://github.com/ivangris/ai-evaluation-lab/archive/refs/heads/main.zip) · [Study guide PDF](guides/AI-Evaluation-Lab-Guide.pdf) · [Editable Word guide](guides/AI-Evaluation-Lab-Guide.docx)

![Interactive dashboard showing one missed urgent request in the development set](docs/dashboard.png)

## Pick a starting point

| Goal | Where to start |
| --- | --- |
| Explore without installing anything | [Dashboard](https://ivangris.github.io/ai-evaluation-lab/lab/) with recorded scores. No live model or paid API. |
| Work with real municipal data | [DC 311 workload exercise](https://ivangris.github.io/ai-evaluation-lab/lab/#city) and [reproducible data notes](examples/municipal/README.md). |
| Evaluate your own model and requests | [Local tutorial](#local-tutorial). Import a CSV, review labels, run one installed Ollama model and compare with a keyword rule. |
| Practice the math and SQL | [Independent exercises](https://ivangris.github.io/ai-evaluation-lab/lab/#learn) and [downloadable SQLite database](https://ivangris.github.io/ai-evaluation-lab/lab.sqlite). |
| Teach a class | Use the [student guide](guides/AI-Evaluation-Lab-Guide.pdf). Each question links to a separate solution page and back. |

## Five minutes in the browser

1. On **Development set**, click the false negative. Read AB-016 and its reference reason. Predict what will happen before moving the threshold to 30.
2. Select **Keyword baseline**. Which words produce false alarms? Switch to **Held-out evaluation**. The cutoff stays fixed at 50 for both methods. Reusing that set to select a better cutoff would reward chance patterns in the evaluation cases.
3. Choose **Validation simulation**. With only 50 urgent requests in 1,000, try sending everything down the routine path by setting the slider to 100. Compare accuracy and recall.
4. Open **DC 311**. Pick Traffic Signal Issue and try different priority codes. Watch what happens to review time. What information would you still need to decide which individual incidents require immediate attention?

### What the evidence supports

The original benchmark contains **30 synthetic requests** with human-reviewed labels. At the predeclared cutoff, the actual local Gemma 3 4B run caught four of four urgent cases on the 12-case held-out set with no false alarms. The keyword rule missed all four and raised two false alarms. One different outcome would move recall by 25 percentage points. These small, constructed sets cannot establish deployment safety.

The **1,000-row simulation** is an arithmetic check. The **Washington, DC 311 snapshot** groups 440,600 source records across 124 service categories. Its administrative priorities are useful for workload analysis. They provide no independent labels for the lab's human-review decision. The public page never scores those records or uploads user data.

## Local tutorial

### 1. Get the project

Use a computer with [Node.js](https://nodejs.org/en/download) 22.19+ or 24 LTS, npm and [Ollama](https://ollama.com/download). Download and extract the [ZIP](https://github.com/ivangris/ai-evaluation-lab/archive/refs/heads/main.zip). Open a terminal in the extracted folder containing `package.json`. Alternatively, use Git.

```sh
git clone https://github.com/ivangris/ai-evaluation-lab.git
cd ai-evaluation-lab
```

On Windows, open the folder in File Explorer, type `powershell` in the address bar and press Enter. On macOS or Linux, use Terminal. Check the installations.

```sh
node --version
npm --version
ollama --version
```

### 2. Choose a local model

Start Ollama. If you need a model, the following command downloads [Gemma 3 4B](https://ollama.com/library/gemma3:4b), which requires several gigabytes. Skip the download if you already have a suitable local model. Model weights are distributed separately under their own terms.

```sh
ollama pull gemma3:4b
ollama list
```

The lab lists local GGUF models with completion capability. Choose a chat model that follows [Ollama's structured JSON format](https://docs.ollama.com/capabilities/structured-outputs). Cloud models and embedding-only models are excluded. The tag alone cannot guarantee the same weights as the recorded benchmark. Compare the digest in your saved run.

### 3. Launch the app

```sh
npm ci
npm run lab
```

Open [the local workspace](http://127.0.0.1:4175/) and leave that terminal open. On later visits, run just `npm run lab`. Initial packages and model downloads require internet access. The app runs without a cloud account, Python or a paid inference service.

### 4. Review the data

To try the complete process, choose **Alder Bay** and review its 30 examples. For an annotation exercise, choose **DC 311 categories** and assess the 24 blank service descriptions. Their limited context is deliberate. Set aside ambiguous rows in a separate CSV if you cannot defend a label.

For your own municipal service requests, choose **Import CSV**. Use de-identified data you may process. Save as UTF-8, with a header and both splits. This two-row illustration only tests import.

```csv
id,text,split,urgent,rationale
D01,"A bench needs repainting, please schedule it.",dev,0,Cosmetic repair
T01,"Water is pouring into an occupied classroom.",test,,
```

| Field | Meaning |
| --- | --- |
| `id` | Unique, nonempty ID up to 128 characters. Use opaque codes. |
| `text` | Distinct request text, 1–12,000 characters. Quote commas and line breaks. |
| `split` | `dev` for exploration or `test` for held-out evaluation. Keep related incidents together and separate near duplicates. |
| `urgent` | Optional. Use 1 for urgent human review, 0 for routine or leave blank to label in the app. |
| `rationale` | Optional reason for the decision, up to 4,000 characters. |

Use 2–10,000 rows, up to 10 MB. Only the listed columns are accepted. Exclude names, phone numbers, exact addresses, downstream outcomes and internal identifiers. The app rejects repeated normalized texts, but only you can identify paraphrases or linked incidents. Include both outcomes in each split when possible.

Review each page against the [labeling policy](docs/LABELING.md). Correct labels and reasons, then use **Save labels CSV** to keep a copy before scoring. Formula-like values receive a protective leading apostrophe on CSV export. Use JSON to preserve the original scored values.

### 5. Approve and compare

Select one installed model, confirm your review and click **Run evaluation**. Each call uses only one request text and the fixed instructions. Labels, reasons, split and ID stay outside the model input. The local service checks the model digest, uses the same keyword policy as the public benchmark and rejects malformed answers. If interrupted, resume in the same tab. Changing the model requires discarding the partial run.

Inspect both approaches. Only the development slider is adjustable. The test view stays at 50. If you used test errors to revise a rule, obtain an untouched test set before reporting a new result.

### 6. Save and verify

**Current CSV** exports the displayed split, approach and cutoff. **Save full run** downloads `evaluation.local.json` with separate requests, labels, timestamped model details, scores and four original summaries at 50. These files can contain sensitive data. Keep them outside your checkout. Refreshing or closing the tab clears the session. Press Ctrl+C in the terminal when finished.

Optional verification uses Python 3.11+ with SQLite. Replace the path with your actual download path. On platforms that use `python3`, substitute that command.

```sh
python scripts/check_local.py "path/to/evaluation.local.json"
```

The checker independently rebuilds both methods on both splits in SQLite and exits with an error on a mismatch. It prints counts and rates without request text.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| Empty model list | Start Ollama, run `ollama list`, then use **Refresh**. On a headless machine start `ollama serve` in another terminal if the service is stopped. The lab uses Ollama on loopback port 11434. |
| Model response rejected | Use a compatible local chat model. A model that uses the 64-token output budget for reasoning may fail this short schema. Invalid scores remain unscored. |
| Cannot start the lab | Make sure the terminal is in the project root and port 4175 is free. Open the exact loopback address printed by the app. |
| PowerShell blocks npm scripts | Use `npm.cmd ci` and `npm.cmd run lab` in the same folder. |
| Missing SQLite file | Run `npm run verify:sql` to regenerate the download, or use the public link above. |

## Reproduce the public build

The original experiment is frozen. Local experiments never overwrite it. No model is needed for the checks below. Use Python 3.11+ with time zone data (on Windows, install it with `python -m pip install tzdata` if needed) and SQLite serialization and a `python` command on PATH in addition to Node.js.

```sh
npm ci
npm run verify
npx playwright install chromium
npm run smoke
npm run stage:pages
```

The suite checks imports, approval, score validation, loopback access, zero denominators and the original recorded counts. The [independent verifier](scripts/verify_sql.py) compares four cells and five rates across 206 recorded and simulated configurations. These checks reuse cases. They do not represent new performance trials. The browser tests exercise the public build offline and the local build with simulated model responses.

- `dist/index.html` is the standalone public dashboard. Save it and open it directly in a browser.
- `local-dist/` is the separate local interface. Only the loopback server in [scripts/local-lab.mjs](scripts/local-lab.mjs) talks to Ollama.
- `output/city/lab/` holds the independent archive. The original SQLite and guide links are preserved. [GitHub Actions](.github/workflows/pages.yml) runs checks before deploying main to Pages.

[Technical report](docs/TECHNICAL.md) · [Review sheet](docs/REVIEW.md) · [Approved input fingerprints](data/approval.json) · [Recorded scores](data/recordings.json) · [Recording protocol](docs/WORKFLOW.md) · [Backlog](docs/BACKLOG.md)

## Attribution

Lab code and original materials © 2026 Ivan Gris, [MIT](LICENSE). The [DC 311 data](https://catalog.data.gov/dataset/311-city-service-requests-in-2025) is from the District of Columbia Office of Unified Communications. The lab groups and samples it under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [source, changes and reproduction instructions](examples/municipal/README.md). No endorsement is implied.
