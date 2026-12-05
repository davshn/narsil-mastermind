// The adapters, one per ecosystem the audit reads, in narsil-check's order. The Gradle wrapper is not one of them: OSV
// has no ecosystem for it, so narsil-check's audit leaves it out too.
'use strict'

const { NPM } = require('./npm.cjs')
const { PYPI } = require('./pypi.cjs')
const { GO } = require('./golang.cjs')
const { CARGO } = require('./cargo.cjs')
const { PUB } = require('./pub.cjs')
const { MAVEN } = require('./maven.cjs')
const { NUGET } = require('./nuget.cjs')
const { RUBYGEMS } = require('./rubygems.cjs')
const { SWIFTPM } = require('./swiftpm.cjs')
const { ACTIONS } = require('./actions.cjs')

/** @type {import('../adapter.cjs').Adapter[]} */
const ADAPTERS = [NPM, PYPI, GO, CARGO, PUB, MAVEN, NUGET, RUBYGEMS, SWIFTPM, ACTIONS]

/** @param {string} id */
function adapterOf(id) {
  return ADAPTERS.find(a => a.id === id)
}

module.exports = { ADAPTERS, adapterOf }
