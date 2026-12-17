# Stately Machine Specification

**Version:** 0.1.0 (Draft)

This document defines a JSON-based format for describing state machines, statecharts, and workflows. The core format is runtime-agnostic: it defines document structure, references, transitions, expressions, schemas, optional trigger metadata, a small set of core action semantics, and extension points, but it does not define built-in named guards or actor implementations.

## Overview

A machine document is a JSON object. The root object is a **machine**, which is a state node with additional machine-level fields such as `key`, `version`, `profile`, `queryLanguage`, `context`, `triggers`, and `schemas`.

Machines are hierarchical. States can contain child states, transitions move between states, actions describe side effects, guards conditionally select transitions, invokes describe child actors, and expressions describe runtime-computed values.

### Design Principles

1. **JSON-native.** Documents MUST be representable as JSON. Freeform data fields contain JSON values only.
2. **Runtime-agnostic core.** The core spec defines structure and common statechart concepts. Most execution details for action names, named guard names, and actor sources are profile-defined.
3. **Profile-extensible.** A machine MAY declare a profile that gives semantics to non-core `Action.type` values, named `Guard.type`, and `Invoke.src`.
4. **Expression-agnostic.** Expressions are strings wrapped in `{{ }}`. `queryLanguage` declares which expression language interprets them.
5. **Permissive first pass.** This draft favors structural validity and local invariants over deep logical validation. Recognized but vestigial constructs are generally warnings rather than errors.

## Conformance

The key words "MUST", "MUST NOT", "SHOULD", "SHOULD NOT", and "MAY" in this document are to be interpreted as described in RFC 2119.

A conforming implementation:

- MUST accept any well-formed machine document as defined by this specification.
- MUST reject malformed JSON and documents that violate structural error conditions.
- MUST reject unknown properties on closed core objects.
- SHOULD report warnings for recognized but vestigial, ignored, or suspicious constructs.
- MAY reject documents that are well-formed but unsupported by the implementation, such as documents using an unsupported profile or query language.
- MAY preserve and round-trip unknown profile-defined semantics when it can do so without changing core meaning.

### Errors And Warnings

An **error** means the document is not well-formed. A **warning** means the document is well-formed, but contains content that may be ignored, redundant, or suspicious.

Errors include:

- missing the required root `key`
- unknown fields on closed objects
- malformed event descriptors
- invalid local `initial` references
- duplicate explicit IDs
- collisions between explicit IDs and canonical path IDs
- unknown short profile names

Warnings include:

- `initial` on a parallel state
- transition fields on final states if an implementation ignores them
- state fields on history states that an implementation ignores
- other recognized but vestigial constructs

Redundant encodings such as `target: []`, `target: ["foo"]`, duplicate target entries, and empty transition arrays are well-formed and do not require warnings.

## JSON Values

A **JSON value** is one of: `null`, boolean, number, string, array of JSON values, or object whose property values are JSON values.

Unless a field is specifically described as a JSON Schema document, expression, or another spec-defined object, freeform values in this specification are JSON values.

## Machine

A machine is a state node with additional machine-level fields.

| Property | Type | Required | Description |
|---|---|---|---|
| `key` | `string` | Yes | Root key used as the first canonical path segment. MUST be non-empty, MUST NOT contain `.`, and MUST NOT start with `#`. |
| `version` | `string` | No | Opaque machine version identifier. |
| `profile` | `string` | No | Execution profile short name or URI. |
| `queryLanguage` | `string` | No | Expression language. Standard values are `jsonata`, `jmespath`, and `jsonpath`; implementations MAY support additional values. |
| `context` | `Record<string, JSON value>` | No | Initial context. |
| `triggers` | `Trigger[]` | No | Optional machine-level trigger metadata. The core spec preserves this field but does not interpret trigger semantics. |
| `schemas` | `Schemas` | No | JSON Schema declarations for input, context, events, emissions, rejections, and output. |
| `internalEvents` | `EventDescriptor[]` | No | Events that only the receiving actor may send to itself. |
| `actions` | `Record<string, Action \| Action[]>` | No | Declarative named action definitions. Semantics are profile-defined. |
| `guards` | `Record<string, { when: Guard }>` | No | Declarative named guard definitions. |
| `actors` | `Record<string, JSON value>` | No | Serializable actor definitions. Semantics are profile-defined. |
| `delays` | `Record<string, Delay>` | No | Named delay definitions. |

The root machine is also a state node. Unless otherwise stated, state-node fields such as `id`, `description`, `type`, `initial`, `states`, `on`, `after`, `always`, `onDone`, `entry`, `exit`, `invoke`, `tags`, `output`, and `meta` MAY appear on the root.

The only required root field is `key`. A machine with only `key` is well-formed.

## Profiles

The core spec defines `core.assign` as a built-in action. It defines no built-in named guard names or actor source names.

A profile MAY define semantics for:

- non-core `Action.type`
- named `Guard.type`
- `Invoke.src`

A profile MUST NOT redefine the core document shape, reference grammar, event descriptor grammar, or `initial` semantics. Profiles MAY define additional JSON-valued fields on profile-defined action objects, named guard objects, and invoke objects.

`profile` is a single optional string. Its value MUST be either:

- a registered short profile name, such as `xstate`
- a URI profile identifier

Unknown short profile names are errors. Unknown URI profile identifiers are well-formed but MAY be unsupported by an implementation.

### Registered Profiles

| Short name | Canonical URI | Reference |
|---|---|---|
| `xstate` | `https://stately.ai/specifications/xstate` | [XState profile](./profiles/xstate.md) |
| `serverlessworkflow` | `https://serverlessworkflow.io/specification/1.0.3` | [Serverless Workflow profile](./profiles/serverlessworkflow.md) |
| `scxml` | `https://www.w3.org/TR/scxml/` | [SCXML profile](./profiles/scxml.md) |

### Profile Support

Structural well-formedness and executable profile support are distinct.

A machine can be well-formed under the core specification even when an implementation
cannot execute or fully interpret its selected profile.

An implementation **supports** a profile when it:

- recognizes the machine's `profile` identifier, whether by registered short name or equivalent canonical URI
- applies the profile's documented semantics for the profile-defined constructs it claims to execute
- does not silently reinterpret profile-defined semantics as different core semantics

When `profile` is omitted, a machine uses only core semantics plus any implementation-defined
behavior outside the scope of profile conformance.

When a machine declares a profile, unsupported profile-defined semantics are not structural
errors by themselves. They are support errors or unsupported-feature conditions.

If an implementation encounters a profile-defined action type, named guard type, invoke
source, or trigger metadata shape that it does not support, it MAY:

- reject execution of the machine as unsupported
- preserve and round-trip the content without executing those semantics

An implementation MUST NOT claim profile support while ignoring required semantics from that
profile for the constructs it accepts as executable.

## States

A state represents a distinct mode or situation of the machine.

| Property | Type | Required | Description |
|---|---|---|---|
| `id` | `string` | No | Optional explicit global alias. MUST NOT start with `#`. |
| `description` | `string` | No | Human-readable description. |
| `type` | `"atomic" \| "compound" \| "parallel" \| "history" \| "final" \| "choice"` | No | State type. It MAY be omitted for inferred atomic or compound states. |
| `initial` | `string` | No | Key of an immediate child state. If present, it MUST name a key in this state's `states` object. |
| `states` | `Record<string, State>` | No | Child states. Child object keys are canonical path segments. |
| `on` | `Record<EventDescriptor, Transition>` | No | Event-driven transitions. |
| `after` | `Record<string, Transition>` | No | Delayed transitions. Keys are delay values. |
| `always` | `Transition` | No | Eventless transitions. |
| `onDone` | `Transition` | No | Transitions taken when this state reaches done status. |
| `onError` | `Transition` | No | Transitions taken for descendant execution errors. |
| `timeout` | `number \| string` | No | Milliseconds, named delay, or ISO 8601 duration before timing out. |
| `onTimeout` | `Transition` | Cond. | Required when `timeout` is present. |
| `choice` | `ChoiceBranch[]` | Cond. | Ordered branches; required for choice states. |
| `route` | `expression \| Route` | No | Profile-defined routing configuration. |
| `entry` | `Action[]` | No | Actions executed on state entry. |
| `exit` | `Action[]` | No | Actions executed on state exit. |
| `invoke` | `Invoke[]` | No | Actors spawned while the state is active. |
| `tags` | `string[]` | No | Tags for categorizing this state. Duplicates are well-formed. |
| `output` | `expression \| JSON value` | No | Output associated with final machine completion. |
| `input` | `expression \| JSON value` | No | Input supplied when the state is entered. |
| `context` | `Record<string, expression \| JSON value>` | No | Context initialized when the state is entered. |
| `history` | `"shallow" \| "deep"` | No | History mode for history states. |
| `target` | `StateReference \| StateReference[]` | No | Default history targets. Arrays MUST be nonempty. |
| `meta` | `Record<string, JSON value>` | No | Semantically opaque metadata. |

### State Types

**Atomic state.** A state with no child `states`.

**Compound state.** A state with child `states`. If `initial` is present, it selects an immediate child key.

**Parallel state.** A state with `type: "parallel"`. Its child states are orthogonal regions. An `initial` field on a parallel state is vestigial and SHOULD produce a warning.

**Final state.** A state with `type: "final"`. It represents completion of its parent state, or machine completion when the root itself is final or the final state participates in completing the root. Transition fields on final states MAY be ignored and SHOULD produce warnings if ignored.

**History state.** A state with `type: "history"`. It records and restores the previously active child state of its parent. Recognized fields that are meaningless for a history state MAY be ignored and SHOULD produce warnings if ignored.

**Choice state.** A state with `type: "choice"`. Its required `choice` array is evaluated in document order. Each branch has a required target and may declare a `when` guard, context update, target input, description, reentry flag, and meta. The first matching branch is selected. An unguarded fallback branch MUST be last.

## Reference Resolution

Every state has a canonical path ID.

- The root machine's canonical path ID is its `key`.
- A child state's canonical path ID is its parent's canonical path ID, followed by `.`, followed by the key used for that child in the parent's `states` object.
- Nested state objects do not have a `key` field; their keys are implicit from the containing `states` object.

Explicit `id` values are optional aliases. Explicit IDs MUST be globally unique and MUST NOT collide with any canonical path ID. Root `id`, when present, participates in the same rules.

A `StateReference` is a string using one of these forms:

- `#ref`: global reference by explicit `id` or canonical path ID
- `.child` or `.child.grandchild`: descendant of the current source state
- `sibling` or `sibling.grandchild`: state in the containing parent scope

There is no `..` syntax. Upward or remote targets SHOULD use `#...`.

When resolving `#ref`, `ref` is looked up in the global namespace of explicit IDs and canonical path IDs. If a reference is ambiguous because of an ID collision, the document is not well-formed.

`initial` is not a general state reference. It is a local child-key selector only.

## Events And Descriptors

Every event processed by a machine MUST be an object with a string `type` property. Transition matching uses only `event.type`; guards and actions MAY inspect other event fields.

An **event type** is a concrete runtime string, such as `feedback.good`.

An **event descriptor** is a key in an `on` object. Descriptors are case-sensitive and use plain dot-separated strings. There is no escape syntax.

Descriptor forms:

- exact descriptor: `feedback.good`
- catch-all wildcard: `*`
- partial wildcard: `feedback.*`

Partial wildcards are valid only as a final segment after a dot. Invalid descriptors include `mouse*`, `*.click`, `mouse.*.click`, and `mouse.*.*`.

`feedback.*` matches both `feedback` and descendant event types such as `feedback.good`. Exact descriptors are considered before partial wildcards, more specific partial wildcards are considered before less specific partial wildcards, and `*` is considered last.

## Transitions

A transition is either a transition object or an array of transition objects:

```
Transition = TransitionObject | TransitionObject[]
```

Transition arrays MAY be empty.

| Property | Type | Required | Description |
|---|---|---|---|
| `target` | `StateReference \| StateReference[]` | No | Target state reference or references. `[]` is equivalent to no target. |
| `reject` | `RejectionReason[]` | No | Nonempty list of reasons for refusing the event. |
| `matches` | `Record<string, JSON value>` | No | Shallow event payload pattern tested before the guard. |
| `guard` | `expression \| NamedGuard` | No | Condition for selecting the transition. |
| `context` | `Record<string, expression \| JSON value>` | No | Context assignments applied when this transition is selected. |
| `actions` | `Action[]` | No | Actions executed when this transition is selected. |
| `input` | `expression \| JSON value` | No | Input supplied to entered target states. |
| `reenter` | `boolean` | No | Whether selected target states are re-entered. Defaults to `false`. |
| `description` | `string` | No | Human-readable description. |
| `meta` | `Record<string, JSON value>` | No | Semantically opaque metadata. |
| `order` | `number` | No | Explicit priority among transition alternatives. Lower values are considered first. |

Each rejection reason MUST be a JSON object with a nonempty string `type`. Other fields carry the reason payload. A rejecting branch MAY specify `matches`, `guard`, `order`, `description`, and `meta`. It MUST omit `target`, `context`, `actions`, `input`, and `reenter`. A selected rejection consumes the event along that ancestor path. Other parallel regions can still accept it.

Target arrays are intended for transitions that enter multiple orthogonal regions. This draft does not require validators to prove full multi-target configuration validity.

Targetless transitions preserve the active state configuration. Empty transition objects are well-formed and act as event-consuming forbidden transitions when selected.

`order` affects only transition selection among alternatives. `reenter` affects only execution after a transition is selected.

## Transition Selection

For an event:

1. Starting from the deepest active states and walking toward ancestors, find matching event descriptors.
2. Within a state, prefer exact descriptors, then more specific partial wildcards, then less specific partial wildcards, then `*`.
3. Normalize a single transition object to a one-element transition array.
4. Sort transition alternatives by `order` when present, preserving document order otherwise.
5. Select the first transition whose guard is absent or truthy.

Eventless `always` transitions and delayed `after` transitions use the same transition object selection rules, but they are triggered by state entry/microsteps or delays rather than event descriptor matching.

When `matches` is present, a transition is eligible only when every declared
property equals the corresponding event property. Profiles MAY define richer
payload-pattern matching semantics.

## Reentry

Selected transitions with `reenter: true` re-enter their target states according to ordinary statechart exit/entry semantics. This includes stopping actors in exited states and starting actors in entered states.

Selected transitions with `reenter` absent or `false` use normal least-common-ancestor transition semantics and do not forcibly re-enter unaffected ancestors.

If a self-targeting transition is selected, it does not restart the state unless `reenter: true` is set.

`reenter: true` with no target is structurally well-formed but vestigial.

## Done Transitions

The `onDone` property defines transitions taken when a state reaches done status.

- A compound state reaches done status when its active child state is final.
- A parallel state reaches done status when all child regions have reached done status.
- A final state signals completion to its parent.
- The root machine completes when the root itself is final or when its active configuration reaches root completion.

Machine output is the output associated with the final configuration that completes the machine. `schemas.output`, when present, describes the machine output contract. This draft intentionally does not fully specify output-completeness validation for all nested completion structures.

## Error and timeout transitions

`onError` handles execution errors raised by the active state or its descendants.
`timeout` starts when its state or invocation starts and is cancelled when that
scope exits or completes. `onTimeout` is required whenever `timeout` is present.
State timeouts and delayed `after` transitions are independent and may coexist.

## Routes

`route` is a profile-defined routing decision. Its closed object form may contain
`description`, `reenter`, `meta`, a named `guard`, and an input record. The core
specification preserves this data but does not define when a route executes.

## Actions

An action is an object with a `type` string. Action types are either core action types or profile-defined action types.

### `core.assign`

`core.assign` updates machine context when the action executes:

```
{
  type: "core.assign"
  assignments: Record<string, expression | JSON value>
  params?: JSON value
}
```

Each key in `assignments` is a context key to assign. Each value is either a static JSON value or an expression evaluated against the current `{ context, event }` data object.

`assignments` is required. An empty `assignments` object is well-formed but has no effect.

`params`, when present, is JSON-valued metadata for the assignment action. It does not define the assignment record.

Transition `context` is shorthand for appending a `core.assign` action whose `assignments` field is the same assignment record.

### Profile-Defined Actions

Profile-defined actions use a generic open shape:

```
{
  type: string
  params?: JSON value
  [profileField: string]: JSON value
}
```

For profile-defined actions, `type` selects behavior according to the active profile or implementation. Profiles define the meaning of `params` and any additional JSON-valued fields.

## Guards

Guards determine whether a transition alternative is selected.

An expression guard is an expression string:

```json
"{{ context.count > 0 }}"
```

A named guard is a closed object:

```
{
  type: string
  params?: JSON value
  [profileField: string]: JSON value
}
```

Named guard objects are open to profile-defined JSON-valued fields.

The core spec defines no built-in named guard names. Profiles MAY define semantics for named guard `type` values, `params`, and any additional JSON-valued fields.

## Invoke

An invoke configuration is an object that describes an actor spawned while the containing state is active.

| Property | Type | Required | Description |
|---|---|---|---|
| `src` | `string` | Yes | Actor source name. Semantics are profile-defined. |
| `id` | `string` | No | Actor instance ID. |
| `registryKey` | `string` | No | Stable profile-defined runtime registry key. |
| `input` | `expression \| JSON value` | No | Input passed to the actor. |
| `onDone` | `Transition` | No | Transition when the actor completes successfully. |
| `onError` | `Transition` | No | Transition when the actor fails. |
| `onRejection` | `Transition` | No | Transition when the child rejects an event. |
| `onSnapshot` | `Transition` | No | Transition when the actor emits a snapshot. |
| `timeout` | `number \| string` | No | Milliseconds, named delay, or ISO 8601 duration for invocation timeout. |
| `onTimeout` | `Transition` | Cond. | Required when `timeout` is present. |
| `heartbeat` | `string` | No | ISO 8601 duration for heartbeat interval. |
| `retry` | `RetryPolicy` | No | Retry policy for failed invocations. |
| `meta` | `Record<string, JSON value>` | No | Semantically opaque metadata. |

Invoke objects MAY also contain profile-defined JSON-valued fields.

### Retry Policy

```
{
  maxAttempts: integer
  interval?: number | string
  backoff?: number
}
```

`interval` is a delay in milliseconds or an ISO 8601 duration string.

## Expressions

Expressions are dynamic values evaluated at runtime. They are strings wrapped in `{{ }}` delimiters:

```
{{ context.count + 1 }}
```

`queryLanguage` declares which expression language is used. Standard values are:

| Language | Description |
|---|---|
| `jsonata` | JSONata expression language. |
| `jmespath` | JMESPath expression language. |
| `jsonpath` | JSONPath expression language. |

Implementations MAY support additional query language strings.

All expressions receive a data object with at least:

| Property | Description |
|---|---|
| `context` | Current machine context. |
| `event` | Current event being processed. |

Expressions MAY appear in:

- guard expressions
- transition `context` values
- state and transition `input`
- invoke `input`
- state `output`
- state and invoke `timeout` values where a profile permits expressions
- choice guards and branch values
- routes
- `core.assign` assignment values
- profile-defined action fields or guard `params`

A value is an expression if and only if it is a string matching `^{{[\s\S]*}}$`.

## Context

Context is the extended state of a machine. It is a root-level record of JSON values:

```json
{
  "context": {
    "count": 0,
    "items": [],
    "user": null
  }
}
```

Transition `context` is a keyed assignment record. Each value MAY be static JSON or an expression.

## Schemas

`schemas` is an optional closed object containing JSON Schema documents.

| Property | Type | Description |
|---|---|---|
| `input` | `JSONSchema` | Schema for the machine input value. |
| `context` | `Record<string, JSONSchema>` | Schemas for individual context property values. |
| `events` | `Record<EventDescriptor, JSONSchema>` | Event payload schemas. |
| `emitted` | `Record<EventType, JSONSchema>` | Emitted event payload schemas. |
| `rejections` | `Record<string, JSONSchema>` | Rejection payload schemas by reason type. |
| `output` | `JSONSchema` | Schema for the machine output value. |

Event schemas use the same descriptor syntax as `on`, including `*` and `feedback.*`. Payload schemas describe the fields other than `type`. The execution profile determines how the runtime validates payloads.

This version defines `schemas.*` values as JSON Schema documents. Alternative schema languages are deferred.

## Delayed Transitions

The `after` property defines transitions scheduled when the state is entered. Keys are delay values; values are transitions.

Delay keys MAY be:

- millisecond strings, such as `"1000"`
- ISO 8601 durations, such as `"PT30S"`, `"PT1M"`, `"PT1H30M"`, or `"P1D"`

When a state exits, pending delayed transitions for that state MUST be cancelled.

## Closed Objects

The following core objects are closed. Unknown properties are errors:

- `Machine`
- `State`
- `TransitionObject`
- `ChoiceBranch`
- `Route`
- core action objects
- named `Guard`
- `RetryPolicy`
- `Schemas`

Profile-defined action objects, named guard objects, and invoke objects are open
to additional JSON-valued fields. Embedded JSON Schema documents are exempt from
the closed-object rule and are governed by JSON Schema.

## Type Definitions

```
JSONValue =
  null | boolean | number | string | JSONValue[] | { [key: string]: JSONValue }

StateReference = string

EventDescriptor = string

Transition = TransitionObject | TransitionObject[]

RejectionReason = { type: string, [field: string]: JSONValue }

TransitionObject = {
  reject?: [RejectionReason, ...RejectionReason[]]
  target?: StateReference | StateReference[]
  matches?: Record<string, JSONValue>
  guard?: string | { type: string, params?: JSONValue, [profileField: string]: JSONValue }
  context?: Record<string, string | JSONValue>
  actions?: Action[]
  input?: string | JSONValue
  reenter?: boolean
  description?: string
  meta?: Record<string, JSONValue>
  order?: number
}

Guard = string | {
  type: string
  params?: JSONValue
  [profileField: string]: JSONValue
}

ChoiceBranch = {
  when?: Guard
  target: StateReference | StateReference[]
  context?: Record<string, string | JSONValue>
  input?: string | JSONValue
  description?: string
  reenter?: boolean
  meta?: Record<string, JSONValue>
}

Route = {
  description?: string
  reenter?: boolean
  meta?: Record<string, JSONValue>
  guard?: string
  input?: Record<string, JSONValue>
}

CoreAssignAction = {
  type: "core.assign"
  assignments: Record<string, string | JSONValue>
  params?: JSONValue
}

ProfileAction = {
  type: string
  params?: JSONValue
  [profileField: string]: JSONValue
}

Action = CoreAssignAction | ProfileAction

Invoke = {
  src: string
  id?: string
  registryKey?: string
  input?: string | JSONValue
  onDone?: Transition
  onError?: Transition
  onSnapshot?: Transition
  onRejection?: Transition
  timeout?: number | string
  onTimeout?: Transition
  heartbeat?: string
  retry?: { maxAttempts: number, interval?: number | string, backoff?: number }
  meta?: Record<string, JSONValue>
  [profileField: string]: JSONValue
}

State = {
  id?: string
  description?: string
  type?: "atomic" | "compound" | "parallel" | "history" | "final" | "choice"
  initial?: string
  states?: Record<string, State>
  on?: Record<EventDescriptor, Transition>
  after?: Record<string, Transition>
  always?: Transition
  onDone?: Transition
  onError?: Transition
  timeout?: number | string
  onTimeout?: Transition
  choice?: ChoiceBranch[]
  route?: string | Route
  entry?: Action[]
  exit?: Action[]
  invoke?: Invoke[]
  tags?: string[]
  output?: string | JSONValue
  input?: string | JSONValue
  context?: Record<string, string | JSONValue>
  history?: "shallow" | "deep"
  target?: StateReference | [StateReference, ...StateReference[]]
  meta?: Record<string, JSONValue>
}

Trigger = {
  type: string
  ...JSONValue
}

Machine = State & {
  key: string
  version?: string
  profile?: string
  queryLanguage?: string
  context?: Record<string, JSONValue>
  triggers?: Trigger[]
  internalEvents?: EventDescriptor[]
  schemas?: {
    input?: JSONSchema
    context?: Record<string, JSONSchema>
    events?: Record<EventDescriptor, JSONSchema>
    emitted?: Record<string, JSONSchema>
    rejections?: Record<string, JSONSchema>
    output?: JSONSchema
  }
  actions?: Record<string, Action | Action[]>
  guards?: Record<string, { when: Guard }>
  actors?: Record<string, JSONValue>
  delays?: Record<string, number | string | { duration: number | string }>
}
```
