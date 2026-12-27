// Personal build only: keeps the simulator's accessibility options (VoiceOver, show borders…) working in a notarized build.
// `simctl spawn` cannot start code with the hardened runtime unless it has an entitlement (#40509), and Xcode's Developer ID
// signing drops entitlements from iOS Simulator code. serve-sim starts its fold helper from a re-signed copy for this very
// reason, but not its accessibility helper; this sends that one through the same function.
const { appendFileSync, readdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

function startFromCopy(code) {
  const duoPath = code.match(/function ([\w$]+)\(\)\{return[^{}]*"serve-sim-duo-hid"\)\}/)?.[1]
  const launchable = code
    .split('??=')
    .map((part) => part.match(/^([\w$]+)\(([\w$]+)\(\)\)/))
    .find((match) => match && match[2] === duoPath)?.[1]
  const lookup =
    /("simax","serve-sim-ax-settings"\)\];for\(let ([\w$]+) of [^)]*\)if\([\w$]+\(\2\)\)return )([\w$]+\(\2\));/
  return launchable && lookup.test(code)
    ? code.replace(lookup, (_, before, _name, path) => `${before}${launchable}(${path});`)
    : null
}

module.exports = function fixSimulatorHelper(serveSimDist) {
  for (const name of readdirSync(serveSimDist).filter((file) => /\.c?js$/.test(file))) {
    const path = join(serveSimDist, name)
    const code = readFileSync(path, 'utf8')
    if (!code.includes('"serve-sim-ax-settings"')) {
      continue
    }
    const fixed = startFromCopy(code)
    if (fixed) {
      writeFileSync(path, fixed)
      console.log(`Fixed the simulator accessibility helper in ${name}`)
    } else {
      // Not worth stopping a release for.
      const warning = `serve-sim changed (${name}): the simulator's accessibility options may not work; see fix-simulator-helper.cjs.\n`
      console.warn(warning)
      appendFileSync(process.env.ORCA_PERSONAL_REPORT ?? '/dev/null', warning)
    }
  }
}
