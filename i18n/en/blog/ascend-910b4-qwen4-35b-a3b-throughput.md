---
title: 'ModelSphere Delivers Day-0 Support for Qwen4-35B-A3B on Ascend 910B4, Boosting Agent Throughput by 40.4%'
summary: 'ModelSphere delivers Day-0 support and secondary tuning for Qwen4-35B-A3B W4A8 on a dual-card Ascend 910B4-1 setup. While meeting all BFCL V4 agentic SLA redlines, total throughput increases by 40.4% and median TTFT drops to 2.47 seconds.'
cover:
  src: cover.en.jpeg
  alt: 'ModelSphere delivers Day-0 support for Qwen4-35B-A3B on Ascend 910B4, boosting agent throughput by 40.4%'
  width: 2720
  height: 1530
---

> Following the Qwen team's release of `Qwen4-35B-A3B`, the first open-weight model in the Qwen4 series, ModelSphere immediately completed dual-card inference support and performance tuning for its W4A8 quantized variant on Ascend 910B4. Below, examining Qwen4's hybrid attention and Engram architectural features, we break down ModelSphere's three secondary optimizations built on top of the official vLLM-Ascend example, along with full multi-concurrency benchmark results and boundaries on the 200-task BFCL V4 suite.

ModelSphere now provides Day-0 support for the W4A8 quantized version of `Qwen4-35B-A3B` (`Eco-Tech/Qwen4-35B-A3B-w4a8`) on a **single server with 2 Ascend 910B4-1 NPUs**, featuring secondary optimizations built directly upon the **official vLLM-Ascend `TP2 × DP1` single-node deployment example**.

On the BFCL V4 multi-turn long-context evaluation suite (200 fixed tasks), comparing the highest-throughput SLA-compliant operating point of the baseline against that of our tuned configuration over the official Ascend community setup:

- **Total 2-card measured throughput increased by 40.4%** (rising from 829,649 to 1,164,756 tokens/min; on an 8-card normalized basis, rising from 3,318,596 to 4,659,026 tokens/min).
- **Median Time to First Token (TTFT) decreased by ~168 ms** (dropping from 2.64 seconds to 2.47 seconds).

## 01 Qwen4-35B-A3B Architectural Highlights & Dual-Card Ascend Foundations

On December 4, 2026, the Qwen team released `Qwen4-35B-A3B`, the first open-weight model in the Qwen4 family (see the [Qwen4 Release Notes](https://github.com/QwenLM/Qwen4#news) and [Official Model Card](https://huggingface.co/Qwen/Qwen4-35B-A3B)). This natively multimodal Mixture-of-Experts (MoE) model incorporates several architectural trade-offs tailored for long-context efficiency and high inference throughput:

- **Sparse Activation with a Lightweight Backbone**: The language model backbone comprises approximately 35B parameters with only ~3B active parameters per token, paired with a ~20B-parameter N-gram embedding table and a ~2B-parameter Multi-Token Prediction (MTP) module.
- **Hybrid Attention Supporting a 1M Context Window**: Natively supports a 1,048,576-token context window. Across its 40 language model layers, 30 layers use Gated DeltaNet to maintain historical state in fixed-size memory, while the remaining 10 layers use Qwen Sparse Attention (QSA) with KV caching—significantly lowering memory cache overhead in long-context workloads (see the [vLLM Launch Blog](https://vllm.ai/blog/2026-12-04-qwen4-35b-a3b#model-architecture) for architectural details).

Our benchmarks evaluate the Ascend-targeted `Eco-Tech/Qwen4-35B-A3B-w4a8` quantized weights, focusing on multi-turn text tool-calling workflows. Note that as of publication, the [vLLM-Ascend Official Deployment Guide](https://docs.vllm.ai/projects/ascend/en/main/tutorials/models/Qwen4-35B-A3B.html) marks this model as a Day-0 experimental integration intended for evaluation and validation.

## 02 Optimization Strategy: Three Coordinated Parameters Unlock Throughput Over the Official Dual-Card Baseline

Both configurations in this comparison share the **official vLLM-Ascend A2 single-node, dual-card configuration** as their common foundation: using the identical W4A8 weights, `TP2 × DP1` parallelism, Expert Parallelism (EP), prefix caching, and `FULL_DECODE_ONLY` decode graph capture, alongside MTP (proposing 3 candidate tokens per step for target model verification) and **Engram CPU Offloading** (offloading the ~20B-parameter N-gram embedding table to host RAM to free up NPU HBM; see the [vLLM Serving Guide](https://vllm.ai/blog/2026-12-04-qwen4-35b-a3b#serving-qwen4-in-vllm)).

On top of this foundation, ModelSphere layered three secondary optimizations tailored for high-concurrency, long-context agentic loads, as illustrated below:

![fig1-qwen4-architecture-and-tuning-en.jpeg](fig1-qwen4-architecture-and-tuning-en.jpeg)

_Figure 1: Official baseline configuration and ModelSphere's three secondary optimizations for Qwen4-35B-A3B on 2 × Ascend 910B4-1._

The specific impact of each adjustment is detailed below:

1. **4× Larger Batching Token Budget (`--max-num-batched-tokens`: 4,096 → 16,384)**: Multi-turn agent interactions continuously append prior dialogue turns and tool outputs to the prompt. Raising the per-iteration token scheduling cap allows each batch to pack long-prefill inputs and concurrent decode requests much more effectively.
2. **Fine-Tuned HBM Utilization (`--gpu-memory-utilization`: 0.90 → 0.92)**: Building on the device HBM freed up by Engram CPU offloading, slightly increasing the engine's memory utilization ceiling allocates extra headroom for concurrent KV caches.
3. **Enabling the Next-Generation Model Runner (`VLLM_USE_V2_MODEL_RUNNER=1`)**: Activates vLLM-Ascend Model Runner V2, working synergistically with the expanded batching and memory settings.

The reported throughput gains represent the combined effect of enabling all three adjustments simultaneously, evaluated holistically as a complete configuration stack.

## 03 Benchmark Results: 40.4% Higher Total Throughput Within Strict SLA Redlines

When an AI agent processes a support ticket, it typically executes multi-turn reasoning loops—"query historical records → read tool output details → invoke update tool"—appending previous dialogue and tool payloads to the context on every turn. To evaluate this workload realistically, we ran the `bfcl-v4-multi-turn-long-context-v1` suite from the public [BFCL V4](https://gorilla.cs.berkeley.edu/leaderboard.html) leaderboard (200 fixed tasks from the official multi-turn long-context category; see our previous GLM-5.3-Flash Ascend 910B4 benchmark post for background on benchmark construction and selection rationale).

Testing was conducted on **2 × Ascend 910B4-1 NPUs**. Each configuration was swept across 4 task concurrency levels, filtered first against four strict SLA redlines—**Task Accuracy ≥ 59.50%, Median TTFT (p50) ≤ 20 seconds, Per-Request Output Speed ≥ 10 tokens/s, and Request Availability ≥ 99.00%**—and then compared at their respective peak-throughput SLA-compliant operating points:

![fig2-qwen4-bfcl-results-en.jpeg](fig2-qwen4-bfcl-results-en.jpeg)

_Figure 2: Measured throughput, tasks passed per hour, four SLA redlines, and multi-concurrency sweep boundaries for Qwen4-35B-A3B W4A8 on 2 × Ascend 910B4-1 at each configuration's peak compliant operating point (Baseline concurrency = 21 vs. Tuned concurrency = 19)._

Examining the full 8-run concurrency sweep alongside our evaluation methodology highlights four key boundaries:

1. **SLA Redline Filtering Across Concurrency Sweeps**  
   The baseline was swept across task concurrencies of 8, 21, 35, and 48: at concurrencies 35 and 48, per-request output speed dropped to 8.47 tokens/s and 6.04 tokens/s respectively (failing the ≥ 10 tokens/s redline), leaving concurrency 21 as the highest-throughput compliant point (829,649 tokens/min). The tuned configuration was swept across concurrencies 8, 13, 19, and 24—**all four concurrency levels passed every SLA redline**, with concurrency 19 achieving peak measured throughput (1,164,756 tokens/min).
2. **Simultaneous Gains in Throughput, Latency, and Smoothness with Accuracy Comfortably Above Threshold**  
   Comparing peak compliant operating points, the tuned configuration increased 2-card total throughput by **40.4%** (829,649 → 1,164,756 tokens/min) and boosted tasks passed per hour from 238 to 298 (~60 more tasks completed per hour, a **25.4%** increase based on unrounded rates). Meanwhile, median TTFT dropped from 2,641.92 ms to 2,473.79 ms (~168 ms faster, well within the ≤ 20 s limit), per-request output speed rose from 12.26 to 12.51 tokens/s (≥ 10 tokens/s), and request availability remained 100.00% (≥ 99.00%). Task accuracy shifted from 63.50% to 61.50% (-2.00 percentage points), remaining well above the 59.50% quality threshold.
3. **2-Card Measured Throughput vs. 8-Card Normalized Throughput**  
   Measured total throughput reflects total input and output tokens processed per minute. For straightforward comparison against 8-card server setups, Figure 2 also provides 8-card normalized throughput (`2-card measured × 4`, rounded: Baseline 3,318,596 → Tuned 4,659,026 tokens/min).
4. **Calculation of Task Concurrency and Tasks Passed per Hour**  
   Concurrency is measured in concurrent evaluation tasks, where each multi-turn task triggers multiple sequential inference requests. Tasks passed per hour is calculated from correctly solved tasks divided by total inference generation time (excluding external grading overhead).

## 04 Explore the Qwen4 Recipe in ModelSphere

To quickly reproduce or evaluate `Qwen4-35B-A3B W4A8` on Ascend 910B4, start directly with our tuned deployment recipe. The evaluation setup enables automatic tool selection via `--enable-auto-tool-choice`, paired with `--tool-call-parser qwen4` and `--reasoning-parser qwen4` for structured tool call and reasoning parsing:

👉 **Browse All Models & Deployment Recipes**: [ModelSphere Model Catalog](https://modelsphere.tech/models)

👉 **View Qwen4-35B-A3B W4A8 Ascend 910B4 Recipe & Metadata**: [Ascend 910B4 Optimized Recipe (vllm-tp2-ascend-910b4-1-optimized.yaml)](https://modelsphere.tech/recipe?model=qwen4-35b-a3b-w4a8&id=vllm-tp2-ascend-910b4-1-optimized) · [Model Performance Metadata (metadata.yaml)](https://github.com/modelsphere/model-catalog/blob/master/models/qwen4-35b-a3b-w4a8/metadata.yaml)

If you deploy Qwen4 on Ascend 910B4 or gather new benchmark results under different concurrency and long-context workloads, feel free to open an issue on GitHub with your hardware specs, engine version, and workload parameters. If you found this Day-0 benchmark helpful, please consider giving **ModelSphere a Star ⭐** on GitHub to support ongoing model adaptations and performance optimizations across Ascend and other AI compute platforms.

👉 **Code, Documentation & Community**: [ModelSphere Main Repository](https://github.com/modelsphere/modelsphere)
