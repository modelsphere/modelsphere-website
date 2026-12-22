---
title: 'ModelSphere Brings Meta Muse-Glimmer-1.5 to Ascend 910B4 First, Achieving 115.4K Tokens/Min Agent Throughput on 4 Cards'
summary: 'Supporting leading open-source models from both domestic and international ecosystems, ModelSphere runs Meta Muse-Glimmer-1.5-30B (BF16 TP4) on 4 × Ascend 910B4-1 NPUs—reaching 115.4K tokens/min throughput on BFCL V4 at concurrency 6 with 100% availability.'
cover:
  src: cover.en.webp
  alt: 'Cover: ModelSphere brings Meta Muse-Glimmer-1.5 to Ascend 910B4 first, achieving 115.4K tokens/min agent throughput on 4 cards'
  width: 1344
  height: 756
---

As part of our ongoing efforts to build out the domestic AI compute inference ecosystem, ModelSphere both deeply adapts and tunes domestic open-source models—such as DeepSeek, Qwen, and GLM—and stays closely aligned with the global open-source community. By bringing top-tier international open-source LLMs onto Ascend and other domestic accelerators on Day 0, we empower enterprises to freely choose the best open-source models for their workloads on domestic compute infrastructure.

Following Meta Superintelligence Labs' open-source release of [Muse-Glimmer-1.5-30B](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B)—a model purpose-built for agentic workflows and software engineering—ModelSphere became **the first to validate end-to-end BF16 text inference and agent tool-calling on 4 × Ascend 910B4-1 NPUs** using vLLM-Ascend (covering automatic tool selection, argument parsing, and multi-turn reasoning over tool outputs). Alongside open-sourcing an out-of-the-box 4-card deployment recipe, we benchmarked the model across concurrencies 4, 6, and 8 on the real-world BFCL V4 multi-turn long-context evaluation suite. Meeting all performance and quality SLA redlines: **at task concurrency 6, 4-card measured total throughput reached 115,392.56 tokens/min** (corresponding to **230,785.12 TPM@8** when scaled 2× from the 4-card measurement; 8-card hardware was not tested directly), with **100% availability across 797 requests**.

## 01 Built for Agents & Coding: Key Highlights of Muse-Glimmer-1.5

Before diving into the benchmark numbers, here is why `Muse-Glimmer-1.5-30B` captured immediate community attention upon release—and why ModelSphere prioritized bringing it onto Ascend 910B4 (cross-model benchmark scores from the December 2026 report by independent evaluator Artificial Analysis; architectural specifications from the [Official Meta Model Card](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B)):

- **Clear Positioning & Permissive License**: Released in December 2026 by Meta Superintelligence Labs under the **Apache 2.0** license, this ~30B (29.6B) dense model is engineered specifically for multi-step agentic workflows, complex software engineering, and efficient private deployment.

- **Punches Well Above Its Weight—#1 Open-Weight Model Under 40B**: According to independent evaluations by Artificial Analysis, `Muse-Glimmer-1.5-30B` achieves an Intelligence Index score of **31** (a dramatic leap from 6 in v1.0), ranking **#1 among all open-weight models under 40B** and leading similarly sized `Qwen4-35B-A3B` (24) by **7 points**. Its overall capability surpasses several trillion-parameter models and matches flagship models nearly 100× its parameter count on select coding benchmarks—dramatically lowering the hardware barrier for private deployment of high-capability coding and agent models.

- **More Concise Reasoning Chains & Tool-Call Sequences**: Without increasing parameter count, the model solves complex coding and multi-step agent tasks using shorter reasoning chains and tighter tool-call sequences, directly reducing inference-time compute overhead.

- **1M+ Long Context & Lightweight KV Cache Design**: Its 52-layer decoder uses an alternating `[Local, Local, Local, Global]` hybrid attention pattern (2,048 sliding window in local layers paired with gated attention) alongside **16\:1 high-ratio Grouped-Query Attention** (32 query heads to 2 KV heads). This substantially compresses KV cache memory footprint under long contexts while natively supporting a 1M+ token context window.

- **Native Multimodal Extensibility**: Integrates a ~1.8B-parameter ViT-G/14 vision encoder for native text, image, and video inputs (this benchmark focuses first on production-critical text inference and agent tool-calling pipelines).

## 02 Real-World Agent Benchmarks: Peak Throughput at Concurrency 6, Best Interactivity at Concurrency 4

In real-world agent workflows—such as looking up an order ID, querying logistics status, and deciding whether to trigger an after-sales action based on tool outputs—every turn carries the full conversation history and tool responses, simultaneously testing long-prefill processing speed and structured tool-call accuracy.

We evaluated the model on the fixed **50-task** official multi-turn long-context suite from [BFCL V4](https://gorilla.cs.berkeley.edu/leaderboard.html) across task concurrencies of 4, 6, and 8. At concurrency 6, each task triggered an average of nearly 16 inference requests (**797 requests total**), processing over **5.36 million input tokens** at a sustained 4-card rate of 110,628.44 input tokens/min and 4,764.12 output tokens/min.

Evaluated against four strict SLA redlines—**Task Accuracy ≥ 10%, Median TTFT ≤ 20 seconds, Per-Request Output Speed ≥ 10 tokens/s, and Request Availability ≥ 99%**—the performance across all three concurrency levels is summarized below:

![fig1-muse-concurrency-comparison.png](fig1-muse-concurrency-comparison-en.webp)

_Figure 1: Total 4-card measured throughput, 2× scaled TPM@8, and the four SLA redlines for Muse-Glimmer-1.5-30B on 4 × Ascend 910B4-1 across task concurrencies 4, 6, and 8._

As shown above, **both concurrency 4 and concurrency 6 pass every SLA redline**, allowing you to choose based on workload priorities:

- **For Maximum SLA-Compliant Throughput → Choose Concurrency 6**: Total 4-card measured throughput reaches 115,392.56 tokens/min (TPM@8: 230,785.12), processing ~6,900 more tokens per minute (+6.36%) than concurrency 4. Median TTFT is 17.82 seconds (≤ 20 s), per-request output speed is 10.62 tokens/s (≥ 10 tokens/s), task accuracy is 56% (28/50), and availability is 100%. Pushing further to concurrency 8 yields only a marginal +0.45% throughput gain (115,908.21 tokens/min), while median TTFT climbs to 24.86 seconds and per-request output speed drops to 8.60 tokens/s, failing both latency redlines.

- **For Optimal Interactive Latency → Start at Concurrency 4**: Compared to concurrency 6, median TTFT drops by ~6.40 seconds (down to 11.43 seconds), and per-request output speed rises from 10.62 to 14.66 tokens/s. Concurrency 4 and concurrency 6 solved 27 and 28 tasks respectively (54% vs. 56%, a 1-task difference); given the 50-task sample size, further validation on larger evaluation sets is recommended to assess accuracy variance.

## 03 Out-of-the-Box 4-Card Recipe: Key Parameters & Operational Boundaries

Prior to locking in our baseline recipe, the team compared eager execution, explicit decode graph capture, and engine-auto graph modes across multiple batching token budgets and HBM utilization targets, arriving at the following 4-card configuration at the peak compliant operating point:

![fig2-muse-deployment-recipe.png](fig2-muse-deployment-recipe-en.webp)

_Figure 2: Reproducible 4-card deployment configuration and operational boundaries for Muse-Glimmer-1.5-30B on 4 × Ascend 910B4-1._

One important distinction when reproducing these tests: **`--max-num-seqs 8` sets the maximum number of concurrent sequences scheduled per engine step, whereas concurrency `6` refers to the number of evaluation tasks running concurrently on the client side**—these operate at two different layers. We recommend keeping the engine parameters above fixed, benchmarking concurrency 4 and concurrency 6 against your own domain tool-calling payloads, and selecting your production operating point based on TTFT and task pass rates.

**Operational Boundaries**: The current recipe and benchmarks cover text-only tool-calling workloads (50 BFCL V4 multi-turn long-context tasks at concurrencies 4, 6, and 8). Image/video multimodal inputs and higher concurrency regimes (e.g., 12 or 16) have not yet been validated and will be added in future updates.

## 04 Reproduce Now & Build an Open Compute Ecosystem Together

The complete deployment recipe for `Muse-Glimmer-1.5-30B` on Ascend 910B4-1 (including all engine flags, launch commands, and benchmark scripts) is now live in the ModelSphere Model Catalog. You can reuse it directly or contribute benchmark results from additional Ascend hardware configurations:

👉 **Browse All Models & Deployment Recipes**: [ModelSphere Model Catalog](https://modelsphere.tech/models)

👉 **Get the Muse-Glimmer-1.5-30B Ascend 910B4 Recipe**: [Muse-Glimmer-1.5-30B 4-Card Baseline Recipe (modelsphere.tech)](https://modelsphere.tech/recipe?model=muse-glimmer-1.5-30b&id=vllm-tp4-ascend-910b4-1-baseline)

Whether you are deploying domestic open-source models like DeepSeek, Qwen, and GLM on domestic AI hardware, or bringing international frontier models like Meta's `Muse-Glimmer-1.5-30B` into production, feel free to open an issue or pull request on GitHub with your hardware specs, engine version, and benchmark logs. If this Day-0 benchmark guide helped you get started, please consider giving **ModelSphere a Star ⭐** on GitHub to support an open, compatible heterogeneous compute ecosystem.

👉 **Code, Documentation & Community**: [ModelSphere Main Repository](https://github.com/modelsphere/modelsphere)
