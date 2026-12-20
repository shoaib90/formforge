import { useMemo, useState } from 'react';
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type NodeProps,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { WorkflowRenderer, builtInFields, createRegistry, type FieldComponent, type Fetcher } from '@formforge/renderer';
import type { FieldSpec } from '@formforge/schema';
import { builderStore, useBuilder } from './store';
import { toGraph, type StateNodeData } from './graph';
import { examples } from './examples';
import { parseImport } from './importConfig';

const registry = createRegistry<FieldComponent>([builtInFields]);

/** Demo fetcher so remote option sources work without a backend. */
const demoFetcher: Fetcher = async ({ url }) => {
  if (url.startsWith('/api/states')) return { data: [{ code: 'KA', name: 'Karnataka' }, { code: 'MH', name: 'Maharashtra' }] };
  const state = new URL(url, 'http://x').searchParams.get('state');
  return state === 'KA' ? ['Bengaluru', 'Mysuru'] : state === 'MH' ? ['Mumbai', 'Pune'] : [];
};

function StateNode({ data }: NodeProps<Node<StateNodeData>>) {
  return (
    <div className={`ff-node${data.initial ? ' initial' : ''}${data.terminal ? ' terminal' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <strong>{data.title}</strong>
      <span>{data.fieldCount} field{data.fieldCount === 1 ? '' : 's'}</span>
      {data.errors > 0 && <span className="ff-badge">{data.errors} error{data.errors === 1 ? '' : 's'}</span>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { state: StateNode };

function Palette({ stateId }: { stateId: string }) {
  const addField = useBuilder((s) => s.addField);
  return (
    <div className="ff-palette">
      <h3>Add field</h3>
      {registry.palette().map((p) => (
        <button
          key={p.type}
          draggable
          onDragStart={(e) => e.dataTransfer.setData('application/formforge-field', p.type)}
          onClick={() => addField(stateId, { id: '', type: p.type, label: p.label, ...p.defaults } as FieldSpec)}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

function Inspector() {
  const { config, selection, updateState, updateField, removeField, updateTransition, removeTransition, removeState, setInitialState } =
    useBuilder((s) => s);
  if (!selection) return <p className="ff-hint">Select a step or a transition. Drag between handles to connect steps.</p>;

  if (selection.kind === 'transition') {
    const t = config.transitions.find((x) => x.id === selection.id);
    if (!t) return null;
    return (
      <div className="ff-inspector">
        <h3>Transition {t.from} → {t.to}</h3>
        <label>Trigger <input value={t.trigger} onChange={(e) => updateTransition(t.id, { trigger: e.target.value })} /></label>
        <label>
          Condition (JSON)
          <JsonEditor value={t.when ?? null} onChange={(v) => updateTransition(t.id, { when: v ?? undefined })} />
        </label>
        <label>
          Actions (JSON)
          <JsonEditor value={t.actions ?? []} onChange={(v) => updateTransition(t.id, { actions: v ?? [] })} />
        </label>
        <button className="danger" onClick={() => removeTransition(t.id)}>Delete transition</button>
      </div>
    );
  }

  const state = config.states[selection.id];
  if (!state) return null;
  return (
    <div
      className="ff-inspector"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const type = e.dataTransfer.getData('application/formforge-field');
        if (type) builderStore.getState().addField(selection.id, { id: '', type, label: type });
      }}
    >
      <h3>Step</h3>
      <label>Title <input value={state.title} onChange={(e) => updateState(selection.id, { title: e.target.value })} /></label>
      <label className="row">
        <input type="checkbox" checked={!!state.terminal} onChange={(e) => updateState(selection.id, { terminal: e.target.checked })} /> Final step
      </label>
      {config.initialState !== selection.id && <button onClick={() => setInitialState(selection.id)}>Make this the first step</button>}
      <Palette stateId={selection.id} />
      <h3>Fields</h3>
      {(state.form?.fields ?? []).map((f) => (
        <details key={f.id} className="ff-field-editor">
          <summary>{f.label} <code>{f.type}</code></summary>
          <label>Label <input value={f.label} onChange={(e) => updateField(selection.id, f.id, { label: e.target.value })} /></label>
          <label>Field JSON <JsonEditor value={f} onChange={(v) => v && updateField(selection.id, f.id, v)} /></label>
          <button className="danger" onClick={() => removeField(selection.id, f.id)}>Remove field</button>
        </details>
      ))}
      <button className="danger" onClick={() => removeState(selection.id)}>Delete step</button>
    </div>
  );
}

/** Raw JSON escape hatch for conditions and advanced field props; commits only when valid. */
function JsonEditor<T>({ value, onChange }: { value: T; onChange: (v: T) => void }) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2));
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <textarea
        rows={5}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          try {
            onChange(JSON.parse(text));
            setError(null);
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      />
      {error && <small className="ff-error">{error}</small>}
    </>
  );
}

export function App() {
  const config = useBuilder((s) => s.config);
  const selection = useBuilder((s) => s.selection);
  const issues = useMemo(() => builderStore.getState().issues(), [config]);
  const { nodes, edges } = useMemo(() => toGraph(config, issues, selection?.id), [config, issues, selection]);
  const [tab, setTab] = useState<'preview' | 'json' | 'issues'>('preview');
  const [previewKey, setPreviewKey] = useState(0);
  const [paste, setPaste] = useState<{ text: string; error: string | null } | null>(null);
  const s = builderStore.getState();

  const openPasted = () => {
    if (!paste) return;
    const result = parseImport(paste.text);
    if (!result.ok) {
      setPaste({ ...paste, error: result.error });
      return;
    }
    s.load(result.config);
    setPaste(null);
    setTab(builderStore.getState().issues().length ? 'issues' : 'preview');
    setPreviewKey((k) => k + 1);
  };

  return (
    <div className="ff-app">
      <header>
        <h1>FormForge</h1>
        <input aria-label="Workflow title" value={config.title} onChange={(e) => builderStore.setState({ config: { ...config, title: e.target.value } })} />
        <select aria-label="Load example" onChange={(e) => e.target.value && s.load(examples[e.target.value])} defaultValue="">
          <option value="">Load example…</option>
          {Object.keys(examples).map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        <button onClick={() => setPaste(paste ? null : { text: '', error: null })}>Paste JSON</button>
        <button onClick={() => s.addState('New step', { x: 100, y: 200 })}>+ Step</button>
        <button onClick={s.undo}>Undo</button>
        <button onClick={s.redo}>Redo</button>
        <button
          onClick={() => {
            const blob = new Blob([s.serialize()], { type: 'application/json' });
            const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${config.id}.json` });
            a.click();
          }}
        >
          Export JSON
        </button>
      </header>
      {paste && (
        <div className="ff-paste" role="dialog" aria-label="Paste a config">
          <textarea
            autoFocus
            rows={10}
            placeholder="Paste a FormForge config, or the agent's reply with its config inside"
            value={paste.text}
            onChange={(e) => setPaste({ text: e.target.value, error: null })}
          />
          <div className="ff-paste-actions">
            <button onClick={openPasted} disabled={!paste.text.trim()}>Open</button>
            <button onClick={() => setPaste(null)}>Cancel</button>
            {paste.error && <small className="ff-error">{paste.error}</small>}
          </div>
        </div>
      )}
      <main>
        <section className="ff-canvas">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodeDragStop={(_, n) => s.moveState(n.id, n.position)}
            onNodeClick={(_, n) => s.select({ kind: 'state', id: n.id })}
            onEdgeClick={(_, e) => s.select({ kind: 'transition', id: e.id })}
            onConnect={(c) => c.source && c.target && s.connect(c.source, c.target)}
            onPaneClick={() => s.select(null)}
            fitView
          >
            <Background />
            <Controls />
          </ReactFlow>
        </section>
        <aside className="ff-side">
          <Inspector />
        </aside>
        <aside className="ff-output">
          <nav>
            <button aria-pressed={tab === 'preview'} onClick={() => setTab('preview')}>Live preview</button>
            <button aria-pressed={tab === 'json'} onClick={() => setTab('json')}>Config JSON</button>
            <button aria-pressed={tab === 'issues'} onClick={() => setTab('issues')}>Issues ({issues.length})</button>
          </nav>
          {tab === 'preview' && (
            <>
              <button onClick={() => setPreviewKey((k) => k + 1)}>Restart preview</button>
              {issues.some((i) => i.severity === 'error') ? (
                <p className="ff-error">Fix the errors in the Issues tab to preview.</p>
              ) : (
                <WorkflowRenderer key={previewKey} config={config} registry={registry} fetcher={demoFetcher} />
              )}
            </>
          )}
          {tab === 'json' && <pre>{s.serialize()}</pre>}
          {tab === 'issues' && (
            <ul>
              {issues.map((i) => (
                <li key={i.path + i.message} className={i.severity}>
                  <code>{i.path || '(root)'}</code> {i.message}
                </li>
              ))}
            </ul>
          )}
        </aside>
      </main>
    </div>
  );
}
