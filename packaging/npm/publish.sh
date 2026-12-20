#!/usr/bin/env bash
# Builds the npm package `intentional-lang`, then publishes it unless npm already has this
# version. Run by hand for the first release, after `npm login`: npm asks for the account's
# second factor in the browser. Later releases run from .github/workflows/release.yml, which
# npm trusted publishing authenticates with its GitHub OIDC token, so no npm token is stored.
set -euo pipefail
cd "$(dirname "$0")"
node build.mjs
cd dist/intentional-lang
VERSION=$(node -p 'require("./package.json").version')
if npm view "intentional-lang@$VERSION" version >/dev/null 2>&1; then
  echo "intentional-lang $VERSION is already published"
else
  npm publish --access public "$@"
fi
