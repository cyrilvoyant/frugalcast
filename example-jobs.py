
"""Build FrugalCast job files from example-job.json or another saved job."""
import json
from pathlib import Path
import sys


def make_job(source, horizon, models):
    job = {**source, "horizon": horizon, "models": models}
    supplied = source.get("yours")
    if supplied and supplied.get("madeStepsAhead") != horizon:
        print(f"  Horizon {horizon}: supplied forecasts omitted (their horizon is {supplied.get('madeStepsAhead')}).")
        job.pop("yours")
    return job


def write_job(filename, job):
    Path(filename).write_text(json.dumps(job, ensure_ascii=False) + "\n", encoding="utf-8")
    print(filename)


def main():
    source_file = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("example-job.json")
    source = json.loads(source_file.read_text(encoding="utf-8-sig"))
    declared = (source.get("yours") or {}).get("madeStepsAhead")
    supplied_horizon = declared if type(declared) is int and 1 <= declared <= 100 else None
    horizons = {1, 6, 24}
    if supplied_horizon is not None:
        horizons.add(supplied_horizon)
    for h in sorted(horizons):
        write_job(f"job-h{h}.json", make_job(source, h, source["models"]))

    groups = [
        ["persistence", "climatology", "ar", "elm"],
        ["cliper", "artu", "arma", "theta"],
        ["cyclic", "holtwinters", "knn", "fm"],
    ]
    for i, models in enumerate(groups, start=1):
        write_job(f"job-group{i}.json", make_job(source, supplied_horizon or 1, models))


if __name__ == "__main__":
    main()

