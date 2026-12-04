/**
 * Source collection check: the parser must see the entry file and its relative
 * imports, without escaping the workspace root or walking assets.
 *
 * Run: node test/code-source-check.mjs
 */

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectCodeSources, codeImportSpecifiers, isCodePath } from '../host/code-source.js'

assert.equal(isCodePath('src/app.tsx'), true)
assert.equal(isCodePath('README.md'), false)
assert.deepEqual(
  codeImportSpecifiers("import x from './a'\nimport './b'\nconst c = require('./c')\nimport('node:fs')\nfrom .pricing import run\nfrom . import service\n"),
  ['./a', './b', './c', '.pricing', '.service'],
)

const root = await mkdtemp(join(tmpdir(), 'aimrule-code-'))
try {
  await mkdir(join(root, 'src'), { recursive: true })
  await mkdir(join(root, 'shared'), { recursive: true })
  await mkdir(join(root, 'py'), { recursive: true })
  await writeFile(join(root, 'src', 'styles.css'), 'body { color: red }\n', 'utf8')
  await writeFile(
    join(root, 'src', 'main.js'),
    "import { price } from './pricing'\nimport '../shared/rules.js'\nimport './styles.css'\nimport '../../evil.js'\nexport function main() { return price() }\n",
    'utf8',
  )
  await writeFile(
    join(root, 'src', 'pricing.js'),
    "import { rules } from '../shared/rules.js'\nimport './main.js'\nexport function price() { return rules.base }\n",
    'utf8',
  )
  await writeFile(join(root, 'shared', 'rules.js'), 'export const rules = { base: 10 }\n', 'utf8')
  await writeFile(join(root, 'py', 'app.py'), 'from . import service\nfrom .service import run\n\ndef main():\n    return run()\n', 'utf8')
  await writeFile(join(root, 'py', 'service.py'), 'def run():\n    return 1\n', 'utf8')

  const js = await collectCodeSources(join(root, 'src', 'main.js'), root)
  const paths = js.files.map((file) => file.path).sort()
  assert.deepEqual(paths, ['shared/rules.js', 'src/main.js', 'src/pricing.js'])
  assert.equal(js.truncated, false)
  assert.ok(js.files.every((file) => file.text.length > 0))
  assert.ok(!paths.some((path) => path.endsWith('.css')), 'assets are not parsed')
  assert.ok(!paths.some((path) => path.includes('evil')), 'imports cannot escape the root')

  const py = await collectCodeSources(join(root, 'py', 'app.py'), root)
  assert.deepEqual(py.files.map((file) => file.path).sort(), ['py/app.py', 'py/service.py'])

  await writeFile(
    join(root, 'src', 'A.cs'),
    '// if (COMMENTED_RULE) { return; }\n' +
      '/* COMMENTED_BLOCK */\n' +
      '#if false\n' +
      'public class Disabled { public void Nope() { } }\n' +
      '#else\n' +
      'public class A\n{\n    public void Run()\n    {\n        var b = new B();\n        // b.Other();\n        b.Inner();\n        var url = "http://example";\n    }\n}\n' +
      '#endif\n',
    'utf8',
  )
  await writeFile(
    join(root, 'src', 'B.cs'),
    'public class B\n{\n    public void Inner()\n    {\n        Deep();\n    }\n\n    public void Deep()\n    {\n        var c = new C();\n        c.Deeper();\n    }\n}\n',
    'utf8',
  )
  await writeFile(
    join(root, 'src', 'C.cs'),
    'public class C\n{\n    public void Deeper()\n    {\n        var x = 2;\n    }\n}\n',
    'utf8',
  )
  const cs = await collectCodeSources(join(root, 'src', 'A.cs'), root)
  const methodPaths = cs.files.filter((file) => file.kind === 'method').map((file) => file.path)
  assert.ok(methodPaths.some((path) => path.endsWith('B.cs :: B.Inner')), 'called C# method is included')
  assert.ok(methodPaths.some((path) => path.endsWith('B.cs :: B.Deep')), 'second-level C# method is included')
  const inner = cs.files.find((file) => file.kind === 'method' && file.path.endsWith('B.cs :: B.Inner'))
  const deep = cs.files.find((file) => file.kind === 'method' && file.path.endsWith('B.cs :: B.Deep'))
  assert.equal(inner.startLine, 3, 'called method keeps its absolute start line')
  assert.equal(deep.startLine, 8, 'second-level method keeps its absolute start line')
  assert.equal(inner.file, 'src/B.cs')
  assert.equal(cs.files[0].startLine, 1, 'the entry excerpt starts at line 1')
  assert.ok(Array.isArray(cs.methodTree) && cs.methodTree.length >= 3)
  assert.equal(cs.methodTree[0].depth, -1)
  assert.ok(cs.methodTree.some((method) => method.name === 'Inner' && method.caller.includes('Run')))
  const collectedText = cs.files.map((file) => file.text).join('\n')
  assert.ok(!collectedText.includes('COMMENTED_RULE') && !collectedText.includes('COMMENTED_BLOCK'))
  assert.ok(!collectedText.includes('DISABLED_RULE') && !collectedText.includes('Disabled'))
  assert.ok(collectedText.includes('http://example'), 'comment syntax inside strings survives')
  const deeper = cs.files.find((file) => file.path.endsWith('C.cs :: C.Deeper'))
  assert.ok(deeper, 'calls beyond the second level are included by default')
  assert.equal(inner.depth, 0)
  assert.ok(inner.caller.endsWith('A.cs :: A.Run'), 'direct calls record the entry method as caller')
  assert.equal(deep.depth, 1)
  assert.equal(deep.caller, inner.path)
  assert.equal(deeper.depth, 2)
  assert.equal(deeper.caller, deep.path)
  const shallow = await collectCodeSources(join(root, 'src', 'A.cs'), root, { maxDepth: 1 })
  assert.ok(!shallow.files.some((file) => file.path.endsWith('C.cs :: C.Deeper')), 'maxDepth bounds the call traversal')

  const clipped = await collectCodeSources(join(root, 'src', 'main.js'), root, { maxChars: 20 })
  assert.equal(clipped.truncated, true)
  assert.equal(clipped.chars, 20)

  await assert.rejects(() => collectCodeSources(join(root, 'README.md'), root), /只支持常见源码文件/)
  await assert.rejects(() => collectCodeSources(join(root, 'src', 'missing.js'), root), /源码文件不存在/)
  await assert.rejects(() => collectCodeSources(join(root, '..', 'aimrule-evil.js'), join(root, 'src')), /源码路径超出工作区/)
} finally {
  await rm(root, { recursive: true, force: true })
}

console.log('PASS source collection follows relative imports inside the workspace and skips assets')
