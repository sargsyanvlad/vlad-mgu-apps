# SPDX-License-Identifier: MIT
"""Summarise Maps on cluster sampler intervals without printing private log data."""
import argparse
import datetime as dt
from pathlib import Path
import re
import tarfile

LIMIT = 8 * 1024 * 1024
SAMPLE = re.compile(r"samples\.log(?:\.\d+)?")
PICTURES = re.compile(r"\brtp=\d+/\d+/(\d+)\s.*?\bpic=(\d+)/\d+\s+over=(\d+)\b")
UPLOAD = re.compile(r"\bup=\d+/(\d+)\b")


def stamp(value):
    value = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
    if value.tzinfo is None:
        raise ValueError('Include UTC Z or a time-zone offset')
    return value.timestamp()


def logs(path):
    # Read regular files only. Never unpack journal, device or capture files.
    if SAMPLE.fullmatch(path.name):
        with path.open('rb') as src:
            data = src.read(LIMIT + 1)
            if len(data) > LIMIT:
                raise ValueError('Sample log too large')
            yield data
        return
    remaining = LIMIT
    with tarfile.open(path, 'r|*') as archive:
        for entry in archive:
            if not entry.isfile() or not SAMPLE.fullmatch(Path(entry.name).name):
                continue
            if not 0 <= entry.size <= remaining:
                raise ValueError('Sample logs exceed size limit')
            remaining -= entry.size
            with archive.extractfile(entry) as src:
                yield src.read()


def read_samples(path):
    samples = {}
    for data in logs(path):
        for raw in data.splitlines():
            if len(raw) > 16384 or b' dt=' not in raw:
                continue
            line = raw.decode('ascii', errors='replace')
            try:
                time = stamp(line.split(' ', 1)[0])
                record = PICTURES.search(line)
                upload = UPLOAD.search(line)
                values = tuple(map(int, record.groups())) if record else None
                uploaded = bool(upload and int(upload[1]))
            except (ValueError, OverflowError):
                continue
            samples[time] = values, uploaded
    return samples


def summary(samples, start, end):
    # Count seconds with evidence, never extrapolate across missing intervals.
    coverage, received, sent, paired, uploads = (set() for _ in range(5))
    for time, (values, uploaded) in samples.items():
        if not start <= time < end:
            continue
        sec = int(time - start)
        coverage.add(sec)
        if uploaded:
            uploads.add(sec)
        if not values:
            continue
        frames, pictures, elapsed = values
        # A renderer report spanning the switch could include foreground frames.
        if elapsed <= 0 or time - elapsed / 1000 < start:
            continue
        if frames:
            received.add(sec)
        if pictures:
            sent.add(sec)
        if frames and pictures:
            paired.add(sec)
    return (f'sampled={len(coverage)}s rtp={len(received)}s cluster={len(sent)}s '
            f'both={len(paired)}s uploads(all)={len(uploads)}s '
            f'last_both={max(paired) if paired else "none"}'
            + (' (inconclusive)' if not paired else ''))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('path', type=Path, help='woc-logs-*.tar.gz or samples.log')
    parser.add_argument('--carplay', type=stamp, help='switch to music, ISO 8601 with offset')
    parser.add_argument('--idrive', type=stamp, help='switch to BMW, ISO 8601 with offset')
    args = parser.parse_args()
    if None not in (args.carplay, args.idrive) and abs(args.idrive - args.carplay) < 90:
        parser.error('The two 90-second windows overlap')
    try:
        samples = read_samples(args.path)
    except (OSError, tarfile.TarError, ValueError) as exc:
        parser.error(str(exc))
    if not samples:
        print('No usable samples. Background behaviour is inconclusive.')
        return
    if args.carplay is None and args.idrive is None:
        print('Whole log (screens unknown):', summary(samples, min(samples) - 1, max(samples) + 1))
    for label, start in [('CarPlay', args.carplay), ('iDrive', args.idrive)]:
        if start is not None:
            print(label, '[0,90s):', summary(samples, start, start + 90))
    print('Counters only. Check that the cluster shows a changed route in each screen.')


if __name__ == '__main__':
    main()
