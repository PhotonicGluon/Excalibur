💥 Made some routes under `/api/files` only work on batches:

- `DELETE /files/delete/{id}` is now `POST /files/delete` with `{"item_ids": [...], "as_dir": bool, "force": bool}`. The whole batch is deleted atomically.
- `POST /files/move/{id}` is now `POST /files/move` with `{"dest_id": "...", "items": {"<id>": "<name tag>"}}`. The whole batch is moved atomically.
- `POST /files/rename/{id}` is removed, and `POST /files/rename-multiple` is now `POST /files/rename`.
- `HEAD /files/check/item/{id}` and `HEAD /files/check/dir/{id}` are now `POST /files/check/item` and `POST /files/check/dir`. They take a list of IDs and return a JSON object that maps each ID to its type (or `null` if it does not exist).

Note that all of these routes now have encrypted request and response bodies.
