import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createActor,
  createMachine,
  initialTransition,
  transition,
  initialSystemTransition,
  machineFromJSON,
  machineToJSON,
  systemTransition,
} from 'xstate';
import {
  convertSpecToConfig,
  convertSpecToMachine,
  fromXStateConfig,
  machineSchema,
  machineToGraph,
  canConvertToXState,
} from './index';

test('a registered child rejects an event and the parent exits its invoking state', () => {
  const form = fromXStateConfig({
    id: 'form',
    version: '1',
    schemas: {
      events: { submit: {} },
      rejections: { 'email.required': {} },
      emitted: { saved: {} },
    },
    internalEvents: ['reset'],
    initial: 'editing',
    states: {
      editing: {
        on: {
          submit: [
            {
              matches: { email: '' },
              reject: [{ type: 'email.required', field: 'email' }],
            },
            { target: 'done' },
          ],
        },
      },
      done: { type: 'final' },
    },
  });
  const checkout = fromXStateConfig({
    id: 'checkout',
    initial: 'waiting',
    states: {
      waiting: {
        invoke: {
          id: 'editor',
          src: 'form',
          registryKey: 'activeForm',
          onRejection: { target: 'invalid' },
          onDone: { target: 'complete' },
        },
      },
      invalid: {},
      complete: { type: 'final' },
    },
  });
  const json = convertSpecToConfig(form);
  const child = machineFromJSON(json);
  assert.deepEqual(machineToJSON(child), json);
  assert.deepEqual(json.internalEvents, ['reset']);
  assert.deepEqual(json.schemas.rejections, { 'email.required': {} });
  const root = convertSpecToMachine(checkout, {
    sources: { actors: { form: child } },
  });
  const logic = { root };
  const [start] = initialSystemTransition(logic, { time: 0 });
  for (const [email, expected] of [
    ['', 'invalid'],
    ['person@example.org', 'complete'],
  ]) {
    const [next] = systemTransition(
      logic,
      start,
      start.registry.activeForm['@actor'],
      { type: 'submit', email },
    );
    assert.equal(next.actors[next.root].snapshot.value, expected);
    assert.equal(next.registry.activeForm, undefined);
  }
  const graph = machineToGraph(form);
  assert.equal(graph.edges[0].targetId, 'editing');
  assert.deepEqual(graph.edges[0].data?.meta?.['@statelyai.xstate.v6.reject'], [
    { type: 'email.required', field: 'email' },
  ]);
  assert.ok(
    machineToGraph(checkout).edges.some(
      (edge) =>
        edge.label === 'form.onRejection' && edge.targetId === 'invalid',
    ),
  );
});

test('reject requires reasons and excludes all transition effects', () => {
  for (const branch of [
    { reject: [] },
    { reject: [{}] },
    { reject: [{ type: '' }] },
    ...Object.entries({
      target: 'done',
      actions: [],
      context: {},
      input: null,
      reenter: false,
    }).map(([key, value]) => ({ reject: [{ type: 'locked' }], [key]: value })),
  ]) {
    assert.equal(
      machineSchema.safeParse({ key: 'form', on: { submit: branch } }).success,
      false,
    );
  }
});

test('the XState profile requires history defaults and accepts multiple targets', () => {
  const spec = machineSchema.parse({
    key: 'flow',
    states: { hist: { type: 'history' } },
  });
  assert.equal(canConvertToXState(spec), false);
  assert.throws(() => convertSpecToConfig(spec), /default target/);
  const config = fromXStateConfig({
    id: 'flow',
    states: { hist: { type: 'history', target: ['a', 'b'] } },
  });
  assert.deepEqual(convertSpecToConfig(config).states.hist.target, ['a', 'b']);
});

test('expression-free imports need no evaluator, while expressions still require one', () => {
  const spec = fromXStateConfig({
    id: 'simple',
    entry: { type: '@xstate.log', args: ['ready'] },
    exit: { type: '@xstate.log', args: [] },
  });
  assert.equal(canConvertToXState(spec), true);
  assert.ok(Array.isArray(spec.entry) && Array.isArray(spec.exit));
  assert.equal(
    canConvertToXState({
      ...spec,
      on: { GO: { guard: '{{ context.ready }}' } },
    }),
    false,
  );
});

test('only the receiving actor can send its internal events', () => {
  const worker = createMachine({
    entry: ({ parent }, enq) => enq.sendTo(parent, { type: 'complete' }),
  });
  const machine = convertSpecToMachine(
    {
      key: 'parent',
      internalEvents: ['complete'],
      initial: 'waiting',
      states: {
        waiting: {
          invoke: [{ src: 'worker' }],
          on: {
            complete: { target: 'done' },
            finish: {
              actions: [{ type: '@xstate.raise', event: { type: 'complete' } }],
            },
          },
        },
        done: {},
      },
    },
    { sources: { actors: { worker } } },
  );
  const rejected: string[] = [];
  const actor = createActor(machine, {
    onRejectedEvent: ({ reason }) => rejected.push(reason),
  }).start();
  try {
    assert.deepEqual(rejected, ['internalEvent']);
    actor.send({ type: 'complete' });
    assert.deepEqual(rejected, ['internalEvent', 'internalEvent']);
    assert.equal(actor.getSnapshot().value, 'waiting');
    actor.send({ type: 'finish' });
    assert.equal(actor.getSnapshot().value, 'done');
  } finally {
    actor.stop();
  }
});

test('each invocation has its own rejection edge even for a shared source', () => {
  const graph = machineToGraph({
    key: 'checkout',
    states: {
      waiting: {
        invoke: ['editorA', 'editorB'].map((id) => ({
          id,
          src: 'form',
          onRejection: { target: 'invalid' },
        })),
      },
      invalid: {},
    },
  });
  assert.equal(new Set(graph.edges.map((edge) => edge.id)).size, 2);
  assert.deepEqual(
    graph.edges.map((edge) => edge.label),
    ['form.onRejection', 'form.onRejection'],
  );
});

test('trigger payloads preserve literal expression and code keys', () => {
  const triggers = [
    {
      type: 'webhook',
      payload: { '@expr': 'template', format: 'json' },
      template: { '@code': 'opaque' },
    },
  ];
  const config = convertSpecToConfig({
    key: 'form',
    triggers,
    meta: { label: 'Form' },
  });
  const restored = fromXStateConfig(config);
  assert.deepEqual(restored.triggers, triggers);
  assert.deepEqual(restored.meta, { label: 'Form' });
  assert.deepEqual(config.meta['@statelyai.triggers'], triggers);
});

test('equivalent targets enter the same state once', () => {
  for (const target of [
    ['done', 'done'],
    ['done', '#flow.done'],
    ['#complete', 'done', '#flow.done'],
  ]) {
    const machine = convertSpecToMachine({
      key: 'flow',
      initial: 'idle',
      states: {
        idle: { on: { GO: { target } } },
        done: { id: 'complete' },
      },
    });
    const [start] = initialTransition(machine);
    assert.equal(transition(machine, start, { type: 'GO' })[0].value, 'done');
  }
});

test('support checks distinguish metadata from expressions and reserved keys', () => {
  const spec = {
    key: 'form',
    meta: { example: '{{ example }}' },
    triggers: [{ type: 'webhook', body: '{{ body }}' }],
    states: { idle: { meta: { example: '{{ example }}' } } },
    initial: 'idle',
  };
  assert.equal(canConvertToXState(spec), true);
  assert.doesNotThrow(() => convertSpecToMachine(spec));
  assert.equal(
    canConvertToXState({ ...spec, context: { meta: '{{ context.value }}' } }),
    false,
  );
  const conflict = {
    ...spec,
    queryLanguage: 'jmespath',
    meta: { '@statelyai.triggers': [] },
  };
  assert.equal(canConvertToXState(conflict), false);
  assert.throws(() => convertSpecToConfig(conflict), /reserved for triggers/);
});
