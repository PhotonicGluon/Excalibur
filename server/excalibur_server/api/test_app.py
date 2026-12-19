import pytest
from fastapi.testclient import TestClient

from excalibur_server.api.app import app

client = TestClient(app)


@pytest.mark.parametrize("route", ["/well-known/version", "/docs", "/redoc", "/openapi.json"])
def test_api_prefix_only(route: str):
    """
    Check that only routes with the `/api` prefix exist.
    """

    # Without API prefix, it does not exist
    response = client.get(route)
    assert response.status_code == 404

    # With API prefix, it exists
    response = client.get("/api" + route)
    assert response.status_code == 200


def _raise_conflict(message: str):
    from sqlalchemy.exc import OperationalError

    raise OperationalError("UPDATE fsitem", {}, Exception(message))


@pytest.mark.parametrize(
    ("message", "status_code"),
    [
        ("TransactionContext Error: Conflict on update!", 409),
        ("Some other database failure", 500),
    ],
)
def test_database_conflict_is_reported_as_409(message: str, status_code: int):
    app.add_api_route("/api/_test/db-error", lambda: _raise_conflict(message))
    try:
        response = TestClient(app, raise_server_exceptions=False).get("/api/_test/db-error")
    finally:
        app.router.routes.pop()

    assert response.status_code == status_code
