#!/usr/bin/env bash
# Publishes the release that was just merged: tags origin/main as it is on GitHub, from whichever
# branch or worktree you are in (nothing is switched, and uncommitted work stays as it is). It
# checks that the version in package.json has no tag yet and a dated CHANGELOG entry, shows the
# notes, asks, then pushes the annotated tag. The tag runs .github/workflows/release.yml (image
# and GitHub release); with the GitHub CLI the script waits for it and prints the release.
# Only admins may push version tags (ruleset "release tags"). Usage: scripts/release-tag.sh
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

fail() {
	echo "release-tag: $*" >&2
	exit 1
}

git fetch --quiet origin main --tags
commit=$(git rev-parse origin/main)
# What is tagged is read from origin/main in a throwaway checkout, never from this working tree.
tmp=$(mktemp -d)
trap 'git worktree remove --force "$tmp/main" 2>/dev/null || true; rm -rf "$tmp"' EXIT
git worktree add --quiet --detach "$tmp/main" "$commit"

tag="v$(cd "$tmp/main" && node -p 'require("./package.json").version')"
if git rev-parse -q --verify "refs/tags/$tag" >/dev/null; then fail "$tag exists already: raise the version in a release pull request first"; fi
# Fails without a dated "## x.y.z — YYYY-MM-DD" entry, as the release workflow would.
notes=$(cd "$tmp/main" && scripts/release-notes.sh "$tag")

# A fix for a security report goes public with this release: is its advisory ready too?
if command -v gh >/dev/null; then
	for state in triage draft; do
		gh api "repos/{owner}/{repo}/security-advisories?state=$state&per_page=100" \
			--jq '.[] | "Unpublished security advisory: \(.ghsa_id) \(.severity // "-") \(.summary)"' 2>/dev/null ||
			echo "Security advisories ($state) could not be listed; look at them on GitHub."
	done
fi

printf 'Release %s from %s\n\n%s\n\n' "$tag" "$(git log -1 --format='%h %s' "$commit")" "$notes"
read -r -p "Publish $tag? [y/N] " answer
[ "$answer" = y ] || [ "$answer" = Y ] || fail "nothing published"

git tag -a "$tag" -m "$tag" "$commit"
git push origin "$tag"
echo "$tag pushed: the release workflow builds the image and publishes the release."

command -v gh >/dev/null || exit 0
commit=$(git rev-parse "$tag^{commit}")
run=
for _ in $(seq 12); do
	run=$(gh run list --workflow release.yml --commit "$commit" --limit 1 --json databaseId --jq '.[0].databaseId // empty')
	[ -n "$run" ] && break
	sleep 5
done
[ -n "$run" ] || fail "the release run has not started after a minute; see the repository's Actions tab"
echo "Waiting for the release run …"
gh run watch "$run" --exit-status || fail "the release run failed: gh run view $run --log-failed"
gh release view "$tag" --json url --jq .url
