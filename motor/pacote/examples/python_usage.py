"""Run from the extracted package root after pip install -e ."""
import json
from payday_engine import Engine

engine = Engine("assets")
with open("examples/consensus20_snapshot.json", encoding="utf-8") as handle:
    request = json.load(handle)
result = engine.predict(request)
print(json.dumps(result, indent=2, ensure_ascii=False, allow_nan=False))
