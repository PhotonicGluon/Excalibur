import logging

import typer
from fastapi import APIRouter, FastAPI, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError

from excalibur_server.api.middlewares import add_middleware
from excalibur_server.env import has_cors_validation, has_encryption, has_log_to_console, has_pop_checking, is_debug
from excalibur_server.meta import SUMMARY, TITLE, VERSION

from .logging import logger
from .meta import TAGS
from .routes import auth_router, files_router, merkle_router, users_router, well_known_router

# Check for enabled flags
if is_debug():
    DEBUG_WARNING = """\n
  ___      _                __  __         _       ___ _  _   _   ___ _    ___ ___  
 |   \\ ___| |__ _  _ __ _  |  \\/  |___  __| |___  | __| \\| | /_\\ | _ ) |  | __|   \\ 
 | |) / -_) '_ \\ || / _` | | |\\/| / _ \\/ _` / -_) | _|| .` |/ _ \\| _ \\ |__| _|| |) |
 |___/\\___|_.__/\\_,_\\__, | |_|  |_\\___/\\__,_\\___| |___|_|\\_/_/ \\_\\___/____|___|___/ 
                    |___/                                                           
"""
    logger.warning(DEBUG_WARNING)
    logger.setLevel(logging.DEBUG)

if not has_encryption():
    logger.warning("Encryption is disabled.")

if not has_cors_validation():
    logger.warning("CORS validation is disabled. This is not recommended for production.")

if not has_pop_checking():
    logger.warning("Proof of Possession (PoP) checking is disabled. This is not recommended for production.")


# Define app
app = FastAPI(
    title=TITLE,
    summary=SUMMARY,
    version=VERSION,
    openapi_tags=TAGS,
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
)

# Add middlewares
add_middleware(app, logger)


@app.exception_handler(DBAPIError)
async def database_error_handler(request: Request, exc: DBAPIError):
    """
    Reports a database write conflict as "409 Conflict" instead of a "500 Internal Server Error".

    This allows clients to tell it apart from a server failure and retry or resync.
    """

    if "Conflict on update" not in str(exc):
        raise exc

    logger.warning(f"Database write conflict on {request.method} {request.url.path}")
    return JSONResponse(
        status_code=status.HTTP_409_CONFLICT, content={"detail": "Concurrent modification; please retry"}
    )


# Include routes
master_router = APIRouter(prefix="/api")

master_router.include_router(auth_router, prefix="/auth")
master_router.include_router(users_router, prefix="/users")
master_router.include_router(files_router, prefix="/files")
master_router.include_router(merkle_router, prefix="/merkle")
master_router.include_router(well_known_router, prefix="/well-known")

# Finally, include the master router
app.include_router(master_router)

# Still need to inform that server is ready, even though logging is disabled
if not has_log_to_console():
    typer.secho("")
    typer.secho("Server ready.", fg="blue")
