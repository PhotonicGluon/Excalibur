#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["rich"]
# ///

import json
import subprocess
import sys
from collections import Counter

from rich import box, print
from rich.status import Status
from rich.table import Table
from rich.text import Text

APP_AUDIT_COMMAND = "pnpm audit --json"

SEVERITY_STYLES = {
    "critical": "bold white on red",
    "high": "bold red",
    "moderate": "yellow",
    "low": "cyan",
    "info": "dim",
}


def audit_report() -> dict:
    # Run the `pnpm audit` command
    with Status("Auditing application dependencies"):
        result = subprocess.run(
            APP_AUDIT_COMMAND,
            shell=True,
            capture_output=True,
            text=True,
            check=False,
        )

    try:
        # `pnpm audit` exits with 1 when vulnerabilities are found, so check both 0 and 1
        if result.returncode not in (0, 1):
            raise ValueError
        report = json.loads(result.stdout)
        if "advisories" not in report:
            raise ValueError
    except ValueError:
        print("Error running audit")
        print("===== STDOUT =====")
        print(Text(result.stdout))
        print("===== STDERR =====")
        print(Text(result.stderr))
        sys.exit(2)

    return report


def severity_text(severity: str, label: str | None = None) -> Text:
    return Text(label or severity.capitalize(), style=SEVERITY_STYLES.get(severity, ""))


def advisory_id(advisory: dict) -> str:
    if ghsa := advisory.get("github_advisory_id"):
        return ghsa

    # Fallback to CVE and CWE IDs
    for key in ("cves", "cwe"):
        if value := advisory.get(key):
            return value if isinstance(value, str) else ", ".join(value)

    return "<None Found>"


def gen_advisory_table(advisory: dict) -> Table:
    table = Table(box=box.ROUNDED, show_header=False, show_lines=True)
    table.add_column("Field", style="bold", no_wrap=True)
    table.add_column("Value", overflow="fold")

    table.add_row("Severity", severity_text(advisory["severity"]))
    table.add_row("Vulnerability", Text(advisory["title"]))
    table.add_row("Package", Text(advisory["module_name"]))
    table.add_row("ID", Text(advisory_id(advisory)))
    table.add_row("Vulnerable versions", Text(advisory["vulnerable_versions"]))
    table.add_row("Patched versions", Text(advisory["patched_versions"]))

    return table


def print_summary(report: dict) -> None:
    advisories = report["advisories"].values()
    counts = Counter(advisory["severity"] for advisory in advisories)

    # Metadata counts include ignored vulnerabilities, but advisories do not
    total = sum(report["metadata"]["vulnerabilities"].values())
    ignored = max(total - len(advisories), 0)

    summary = Text(f"{len(advisories)} vulnerabilities found")
    if counts:
        summary.append(": ")
        summary.append_text(
            Text(", ").join(
                severity_text(severity, f"{counts[severity]} {severity}")
                for severity in SEVERITY_STYLES
                if counts[severity]
            )
        )
    summary.append(f" ({ignored} ignored)")

    print(summary)


def main() -> None:
    report = audit_report()
    severities = list(SEVERITY_STYLES)
    for advisory in sorted(
        report["advisories"].values(),
        key=lambda a: (severities.index(a["severity"]), a["module_name"]),
    ):
        print(gen_advisory_table(advisory))
    print_summary(report)

    sys.exit(1 if report["advisories"] else 0)


if __name__ == "__main__":
    main()
