🩹 Added missing encrypted route entry for `HEAD /dirty/{item_id}`

- It doesn't return any body, so it doesn't need to be encrypted. This fix is just for completeness
