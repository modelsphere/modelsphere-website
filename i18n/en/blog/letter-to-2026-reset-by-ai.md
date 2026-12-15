---
title: 'A Letter to 2026, Reset by AI: Why ModelSphere Bets on "Heterogeneity" and "Autonomy"'
summary: 'The story behind ModelSphere: Over the past year, what has the team experienced on the front lines of domestic heterogeneous compute and the rapid evolution of AI agents? Mian Lu, Head of AI Infrastructure at 4Paradigm, was invited to join Zhihu''s "Reset 2026" roundtable to reflect on the foundational thinking behind betting on "heterogeneity" and "autonomy."'
cover:
  src: cover.en.jpeg
  alt: 'Cover: A Letter to 2026, Reset by AI — Why ModelSphere bets on "Heterogeneity" and "Autonomy"'
  width: 2720
  height: 1530
---

Previously, we shared many hands-on deployment guides and benchmark results for ModelSphere across various chips and models. This time, let's switch perspectives and look at **the story behind the ModelSphere project**—over the past year, what shifts has an engineering team on the front lines of AI infrastructure witnessed? And why have we doubled down on "heterogeneity" and "autonomy" as ModelSphere's core evolutionary directions?

Recently, Mian Lu—Head of the AI Infrastructure Department at 4Paradigm and Lead of ModelSphere—was invited to participate in Zhihu's roundtable _"A Letter to Us, Reset by AI | Reset 2026"_ to write a year-end reflection around the prompt: _"As a technologist, how would you summarize your 2026?"_ Below is the full text of his response:

## My 2026: Technology Is Accelerating—Direction Matters More Than Speed

Looking back at 2026, this has been the year of the most dramatic industry transformation I have experienced in over a decade of computer systems R&D. From pursuing my Ph.D. in computer science to working in research, systems engineering, and eventually leading engineering teams, my career has always revolved around foundational systems—including databases, distributed systems, storage, and heterogeneous computing. This year, my primary focus has been on large language model (LLM) inference infrastructure, leading the team in continuously building **ModelSphere** (https://github.com/modelsphere/modelsphere), a production-grade LLM inference infrastructure platform.

![ModelSphere homepage: open source platform for production deployment and inference optimization](fig1-modelsphere-platform-en.png)

There has been a fascinating duality to this year: on one hand, we are building the infrastructure that powers AI; on the other hand, AI is fundamentally changing the way we build that very infrastructure. As both a builder in the AI industry and a heavy user of AI, I have had the privilege of observing this technological shift from two distinct vantage points. It has been a year filled with excitement and pressure—one in which many long-held assumptions were overturned.

### I. Working Inside the AI Industry, Yet Still Feeling Outpaced by AI

If I had to summarize this year's pace of work in a single word, it would be **"acceleration."** New models, chips, and inference frameworks are emerging one after another. While developing inference infrastructure, we frequently encounter situations where a deeply optimized technical solution is almost immediately confronted with a new model architecture, a different hardware platform, or an entirely new workload pattern. Even working inside the AI industry and interacting with cutting-edge technologies daily, it is difficult to maintain a complete grasp of everything unfolding across the field.

As a technical leader, one of my biggest challenges this year has been making sound architectural decisions amid such high uncertainty. Which technologies merit long-term investment, and which are merely transient optimizations? How do we respond rapidly to market demands without trapping the team in an endless cycle of reactive chasing? Rather than trying to master every new technique, I have come to place far greater value on identifying relatively certain, long-term trends amid the noise. This year, two trends stood out above all: the diversification of the compute ecosystem, and the growing capability of AI agents to solve complex engineering problems.

### II. The Rise of Domestic Compute Reinforced My Conviction in Heterogeneous Computing

One of the most noticeable shifts in my work this year has been engaging with a rapidly growing variety of AI chips across different architectures and vendors—particularly domestic compute hardware. Over the past few years, LLM infrastructure evolved largely around a relatively homogeneous hardware ecosystem. However, as domestic AI chips and their software stacks continue to mature, alongside the emergence of diverse AI accelerators globally, I am increasingly convinced that **heterogeneity is not a temporary transitional phase—it is the permanent, long-term state of the AI compute ecosystem.**

From a technical standpoint, different chips vary dramatically in compute throughput, memory bandwidth, interconnect topology, and software maturity. Even for the exact same model, the optimal operator implementations, parallelism strategies, and resource scheduling policies can differ completely across hardware platforms. The real challenge is not merely getting a model to run on domestic chips—it is unlocking each chip's unique architectural strengths to achieve competitive performance and cost-efficiency. Achieving this requires not only relentless effort from chip vendors, but also the collective advancement of the foundational software ecosystem.

This is precisely why we solidified **heterogeneity** as a core pillar of ModelSphere this year. Through a unified inference infrastructure, we aim to abstract away unnecessary low-level hardware differences and lower the cost of model adaptation and performance tuning, empowering enterprises to choose compute freely based on real business requirements and ROI. On a personal level, applying years of experience in heterogeneous computing and distributed systems toward building out the domestic compute ecosystem has been deeply rewarding.

### III. What Truly Shocked Me This Year Was the Leap in Agent Capabilities

If I had to pick one technological breakthrough in 2026 that genuinely reshaped my perspective, it would be **AI Agents**. Large models have evolved from knowledgeable Q&A assistants into autonomous agents capable of analyzing complex problems, designing solutions, running experiments, and iterating based on empirical feedback. Even more exciting to me is that this capability is now penetrating beyond application-layer software development into low-level systems software.

Seeing milestones this year—such as Anthropic using multiple collaborating Claude agents to build a C compiler, or AI authoring and porting low-level GPU kernels—hit me far harder as a lifelong systems engineer than watching AI generate a complete website or web app. Compilers, low-level kernels, and systems performance optimization have historically demanded deep domain expertise and years of engineering intuition. While agents still have limitations in these areas today, their trajectory is already compelling us to rethink how systems software will be engineered in the future.

This sparked a new realization: **Since agents are beginning to demonstrate the ability to develop and optimize systems-level software, why not empower AI infrastructure itself to continuously self-optimize through agents?** In real-world production environments, hardware, models, and traffic patterns are in constant flux—the optimal configuration today may no longer be optimal tomorrow. Meanwhile, systems performance optimization naturally provides clear, quantifiable feedback signals: throughput, latency, and resource utilization can all be precisely measured, and candidate optimizations can be validated through automated experiments. This creates an ideal environment for autonomous agent exploration.

Guided by this vision, we began introducing **AutoTune** powered by a Tuning Agent into ModelSphere this year—gradually connecting real workload profiling, bottleneck identification, optimization exploration, and experimental verification into a closed loop. This marks our first step toward **autonomous** infrastructure. Looking ahead, we envision inference infrastructure that can autonomously detect issues in dynamic production environments and continuously optimize itself within strict bounds of service quality and system stability.

In fact, heterogeneity and autonomy reinforce each other: the proliferation of heterogeneous compute continuously increases system complexity, while advances in agent capabilities provide a powerful new paradigm for taming that complexity. For over a decade, I have focused on making computer systems run more efficiently; today, I have the opportunity to let the AI running on top of those systems help optimize the underlying infrastructure itself. That is one of the things that excites me most this year.

### IV. When Implementation Becomes Easier, What Truly Matters?

As an R&D leader, I have also spent much of this year reflecting on how AI is reshaping software engineering organizations. When a strong engineer augmented by agents can accomplish what previously required a multi-person team, our traditional assumptions about engineering velocity, team sizing, and even talent evaluation deserve a fresh look. Writing code is becoming steadily easier, which makes the ability to frame problems, architect solutions, and exercise sound judgment over outcomes far more critical.

Earlier in my research career, I focused mostly on whether a problem could be solved and whether we could solve it better than anyone else. Today, I care far more about whether the problem itself is worth solving. **As the cost of executing an idea continues to fall, the value of choosing the right direction rises proportionally.** That has been one of my most important takeaways across both engineering and leadership this year.

### Final Thoughts

2026 has not been an easy year, yet it has been a long time since I felt this level of anticipation for where technology is heading. Many ideas that once lived solely in academic papers—or even pure imagination—are now within reach of real-world engineering.

In 2027, I hope to continue driving ModelSphere's exploration across both heterogeneity and autonomy, while preserving my own curiosity for new technologies and refusing to be boxed in by past experience. As a computer systems engineer, being able to witness and participate firsthand in a technological transformation of this magnitude is an extraordinary privilege.

---

Guided by the dual pillars of **Heterogeneity** and **Autonomy**, ModelSphere continues to iterate rapidly. We warmly invite you to try it out, share feedback, and build with us!

👉 **Source Code & Quickstart**:  
https://github.com/modelsphere/modelsphere

👉 **Learn More**:  
https://modelsphere.tech/

---

**_Zhihu Roundtable Event: "A Letter to Us, Reset by AI | Reset 2026"_**

If you are also reflecting on the transformations and insights brought by AI over the past year, join Zhihu Tech's year-end special roundtable, _"A Letter to Us, Reset by AI | Reset 2026."_ Running from December 2, 2026, through January 15, 2027, the event brings together practitioners across industries to discuss technological evolution, industry trajectories, and what rapid progress means for the people living through it. Mian Lu, Head of AI Infrastructure at 4Paradigm, is one of the featured guests.

Click to learn more: https://www.zhihu.com/roundtable/reset2026

![Zhihu annual event poster: A Letter to Us, Reset by AI | Reset 2026](fig2-zhihu-reset-2026-poster-en.jpeg)
