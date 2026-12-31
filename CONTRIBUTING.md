# Contributing to Deer CRM

Open an issue with the affected channel, expected behavior, actual behavior and a minimal reproduction using invented data. For sensitive reports, follow [SECURITY.md](SECURITY.md).

Branch from the default branch. Keep each pull request focused on one behavior and describe how you verified it. Include desktop and mobile screenshots for interface changes. For a schema change, explain how to deploy it with the API and worker.

## Local checks

Build the interactive demo with Node.js 22 and npm.

```sh
cd FrontEnd
npm ci
npm run demo
```

From the repository root, check the call archive using FFmpeg and ffprobe on your PATH.

```sh
cd BackEnd
npm ci
node -r ts-node/register/transpile-only qa/whatsapp-video-formats.cjs
```

The archive test generates its own media and uses an in-memory store. It checks WebM and MP4, ownership, incomplete uploads and playback ranges. Rejection logs are expected for deliberately invalid samples.

## Reviewing an integration change

- Replay duplicate and out-of-order webhooks. Check which conversation and deal changed.
- Repeat with two test workspaces. Verify that the second workspace cannot read the first one's messages or recordings.
- For a provider error, check what the operator sees before retrying.
- Use disposable databases and simulated providers. Never run fixtures against customer accounts.

Explore [backend scenarios](BackEnd/qa) and [browser scenarios](FrontEnd/qa). Some require additional services or browser tooling. Check the setup at the top of each script before running it.

The [GitHub Actions template](docs/github-actions-checks.yml) runs both checks. To enable it in a fork, copy it to `.github/workflows/checks.yml`.
