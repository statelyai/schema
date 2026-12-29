# @statelyai/schema

The Stately Machine Specification: a JSON format for state machines, with Zod and JSON Schemas and a converter to XState v6.

## Commands

```sh
pnpm install
pnpm verify           # types, lint, format, tests, and whether schemas are current
pnpm test
pnpm build
pnpm generate-schema  # rewrites schemas/ from src/
```

## Where things live

- `spec.md`: the specification. `profiles/*.md` add semantics for XState, SCXML and Serverless Workflow.
- `src/machineSchema.ts`: the Zod schemas for the machine format, which are the source for `schemas/machine.json`.
- `src/scxmlSchema.ts`: the Zod schemas for SCXML documents, which are the source for `schemas/scxml.json`.
- `src/toXState.ts`: conversion to XState machine JSON.
- `examples/`: SCXML and Serverless Workflow machines. The tests read them.

## Rules

- `schemas/*.json` are generated. Change `src/`, run `pnpm generate-schema`, and commit both. CI fails when they differ.
- A format change usually touches `spec.md`, the schema, the converter, `README.md` and a test together.
