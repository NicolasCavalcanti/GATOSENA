"""PayDay calculation engine: explicit model decisions and exact lottery rules."""

__version__ = "1.0.0"


def __getattr__(name):
    if name == "Engine":
        from .engine import Engine
        return Engine
    raise AttributeError(name)
