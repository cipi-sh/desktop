package main

import "testing"

func TestLatestNotesIsTheNewestReleasedSection(t *testing.T) {
	changelog := "# Changelog\n\n## [Unreleased]\n\n- next\n\n## [2.1.0] — 2027-01-10\n\n### Added\n\n- Updates\n\n## [2.0.0] — 2026-12-08\n\n- Tauri\n"
	if got, want := latestNotes(changelog), "### Added\n\n- Updates"; got != want {
		t.Fatalf("latestNotes = %q, want %q", got, want)
	}
	if got := latestNotes("# Changelog\n"); got != "" {
		t.Fatalf("no section: %q", got)
	}
}
