"""Seed demo data: `uv run python -m app.scripts.seed`. Filled in by later milestones."""

from app.core.logging import configure_logging, get_logger


def main() -> None:
    configure_logging(json=False)
    get_logger(__name__).info("seed_complete", seeded=[])


if __name__ == "__main__":
    main()
