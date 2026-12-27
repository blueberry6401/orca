// Personal build only: the upstream packaging config, signed with the personal Apple certificate.
const base = require('../electron-builder.config.cjs')

// Names the team, not the certificate, so a renewed certificate still counts as the same app for updates and permissions.
const requirement = `=designated => identifier "${base.appId}" and anchor apple generic and certificate leaf[subject.OU] = "${process.env.ORCA_PERSONAL_TEAM_ID}"`

module.exports = {
  ...base,
  // Nothing is published by electron-builder; this only fills app-update.yml.
  publish: { provider: 'github', owner: 'blueberry6401', repo: 'orca' },
  mac: {
    ...base.mac,
    // '-' skips electron-builder's lookup, which wants a Developer ID; the signer swaps ours in.
    identity: '-',
    // One request to Apple per file otherwise, and the certificate outlives these builds.
    timestamp: 'none',
    sign: async (options) => {
      const { sign } = await import('@electron/osx-sign')
      await sign({
        ...options,
        identity: process.env.ORCA_PERSONAL_SIGN_IDENTITY,
        identityValidation: false,
        optionsForFile: (file, context) => ({
          ...options.optionsForFile?.(file, context),
          ...(file === options.app && { requirements: requirement })
        }),
        batchCodesignCalls: true
      })
    }
  }
}
