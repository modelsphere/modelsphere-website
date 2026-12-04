---
title: 'Deploying GLM-5.3-Flash on Ascend 910B4: ModelSphere Boosts Agent-Workflow Throughput by 17.0% Over the Official Configuration'
summary: 'Targeting agentic multi-turn tool-calling and long-context inference scenarios, ModelSphere implemented and benchmarked three compiler optimizations for GLM-5.3-Flash W8A8 on a single server with 8 Ascend 910B4 NPUs. This article draws on the public BFCL V4 benchmark to break down how these three compilation optimizations reduce operator execution overhead, and presents the full set of passing thresholds and measured boundaries.'
cover:
  src: cover.en.png
  alt: 'Deploying GLM-5.3-Flash on Ascend 910B4 and boosting agent-workflow throughput by 17.0%'
  width: 1920
  height: 1080
---

> Targeting agentic multi-turn tool-calling and long-context inference scenarios, ModelSphere implemented and benchmarked three compiler optimizations for GLM-5.3-Flash W8A8 on a single server with 8 Ascend 910B4 NPUs. Below, drawing on the public BFCL V4 benchmark, we break down how these three compilation optimizations reduce operator execution overhead and present the full set of passing thresholds and measured boundaries.

When large language models (LLMs) enter agentic business scenarios, a single task often requires multiple rounds of continuous reasoning—"select tool → read the returned result → decide the next action." For example, when processing a support ticket, the model may first need to query historical records and then update the ticket status based on the returned content. Each round triggers a new inference request and continuously appends the prior conversation and tool outputs to the context; under concurrent multi-task loads, these long-context requests compete for the same pool of compute resources.

Therefore, by increasing inference throughput while holding the line on tool-calling accuracy, time to first token, and output fluency, the same hardware can support more agentic tasks per unit of time.

To address this need, ModelSphere deployed `Eco-Tech/GLM-5.3-Flash-w8a8` with vLLM-Ascend on a **single server with 8 Ascend 910B4 NPUs** and ran a controlled benchmark using the BFCL V4 multi-turn long-context task set. By stacking three Ascend compiler optimizations—`Npugraph_ex`, `Static Kernel`, and `Super Kernel`—and meeting the performance thresholds, the configuration achieved a **17.0% increase in measured total throughput** (from 38,580 to 45,121 tokens/minute) compared with the official Ascend community configuration.

## **01 Why Evaluate Optimization Gains with the BFCL V4 Multi-Turn Long-Context Suite?**

Fixed-length synthetic text stress tests mainly reflect raw throughput. To simultaneously verify tool-calling correctness under multi-turn, long-context conditions, this evaluation selected `bfcl-v4-multi-turn-long-context-v1` from the public BFCL (Berkeley Function Calling Leaderboard) benchmark—a fixed set of 50 tasks drawn from the official multi-turn long-context category. Constructed and manually verified by the research team, the task set populates simulated tool environments with large volumes of files or booking records to faithfully reproduce the real-world process of an agent extracting information from long contexts and chaining tool calls (see the [BFCL paper](https://openreview.net/pdf?id=2GmDdhBdDk) and the [official dataset description](https://huggingface.co/datasets/gorilla-llm/Berkeley-Function-Calling-Leaderboard/blob/main/README.md#bfcl-v3)).

We chose this task set for three main reasons:

1. **Fixed conditions for direct baseline comparison**: Unified tasks and scoring rules allow the baseline and optimized configurations to be compared directly on the same task set.
2. **Joint evaluation of throughput and correctness**: Multi-turn interactions continuously feed prior dialogue and tool outputs into subsequent requests, testing both long-input inference performance and whether the model can accurately complete an entire multi-turn task.
3. **Measuring effective output per unit of time**: Combining the accuracy threshold with tasks passed per hour directly shows whether throughput gains translate into more correctly completed agentic tasks per unit of time (see the [BFCL multi-turn evaluation notes](https://gorilla.cs.berkeley.edu/blogs/13_bfcl_v3_multi_turn.html) for the methodology).

## **02 Optimization Strategy: Stacking Three Ascend Compiler Optimizations to Cut Operator Overhead**

A single forward pass in an LLM involves a large number of operator calls. Beyond the compute time of the operators themselves, frequent operator launches, scheduling waits, and intermediate result handling also consume substantial execution time.

This optimization strategy enables three Ascend compiler features in vLLM-Ascend, working together from shallow to deep to reduce non-compute overhead. Their overall dependency and interaction hierarchy is illustrated below:

![Execution stages and enabling dependencies of the three Ascend compiler optimizations](fig1-compilation-optimizations-en.png)

_Figure 1: Execution stages and enabling dependencies of Npugraph_ex, Static Kernel, and Super Kernel. The three work in combination with ACLGraph capture and replay to take effect together._

The specific mechanisms and costs of each feature are detailed below:

- **Npugraph_ex (compile-time FX graph optimization)**  
  A compile-time FX computation-graph optimization layer that works alongside runtime ACLGraph: Npugraph_ex first optimizes the model's computation graph during compilation, and ACLGraph then captures and replays the optimized graph. Its main gains come from source-level multi-operator fusion (for example, fusing `add` and `rms_norm` into `npu_add_rms_norm`), reducing the number of operator launches. On supported hardware, Npugraph_ex is enabled by default when graph mode is set to `FULL` or `FULL_DECODE_ONLY`.
- **Static Kernel (ahead-of-time compilation for fixed-shape operators)**  
  An opt-in feature that pre-compiles operator binaries at compile time for fixed computation shapes, reducing runtime dispatch overhead for networks with fixed or minimally varying shapes. When enabled, the service triggers one compilation during startup graph capture; depending on the number of operators and model complexity, startup time may increase from several minutes to tens of minutes. Once compilation finishes, subsequent inference requests reuse the pre-compiled results directly with no extra runtime overhead.
- **Super Kernel (binary-level subgraph fusion)**  
  Unlike the first two features, which operate at the graph and source levels, Super Kernel acts directly on compiled kernel binaries: during ACLGraph capture it identifies eligible contiguous subgraphs, merges multiple sub-kernels into a single larger kernel, and inserts the necessary synchronization operations according to graph dependencies—further reducing task scheduling waits, launch overhead, and per-operator header overhead.  
  In terms of enabling dependencies, **Super Kernel requires both Static Kernel and Npugraph_ex to be enabled (dependency order: Super Kernel → Static Kernel → Npugraph_ex)**; because Static Kernel is disabled by default, Super Kernel is also off by default. Binary fusion covers contiguous subgraphs of supported operators and stops whenever an unsupported operator is encountered, so the actual degree of fusion and speedup depends on the specific model architecture and operator ordering.

For the complete configuration details of all three features, refer to the [vLLM-Ascend Graph Mode documentation](https://docs.vllm.ai/projects/ascend/en/v0.30.0/user_guide/feature_guide/graph_mode.html).

## **03 Benchmark Results: 17.0% Higher Total Throughput While Meeting Performance Redlines**

On a single server with 8 Ascend 910B4 NPUs, using the dataset `bfcl-v4-multi-turn-long-context-v1` (50 fixed tasks), the concurrency level that satisfies the performance thresholds (time to first token < 20 seconds, output speed > 10 tokens/second) is 2 for both the baseline and the optimal configuration. The full performance comparison between the baseline and the three-compiler-optimization configuration is shown below:

![Measured performance comparison at concurrency 2](fig2-benchmark-results-en.png)

_Figure 2: Comparison of total throughput, tasks passed per hour, and the four thresholds at the concurrency-2 passing point on a single 8-card Ascend 910B4 node._

When interpreting these results, four definitions and boundaries should be considered together:

1. **Why are the gains limited to concurrency 2?**  
   At concurrency 2, both the baseline and optimized configurations meet all four thresholds: task accuracy, median time to first token (required < 20 seconds), per-request output speed (required > 10 tokens/second), and request availability. When concurrency is pushed to 4, 6, or 8, per-request output speed falls below 10 tokens/second on both configurations, failing the fluency threshold. The reported gains therefore correspond to the concurrency-2 passing point.
2. **Relationship between total throughput and tasks passed per hour**  
   Total throughput is measured as the total number of input and output tokens processed per minute. Because both configurations use a single 8-card server, normalized 8-card throughput equals measured total throughput, rising from 38,580 to 45,121 tokens/minute (+17.0%). Tasks passed per hour exclude grading time and depend on both the inference processing rate and the pass rate for the task set—combined with the 17.0% throughput gain and accuracy holding steadily above the threshold (48.00% baseline vs. 54.00% optimized), tasks passed per hour rose from 19 to 25 (+31.6%).
3. **Gains evaluated as a combined optimization stack**  
   This benchmark compares the overall performance of the three stacked compiler optimizations against the baseline. Because the three features have sequential dependencies across the graph-optimization and kernel-fusion pipeline, gains are evaluated for the combined configuration rather than broken down into isolated per-feature contributions.
4. **Startup compilation time vs. runtime throughput trade-off**  
   Enabling Static Kernel adds several minutes to tens of minutes of pre-compilation during the initial startup graph capture. Once compilation completes, it no longer affects subsequent request processing; when planning a service rollout window, this one-time compilation time should be taken into account.

## **04 Explore the Recipe in ModelSphere and Get Started**

The deployment configuration and benchmark metadata for GLM-5.3-Flash on Ascend 910B4 are cataloged in the ModelSphere Model Catalog. You can browse the catalog directly to find deployment recipes matched to your hardware, or inspect the metadata for benchmark records under different workloads:

👉 **Browse all models and deployment recipes**: [ModelSphere Model Catalog](https://modelsphere.tech/models)

👉 **View GLM-5.3-Flash configurations and benchmark metadata**: [GLM-5.3-Flash Recipe Directory](https://modelsphere.tech/recipe?model=glm-5.3-flash-w8a8&id=vllm-tp8-ascend-910b4-1-optimized) · [Model Performance Metadata (metadata.yaml)](https://github.com/modelsphere/model-catalog/blob/master/models/glm-5.3-flash-w8a8/metadata.yaml)

If you have benchmark findings from deploying GLM-5.3-Flash on Ascend 910B4, or from experimenting with vLLM-Ascend graph mode and kernel-fusion optimizations, feel free to open an issue on GitHub with your hardware environment, engine version, and workload configuration, so the community can reproduce and optimize together.

If this hands-on benchmark was helpful, please also consider giving **ModelSphere a Star ⭐** on GitHub to help improve model adaptation and performance optimization across Ascend and other AI accelerators.

👉 **Code, documentation, and community entry points**: [ModelSphere main repository](https://github.com/modelsphere/modelsphere) · [Model Catalog repository](https://github.com/modelsphere/model-catalog)
