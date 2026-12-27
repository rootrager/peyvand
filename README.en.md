<p align="center">
  <a href="README.md">فارسی</a> · <strong>English</strong>
</p>

<p align="center">
  <img src="docs/assets/peyvand-banner.png" alt="Peyvand — Local AI Learning Harness" width="100%">
</p>

<h1 align="center">Peyvand (پیوند)</h1>

<p align="center"><strong>A local AI learning harness — adaptive teaching, structured practice, protected assessments, and a persistent knowledge graph.</strong></p>

Peyvand turns your AI models into a personal, local-first tutor that measures what you actually understand, builds a dependency map to your goal, teaches one reasoning step at a time, and keeps a persistent knowledge graph across sessions.

Built on the open-source foundation of [LearnHarness](https://github.com/amosblomqvist/learnharness) (AGPL-3.0) and enriched with learning-science protocols inspired by [SenPai Academy](https://github.com/MatinSenPai/senpai-academy).

## Key capabilities

- **Measure & map first:** Before teaching, the Prober locates the boundary of your current understanding and constructs a live Mermaid dependency map to your goal.
- **4 Teaching Modes:** Switch between **Balanced**, **Socratic**, **Concise**, and **Gentle & Intuitive** in Settings or mid-session.
- **Adaptive Repair & Runtime Guards:** Every reasoning step ends with a check. After 2+ consecutive misses, adaptive repair steers the tutor to change angles, simplify premises, or build a visual/demo. Runtime `ToolCallHooks` keep checks anchored to the active plan.
- **Hint (`H0–H6`) & Mastery (`L0–L4`) separation + Protected Assessments:** Practice strictly distinguishes assisted solutions (`L2/H1–H6`) from unaided independent work (`L3/H0`) and transfer to changed constraints (`L4/H0`). Toggle **Exam · H0** for Protected Assessment mode where runtime guards block hints until the final verdict.
- **Verified Interactive Demos & Side Questions:** Generated HTML demos pass an offline static quality gate (`aria-live`, `prefers-reduced-motion`, zero network/storage calls, reset control) plus headless verification. Open a floating Side Question anywhere in a lesson and save any Q&A to **FSRS-6 Flashcards** in one click.
- **Session Handoff & Obsidian Export:** Home surfaces unfinished lessons (with progress bars), recent weak spots, and due flashcards. Export any session to **Obsidian** (YAML frontmatter, Mermaid plan, `[[wikilinks]]`, or a 4-file Protocol 0.4 bundle) or copy a **Portable Handoff** block to resume in any other agent.
- **Persian & English first-class typography:** Ships with **Midnight Ink + Warm Amber** (dark) and **Peyvand Warm Paper** (light) themes, **Vazirmatn** + **Source Sans 3** + **JetBrains Mono**, and automatic per-block `BiDi` alignment.

## Quick start

```bash
git clone https://github.com/rootrager/peyvand.git
cd peyvand
npm ci
npm run plugins:setup
npm run dev        # http://localhost:3000
```

Desktop development (Electron + Next.js):

```bash
npm run desktop:dev
```

Checks:

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

## Credits & License

- Upstream foundation: [LearnHarness](https://github.com/amosblomqvist/learnharness) by Amos Blomqvist.
- Learning-science inspiration: [SenPai Academy](https://github.com/MatinSenPai/senpai-academy) by MatinSenPai.
- Licensed under [AGPL-3.0](LICENSE).
