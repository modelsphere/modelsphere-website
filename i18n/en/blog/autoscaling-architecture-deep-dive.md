---
title: "How Can a Shared GPU Pool Scale on Demand Across Multiple Models? A Deep Dive into ModelSphere's Autoscaling Architecture"
summary: "In production inference scenarios with fluctuating traffic and multiple models sharing a GPU pool, autoscaling must improve cluster utilization while maintaining the user experience and service-level objectives (SLOs). Starting with the business value and design challenges of LLM autoscaling, this article breaks down ModelSphere's two-layer scaling architecture: centralized policy decisions and decentralized, safe execution."
cover:
  src: cover.en.png
  alt: "How Can a Shared GPU Pool Scale on Demand Across Multiple Models? A Deep Dive into ModelSphere's Autoscaling Architecture"
  width: 1672
  height: 941
---

> Running large language model inference services in production means
> handling peak and burst traffic to maintain responsive user
> experiences, while avoiding idle GPUs and unnecessary costs during
> off-peak periods. This article starts with the core business scenarios
> for LLM autoscaling and explains how ModelSphere balances
> service-level objectives (SLOs), cross-model priority-based resource
> allocation, and workload-change safety in a shared compute pool.

Once LLM inference services become part of everyday production
workloads, static GPU allocation quickly runs into a mismatch between
compute supply and actual demand. This problem is particularly evident
in two scenarios:

The first is **traffic that fluctuates between peaks and troughs**.
Online conversations, office assistants, and business API calls often
arrive in concentrated bursts at certain times, while request volumes
drop noticeably at night and during off-peak periods. If every service
permanently reserves enough GPUs for peak traffic, many GPUs sit idle
during quieter periods, reducing overall utilization. If GPU allocations
are tightened to match average demand, requests may queue up or be
rejected under overload when traffic peaks.

The second is **multiple models sharing the same GPU resource pool**.
Enterprise clusters typically run high-priority models serving core
business workloads alongside lower-priority models used for internal
tools and asynchronous batch processing. When a core business workload
experiences a sudden traffic spike and no GPUs are available in the
pool, excess capacity above the guaranteed minimum of lower-priority
services needs to be reallocated promptly. Once the peak subsides, that
capacity can be returned smoothly.

**This is the core business value of LLM autoscaling**: dynamically
adjusting model replicas in response to actual workloads, protecting
user experience during peak periods, reclaiming idle compute during
off-peak periods, and coordinating GPU allocation according to business
priorities when the shared pool is fully occupied.

Applying this approach to LLM inference is not as simple as reusing the
autoscaling mechanisms commonly used for traditional microservices,
which are typically based on CPU utilization or a single QPS metric.
Doing so often presents three challenges:

1.  **Request costs vary significantly, so QPS alone cannot reflect the
    actual user experience**: Ten requests can have very different
    compute and memory requirements depending on whether they are short
    Q&A queries or long-context summaries involving 32K tokens. Request
    volume alone cannot tell whether users are experiencing longer
    time-to-first-token delays, slower generation, or outright request
    rejections.
2.  **GPU resources are scarce and services are interdependent**: GPUs
    are often shared by multiple services. When the resource pool is
    fully occupied, scaling up one service may require another service
    to give up part of its allocation. If each service makes scaling
    decisions independently, resource contention can easily arise.
3.  **Starting and stopping instances is expensive, and frequent scaling
    can cause instability**: Loading large model weights can take tens
    of seconds or even minutes. During scale-down, existing instances
    must also finish processing in-flight streaming responses. Without
    controlled scaling intervals, repeated start-and-stop operations can
    increase online latency fluctuations.

To address these challenges, ModelSphere adopts a two-layer architecture
based on **"Centralize Scaling Policy, Decentralize Safe Execution."**
The upstream centralized decision layer calculates appropriate quotas
based on user-experience metrics and a global GPU ledger. Downstream
controllers in the cluster then apply workload changes subject to local
safety guardrails. The following sections use an example in which a
low-priority service, Model A, and a high-priority service, Model B,
share 10 GPUs, with each replica consuming one GPU, to explain how this
architecture works in ModelSphere.

## 01 Two-Layer Architecture and Four Replica States: Separating Policy Decisions from Safe Execution

In a shared GPU pool running multiple models, a complete scaling
operation passes through four stages: capacity estimation, global quota
allocation, workload target updates, and the starting or stopping of
underlying Pods. ModelSphere defines these stages as four observable
replica states, making the inputs and outputs at each layer clear and
traceable:

| Replica State           | Meaning                 | Role in the System                                                                                                                                                                                             |
| ----------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`idealReplicas`**     | Ideal replica demand    | The ideal number of replicas calculated by the capacity estimator based on service-level objectives (SLOs), current workload, and local minimum and maximum limits                                             |
| **`allocatedReplicas`** | Globally approved quota | The target quota determined by the global planner according to the GPU pool's total budget, service priorities, and preemption rules, then published through the `/decisions` endpoint                         |
| **`appliedReplicas`**   | Target actually applied | The number of replicas written to the workload's `spec.replicas` by the execution-layer controller after local limits and safety guardrails have been checked                                                  |
| **`physicalReplicas`**  | Physical runtime state  | The number of replicas currently ready to serve traffic in the cluster (`status.currentReplicas`), together with the actual Pod states, including Pods waiting to be scheduled or being drained and terminated |

Around these four states, ModelSphere divides its autoscaling system
into two layers. The upper layer, **Decision Generator**
(`slo-scaler-decision-gen`), receives SLO telemetry from each service,
the number of ready replicas, and available capacity in the GPU pool. It
uses capacity estimation to produce `idealReplicas`, after which the
global planner coordinates allocations and generates
`allocatedReplicas`. The lower layer, **LLM Operator** (`llm-operator` /
`LLMScaler`), retrieves the approved absolute quotas through
`GET /decisions`, checks local constraints and safety guardrails,
updates the Kubernetes workload's `spec.replicas`, and continuously
reports the latest runtime state back to the decision layer.

![ModelSphere two-layer autoscaling
architecture](fig1-dual-layer-architecture-en.png)

_Figure 1: ModelSphere's two-layer autoscaling architecture. The
centralized upstream decision layer handles capacity estimation and
global GPU allocation, while the distributed downstream execution layer
safely reconciles workloads under local constraints._

Let's follow the data flow to see how the decision and execution layers
work.

## 02 Capacity Estimation: Using User-Experience Metrics and Two "Clocks" to Control Scaling

### Evaluating Three User-Experience (SLO) Metrics Together

To accurately reflect the service quality of LLM inference,
ModelSphere's Capacity Estimator uses **SLO metrics** as its primary
basis for evaluating workload conditions. It combines three signals:

- **TTFT (Time to First Token)**: The time between a user submitting a
  request and seeing the first output token. It reflects input
  queueing and prefill pressure.
- **OTPS (Output Tokens Per Second)**: The number of tokens generated
  per second after output generation begins. It reflects the
  smoothness of the decoding phase.
- **Rejection (Request Rejection Rate)**: The proportion of requests
  rejected due to overload. It indicates whether the service has
  reached its admission-capacity limit.

The estimator also checks the number of valid requests and rejection
samples within the measurement window to filter out noise from one or
two occasional slow requests. Take the high-priority service Model B in
our example: when a traffic peak arrives and requests are still being
admitted, but `TTFT` rises significantly above its target threshold, the
estimator can identify increasing queueing pressure and raise
`idealReplicas` from 2 to 3.

### Using Cooldown and Comfort—the Two "Clocks"—to Scale Up Promptly and Scale Down Steadily

Because LLMs take a relatively long time to start, scaling down as soon
as traffic fluctuates can easily lead to repeated cycles of scaling down
and then scaling back up. To prevent this, the decision layer sets two
time-based conditions for routine scaling:

- **Clock 1: Cooldown**

  The timer starts from the last time the target replica count
  actually changed. By default, routine scale-ups have a cooldown of
  **15 minutes**, while routine scale-downs have a cooldown of **30
  minutes**. If the target value remains unchanged across several
  consecutive decision cycles, the timer continues accumulating rather
  than resetting. When the online rejection rate reaches the alert
  threshold, scale-up can take an **emergency path that bypasses the
  cooldown**, prioritizing service availability.

- **Clock 2: Comfort**

  A service operating just above its SLO thresholds can easily violate
  them as soon as replicas are removed. Routine scale-down therefore
  requires sufficient headroom in the metrics. For example, the
  default conditions require `TTFT` to be below half its upper limit
  and `OTPS` to be above twice its lower limit. The service must
  remain in this comfort zone for a cumulative **20 minutes**, and the
  rejection rate in the current cycle must also be low, before
  scale-down is allowed.

  If the metrics fall back into the range where they still meet the
  SLOs but have insufficient headroom, the comfort-zone timer is
  reset. If monitoring data collection is briefly interrupted without
  any observed SLO violation, the timer pauses and retains its
  accumulated progress, preventing monitoring fluctuations from being
  mistaken for a drop in traffic.

![Combined two-clock validation for routine
scale-down](fig2-dual-clock-scaledown-en.png)

_Figure 2: Illustration of the two-clock validation for routine
scale-down using the default parameters. Although the 20-minute
comfort-zone requirement has been met by 12\:25, the system waits until
the 12\:30 scale-down cooldown expires before triggering scale-down._

## 03 Global GPU Planning: Protecting Minimum Allocations, Distributing Spare Capacity, and Preempting Resources in a Shared Pool

Suppose Model B calculates `idealReplicas = 3`. The shared resource pool
has 10 GPUs in total, all currently occupied by low-priority Model A (8
GPUs) and high-priority Model B (2 GPUs). If each service makes scaling
decisions based only on its own metrics, Model B cannot scale up because
no GPUs are available.

ModelSphere introduces a **Global GPU Planner** in the decision layer to
maintain a unified resource ledger. It aggregates available GPU capacity
across all `Ready` and schedulable nodes in the cluster, and combines
this information with the actual number of GPUs required by each model
replica. It then allocates resources according to three rules:

1.  **Protect minimum allocations first**: Prioritize the minimum
    replica count (`minReplicas`) configured for each service in the
    pool to ensure that baseline service capacity remains online.
2.  **Distribute remaining capacity by priority**: After deducting the
    guaranteed minimum allocations, distribute the remaining GPUs to
    scale-up requests in descending order of business priority.
3.  **Trigger priority preemption when the pool is full**: If the pool
    is fully occupied and high-priority Model B still needs to scale up,
    the planner transfers **one GPU of Model A's capacity above its
    guaranteed minimum** to Model B within the same decision cycle. This
    involuntary handoff is allowed to **bypass Model A's routine
    30-minute scale-down cooldown**, and the planner directly publishes
    the new quotas: `A = 7` and `B = 3`.

![Priority quota transfer in a shared 10-GPU
pool](fig3-gpu-preemption-en.png)

_Figure 3: When the 10-GPU shared pool is fully occupied, the Global GPU
Planner transfers one GPU allocation above the low-priority service's
guaranteed minimum to the high-priority service._

In production planning, two boundary conditions for global preemption
also need to be considered:

- **The minimum replica limit determines how much capacity can be
  reallocated**: The GPU can be transferred only if Model A's
  `minReplicas` allows it to scale down to 7. If A's minimum is set to
  8, B's approved allocation remains at 2 even if B has a higher
  priority. If the sum of all services' guaranteed minimum allocations
  exceeds the physical GPU capacity, the planner still preserves those
  minimum allocations and leaves the underlying scheduler to queue the
  Pods.
- **Pool-level totals differ from node-level topology constraints**:
  The global ledger counts GPUs across the resource pool, but the
  final placement of Pods is also constrained by node topology. For
  example, a model may require four GPUs on the same machine, while
  the four available GPUs in the pool are distributed across two
  servers. Alternatively, a node may have external resource usage that
  is not included in the ledger. In either case, the workload must
  wait until a node that satisfies the topology requirements has
  sufficient capacity.

## 04 Safe Local Execution: Idempotent Targets, Guardrails, and Asynchronous Handoffs

Once the global quotas have been determined, the **LLM Operator**, which
runs inside the cluster, is responsible for execution. The
responsibilities of the decision and execution layers are as follows:

| Dimension                | Decision Generator (Centralized Decision Layer)                                                        | LLM Operator (Local Execution Layer)                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| **Core action**          | Publishes target quotas for each service based on SLOs, business priorities, and the global GPU budget | Periodically reads `replicas.active` through the Custom Provider and reconciles workloads                        |
| **Stability mechanisms** | Coordinates the next round of target quotas through Cooldown, Comfort, and global preemption           | Enforces local replica limits, per-cycle scale-down step limits, and three safety guardrails                     |
| **Observability**        | Exposes each service's ideal demand and globally approved quota                                        | Exposes the value actually applied, reasons for deferred changes, and the workload's current ready replica count |

The two layers exchange **absolute targets**. For example, a command of
`B = 3` means "set the target replica count to 3," not "add one replica
to the current count." Even when network retries or repeated reads
occur, the Operator can compare the target with the workload's current
`spec.replicas` idempotently, avoiding duplicate scale-ups. If the
decision endpoint is temporarily unavailable, the Operator keeps the
workload's current configuration and continues enforcing local minimum
and maximum limits.

### Disabling the Local Scale-Down Stabilization Window to Avoid Blocking Global Preemption

Kubernetes' native autoscaling mechanism typically includes a local
scale-down stabilization window, which delays scale-down by retaining
the highest recent recommendation. However, in a shared pool where
resources are preempted across services, this can cause a resource
deadlock. For example, if Model A's local stabilization window retains
its historical high value of `8`, the global planner may have already
issued `A = 7` to free a GPU for Model B, while the local controller
continues to hold A at `8`.

Therefore, in ModelSphere's Custom Provider mode, the practical
configuration sets the local scale-down stabilization window,
`spec.scaleDown.stabilizationWindowSeconds`, to `0`. Routine
anti-flapping logic and cross-service preemption are centralized in the
upstream decision layer, preventing conflicting stabilization mechanisms
between the two layers.

### Using Three Safety Guardrails to Protect Workload Changes

After the local stabilization window is set to `0`, the LLM Operator's
three built-in guardrails take responsibility for keeping workload
changes safe:

1.  **Rollout Guard**: If a workload is undergoing a rolling update of
    its image or model version, scaling is deferred to avoid combining a
    version change with a replica-count change.
2.  **Settle Guard**: If the ready replica count has not yet caught up
    with the target after the previous scaling operation, further
    scale-down is deferred until the workload has stabilized.
3.  **Step Limit**: Limits the number of replicas that can be removed in
    a single reconciliation cycle. For example, if the target is reduced
    from 8 to 5 and the step limit is 1, the first cycle changes the
    target only to 7, releasing capacity gradually.

To prevent a stalled rollout from occupying GPUs indefinitely, the
guardrails also include a **timeout-based progression mechanism**. Once
the waiting time exceeds a predefined threshold, the Operator continues
applying the deferred change according to the scale-down step limit,
balancing change safety with resource reclamation.

![LLM Operator safe reconciliation
flow](fig4-operator-guards-en.png)

_Figure 4: After the local scale-down stabilization window is disabled,
the LLM Operator reconciles workloads using replica-bound checks, step
limits, and safety guardrails._

### Asynchronous Draining and Transition-Period Stability During Preemption Handoffs

There is another engineering detail that must be considered when
transferring quotas across services: **quota updates are synchronous,
but the physical handoff of GPUs is asynchronous.**

When the same decision cycle issues `A = 7` and `B = 3`, and the two
Operators update their respective workloads, Model A's old Pod scheduled
for termination first stops accepting new requests and performs a
**graceful drain**. This protects long, in-progress streaming responses
from being interrupted. The Pod exits and releases its physical GPU only
after all in-flight generations have completed.

Meanwhile, the newly created third Pod for Model B may briefly remain in
the `Pending` state. Once Model A releases the GPU, the Pod can be
scheduled, load the model weights, pass its health checks, and begin
serving traffic.

![Asynchronous handoff and transition protection during cross-service
quota transfer](fig5-async-handoff-en.png)

_Figure 5: During a cross-service quota handoff, the low-priority
service's old instance drains gracefully while the high-priority
service's new instance waits for scheduling and model loading. The
decision layer also provides transition-period protection against
scaling oscillations._

During this asynchronous handoff window, cluster monitoring may briefly
show a gap between the updated target and the ready capacity. To prevent
the decision layer from misinterpreting metrics that have not yet
recovered and proposing an opposite scaling action, **Decision Generator
automatically compares the "committed target quota" with the "currently
observed ready replica count." It suppresses reverse scaling estimates
during the transition period and waits for physical capacity to converge
smoothly.**

## 05 Three Operational Trade-Offs and Open-Source Resources

Autoscaling for LLM inference is fundamentally about finding the right
balance among **service responsiveness, GPU compute costs, and
workload-change stability**. Before applying this architecture to a
production cluster, it is recommended that you replay real business
traffic and evaluate three key trade-offs:

1.  **How much idle headroom should be reserved in the shared pool?**

    Keeping more GPUs idle as hot standby capacity allows new replicas
    to be scheduled and started more quickly when traffic spikes, but
    increases idle costs during off-peak periods. Reserving no spare
    capacity improves static utilization, but high-priority scale-ups
    must wait for lower-priority instances to drain and release GPUs.
    Replay historical peak traffic with different hot-standby ratios,
    then compare the **idle GPU ratio, new-replica queueing time, and
    SLO compliance rate** to determine an appropriate setting.

2.  **Where should the scale-down pace and lower-priority minimum
    allocation be set?**

    A longer `Comfort` accumulation period and a smaller per-cycle
    scale-down step make service operation more stable, but also slow
    down resource reclamation. A higher `minReplicas` for lower-priority
    services improves their resilience to workload fluctuations, but
    leaves less elastic capacity available for higher-priority services
    when the pool is full. It is recommended to validate two scenarios
    in particular: **a rapid second traffic spike after an initial
    drop** and **a sudden high-priority traffic spike while the
    lower-priority service still has active requests**.

3.  **Should cross-service preemption use parallel submission or
    sequential confirmation?**

    By default, the system submits the high-priority scale-up at the
    same time it updates the lower-priority scale-down. This allows the
    Kubernetes scheduler to begin processing the changes as early as
    possible, reducing end-to-end handoff time. If a particular scenario
    requires a strict order of operations, the additional waiting time
    and state-coordination complexity introduced by cross-service
    release confirmation should be weighed carefully.

This autoscaling capability is now part of the ModelSphere open-source
ecosystem. After deploying a Kubernetes inference cluster with
ModelSphere, you can configure replica limits, target latency and
throughput thresholds, and priority policies in the SLO panel for the
service in the console or in the `LLMScaler` resource:

👉 **Platform deployment and overall architecture**: [ModelSphere main
repository](https://github.com/modelsphere/modelsphere)

👉 **Source code for the core autoscaling components**: [SLO decision
generator
(`slo-scaler-decision-gen`)](https://github.com/modelsphere/slo-scaler-decision-gen)
· [Workload scaling controller
(`llm-operator`)](https://github.com/modelsphere/llm-operator)

If you have experience or new requirements related to multi-model shared
GPU pools, traffic-shaping workloads, or SLO-based autoscaling, feel
free to open an Issue or PR on GitHub. If you found this architecture
deep dive useful, please consider giving **ModelSphere a Star ⭐** to
support our continued work on open-source inference infrastructure.
