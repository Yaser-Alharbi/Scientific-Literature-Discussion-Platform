# backend/testsupport/clock.py
"""Fake clock injected into the modules that read the time, never into the global time module."""

from contextlib import contextmanager
from unittest import mock

START = 1_700_000_000.0


class FakeClock:
    def __init__(self, start=START):
        self.now = start

    def time(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds

    @contextmanager
    def installed(self, *modules):
        patches = [mock.patch(f'{name}.time', new=self) for name in modules]
        for p in patches:
            p.start()
        try:
            yield self
        finally:
            for p in reversed(patches):
                p.stop()
