**A skill.** Install one with the [skills CLI](https://github.com/vercel-labs/skills); swap in any skill’s name. `#dist` is the branch that holds each skill at its released version.

```bash
npx skills add 'nickolaj-jepsen/agents#dist@grill-me'
```

**A Claude Code plugin.** Install one by its name; the command adds the marketplace the first time.

```bash
claude plugin install spellfix --marketplace nickolaj-jepsen/agents
```

**A pi plugin.** Install it from npm by its name. A plugin that is not on npm yet has another command on [its page](https://nickolaj-jepsen.github.io/agents/plugins/).

```bash
pi install npm:@fireproofed/pi-questions
```

**More at once.** In the Claude Code command, the name `skills` installs every skill, and a [bundle](https://nickolaj-jepsen.github.io/agents/#bundles) such as `plan-build-ship` is a set of skills that work together.
