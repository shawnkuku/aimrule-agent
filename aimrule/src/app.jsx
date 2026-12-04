import { h, useState, useEffect, useRef, useCallback, useMemo, createContext, useContext } from './react.js'
import { buildExports } from '../shared/export.js'
import { generateCases, runCase } from '../shared/evaluate.js'
import { NODE_W, NODE_H, MIN_K, MAX_K, TYPE_META, nodePortInset, uid, posOf, scopeOf, scopeNodes, layoutState, hasMissingPositions, pathOf, edgePath, edgeHandlePoint, defaultData, demoDoc, formatBytes, buildWorkspaceTree, filterWorkspaceTree, countTreeFiles, flattenWorkspaceTree, workspaceTreeDirectoryPaths, workspaceTreeFileCounts, nodeContextText, baseName, sourceRefLineForFile, sourceLocationOf, applySourceLocations, workspaceFileAddress, CORE_TYPE_ORDER, OPTIONAL_TYPE_ORDER } from './flow-model.js'
import { CSS } from './styles.js'
import { AimRuleIcon, NodeCard, NodeShapeThumb, ProjectPicker } from './components.jsx'

/* ------------------------------------------------------------------ utils */

const NODE_TYPES_STORAGE_KEY = 'aimrule.nodeTypes'

/** Optional node types the reader enabled on this device. */
function readExtraNodeTypes() {
  if (typeof window === 'undefined') return []
  try {
    const raw = JSON.parse(window.localStorage.getItem(NODE_TYPES_STORAGE_KEY) || '[]')
    if (!Array.isArray(raw)) return []
    return raw.filter((type) => OPTIONAL_TYPE_ORDER.includes(type))
  } catch {
    return []
  }
}

/** How long the pointer must rest in an edge zone before auto-scroll starts. */
const EDGE_DWELL_MS = 500

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()
}

/** Which canvas edge zone a pointer is in, or an empty string outside every edge. */
function edgeZoneAt(rect, clientX, clientY) {
  const x = clientX - rect.left
  const y = clientY - rect.top
  const edgeX = Math.min(64, rect.width * 0.16)
  const edgeY = Math.min(64, rect.height * 0.16)
  const vertical = x < edgeX ? 'left' : x > rect.width - edgeX ? 'right' : ''
  const horizontal = y < edgeY ? 'top' : y > rect.height - edgeY ? 'bottom' : ''
  return [vertical, horizontal].filter(Boolean).join('-')
}

/** Lay out missing positions and recover file/line from `path:line` quotes. */
function prepareDocument(state) {
  if (!state) return state
  const next = hasMissingPositions(state) ? layoutState(state) : state
  return applySourceLocations(next)
}

async function request(path, options) {
  const response = await fetch(path, {
    headers: { 'content-type': 'application/json' },
    ...options,
  })
  let data = null
  try {
    data = await response.json()
  } catch {
    data = { ok: false, error: `接口返回异常（HTTP ${response.status}）` }
  }
  if (!response.ok || !data || data.ok === false) {
    const error = new Error((data && data.error) || `请求失败（HTTP ${response.status}）`)
    error.detail = data && data.detail
    error.code = data && data.code
    throw error
  }
  return data
}

/** Schedule one animation frame, with a timer fallback for test/browser gaps. */
function requestFrame(callback) {
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') return window.requestAnimationFrame(callback)
  return setTimeout(callback, 16)
}

/** Cancel a frame scheduled by {@link requestFrame}. */
function cancelFrame(id) {
  if (!id) return
  if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(id)
  else clearTimeout(id)
}

/* --------------------------------------------------- main-chat context */

const contextFlowLine = (doc, flowId, project) => {
  const name = (doc && doc.project && doc.project.name) || '未命名流程图'
  const binding = []
  if (flowId) binding.push(`flow=${flowId}`)
  if (project) binding.push(`工作区 ${project}`)
  return `画布：${name}${binding.length ? `（${binding.join('，')}）` : ''}`
}

/** A compact block that tells the Harness chat which canvas is on screen. */
export function canvasContextText(doc, options = {}) {
  if (!doc) return ''
  const selectedIds = Array.isArray(options.selection) ? options.selection : []
  const selected = (doc.nodes || []).filter((node) => selectedIds.includes(node.id))
  return [
    `【AimRule 画布】${contextFlowLine(doc, options.flowId, options.project)}`,
    `规模：${doc.nodes.length} 节点、${doc.edges.length} 连线、${doc.nodes.filter((node) => node.type === 'module').length} 模块。`,
    selected.length > 0
      ? `当前选中节点：${selected.map((node) => `${node.id}（${(node.data && node.data.label) || node.id}）`).join('、')}`
      : '',
    '请基于这张画布回答或修改。',
  ]
    .filter(Boolean)
    .join('\n')
}

/** A compact block for the selected nodes, with their source and code location. */
export function nodeContextBlock(doc, ids, options = {}) {
  if (!doc) return ''
  const text = nodeContextText(doc, Array.isArray(ids) ? ids : [])
  if (!text) return ''
  return [`【AimRule 节点】${contextFlowLine(doc, options.flowId, options.project)}`, text, '请结合这些节点回答或修改。']
    .filter(Boolean)
    .join('\n')
}

/* ------------------------------------------------- workspace file tree */

/** One context per injected React instance; created lazily inside the plugin factory. */
let workspaceTreeContext = null

function getWorkspaceTreeContext() {
  if (workspaceTreeContext === null) workspaceTreeContext = createContext(null)
  return workspaceTreeContext
}

/**
 * The native `sidebar.files.tree` Factory draws rows and handles expansion;
 * this accessory supplies the row's size/count and the reference mark.
 */
function WorkspaceTreeAccessory({ entry }) {
  const tree = useContext(getWorkspaceTreeContext())
  if (!tree) return null
  const directory = entry.meta && entry.meta.kind === 'directory'
  const state = tree.refState(entry.path)
  const meta = directory
    ? `${tree.counts.get(entry.path) || 0} 文件`
    : entry.meta && entry.meta.size
      ? formatBytes(entry.meta.size)
      : ''
  return h(
    'span',
    { className: 'aimrule-tree-accessory' },
    meta ? h('span', { className: 'aimrule-tree-meta' }, meta) : null,
    state !== 'none'
      ? h(
          'span',
          { className: 'aimrule-tree-referenced', title: state === 'direct' ? '已引用' : '已在引用的文件夹中' },
          '✓',
        )
      : null,
  )
}

/** Stable options: the Factory compares the local slot selection by identity. */
const WORKSPACE_TREE_OPTIONS = { slots: { accessory: WorkspaceTreeAccessory } }

/**
 * The dependency-free tree used when the Harness file-tree Factory is not part
 * of the composition. It is a component so its rows are built only when this
 * fallback actually draws, not on every page render.
 */
function WorkspaceFileTreeFallback({ nodes, filter, expanded, refState, togglePath, toggleExpanded, openMenu }) {
  const renderNode = (node, depth) => {
    const state = refState(node.path)
    if (node.type === 'dir') {
      const open = Boolean(filter.trim()) || expanded[node.path] !== false
      const toggle = () => toggleExpanded((current) => ({ ...current, [node.path]: !open }))
      return h(
        'div',
        { key: node.path, className: 'aimrule-tree-group' },
        h(
          'div',
          {
            className: 'aimrule-tree-row',
            style: { paddingLeft: `${6 + depth * 16}px` },
            role: 'button',
            tabIndex: 0,
            'aria-expanded': open,
            title: '右键添加文件夹到对话框',
            onClick: toggle,
            onContextMenu: (event) => openMenu(event, { path: node.path, name: node.name, type: 'dir' }),
            onKeyDown: (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                toggle()
              }
            },
          },
          h('span', { className: 'aimrule-tree-toggle', 'aria-hidden': true }, open ? '▾' : '▸'),
          h('span', { className: 'aimrule-menu-glyph' }, '▦'),
          h('span', { className: 'aimrule-picker-label' }, node.name),
          h('span', { className: 'aimrule-picker-meta' }, `${countTreeFiles(node)} 文件`),
          state !== 'none'
            ? h(
                'span',
                { className: 'aimrule-tree-referenced', title: state === 'direct' ? '已引用' : '已在引用的文件夹中' },
                '✓',
              )
            : null,
        ),
        open
          ? h(
              'div',
              { className: 'aimrule-tree-children' },
              ...node.children.map((child) => renderNode(child, depth + 1)),
            )
          : null,
      )
    }
    const add = () => togglePath({ path: node.path, type: 'file' })
    return h(
      'div',
      {
        key: node.path,
        className: 'aimrule-picker-row aimrule-tree-row',
        role: 'button',
        tabIndex: 0,
        title: '点击或右键添加文件到对话框',
        style: { paddingLeft: `${6 + depth * 16 + 22}px` },
        onClick: add,
        onContextMenu: (event) => openMenu(event, { path: node.path, name: node.name, type: 'file' }),
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            add()
          }
        },
      },
      h('span', { className: 'aimrule-menu-glyph' }, '§'),
      h('span', { className: 'aimrule-picker-label' }, node.name),
      node.size ? h('span', { className: 'aimrule-picker-meta' }, formatBytes(node.size)) : null,
      state !== 'none'
        ? h(
            'span',
            { className: 'aimrule-tree-referenced', title: state === 'direct' ? '已引用' : '已在引用的文件夹中' },
            '✓',
          )
        : null,
    )
  }
  return h(
    'div',
    { className: 'aimrule-picker-list aimrule-file-tree' },
    ...nodes.map((node) => renderNode(node, 0)),
  )
}

/* -------------------------------------------------------------- components */

/* ------------------------------------------------------------------- page */

function pickCurrentSession(state) {
  const rows = Object.values((state && state.byId) || {})
  const retained = rows.find((row) => row && row.retainedBy && row.retainedBy.mainView > 0)
  if (retained && retained.id) return retained.id
  let best = ''
  let bestAt = -Infinity
  for (const row of rows) {
    if (!row || !row.id || row.subagent || row.blank) continue
    const at = Number(row.updatedAt) || 0
    if (at > bestAt) {
      bestAt = at
      best = row.id
    }
  }
  return best
}

function SessionWatcher({ useSessions, onResolve }) {
  const resolved = useSessions(pickCurrentSession)
  useEffect(() => {
    if (resolved) onResolve(resolved)
  }, [onResolve, resolved])
  return null
}

export default function AimRulePage(props) {
  const mode = props && props.mode === 'tab' ? 'tab' : 'page'
  const useSessions = props && typeof props.useSessions === 'function' ? props.useSessions : null
  const [sessionId, setSessionId] = useState(() => {
    const explicit = props && typeof props.sessionId === 'string' ? props.sessionId : ''
    if (explicit) return explicit
    try {
      return props && typeof props.readCurrentSession === 'function' ? props.readCurrentSession() || '' : ''
    } catch {
      return ''
    }
  })
  const projectHooks = props && typeof props.useWorkspaces === 'function' && typeof props.useSessions === 'function'
  const lockProject = Boolean(props && props.lockProject)
  const defaultProject = props && typeof props.defaultProject === 'string' ? props.defaultProject : ''
  const lockedProjectLabel = props && typeof props.lockedProjectLabel === 'string' ? props.lockedProjectLabel : ''
  const autoProjectRef = useRef('')
  const [project, setProject] = useState(() => {
    if (lockProject) return defaultProject || ''
    if (defaultProject) return defaultProject
    try {
      return window.localStorage.getItem('aimrule.project') || ''
    } catch {
      return ''
    }
  })
  const [flowId, setFlowId] = useState('')
  const [flows, setFlows] = useState([])
  const [flowsLoading, setFlowsLoading] = useState(true)
  const [flowMenu, setFlowMenu] = useState(false)
  const [historyEditId, setHistoryEditId] = useState('')
  const [historyEditName, setHistoryEditName] = useState('')
  const [historyBusy, setHistoryBusy] = useState(false)
  const [moreMenu, setMoreMenu] = useState(false)
  const [addMenu, setAddMenu] = useState(false)
  const [modules, setModules] = useState([])
  const [draggingModule, setDraggingModule] = useState(null)
  const [modulePanel, setModulePanel] = useState(false)
  const [toolsMenu, setToolsMenu] = useState(false)
  const [layoutMenu, setLayoutMenu] = useState(false)
  const [typePanel, setTypePanel] = useState(false)
  const [extraTypes, setExtraTypes] = useState(readExtraNodeTypes)
  const [moduleFilter, setModuleFilter] = useState('')
  const [modulePreviewKey, setModulePreviewKey] = useState('')
  const recentStorageKey = `aimrule.recentModules:${project || 'global'}`
  const [recentKeys, setRecentKeys] = useState(() => {
    try {
      const raw = JSON.parse(window.localStorage.getItem(`aimrule.recentModules:${project || 'global'}`) || '[]')
      return Array.isArray(raw) ? raw.filter((key) => typeof key === 'string').slice(0, 6) : []
    } catch {
      return []
    }
  })
  const [modulesLoading, setModulesLoading] = useState(false)
  const [candidates, setCandidates] = useState([])
  const [detectBusy, setDetectBusy] = useState(false)
  const [extractBusy, setExtractBusy] = useState('')
  const [stateDir, setStateDir] = useState('')
  const [doc, setDoc] = useState(null)
  const [focusId, setFocusId] = useState(null)
  const [selection, setSelection] = useState([])
  const [selectedEdge, setSelectedEdge] = useState(null)
  const [view, setView] = useState({ x: 60, y: 60, k: 1 })
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  const [modal, setModal] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notes, setNotes] = useState([])
  const [toast, setToast] = useState(null)
  const [syncState, setSyncState] = useState('loading')
  const [marquee, setMarquee] = useState(null)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [pendingEdge, setPendingEdge] = useState(null)
  const [connectTarget, setConnectTarget] = useState(null)
  const [panning, setPanning] = useState(false)
  const [canvasMenu, setCanvasMenu] = useState(null)
  const [nodeMenu, setNodeMenu] = useState(null)
  const [edgeMenu, setEdgeMenu] = useState(null)
  const [canvasTool, setCanvasTool] = useState('select')
  const [exportTab, setExportTab] = useState('flow.md')
  const [sourcePicker, setSourcePicker] = useState(false)
  const [sourcePickerNavigate, setSourcePickerNavigate] = useState(false)
  const [sourceTargetId, setSourceTargetId] = useState('')
  const [workspaceEntries, setWorkspaceEntries] = useState([])
  const [workspaceLoading, setWorkspaceLoading] = useState(false)
  const [workspaceFilter, setWorkspaceFilter] = useState('')
  const [workspaceExpanded, setWorkspaceExpanded] = useState({})
  const [workspaceTruncated, setWorkspaceTruncated] = useState(false)
  const [testDrafts, setTestDrafts] = useState([])
  const [aiAppend, setAiAppend] = useState(true)
  const [testDefaults, setTestDefaults] = useState('{}')
  const [testResults, setTestResults] = useState({})

  const docRef = useRef(null)
  const viewRef = useRef(view)
  const stageRef = useRef(null)
  const pastRef = useRef([])
  const futureRef = useRef([])
  const spaceRef = useRef(false)
  const selectionRef = useRef(selection)
  const focusRef = useRef(focusId)
  const edgePointerRef = useRef(null)
  const edgeRafRef = useRef(0)
  const edgeZoneRef = useRef('')
  const edgeSinceRef = useRef(0)
  const interactionRef = useRef(null)
  const contentBoundsRef = useRef(null)
  const scrollbarDragRef = useRef(false)
  const canvasScrollRef = useRef(null)
  const saveTimerRef = useRef(null)
  const savedDocRef = useRef(null)
  const loadedForRef = useRef(null)
  const flowsRef = useRef([])
  const nodeClipboardRef = useRef(null)
  const moduleWrapRef = useRef(null)
  const moduleDragRef = useRef(false)
  const moduleInsertOffsetRef = useRef(0)

  const enabledTypes = useMemo(
    () => [...CORE_TYPE_ORDER, ...OPTIONAL_TYPE_ORDER.filter((type) => extraTypes.includes(type))],
    [extraTypes],
  )
  const addableTypes = useMemo(() => enabledTypes.filter((type) => type !== 'start' && type !== 'end'), [enabledTypes])
  const toggleExtraType = useCallback((type) => {
    if (!OPTIONAL_TYPE_ORDER.includes(type)) return
    setExtraTypes((current) => {
      const next = current.includes(type) ? current.filter((item) => item !== type) : [...current, type]
      try {
        window.localStorage.setItem(NODE_TYPES_STORAGE_KEY, JSON.stringify(next))
      } catch {
        /* ignore quota */
      }
      return next
    })
  }, [])

  const ready = doc !== null

  useEffect(() => {
    docRef.current = doc
  }, [doc])


  useEffect(() => {
    if (!ready) return undefined
    const stage = stageRef.current
    if (!stage) return undefined
    const measure = () => {
      const rect = stage.getBoundingClientRect()
      setStageSize({ width: rect.width, height: rect.height })
    }
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    if (observer) observer.observe(stage)
    window.addEventListener('resize', measure)
    return () => {
      if (observer) observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [ready])
  useEffect(() => {
    viewRef.current = view
  }, [view])
  useEffect(() => {
    selectionRef.current = selection
  }, [selection])
  useEffect(() => {
    focusRef.current = focusId
  }, [focusId])

  const params = []
  if (project) params.push(`project=${encodeURIComponent(project)}`)
  if (flowId) params.push(`flow=${encodeURIComponent(flowId)}`)
  const flowQuery = params.length ? `?${params.join('&')}` : ''
  const workspaceQuery = project ? `?project=${encodeURIComponent(project)}` : ''
  const cacheKey = `aimrule.state:${project || 'global'}:${flowId || 'none'}`
  const flowKey = `${project || 'global'}::${flowId || 'none'}`

  useEffect(() => {
    flowsRef.current = flows
  }, [flows])

  useEffect(() => {
    if (!flowId) return
    try {
      window.localStorage.setItem(`aimrule.flow:${project || 'global'}`, flowId)
    } catch {
      /* ignore */
    }
  }, [flowId, project])

  const chooseProject = useCallback((path) => {
    const next = path || ''
    setProject(next)
    try {
      window.localStorage.setItem('aimrule.project', next)
      window.localStorage.setItem('aimrule.project.chosen', '1')
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    if (!defaultProject || autoProjectRef.current === defaultProject) return
    autoProjectRef.current = defaultProject
    if (lockProject) setProject(defaultProject)
    else chooseProject(defaultProject)
  }, [chooseProject, defaultProject, lockProject])

  useEffect(() => {
    try {
      const raw = JSON.parse(window.localStorage.getItem(recentStorageKey) || '[]')
      setRecentKeys(Array.isArray(raw) ? raw.filter((key) => typeof key === 'string').slice(0, 6) : [])
    } catch {
      setRecentKeys([])
    }
  }, [recentStorageKey])

  const notify = useCallback((text, tone) => {
    setToast({ text, tone: tone || 'info', at: Date.now() })
  }, [])

  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(null), 4200)
    return () => clearTimeout(timer)
  }, [toast])

  /* ------------------------------------------------------------- load/save */

  useEffect(() => {
    let alive = true
    setFlowsLoading(true)
    setFlows([])
    setFlowId('')
    setFlowMenu(false)
    setCandidates([])
    setModules([])
    request(`/aimrule/api/flows${workspaceQuery}`, { method: 'GET' })
      .then(async (data) => {
        if (!alive) return
        let list = Array.isArray(data.flows) ? data.flows : []
        let chosen = ''
        try {
          chosen = window.localStorage.getItem(`aimrule.flow:${project || 'global'}`) || ''
        } catch {
          chosen = ''
        }
        if (!list.some((item) => item.id === chosen)) chosen = list.length > 0 ? list[0].id : ''
        if (!chosen) {
          const created = await request('/aimrule/api/flows', {
            method: 'POST',
            body: JSON.stringify({ project, name: '未命名流程图' }),
          })
          if (!alive) return
          list = Array.isArray(created.flows) ? created.flows : []
          chosen = created.flow || (list[0] ? list[0].id : '')
        }
        setFlows(list)
        setFlowId(chosen)
        setFlowsLoading(false)
      })
      .catch((caught) => {
        if (!alive) return
        setFlowsLoading(false)
        setError(caught.message || '流程图列表加载失败')
        if (project) {
          try {
            window.localStorage.removeItem('aimrule.project')
          } catch {
            /* ignore */
          }
          chooseProject('')
        }
      })
    return () => {
      alive = false
    }
  }, [chooseProject, project, workspaceQuery])

  useEffect(() => {
    if (!flowId || flowsLoading) return undefined
    if (!flowsRef.current.some((item) => item.id === flowId)) return undefined
    let alive = true
    loadedForRef.current = null
    setDoc(null)
    docRef.current = null
    setSyncState('loading')
    setSelection([])
    setFocusId(null)
    setSelectedEdge(null)
    const fallback = () => {
      try {
        const raw = window.localStorage.getItem(cacheKey)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (parsed && Array.isArray(parsed.nodes)) {
            const next = prepareDocument(parsed)
            if (!alive) return
            loadedForRef.current = flowKey
            setDoc(next)
            docRef.current = next
            savedDocRef.current = next
            setSyncState('local')
            setTimeout(() => { if (alive) fitView({ minScale: 0.7 }) }, 60)
            return
          }
        }
      } catch {
        /* ignore */
      }
      if (!alive) return
      const empty = { version: 1, project: { name: '未命名业务逻辑', description: '' }, nodes: [], edges: [], templates: [], sources: [], updatedAt: new Date().toISOString() }
      loadedForRef.current = flowKey
      setDoc(empty)
      docRef.current = empty
      savedDocRef.current = empty
      setSyncState('local')
    }
    request(`/aimrule/api/state${flowQuery}`, { method: 'GET' })
      .then((data) => {
        if (!alive) return
        const next = prepareDocument(data.state)
        loadedForRef.current = flowKey
        setStateDir(data.dir || '')
        if (data.warning) notify(data.warning, 'error')
        setDoc(next)
        docRef.current = next
        savedDocRef.current = next
        setSyncState('synced')
        setTimeout(() => { if (alive) fitView({ minScale: 0.7 }) }, 60)
      })
      .catch(() => fallback())
    return () => {
      alive = false
    }
  }, [cacheKey, flowId, flowKey, flowQuery, flowsLoading])

  useEffect(() => {
    if (!doc || !flowId) return undefined
    if (loadedForRef.current !== flowKey) return undefined
    if (savedDocRef.current === doc) return undefined
    const timer = setTimeout(() => {
      try {
        window.localStorage.setItem(cacheKey, JSON.stringify(doc))
      } catch {
        /* quota */
      }
      request(`/aimrule/api/state${flowQuery}`, { method: 'PUT', body: JSON.stringify({ state: doc }) })
        .then((data) => {
          savedDocRef.current = doc
          // Adopt the Host-normalized copy (and its new updatedAt) so the
          // external-refresh poll does not mistake our own save for an Agent
          // edit. A newer local edit keeps the draft and skips the adoption.
          if (data.state && docRef.current === doc) {
            docRef.current = data.state
            savedDocRef.current = data.state
            setDoc(data.state)
          }
          setSyncState('synced')
          if (Array.isArray(data.flows)) setFlows(data.flows)
        })
        .catch(() => setSyncState('local'))
    }, 700)
    saveTimerRef.current = timer
    return () => clearTimeout(timer)
  }, [cacheKey, doc, flowId, flowKey, flowQuery])

  // The agent may write this canvas from the main conversation while the tab
  // stays open. Poll only when the local copy has no unsaved edit, and adopt
  // the server version without touching the undo history.
  useEffect(() => {
    if (!flowId || props.tabVisible === false || props.autoRefresh === false) return undefined
    let alive = true
    let polling = false
    const timer = setInterval(async () => {
      if (!alive || polling) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      if (!docRef.current || savedDocRef.current !== docRef.current) return
      polling = true
      try {
        const data = await request(`/aimrule/api/state${flowQuery}`, { method: 'GET' })
        if (!alive) return
        const next = data && data.state
        if (!next || !Array.isArray(next.nodes)) return
        if (savedDocRef.current !== docRef.current) return
        if (String(next.updatedAt || '') === String(docRef.current.updatedAt || '')) return
        const laid = prepareDocument(next)
        docRef.current = laid
        savedDocRef.current = laid
        setDoc(laid)
        setSyncState('synced')
        setSelection((current) => current.filter((id) => laid.nodes.some((node) => node.id === id)))
        setSelectedEdge((current) => (laid.edges.some((edge) => edge.id === current) ? current : null))
        notify('画布已由主对话更新')
      } catch {
        /* transient failures keep the local copy */
      } finally {
        polling = false
      }
    }, 5000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [flowId, flowQuery, notify, props.autoRefresh, props.tabVisible])

  /* --------------------------------------------------------------- history */

  const applyDoc = useCallback((next, options) => {
    const previous = docRef.current
    if (!previous) {
      docRef.current = next
      setDoc(next)
      return
    }
    if (!options || options.history !== false) {
      pastRef.current.push(previous)
      if (pastRef.current.length > 80) pastRef.current.shift()
      futureRef.current = []
    }
    docRef.current = next
    setDoc(next)
  }, [])

  const mutate = useCallback(
    (fn, options) => {
      const current = docRef.current
      if (!current) return
      applyDoc(fn(current), options)
    },
    [applyDoc],
  )

  const undo = useCallback(() => {
    const previous = pastRef.current.pop()
    if (!previous) return
    futureRef.current.push(docRef.current)
    docRef.current = previous
    setDoc(previous)
    setSelection((current) => current.filter((id) => previous.nodes.some((node) => node.id === id)))
  }, [])

  const redo = useCallback(() => {
    const next = futureRef.current.pop()
    if (!next) return
    pastRef.current.push(docRef.current)
    docRef.current = next
    setDoc(next)
  }, [])

  /* ------------------------------------------------------------ view tools */

  const toWorld = useCallback((clientX, clientY) => {
    const stage = stageRef.current
    const rect = stage ? stage.getBoundingClientRect() : { left: 0, top: 0 }
    const current = viewRef.current
    return { x: (clientX - rect.left - current.x) / current.k, y: (clientY - rect.top - current.y) / current.k }
  }, [])

  const viewportCenter = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return { x: 200, y: 160 }
    const rect = stage.getBoundingClientRect()
    const current = viewRef.current
    return { x: (rect.width / 2 - current.x) / current.k, y: (rect.height / 2 - current.y) / current.k }
  }, [])

  const fitView = useCallback((options) => {
    const stage = stageRef.current
    const current = docRef.current
    if (!stage || !current) return
    const nodes = scopeNodes(current, focusRef.current)
    if (nodes.length === 0) {
      const next = { x: 60, y: 60, k: 1 }
      viewRef.current = next
      setView(next)
      return
    }
    const rect = stage.getBoundingClientRect()
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const node of nodes) {
      const position = posOf(node)
      minX = Math.min(minX, position.x)
      minY = Math.min(minY, position.y)
      maxX = Math.max(maxX, position.x + NODE_W)
      maxY = Math.max(maxY, position.y + NODE_H)
    }
    const padding = 60
    const fitted = Math.min(1.2, Math.max(MIN_K, Math.min((rect.width - padding * 2) / (maxX - minX), (rect.height - padding * 2) / (maxY - minY))))
    const floor = options && Number.isFinite(options.minScale) ? Math.max(MIN_K, options.minScale) : MIN_K
    const scale = Math.max(fitted, floor)
    const next = {
      k: scale,
      x: fitted < floor ? 48 - minX * scale : (rect.width - (maxX - minX) * scale) / 2 - minX * scale,
      y: 48 - minY * scale,
    }
    viewRef.current = next
    setView(next)
  }, [])

  /* --------------------------------------------------- canvas edge scroll */

  const stopEdgeScroll = useCallback(() => {
    edgePointerRef.current = null
    edgeZoneRef.current = ''
    edgeSinceRef.current = 0
    if (edgeRafRef.current) {
      cancelFrame(edgeRafRef.current)
      edgeRafRef.current = 0
    }
  }, [])

  const applyScroll = useCallback((scrollX, scrollY) => {
    const info = canvasScrollRef.current
    if (!info) return
    const k = viewRef.current.k
    const clampedX = Math.max(0, Math.min(scrollX, info.maxX))
    const clampedY = Math.max(0, Math.min(scrollY, info.maxY))
    const next = {
      ...viewRef.current,
      x: -(info.minX + clampedX) * k,
      y: -(info.minY + clampedY) * k,
    }
    viewRef.current = next
    setView(next)
  }, [])

  const edgeScrollTick = useCallback(() => {
    edgeRafRef.current = 0
    const pointer = edgePointerRef.current
    const stage = stageRef.current
    const info = canvasScrollRef.current
    if (!pointer || !stage || !info) return
    const rect = stage.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = pointer.clientX - rect.left
    const y = pointer.clientY - rect.top
    const zone = edgeZoneAt(rect, pointer.clientX, pointer.clientY)
    if (!zone) {
      stopEdgeScroll()
      return
    }
    if (zone !== edgeZoneRef.current) {
      edgeZoneRef.current = zone
      edgeSinceRef.current = nowMs()
    }
    if (nowMs() - edgeSinceRef.current < EDGE_DWELL_MS) {
      edgeRafRef.current = requestFrame(edgeScrollTick)
      return
    }
    const edgeX = Math.min(64, rect.width * 0.16)
    const edgeY = Math.min(64, rect.height * 0.16)
    let directionX = 0
    let strengthX = 0
    if (x < edgeX) {
      directionX = -1
      strengthX = Math.max(0, Math.min(1, 1 - x / edgeX))
    } else if (x > rect.width - edgeX) {
      directionX = 1
      strengthX = Math.max(0, Math.min(1, 1 - (rect.width - x) / edgeX))
    }
    let directionY = 0
    let strengthY = 0
    if (y < edgeY) {
      directionY = -1
      strengthY = Math.max(0, Math.min(1, 1 - y / edgeY))
    } else if (y > rect.height - edgeY) {
      directionY = 1
      strengthY = Math.max(0, Math.min(1, 1 - (rect.height - y) / edgeY))
    }
    if (directionX === 0 && directionY === 0) return
    const k = viewRef.current.k
    const currentScrollX = -viewRef.current.x / k - info.minX
    const currentScrollY = -viewRef.current.y / k - info.minY
    const stepX = directionX === 0 ? 0 : (2 + strengthX * 9) / k
    const stepY = directionY === 0 ? 0 : (2 + strengthY * 9) / k
    const nextScrollX = Math.max(0, Math.min(currentScrollX + directionX * stepX, info.maxX))
    const nextScrollY = Math.max(0, Math.min(currentScrollY + directionY * stepY, info.maxY))
    if (Math.abs(nextScrollX - currentScrollX) < 0.01 && Math.abs(nextScrollY - currentScrollY) < 0.01) return
    const next = {
      ...viewRef.current,
      x: -(info.minX + nextScrollX) * k,
      y: -(info.minY + nextScrollY) * k,
    }
    viewRef.current = next
    setView(next)
    edgeRafRef.current = requestFrame(edgeScrollTick)
    if (interactionRef.current && typeof interactionRef.current.tick === 'function') interactionRef.current.tick()
  }, [stopEdgeScroll])

  const onScrollbarDown = useCallback(
    (event, axis) => {
      if (event.button !== 0) return
      const info = canvasScrollRef.current
      if (!info) return
      event.preventDefault()
      event.stopPropagation()
      stopEdgeScroll()
      const horizontal = axis !== 'y'
      const track = horizontal ? info.trackW : info.trackH
      const thumbSize = horizontal ? info.thumbW : info.thumbH
      const thumbPos = horizontal ? info.thumbX : info.thumbY
      const max = horizontal ? info.maxX : info.maxY
      if (max <= 1) return
      const trackRect = event.currentTarget.getBoundingClientRect()
      const click = horizontal ? event.clientX - trackRect.left : event.clientY - trackRect.top
      let startScroll = horizontal ? info.scrollX : info.scrollY
      if (click < thumbPos || click > thumbPos + thumbSize) {
        const ratio = (click - thumbSize / 2) / Math.max(1, track - thumbSize)
        startScroll = Math.max(0, Math.min(1, ratio)) * max
        applyScroll(horizontal ? startScroll : info.scrollX, horizontal ? info.scrollY : startScroll)
      }
      const start = horizontal ? event.clientX : event.clientY
      scrollbarDragRef.current = true
      const onMove = (moveEvent) => {
        const ratio = max / Math.max(1, track - thumbSize)
        const next = startScroll + ((horizontal ? moveEvent.clientX : moveEvent.clientY) - start) * ratio
        applyScroll(horizontal ? next : info.scrollX, horizontal ? info.scrollY : next)
      }
      const onUp = () => {
        scrollbarDragRef.current = false
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [applyScroll, stopEdgeScroll],
  )

  useEffect(() => () => stopEdgeScroll(), [stopEdgeScroll])

  const zoomBy = useCallback((factor) => {
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    const current = viewRef.current
    const k = Math.min(MAX_K, Math.max(MIN_K, current.k * factor))
    const cx = rect.width / 2
    const cy = rect.height / 2
    const next = { k, x: cx - (cx - current.x) * (k / current.k), y: cy - (cy - current.y) * (k / current.k) }
    viewRef.current = next
    setView(next)
  }, [])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return undefined
    const onWheel = (event) => {
      const target = event.target
      if (
        target &&
        typeof target.closest === 'function' &&
        target.closest(
          '.aimrule-source-modal, .aimrule-picker-body, .aimrule-picker-list, .aimrule-modal, .aimrule-inspector, .aimrule-panel-section, .aimrule-dock, .aimrule-canvas-bar, .aimrule-canvas-crumbs, .aimrule-zoom, .aimrule-canvas-menu, .aimrule-flow-menu, .aimrule-notes, .aimrule-hero, .aimrule-toast',
        )
      ) {
        return
      }
      event.preventDefault()
      const current = viewRef.current
      if (event.ctrlKey || event.metaKey) {
        const rect = stage.getBoundingClientRect()
        const mx = event.clientX - rect.left
        const my = event.clientY - rect.top
        const k = Math.min(MAX_K, Math.max(MIN_K, current.k * Math.exp(-event.deltaY * 0.0022)))
        const next = { k, x: mx - (mx - current.x) * (k / current.k), y: my - (my - current.y) * (k / current.k) }
        viewRef.current = next
        setView(next)
      } else {
        const next = { ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }
        viewRef.current = next
        setView(next)
      }
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [ready])

  /* --------------------------------------------------------- canvas edits */

  const drill = useCallback((id) => {
    setFocusId(id)
    setInspectorOpen(false)
    setSelection([])
    setSelectedEdge(null)
    const next = { x: 60, y: 60, k: 1 }
    viewRef.current = next
    setView(next)
  }, [])

  const addNode = useCallback(
    (type, at) => {
      const current = docRef.current
      if (!current) return
      const center = at || viewportCenter()
      const node = {
        id: uid('n_'),
        type,
        parentId: focusRef.current,
        pos: { x: Math.round(center.x - NODE_W / 2), y: Math.round(center.y - NODE_H / 2) },
        data: defaultData(type),
      }
      let edges = current.edges
      const selected = selectionRef.current
      if (selected.length === 1) {
        const source = current.nodes.find((item) => item.id === selected[0])
        if (source) {
          const label = source.type === 'judge' ? (current.edges.some((edge) => edge.source === source.id && edge.label === '是') ? '否' : '是') : ''
          edges = [...edges, { id: uid('e_'), source: source.id, target: node.id, label }]
        }
      }
      applyDoc({ ...current, nodes: [...current.nodes, node], edges })
      setSelection([node.id])
      setSelectedEdge(null)
    },
    [applyDoc, viewportCenter],
  )

  const copySelection = useCallback((idsArg) => {
    const current = docRef.current
    if (!current) return false
    const ids = new Set(Array.isArray(idsArg) && idsArg.length > 0 ? idsArg : selectionRef.current)
    if (ids.size === 0) return false
    let changed = true
    while (changed) {
      changed = false
      for (const node of current.nodes) {
        if (node.parentId && ids.has(node.parentId) && !ids.has(node.id)) {
          ids.add(node.id)
          changed = true
        }
      }
    }
    const nodes = current.nodes
      .filter((node) => ids.has(node.id))
      .map((node) => ({ ...node, pos: { ...posOf(node) }, data: { ...node.data } }))
    const edges = current.edges
      .filter((edge) => ids.has(edge.source) && ids.has(edge.target))
      .map((edge) => ({ ...edge }))
    nodeClipboardRef.current = { nodes, edges }
    notify(`已复制 ${nodes.length} 个节点`)
    return true
  }, [notify])

  const pasteNodes = useCallback(
    (at) => {
      const current = docRef.current
      const clip = nodeClipboardRef.current
      if (!current || !clip || clip.nodes.length === 0) return false
      const idMap = new Map()
      for (const node of clip.nodes) idMap.set(node.id, uid('n_'))
      const minX = Math.min(...clip.nodes.map((node) => posOf(node).x))
      const minY = Math.min(...clip.nodes.map((node) => posOf(node).y))
      const origin = at ? { x: at.x, y: at.y } : { x: minX + 30, y: minY + 30 }
      const dx = origin.x - minX
      const dy = origin.y - minY
      const nodes = clip.nodes.map((node) => ({
        ...node,
        id: idMap.get(node.id),
        parentId: node.parentId && idMap.has(node.parentId) ? idMap.get(node.parentId) : focusRef.current,
        pos: { x: Math.round(posOf(node).x + dx), y: Math.round(posOf(node).y + dy) },
        data: { ...node.data },
      }))
      const edges = clip.edges
        .map((edge) => ({ ...edge, id: uid('e_'), source: idMap.get(edge.source), target: idMap.get(edge.target) }))
        .filter((edge) => edge.source && edge.target)
      applyDoc({ ...current, nodes: [...current.nodes, ...nodes], edges: [...current.edges, ...edges] })
      setSelection([...idMap.values()])
      setSelectedEdge(null)
      notify(`已粘贴 ${nodes.length} 个节点`)
      return true
    },
    [applyDoc, notify],
  )

  const addEdge = useCallback(
    (source, target) => {
      const current = docRef.current
      if (!current || source === target) return
      if (current.edges.some((edge) => edge.source === source && edge.target === target)) return
      const sourceNode = current.nodes.find((node) => node.id === source)
      const label = sourceNode && sourceNode.type === 'judge' ? (current.edges.some((edge) => edge.source === source && edge.label === '是') ? '否' : '是') : ''
      applyDoc({ ...current, edges: [...current.edges, { id: uid('e_'), source, target, label }] })
    },
    [applyDoc],
  )

  const deleteSelection = useCallback(
    (idsArg) => {
      const current = docRef.current
      if (!current) return
      if (selectedEdge && (!Array.isArray(idsArg) || idsArg.length === 0)) {
        applyDoc({ ...current, edges: current.edges.filter((edge) => edge.id !== selectedEdge) })
        setSelectedEdge(null)
        return
      }
      const ids = Array.isArray(idsArg) && idsArg.length > 0 ? idsArg : selection
      if (ids.length === 0) return
      const doomed = new Set(ids)
    let changed = true
    while (changed) {
      changed = false
      for (const node of current.nodes) {
        if (node.parentId && doomed.has(node.parentId) && !doomed.has(node.id)) {
          doomed.add(node.id)
          changed = true
        }
      }
    }
      applyDoc({
        ...current,
        nodes: current.nodes.filter((node) => !doomed.has(node.id)),
        edges: current.edges.filter((edge) => !doomed.has(edge.source) && !doomed.has(edge.target)),
      })
      setSelection([])
    },
    [applyDoc, selection, selectedEdge],
  )

  const patchNode = useCallback(
    (id, patch) => {
      mutate((current) => ({
        ...current,
        nodes: current.nodes.map((node) => (node.id === id ? { ...node, data: { ...node.data, ...patch } } : node)),
      }), { history: false })
    },
    [mutate],
  )

  const pushHistoryOnce = useCallback(() => {
    const current = docRef.current
    if (!current) return
    pastRef.current.push(current)
    if (pastRef.current.length > 80) pastRef.current.shift()
    futureRef.current = []
  }, [])

  const applyLayout = useCallback(
    (direction) => {
      const current = docRef.current
      if (!current) return
      pushHistoryOnce()
      applyDoc(layoutState(current, direction), { history: false })
      setLayoutMenu(false)
      setToolsMenu(false)
      setTimeout(() => fitView({ minScale: 0.5 }), 40)
      notify(direction === 'horizontal' ? '已切换为横向布局' : '已切换为纵向布局（默认）')
    },
    [applyDoc, fitView, notify, pushHistoryOnce],
  )

  const moveNodes = useCallback((ids, deltaX, deltaY, origins) => {
    const current = docRef.current
    if (!current) return
    const set = new Set(ids)
    const next = {
      ...current,
      nodes: current.nodes.map((node) => {
        if (!set.has(node.id)) return node
        const origin = origins[node.id] || posOf(node)
        return { ...node, pos: { x: Math.round(origin.x + deltaX), y: Math.round(origin.y + deltaY) } }
      }),
    }
    docRef.current = next
    setDoc(next)
  }, [])

  const nudgeSelection = useCallback(
    (deltaX, deltaY) => {
      const current = docRef.current
      const ids = selectionRef.current
      if (!current || ids.length === 0) return
      pushHistoryOnce()
      const set = new Set(ids)
      const next = {
        ...current,
        nodes: current.nodes.map((node) => {
          if (!set.has(node.id)) return node
          const position = posOf(node)
          return { ...node, pos: { x: Math.round(position.x + deltaX), y: Math.round(position.y + deltaY) } }
        }),
      }
      docRef.current = next
      setDoc(next)
    },
    [pushHistoryOnce],
  )

  const beginNodeDrag = useCallback(
    (event, node) => {
      if (event.button !== 0) return
      event.stopPropagation()
      const current = docRef.current
      if (!current) return
      let ids = selectionRef.current
      if (!ids.includes(node.id)) {
        ids = event.shiftKey ? [...ids, node.id] : [node.id]
        setSelection(ids)
        selectionRef.current = ids
      }
      setSelectedEdge(null)
      setInspectorOpen(false)
      const start = toWorld(event.clientX, event.clientY)
      const origins = {}
      for (const item of current.nodes) if (ids.includes(item.id)) origins[item.id] = { ...posOf(item) }
      let moved = false
      let pending = null
      let frame = 0
      let last = { clientX: event.clientX, clientY: event.clientY }
      const raf = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame.bind(window) : (callback) => setTimeout(callback, 16)
      const cancelRaf = typeof window.cancelAnimationFrame === 'function' ? window.cancelAnimationFrame.bind(window) : clearTimeout
      const flush = () => {
        if (!pending) return
        const next = pending
        pending = null
        moveNodes(ids, next.dx, next.dy, origins)
      }
      const track = (clientX, clientY) => {
        last = { clientX, clientY }
        edgePointerRef.current = last
        const point = toWorld(clientX, clientY)
        const dx = point.x - start.x
        const dy = point.y - start.y
        if (!moved && Math.abs(dx) + Math.abs(dy) < 2) return
        moved = true
        pending = { dx, dy }
        if (!frame) {
          frame = raf(() => {
            frame = 0
            flush()
          })
        }
      }
      pushHistoryOnce()
      interactionRef.current = { type: 'node', tick: () => track(last.clientX, last.clientY) }
      const onMove = (moveEvent) => track(moveEvent.clientX, moveEvent.clientY)
      const onUp = () => {
        interactionRef.current = null
        stopEdgeScroll()
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
        if (frame) cancelRaf(frame)
        frame = 0
        flush()
        if (!moved) {
          // no-op drag: remove the speculative history entry
          const previous = pastRef.current.pop()
          if (previous) futureRef.current = []
        }
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [moveNodes, pushHistoryOnce, stopEdgeScroll, toWorld],
  )

  const beginConnect = useCallback(
    (event, node) => {
      if (event.button !== 0) return
      event.stopPropagation()
      const position = posOf(node)
      const start = { x: position.x + NODE_W, y: position.y + NODE_H / 2 }
      setPendingEdge({ from: node.id, start, cursor: start })
      setConnectTarget(null)
      interactionRef.current = { type: 'connect' }
      const onMove = (moveEvent) => {
        const point = toWorld(moveEvent.clientX, moveEvent.clientY)
        const element = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)
        const host = element && element.closest ? element.closest('[data-node-id]') : null
        const target = host ? host.getAttribute('data-node-id') : ''
        setConnectTarget(target && target !== node.id ? target : null)
        setPendingEdge((previous) => (previous ? { ...previous, cursor: point } : previous))
      }
      const onUp = (upEvent) => {
        const element = document.elementFromPoint(upEvent.clientX, upEvent.clientY)
        const host = element && element.closest ? element.closest('[data-node-id]') : null
        if (host) {
          const target = host.getAttribute('data-node-id')
          if (target && target !== node.id) addEdge(node.id, target)
        }
        interactionRef.current = null
        setConnectTarget(null)
        setPendingEdge(null)
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [addEdge, toWorld],
  )

  const resetEdgeBend = useCallback(
    (edgeId) => {
      pushHistoryOnce()
      mutate(
        (state) => ({
          ...state,
          edges: state.edges.map((edge) => (edge.id === edgeId ? { ...edge, bend: { x: 0, y: 0 } } : edge)),
        }),
        { history: false },
      )
    },
    [mutate, pushHistoryOnce],
  )

  const beginEdgeDrag = useCallback(
    (event, edge) => {
      if (event.button !== 0) return
      event.stopPropagation()
      event.preventDefault()
      setSelectedEdge(edge.id)
      setSelection([])
      selectionRef.current = []
      setInspectorOpen(false)
      const current = docRef.current
      if (!current) return
      const start = toWorld(event.clientX, event.clientY)
      const base = {
        x: Number(edge.bend && edge.bend.x) || 0,
        y: Number(edge.bend && edge.bend.y) || 0,
      }
      let moved = false
      let pendingBend = null
      let frame = 0
      const flush = () => {
        frame = 0
        if (!pendingBend) return
        const bend = pendingBend
        pendingBend = null
        const live = docRef.current
        if (!live) return
        applyDoc(
          { ...live, edges: live.edges.map((item) => (item.id === edge.id ? { ...item, bend } : item)) },
          { history: false },
        )
      }
      pushHistoryOnce()
      const onMove = (moveEvent) => {
        const point = toWorld(moveEvent.clientX, moveEvent.clientY)
        const dx = point.x - start.x
        const dy = point.y - start.y
        if (!moved && Math.abs(dx) + Math.abs(dy) < 2) return
        moved = true
        // Both cubic control points move by the bend; the t=0.5 handle
        // moves by 0.75 of it, so divide to keep the handle under the pointer.
        pendingBend = {
          x: Math.round((base.x + dx / 0.75) * 10) / 10,
          y: Math.round((base.y + dy / 0.75) * 10) / 10,
        }
        if (!frame) frame = requestFrame(flush)
      }
      const onUp = () => {
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
        if (frame) cancelFrame(frame)
        frame = 0
        flush()
        if (!moved) {
          const previous = pastRef.current.pop()
          if (previous) futureRef.current = []
        }
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [applyDoc, pushHistoryOnce, toWorld],
  )

  const finishConnect = useCallback(
    (event, targetId) => {
      if (!pendingEdge) return
      event.stopPropagation()
      if (pendingEdge.from !== targetId) addEdge(pendingEdge.from, targetId)
      setPendingEdge(null)
      setConnectTarget(null)
    },
    [addEdge, pendingEdge],
  )

  const onStageDoubleClick = useCallback(
    (event) => {
      if (
        event.target.closest &&
        event.target.closest(
          '.aimrule-source-modal, .aimrule-canvas-bar, .aimrule-canvas-crumbs, .aimrule-dock, .aimrule-inspector, .aimrule-zoom, .aimrule-canvas-menu, .aimrule-flow-mask, .aimrule-modal, .aimrule-hero, .aimrule-toast, .aimrule-notes, [data-node-id], [data-edge-id]',
        )
      ) {
        return
      }
      const stage = stageRef.current
      if (!stage) return
      const rect = stage.getBoundingClientRect()
      setCanvasMenu({
        x: Math.max(8, Math.min(event.clientX - rect.left, rect.width - 222)),
        y: Math.max(8, Math.min(event.clientY - rect.top, rect.height - 376)),
        world: toWorld(event.clientX, event.clientY),
      })
      setNodeMenu(null)
    },
    [toWorld],
  )

  const onStageMouseDown = useCallback(
    (event) => {
      if (event.button === 2) return
      if (event.target.closest && (event.target.closest('[data-node-id]') || event.target.closest('[data-edge-id]'))) return
      if (
        event.target.closest &&
        event.target.closest(
          '.aimrule-source-modal, .aimrule-canvas-bar, .aimrule-canvas-crumbs, .aimrule-dock, .aimrule-inspector, .aimrule-zoom, .aimrule-canvas-menu, .aimrule-flow-mask, .aimrule-modal, .aimrule-hero, .aimrule-toast, .aimrule-notes',
        )
      ) {
        return
      }
      const panRequested =
        event.button === 1 ||
        event.altKey ||
        spaceRef.current ||
        (event.button === 0 && canvasTool === 'hand' && !event.shiftKey)
      if (panRequested) {
        event.preventDefault()
        const origin = { ...viewRef.current }
        const startX = event.clientX
        const startY = event.clientY
        const clearOnClick = event.button === 0 && !event.altKey && !spaceRef.current
        let moved = false
        stopEdgeScroll()
        interactionRef.current = { type: 'pan' }
        setPanning(true)
        let pendingView = null
        let frame = 0
        const flush = () => {
          frame = 0
          if (!pendingView) return
          const next = pendingView
          pendingView = null
          viewRef.current = next
          setView(next)
        }
        const onMove = (moveEvent) => {
          if (Math.abs(moveEvent.clientX - startX) + Math.abs(moveEvent.clientY - startY) > 2) moved = true
          pendingView = { ...origin, x: origin.x + (moveEvent.clientX - startX), y: origin.y + (moveEvent.clientY - startY) }
          if (!frame) frame = requestFrame(flush)
        }
        const onUp = () => {
          interactionRef.current = null
          setPanning(false)
          if (frame) cancelFrame(frame)
          frame = 0
          flush()
          if (clearOnClick && !moved) {
            setSelection([])
            selectionRef.current = []
            setSelectedEdge(null)
          }
          window.removeEventListener('mousemove', onMove)
          window.removeEventListener('mouseup', onUp)
        }
        window.addEventListener('mousemove', onMove)
        window.addEventListener('mouseup', onUp)
        return
      }
      if (event.button !== 0) return
      const stage = stageRef.current
      if (!stage) return
      const rect = stage.getBoundingClientRect()
      const startScreen = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      const startWorld = toWorld(event.clientX, event.clientY)
      const startView = { x: viewRef.current.x, y: viewRef.current.y }
      const additive = event.shiftKey
      if (!additive) {
        setSelection([])
        selectionRef.current = []
      }
      setSelectedEdge(null)
      setInspectorOpen(false)
      const baseSelection = additive ? selectionRef.current : []
      let last = { clientX: event.clientX, clientY: event.clientY }
      const compute = (clientX, clientY) => {
        last = { clientX, clientY }
        edgePointerRef.current = last
        const zone = canvasScrollRef.current ? edgeZoneAt(rect, clientX, clientY) : ''
        if (zone) {
          if (zone !== edgeZoneRef.current) {
            edgeZoneRef.current = zone
            edgeSinceRef.current = nowMs()
          }
          if (!edgeRafRef.current) edgeRafRef.current = requestFrame(edgeScrollTick)
        } else {
          stopEdgeScroll()
        }
        const viewNow = viewRef.current
        // The anchor follows the view so the marquee keeps covering the same
        // world area while edge scrolling pans the canvas.
        const anchorX = startScreen.x + (viewNow.x - startView.x)
        const anchorY = startScreen.y + (viewNow.y - startView.y)
        const currentX = clientX - rect.left
        const currentY = clientY - rect.top
        const box = {
          x: Math.min(currentX, anchorX),
          y: Math.min(currentY, anchorY),
          w: Math.abs(currentX - anchorX),
          h: Math.abs(currentY - anchorY),
        }
        setMarquee(box)
        if (box.w < 3 && box.h < 3) return
        const current = docRef.current
        if (!current) return
        const world = { x: (currentX - viewNow.x) / viewNow.k, y: (currentY - viewNow.y) / viewNow.k }
        const a = { x: Math.min(startWorld.x, world.x), y: Math.min(startWorld.y, world.y) }
        const b = { x: Math.max(startWorld.x, world.x), y: Math.max(startWorld.y, world.y) }
        const hits = scopeNodes(current, focusRef.current)
          .filter((node) => {
            const position = posOf(node)
            return position.x < b.x && position.x + NODE_W > a.x && position.y < b.y && position.y + NODE_H > a.y
          })
          .map((node) => node.id)
        const merged = additive ? Array.from(new Set([...baseSelection, ...hits])) : hits
        selectionRef.current = merged
        setSelection(merged)
      }
      let pendingPoint = null
      let frame = 0
      const flush = () => {
        frame = 0
        if (!pendingPoint) return
        const point = pendingPoint
        pendingPoint = null
        compute(point.x, point.y)
      }
      const schedule = (clientX, clientY) => {
        last = { clientX, clientY }
        edgePointerRef.current = last
        pendingPoint = { x: clientX, y: clientY }
        if (!frame) frame = requestFrame(flush)
      }
      interactionRef.current = {
        type: 'marquee',
        tick: () => {
          if (pendingPoint) {
            const point = pendingPoint
            pendingPoint = null
            compute(point.x, point.y)
          } else {
            compute(last.clientX, last.clientY)
          }
        },
      }
      const onMove = (moveEvent) => schedule(moveEvent.clientX, moveEvent.clientY)
      const onUp = () => {
        interactionRef.current = null
        if (frame) cancelFrame(frame)
        frame = 0
        flush()
        setMarquee(null)
        stopEdgeScroll()
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [canvasTool, edgeScrollTick, stopEdgeScroll, toWorld],
  )

  const onStageContextMenu = useCallback(
    (event) => {
      if (
        event.target.closest &&
        event.target.closest(
          '.aimrule-source-modal, .aimrule-canvas-bar, .aimrule-canvas-crumbs, .aimrule-dock, .aimrule-inspector, .aimrule-zoom, .aimrule-canvas-menu, .aimrule-flow-mask, .aimrule-modal, .aimrule-hero, .aimrule-toast, .aimrule-notes',
        )
      ) {
        return
      }
      const stage = stageRef.current
      if (!stage) return
      const rect = stage.getBoundingClientRect()
      const nodeHost = event.target.closest ? event.target.closest('[data-node-id]') : null
      if (nodeHost) {
        event.preventDefault()
        const id = nodeHost.getAttribute('data-node-id')
        const inSelection = selectionRef.current.includes(id)
        const ids = inSelection ? [...selectionRef.current] : [id]
        if (!inSelection) {
          setSelection([id])
          selectionRef.current = [id]
          setSelectedEdge(null)
          setInspectorOpen(false)
        }
        setNodeMenu({
          x: Math.max(8, Math.min(event.clientX - rect.left, rect.width - 222)),
          y: Math.max(8, Math.min(event.clientY - rect.top, rect.height - 230)),
          ids,
        })
        setCanvasMenu(null)
        return
      }
      event.preventDefault()
      const edgeHost = event.target.closest ? event.target.closest('[data-edge-id]') : null
      if (edgeHost) {
        const id = edgeHost.getAttribute('data-edge-id')
        setSelectedEdge(id)
        setSelection([])
        selectionRef.current = []
        setInspectorOpen(false)
        setEdgeMenu({
          x: Math.max(8, Math.min(event.clientX - rect.left, rect.width - 222)),
          y: Math.max(8, Math.min(event.clientY - rect.top, rect.height - 168)),
          id,
        })
        setNodeMenu(null)
        setCanvasMenu(null)
        return
      }
      setCanvasMenu({
        x: Math.max(8, Math.min(event.clientX - rect.left, rect.width - 222)),
        y: Math.max(8, Math.min(event.clientY - rect.top, rect.height - 376)),
        world: toWorld(event.clientX, event.clientY),
      })
      setNodeMenu(null)
    },
    [selectedEdge, toWorld],
  )

  const encapsulate = useCallback(
    (idsArg) => {
      const current = docRef.current
      const ids = Array.isArray(idsArg) && idsArg.length > 0 ? idsArg : selection
      if (!current || ids.length === 0) return
      const chosen = new Set(ids)
    const picked = current.nodes.filter((node) => chosen.has(node.id))
    if (picked.length === 0) return
    const moduleId = uid('m_')
    const centerX = picked.reduce((sum, node) => sum + posOf(node).x + NODE_W / 2, 0) / picked.length
    const centerY = picked.reduce((sum, node) => sum + posOf(node).y + NODE_H / 2, 0) / picked.length
    const moduleNode = {
      id: moduleId,
      type: 'module',
      parentId: focusRef.current,
      pos: { x: Math.round(centerX - NODE_W / 2), y: Math.round(centerY - NODE_H / 2) },
      data: { ...defaultData('module'), label: `模块 ${current.nodes.filter((node) => node.type === 'module').length + 1}` },
    }
    const nodes = current.nodes.map((node) => (chosen.has(node.id) ? { ...node, parentId: moduleId } : node))
    nodes.push(moduleNode)
    const edges = current.edges.map((edge) => {
      const fromInside = chosen.has(edge.source)
      const toInside = chosen.has(edge.target)
      if (fromInside && toInside) return edge
      if (fromInside) return { ...edge, source: moduleId }
      if (toInside) return { ...edge, target: moduleId }
      return edge
    })
      applyDoc({ ...current, nodes, edges })
      setSelection([moduleId])
    },
    [applyDoc, selection],
  )

  const ungroup = useCallback(
    (moduleId) => {
      const current = docRef.current
      if (!current) return
      const moduleNode = current.nodes.find((node) => node.id === moduleId)
      if (!moduleNode) return
      const parent = moduleNode.parentId || null
      const nodes = current.nodes
        .filter((node) => node.id !== moduleId)
        .map((node) => (node.parentId === moduleId ? { ...node, parentId: parent } : node))
      const edges = current.edges.filter((edge) => edge.source !== moduleId && edge.target !== moduleId)
      applyDoc({ ...current, nodes, edges })
      setSelection([])
      if (focusRef.current === moduleId) drill(parent)
    },
    [applyDoc, drill],
  )

  /* -------------------------------------------------------- main conversation */

  const loadWorkspaceRefs = useCallback(async () => {
    if (workspaceLoading) return
    setWorkspaceLoading(true)
    setError('')
    try {
      const data = await request(`/aimrule/api/workspace/tree${workspaceQuery}`, { method: 'GET' })
      const entries = Array.isArray(data.entries) ? data.entries : []
      setWorkspaceEntries(entries)
      setWorkspaceTruncated(Boolean(data.truncated))
      const expanded = {}
      for (const path of workspaceTreeDirectoryPaths(buildWorkspaceTree(entries))) expanded[path] = true
      setWorkspaceExpanded(expanded)
    } catch (caught) {
      setError(caught.message || '读取工作区文件失败')
    } finally {
      setWorkspaceLoading(false)
    }
  }, [workspaceLoading, workspaceQuery])

  const openSourcePicker = useCallback(
    (nodeId, navigate) => {
      setSourceTargetId(nodeId || '')
      setSourcePickerNavigate(Boolean(navigate))
      setSourcePicker(true)
      setWorkspaceFilter('')
      if (workspaceEntries.length === 0) loadWorkspaceRefs()
    },
    [loadWorkspaceRefs, workspaceEntries.length],
  )

  const openSourceLocation = useCallback(
    (location) => {
      const target = location && location.file ? location : null
      if (!target) {
        notify('这个节点还没有记录代码或文档位置', 'error')
        return
      }
      if (typeof props.openSource !== 'function') {
        notify('当前环境不支持打开工作区文件', 'error')
        return
      }
      try {
        const pending = props.openSource(target)
        if (pending && typeof pending.catch === 'function') {
          pending.catch((caught) => notify(caught.message || '打开文件失败', 'error'))
        }
      } catch (caught) {
        notify(caught.message || '打开文件失败', 'error')
      }
    },
    [notify, props],
  )

  const insertCanvasContext = useCallback(async () => {
    const current = docRef.current
    if (!current) return
    const text = canvasContextText(current, { flowId, project, selection: selectionRef.current })
    if (!text) return
    if (typeof props.insertToConversation === 'function') {
      try {
        const mode = props.insertToConversation(text)
        notify(mode === 'appended' ? '已追加画布上下文到主对话输入框' : '已插入画布上下文到主对话输入框')
        setMoreMenu(false)
        return
      } catch (caught) {
        notify(caught.message || '插入主对话失败，已复制到剪贴板', 'error')
      }
    }
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') throw new Error('剪贴板不可用')
      await navigator.clipboard.writeText(text)
      notify('主对话输入框不可用，已复制画布上下文')
    } catch (caught) {
      notify(caught.message || '复制画布上下文失败', 'error')
    }
    setMoreMenu(false)
  }, [flowId, notify, project, props])

  const insertNodeContext = useCallback(
    async (ids) => {
      const current = docRef.current
      if (!current) return
      const text = nodeContextBlock(current, Array.isArray(ids) ? ids : [], { flowId, project })
      if (!text) return
      if (typeof props.insertToConversation === 'function') {
        try {
          const mode = props.insertToConversation(text)
          notify(mode === 'appended' ? '已追加节点上下文到主对话输入框' : '已插入节点上下文到主对话输入框')
          setNodeMenu(null)
          setCanvasMenu(null)
          return
        } catch (caught) {
          notify(caught.message || '插入主对话失败，已复制到剪贴板', 'error')
        }
      }
      try {
        if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') throw new Error('剪贴板不可用')
        await navigator.clipboard.writeText(text)
        notify('主对话输入框不可用，已复制节点上下文')
      } catch (caught) {
        notify(caught.message || '复制节点上下文失败', 'error')
      }
      setNodeMenu(null)
      setCanvasMenu(null)
    },
    [flowId, notify, project, props],
  )

  useEffect(() => {
    setInspectorOpen(false)
    setSourcePicker(false)
    setSourcePickerNavigate(false)
    setSourceTargetId('')
    setWorkspaceEntries([])
    setNotes([])
    setError('')
  }, [flowId])

  useEffect(() => {
    const next = props && typeof props.sessionId === 'string' ? props.sessionId : ''
    if (!next || next === sessionId) return
    setSessionId(next)
    setInspectorOpen(false)
    setSourcePicker(false)
    setSourcePickerNavigate(false)
    setSourceTargetId('')
    setWorkspaceEntries([])
    setNotes([])
    setError('')
  }, [props.sessionId, sessionId])

  const createFlow = useCallback(async () => {
    if (busy) return
    setBusy('flow')
    setError('')
    try {
      const data = await request('/aimrule/api/flows', {
        method: 'POST',
        body: JSON.stringify({ project, name: '未命名流程图' }),
      })
      if (Array.isArray(data.flows)) setFlows(data.flows)
      setFlowId(data.flow || '')
      notify('已新建空白流程图')
    } catch (caught) {
      setError(caught.message || '新建流程图失败')
    } finally {
      setBusy('')
    }
  }, [busy, notify, project])

  const deleteFlow = useCallback(async () => {
    if (busy) return
    if (flows.length <= 1) {
      notify('至少保留一个流程图', 'error')
      return
    }
    const name = (docRef.current && docRef.current.project.name) || '当前流程图'
    if (!window.confirm(`删除流程图「${name}」？此操作不可撤销。`)) return
    setBusy('flow')
    setError('')
    try {
      const data = await request('/aimrule/api/flows/delete', {
        method: 'POST',
        body: JSON.stringify({ project, flow: flowId }),
      })
      const list = Array.isArray(data.flows) ? data.flows : []
      setFlows(list)
      setFlowId(list.length > 0 ? list[0].id : '')
      notify('已删除流程图')
    } catch (caught) {
      setError(caught.message || '删除流程图失败')
    } finally {
      setBusy('')
    }
  }, [busy, flowId, flows.length, notify, project])

  const openHistory = useCallback(() => {
    setFlowMenu(false)
    setHistoryEditId('')
    setHistoryEditName('')
    setModal('history')
    request(`/aimrule/api/flows${workspaceQuery}`, { method: 'GET' })
      .then((data) => {
        if (Array.isArray(data.flows)) setFlows(data.flows)
      })
      .catch(() => {})
  }, [workspaceQuery])

  const beginHistoryRename = useCallback((item) => {
    setHistoryEditId(item.id)
    setHistoryEditName(item.name || '')
  }, [])

  const renameFlowById = useCallback(
    async (id, rawName) => {
      const name = String(rawName || '').trim()
      if (!name) {
        notify('画布名称不能为空', 'error')
        return
      }
      if (historyBusy) return
      setHistoryBusy(true)
      try {
        if (id === flowId) {
          mutate((state) => ({ ...state, project: { ...state.project, name } }), { history: false })
          setFlows((current) => current.map((item) => (item.id === id ? { ...item, name } : item)))
        } else {
          const query = `?project=${encodeURIComponent(project || '')}&flow=${encodeURIComponent(id)}`
          const data = await request(`/aimrule/api/state${query}`, { method: 'GET' })
          const state = data.state
          const saved = await request(`/aimrule/api/state${query}`, {
            method: 'PUT',
            body: JSON.stringify({ state: { ...state, project: { ...state.project, name } } }),
          })
          if (Array.isArray(saved.flows)) setFlows(saved.flows)
        }
        setHistoryEditId('')
        setHistoryEditName('')
        notify('已重命名画布')
      } catch (caught) {
        notify(caught.message || '重命名失败', 'error')
      } finally {
        setHistoryBusy(false)
      }
    },
    [flowId, historyBusy, mutate, notify, project],
  )

  const deleteFlowById = useCallback(
    async (id) => {
      if (historyBusy) return
      if (flows.length <= 1) {
        notify('至少保留一个画布', 'error')
        return
      }
      const item = flows.find((row) => row.id === id)
      if (!window.confirm(`删除画布「${(item && item.name) || id}」？此操作不可撤销。`)) return
      setHistoryBusy(true)
      try {
        const data = await request('/aimrule/api/flows/delete', {
          method: 'POST',
          body: JSON.stringify({ project, flow: id }),
        })
        const list = Array.isArray(data.flows) ? data.flows : []
        setFlows(list)
        if (id === flowId) setFlowId(list.length > 0 ? list[0].id : '')
        if (historyEditId === id) {
          setHistoryEditId('')
          setHistoryEditName('')
        }
        notify('已删除画布')
      } catch (caught) {
        notify(caught.message || '删除画布失败', 'error')
      } finally {
        setHistoryBusy(false)
      }
    },
    [flowId, flows, historyBusy, historyEditId, notify, project],
  )

  const loadModules = useCallback(async (open) => {
    if (open) setModal('modules')
    setModulesLoading(true)
    setError('')
    try {
      const data = await request(`/aimrule/api/modules${workspaceQuery}`, { method: 'GET' })
      setModules(Array.isArray(data.modules) ? data.modules : [])
    } catch (caught) {
      setError(caught.message || '模块库加载失败')
    } finally {
      setModulesLoading(false)
    }
  }, [workspaceQuery])

  const openModules = useCallback(() => {
    loadModules(true)
  }, [loadModules])

  useEffect(() => {
    if (!modulePanel) return undefined
    const onDown = (event) => {
      if (moduleWrapRef.current && moduleWrapRef.current.contains(event.target)) return
      setModulePanel(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [modulePanel])

  const detectModules = useCallback(async () => {
    if (detectBusy) return
    setDetectBusy(true)
    setError('')
    try {
      const data = await request('/aimrule/api/modules/detect', {
        method: 'POST',
        body: JSON.stringify({ project }),
      })
      const list = Array.isArray(data.candidates) ? data.candidates : []
      setCandidates(list)
      notify(list.length > 0 ? `检测到 ${list.length} 个可复用候选` : '没有检测到跨流程图重复的子图')
    } catch (caught) {
      setError(caught.message || '复用检测失败')
    } finally {
      setDetectBusy(false)
    }
  }, [detectBusy, notify, project])

  const reloadCurrentFlow = useCallback(async () => {
    if (!flowId) return
    setError('')
    try {
      const data = await request(`/aimrule/api/state${flowQuery}`, { method: 'GET' })
      const next = prepareDocument(data.state)
      loadedForRef.current = flowKey
      savedDocRef.current = next
      docRef.current = next
      setDoc(next)
      setSelection([])
      setSelectedEdge(null)
      setSyncState('synced')
    } catch (caught) {
      setError(caught.message || '重新加载流程图失败')
    }
  }, [flowId, flowKey, flowQuery])

  const extractCandidate = useCallback(async (candidate, occurrence) => {
    if (extractBusy) return
    const key = `${occurrence.flowId}:${candidate.name}`
    setExtractBusy(key)
    setError('')
    try {
      await request('/aimrule/api/modules/extract', {
        method: 'POST',
        body: JSON.stringify({
          project,
          flowId: occurrence.flowId,
          nodeIds: occurrence.nodeIds,
          name: candidate.name,
          reason: candidate.reason,
        }),
      })
      notify(`已在「${occurrence.flowName}」把「${candidate.name}」抽为模块`)
      setCandidates((list) =>
        list
          .map((item) =>
            item !== candidate
              ? item
              : {
                  ...item,
                  occurrences: item.occurrences.filter(
                    (entry) => !(entry.flowId === occurrence.flowId && entry.nodeIds.join(',') === occurrence.nodeIds.join(',')),
                  ),
                },
          )
          .filter((item) => item.occurrences.length >= 2),
      )
      await loadModules(false)
      request(`/aimrule/api/flows${workspaceQuery}`, { method: 'GET' })
        .then((data) => {
          if (Array.isArray(data.flows)) setFlows(data.flows)
        })
        .catch(() => {})
      if (occurrence.flowId === flowId) await reloadCurrentFlow()
    } catch (caught) {
      setError(caught.message || '抽取模块失败')
    } finally {
      setExtractBusy('')
    }
  }, [extractBusy, flowId, loadModules, notify, project, reloadCurrentFlow])

  const rememberModule = useCallback(
    (entry) => {
      if (!entry || !entry.key) return
      setRecentKeys((previous) => {
        const next = [entry.key, ...previous.filter((key) => key !== entry.key)].slice(0, 6)
        try {
          window.localStorage.setItem(recentStorageKey, JSON.stringify(next))
        } catch {
          /* ignore */
        }
        return next
      })
    },
    [recentStorageKey],
  )

  const insertModule = useCallback((entry, at) => {
    const current = docRef.current
    if (!current || !entry || !Array.isArray(entry.nodes) || entry.nodes.length === 0) return
    const remap = new Map()
    for (const node of entry.nodes) {
      remap.set(node.id, uid(node.id === entry.moduleId ? 'm_' : 'n_'))
    }
    const moduleId = remap.get(entry.moduleId)
    if (!moduleId) return
    const scope = focusRef.current
    const center = viewportCenter()
    const stamp = `复用自 ${entry.flowName} / ${entry.name}`
    const nodes = entry.nodes.map((node) => {
      const isRoot = node.id === entry.moduleId
      return {
        ...node,
        id: remap.get(node.id),
        parentId: isRoot ? scope : (node.parentId && remap.has(node.parentId) ? remap.get(node.parentId) : moduleId),
        pos: isRoot
          ? { x: Math.round(center.x - NODE_W / 2), y: Math.round(center.y - NODE_H / 2) }
          : { ...posOf(node) },
        data: {
          ...node.data,
          notes: [node.data && node.data.notes, stamp].filter(Boolean).join('；'),
        },
      }
    })
    const edges = entry.edges
      .filter((edge) => remap.has(edge.source) && remap.has(edge.target))
      .map((edge) => ({
        id: uid('e_'),
        source: remap.get(edge.source),
        target: remap.get(edge.target),
        label: edge.label || '',
      }))
    applyDoc({ ...current, nodes: [...current.nodes, ...nodes], edges: [...current.edges, ...edges] })
    setSelection([moduleId])
    setSelectedEdge(null)
    setModal(null)
    rememberModule(entry)
    notify(`已插入模块「${entry.name}」（${entry.flowName}）`)
  }, [applyDoc, notify, rememberModule])

  const insertModuleFromPanel = useCallback(
    (entry) => {
      const center = viewportCenter()
      const step = moduleInsertOffsetRef.current % 5
      moduleInsertOffsetRef.current += 1
      insertModule(entry, { x: center.x + step * 24, y: center.y + step * 24 })
    },
    [insertModule, viewportCenter],
  )
  const onStageDragOver = useCallback(
    (event) => {
      if (!draggingModule) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    },
    [draggingModule],
  )

  const onStageDrop = useCallback(
    (event) => {
      if (!draggingModule) return
      event.preventDefault()
      const point = toWorld(event.clientX, event.clientY)
      const entry = draggingModule
      setDraggingModule(null)
      insertModule(entry, point)
    },
    [draggingModule, insertModule, toWorld],
  )


  /* ---------------------------------------------------------------- tests */

  const parseObject = (text, label) => {
    let value
    try {
      value = JSON.parse(String(text || '{}'))
    } catch (caught) {
      throw new Error(`${label} 不是合法 JSON：${caught.message}`)
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} 必须是 JSON 对象`)
    return value
  }

  const toDraft = (testCase) => ({
    id: testCase.id,
    name: testCase.name || testCase.id,
    rule: testCase.rule || '',
    inputs: JSON.stringify(testCase.inputs || {}),
    expect: JSON.stringify(testCase.expect || {}),
  })

  const openTests = useCallback(() => {
    const current = docRef.current
    if (!current) return
    setTestDrafts((current.tests || []).map(toDraft))
    setTestDefaults(JSON.stringify(current.testInputs || {}))
    setTestResults({})
    setError('')
    setModal('tests')
  }, [])

  const generateTests = useCallback(() => {
    const current = docRef.current
    if (!current) return
    const cases = generateCases(current)
    setTestDrafts(cases.map(toDraft))
    setTestResults({})
    notify(`已生成 ${cases.length} 条用例；请在默认输入里填公共入参，再补期望值`)
  }, [notify])

  const aiGenerateTests = useCallback(async () => {
    const current = docRef.current
    if (!current || busy) return
    setBusy('tests')
    setError('')
    try {
      const data = await request('/aimrule/api/tests/generate', {
        method: 'POST',
        body: JSON.stringify({ project, flow: flowId, doc: current }),
      })
      const cases = Array.isArray(data.cases) ? data.cases : []
      const generated = cases.map(toDraft)
      if (aiAppend) {
        const usedIds = new Set(testDrafts.map((draft) => draft.id))
        const usedNames = new Set(testDrafts.map((draft) => draft.name))
        const merged = [...testDrafts]
        for (const draft of generated) {
          let id = draft.id
          let suffix = 2
          while (usedIds.has(id)) {
            id = `${draft.id}_${suffix}`
            suffix += 1
          }
          usedIds.add(id)
          let name = draft.name
          let nameSuffix = 2
          while (usedNames.has(name)) {
            name = `${draft.name} ${nameSuffix}`
            nameSuffix += 1
          }
          usedNames.add(name)
          merged.push({ ...draft, id, name })
        }
        setTestDrafts(merged)
        let existingDefaults = {}
        try {
          existingDefaults = parseObject(testDefaults, '默认输入')
        } catch {
          existingDefaults = {}
        }
        setTestDefaults(JSON.stringify({ ...existingDefaults, ...(data.defaults || {}) }))
      } else {
        setTestDrafts(generated)
        setTestDefaults(JSON.stringify(data.defaults || {}))
        setTestResults({})
      }
      const note = Array.isArray(data.notes) && data.notes.length > 0 ? `；${data.notes[0]}` : ''
      notify(`AI ${aiAppend ? '追加' : '生成'} ${cases.length} 条用例${note}`)
    } catch (caught) {
      notify(caught.message || 'AI 生成测试用例失败', 'error')
    } finally {
      setBusy('')
    }
  }, [aiAppend, busy, flowId, notify, project, testDefaults, testDrafts])

  const collectTests = useCallback(() => {
    const defaults = parseObject(testDefaults, '默认输入')
    const cases = testDrafts.map((draft) => ({
      id: draft.id,
      name: draft.name || draft.id,
      rule: draft.rule || undefined,
      inputs: parseObject(draft.inputs, `用例「${draft.name}」的输入`),
      expect: parseObject(draft.expect, `用例「${draft.name}」的期望`),
    }))
    return { defaults, cases }
  }, [testDefaults, testDrafts])

  const runTests = useCallback(
    (onlyId) => {
      const current = docRef.current
      if (!current) return
      let collected
      try {
        collected = collectTests()
      } catch (caught) {
        notify(caught.message, 'error')
        return
      }
      const targets = onlyId ? collected.cases.filter((item) => item.id === onlyId) : collected.cases
      if (targets.length === 0) {
        notify('没有可运行的用例', 'error')
        return
      }
      const next = onlyId ? { ...testResults } : {}
      for (const testCase of targets) {
        next[testCase.id] = runCase(current, { ...testCase, inputs: { ...collected.defaults, ...testCase.inputs } })
      }
      setTestResults(next)
      applyDoc({ ...current, tests: collected.cases, testInputs: collected.defaults })
      const values = Object.values(next)
      const count = (status) => values.filter((item) => item.status === status).length
      notify(`运行完成：通过 ${count('pass')} · 失败 ${count('fail')} · 出错 ${count('error')} · 其他 ${count('inconclusive') + count('ok')}`)
    },
    [applyDoc, collectTests, notify, testResults],
  )

  const saveTests = useCallback(() => {
    const current = docRef.current
    if (!current) return
    try {
      const collected = collectTests()
      applyDoc({ ...current, tests: collected.cases, testInputs: collected.defaults })
      notify('用例已保存')
    } catch (caught) {
      notify(caught.message, 'error')
    }
  }, [applyDoc, collectTests, notify])

  const locateNode = useCallback((nodeId) => {
    const current = docRef.current
    if (!current || !nodeId) return
    const node = current.nodes.find((item) => item.id === nodeId)
    if (!node) return
    setModal(null)
    setFocusId(node.parentId || null)
    setSelection([node.id])
    setSelectedEdge(null)
    const stage = stageRef.current
    const rect = stage ? stage.getBoundingClientRect() : { width: 800, height: 600 }
    const position = posOf(node)
    const next = {
      k: 1,
      x: rect.width / 2 - (position.x + NODE_W / 2),
      y: rect.height / 2 - (position.y + NODE_H / 2),
    }
    viewRef.current = next
    setView(next)
  }, [])

  /* --------------------------------------------------------------- export */

  const files = useMemo(() => (doc ? buildExports(doc) : {}), [doc])
  const download = useCallback(
    (name, content) => {
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    },
    [],
  )

  /* ------------------------------------------------------------- keyboard */

  useEffect(() => {
    const onKeyDown = (event) => {
      const target = event.target
      const tag = target && target.tagName ? target.tagName.toLowerCase() : ''
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (target && target.isContentEditable)) return
      if (event.key === ' ') {
        spaceRef.current = true
        return
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        deleteSelection()
        return
      }
      if (event.key.startsWith('Arrow') && selectionRef.current.length > 0) {
        if (modal || addMenu || canvasMenu || nodeMenu || edgeMenu || flowMenu || moreMenu || sourcePicker || typePanel || modulePanel || toolsMenu || layoutMenu) return
        event.preventDefault()
        const step = event.shiftKey ? 10 : 1
        nudgeSelection(
          event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0,
          event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0,
        )
        return
      }
      if (event.key === 'Escape') {
        const hadOverlay = Boolean(
          modal ||
            selection.length > 0 ||
            selectedEdge ||
            flowMenu ||
            moreMenu ||
            addMenu ||
            canvasMenu ||
            nodeMenu ||
            edgeMenu ||
            sourcePicker ||
            typePanel ||
            layoutMenu,
        )
        setSelection([])
        setSelectedEdge(null)
        setModal(null)
        setCanvasMenu(null)
        setNodeMenu(null)
        setEdgeMenu(null)
        setSourcePicker(false)
        setTypePanel(false)
        setModulePanel(false)
        setToolsMenu(false)
        setLayoutMenu(false)
        setFlowMenu(false)
        setMoreMenu(false)
        setAddMenu(false)
        if (hadOverlay) return
        if (focusRef.current) {
          const current = docRef.current
          const pathNow = current ? pathOf(current, focusRef.current) : []
          drill(pathNow.length > 1 ? pathNow[pathNow.length - 2].id : null)
        }
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') {
        if (copySelection()) event.preventDefault()
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') {
        if (pasteNodes()) event.preventDefault()
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
      }
    }
    const onKeyUp = (event) => {
      if (event.key === ' ') spaceRef.current = false
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [addMenu, canvasMenu, copySelection, deleteSelection, drill, edgeMenu, flowMenu, layoutMenu, modal, modulePanel, moreMenu, nodeMenu, nudgeSelection, pasteNodes, redo, selectedEdge, selection.length, sourcePicker, toolsMenu, typePanel, undo])

  /* -------------------------------------------------------------- derived */

  const workspaceTree = useMemo(
    () => filterWorkspaceTree(buildWorkspaceTree(workspaceEntries), workspaceFilter),
    [workspaceEntries, workspaceFilter],
  )
  const workspaceFlat = useMemo(() => flattenWorkspaceTree(workspaceTree), [workspaceTree])
  const workspaceDirPaths = useMemo(() => workspaceTreeDirectoryPaths(workspaceTree), [workspaceTree])
  const workspaceAllOpen =
    workspaceDirPaths.length > 0 && workspaceDirPaths.every((path) => workspaceExpanded[path] !== false)
  const workspaceExpandedPaths = useMemo(() => {
    if (workspaceFilter.trim()) return workspaceDirPaths
    return workspaceDirPaths.filter((path) => workspaceExpanded[path] !== false)
  }, [workspaceDirPaths, workspaceExpanded, workspaceFilter])
  const workspaceNativeEntries = useMemo(
    () =>
      workspaceFlat.map((node) => ({
        path: node.path,
        name: node.name,
        meta: {
          kind: node.type === 'dir' ? 'directory' : 'file',
          ...(node.type === 'file' && node.size ? { size: node.size } : {}),
        },
      })),
    [workspaceFlat],
  )
  const workspaceFileCounts = useMemo(() => workspaceTreeFileCounts(workspaceTree), [workspaceTree])
  const handleWorkspaceToggle = useCallback((entry, expanded) => {
    setWorkspaceExpanded((state) => ({ ...state, [entry.path]: expanded }))
  }, [])
  const sourceTarget = useMemo(
    () => (doc && sourceTargetId ? doc.nodes.find((node) => node.id === sourceTargetId) || null : null),
    [doc, sourceTargetId],
  )
  const handleWorkspaceOpen = useCallback(
    (entry) => {
      const kind = entry ? entry.type || (entry.meta && entry.meta.kind) : ''
      if (!entry || kind !== 'file' || !sourceTargetId) return
      patchNode(sourceTargetId, { file: entry.path, line: 1, endLine: 1 })
      setSourcePicker(false)
      notify(`已把 ${entry.path} 设为节点来源`)
      if (sourcePickerNavigate) {
        openSourceLocation({ file: entry.path, line: 1 })
        setSourcePickerNavigate(false)
      }
    },
    [notify, openSourceLocation, patchNode, sourcePickerNavigate, sourceTargetId],
  )
  const ignoreWorkspaceMenu = useCallback((event) => {
    if (event && typeof event.preventDefault === 'function') event.preventDefault()
  }, [])
  const workspaceRowTriggerProps = useCallback(
    (entry, kind) =>
      kind === 'directory'
        ? { title: '展开或收起文件夹' }
        : { title: '点击选为节点来源' },
    [],
  )
  const workspaceTreeInput = useMemo(
    () => ({
      root: '',
      entries: workspaceNativeEntries,
      expanded: workspaceExpandedPaths,
      ...(workspaceFilter.trim() ? { highlight: workspaceFilter.trim() } : {}),
      onToggle: handleWorkspaceToggle,
      onOpen: handleWorkspaceOpen,
      rowTriggerProps: workspaceRowTriggerProps,
    }),
    [
      workspaceFilter,
      workspaceNativeEntries,
      workspaceExpandedPaths,
      handleWorkspaceOpen,
      handleWorkspaceToggle,
      workspaceRowTriggerProps,
    ],
  )
  const workspaceSelection = useMemo(() => {
    const current = (sourceTarget && sourceTarget.data && sourceTarget.data.file) || ''
    const refState = (path) => (current && path === current ? 'direct' : 'none')
    return { refState, counts: workspaceFileCounts }
  }, [sourceTarget, workspaceFileCounts])
  const setAllWorkspaceExpanded = (open) => {
    const next = {}
    for (const path of workspaceDirPaths) next[path] = open
    setWorkspaceExpanded(next)
  }
  const visibleModules = useMemo(() => {
    const query = moduleFilter.trim().toLowerCase()
    if (!query) return modules
    return modules.filter((entry) => {
      const nodeText = (entry.nodes || [])
        .map((node) => {
          const data = node.data || {}
          return `${data.label || ''} ${data.condition || ''} ${data.action || ''} ${data.expr || ''} ${data.notes || ''}`
        })
        .join(' ')
      return `${entry.name} ${entry.flowName} ${nodeText}`.toLowerCase().includes(query)
    })
  }, [moduleFilter, modules])
  const recentEntries = useMemo(() => {
    if (moduleFilter.trim()) return []
    const byKey = new Map(modules.map((entry) => [entry.key, entry]))
    return recentKeys.map((key) => byKey.get(key)).filter(Boolean)
  }, [moduleFilter, modules, recentKeys])
  const moduleGroups = useMemo(() => {
    const flowModules =
      recentEntries.length > 0 ? visibleModules.filter((entry) => !recentKeys.includes(entry.key)) : visibleModules
    const grouped = new Map()
    for (const entry of flowModules) {
      const key = entry.flowId || entry.flowName
      if (!grouped.has(key)) grouped.set(key, { flowId: entry.flowId, flowName: entry.flowName, entries: [] })
      grouped.get(key).entries.push(entry)
    }
    return [...grouped.values()]
      .sort((a, b) => {
        const currentA = a.flowId === flowId ? 0 : 1
        const currentB = b.flowId === flowId ? 0 : 1
        return currentA - currentB || String(a.flowName).localeCompare(String(b.flowName))
      })
      .map((group) => ({ ...group, entries: [...group.entries].sort((a, b) => String(a.name).localeCompare(String(b.name))) }))
  }, [flowId, recentEntries, recentKeys, visibleModules])
  useEffect(() => {
    if (!modulePanel) return
    if (modulePreviewKey && visibleModules.some((entry) => entry.key === modulePreviewKey)) return
    setModulePreviewKey(visibleModules[0] ? visibleModules[0].key : '')
  }, [modulePanel, modulePreviewKey, visibleModules])
  const visible = useMemo(() => (doc ? scopeNodes(doc, focusId) : []), [doc, focusId])
  const visibleIds = useMemo(() => new Set(visible.map((node) => node.id)), [visible])
  const visibleEdges = useMemo(
    () => (doc ? doc.edges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target)) : []),
    [doc, visibleIds],
  )
  const childCounts = useMemo(() => {
    const counts = new Map()
    if (doc) for (const node of doc.nodes) if (node.parentId) counts.set(node.parentId, (counts.get(node.parentId) || 0) + 1)
    return counts
  }, [doc])

  const canvasBounds = useMemo(() => {
    if (visible.length === 0) return null
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const node of visible) {
      const position = posOf(node)
      minX = Math.min(minX, position.x)
      maxX = Math.max(maxX, position.x + NODE_W)
      minY = Math.min(minY, position.y)
      maxY = Math.max(maxY, position.y + NODE_H)
    }
    if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minY) || !Number.isFinite(maxY)) return null
    const padding = 160
    return {
      minX: minX - padding,
      minY: minY - padding,
      width: maxX - minX + padding * 2,
      height: maxY - minY + padding * 2,
    }
  }, [visible])
  contentBoundsRef.current = canvasBounds

  const canvasScroll = useMemo(() => {
    if (!canvasBounds || stageSize.width <= 0 || stageSize.height <= 0) return null
    const visibleWidth = stageSize.width / view.k
    const visibleHeight = stageSize.height / view.k
    const maxX = Math.max(0, canvasBounds.width - visibleWidth)
    const maxY = Math.max(0, canvasBounds.height - visibleHeight)
    if (maxX <= 1 && maxY <= 1) return null
    const trackW = Math.max(80, stageSize.width - 24)
    const trackH = Math.max(80, stageSize.height - 68)
    const thumbW = Math.max(36, Math.min(trackW, trackW * (visibleWidth / canvasBounds.width)))
    const thumbH = Math.max(36, Math.min(trackH, trackH * (visibleHeight / canvasBounds.height)))
    const scrollX = Math.max(0, Math.min(-view.x / view.k - canvasBounds.minX, maxX))
    const scrollY = Math.max(0, Math.min(-view.y / view.k - canvasBounds.minY, maxY))
    return {
      minX: canvasBounds.minX,
      minY: canvasBounds.minY,
      maxX,
      maxY,
      hasX: maxX > 1,
      hasY: maxY > 1,
      scrollX,
      scrollY,
      trackW,
      trackH,
      thumbW,
      thumbH,
      thumbX: maxX > 0 ? (scrollX / maxX) * Math.max(0, trackW - thumbW) : 0,
      thumbY: maxY > 0 ? (scrollY / maxY) * Math.max(0, trackH - thumbH) : 0,
    }
  }, [canvasBounds, stageSize.width, stageSize.height, view.k, view.x, view.y])
  canvasScrollRef.current = canvasScroll

  /* ---------------------------------------------------------------- render */

  if (!doc) {
    return h('div', { className: `aimrule-root${mode === 'tab' ? ' aimrule-root-tab' : ''}`, 'data-mode': mode }, h('style', null, CSS), h('div', { className: 'aimrule-loading' }, '正在加载 AimRule 画布…'))
  }

  const current = doc
  const positions = new Map(visible.map((node) => [node.id, posOf(node)]))
  const nodeMap = new Map(current.nodes.map((node) => [node.id, node]))
  const selectedNodes = current.nodes.filter((node) => selection.includes(node.id))
  const single = selectedNodes.length === 1 ? selectedNodes[0] : null
  const selectedEdgeObj = selectedEdge ? current.edges.find((edge) => edge.id === selectedEdge) || null : null
  const path = focusId ? pathOf(current, focusId) : []

  const renderWorkspaceTree = () => {
    const fallback = h(WorkspaceFileTreeFallback, {
      nodes: workspaceTree,
      filter: workspaceFilter,
      expanded: workspaceExpanded,
      refState: workspaceSelection.refState,
      togglePath: handleWorkspaceOpen,
      toggleExpanded: setWorkspaceExpanded,
      openMenu: ignoreWorkspaceMenu,
    })
    const renderFactorySlot = props && props.renderFactorySlot
    if (typeof renderFactorySlot !== 'function') return fallback
    const TreeContext = getWorkspaceTreeContext()
    const native = renderFactorySlot(
      'sidebar.files.tree',
      workspaceTreeInput,
      { ...WORKSPACE_TREE_OPTIONS, fallback },
    )
    return h(TreeContext.Provider, { value: workspaceSelection }, native)
  }

  const modulePreview = visibleModules.find((entry) => entry.key === modulePreviewKey) || visibleModules[0] || null
  const previewNodes = modulePreview ? (modulePreview.nodes || []).filter((node) => node.id !== modulePreview.moduleId) : []
  const renderModulePick = (entry) => {
    const nodes = (entry.nodes || []).filter((node) => node.id !== entry.moduleId)
    const summary =
      nodes
        .slice(0, 3)
        .map((node) => (node.data && node.data.label) || node.id)
        .join(' · ') || '空模块'
    return h(
      'div',
      {
        key: entry.key,
        className: 'aimrule-module-pick',
        'data-active': modulePreviewKey === entry.key,
        role: 'button',
        tabIndex: 0,
        draggable: true,
        title: '点击插入到中央，或拖到画布落点',
        onMouseEnter: () => setModulePreviewKey(entry.key),
        onFocus: () => setModulePreviewKey(entry.key),
        onDragStart: (event) => {
          moduleDragRef.current = true
          if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'copy'
            event.dataTransfer.setData('application/x-aimrule-module', entry.key)
            event.dataTransfer.setData('text/plain', entry.name)
          }
          setDraggingModule(entry)
        },
        onDragEnd: () => {
          setTimeout(() => {
            moduleDragRef.current = false
          }, 0)
          setDraggingModule(null)
        },
        onKeyDown: (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          if (!moduleDragRef.current) insertModuleFromPanel(entry)
        },
        onClick: () => {
          if (moduleDragRef.current) return
          insertModuleFromPanel(entry)
        },
      },
      h('span', { className: 'aimrule-module-grip' }, '⋮⋮'),
      h(
        'div',
        { className: 'aimrule-module-info' },
        h('b', null, entry.name),
        h('span', null, `${entry.flowName} · ${entry.nodeCount} 节点`),
        h('span', { className: 'aimrule-module-summary' }, summary),
      ),
      h('span', { className: 'aimrule-module-add' }, '＋'),
    )
  }

  const formatHistoryTime = (value) => {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return '—'
    const now = new Date()
    const pad = (number) => String(number).padStart(2, '0')
    const sameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate()
    if (sameDay) return `${pad(date.getHours())}:${pad(date.getMinutes())}`
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
  }
  const historyFlows = [...flows].sort(
    (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime(),
  )


  const nodeRect = (id) => {
    const position = positions.get(id) || { x: 0, y: 0 }
    const node = nodeMap.get(id)
    const inset = node ? nodePortInset(node.type) : 0
    return { x: position.x, y: position.y, left: position.x + inset, right: position.x + NODE_W - inset }
  }

  const inspectorMeta = single ? TYPE_META[single.type] || TYPE_META.action : null
  const edgeSourceNode = selectedEdgeObj ? nodeMap.get(selectedEdgeObj.source) : null
  const edgeTargetNode = selectedEdgeObj ? nodeMap.get(selectedEdgeObj.target) : null
  const edgeSourceLabel = edgeSourceNode ? (edgeSourceNode.data && edgeSourceNode.data.label) || edgeSourceNode.id : ''
  const edgeTargetLabel = edgeTargetNode ? (edgeTargetNode.data && edgeTargetNode.data.label) || edgeTargetNode.id : ''

  return h(
    'div',
    { className: `aimrule-root${mode === 'tab' ? ' aimrule-root-tab' : ''}`, 'data-mode': mode },
    h('style', null, CSS),
    useSessions && !sessionId ? h(SessionWatcher, { useSessions, onResolve: setSessionId }) : null,
    h(
      'div',
      { className: 'aimrule-top' },
      h(
        'div',
        { className: 'aimrule-brand' },
        h('span', { className: 'aimrule-logo' }, h(AimRuleIcon, { size: 18 })),
        h(
          'div',
          { className: 'aimrule-title-wrap' },
          h('input', {
            className: 'aimrule-title',
            value: current.project.name,
            spellCheck: false,
            'aria-label': '流程图名称',
            style: { width: `${Math.min(280, Math.max(120, (current.project.name || '').length * 15 + 24))}px` },
            onFocus: pushHistoryOnce,
            onChange: (event) => mutate((state) => ({ ...state, project: { ...state.project, name: event.target.value } }), { history: false }),
          }),
          h(
            'button',
            {
              className: 'aimrule-title-more',
              title: '切换、新建或删除流程图',
              'aria-label': '流程图菜单',
              onClick: () => setFlowMenu((open) => !open),
              disabled: flowsLoading,
            },
            '切换',
            h('span', { className: 'aimrule-title-more-chevron' }, '▾'),
          ),
          h(
            'button',
            {
              className: 'aimrule-history-btn',
              title: '画布历史',
              'aria-label': '画布历史',
              onClick: openHistory,
              disabled: flowsLoading,
            },
            h(
              'svg',
              {
                width: 14,
                height: 14,
                viewBox: '0 0 24 24',
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.8,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
                'aria-hidden': true,
              },
              h('circle', { cx: 12, cy: 12, r: 8 }),
              h('path', { d: 'M12 7v5l3 2' }),
            ),
          ),
          flowMenu
            ? h(
                'div',
                { className: 'aimrule-flow-menu' },
                ...(flows.length > 0
                  ? flows.map((item) =>
                      h(
                        'button',
                        {
                          key: item.id,
                          className: 'aimrule-flow-option',
                          'data-active': item.id === flowId,
                          onClick: () => {
                            setFlowMenu(false)
                            setFlowId(item.id)
                          },
                        },
                        h('span', { className: 'aimrule-flow-option-name' }, item.name || '未命名流程图'),
                        h('span', { className: 'aimrule-flow-option-meta' }, `${item.nodes} 节点`),
                      ),
                    )
                  : [h('div', { key: 'none', className: 'aimrule-flow-option', style: { cursor: 'default', color: 'var(--aim-muted)' } }, '暂无流程图')]),
                h('div', { className: 'aimrule-flow-menu-sep' }),
                h(
                  'button',
                  {
                    className: 'aimrule-btn aimrule-new-flow-menu',
                    'data-kind': 'primary',
                    onClick: () => {
                      setFlowMenu(false)
                      createFlow()
                    },
                    disabled: busy === 'flow',
                  },
                  '＋ 新建流程图',
                ),
                h(
                  'button',
                  {
                    className: 'aimrule-flow-option',
                    'data-danger': true,
                    onClick: () => { setFlowMenu(false); deleteFlow() },
                    disabled: flows.length <= 1 || busy === 'flow',
                  },
                  '删除当前流程图',
                ),
              )
            : null,
          flowMenu ? h('div', { className: 'aimrule-flow-mask', onClick: () => setFlowMenu(false) }) : null,
        ),
        h(
          'span',
          { className: 'aimrule-sync', 'data-state': syncState, title: stateDir || '未连接 Host' },
          h('span', { className: 'aimrule-sync-label' }, syncState === 'synced' ? '已同步' : syncState === 'local' ? '仅本地' : '加载中…'),
        ),
      ),
      projectHooks
        ? lockProject
          ? h(
              'span',
              {
                className: 'aimrule-workspace aimrule-workspace-static',
                title: project ? `已绑定当前会话工作区：${project}` : '当前会话未绑定工作区',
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
              h('span', { className: 'aimrule-workspace-name' }, lockedProjectLabel || (project ? baseName(project) : '当前会话工作区')),
              h(
                'svg',
                { className: 'aimrule-workspace-lock', width: 11, height: 11, viewBox: '0 0 24 24', 'aria-hidden': true },
                h('rect', { x: 5, y: 10, width: 14, height: 10, rx: 2, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8 }),
                h('path', { d: 'M8 10V7a4 4 0 0 1 8 0v3', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
              ),
            )
          : h(ProjectPicker, {
              useWorkspaces: props.useWorkspaces,
              useSessions: props.useSessions,
              value: project,
              onChange: chooseProject,
            })
        : null,
      h(
        'div',
        { className: 'aimrule-actions' },
        h('div', { className: 'aimrule-top-tools' },
          h(
            'button',
            {
              className: 'aimrule-btn aimrule-tool-add',
              title: '添加节点',
              'aria-label': '添加节点',
              onClick: () => setAddMenu((open) => !open),
            },
            '＋',
          ),
          addMenu
            ? h(
                'div',
                { className: 'aimrule-add-menu' },
                h('div', { className: 'aimrule-add-menu-title' }, '添加节点'),
                ...addableTypes.map((type) =>
                  h(
                    'button',
                    {
                      key: type,
                      className: 'aimrule-add-item',
                      onClick: () => {
                        addNode(type)
                        setAddMenu(false)
                      },
                    },
                    h(NodeShapeThumb, { shape: TYPE_META[type].shape, color: TYPE_META[type].color }),
                    h(
                      'div',
                      { className: 'aimrule-add-item-text' },
                      h('b', null, TYPE_META[type].label),
                      h('span', null, TYPE_META[type].hint),
                    ),
                  ),
                ),
                h('div', { className: 'aimrule-flow-menu-sep' }),
                h(
                  'button',
                  {
                    className: 'aimrule-add-item',
                    onClick: () => {
                      setAddMenu(false)
                      setTypePanel(true)
                    },
                  },
                  h('span', { className: 'aimrule-menu-glyph' }, '⚙'),
                  '管理节点类型…',
                ),
              )
            : null,
          addMenu ? h('div', { className: 'aimrule-flow-mask', onClick: () => setAddMenu(false) }) : null,
          h(
            'button',
            {
              className: 'aimrule-btn aimrule-tool-pan',
              'data-active': canvasTool === 'hand',
              title:
                canvasTool === 'hand'
                  ? '拖拽模式：按住空白处拖动画布（点击切回框选）'
                  : '框选模式：拖拽空白处多选；点击切换为拖拽画布',
              'aria-label': '拖拽画布',
              onClick: () => setCanvasTool((current) => (current === 'hand' ? 'select' : 'hand')),
            },
            h(
              'svg',
              {
                width: 16,
                height: 16,
                viewBox: '0 0 24 24',
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.6,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
                'aria-hidden': true,
              },
              h('path', {
                d: 'M8 12V6.5a1.5 1.5 0 0 1 3 0V11m0-1V5.5a1.5 1.5 0 0 1 3 0V11m0-1V6.5a1.5 1.5 0 0 1 3 0V11m0-1V9a1.5 1.5 0 0 1 3 0v6a7 7 0 0 1-7 7h-1a6 6 0 0 1-4.6-2.1l-3.1-3.7a1.7 1.7 0 0 1 2.5-2.3L9 15m-1-6V9.5a1.5 1.5 0 0 1 3 0V12',
              }),
            ),
          ),
          h('span', { className: 'aimrule-bar-sep aimrule-tool-secondary-sep' }),
          h(
            'button',
            { className: 'aimrule-btn aimrule-tool-secondary', onClick: undo, disabled: pastRef.current.length === 0, title: '撤销 (⌘Z)', 'aria-label': '撤销' },
            '↶',
          ),
          h(
            'button',
            { className: 'aimrule-btn aimrule-tool-secondary', onClick: redo, disabled: futureRef.current.length === 0, title: '重做 (⇧⌘Z)', 'aria-label': '重做' },
            '↷',
          ),
          h('span', { className: 'aimrule-bar-sep aimrule-tool-secondary-sep' }),
          h(
            'div',
            { className: 'aimrule-layout-wrap' },
            h(
              'button',
              {
                className: 'aimrule-btn aimrule-tool-secondary',
                title: '自动布局（默认纵向）',
                'aria-label': '自动布局',
                'aria-haspopup': 'menu',
                'aria-expanded': layoutMenu,
                onClick: () => setLayoutMenu((open) => !open),
              },
              '▦',
            ),
            layoutMenu
              ? h(
                  'div',
                  { className: 'aimrule-tools-menu aimrule-layout-menu' },
                  h('div', { className: 'aimrule-tools-menu-title' }, '自动布局'),
                  h(
                    'button',
                    { className: 'aimrule-flow-option', onClick: () => applyLayout('vertical') },
                    '纵向布局',
                    h('span', { className: 'aimrule-flow-option-meta' }, '默认'),
                  ),
                  h('button', { className: 'aimrule-flow-option', onClick: () => applyLayout('horizontal') }, '横向布局'),
                )
              : null,
            layoutMenu ? h('div', { className: 'aimrule-flow-mask', onClick: () => setLayoutMenu(false) }) : null,
          ),
          h('span', { className: 'aimrule-bar-sep aimrule-tool-secondary-sep' }),
          h('button', { className: 'aimrule-btn aimrule-tool-secondary', onClick: () => zoomBy(1 / 1.2), title: '缩小' }, '−'),
          h('button', { className: 'aimrule-btn aimrule-tool-secondary', onClick: fitView, title: '适应画布' }, '⤢'),
          h('button', { className: 'aimrule-btn aimrule-tool-secondary', onClick: () => zoomBy(1.2), title: '放大' }, '+'),
          h('span', { className: 'aimrule-bar-sep' }),
          h(
            'div',
            { className: 'aimrule-module-wrap', ref: moduleWrapRef },
            h(
              'button',
              {
                className: 'aimrule-btn aimrule-tool-modules',
                'data-active': modulePanel,
                title: '插入模块',
                onClick: () => {
                  if (modulePanel) {
                    setModulePanel(false)
                  } else {
                    setModuleFilter('')
                    setModulePanel(true)
                    loadModules(false)
                  }
                },
              },
              h('span', null, '▦'),
              h('span', { className: 'aimrule-tool-modules-label' }, '模块'),
            ),
            modulePanel
              ? h(
                  'div',
                  { className: 'aimrule-module-popover' },
                  h(
                    'div',
                    { className: 'aimrule-module-popover-head' },
                    h('b', null, '插入模块'),
                    h('span', { className: 'aimrule-module-popover-hint' }, '悬停看内容；点击放到中央，或拖到落点'),
                    h('button', { className: 'aimrule-btn', 'data-kind': 'ghost', onClick: () => setModulePanel(false) }, '✕'),
                  ),
                  h(
                    'div',
                    { style: { padding: '8px 10px 4px' } },
                    h('input', {
                      className: 'aimrule-input',
                      value: moduleFilter,
                      placeholder: '搜索模块、动作、条件…',
                      onChange: (event) => setModuleFilter(event.target.value),
                    }),
                  ),
                  h(
                    'div',
                    { className: 'aimrule-module-popover-body' },
                    h(
                      'div',
                      { className: 'aimrule-module-list' },
                      modulesLoading
                        ? h('p', { className: 'aimrule-hint' }, '正在扫描流程图…')
                        : modules.length === 0
                          ? h('p', { className: 'aimrule-hint' }, '当前工作区还没有模块。先在画布上框选节点，右键「合并模块」；或用完整模块库里的「AI 检测复用」。')
                          : visibleModules.length === 0
                            ? h('p', { className: 'aimrule-hint' }, '没有匹配的模块。可以搜模块名、来源流程图，或模块内部的节点名、条件、动作。')
                            : [
                                recentEntries.length > 0
                                  ? h(
                                      'div',
                                      { key: 'recent' },
                                      h(
                                        'div',
                                        { className: 'aimrule-module-group' },
                                        h('span', null, '最近使用'),
                                        h('span', { className: 'aimrule-module-group-meta' }, String(recentEntries.length)),
                                      ),
                                      ...recentEntries.map(renderModulePick),
                                    )
                                  : null,
                                ...moduleGroups.map((group) =>
                                  h(
                                    'div',
                                    { key: `group:${group.flowId || group.flowName}` },
                                    h(
                                      'div',
                                      { className: 'aimrule-module-group' },
                                      h('span', null, group.flowName),
                                      group.flowId === flowId ? h('span', { className: 'aimrule-module-current' }, '当前') : null,
                                    ),
                                    ...group.entries.map(renderModulePick),
                                  ),
                                ),
                              ],
                    ),
                    modulePreview
                      ? h(
                          'div',
                          { className: 'aimrule-module-detail' },
                          h(
                            'div',
                            { className: 'aimrule-module-detail-head' },
                            h('b', null, modulePreview.name),
                            h('span', null, `${modulePreview.flowName} · ${modulePreview.nodeCount} 节点`),
                          ),
                          h(
                            'div',
                            { className: 'aimrule-module-detail-list' },
                            previewNodes.length === 0
                              ? h('p', { className: 'aimrule-hint' }, '这个模块没有内部节点。')
                              : previewNodes.slice(0, 8).map((node) => {
                                  const meta = TYPE_META[node.type] || TYPE_META.action
                                  const data = node.data || {}
                                  const detail = data.condition ? `IF ${data.condition}` : data.expr || data.action || ''
                                  return h(
                                    'div',
                                    { key: node.id, className: 'aimrule-module-detail-node' },
                                    h('span', { className: 'aimrule-module-detail-glyph', style: { color: meta.color } }, meta.glyph),
                                    h(
                                      'span',
                                      { className: 'aimrule-module-detail-text' },
                                      h('b', null, data.label || node.id),
                                      detail ? h('span', null, detail) : null,
                                    ),
                                  )
                                }),
                          ),
                          h('p', { className: 'aimrule-module-detail-hint' }, '点击左侧插入到画布中央，或拖拽到落点。'),
                        )
                      : null,
                  ),
                  h(
                    'div',
                    { className: 'aimrule-module-popover-foot' },
                    h(
                      'button',
                      {
                        className: 'aimrule-btn',
                        'data-kind': 'ghost',
                        onClick: () => {
                          setModulePanel(false)
                          loadModules(true)
                        },
                      },
                      '完整模块库',
                    ),
                    h('span', { className: 'aimrule-hint', style: { marginLeft: 'auto' } }, `${modules.length} 个模块`),
                  ),
                )
              : null,
          ),
          h(
            'div',
            { className: 'aimrule-tool-more-wrap' },
            h(
              'button',
              {
                className: 'aimrule-btn aimrule-tool-more',
                'data-active': toolsMenu,
                title: '更多画布工具',
                onClick: () => setToolsMenu((open) => !open),
              },
              '⚙',
            ),
            toolsMenu
              ? h(
                  'div',
                  { className: 'aimrule-tools-menu' },
                  h('div', { className: 'aimrule-tools-menu-title' }, '画布工具'),
                  h(
                    'button',
                    {
                      className: 'aimrule-flow-option',
                      disabled: pastRef.current.length === 0,
                      onClick: () => {
                        setToolsMenu(false)
                        undo()
                      },
                    },
                    '撤销',
                    h('span', { className: 'aimrule-flow-option-meta' }, '⌘Z'),
                  ),
                  h(
                    'button',
                    {
                      className: 'aimrule-flow-option',
                      disabled: futureRef.current.length === 0,
                      onClick: () => {
                        setToolsMenu(false)
                        redo()
                      },
                    },
                    '重做',
                    h('span', { className: 'aimrule-flow-option-meta' }, '⇧⌘Z'),
                  ),
                  h('div', { className: 'aimrule-flow-menu-sep' }),
                  h(
                    'button',
                    { className: 'aimrule-flow-option', onClick: () => applyLayout('vertical') },
                    '纵向布局',
                    h('span', { className: 'aimrule-flow-option-meta' }, '默认'),
                  ),
                  h('button', { className: 'aimrule-flow-option', onClick: () => applyLayout('horizontal') }, '横向布局'),
                  h('div', { className: 'aimrule-flow-menu-sep' }),
                  h(
                    'button',
                    {
                      className: 'aimrule-flow-option',
                      onClick: () => {
                        setToolsMenu(false)
                        zoomBy(1 / 1.2)
                      },
                    },
                    '缩小',
                  ),
                  h(
                    'button',
                    {
                      className: 'aimrule-flow-option',
                      onClick: () => {
                        setToolsMenu(false)
                        fitView()
                      },
                    },
                    '适应画布',
                  ),
                  h(
                    'button',
                    {
                      className: 'aimrule-flow-option',
                      onClick: () => {
                        setToolsMenu(false)
                        zoomBy(1.2)
                      },
                    },
                    '放大',
                  ),
                )
              : null,
            toolsMenu ? h('div', { className: 'aimrule-flow-mask', onClick: () => setToolsMenu(false) }) : null,
          ),
        ),
        h('button', { className: 'aimrule-btn', onClick: openTests }, '测试'),
        h(
          'div',
          { className: 'aimrule-more-wrap' },
          h(
            'button',
            {
              className: 'aimrule-btn aimrule-more-trigger',
              title: '更多操作',
              'aria-label': '更多操作',
              onClick: () => setMoreMenu((open) => !open),
            },
            '⋯',
          ),
          moreMenu
            ? h(
                'div',
                { className: 'aimrule-flow-menu aimrule-more-menu' },
                h(
                  'button',
                  { className: 'aimrule-flow-option', onClick: insertCanvasContext },
                  '插入画布上下文',
                ),
                h(
                  'button',
                  { className: 'aimrule-flow-option', onClick: () => { setMoreMenu(false); openModules() } },
                  '模块库',
                ),
                h(
                  'button',
                  { className: 'aimrule-flow-option', onClick: () => { setMoreMenu(false); setTypePanel(true) } },
                  '节点类型…',
                ),
                h(
                  'button',
                  { className: 'aimrule-flow-option', onClick: () => { setMoreMenu(false); setModal('export') } },
                  '导出',
                ),
                h(
                  'button',
                  { className: 'aimrule-flow-option', onClick: () => { setMoreMenu(false); setModal('overview') } },
                  '概览与帮助',
                ),
              )
            : null,
          moreMenu ? h('div', { className: 'aimrule-flow-mask', onClick: () => setMoreMenu(false) }) : null,
        ),
      ),
    ),
    notes.length > 0
      ? h(
          'div',
          { className: 'aimrule-notes' },
          h('b', null, '待业务确认'),
          ...notes.slice(0, 3).map((note, index) => h('span', { key: index, className: 'aimrule-note' }, note)),
          notes.length > 3 ? h('span', { className: 'aimrule-note' }, `… 另有 ${notes.length - 3} 条`) : null,
          h('button', { className: 'aimrule-btn', 'data-kind': 'ghost', onClick: () => setNotes([]) }, '知道了'),
        )
      : null,
    h(
      'div',
      { className: 'aimrule-body' },
      h(
        'div',
        {
          className: 'aimrule-stage',
          ref: stageRef,
          'data-panning': panning,
          'data-marquee': Boolean(marquee),
          'data-tool': canvasTool,
          onMouseDown: onStageMouseDown,
          onDoubleClick: onStageDoubleClick,
          onContextMenu: onStageContextMenu,
          onDragOver: onStageDragOver,
          onDrop: onStageDrop,
        },
        focusId
          ? h(
              'div',
              { className: 'aimrule-canvas-crumbs' },
              h(
                'button',
                { className: 'aimrule-crumb-home', onClick: () => drill(null), title: '返回根画布' },
                '← 根画布',
              ),
              ...path.map((node, index) =>
                h(
                  'span',
                  { key: node.id, className: 'aimrule-crumb-wrap' },
                  h('span', { className: 'aimrule-crumb-sep' }, '›'),
                  h(
                    'button',
                    {
                      className: 'aimrule-crumb',
                      'data-current': index === path.length - 1,
                      onClick: () => drill(node.id),
                    },
                    node.data && node.data.label ? node.data.label : node.id,
                  ),
                ),
              ),
            )
          : null,
        h(
          'div',
          { className: 'aimrule-world', style: { transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` } },
          h(
            'svg',
            { className: 'aimrule-edges', width: 6000, height: 4000 },
            h(
              'defs',
              null,
              h(
                'marker',
                { id: 'aimrule-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' },
                h('path', { d: 'M 0 0 L 10 5 L 0 10 z', style: { fill: 'var(--aimrule-edge)' } }),
              ),
            ),
            ...visibleEdges.map((edge) => {
              const from = nodeRect(edge.source)
              const to = nodeRect(edge.target)
              const pathData = edgePath(from, to, edge.bend)
              const handle = edgeHandlePoint(from, to, edge.bend)
              return h(
                'g',
                { key: edge.id, 'data-edge-id': edge.id },
                h('path', { className: 'aimrule-edge', 'data-selected': selectedEdge === edge.id, d: pathData, markerEnd: 'url(#aimrule-arrow)' }),
                h('path', {
                  className: 'aimrule-edge-hit',
                  d: pathData,
                  onMouseDown: (event) => beginEdgeDrag(event, edge),
                }),
                edge.label ? h('text', { className: 'aimrule-edge-label', x: handle.x, y: handle.y - 4, textAnchor: 'middle' }, edge.label) : null,
                selectedEdge === edge.id
                  ? h('circle', {
                      className: 'aimrule-edge-handle',
                      cx: handle.x,
                      cy: handle.y,
                      r: 6,
                      onMouseDown: (event) => beginEdgeDrag(event, edge),
                    })
                  : null,
              )
            }),
            pendingEdge
              ? h('path', {
                  className: 'aimrule-edge',
                  style: { strokeDasharray: '5 4', stroke: 'var(--dsw-alias-brand-primary)' },
                  d: edgePath({ x: pendingEdge.start.x - NODE_W, y: pendingEdge.start.y - NODE_H / 2 }, { x: pendingEdge.cursor.x, y: pendingEdge.cursor.y - NODE_H / 2 }),
                })
              : null,
          ),
          ...visible.map((node) =>
            h(NodeCard, {
              key: node.id,
              node,
              selected: selection.includes(node.id),
              connectTarget: connectTarget === node.id,
              childCount: childCounts.get(node.id) || 0,
              onMouseDown: (event) => beginNodeDrag(event, node),
              onDoubleClick: (event) => {
                if (node.type === 'module') {
                  event.stopPropagation()
                  setInspectorOpen(false)
                  drill(node.id)
                }
              },
              onConnectStart: beginConnect,
              onConnectEnd: finishConnect,
              onOpenSource: openSourceLocation,
            }),
          ),
        ),
        visible.length === 0
          ? h(
              'div',
              { className: 'aimrule-hero' },
              h('span', { className: 'aimrule-eyebrow' }, focusId ? '空模块' : '开始'),
              h('h2', null, focusId ? '这个模块还是空的' : '把条文，变成可执行的规则'),
              h(
                'p',
                null,
                focusId
                  ? '从画布工具条「＋」添加节点，或回到根画布把已有节点封装进来。'
                  : '在左侧主对话里描述业务规则，Agent 会生成并更新这张画布；也可以手动添加节点，或载入示例。空白处拖拽框选；点手形工具或按住空格拖拽画布。',
              ),
              focusId
                ? null
                : h(
                    'button',
                    {
                      className: 'aimrule-hero-link',
                      onClick: () => {
                        applyDoc(demoDoc())
                        setTimeout(fitView, 40)
                      },
                    },
                    '载入示例',
                  ),
            )
          : null,
        marquee ? h('div', { className: 'aimrule-marquee', style: { left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h } }) : null,
        canvasScroll && canvasScroll.hasX
          ? h(
              'div',
              {
                className: 'aimrule-hscroll',
                title: '拖动画布水平位置',
                onMouseDown: (event) => onScrollbarDown(event, 'x'),
              },
              h('div', {
                className: 'aimrule-hscroll-thumb',
                style: { width: `${canvasScroll.thumbW}px`, transform: `translateX(${canvasScroll.thumbX}px)` },
              }),
            )
          : null,
        canvasScroll && canvasScroll.hasY
          ? h(
              'div',
              {
                className: 'aimrule-vscroll',
                title: '拖动画布垂直位置',
                onMouseDown: (event) => onScrollbarDown(event, 'y'),
              },
              h('div', {
                className: 'aimrule-vscroll-thumb',
                style: { height: `${canvasScroll.thumbH}px`, transform: `translateY(${canvasScroll.thumbY}px)` },
              }),
            )
          : null,
        toast ? h('div', { className: 'aimrule-toast', 'data-tone': toast.tone }, toast.text) : null,
        canvasMenu || nodeMenu || edgeMenu
          ? h('div', {
              className: 'aimrule-flow-mask',
              onClick: () => {
                setCanvasMenu(null)
                setNodeMenu(null)
                setEdgeMenu(null)
              },
            })
          : null,
        canvasMenu
          ? h(
              'div',
              {
                className: 'aimrule-canvas-menu',
                style: { left: canvasMenu.x, top: canvasMenu.y },
                onMouseDown: (event) => event.stopPropagation(),
                onContextMenu: (event) => event.preventDefault(),
              },
              h('div', { className: 'aimrule-canvas-menu-title' }, '新建节点'),
              ...enabledTypes.map((type) =>
                h(
                  'button',
                  {
                    key: type,
                    className: 'aimrule-add-item',
                    onClick: () => {
                      addNode(type, canvasMenu.world)
                      setCanvasMenu(null)
                    },
                  },
                  h(NodeShapeThumb, { shape: TYPE_META[type].shape, color: TYPE_META[type].color, width: 30, height: 15 }),
                  h('span', null, TYPE_META[type].label),
                ),
              ),
              h('div', { className: 'aimrule-flow-menu-sep' }),
              h(
                'button',
                {
                  className: 'aimrule-add-item',
                  disabled: selection.length === 0,
                  onClick: () => {
                    copySelection()
                    setCanvasMenu(null)
                  },
                },
                h('span', { className: 'aimrule-menu-glyph' }, '⧉'),
                '复制',
                selection.length > 0
                  ? h('span', { className: 'aimrule-canvas-menu-meta' }, `${selection.length} 个`)
                  : null,
              ),
              h(
                'button',
                {
                  className: 'aimrule-add-item',
                  disabled: !nodeClipboardRef.current,
                  onClick: () => {
                    pasteNodes(canvasMenu.world)
                    setCanvasMenu(null)
                  },
                },
                h('span', { className: 'aimrule-menu-glyph' }, '▣'),
                '粘贴',
              ),
            )
          : null,
        nodeMenu
          ? h(
              'div',
              {
                className: 'aimrule-canvas-menu aimrule-node-menu',
                style: { left: nodeMenu.x, top: nodeMenu.y },
                onMouseDown: (event) => event.stopPropagation(),
                onContextMenu: (event) => event.preventDefault(),
              },
              h(
                'div',
                { className: 'aimrule-canvas-menu-title' },
                nodeMenu.ids.length > 1 ? `${nodeMenu.ids.length} 个节点` : '节点操作',
              ),
              h(
                'button',
                {
                  className: 'aimrule-add-item',
                  onClick: () => {
                    setSelection(nodeMenu.ids)
                    selectionRef.current = nodeMenu.ids
                    setSelectedEdge(null)
                    setInspectorOpen(true)
                    setNodeMenu(null)
                  },
                },
                h('span', { className: 'aimrule-menu-glyph' }, '▤'),
                '属性',
              ),
              h(
                'button',
                {
                  className: 'aimrule-add-item',
                  onClick: () => {
                    copySelection(nodeMenu.ids)
                    setNodeMenu(null)
                  },
                },
                h('span', { className: 'aimrule-menu-glyph' }, '⧉'),
                '复制',
              ),
              h(
                'button',
                {
                  className: 'aimrule-add-item',
                  onClick: () => insertNodeContext(nodeMenu.ids),
                },
                h('span', { className: 'aimrule-menu-glyph' }, '◌'),
                '插入主对话',
              ),
              h(
                'button',
                {
                  className: 'aimrule-add-item',
                  disabled: nodeMenu.ids.length < 2,
                  title: nodeMenu.ids.length < 2 ? '框选多个节点后合并' : '把选中节点合并成一个模块',
                  onClick: () => {
                    encapsulate(nodeMenu.ids)
                    setNodeMenu(null)
                  },
                },
                h('span', { className: 'aimrule-menu-glyph' }, '▣'),
                '合并模块',
              ),
              h('div', { className: 'aimrule-flow-menu-sep' }),
              h(
                'button',
                {
                  className: 'aimrule-add-item',
                  'data-danger': true,
                  onClick: () => {
                    deleteSelection(nodeMenu.ids)
                    setNodeMenu(null)
                  },
                },
                h('span', { className: 'aimrule-menu-glyph' }, '⌫'),
                '删除节点',
              ),
            )
          : null,
      ),
      edgeMenu
        ? h(
            'div',
            {
              className: 'aimrule-canvas-menu aimrule-edge-menu',
              style: { left: edgeMenu.x, top: edgeMenu.y },
              onMouseDown: (event) => event.stopPropagation(),
              onContextMenu: (event) => event.preventDefault(),
            },
            h('div', { className: 'aimrule-canvas-menu-title' }, '连线操作'),
            h(
              'button',
              {
                className: 'aimrule-add-item',
                onClick: () => {
                  setSelectedEdge(edgeMenu.id)
                  setSelection([])
                  selectionRef.current = []
                  setInspectorOpen(true)
                  setEdgeMenu(null)
                },
              },
              h('span', { className: 'aimrule-menu-glyph' }, '▤'),
              '属性',
            ),
            h(
              'button',
              {
                className: 'aimrule-add-item',
                onClick: () => {
                  resetEdgeBend(edgeMenu.id)
                  setEdgeMenu(null)
                },
              },
              h('span', { className: 'aimrule-menu-glyph' }, '⌁'),
              '拉直连线',
            ),
            h('div', { className: 'aimrule-flow-menu-sep' }),
            h(
              'button',
              {
                className: 'aimrule-add-item',
                'data-danger': true,
                onClick: () => {
                  const current = docRef.current
                  if (current) applyDoc({ ...current, edges: current.edges.filter((edge) => edge.id !== edgeMenu.id) })
                  setSelectedEdge(null)
                  setInspectorOpen(false)
                  setEdgeMenu(null)
                },
              },
              h('span', { className: 'aimrule-menu-glyph' }, '⌫'),
              '删除连线',
            ),
          )
        : null,
      (single || selection.length > 1 || selectedEdgeObj) && inspectorOpen
        ? h(
            'aside',
            { className: 'aimrule-inspector' },
            h(
              'div',
              { className: 'aimrule-inspector-head' },
              single && inspectorMeta
                ? h(
                    'span',
                    {
                      className: 'aimrule-inspector-glyph',
                      style: {
                        color: inspectorMeta.color,
                        background: `color-mix(in srgb, ${inspectorMeta.color} 12%, transparent)`,
                      },
                    },
                    inspectorMeta.glyph,
                  )
                : null,
              h(
                'div',
                { className: 'aimrule-inspector-title' },
                h('h3', null, single ? single.data.label || '未命名节点' : selectedEdgeObj ? '连线属性' : `${selection.length} 个节点`),
                single && inspectorMeta
                  ? h('span', { className: 'aimrule-inspector-sub' }, `${inspectorMeta.label} · ${single.id}`)
                  : selectedEdgeObj
                    ? h('span', { className: 'aimrule-inspector-sub' }, `${edgeSourceLabel} → ${edgeTargetLabel}`)
                    : null,
              ),
              h(
                'button',
                {
                  className: 'aimrule-btn',
                  'data-kind': 'ghost',
                  title: '关闭属性面板',
                  onClick: () => {
                    setInspectorOpen(false)
                    setSelection([])
                    setSelectedEdge(null)
                  },
                },
                '✕',
              ),
            ),
            h(
              'div',
              { className: 'aimrule-inspector-body' },
              single
                ? [
                    h(
                      'div',
                      { key: 'basic', className: 'aimrule-panel-section' },
                      h('h3', null, '基本信息'),
                      h(
                        'div',
                        { className: 'aimrule-field' },
                        h('span', { className: 'aimrule-field-label' }, '类型'),
                        h(
                          'select',
                          {
                            className: 'aimrule-select',
                            value: single.type,
                            onChange: (event) =>
                              mutate((state) => ({
                                ...state,
                                nodes: state.nodes.map((node) => (node.id === single.id ? { ...node, type: event.target.value } : node)),
                              })),
                          },
                          ...(enabledTypes.includes(single.type) ? enabledTypes : [...enabledTypes, single.type]).map((type) => h('option', { key: type, value: type }, TYPE_META[type].label)),
                        ),
                      ),
                      h(
                        'div',
                        { className: 'aimrule-field' },
                        h('span', { className: 'aimrule-field-label' }, '名称'),
                        h('input', {
                          className: 'aimrule-input',
                          value: single.data.label || '',
                          onFocus: pushHistoryOnce,
                          onChange: (event) => patchNode(single.id, { label: event.target.value }),
                        }),
                      ),
                    ),
                    h(
                      'div',
                      { key: 'rule', className: 'aimrule-panel-section' },
                      h('h3', null, '规则'),
                      single.type === 'judge'
                        ? h(
                            'div',
                            { className: 'aimrule-field' },
                            h('span', { className: 'aimrule-field-label' }, '判断条件'),
                            h('textarea', {
                              className: 'aimrule-textarea',
                              value: single.data.condition || '',
                              placeholder: '例如：指标 > 阈值',
                              onFocus: pushHistoryOnce,
                              onChange: (event) => patchNode(single.id, { condition: event.target.value }),
                            }),
                          )
                        : null,
                      single.type === 'calc'
                        ? h(
                            'div',
                            { className: 'aimrule-field' },
                            h('span', { className: 'aimrule-field-label' }, '计算公式'),
                            h('input', {
                              className: 'aimrule-input',
                              value: single.data.expr || '',
                              placeholder: '例如：基数 * 系数',
                              onFocus: pushHistoryOnce,
                              onChange: (event) => patchNode(single.id, { expr: event.target.value }),
                            }),
                          )
                        : null,
                      h(
                        'div',
                        { className: 'aimrule-field' },
                        h('span', { className: 'aimrule-field-label' }, '执行动作'),
                        h('input', {
                          className: 'aimrule-input',
                          value: single.data.action || '',
                          placeholder: '例如：ESCALATE',
                          onFocus: pushHistoryOnce,
                          onChange: (event) => patchNode(single.id, { action: event.target.value }),
                        }),
                      ),
                    ),
                    h(
                      'div',
                      { key: 'trace', className: 'aimrule-panel-section' },
                      h('h3', null, '溯源与备注'),
                      h(
                        'div',
                        { className: 'aimrule-field' },
                        h('span', { className: 'aimrule-field-label' }, '原文条款'),
                        h('input', {
                          className: 'aimrule-input',
                          value: single.data.sourceRef || '',
                          placeholder: '例如：原文第 3 条',
                          onFocus: pushHistoryOnce,
                          onChange: (event) => patchNode(single.id, { sourceRef: event.target.value }),
                        }),
                      ),
                      h(
                        'div',
                        { className: 'aimrule-field' },
                        h('span', { className: 'aimrule-field-label' }, '代码 / 文档位置'),
                        h(
                          'div',
                          { className: 'aimrule-source-field' },
                          h('input', {
                            className: 'aimrule-input',
                            value: single.data.file || '',
                            placeholder: '例如：src/order.ts',
                            title: '相对当前会话工作区的路径',
                            onFocus: pushHistoryOnce,
                            onChange: (event) => patchNode(single.id, { file: event.target.value }),
                          }),
                          h('input', {
                            className: 'aimrule-input aimrule-source-line',
                            type: 'number',
                            min: 1,
                            value: Number(single.data.line) > 0 ? Number(single.data.line) : '',
                            placeholder: '行',
                            onFocus: pushHistoryOnce,
                            onChange: (event) => patchNode(single.id, { line: Math.max(0, Number(event.target.value) || 0) }),
                          }),
                          h('button', { type: 'button', className: 'aimrule-btn', onClick: () => openSourcePicker(single.id) }, '选择'),
                        ),
                        h(
                          'div',
                          { className: 'aimrule-source-actions' },
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'aimrule-btn',
                              'data-kind': 'primary',
                              onClick: () => {
                                if (!single.data.file) {
                                  openSourcePicker(single.id, true)
                                  return
                                }
                                openSourceLocation({ ...(sourceLocationOf(single) || { file: single.data.file, line: 1 }), quote: single.data.sourceRef })
                              },
                            },
                            '定位',
                          ),
                          single.data.line > 0
                            ? h('span', { className: 'aimrule-source-meta' }, `${baseName(single.data.file)}:${single.data.line}`)
                            : null,
                        ),
                        !single.data.file
                          ? h(
                              'p',
                              { className: 'aimrule-hint' },
                              '还没有记录来源位置。点「选择」从工作区文件挑选，或直接填写路径和行号。',
                            )
                          : null,
                      ),
                      h(
                        'div',
                        { className: 'aimrule-field' },
                        h('span', { className: 'aimrule-field-label' }, '隐含前提 / 备注'),
                        h('textarea', {
                          className: 'aimrule-textarea',
                          value: single.data.notes || '',
                          placeholder: '记录口径、例外或【待补充】',
                          onFocus: pushHistoryOnce,
                          onChange: (event) => patchNode(single.id, { notes: event.target.value }),
                        }),
                      ),
                    ),
                  ]
                : selectedEdgeObj
                  ? h(
                      'div',
                      { className: 'aimrule-panel-section' },
                      h('h3', null, '连线'),
                      h(
                        'div',
                        { className: 'aimrule-field' },
                        h('span', { className: 'aimrule-field-label' }, '分支标签'),
                        h('input', {
                          className: 'aimrule-input',
                          value: selectedEdgeObj.label || '',
                          placeholder: '是 / 否 / 其他条件',
                          onFocus: pushHistoryOnce,
                          onChange: (event) =>
                            mutate((state) => ({
                              ...state,
                              edges: state.edges.map((edge) => (edge.id === selectedEdgeObj.id ? { ...edge, label: event.target.value } : edge)),
                            }), { history: false }),
                        }),
                      ),
                      h(
                        'div',
                        { className: 'aimrule-edge-path' },
                        `${nodeMap.get(selectedEdgeObj.source) ? nodeMap.get(selectedEdgeObj.source).data.label : selectedEdgeObj.source} → ${nodeMap.get(selectedEdgeObj.target) ? nodeMap.get(selectedEdgeObj.target).data.label : selectedEdgeObj.target}`,
                      ),
                      h(
                        'div',
                        { className: 'aimrule-field' },
                        h('span', { className: 'aimrule-field-label' }, '连线形状'),
                        h('button', { className: 'aimrule-btn', onClick: () => resetEdgeBend(selectedEdgeObj.id) }, '拉直连线'),
                        h('span', { className: 'aimrule-hint' }, '拖拽连线或选中后的圆点可调整弧度'),
                      ),
                    )
                  : [
                      h(
                        'div',
                        { key: 'selected', className: 'aimrule-panel-section' },
                        h('h3', null, '已选节点'),
                        h(
                          'div',
                          { className: 'aimrule-selection-list' },
                          ...selection.map((id) => {
                            const node = nodeMap.get(id)
                            if (!node) return null
                            const meta = TYPE_META[node.type] || TYPE_META.action
                            return h(
                              'div',
                              { key: id, className: 'aimrule-selection-row' },
                              h('span', { className: 'aimrule-dot', style: { background: meta.color } }),
                              h('span', { className: 'aimrule-selection-name' }, (node.data && node.data.label) || id),
                              h('span', { className: 'aimrule-picker-meta' }, meta.label),
                            )
                          }),
                        ),
                      ),
                      h(
                        'div',
                        { key: 'batch', className: 'aimrule-panel-section' },
                        h('h3', null, '批量操作'),
                        h('p', { className: 'aimrule-hint' }, '右键任一选中节点，可复制节点、复制上下文或合并模块。'),
                      ),
                    ],
            ),
            h(
              'div',
              { className: 'aimrule-inspector-foot' },
              single
                ? [
                    single.type === 'module'
                      ? h(
                          'button',
                          { key: 'enter', className: 'aimrule-btn', onClick: () => { drill(single.id) } },
                          `进入模块（${childCounts.get(single.id) || 0} 项）`,
                        )
                      : null,
                    single.type === 'module'
                      ? h('button', { key: 'ungroup', className: 'aimrule-btn', onClick: () => ungroup(single.id) }, '解散模块')
                      : null,
                    h('button', { key: 'delete', className: 'aimrule-btn', 'data-kind': 'danger', onClick: deleteSelection }, '删除节点'),
                  ]
                : selectedEdgeObj
                  ? h('button', { className: 'aimrule-btn', 'data-kind': 'danger', onClick: deleteSelection }, '删除连线')
                  : [
                      h('button', { key: 'group', className: 'aimrule-btn', onClick: encapsulate }, '合并为模块'),
                      h('button', { key: 'delete', className: 'aimrule-btn', 'data-kind': 'danger', onClick: deleteSelection }, '删除所选'),
                    ],
            ),
          )
        : null,
    ),
    sourcePicker
      ? h(
          'div',
          {
            className: 'aimrule-overlay aimrule-source-overlay',
            onMouseDown: (event) => {
              if (event.target === event.currentTarget) setSourcePicker(false)
            },
          },
          h(
            'div',
            { className: 'aimrule-modal aimrule-source-modal' },
            h(
              'div',
              { className: 'aimrule-modal-head' },
              h(
                'div',
                { className: 'aimrule-source-heading' },
                h('b', null, '选择来源文件'),
                h('span', null, sourceTarget ? `节点：${sourceTarget.data.label || sourceTarget.id}` : '为节点记录代码或文档位置'),
              ),
              h('button', { className: 'aimrule-btn', 'data-kind': 'ghost', onClick: () => setSourcePicker(false) }, '✕'),
            ),
            h(
              'div',
              { className: 'aimrule-modal-body aimrule-source-body' },
              h(
                'div',
                { className: 'aimrule-source-tools' },
                h('input', {
                  className: 'aimrule-input',
                  value: workspaceFilter,
                  placeholder: '搜索工作区文件…',
                  onChange: (event) => setWorkspaceFilter(event.target.value),
                  onKeyDown: (event) => {
                    if (event.key === 'Escape') setSourcePicker(false)
                  },
                }),
                workspaceDirPaths.length > 0
                  ? h(
                      'button',
                      {
                        className: 'aimrule-btn',
                        'data-kind': 'ghost',
                        disabled: workspaceLoading,
                        onClick: () => setAllWorkspaceExpanded(!workspaceAllOpen),
                      },
                      workspaceAllOpen ? '全部收起' : '全部展开',
                    )
                  : null,
              ),
              workspaceLoading
                ? h('p', { className: 'aimrule-hint' }, '正在读取工作区…')
                : h('div', { className: 'aimrule-source-tree' }, renderWorkspaceTree()),
              workspaceTruncated && !workspaceLoading
                ? h('p', { className: 'aimrule-hint aimrule-hint-warn' }, '文件较多，列表已截断；请用搜索缩小范围。')
                : null,
              !workspaceLoading && workspaceTree.length === 0
                ? h('p', { className: 'aimrule-hint' }, '工作区里没有可选文件。')
                : null,
            ),
            h(
              'div',
              { className: 'aimrule-modal-foot' },
              h('span', { className: 'aimrule-hint', style: { marginRight: 'auto' } }, '点击文件行即可设为节点来源；之后在节点或检查器里点「定位」打开对应行。'),
              h('button', { className: 'aimrule-btn', onClick: () => setSourcePicker(false) }, '完成'),
            ),
          ),
        )
      : null,
    typePanel
      ? h(
          'div',
          {
            className: 'aimrule-overlay aimrule-type-overlay',
            onMouseDown: (event) => {
              if (event.target === event.currentTarget) setTypePanel(false)
            },
          },
          h(
            'div',
            { className: 'aimrule-modal aimrule-type-modal' },
            h(
              'div',
              { className: 'aimrule-modal-head' },
              h('h2', null, '节点类型'),
              h('button', { className: 'aimrule-btn', 'data-kind': 'ghost', onClick: () => setTypePanel(false) }, '✕'),
            ),
            h(
              'div',
              { className: 'aimrule-modal-body aimrule-type-body' },
              h('p', { className: 'aimrule-hint' }, '默认启用核心节点；可选类型按需启用，启用后会出现在添加菜单、类型选择器和图例中。'),
              h(
                'div',
                { className: 'aimrule-type-section' },
                h('h3', null, '默认启用'),
                ...CORE_TYPE_ORDER.map((type) => {
                  const meta = TYPE_META[type]
                  return h(
                    'div',
                    { key: type, className: 'aimrule-type-row aimrule-type-static' },
                    h(NodeShapeThumb, { shape: meta.shape, color: meta.color }),
                    h(
                      'div',
                      { className: 'aimrule-type-text' },
                      h('b', null, meta.label),
                      h('span', null, meta.hint),
                    ),
                    h('span', { className: 'aimrule-type-badge' }, '始终启用'),
                  )
                }),
              ),
              h(
                'div',
                { className: 'aimrule-type-section' },
                h('h3', null, '可插拔类型'),
                ...OPTIONAL_TYPE_ORDER.map((type) => {
                  const meta = TYPE_META[type]
                  const active = extraTypes.includes(type)
                  return h(
                    'label',
                    { key: type, className: 'aimrule-type-row', 'data-enabled': active },
                    h('input', {
                      type: 'checkbox',
                      checked: active,
                      onChange: () => toggleExtraType(type),
                    }),
                    h(NodeShapeThumb, { shape: meta.shape, color: meta.color }),
                    h(
                      'div',
                      { className: 'aimrule-type-text' },
                      h('b', null, meta.label),
                      h('span', null, meta.desc || meta.hint),
                    ),
                  )
                }),
              ),
            ),
            h(
              'div',
              { className: 'aimrule-modal-foot' },
              h('span', { className: 'aimrule-hint', style: { marginRight: 'auto' } }, `${enabledTypes.length} 种节点已启用`),
              h('button', { className: 'aimrule-btn', onClick: () => setTypePanel(false) }, '完成'),
            ),
          ),
        )
      : null,
    modal === 'history'
      ? h(
          'div',
          { className: 'aimrule-overlay', onMouseDown: (event) => { if (event.target === event.currentTarget) setModal(null) } },
          h(
            'div',
            { className: 'aimrule-modal aimrule-history-modal' },
            h(
              'div',
              { className: 'aimrule-modal-head' },
              h('h2', null, '画布历史'),
              h('span', { className: 'aimrule-history-count' }, `${flows.length} 张`),
              h('button', { className: 'aimrule-btn', 'data-kind': 'ghost', onClick: () => setModal(null) }, '✕'),
            ),
            h(
              'div',
              { className: 'aimrule-modal-body aimrule-history-body' },
              h(
                'div',
                { className: 'aimrule-history-toolbar' },
                h(
                  'div',
                  { className: 'aimrule-history-summary' },
                  h('b', null, project ? baseName(project) : '全局工作区'),
                  h('span', null, `${flows.length} 张画布 · 当前「${current.project.name || '未命名'}」`),
                ),
                h(
                  'button',
                  {
                    className: 'aimrule-btn',
                    'data-kind': 'primary',
                    disabled: busy === 'flow',
                    onClick: async () => {
                      await createFlow()
                      setModal(null)
                    },
                  },
                  '＋ 新建画布',
                ),
              ),
              historyFlows.length === 0
                ? h('p', { className: 'aimrule-hint' }, '这个工作区还没有画布。')
                : h(
                    'div',
                    { className: 'aimrule-history-list' },
                    ...historyFlows.map((item) =>
                      h(
                        'div',
                        { key: item.id, className: 'aimrule-history-row', 'data-current': item.id === flowId },
                        h(
                          'div',
                          { className: 'aimrule-history-main' },
                          h(
                            'div',
                            { className: 'aimrule-history-name' },
                            historyEditId === item.id
                              ? h(
                                  'div',
                                  { className: 'aimrule-history-edit' },
                                  h('input', {
                                    className: 'aimrule-input',
                                    value: historyEditName,
                                    autoFocus: true,
                                    onChange: (event) => setHistoryEditName(event.target.value),
                                    onKeyDown: (event) => {
                                      if (event.key === 'Enter') {
                                        event.preventDefault()
                                        renameFlowById(item.id, historyEditName)
                                      } else if (event.key === 'Escape') {
                                        setHistoryEditId('')
                                        setHistoryEditName('')
                                      }
                                    },
                                  }),
                                  h('button', { className: 'aimrule-btn', disabled: historyBusy, onClick: () => renameFlowById(item.id, historyEditName) }, '保存'),
                                  h('button', { className: 'aimrule-btn', 'data-kind': 'ghost', onClick: () => { setHistoryEditId(''); setHistoryEditName('') } }, '取消'),
                                )
                              : h(
                                  'span',
                                  { className: 'aimrule-history-title', title: item.name || item.id },
                                  h('b', null, item.name || '未命名画布'),
                                ),
                            item.id === flowId ? h('span', { className: 'aimrule-history-current' }, '当前') : null,
                          ),
                          h(
                            'span',
                            { className: 'aimrule-history-meta' },
                            `${formatHistoryTime(item.updatedAt)} · ${item.nodes} 节点 · ${item.edges} 连线${item.modules ? ` · ${item.modules} 模块` : ''}`,
                          ),
                          item.description ? h('span', { className: 'aimrule-history-desc' }, item.description) : null,
                        ),
                        h(
                          'div',
                          { className: 'aimrule-history-actions' },
                          item.id === flowId
                            ? null
                            : h(
                                'button',
                                {
                                  className: 'aimrule-btn',
                                  onClick: () => {
                                    setFlowId(item.id)
                                    setModal(null)
                                  },
                                },
                                '打开',
                              ),
                          h(
                            'button',
                            {
                              className: 'aimrule-btn',
                              'data-kind': 'ghost',
                              disabled: historyBusy,
                              onClick: () => beginHistoryRename(item),
                            },
                            '重命名',
                          ),
                          h(
                            'button',
                            {
                              className: 'aimrule-btn',
                              'data-kind': 'ghost',
                              disabled: historyBusy || flows.length <= 1,
                              style: { color: 'var(--dsw-alias-state-error-primary)' },
                              onClick: () => deleteFlowById(item.id),
                            },
                            '删除',
                          ),
                        ),
                      ),
                    ),
                  ),
            ),
            h(
              'div',
              { className: 'aimrule-modal-foot' },
              h('button', { className: 'aimrule-btn', onClick: () => setModal('export') }, '导出当前画布'),
              h('button', { className: 'aimrule-btn', onClick: () => setModal(null) }, '关闭'),
            ),
          ),
        )
      : null,
    modal === 'export'
      ? h(
          'div',
          { className: 'aimrule-overlay', onMouseDown: (event) => { if (event.target === event.currentTarget) setModal(null) } },
          h(
            'div',
            { className: 'aimrule-modal' },
            h(
              'div',
              { className: 'aimrule-modal-head' },
              h('h2', null, '导出开发上下文'),
              h('button', { className: 'aimrule-btn', 'data-kind': 'ghost', onClick: () => setModal(null) }, '✕'),
            ),
            h(
              'div',
              { className: 'aimrule-tabs' },
              ...Object.keys(files).map((file) =>
                h('button', { key: file, className: 'aimrule-tab', 'data-active': exportTab === file, onClick: () => setExportTab(file) }, file),
              ),
            ),
            h('div', { className: 'aimrule-modal-body', style: { paddingTop: 8 } }, h('pre', { className: 'aimrule-pre' }, files[exportTab] || '')),
            h(
              'div',
              { className: 'aimrule-modal-foot' },
              h('span', { className: 'aimrule-hint', style: { marginRight: 'auto' } }, `${current.nodes.length} 个节点 · 4 份产物`),
              h(
                'button',
                {
                  className: 'aimrule-btn',
                  onClick: () => {
                    const all = Object.entries(files).map(([name, content]) => `\n\n---\n\n# ${name}\n\n${content}`).join('')
                    if (navigator.clipboard) navigator.clipboard.writeText(all.trim()).then(() => notify('已复制全部产物'), () => notify('复制失败', 'error'))
                  },
                },
                '复制全部',
              ),
              h('button', { className: 'aimrule-btn', onClick: () => download(exportTab, files[exportTab] || '') }, '下载当前'),
              h('button', { className: 'aimrule-btn', 'data-kind': 'primary', onClick: () => Object.entries(files).forEach(([name, content]) => download(name, content)) }, '下载全部'),
            ),
          ),
        )
      : null,
    modal === 'tests'
      ? h(
          'div',
          { className: 'aimrule-overlay', onMouseDown: (event) => { if (event.target === event.currentTarget) setModal(null) } },
          h(
            'div',
            { className: 'aimrule-modal', style: { width: 'min(920px, 100%)' } },
            h(
              'div',
              { className: 'aimrule-modal-head' },
              h('h2', null, '测试验证'),
              h('span', { className: 'aimrule-hint' }, `${testDrafts.length} 条用例`),
              h('button', { className: 'aimrule-btn', 'data-kind': 'ghost', onClick: () => setModal(null) }, '✕'),
            ),
            h(
              'div',
              { className: 'aimrule-modal-body' },
              h(
                'div',
                { className: 'aimrule-hint' },
                '默认输入会与每条用例的输入合并；期望值为空表示只跑通、不校验。变量名须与判断条件和公式里的一致，公式写成「指标 = 基数 * 系数」。',
              ),
              h(
                'div',
                { className: 'aimrule-field' },
                h('span', { className: 'aimrule-field-label' }, '默认输入（所有用例共用）'),
                h('textarea', {
                  className: 'aimrule-textarea',
                  style: { minHeight: 44, fontFamily: 'ui-monospace, Menlo, monospace' },
                  value: testDefaults,
                  placeholder: '{"基数": 100, "系数": 0.3}',
                  onChange: (event) => setTestDefaults(event.target.value),
                }),
              ),
              h(
                'div',
                { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                h('button', { className: 'aimrule-btn', onClick: generateTests }, '从画布生成用例'),
                h('button', { className: 'aimrule-btn', onClick: aiGenerateTests, disabled: busy === 'tests' }, busy === 'tests' ? 'AI 生成中…' : '✦ AI 生成'),
                h(
                  'label',
                  { className: 'aimrule-ai-append', title: '勾选时保留现有用例，只追加新用例' },
                  h('input', {
                    type: 'checkbox',
                    checked: aiAppend,
                    onChange: (event) => setAiAppend(event.target.checked),
                  }),
                  '追加',
                ),
                h(
                  'button',
                  {
                    className: 'aimrule-btn',
                    'data-kind': 'ghost',
                    disabled: testDrafts.length === 0,
                    onClick: () => {
                      setTestDrafts([])
                      setTestResults({})
                    },
                  },
                  '清空用例',
                ),
                h('button', { className: 'aimrule-btn', 'data-kind': 'primary', onClick: () => runTests(), disabled: testDrafts.length === 0 }, '全部运行'),
                h('button', { className: 'aimrule-btn', onClick: saveTests, disabled: testDrafts.length === 0 }, '保存用例'),
              ),
              testDrafts.length === 0
                ? h('p', { className: 'aimrule-hint' }, '还没有用例。「从画布生成用例」按每个判断节点生成命中/未命中两条；「✦ AI 生成」由模型结合条件、公式和来源补全输入与期望，运行后再校准。')
                : null,
              ...testDrafts.map((draft, index) => {
                const result = testResults[draft.id]
                const status = result ? result.status : 'idle'
                const badge = { pass: '通过', fail: '失败', error: '出错', inconclusive: '不确定', ok: '跑通', idle: '待跑' }[status] || status
                const traceTail = result && Array.isArray(result.trace) && result.trace.length > 0
                  ? result.trace.slice(-2).map((item) => item.detail).filter(Boolean).join(' → ')
                  : ''
                return h(
                  'div',
                  { key: draft.id, className: 'aimrule-case' },
                  h(
                    'div',
                    { className: 'aimrule-case-head' },
                    h('span', { className: 'aimrule-badge', 'data-status': status }, badge),
                    h('input', {
                      className: 'aimrule-input',
                      style: { flex: 1 },
                      value: draft.name,
                      onChange: (event) => {
                        const next = testDrafts.slice()
                        next[index] = { ...draft, name: event.target.value }
                        setTestDrafts(next)
                      },
                    }),
                    h('button', { className: 'aimrule-btn', onClick: () => runTests(draft.id) }, '运行'),
                    h(
                      'button',
                      {
                        className: 'aimrule-btn aimrule-case-delete',
                        'data-kind': 'ghost',
                        title: '删除用例',
                        onClick: () => {
                          setTestDrafts((current) => current.filter((_, itemIndex) => itemIndex !== index))
                          const next = { ...testResults }
                          delete next[draft.id]
                          setTestResults(next)
                        },
                      },
                      '✕',
                    ),
                  ),
                  h(
                    'div',
                    { className: 'aimrule-case-grid' },
                    h(
                      'div',
                      { className: 'aimrule-field' },
                      h('span', { className: 'aimrule-field-label' }, '输入'),
                      h('textarea', {
                        className: 'aimrule-textarea',
                        style: { minHeight: 40, fontFamily: 'ui-monospace, Menlo, monospace' },
                        value: draft.inputs,
                        onChange: (event) => {
                          const next = testDrafts.slice()
                          next[index] = { ...draft, inputs: event.target.value }
                          setTestDrafts(next)
                        },
                      }),
                    ),
                    h(
                      'div',
                      { className: 'aimrule-field' },
                      h('span', { className: 'aimrule-field-label' }, '期望'),
                      h('textarea', {
                        className: 'aimrule-textarea',
                        style: { minHeight: 40, fontFamily: 'ui-monospace, Menlo, monospace' },
                        value: draft.expect,
                        placeholder: '{"指标": 30}',
                        onChange: (event) => {
                          const next = testDrafts.slice()
                          next[index] = { ...draft, expect: event.target.value }
                          setTestDrafts(next)
                        },
                      }),
                    ),
                  ),
                  result
                    ? h(
                        'div',
                        { className: 'aimrule-case-result' },
                        result.message ? h('span', null, result.message) : null,
                        ...(result.mismatches || []).map((item) =>
                          h('span', { key: item.key, className: 'aimrule-mismatch' }, `${item.key}: 期望 ${JSON.stringify(item.expected)}，实际 ${JSON.stringify(item.actual)}`),
                        ),
                        traceTail && !result.message ? h('span', { className: 'aimrule-muted' }, traceTail) : null,
                        result.nodeId
                          ? h('button', { className: 'aimrule-btn', 'data-kind': 'ghost', onClick: () => locateNode(result.nodeId) }, '定位节点')
                          : null,
                      )
                    : null,
                )
              }),
            ),
            h(
              'div',
              { className: 'aimrule-modal-foot' },
              h('span', { className: 'aimrule-hint', style: { marginRight: 'auto' } }, '运行会同时把用例保存进画布文档'),
              h('button', { className: 'aimrule-btn', onClick: () => setModal(null) }, '关闭'),
            ),
          ),
        )
      : null,
    modal === 'modules'
      ? h(
          'div',
          {
            className: 'aimrule-overlay',
            'data-dragging': Boolean(draggingModule),
            onMouseDown: (event) => { if (event.target === event.currentTarget) setModal(null) },
          },
          h(
            'div',
            { className: 'aimrule-modal', style: { width: 'min(820px, 100%)' } },
            h(
              'div',
              { className: 'aimrule-modal-head' },
              h('h2', null, '跨流程图模块库'),
              h('button', { className: 'aimrule-btn', 'data-kind': 'ghost', onClick: () => setModal(null) }, '✕'),
            ),
            h(
              'div',
              { className: 'aimrule-modal-body' },
              h(
                'div',
                { className: 'aimrule-hint' },
                '汇总当前工作区所有流程图里的模块，用于管理和 AI 检测复用。插入请用顶栏的「模块」快速选择器：可点击放到中央，也可拖到画布落点。',
              ),
              h(
                'div',
                { className: 'aimrule-detect' },
                h(
                  'button',
                  {
                    className: 'aimrule-btn',
                    'data-kind': 'primary',
                    onClick: detectModules,
                    disabled: detectBusy,
                  },
                  detectBusy ? '检测中…' : '✦ AI 检测复用',
                ),
                h('span', { className: 'aimrule-hint' }, '扫描工作区所有流程图，找出重复出现的子图并抽成模块'),
              ),
              candidates.length > 0
                ? h(
                    'div',
                    { className: 'aimrule-candidates' },
                    ...candidates.map((candidate, index) =>
                      h(
                        'div',
                        { key: `${candidate.name}-${index}`, className: 'aimrule-candidate' },
                        h(
                          'div',
                          { className: 'aimrule-candidate-head' },
                          h('b', null, candidate.name),
                          candidate.reason ? h('span', null, candidate.reason) : null,
                        ),
                        ...candidate.occurrences.map((occurrence) =>
                          h(
                            'div',
                            {
                              key: `${occurrence.flowId}:${occurrence.nodeIds.join(',')}`,
                              className: 'aimrule-candidate-occ',
                            },
                            h('span', null, `${occurrence.flowName} · ${occurrence.nodeIds.length} 节点`),
                            h(
                              'button',
                              {
                                className: 'aimrule-btn',
                                onClick: () => extractCandidate(candidate, occurrence),
                                disabled: Boolean(extractBusy),
                              },
                              extractBusy === `${occurrence.flowId}:${candidate.name}` ? '抽取中…' : '抽为模块',
                            ),
                          ),
                        ),
                      ),
                    ),
                  )
                : null,
              h('div', { className: 'aimrule-modal-sep' }, '已有模块'),
              modulesLoading
                ? h('p', { className: 'aimrule-hint' }, '正在扫描流程图…')
                : modules.length === 0
                  ? h('p', { className: 'aimrule-hint' }, '当前工作区还没有模块。先在一个流程图里框选节点并「封装」成模块。')
                  : [...modules]
                      .sort((a, b) => String(a.flowName).localeCompare(String(b.flowName)) || String(a.name).localeCompare(String(b.name)))
                      .map((entry) =>
                        h(
                          'div',
                          { key: entry.key, className: 'aimrule-module-row' },
                          h(
                            'div',
                            { className: 'aimrule-module-info' },
                            h('b', null, entry.name),
                            h('span', null, `${entry.flowName} · ${entry.nodeCount} 个节点`),
                          ),
                        ),
                      ),
            ),
            h(
              'div',
              { className: 'aimrule-modal-foot' },
              h(
                'span',
                { className: 'aimrule-hint', style: { marginRight: 'auto' } },
                `${modules.length} 个模块 · 来自 ${new Set(modules.map((item) => item.flowId)).size} 个流程图`,
              ),
              h('button', { className: 'aimrule-btn', onClick: () => setModal(null) }, '关闭'),
            ),
          ),
        )
      : null,
    modal === 'overview'
      ? h(
          'div',
          { className: 'aimrule-overlay', onMouseDown: (event) => { if (event.target === event.currentTarget) setModal(null) } },
          h(
            'div',
            { className: 'aimrule-modal' },
            h(
              'div',
              { className: 'aimrule-modal-head' },
              h('h2', null, '画布概览'),
              h('button', { className: 'aimrule-btn', 'data-kind': 'ghost', onClick: () => setModal(null) }, '✕'),
            ),
            h(
              'div',
              { className: 'aimrule-modal-body' },
              h(
                'div',
                { className: 'aimrule-overview-grid' },
                h('div', { className: 'aimrule-stat' }, h('b', null, current.nodes.length), h('span', null, '节点')),
                h('div', { className: 'aimrule-stat' }, h('b', null, current.edges.length), h('span', null, '连线')),
                h('div', { className: 'aimrule-stat' }, h('b', null, current.nodes.filter((node) => node.type === 'module').length), h('span', null, '模块')),
              ),
              h('div', { className: 'aimrule-muted' }, `当前工作区共 ${flows.length} 个流程图；工具栏与检查器只作用于当前流程图。`),
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                h('h3', { className: 'aimrule-field-label', style: { margin: 0 } }, '节点类型'),
                h(
                  'div',
                  { className: 'aimrule-legend' },
                  ...enabledTypes.map((type) =>
                    h(
                      'div',
                      { key: type, className: 'aimrule-legend-row' },
                      h(NodeShapeThumb, { shape: TYPE_META[type].shape, color: TYPE_META[type].color, width: 28, height: 14 }),
                      h('span', null, `${TYPE_META[type].label} · ${TYPE_META[type].hint}`),
                    ),
                  ),
                ),
              ),
              current.sources.length > 0
                ? h(
                    'div',
                    { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                    h('h3', { className: 'aimrule-field-label', style: { margin: 0 } }, '输入来源'),
                    ...current.sources.slice(-6).reverse().map((source) =>
                      h(
                        'div',
                        { key: source.id, className: 'aimrule-source' },
                        h('b', null, source.title || '未命名来源'),
                        h('span', null, source.text || ''),
                      ),
                    ),
                  )
                : null,
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                h('h3', { className: 'aimrule-field-label', style: { margin: 0 } }, '操作'),
                h(
                  'div',
                  { className: 'aimrule-shortcuts' },
                  ...[
                    ['拖动空白处', '框选一组节点'],
                    ['双击空白处', '添加节点'],
                    ['双击模块', '进入模块内部'],
                    ['滚轮 / 触控板', '平移画布'],
                    ['⌘ / Ctrl + 滚轮', '缩放画布'],
                    ['⌘Z / ⇧⌘Z', '撤销 / 重做'],
                  ].map(([keys, label]) =>
                    h(
                      'div',
                      { key: keys, style: { display: 'flex', alignItems: 'center', gap: 9 } },
                      h('span', { className: 'aimrule-kbd' }, keys),
                      h('span', null, label),
                    ),
                  ),
                ),
              ),
            ),
            h(
              'div',
              { className: 'aimrule-modal-foot' },
              h(
                'button',
                {
                  className: 'aimrule-btn',
                  'data-kind': 'danger',
                  style: { marginRight: 'auto' },
                  onClick: () => {
                    setModal(null)
                    deleteFlow()
                  },
                  disabled: flows.length <= 1,
                },
                '删除当前流程图',
              ),
              h('button', { className: 'aimrule-btn', onClick: () => setModal(null) }, '关闭'),
            ),
          ),
        )
      : null,
    error && modal === null ? h('div', { className: 'aimrule-toast', 'data-tone': 'error' }, error) : null,
  )
}

/* ------------------------------------------------------------ sidebar tab */

/** Identity of this tab type across the registry, its body, and its chip. */
export const AIMRULE_TAB_ID = '@aimrule/dsh-plugin-flow'
/** Kind named by `ctx.sidebarRight.openTab('aimrule')`. */
export const AIMRULE_TAB_KIND = 'aimrule'

/** The registry declaration: a page type with one guide entry. */
export function aimruleTabDefinition() {
  return {
    id: AIMRULE_TAB_ID,
    kind: AIMRULE_TAB_KIND,
    priority: 'extension',
    // Keep the canvas component alive when the reader visits the files page or
    // another tab; viewport, drill-down level, and selection are local state.
    keepMounted: true,
    title: () => '流程图',
    guide: [
      {
        id: 'designer',
        order: 20,
        title: () => '业务规则流程图',
        description: () => '把条文或代码变成可编辑的规则画布',
        icon: AimRuleTabIcon,
      },
    ],
  }
}

function AimRuleTabIcon(props) {
  return h(AimRuleIcon, { size: (props && props.size) || 22 })
}

function AimRuleTabTitle(props) {
  const info = props && typeof props.useTabInfo === 'function' ? props.useTabInfo() : null
  const title = info && info.tab && info.tab.title ? info.tab.title : '流程图'
  return h('span', { className: 'aimrule-tab-title' }, h(AimRuleIcon, { size: 14 }), h('span', null, title))
}

/** Open a workspace file at its recorded line through the right Sidebar. */
export async function openSourceInSidebar(client, sessionId, locator, project) {
  const sidebar = client && typeof client.get === 'function' ? client.get('sidebarRight') : null
  if (!sidebar || typeof sidebar.openResource !== 'function') throw new Error('Harness 侧栏文件预览不可用')
  const file = String((locator && locator.file) || '').trim()
  if (!file) throw new Error('没有可打开的文件路径')
  let line = Number(locator && locator.line) > 0 ? Math.floor(Number(locator.line)) : 1
  const quote = String((locator && locator.quote) || '').trim()
  // If the node lost its numeric line, the sourceRef path:line is the fallback.
  const quoted = quote ? sourceRefLineForFile(quote, file) : null
  if (line <= 1 && quoted && quoted.line > 0) line = quoted.line
  if (quote && project && !quoted) {
    // Line numbers are hints. Re-anchor code quotes before opening so a
    // reformat or insertion above the target still lands on the right code.
    try {
      const response = await fetch('/aimrule/api/locate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ project, path: file, line, quote }),
      })
      const data = await response.json()
      if (response.ok && data && data.ok && Number(data.line) > 0) line = Math.floor(Number(data.line))
    } catch {
      /* keep the stored line when re-anchoring is unavailable */
    }
  }
  const address = workspaceFileAddress(sessionId, file)
  // The preview's own navigation params scroll to the line. Do not run the
  // workspace-files command here: when its navigator is not mounted yet it
  // opens a Files tab and steals focus from the freshly opened preview.
  sidebar.openResource(address, { params: { line } })
}

/**
 * Put text into the Session's Harness composer without sending it. The quote
 * insertion keeps an existing draft and its reference chips; when that is not
 * available the draft is replaced or appended and focused.
 * @returns `'inserted' | 'appended' | 'replaced'`.
 */
export function insertIntoMainComposer(client, sessionId, text) {
  const body = String(text || '').trim()
  if (!body) throw new Error('没有可插入的内容')
  const sessions = client && (client.sessions || (typeof client.get === 'function' ? client.get('sessions') : null))
  const scope = sessions && typeof sessions.scope === 'function' ? sessions.scope(sessionId) : undefined
  if (!scope) throw new Error('当前会话不可用')
  const conversation = client && (client.conversation || (typeof client.get === 'function' ? client.get('conversation') : null))
  if (!conversation || !conversation.input || typeof conversation.input.for !== 'function') throw new Error('主对话输入框不可用')
  let input
  try {
    input = conversation.input.for(scope)
  } catch {
    throw new Error('主对话输入框不可用')
  }
  let inserted = false
  try {
    inserted = input.insertQuote(body) === true
  } catch {
    inserted = false
  }
  if (inserted) {
    try {
      input.focus()
    } catch {
      /* focus is best effort */
    }
    return 'inserted'
  }
  let draft = ''
  try {
    const snapshot = input.state && typeof input.state.get === 'function' ? input.state.get() : null
    if (snapshot && typeof snapshot.phase === 'string' && snapshot.phase !== 'plain') {
      throw new Error('主对话正在发送，请稍后再插入')
    }
    draft = snapshot && typeof snapshot.draft === 'string' ? snapshot.draft : ''
  } catch (caught) {
    if (caught && caught.message === '主对话正在发送，请稍后再插入') throw caught
    draft = ''
  }
  try {
    input.setDraft(draft.trim() ? `${draft.trimEnd()}\n\n${body}` : body)
  } catch {
    throw new Error('主对话输入框不可写')
  }
  try {
    input.focus()
  } catch {
    /* focus is best effort */
  }
  return draft.trim() ? 'appended' : 'replaced'
}

/** The tab body: resolve the Session workspace and wire the page to Harness services. */
export function AimRuleTabBody(props) {
  const info = props && typeof props.useTabInfo === 'function' ? props.useTabInfo() : null
  const sessionId = props && typeof props.sessionId === 'string' ? props.sessionId : ''
  const cwd =
    props && typeof props.useSessions === 'function'
      ? props.useSessions((sessions) => {
          const row = sessions && sessions.byId ? sessions.byId[sessionId] : null
          return row ? row.cwd : undefined
        })
      : undefined
  const client = (props && props.client) || null
  const tab = info && info.tab ? info.tab : null
  return h(AimRulePage, {
    ...props,
    mode: 'tab',
    sessionId,
    defaultProject: cwd || '',
    lockProject: Boolean(cwd),
    lockedProjectLabel: cwd ? baseName(cwd) : '',
    tabVisible: tab ? tab.visible : true,
    openSource: (locator) => openSourceInSidebar(client, sessionId, locator, cwd),
    insertToConversation: (text) => insertIntoMainComposer(client, sessionId, text),
  })
}

/* ------------------------------------------------------------------ plugin */

export function createPlugin() {
  return {
    inject: ['slots', 'sidebarRightTabs', 'sidebarRight', 'sessions', 'conversation'],
    apply(ctx) {
      ctx.effect(() => ctx.sidebarRightTabs.register(aimruleTabDefinition()), 'aimrule: sidebar tab type')
      ctx.slots.inject('sidebar.right.pane.tab', () =>
        ctx.slots.register(
          {
            name: 'sidebar.right.pane.tab',
            key: AIMRULE_TAB_ID,
          },
          (props) => h(AimRuleTabBody, { ...props, client: ctx }),
        ),
      )
      ctx.slots.inject('sidebar.right.pane.tab.title', () =>
        ctx.slots.register(
          {
            name: 'sidebar.right.pane.tab.title',
            key: AIMRULE_TAB_ID,
          },
          AimRuleTabTitle,
        ),
      )
    },
  }
}
