import json
import os
import re
import sys

dep_names = os.environ.get("DEP_NAMES", "")
prev_version = os.environ.get("PREV_VERSION", "")
new_version = os.environ.get("NEW_VERSION", "")
updated_deps_json = os.environ.get("UPDATED_DEPS_JSON", "")
directory = os.environ.get("DIRECTORY", "")

if "/server" in directory:
    # folder = "server"
    print("Skipping server (uv) dependencies")
    sys.exit(0)
else:
    folder = "app"

if not folder:
    print(f"Could not determine folder from directory: {directory}")
    sys.exit(1)

updates = []
if updated_deps_json.strip():
    try:
        for dep in json.loads(updated_deps_json):
            updates.append(
                (
                    dep["dependencyName"],
                    dep.get("prevVersion", ""),
                    dep.get("newVersion", ""),
                )
            )
    except (json.JSONDecodeError, KeyError, TypeError) as e:
        print(f"Could not parse UPDATED_DEPS_JSON ({e}); falling back to DEP_NAMES")
        updates = []

if not updates:
    # Fallback: only correct when a single dependency was updated
    updates = [
        (name.strip(), prev_version, new_version)
        for name in dep_names.split(",")
        if name.strip()
    ]

if not updates:
    print("No dependency updates found")
    sys.exit(1)

dep_names_list = []
for name, _, _ in updates:
    name = name.replace("/", "_")
    dep_names_list.append(re.sub(r"[^\w\s\-]", "", name))

fragment_name = "_and_".join(dep_names_list)

log_file_name = f"+{fragment_name}.deps.md"
log_file_path = os.path.join(folder, "changelog.d", log_file_name)

# Ensure the target directory exists
os.makedirs(os.path.dirname(log_file_path), exist_ok=True)

file_mode = "a" if os.path.exists(log_file_path) else "w"
with open(log_file_path, file_mode, encoding="utf-8", newline="\n") as f:
    if file_mode == "a":
        f.write("\n==========\n")

    for dep_name, prev, new in updates:
        prev = prev.lstrip("v")
        new = new.lstrip("v")

        f.write(f"⬆️ Updated `{dep_name}` from `{prev}` to `{new}`\n")

print(
    f"Successfully processed updates for: {', '.join(name for name, _, _ in updates)}"
)
