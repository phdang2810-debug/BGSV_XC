#!/bin/bash
# Uploads the OTA package and prints its link to the log, where the tool looks for it.
set -euo pipefail

kms="${1:?KmsOn or KmsOff is required}"
file="ota_package_${kms}_${GITHUB_SHA::10}.txt"

if [ -n "${AZURE_STORAGE_KEY:-}" ]; then
  az storage blob upload --overwrite --container-name ota --file dist/ota_package.txt --name "$file"
  echo "Output: https://${AZURE_STORAGE_ACCOUNT}.blob.core.windows.net/ota/${file}"
  exit
fi

# Without Azure, use a release of this repo as the file server.
release="sample-output"
gh release view "$release" > /dev/null 2>&1 ||
  gh release create "$release" --prerelease --title "Sample build output" --notes "Files uploaded by the sample workflows." ||
  true # the other workflow may have created it at the same moment
mv dist/ota_package.txt "dist/${file}"
gh release upload "$release" "dist/${file}" --clobber
url="$(gh api "repos/${GITHUB_REPOSITORY}/releases/tags/${release}" --jq ".assets[] | select(.name == \"${file}\") | .url")"
echo "Output: ${url}?name=${file}"
