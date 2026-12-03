import { h, useState, useEffect, useRef, useMemo, getReact } from './react.js'
import { NODE_W, NODE_H, TYPE_META, posOf, baseName, sourceLocationOf } from './flow-model.js'
import { nodeShapeParts } from './shapes.js'

export function AimRuleIcon({ size = 16 }) {
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      'aria-hidden': true,
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.9,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      style: { display: 'block', overflow: 'visible' },
    },
    h('circle', { cx: 12, cy: 2.6, r: 1.3, fill: 'currentColor', stroke: 'none' }),
    h('path', { d: 'M12 4.2V6.2' }),
    h('path', { d: 'M12 6.2 16.4 10.6 12 15 7.6 10.6Z' }),
    h('path', { d: 'M7.6 10.6H4.6V16.4', opacity: 0.78 }),
    h('path', { d: 'M16.4 10.6H19.4V16.4' }),
    h('circle', { cx: 4.6, cy: 17.5, r: 1.2, fill: 'currentColor', stroke: 'none', opacity: 0.78 }),
    h('circle', { cx: 19.4, cy: 17.5, r: 1.2, fill: 'currentColor', stroke: 'none' }),
  )
}

let MemoNodeCard = null

function nodeCardEqual(prev, next) {
  return (
    prev.node === next.node &&
    prev.selected === next.selected &&
    prev.connectTarget === next.connectTarget &&
    prev.childCount === next.childCount &&
    prev.onConnectStart === next.onConnectStart &&
    prev.onConnectEnd === next.onConnectEnd &&
    prev.onOpenSource === next.onOpenSource
  )
}

/**
 * A node only repaints when its own data, selection, or connection state
 * changes. The inline mousedown/double-click closures are ignored by the
 * comparator because they close over the same node object and stable handlers.
 */
export function NodeCard(props) {
  if (MemoNodeCard === null) MemoNodeCard = getReact().memo(NodeCardView, nodeCardEqual)
  return h(MemoNodeCard, props)
}

function NodeCardView({ node, selected, connectTarget, childCount, onMouseDown, onDoubleClick, onConnectStart, onConnectEnd, onOpenSource }) {
  const meta = TYPE_META[node.type] || TYPE_META.action
  const data = node.data || {}
  const location = sourceLocationOf(node)
  return h(
    'div',
    {
      className: 'aimrule-node',
      'data-node-id': node.id,
      'data-selected': selected,
      'data-connect-target': Boolean(connectTarget),
      'data-module': node.type === 'module',
      'data-type': node.type,
      'data-shape': meta.shape || 'rounded',
      style: { left: posOf(node).x, top: posOf(node).y },
      onMouseDown,
      onDoubleClick,
      onMouseUp: (event) => onConnectEnd(event, node.id),
      title: node.type === 'module' ? '双击进入模块内部' : `${meta.label}：${data.label || node.id}`,
    },
    h(
      'svg',
      {
        className: 'aimrule-node-shape',
        viewBox: `0 0 ${NODE_W} ${NODE_H}`,
        preserveAspectRatio: 'none',
        'aria-hidden': true,
        focusable: 'false',
      },
      ...nodeShapeParts(meta.shape || 'rounded', NODE_W, NODE_H).map((part, index) =>
        h(part.tag, { key: index, ...part.attrs, className: part.className }),
      ),
    ),
    h(
      'div',
      { className: 'aimrule-node-head' },
      h('span', { className: 'aimrule-node-glyph', style: { color: meta.color } }, meta.glyph),
      h('span', { className: 'aimrule-node-title' }, data.label || node.id),
      node.type === 'module' ? h('span', { className: 'aimrule-node-badge' }, `${childCount} 项`) : null,
    ),
    node.type === 'judge' && data.condition ? h('div', { className: 'aimrule-node-line' }, 'IF ', h('b', null, data.condition)) : null,
    node.type === 'calc' && data.expr ? h('div', { className: 'aimrule-node-line' }, data.expr.includes('=') ? null : '= ', h('b', null, data.expr)) : null,
    node.type !== 'judge' && node.type !== 'calc' && data.action ? h('div', { className: 'aimrule-node-line' }, data.action) : null,
    location
      ? h(
          'button',
          {
            type: 'button',
            className: 'aimrule-node-src aimrule-node-src-link',
            title: `打开 ${location.file}${location.line > 0 ? `:${location.line}` : ''}`,
            onMouseDown: (event) => event.stopPropagation(),
            onClick: (event) => {
              event.stopPropagation()
              if (typeof onOpenSource === 'function') onOpenSource({ ...location, quote: data.sourceRef })
            },
          },
          '§ ',
          baseName(location.file),
          location.line > 0 ? `:${location.line}` : '',
          h('span', { className: 'aimrule-node-src-go', 'aria-hidden': true }, '↗'),
        )
      : data.sourceRef
        ? h('div', { className: 'aimrule-node-src' }, '§ ', data.sourceRef)
        : null,
    h('div', {
      className: 'aimrule-handle',
      'data-side': 'in',
      title: '输入端点',
      onMouseDown: (event) => event.stopPropagation(),
      onMouseUp: (event) => onConnectEnd(event, node.id),
    }),
    h('div', {
      className: 'aimrule-handle',
      'data-side': 'out',
      title: '拖拽以连接',
      onMouseDown: (event) => onConnectStart(event, node),
      onMouseUp: (event) => event.stopPropagation(),
    }),
  )
}

export function NodeShapeThumb({ shape, color, width = 38, height = 19 }) {
  return h(
    'svg',
    {
      className: 'aimrule-shape-thumb',
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      'aria-hidden': true,
      focusable: 'false',
      style: { '--node-accent': color || 'var(--aim-accent)' },
    },
    ...nodeShapeParts(shape || 'rounded', width, height).map((part, index) =>
      h(part.tag, { key: index, ...part.attrs, className: part.className }),
    ),
  )
}

export function ProjectPicker({ useWorkspaces, useSessions, value, onChange }) {
  const items = useWorkspaces((snapshot) => snapshot.items)
  const byId = useSessions((snapshot) => snapshot.byId)
  const didDefault = useRef(false)
  const [open, setOpen] = useState(false)

  const options = useMemo(() => {
    const list = (items || []).map((workspace) => ({
      path: workspace.path,
      title: workspace.title || baseName(workspace.path),
    }))
    if (value && !list.some((item) => item.path === value)) list.unshift({ path: value, title: baseName(value) })
    return list
  }, [items, value])

  useEffect(() => {
    if (didDefault.current) return
    didDefault.current = true
    let chosen = null
    try {
      chosen = window.localStorage.getItem('aimrule.project.chosen')
    } catch {
      chosen = null
    }
    if (chosen === '1' || value) return
    const rows = Object.values(byId || {}).filter((row) => row && row.cwd && row.origin !== 'subagent')
    rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    const candidate = rows.length > 0 && options.some((item) => item.path === rows[0].cwd) ? rows[0].cwd : options.length > 0 ? options[0].path : ''
    if (candidate) onChange(candidate)
  }, [byId, onChange, options, value])

  const current = options.find((item) => item.path === (value || ''))

  return h(
    'div',
    { className: 'aimrule-workspace' },
    h(
      'button',
      {
        className: 'aimrule-btn aimrule-workspace-trigger',
        'data-kind': 'ghost',
        title: value ? `当前工作区：${value}` : '全局工作区',
        onClick: () => setOpen((current) => !current),
      },
      h(
        'svg',
        { width: 13, height: 13, viewBox: '0 0 16 16', 'aria-hidden': true, style: { flex: 'none' } },
        h('path', {
          d: 'M1.5 3.5h4.2l1.2 1.4h7.6v7.6H1.5z',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.2,
          strokeLinejoin: 'round',
        }),
      ),
      h('span', { className: 'aimrule-workspace-name' }, value ? (current ? current.title : baseName(value)) : '全局画布'),
      h('span', { style: { opacity: 0.6 } }, '▾'),
    ),
    open
      ? h(
          'div',
          { className: 'aimrule-flow-menu aimrule-workspace-menu' },
          h(
            'button',
            {
              className: 'aimrule-flow-option',
              'data-active': !value,
              onClick: () => {
                onChange('')
                setOpen(false)
              },
            },
            h('span', { className: 'aimrule-flow-option-name' }, '全局画布'),
          ),
          ...options.map((item) =>
            h(
              'button',
              {
                key: item.path,
                className: 'aimrule-flow-option',
                'data-active': item.path === value,
                title: item.path,
                onClick: () => {
                  onChange(item.path)
                  setOpen(false)
                },
              },
              h('span', { className: 'aimrule-flow-option-name' }, item.title),
              h('span', { className: 'aimrule-flow-option-meta' }, baseName(item.path)),
            ),
          ),
        )
      : null,
    open ? h('div', { className: 'aimrule-flow-mask', onClick: () => setOpen(false) }) : null,
  )
}

