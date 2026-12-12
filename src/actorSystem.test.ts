import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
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
