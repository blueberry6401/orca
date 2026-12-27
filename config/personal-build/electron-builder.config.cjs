// Personal build only: the upstream packaging config, signed with the personal Apple team and notarized.
const childProcess = require('node:child_process')
const { join } = require('node:path')

// Apple only notarizes code with the hardened runtime. Upstream's afterPack leaves it off its helpers unless the build is
// upstream's own release, so add it to those codesign calls, but not to the temporary ad-hoc ones ('-'), which could then
// not load Electron. Must run before the config below takes its execFileSync.
const { execFileSync } = childProcess
childProcess.execFileSync = (file, args, ...rest) =>
  /(^|\/)codesign$/.test(file) &&
  args[args.indexOf('--sign') + 1] === process.env.ORCA_PERSONAL_SIGN_IDENTITY
    ? execFileSync(file, ['--options', 'runtime', ...args], ...rest)
    : execFileSync(file, args, ...rest)
const base = require('../electron-builder.config.cjs')
const fixSimulatorHelper = require('./fix-simulator-helper.cjs')

module.exports = {
  ...base,
  // Nothing is published by electron-builder; this only fills app-update.yml.
  publish: { provider: 'github', owner: 'blueberry6401', repo: 'orca' },
  mac: {
    ...base.mac,
    // '-' skips electron-builder's lookup, which wants a Developer ID in the keychain; the signer swaps ours in.
    identity: '-',
    // Xcode signs once more with the Developer ID and Apple's timestamp, so this signature needs none.
    timestamp: 'none',
    hardenedRuntime: true,
    // Its notarization wants an Apple key; notarize-mac.sh uses the account in Xcode.
    notarize: false,
    sign: async (options) => {
      const { sign } = await import('@electron/osx-sign')
      fixSimulatorHelper(join(options.app, 'Contents/Resources/node_modules/serve-sim/dist'))
      await sign({
        ...options,
        identity: process.env.ORCA_PERSONAL_SIGN_IDENTITY,
        identityValidation: false,
        batchCodesignCalls: true
      })
      execFileSync(join(__dirname, 'notarize-mac.sh'), [options.app], { stdio: 'inherit' })
    }
  }
}
