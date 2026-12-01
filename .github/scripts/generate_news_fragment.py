import os
import re
import sys

dep_names = os.environ.get("DEP_NAMES", "")
prev_version = os.environ.get("PREV_VERSION", "")
new_version = os.environ.get("NEW_VERSION", "")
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

dep_names_list = dep_names.split(",")
for i in range(len(dep_names_list)):
    dep_names_list[i] = dep_names_list[i].strip()
    dep_names_list[i] = dep_names_list[i].replace("/", "_")
    dep_names_list[i] = re.sub(r"[^\w\s\-]", "", dep_names_list[i])

fragment_name = "_and_".join(dep_names_list)

log_file_name = f"+{fragment_name}.deps.md"
log_file_path = os.path.join(folder, "changelog.d", log_file_name)

# Ensure the target directory exists
os.makedirs(os.path.dirname(log_file_path), exist_ok=True)

file_mode = "a" if os.path.exists(log_file_path) else "w"
with open(log_file_path, file_mode, encoding="utf-8", newline="\n") as f:
    if file_mode == "a":
        f.write("\n==========\n")

    for dep_name in dep_names.split(","):
        prev_version = prev_version.lstrip("v")
        new_version = new_version.lstrip("v")

        f.write(f"⬆️ Updated `{dep_name}` from `{prev_version}` to `{new_version}`\n")

print(f"Successfully processed updates for: {dep_names}")
