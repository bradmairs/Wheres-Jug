# Releases and versions

Where's Jug? has one version, in [`/VERSION`](../VERSION) (e.g. `1.0`, `1.01`, `1.1`).
The server reads it at startup, returns it from `/api/config` and the site shows it in the footer.

Each change bumps it in the same pull request, the same way as the other apps:

- **+0.01** (`scripts/bump-version.sh patch`): fixes, tweaks and small changes.
- **+0.1** (`scripts/bump-version.sh minor`): a new feature, page or integration.

The script writes `VERSION` and starts `docs/releases/<version>.md`; fill it in.
Merging a `VERSION` change to main tags `v<version>` and publishes the GitHub
release from those notes (`.github/workflows/release.yml`).
