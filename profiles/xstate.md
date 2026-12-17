# XState Profile

This document defines the `xstate` profile for the Stately Machine Specification.

## Identifier

- Short name: `xstate`
- Canonical URI: `https://stately.ai/specifications/xstate`

## Purpose and version boundary

The profile maps the runtime-neutral specification to XState v6's serializable
`MachineJSON` dialect. `convertSpecToConfig()` produces that dialect,
`fromXStateConfig()` converts its representable subset back, and
`convertSpecToMachine()` executes it through XState's
`machineFromJSON()`.

The package currently pins XState `6.0.0-beta.12`. Beta upgrades are explicit
compatibility changes. The core specification remains runtime-neutral and does
not adopt XState's `@expr`, `@code`, built-in action, source registry, choice, or
route execution semantics.

Machines with no declared profile and machines using either XState profile
identifier are accepted. Other declared profiles are rejected by the XState
conversion helpers.

## Expressions

Specification expressions become XState expression objects:

```json
{ "@expr": "context.count + 1", "@lang": "jmespath" }
```

The root `queryLanguage` becomes `@exprLang`. `convertSpecToMachine()` installs
the selected evaluator into XState's evaluator sources. Evaluation must be
synchronous. The reverse adapter restores `@expr` values to `{{ }}` strings and
rejects `@code`, which is executable JavaScript rather than portable data.

## Actions

New XState-profile documents SHOULD use the canonical v6 MachineJSON built-ins:

- `@xstate.assign` with `context`
- `@xstate.raise` with `event` and optional `id`/`delay`
- `@xstate.cancel` with `id`
- `@xstate.log` with `args`
- `@xstate.emit` with `event`

```json
{ "type": "@xstate.assign", "context": { "count": "{{ context.count + 1 }}" } }
```

`core.assign` maps to `@xstate.assign`. For compatibility, the converter also
maps legacy `xstate.assign`, `xstate.raise`, `xstate.log`, and `xstate.emit`
objects to their canonical v6 forms.

Legacy `xstate.sendTo` has no declarative v6 MachineJSON equivalent and is
rejected. Model it as a named custom action and provide its implementation via
`ConvertOptions.sources.actions`.

Named action definitions may be declared in the root `actions` map. Named
runtime implementations are supplied through `ConvertOptions.sources`.

## Guards

Named guards retain XState's `{ "type": string, "params"?: value }` shape.
Declarative guard definitions may be placed in the root `guards` map:

```json
{
  "guards": {
    "isReady": { "when": "{{ context.ready }}" }
  }
}
```

Runtime guard implementations are supplied through
`ConvertOptions.sources.guards`.

## State and transition semantics

The adapter maps these v6 MachineJSON features directly:

- choice states and ordered `choice` branches
- state-level `onError`
- state and invoke `timeout`/`onTimeout`
- `route`
- transition `matches` and `input`
- state `input`
- invoke `registryKey`
- root `actions`, `guards`, `actors`, and `delays` maps

`timeout` requires `onTimeout`. Choice states require `choice`; an unguarded
fallback branch must be last.

A versioned definition requires an `id`. The adapter uses `key` when the
specification omits the root ID. History states require a default `target`,
either a nonempty string or a nonempty array of targets.

A `reject` branch consumes the event and reports one or more reasons. It can
use a guard or a payload match. It cannot change context, run actions, enter
a target, supply input, or request reentry. Declare payload contracts in
`schemas.rejections` and `schemas.emitted`. XState serializes the names from
authoring-time `schemas.internalEvents` as root `internalEvents`. The actor can raise these events or send them to
itself. XState rejects sends from children and external callers. JSON schemas
describe payloads. Supply `sources.schemas` and `sources.validator` for runtime
validation.

## Actor systems

`Invoke.src` names an XState actor source. Runtime actor implementations are
supplied through `ConvertOptions.sources.actors`.

XState v6 supports invocation `input`, `onDone`, `onError`, `onSnapshot`,
`onRejection`, `timeout`, and `onTimeout`. The generic specification's workflow-level
`heartbeat` and declarative `retry` fields have no XState v6 equivalent and fail
explicitly instead of being ignored.

The parent owns an invoked actor while its state is active. The source name
selects logic, the invocation ID identifies the child within its parent, and
`registryKey` identifies the running actor across the system. The key becomes
available again when the child stops.

```ts
import { convertSpecToMachine } from '@statelyai/schema';
import { initialSystemTransition, systemTransition } from 'xstate';

const form = convertSpecToMachine({
  key: 'form',
  on: { submit: { reject: [{ type: 'email.required' }] } },
});

const root = convertSpecToMachine({
  key: 'checkout',
  initial: 'waiting',
  states: {
    waiting: {
      invoke: [{
        src: 'form',
        id: 'editor',
        registryKey: 'activeForm',
        onRejection: { target: 'invalid' },
      }],
    },
    invalid: {},
  },
}, { sources: { actors: { form } } });

const logic = { root };
const [start] = initialSystemTransition(logic, { time: 0 });
const child = start.registry.activeForm['@actor'];
const [next] = systemTransition(logic, start, child, { type: 'submit' });
next.actors[next.root].snapshot.value; // 'invalid'
```

The experimental system transition APIs discover invoked machines from the
root. Supply `logic.actors` for dynamic spawns. Keep the system snapshot
separate from the machine definitions. The JSON `actors` map alone cannot
supply executable actor logic.

## Viz interoperability

The Viz editor at revision `3caad741b` uses XState `6.0.0-beta.11`.
It preserves `reject` branches, but its JSON exporter omits
`invoke.onRejection`. Use beta.12 for the parent handler in the example above.
On beta.11 the parent stays in `waiting` after the child rejects.

Viz stores actor descriptions on each project graph. The graph data fields
`@statelyai.actor.kind`, `@statelyai.actor.group`, and
`@statelyai.actor.technology` describe stubs and their surroundings.
`@statelyai.actor.relationships` lists declared relationships with an `id`,
a `target` machine ID, and a `kind` of `uses`, `invokes`, `spawns`, or `sends`.
These declarations do not start actors or send events.

For a rejection, `machineToGraph()` draws an edge back to its source and
stores the reasons in `edge.data.meta['@statelyai.xstate.v6.reject']`, as
Viz does. The machine definition retains the targetless `reject` branch.

## Round-trip boundary

Use `machineToJSON(machine)` to export a definition. The reverse adapter
normalizes single `invoke`, `entry`, and `exit` objects to arrays and rejects
`@code`. Transition arrays represent ordered alternatives in MachineJSON.
In TypeScript, use a single transition function for conditional behavior.

XState rejects unknown root keys. The adapter omits `profile`, maps
`queryLanguage` to `@exprLang`, and reserves `meta['@statelyai.triggers']`
for trigger metadata. Import restores `profile: 'xstate'` and root `triggers`.
