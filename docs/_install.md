**A skill.** Install one with the [skills CLI](https://github.com/vercel-labs/skills); swap in any skill’s name. `#dist` is the branch that holds each skill at its released version.

```bash
npx skills add 'nickolaj-jepsen/agents#dist' --skill grill-me
```

**A Claude Code plugin.** Add the marketplace once, then install the plugin you want.

```bash
claude plugin marketplace add nickolaj-jepsen/agents
claude plugin install spellfix@nickolaj-jepsen
```

**More at once.** In Claude Code, `skills@nickolaj-jepsen` from the same marketplace is every skill, and a [bundle](https://nickolaj-jepsen.github.io/agents/#bundles) such as `plan-build-ship@nickolaj-jepsen` is a set of skills that work together. For pi, each [plugin’s page](https://nickolaj-jepsen.github.io/agents/plugins/) has its install command.
