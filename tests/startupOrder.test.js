import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';

// Static startup-order guard. `npm run dev` serves native ES modules,
// evaluated strictly top to bottom: a top-level statement that reads a
// `const`/`let`/`class` declared further down throws a ReferenceError
// (temporal dead zone) and aborts module evaluation — the app stays stuck on
// the splash screen. Production bundles can mask this by reordering
// declarations, so the source order is checked directly. Only references
// evaluated while the module loads count: function bodies, callbacks and
// class methods are deferred, and property keys/member names are not
// references.

const SRC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

// Identifier nodes bound by a declaration pattern (names only, no defaults).
function patternNames(node, out = []) {
  if (!node) return out;
  switch (node.type) {
    case 'Identifier': out.push(node); break;
    case 'ObjectPattern':
      for (const prop of node.properties) {
        patternNames(prop.type === 'RestElement' ? prop.argument : prop.value, out);
      }
      break;
    case 'ArrayPattern':
      for (const element of node.elements) patternNames(element, out);
      break;
    case 'AssignmentPattern': patternNames(node.left, out); break;
    case 'RestElement': patternNames(node.argument, out); break;
  }
  return out;
}

// Identifier nodes read while evaluating the given node at module load time.
function loadTimeRefs(node, out = []) {
  if (!node || typeof node.type !== 'string') return out;
  switch (node.type) {
    case 'Identifier': out.push(node); return out;
    // Bodies (and default parameters) run when called, not at load.
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
      return out;
    // superClass evaluates at class creation; computed keys too. Methods and
    // field initializers are deferred.
    case 'ClassDeclaration':
    case 'ClassExpression':
      if (node.superClass) loadTimeRefs(node.superClass, out);
      return out;
    case 'MemberExpression':
      loadTimeRefs(node.object, out);
      if (node.computed) loadTimeRefs(node.property, out);
      return out;
    case 'Property':
      // Non-computed keys are names, not references — except shorthand
      // properties, where the key is the value being read.
      if (node.shorthand) loadTimeRefs(node.value, out);
      else {
        if (node.computed) loadTimeRefs(node.key, out);
        loadTimeRefs(node.value, out);
      }
      return out;
    case 'MethodDefinition':
    case 'PropertyDefinition':
      if (node.computed) loadTimeRefs(node.key, out);
      return out;
    case 'LabeledStatement': loadTimeRefs(node.body, out); return out;
    case 'BreakStatement':
    case 'ContinueStatement':
    case 'MetaProperty':
    case 'ImportDeclaration':
    case 'ExportAllDeclaration':
      return out;
    case 'CatchClause': loadTimeRefs(node.body, out); return out;
    case 'VariableDeclarator':
      if (node.init) loadTimeRefs(node.init, out);
      return out;
    case 'ExportNamedDeclaration':
      // `export { name }` is linked at instantiation, not evaluated.
      if (node.declaration) loadTimeRefs(node.declaration, out);
      return out;
    case 'ExportDefaultDeclaration': loadTimeRefs(node.declaration, out); return out;
  }
  for (const key of Object.keys(node)) {
    if (key === 'type' || key === 'start' || key === 'end' || key === 'loc') continue;
    const child = node[key];
    if (Array.isArray(child)) {
      for (const item of child) loadTimeRefs(item, out);
    } else {
      loadTimeRefs(child, out);
    }
  }
  return out;
}

// Returns [{ file, line, name, declaredLine }] for load-time references that
// hit a module-level binding declared later in the same file.
function findLoadTimeTdz(source, file = '<input>') {
  const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  const lexical = []; // { name, availableAt (source offset), declaredLine }
  for (const stmt of ast.body) {
    const decl = stmt.declaration || stmt;
    if (decl.type === 'VariableDeclaration' && decl.kind !== 'var') {
      for (const declarator of decl.declarations) {
        for (const id of patternNames(declarator.id)) {
          lexical.push({ name: id.name, availableAt: declarator.end, declaredLine: id.loc.start.line });
        }
      }
    } else if (decl.type === 'ClassDeclaration' && decl.id) {
      lexical.push({ name: decl.id.name, availableAt: decl.end, declaredLine: decl.id.loc.start.line });
    }
    // Function declarations and imports are hoisted: usable anywhere.
  }
  const violations = [];
  for (const stmt of ast.body) {
    for (const id of loadTimeRefs(stmt)) {
      for (const binding of lexical) {
        if (binding.name === id.name && binding.availableAt > id.start) {
          violations.push({ file, line: id.loc.start.line, name: id.name, declaredLine: binding.declaredLine });
        }
      }
    }
  }
  return violations;
}

test('top-level startup code never reads a binding declared further down', () => {
  const violations = [];
  for (const entry of fs.readdirSync(SRC_DIR).filter((f) => f.endsWith('.js')).sort()) {
    violations.push(...findLoadTimeTdz(fs.readFileSync(path.join(SRC_DIR, entry), 'utf8'), entry));
  }
  const report = violations
    .map((v) => `${v.file}:${v.line}  '${v.name}' is declared at line ${v.declaredLine}`)
    .join('\n');
  assert.deepEqual(violations, [], `load-time temporal dead zone references:\n${report}`);
});

test('scanner flags the listener-registration pattern that broke dev mode', () => {
  const source = [
    'const dropBtn = findButton();',
    'dropBtn?.addEventListener("click", dropSelection);',
    'const selectionOps = createSelectionOps();',
    'const { dropSelection } = selectionOps;',
  ].join('\n');
  const violations = findLoadTimeTdz(source);
  assert.equal(violations.length, 1);
  assert.equal(violations[0].name, 'dropSelection');
  assert.equal(violations[0].line, 2);
});

test('scanner flags shorthand properties but ignores keys and deferred callbacks', () => {
  // Shorthand property reads the binding; the arrow body runs later.
  assert.deepEqual(
    findLoadTimeTdz('const a = { later, onClick: () => later, x: obj.later };\nconst later = 1;'),
    [{ file: '<input>', line: 1, name: 'later', declaredLine: 2 }],
  );
  assert.deepEqual(findLoadTimeTdz('const cfg = { later: 1 };\nconst later = 2;'), []);
  assert.deepEqual(
    findLoadTimeTdz('const ui = create({ onClick: () => later });\nconst { later } = factory();'),
    [],
  );
});
