none

- Random testing and fuzzing now file their issues in the private bug-reports tracker, never in this public repository: the collect jobs use a bug-reports-only token (BUG_REPORTS_WRITE) and lose their issues permission here; file_issues.py and coverage_issue.py refuse, loudly and filing nothing, any target that isn't a private tracker or a tracker without its token. The roadmap's headline section has its slicing ticks brought up to date and names no other brands.

public: none
