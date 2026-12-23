---
created: 2026-03-16T18:23:00.953Z
title: Support GitHub URLs as project sources
area: api
resolves_phase: 11
files: []
---

## Problem

Currently, project sources are specified as local file paths. This requires reading through file contents to determine what changed, which is expensive and complex. Users should be able to provide a GitHub repository URL as an alternative — this gives access to structured commit history via the GitHub API, making it significantly easier to compile automatic progress reports by reading commit messages rather than diffing file contents.

## Solution

- Accept GitHub repo URLs (e.g. `https://github.com/owner/repo`) as an alternative to file paths when configuring a project source
- Use the GitHub API to fetch commit history for the repo (or a branch/date range)
- Extract commit messages and metadata (author, timestamp, SHA) to populate progress report data
- Fall back to file-path mode when a local path is provided instead of a URL
- May need GitHub token support for private repos or rate-limit avoidance
