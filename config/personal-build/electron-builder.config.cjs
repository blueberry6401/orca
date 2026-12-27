// Personal build only: the upstream packaging config, signed with the personal certificate.
const base = require('../electron-builder.config.cjs')

module.exports = {
  ...base,
  // Nothing is published by electron-builder; this only fills app-update.yml.
  publish: { provider: 'github', owner: 'blueberry6401', repo: 'orca' },
  mac: {
    ...base.mac,
    // '-' passes electron-builder's lookup, which rejects a self-signed certificate; the signer swaps it in.
    identity: '-',
    // One request to Apple per file otherwise, and the certificate outlives these builds.
    timestamp: 'none',
    sign: async (options) => {
      const { sign } = await import('@electron/osx-sign')
      await sign({
        ...options,
        identity: process.env.ORCA_PERSONAL_SIGN_IDENTITY,
        identityValidation: false,
        keychain: process.env.ORCA_PERSONAL_KEYCHAIN,
        batchCodesignCalls: true
      })
    }
  }
}
