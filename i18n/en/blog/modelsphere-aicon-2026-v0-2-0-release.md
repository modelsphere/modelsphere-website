---
title: 'ModelSphere Debuts at AICon and Officially Releases v0.2.0: Breaking Down How to Make Private Inference "Run Reliably, Run Fast"'
summary: 'On stage at AICon 2026, Mian Lu, Head of AI Infrastructure at 4Paradigm, unpacked ModelSphere''s enterprise inference architecture—achieving "reliability first, speed second" through SLO-aware rate limiting, elastic autoscaling, stream continuation across crashes, and continuous autotuning. Simultaneously, ModelSphere officially released v0.2.0, delivering unified heterogeneous compute management (`ModelFleet`) and a completely redesigned console.'
cover:
  src: cover.en.jpeg
  alt: 'Cover: ModelSphere debuts at AICon and officially releases v0.2.0'
  width: 1344
  height: 756
---

As enterprise large language model (LLM) adoption moves into deep production territory, simply getting a model "up and running" on a single node is no longer the bottleneck—with open-source engines like vLLM and SGLang, launching a service takes only a few commands. Yet deploying models across private production clusters of thousands or tens of thousands of accelerators, while delivering sustained reliability and efficiency, remains a core challenge for AI infrastructure teams.

On December 18, 2026, Mian Lu, Head of AI Infrastructure at 4Paradigm, presented the open-source inference platform **ModelSphere** at the _"LLM Inference & Compute Scheduling Practices"_ track at AICon 2026 Beijing. Drawing from large-scale production deployments across banking, government/enterprise, energy, and retail sectors, he systematically unpacked how private inference achieves **"run reliably, run fast."** Alongside the talk, **ModelSphere v0.2.0** was officially open-sourced, bringing unified heterogeneous compute orchestration and a redesigned console to the community.

Below, we walk through the core closed-loop architecture for private production alongside the newest capabilities introduced in v0.2.0.

## 01 The Golden Rule of Private Production: Run Reliably First, Run Fast Second

In large-scale deployments across traditional industries, private deployment remains indispensable due to strict data privacy and core IP protection requirements. Across years of delivering production clusters for enterprise clients, 4Paradigm's team distilled one overarching principle: **production inference infrastructure must solve both "running reliably" and "running fast"—and "running reliably" always comes first.**

This reflects a universal tension faced by AI infrastructure teams: business stakeholders naturally focus on "running fast," since higher throughput on the same 100 accelerators translates directly into higher business output, while taking "running reliably" for granted. In real-world production operations, however, maintaining service quality and uninterrupted availability consumes the bulk of engineering effort—only after stability is secured can performance optimizations translate into real production value.

**ModelSphere** is an enterprise-grade open-source inference platform forged through meeting the rigorous demands of clients across banking, energy, retail, and data centers, and officially open-sourced to the community in November 2026 (co-maintained by 4Paradigm and partner Ruisizhilian). It establishes a **complementary division of labor** with underlying inference engines:

- **Underlying Heterogeneous Compute Layer**: Manages NVIDIA, Ascend, and diverse domestic and heterogeneous AI accelerators.
- **Middle Inference Engine Layer**: Leverages open-source engines such as vLLM and SGLang for low-level compute optimizations—including KV caching, speculative decoding, and quantization—while continuously contributing upstream bug fixes and patches discovered in production.
- **Upper Enterprise Inference Service & Operations Layer (ModelSphere Core)**: Aggregates thousands to tens of thousands of accelerators into unified services and APIs, built around four closed-loop capabilities centered on "run reliably, run fast."

![2_1600_3000_gif.jpg](2_1600_3000_gif.jpg)

## 02 User Experience & Cost Efficiency: SLO-Driven Dynamic Rate Limiting and Elastic Autoscaling

In production clusters, ensuring stability while controlling costs starts at two interconnected entry points: traffic admission control and compute scheduling.

### SLO-Oriented Dynamic Rate Limiting: Protecting In-Flight Requests

Physical compute capacity is fixed, while online traffic fluctuates sharply between peaks and troughs. When massive traffic spikes hit all at once, letting every request through degrades or crashes the entire cluster—turning "everyone gets fed" into "nobody gets served." The true purpose of rate limiting is to ensure that admitted requests consistently meet Service Level Objectives (SLOs), while promptly shedding excess load via `429` responses (for upper-layer routers to handle or reroute).

Traditional static rate limiting (hard caps on fixed RPM or TPM) breaks down easily in LLM inference: engine latency is highly sensitive to input and output token lengths. A fixed TPM threshold calibrated from offline benchmarks will either prematurely reject traffic when the cluster still has spare capacity, or fail to prevent overload when real-world prompt length distributions shift.

To solve this, ModelSphere implements **SLO-oriented dynamic rate limiting**, continuously monitoring live **Time to First Token (TTFT)** and **Output Tokens Per Second (OTPS)** across active requests. The moment cluster service quality approaches or crosses predefined SLA redlines, admission control tightens automatically according to configured policies (gradual or immediate throttling), ensuring in-flight requests remain healthy.

![2_1600_3000_gif (1).jpg](2_1600_3000_gif-1.jpg)

### Elastic Compute Autoscaling: Rate-Limiting Signals Drive Scheduling Directly

In early private deployments, enterprises often partitioned accelerators statically (e.g., splitting 10 cards evenly as 5 + 5 between two models), inevitably leaving one model congested with queued requests while the other sat idle.

ModelSphere directly bridges dynamic autoscaling with dynamic rate limiting: **sustained rate limiting on a service is an unambiguous signal of compute shortage.** Using the same closed loop—_define SLO boundaries → continuously observe → compute target replica counts_—the platform automatically scales model instances up or down, and supports two advanced production scheduling features:

- **Workload Priority Preemption**: When co-hosting real-time interactive chat models (such as GLM) alongside queue-tolerant offline or video generation models (such as MiniMax), administrators can define priority tiers so high-priority interactive workloads preempt compute resources first.
- **Independent Prefill-Decode (PD) Disaggregated Scaling**: Under PD-disaggregated architectures, Prefill and Decode nodes scale independently to precisely match shifting ratios of input-to-output token lengths.

## 03 Eliminating Mid-Stream Dropouts: Crash-Resilient Stream Continuation

While rate limiting prevents overload-induced slowdowns, mid-stream generation freezes remain the single sharpest user experience pain point in enterprise deployments—a conversation halts halfway through, forcing the user to start over from scratch.

These interruptions typically stem from the backend inference worker crashing unexpectedly during the Decode phase. Traditional multi-replica failover can route **subsequent new requests** to healthy nodes, but cannot rescue an **in-flight streaming response** already halfway generated.

Initially, the team tackled this by hunting down root causes and submitting bug-fix PRs to vLLM and SGLang—often spending two to three weeks per issue. Yet production reality quickly exposed a structural dilemma: vLLM and SGLang evolve at breakneck speed, and high-concurrency production traffic inevitably uncovers edge-case bugs missed by tests. Every upstream release forced infrastructure teams into a lose-lose choice: upgrade for major speedups and risk new crashes, or stay pinned on an older version and miss out on community performance gains.

This led to a fundamental architectural pivot: **accept that complex inference engines will occasionally crash under heavy production load, and engineer a "coexist-with-crashes" safety net**—introducing an independent **Streaming Continuation Gateway** directly into the inference stack.

While a streaming request is in flight, the gateway executes three tasks in parallel:

1. **Forwarding & Real-Time Buffering**: Streams tokens back to the client while buffering all generated tokens in real time.
2. **Instance Health & Liveness Probing**: Continuously monitors backend worker health and token-generation liveness.
3. **Rerouting & Prefix Continuation**: Upon detecting an instance crash or prolonged stall, the gateway immediately reroutes the request to a healthy replica, concatenates the original prompt with the already-generated tokens as a prefix to seamlessly continue generation, and normalizes final token usage accounting before returning.

With this safety net in place, release velocity was completely unblocked—teams can validate and roll out fast-moving upstream engine versions with confidence. This gateway is also open-sourced as a standalone component ([continuation_gateway](https://github.com/modelsphere/continuation_gateway)) for independent integration.

## 04 Continuous Evolution: Tuning Agent and Live Online A/B Validation

Once reliability is secured, the next priority is sustaining peak performance. Many inference clusters underperform after go-live due to **the sharp divergence between offline benchmarks and live production traffic**: parameters tuned offline for fixed prompt lengths (such as 50K input / 1K output) or static historical logs quickly degrade once real-world length distributions and prefix cache hit rates fluctuate.

Drawing on self-learning practices developed on 4Paradigm's Sage platform, ModelSphere establishes a continuous, traffic-driven optimization loop:

1. **Live Traffic Reservoir**: Continuously captures real request characteristics over sliding production windows to construct representative tuning workloads.
2. **Autonomous Tuning Agent**: Leverages idle cluster capacity to run an autonomous **Tuning Agent** that explores engine parameter combinations automatically, replacing labor-intensive manual trial-and-error.
3. **Live Online A/B Verification**: Candidate configurations are never pushed blindly to 100% of traffic. Instead, they enter live production A/B experiments evaluating real-world cache hit rates, throughput, latency, and business metrics—catching configurations that look good offline but regress under live traffic, and promoting only proven winners to full rollout.

In terms of product packaging, **the Tuning Agent continuous optimization loop is included in the open-source edition of ModelSphere**, while the **Polaris A/B experimentation system** for live traffic comparison is part of the commercial edition.

![fig2-continuation-and-autotune.png](en-fig2-continuation-and-autotune.jpeg)

Beyond general-purpose architecture, the team also collaborates closely with the **ModelHub XC** community to deepen domestic accelerator support—engineering low-level adaptations so that even legacy domestic AI cards (previously stuck on older engine releases like `vLLM 0.6.3`) can run reliably in production on ModelSphere.

## 05 Official Release of ModelSphere v0.2.0: Unified Management of Heterogeneous Compute

The preceding four sections covered the core closed loops that make a single cluster run reliably and fast. When an enterprise compute pool spans multiple heterogeneous chip architectures simultaneously, how do you unify them into a single, seamless inference service? Officially open-sourced on December 19, 2026, **[ModelSphere v0.2.0](https://github.com/modelsphere/modelsphere/releases/tag/v0.2.0)** answers this question with unified heterogeneous compute management (`ModelFleet`), a completely redesigned console, and major engineering upgrades.

![4.jpg](en-4.jpeg)

### Highlight 1: Unified Heterogeneous Compute Management (`ModelFleet`)

In real enterprise compute pools, the same model frequently runs across mixed hardware—a cluster of NVIDIA GPUs, a cluster of Ascend NPUs, and other domestic accelerators. Previously, each hardware pool exposed its own endpoint and service configuration, forcing applications to track which hardware hosted which model and rewrite client configurations whenever capacity scaled, migrated, or experienced partial hardware failures.

In v0.2.0, ModelSphere combines `ModelFleet` with a unified gateway (powered by Higress) to aggregate the same model across heterogeneous hardware into **one service, one model name, and one endpoint**, completely abstracting underlying hardware differences from callers:

![1.png](en-1.jpeg)

- **One Model Name, Unified OpenAI-Compatible Endpoint**: Clients invoke a single `/v1/...` endpoint specifying only the model name (e.g., `model: glm-5.3`) and their API key. The gateway centrally handles authentication, per-caller token accounting, credential translation to internal backends, visible model allowlists, and model aliasing.
- **Tiered Priority & Weighted Traffic Routing**: Each hardware pool joins as a fleet member with configurable priority tiers and weights. Traffic is load-balanced by weight within the active tier and automatically fails over to the next tier if higher-priority members become unavailable.
- **Automatic Rebalancing & Fault Retries**: If any hardware member fails, traffic is automatically redistributed by weight across remaining healthy members. If a backend returns `429 / 502 / 503 / 504`, the gateway automatically retries against the next available backend.
- **Zero Client Changes When Adding or Removing Hardware**: Newly onboarded hardware pools join routing automatically, while taking a pool offline for maintenance requires only setting it to `disabled`—with zero changes on the application side.
- **More Resilient Streaming**: Built-in repetition detection truncates infinite generation loops in real time, alongside new **TTFT timeout** and **stall timeout** protections. Additionally, the engine Helm chart now integrates `continuation_gateway` as an optional sub-chart for automatic mid-stream crash recovery.

### Highlight 2: Redesigned Console (`Console 0.3`)

v0.2.0 introduces a ground-up console redesign that dramatically lowers deployment and day-2 operational barriers:

- **Guided Inference Service Wizard**: Adds a step-by-step creation wizard and full-screen launcher covering model recipe selection, accelerator allocation, and role-based resource configuration—eliminating the need to memorize complex CLI flags.
- **Unified Visual & Interaction System**: Standardizes list views, detail pages, and side drawers under a cohesive design language.
- **Plugin-Based Extensible Architecture**: Natively supports plugin extensions, modularizing core inference workflows as built-in plugins so enterprises can extend custom capabilities cleanly.

![c741880d2359d36d8bf48c2545df540f.jpg](en-c741880d2359d36d8bf48c2545df540f.jpeg)

### Additional Engineering Upgrades & Getting Started

- **Expanded Model Catalog**: Adds validated Ascend 910B4 recipes (covering GLM-5.3-Flash, Qwen3.6, and the Qwen4 series), adds MiniMax H3 video generation recipes (with dedicated GPU-specific variants), and introduces max-concurrency declarations in recipes.
- **Kubernetes-Free Quickstart via Docker**: Adds Docker-based deployment pairing a containerized routing layer with single-node engine containers across both NVIDIA and Ascend hardware—ideal for rapid evaluation on a few machines (Kubernetes remains recommended for production clusters).
- **Complete Air-Gapped & Multi-Architecture Support**: Adds `arm64` container images and offline bundles enabling direct console deployment in air-gapped environments without GitHub access, complete with a full offline installation walkthrough for Ascend 910B4.
- **Observability & Upgrade Notes**: Adds monitoring and alerting for video generation services alongside per-role dashboards for PD-disaggregated Router, Prefill, and Decode replicas. Because v0.2.0 introduces new CRDs, users upgrading from v0.1.0 should run `make helm-bootstrap ENV=<env>` per the [Upgrade Guide (upgrading.md)](https://github.com/modelsphere/modelsphere/blob/main/docs/upgrading.md) before applying chart updates.

---

From the four closed-loop pillars of "run reliably first, run fast second" to unified heterogeneous compute management and the redesigned console in v0.2.0, ModelSphere continues to evolve around the real-world demands of private enterprise AI production. Explore the new release and latest recipes via the links below:

👉 **View v0.2.0 Full Release Notes & Downloads**: [ModelSphere v0.2.0 Release](https://github.com/modelsphere/modelsphere/releases/tag/v0.2.0)

👉 **Browse All Models & Deployment Recipes**: [ModelSphere Model Catalog](https://modelsphere.tech/models)

👉 **Explore Source Code & Standalone Components**: [ModelSphere Main Repository](https://github.com/modelsphere/modelsphere) · [Streaming Continuation Gateway (continuation_gateway)](https://github.com/modelsphere/continuation_gateway)

If you are working on multi-accelerator heterogeneous scheduling or private LLM deployment, feel free to open an issue on GitHub to share your production insights. If this walkthrough or ModelSphere v0.2.0 helps your team, consider giving **ModelSphere a Star ⭐** on GitHub to help build better open-source enterprise inference infrastructure!
