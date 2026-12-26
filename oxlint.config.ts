const INTERNAL = {
  group: ["@agents/kit-*/internal.ts"],
  message:
    "internal.ts is a component's own helpers, shared between its drawings and the catalogue, not its API. Use what the component's drawing exports (the parts its manifest declares).",
};

const TEST_TOOLING_MSG =
  "Shipped code does not import the test tooling (@agents/testkit, @agents/drive, tools/drive) or a test helper (an e2e/ or test/ folder, a *.spec, *.test or *.scenarios file). Keep that in a spec, a scenario or an e2e/ file. See docs/authoring.md#import-boundaries.";

const TEST_TOOLING_GROUPS = {
  group: ["@agents/testkit", "@agents/testkit/**", "@agents/drive", "@agents/drive/**"],
  message: TEST_TOOLING_MSG,
};

const TEST_TOOLING_PATHS = [
  { regex: "(^|/)(tools/drive|packages/testkit)(/|$)", message: TEST_TOOLING_MSG },
  {
    regex: "^\\.{1,2}/(.*/)?(e2e|test)/|^\\.{1,2}/(.*/)?[^/]*\\.(spec|test|scenarios)(\\.[a-z]+)?$",
    message: TEST_TOOLING_MSG,
  },
];

const OTHER_SOURCE_MSG =
  "A plugin or app does not import another's source, by package name or by relative path. Share code through a shared package (@agents/kit-*, or a library under packages/runtime). See docs/authoring.md#import-boundaries.";

const OTHER_SOURCE_GROUPS = {
  group: [
    "@nickolaj-jepsen/**",
    "@agents/updates",
    "@agents/updates/**",
    "@agents/site",
    "@agents/site/**",
  ],
  message: OTHER_SOURCE_MSG,
};

const APP_OTHER_SOURCE = [
  OTHER_SOURCE_GROUPS,
  {
    regex: "^(\\.\\./)+([^/.][^/]*/src(/|$)|(plugins|apps)/|packages/runtime/host/)",
    message: OTHER_SOURCE_MSG,
  },
];

const PKG_OTHER_SOURCE = [
  OTHER_SOURCE_GROUPS,
  { regex: "^(\\.\\./)+(plugins|apps)/", message: OTHER_SOURCE_MSG },
];

const PI_PATHS = [
  {
    name: "@earendil-works/pi-tui",
    importNames: [
      "truncateToWidth",
      "visibleWidth",
      "wrapTextWithAnsi",
      "sliceByColumn",
      "Markdown",
      "Text",
      "Box",
      "Container",
      "VStack",
      "HStack",
      "Spacer",
      "SelectList",
    ],
    message:
      "Don't draw with pi-tui helpers. Measure and wrap with @agents/kit-core/lines.ts, paint with @agents/kit-core/paint/pi.ts.",
  },
  {
    name: "@earendil-works/pi-ai",
    importNames: ["Type"],
    message:
      "Import Type from typebox, not from pi-ai. See docs/authoring.md#change-or-add-a-plugin.",
  },
];

const ENGINE_BAN = {
  group: ["@agents/host/engine.ts"],
  message:
    "@agents/host/engine.ts is a mod's: it runs over Claude Code's `$`. A pi half takes @agents/host/node.ts or pi.ts, a lib the contract (@agents/host/contract.ts). See docs/authoring.md#import-boundaries.",
};

const AGY_ENGINE_BAN = {
  group: ["@agents/host/engine.ts"],
  message:
    "@agents/host/engine.ts is a mod's: it runs over Claude Code's `$`. An Antigravity half takes @agents/host/node.ts, a lib the contract (@agents/host/contract.ts). See docs/authoring.md#import-boundaries.",
};

const MOD_PATHS = [
  {
    name: "@earendil-works/pi-tui",
    message:
      "A mod runs in Claude Code, which has no pi-tui. Measure and wrap with @agents/kit-core/lines.ts, paint with @agents/kit-core/paint/claude.tsx.",
  },
];

const MOD_PATTERNS = [
  {
    group: ["node:*"],
    message:
      "A mod runs in Claude Code's mod engine, which has no Node. See docs/authoring.md#change-or-add-a-plugin.",
  },
  {
    group: ["@agents/host/node.ts", "@agents/host/pi.ts"],
    message:
      "@agents/host/node.ts and pi.ts are a pi half's: they run on Node and pi's own APIs. A mod takes @agents/host/engine.ts, a lib the contract (@agents/host/contract.ts). See docs/authoring.md#import-boundaries.",
  },
];

// One gitignore-style list, last match wins: oxlint doesn't combine several groups.
// It comes after the other patterns: a negated match here ends the check of the ones after it.
const LIB_ALLOWLIST = {
  group: [
    "*",
    "!./**",
    "!../**",
    "!@agents/kit-*/**",
    "!@agents/launch/**",
    "!@agents/status/**",
    "!@agents/notes/**",
    "!@agents/docfix/**",
    "!@agents/herdr/**",
    "!@agents/agy/mcp-core.ts",
    "!@agents/agy/hooks-core.ts",
    "!@agents/agy/conversation.ts",
    "!@agents/host/contract.ts",
    "@agents/kit-*/internal.ts",
    "../agy/**",
    "../../agy/**",
    "../agy.*",
    "../pi/**",
    "../../pi/**",
    "../pi.ts",
    "../claude/**",
    "../../claude/**",
    "../claude.*",
  ],
  message:
    "A lib has no Node builtin and no package but the kit's (@agents/kit-*), the launcher (@agents/launch), the status library (@agents/status), the notes store (@agents/notes), docfix's suggestions (@agents/docfix), the Herdr labels (@agents/herdr), the pure Antigravity helpers (@agents/agy/{mcp-core,hooks-core,conversation}.ts) and the host contract (@agents/host/contract.ts, not its adapters), and imports only its own files; a component's `internal.ts` is not its API, and @agents/actions is a pi half's to call. See docs/authoring.md#change-or-add-a-plugin.",
};

const LIB_GLOBALS = (where: string) =>
  ["process", "Buffer", "window", "document", "localStorage"].map((name) => ({
    name,
    message: `No Node or DOM APIs in a ${where}.`,
  }));

const DRIVER_MSG =
  "The testkit is the author API and the driver consumes it: it imports no driver or runner. See docs/authoring.md#import-boundaries.";

const RESTRICTED_PROPS = ["fg", "bg", "bold", "italic", "underline", "strikethrough"].map(
  (property) => ({
    object: "theme",
    property,
    message:
      "Don't style with theme directly. Build styled lines from kit components and paint them with @agents/kit-core/paint/pi.ts.",
  }),
);

const FORBID_ELEMENTS = ["Box", "Text", "Button", "Markdown", "Link", "Image", "Svg"].map(
  (element) => ({
    element,
    message:
      "Don't use raw elements. Compose kit components; @agents/kit-core/paint/claude.tsx paints them.",
  }),
);

const SHIPPED_APP = [INTERNAL, TEST_TOOLING_GROUPS, ...TEST_TOOLING_PATHS, ...APP_OTHER_SOURCE];
const LIB_PATTERNS = [...TEST_TOOLING_PATHS, ...APP_OTHER_SOURCE, LIB_ALLOWLIST];
const TEST_APP = [INTERNAL, ...APP_OTHER_SOURCE];

const restrictedImports = (
  patterns: unknown[],
  paths?: unknown[],
): ["error", Record<string, unknown>] => ["error", paths ? { paths, patterns } : { patterns }];

export default {
  plugins: ["unicorn", "typescript", "oxc", "react"],
  rules: {
    "no-control-regex": "off",
    "react/jsx-key": "off",
  },
  ignorePatterns: [
    ".agents/**",
    "skills/mermaid/scripts/vendor/**",
    "skills/agent-plugin-dev/references/upstream/**",
    "plugins/*/src/claude/types.d.ts",
    "packages/ui/catalog/src/claude/types.d.ts",
    "apps/herdr-ui/src/types/herdr.d.ts",
    "apps/*/dist/**",
    "plugins/*/dist/**",
    "packages/ui/catalog/dist/**",
    "apps/site/dist/**",
    "apps/site/.astro/**",
  ],
  overrides: [
    // A component's `internal.ts` is for its own files and the catalogue.
    {
      files: ["apps/**", "plugins/**"],
      rules: { "no-restricted-imports": restrictedImports([INTERNAL]) },
    },
    // Shipped code takes no test tooling and no other plugin's source.
    {
      files: ["plugins/*/src/**", "apps/*/src/**"],
      rules: { "no-restricted-imports": restrictedImports(SHIPPED_APP) },
    },
    // Direct theme/element drawing bans across plugin & app halves.
    {
      files: [
        "plugins/*/src/pi.ts",
        "plugins/*/src/pi/**",
        "plugins/*/src/claude.*",
        "plugins/*/src/claude/**",
        "plugins/*/src/lib/**",
        "apps/*/src/lib/**",
      ],
      rules: {
        "no-restricted-properties": ["error", ...RESTRICTED_PROPS],
        "react/forbid-elements": ["error", { forbid: FORBID_ELEMENTS }],
      },
    },
    // pi halves: no pi-tui drawing helpers, no Type from pi-ai, no engine adapter.
    {
      files: ["plugins/*/src/pi.ts", "plugins/*/src/pi/**"],
      rules: { "no-restricted-imports": restrictedImports([ENGINE_BAN, ...SHIPPED_APP], PI_PATHS) },
    },
    // Portable libs and runtime packages: no Node builtins, only approved shared packages.
    {
      files: ["plugins/*/src/lib/**", "apps/*/src/lib/**", "packages/runtime/*/src/**"],
      rules: {
        "no-restricted-imports": restrictedImports(LIB_PATTERNS),
        "no-restricted-globals": ["error", ...LIB_GLOBALS("lib")],
      },
    },
    // Host package keeps its contract and engine adapter isolated from sibling adapters.
    {
      files: ["packages/runtime/host/src/contract.ts"],
      rules: {
        "no-restricted-imports": restrictedImports([
          {
            regex: "^\\./(node|pi|engine)\\.ts$",
            message:
              "A host adapter is its own half's: the contract imports none (./node.ts, ./pi.ts, ./engine.ts), or every lib would take Node with it. See docs/authoring.md#import-boundaries.",
          },
          ...LIB_PATTERNS,
        ]),
        "no-restricted-globals": ["error", ...LIB_GLOBALS("lib")],
      },
    },
    {
      files: ["packages/runtime/host/src/engine.ts"],
      rules: {
        "no-restricted-imports": restrictedImports([
          {
            regex: "^\\./(node|pi)\\.ts$",
            message:
              "A host adapter is its own half's: the engine adapter imports neither ./node.ts nor ./pi.ts, or every mod would take Node with it. See docs/authoring.md#import-boundaries.",
          },
          ...LIB_PATTERNS,
        ]),
        "no-restricted-globals": ["error", ...LIB_GLOBALS("lib")],
      },
    },
    // A lib's specs run under vitest in Node.
    {
      files: [
        "plugins/*/src/lib/**/*.spec.ts",
        "apps/*/src/lib/**/*.spec.ts",
        "packages/runtime/*/src/**/*.spec.ts",
      ],
      rules: { "no-restricted-globals": "off" },
    },
    // The Antigravity Node adapter (`stdio.ts`) uses Node builtins and fetch.
    {
      files: ["packages/runtime/agy/src/stdio.ts"],
      rules: {
        "no-restricted-imports": restrictedImports([...TEST_TOOLING_PATHS, ...APP_OTHER_SOURCE]),
        "no-restricted-globals": "off",
      },
    },
    // Antigravity halves run as standalone Node scripts.
    {
      files: ["plugins/*/src/agy/**"],
      rules: {
        "no-restricted-imports": restrictedImports([AGY_ENGINE_BAN, ...SHIPPED_APP]),
        "no-restricted-globals": "off",
      },
    },
    // The host's Node and pi adapters take Node and pi's APIs.
    {
      files: ["packages/runtime/host/src/{node,pi}.ts"],
      rules: {
        "no-restricted-imports": restrictedImports(
          [
            ENGINE_BAN,
            ...SHIPPED_APP,
            {
              regex: "^\\./engine\\.ts$",
              message:
                "./engine.ts is a mod's: it runs over Claude Code's `$`. A pi half takes @agents/host/node.ts or pi.ts, a lib the contract (@agents/host/contract.ts). See docs/authoring.md#import-boundaries.",
            },
          ],
          PI_PATHS,
        ),
        "no-restricted-globals": "off",
      },
    },
    // A mod runs in the mod engine, which has no Node and no pi-tui.
    {
      files: ["plugins/*/src/claude.*", "plugins/*/src/claude/**"],
      rules: {
        "no-restricted-imports": restrictedImports([...MOD_PATTERNS, ...SHIPPED_APP], MOD_PATHS),
        "no-restricted-globals": ["error", ...LIB_GLOBALS("mod")],
      },
    },
    // Herdr mods run in gpui-shell, which has no working setTimeout/setInterval (use cx.timer.*),
    // and cross-mod shared channels go through src/shared/bus.ts so shapes are type-checked.
    {
      files: ["apps/herdr-ui/src/mods/**", "apps/herdr-ui/src/shared/**"],
      rules: {
        "no-empty": ["error", { allowEmptyCatch: false }],
        "no-restricted-globals": [
          "error",
          {
            name: "setTimeout",
            message: "Herdr mods have no working setTimeout; use cx.timer.after().",
          },
          {
            name: "setInterval",
            message: "Herdr mods have no working setInterval; use cx.timer.every().",
          },
        ],
      },
    },
    {
      files: ["apps/herdr-ui/src/mods/**"],
      rules: {
        "no-restricted-imports": restrictedImports(SHIPPED_APP, [
          {
            name: "herdr",
            importNames: ["shared", "setShared"],
            message:
              "Use typed readShared/writeShared from src/shared/bus.ts instead of raw shared()/setShared().",
          },
        ]),
      },
    },
    // The site pages reach into tools/ and packages/ui/ for types only; loaders read the model.
    {
      files: ["apps/site/src/**"],
      rules: {
        "no-restricted-imports": restrictedImports([
          {
            regex: "^(\\.\\./)+(tools|packages/ui)/",
            allowTypeImports: true,
            message:
              "Pages import only types from tools/ and packages/ui/; the model is read by src/content.config.ts and src/loaders/, and the pages read its collections. See docs/testing.md#preview-the-published-site.",
          },
          ...SHIPPED_APP,
        ]),
        "no-restricted-globals": "off",
      },
    },
    {
      files: ["apps/site/src/content.config.ts", "apps/site/src/loaders/**"],
      rules: { "no-restricted-imports": restrictedImports(SHIPPED_APP) },
    },
    // The kit ships in what imports it: no test tooling, no plugin or app.
    {
      files: ["packages/ui/*/src/**", "packages/ui/components/*/src/**"],
      rules: {
        "no-restricted-imports": restrictedImports([
          TEST_TOOLING_GROUPS,
          ...TEST_TOOLING_PATHS,
          ...PKG_OTHER_SOURCE,
        ]),
      },
    },
    // Tests, scenarios and helpers may import testkit/driver, not another plugin's source.
    {
      files: [
        "plugins/*/src/**/*.{spec,test,scenarios}.{ts,tsx}",
        "plugins/*/src/{e2e,test}/**",
        "apps/*/src/**/*.{spec,test,scenarios}.{ts,tsx}",
        "apps/*/src/{e2e,test}/**",
      ],
      rules: { "no-restricted-imports": restrictedImports(TEST_APP) },
    },
    {
      files: [
        "plugins/*/src/pi.{spec,test,scenarios}.{ts,tsx}",
        "plugins/*/src/pi/**/{*.{spec,test,scenarios}.{ts,tsx},e2e/**,test/**}",
      ],
      rules: { "no-restricted-imports": restrictedImports([ENGINE_BAN, ...TEST_APP], PI_PATHS) },
    },
    {
      files: [
        "plugins/*/src/claude.{spec,test,scenarios}.{ts,tsx}",
        "plugins/*/src/claude/**/{*.{spec,test,scenarios}.{ts,tsx},e2e/**,test/**}",
      ],
      rules: {
        "no-restricted-imports": restrictedImports([...MOD_PATTERNS, ...TEST_APP], MOD_PATHS),
      },
    },
    // The testkit imports no driver or runner.
    {
      files: ["packages/testkit/src/**"],
      rules: {
        "no-restricted-imports": restrictedImports([
          { group: ["@agents/drive", "@agents/drive/**"], message: DRIVER_MSG },
          { regex: "^(\\.\\./)+tools/drive(/|$)", message: DRIVER_MSG },
          ...PKG_OTHER_SOURCE,
        ]),
      },
    },
    {
      files: [
        "packages/**/src/**/*.{spec,test}.{ts,tsx}",
        "packages/**/{src/,}e2e/**",
        "packages/**/*.scenarios.{ts,tsx}",
      ],
      rules: { "no-restricted-imports": restrictedImports(PKG_OTHER_SOURCE) },
    },
  ],
};
