---
title: 'ModelSphere Tunes DeepSeek-V4.1-Flash-1214 on Ascend 910B4, Outperforming Official Config on Real-World Agent Benchmarks'
summary: 'ModelSphere tuned single-node 8-card DeepSeek-V4.1-Flash-1214 (`TP8 × DP1`) on Ascend 910B4-1. On the real-world BFCL V4 suite, throughput surged from 892K to 1.275M tokens/min (+42.9%), while median TTFT dropped to 2.21 seconds.'
cover:
  src: cover.en.webp
  alt: 'Cover: ModelSphere tunes DeepSeek-V4.1-Flash-1214 on Ascend 910B4, outperforming official config on real-world agent benchmarks'
  width: 1344
  height: 756
---

DeepSeek-V4.1-Flash-1214 was officially released with open weights on December 14 (see the [DeepSeek Official Release Announcement](https://api-docs.deepseek.com/news/news261214/)). Targeting production agentic deployment requirements, ModelSphere established a baseline on a **single server equipped with 8 Ascend 910B4-1 NPUs** based on the **official vLLM-Ascend example**, completing three-parameter tuning and an 11-point concurrency sweep for `Eco-Tech/DeepSeek-V4.1-Flash-1214-w4a8`.

On the **BFCL V4 real-world multi-turn long-context dataset** (50 fixed tasks), comparing the peak-throughput SLA-compliant operating point of our tuned configuration against that of the official example baseline while meeting all performance and quality SLA redlines:

- **Total 8-card measured throughput increased by 42.9%** (from 892,022 to 1,274,564 tokens/min)
- **Median Time to First Token (TTFT) decreased by ~308 ms** (from 2,521.00 ms to 2,213.03 ms)

## 01 Benchmarking Against Official Config: A Fair Baseline on Identical Hardware and Foundation

Evaluating whether an inference optimization is truly solid begins with ensuring a fair, traceable baseline. In the [vLLM-Ascend Official Deployment Documentation](https://docs.vllm.ai/projects/ascend/zh-cn/v0.34.0rc/tutorials/models/DeepSeek-V4.1-Flash.html), the official `1214 W4A8` example on A2 uses a two-node setup, while the single-node example targets A3 hardware with 16 logical devices (`TP4 × DP4`).

To establish a direct, apples-to-apples comparison against the official configuration on a single 8 × Ascend 910B4-1 node, ModelSphere started from the **official vLLM-Ascend A3 single-node example**, adapting only the parallelism topology to **TP8 × DP1** to fit the 8-NPU hardware layout (a single model replica utilizing all 8 NPUs via tensor parallelism), while preserving the exact three core scheduling and memory defaults from the official example:

- Max scheduled tokens per iteration (`--max-num-batched-tokens`): `8,192`
- Max scheduled sequences per iteration (`--max-num-seqs`): `32`
- Device memory utilization (`--gpu-memory-utilization`): `0.90`

Across the entire A/B experiment, both the baseline and tuned configurations ran on the **exact same 8 × Ascend 910B4-1 server**, locking down the identical `Eco-Tech/DeepSeek-V4.1-Flash-1214-w4a8` weights, the identical `vLLM-Ascend v0.34.0rc1` container image, and the exact same foundation of **TP8 × DP1, Expert Parallelism (EP), prefix caching, Engram CPU offloading, and DSpark speculative decoding**. Subsequent tuning adjusted only the three scheduling and memory parameters listed above, ensuring all performance gains are cleanly attributable and reproducible.

## 02 Real-World Agent Benchmark Stress Test: Joint Validation of Speed and Correctness

Fixed-length synthetic text benchmarks primarily measure raw compute ceilings. In real-world agentic workflows, however, a single task typically involves continuous multi-turn interactions—"query historical records → diagnose issue from tool payload → invoke another tool to update status"—where each turn feeds the accumulated dialogue history, tool schemas, and tool outputs back into a long context window, while generating concise tool-call responses.

To capture this workload accurately, ModelSphere selected the official multi-turn long-context suite (`bfcl-v4-multi-turn-long-context-v1`) from the public [BFCL V4](https://gorilla.cs.berkeley.edu/leaderboard.html) leaderboard, running the exact same **50 real-world tasks** across every concurrency tier:

- **Production-Scale Workload Volume**: Each of the two selected peak compliant operating points processed approximately **710 model requests** and over **4 million cumulative input tokens**, faithfully reproducing the interleaved pressure of long-prefill inputs and multi-turn tool calls.
- **Dual Verification of Speed and Accuracy**: The benchmark records actual input and output tokens processed per minute while strictly grading end-to-end multi-turn task completion according to official BFCL rules, converting inference runtime into tasks passed per hour (grading overhead tracked separately).
- **Full 11-Point Concurrency Sweep**: Measured by concurrent active tasks, the baseline was swept across 5 concurrency tiers and the tuned configuration across 6 concurrency tiers. Each configuration was first filtered against four strict SLA redlines—**Task Accuracy ≥ 54.00%, Median TTFT ≤ 20 seconds, Per-Request Output Speed ≥ 10 tokens/s, and Request Availability ≥ 99.00%**—before comparing their respective peak-throughput compliant operating points.

## 03 Benchmark Results: 42.9% Higher Total Throughput Within SLA Redlines at 2× Concurrency

Filtering against all four SLA redlines, the baseline achieved its highest compliant throughput at **task concurrency 24**, whereas the tuned configuration reached its peak at **task concurrency 48**. Their full benchmark metrics at these selected operating points are shown below:

![fig1-ds-flash-bfcl-results.png](fig1-ds-flash-bfcl-results-en.webp)

_Figure 1: Comparison of measured total throughput, tasks passed per hour, and the four SLA redlines between the official-adapted baseline (concurrency 24) and the tuned configuration (concurrency 48) on a single 8 × Ascend 910B4-1 node over the 50-task BFCL V4 multi-turn suite._

At their respective peak compliant points, the tuned configuration raised 8-card total measured throughput from 892,022 to 1,274,564 tokens/min (**+42.9%**; as both runs use a single 8-card server, 8-card normalized throughput equals measured throughput). Based on inference execution time, tasks passed per hour jumped from ~367 to 573 (~206 additional tasks completed per hour, a **+56.4%** gain computed from unrounded rates). Meanwhile, all four SLA redlines were comfortably satisfied:

- **Task Accuracy (≥ 54.00%)**: Increased from 58.00% (29/50) to 62.00% (31/50), solving 2 more tasks out of the same 50-task set.
- **Median TTFT (≤ 20 s)**: Shortened from 2,521.00 ms to 2,213.03 ms (~308 ms faster).
- **Per-Request Output Speed (≥ 10 tokens/s)**: Shifted from 20.68 to 18.53 tokens/s, remaining well above the 10 tokens/s interactivity threshold.
- **Request Availability (≥ 99.00%)**: Maintained 100.00% on both configurations.

Plotting all **11 measured concurrency points** on a single curve highlights the clear divergence between the two configurations at high concurrency:

![fig2-ds-flash-concurrency-curve.png](fig2-ds-flash-concurrency-curve-en.webp)

_Figure 2: Task concurrency vs. measured total throughput sweep across all 11 benchmark points. The baseline peaks at concurrency 24 and drops sharply at concurrency 32, while the tuned configuration scales steadily up to concurrency 48._

- **Official Baseline Peaks at Concurrency 24 and Degrades**: Swept across concurrencies 1, 9, 17, 24, and 32, the baseline peaked at concurrency 24 (892,022 tokens/min). Pushing to concurrency 32 hit batching and memory bottlenecks, causing total throughput to drop to 401,637 tokens/min (while accuracy fell right onto the 54.00% threshold).
- **Tuned Configuration Scales Smoothly to Concurrency 48**: Swept across concurrencies 1, 10, 20, 29, 39, and 48, the tuned configuration reached 1,161,981 tokens/min at concurrency 39 and climbed further to 1,274,564 tokens/min at concurrency 48, while holding median TTFT (2,213.03 ms) and accuracy (62.00%) steady.

## 04 Three Coordinated Parameter Adjustments Unlock Higher Concurrency

Breaking through the concurrency-24 ceiling to sustain 1.275M tokens/min at concurrency 48 on the same 8 × Ascend 910B4-1 server comes down to three coordinated adjustments tailored for multi-turn long-context workloads:

1. **2× Batching Token Budget (`--max-num-batched-tokens`: 8,192 → 16,384)**: Multi-turn long-context prompts carry heavy token payloads; doubling the per-iteration scheduling budget lets the engine process more long-prefill inputs and active decode sequences in the same step, reducing queue stalls.
2. **Higher Per-Step Sequence Cap (`--max-num-seqs`: 32 → 48)**: Opens up the concurrency pipeline directly, preventing the official default 32-sequence limit from becoming a hard bottleneck under elevated client concurrency.
3. **Expanded Device Memory Utilization (`--gpu-memory-utilization`: 0.90 → 0.95)**: Allocates more device HBM headroom for KV cache across high-concurrency, long-history sessions, working synergistically with the expanded batching limits.

The 42.9% total throughput gain reflects the combined impact of all three adjustments applied together, evaluated holistically as a complete configuration.

## 05 Access the Recipe and Reproduce the Benchmark

To reproduce these results on an 8 × Ascend 910B4-1 server or validate against your own production concurrency and context lengths, grab the baseline and tuned recipes for `DeepSeek-V4.1-Flash-1214 W4A8` directly from the ModelSphere Model Catalog:

👉 **Get the Tuned Deployment Recipe**: [DeepSeek-V4.1-Flash-1214 W4A8 Ascend 910B4-1 Optimized Recipe (modelsphere.tech)](https://modelsphere.tech/recipe?model=deepseek-v4.1-flash-1214-w4a8&id=vllm-tp8-ascend-910b4-1-optimized)

👉 **Browse All Models & Deployment Recipes**: [ModelSphere Model Catalog](https://modelsphere.tech/models)

👉 **Explore Source Code & Join the Community**: [ModelSphere Main Repository](https://github.com/modelsphere/modelsphere)

Feel free to open an issue on GitHub with your hardware specs, engine version, and workload parameters to share your benchmark findings. If this real-world Ascend tuning walkthrough helped you, consider giving **ModelSphere a Star ⭐** on GitHub to support production-grade inference solutions on domestic AI compute!
