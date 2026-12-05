// C#, F# and VB on NuGet: the PackageReference items of every project file and the PackageVersion items of central
// package management (Directory.Packages.props). A port of narsil-check's nuget.ts.
'use strict'

const CENTRAL = 'Directory.Packages.props'
const GLOBS = ['**/*.csproj', '**/*.fsproj', '**/*.vbproj', `**/${CENTRAL}`]

function attr(element, name) {
  return new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(element)?.[1]
}

// Each <PackageReference> and <PackageVersion> with a literal version, its version an attribute or a child element. A
// version from an MSBuild property ($(X)), a range ([1.0,2.0)) or a centrally managed reference with none is left out:
// there is nothing literal to check.
function parseProject(text, path) {
  const deps = []
  for (const m of text.matchAll(/<(PackageReference|PackageVersion)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi)) {
    const head = m[2]
    const body = m[3] ?? ''
    const id = attr(head, 'Include') ?? attr(head, 'Update')
    const version = attr(head, 'Version') ?? /<Version>\s*([^<]+?)\s*<\/Version>/i.exec(body)?.[1]
    if (!id || !version || !/^\d/.test(version)) continue
    // An analyzer or build tool kept out of the package's consumers.
    const isDev = /^all$/i.test(attr(head, 'PrivateAssets') ?? /<PrivateAssets>\s*([^<]+?)\s*<\/PrivateAssets>/i.exec(body)?.[1] ?? '')
    deps.push({ name: id, spec: version, isDev, installed: version, source: `file:${path}` })
  }
  return deps
}

function parseNuget(files) {
  const deps = []
  for (const [path, text] of Object.entries(files)) {
    if (!/\.(cs|fs|vb)proj$/i.test(path) && !path.endsWith(CENTRAL)) continue
    for (const d of parseProject(text, path)) if (!deps.some(e => e.name.toLowerCase() === d.name.toLowerCase() && e.spec === d.spec)) deps.push(d)
  }
  return deps
}

/** @type {import('../adapter.cjs').Adapter} */
const NUGET = {
  id: 'nuget',
  label: 'NuGet',
  manifests: [CENTRAL],
  globs: GLOBS,
  lockfiles: [],
  parse: parseNuget,
}

module.exports = { NUGET, parseProject, parseNuget }
