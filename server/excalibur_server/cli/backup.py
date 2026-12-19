from pathlib import Path
from typing import Annotated

import typer

from excalibur_server.cli import app


@app.command(name="backup")
def create_backup(
    output_path: Annotated[
        Path, typer.Option("--output", "-o", help="Output file path", dir_okay=False, file_okay=True)
    ] = "excalibur-files-backup.zip",
):
    """
    Create a backup of the Excalibur server files.
    """

    import zipfile

    from rich.console import Console
    from rich.progress import BarColumn, MofNCompleteColumn, Progress, TextColumn, TimeRemainingColumn

    from excalibur_server.consts import ROOT_FOLDER

    if output_path.exists() and not typer.confirm(
        f"Output file '{output_path}' already exists. Overwrite?", default=False
    ):
        typer.secho("Backup aborted.", fg=typer.colors.YELLOW)
        raise typer.Exit(0)

    console = Console()

    with console.status("Finding items to back up..."):
        files = sorted([item for item in ROOT_FOLDER.rglob("*") if item.is_file()])  # Sorted to print consistently
        count = len(files)

    console.print(f"Found [bold]{count}[/bold] files to back up.\n")

    with Progress(
        MofNCompleteColumn(), BarColumn(), TimeRemainingColumn(), TextColumn("{task.description}")
    ) as progress:
        task = progress.add_task("Creating backup...", total=count)
        with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_STORED) as zf:
            for file in files:
                arcpath = file.relative_to(ROOT_FOLDER)
                zf.write(file, arcname=arcpath)
                progress.update(task, description=str(arcpath), advance=1)
        progress.update(task, description="Done!\n")

    typer.secho(f"Backup created successfully at '{output_path}'!", fg=typer.colors.GREEN)
