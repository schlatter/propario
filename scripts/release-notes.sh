#!/usr/bin/env bash
# Prints the release notes for a tag such as v0.18.0: its dated entry in CHANGELOG.md, with every
# paragraph and point on one line. Refuses a tag that is not a plain version, a package.json with
# another version, and a missing entry. The release workflow calls it; the release pull request
# starts with its output, so people read there what will be published.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

tag=${1:?usage: $0 v0.x.y}
if ! [[ $tag =~ ^v([0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
	echo "release: '$tag' is not a version tag like v0.18.0" >&2
	exit 1
fi
version=${BASH_REMATCH[1]}

package=$(node -p 'require("./package.json").version')
if [ "$package" != "$version" ]; then
	echo "release: package.json says $package, the tag says $version" >&2
	exit 1
fi

# From "## 0.18.0 — 2026-12-20" up to the next "## ", without the blank lines around it.
notes=$(awk -v heading="## $version — " '
	/^## / { if (found) exit; if (index($0, heading) == 1 && $0 ~ /[0-9]{4}-[0-9]{2}-[0-9]{2}$/) { found = 1; next } }
	found && (started || NF) { started = 1; print }
' CHANGELOG.md)
if [ -z "$notes" ]; then
	echo "release: CHANGELOG.md has no dated entry '## $version — YYYY-MM-DD'" >&2
	exit 1
fi

# GitHub shows every line break in a release or a pull request, so a line that only goes on is
# joined to the one before. Only plain text is: points, headings, quotes, tables, rules, code and
# chosen line breaks stay as they are. In doubt a line is left alone, which at worst shows a break.
awk '
	{
		text = $0; sub(/^[ \t]+/, "", text)
		mark = match(text, /^(```+|~~~+)/) ? substr(text, 1, RLENGTH) : ""
		plain = code == "" && mark == "" && text != "" && text !~ /^([-*+]|[0-9]+[.)])[ \t]|^[#>]|^[-=*_]+$|\|/
	}
	plain && open { printf " %s", text }
	!(plain && open) {
		printf "%s%s", (NR > 1 ? "\n" : ""), $0
		# A point can go on in the next line, and so can a paragraph, unless it is indented as code.
		point = code == "" && text ~ /^([-*+]|[0-9]+[.)])[ \t]/ && text !~ /\|/
		open = point || (plain && $0 !~ /^(    |\t)/)
	}
	/(  |\\)$/ { open = 0 }
	mark != "" { if (code == "") code = mark; else if (index(mark, code) == 1) code = "" }
	END { print "" }
' <<<"$notes"
